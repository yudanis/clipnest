"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

type AuthMode = "login" | "register";

type AuthFormProps = {
  mode: AuthMode;
  next: string;
  errorCode: string | null;
  googleEnabled: boolean;
};

const OAUTH_ERRORS: Record<string, string> = {
  google_not_configured:
    "Google sign-in is ready, but it needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.",
  google_cancelled: "Google sign-in was cancelled.",
  google_expired: "That Google sign-in link expired. Please try again.",
  google_unverified: "Google couldn't confirm that email address, so sign-in was stopped.",
  google_account_conflict: "That email is already linked to a different sign-in method.",
  google_drive_conflict:
    "That Google account is already used for Google Drive storage in another Clipnest account.",
  google_failed: "Google sign-in couldn't be completed. Please try again.",
};

function GoogleMark() {
  return (
    <svg className="google-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.13 0-5.78-2.11-6.73-4.96H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.28a7.2 7.2 0 0 1 0-4.56v-3.1H1.28a12 12 0 0 0 0 10.76l3.99-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l3.99 3.1C6.22 6.87 8.87 4.76 12 4.76Z"
      />
    </svg>
  );
}

function nextHref(pathname: string, next: string): string {
  return next && next !== "/" ? `${pathname}?next=${encodeURIComponent(next)}` : pathname;
}

export function AuthForm({ mode, next, errorCode, googleEnabled }: AuthFormProps) {
  const router = useRouter();
  const isRegister = mode === "register";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    errorCode ? OAUTH_ERRORS[errorCode] ?? "Sign-in couldn't be completed. Please try again." : null,
  );

  const googleHref = `/api/auth/google?next=${encodeURIComponent(next)}`;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    if (isRegister && password !== confirmPassword) {
      setError("Those passwords don't match. Please retype them.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${isRegister ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegister ? { name, email, password } : { email, password },
        ),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        user?: unknown;
        error?: string;
      };
      if (!response.ok || !payload.user) {
        throw new Error(
          payload.error ||
            (isRegister
              ? "Your account could not be created. Please try again."
              : "You could not be signed in. Please try again."),
        );
      }
      router.replace(next);
      router.refresh();
    } catch (submitError) {
      setSubmitting(false);
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Something went wrong. Please try again.",
      );
    }
  };

  return (
    <main className="container auth-page">
      <section className="auth-layout" aria-labelledby="auth-heading">
        <div className="auth-intro">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Your private video library
          </p>
          <h1 className="auth-display">
            Your recordings, <em>just for you.</em>
          </h1>
          <p className="auth-lead">
            Every Clipnest account gets its own library. Record your screen or camera, keep your
            clips private to your login, and pick up the conversation right where you left off.
          </p>
          <ul className="auth-points">
            <li>
              <span className="auth-point-icon" aria-hidden="true">
                <ShieldCheck size={17} />
              </span>
              <div>
                <strong>Private by default</strong>
                <span>Your recordings, comments, views and files belong to your account.</span>
              </div>
            </li>
            <li>
              <span className="auth-point-icon" aria-hidden="true">
                <LockKeyhole size={17} />
              </span>
              <div>
                <strong>Secure sessions</strong>
                <span>Passwords are salted and hashed with scrypt; sessions live in HttpOnly cookies.</span>
              </div>
            </li>
            <li>
              <span className="auth-point-icon" aria-hidden="true">
                <Sparkles size={17} />
              </span>
              <div>
                <strong>Sign in your way</strong>
                <span>Use your email and password, or continue with your Google account.</span>
              </div>
            </li>
          </ul>
        </div>

        <div className="auth-panel card">
          <div className="auth-panel-head">
            <span className="auth-panel-kicker">{isRegister ? "Get started" : "Welcome back"}</span>
            <h2 id="auth-heading" className="auth-title">
              {isRegister ? "Create your account" : "Sign in to Clipnest"}
            </h2>
            <p className="auth-sub">
              {isRegister
                ? "It takes a moment. Your first recording will be waiting on the other side."
                : "Sign in to open your library, record something new, or continue a discussion."}
            </p>
          </div>

          <div className="auth-google">
            {googleEnabled ? (
              <a href={googleHref} className="btn btn-google btn-block btn-lg">
                <GoogleMark />
                Continue with Google
              </a>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-google btn-block btn-lg"
                  disabled
                  title="Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Google sign-in"
                >
                  <GoogleMark />
                  Continue with Google
                </button>
                <p className="auth-google-hint">
                  Google sign-in is built in — add <code>GOOGLE_CLIENT_ID</code> and{" "}
                  <code>GOOGLE_CLIENT_SECRET</code> on the server to switch it on.
                </p>
              </>
            )}
          </div>

          <div className="auth-divider" role="separator">
            <span>or {isRegister ? "sign up" : "sign in"} with email</span>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            {isRegister ? (
              <div className="field">
                <label htmlFor="auth-name">Name</label>
                <input
                  id="auth-name"
                  className="input"
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  maxLength={80}
                  required
                  autoFocus
                />
              </div>
            ) : null}

            <div className="field">
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                className="input"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                inputMode="email"
                maxLength={254}
                required
                autoFocus={!isRegister}
              />
            </div>

            <div className="field">
              <div className="field-label-row">
                <label htmlFor="auth-password">Password</label>
                {isRegister ? <span className="char-count">At least 8 characters</span> : null}
              </div>
              <div className="auth-password">
                <input
                  id="auth-password"
                  className="input"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={isRegister ? "Create a password" : "Your password"}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  minLength={isRegister ? 8 : undefined}
                  maxLength={200}
                  required
                />
                <button
                  type="button"
                  className="auth-reveal"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {isRegister ? (
              <div className="field">
                <label htmlFor="auth-confirm">Confirm password</label>
                <input
                  id="auth-confirm"
                  className="input"
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Retype your password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={200}
                  required
                />
              </div>
            ) : null}

            {error ? (
              <p className="auth-error" role="alert">
                <CircleAlert size={16} aria-hidden="true" />
                <span>{error}</span>
              </p>
            ) : null}

            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
              {submitting ? (
                <LoaderCircle size={18} className="spin" aria-hidden="true" />
              ) : null}
              {submitting
                ? isRegister
                  ? "Creating account…"
                  : "Signing in…"
                : isRegister
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>

          <p className="auth-switch">
            {isRegister ? "Already have an account?" : "New to Clipnest?"}{" "}
            <Link href={nextHref(isRegister ? "/login" : "/register", next)}>
              {isRegister ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
