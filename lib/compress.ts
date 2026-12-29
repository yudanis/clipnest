import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { tempDir } from "./db";
import { isDriveApiError } from "./drive-errors";
import {
  deleteDriveFile,
  downloadDriveFile,
  driveRecordingName,
  ensureFolderForUser,
  uploadFileToDrive,
} from "./google-drive";
import type { Video } from "./types";
import {
  getVideo,
  getVideoFilePath,
  getVideoStorageRow,
  markVideoCompressed,
  type VideoStorageRow,
} from "./videos";

const MAX_WIDTH_FILTER = "scale=w='min(1920,iw)':h=-2:flags=lanczos";
const H264_CRF = "28";
const H264_PRESET = "veryfast";
const AAC_BITRATE = "96k";

// Auto-compression happens during "Save to library", so skip very large or very long clips
// there. They can still be compressed on demand from the video page.
const AUTO_MAX_BYTES = 300 * 1024 * 1024;
const AUTO_MAX_DURATION_MS = 15 * 60 * 1000;
const AUTO_TIMEOUT_MS = 5 * 60 * 1000;
const MANUAL_TIMEOUT_MS = 30 * 60 * 1000;

export type CompressionErrorCode = "unavailable" | "busy" | "failed";

export class VideoCompressionError extends Error {
  readonly code: CompressionErrorCode;

  constructor(message: string, code: CompressionErrorCode) {
    super(message);
    this.name = "VideoCompressionError";
    this.code = code;
  }
}

type ProcessResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError: string | null;
};

function runProcess(command: string, args: string[], timeoutMs: number): Promise<ProcessResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      resolve({
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        spawnError: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    const finish = (code: number | null, spawnError: string | null = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, spawnError });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < 10_000) stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 20_000) stderr += chunk.toString();
    });
    child.on("error", (error) => finish(null, error.message));
    child.on("close", (code) => finish(code));
  });
}

let ffmpegVerified = false;

async function isFfmpegAvailable(): Promise<boolean> {
  if (ffmpegVerified) return true;
  const result = await runProcess("ffmpeg", ["-version"], 5_000);
  if (result.code === 0) ffmpegVerified = true;
  return result.code === 0;
}

function lastLines(text: string, count = 2): string {
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-count)
    .join(" ")
    .slice(0, 300);
}

function compressedOutputName(videoId: string, sourceFilename: string): string {
  // Never write over the source file: recordings that are already MP4 get a distinct name.
  return sourceFilename.toLowerCase().endsWith(".mp4") ? `${videoId}-c.mp4` : `${videoId}.mp4`;
}

/** Re-encodes one local file into another and resolves with the output size in bytes. */
async function encodeVideoFile(
  sourcePath: string,
  outputPath: string,
  timeoutMs: number,
): Promise<number> {
  await fs.rm(outputPath, { force: true });

  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    sourcePath,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-vf",
    MAX_WIDTH_FILTER,
    "-c:v",
    "libx264",
    "-preset",
    H264_PRESET,
    "-crf",
    H264_CRF,
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    AAC_BITRATE,
    "-movflags",
    "+faststart",
    outputPath,
  ];

  const result = await runProcess("ffmpeg", args, timeoutMs);
  if (result.code !== 0) {
    console.error(
      "Video compression failed:",
      result.timedOut ? "ffmpeg timed out" : result.spawnError || lastLines(result.stderr),
    );
    throw new VideoCompressionError(
      result.timedOut
        ? "Compressing this recording took too long and was stopped. The original file is unchanged."
        : "This recording couldn't be compressed. The original file is unchanged.",
      "failed",
    );
  }

  const outputStat = await fs.stat(outputPath).catch(() => null);
  if (!outputStat || !outputStat.isFile() || outputStat.size === 0) {
    throw new VideoCompressionError(
      "Compression produced an empty file. The original file is unchanged.",
      "failed",
    );
  }
  return outputStat.size;
}

export type LocalRecordingOptimization = {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  isCompressed: boolean;
};

/**
 * Compresses a freshly uploaded temporary recording before it is sent to Google Drive. Never
 * throws: if ffmpeg is missing, the clip is too big for automatic work, or encoding fails, the
 * original local file is kept and returned unchanged.
 */
