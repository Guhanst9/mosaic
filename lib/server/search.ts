import Typesense, { type Client } from "typesense";
import type { CollectionFieldSchema } from "typesense/lib/Typesense/Collection";
import type { AuditEvent, IntakeSubmission, RuntimeState } from "../server-types";
import type { Incident, Report } from "../types";
import { UW_WORKSPACE_ID, uwFacilities, type FacilityRecord } from "../workspaces";

/**
 * Typesense is an optional enhancement layer, never the source of truth — the
 * SQLite/Supabase-backed RuntimeState always wins. Same optional-dependency
 * shape as OpenAI/Twilio elsewhere in lib/server: absent credentials mean every
 * export below quietly no-ops instead of failing the request that called it.
 */
let client: Client | null | undefined;

function getClient() {
  if (client !== undefined) return client;
  const host = process.env.TYPESENSE_HOST;
  const apiKey = process.env.TYPESENSE_API_KEY;
  if (!host || !apiKey) {
    client = null;
    return client;
  }
  client = new Typesense.Client({
    nodes: [{
      host,
      port: Number(process.env.TYPESENSE_PORT) || 443,
      protocol: process.env.TYPESENSE_PROTOCOL || "https"
    }],
    apiKey,
    connectionTimeoutSeconds: 3,
    numRetries: 1
  });
  return client;
}

export function hasSearch() {
  return getClient() !== null;
}

// Prefixed so MOSAIC never collides with other collections on a shared Typesense cluster.
const COLLECTIONS = {
  incidents: "mosaic_incidents",
  reports: "mosaic_reports",
  submissions: "mosaic_submissions",
  audit: "mosaic_audit",
  facilities: "mosaic_facilities"
} as const;

type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

const schemas: Record<CollectionName, CollectionFieldSchema[]> = {
  [COLLECTIONS.incidents]: [
    { name: "id", type: "string" },
    { name: "title", type: "string" },
    { name: "type", type: "string", facet: true },
    { name: "priority", type: "string", facet: true },
    { name: "status", type: "string", facet: true },
    { name: "workspace_id", type: "string", facet: true },
    { name: "location", type: "string" },
    { name: "confidence", type: "int32" },
    { name: "victims", type: "string", optional: true },
    { name: "location_point", type: "geopoint", optional: true }
  ],
  [COLLECTIONS.reports]: [
    { name: "id", type: "string" },
    { name: "incident_id", type: "string", optional: true, facet: true },
    { name: "type", type: "string", facet: true },
    { name: "kind", type: "string", facet: true },
    { name: "status", type: "string", facet: true },
    { name: "source", type: "string", optional: true, facet: true },
    { name: "workspace_id", type: "string", facet: true },
    { name: "translated", type: "string" },
    { name: "original", type: "string" },
    { name: "location", type: "string" },
    { name: "landmark", type: "string", optional: true },
    { name: "reported_at", type: "int64" },
    { name: "location_point", type: "geopoint", optional: true }
  ],
  [COLLECTIONS.submissions]: [
    { name: "id", type: "string" },
    { name: "channel", type: "string", facet: true },
    { name: "status", type: "string", facet: true },
    { name: "workspace_id", type: "string", facet: true },
    { name: "raw_text", type: "string", optional: true },
    { name: "transcript", type: "string", optional: true },
    { name: "location_text", type: "string", optional: true },
    { name: "summary", type: "string", optional: true },
    { name: "incident_id", type: "string", optional: true, facet: true },
    { name: "created_at", type: "int64" }
  ],
  [COLLECTIONS.audit]: [
    { name: "id", type: "string" },
    { name: "entity_id", type: "string", facet: true },
    { name: "actor", type: "string", facet: true },
    { name: "event_type", type: "string", facet: true },
    { name: "workspace_id", type: "string", facet: true },
    { name: "detail", type: "string" },
    { name: "time", type: "int64" }
  ],
  [COLLECTIONS.facilities]: [
    { name: "id", type: "string" },
    { name: "workspace_id", type: "string", facet: true },
    { name: "name", type: "string" },
    { name: "code", type: "string" },
    { name: "aliases", type: "string[]" },
    { name: "address", type: "string" },
    { name: "location_point", type: "geopoint" }
  ]
};

async function freshCollection(c: Client, name: CollectionName) {
  try {
    await c.collections(name).delete();
  } catch {
    // Didn't exist yet — fine, this is the common first-run case.
  }
  await c.collections().create({ name, fields: schemas[name] });
}

/** Full drop-and-rebuild resync. Cheap at hackathon data volumes and always correct — no
 * per-mutation delete tracking needed for merges/splits/rejections. */
