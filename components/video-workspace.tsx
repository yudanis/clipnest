"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type SyntheticEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  Eye,
  Film,
  HardDrive,
  Link2,
  LoaderCircle,
  MessageCircle,
  Minimize2,
  MousePointerClick,
  Pencil,
  Play,
  Trash2,
} from "lucide-react";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";
import type { Comment, Video } from "@/lib/types";
import { CommentsSection } from "./comments-section";
import { ConfirmDialog } from "./confirm-dialog";
import { gradientForId } from "./video-card";

type VideoWorkspaceProps = {
  video: Video;
  comments: Comment[];
  viewerName: string;
};

type CopyState = "idle" | "copied" | "error";

export function VideoWorkspace({ video, comments: initialComments, viewerName }: VideoWorkspaceProps) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const viewCountedRef = useRef(false);

  const [current, setCurrent] = useState<Video>(video);
  const [comments, setComments] = useState<Comment[]>(initialComments);
  const [started, setStarted] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [copyState, setCopyState] = useState<CopyState>("idle");

  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(video.title);
  const [descriptionDraft, setDescriptionDraft] = useState(video.description);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [compressing, setCompressing] = useState(false);
  const [compressionError, setCompressionError] = useState<string | null>(null);
  const [compressionNote, setCompressionNote] = useState<string | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (editing) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [editing]);

  const handlePlay = () => {
    setStarted(true);
    if (viewCountedRef.current) return;
    viewCountedRef.current = true;
    void fetch(`/api/videos/${current.id}/view`, { method: "POST" })
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as { views?: number };
        if (typeof payload.views === "number") {
          setCurrent((previous) => ({ ...previous, views: payload.views as number }));
        }
      })
      .catch(() => undefined);
  };

  const syncTime = (event: SyntheticEvent<HTMLVideoElement>) => {
    setCurrentTimeMs(Math.round(event.currentTarget.currentTime * 1000));
  };

  const handleSeek = useCallback((timestampMs: number) => {
    const player = videoRef.current;
    if (!player) return;

    const durationMs =
      Number.isFinite(player.duration) && player.duration > 0
        ? player.duration * 1000
        : Number.MAX_SAFE_INTEGER;
    const targetMs = Math.min(Math.max(0, timestampMs), durationMs);
    player.currentTime = targetMs / 1000;
    setCurrentTimeMs(Math.round(targetMs));

    const bounds = player.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
      player.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    void player.play().catch(() => undefined);
  }, []);

  const handleCommentAdded = useCallback((comment: Comment) => {
    setComments((previous) => [comment, ...previous]);
    setCurrent((previous) => ({ ...previous, commentCount: previous.commentCount + 1 }));
  }, []);

  const handleCommentRemoved = useCallback((commentId: string) => {
    setComments((previous) => previous.filter((comment) => comment.id !== commentId));
    setCurrent((previous) => ({
      ...previous,
      commentCount: Math.max(0, previous.commentCount - 1),
    }));
  }, []);

  const startEditing = () => {
    setTitleDraft(current.title);
    setDescriptionDraft(current.description);
    setEditError(null);
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setEditError(null);
  };

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = titleDraft.replace(/\s+/g, " ").trim();
    if (!title) {
      setEditError("Give your recording a title before saving.");
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const response = await fetch(`/api/videos/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description: descriptionDraft }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        video?: Video;
        error?: string;
      };
      if (!response.ok || !payload.video) {
        throw new Error(payload.error || "Your changes could not be saved.");
      }
      setCurrent((previous) => ({ ...payload.video!, commentCount: previous.commentCount }));
      setEditing(false);
    } catch (saveError) {
      setEditError(saveError instanceof Error ? saveError.message : "Your changes could not be saved.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopyLink = async () => {
    const url = `${window.location.origin}/videos/${current.id}`;
    let copied = false;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const helper = document.createElement("textarea");
        helper.value = url;
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        copied = document.execCommand("copy");
        document.body.removeChild(helper);
      } catch {
        copied = false;
      }
    }

    setCopyState(copied ? "copied" : "error");
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 2200);
  };

  const handleCompress = async () => {
    if (compressing || current.isCompressed) return;

    setCompressing(true);
    setCompressionError(null);
    setCompressionNote(null);
    const beforeBytes = current.sizeBytes;

    try {
      const response = await fetch(`/api/videos/${current.id}/compress`, { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as {
        video?: Video;
        compressed?: boolean;
        error?: string;
      };
      if (!response.ok || !payload.video) {
        throw new Error(payload.error || "The video could not be compressed.");
      }

      const updated = payload.video;
      const savedBytes = beforeBytes - updated.sizeBytes;
      const percent = beforeBytes > 0 ? Math.round((savedBytes / beforeBytes) * 100) : 0;

      // Reload the player against the freshly written file and show the poster again.
      setCurrent((previous) => ({
        ...updated,
        commentCount: previous.commentCount,
        views: previous.views,
      }));
      setStarted(false);
      setCurrentTimeMs(0);
      setMediaVersion((version) => version + 1);
      setCompressionNote(
        savedBytes > 0
          ? `Saved ${formatBytes(savedBytes)} (${percent}%) — now a compact H.264 MP4.`
          : "This video was already efficiently encoded, so the original file was kept.",
      );
    } catch (compressError) {
      setCompressionError(
        compressError instanceof Error ? compressError.message : "The video could not be compressed.",
      );
    } finally {
      setCompressing(false);
    }
  };

  const closeDeleteDialog = useCallback(() => {
    if (deleting) return;
    setDeleteOpen(false);
    setDeleteError(null);
  }, [deleting]);

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/videos/${current.id}`, { method: "DELETE" });
      if (!response.ok && response.status !== 404) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "The recording could not be deleted.");
      }
      router.push("/");
      router.refresh();
    } catch (error) {
      setDeleting(false);
      setDeleteError(error instanceof Error ? error.message : "The recording could not be deleted.");
    }
  };

  const posterGradient = gradientForId(current.id);
  const initial = current.title.trim().charAt(0).toUpperCase() || "C";
  const formatLabel = current.mimeType.includes("mp4")
    ? current.isCompressed
      ? "MP4 · H.264"
      : "MP4"
    : current.mimeType.includes("webm")
      ? current.isCompressed
        ? "WebM · optimized"
        : "WebM"
      : "Video";

  return (
    <>
      <main className="container detail-page">
        <nav className="detail-breadcrumb" aria-label="Breadcrumb">
          <Link href="/" className="back-link">
            <ArrowLeft size={16} aria-hidden="true" />
            Library
          </Link>
          <span className="crumb-separator" aria-hidden="true">
            /
          </span>
          <span className="crumb-current" aria-current="page">
            {current.title}
          </span>
        </nav>

        <div className="detail-grid">
          <div className="detail-main">
            <div className="player-shell">
              <video
                ref={videoRef}
                className="player-video"
                src={`/api/videos/${current.id}/stream?v=${mediaVersion}`}
                controls={started}
                playsInline
                preload="metadata"
                onPlay={handlePlay}
                onTimeUpdate={syncTime}
                onSeeked={syncTime}
                aria-label={`Video: ${current.title}`}
              />
              {!started ? (
                <div
                  className="player-poster"
                  style={current.hasThumbnail ? undefined : { background: posterGradient }}
                >
                  {current.hasThumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      className="player-poster-image"
                      src={`/api/videos/${current.id}/thumbnail`}
                      alt=""
                    />
                  ) : (
                    <span className="player-poster-letter" aria-hidden="true">
                      {initial}
                    </span>
                  )}
                  <div className="player-poster-shade" aria-hidden="true" />
                  <button
                    type="button"
                    className="player-big-play"
                    onClick={() => {
                      void videoRef.current?.play().catch(() => undefined);
                    }}
                  >
                    <span className="player-big-play-icon" aria-hidden="true">
                      <Play size={28} fill="currentColor" />
                    </span>
                    <span className="player-big-play-label">Play recording</span>
                  </button>
                  <span className="player-poster-duration">{formatDuration(current.durationMs)}</span>
                </div>
              ) : null}
            </div>

            <section className="info-card card" aria-label="Recording details">
              {editing ? (
                <form className="edit-form" onSubmit={handleSaveEdit}>
                  <div className="field">
                    <div className="field-label-row">
                      <label htmlFor="edit-title">Title</label>
                      <span className="char-count">{titleDraft.length}/140</span>
                    </div>
                    <input
                      ref={titleInputRef}
                      id="edit-title"
                      className="input"
                      type="text"
                      value={titleDraft}
                      onChange={(event) => setTitleDraft(event.target.value)}
                      maxLength={140}
                      required
                    />
                  </div>
                  <div className="field">
                    <div className="field-label-row">
                      <label htmlFor="edit-description">Description</label>
                      <span className="char-count">{descriptionDraft.length}/2000</span>
                    </div>
                    <textarea
                      id="edit-description"
                      className="textarea"
                      value={descriptionDraft}
                      onChange={(event) => setDescriptionDraft(event.target.value)}
                      rows={4}
                      maxLength={2000}
                      placeholder="What is this recording about? Add context, links or next steps…"
                    />
                  </div>
                  {editError ? (
                    <p className="form-error" role="alert">
                      {editError}
                    </p>
                  ) : null}
                  <div className="edit-actions">
                    <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                      {savingEdit ? (
                        <LoaderCircle size={16} className="spin" aria-hidden="true" />
                      ) : (
                        <Check size={16} aria-hidden="true" />
                      )}
                      {savingEdit ? "Saving…" : "Save changes"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={cancelEditing}
                      disabled={savingEdit}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="info-head">
                    <div className="info-heading">
                      <p className="info-eyebrow">Recording</p>
                      <h1 className="detail-title">{current.title}</h1>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={startEditing}>
                      <Pencil size={15} aria-hidden="true" />
                      Edit
                    </button>
                  </div>
                  {current.description ? (
                    <p className="detail-description">{current.description}</p>
                  ) : (
                    <p className="detail-description is-empty">
                      No description yet. Add context, links or next steps so viewers know what to
                      look for.
                    </p>
                  )}
                </>
              )}
            </section>

            <CommentsSection
              videoId={current.id}
              comments={comments}
              viewerName={viewerName}
              currentTimeMs={currentTimeMs}
              onSeek={handleSeek}
              onCommentAdded={handleCommentAdded}
              onCommentRemoved={handleCommentRemoved}
            />
          </div>

          <aside className="detail-side" aria-label="Recording details and actions">
            <section className="side-card card">
              <h2 className="side-title">Details</h2>
              <dl className="detail-list">
                <div className="detail-row">
                  <dt>
                    <CalendarDays size={16} aria-hidden="true" />
                    Recorded
                  </dt>
                  <dd>{formatDateTime(current.createdAt)}</dd>
                </div>
                <div className="detail-row">
                  <dt>
                    <Clock size={16} aria-hidden="true" />
                    Length
                  </dt>
                  <dd>{formatDuration(current.durationMs)}</dd>
                </div>
                <div className="detail-row">
                  <dt>
                    <Eye size={16} aria-hidden="true" />
                    Views
                  </dt>
                  <dd>{current.views}</dd>
                </div>
                <div className="detail-row">
                  <dt>
                    <MessageCircle size={16} aria-hidden="true" />
                    Comments
                  </dt>
                  <dd>{current.commentCount}</dd>
                </div>
                <div className="detail-row">
                  <dt>
                    <HardDrive size={16} aria-hidden="true" />
                    File size
                  </dt>
                  <dd>{formatBytes(current.sizeBytes)}</dd>
                </div>
                <div className="detail-row">
                  <dt>
                    <Film size={16} aria-hidden="true" />
                    Format
                  </dt>
                  <dd>{formatLabel}</dd>
                </div>
                <div className="detail-row">
                  <dt>
                    {current.storageProvider === "drive" ? (
                      <Cloud size={16} aria-hidden="true" />
                    ) : (
                      <HardDrive size={16} aria-hidden="true" />
                    )}
                    Storage
                  </dt>
                  <dd>
                    {current.storageProvider === "drive" ? "Google Drive" : "This server"}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="side-card card">
              <h2 className="side-title">Share &amp; manage</h2>
              <div className="side-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => void handleCopyLink()}
                >
                  {copyState === "copied" ? (
                    <Check size={17} aria-hidden="true" />
                  ) : (
                    <Copy size={17} aria-hidden="true" />
                  )}
                  {copyState === "copied"
                    ? "Link copied!"
                    : copyState === "error"
                      ? "Couldn't copy link"
                      : "Copy video link"}
                </button>
                <a
                  className="btn btn-secondary btn-block"
                  href={`/api/videos/${current.id}/stream?download=1&v=${mediaVersion}`}
                  download
                >
                  <Download size={17} aria-hidden="true" />
                  Download video
                </a>
                {!current.isCompressed ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-block"
                    onClick={() => void handleCompress()}
                    disabled={compressing}
                  >
                    {compressing ? (
                      <LoaderCircle size={17} className="spin" aria-hidden="true" />
                    ) : (
                      <Minimize2 size={17} aria-hidden="true" />
                    )}
                    {compressing ? "Compressing video…" : "Compress video"}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost-danger btn-block"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  Delete recording
                </button>
              </div>
              {!current.isCompressed && !compressing && !compressionError && !compressionNote ? (
                <p className="compress-hint">
                  {current.storageProvider === "drive"
                    ? "Convert to H.264 MP4 (up to 1920 px wide) to shrink the file size. The compressed copy replaces the file in Google Drive."
                    : "Convert to H.264 MP4 (up to 1920 px wide) to shrink the file size."}
                </p>
              ) : null}
              {compressing ? (
                <p className="compress-hint">
                  {current.storageProvider === "drive"
                    ? "Downloading from Google Drive, compressing to H.264 MP4 and uploading the result — this can take a moment…"
                    : "Compressing to H.264 MP4 — this can take a moment…"}
                </p>
              ) : null}
              {compressionError ? (
                <p className="form-error compress-feedback" role="alert">
                  {compressionError}
                </p>
              ) : null}
              {compressionNote ? (
                <p className="compress-success" role="status">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>{compressionNote}</span>
                </p>
              ) : null}
              <p className="side-hint">
                <Link2 size={14} aria-hidden="true" />
                Only you can open this link while signed in to your account.
              </p>
            </section>

            <div className="side-tip">
              <span className="side-tip-icon" aria-hidden="true">
                <MousePointerClick size={17} />
              </span>
              <p>
                <strong>Tip:</strong> Clipnest attaches the current playback time to new comments.
                Click a timestamp badge to jump straight back to that moment.
              </p>
            </div>
          </aside>
        </div>
      </main>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete this recording?"
        description={
          current.storageProvider === "drive"
            ? `“${current.title}”, its files in Google Drive and all of its comments will be permanently removed. This can't be undone.`
            : `“${current.title}” and all of its comments will be permanently removed. This can't be undone.`
        }
        confirmLabel="Delete recording"
        busy={deleting}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onCancel={closeDeleteDialog}
      />
    </>
  );
}
