import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let adminClient: SupabaseClient | null = null;

function serverKey() {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
}

function hasSupabaseCredentials() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
    serverKey()
  );
}

/** Storage backend selection: FORCE_LOCAL keeps runtime state in SQLite. */
export function hasSupabase() {
  if (process.env.NEXT_PUBLIC_MOSAIC_FORCE_LOCAL === "true") return false;
  return hasSupabaseCredentials();
}

/** Authentication is independent of the storage backend: real Supabase auth runs whenever credentials exist. */
export function hasSupabaseAuth() {
  return hasSupabaseCredentials();
}

export function getSupabaseAdmin() {
  if (!hasSupabaseCredentials()) return null;
  if (!adminClient) {
    adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      serverKey()!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
  }
  return adminClient;
}

export function assertProductionPersistence() {
  if (process.env.NODE_ENV === "production" && !hasSupabase() && process.env.MOSAIC_ALLOW_PRODUCTION_SQLITE !== "true") {
    throw new Error("Supabase is required in production. Set MOSAIC_ALLOW_PRODUCTION_SQLITE=true only for a controlled demo.");
  }
}
