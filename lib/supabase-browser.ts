"use client";

import { createBrowserClient } from "@supabase/ssr";

// Auth stays on real Supabase even when FORCE_LOCAL keeps runtime state in SQLite.
export function hasBrowserSupabase() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

export function createBrowserSupabase() {
  if (!hasBrowserSupabase()) return null;
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  );
}
