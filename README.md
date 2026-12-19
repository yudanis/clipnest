# Clipnest

A calm, self-hosted video workspace in the spirit of Loom. Record your screen, your camera, or your screen with a camera bubble, then organize everything in a local library with titles, descriptions and timestamped comments.

Everything stays on your machine: videos are saved as files on disk, while metadata and comments live in a small SQLite database.

![Clipnest](https://img.shields.io/badge/Next.js-16-black) ![React](https://img.shields.io/badge/React-19-149eca) ![SQLite](https://img.shields.io/badge/SQLite-local-5b3df5)

## Features

- **Three recording modes**
  - **Screen + camera** — share a tab, window or full screen with a rounded camera bubble composited in the bottom-left or bottom-right corner.
  - **Screen only** — share a tab, window or full screen, with optional system/tab audio where the browser provides it.
  - **Camera only** — a full-frame webcam recording with your microphone.
- **Microphone picker & live level meter** — choose which input device to use (built-in, external, virtual, etc.) and watch the animated level meter before and during recording. If a device is silent, Clipnest tells you to speak or try another microphone instead of letting you record silence blindly.
- **Studio controls** — live preview before recording, elapsed timer, pause/resume, mute/unmute, automatic stop when screen sharing ends, and a re-record step before saving.
- **Review before saving** — play the recording back, add a title (pre-filled from the mode and date) and a description, then save.
- **Library** — searchable and sortable cards with real thumbnails (or a generated fallback), duration, views, comment count and relative date. Press `/` to focus search.
- **Video page** — in-browser player, inline title/description editing, view counting, download, copy link, and delete with confirmation.
- **Built-in compression** — when ffmpeg is installed, new recordings are automatically re-encoded to H.264/AAC MP4 (capped at 1920 px wide, CRF 28) during save. In testing, a 10 s 2560×1080 VP9 clip shrank from 3.6 MB to ~0.5 MB. Older/large recordings can be compressed on demand with the **Compress video** button, and the original file is kept if compression fails or wouldn't make it smaller.
- **Timestamped comments** — the composer attaches the current playback time to new comments (toggleable), and clicking a timestamp badge jumps to that moment. Comments are stored per video with the commenter's name.
- **Local persistence** — recordings stream from disk with HTTP range support for scrubbing, and metadata lives in SQLite with cascading deletes.
- **Polished responsive UI** — custom design system that works on desktop, tablet and mobile, with reduced-motion support.

## Requirements

- **Node.js 20.9 or newer** (Node 24 LTS recommended — `.nvmrc` pins `24`).
- A modern Chromium-based browser (Chrome, Edge, Brave, Arc) for the best recording experience. Recent Firefox and Safari include the APIs Clipnest uses (with an MP4 fallback for Safari), but they haven't been tested as thoroughly as Chromium.
- **ffmpeg** (optional, but recommended) on your `PATH` for automatic video compression. Install it with `brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Debian/Ubuntu, or `winget install Gyan.FFmpeg` on Windows. Without ffmpeg, Clipnest still records and plays WebM/MP4 normally; files are just stored uncompressed and the Compress button explains what's missing.
- Screen recording and camera/microphone access require a **secure context** — `http://localhost` or HTTPS. To try camera or screen capture from another device on your network, put Clipnest behind HTTPS.

> The recording studio is web-only, so screen capture happens in the browser tab. Keep the Clipnest tab open while recording; switching to other apps/windows is fine.

## Getting started

```bash
cd clipnest
nvm use            # picks Node 24 from .nvmrc (or use any Node >= 20.9)
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

For a production build:

```bash
npm run build
npm start
```

### First recording

1. Click **New recording** (or go to `/record`).
2. Allow camera and microphone access when your browser asks. The setup panel shows when each input is ready.
3. Pick **Screen + camera**, **Screen only**, or **Camera only**; toggle the microphone/camera and choose the bubble corner as needed.
4. Press **Start recording**. For screen modes, choose which tab, window or entire screen to share in the browser's picker.
5. Use the floating controls (or the side panel) to mute, pause/resume and stop. If you stop sharing from the browser bar, recording stops automatically.
6. Review the clip, give it a title and description, and press **Save to library**.
7. On the video page, press play, leave comments at specific moments, edit details, copy the link, download or delete.

### Microphone troubleshooting

If your recordings come out silent or too quiet:

1. On the recording setup panel, open **Microphone source** and pick the microphone you actually speak into (for example, the built-in mic instead of a virtual device such as Microsoft Teams Audio or a disconnected headset).
2. Watch the level meter: the bars should move while you talk. "No sound yet — speak or try another microphone" means the chosen input is currently silent.
3. Check your operating system's microphone permission and input level for your browser (macOS: System Settings → Privacy & Security → Microphone, and Sound → Input).
4. During recording, the small meter next to the timer shows your live mic level. A muted mic shows empty bars — click the mic button to unmute.
5. On review and playback, make sure the video element isn't muted and your system output isn't routed to a different device.

### How video compression works

When you press **Save to library**, the browser's raw recording (usually a large VP9 WebM) is uploaded and — if `ffmpeg` is available — re-encoded on the server:

| Setting | Value |
| --- | --- |
| Container / video | MP4 · H.264 (`libx264`, `veryfast`, CRF 28, `yuv420p`) |
| Resolution | Original, downscaled to at most **1920 px wide** (aspect preserved) |
| Audio | AAC, 96 kbps (kept when present) |
| Streaming | `+faststart` so MP4s start playing immediately and seek cleanly |

- The save request finishes once compression is done and returns the updated metadata; the raw file is deleted only after the compressed MP4 is safely stored.
- If compression fails, times out, or produces a file that isn't smaller, the original recording is left untouched.
- Automatic compression is skipped for recordings larger than 300 MB or longer than 15 minutes so saving stays responsive; open the video and use **Compress video** to process those manually.
- Already-stored videos show a **Compress video** button in the Share & manage panel. The Details panel shows the current format (for example `WebM` vs `MP4 · H.264`) and file size.
- ffmpeg runs locally; nothing is uploaded to an external service. Long videos can take a while to re-encode.

## Data & storage

By default Clipnest writes to `./data` inside the project:

```
data/
  clipnest.db        SQLite database (videos + comments)
  uploads/           recorded WebM/MP4 files
  thumbnails/        poster frames
```

Set `CLIPNEST_DATA_DIR` to store everything somewhere else (copy `.env.example` to `.env.local` for persistent config, or pass it inline):

```bash
cp .env.example .env.local   # then edit the path, or:
CLIPNEST_DATA_DIR=/Volumes/Media/clipnest npm start
```

- Recordings are limited to **4 GB** each.
- To back up, stop the server and copy the whole data directory (or let SQLite's WAL checkpoint first by stopping it).
- **There is no authentication.** Anyone who can reach the server can watch, edit, comment on, and delete recordings. Run it locally, or put it behind your own auth/reverse proxy before exposing it to a network you don't fully trust. A copied video link works for anyone who can open it.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server (Turbopack) |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build |
| `npm run typecheck` | Run `tsc --noEmit` |

## How it works

| Area | Files | Notes |
| --- | --- | --- |
| Pages | `app/page.tsx`, `app/record/page.tsx`, `app/videos/[id]/page.tsx` | Server components fetch from SQLite; client components handle interaction |
| Recording | `components/record-studio.tsx`, `lib/media.ts` | `getUserMedia` + `getDisplayMedia` + `MediaRecorder`; screen + camera is drawn to a canvas at up to 1920 px wide and 30 fps; audio tracks are mixed with Web Audio |
| Playback | `app/api/videos/[id]/stream/route.ts` | Streams files from disk with `Range`/`206` support and an optional `?download=1` attachment |
| Metadata | `lib/db.ts`, `lib/videos.ts`, `app/api/videos/**` | `better-sqlite3` with WAL mode and foreign keys; uploads stream directly to disk |
| UI | `components/**`, `app/globals.css` | Custom CSS design tokens; fonts are bundled locally via `@fontsource` |

### Format notes

- Chromium/Firefox record WebM (VP9/VP8 + Opus); Safari records MP4. After recording, WebM files get duration metadata patched with `fix-webm-duration` so native controls show the total length and scrubbing works reliably.
- Thumbnails are captured in the browser from a frame near the start of the recording and uploaded after the video.
- On Chromium, **tab audio** can be included when sharing a browser tab; capturing **entire-screen system audio** depends on the OS and browser.
- The camera bubble is mirrored in the setup self-view (so it feels natural to you) and unmirrored in the recorded output.

## Known limitations / next steps

- Single workspace, no user accounts, teams, roles or private/public visibility levels.
- No trimming, editing, transcription, or upload of existing video files yet.
- No threaded comments or @mentions.
- Screen + camera compositing runs on an HTML canvas in the page; in a background tab, the camera bubble can update less smoothly than the shared screen. Keeping the tab visible (or recording on a second monitor) gives the smoothest result.
- Storage is local disk only; swap the storage helpers for S3/R2/etc. if you want to deploy it as a hosted service.
- For public deployments, add authentication, CSRF protection and HTTPS, and consider a reverse-proxy upload size limit above 4 GB.
