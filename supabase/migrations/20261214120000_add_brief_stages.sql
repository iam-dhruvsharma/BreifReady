-- Keep the initial working draft separate from the final approved brief.
-- The existing body/checklist columns remain the final-stage compatibility fields.
alter table public.project_briefs
  add column if not exists initial_body text not null default '',
  add column if not exists initial_checklist jsonb not null default '[]'::jsonb,
  add column if not exists final_body text not null default '',
  add column if not exists final_checklist jsonb not null default '[]'::jsonb;

update public.project_briefs
set final_body = coalesce(nullif(final_body, ''), body),
    final_checklist = case
      when final_checklist = '[]'::jsonb then coalesce(checklist, '[]'::jsonb)
      else final_checklist
    end
where body is not null;
