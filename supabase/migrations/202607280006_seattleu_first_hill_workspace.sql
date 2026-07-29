-- Seattle University pilot workspace.
-- Create admin-seattleu@mosaic.test in Authentication first, then set
-- app_metadata.mosaic_role to "admin" with the Supabase admin API/dashboard.

insert into public.workspaces (id, slug, name)
values (
  'seattleu-first-hill',
  'seattleu-first-hill',
  'Seattle University Campus Safety'
)
on conflict (id) do update set
  slug = excluded.slug,
  name = excluded.name;

insert into public.workspace_memberships (workspace_id, email, role)
values ('seattleu-first-hill', 'admin-seattleu@mosaic.test', 'admin')
on conflict do nothing;
