import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { slugify } from "@/lib/format";
import { getVideoFilePath, getVideoSource } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

function parseRange(header: string, size: number): { start: number; end: number } | "invalid" {
  if (!header.startsWith("bytes=")) return "invalid";
  const [firstRange] = header.slice("bytes=".length).split(",");
  const [startRaw = "", endRaw = ""] = firstRange.trim().split("-");
  if (startRaw === "" && endRaw === "") return "invalid";

  if (startRaw === "") {
    const suffixLength = Number(endRaw);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return "invalid";
    return { start: Math.max(0, size - suffixLength), end: size - 1 };
  }

  const start = Number(startRaw);
  if (!Number.isInteger(start) || start < 0 || start >= size) return "invalid";

  const end = endRaw === "" ? size - 1 : Number(endRaw);
  if (!Number.isInteger(end) || end < start) return "invalid";
  return { start, end: Math.min(end, size - 1) };
}

function toWebStream(stream: fs.ReadStream): ReadableStream {
  return Readable.toWeb(stream) as unknown as ReadableStream;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const video = getVideoSource(id, user.id);
  if (!video) return jsonError("Recording not found.", 404);

  const filePath = getVideoFilePath(video.filename);
  let size: number;
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) return jsonError("Recording file not found.", 404);
    size = stat.size;
  } catch {
    return jsonError("Recording file not found.", 404);
  }

  const extension = path.extname(video.filename).replace(/^\./, "") || "webm";
  const wantsDownload = request.nextUrl.searchParams.get("download") === "1";
  const headers = new Headers({
    "Content-Type": video.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=0, must-revalidate",
  });

  if (wantsDownload) {
    const asciiName = `${slugify(video.title)}.${extension}`;
    const utf8Name = encodeURIComponent(`${video.title}.${extension}`).replace(
      /['()*]/g,
      (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    headers.set(
      "Content-Disposition",
      `attachment; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`,
    );
  }

  if (size === 0) {
    headers.set("Content-Length", "0");
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const range = parseRange(rangeHeader, size);
    if (range === "invalid") {
      headers.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    const { start, end } = range;
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    const stream = fs.createReadStream(filePath, { start, end });
    return new Response(toWebStream(stream), { status: 206, headers });
  }

  headers.set("Content-Length", String(size));
  const stream = fs.createReadStream(filePath);
  return new Response(toWebStream(stream), { status: 200, headers });
}
