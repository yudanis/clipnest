import Link from "next/link";
import { ArrowLeft, Film } from "lucide-react";

export default function NotFound() {
  return (
    <main className="container not-found-page">
      <div className="not-found-art" aria-hidden="true">
        <span className="not-found-letter">4</span>
        <span className="not-found-reel">
          <Film size={34} />
        </span>
        <span className="not-found-letter">4</span>
      </div>
      <p className="eyebrow">
        <span className="eyebrow-dot" />
        Lost backstage
      </p>
      <h1 className="not-found-title">
        This recording <em>wandered off.</em>
      </h1>
      <p className="not-found-text">
        The page you&apos;re looking for doesn&apos;t exist, or the recording may have been moved or
        deleted.
      </p>
      <Link href="/" className="btn btn-primary btn-lg">
        <ArrowLeft size={18} aria-hidden="true" />
        Back to your library
      </Link>
    </main>
  );
}
