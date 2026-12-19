"use client";

import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { Clock, LoaderCircle, MessageCircle, Send, Trash2 } from "lucide-react";
import { formatDuration, formatRelativeDate, getInitials } from "@/lib/format";
import type { Comment } from "@/lib/types";

type CommentsSectionProps = {
  videoId: string;
  comments: Comment[];
  currentTimeMs: number;
  onSeek: (timestampMs: number) => void;
  onCommentAdded: (comment: Comment) => void;
  onCommentRemoved: (commentId: string) => void;
};

const AVATAR_TONES = ["violet", "coral", "mint", "amber", "blue", "rose"] as const;

function toneForAuthor(name: string): (typeof AVATAR_TONES)[number] {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 33 + name.charCodeAt(index)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function CommentsSection({
  videoId,
  comments,
  currentTimeMs,
  onSeek,
  onCommentAdded,
  onCommentRemoved,
}: CommentsSectionProps) {
  const [body, setBody] = useState("");
  const [author, setAuthor] = useState("You");
  const [attachTimestamp, setAttachTimestamp] = useState(true);
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("clipnest:author");
      if (stored && stored.trim()) setAuthor(stored.trim().slice(0, 60));
    } catch {
      // Local storage can be unavailable in private modes; the default name still works.
    }
  }, []);

  const canAttachTimestamp = currentTimeMs >= 1000;
  const timestampToAttach =
    attachTimestamp && canAttachTimestamp ? Math.round(currentTimeMs) : null;

  const sortedComments = useMemo(
    () => [...comments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [comments],
  );

  const handleAuthorChange = (value: string) => {
    const next = value.slice(0, 60);
    setAuthor(next);
    try {
      window.localStorage.setItem("clipnest:author", next);
    } catch {
      // Ignore storage failures; the comment still posts with the typed name.
    }
  };

  const submitComment = async () => {
    const trimmed = body.trim();
    if (!trimmed || posting) return;

    setPosting(true);
    setError(null);
    try {
      const response = await fetch(`/api/videos/${videoId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: trimmed,
          author: author.trim() || "You",
          timestampMs: timestampToAttach,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        comment?: Comment;
        error?: string;
      };
      if (!response.ok || !payload.comment) {
        throw new Error(payload.error || "Your comment could not be posted.");
      }
      onCommentAdded(payload.comment);
      setBody("");
      setAttachTimestamp(true);
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : "Your comment could not be posted.",
      );
    } finally {
      setPosting(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitComment();
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submitComment();
    }
  };

  const handleDelete = async (commentId: string) => {
    if (deletingId) return;
    setDeletingId(commentId);
    setError(null);
    try {
      const response = await fetch(`/api/videos/${videoId}/comments/${commentId}`, {
        method: "DELETE",
      });
      if (!response.ok && response.status !== 404) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "The comment could not be deleted.");
      }
      onCommentRemoved(commentId);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : "The comment could not be deleted.",
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="comments-card" aria-labelledby="comments-heading">
      <div className="comments-head">
        <div>
          <h2 id="comments-heading" className="comments-title">
            Comments
            <span className="count-badge">{comments.length}</span>
          </h2>
          <p className="comments-sub">
            Leave feedback at the exact moment it matters — attach a timestamp and click it to jump
            straight there.
          </p>
        </div>
      </div>

      <form className="composer" onSubmit={handleSubmit}>
        <div className="composer-avatar" aria-hidden="true">
          {getInitials(author || "You")}
        </div>
        <div className="composer-main">
          <label className="sr-only" htmlFor="comment-body">
            Add a comment
          </label>
          <textarea
            id="comment-body"
            className="composer-input"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder="Add a comment, question or note…"
            rows={3}
            maxLength={2000}
          />
          <div className="composer-footer">
            <div className="composer-tools">
              {canAttachTimestamp ? (
                <button
                  type="button"
                  className={`timestamp-chip${attachTimestamp ? " is-active" : ""}`}
                  aria-pressed={attachTimestamp}
                  onClick={() => setAttachTimestamp((current) => !current)}
                  title={
                    attachTimestamp
                      ? "Timestamp attached — click to post without it"
                      : "Click to attach the current playback time"
                  }
                >
                  <Clock size={14} aria-hidden="true" />
                  at {formatDuration(currentTimeMs)}
                </button>
              ) : null}
              <label className="author-field">
                <span className="author-label">Comment as</span>
                <input
                  type="text"
                  value={author}
                  onChange={(event) => handleAuthorChange(event.target.value)}
                  placeholder="Your name"
                  maxLength={60}
                  aria-label="Comment as"
                />
              </label>
            </div>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={!body.trim() || posting}
            >
              {posting ? (
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
              ) : (
                <Send size={15} aria-hidden="true" />
              )}
              {posting ? "Posting…" : "Post comment"}
            </button>
          </div>
        </div>
      </form>

      {error ? (
        <p className="form-error comments-error" role="alert">
          {error}
        </p>
      ) : null}

      {sortedComments.length === 0 ? (
        <div className="comments-empty">
          <span className="comments-empty-icon" aria-hidden="true">
            <MessageCircle size={20} />
          </span>
          <div>
            <p className="comments-empty-title">No comments yet</p>
            <p className="comments-empty-text">
              Start the conversation — ask a question or leave a note for a specific moment.
            </p>
          </div>
        </div>
      ) : (
        <ul className="comment-list">
          {sortedComments.map((comment) => {
            const tone = toneForAuthor(comment.author);
            const isDeleting = deletingId === comment.id;
            return (
              <li key={comment.id} className="comment">
                <div className={`comment-avatar tone-${tone}`} aria-hidden="true">
                  {getInitials(comment.author)}
                </div>
                <div className="comment-content">
                  <div className="comment-header">
                    <span className="comment-author">{comment.author}</span>
                    <time className="comment-date" dateTime={comment.createdAt} suppressHydrationWarning>
                      {formatRelativeDate(comment.createdAt)}
                    </time>
                    {comment.timestampMs !== null ? (
                      <button
                        type="button"
                        className="comment-time"
                        onClick={() => {
                          if (comment.timestampMs !== null) onSeek(comment.timestampMs);
                        }}
                        title={`Jump to ${formatDuration(comment.timestampMs)}`}
                      >
                        <Clock size={13} aria-hidden="true" />
                        {formatDuration(comment.timestampMs)}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="comment-delete"
                      aria-label={`Delete comment by ${comment.author}`}
                      title="Delete comment"
                      disabled={isDeleting}
                      onClick={() => void handleDelete(comment.id)}
                    >
                      {isDeleting ? (
                        <LoaderCircle size={15} className="spin" aria-hidden="true" />
                      ) : (
                        <Trash2 size={15} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <p className="comment-body">{comment.body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
