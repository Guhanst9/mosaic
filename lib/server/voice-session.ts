import { assertProductionPersistence, getSupabaseAdmin, hasSupabase } from "./supabase";
import { getDb } from "./store";

export interface VoiceTurn {
  role: "caller" | "assistant";
  text: string;
}

/**
 * Per-call conversation history for the turn-based voice IVR, keyed by Twilio CallSid.
 * Deliberately separate from RuntimeState/mutateState: this is short-lived call scratch data,
 * not an operator-reviewed entity, and doesn't belong in search indexing or the audit trail.
 */
export async function getVoiceHistory(callSid: string): Promise<VoiceTurn[]> {
  assertProductionPersistence();
  if (hasSupabase()) {
    const admin = getSupabaseAdmin()!;
    const { data, error } = await admin.from("voice_sessions").select("history").eq("call_sid", callSid).maybeSingle();
    if (error) throw error;
    return (data?.history as VoiceTurn[]) || [];
  }
  const db = await getDb();
  const row = db.prepare("SELECT history FROM voice_sessions WHERE call_sid=?").get(callSid) as { history: string } | undefined;
  return row ? JSON.parse(row.history) : [];
}

export async function saveVoiceHistory(callSid: string, history: VoiceTurn[]): Promise<void> {
  assertProductionPersistence();
  const updatedAt = new Date().toISOString();
  if (hasSupabase()) {
    const admin = getSupabaseAdmin()!;
    const { error } = await admin.from("voice_sessions").upsert({ call_sid: callSid, history, updated_at: updatedAt });
    if (error) throw error;
    return;
  }
  const db = await getDb();
  db.prepare(
    "INSERT INTO voice_sessions(call_sid,history,updated_at) VALUES(?,?,?) ON CONFLICT(call_sid) DO UPDATE SET history=excluded.history, updated_at=excluded.updated_at"
  ).run(callSid, JSON.stringify(history), updatedAt);
}

export async function clearVoiceHistory(callSid: string): Promise<void> {
  assertProductionPersistence();
  if (hasSupabase()) {
    const admin = getSupabaseAdmin()!;
    const { error } = await admin.from("voice_sessions").delete().eq("call_sid", callSid);
    if (error) throw error;
    return;
  }
  const db = await getDb();
  db.prepare("DELETE FROM voice_sessions WHERE call_sid=?").run(callSid);
}
