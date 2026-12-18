-- Platform: user bootstrap, moderation, audit, KYC (simulated), feature flags, API keys,
-- webhooks, GDPR, maintenance.

set check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- New user bootstrap (trigger on auth.users)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare uname text; base text; meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  base := lower(regexp_replace(coalesce(nullif(meta->>'username', ''), split_part(coalesce(new.email, 'user'), '@', 1)), '[^a-zA-Z0-9_-]', '', 'g'));
  if length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 24);
  uname := base;
  while exists (select 1 from public.profiles where username = uname) loop
    uname := base || '-' || substr(md5(random()::text), 1, 4);
  end loop;
  insert into public.profiles (id, username, display_name, country, currency, language, is_demo)
  values (new.id, uname, coalesce(meta->>'display_name', uname),
    coalesce(nullif(upper(meta->>'country'), ''), 'DE'), coalesce(nullif(meta->>'currency', ''), 'EUR'),
    coalesce(nullif(meta->>'language', ''), 'en'), coalesce((meta->>'is_demo')::boolean, false));
  perform public.wallet_account(new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.me()
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(p) || jsonb_build_object(
    'balance', public.account_balance(public.wallet_account(p.id)),
    'level_rules', public.level_rules(p.seller_level))
  from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.update_profile(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.profiles set
    display_name = coalesce(left(p->>'display_name', 80), display_name),
    bio = coalesce(left(p->>'bio', 1000), bio),
    avatar_url = case when p ? 'avatar_url' then p->>'avatar_url' else avatar_url end,
    country = coalesce(upper(p->>'country'), country),
    currency = coalesce(p->>'currency', currency),
    language = coalesce(p->>'language', language),
    vacation = coalesce((p->>'vacation')::boolean, vacation),
    vacation_note = case when p ? 'vacation_note' then left(p->>'vacation_note', 200) else vacation_note end,
    shop_name = case when p ? 'shop_name' then left(p->>'shop_name', 80) else shop_name end,
    free_shipping_from = case when p ? 'free_shipping_from' then nullif(p->>'free_shipping_from', '')::int else free_shipping_from end,
    username = coalesce(lower(nullif(p->>'username', '')), username)
  where id = auth.uid();
  return public.me();
end $$;

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create trigger audit_log_immutable before update or delete on public.audit_log for each row execute function public.ledger_immutable();

create or replace function public._audit(p_actor uuid, p_action text, p_type text, p_id text, p_details jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, target_type, target_id, details) values (p_actor, p_action, p_type, p_id, p_details);
$$;

-- Seller level upgrades require (simulated) KYC
create or replace function public.request_seller_level(p_level public.seller_level)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = auth.uid();
  if p.id is null then raise exception 'not authenticated'; end if;
  if p_level <> 'private' and p.kyc <> 'verified' then raise exception 'identity verification required for % sellers', p_level; end if;
  update public.profiles set seller_level = p_level where id = p.id;
  perform public._audit(p.id, 'seller_level.change', 'profile', p.id::text, jsonb_build_object('level', p_level));
  return public.me();
end $$;

-- Simulated KYC: documents are not uploaded anywhere; the check "passes" if the name has
-- two words and the date of birth makes the user an adult.
create or replace function public.submit_kyc(p_full_name text, p_birthdate date, p_document text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  ok := array_length(regexp_split_to_array(trim(p_full_name), '\s+'), 1) >= 2 and p_birthdate < current_date - interval '18 years' and length(p_document) >= 5;
  update public.profiles set kyc = case when ok then 'verified'::public.kyc_status else 'rejected'::public.kyc_status end where id = auth.uid();
  perform public._audit(auth.uid(), 'kyc.submit', 'profile', auth.uid()::text, jsonb_build_object('result', case when ok then 'verified' else 'rejected' end));
  return public.me();
end $$;

-- ---------------------------------------------------------------------------
-- Reports & moderation
-- ---------------------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_type text not null check (target_type in ('user', 'listing', 'message', 'order')),
  target_id text not null,
  reason text not null check (length(reason) between 3 and 1000),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  resolution text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);

create or replace function public.report(p_type text, p_id text, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.reports (reporter_id, target_type, target_id, reason) values (auth.uid(), p_type, p_id, p_reason) returning id into rid;
  return rid;
end $$;

create or replace view public.fraud_flags with (security_invoker = false) as
select p.id as user_id, p.username, flags.flag, flags.detail
from public.profiles p
cross join lateral (
  select 'many_claims' as flag, count(*)::text || ' not-arrived claims in 30 days' as detail
    from public.orders o where o.buyer_id = p.id and o.status in ('not_arrived', 'disputed', 'refunded') and o.created_at > now() - interval '30 days'
    having count(*) >= 3
  union all
  select 'new_high_volume', count(*)::text || ' listings on a new account'
    from public.listings l where l.seller_id = p.id and p.created_at > now() - interval '7 days' having count(*) > 300
  union all
  select 'reported', count(*)::text || ' open reports'
    from public.reports r where r.target_type = 'user' and r.target_id = p.id::text and r.status = 'open' having count(*) >= 2
) flags;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  return jsonb_build_object(
    'reports', coalesce((select jsonb_agg(r order by r.created_at desc) from (select r.*, p.username as reporter from public.reports r join public.profiles p on p.id = r.reporter_id order by r.created_at desc limit 100) r), '[]'::jsonb),
    'disputes', coalesce((select jsonb_agg(x order by x.updated_at) from (
        select o.id, o.code, o.status, o.total_cents, o.updated_at, b.username as buyer, s.username as seller
        from public.orders o join public.profiles b on b.id = o.buyer_id join public.profiles s on s.id = o.seller_id
        where o.status in ('disputed', 'not_arrived')) x), '[]'::jsonb),
    'flags', coalesce((select jsonb_agg(f) from public.fraud_flags f), '[]'::jsonb),
    'users', coalesce((select jsonb_agg(u order by u.created_at desc) from (
        select id, username, country, role, seller_level, kyc, banned_at, is_demo, created_at from public.profiles order by created_at desc limit 200) u), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(a order by a.id desc) from (select a.*, p.username as actor from public.audit_log a left join public.profiles p on p.id = a.actor_id order by a.id desc limit 100) a), '[]'::jsonb),
    'flags_config', coalesce((select jsonb_agg(f order by f.key) from public.feature_flags f), '[]'::jsonb),
    'totals', jsonb_build_object(
      'gmv_cents', (select coalesce(sum(total_cents), 0) from public.orders where status not in ('cancelled', 'refunded')),
      'fees_cents', public.account_balance(public.system_account('fees')),
      'escrow_cents', public.account_balance(public.system_account('escrow')),
      'orders', (select count(*) from public.orders),
      'users', (select count(*) from public.profiles))
  );
end $$;

create or replace function public.admin_ban(p_user uuid, p_ban boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.profiles set banned_at = case when p_ban then now() end, ban_reason = case when p_ban then p_reason end where id = p_user;
  if p_ban then update public.listings set status = 'paused' where seller_id = p_user and status = 'active'; end if;
  perform public._audit(auth.uid(), case when p_ban then 'user.ban' else 'user.unban' end, 'profile', p_user::text, jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.admin_resolve_report(p_report uuid, p_status text, p_resolution text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.reports set status = p_status, resolution = p_resolution, resolved_at = now(), resolved_by = auth.uid() where id = p_report;
  perform public._audit(auth.uid(), 'report.' || p_status, 'report', p_report::text, jsonb_build_object('resolution', p_resolution));
end $$;

create or replace function public.admin_resolve_dispute(p_order uuid, p_outcome text, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select * into o from public.orders where id = p_order;
  if o.status = 'not_arrived' then
    o := public._order_apply(p_order, auth.uid(), 'open_dispute', jsonb_build_object('note', 'escalated by moderation'));
  end if;
  o := public._order_apply(p_order, auth.uid(), case when p_outcome = 'refund' then 'resolve_refund' else 'resolve_release' end, jsonb_build_object('note', p_note));
  perform public._audit(auth.uid(), 'dispute.' || p_outcome, 'order', p_order::text, jsonb_build_object('note', p_note));
  return to_jsonb(o);
end $$;

-- ---------------------------------------------------------------------------
-- Feature flags
-- ---------------------------------------------------------------------------
create table public.feature_flags (
  key text primary key,
  enabled boolean not null default false,
  description text not null default '',
  rollout_pct int not null default 100 check (rollout_pct between 0 and 100)
);
insert into public.feature_flags (key, enabled, description) values
  ('offers', true, 'Offers and counteroffers on listings'),
  ('buylists', true, 'Store buylists (sell to a shop)'),
  ('shopping_wizard_ilp', true, 'Integer-programming optimiser in the shopping wizard'),
  ('public_api', true, 'Public REST API and API keys'),
  ('multi_game', false, 'Show other games in the game switcher');

create or replace function public.admin_set_flag(p_key text, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.feature_flags set enabled = p_enabled where key = p_key;
  perform public._audit(auth.uid(), 'flag.set', 'feature_flag', p_key, jsonb_build_object('enabled', p_enabled));
end $$;

-- ---------------------------------------------------------------------------
-- API keys & webhooks (public REST API, see public/openapi.json)
-- Keys are stored hashed; the plain key is shown once.
-- ---------------------------------------------------------------------------
-- sha256() is built in (PG 11+); no pgcrypto needed.

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['read'],
  last_used_at timestamptz,
  requests_this_minute int not null default 0,
  window_started_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.webhooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  url text not null check (url ~ '^https://'),
  events text[] not null default array['order.created', 'order.updated'],
  secret text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.webhook_deliveries (
  id bigint generated always as identity primary key,
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  event text not null,
  payload jsonb not null,
  status text not null default 'simulated',
  created_at timestamptz not null default now()
);

create or replace function public._sha256(t text)
returns text language sql immutable as $$
  select encode(sha256(convert_to(t, 'UTF8')), 'hex');
$$;

create or replace function public.create_api_key(p_name text, p_scopes text[] default array['read'])
returns jsonb language plpgsql security definer set search_path = public as $$
declare k text; id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  k := 'cl_live_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.api_keys (user_id, name, prefix, key_hash, scopes) values (auth.uid(), left(p_name, 60), left(k, 14), public._sha256(k), p_scopes) returning api_keys.id into id;
  perform public._audit(auth.uid(), 'api_key.create', 'api_key', id::text);
  return jsonb_build_object('id', id, 'key', k);
end $$;

create or replace function public.revoke_api_key(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.api_keys set revoked_at = now() where id = p_id and user_id = auth.uid();
$$;

create or replace function public.create_webhook(p_url text, p_events text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.webhooks;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.webhooks (user_id, url, events, secret) values (auth.uid(), p_url, p_events, 'whsec_' || replace(gen_random_uuid()::text, '-', '')) returning * into w;
  return to_jsonb(w);
end $$;

create or replace function public.developer_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'prefix', prefix, 'scopes', scopes, 'last_used_at', last_used_at, 'revoked_at', revoked_at, 'created_at', created_at) order by created_at desc) from public.api_keys where user_id = auth.uid()), '[]'::jsonb),
    'webhooks', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at desc) from public.webhooks w where w.user_id = auth.uid()), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(to_jsonb(d) order by d.id desc) from (select d.* from public.webhook_deliveries d join public.webhooks w on w.id = d.webhook_id where w.user_id = auth.uid() order by d.id desc limit 50) d), '[]'::jsonb)
  );
