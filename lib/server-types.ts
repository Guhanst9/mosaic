import type { Incident, Report } from "./types";

export interface ResourceRecord {
  type: string;
  total: number;
  available: number;
}

export interface RuntimeActionCard {
  incidentId: string;
  resources: Array<{ type: string; quantity: number; available: number; feasible: boolean }>;
  missingInformation: string[];
  citations: string[];
  explanation: string[];
  triggerFacts?: string[];
  approvalStatus: "DRAFT" | "APPROVED" | "REJECTED";
  approvedBy?: string;
  resourcesReleased?: boolean;
}

export interface AuditEvent {
  id: string;
  time: string;
  entityId: string;
  actor: string;
  eventType: string;
  detail: string;
}

export interface RuntimeState {
  reports: Report[];
  incidents: Incident[];
  actionCards: RuntimeActionCard[];
  audit: AuditEvent[];
  resources: ResourceRecord[];
  submissions: IntakeSubmission[];
  /** ISO timestamp of the last live-feed synchronization */
  lastSync?: string;
}

export type SubmissionStatus = "RECEIVED" | "PROCESSING" | "NEEDS_REVIEW" | "FUSED" | "REJECTED" | "FAILED";

export interface SubmissionMedia {
  slot: "photo" | "audio";
  kind: "PHOTO" | "AUDIO";
  name: string;
  contentType: string;
  size: number;
  path: string;
}

export interface ReporterReply {
  id: string;
  time: string;
  actor: string;
  message: string;
  translated: string;
  language: string;
}

/** A reporter-submitted addendum to their own report, added after the initial submission. */
export interface FollowUp {
  id: string;
  time: string;
  text: string;
}

export interface ExtractedEmergency {
  incidentType: import("./types").IncidentType;
  sourceLanguage: string;
  translatedText: string;
  summary: string;
  location: string;
  landmark: string;
  eventTime?: string;
  victims?: [number, number];
  hazards: string[];
  accessProblems: string[];
  extractionNotes: string[];
}

export interface IntakeSubmission {
  id: string;
  channel: "WEB" | "SMS" | "VOICE";
  status: SubmissionStatus;
  createdAt: string;
  updatedAt: string;
  rawText: string;
  transcript?: string;
  contactPhone?: string;
  locationText?: string;
  lat?: number;
  lon?: number;
  locationSource?: "DEVICE" | "GEOCODED" | "OPERATOR";
  media: SubmissionMedia[];
  extraction?: ExtractedEmergency;
  incidentId?: string;
  reportId?: string;
  error?: string;
  externalId?: string;
  replies?: ReporterReply[];
  followUps?: FollowUp[];
}

export interface IngestResult {
  report: Report;
  incident: Incident;
  matchScore: number;
  decision: "CREATED" | "ATTACHED" | "REVIEW_REQUIRED";
}

export interface FeedSyncResult {
  fetched: number;
  ingested: number;
  skipped: number;
  errors: string[];
  state: RuntimeState;
}
