import fs from "node:fs";
import path from "node:path";
import type { RuntimeState } from "../server-types";
import { scheduleReindex } from "./search";
import { assertProductionPersistence, getSupabaseAdmin, hasSupabase } from "./supabase";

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

export const emptyState = (): RuntimeState => ({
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
});

const collections = ["reports", "incidents", "actionCards", "audit", "resources", "submissions"] as const;

export async function readState(): Promise<RuntimeState> {
  assertProductionPersistence();
  if (hasSupabase()) {
    const admin = getSupabaseAdmin()!;
    const { data, error } = await admin.from("runtime_state").select("payload").eq("id", "default").maybeSingle();
    if (error) throw error;
    if (!data) {
      const initial = emptyState();
      await persistSupabase(initial);
      return initial;
    }
    return { ...emptyState(), ...(data.payload as RuntimeState) };
  }
  const db = await getDb();
  const state = emptyState();
  for (const collection of collections) {
    const rows = db
      .prepare("SELECT payload FROM runtime_records WHERE collection=? ORDER BY ordinal")
      .all(collection) as Array<{ payload: string }>;
    if (rows.length) {
      (state[collection] as unknown[]).splice(0, Infinity, ...rows.map(row => JSON.parse(row.payload)));
    }
  }
  const meta = db.prepare("SELECT value FROM runtime_meta WHERE key='lastSync'").get() as
    | { value: string }
    | undefined;
  if (meta) state.lastSync = meta.value;
  return state;
}

async function persist(state: RuntimeState) {
  const db = await getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const clear = db.prepare("DELETE FROM runtime_records WHERE collection=?");
    const insert = db.prepare("INSERT INTO runtime_records(collection,id,payload,ordinal) VALUES(?,?,?,?)");
    for (const collection of collections) {
      clear.run(collection);
      (state[collection] as Array<{ id?: string; incidentId?: string; type?: string }>).forEach((item, index) =>
        insert.run(collection, item.id ?? item.incidentId ?? item.type ?? String(index), JSON.stringify(item), index)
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

export async function writeState(state: RuntimeState) {
  assertProductionPersistence();
  if (hasSupabase()) await persistSupabase(state);
  else await persist(state);
}

async function persistSupabase(state: RuntimeState) {
  const admin = getSupabaseAdmin()!;
  const { error } = await admin.from("runtime_state").upsert({
    id: "default",
    payload: state,
    updated_at: new Date().toISOString()
  });
  if (error) throw error;

  if (state.submissions.length) {
    const { error: submissionError } = await admin.from("intake_submissions").upsert(
      state.submissions.map(item => ({
        id: item.id,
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
      }))
    );
    if (submissionError) throw submissionError;

    const media = state.submissions.flatMap(item => item.media.map(file => ({
      submission_id: item.id,
      slot: file.slot,
      kind: file.kind,
      object_path: file.path,
      original_name: file.name,
      content_type: file.contentType,
      size_bytes: file.size
    })));
    if (media.length) {
      const { error: mediaError } = await admin.from("submission_media").upsert(media);
      if (mediaError) throw mediaError;
    }
  }

  if (state.audit.length) {
    const { error: auditError } = await admin.from("audit_events").upsert(
      state.audit.map(event => ({
        id: event.id,
        occurred_at: event.time,
        entity_id: event.entityId,
        actor: event.actor,
        event_type: event.eventType,
        detail: event.detail
      }))
    );
    if (auditError) throw auditError;
  }
}

// Serialize mutations so concurrent API calls read-modify-write atomically.
let queue = Promise.resolve();
export function mutateState<T>(mutation: (state: RuntimeState) => T | Promise<T>): Promise<T> {
  const operation = queue.then(async () => {
    const state = await readState();
    const result = await mutation(state);
    await writeState(state);
    scheduleReindex(state);
    return result;
  });
  queue = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function closeDatabaseForTests() {
  if (globalDb.__mosaicDb) {
    globalDb.__mosaicDb.close();
    return;
  }
  if (dbPromise) (await dbPromise).close();
}