$$;

-- Validates an API key and applies a fixed-window rate limit (60 req/min). Used by the
-- public-api edge function with the service role.
create or replace function public.api_authenticate(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.api_keys;
begin
  select * into k from public.api_keys where key_hash = public._sha256(p_key) and revoked_at is null for update;
  if not found then return jsonb_build_object('ok', false, 'status', 401, 'error', 'invalid api key'); end if;
  if k.window_started_at < now() - interval '1 minute' then
    update public.api_keys set window_started_at = now(), requests_this_minute = 1, last_used_at = now() where id = k.id;
  elsif k.requests_this_minute >= 60 then
    return jsonb_build_object('ok', false, 'status', 429, 'error', 'rate limit exceeded (60/min)');
  else
    update public.api_keys set requests_this_minute = requests_this_minute + 1, last_used_at = now() where id = k.id;
  end if;
  return jsonb_build_object('ok', true, 'user_id', k.user_id, 'scopes', k.scopes);
end $$;

-- webhook fan-out on order changes (deliveries are recorded; actual HTTP delivery is simulated)
create or replace function public.orders_webhook_fanout()
returns trigger language plpgsql security definer set search_path = public as $$
declare w record; ev text := case when tg_op = 'INSERT' then 'order.created' else 'order.updated' end;
begin
  if tg_op = 'UPDATE' and new.status = old.status then return new; end if;
  for w in select id from public.webhooks where active and user_id in (new.buyer_id, new.seller_id) and ev = any (events) loop
    insert into public.webhook_deliveries (webhook_id, event, payload)
      values (w.id, ev, jsonb_build_object('order_id', new.id, 'code', new.code, 'status', new.status, 'total_cents', new.total_cents));
  end loop;
  return new;
end $$;
create trigger orders_webhooks after insert or update of status on public.orders for each row execute function public.orders_webhook_fanout();

-- ---------------------------------------------------------------------------
-- GDPR
-- ---------------------------------------------------------------------------
create or replace function public.gdpr_export()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'listings', coalesce((select jsonb_agg(to_jsonb(l)) from public.listings l where l.seller_id = auth.uid()), '[]'),
    'orders', coalesce((select jsonb_agg(to_jsonb(o)) from public.orders o where auth.uid() in (o.buyer_id, o.seller_id)), '[]'),
    'messages', coalesce((select jsonb_agg(to_jsonb(m)) from public.messages m where m.sender_id = auth.uid()), '[]'),
    'ratings_given', coalesce((select jsonb_agg(to_jsonb(r)) from public.ratings r where r.rater_id = auth.uid()), '[]'),
    'wallet', public.wallet_summary(),
    'collection', coalesce((select jsonb_agg(to_jsonb(c)) from public.collection_items c where c.user_id = auth.uid()), '[]'),
    'wants', coalesce((select jsonb_agg(to_jsonb(w)) from public.wants_lists w where w.user_id = auth.uid()), '[]'),
    'notifications', coalesce((select jsonb_agg(to_jsonb(n)) from public.notifications n where n.user_id = auth.uid()), '[]')
  );
