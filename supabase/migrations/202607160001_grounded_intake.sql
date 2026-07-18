create extension if not exists pgcrypto;

create table if not exists public.operator_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.is_mosaic_operator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(select 1 from public.operator_profiles where user_id = auth.uid());
$$;

revoke all on function public.is_mosaic_operator() from public;
grant execute on function public.is_mosaic_operator() to authenticated;

create table if not exists public.runtime_state (
  id text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.intake_submissions (
  id text primary key,
  channel text not null check (channel in ('WEB', 'SMS')),
  status text not null check (status in ('RECEIVED', 'PROCESSING', 'NEEDS_REVIEW', 'FUSED', 'REJECTED', 'FAILED')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  raw_text text not null default '',
  transcript text,
  contact_phone text,
  location_text text,
  lat double precision,
  lon double precision,
  location_source text check (location_source in ('DEVICE', 'GEOCODED', 'OPERATOR')),
  extraction jsonb,
  incident_id text,
  report_id text,
  error text,
  external_id text unique
);

create table if not exists public.submission_media (
  submission_id text not null references public.intake_submissions(id) on delete cascade,
  slot text not null check (slot in ('photo', 'audio')),
  kind text not null check (kind in ('PHOTO', 'AUDIO')),
  object_path text not null unique,
  original_name text not null,
  content_type text not null,
  size_bytes bigint not null check (size_bytes >= 0 and size_bytes <= 15728640),
  created_at timestamptz not null default now(),
  primary key (submission_id, slot)
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  entity_id text not null,
  actor text not null,
  event_type text not null,
  detail text not null
);

alter table public.operator_profiles enable row level security;
alter table public.runtime_state enable row level security;
alter table public.intake_submissions enable row level security;
alter table public.submission_media enable row level security;
alter table public.audit_events enable row level security;

create policy "operators read own profile" on public.operator_profiles for select to authenticated using (user_id = auth.uid());
create policy "operators read runtime state" on public.runtime_state for select to authenticated using (public.is_mosaic_operator());
create policy "operators read submissions" on public.intake_submissions for select to authenticated using (public.is_mosaic_operator());
create policy "operators read media metadata" on public.submission_media for select to authenticated using (public.is_mosaic_operator());
create policy "operators read audit" on public.audit_events for select to authenticated using (public.is_mosaic_operator());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'report-media', 'report-media', false, 15728640,
  array['image/jpeg','image/png','image/webp','audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/webm']
)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "operators read private report media"
on storage.objects for select to authenticated
using (bucket_id = 'report-media' and public.is_mosaic_operator());

do $$ begin
  alter publication supabase_realtime add table public.runtime_state;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.intake_submissions;
exception when duplicate_object then null;
end $$;
