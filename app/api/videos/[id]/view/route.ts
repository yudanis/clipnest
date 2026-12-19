import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import { incrementViews } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const views = incrementViews(id);
  if (views === null) return jsonError("Recording not found.", 404);
  return NextResponse.json({ views });
}
