"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, CircleDot, HardDrive } from "lucide-react";
import { Logo } from "./logo";

export function AppHeader() {
  const pathname = usePathname();
  const onRecordPage = pathname === "/record";

  return (
    <header className="app-header">
      <div className="container app-header-inner">
        <div className="app-header-left">
          <Logo />
          <nav className="app-nav" aria-label="Main navigation">
            <Link
              href="/"
              className={`app-nav-link${pathname === "/" ? " is-active" : ""}`}
              aria-current={pathname === "/" ? "page" : undefined}
            >
              Library
            </Link>
            <Link
              href="/record"
              className={`app-nav-link${onRecordPage ? " is-active" : ""}`}
              aria-current={onRecordPage ? "page" : undefined}
            >
              Record
            </Link>
          </nav>
        </div>
        <div className="app-header-actions">
          <span className="local-badge">
            <HardDrive size={14} aria-hidden="true" />
            Stored locally
          </span>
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
        </div>
      </div>
    </header>
  );
}