export async function reindexAll(state: RuntimeState, workspaceId = "default") {
  const c = getClient();
  if (!c) return;
  try {
    await Promise.all(Object.values(COLLECTIONS).map(name => freshCollection(c, name)));
    await Promise.all([
      state.incidents.length &&
        c.collections(COLLECTIONS.incidents).documents().import(state.incidents.map(item => incidentDoc(item, workspaceId)), { action: "upsert" }),
      state.reports.length &&
        c.collections(COLLECTIONS.reports).documents().import(state.reports.map(item => reportDoc(item, workspaceId)), { action: "upsert" }),
      state.submissions.length &&
        c.collections(COLLECTIONS.submissions).documents().import(state.submissions.map(item => submissionDoc(item, workspaceId)), { action: "upsert" }),
      state.audit.length &&
        c.collections(COLLECTIONS.audit).documents().import(state.audit.map(item => auditDoc(item, workspaceId)), { action: "upsert" }),
      workspaceId === UW_WORKSPACE_ID &&
        c.collections(COLLECTIONS.facilities).documents().import(uwFacilities.map(facilityDoc), { action: "upsert" })
    ]);
  } catch (error) {
    console.error("[search] reindex failed", error instanceof Error ? error.message : error);
  }
}

// Debounced so a burst of mutations (e.g. a 40-item feed sync) triggers one
// rebuild instead of forty. The final call always carries the latest state.
let reindexTimer: ReturnType<typeof setTimeout> | null = null;
export function scheduleReindex(state: RuntimeState, workspaceId = "default") {
  if (!hasSearch()) return;
  if (reindexTimer) clearTimeout(reindexTimer);
  reindexTimer = setTimeout(() => {
    reindexTimer = null;
    void reindexAll(state, workspaceId);
  }, 400);
}

function incidentDoc(incident: Incident, workspaceId: string) {
  const doc: Record<string, unknown> = {
    id: incident.id,
    title: incident.title,
    type: incident.type,
    priority: incident.priority,
    status: incident.status,
    workspace_id: workspaceId,
    location: incident.location,
    confidence: incident.confidence
  };
  if (incident.victimRange) doc.victims = `${incident.victimRange[0]}-${incident.victimRange[1]}`;
  if (Number.isFinite(incident.lat) && Number.isFinite(incident.lon)) doc.location_point = [incident.lat, incident.lon];
  return doc;
}

function reportDoc(report: Report, workspaceId: string) {
  const doc: Record<string, unknown> = {
    id: report.id,
    incident_id: report.incidentId || "",
    type: report.type,
    kind: report.kind,
    status: report.status,
    source: report.source || "",
    workspace_id: workspaceId,
    translated: report.translated,
    original: report.original,
    location: report.location,
    landmark: report.landmark || "",
    reported_at: new Date(report.reportedAt).getTime()
  };
  if (Number.isFinite(report.lat) && Number.isFinite(report.lon)) doc.location_point = [report.lat, report.lon];
  return doc;
}

function submissionDoc(submission: IntakeSubmission, workspaceId: string) {
  return {
    id: submission.id,
    channel: submission.channel,
    status: submission.status,
    workspace_id: workspaceId,
    raw_text: submission.rawText || "",
    transcript: submission.transcript || "",
    location_text: submission.locationText || "",
    summary: submission.extraction?.summary || submission.extraction?.translatedText || "",
    incident_id: submission.incidentId || "",
    created_at: new Date(submission.createdAt).getTime()
  };
}

function auditDoc(event: AuditEvent, workspaceId: string) {
  return {
    id: event.id,
    entity_id: event.entityId,
    actor: event.actor,
    event_type: event.eventType,
    workspace_id: workspaceId,
    detail: event.detail,
    time: new Date(event.time).getTime()
  };
}

function facilityDoc(facility: FacilityRecord) {
  return {
    id: facility.id,
    workspace_id: UW_WORKSPACE_ID,
    name: facility.name,
    code: facility.code,
    aliases: facility.aliases,
    address: facility.address,
    location_point: [facility.lat, facility.lon]
  };
}

async function ensureFacilityIndex(c: Client) {
  try {
    await c.collections(COLLECTIONS.facilities).retrieve();
  } catch {
    await c.collections().create({ name: COLLECTIONS.facilities, fields: schemas[COLLECTIONS.facilities] });
  }
  await c.collections(COLLECTIONS.facilities).documents().import(uwFacilities.map(facilityDoc), { action: "upsert" });
}

export interface FederatedSearchResult {
  incidents: Incident[];
  reports: Report[];
  submissions: IntakeSubmission[];
  audit: AuditEvent[];
}

/**
 * Typo-tolerant search across every entity type in one federated request —
 * an operator typing "wilfire" or "eartquake" under stress still finds it.
 * Returns null when Typesense isn't configured so callers fall back to the
 * naive in-memory filter.
 */
