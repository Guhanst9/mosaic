import Typesense, { type Client } from "typesense";
import type { CollectionFieldSchema } from "typesense/lib/Typesense/Collection";
import type { AuditEvent, IntakeSubmission, RuntimeState } from "../server-types";
import type { Incident, Report } from "../types";
import { facilitiesForWorkspace, isCampusWorkspace, type FacilityRecord } from "../workspaces";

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

const indexedId = (workspaceId: string, id: string) => `${workspaceId}::${id}`;
const sourceId = (id: string) => id.includes("::") ? id.slice(id.indexOf("::") + 2) : id;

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
    { name: "category", type: "string", facet: true, optional: true },
    { name: "campus_area", type: "string", facet: true, optional: true },
    { name: "location_point", type: "geopoint" }
  ]
};

async function ensureCollection(c: Client, name: CollectionName) {
  let existing;
  try {
    existing = await c.collections(name).retrieve();
  } catch {
    // First index pass for a collection.
    await c.collections().create({ name, fields: schemas[name] });
    return;
  }
  const currentFields = new Set(existing.fields.map(field => field.name));
  // `id` is a Typesense built-in. It can appear in create schemas but the
  // collection update endpoint correctly refuses attempts to alter it.
  const missingFields = schemas[name].filter(field => field.name !== "id" && !currentFields.has(field.name));
  if (missingFields.length) await c.collections(name).update({ fields: missingFields });
}

/**
 * Tenant-safe reindex. Collections are shared, so a Seattle U rebuild must never
 * drop UW or default workspace records. Only documents belonging to this workspace
 * are replaced; the runtime store remains the source of truth.
 */
export async function reindexAll(state: RuntimeState, workspaceId = "default") {
  const c = getClient();
  if (!c) return;
  try {
    await Promise.all(Object.values(COLLECTIONS).map(name => ensureCollection(c, name)));
    await Promise.all(Object.values(COLLECTIONS).map(async name => {
      try {
        await c.collections(name).documents().delete({ filter_by: `workspace_id:=${workspaceId}` });
      } catch {
        // An empty workspace has nothing to remove.
      }
    }));
    await Promise.all([
      state.incidents.length &&
        c.collections(COLLECTIONS.incidents).documents().import(state.incidents.map(item => incidentDoc(item, workspaceId)), { action: "upsert" }),
      state.reports.length &&
        c.collections(COLLECTIONS.reports).documents().import(state.reports.map(item => reportDoc(item, workspaceId)), { action: "upsert" }),
      state.submissions.length &&
        c.collections(COLLECTIONS.submissions).documents().import(state.submissions.map(item => submissionDoc(item, workspaceId)), { action: "upsert" }),
      state.audit.length &&
        c.collections(COLLECTIONS.audit).documents().import(state.audit.map(item => auditDoc(item, workspaceId)), { action: "upsert" }),
      isCampusWorkspace(workspaceId) &&
        c.collections(COLLECTIONS.facilities).documents().import(facilitiesForWorkspace(workspaceId).map(facility => facilityDoc(facility, workspaceId)), { action: "upsert" })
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
    id: indexedId(workspaceId, incident.id),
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
    id: indexedId(workspaceId, report.id),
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
    id: indexedId(workspaceId, submission.id),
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
    id: indexedId(workspaceId, event.id),
    entity_id: event.entityId,
    actor: event.actor,
    event_type: event.eventType,
    workspace_id: workspaceId,
    detail: event.detail,
    time: new Date(event.time).getTime()
  };
}

function facilityDoc(facility: FacilityRecord, workspaceId: string) {
  return {
    id: indexedId(workspaceId, facility.id),
    workspace_id: workspaceId,
    name: facility.name,
    code: facility.code,
    aliases: facility.aliases,
    address: facility.address,
    category: facility.category || "",
    campus_area: facility.campusArea || "",
    location_point: [facility.lat, facility.lon]
  };
}

const facilityIndexedWorkspaces = new Set<string>();

async function ensureFacilityIndex(c: Client, workspaceId: string) {
  await ensureCollection(c, COLLECTIONS.facilities);
  if (facilityIndexedWorkspaces.has(workspaceId)) return;
  const facilities = facilitiesForWorkspace(workspaceId);
  if (facilities.length) {
    await c.collections(COLLECTIONS.facilities).documents().import(facilities.map(item => facilityDoc(item, workspaceId)), { action: "upsert" });
  }
  facilityIndexedWorkspaces.add(workspaceId);
}

export interface FederatedSearchResult {
  incidents: Incident[];
  reports: Report[];
  submissions: IntakeSubmission[];
  audit: AuditEvent[];
  facilities: FacilityRecord[];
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
    if (isCampusWorkspace(workspaceId)) await ensureFacilityIndex(c, workspaceId);
    const searches: Array<{ collection: string; query_by: string; filter_by: string }> = [
      // Typesense document IDs are filter-only fields. Including `id` in
      // query_by makes the entire multi-search return HTTP 400, silently
      // downgrading the operator experience to the substring fallback.
      // Exact IDs remain available through that immediate local search.
      { collection: COLLECTIONS.incidents, query_by: "title,location,type,priority", filter_by: `workspace_id:=${workspaceId}` },
      { collection: COLLECTIONS.reports, query_by: "translated,original,location,landmark,source", filter_by: `workspace_id:=${workspaceId}` },
      { collection: COLLECTIONS.submissions, query_by: "raw_text,transcript,location_text,summary", filter_by: `workspace_id:=${workspaceId}` },
      { collection: COLLECTIONS.audit, query_by: "entity_id,detail,event_type,actor", filter_by: `workspace_id:=${workspaceId}` }
    ];
    if (isCampusWorkspace(workspaceId)) {
      searches.push({ collection: COLLECTIONS.facilities, query_by: "name,code,aliases,address", filter_by: `workspace_id:=${workspaceId}` });
    }
    const { results } = await c.multiSearch.perform<Record<string, unknown>[]>({
      searches
    }, { q, num_typos: 2, min_len_1typo: 3, min_len_2typo: 5, typo_tokens_threshold: 1, per_page: 8 });

    const [incidentHits, reportHits, submissionHits, auditHits, facilityHits] = results;
    const byId = <T extends { id: string }>(list: T[], ids: string[]) =>
      ids.map(id => list.find(item => item.id === id)).filter((item): item is T => Boolean(item));
    const idsOf = (hits?: Array<{ document: Record<string, unknown> }>) =>
      (hits || []).map(hit => sourceId(hit.document.id as string));

    return {
      incidents: byId(state.incidents, idsOf(incidentHits?.hits)),
      reports: byId(state.reports, idsOf(reportHits?.hits)),
      submissions: byId(state.submissions, idsOf(submissionHits?.hits)),
      audit: byId(state.audit, idsOf(auditHits?.hits)),
      facilities: byId(facilitiesForWorkspace(workspaceId), idsOf(facilityHits?.hits))
    };
  } catch (error) {
    console.error("[search] federated search failed", error instanceof Error ? error.message : error);
    return null;
  }
}

function normalizeFacilitySearch(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function editDistance(left: string, right: string) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1)
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length];
}

