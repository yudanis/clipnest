export type RecordingMode = "screen-camera" | "screen" | "camera";
export type BubblePosition = "left" | "right";

export function describeMediaError(
  error: unknown,
  subject: "camera" | "microphone" | "screen",
): string {
  const name = error instanceof Error ? error.name : "";
  const label = subject === "camera" ? "Camera" : subject === "microphone" ? "Microphone" : "Screen sharing";

  if (subject === "screen" && (name === "NotAllowedError" || name === "AbortError")) {
    return "Screen sharing was cancelled or blocked. Press Start recording and choose a screen or window to share.";
  }
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    if (name === "SecurityError") {
      return "Recording needs a secure context. Open Clipnest on localhost or over HTTPS.";
    }
    return `${label} access was blocked. Allow ${subject} access in your browser's address bar, then try again.`;
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    if (subject === "camera") return "No camera was found. Connect a camera or switch to a screen recording mode.";
    if (subject === "microphone") return "No microphone was found. Connect a microphone or turn the microphone off.";
    return "No shareable screen or window was found.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return `Your ${subject} is busy or could not be started. Close other apps using it and try again.`;
  }
  if (name === "OverconstrainedError") {
    return `Your ${subject} does not support the requested settings.`;
  }
  if (error instanceof Error && error.message) return error.message;
  return `${label} could not be started. Please try again.`;
}

export function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

/**
 * Creates an AudioContext inside a user gesture so it is allowed to run, and kicks off
 * resume() without waiting. Browsers may keep contexts created after async work suspended,
 * which would turn mixed microphone + system audio into silence.
 */
export function createPrimedAudioContext(): AudioContext | null {
  const AudioContextClass =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;

  const context = new AudioContextClass();
  if (context.state === "suspended") {
    void context.resume().catch(() => undefined);
  }
  return context;
}

/** Combines every live audio track from the given streams into a single track. */
export async function mixAudioStreams(
  streams: Array<MediaStream | null | undefined>,
  existingContext?: AudioContext | null,
): Promise<{ track: MediaStreamTrack | null; context: AudioContext | null }> {
  const sources = streams
    .filter((stream): stream is MediaStream => Boolean(stream))
    .map((stream) => new MediaStream(stream.getAudioTracks().filter((track) => track.readyState === "live")))
    .filter((stream) => stream.getAudioTracks().length > 0);

  const totalTracks = sources.reduce((count, stream) => count + stream.getAudioTracks().length, 0);
  if (totalTracks === 0) return { track: null, context: null };
  if (totalTracks === 1) return { track: sources[0].getAudioTracks()[0], context: null };

  const context = existingContext ?? createPrimedAudioContext();
  if (!context) {
    return { track: sources[0].getAudioTracks()[0], context: null };
  }

  if (context.state === "suspended") {
    await Promise.race([
      context.resume().catch(() => undefined),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 500);
      }),
    ]);
  }

  const destination = context.createMediaStreamDestination();
  for (const source of sources) {
    context.createMediaStreamSource(source).connect(destination);
  }

  return { track: destination.stream.getAudioTracks()[0] ?? null, context };
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, width, height, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const videoWidth = video.videoWidth || width;
  const videoHeight = video.videoHeight || height;
  if (videoWidth <= 0 || videoHeight <= 0) return;

  const scale = Math.max(width / videoWidth, height / videoHeight);
  const sourceWidth = Math.min(videoWidth, width / scale);
  const sourceHeight = Math.min(videoHeight, height / scale);
  const sourceX = (videoWidth - sourceWidth) / 2;
  const sourceY = (videoHeight - sourceHeight) / 2;
  ctx.drawImage(video, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
}

function createStreamVideo(stream: MediaStream): HTMLVideoElement {
  const video = document.createElement("video");
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  return video;
}

function waitForVideoFrame(video: HTMLVideoElement, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve) => {
    if (video.readyState >= 2 && video.videoWidth > 0) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("loadeddata", finish);
      video.removeEventListener("canplay", finish);
      clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener("loadeddata", finish);
    video.addEventListener("canplay", finish);
    void video.play().catch(() => {
      finish();
    });
  });
}

export type ScreenCameraCompositor = {
  stream: MediaStream;
  stop: () => void;
};

/**
 * Composites a screen share with a rounded camera bubble onto a canvas and returns
 * a capture stream that MediaRecorder can record.
 */
