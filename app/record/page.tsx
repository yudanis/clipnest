import type { Metadata } from "next";
import { RecordStudio } from "@/components/record-studio";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "New recording",
  description: "Record your screen, camera or both with Clipnest.",
};

export default async function RecordPage() {
  await requireUser("/record");
  return <RecordStudio />;
}
