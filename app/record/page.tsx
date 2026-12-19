import type { Metadata } from "next";
import { RecordStudio } from "@/components/record-studio";

export const metadata: Metadata = {
  title: "New recording",
  description: "Record your screen, camera or both with Clipnest.",
};

export default function RecordPage() {
  return <RecordStudio />;
}