function facilityValueScore(query: string, value: string) {
  const candidate = normalizeFacilitySearch(value);
  if (!candidate) return Number.POSITIVE_INFINITY;
  if (candidate === query) return 0;
  if (candidate.includes(query) && query.length >= 3) return 0.25 + (candidate.length - query.length) / 1000;
  if (query.includes(candidate) && candidate.length >= 4) return 0.4 + (query.length - candidate.length) / 1000;
  const queryTokens = query.split(" ").filter(Boolean);
  const candidateTokens = candidate.split(" ").filter(Boolean);
  const tokenScores = candidateTokens.map(token => {
    const best = Math.min(...queryTokens.map(queryToken => editDistance(queryToken, token) / Math.max(queryToken.length, token.length)));
    return best;
  });
  return 2 + tokenScores.reduce((sum, score) => sum + score, 0) / tokenScores.length;
}

/** Deterministic typo-aware fallback used when Typesense is unavailable. */
export function rankLocalFacilities(query: string, workspaceId = "default", limit = 8) {
  const normalizedQuery = normalizeFacilitySearch(query);
  if (!normalizedQuery || !isCampusWorkspace(workspaceId)) return [];
  return facilitiesForWorkspace(workspaceId)
    .map(facility => ({
      facility,
      score: Math.min(...[facility.name, facility.code, facility.address, ...facility.aliases]
        .map(value => facilityValueScore(normalizedQuery, value)))
    }))
    .filter(result => result.score <= 2.35)
    .sort((left, right) => left.score - right.score || left.facility.name.localeCompare(right.facility.name))
    .slice(0, limit)
    .map(result => result.facility);
}

export async function searchCampusFacilities(query: string, workspaceId = "default", limit = 8): Promise<{ facilities: FacilityRecord[]; source: "typesense" | "fallback" }> {
  const c = getClient();
  if (!isCampusWorkspace(workspaceId) || !query.trim()) return { facilities: [], source: "fallback" };
  if (!c) return { facilities: rankLocalFacilities(query, workspaceId, limit), source: "fallback" };
  try {
    await ensureFacilityIndex(c, workspaceId);
    const result = await c.collections(COLLECTIONS.facilities).documents().search({
      q: query.trim(),
      query_by: "aliases,name,code,address",
      query_by_weights: "8,6,4,1",
      filter_by: `workspace_id:=${workspaceId}`,
      num_typos: 2,
      min_len_1typo: 3,
      min_len_2typo: 5,
      typo_tokens_threshold: 1,
      per_page: limit
    });
    const ids = (result.hits || [])
      .map(hit => (hit.document as { id?: unknown }).id)
      .filter((id): id is string => typeof id === "string")
      .map(sourceId);
    // Typesense always returns its closest result, even when every result is unrelated. Keep its
    // typo-aware ordering, but accept only facilities that also pass the deterministic relevance
    // threshold. This prevents arbitrary campus assignments for places such as "Cedar Bridge".
    const localMatches = rankLocalFacilities(query, workspaceId, facilitiesForWorkspace(workspaceId).length);
    const localOrder = localMatches.map(facility => facility.id);
    const relevantIds = new Set(localOrder);
    const facilities = ids
      .filter(id => relevantIds.has(id))
      .map(id => facilitiesForWorkspace(workspaceId).find(item => item.id === id))
      .filter((facility): facility is FacilityRecord => Boolean(facility))
      .sort((left, right) => {
        const leftRank = localOrder.indexOf(left.id);
        const rightRank = localOrder.indexOf(right.id);
        return (leftRank < 0 ? Number.MAX_SAFE_INTEGER : leftRank) - (rightRank < 0 ? Number.MAX_SAFE_INTEGER : rightRank);
      });
    return facilities.length
      ? { facilities, source: "typesense" }
      : { facilities: localMatches.slice(0, limit), source: "fallback" };
  } catch (error) {
    console.error("[search] campus facility search failed", error instanceof Error ? error.message : error);
    return { facilities: rankLocalFacilities(query, workspaceId, limit), source: "fallback" };
  }
}

export async function searchCampusFacility(query: string, workspaceId = "default"): Promise<FacilityRecord | null> {
  const result = await searchCampusFacilities(query, workspaceId, 1);
  return result.facilities[0] ?? null;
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
          const item = list.find(entry => entry.id === sourceId(hit.document.id as string));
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
