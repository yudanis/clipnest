import type { Metadata } from "next";
import { Library } from "@/components/library";
import { requireUser } from "@/lib/auth";
import { getDriveStatus } from "@/lib/drive-connections";
import { resumeDriveMigrationIfNeeded } from "@/lib/drive-migration";
import { driveNoticeFor } from "@/lib/drive-notices";
import { listVideos } from "@/lib/videos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your library",
  description: "Browse, search and manage your screen and camera recordings.",
};

type HomePageProps = {
  searchParams: Promise<{ drive?: string | string[] }>;
};

export default async function HomePage({ searchParams }: HomePageProps) {
  const user = await requireUser("/");
  const params = await searchParams;
  const noticeCode = typeof params.drive === "string" ? params.drive : null;

  // Continue any migration that was interrupted by a restart before reporting its state.
  resumeDriveMigrationIfNeeded(user.id);
  const videos = listVideos(user.id);
  const driveStatus = getDriveStatus(user.id);

  return (
    <Library
      initialVideos={videos}
      driveStatus={driveStatus}
      driveNotice={driveNoticeFor(noticeCode)}
    />
  );
}
