import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import type { ExtractedEmergency, IntakeSubmission, ReporterReply, SubmissionMedia } from "../server-types";
import type { IncidentType, Report, ReportKind } from "../types";
import { incidentTypes } from "../validation";
import { ingest } from "./engine";
import { readMedia } from "./media-storage";
import { mutateState, readState } from "./store";
import { transcribeAudioBytes } from "./transcription";

const aiSchema = z.object({
  incidentType: z.enum(incidentTypes),
  sourceLanguage: z.string(),
  translatedText: z.string(),
  summary: z.string(),
  location: z.string(),
  landmark: z.string(),
  eventTime: z.string().nullable(),
  victimMin: z.number().int().nonnegative().nullable(),
  victimMax: z.number().int().nonnegative().nullable(),
  hazards: z.array(z.string()),
  accessProblems: z.array(z.string()),
  extractionNotes: z.array(z.string())
});

let openai: OpenAI | null = null;
export function getOpenAI() {
  if (!process.env.OPENAI_API_KEY) return null;
  if (!openai) openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 60_000, maxRetries: 1 });
  return openai;
}

const geocodeCache = new Map<string, { lat: number; lon: number; label: string } | null>();
const reverseGeocodeCache = new Map<string, string | null>();
let lastGeocodeAt = 0;
function geocoderHeaders() {
  return {
    Accept: "application/json",
    "User-Agent": process.env.GEOCODER_USER_AGENT || `MOSAIC-Hackathon/1.0 (${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"})`
  };
}

async function waitForGeocoder() {
  const wait = Math.max(0, 1050 - (Date.now() - lastGeocodeAt));
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  lastGeocodeAt = Date.now();
}

