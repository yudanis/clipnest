import type { Metadata } from "next";
import { Library } from "@/components/library";
import { listVideos } from "@/lib/videos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your library",
  description: "Browse, search and manage your screen and camera recordings.",
};

export default function HomePage() {
  const videos = listVideos();
  return <Library initialVideos={videos} />;
}
