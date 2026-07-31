import fs from "node:fs";
import path from "node:path";
import type { RuntimeState } from "../server-types";
import { ingest } from "./engine";
import { reindexAll } from "./search";
import { assertProductionPersistence, getSupabaseAdmin, hasSupabase } from "./supabase";
import { DEFAULT_WORKSPACE_ID, KNOWN_WORKSPACE_IDS, normalizeWorkspaceId, workspaceInitialState, type WorkspaceId } from "../workspaces";

const databasePath = process.env.MOSAIC_DATABASE_PATH || path.join(process.cwd(), "data", "mosaic.sqlite");

// `node:sqlite` only exists on newer Node runtimes (see README) and is only ever
// needed for the local fallback path. Importing it eagerly at module load broke
// every environment that lacks it — including Supabase-backed deployments that
// never touch it. Load it lazily, and only when the SQLite path actually runs.
type SqliteDatabase = import("node:sqlite").DatabaseSync;
const globalDb = globalThis as typeof globalThis & { __mosaicDb?: SqliteDatabase };
let dbPromise: Promise<SqliteDatabase> | null = null;

export async function getDb(): Promise<SqliteDatabase> {
  if (globalDb.__mosaicDb) return globalDb.__mosaicDb;
  if (!dbPromise) {
    dbPromise = (async () => {
      const { DatabaseSync } = await import("node:sqlite");
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
      // Reuse one connection across dev hot reloads; parallel build workers rely on busy_timeout below.
      const instance = new DatabaseSync(databasePath);
      instance.exec(`
        PRAGMA busy_timeout=5000;
        PRAGMA journal_mode=WAL;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS runtime_records (
          collection TEXT NOT NULL,
          id TEXT NOT NULL,
          payload TEXT NOT NULL,
          ordinal INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(collection,id)
        );
        CREATE TABLE IF NOT EXISTS runtime_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS voice_sessions (
          call_sid TEXT PRIMARY KEY,
          history TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      if (process.env.NODE_ENV !== "production") globalDb.__mosaicDb = instance;
      return instance;
    })();
  }
  return dbPromise;
}

export const emptyState = (workspaceId: string = DEFAULT_WORKSPACE_ID): RuntimeState => {
  const base: RuntimeState = {
  reports: [],
  incidents: [],
  actionCards: [],
  audit: [],
  submissions: [],
  resources: [
    { type: "usar_team", total: 2, available: 2 },
    { type: "ems_team", total: 4, available: 4 },
    { type: "structural_engineer", total: 2, available: 2 },
    { type: "fire_crew", total: 6, available: 6 },
    { type: "air_tanker", total: 2, available: 2 },
    { type: "evac_coordinator", total: 3, available: 3 },
    { type: "utility_crew", total: 3, available: 3 },
    { type: "swiftwater_team", total: 2, available: 2 },
    { type: "shelter_liaison", total: 3, available: 3 },
    { type: "air_quality_unit", total: 2, available: 2 },
    { type: "hazmat_unit", total: 2, available: 2 }
  ]
  };

  const { state: seeded, seedReports } = workspaceInitialState(base, workspaceId);
  for (const item of seedReports) {
    try {
      ingest(seeded, item);
    } catch {
      // A seed should never block the workspace from loading.
    }
  }
  return seeded;
};

const collections = ["reports", "incidents", "actionCards", "audit", "resources", "submissions"] as const;

function storageCollection(workspaceId: WorkspaceId, collection: string) {
  return workspaceId === DEFAULT_WORKSPACE_ID ? collection : `${workspaceId}:${collection}`;
}

function sanitizeState(state: RuntimeState, workspaceId: WorkspaceId): RuntimeState {
  state.resources = state.resources.map(resource => ({
    ...resource,
    available: Math.min(resource.total, Math.max(0, resource.available))
  }));
  state.submissions = state.submissions.map(item => ({ ...item, workspaceId: item.workspaceId || workspaceId }));
  return state;
}

async function readSupabaseState(workspaceId: WorkspaceId): Promise<{ state: RuntimeState; version: number }> {
  const admin = getSupabaseAdmin()!;
  const { data, error } = await admin
    .from("runtime_state")
    .select("payload, version")
    .eq("id", workspaceId)
    .maybeSingle();
  if (error) {
    // A deployment that has not run the version migration yet still works, just without
    // compare-and-swap protection. Fall back to reading payload alone.
    if (!isMissingVersionColumn(error)) throw error;
    const fallback = await admin.from("runtime_state").select("payload").eq("id", workspaceId).maybeSingle();
    if (fallback.error) throw fallback.error;
    if (!fallback.data) {
      const initial = emptyState(workspaceId);
      await persistSupabase(workspaceId, initial);
      return { state: initial, version: 0 };
    }
    return { state: sanitizeState({ ...emptyState(workspaceId), ...(fallback.data.payload as RuntimeState) }, workspaceId), version: 0 };
  }
  if (!data) {
    const initial = emptyState(workspaceId);
    await persistSupabase(workspaceId, initial);
    return { state: initial, version: 0 };
  }
  const version = typeof (data as { version?: number }).version === "number" ? (data as { version: number }).version : 0;
  return { state: sanitizeState({ ...emptyState(workspaceId), ...(data.payload as RuntimeState) }, workspaceId), version };
}

export async function readState(workspaceIdInput: string = DEFAULT_WORKSPACE_ID): Promise<RuntimeState> {
  assertProductionPersistence();
  const workspaceId = normalizeWorkspaceId(workspaceIdInput);
  if (hasSupabase()) {
    return (await readSupabaseState(workspaceId)).state;
  }
  const db = await getDb();
  const state = emptyState(workspaceId);
  for (const collection of collections) {
    const rows = db
      .prepare("SELECT payload FROM runtime_records WHERE collection=? ORDER BY ordinal")
      .all(storageCollection(workspaceId, collection)) as Array<{ payload: string }>;
    if (rows.length) {
      (state[collection] as unknown[]).splice(0, Infinity, ...rows.map(row => JSON.parse(row.payload)));
    }
  }
  const meta = db.prepare("SELECT value FROM runtime_meta WHERE key='lastSync'").get() as
    | { value: string }
    | undefined;
  if (meta) state.lastSync = meta.value;
  return sanitizeState(state, workspaceId);
}

async function persist(workspaceId: WorkspaceId, state: RuntimeState) {
  const db = await getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const clear = db.prepare("DELETE FROM runtime_records WHERE collection=?");
    const insert = db.prepare("INSERT INTO runtime_records(collection,id,payload,ordinal) VALUES(?,?,?,?)");
    for (const collection of collections) {
      const storageKey = storageCollection(workspaceId, collection);
      clear.run(storageKey);
      (state[collection] as Array<{ id?: string; incidentId?: string; type?: string }>).forEach((item, index) =>
        insert.run(storageKey, item.id ?? item.incidentId ?? item.type ?? String(index), JSON.stringify(item), index)
      );
    }
    if (state.lastSync) {
      db.prepare(
        "INSERT INTO runtime_meta(key,value) VALUES('lastSync',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
      ).run(state.lastSync);
    } else {
      db.prepare("DELETE FROM runtime_meta WHERE key='lastSync'").run();
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function writeState(workspaceIdOrState: string | RuntimeState, maybeState?: RuntimeState) {
  assertProductionPersistence();
  const workspaceId = typeof workspaceIdOrState === "string" ? normalizeWorkspaceId(workspaceIdOrState) : DEFAULT_WORKSPACE_ID;
  const state = typeof workspaceIdOrState === "string" ? maybeState! : workspaceIdOrState;
  if (hasSupabase()) await persistSupabase(workspaceId, state);
  else await persist(workspaceId, state);
}

type WorkspaceRow = Record<string, unknown> & { workspace_id?: WorkspaceId };

function isMissingWorkspaceIdColumn(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: string; message?: string; details?: string; hint?: string };
  const text = `${value.code ?? ""} ${value.message ?? ""} ${value.details ?? ""} ${value.hint ?? ""}`.toLowerCase();
  return text.includes("workspace_id") && (text.includes("schema cache") || text.includes("could not find") || text.includes("pgrst204"));
}

function withoutWorkspaceId<T extends WorkspaceRow>(row: T) {
  const { workspace_id: _workspaceId, ...rest } = row;
  return rest;
}

async function upsertWorkspaceRows(table: "intake_submissions" | "submission_media" | "audit_events", rows: WorkspaceRow[]) {
  const admin = getSupabaseAdmin()!;
  const { error } = await admin.from(table).upsert(rows);
  if (!error) return;
  if (!isMissingWorkspaceIdColumn(error)) throw error;

  const { error: retryError } = await admin.from(table).upsert(rows.map(withoutWorkspaceId));
  if (retryError) throw retryError;
}

function isMissingVersionColumn(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: string; message?: string; details?: string; hint?: string };
  const text = `${value.code ?? ""} ${value.message ?? ""} ${value.details ?? ""} ${value.hint ?? ""}`.toLowerCase();
  return text.includes("version") && (text.includes("schema cache") || text.includes("could not find") || text.includes("pgrst204"));
}

async function persistSupabase(workspaceId: WorkspaceId, state: RuntimeState) {
  const admin = getSupabaseAdmin()!;
  const { error } = await admin.from("runtime_state").upsert({
    id: workspaceId,
    payload: state,
    updated_at: new Date().toISOString()
  });
  if (error) throw error;
  await persistSideTables(workspaceId, state);
}

// Compare-and-swap write for the runtime_state row. Returns false when another writer
// advanced the version first (the caller re-reads and replays the mutation). Side tables
// are idempotent upserts keyed by id, safe to re-run on retry.
async function persistSupabaseCAS(workspaceId: WorkspaceId, state: RuntimeState, expectedVersion: number): Promise<boolean> {
  const admin = getSupabaseAdmin()!;
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("runtime_state")
    .update({ payload: state, updated_at: now, version: expectedVersion + 1 })
    .eq("id", workspaceId)
    .eq("version", expectedVersion)
    .select("id");
  if (error) {
    if (!isMissingVersionColumn(error)) throw error;
    // Migration not applied: fall back to a blind upsert (no concurrency protection).
    await persistSupabase(workspaceId, state);
    return true;
  }
  if (Array.isArray(data) && data.length > 0) {
    await persistSideTables(workspaceId, state);
    return true;
  }
  // No row matched: either the row does not exist yet (first write) or the version moved.
  if (expectedVersion === 0) {
    const { error: insertError } = await admin
      .from("runtime_state")
      .insert({ id: workspaceId, payload: state, updated_at: now, version: 1 });
    if (!insertError) {
      await persistSideTables(workspaceId, state);
      return true;
    }
    // Row appeared concurrently — treat as a conflict and let the caller retry.
  }
  return false;
}

async function persistSideTables(workspaceId: WorkspaceId, state: RuntimeState) {
  if (state.submissions.length) {
    await upsertWorkspaceRows("intake_submissions", state.submissions.map(item => ({
      id: item.id,
      workspace_id: workspaceId,
      channel: item.channel,
      status: item.status,
      created_at: item.createdAt,
      updated_at: item.updatedAt,
      raw_text: item.rawText,
      transcript: item.transcript ?? null,
      contact_phone: item.contactPhone ?? null,
      location_text: item.locationText ?? null,
      lat: item.lat ?? null,
      lon: item.lon ?? null,
      location_source: item.locationSource ?? null,
      extraction: item.extraction ?? null,
      incident_id: item.incidentId ?? null,
      report_id: item.reportId ?? null,
      error: item.error ?? null,
      external_id: item.externalId ?? null
    })));

    const media = state.submissions.flatMap(item => item.media.map(file => ({
      submission_id: item.id,
      workspace_id: workspaceId,
      slot: file.slot,
      kind: file.kind,
      object_path: file.path,
      original_name: file.name,
      content_type: file.contentType,
      size_bytes: file.size
    })));
    if (media.length) await upsertWorkspaceRows("submission_media", media);
  }

  if (state.audit.length) {
    await upsertWorkspaceRows("audit_events", state.audit.map(event => ({
      id: event.id,
      workspace_id: workspaceId,
      occurred_at: event.time,
      entity_id: event.entityId,
      actor: event.actor,
      event_type: event.eventType,
      detail: event.detail
    })));
  }
}

const MAX_CAS_ATTEMPTS = 6;

async function runMutation<T>(workspaceId: WorkspaceId, mutation: (state: RuntimeState) => T | Promise<T>): Promise<T> {
  // Local SQLite is a single process guarded by the in-process queue and an IMMEDIATE
  // transaction, so a plain read-modify-write is already atomic there.
  if (!hasSupabase()) {
    const state = await readState(workspaceId);
    const result = await mutation(state);
    await writeState(workspaceId, state);
    // Index before the request completes. A setTimeout-based debounce is not
    // durable in a serverless function: the runtime can stop before it fires,
    // leaving a newly submitted report invisible to typo-tolerant search.
    // reindexAll catches its own Typesense errors, so persistence remains the
    // source of truth even if search is temporarily unavailable. Fire-and-forget:
    // a slow or down Typesense must never stall the write path or the mutation queue.
    void reindexAll(state, workspaceId).catch(() => {});
    return result;
  }
  // Supabase: optimistic concurrency so concurrent serverless instances cannot silently
  // overwrite each other. Re-read and replay the mutation on a version conflict.
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    const { state, version } = await readSupabaseState(workspaceId);
    const result = await mutation(state);
    const committed = await persistSupabaseCAS(workspaceId, state, version);
    if (committed) {
      void reindexAll(state, workspaceId).catch(() => {});
      return result;
    }
  }
  throw new Error(`runtime_state write conflict: exceeded ${MAX_CAS_ATTEMPTS} retries for workspace ${workspaceId}`);
}

// Serialize mutations within a process; cross-instance safety comes from the CAS in runMutation.
let queue = Promise.resolve();
export function mutateState<T>(workspaceIdOrMutation: string | ((state: RuntimeState) => T | Promise<T>), maybeMutation?: (state: RuntimeState) => T | Promise<T>): Promise<T> {
  const workspaceId = typeof workspaceIdOrMutation === "string" ? normalizeWorkspaceId(workspaceIdOrMutation) : DEFAULT_WORKSPACE_ID;
  const mutation = typeof workspaceIdOrMutation === "string" ? maybeMutation! : workspaceIdOrMutation;
  const operation = queue.then(() => runMutation(workspaceId, mutation));
  queue = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function workspaceIdForSubmission(id: string) {
  for (const workspaceId of KNOWN_WORKSPACE_IDS) {
    const state = await readState(workspaceId);
    if (state.submissions.some(item => item.id === id)) return workspaceId;
  }
  return DEFAULT_WORKSPACE_ID;
}

export async function closeDatabaseForTests() {
  if (globalDb.__mosaicDb) {
    globalDb.__mosaicDb.close();
    return;
  }
  if (dbPromise) (await dbPromise).close();
}