export async function federatedSearch(state: RuntimeState, query: string, workspaceId = "default"): Promise<FederatedSearchResult | null> {
  const c = getClient();
  if (!c || !query.trim()) return null;
  try {
    const q = query.trim();
    const { results } = await c.multiSearch.perform<Record<string, unknown>[]>({
      searches: [
        { collection: COLLECTIONS.incidents, query_by: "id,title,location,type,priority", filter_by: `workspace_id:=${workspaceId}` },
        { collection: COLLECTIONS.reports, query_by: "id,translated,original,location,landmark,source", filter_by: `workspace_id:=${workspaceId}` },
        { collection: COLLECTIONS.submissions, query_by: "id,raw_text,transcript,location_text,summary", filter_by: `workspace_id:=${workspaceId}` },
        { collection: COLLECTIONS.audit, query_by: "entity_id,detail,event_type,actor", filter_by: `workspace_id:=${workspaceId}` }
      ]
    }, { q, num_typos: 2, typo_tokens_threshold: 1, per_page: 8 });

    const [incidentHits, reportHits, submissionHits, auditHits] = results;
    const byId = <T extends { id: string }>(list: T[], ids: string[]) =>
      ids.map(id => list.find(item => item.id === id)).filter((item): item is T => Boolean(item));
    const idsOf = (hits?: Array<{ document: Record<string, unknown> }>) =>
      (hits || []).map(hit => hit.document.id as string);

    return {
      incidents: byId(state.incidents, idsOf(incidentHits?.hits)),
      reports: byId(state.reports, idsOf(reportHits?.hits)),
      submissions: byId(state.submissions, idsOf(submissionHits?.hits)),
      audit: byId(state.audit, idsOf(auditHits?.hits))
    };
  } catch (error) {
    console.error("[search] federated search failed", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function searchCampusFacility(query: string, workspaceId = "default"): Promise<FacilityRecord | null> {
  const c = getClient();
  if (!c || workspaceId !== UW_WORKSPACE_ID || !query.trim()) return null;
  try {
    await ensureFacilityIndex(c);
    const result = await c.collections(COLLECTIONS.facilities).documents().search({
      q: query.trim(),
      query_by: "name,code,aliases,address",
      filter_by: `workspace_id:=${workspaceId}`,
      num_typos: 2,
      typo_tokens_threshold: 1,
      per_page: 1
    });
    const document = result.hits?.[0]?.document as { id?: unknown } | undefined;
    const id = document?.id;
    return typeof id === "string" ? uwFacilities.find(item => item.id === id) ?? null : null;
  } catch (error) {
    console.error("[search] campus facility search failed", error instanceof Error ? error.message : error);
    return null;
  }
}

export interface NearbyResult {
  incidents: Array<Incident & { distanceMeters: number }>;
  reports: Array<Report & { distanceMeters: number }>;
}

/**
 * Geosearch radius query reusing the lat/lon every Report and Incident already
 * carries — no new fields, just Typesense's native geopoint filter/sort
 * instead of a hand-rolled haversine loop over every record.
 */
export async function nearbySearch(state: RuntimeState, lat: number, lon: number, radiusKm: number, workspaceId = "default"): Promise<NearbyResult | null> {
  const c = getClient();
  if (!c) return null;
  try {
    const geoFilter = `workspace_id:=${workspaceId} && location_point:(${lat}, ${lon}, ${radiusKm} km)`;
    const geoSort = `location_point(${lat}, ${lon}):asc`;
    const { results } = await c.multiSearch.perform<Record<string, unknown>[]>({
      searches: [
        { collection: COLLECTIONS.incidents, q: "*", query_by: "title", filter_by: geoFilter, sort_by: geoSort },
        { collection: COLLECTIONS.reports, q: "*", query_by: "translated", filter_by: geoFilter, sort_by: geoSort }
      ]
    }, { per_page: 25 });

    const [incidentHits, reportHits] = results;
    const withDistance = <T extends { id: string }>(list: T[], hits: Array<{ document: Record<string, unknown>; geo_distance_meters?: Record<string, number> }>) =>
      hits
        .map(hit => {
          const item = list.find(entry => entry.id === (hit.document.id as string));
          if (!item) return null;
          return { ...item, distanceMeters: hit.geo_distance_meters?.location_point ?? 0 };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

    return {
      incidents: withDistance(state.incidents, incidentHits?.hits || []),
      reports: withDistance(state.reports, reportHits?.hits || [])
    };
  } catch (error) {
    console.error("[search] nearby search failed", error instanceof Error ? error.message : error);
    return null;
  }
}
