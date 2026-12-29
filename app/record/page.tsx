import type { Metadata } from "next";
import { RecordGate } from "@/components/record-gate";
import { RecordStudio } from "@/components/record-studio";
import { requireUser } from "@/lib/auth";
import { getDriveStatus } from "@/lib/drive-connections";
import { resumeDriveMigrationIfNeeded } from "@/lib/drive-migration";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "New recording",
  description: "Record your screen, camera or both with Clipnest.",
};

export default async function RecordPage() {
  const user = await requireUser("/record");
  resumeDriveMigrationIfNeeded(user.id);
  const driveStatus = getDriveStatus(user.id);

  if (!driveStatus.connected || driveStatus.needsReconnect) {
    return <RecordGate status={driveStatus} />;
  }

  return <RecordStudio driveEmail={driveStatus.googleEmail} />;
}
