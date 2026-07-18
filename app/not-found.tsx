import Link from "next/link";

export default function NotFound() {
  return (
    <main className="system-page">
      <div className="system-page-card">
        <span className="system-page-mark" aria-hidden><i /><i /><i /><i /></span>
        <p className="kicker">404 · Not found</p>
        <h1>This page doesn&apos;t exist.</h1>
        <p className="detail">
          The link may be out of date, or the page may have moved. If you were trying to file a report,
          use the public reporting page below — it does not require an account.
        </p>
        <div className="system-page-actions">
          <Link href="/">Back to MOSAIC</Link>
          <Link href="/report" className="secondary">Report an emergency</Link>
        </div>
      </div>
    </main>
  );
}
