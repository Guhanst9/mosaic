export type ReportKind =
  | "SENSOR"     // instrument networks (USGS seismographs)
  | "SATELLITE"  // earth-observation detections (NASA EONET)
  | "ALERT"      // official bulletins (NWS)
  | "FIELD"
  | "SMS"
  | "911"
  | "VOICE"
  | "PHOTO";

export type IncidentType =
  | "EARTHQUAKE"
  | "WILDFIRE"
  | "SEVERE STORM"
  | "FLOOD"
  | "VOLCANO"
  | "HAZMAT"
  | "STRUCTURAL COLLAPSE"
  | "URBAN FIRE"
  | "RESCUE"
  | "OTHER";

export interface Report {
  id: string;
  /** ISO timestamp of the underlying event or submission */
  reportedAt: string;
  time: string;
  kind: ReportKind;
  language: string;
  original: string;
  translated: string;
  type: IncidentType;
  incidentId: string;
  location: string;
  landmark: string;
  victims?: [number, number];
  lat: number;
  lon: number;
  confidence: number;
  contribution: string;
  status: "verified" | "corroborated" | "unverified";
  /** feed name for live-ingested reports (USGS, EONET, NWS) */
  source?: string;
  /** upstream identifier used to deduplicate feed items across syncs */
  externalId?: string;
  externalUrl?: string;
  /** magnitude, alert severity, or similar upstream measure */
  measure?: string;
  mediaUrl?: string;
  mediaType?: string;
  fusionDecision?: "CREATED" | "ATTACHED" | "REVIEW_REQUIRED";
  matchScore?: number;
  submissionId?: string;
  hazards?: string[];
  accessProblems?: string[];
  extractionNotes?: string[];
}

export interface Incident {
  id: string;
  title: string;
  type: IncidentType;
  priority: "CRITICAL" | "HIGH" | "MEDIUM";
  location: string;
  /** positional uncertainty radius in meters */
  uncertainty: number;
  lat: number;
  lon: number;
  confidence: number;
  victimRange?: [number, number];
  reportIds: string[];
  status: "PROVISIONAL" | "CONFIRMED" | "RESOLVED";
  color: string;
  resolvedAt?: string;
  resolvedBy?: string;
}
