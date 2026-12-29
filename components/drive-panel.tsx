"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  CircleAlert,
  Cloud,
  CloudOff,
  HardDrive,
  LoaderCircle,
  RefreshCw,
  X,
} from "lucide-react";
import type { DriveNotice } from "@/lib/drive-notices";
import type { DriveStatus } from "@/lib/types";

type DrivePanelProps = {
  initialStatus: DriveStatus;
  initialNotice: DriveNotice | null;
  nextPath?: string;
  /** Practice keeps working without Drive, so its copy shouldn't say recording is blocked. */
  purpose?: "library" | "practice";
};

function setupTextFor(status: DriveStatus): string {
  const needsOAuth = status.missingSetup.includes("google_oauth");
  const needsKey = status.missingSetup.includes("token_key");
  if (needsOAuth && needsKey) {
    return "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, enable the Google Drive API and register the Drive callback URI in Google Cloud, and set CLIPNEST_TOKEN_KEY to a random 32-byte base64 key (for example: openssl rand -base64 32). Restart Clipnest after editing .env.local.";
  }
  if (needsOAuth) {
    return "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, enable the Google Drive API and register the Drive callback URI in Google Cloud, then restart Clipnest.";
  }
  return "Set CLIPNEST_TOKEN_KEY to a random 32-byte base64 key (for example: openssl rand -base64 32), then restart Clipnest.";
}

