import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VideoWorkspace } from "@/components/video-workspace";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { getVideo, listComments } from "@/lib/videos";

export const dynamic = "force-dynamic";

type VideoPageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: VideoPageProps): Promise<Metadata> {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return { title: "Recording not found" };
  const video = getVideo(id, user.id);
  if (!video) return { title: "Recording not found" };
  return {
    title: video.title,
    description: video.description || "Watch and comment on this Clipnest recording.",
  };
}

export default async function VideoPage({ params }: VideoPageProps) {
  const { id } = await params;
  const user = await requireUser(`/videos/${id}`);
  const video = getVideo(id, user.id);
  if (!video) notFound();
  const comments = listComments(id, user.id) ?? [];

  return (
    <VideoWorkspace key={video.id} video={video} comments={comments} viewerName={user.name} />
  );
}