export async function optimizeLocalRecording(input: {
  videoId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  auto?: boolean;
}): Promise<LocalRecordingOptimization> {
  const keepOriginal: LocalRecordingOptimization = {
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    isCompressed: false,
  };

  try {
    if (
      (input.auto ?? true) &&
      (input.sizeBytes > AUTO_MAX_BYTES || input.durationMs > AUTO_MAX_DURATION_MS)
    ) {
      return keepOriginal;
    }
    if (!(await isFfmpegAvailable())) return keepOriginal;

    const sourcePath = getVideoFilePath(input.filename);
    const outputName = compressedOutputName(input.videoId, input.filename);
    const outputPath = getVideoFilePath(outputName);

    try {
      const outputSize = await encodeVideoFile(sourcePath, outputPath, AUTO_TIMEOUT_MS);
      const sourceStat = await fs.stat(sourcePath).catch(() => null);
      if (!sourceStat || !sourceStat.isFile()) {
        await fs.rm(outputPath, { force: true }).catch(() => undefined);
        return keepOriginal;
      }
      if (outputSize >= sourceStat.size) {
        // Already efficient — keep the original bytes and record that it was checked.
        await fs.rm(outputPath, { force: true }).catch(() => undefined);
        return { ...keepOriginal, isCompressed: true };
      }
      return {
        filename: outputName,
        mimeType: "video/mp4",
        sizeBytes: outputSize,
        isCompressed: true,
      };
    } catch (error) {
      await fs.rm(outputPath, { force: true }).catch(() => undefined);
      console.error(
        "Automatic compression skipped; keeping the original recording:",
        error instanceof Error ? error.message : error,
      );
      return keepOriginal;
    }
  } catch (error) {
    console.error(
      "Automatic compression skipped; keeping the original recording:",
      error instanceof Error ? error.message : error,
    );
    return keepOriginal;
  }
}

const activeCompressions = new Set<string>();

async function compressLocalStoredVideo(
  storage: VideoStorageRow,
  userId: string,
  auto: boolean,
): Promise<{ video: Video; compressed: boolean } | null> {
  const sourcePath = getVideoFilePath(storage.filename);
  const outputName = compressedOutputName(storage.id, storage.filename);
  const outputPath = getVideoFilePath(outputName);
  let committed = false;

  try {
    const sourceStat = await fs.stat(sourcePath).catch(() => null);
    if (!sourceStat || !sourceStat.isFile()) {
      throw new VideoCompressionError("The recording file is missing on disk.", "failed");
    }

    const outputSize = await encodeVideoFile(
      sourcePath,
      outputPath,
      auto ? AUTO_TIMEOUT_MS : MANUAL_TIMEOUT_MS,
    );

    if (outputSize >= sourceStat.size) {
      // Already efficient — keep the original bytes and just mark it as optimized.
      await fs.rm(outputPath, { force: true }).catch(() => undefined);
      const marked = markVideoCompressed(storage.id, userId, {
        filename: storage.filename,
        mimeType: storage.mimeType,
        sizeBytes: sourceStat.size,
        expected: {
          storageProvider: "local",
          filename: storage.filename,
          driveFileId: null,
        },
      });
      committed = true;
      return marked ? { video: marked, compressed: false } : null;
    }

    const updated = markVideoCompressed(storage.id, userId, {
      filename: outputName,
      mimeType: "video/mp4",
      sizeBytes: outputSize,
      expected: {
        storageProvider: "local",
        filename: storage.filename,
        driveFileId: null,
      },
    });
    if (!updated) {
      await fs.rm(outputPath, { force: true }).catch(() => undefined);
      return null;
    }

    committed = true;
    await fs.rm(sourcePath, { force: true }).catch(() => undefined);
    return { video: updated, compressed: true };
  } catch (error) {
    if (!committed) {
      await fs.rm(outputPath, { force: true }).catch(() => undefined);
    }
    if (error instanceof VideoCompressionError || isDriveApiError(error)) throw error;
    console.error("Unexpected video compression error:", error);
    throw new VideoCompressionError(
      "This recording couldn't be compressed. The original file is unchanged.",
      "failed",
    );
  }
}