export function DrivePanel({
  initialStatus,
  initialNotice,
  nextPath = "/",
  purpose = "library",
}: DrivePanelProps) {
  const isPractice = purpose === "practice";
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [notice, setNotice] = useState<DriveNotice | null>(initialNotice);
  const [retrying, setRetrying] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const previousState = useRef(initialStatus.migration.state);

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  const fetchStatus = useCallback(async (): Promise<DriveStatus | null> => {
    try {
      const response = await fetch("/api/drive/status", { cache: "no-store" });
      if (!response.ok) return null;
      const payload = (await response.json()) as { drive?: DriveStatus };
      if (!payload.drive) return null;
      setStatus(payload.drive);
      return payload.drive;
    } catch {
      return null;
    }
  }, []);

  const migrationActive = status.connected && status.migration.state === "running";

  useEffect(() => {
    if (!migrationActive) return;
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [migrationActive, fetchStatus]);

  useEffect(() => {
    const state = status.migration.state;
    if (previousState.current === state) return;
    previousState.current = state;
    if (state === "completed" || state === "error") {
      // Refresh the server-rendered library so cards pick up their new storage location.
      router.refresh();
    }
  }, [status.migration.state, router]);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    setActionError(null);
    try {
      const response = await fetch("/api/drive/migrate", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as {
        drive?: DriveStatus;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error || "Could not restart moving your recordings.");
      }
      if (payload.drive) {
        previousState.current = payload.drive.migration.state;
        setStatus(payload.drive);
      } else {
        await fetchStatus();
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not restart moving your recordings.",
      );
    } finally {
      setRetrying(false);
    }
  };

  const { migration } = status;
  const connectHref = `/api/auth/google/drive?next=${encodeURIComponent(nextPath)}`;
  const total = migration.total;
  const moved = migration.driveVideos;
  const existingLocal = migration.localVideos;
  const progressPercent = total === 0 ? 100 : Math.min(100, Math.round((moved / total) * 100));

  let title: string;
  let text: ReactNode;
  if (status.needsReconnect) {
    title = "Reconnect Google Drive";
    text = (
      <>
        Clipnest can&apos;t reach your Google Drive right now, so recordings stored there won&apos;t
        play or save until you reconnect
        {status.googleEmail ? ` (${status.googleEmail})` : ""}.{" "}
        {isPractice
          ? "New practice answers are saved on this server until you reconnect."
          : "New recordings are saved on this server until you reconnect."}
        {existingLocal > 0
          ? ` ${existingLocal} ${existingLocal === 1 ? "recording is" : "recordings are"} still safely on this server and will move once you reconnect.`
          : ""}
        {!status.configured ? ` ${setupTextFor(status)}` : ""}
      </>
    );
  } else if (status.connected) {
    title = "Google Drive connected";
    text = (
      <>
        {status.googleEmail ? (
          <>
            Signed in as <strong>{status.googleEmail}</strong>.{" "}
          </>
        ) : null}
        {isPractice ? "New practice answers" : "New recordings"} are saved to a private “Clipnest”
        folder in this Google Drive. Playback, downloads and thumbnails still go through Clipnest
        and stay private to your account.
      </>
    );
  } else if (!status.configured) {
    title = "Google Drive isn't configured yet";
    text = (
      <>
        {isPractice
          ? "Practice answers are saved privately on this server. To also keep them in your own Google Drive, this server is missing some setup:"
          : "New recordings are saved privately on this server. To also keep them in your own Google Drive, this server is missing some setup:"}{" "}
        {setupTextFor(status)}
        {existingLocal > 0
          ? ` ${existingLocal} existing ${existingLocal === 1 ? "recording stays" : "recordings stay"} on this server until Drive is available.`
          : ""}
      </>
    );
  } else {
    title = isPractice
      ? "Connect Google Drive to sync answers"
      : "Connect Google Drive to sync recordings";
    text = (
      <>
        {isPractice
          ? "Practice works without Google Drive — answers are saved privately on this server. Connect once and Clipnest creates a private “Clipnest” folder in your Drive and moves your answers there automatically."
          : "Recording works without Google Drive — new recordings are saved privately on this server. Connect once and Clipnest creates a private “Clipnest” folder in your Drive and moves your recordings there automatically."}
        {existingLocal > 0
          ? ` Your ${existingLocal} existing ${existingLocal === 1 ? "recording" : "recordings"} will be moved to Google Drive automatically.`
          : ""}
      </>
    );
  }

  return (
    <section
      className={`drive-panel card${status.connected ? " is-connected" : ""}${
        status.needsReconnect ? " is-warning" : ""
      }`}
      aria-labelledby="drive-panel-heading"
    >
      <div className="drive-panel-main">
        <span className="drive-panel-icon" aria-hidden="true">
          {status.connected ? (
            <Cloud size={22} />
          ) : status.needsReconnect ? (
            <CloudOff size={22} />
          ) : (
            <HardDrive size={22} />
          )}
        </span>
        <div className="drive-panel-copy">
          <div className="drive-panel-head">
            <div>
              <p className="drive-panel-kicker">Storage</p>
              <h2 id="drive-panel-heading" className="drive-panel-title">
                {title}
              </h2>
            </div>
            {status.connected ? (
              <span className="drive-badge is-connected">
                <span className="drive-badge-dot" aria-hidden="true" />
                Connected
              </span>
            ) : status.needsReconnect ? (
              <span className="drive-badge is-warning">Reconnect needed</span>
            ) : null}
          </div>
          <p className="drive-panel-text">{text}</p>

          {status.connected && migration.state === "running" ? (
            <div className="drive-progress" role="status" aria-live="polite">
              <div className="drive-progress-head">
                <span>
                  <LoaderCircle size={14} className="spin" aria-hidden="true" />
                  {total === 0
                    ? "Preparing your Google Drive…"
                    : `Moving your existing recordings to Google Drive… ${moved} of ${total}`}
                </span>
                <strong>{progressPercent}%</strong>
              </div>
              <div
                className="drive-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={Math.max(total, 1)}
                aria-valuenow={moved}
                aria-label="Moving recordings to Google Drive"
              >
                <span style={{ width: `${progressPercent}%` }} />
              </div>
            </div>
          ) : null}

          {status.connected && migration.state === "error" ? (
            <div className="drive-migration is-error" role="alert">
              <p>
                <CircleAlert size={15} aria-hidden="true" />
                <span>
                  {migration.error ?? "Some recordings couldn't be moved to Google Drive."}
                </span>
              </p>
              <p className="drive-migration-count">
                {moved} of {total} {total === 1 ? "recording is" : "recordings are"} in Google Drive
                now.
              </p>
            </div>
          ) : null}

          {status.connected && migration.state === "completed" ? (
            <p className="drive-migration is-done">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>
                {total === 0
                  ? "Your Google Drive is ready for your first recording."
                  : `All ${total} ${total === 1 ? "recording is" : "recordings are"} stored in your Google Drive.`}
              </span>
            </p>
          ) : null}
        </div>
      </div>

      {(!status.connected && status.configured) ||
      (status.connected && migration.state === "error") ? (
        <div className="drive-panel-actions">
          {!status.connected && status.configured ? (
            <a href={connectHref} className="btn btn-primary">
              <Cloud size={17} aria-hidden="true" />
              {status.needsReconnect ? "Reconnect Google Drive" : "Connect Google Drive"}
            </a>
          ) : null}
          {status.connected && migration.state === "error" ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleRetry()}
              disabled={retrying}
            >
              {retrying ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={16} aria-hidden="true" />
              )}
              {retrying ? "Retrying…" : "Retry moving recordings"}
            </button>
          ) : null}
        </div>
      ) : null}

      {notice ? (
        <div
          className={`alert ${notice.tone === "success" ? "alert-success" : "alert-error"} drive-panel-alert`}
          role={notice.tone === "success" ? "status" : "alert"}
        >
          {notice.tone === "success" ? (
            <CheckCircle2 size={18} aria-hidden="true" />
          ) : (
            <CircleAlert size={18} aria-hidden="true" />
          )}
          <p>{notice.text}</p>
          <button
            type="button"
            className="drive-alert-close"
            aria-label="Dismiss message"
            onClick={() => setNotice(null)}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {actionError ? (
        <div className="alert alert-error drive-panel-alert" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{actionError}</p>
        </div>
      ) : null}
    </section>
  );
}
