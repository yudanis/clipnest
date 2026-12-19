import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="logo" aria-label="Clipnest home">
      <span className="logo-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M9.4 6.9v10.2c0 .8.9 1.3 1.6.8l7.2-5.1a1 1 0 0 0 0-1.6l-7.2-5.1c-.7-.5-1.6 0-1.6.8Z" fill="currentColor" />
        </svg>
        <span className="logo-spark" />
      </span>
      <span className="logo-word">Clipnest</span>
    </Link>
  );
}
