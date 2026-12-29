import type { Metadata } from "next";
import { DrivePanel } from "@/components/drive-panel";
import { RecordStudio } from "@/components/record-studio";
import { requireUser } from "@/lib/auth";
import { getDriveStatus } from "@/lib/drive-connections";
import { resumeDriveMigrationIfNeeded } from "@/lib/drive-migration";
import { driveNoticeFor } from "@/lib/drive-notices";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "New recording",
  description: "Record your screen, camera or both with Clipnest.",
};

type RecordPageProps = {
  searchParams: Promise<{ drive?: string | string[] }>;
};

export default async function RecordPage({ searchParams }: RecordPageProps) {
  const user = await requireUser("/record");
  const params = await searchParams;
  const noticeCode = typeof params.drive === "string" ? params.drive : null;

  resumeDriveMigrationIfNeeded(user.id);
  const driveStatus = getDriveStatus(user.id);
  const driveReady = driveStatus.connected && !driveStatus.needsReconnect;

  return (
    <RecordStudio
      driveReady={driveReady}
      driveEmail={driveStatus.googleEmail}
      storageNotice={
        driveReady ? null : (
          <DrivePanel
            initialStatus={driveStatus}
            initialNotice={driveNoticeFor(noticeCode)}
            nextPath="/record"
            purpose="library"
          />
        )
      }
    />
  );
}
