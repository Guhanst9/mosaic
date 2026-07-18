"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("MOSAIC command center error:", error);
  }, [error]);

  return (
    <main className="system-page" role="alert">
      <div className="system-page-card">
        <span className="system-page-mark" aria-hidden><i /><i /><i /><i /></span>
        <p className="kicker">Command center error</p>
        <h1>The operations workspace hit an error.</h1>
        <p className="detail">
          Live incident data was not affected — this only broke the dashboard rendering it. Reload the
          workspace to reconnect.
        </p>
        <div className="system-page-actions">
          <button onClick={reset}>Reload workspace</button>
          <Link href="/" className="secondary">Back to MOSAIC</Link>
        </div>
        {error.digest && <p className="system-page-code">Reference: {error.digest}</p>}
      </div>
    </main>
  );
}
