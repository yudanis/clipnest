"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  Check,
  CheckCircle2,
  CircleAlert,
  Cloud,
  HardDrive,
  Info,
  LoaderCircle,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Square,
  Video,
} from "lucide-react";
import fixWebmDuration from "fix-webm-duration";
import { formatBytes, formatDuration } from "@/lib/format";
import {
  createThumbnail,
  describeMediaError,
  pickRecorderMimeType,
} from "@/lib/media";
import { PRACTICE_MAX_SECONDS } from "@/lib/practice-content";
import type { InterviewQuestion } from "@/lib/types";

type PracticePhase =
  | "idle"
  | "starting"
  | "preview"
  | "recording"
  | "paused"
  | "stopping"
  | "review"
  | "saving";

type RecordedClip = {
  blob: Blob;
  url: string;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
};

type PracticeRecorderProps = {
  question: Pick<
    InterviewQuestion,
    "id" | "slug" | "title" | "prompt" | "timeGuideSeconds"
  >;
  driveReady: boolean;
  driveEmail: string | null;
  nextPath: string;
};

const LIVE_PHASES: PracticePhase[] = ["preview", "recording", "paused", "stopping"];
const COUNTING_PHASES: PracticePhase[] = ["recording", "paused", "stopping"];

export function PracticeRecorder({
  question,
  driveReady,
  driveEmail,
  nextPath,
}: PracticeRecorderProps) {
  const router = useRouter();

  const [phase, setPhase] = useState<PracticePhase>("idle");
  const phaseRef = useRef<PracticePhase>("idle");
  const updatePhase = useCallback((next: PracticePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [muted, setMuted] = useState(false);
  const [recorded, setRecorded] = useState<RecordedClip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveNeedsDrive, setSaveNeedsDrive] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordedUrlRef = useRef<string | null>(null);
  const startedAtRef = useRef(0);
  const pausedAtRef = useRef<number | null>(null);
  const pausedTotalRef = useRef(0);
  const finalDurationRef = useRef(0);
  const unmountedRef = useRef(false);

  const getElapsedMs = useCallback(() => {
    const now = pausedAtRef.current ?? performance.now();
    return Math.max(0, now - startedAtRef.current - pausedTotalRef.current);
  }, []);

  const releaseStream = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    setLiveStream(null);
  }, []);

  const clearRecorded = useCallback(() => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = null;
    }
    chunksRef.current = [];
    recorderRef.current = null;
    setRecorded(null);
    setElapsedMs(0);
  }, []);

  /* ------------------------------------------------------------------ cleanup */

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch {
          // Already stopped.
        }
      }
      const stream = streamRef.current;
      streamRef.current = null;
      stream?.getTracks().forEach((track) => track.stop());
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const current = phaseRef.current;
      if (
        current === "recording" ||
        current === "paused" ||
        current === "stopping" ||
        current === "saving"
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // Attach the camera/microphone stream to the preview element whenever it is on screen.
  useEffect(() => {
    const element = previewVideoRef.current;
    if (!element) return;
    if (liveStream) {
      if (element.srcObject !== liveStream) element.srcObject = liveStream;
      void element.play().catch(() => undefined);
    } else {
      element.srcObject = null;
    }
  }, [liveStream, phase]);

  /* ------------------------------------------------------------- start camera */

  const enableMedia = useCallback(async () => {
    setError(null);
    setSaveNeedsDrive(false);
    if (
      typeof navigator === "undefined" ||
      typeof navigator.mediaDevices?.getUserMedia !== "function" ||
      typeof MediaRecorder === "undefined"
    ) {
      setError(
        "Recording isn't supported in this browser. Try a recent version of Chrome, Edge, Firefox or Safari.",
      );
      updatePhase("idle");
      return;
    }

    updatePhase("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (unmountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      if (stream.getAudioTracks().length === 0) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error(
          "No microphone was found. Connect a microphone and allow access, then try again.",
        );
      }

      streamRef.current = stream;
      setLiveStream(stream);
      setMuted(false);
      setElapsedMs(0);
      updatePhase("preview");
    } catch (mediaError) {
      if (unmountedRef.current) return;
      const constraint =
        typeof mediaError === "object" && mediaError !== null && "constraint" in mediaError
          ? String((mediaError as { constraint?: unknown }).constraint ?? "")
          : "";
      const subject = constraint.toLowerCase().includes("audio") ? "microphone" : "camera";
      setError(describeMediaError(mediaError, subject));
      updatePhase("idle");
    }
  }, [updatePhase]);

  const handleEnableMedia = () => {
    if (phaseRef.current !== "idle") return;
    void enableMedia();
  };

  const handleCancelPreview = () => {
    if (phaseRef.current !== "preview") return;
    releaseStream();
    setElapsedMs(0);
    setError(null);
    updatePhase("idle");
  };

  /* -------------------------------------------------------------- record/stop */

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    const current = phaseRef.current;
    if (!recorder || (current !== "recording" && current !== "paused")) return;

    finalDurationRef.current = Math.max(1, getElapsedMs());
    setElapsedMs(finalDurationRef.current);
    updatePhase("stopping");
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch {
      recorderRef.current = null;
      releaseStream();
      setError("The recording could not be finished. Please try again.");
      updatePhase("idle");
    }
  }, [getElapsedMs, releaseStream, updatePhase]);

  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;

  useEffect(() => {
    if (phase !== "recording" && phase !== "paused") return;
    const tick = () => {
      const elapsed = getElapsedMs();
      setElapsedMs(elapsed);
      if (phaseRef.current === "recording" && elapsed >= PRACTICE_MAX_SECONDS * 1000) {
        stopRecordingRef.current();
      }
    };
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [phase, getElapsedMs]);

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (phaseRef.current !== "preview" || !stream) return;
    setError(null);
    setSaveNeedsDrive(false);

    const mimeType = pickRecorderMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: 4_000_000,
            audioBitsPerSecond: 128_000,
          })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        setError("Recording isn't supported in this browser. Try a recent version of Chrome or Firefox.");
        return;
      }
    }

    chunksRef.current = [];
    recorderRef.current = recorder;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
    };

    recorder.onerror = () => {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      recorderRef.current = null;
      chunksRef.current = [];
      releaseStream();
      if (unmountedRef.current) return;
      setError("The recording stopped unexpectedly. Please try again.");
      updatePhase("idle");
    };

    recorder.onstop = async () => {
      const chunks = chunksRef.current;
      chunksRef.current = [];
      const rawType = chunks[0]?.type || recorder.mimeType || mimeType || "video/webm";
      const durationMs = Math.max(1, finalDurationRef.current || getElapsedMs());

      releaseStream();
      if (unmountedRef.current) return;

      let blob = new Blob(chunks, { type: rawType });
      if (blob.size === 0) {
        recorderRef.current = null;
        setError("That recording came back empty. Let's try again.");
        updatePhase("idle");
        return;
      }

      // MediaRecorder WebM files lack duration metadata, which makes players treat them as
      // live streams. Patch the header so scrubbing and the native controls behave.
      if (rawType.toLowerCase().includes("webm")) {
        try {
          const fixed = await fixWebmDuration(blob, durationMs, { logger: false });
          if (fixed.size > 0) blob = fixed.type ? fixed : new Blob([fixed], { type: rawType });
        } catch {
          // The original blob is still playable; only the duration hint is missing.
        }
      }
      if (unmountedRef.current) return;

      if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
      const url = URL.createObjectURL(blob);
      recordedUrlRef.current = url;
      recorderRef.current = null;
      setRecorded({
        blob,
        url,
        mimeType: blob.type || rawType,
        durationMs,
        sizeBytes: blob.size,
      });
      setElapsedMs(durationMs);
      setError(null);
      setSaveNeedsDrive(false);
      updatePhase("review");
    };

    startedAtRef.current = performance.now();
    pausedAtRef.current = null;
    pausedTotalRef.current = 0;
    finalDurationRef.current = 0;
    setElapsedMs(0);
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
    recorder.start(1000);
    updatePhase("recording");
  };

  const handleTogglePause = () => {
    const recorder = recorderRef.current;
    const current = phaseRef.current;
    if (!recorder || current === "stopping") return;

    if (current === "recording") {
      try {
        recorder.pause();
      } catch {
        return;
      }
      pausedAtRef.current = performance.now();
      setElapsedMs(getElapsedMs());
      updatePhase("paused");
    } else if (current === "paused") {
      try {
        recorder.resume();
      } catch {
        return;
      }
      if (pausedAtRef.current !== null) {
        pausedTotalRef.current += performance.now() - pausedAtRef.current;
        pausedAtRef.current = null;
      }
      updatePhase("recording");
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  const handleRecordAgain = () => {
    if (phaseRef.current !== "review") return;
    clearRecorded();
    setError(null);
    setSaveNeedsDrive(false);
    void enableMedia();
  };

  /* -------------------------------------------------------------------- save */

  const handleSave = async () => {
    if (!recorded || phaseRef.current !== "review") return;
    updatePhase("saving");
    setError(null);
    setSaveNeedsDrive(false);

    try {
      let thumbnail: Blob | null = null;
      try {
        thumbnail = await createThumbnail(recorded.blob, recorded.durationMs);
      } catch {
        thumbnail = null;
      }

      const response = await fetch("/api/practice/answers", {
        method: "POST",
        headers: {
          "Content-Type": recorded.mimeType,
          "x-question-slug": encodeURIComponent(question.slug),
          "x-video-duration-ms": String(recorded.durationMs),
        },
        body: recorded.blob,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        answer?: { id: string; videoId: string };
        error?: string;
        code?: string;
      };
      if (!response.ok || !payload.answer) {
        if (payload.code === "needs_reconnect" || payload.code === "not_connected") {
          setSaveNeedsDrive(true);
        }
        throw new Error(
          payload.error || "The practice attempt could not be saved. Please try again.",
        );
      }

      if (thumbnail) {
        try {
          await fetch(`/api/videos/${payload.answer.videoId}/thumbnail`, {
            method: "POST",
            headers: { "Content-Type": "image/jpeg" },
            body: thumbnail,
          });
        } catch {
          // A missing poster frame is non-fatal; the attempt page shows a plain player.
        }
      }

      router.push(`/practice/answers/${payload.answer.id}`);
      router.refresh();
    } catch (saveError) {
      if (unmountedRef.current) return;
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The practice attempt could not be saved. Please try again.",
      );
      updatePhase("review");
    }
  };

  /* -------------------------------------------------------------------- view */

  const guideMs = question.timeGuideSeconds * 1000;
  const guideLabel = formatDuration(guideMs);
  const progressPercent = Math.min(100, Math.round((elapsedMs / guideMs) * 100));
  const overGuide = elapsedMs > guideMs;
  const showLiveVideo = Boolean(liveStream) && LIVE_PHASES.includes(phase);
  const showReview = (phase === "review" || phase === "saving") && Boolean(recorded);
  const saving = phase === "saving";
  const savingLabel = driveReady ? "Saving to Google Drive…" : "Saving…";

  return (
    <section className="practice-recorder card" aria-labelledby="practice-recorder-heading">
      <div className="practice-recorder-head">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Your answer
          </p>
          <h2 id="practice-recorder-heading" className="practice-recorder-title">
            Record it like the real thing
          </h2>
        </div>
        <span className="practice-guide-pill">
          <Camera size={15} aria-hidden="true" />
          Aim for {guideLabel}
        </span>
      </div>

      <div className="studio-stage practice-stage">
        {phase === "idle" ? (
          <div className="stage-placeholder">
            <span className="stage-placeholder-icon" aria-hidden="true">
              <Video size={26} />
            </span>
            <p>Your camera preview will appear here</p>
            <span>
              Allow camera and microphone access, then answer the question out loud as if you were
              in the interview.
            </span>
          </div>
        ) : null}

        {phase === "starting" ? (
          <div className="stage-requesting" role="status">
            <span className="stage-requesting-icon" aria-hidden="true">
              <LoaderCircle size={26} className="spin" />
            </span>
            <p>Waiting for camera and microphone…</p>
            <span>Approve the browser prompt to continue.</span>
          </div>
        ) : null}

        {showLiveVideo ? (
          <>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video
              ref={previewVideoRef}
              className="stage-live-video is-camera"
              muted
              playsInline
              autoPlay
              aria-label="Camera preview"
            />
            <div className="rec-hud">
              {phase === "preview" ? (
                <span className="rec-pill">Camera ready</span>
              ) : (
                <>
                  <span className={`rec-pill${phase === "paused" ? " is-paused" : ""}`}>
                    <span className="rec-pill-dot" aria-hidden="true" />
                    {phase === "paused"
                      ? "Paused"
                      : phase === "stopping"
                        ? "Finishing"
                        : "Recording"}
                  </span>
                  <span className="rec-timer" aria-live="off">
                    {formatDuration(elapsedMs)}
                  </span>
                </>
              )}
            </div>
            {phase === "paused" ? (
              <div className="rec-paused-overlay" role="status">
                <Pause size={20} fill="currentColor" aria-hidden="true" />
                Recording paused
              </div>
            ) : null}
            {COUNTING_PHASES.includes(phase) ? (
              <div className="rec-controls" role="group" aria-label="Recording controls">
                <button
                  type="button"
                  className={`rec-ctrl${muted ? " is-muted" : ""}`}
                  onClick={handleToggleMute}
                  aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                  title={muted ? "Unmute microphone" : "Mute microphone"}
                  disabled={phase === "stopping"}
                >
                  {muted ? <MicOff size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="rec-ctrl rec-ctrl-main"
                  onClick={handleTogglePause}
                  aria-label={phase === "paused" ? "Resume recording" : "Pause recording"}
                  title={phase === "paused" ? "Resume recording" : "Pause recording"}
                  disabled={phase === "stopping"}
                >
                  {phase === "paused" ? (
                    <Play size={22} fill="currentColor" aria-hidden="true" />
                  ) : (
                    <Pause size={22} fill="currentColor" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  className="rec-stop"
                  onClick={stopRecording}
                  disabled={phase === "stopping"}
                  aria-label="Stop recording"
                >
                  <span className="rec-stop-icon" aria-hidden="true">
                    {phase === "stopping" ? (
                      <LoaderCircle size={16} className="spin" />
                    ) : (
                      <Square size={15} fill="currentColor" />
                    )}
                  </span>
                  <span>{phase === "stopping" ? "Finishing…" : "Stop"}</span>
                </button>
              </div>
            ) : null}
          </>
        ) : null}

        {showReview && recorded ? (
          <>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video
              className="stage-review-video"
              src={recorded.url}
              controls
              playsInline
              preload="metadata"
              aria-label="Recorded practice answer"
            />
            <span className="review-ribbon">
              <CheckCircle2 size={15} aria-hidden="true" />
              {saving ? savingLabel : "Watch it back before saving"}
            </span>
          </>
        ) : null}
      </div>

      {COUNTING_PHASES.includes(phase) ? (
        <div className="practice-progress-wrap">
          <div className="practice-progress" aria-hidden="true">
            <span
              className={overGuide ? "is-over" : undefined}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="practice-progress-label" aria-live="polite">
            {overGuide
              ? `${formatDuration(elapsedMs - guideMs)} past the suggested ${guideLabel} — wrap up whenever you're ready.`
              : `${formatDuration(elapsedMs)} of a suggested ${guideLabel}. Stops automatically at ${formatDuration(PRACTICE_MAX_SECONDS * 1000)}.`}
          </p>
        </div>
      ) : null}

      {phase === "idle" ? (
        <div className="practice-recorder-actions">
          <button type="button" className="btn btn-primary btn-lg" onClick={handleEnableMedia}>
            <Video size={19} aria-hidden="true" />
            Turn on camera &amp; microphone
          </button>
          <p className="practice-recorder-hint">
            <Info size={15} aria-hidden="true" />
            <span>
              Clipnest asks for camera and microphone access once. Nothing is recorded until you
              press <strong>Start recording</strong>.
            </span>
          </p>
        </div>
      ) : null}

      {phase === "preview" ? (
        <div className="practice-recorder-actions">
          <div className="practice-recorder-buttons">
            <button type="button" className="btn btn-primary btn-lg" onClick={handleStartRecording}>
              <span className="practice-record-dot" aria-hidden="true" />
              Start recording
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={handleCancelPreview}>
              Cancel
            </button>
          </div>
          <p className="practice-recorder-hint">
            <Info size={15} aria-hidden="true" />
            <span>
              Suggested length: {guideLabel}. You can pause, mute or stop at any time — the answer
              stops on its own at {formatDuration(PRACTICE_MAX_SECONDS * 1000)}.
            </span>
          </p>
        </div>
      ) : null}

      {showReview && recorded ? (
        <div className="practice-review-panel">
          <div className="review-meta">
            <span>
              <Play size={15} aria-hidden="true" />
              {formatDuration(recorded.durationMs)}
            </span>
            <span>
              <Cloud size={15} aria-hidden="true" />
              {formatBytes(recorded.sizeBytes)}
            </span>
            <span>
              <Mic size={15} aria-hidden="true" />
              {recorded.mimeType.includes("mp4") ? "MP4" : "WebM"}
            </span>
          </div>

          <p className="save-destination">
            {driveReady ? (
              <Cloud size={15} aria-hidden="true" />
            ) : (
              <HardDrive size={15} aria-hidden="true" />
            )}
            <span>
              {driveReady ? (
                <>
                  Saves to your Google Drive{driveEmail ? ` (${driveEmail})` : ""} after a quick
                  compression pass. You can save another attempt whenever you like.
                </>
              ) : (
                <>
                  Saved privately on this server after a quick compression pass. When you connect
                  Google Drive, Clipnest moves your answers into your Drive automatically.
                </>
              )}
            </span>
          </p>

          {error ? (
            <div className="form-error" role="alert">
              <p>{error}</p>
              {saveNeedsDrive ? (
                <a
                  className="btn btn-secondary btn-sm save-reconnect-link"
                  href={`/api/auth/google/drive?next=${encodeURIComponent(nextPath)}`}
                >
                  <Cloud size={15} aria-hidden="true" />
                  Reconnect Google Drive
                </a>
              ) : null}
            </div>
          ) : null}

          <div className="practice-recorder-buttons">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? (
                <LoaderCircle size={19} className="spin" aria-hidden="true" />
              ) : (
                <Check size={19} aria-hidden="true" />
              )}
              {saving ? savingLabel : "Save attempt"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              onClick={handleRecordAgain}
              disabled={saving}
            >
              <RotateCcw size={17} aria-hidden="true" />
              Record again
            </button>
          </div>
          {saving ? (
            <p className="practice-recorder-hint">
              <LoaderCircle size={15} className="spin" aria-hidden="true" />
              <span>
                {driveReady
                  ? "Compressing and uploading your answer — keep this tab open for a moment."
                  : "Compressing and saving your answer — keep this tab open for a moment."}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}

      {error && !showReview ? (
        <div className="alert alert-error" role="alert">
          <CircleAlert size={17} aria-hidden="true" />
          <div className="alert-content">
            <p>{error}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
