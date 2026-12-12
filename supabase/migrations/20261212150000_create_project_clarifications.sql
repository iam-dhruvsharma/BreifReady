begin;

create table public.project_clarifications (
  project_id uuid primary key references public.projects (id) on delete cascade,
  questions jsonb not null check (
    jsonb_typeof(questions) = 'array'
  )
);

alter table public.project_clarifications enable row level security;
revoke all on public.project_clarifications from public, anon, authenticated;
grant select, insert, update on public.project_clarifications to authenticated;

create policy project_clarifications_owner on public.project_clarifications
  for all to authenticated
  using (exists (
    select 1 from public.projects p
    where p.id = project_clarifications.project_id
      and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.projects p
    where p.id = project_clarifications.project_id
      and p.owner_id = (select auth.uid())
  ));

commit;