$$;

-- Account deletion: pseudonymise the profile (orders and ledger must be retained for
-- accounting), remove listings and personal data. Open orders block deletion.
create or replace function public.gdpr_delete_account()
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if exists (select 1 from public.orders where uid in (buyer_id, seller_id) and status not in ('completed', 'cancelled', 'refunded')) then
    raise exception 'please finish your open orders first';
  end if;
  update public.listings set status = 'removed', quantity = 0 where seller_id = uid;
  delete from public.collection_items where user_id = uid;
  delete from public.wants_lists where user_id = uid;
  delete from public.watchlist where user_id = uid;
  delete from public.notifications where user_id = uid;
  update public.profiles set username = 'deleted-' || substr(md5(uid::text), 1, 10), display_name = 'Deleted user', bio = '',
    avatar_url = null, shop_name = null, deleted_at = now() where id = uid;
  perform public._audit(uid, 'account.delete', 'profile', uid::text);
end $$;

-- ---------------------------------------------------------------------------
-- Maintenance (pg_cron on Supabase, scheduler in the local worker)
-- ---------------------------------------------------------------------------
create or replace function public.run_maintenance()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_timeouts int; n_alerts int := 0; r record;
begin
  n_timeouts := public.run_order_timeouts();
  update public.offers set status = 'expired' where status in ('open', 'countered') and expires_at < now();
  perform public.refresh_price_guide();
  for r in select a.id, a.user_id, a.name, a.card_id, a.target_cents, g.low_cents, g.low_foil_cents, a.finish
           from public.price_alerts a join public.price_guide g on g.card_id = a.card_id
           where a.triggered_at is null and (case when a.finish = 'nonfoil' then g.low_cents else g.low_foil_cents end) <= a.target_cents loop
    perform public._notify(r.user_id, 'price_alert', 'Price alert: ' || r.name, 'Now available below your target price.', '/card/' || r.card_id);
    update public.price_alerts set triggered_at = now() where id = r.id;
    n_alerts := n_alerts + 1;
  end loop;
  insert into public.collection_value_history (user_id, day, value_cents, cards)
  select u.user_id, current_date, v.value_cents, v.cards
  from (select distinct user_id from public.collection_items) u cross join lateral public._collection_value(u.user_id) v
  on conflict (user_id, day) do update set value_cents = excluded.value_cents, cards = excluded.cards;
  return jsonb_build_object('timeouts', n_timeouts, 'alerts', n_alerts, 'at', now());
end $$;

-- public feature flags for the client
create or replace function public.client_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('flags', coalesce((select jsonb_object_agg(key, enabled) from public.feature_flags), '{}'::jsonb));
$$;