export async function createScreenCameraCompositor(
  canvas: HTMLCanvasElement,
  screenStream: MediaStream,
  cameraStream: MediaStream,
  bubblePosition: BubblePosition,
): Promise<ScreenCameraCompositor> {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas compositing is not available in this browser.");

  const screenVideo = createStreamVideo(screenStream);
  const cameraVideo = createStreamVideo(cameraStream);
  await Promise.all([waitForVideoFrame(screenVideo), waitForVideoFrame(cameraVideo)]);

  const screenTrack = screenStream.getVideoTracks()[0];
  const settings = screenTrack?.getSettings();
  const sourceWidth = screenVideo.videoWidth || settings?.width || 1920;
  const sourceHeight = screenVideo.videoHeight || settings?.height || 1080;
  const maxWidth = 1920;
  const width = Math.max(2, Math.round(Math.min(maxWidth, sourceWidth) / 2) * 2);
  const aspect = sourceHeight > 0 ? sourceHeight / sourceWidth : 9 / 16;
  const height = Math.max(2, Math.round((width * aspect) / 2) * 2);
  canvas.width = width;
  canvas.height = height;

  const render = () => {
    context.fillStyle = "#0e0c15";
    context.fillRect(0, 0, width, height);
    if (screenVideo.readyState >= 2 && screenVideo.videoWidth > 0) {
      drawCover(context, screenVideo, 0, 0, width, height);
    }

    if (cameraVideo.readyState >= 2 && cameraVideo.videoWidth > 0) {
      const bubbleWidth = Math.round(Math.min(460, Math.max(200, width * 0.24)));
      const bubbleHeight = Math.round((bubbleWidth * 9) / 16);
      const margin = Math.round(width * 0.032);
      const radius = bubbleWidth * 0.075;
      const x = bubblePosition === "right" ? width - margin - bubbleWidth : margin;
      const y = height - margin - bubbleHeight;

      context.save();
      context.shadowColor = "rgba(0, 0, 0, 0.38)";
      context.shadowBlur = bubbleWidth * 0.09;
      context.shadowOffsetY = bubbleWidth * 0.028;
      context.fillStyle = "#1a1624";
      roundedRectPath(context, x, y, bubbleWidth, bubbleHeight, radius);
      context.fill();
      context.restore();

      context.save();
      roundedRectPath(context, x, y, bubbleWidth, bubbleHeight, radius);
      context.clip();
      drawCover(context, cameraVideo, x, y, bubbleWidth, bubbleHeight);
      context.restore();

      const strokeWidth = Math.max(2, bubbleWidth * 0.008);
      context.save();
      roundedRectPath(
        context,
        x + strokeWidth / 2,
        y + strokeWidth / 2,
        bubbleWidth - strokeWidth,
        bubbleHeight - strokeWidth,
        radius - strokeWidth / 2,
      );
      context.strokeStyle = "rgba(255, 255, 255, 0.92)";
      context.lineWidth = strokeWidth;
      context.stroke();
      context.restore();
    }
  };

  render();
  const stream = canvas.captureStream(30);
  let active = true;

  const draw = () => {
    if (active) render();
  };
  const interval = window.setInterval(draw, 33);

  let videoFrameHandle: number | null = null;
  const scheduleVideoFrame = () => {
    if (!active) return;
    videoFrameHandle = screenVideo.requestVideoFrameCallback(() => {
      draw();
      scheduleVideoFrame();
    });
  };
  if (typeof screenVideo.requestVideoFrameCallback === "function") {
    scheduleVideoFrame();
  }

  return {
    stream,
    stop: () => {
      if (!active) return;
      active = false;
      window.clearInterval(interval);
      if (videoFrameHandle !== null && typeof screenVideo.cancelVideoFrameCallback === "function") {
        screenVideo.cancelVideoFrameCallback(videoFrameHandle);
      }
      stream.getTracks().forEach((track) => track.stop());
      screenVideo.pause();
      cameraVideo.pause();
      screenVideo.srcObject = null;
      cameraVideo.srcObject = null;
    },
  };
}

function waitForEvent(target: EventTarget, eventName: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (success: boolean) => {
      if (settled) return;
      settled = true;
      target.removeEventListener(eventName, onEvent);
      clearTimeout(timer);
      resolve(success);
    };
    const onEvent = () => finish(true);
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    target.addEventListener(eventName, onEvent, { once: true });
  });
}

/** Grabs a poster frame from a recorded blob for library thumbnails. */
export async function createThumbnail(blob: Blob, durationMs: number): Promise<Blob | null> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    const loaded = await waitForEvent(video, "loadeddata", 5000);
    if (!loaded || video.videoWidth === 0) return null;

    const targetSeconds = Math.min(1.5, Math.max(0.05, (durationMs / 1000) * 0.12));
    const seeked = waitForEvent(video, "seeked", 1500);
    try {
      video.currentTime = targetSeconds;
    } catch {
      // Some browsers reject seeking until more metadata is available; frame 0 still works.
    }
    await seeked;

    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 540;
    const context = canvas.getContext("2d");
    if (!context) return null;

    context.fillStyle = "#14111d";
    context.fillRect(0, 0, canvas.width, canvas.height);
    drawCover(context, video, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/jpeg", 0.82);
    });
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
