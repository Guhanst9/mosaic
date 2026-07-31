import { ArrowLeft, Mail } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "Request access · MOSAIC" };

export default function RequestAccessPage() {
  return (
    <main className="login-shell">
      <Link href="/" className="login-back"><ArrowLeft /> MOSAIC home</Link>
      <section className="login-card">
        <p className="report-eyebrow">For emergency operations teams</p>
        <h1>Bring MOSAIC to your team</h1>
        <p>
          Tell us about your operation and the languages your reporters speak. We pilot with campus safety,
          county non-emergency lines, and community response teams. MOSAIC is a reporting line, not 911.
        </p>
        <a className="request-cta" href="mailto:hello@mosaic.ops?subject=MOSAIC%20access%20request">
          <Mail size={16} /> Email the team
        </a>
        <p className="request-note">Prefer to look first? <Link href="/login">Open the command center</Link>.</p>
      </section>
    </main>
  );
}
