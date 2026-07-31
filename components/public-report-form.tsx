"use client";

import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, House, LocateFixed, Mic, Square, Upload, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createBrowserSupabase } from "@/lib/supabase-browser";

type Coordinates = { lat: number; lon: number };
type UploadTarget = { slot: "photo" | "audio"; mode: "local" | "supabase"; path: string; token?: string; uploadUrl?: string };
type CampusWorkspaceSlug = "uw-seattle" | "seattleu-first-hill";
type FacilityOption = {
  id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lon: number;
  category?: string;
  campusArea?: string;
};

const workspaceCopy: Record<CampusWorkspaceSlug, { name: string; route: string }> = {
  "uw-seattle": { name: "UW Seattle Campus Safety", route: "/report/uw" },
  "seattleu-first-hill": { name: "Seattle University Campus Safety", route: "/report/seattleu" }
};

export function PublicReportForm({ workspaceSlug, heading = "Report what is happening" }: { workspaceSlug?: CampusWorkspaceSlug; heading?: string }) {
  const [text, setText] = useState("");
  const [location, setLocation] = useState("");
  const [phone, setPhone] = useState("");
  const [coords, setCoords] = useState<Coordinates>();
  const [photo, setPhoto] = useState<File>();
  const [audio, setAudio] = useState<File>();
  const [transcript, setTranscript] = useState("");
  const [originalTranscript, setOriginalTranscript] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptNotice, setTranscriptNotice] = useState("");
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const [facilityId, setFacilityId] = useState("");
  const [facilityResults, setFacilityResults] = useState<FacilityOption[]>([]);
  const recorder = useRef<MediaRecorder | undefined>(undefined);
  const stream = useRef<MediaStream | undefined>(undefined);
  const receiptHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (receipt) receiptHeadingRef.current?.focus();
  }, [receipt]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setElapsed(value => {
      if (value >= 119) recorder.current?.stop();
      return Math.min(120, value + 1);
    }), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => () => {
    stream.current?.getTracks().forEach(track => track.stop());
  }, []);

  useEffect(() => {
    if (!workspaceSlug || location.trim().length < 2) {
      setFacilityResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/public-reports/facilities?workspace=${encodeURIComponent(workspaceSlug)}&q=${encodeURIComponent(location)}`, { signal: controller.signal });
        const data = await response.json();
        if (response.ok) setFacilityResults(data.facilities || []);
      } catch {
        // Autocomplete is an assistive enhancement. Typed locations still work.
      }
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [location, workspaceSlug]);

  function findLocation() {
    if (!navigator.geolocation) return setError("Location sharing is not supported on this device. Type the location instead.");
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      async position => {
        const next = { lat: position.coords.latitude, lon: position.coords.longitude };
        setCoords(next);
        try {
          const response = await fetch(`/api/public-reports/reverse-geocode?lat=${encodeURIComponent(next.lat)}&lon=${encodeURIComponent(next.lon)}`);
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Location lookup failed");
          setLocation(result.location);
        } catch {
          setError("Your coordinates were captured, but the nearby address could not be found. Type a landmark or address below.");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setError("Location access was denied. Type an address, landmark, or cross street instead.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  async function startRecording() {
    setError("");
    setTranscript("");
    setTranscriptNotice("");
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const next = new MediaRecorder(nextStream);
      const chunks: Blob[] = [];
      stream.current = nextStream;
      recorder.current = next;
      next.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      next.onstop = () => {
        const type = (next.mimeType || "audio/webm").split(";")[0];
        const extension = type === "audio/mp4" ? "m4a" : type === "audio/mpeg" ? "mp3" : type === "audio/ogg" ? "ogg" : "webm";
        const recording = new File(chunks, `voice-note-${Date.now()}.${extension}`, { type });
        setAudio(recording);
        void requestTranscript(recording);
        nextStream.getTracks().forEach(track => track.stop());
        setRecording(false);
      };
      setElapsed(0);
      setRecording(true);
      next.start(500);
    } catch {
      setError("Microphone access was not available. You can still type a report.");
    }
  }

  async function requestTranscript(recording: File) {
    setTranscribing(true);
    setTranscriptNotice("");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const form = new FormData();
      form.set("audio", recording);
      const response = await fetch("/api/public-reports/transcribe", { method: "POST", body: form, signal: controller.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Automatic transcription failed");
      setTranscript(result.transcript || "");
      setOriginalTranscript(result.originalTranscript || "");
      setTranscriptNotice(result.transcript ? "Review the English transcript and correct anything that was misheard." : "No speech was detected. The recording will still be sent.");
    } catch {
      setTranscriptNotice("Automatic transcript unavailable. The recording will still be sent for command-center processing.");
    } finally {
      window.clearTimeout(timeout);
      setTranscribing(false);
    }
  }

  // XMLHttpRequest (not fetch) so upload progress is observable — this is the
  // path that matters most: local dev storage is the guaranteed demo path
  // (see README), and it's exactly where a disaster reporter on bad cellular
  // needs to see progress and get an automatic retry instead of a dead spinner.
  function putWithProgress(url: string, file: File, onProgress: (percent: number) => void) {
    return new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      xhr.setRequestHeader("Content-Type", file.type);
      xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        let message = "Evidence upload failed";
        try { message = JSON.parse(xhr.responseText).error || message; } catch { /* non-JSON error body */ }
        reject(new Error(message));
      };
      xhr.onerror = () => reject(new Error("Network error during upload"));
      xhr.send(file);
    });
  }

  async function uploadFile(target: UploadTarget, file: File, onProgress: (percent: number) => void) {
    if (target.mode === "supabase") {
      onProgress(-1); // the Supabase client doesn't expose upload progress — show an indeterminate state instead
      const client = createBrowserSupabase();
      if (!client || !target.token) throw new Error("Secure upload is not configured");
      const { error: uploadError } = await client.storage.from("report-media").uploadToSignedUrl(target.path, target.token, file, { contentType: file.type });
      if (uploadError) throw uploadError;
      return;
    }
    await putWithProgress(target.uploadUrl!, file, onProgress);
  }

  async function uploadWithRetry(target: UploadTarget, file: File, onProgress: (percent: number) => void, attempts = 3) {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await uploadFile(target, file, onProgress);
        onProgress(100);
        return;
      } catch (error) {
        if (attempt === attempts) throw error;
        onProgress(-1);
        await new Promise(resolve => setTimeout(resolve, attempt * 1000));
      }
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!text.trim() && !photo && !audio) return setError("Describe what is happening or add a photo or voice note.");
    if (!coords && !location.trim()) return setError("Share your location or type where the emergency is.");
    if (photo && photo.size > 15 * 1024 * 1024) return setError("The photo must be smaller than 15 MB.");
    if (audio && audio.size > 15 * 1024 * 1024) return setError("The voice note must be smaller than 15 MB.");
    setBusy(true);
    setError("");
    setUploadProgress({});
    try {
      const files = [photo && { slot: "photo", file: photo }, audio && { slot: "audio", file: audio }].filter(Boolean) as Array<{ slot: "photo" | "audio"; file: File }>;
      const init = await fetch("/api/public-reports/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.trim(), voiceTranscript: originalTranscript.trim() || transcript.trim() || undefined,
          workspaceSlug, facilityId: facilityId || undefined,
          locationText: location.trim() || undefined, contactPhone: phone.replace(/[\s().-]/g, "") || undefined,
          lat: coords?.lat, lon: coords?.lon,
          media: files.map(({ slot, file }) => ({ slot, name: file.name, contentType: file.type, size: file.size }))
        })
      });
      const initialized = await init.json();
      if (!init.ok) throw new Error(initialized.error || "The report could not be started");
      setUploadProgress(Object.fromEntries(files.map(item => [item.slot, 0])));
      await Promise.all((initialized.uploadTargets as UploadTarget[]).map(target => {
        const file = files.find(item => item.slot === target.slot)!.file;
        return uploadWithRetry(target, file, percent => setUploadProgress(current => ({ ...current, [target.slot]: percent })));
      }));
      const complete = await fetch(`/api/public-reports/${initialized.submissionId}/complete`, { method: "POST" });
      const result = await complete.json();
      if (!complete.ok) throw new Error(result.error || "The report could not be completed");
      setReceipt(result.submissionId);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (receipt) return (
    <main className={["report-shell", workspaceSlug === "uw-seattle" && "report-shell-uw", workspaceSlug === "seattleu-first-hill" && "report-shell-seattleu"].filter(Boolean).join(" ")}>
      <section className="report-card report-success" aria-live="polite">
        <span className="report-success-icon"><CheckCircle2 /></span>
        <p className="report-eyebrow">Report received</p>
        <h1 tabIndex={-1} ref={receiptHeadingRef}>Thank you for sending what you know.</h1>
        <p>Your report has been sent to the local response team for review. Save this receipt for your records.</p>
        <div className="receipt"><small>RECEIPT ID</small><strong>{receipt}</strong>
          <button type="button" className="copy-receipt" onClick={() => navigator.clipboard?.writeText(receipt)}>Copy</button>
        </div>
        <p className="receipt-note">MOSAIC does not provide emergency dispatch. Use your receipt ID below to check status or add an update.</p>
        <div className="receipt-actions">
          <Link className="exit-report" href="/"><House />Exit to MOSAIC home</Link>
          <Link href={workspaceSlug ? workspaceCopy[workspaceSlug].route : "/report"} onClick={() => window.location.reload()}>Send another report</Link>
        </div>
        <p className="receipt-status-link">
          <Link href={`/report/status?id=${encodeURIComponent(receipt)}${workspaceSlug ? `&workspace=${encodeURIComponent(workspaceSlug)}` : ""}`}>Check status or add an update later</Link>
        </p>
      </section>
    </main>
  );

  return (
    <main className={["report-shell", workspaceSlug === "uw-seattle" && "report-shell-uw", workspaceSlug === "seattleu-first-hill" && "report-shell-seattleu"].filter(Boolean).join(" ")}>
      <a className="report-emergency" href="tel:911">
        <AlertTriangle /> Life-threatening emergency? Call 911 now. This form does not dispatch responders.
      </a>
      <header className="report-topbar">
        <Link href="/"><ArrowLeft /> MOSAIC</Link>
        <span>{workspaceSlug ? workspaceCopy[workspaceSlug].name : "Report a hazard or emergency"}</span>
      </header>
      <section className="report-card">
        <div className="report-heading">
          <p className="report-eyebrow">Report a hazard or emergency to local responders</p>
          <h1>{heading}</h1>
          <p>Send only what you can safely observe. You can type, attach one photo, or record a voice note.</p>
          {workspaceSlug === "seattleu-first-hill" && <p className="campus-emergency-strip"><b>Immediate danger?</b> Call 911 and Seattle U Public Safety at <a href="tel:+12062965911">206-296-5911</a>.</p>}
          {!workspaceSlug && (
            <div className="campus-report-links">
              <Link className="campus-report-link" href="/report/uw">Reporting from UW Seattle? Use the campus reporting page.</Link>
              <Link className="campus-report-link" href="/report/seattleu">Reporting from Seattle University? Use the campus reporting page.</Link>
            </div>
          )}
        </div>
        <form onSubmit={submit}>
          <label className="report-field">
            <span>What is happening?</span>
            <textarea value={text} onChange={event => setText(event.target.value)} maxLength={5000} rows={5} placeholder="Example: Floodwater is rising around three homes. Two people are on a roof near Cedar Bridge." />
            <small>{text.length}/5000</small>
          </label>
          <fieldset className="location-field">
            <legend>Where is it?</legend>
            <button type="button" className={coords && location ? "location-button found" : "location-button"} onClick={findLocation} disabled={locating}>
              <LocateFixed /><span>{locating ? "Finding your address…" : coords ? (location || "Coordinates captured — add a landmark below") : "Use my current location"}</span>
            </button>
            <div className="field-divider"><span>or</span></div>
            <div className="facility-autocomplete">
              <input value={location} onChange={event => { setLocation(event.target.value); setFacilityId(""); }} maxLength={300} placeholder={workspaceSlug ? "Campus building, room, or landmark" : "Address, cross street, or landmark"} aria-label="Typed location" autoComplete="off" />
              {workspaceSlug && facilityResults.length > 0 && !facilityId && (
                <div className="facility-options" role="listbox" aria-label="Campus facilities">
                  {facilityResults.map(facility => <button key={facility.id} type="button" role="option" onMouseDown={event => event.preventDefault()} onClick={() => {
                    setFacilityId(facility.id); setLocation(`${facility.name} (${facility.code})`); setFacilityResults([]);
                  }}><b>{facility.code}</b><span>{facility.name}<small>{[facility.address, facility.campusArea?.replaceAll("-", " ")].filter(Boolean).join(" · ")}</small></span></button>)}
                </div>
              )}
            </div>
          </fieldset>
          <div className="media-grid">
            <label className="media-picker">
              <Camera /><span><b>Add one photo</b><small>Photo from your camera or library · 15 MB max</small></span>
              <input type="file" accept="image/*" onChange={event => setPhoto(event.target.files?.[0])} />
            </label>
            <div className="media-picker voice-picker">
              <Mic /><span><b>Record a voice note</b><small>Up to 2 minutes</small></span>
              <button type="button" onClick={recording ? () => recorder.current?.stop() : startRecording}>{recording ? <><Square /> Stop · {elapsed}s</> : "Record"}</button>
            </div>
          </div>
          {(photo || audio) && <div className="attachment-list">
            {photo && <span><Camera />{photo.name}<button type="button" onClick={() => setPhoto(undefined)} aria-label="Remove photo"><X /></button></span>}
            {audio && <span><Mic />Voice note · {Math.max(1, elapsed)}s<button type="button" onClick={() => { setAudio(undefined); setTranscript(""); setOriginalTranscript(""); setTranscriptNotice(""); }} aria-label="Remove voice note"><X /></button></span>}
          </div>}
          {audio && (
            <section className="voice-transcript" aria-live="polite">
              <header><span><Mic /><b>English voice transcript</b></span>{transcribing && <em>Transcribing…</em>}</header>
              {transcribing ? (
                <div className="transcript-loading" aria-label="Creating transcript"><i /><i /><i /></div>
              ) : (
                <textarea
                  value={transcript}
                  onChange={event => setTranscript(event.target.value)}
                  maxLength={5000}
                  rows={4}
                  placeholder="The English transcript will appear here after recording. You can also type a correction."
                  aria-label="Editable English voice transcript"
                />
              )}
              {transcriptNotice && <p>{transcriptNotice}</p>}
            </section>
          )}
          <label className="report-field compact">
            <span>Callback number <em>optional</em></span>
            <input type="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="+1 555 123 4567" />
            <small>Visible only to authorized operators. MOSAIC may not call back.</small>
          </label>
          {busy && Object.keys(uploadProgress).length > 0 && (
            <div className="upload-progress-list" aria-live="polite">
              {Object.entries(uploadProgress).map(([slot, percent]) => (
                <div key={slot} className="upload-progress-row">
                  <span>{slot === "photo" ? "Photo" : "Voice note"}</span>
                  <div className="upload-progress-track">
                    <div
                      className={percent < 0 ? "upload-progress-fill indeterminate" : "upload-progress-fill"}
                      style={percent >= 0 ? { transform: `scaleX(${percent / 100})` } : undefined}
                    />
                  </div>
                  <small>{percent < 0 ? "Retrying…" : percent >= 100 ? "Done" : `${percent}%`}</small>
                </div>
              ))}
            </div>
          )}
          {error && <div className="report-error" role="alert"><AlertTriangle />{error}</div>}
          <button className="submit-report" disabled={busy || recording}><Upload />{busy ? "Sending report…" : "Send report"}</button>
          <p className="report-privacy">
            Do not put yourself in danger to take photos or recordings. Your report is reviewed by operators and
            processed by third-party services (OpenAI for translation, Twilio for SMS, OpenStreetMap for locations).
            See how your data is handled and how to delete it in the <Link href="/privacy">privacy notice</Link>.
          </p>
        </form>
      </section>
    </main>
  );
}
