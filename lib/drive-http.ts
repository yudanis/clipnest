import { NextResponse } from "next/server";
import { DriveApiError } from "./drive-errors";

/** Maps any Drive failure to a JSON error response the client can show directly. */
export function driveErrorResponse(error: unknown): NextResponse {
  if (error instanceof DriveApiError) {
    if (error.code === "failed" || error.code === "forbidden") {
      console.error(
        `Google Drive request failed (${error.code}, upstream ${error.upstreamStatus ?? "n/a"}): ${
          error.detail ?? error.message
        }`,
      );
    }
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.httpStatus },
    );
  }
  console.error("Unexpected Google Drive error:", error);
  const fallback = new DriveApiError("failed");
  return NextResponse.json(
    { error: fallback.message, code: fallback.code },
    { status: fallback.httpStatus },
  );
}
