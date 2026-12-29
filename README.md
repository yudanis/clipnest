# Clipnest

A calm, self-hosted video workspace in the spirit of Loom. Record your screen, your camera, or your screen with a camera bubble, then organize everything in a library with titles, descriptions and timestamped comments.

Every account has its own private library and its own Google Drive storage: when Drive is connected, new recordings are saved to a visible `Clipnest` folder in the signed-in user's Google Drive, while accounts, sessions, video metadata, comments and encrypted Drive tokens live in a small SQLite database on your server. Recording and interview practice both work without Drive too — files save privately on this server until Drive is connected, then move there automatically.

![Clipnest](https://img.shields.io/badge/Next.js-16-black) ![React](https://img.shields.io/badge/React-19-149eca) ![SQLite](https://img.shields.io/badge/SQLite-local-5b3df5)

## Features

- **Accounts & private libraries** — register and sign in with email and password, or **Continue with Google** when OAuth credentials are configured. Each account only sees, records, edits and comments on its own recordings; other accounts get a 404. The first account registered on a server also claims any recordings created before accounts existed.
- **Secure sessions** — passwords are salted and hashed with scrypt, session tokens are stored hashed in SQLite, and the session cookie is `HttpOnly` + `SameSite=Lax` (plus `Secure` over HTTPS). Signing out revokes the session on the server immediately.
- **Three recording modes**
  - **Screen + camera** — share a tab, window or full screen with a rounded camera bubble composited in the bottom-left or bottom-right corner.
  - **Screen only** — share a tab, window or full screen, with optional system/tab audio where the browser provides it.
  - **Camera only** — a full-frame webcam recording with your microphone.
- **Microphone picker & live level meter** — choose which input device to use (built-in, external, virtual, etc.) and watch the animated level meter before and during recording. If a device is silent, Clipnest tells you to speak or try another microphone instead of letting you record silence blindly.
- **Studio controls** — live preview before recording, elapsed timer, pause/resume, mute/unmute, automatic stop when screen sharing ends, and a re-record step before saving.
- **Review before saving** — play the recording back, add a title (pre-filled from the mode and date) and a description, then save.
- **Library** — searchable and sortable cards with real thumbnails (or a generated fallback), duration, views, comment count and relative date. Press `/` to focus search.
- **Video page** — in-browser player, inline title/description editing, view counting, download, copy link, and delete with confirmation.
- **Per-user Google Drive storage** — each account can connect its own Google Drive through a separate OAuth flow (`drive.file` scope only — Clipnest can only see files it creates). With Drive connected, new recordings are saved to a `Clipnest` folder there, using that account's storage quota. Without Drive, recording and practice still work: files are kept privately on this server and migrated to Drive automatically once it's connected. Playback, downloads, thumbnails and compression are proxied through Clipnest, so no raw Drive links or Drive access ever reach the browser, and other Clipnest accounts still get a 404 for recordings they don't own.
- **Automatic migration of existing recordings** — recordings created before Drive storage existed stay playable from local disk until their owner connects Google Drive; they are then moved to Drive automatically in the background (with progress, retry, restart recovery, and local copies removed only after the Drive upload is recorded).
- **Built-in compression** — when ffmpeg is installed, new recordings are temporarily written to local disk, automatically re-encoded to H.264/AAC MP4 (capped at 1920 px wide, CRF 28) and only then uploaded to Drive. In testing, a 10 s 2560×1080 VP9 clip shrank from 3.6 MB to ~0.5 MB. Older/large recordings can be compressed on demand with the **Compress video** button; Drive-stored videos are downloaded to a temp folder, re-encoded, uploaded as a new Drive file, and swapped in atomically. The original file is kept if compression fails or wouldn't make it smaller.
- **Interview practice** — a seeded bank of 12 behavioral questions across Teamwork, Conflict, Failure, Leadership, Ambiguity and Impact. Each question page shows why interviewers ask it, what a strong answer covers, common pitfalls and the five-dimension rubric. Record a timed answer (camera + microphone, pause/resume/mute, auto-stop at 5:00), then rewatch it in your attempt history and leave a private self-rating and notes. Practice works even when Google Drive isn't connected: answers save privately on this server and move into your Google Drive automatically once you connect it. Practice answers are ordinary recordings in your library, so they stream, compress and delete through the same pipeline; other accounts get a 404. AI transcription and feedback are not part of this phase.
- **Timestamped comments** — the composer attaches the current playback time to new comments (toggleable), and clicking a timestamp badge jumps to that moment. Comments are stored per video with the commenter's name.
- **Reliable delivery** — recordings stream with HTTP range support (`Range`/`206`) for scrubbing on both local disk and Google Drive, thumbnails are proxied from Drive (or local disk until migrated), and metadata lives in SQLite with cascading deletes.
- **Polished responsive UI** — custom design system that works on desktop, tablet and mobile, with reduced-motion support.

## Requirements

- **Node.js 20.9 or newer** (Node 24 LTS recommended — `.nvmrc` pins `24`).
- **Google Cloud OAuth credentials** (optional) with the Google Drive API enabled, plus a `CLIPNEST_TOKEN_KEY` secret — needed to connect Google Drive and sync recordings and practice answers there. Recording and practice both work without them; files stay privately on this server until Drive is set up and connected. See [Google Drive storage setup](#google-drive-storage-optional-auto-sync).
- A modern Chromium-based browser (Chrome, Edge, Brave, Arc) for the best recording experience. Recent Firefox and Safari include the APIs Clipnest uses (with an MP4 fallback for Safari), but they haven't been tested as thoroughly as Chromium.
- **ffmpeg** (optional, but recommended) on your `PATH` for automatic video compression. Install it with `brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Debian/Ubuntu, or `winget install Gyan.FFmpeg` on Windows. Without ffmpeg, Clipnest still records and plays WebM/MP4 normally; files are just stored uncompressed and the Compress button explains what's missing.
- Screen recording and camera/microphone access require a **secure context** — `http://localhost` or HTTPS. To try camera or screen capture from another device on your network, put Clipnest behind HTTPS.

> The recording studio is web-only, so screen capture happens in the browser tab. Keep the Clipnest tab open while recording; switching to other apps/windows is fine.

## Getting started

```bash
cd clipnest
nvm use            # picks Node 24 from .nvmrc (or use any Node >= 20.9)
yarn install
yarn dev
```

Open [http://localhost:3000](http://localhost:3000). You will be asked to create an account or sign in before you can record or watch anything.

Clipnest uses [Yarn](https://yarnpkg.com/) (classic v1) as its package manager; `yarn.lock` pins the exact dependency versions.

For a production build:

```bash
yarn build
yarn start
```

### First steps

1. Open Clipnest and choose **Create an account** (name, email, password of at least 8 characters), or **Continue with Google** if Google sign-in is configured.
2. If this server had recordings before accounts were added, the **first account registered claims those legacy recordings** so nothing is lost. Later accounts start with an empty library.
3. Optional: complete the Google Drive setup below and connect Google Drive from the library page to store recordings in your own Drive. You can start recording right away — files stay privately on this server until you connect Drive.

### First recording

1. Optional: connect Google Drive from the library if you want recordings stored there. Without it, recordings save privately on this server and move to Drive automatically once you connect.
2. Click **New recording** (or go to `/record`).
3. Allow camera and microphone access when your browser asks. The setup panel shows when each input is ready.
4. Pick **Screen + camera**, **Screen only**, or **Camera only**; toggle the microphone/camera and choose the bubble corner as needed.
5. Press **Start recording**. For screen modes, choose which tab, window or entire screen to share in the browser's picker.
6. Use the floating controls (or the side panel) to mute, pause/resume and stop. If you stop sharing from the browser bar, recording stops automatically.
7. Review the clip, give it a title and description, and press **Save to library**. Clipnest compresses it locally, uploads it to your Google Drive `Clipnest` folder, then deletes its temporary local copy.
8. On the video page, press play, leave comments at specific moments, edit details, copy the link, download, compress or delete (which also removes the files from Google Drive).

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

- The save request finishes once compression is done, the file is uploaded to Google Drive and the metadata is stored; temporary local files are deleted afterwards.
- If compression fails, times out, or produces a file that isn't smaller, the original recording is uploaded untouched.
- Automatic compression is skipped for recordings larger than 300 MB or longer than 15 minutes so saving stays responsive; open the video and use **Compress video** to process those manually.
- Already-stored videos show a **Compress video** button in the Share & manage panel. For Drive-stored videos, Clipnest downloads the file to a temp folder, re-encodes it, uploads the compressed MP4 as a new Drive file, swaps the metadata, and then removes the old Drive file (a cleanup failure only leaves an extra file in Drive and is logged). The Details panel shows the current format (for example `WebM` vs `MP4 · H.264`), file size and storage location (Google Drive or This server).
- ffmpeg runs locally; no video bytes go to any AI or third-party service during compression. Long videos can take a while to re-encode.

## Accounts & Google sign-in

Clipnest ships with built-in email/password accounts and optional Google OAuth. No extra packages are needed.

### Email & password

- Registration requires a name, a valid email address and a password of at least 8 characters.
- Sessions last 30 days and are revoked on sign-out.
- Passwords and session tokens are never stored in plain text.
- There is no password-reset email flow yet; if you forget a password, register another account or reset it directly in `clipnest.db`.

### Enable "Continue with Google"

The Google button uses OAuth 2.0 Authorization Code flow with PKCE and requests only `openid email profile` — it signs you in with your Google/Gmail address and reads your basic profile (name, email, avatar). Clipnest does **not** request Gmail mailbox access or store Google access/refresh tokens.

1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials) and pick or create a project.
2. Configure the OAuth consent screen (External or Internal) with the scopes `openid`, `email`, `profile`. While the app is in **Testing**, add the Google accounts you want to allow as test users.
3. Click **Create credentials → OAuth client ID → Web application**.
4. Under **Authorized redirect URIs**, add exactly:
   - `http://localhost:3000/api/auth/google/callback` for local development
   - plus `https://your-domain.example/api/auth/google/callback` for each deployed origin
5. Put the client ID and secret in `.env.local` (or your deployment's environment):

```bash
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
```

6. Restart Clipnest. The **Continue with Google** button on `/login` and `/register` becomes active. If it is not configured, the button stays disabled and the login page explains what is missing.

If Clipnest is reached through a different host, port or reverse proxy, set the public origin too so the redirect URI matches Google Console:

```bash
CLIPNEST_APP_URL=https://your-domain.example
# or override just the callback:
GOOGLE_REDIRECT_URI=https://your-domain.example/api/auth/google/callback
```

If someone signs in with Google using the same email as an existing password account, the two are linked automatically. Accounts are keyed by Google's stable `sub` claim, and unverified Google emails are rejected.

## Google Drive storage (optional, auto-sync)

Google Drive storage uses the same OAuth client as Google sign-in, with a separate **Connect Google Drive** flow per Clipnest account.

1. In [Google Cloud Console](https://console.cloud.google.com/), select or create the project that owns your OAuth client.
2. Under **APIs & Services → Library**, enable the **Google Drive API**.
3. Under **APIs & Services → OAuth consent screen**, add the scope `https://www.googleapis.com/auth/drive.file`. While the app is in **Testing** mode, add every Google account that will connect Drive as a test user.
4. Under **Credentials → OAuth client ID → Web application → Authorized redirect URIs**, add both:
   - `http://localhost:3000/api/auth/google/callback` (sign-in)
   - `http://localhost:3000/api/auth/google/drive/callback` (Drive connection)
   - plus the same two paths on `https://your-domain.example` for each deployed origin.
5. Generate an encryption key and add it to `.env.local` with the client credentials:

```bash
openssl rand -base64 32   # copy the output into CLIPNEST_TOKEN_KEY
```

```bash
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
CLIPNEST_TOKEN_KEY=your-base64-key
```

6. Restart Clipnest and click **Connect Google Drive** in the library (or open `/record` or Practice, which show the same optional prompt).

How it behaves:

- **Scopes:** the Drive flow requests `openid email profile` and `https://www.googleapis.com/auth/drive.file` with Authorization Code + PKCE, `access_type=offline` and `prompt=select_account consent`. `drive.file` only lets Clipnest create and access files it created itself; it cannot browse the rest of your Drive, and Gmail is never requested.
- **Folder & files:** each connection gets a visible `Clipnest` folder in that Google account's My Drive. Video bytes, poster thumbnails and compressed replacements are stored there and nowhere else. SQLite stores only metadata and encrypted OAuth tokens.
- **One Google account per Clipnest account:** if a Google account is already linked to a different Clipnest account or Google sign-in user, connecting it fails with `account_in_use`. If a Drive connection already holds Clipnest files, it cannot be switched to a different Google account (`account_mismatch`).
- **Proxy only:** the browser uploads recordings to Clipnest, which uploads to Drive in resumable 8 MiB chunks. Playback, downloads and thumbnails are streamed back through Clipnest; the browser never receives Drive URLs, file IDs or access tokens.
- **Without Drive:** recording and practice still work. New files (and their poster frames) are saved privately on this server, marked `local`, and stream, compress and delete through the same owner-scoped endpoints. `/record` and practice pages show the Drive panel as an optional connect prompt instead of blocking. When the user connects Google Drive, the background migration moves those local files into their Drive automatically; if Drive was connected but needs reconnecting, new recordings are kept on this server until it's reconnected.
- **Quota and auth errors:** Drive quota errors, rate limits and revoked/expired authorizations are returned as `{ "error": "...", "code": "..." }` and shown in the UI with a reconnect prompt when needed. Expired access tokens are refreshed transparently; a revoked token marks the connection `needs_reconnect`.
- **Deletion:** deleting a video removes its Drive files first (a missing Drive file counts as deleted) and only then removes the database row. If Drive cannot be reached, the video stays in the library so nothing is silently orphaned. Deleting every video does not automatically revoke the connection; reconnecting the same Google account reuses it, and connecting a different Google account is allowed once no Drive files remain.

If Clipnest is reached through a different host, port or reverse proxy, also set:

```bash
CLIPNEST_APP_URL=https://your-domain.example
# or override just the Drive callback:
GOOGLE_DRIVE_REDIRECT_URI=https://your-domain.example/api/auth/google/drive/callback
```

For automated tests, `GOOGLE_AUTH_URL`, `GOOGLE_TOKEN_URL`, `GOOGLE_USERINFO_URL`, `GOOGLE_DRIVE_API_URL` and `GOOGLE_DRIVE_UPLOAD_URL` can point at a mock Google server; leave them unset in production. If `CLIPNEST_TOKEN_KEY` is missing or invalid, Drive connection is disabled and the UI explains that the server is not configured. Changing or losing the key means existing connections must reconnect.

### Migrating existing local recordings

Recordings created before Drive storage was added keep `storage_provider = 'local'`. Their owner sees a Drive panel in the library showing how many files are waiting.

- On the first successful Drive connection, Clipnest starts a background migration for that user's local videos. Progress is shown in the Drive panel and survives page reloads.
- For each video, Clipnest uploads the video and poster to the user's `Clipnest` folder, then atomically promotes the metadata row to `drive` and deletes the local copies only after promotion succeeds.
- A failed upload (for example, quota exceeded) leaves that video local and playable; fixed quota or network problems can be retried with **Retry migration** (`POST /api/drive/migrate`).
- A migration interrupted by a server restart is resumed the next time the Drive status endpoint is polled (`GET /api/drive/status`). Migrations are keyed per user, so two users never block each other.

## Interview practice (Phase A)

Sign in and open **Practice** in the header (or `/practice`).

- **Question bank** — 12 behavioral questions (two per competency) with warm-up, core and stretch difficulties. Questions live in the `interview_questions` table and are re-synced from `lib/practice-content.ts` on every server start, so the bank survives upgrades and never duplicates.
- **Answer guidance** — each question includes why interviewers ask it, what a strong answer covers, what to avoid, a suggested length (1:30–2:00) and the shared rubric: structure, specificity, ownership, impact and reflection.
- **Practice recorder** — a focused camera + microphone recorder at `/practice/[slug]`. It shows a live preview, suggested-length progress, pause/resume, mute and stop, and stops automatically at 5:00. After recording you can play the answer back before saving or record it again.
- **Works with or without Google Drive** — every answer is compressed locally when ffmpeg is available and stored as a normal video row linked to an `interview_answers` row. When Google Drive is connected, it is uploaded straight to the same `Clipnest` folder. When Drive isn't connected (or needs reconnecting), the answer is kept privately on this server instead and the page shows the Drive panel as an optional connect prompt. Once the user connects Drive, the existing background migration moves those answers and their poster frames into their Drive automatically — the same way library recordings behave.
- **Attempt history & self-review** — `/practice` shows your recent attempts and per-question attempt counts; `/practice/answers/[id]` plays the attempt and lets you save a 1–5 self-rating and private notes. Attempts are scoped to the signed-in account, and deleting an attempt removes its Drive recording, comments and self-review.
- **Not in this phase** — transcription, rubric scoring by an AI model, score trends, sharing/mentor review, coding mode and a live interviewer. The `interview_answers` table already has columns for transcript, evaluation, model and score so those phases can build on it without another migration.

## Data & storage

By default Clipnest writes to `./data` inside the project:

```
data/
  clipnest.db        SQLite database (users, sessions, videos, comments, drive_connections, interview_questions, interview_answers)
  uploads/           temporary uploads and legacy local recordings awaiting migration
  thumbnails/        temporary posters and legacy local posters awaiting migration
```

Once a recording is promoted to Drive, its local file and thumbnail are deleted. `uploads/` and `thumbnails/` only hold in-flight temporary files and not-yet-migrated legacy media.

Set `CLIPNEST_DATA_DIR` to store everything somewhere else (copy `.env.example` to `.env.local` for persistent config, or pass it inline):

```bash
cp .env.example .env.local   # then edit the path, or:
CLIPNEST_DATA_DIR=/Volumes/Media/clipnest yarn start
```

- Recordings are limited to **4 GB** each. Video bytes live in each user's Google Drive, so Drive storage limits and quotas apply per connected Google account.
- To back up Clipnest itself, stop the server and copy the whole data directory (or let SQLite's WAL checkpoint first by stopping it). Back up video files in Google Drive separately; deleting the SQLite database loses the metadata that maps videos to Drive file IDs.
- **Authentication is required.** Pages redirect to `/login`; every `/api/videos/**` and `/api/practice/**` endpoint (including streams and thumbnails) returns `401` without a valid session and `404` when a recording or practice attempt belongs to another account.
- **Libraries are private per account.** A copied video URL only works while signed in as the account that owns that recording. There are no public share links or team workspaces yet.
- **Legacy data:** recordings created before accounts existed have `user_id = NULL` until the first account is registered on that database; that first account claims them automatically in the same transaction as its creation. Back up `data/` before upgrading if you want an extra safety copy.
- **Deployment:** serve Clipnest over HTTPS (the session cookie automatically gains `Secure` behind an HTTPS reverse proxy). Set `CLIPNEST_APP_URL` / `GOOGLE_REDIRECT_URI` / `GOOGLE_DRIVE_REDIRECT_URI` to your public origin when using Google sign-in and Drive. Session tokens are stored hashed in SQLite and Drive OAuth tokens are encrypted with `CLIPNEST_TOKEN_KEY`, so treat `data/clipnest.db` and the key as sensitive. Make sure the server has temp-disk space for resumable uploads and Drive video compression.

## Scripts

| Command | Description |
| --- | --- |
| `yarn install` | Install dependencies (or `yarn --frozen-lockfile` in CI) |
| `yarn dev` | Start the development server (Turbopack) |
| `yarn build` | Create a production build |
| `yarn start` | Serve the production build |
| `yarn typecheck` | Run `tsc --noEmit` |

## How it works

| Area | Files | Notes |
| --- | --- | --- |
| Pages | `app/page.tsx`, `app/record/page.tsx`, `app/videos/[id]/page.tsx`, `app/login/page.tsx`, `app/register/page.tsx` | Server components require a session and fetch only that user's data; client components handle interaction |
| Accounts | `lib/auth.ts`, `lib/google-oauth.ts`, `app/api/auth/**`, `components/auth-form.tsx` | scrypt password hashes, hashed session tokens in SQLite, HttpOnly cookies, registration/login/logout, Google OAuth 2.0 + PKCE |
| Recording | `components/record-studio.tsx`, `lib/media.ts` | `getUserMedia` + `getDisplayMedia` + `MediaRecorder`; screen + camera is drawn to a canvas at up to 1920 px wide and 30 fps; audio tracks are mixed with Web Audio |
| Playback | `app/api/videos/[id]/stream/route.ts`, `lib/google-drive.ts` | Proxies local disk or Drive files with `Range`/`206` support and an optional `?download=1` attachment |
| Google Drive | `lib/google-drive.ts`, `lib/drive-connections.ts`, `lib/drive-migration.ts`, `lib/token-crypto.ts`, `app/api/drive/**`, `app/api/auth/google/drive/**` | Per-user OAuth connection, encrypted tokens, resumable uploads, folder management, background migration and retry |
| Metadata | `lib/db.ts`, `lib/videos.ts`, `lib/compress.ts`, `lib/video-actions.ts`, `app/api/videos/**` | `better-sqlite3` with WAL mode and foreign keys; every query is scoped to the signed-in user; uploads and compression use temporary local files, then upload to Drive |
| Practice | `lib/practice-content.ts`, `lib/practice.ts`, `app/practice/**`, `app/api/practice/**`, `components/practice-*.tsx` | Seeded question bank, owner-scoped attempt queries, camera+mic practice recorder, self-review, and attempt history; recordings reuse the shared upload pipeline |
| UI | `components/**`, `app/globals.css` | Custom CSS design tokens; fonts are bundled locally via `@fontsource`; Drive panel, record gate and storage-aware video workspace |

### Format notes

- Chromium/Firefox record WebM (VP9/VP8 + Opus); Safari records MP4. After recording, WebM files get duration metadata patched with `fix-webm-duration` so native controls show the total length and scrubbing works reliably.
- Thumbnails are captured in the browser from a frame near the start of the recording and uploaded after the video.
- On Chromium, **tab audio** can be included when sharing a browser tab; capturing **entire-screen system audio** depends on the OS and browser.
- The camera bubble is mirrored in the setup self-view (so it feels natural to you) and unmirrored in the recorded output.

## Known limitations / next steps

- No public share links, team workspaces, roles or private/public visibility levels yet — libraries are strictly per-account.
- No password reset flow, email verification for password accounts, two-factor auth, or Gmail API access (Google sign-in only reads basic profile/email).
- No account deletion UI or Drive disconnect UI yet; deleting rows from `users` cascades to that user's sessions and videos, but Drive files and legacy local files in `data/uploads/` and `data/thumbnails/` must be removed manually if needed.
- No trimming, editing, or upload of existing video files yet.
- Interview practice currently stops at recording and self-review: there is no transcription, AI feedback, scoring rubric output, score trends, mentor sharing, coding mode or live interviewer yet. The `interview_answers` table reserves fields for those next phases.
- No threaded comments or @mentions.
- Screen + camera compositing runs on an HTML canvas in the page; in a background tab, the camera bubble can update less smoothly than the shared screen. Keeping the tab visible (or recording on a second monitor) gives the smoothest result.
- Google Drive is the only remote storage backend; local disk is used for temporary files and for recordings or practice answers saved while Drive isn't connected (until the user connects Drive or deletes them).
- Drive uploads, downloads and compression run inside the Clipnest server process, so very large files and concurrent compressions depend on that machine's bandwidth and temp-disk space.
- For public deployments, put Clipnest behind HTTPS and consider a reverse-proxy upload size limit above 4 GB. Sessions use `SameSite=Lax` cookies and JSON-only mutating endpoints; add a CSRF token layer if you need stricter cross-site protections.
