"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  ChevronDown,
  Cloud,
  Film,
  HardDrive,
  Mic,
  Play,
  Search,
  Sparkles,
  Video,
  X,
} from "lucide-react";
import type { DriveNotice } from "@/lib/drive-notices";
import { formatLongDuration } from "@/lib/format";
import type { DriveStatus, Video as VideoType } from "@/lib/types";
import { ConfirmDialog } from "./confirm-dialog";
import { DrivePanel } from "./drive-panel";
import { VideoCard } from "./video-card";

type SortOption = "newest" | "oldest" | "popular";

type LibraryProps = {
  initialVideos: VideoType[];
  driveStatus: DriveStatus;
  driveNotice: DriveNotice | null;
};

export function Library({ initialVideos, driveStatus, driveNotice }: LibraryProps) {
  const [videos, setVideos] = useState<VideoType[]>(initialVideos);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortOption>("newest");
  const [pendingDelete, setPendingDelete] = useState<VideoType | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setVideos(initialVideos);
  }, [initialVideos]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const stats = useMemo(
    () => ({
      count: videos.length,
      durationMs: videos.reduce((total, video) => total + video.durationMs, 0),
      views: videos.reduce((total, video) => total + video.views, 0),
    }),
    [videos],
  );

  const visibleVideos = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? videos.filter(
          (video) =>
            video.title.toLowerCase().includes(needle) ||
            video.description.toLowerCase().includes(needle),
        )
      : videos;

    return [...filtered].sort((a, b) => {
      if (sort === "popular") {
        return b.views - a.views || b.createdAt.localeCompare(a.createdAt);
      }
      if (sort === "oldest") {
        return a.createdAt.localeCompare(b.createdAt);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [videos, query, sort]);

  const closeDeleteDialog = useCallback(() => {
    if (deleting) return;
    setPendingDelete(null);
    setDeleteError(null);
  }, [deleting]);

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/videos/${pendingDelete.id}`, { method: "DELETE" });
      if (!response.ok && response.status !== 404) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "The recording could not be deleted.");
      }
      setVideos((current) => current.filter((video) => video.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "The recording could not be deleted.");
    } finally {
      setDeleting(false);
    }
  };

  const summaryText =
    videos.length === 0
      ? "Nothing here yet"
      : query.trim()
        ? `${visibleVideos.length} of ${videos.length} ${videos.length === 1 ? "recording" : "recordings"}`
        : `${videos.length} ${videos.length === 1 ? "recording" : "recordings"}`;

  return (
    <>
      <main className="container library-page">
        <section className="library-hero" aria-labelledby="library-heading">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Your video workspace
            </p>
            <h1 id="library-heading" className="hero-title">
              Your recordings, <em>ready when you are.</em>
            </h1>
            <p className="hero-sub">
              Capture your screen or camera, add a title and notes, then collect timestamped
              feedback — all in one calm, private library.
            </p>
            <div className="hero-actions">
              <Link href="/record" className="btn btn-primary btn-lg">
                <Video size={19} aria-hidden="true" />
                New recording
              </Link>
              <Link href="/practice" className="btn btn-secondary btn-lg">
                <Mic size={18} aria-hidden="true" />
                Interview practice
              </Link>
              <a href="#library" className="btn btn-secondary btn-lg">
                <Film size={18} aria-hidden="true" />
                Browse library
              </a>
            </div>
          </div>

          <aside className="hero-panel" aria-label="Library at a glance">
            <div className="hero-panel-glow" aria-hidden="true" />
            <div className="hero-panel-head">
              <span className="hero-panel-label">At a glance</span>
              <span className="hero-panel-status">
                <span className="status-pulse" aria-hidden="true" />
                {driveStatus.connected && !driveStatus.needsReconnect
                  ? "Ready to record"
                  : "Recording on this server"}
              </span>
            </div>
            <div className="hero-stats">
              <div className="stat-card">
                <span className="stat-label">Recordings</span>
                <strong className="stat-value">{stats.count}</strong>
              </div>
              <div className="stat-card">
                <span className="stat-label">Total length</span>
                <strong className="stat-value">{formatLongDuration(stats.durationMs)}</strong>
              </div>
              <div className="stat-card">
                <span className="stat-label">Total views</span>
                <strong className="stat-value">{stats.views}</strong>
              </div>
            </div>
            <p className="hero-panel-note">
              {driveStatus.connected && !driveStatus.needsReconnect ? (
                <Cloud size={15} aria-hidden="true" />
              ) : (
                <HardDrive size={15} aria-hidden="true" />
              )}
              {driveStatus.connected && !driveStatus.needsReconnect
                ? "New recordings are saved privately to your Google Drive."
                : "New recordings are saved privately on this server. Connect Google Drive whenever you like and they move there automatically."}
            </p>
          </aside>
        </section>

        <DrivePanel
          initialStatus={driveStatus}
          initialNotice={driveNotice}
          nextPath="/"
          purpose="library"
        />

        <section className="library-section" id="library" aria-labelledby="library-list-heading">
          <div className="library-toolbar">
            <div className="library-heading-group">
              <h2 id="library-list-heading" className="section-title">
                Library
              </h2>
              <p className="section-sub" aria-live="polite">
                {summaryText}
              </p>
            </div>

            <div className="toolbar-controls">
              <label className="search-field">
                <Search size={18} aria-hidden="true" />
                <span className="sr-only">Search recordings</span>
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search recordings…"
                  autoComplete="off"
                />
                {query ? (
                  <button
                    type="button"
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                ) : (
                  <kbd className="search-kbd" aria-hidden="true">
                    /
                  </kbd>
                )}
              </label>

              <div className="sort-field">
                <ArrowUpDown size={16} aria-hidden="true" />
                <span className="sr-only">Sort recordings</span>
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SortOption)}
                  aria-label="Sort recordings"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="popular">Most viewed</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" className="sort-chevron" />
              </div>
            </div>
          </div>

          {videos.length === 0 ? (
            <div className="empty-state">
              <div className="empty-art" aria-hidden="true">
                <div className="empty-card empty-card-back" />
                <div className="empty-card empty-card-mid" />
                <div className="empty-card empty-card-front">
                  <span className="empty-play">
                    <Play size={26} fill="currentColor" />
                  </span>
                  <span className="empty-lines">
                    <span />
                    <span />
                  </span>
                </div>
                <span className="empty-spark">
                  <Sparkles size={20} />
                </span>
                <span className="empty-dot" />
              </div>
              <h3 className="empty-title">Your first recording is waiting</h3>
              <p className="empty-text">
                Hit record, capture your screen or camera, and it will land here with a title,
                notes and room for feedback.
              </p>
              <Link href="/record" className="btn btn-primary btn-lg">
                <Video size={19} aria-hidden="true" />
                Start recording
              </Link>
            </div>
          ) : visibleVideos.length === 0 ? (
            <div className="no-results">
              <div className="no-results-icon" aria-hidden="true">
                <Search size={22} />
              </div>
              <h3 className="empty-title">No matches for “{query.trim()}”</h3>
              <p className="empty-text">Try a different title or keyword, or clear the search.</p>
              <button type="button" className="btn btn-secondary" onClick={() => setQuery("")}>
                Clear search
              </button>
            </div>
          ) : (
            <div className="video-grid">
              {visibleVideos.map((video) => (
                <VideoCard key={video.id} video={video} onDelete={setPendingDelete} />
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="site-footer">
        <div className="container site-footer-inner">
          <span>Clipnest · your recordings stay in your own library.</span>
          <span className="footer-hint">Tip: press / to search</span>
        </div>
      </footer>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this recording?"
        description={
          pendingDelete
            ? pendingDelete.storageProvider === "drive"
              ? `“${pendingDelete.title}”, its Google Drive files and all of its comments will be permanently removed. This can't be undone.`
              : `“${pendingDelete.title}” and all of its comments will be permanently removed. This can't be undone.`
            : ""
        }
        confirmLabel="Delete recording"
        busy={deleting}
        error={deleteError}
        onConfirm={handleDelete}
        onCancel={closeDeleteDialog}
      />
    </>
  );
}
