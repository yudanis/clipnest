import type { Metadata } from "next";
import { Library } from "@/components/library";
import { requireUser } from "@/lib/auth";
import { listVideos } from "@/lib/videos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your library",
  description: "Browse, search and manage your screen and camera recordings.",
};

export default async function HomePage() {
  const user = await requireUser("/");
  const videos = listVideos(user.id);
  return <Library initialVideos={videos} />;
}
