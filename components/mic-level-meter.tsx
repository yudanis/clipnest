"use client";

import { useEffect, useRef } from "react";

export type MicSignal = "unknown" | "active" | "silent";

type MicLevelMeterProps = {
  stream: MediaStream | null;
  muted?: boolean;
  variant?: "light" | "dark";
  onSignalChange?: (signal: "active" | "silent") => void;
};

const BAR_COUNT = 12;
const BAR_HEIGHTS = [38, 58, 76, 54, 46, 82, 100, 72, 60, 90, 100, 68];
const ACTIVE_RMS_THRESHOLD = 0.012;
const SILENCE_REPORT_MS = 2200;

export function MicLevelMeter({
  stream,
  muted = false,
  variant = "light",
  onSignalChange,
}: MicLevelMeterProps) {
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    const bars = barsRef.current;
    const setLit = (count: number) => {
      for (let index = 0; index < bars.length; index += 1) {
        bars[index]?.classList.toggle("is-on", index < count);
      }
    };

    setLit(0);
    if (!stream || muted) return;

    const AudioContextClass =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    let context: AudioContext;
    try {
      context = new AudioContextClass();
    } catch {
      return;
    }

    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    try {
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
    } catch {
      void context.close().catch(() => undefined);
      return;
    }

    const samples = new Float32Array(analyser.fftSize);
    let frame = 0;
    let disposed = false;
    let smoothed = 0;
    let quietSince: number | null = null;
    let lastSignal: "active" | "silent" | null = null;

    const report = (signal: "active" | "silent") => {
      if (lastSignal === signal) return;
      lastSignal = signal;
      onSignalChange?.(signal);
    };

    const resume = () => {
      if (context.state === "suspended") {
        void context.resume().catch(() => undefined);
      }
    };

    resume();
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);

    const tick = () => {
      if (disposed || !analyser) return;
      frame = window.requestAnimationFrame(tick);

      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let index = 0; index < samples.length; index += 1) {
        sum += samples[index] * samples[index];
      }
      const rms = Math.sqrt(sum / samples.length);
      const decibels = 20 * Math.log10(Math.max(rms, 0.000001));
      // Map roughly -55 dBFS to 0 and -12 dBFS to 1.
      const normalized = Math.min(1, Math.max(0, (decibels + 55) / 43));
      smoothed = normalized > smoothed ? normalized : smoothed * 0.88 + normalized * 0.12;
      setLit(Math.round(smoothed * BAR_COUNT));

      const now = performance.now();
      if (rms > ACTIVE_RMS_THRESHOLD) {
        quietSince = null;
        report("active");
      } else if (quietSince === null) {
        quietSince = now;
      } else if (now - quietSince > SILENCE_REPORT_MS) {
        report("silent");
      }
    };

    frame = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
      try {
        source?.disconnect();
        analyser?.disconnect();
      } catch {
        // Nodes are already disconnected.
      }
      void context.close().catch(() => undefined);
      setLit(0);
    };
  }, [stream, muted, onSignalChange]);

  return (
    <span
      className={`mic-meter mic-meter-${variant}`}
      role="img"
      aria-label={muted ? "Microphone muted" : "Live microphone level"}
    >
      <span className="mic-meter-bars" aria-hidden="true">
        {BAR_HEIGHTS.map((height, index) => (
          <span
            key={index}
            ref={(node) => {
              barsRef.current[index] = node;
            }}
            className={`mic-meter-bar${index >= 9 ? " is-hot" : index >= 6 ? " is-warm" : ""}`}
            style={{ height: `${height}%` }}
          />
        ))}
      </span>
    </span>
  );
}
