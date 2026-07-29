"use client";

import { AlertTriangle, ArrowLeft, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

interface StatusResult {
  submissionId: string;
  workspaceId?: string;
  channel: string;
  status: string;
  statusCopy: string;
  createdAt: string;
  updatedAt: string;
  rawText: string;
  transcript?: string;
  locationText?: string;
  understood: { summary: string; incidentType: string; location: string } | null;
  error?: string;
  incident: { id: string; type: string; priority: string; status: string } | null;
  canFollowUp: boolean;
  replies: Array<{ time: string; message: string; language: string }>;
  followUps: Array<{ time: string; text: string }>;
}

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function PublicStatusForm() {
  const [id, setId] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [status, setStatus] = useState<StatusResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [update, setUpdate] = useState("");
  const [updating, setUpdating] = useState(false);
  const [updateNotice, setUpdateNotice] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("id");
    setWorkspace(params.get("workspace") || "");
    if (fromUrl) {
      setId(fromUrl);
      void lookup(fromUrl);
    }
    // Only run once on mount to prefill from a receipt-screen link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function lookup(receiptId: string) {
    if (!receiptId.trim()) return setError("Enter the receipt ID from your report.");
    setBusy(true);
    setError("");
    setUpdateNotice("");
    try {
      const response = await fetch(`/api/public-reports/${encodeURIComponent(receiptId.trim())}/status`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Report not found");
      setStatus(data);
      if (data.workspaceId === "uw-seattle" || data.workspaceId === "seattleu-first-hill") setWorkspace(data.workspaceId);
    } catch (problem) {
      setStatus(null);
      setError(problem instanceof Error ? problem.message : "Report not found");
    } finally {
      setBusy(false);
    }
  }

  async function sendUpdate(event: React.FormEvent) {
    event.preventDefault();
    if (!status || update.trim().length < 3) return setError("Add a few words describing what changed.");
    setUpdating(true);
    setError("");
    try {
      const response = await fetch(`/api/public-reports/${encodeURIComponent(status.submissionId)}/followup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: update.trim() })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Update could not be sent");
      setUpdate("");
      setUpdateNotice(data.reprocessing ? "Update received — MOSAIC is re-analyzing your report." : "Update received and added to the incident record.");
      await lookup(status.submissionId);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Update could not be sent");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <main className={["report-shell", workspace === "uw-seattle" && "report-shell-uw", workspace === "seattleu-first-hill" && "report-shell-seattleu"].filter(Boolean).join(" ")}>
      <header className="report-topbar">
        <Link href={workspace === "uw-seattle" ? "/report/uw" : workspace === "seattleu-first-hill" ? "/report/seattleu" : "/report"}><ArrowLeft /> Report</Link>
        <span>{workspace === "uw-seattle" ? "UW Seattle report check" : workspace === "seattleu-first-hill" ? "Seattle U report check" : "Check report status"}</span>
      </header>
      <section className="report-card">
        <div className="report-heading">
          <p className="report-eyebrow">Track what you sent</p>
          <h1>Check your report status</h1>
          <p>Enter the receipt ID you were given after sending a report to see what MOSAIC understood and add an update if anything has changed.</p>
        </div>
        <form onSubmit={event => { event.preventDefault(); void lookup(id); }}>
          <label className="report-field compact">
            <span>Receipt ID</span>
            <input value={id} onChange={event => setId(event.target.value)} placeholder="MR-XXXXXXXX" spellCheck={false} autoComplete="off" />
          </label>
          {error && <div className="report-error" role="alert"><AlertTriangle />{error}</div>}
          <button className="submit-report" disabled={busy}><Search size={16} />{busy ? "Checking…" : "Check status"}</button>
        </form>

        {status && (
          <section className="status-result">
            <div className={`status-chip status-${status.status.toLowerCase()}`}>{status.statusCopy}</div>
            <dl className="status-meta">
              <div><dt>Received</dt><dd>{dateFormat.format(new Date(status.createdAt))}</dd></div>
              <div><dt>Last updated</dt><dd>{dateFormat.format(new Date(status.updatedAt))}</dd></div>
              {status.incident && <div><dt>Linked incident</dt><dd>{status.incident.type} · {status.incident.priority}</dd></div>}
            </dl>

            {status.understood && (
              <div className="status-block">
                <b>What MOSAIC understood</b>
                <p>{status.understood.summary}</p>
                <small>{status.understood.incidentType} · {status.understood.location}</small>
              </div>
            )}

            {status.replies.length > 0 && (
              <div className="status-block">
                <b>Messages from the command center</b>
                {status.replies.map((reply, index) => (
                  <p key={index}>{reply.message}<small>{dateFormat.format(new Date(reply.time))}</small></p>
                ))}
              </div>
            )}

            {status.followUps.length > 0 && (
              <div className="status-block">
                <b>Your updates</b>
                {status.followUps.map((item, index) => (
                  <p key={index}>{item.text}<small>{dateFormat.format(new Date(item.time))}</small></p>
                ))}
              </div>
            )}

            {updateNotice && <div className="status-notice" aria-live="polite">{updateNotice}</div>}

            {status.canFollowUp ? (
              <form onSubmit={sendUpdate} className="status-followup-form">
                <label className="report-field">
                  <span>Add an update</span>
                  <textarea
                    value={update}
                    onChange={event => setUpdate(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    placeholder="Example: The water is rising faster now, two more people are on the roof."
                  />
                </label>
                <button className="submit-report" disabled={updating}>{updating ? "Sending update…" : "Send update"}</button>
              </form>
            ) : (
              <p className="status-closed-note">This report was closed and can no longer be updated. Send a new report if the situation continues.</p>
            )}
          </section>
        )}
      </section>
    </main>
  );
}
