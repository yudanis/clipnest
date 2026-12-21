import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import type { Video } from "./types";
import {
  getVideo,
  getVideoFilePath,
  getVideoSource,
  markVideoCompressed,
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

const activeCompressions = new Set<string>();

/**
 * Re-encodes a stored recording to H.264/AAC MP4 (capped at 1920 px wide, CRF 28) and swaps
 * it in atomically. The original file is kept if compression fails or would make it larger.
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

  const source = getVideoSource(videoId, userId);
  if (!source) return null;

  activeCompressions.add(videoId);

  const sourcePath = getVideoFilePath(source.filename);
  // Never write over the source file: recordings that are already MP4 get a distinct name.
  const outputName = source.filename.toLowerCase().endsWith(".mp4")
    ? `${videoId}-c.mp4`
    : `${videoId}.mp4`;
  const outputPath = getVideoFilePath(outputName);
  let committed = false;

  try {
    const sourceStat = await fs.stat(sourcePath).catch(() => null);
    if (!sourceStat || !sourceStat.isFile()) {
      throw new VideoCompressionError("The recording file is missing on disk.", "failed");
    }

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

    const result = await runProcess("ffmpeg", args, auto ? AUTO_TIMEOUT_MS : MANUAL_TIMEOUT_MS);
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

    if (outputStat.size >= sourceStat.size) {
      // Already efficient — keep the original bytes and just mark it as optimized.
      await fs.rm(outputPath, { force: true }).catch(() => undefined);
      const marked = markVideoCompressed(videoId, userId, {
        filename: source.filename,
        mimeType: source.mimeType,
        sizeBytes: sourceStat.size,
      });
      committed = true;
      return marked ? { video: marked, compressed: false } : null;
    }

    const updated = markVideoCompressed(videoId, userId, {
      filename: outputName,
      mimeType: "video/mp4",
      sizeBytes: outputStat.size,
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
    if (error instanceof VideoCompressionError) throw error;
    console.error("Unexpected video compression error:", error);
    throw new VideoCompressionError(
      "This recording couldn't be compressed. The original file is unchanged.",
      "failed",
    );
  } finally {
    activeCompressions.delete(videoId);
  }
}
