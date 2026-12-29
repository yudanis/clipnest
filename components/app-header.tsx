"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, CircleDot, HardDrive, LoaderCircle, LogOut } from "lucide-react";
import type { PublicUser } from "@/lib/types";
import { Logo } from "./logo";

type AppHeaderProps = {
  user: PublicUser | null;
};

export function AppHeader({ user }: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const onRecordPage = pathname === "/record";
  const onPracticePage = pathname === "/practice" || pathname.startsWith("/practice/");
  const onAuthPage = pathname === "/login" || pathname === "/register";
  const [loggingOut, setLoggingOut] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.avatarUrl]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clearing the local session is best-effort; the login page will still ask for credentials.
    } finally {
      router.replace("/login");
      router.refresh();
    }
  };

  const initial = user?.name.trim().charAt(0).toUpperCase() || "?";
  const showAvatarImage = Boolean(user?.avatarUrl) && !avatarFailed;

  return (
    <header className="app-header">
      <div className="container app-header-inner">
        <div className="app-header-left">
          <Logo />
          {user ? (
            <nav className="app-nav" aria-label="Main navigation">
              <Link
                href="/"
                className={`app-nav-link${pathname === "/" ? " is-active" : ""}`}
                aria-current={pathname === "/" ? "page" : undefined}
              >
                Library
              </Link>
              <Link
                href="/practice"
                className={`app-nav-link${onPracticePage ? " is-active" : ""}`}
                aria-current={onPracticePage ? "page" : undefined}
              >
                Practice
              </Link>
              <Link
                href="/record"
                className={`app-nav-link${onRecordPage ? " is-active" : ""}`}
                aria-current={onRecordPage ? "page" : undefined}
              >
                Record
              </Link>
            </nav>
          ) : null}
        </div>
        <div className="app-header-actions">
          {user ? (
            <>
              {onRecordPage ? (
                <Link href="/" className="btn btn-secondary btn-sm">
                  <ArrowLeft size={16} aria-hidden="true" />
                  Back to library
                </Link>
              ) : (
                <Link href="/record" className="btn btn-primary btn-sm">
                  <CircleDot size={16} aria-hidden="true" />
                  New recording
                </Link>
              )}
              <div className="user-chip" title={`${user.name} · ${user.email}`}>
                <span className="user-avatar" aria-hidden="true">
                  {showAvatarImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.avatarUrl ?? ""}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : (
                    initial
                  )}
                </span>
                <span className="user-chip-copy">
                  <span className="user-chip-name">{user.name}</span>
                  <span className="user-chip-email">{user.email}</span>
                </span>
              </div>
              <button
                type="button"
                className="icon-button header-logout"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
                aria-label="Sign out"
                title="Sign out"
              >
                {loggingOut ? (
                  <LoaderCircle size={17} className="spin" aria-hidden="true" />
                ) : (
                  <LogOut size={17} aria-hidden="true" />
                )}
              </button>
            </>
          ) : onAuthPage ? (
            <span className="local-badge">
              <HardDrive size={14} aria-hidden="true" />
              Private, self-hosted library
            </span>
          ) : (
            <>
              <Link href="/login" className="btn btn-ghost btn-sm">
                Sign in
              </Link>
              <Link href="/register" className="btn btn-primary btn-sm">
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
