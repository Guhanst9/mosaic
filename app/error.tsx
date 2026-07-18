"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function GlobalPageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("MOSAIC page error:", error);
  }, [error]);

  return (
    <main className="system-page" role="alert">
      <div className="system-page-card">
        <span className="system-page-mark" aria-hidden><i /><i /><i /><i /></span>
        <p className="kicker">Something went wrong</p>
        <h1>This page hit an unexpected error.</h1>
        <p className="detail">
          Nothing you did caused this. Try again, or head back to the home page — no data was lost.
        </p>
        <div className="system-page-actions">
          <button onClick={reset}>Try again</button>
          <Link href="/" className="secondary">Back to MOSAIC</Link>
        </div>
        {error.digest && <p className="system-page-code">Reference: {error.digest}</p>}
      </div>
    </main>
  );
}
