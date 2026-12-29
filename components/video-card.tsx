"use client";

import { useState } from "react";
import Link from "next/link";
import { Clock, Cloud, Eye, HardDrive, MessageCircle, Play, Trash2 } from "lucide-react";
import { formatDuration, formatRelativeDate } from "@/lib/format";
import type { Video } from "@/lib/types";

const GRADIENTS = [
  "linear-gradient(135deg, #261863 0%, #5b3df5 56%, #b9a8ff 100%)",
  "linear-gradient(135deg, #5f1f2f 0%, #ff6b4a 58%, #ffc9ac 100%)",
  "linear-gradient(135deg, #0c3a34 0%, #1d9b77 56%, #a9efd6 100%)",
  "linear-gradient(135deg, #402c11 0%, #cf8f28 56%, #ffe2a5 100%)",
  "linear-gradient(135deg, #15213d 0%, #3e68d4 56%, #b7cbff 100%)",
  "linear-gradient(135deg, #3b1647 0%, #ad49d1 56%, #f0c3ff 100%)",
];

export function gradientForId(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  }
  return GRADIENTS[hash % GRADIENTS.length];
}

type VideoCardProps = {
  video: Video;
  onDelete: (video: Video) => void;
};

export function VideoCard({ video, onDelete }: VideoCardProps) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const showThumbnail = video.hasThumbnail && !thumbnailFailed;
  const initial = video.title.trim().charAt(0).toUpperCase() || "C";

  return (
    <article className="video-card">
      <Link href={`/videos/${video.id}`} className="video-card-link">
        <div className="video-thumb" style={{ background: showThumbnail ? undefined : gradientForId(video.id) }}>
          {showThumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/videos/${video.id}/thumbnail`}
              alt=""
              loading="lazy"
              onError={() => setThumbnailFailed(true)}
            />
          ) : (
            <div className="thumb-fallback" aria-hidden="true">
              <span className="thumb-letter">{initial}</span>
              <span className="thumb-ring thumb-ring-one" />
              <span className="thumb-ring thumb-ring-two" />
            </div>
          )}
          <span className="video-play-hint" aria-hidden="true">
            <Play size={20} fill="currentColor" />
          </span>
          <span className="video-duration">{formatDuration(video.durationMs)}</span>
        </div>
        <div className="video-card-body">
          <h3 className="video-card-title">{video.title}</h3>
          {video.description ? (
            <p className="video-card-desc">{video.description}</p>
          ) : (
            <p className="video-card-desc is-empty">No description yet</p>
          )}
          <div className="video-card-meta">
            <span className="meta-item">
              <Eye size={15} aria-hidden="true" />
              {video.views} {video.views === 1 ? "view" : "views"}
            </span>
            <span className="meta-item">
              <MessageCircle size={15} aria-hidden="true" />
              {video.commentCount}
            </span>
            <span
              className={`meta-item meta-storage${
                video.storageProvider === "drive" ? " is-drive" : ""
              }`}
              title={
                video.storageProvider === "drive"
                  ? "Saved in Google Drive"
                  : "Saved on this server"
              }
            >
              {video.storageProvider === "drive" ? (
                <Cloud size={15} aria-hidden="true" />
              ) : (
                <HardDrive size={15} aria-hidden="true" />
              )}
              <span className="sr-only">
                {video.storageProvider === "drive"
                  ? "Saved in Google Drive"
                  : "Saved on this server"}
              </span>
            </span>
            <span className="meta-item meta-date">
              <Clock size={15} aria-hidden="true" />
              <time dateTime={video.createdAt} suppressHydrationWarning>
                {formatRelativeDate(video.createdAt)}
              </time>
            </span>
          </div>
        </div>
      </Link>
      <button
        type="button"
        className="video-card-delete"
        aria-label={`Delete ${video.title}`}
        title="Delete recording"
        onClick={() => onDelete(video)}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </article>
  );
}
