"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Cloud,
  Clock,
  Film,
  HardDrive,
  Info,
  LoaderCircle,
  Mic,
  MicOff,
  Monitor,
  MonitorPlay,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Sparkles,
  Square,
} from "lucide-react";
import fixWebmDuration from "fix-webm-duration";
import { formatBytes, formatDuration } from "@/lib/format";
import {
  createPrimedAudioContext,
  createScreenCameraCompositor,
  createThumbnail,
  describeMediaError,
  mixAudioStreams,
  pickRecorderMimeType,
  type BubblePosition,
  type RecordingMode,
  type ScreenCameraCompositor,
} from "@/lib/media";
import { MicLevelMeter, type MicSignal } from "./mic-level-meter";

type Phase = "setup" | "starting" | "recording" | "paused" | "stopping" | "review";

type RecordedClip = {
  blob: Blob;
  url: string;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
};

type PreviewErrors = {
  camera?: string;
  microphone?: string;
};

type ScreenEndedListener = {
  track: MediaStreamTrack;
  handler: () => void;
};

const MODE_LABELS: Record<RecordingMode, string> = {
  "screen-camera": "Screen + camera",
  screen: "Screen",
  camera: "Camera",
};

class SilentStartError extends Error {}

function StageMock() {
  return (
    <div className="stage-mock" aria-hidden="true">
      <span className="mock-blob mock-blob-one" />
      <span className="mock-blob mock-blob-two" />
      <div className="mock-window">
        <div className="mock-window-bar">
          <span className="mock-dot" />
          <span className="mock-dot" />
          <span className="mock-dot" />
          <span className="mock-address" />
        </div>
        <div className="mock-window-body">
          <div className="mock-sidebar">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div className="mock-content">
            <span className="mock-title" />
            <span className="mock-subtitle" />
            <div className="mock-tiles">
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type RecordStudioProps = {
  driveReady: boolean;
  driveEmail: string | null;
  /** Optional storage panel shown under the header when Drive isn't connected. */
  storageNotice?: ReactNode;
};

export function RecordStudio({ driveReady, driveEmail, storageNotice }: RecordStudioProps) {
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>("setup");
  const phaseRef = useRef<Phase>("setup");
  phaseRef.current = phase;

  const [mode, setMode] = useState<RecordingMode>("screen-camera");
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [bubblePos, setBubblePos] = useState<BubblePosition>("left");

  const [supported, setSupported] = useState(true);
  const [screenSupported, setScreenSupported] = useState(true);
  const [supportChecked, setSupportChecked] = useState(false);

  const [camStream, setCamStream] = useState<MediaStream | null>(null);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [audioInputs, setAudioInputs] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedMicId, setSelectedMicId] = useState("default");
  const [micSignal, setMicSignal] = useState<MicSignal>("unknown");
  const [previewErrors, setPreviewErrors] = useState<PreviewErrors>({});
  const [flowError, setFlowError] = useState<string | null>(null);

  const [elapsedMs, setElapsedMs] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [compositorActive, setCompositorActive] = useState(false);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);

  const [recorded, setRecorded] = useState<RecordedClip | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNeedsDrive, setSaveNeedsDrive] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const setupCamVideoRef = useRef<HTMLVideoElement>(null);
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const camStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const selectedMicIdRef = useRef("default");
  const camRequestRef = useRef<Promise<MediaStream | null> | null>(null);
  const micRequestRef = useRef<Promise<MediaStream | null> | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const compositorRef = useRef<ScreenCameraCompositor | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const screenEndedRef = useRef<ScreenEndedListener | null>(null);
  const recordedUrlRef = useRef<string | null>(null);

  const startedAtRef = useRef(0);
  const pausedAtRef = useRef<number | null>(null);
  const pausedTotalRef = useRef(0);
  const finalDurationRef = useRef(0);

  const unmountedRef = useRef(false);
  const needsCameraRef = useRef(true);
  const needsMicRef = useRef(true);

  const needsCamera = mode === "camera" || (mode === "screen-camera" && cameraOn);
  const needsMic = micOn;
  needsCameraRef.current = needsCamera;
  needsMicRef.current = needsMic;
  selectedMicIdRef.current = selectedMicId;

  const defaultAudioInput = audioInputs.find((device) => device.deviceId === "default");
  const explicitAudioInputs = audioInputs.filter(
    (device) => device.deviceId !== "default" && device.deviceId !== "",
  );
  const micOptions = [
    {
      value: "default",
      label: defaultAudioInput?.label || "System default microphone",
    },
    ...explicitAudioInputs.map((device) => ({
      value: device.deviceId,
      label: device.label || "Microphone",
    })),
  ];

  const isLivePhase = phase === "recording" || phase === "paused" || phase === "stopping";
  const isReviewPhase = phase === "review";
  const step = phase === "setup" || phase === "starting" ? 1 : phase === "review" ? 3 : 2;

  /* ---------------------------------------------------------------- support */

  useEffect(() => {
    const hasCapture =
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function" &&
      typeof window.MediaRecorder !== "undefined";
    const hasScreen =
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getDisplayMedia === "function";
    setSupported(hasCapture);
    setScreenSupported(hasScreen);
    setSupportChecked(true);
    if (hasCapture && !hasScreen) setMode("camera");
  }, []);

  /* --------------------------------------------------------- preview streams */

  const releaseCamera = useCallback(() => {
    const stream = camStreamRef.current;
    camStreamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    setCamStream(null);
    setPreviewErrors((previous) =>
      previous.camera ? { ...previous, camera: undefined } : previous,
    );
  }, []);

  const releaseMicrophone = useCallback(() => {
    const stream = micStreamRef.current;
    micStreamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    setMicStream(null);
    setMicSignal("unknown");
    setPreviewErrors((previous) =>
      previous.microphone ? { ...previous, microphone: undefined } : previous,
    );
  }, []);

  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices
        .filter((device) => device.kind === "audioinput" && device.deviceId)
        .map((device) => ({
          deviceId: device.deviceId,
          label: device.label || "Microphone",
        }));
      if (unmountedRef.current) return;
      setAudioInputs(inputs);

      const selected = selectedMicIdRef.current;
      if (selected !== "default" && !inputs.some((device) => device.deviceId === selected)) {
        selectedMicIdRef.current = "default";
        setSelectedMicId("default");
        if (phaseRef.current === "setup") releaseMicrophone();
      }
    } catch {
      // Enumerating devices is a convenience; recording still works without the list.
    }
  }, [releaseMicrophone]);

  const ensureCamera = useCallback((): Promise<MediaStream | null> => {
    const existing = camStreamRef.current;
    if (existing && existing.getVideoTracks().some((track) => track.readyState === "live")) {
      return Promise.resolve(existing);
    }
    if (camRequestRef.current) return camRequestRef.current;

    const request = (async (): Promise<MediaStream | null> => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new DOMException("Camera capture is unavailable.", "NotSupportedError");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
        if (unmountedRef.current || !needsCameraRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return null;
        }
        camStreamRef.current = stream;
        setCamStream(stream);
        setPreviewErrors((previous) =>
          previous.camera ? { ...previous, camera: undefined } : previous,
        );
        return stream;
      } catch (error) {
        if (!unmountedRef.current) {
          setPreviewErrors((previous) => ({
            ...previous,
            camera: describeMediaError(error, "camera"),
          }));
        }
        return null;
      } finally {
        camRequestRef.current = null;
      }
    })();

    camRequestRef.current = request;
    return request;
  }, []);

  const ensureMicrophone = useCallback((): Promise<MediaStream | null> => {
    const existing = micStreamRef.current;
    if (existing && existing.getAudioTracks().some((track) => track.readyState === "live")) {
      return Promise.resolve(existing);
    }
    if (micRequestRef.current) return micRequestRef.current;

    const request = (async (): Promise<MediaStream | null> => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new DOMException("Microphone capture is unavailable.", "NotSupportedError");
        }

        const buildConstraints = (deviceId: string): MediaTrackConstraints => {
          const constraints: MediaTrackConstraints = {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          };
          if (deviceId !== "default") constraints.deviceId = { exact: deviceId };
          return constraints;
        };

        const requestedDeviceId = selectedMicIdRef.current;
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: buildConstraints(requestedDeviceId),
            video: false,
          });
        } catch (firstError) {
          const name = firstError instanceof Error ? firstError.name : "";
          if (
            requestedDeviceId !== "default" &&
            (name === "OverconstrainedError" || name === "NotFoundError")
          ) {
            // The chosen microphone was unplugged or rejected the constraints — fall back
            // to the system default instead of leaving the user stuck.
            selectedMicIdRef.current = "default";
            if (!unmountedRef.current) setSelectedMicId("default");
            stream = await navigator.mediaDevices.getUserMedia({
              audio: buildConstraints("default"),
              video: false,
            });
          } else if (name === "OverconstrainedError") {
            // Some microphones reject echoCancellation/noiseSuppression constraints.
            stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          } else {
            throw firstError;
          }
        }

        if (unmountedRef.current || !needsMicRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return null;
        }
        if (stream.getAudioTracks().length === 0) {
          stream.getTracks().forEach((track) => track.stop());
          throw new DOMException("No microphone audio track was returned.", "NotFoundError");
        }

        micStreamRef.current = stream;
        setMicStream(stream);
        setMicSignal("unknown");
        setPreviewErrors((previous) =>
          previous.microphone ? { ...previous, microphone: undefined } : previous,
        );
        void refreshAudioDevices();
        return stream;
      } catch (error) {
        if (!unmountedRef.current) {
          setPreviewErrors((previous) => ({
            ...previous,
            microphone: describeMediaError(error, "microphone"),
          }));
        }
        return null;
      } finally {
        micRequestRef.current = null;
      }
    })();

    micRequestRef.current = request;
    return request;
  }, [refreshAudioDevices]);

  useEffect(() => {
    if (phase !== "setup" || !supported) return;
    if (needsCamera) {
      void ensureCamera();
    } else {
      releaseCamera();
    }
    if (needsMic) {
      void ensureMicrophone();
    } else {
      releaseMicrophone();
    }
  }, [
    phase,
    supported,
    needsCamera,
    needsMic,
    selectedMicId,
    ensureCamera,
    ensureMicrophone,
    releaseCamera,
    releaseMicrophone,
  ]);

  const retryPreview = () => {
    if (needsCamera && !camStreamRef.current) void ensureCamera();
    if (needsMic && !micStreamRef.current) void ensureMicrophone();
  };

  const handleMicDeviceChange = (deviceId: string) => {
    if (deviceId === selectedMicIdRef.current) return;
    selectedMicIdRef.current = deviceId;
    setSelectedMicId(deviceId);
    if (phaseRef.current === "setup") releaseMicrophone();
  };

  const handleMicSignalChange = useCallback((signal: "active" | "silent") => {
    setMicSignal(signal);
  }, []);

  useEffect(() => {
    void refreshAudioDevices();
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onChange = () => {
      void refreshAudioDevices();
    };
    mediaDevices.addEventListener("devicechange", onChange);
    return () => mediaDevices.removeEventListener("devicechange", onChange);
  }, [refreshAudioDevices]);

  useEffect(() => {
    const video = setupCamVideoRef.current;
    if (!video) return;
    if (video.srcObject !== camStream) {
      video.srcObject = camStream;
      if (camStream) void video.play().catch(() => undefined);
    }
  }, [camStream, mode, cameraOn, phase]);

  useEffect(() => {
    const video = liveVideoRef.current;
    if (!video) return;
    video.srcObject = liveStream;
    if (liveStream) void video.play().catch(() => undefined);
    return () => {
      if (video.srcObject === liveStream) video.srcObject = null;
    };
  }, [liveStream, phase]);

  useEffect(() => {
    if (!isLivePhase) return;
    const resumeAudio = () => {
      const context = audioContextRef.current;
      if (context?.state === "suspended") {
        void context.resume().catch(() => undefined);
      }
    };
    window.addEventListener("pointerdown", resumeAudio);
    window.addEventListener("keydown", resumeAudio);
    return () => {
      window.removeEventListener("pointerdown", resumeAudio);
      window.removeEventListener("keydown", resumeAudio);
    };
  }, [isLivePhase]);

  /* ------------------------------------------------------------ time helpers */

  const getElapsedMs = useCallback((): number => {
    if (!startedAtRef.current) return 0;
    const now = pausedAtRef.current ?? performance.now();
    return Math.max(0, Math.round(now - startedAtRef.current - pausedTotalRef.current));
  }, []);

  useEffect(() => {
    if (phase !== "recording") return;
    const interval = window.setInterval(() => setElapsedMs(getElapsedMs()), 200);
    return () => window.clearInterval(interval);
  }, [phase, getElapsedMs]);

  /* -------------------------------------------------------- lifecycle cleanup */

  const cleanupRecordingResources = useCallback(() => {
    const listener = screenEndedRef.current;
    if (listener) {
      listener.track.removeEventListener("ended", listener.handler);
      screenEndedRef.current = null;
    }
    compositorRef.current?.stop();
    compositorRef.current = null;
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    if (audioContextRef.current) {
      const context = audioContextRef.current;
      audioContextRef.current = null;
      void context.close().catch(() => undefined);
    }
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;

      const recorder = recorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.onerror = null;
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            // The recorder is already shutting down.
          }
        }
      }
      cleanupRecordingResources();

      camStreamRef.current?.getTracks().forEach((track) => track.stop());
      micStreamRef.current?.getTracks().forEach((track) => track.stop());
      camStreamRef.current = null;
      micStreamRef.current = null;

      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = null;
      }
    };
  }, [cleanupRecordingResources]);

  useEffect(() => {
    if (phase === "setup") return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [phase]);

  /* ------------------------------------------------------------- start / stop */

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    const currentPhase = phaseRef.current;
    if (!recorder || (currentPhase !== "recording" && currentPhase !== "paused")) return;

    finalDurationRef.current = Math.max(1, getElapsedMs());
    setElapsedMs(finalDurationRef.current);
    setPhase("stopping");
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch {
      cleanupRecordingResources();
      setCompositorActive(false);
      setLiveStream(null);
      setFlowError("The recording could not be finished. Please try again.");
      setPhase("setup");
    }
  }, [cleanupRecordingResources, getElapsedMs]);

  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;

  const handleStart = async () => {
    if (phaseRef.current !== "setup" || !supported) return;

    setFlowError(null);
    setPhase("starting");

    // Create the audio context synchronously inside the click so browsers allow it to run
    // even if the screen picker keeps us waiting before audio tracks are mixed.
    if (audioContextRef.current) {
      const staleContext = audioContextRef.current;
      audioContextRef.current = null;
      void staleContext.close().catch(() => undefined);
    }
    audioContextRef.current = createPrimedAudioContext();

    let screen: MediaStream | null = null;
    let compositor: ScreenCameraCompositor | null = null;

    try {
      const wantsScreen = mode !== "camera";
      const wantsCamera = mode === "camera" || (mode === "screen-camera" && cameraOn);

      if (wantsScreen) {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error(
            "Screen sharing isn't supported in this browser. Try camera-only mode or use Chrome, Edge or Firefox.",
          );
        }
        try {
          const displayOptions = {
            video: { frameRate: { ideal: 30 } },
            audio: true,
            systemAudio: "include",
            surfaceSwitching: "include",
            selfBrowserSurface: "exclude",
          } as DisplayMediaStreamOptions;
          screen = await navigator.mediaDevices.getDisplayMedia(displayOptions);
        } catch (error) {
          throw new Error(describeMediaError(error, "screen"));
        }
        if (unmountedRef.current) {
          screen.getTracks().forEach((track) => track.stop());
          return;
        }
        screenStreamRef.current = screen;
      }

      const camera = wantsCamera ? await ensureCamera() : null;
      const microphone = needsMic ? await ensureMicrophone() : null;

      if (unmountedRef.current) {
        screen?.getTracks().forEach((track) => track.stop());
        screenStreamRef.current = null;
        return;
      }
      if (wantsCamera && !camera) throw new SilentStartError("Camera access is needed.");
      if (needsMic && !microphone) throw new SilentStartError("Microphone access is needed.");
      if (
        needsMic &&
        !microphone?.getAudioTracks().some((track) => track.readyState === "live")
      ) {
        throw new Error("The microphone isn't sending audio. Pick another microphone and try again.");
      }

      let videoTrack: MediaStreamTrack | undefined;
      let previewStream: MediaStream | null = null;

      if (mode === "screen-camera" && camera && screen) {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error("The recording canvas wasn't ready. Please try again.");
        compositor = await createScreenCameraCompositor(canvas, screen, camera, bubblePos);
        compositorRef.current = compositor;
        videoTrack = compositor.stream.getVideoTracks()[0];
      } else if (mode === "camera") {
        videoTrack = camera?.getVideoTracks()[0];
        previewStream = camera;
      } else {
        videoTrack = screen?.getVideoTracks()[0];
        previewStream = screen;
      }

      if (!videoTrack) throw new Error("No video source was available to record.");

      const audioSources: MediaStream[] = [];
      if (microphone) audioSources.push(microphone);
      if (screen && mode !== "camera") audioSources.push(screen);
      const { track: audioTrack, context } = await mixAudioStreams(
        audioSources,
        audioContextRef.current,
      );
      if (context) {
        audioContextRef.current = context;
      } else if (audioContextRef.current) {
        // Only one audio source was needed, so the mixer context wasn't used.
        const unusedContext = audioContextRef.current;
        audioContextRef.current = null;
        void unusedContext.close().catch(() => undefined);
      }
      if (needsMic && !audioTrack) {
        throw new Error(
          "The microphone couldn't be added to the recording. Pick another microphone and try again.",
        );
      }

      const recordStream = new MediaStream([
        videoTrack,
        ...(audioTrack ? [audioTrack] : []),
      ]);

      const mimeType = pickRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(recordStream, {
              mimeType,
              videoBitsPerSecond: 6_000_000,
              audioBitsPerSecond: 128_000,
            })
          : new MediaRecorder(recordStream);
      } catch {
        recorder = new MediaRecorder(recordStream);
      }

      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        recorder.onstop = null;
        if (unmountedRef.current) return;
        cleanupRecordingResources();
        releaseCamera();
        releaseMicrophone();
        setCompositorActive(false);
        setLiveStream(null);
        setFlowError("The recording stopped unexpectedly. Please try again.");
        setPhase("setup");
      };

      recorder.onstop = async () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        const rawType = chunks[0]?.type || recorder.mimeType || mimeType || "video/webm";
        const durationMs = Math.max(1, finalDurationRef.current || getElapsedMs());

        cleanupRecordingResources();
        releaseCamera();
        releaseMicrophone();
        setCompositorActive(false);
        setLiveStream(null);

        if (unmountedRef.current) return;

        let blob = new Blob(chunks, { type: rawType });
        if (blob.size === 0) {
          setFlowError("That recording came back empty. Let's try again.");
          setPhase("setup");
          return;
        }

        // MediaRecorder WebM files lack duration metadata, which makes players treat them as
        // live streams. Patch the EBML header so scrubbing and the native controls behave.
        if (rawType.toLowerCase().includes("webm")) {
          try {
            const fixed = await fixWebmDuration(blob, durationMs, { logger: false });
            if (fixed.size > 0) blob = fixed.type ? fixed : new Blob([fixed], { type: rawType });
          } catch {
            // Keeping the original blob is still playable; only scrubbing metadata is missing.
          }
        }
        if (unmountedRef.current) return;

        if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
        const url = URL.createObjectURL(blob);
        recordedUrlRef.current = url;
        setRecorded({
          blob,
          url,
          mimeType: blob.type || rawType,
          durationMs,
          sizeBytes: blob.size,
        });
        setElapsedMs(durationMs);
        setTitle(
          `${MODE_LABELS[mode]} — ${new Date().toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })}`,
        );
        setDescription("");
        setSaveError(null);
        setSaveNeedsDrive(false);
        setSaving(false);
        setPhase("review");
      };

      const screenVideoTrack = screen?.getVideoTracks()[0];
      if (screenVideoTrack) {
        const handler = () => {
          const currentPhase = phaseRef.current;
          if (currentPhase === "recording" || currentPhase === "paused") {
            stopRecordingRef.current();
          }
        };
        screenVideoTrack.addEventListener("ended", handler);
        screenEndedRef.current = { track: screenVideoTrack, handler };
      }

      startedAtRef.current = performance.now();
      pausedAtRef.current = null;
      pausedTotalRef.current = 0;
      finalDurationRef.current = 0;
      setElapsedMs(0);
      setIsMuted(false);
      microphone?.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });

      if (compositor) {
        setLiveStream(null);
        setCompositorActive(true);
      } else {
        setCompositorActive(false);
        setLiveStream(previewStream);
      }

      recorder.start(1000);
      setPhase("recording");
    } catch (error) {
      compositor?.stop();
      compositorRef.current?.stop();
      compositorRef.current = null;
      screen?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
      if (audioContextRef.current) {
        const context = audioContextRef.current;
        audioContextRef.current = null;
        void context.close().catch(() => undefined);
      }
      recorderRef.current = null;
      if (unmountedRef.current) return;
      setCompositorActive(false);
      setLiveStream(null);
      setPhase("setup");
      if (!(error instanceof SilentStartError)) {
        setFlowError(error instanceof Error ? error.message : "Recording could not start. Please try again.");
      }
    }
  };

  const handleTogglePause = () => {
    const recorder = recorderRef.current;
    if (!recorder || phaseRef.current === "stopping") return;

    if (phase === "recording") {
      try {
        recorder.pause();
      } catch {
        return;
      }
      pausedAtRef.current = performance.now();
      setElapsedMs(getElapsedMs());
      setPhase("paused");
    } else if (phase === "paused") {
      try {
        recorder.resume();
      } catch {
        return;
      }
      if (pausedAtRef.current !== null) {
        pausedTotalRef.current += performance.now() - pausedAtRef.current;
        pausedAtRef.current = null;
      }
      setPhase("recording");
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    micStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
  };

  const discardRecording = () => {
    cleanupRecordingResources();
    releaseCamera();
    releaseMicrophone();
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = null;
    }
    startedAtRef.current = 0;
    pausedAtRef.current = null;
    pausedTotalRef.current = 0;
    finalDurationRef.current = 0;
    chunksRef.current = [];
    setRecorded(null);
    setCompositorActive(false);
    setLiveStream(null);
    setElapsedMs(0);
    setIsMuted(false);
    setSaveError(null);
    setSaveNeedsDrive(false);
    setSaving(false);
    setFlowError(null);
    setPhase("setup");
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!recorded || saving) return;

    const cleanTitle = title.replace(/\s+/g, " ").trim();
    if (!cleanTitle) {
      setSaveError("Give your recording a title before saving.");
      titleInputRef.current?.focus();
      return;
    }
    if (cleanTitle.length > 140) {
      setSaveError("Keep the title under 140 characters.");
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveNeedsDrive(false);

    const cleanDescription = description.trim();
    const encodedDescription = encodeURIComponent(cleanDescription);
    // Long or heavily-encoded descriptions can exceed HTTP header limits, so those are
    // patched onto the recording in a second JSON request after the upload finishes.
    const descriptionFitsInHeader = encodedDescription.length <= 6000;

    try {
      let thumbnail: Blob | null = null;
      try {
        thumbnail = await createThumbnail(recorded.blob, recorded.durationMs);
      } catch {
        thumbnail = null;
      }

      const response = await fetch("/api/videos", {
        method: "POST",
        headers: {
          "Content-Type": recorded.mimeType,
          "x-video-title": encodeURIComponent(cleanTitle),
          "x-video-description": descriptionFitsInHeader ? encodedDescription : "",
          "x-video-duration-ms": String(recorded.durationMs),
        },
        body: recorded.blob,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        video?: { id: string };
        error?: string;
        code?: string;
      };
      if (!response.ok || !payload.video) {
        if (payload.code === "needs_reconnect" || payload.code === "not_connected") {
          setSaveNeedsDrive(true);
        }
        throw new Error(payload.error || "The recording could not be saved. Please try again.");
      }

      if (!descriptionFitsInHeader && cleanDescription) {
        try {
          await fetch(`/api/videos/${payload.video.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ description: cleanDescription }),
          });
        } catch {
          // The recording itself is saved; only the unusually long description was dropped.
        }
      }

      if (thumbnail) {
        try {
          await fetch(`/api/videos/${payload.video.id}/thumbnail`, {
            method: "POST",
            headers: { "Content-Type": "image/jpeg" },
            body: thumbnail,
          });
        } catch {
          // A missing poster frame is non-fatal; the library shows a generated fallback.
        }
      }

      router.push(`/videos/${payload.video.id}`);
      router.refresh();
    } catch (error) {
      setSaving(false);
      setSaveError(error instanceof Error ? error.message : "The recording could not be saved. Please try again.");
    }
  };

  /* -------------------------------------------------------------------- view */

  const heading =
    phase === "setup" || phase === "starting" ? (
      <>
        New <em>recording</em>
      </>
    ) : phase === "review" ? (
      <>
        One last <em>look</em>
      </>
    ) : (
      <>
        You&apos;re <em>rolling</em>
      </>
    );

  const headingSub =
    phase === "setup" || phase === "starting"
      ? "Pick a mode, press record, and share your screen, camera or both."
      : phase === "review"
        ? "Play it back, give it a title and some context, then save it to your library."
        : "Keep this tab open while you record. Pause whenever you need a breath, or stop when you're done.";

  const hasPreviewError = Boolean(previewErrors.camera || previewErrors.microphone);
  const extensionLabel = recorded?.mimeType.includes("mp4")
    ? "MP4"
    : recorded?.mimeType.includes("webm")
      ? "WebM"
      : "Video";

  return (
    <main className="container studio-page">
      <div className="studio-head">
        <div className="studio-head-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Recording studio
          </p>
          <h1 className="studio-title">{heading}</h1>
          <p className="studio-sub">{headingSub}</p>
        </div>
        <ol className="studio-steps" aria-label="Recording progress">
          <li className={step === 1 ? "is-active" : step > 1 ? "is-done" : ""}>
            <span className="step-number">{step > 1 ? <Check size={13} aria-hidden="true" /> : "1"}</span>
            Set up
          </li>
          <li className={step === 2 ? "is-active" : step > 2 ? "is-done" : ""}>
            <span className="step-number">{step > 2 ? <Check size={13} aria-hidden="true" /> : "2"}</span>
            Record
          </li>
          <li className={step === 3 ? "is-active" : ""}>
            <span className="step-number">3</span>
            Save &amp; share
          </li>
        </ol>
      </div>

      {storageNotice ? <div className="record-storage-notice">{storageNotice}</div> : null}

      {supportChecked && !supported ? (
        <div className="alert alert-error studio-support-alert" role="alert">
          <CircleAlert size={19} aria-hidden="true" />
          <div>
            <p className="alert-title">This browser can&apos;t record yet</p>
            <p>
              Clipnest needs camera and microphone access plus MediaRecorder support. Open it in
              the latest Chrome, Edge, Firefox or Safari on localhost or over HTTPS.
            </p>
          </div>
        </div>
      ) : null}

      <div className="studio-grid">
        <div className="studio-stage-column">
          <div className={`studio-stage${isLivePhase ? " is-live" : ""}`}>
            {phase === "setup" ? (
              mode === "camera" ? (
                <div className="stage-camera-wrap">
                  <video
                    ref={setupCamVideoRef}
                    className={`stage-camera-full${camStream ? " is-visible" : ""}`}
                    autoPlay
                    muted
                    playsInline
                  />
                  {!camStream ? (
                    <div className="stage-placeholder">
                      <span className="stage-placeholder-icon">
                        {previewErrors.camera ? <Camera size={26} /> : <LoaderCircle size={26} className="spin" />}
                      </span>
                      <p>{previewErrors.camera ? "Camera preview is unavailable" : "Waking up your camera…"}</p>
                      <span>Allow camera access in your browser to see yourself here.</span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  <StageMock />
                  <div
                    className={`stage-center-hint${
                      mode === "screen-camera" && cameraOn
                        ? bubblePos === "left"
                          ? " is-right"
                          : " is-left"
                        : ""
                    }`}
                  >
                    <span className="stage-center-hint-icon">
                      <Monitor size={19} aria-hidden="true" />
                    </span>
                    <div>
                      <p>Your screen preview appears here</p>
                      <span>You&apos;ll pick a tab, window or full screen after pressing Start.</span>
                    </div>
                  </div>
                  {mode === "screen-camera" && cameraOn ? (
                    <div className={`stage-bubble${bubblePos === "right" ? " is-right" : " is-left"}`}>
                      <video
                        ref={setupCamVideoRef}
                        className={`stage-bubble-video${camStream ? " is-visible" : ""}`}
                        autoPlay
                        muted
                        playsInline
                      />
                      {!camStream ? (
                        <div className="stage-bubble-empty">
                          <Camera size={18} aria-hidden="true" />
                          <span>{previewErrors.camera ? "Camera unavailable" : "Camera preview"}</span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )
            ) : null}

            {phase === "starting" ? (
              <div className="stage-requesting">
                <span className="stage-requesting-icon">
                  <LoaderCircle size={28} className="spin" aria-hidden="true" />
                </span>
                <p>
                  {mode === "camera"
                    ? "Getting your camera and microphone ready…"
                    : "Pick a screen, window or tab to share…"}
                </p>
                <span>
                  {mode === "camera"
                    ? "This only takes a moment."
                    : "Your browser is handling the selection dialog."}
                </span>
              </div>
            ) : null}

            <canvas
              ref={canvasRef}
              className={`stage-canvas${compositorActive ? " is-visible" : ""}`}
              aria-hidden={!compositorActive}
            />

            {isLivePhase && !compositorActive ? (
              <video
                ref={liveVideoRef}
                className={`stage-live-video${mode === "camera" ? " is-camera" : ""}`}
                autoPlay
                muted
                playsInline
              />
            ) : null}

            {isLivePhase ? (
              <>
                <div className="rec-hud">
                  <div className={`rec-pill${phase === "paused" ? " is-paused" : ""}`}>
                    <span className="rec-pill-dot" aria-hidden="true" />
                    {phase === "paused" ? "Paused" : "REC"}
                  </div>
                  <span className="rec-timer">{formatDuration(elapsedMs)}</span>
                  {micOn ? (
                    <span
                      className={`rec-mic${isMuted || phase === "paused" ? " is-muted" : ""}`}
                      title={isMuted ? "Microphone muted" : "Microphone level"}
                    >
                      <MicLevelMeter
                        stream={micStream}
                        muted={isMuted || phase === "paused"}
                        variant="dark"
                      />
                    </span>
                  ) : null}
                </div>
                <div className="rec-source-tag">
                  {mode === "screen-camera" ? (
                    <PictureInPicture2 size={14} aria-hidden="true" />
                  ) : mode === "screen" ? (
                    <MonitorPlay size={14} aria-hidden="true" />
                  ) : (
                    <Camera size={14} aria-hidden="true" />
                  )}
                  {MODE_LABELS[mode]}
                  {mode === "screen-camera" && cameraOn ? " · bubble" : ""}
                </div>
                {phase === "paused" ? (
                  <div className="rec-paused-overlay" role="status">
                    <Pause size={20} fill="currentColor" aria-hidden="true" />
                    Recording paused
                  </div>
                ) : null}
                <div className="rec-controls" role="group" aria-label="Recording controls">
                  {micOn ? (
                    <button
                      type="button"
                      className={`rec-ctrl${isMuted ? " is-muted" : ""}`}
                      onClick={handleToggleMute}
                      aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
                      title={isMuted ? "Unmute microphone" : "Mute microphone"}
                      disabled={phase === "stopping"}
                    >
                      {isMuted ? <MicOff size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
                    </button>
                  ) : null}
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
              </>
            ) : null}

            {isReviewPhase && recorded ? (
              <>
                <video
                  className="stage-review-video"
                  src={recorded.url}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label="Preview of your recording"
                />
                <div className="review-ribbon">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  Recording ready
                </div>
              </>
            ) : null}
          </div>

          <div className="stage-caption">
            {phase === "setup" || phase === "starting" ? (
              <>
                <Sparkles size={15} aria-hidden="true" />
                <span>
                  {mode === "camera"
                    ? "Camera-only recordings fill the frame with you."
                    : mode === "screen"
                      ? "Screen recordings capture a tab, window or your entire display."
                      : "Screen + camera places a live bubble over your shared screen."}
                </span>
              </>
            ) : phase === "review" ? (
              <>
                <Info size={15} aria-hidden="true" />
                <span>Not happy with it? Discard and re-record as many times as you like.</span>
              </>
            ) : (
              <>
                <Info size={15} aria-hidden="true" />
                <span>Everything is recorded right here in your browser. Nothing is uploaded until you save.</span>
              </>
            )}
          </div>
        </div>

        <aside className="studio-panel card" aria-label="Recording controls">
          {phase === "setup" || phase === "starting" ? (
            <div className="panel-body">
              <div className="panel-head">
                <h2 className="panel-title">Recording setup</h2>
                <p className="panel-sub">Choose a source and we&apos;ll handle the rest.</p>
              </div>

              <fieldset className="mode-fieldset" disabled={phase === "starting" || !supported}>
                <legend className="field-label">What are you recording?</legend>
                <div className="mode-options">
                  <label
                    className={`mode-option${mode === "screen-camera" ? " is-selected" : ""}${!screenSupported ? " is-disabled" : ""}`}
                  >
                    <input
                      type="radio"
                      name="recording-mode"
                      className="sr-only"
                      checked={mode === "screen-camera"}
                      onChange={() => setMode("screen-camera")}
                      disabled={!screenSupported}
                    />
                    <span className="mode-icon" aria-hidden="true">
                      <PictureInPicture2 size={20} />
                    </span>
                    <span className="mode-text">
                      <span className="mode-name">Screen + camera</span>
                      <span className="mode-desc">Share your screen with a camera bubble</span>
                    </span>
                    <span className="mode-radio" aria-hidden="true" />
                  </label>
                  <label
                    className={`mode-option${mode === "screen" ? " is-selected" : ""}${!screenSupported ? " is-disabled" : ""}`}
                  >
                    <input
                      type="radio"
                      name="recording-mode"
                      className="sr-only"
                      checked={mode === "screen"}
                      onChange={() => setMode("screen")}
                      disabled={!screenSupported}
                    />
                    <span className="mode-icon" aria-hidden="true">
                      <MonitorPlay size={20} />
                    </span>
                    <span className="mode-text">
                      <span className="mode-name">Screen only</span>
                      <span className="mode-desc">Share a tab, window or your full screen</span>
                    </span>
                    <span className="mode-radio" aria-hidden="true" />
                  </label>
                  <label className={`mode-option${mode === "camera" ? " is-selected" : ""}`}>
                    <input
                      type="radio"
                      name="recording-mode"
                      className="sr-only"
                      checked={mode === "camera"}
                      onChange={() => setMode("camera")}
                    />
                    <span className="mode-icon" aria-hidden="true">
                      <Camera size={20} />
                    </span>
                    <span className="mode-text">
                      <span className="mode-name">Camera only</span>
                      <span className="mode-desc">Just you and your voice, full frame</span>
                    </span>
                    <span className="mode-radio" aria-hidden="true" />
                  </label>
                </div>
              </fieldset>

              <div className="toggle-list">
                <button
                  type="button"
                  role="switch"
                  aria-checked={micOn}
                  className={`toggle-row${micOn ? " is-on" : ""}`}
                  onClick={() => setMicOn((value) => !value)}
                  disabled={phase === "starting" || !supported}
                >
                  <span className="toggle-icon" aria-hidden="true">
                    <Mic size={18} />
                  </span>
                  <span className="toggle-text">
                    <span className="toggle-name">Microphone</span>
                    <span className="toggle-desc">
                      {!micOn
                        ? "Off — record without your voice"
                        : previewErrors.microphone
                          ? "Access blocked — see the note below"
                          : micStream
                            ? "Ready — your voice will be recorded"
                            : "Waiting for microphone access…"}
                    </span>
                  </span>
                  <span className="switch" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>

                {mode === "screen-camera" ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={cameraOn}
                    className={`toggle-row${cameraOn ? " is-on" : ""}`}
                    onClick={() => setCameraOn((value) => !value)}
                    disabled={phase === "starting" || !supported}
                  >
                    <span className="toggle-icon" aria-hidden="true">
                      <Camera size={18} />
                    </span>
                    <span className="toggle-text">
                      <span className="toggle-name">Camera</span>
                      <span className="toggle-desc">
                        {!cameraOn
                          ? "Off — record your screen only"
                          : previewErrors.camera
                            ? "Access blocked — see the note below"
                            : camStream
                              ? "Ready — shown as a bubble on your video"
                              : "Waiting for camera access…"}
                      </span>
                    </span>
                    <span className="switch" aria-hidden="true">
                      <span className="switch-thumb" />
                    </span>
                  </button>
                ) : null}
              </div>

              {micOn ? (
                <div className="mic-panel">
                  {micOptions.length > 0 ? (
                    <div className="device-field">
                      <label className="field-label" htmlFor="microphone-device">
                        Microphone source
                      </label>
                      <div className="select-wrap">
                        <Mic size={16} className="select-leading" aria-hidden="true" />
                        <select
                          id="microphone-device"
                          className="select-input"
                          value={selectedMicId}
                          onChange={(event) => handleMicDeviceChange(event.target.value)}
                          disabled={!supported || phase === "starting"}
                        >
                          {micOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={16} className="select-chevron" aria-hidden="true" />
                      </div>
                    </div>
                  ) : null}
                  <div className="mic-monitor">
                    <MicLevelMeter
                      stream={micStream}
                      onSignalChange={handleMicSignalChange}
                    />
                    <span
                      className={`mic-monitor-text${
                        micStream && micSignal === "active"
                          ? " is-active"
                          : micStream && micSignal === "silent"
                            ? " is-silent"
                            : ""
                      }`}
                      aria-live="polite"
                    >
                      {!micStream
                        ? previewErrors.microphone
                          ? "Microphone unavailable"
                          : "Connecting microphone…"
                        : micSignal === "active"
                          ? "Sound detected — you're good to go"
                          : micSignal === "silent"
                            ? "No sound yet — speak or try another microphone"
                            : "Speak to test your microphone"}
                    </span>
                  </div>
                </div>
              ) : null}

              {mode === "screen-camera" && cameraOn ? (
                <div className="field bubble-field">
                  <span className="field-label" id="bubble-position-label">
                    Camera bubble position
                  </span>
                  <div className="segmented" role="group" aria-labelledby="bubble-position-label">
                    <button
                      type="button"
                      className={bubblePos === "left" ? "is-selected" : ""}
                      aria-pressed={bubblePos === "left"}
                      onClick={() => setBubblePos("left")}
                    >
                      Bottom left
                    </button>
                    <button
                      type="button"
                      className={bubblePos === "right" ? "is-selected" : ""}
                      aria-pressed={bubblePos === "right"}
                      onClick={() => setBubblePos("right")}
                    >
                      Bottom right
                    </button>
                  </div>
                </div>
              ) : null}

              {hasPreviewError ? (
                <div className="alert alert-warning" role="alert">
                  <CircleAlert size={18} aria-hidden="true" />
                  <div className="alert-content">
                    {previewErrors.camera ? <p>{previewErrors.camera}</p> : null}
                    {previewErrors.microphone ? <p>{previewErrors.microphone}</p> : null}
                    <button type="button" className="alert-retry" onClick={retryPreview}>
                      Try again
                    </button>
                  </div>
                </div>
              ) : null}

              {flowError ? (
                <div className="alert alert-error" role="alert">
                  <CircleAlert size={18} aria-hidden="true" />
                  <p>{flowError}</p>
                </div>
              ) : null}

              <div className="start-area">
                <button
                  type="button"
                  className="btn btn-primary btn-lg btn-block start-button"
                  onClick={() => void handleStart()}
                  disabled={!supported || phase === "starting"}
                >
                  {phase === "starting" ? (
                    <LoaderCircle size={19} className="spin" aria-hidden="true" />
                  ) : (
                    <span className="start-button-dot" aria-hidden="true" />
                  )}
                  {phase === "starting"
                    ? mode === "camera"
                      ? "Getting ready…"
                      : "Waiting for your screen…"
                    : "Start recording"}
                </button>
                <p className="start-hint">
                  {mode === "camera"
                    ? "Your camera and microphone will be captured."
                    : "Next, choose which screen, window or tab to share."}
                </p>
              </div>
            </div>
          ) : isLivePhase ? (
            <div className="panel-body">
              <div className="panel-head">
                <span className={`recording-badge${phase === "paused" ? " is-paused" : ""}`}>
                  <span className="rec-pill-dot" aria-hidden="true" />
                  {phase === "paused" ? "Paused" : phase === "stopping" ? "Finishing" : "Recording"}
                </span>
                <h2 className="panel-title">
                  {phase === "paused" ? "Take your time." : "We're capturing it."}
                </h2>
                <p className="panel-sub">
                  {phase === "paused"
                    ? "Your recording is on hold. Resume whenever you're ready."
                    : "Pause for a breath or stop whenever you're done. Nothing is uploaded until you save."}
                </p>
              </div>

              <dl className="rec-status">
                <div className="rec-status-row">
                  <dt>Source</dt>
                  <dd>{MODE_LABELS[mode]}</dd>
                </div>
                <div className="rec-status-row">
                  <dt>Microphone</dt>
                  <dd>{micOn ? (isMuted ? "Muted" : "On") : "Off"}</dd>
                </div>
                {mode === "screen-camera" ? (
                  <div className="rec-status-row">
                    <dt>Camera</dt>
                    <dd>
                      {cameraOn
                        ? bubblePos === "left"
                          ? "Bubble, bottom left"
                          : "Bubble, bottom right"
                        : "Off"}
                    </dd>
                  </div>
                ) : null}
                <div className="rec-status-row">
                  <dt>Elapsed</dt>
                  <dd>{formatDuration(elapsedMs)}</dd>
                </div>
              </dl>

              <div className="live-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-lg btn-block"
                  onClick={handleTogglePause}
                  disabled={phase === "stopping"}
                >
                  {phase === "paused" ? (
                    <Play size={18} aria-hidden="true" />
                  ) : (
                    <Pause size={18} aria-hidden="true" />
                  )}
                  {phase === "paused" ? "Resume recording" : "Pause recording"}
                </button>
                <button
                  type="button"
                  className="btn btn-danger-soft btn-lg btn-block"
                  onClick={stopRecording}
                  disabled={phase === "stopping"}
                >
                  {phase === "stopping" ? (
                    <LoaderCircle size={17} className="spin" aria-hidden="true" />
                  ) : (
                    <Square size={15} fill="currentColor" aria-hidden="true" />
                  )}
                  {phase === "stopping" ? "Finishing recording…" : "Stop recording"}
                </button>
              </div>

              <p className="panel-note">
                <Info size={15} aria-hidden="true" />
                <span>
                  You can switch to another window while recording. Keep this tab open — closing it
                  ends the recording.
                </span>
              </p>
            </div>
          ) : recorded ? (
            <form className="panel-body" onSubmit={handleSave}>
              <div className="panel-head">
                <h2 className="panel-title">Save to your library</h2>
                <p className="panel-sub">
                  Give it a title and some context. You can edit both later.
                </p>
              </div>

              <div className="field">
                <div className="field-label-row">
                  <label htmlFor="recording-title">Title</label>
                  <span className="char-count">{title.length}/140</span>
                </div>
                <input
                  ref={titleInputRef}
                  id="recording-title"
                  className="input"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={140}
                  placeholder="e.g. Product walkthrough for the design team"
                  disabled={saving}
                  autoComplete="off"
                />
              </div>

              <div className="field">
                <div className="field-label-row">
                  <label htmlFor="recording-description">
                    Description <span className="optional-tag">Optional</span>
                  </label>
                  <span className="char-count">{description.length}/2000</span>
                </div>
                <textarea
                  id="recording-description"
                  className="textarea"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={5}
                  maxLength={2000}
                  placeholder="What should viewers know before they press play?"
                  disabled={saving}
                />
              </div>

              <div className="review-meta" aria-label="Recording summary">
                <span>
                  <Clock size={15} aria-hidden="true" />
                  {formatDuration(recorded.durationMs)}
                </span>
                <span>
                  <HardDrive size={15} aria-hidden="true" />
                  {formatBytes(recorded.sizeBytes)}
                </span>
                <span>
                  <Film size={15} aria-hidden="true" />
                  {extensionLabel}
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
                      compression pass.
                    </>
                  ) : (
                    <>
                      Saves privately on this server after a quick compression pass. When you
                      connect Google Drive, Clipnest moves it into your Drive automatically.
                    </>
                  )}
                </span>
              </p>

              {saveError ? (
                <div className="form-error" role="alert">
                  <p>{saveError}</p>
                  {saveNeedsDrive ? (
                    <a
                      className="btn btn-secondary btn-sm save-reconnect-link"
                      href={`/api/auth/google/drive?next=${encodeURIComponent("/record")}`}
                    >
                      <Cloud size={15} aria-hidden="true" />
                      Reconnect Google Drive
                    </a>
                  ) : null}
                </div>
              ) : null}

              <div className="review-actions">
                <button
                  type="submit"
                  className="btn btn-primary btn-lg btn-block"
                  disabled={saving}
                >
                  {saving ? (
                    <LoaderCircle size={19} className="spin" aria-hidden="true" />
                  ) : (
                    <Check size={19} aria-hidden="true" />
                  )}
                  {saving
                    ? driveReady
                      ? "Saving to Google Drive…"
                      : "Saving…"
                    : "Save to library"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  onClick={discardRecording}
                  disabled={saving}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  Discard &amp; re-record
                </button>
              </div>
            </form>
          ) : null}
        </aside>
      </div>

      {phase === "setup" || phase === "starting" ? (
        <section className="studio-tips" aria-label="Recording tips">
          <div className="studio-tip">
            <span className="studio-tip-icon">
              <MonitorPlay size={19} aria-hidden="true" />
            </span>
            <div>
              <h3>Pick the right window</h3>
              <p>Share a single tab for a clean demo, or your whole screen to move between apps.</p>
            </div>
          </div>
          <div className="studio-tip">
            <span className="studio-tip-icon">
              <Mic size={19} aria-hidden="true" />
            </span>
            <div>
              <h3>Sound natural</h3>
              <p>Your microphone is recorded with noise suppression. Pause any time you need a breath.</p>
            </div>
          </div>
          <div className="studio-tip">
            <span className="studio-tip-icon">
              <PictureInPicture2 size={19} aria-hidden="true" />
            </span>
            <div>
              <h3>Add a personal touch</h3>
              <p>Screen + camera drops a rounded camera bubble onto your shared screen automatically.</p>
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
