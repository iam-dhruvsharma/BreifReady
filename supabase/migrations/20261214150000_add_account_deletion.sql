-- Allow an authenticated user to permanently delete their own account.
-- The auth.users cascade removes that user's BriefReady projects and related data.
begin;

create or replace function public.delete_current_user_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  delete from auth.users
  where id = auth.uid();
end;
$$;

revoke all on function public.delete_current_user_account() from public, anon, authenticated;
grant execute on function public.delete_current_user_account() to authenticated;

commit;
