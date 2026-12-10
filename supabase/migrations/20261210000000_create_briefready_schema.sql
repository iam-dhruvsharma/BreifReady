-- BriefReady core database for a fresh Supabase development project.
-- Run as the project database administrator. Application requests use Supabase Auth.
begin;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  original_request text not null check (btrim(original_request) <> ''),
  created_at timestamptz not null default now()
);

create index projects_owner_id_idx on public.projects (owner_id);

create table public.requirements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  sort_order integer not null check (sort_order >= 0),
  description text not null check (btrim(description) <> ''),
  status text not null check (status in ('confirmed', 'unclear', 'missing')),
  source_quote text,
  unique (project_id, sort_order),
  check (
    (status = 'missing' and source_quote is null)
    or (status in ('confirmed', 'unclear')
        and source_quote is not null and btrim(source_quote) <> '')
  )
);

create table public.project_briefs (
  project_id uuid primary key references public.projects (id) on delete cascade,
  body text not null default '',
  checklist jsonb not null default '[]'::jsonb
    check (jsonb_typeof(checklist) = 'array')
);

alter table public.projects enable row level security;
alter table public.requirements enable row level security;
alter table public.project_briefs enable row level security;

revoke all on public.projects, public.requirements, public.project_briefs
  from public, anon, authenticated;

-- The original request stays fixed so stored quotes retain their source.
grant select, delete on public.projects to authenticated;
grant insert (title, original_request), update (title)
  on public.projects to authenticated;
grant select on public.requirements to authenticated;
grant select, insert, update, delete on public.project_briefs to authenticated;

create policy projects_owner on public.projects
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy requirements_read_owner on public.requirements
  for select to authenticated
  using (exists (
    select 1 from public.projects p
    where p.id = requirements.project_id
      and p.owner_id = (select auth.uid())
  ));

create policy briefs_owner on public.project_briefs
  for all to authenticated
  using (exists (
    select 1 from public.projects p
    where p.id = project_briefs.project_id
      and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.projects p
    where p.id = project_briefs.project_id
      and p.owner_id = (select auth.uid())
  ));

-- This narrowly scoped RPC is the only analysis writer for authenticated users.
-- It replaces one project's findings atomically and never updates the saved brief.
create function public.replace_project_requirements(
  p_project_id uuid,
  p_items jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_text text;
begin
  select p.original_request into request_text
  from public.projects p
  where p.id = p_project_id and p.owner_id = auth.uid()
  for update;

  if not found then
    raise exception 'Project unavailable' using errcode = '42501';
  end if;

  if pg_catalog.jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Items must be a JSON array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_items)
      as item(description text, status text, source_quote text)
    where item.status in ('confirmed', 'unclear')
      and (item.source_quote is null
        or pg_catalog.btrim(item.source_quote) = ''
        or pg_catalog.strpos(request_text, item.source_quote) = 0)
  ) then
    raise exception 'A source quote does not match the original request'
      using errcode = '22023';
  end if;

  delete from public.requirements where project_id = p_project_id;

  insert into public.requirements
    (project_id, sort_order, description, status, source_quote)
  select p_project_id, (entry.ordinality - 1)::integer,
    entry.item->>'description', entry.item->>'status', entry.item->>'source_quote'
  from pg_catalog.jsonb_array_elements(p_items)
    with ordinality as entry(item, ordinality);
end;
$$;

revoke all on function public.replace_project_requirements(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.replace_project_requirements(uuid, jsonb)
  to authenticated;

commit;
