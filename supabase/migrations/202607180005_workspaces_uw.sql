create table if not exists public.workspaces (
  id text primary key,
  slug text unique not null,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  email text,
  role text not null default 'operator',
  created_at timestamptz not null default now()
);

create unique index if not exists workspace_memberships_user_idx
  on public.workspace_memberships(workspace_id, user_id)
  where user_id is not null;

create unique index if not exists workspace_memberships_email_idx
  on public.workspace_memberships(workspace_id, lower(email))
  where email is not null;

insert into public.workspaces (id, slug, name) values
  ('default', 'default', 'MOSAIC Command Center'),
  ('uw-seattle', 'uw-seattle', 'UW Seattle Campus Safety')
on conflict (id) do update set name = excluded.name, slug = excluded.slug;

insert into public.workspace_memberships (workspace_id, email, role) values
  ('default', 'admin@mosaic.test', 'admin'),
  ('uw-seattle', 'admin-uw@mosaic.test', 'admin')
on conflict do nothing;

alter table public.intake_submissions add column if not exists workspace_id text not null default 'default';
alter table public.submission_media add column if not exists workspace_id text not null default 'default';
alter table public.audit_events add column if not exists workspace_id text not null default 'default';
alter table public.voice_sessions add column if not exists workspace_id text not null default 'default';

create index if not exists intake_submissions_workspace_id_idx on public.intake_submissions(workspace_id);
create index if not exists submission_media_workspace_id_idx on public.submission_media(workspace_id);
create index if not exists audit_events_workspace_id_idx on public.audit_events(workspace_id);
create index if not exists voice_sessions_workspace_id_idx on public.voice_sessions(workspace_id);

alter table public.workspaces enable row level security;
alter table public.workspace_memberships enable row level security;

drop policy if exists "operators can read own workspaces" on public.workspaces;
create policy "operators can read own workspaces" on public.workspaces
for select using (
  exists (
    select 1 from public.workspace_memberships wm
    where wm.workspace_id = workspaces.id
      and (wm.user_id = auth.uid() or lower(wm.email) = lower((auth.jwt() ->> 'email')))
  )
);

drop policy if exists "operators can read own memberships" on public.workspace_memberships;
create policy "operators can read own memberships" on public.workspace_memberships
for select using (user_id = auth.uid() or lower(email) = lower((auth.jwt() ->> 'email')));
