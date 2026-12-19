set check_function_bodies = off;
-- Called by the `signup` edge function (service role) before it creates an account.
create or replace function public._signup_guard(p_username text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles where username = lower(p_username)) then
    raise exception 'This username is taken.';
  end if;
  -- simple global throttle so the open sign-up endpoint cannot be used to mass-create accounts
  if (select count(*) from public.profiles where not is_demo and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many sign-ups right now. Please try again in a few minutes.';
  end if;
end $$;
revoke execute on function public._signup_guard(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function public._signup_guard(text) from anon, authenticated';
    execute 'grant execute on function public._signup_guard(text) to service_role';
  end if;
end $$;
