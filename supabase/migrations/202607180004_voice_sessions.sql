-- Per-call conversation history for the turn-based AI voice receptionist (lib/server/voice-session.ts).
-- Deliberately outside runtime_state: short-lived call scratch data, not an operator-reviewed entity.
create table if not exists public.voice_sessions (
  call_sid text primary key,
  history jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