async function compressDriveStoredVideo(
  storage: VideoStorageRow,
  userId: string,
  auto: boolean,
): Promise<{ video: Video; compressed: boolean } | null> {
  if (!storage.driveFileId) {
    throw new VideoCompressionError("The recording file is missing in Google Drive.", "failed");
  }

  const workDir = await fs.mkdtemp(path.join(tempDir, "compress-"));
  const outputName = compressedOutputName(storage.id, storage.filename);
  const sourcePath = path.join(workDir, `source-${path.basename(storage.filename)}`);
  const outputPath = path.join(workDir, outputName);

  try {
    // Compression runs on local temporary copies; the original stays in Drive until the
    // compressed file has been uploaded and recorded.
    const download = await downloadDriveFile(userId, storage.driveFileId);
    if (!download.body) {
      throw new VideoCompressionError("Google Drive returned an empty file.", "failed");
    }
    await pipeline(
      Readable.fromWeb(download.body as unknown as NodeWebReadableStream),
      createWriteStream(sourcePath),
    );

    const sourceStat = await fs.stat(sourcePath).catch(() => null);
    if (!sourceStat || !sourceStat.isFile() || sourceStat.size === 0) {
      throw new VideoCompressionError(
        "The recording file in Google Drive is empty. The original file is unchanged.",
        "failed",
      );
    }

    const outputSize = await encodeVideoFile(
      sourcePath,
      outputPath,
      auto ? AUTO_TIMEOUT_MS : MANUAL_TIMEOUT_MS,
    );

    if (outputSize >= sourceStat.size) {
      await fs.rm(outputPath, { force: true }).catch(() => undefined);
      const marked = markVideoCompressed(storage.id, userId, {
        filename: storage.filename,
        mimeType: storage.mimeType,
        sizeBytes: sourceStat.size,
        driveFileId: storage.driveFileId,
        expected: {
          storageProvider: "drive",
          filename: storage.filename,
          driveFileId: storage.driveFileId,
        },
      });
      return marked ? { video: marked, compressed: false } : null;
    }

    const folderId = await ensureFolderForUser(userId);
    const uploaded = await uploadFileToDrive(userId, {
      name: driveRecordingName(storage.title, outputName),
      mimeType: "video/mp4",
      parentId: folderId,
      source: { type: "path", path: outputPath, size: outputSize },
    });

    const updated = markVideoCompressed(storage.id, userId, {
      filename: outputName,
      mimeType: "video/mp4",
      sizeBytes: outputSize,
      driveFileId: uploaded.id,
      expected: {
        storageProvider: "drive",
        filename: storage.filename,
        driveFileId: storage.driveFileId,
      },
    });
    if (!updated) {
      await deleteDriveFile(userId, uploaded.id).catch(() => undefined);
      return null;
    }

    // The new file is recorded; remove the old Drive copy. A failure here only leaves an extra
    // file in Drive and is reported in the server log, never a broken recording.
    await deleteDriveFile(userId, storage.driveFileId).catch((error) => {
      console.error(
        "Compressed recording saved, but the original Google Drive file could not be removed:",
        error instanceof Error ? error.message : error,
      );
    });
    return { video: updated, compressed: true };
  } catch (error) {
    if (error instanceof VideoCompressionError || isDriveApiError(error)) throw error;
    console.error("Unexpected video compression error:", error);
    throw new VideoCompressionError(
      "This recording couldn't be compressed. The original file is unchanged.",
      "failed",
    );
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Re-encodes a stored recording to H.264/AAC MP4 (capped at 1920 px wide, CRF 28) and swaps
 * it in atomically. The original file is kept if compression fails or would make it larger.
 * Works for both local-disk and Google Drive recordings.
 *
 * Returns null when the recording no longer exists.
 */
export async function optimizeStoredVideo(
  videoId: string,
  options: { auto?: boolean; userId: string },
): Promise<{ video: Video; compressed: boolean } | null> {
  const auto = options.auto === true;
  const userId = options.userId;
  const video = getVideo(videoId, userId);
  if (!video) return null;
  if (video.isCompressed) return { video, compressed: false };

  if (activeCompressions.has(videoId)) {
    if (auto) return { video, compressed: false };
    throw new VideoCompressionError("This video is already being compressed.", "busy");
  }

  if (!(await isFfmpegAvailable())) {
    if (auto) return { video, compressed: false };
    throw new VideoCompressionError(
      'Video compression needs ffmpeg installed on this machine. Install it (for example "brew install ffmpeg"), restart Clipnest, then try again.',
      "unavailable",
    );
  }

  if (auto && (video.sizeBytes > AUTO_MAX_BYTES || video.durationMs > AUTO_MAX_DURATION_MS)) {
    return { video, compressed: false };
  }

  const storage = getVideoStorageRow(videoId, userId);
  if (!storage) return null;

  activeCompressions.add(videoId);
  try {
    if (storage.storageProvider === "drive") {
      return await compressDriveStoredVideo(storage, userId, auto);
    }
    return await compressLocalStoredVideo(storage, userId, auto);
  } finally {
    activeCompressions.delete(videoId);
  }
}
