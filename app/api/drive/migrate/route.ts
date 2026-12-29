import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { getDriveConnection, getDriveStatus } from "@/lib/drive-connections";
import { DriveApiError } from "@/lib/drive-errors";
import { driveErrorResponse } from "@/lib/drive-http";
import { startDriveMigration } from "@/lib/drive-migration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Retries moving any recordings that are still local after a failed or interrupted migration. */
export async function POST(_request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const connection = getDriveConnection(user.id);
  if (!connection) return driveErrorResponse(new DriveApiError("not_connected"));
  if (connection.status !== "connected") {
    return driveErrorResponse(
      new DriveApiError("needs_reconnect", { message: connection.last_error || undefined }),
    );
  }

  startDriveMigration(user.id);
  return NextResponse.json({ drive: getDriveStatus(user.id) }, { status: 202 });
}
