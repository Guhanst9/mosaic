import type { Incident, Report, ReportKind } from "./types";

export interface IncidentFormationSummary {
  reportCount: number;
  windowMinutes: number | null;
  evidenceTypes: string[];
  sharedPlace?: string;
  victimConflict: boolean;
  victimRanges: Array<[number, number]>;
}

const evidenceTypeLabels: Record<ReportKind, string> = {
  SENSOR: "sensor",
  SATELLITE: "satellite",
  ALERT: "official alert",
  FIELD: "text",
  SMS: "text",
  "911": "text",
  VOICE: "voice",
  PHOTO: "photo"
};

function normalizePlace(value: string) {
  return value
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|near|at|by|around|outside|inside)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sharedPlaceFrom(values: string[]) {
  const groups = new Map<string, { label: string; count: number }>();
  values.map(value => value.trim()).filter(Boolean).forEach(value => {
    const normalized = normalizePlace(value);
    if (!normalized) return;
    const current = groups.get(normalized);
    groups.set(normalized, { label: current?.label ?? value, count: (current?.count ?? 0) + 1 });
  });

  return [...groups.values()]
    .filter(group => group.count >= 2)
    .sort((a, b) => b.count - a.count || a.label.length - b.label.length)[0]?.label;
}

export function calculateIncidentFormationSummary(incident: Incident, reports: Report[]): IncidentFormationSummary {
  const evidence = reports.filter(report => incident.reportIds.includes(report.id));
  const times = evidence
    .map(report => new Date(report.reportedAt).getTime())
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const ranges = evidence.flatMap(report => (report.victims ? [report.victims] : []));
  const overlapMin = ranges.length ? Math.max(...ranges.map(range => range[0])) : null;
  const overlapMax = ranges.length ? Math.min(...ranges.map(range => range[1])) : null;

  return {
    reportCount: evidence.length,
    windowMinutes: times.length > 1 ? Math.round((times[times.length - 1] - times[0]) / 60000) : null,
    evidenceTypes: [...new Set(evidence.map(report => evidenceTypeLabels[report.kind]))].sort(),
    sharedPlace: sharedPlaceFrom(evidence.map(report => report.landmark)) ?? sharedPlaceFrom(evidence.map(report => report.location)),
    victimConflict: ranges.length > 1 && overlapMin !== null && overlapMax !== null && overlapMin > overlapMax,
    victimRanges: ranges
  };
}