export async function geocodeLocation(query: string) {
  const key = query.trim().toLowerCase();
  if (!key) return null;
  if (geocodeCache.has(key)) return geocodeCache.get(key) ?? null;
  await waitForGeocoder();
  const base = process.env.GEOCODER_BASE_URL || "https://nominatim.openstreetmap.org";
  const response = await fetch(`${base}/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`, {
    headers: geocoderHeaders(),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`Geocoder responded ${response.status}`);
  const rows = await response.json() as Array<{ lat: string; lon: string; display_name: string }>;
  const result = rows[0] ? { lat: Number(rows[0].lat), lon: Number(rows[0].lon), label: rows[0].display_name } : null;
  geocodeCache.set(key, result);
  return result;
}

export async function reverseGeocodeLocation(lat: number, lon: number) {
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  if (reverseGeocodeCache.has(key)) return reverseGeocodeCache.get(key) ?? null;
  await waitForGeocoder();
  const base = process.env.GEOCODER_BASE_URL || "https://nominatim.openstreetmap.org";
  const response = await fetch(
    `${base}/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
    { headers: geocoderHeaders(), signal: AbortSignal.timeout(8000) }
  );
  if (!response.ok) throw new Error(`Geocoder responded ${response.status}`);
  const row = await response.json() as {
    display_name?: string;
    name?: string;
    address?: Record<string, string | undefined>;
  };
  const address = row.address || {};
  const street = [address.house_number, address.road || address.pedestrian].filter(Boolean).join(" ");
  const parts = [
    street || row.name,
    address.neighbourhood || address.suburb,
    address.city || address.town || address.village || address.county,
    address.state,
    address.postcode
  ].filter((part, index, values): part is string => Boolean(part) && values.indexOf(part) === index);
  const label = (parts.join(", ") || row.display_name || "").slice(0, 300) || null;
  reverseGeocodeCache.set(key, label);
  return label;
}

function inferType(text: string): IncidentType {
  const value = text.toLowerCase();
  if (/collapse|collapsed|caved in|building down/.test(value)) return "STRUCTURAL COLLAPSE";
  if (/wildfire|brush fire|forest fire/.test(value)) return "WILDFIRE";
  if (/house fire|building fire|apartment fire|smoke and flames/.test(value)) return "URBAN FIRE";
  if (/flood|water rising|washed out|flash flood/.test(value)) return "FLOOD";
  if (/trapped|stranded|rescue|roof/.test(value)) return "RESCUE";
  if (/earthquake|aftershock|shaking/.test(value)) return "EARTHQUAKE";
  if (/storm|tornado|hurricane|hail/.test(value)) return "SEVERE STORM";
  if (/chemical|spill|gas leak|hazmat/.test(value)) return "HAZMAT";
  if (/volcano|eruption|ashfall/.test(value)) return "VOLCANO";
  return "OTHER";
}

function fallbackExtraction(submission: IntakeSubmission, transcript: string): ExtractedEmergency {
  const combined = [submission.rawText, transcript].filter(Boolean).join("\n").trim();
  const victimMatch = combined.match(/(\d+)\s*(?:-|to)\s*(\d+)\s+(?:people|victims?)/i);
  const singleVictim = combined.match(/(\d+)\s+(?:people|victims?|trapped|injured)/i);
  const victims: [number, number] | undefined = victimMatch
    ? [Number(victimMatch[1]), Number(victimMatch[2])]
    : singleVictim ? [Number(singleVictim[1]), Number(singleVictim[1])] : undefined;
  return {
    incidentType: inferType(combined),
    sourceLanguage: "Unknown",
    translatedText: combined,
    summary: combined.slice(0, 300) || "Media-only emergency report",
    location: submission.locationText || "Location not resolved",
    landmark: submission.locationText || "",
    victims,
    hazards: [],
    accessProblems: [],
    extractionNotes: ["Local fallback extraction used because OpenAI was not configured"]
  };
}

async function transcribeAudio(media: SubmissionMedia | undefined) {
  if (!media) return "";
  if (!getOpenAI()) return "";
  const bytes = await readMedia(media.path);
  return transcribeAudioBytes(bytes, media.name, media.contentType);
}

async function extractEmergency(submission: IntakeSubmission, transcript: string) {
  const client = getOpenAI();
  if (!client) return fallbackExtraction(submission, transcript);

  const content: Array<
    { type: "input_text"; text: string } |
    { type: "input_image"; image_url: string; detail: "auto" }
  > = [{
    type: "input_text",
    text: [
      `Original report: ${submission.rawText || "(none)"}`,
      `Voice transcript: ${transcript || "(none)"}`,
      `Reporter-entered location: ${submission.locationText || "(none)"}`,
      submission.lat !== undefined ? `Device coordinates: ${submission.lat}, ${submission.lon}` : "Device coordinates: none"
    ].join("\n")
  }];

  for (const media of submission.media.filter(item => item.kind === "PHOTO")) {
    const bytes = await readMedia(media.path);
    content.push({
      type: "input_image",
      image_url: `data:${media.contentType};base64,${Buffer.from(bytes).toString("base64")}`,
      detail: "auto"
    });
  }

  const response = await client.responses.parse({
    model: process.env.OPENAI_EXTRACTION_MODEL || "gpt-5.6-luna",
    instructions: [
      "You extract facts from public disaster reports for a human-operated command center.",
      "Translate non-English evidence into concise English while preserving the original meaning.",
      "Never invent a location, victim count, hazard, or access problem.",
      "Use OTHER when the incident category is not supported.",
      "Extraction notes must state useful uncertainty or conflicts, not a numeric confidence score."
    ].join(" "),
    input: [{ role: "user", content }],
    text: { format: zodTextFormat(aiSchema, "emergency_report") }
  });
  const parsed = response.output_parsed;
  if (!parsed) throw new Error("OpenAI returned no structured extraction");
  const victims = parsed.victimMin !== null && parsed.victimMax !== null
    ? [Math.min(parsed.victimMin, parsed.victimMax), Math.max(parsed.victimMin, parsed.victimMax)] as [number, number]
    : undefined;
  return {
    incidentType: parsed.incidentType,
    sourceLanguage: parsed.sourceLanguage,
    translatedText: parsed.translatedText,
    summary: parsed.summary,
    location: parsed.location,
    landmark: parsed.landmark,
    eventTime: parsed.eventTime || undefined,
    victims,
    hazards: parsed.hazards,
    accessProblems: parsed.accessProblems,
    extractionNotes: parsed.extractionNotes
  } satisfies ExtractedEmergency;
}

/**
 * Bridges the language gap in the other direction: an operator's English reply is
 * translated into the reporter's own source language before it goes out over SMS,
 * mirroring live two-way call translation but for the async public-report channel.
 */
export async function translateReply(message: string, targetLanguage: string): Promise<{ translated: string; note?: string }> {
  const normalized = targetLanguage.trim().toLowerCase();
  if (!normalized || normalized === "english" || normalized === "unknown") return { translated: message };
  const client = getOpenAI();
  if (!client) return { translated: message, note: "OpenAI is not configured; the reply was sent untranslated" };
  const response = await client.responses.create({
    model: process.env.OPENAI_EXTRACTION_MODEL || "gpt-5.6-luna",
    instructions: [
      `Translate the operator's message into ${targetLanguage}, the reporter's language.`,
      "Preserve urgency and meaning exactly. Reply with only the translated text, nothing else."
    ].join(" "),
    input: [{ role: "user", content: message }]
  });
  const translated = response.output_text?.trim();
  return translated ? { translated } : { translated: message, note: "Automatic translation returned no text; the reply was sent untranslated" };
}

function reportKind(submission: IntakeSubmission): ReportKind {
  if (submission.channel === "SMS") return "SMS";
  if (submission.media.some(item => item.kind === "AUDIO")) return "VOICE";
  if (submission.media.some(item => item.kind === "PHOTO")) return "PHOTO";
  return "FIELD";
}

const mediaDisplayPriority: Record<SubmissionMedia["kind"], number> = { PHOTO: 0, AUDIO: 1 };

function makeReport(submission: IntakeSubmission): Report {
  const extraction = submission.extraction!;
  const reportedAt = extraction.eventTime && !Number.isNaN(new Date(extraction.eventTime).getTime())
    ? new Date(extraction.eventTime).toISOString()
    : submission.createdAt;
  const displayMedia = [...submission.media].sort((a, b) => mediaDisplayPriority[a.kind] - mediaDisplayPriority[b.kind])[0];
  return {
    id: `R-PUB-${submission.id.replace(/[^A-Z0-9]/gi, "").slice(-12).toUpperCase()}`,
    reportedAt,
    time: new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(reportedAt)),
    kind: reportKind(submission),
    language: extraction.sourceLanguage,
    original: [submission.rawText, submission.transcript].filter(Boolean).join("\n"),
    translated: extraction.translatedText || extraction.summary,
    type: extraction.incidentType,
    incidentId: "",
    location: extraction.location,
    landmark: extraction.landmark || extraction.location,
    victims: extraction.victims,
    lat: submission.lat!,
    lon: submission.lon!,
    confidence: 0,
    contribution: `Public ${submission.channel === "SMS" ? "SMS/MMS" : submission.channel === "VOICE" ? "voice call" : "web"} report processed through structured intake.`,
    status: "unverified",
    source: submission.channel === "SMS" ? "PUBLIC SMS" : submission.channel === "VOICE" ? "PUBLIC VOICE" : "PUBLIC WEB",
    externalId: submission.externalId,
    submissionId: submission.id,
    hazards: extraction.hazards,
    accessProblems: extraction.accessProblems,
    extractionNotes: extraction.extractionNotes,
    mediaUrl: displayMedia ? `/api/intake-media?submission=${encodeURIComponent(submission.id)}&slot=${displayMedia.slot}` : undefined,
    mediaType: displayMedia?.contentType
  };
}

export function canAutoFuse(submission: IntakeSubmission) {
  return Boolean(
    submission.extraction &&
    submission.extraction.incidentType !== "OTHER" &&
    submission.extraction.summary.trim().length >= 8 &&
    Number.isFinite(submission.lat) &&
    Number.isFinite(submission.lon)
  );
}

export async function promoteSubmission(id: string, actor = "MOSAIC") {
  return mutateState(state => {
    const submission = state.submissions.find(item => item.id === id);
    if (!submission || !submission.extraction) throw new Error("Submission is not ready for fusion");
    if (!Number.isFinite(submission.lat) || !Number.isFinite(submission.lon)) throw new Error("Resolve the location before fusion");
    if (submission.reportId) return state.incidents.find(item => item.id === submission.incidentId);
    const result = ingest(state, makeReport(submission));
    submission.status = "FUSED";
    submission.reportId = result.report.id;
    submission.incidentId = result.incident.id;
    submission.updatedAt = new Date().toISOString();
    state.audit.push({
      id: crypto.randomUUID(), time: submission.updatedAt, entityId: submission.id, actor,
      eventType: "PUBLIC_REPORT_FUSED", detail: `${submission.channel} submission fused into ${result.incident.id}`
    });
    return result.incident;
  });
}

export async function processSubmission(id: string) {
  await mutateState(state => {
    const submission = state.submissions.find(item => item.id === id);
    if (!submission) throw new Error("Submission not found");
    submission.status = "PROCESSING";
    submission.error = undefined;
    submission.updatedAt = new Date().toISOString();
  });

  try {
    const state = await readState();
    const submission = state.submissions.find(item => item.id === id);
    if (!submission) throw new Error("Submission not found");
    const transcript = submission.transcript || await transcribeAudio(
      submission.media.find(item => item.kind === "AUDIO")
    );
    const extraction = await extractEmergency(submission, transcript);
    let lat = submission.lat;
    let lon = submission.lon;
    let locationSource = submission.locationSource;
    if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && (extraction.location || submission.locationText)) {
      try {
        const resolved = await geocodeLocation(extraction.location || submission.locationText || "");
        if (resolved) {
          lat = resolved.lat;
          lon = resolved.lon;
          locationSource = "GEOCODED";
          if (!extraction.location) extraction.location = resolved.label;
        } else {
          extraction.extractionNotes.push("Typed location could not be resolved automatically; operator coordinates are required");
        }
      } catch (error) {
        extraction.extractionNotes.push(
          `Automatic geocoding failed; operator coordinates are required (${error instanceof Error ? error.message : "unknown error"})`
        );
      }
    }

    const ready = await mutateState(next => {
      const current = next.submissions.find(item => item.id === id)!;
      current.transcript = transcript || undefined;
      current.extraction = extraction;
      current.lat = lat;
      current.lon = lon;
      current.locationSource = locationSource;
      current.status = canAutoFuse(current) ? "PROCESSING" : "NEEDS_REVIEW";
      current.updatedAt = new Date().toISOString();
      return canAutoFuse(current);
    });
    if (ready) await promoteSubmission(id);
  } catch (error) {
    await mutateState(state => {
      const submission = state.submissions.find(item => item.id === id);
      if (!submission) return;
      submission.status = "FAILED";
      submission.error = error instanceof Error ? error.message : "Processing failed";
      submission.updatedAt = new Date().toISOString();
    });
  }
}
