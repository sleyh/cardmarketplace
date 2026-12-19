set check_function_bodies = off;
-- Security advisor follow-ups.
-- seller_stats is only read inside SECURITY DEFINER RPCs (seller_profile, seller_dashboard, market lows),
-- so it can run with the caller's rights and be hidden from the API.
alter view public.seller_stats set (security_invoker = true);
revoke all on public.seller_stats from anon, authenticated;

-- pin search_path on helper functions
alter function public.condition_rank(public.card_condition) set search_path = public;
alter function public.ledger_immutable() set search_path = public;
alter function public.ledger_check_balanced() set search_path = public;
alter function public.touch_updated_at() set search_path = public;
alter function public.level_rules(public.seller_level) set search_path = public;
alter function public.system_account(public.account_kind) set search_path = public;
alter function public.account_balance(uuid) set search_path = public;
alter function public.order_timeouts() set search_path = public;
alter function public.shipping_quote(text, text, int, int, boolean) set search_path = public;
alter function public._sha256(text) set search_path = public, extensions;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'order_role' loop
    execute format('alter function %s set search_path = public', f);
  end loop;
  if exists (select 1 from pg_namespace where nspname = 'ops') then
    for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'ops' loop
      execute format('alter function %s set search_path = ops, public, extensions, net', f);
    end loop;
  end if;
end $$;
