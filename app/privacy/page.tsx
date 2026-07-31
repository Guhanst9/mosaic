import { ArrowLeft } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "Privacy notice · MOSAIC" };

export default function PrivacyPage() {
  return (
    <main className="legal-shell">
      <Link href="/" className="login-back"><ArrowLeft /> MOSAIC home</Link>
      <article className="legal-card">
        <p className="report-eyebrow">Privacy notice</p>
        <h1>What MOSAIC collects and how it is handled</h1>
        <p className="legal-lede">
          MOSAIC is an operator-reviewed emergency reporting tool. It is not 911 and does not dispatch responders.
          This notice describes what a report collects, who processes it, and how to have it deleted. It is written
          for a prototype deployment; a production pilot would attach the operating organization&apos;s own policy.
        </p>

        <h2>What we collect</h2>
        <ul>
          <li>What you type or say in a report, and any photo or voice note you attach.</li>
          <li>A location: your device coordinates if you share them, or the address/landmark you type.</li>
          <li>An optional callback phone number, if you provide one.</li>
          <li>A receipt ID so you can check status and add updates.</li>
        </ul>

        <h2>Who processes it</h2>
        <ul>
          <li><b>OpenAI</b> — translation, transcription, and structured extraction of report text, audio, and photos.</li>
          <li><b>Twilio</b> — sending and receiving SMS/MMS and voice, including operator replies.</li>
          <li><b>OpenStreetMap / Nominatim</b> — converting coordinates and typed locations to addresses.</li>
          <li>Operators of the deploying organization, who review every report.</li>
        </ul>

        <h2>Retention and deletion</h2>
        <p>
          Reports and evidence are retained while an incident is active and for a limited operational window after.
          You can request deletion of a report and its media at any time using your receipt ID at{" "}
          <Link href="/report/status">the status page</Link>, or by emailing{" "}
          <a href="mailto:privacy@mosaic.ops">privacy@mosaic.ops</a>. Deletion removes the report content, media, and
          associated audit entries for that receipt.
        </p>

        <h2>Your choices</h2>
        <p>
          Sharing precise location, photos, voice, and a phone number is optional; a report works with less. If you
          are in immediate danger, call 911 — MOSAIC does not replace emergency dispatch.
        </p>
      </article>
    </main>
  );
}
