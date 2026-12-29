import Link from "next/link";
import { ArrowLeft, CircleAlert, Cloud, CloudOff, HardDrive } from "lucide-react";
import type { DriveStatus } from "@/lib/types";

type RecordGateProps = {
  status: DriveStatus;
};

function setupInstructions(status: DriveStatus): string {
  const needsOAuth = status.missingSetup.includes("google_oauth");
  const needsKey = status.missingSetup.includes("token_key");
  if (needsOAuth && needsKey) {
    return "An admin needs to add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, enable the Google Drive API and register the Drive callback URI in Google Cloud, and set CLIPNEST_TOKEN_KEY. Then restart Clipnest.";
  }
  if (needsOAuth) {
    return "An admin needs to add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, enable the Google Drive API and register the Drive callback URI in Google Cloud. Then restart Clipnest.";
  }
  return "An admin needs to set CLIPNEST_TOKEN_KEY to a random 32-byte base64 key (for example: openssl rand -base64 32). Then restart Clipnest.";
}

/** Shown on /record when the signed-in user hasn't connected Google Drive yet. */
export function RecordGate({ status }: RecordGateProps) {
  const configured = status.configured;
  const reconnect = status.needsReconnect;
  const localCount = status.migration.localVideos;

  return (
    <main className="container studio-page">
      <div className="studio-head">
        <div className="studio-head-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Recording studio
          </p>
          <h1 className="studio-title">
            Connect <em>Google Drive</em>
          </h1>
          <p className="studio-sub">
            New recordings are saved to your own Google Drive, so Clipnest needs access before you
            hit record.
          </p>
        </div>
      </div>

      <section
        className={`drive-gate card${reconnect ? " is-warning" : ""}`}
        aria-labelledby="drive-gate-heading"
      >
        <span className="drive-gate-icon" aria-hidden="true">
          {reconnect ? <CloudOff size={28} /> : configured ? <Cloud size={28} /> : <HardDrive size={28} />}
        </span>
        <div className="drive-gate-copy">
          <h2 id="drive-gate-heading" className="drive-gate-title">
            {!configured
              ? "Google Drive isn't configured yet"
              : reconnect
                ? "Reconnect your Google Drive"
                : "Connect Google Drive to start recording"}
          </h2>
          {!configured ? (
            <p>{setupInstructions(status)}</p>
          ) : reconnect ? (
            <p>
              Clipnest can&apos;t reach the Google Drive connected to this account
              {status.googleEmail ? ` (${status.googleEmail})` : ""}. Reconnect it to record and
              play Drive-stored videos again.
              {localCount > 0
                ? ` ${localCount} ${localCount === 1 ? "recording is" : "recordings are"} still safely on this server.`
                : ""}
            </p>
          ) : (
            <p>
              Clipnest keeps each account&apos;s recordings in a private “Clipnest” folder in that
              account&apos;s own Google Drive. Connect once — you&apos;ll see a Google permission
              screen for Drive access.
              {localCount > 0
                ? ` Your ${localCount} existing ${localCount === 1 ? "recording" : "recordings"} will move over automatically after you connect.`
                : ""}
            </p>
          )}

          {!configured ? (
            <p className="drive-gate-note">
              <CircleAlert size={15} aria-hidden="true" />
              <span>
                Existing recordings on this server stay available in your library in the meantime.
              </span>
            </p>
          ) : null}

          <div className="drive-gate-actions">
            {configured ? (
              <a
                href={`/api/auth/google/drive?next=${encodeURIComponent("/record")}`}
                className="btn btn-primary btn-lg"
              >
                <Cloud size={19} aria-hidden="true" />
                {reconnect ? "Reconnect Google Drive" : "Connect Google Drive"}
              </a>
            ) : null}
            <Link href="/" className="btn btn-secondary btn-lg">
              <ArrowLeft size={17} aria-hidden="true" />
              Back to library
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
