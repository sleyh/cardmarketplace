-- Orders: event-sourced state machine with simulated escrow.
-- order_events is the source of truth; orders.status is a projection maintained in the
-- same transaction and verifiable with order_replay(). See docs/ORDER_STATE_MACHINE.md.

set check_function_bodies = off;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  buyer_id uuid not null references public.profiles (id),
  seller_id uuid not null references public.profiles (id),
  status text not null default 'paid',
  items_cents int not null check (items_cents >= 0),
  shipping_cents int not null check (shipping_cents >= 0),
  fee_cents int not null check (fee_cents >= 0),
  total_cents int generated always as (items_cents + shipping_cents) stored,
  item_count int not null,
  tracked boolean not null default false,
  shipping_method text not null,
  tracking_code text,
  ship_to jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  shipped_at timestamptz,
  arrived_at timestamptz,
  closed_at timestamptz,
  check (buyer_id <> seller_id)
);
create index orders_buyer_idx on public.orders (buyer_id, created_at desc);
create index orders_seller_idx on public.orders (seller_id, created_at desc);
create index orders_status_idx on public.orders (status, updated_at);

create table public.order_items (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  listing_id uuid references public.listings (id) on delete set null,
  card_id uuid not null references public.cards (id),
  quantity int not null check (quantity > 0),
  unit_price_cents int not null check (unit_price_cents > 0),
  snapshot jsonb not null -- condition, language, finish, name, set... as sold
);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_card_idx on public.order_items (card_id);

create table public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  seq int not null,
  event text not null,
  actor_id uuid,
  actor_role text not null check (actor_role in ('buyer', 'seller', 'admin', 'system')),
  from_status text,
  to_status text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (order_id, seq)
);
create trigger order_events_immutable before update or delete on public.order_events for each row execute function public.ledger_immutable();

-- The transition table IS the state machine. effect: release | refund | null.
create table public.order_transitions (
  from_status text not null,
  event text not null,
  to_status text not null,
  roles text[] not null,
  effect text check (effect in ('release', 'refund')),
  restock boolean not null default false,
  primary key (from_status, event)
);
insert into public.order_transitions (from_status, event, to_status, roles, effect, restock) values
  ('new',                    'placed',               'paid',                   '{system}',              null,      false),
  ('paid',                   'ship',                 'shipped',                '{seller}',              null,      false),
  ('paid',                   'request_cancel',       'cancellation_requested', '{buyer,seller}',        null,      false),
  ('paid',                   'seller_cancel',        'cancelled',              '{seller,admin}',        'refund',  true),
  ('paid',                   'timeout_unshipped',    'cancelled',              '{system}',              'refund',  true),
  ('cancellation_requested', 'accept_cancel',        'cancelled',              '{buyer,seller}',        'refund',  true),
  ('cancellation_requested', 'reject_cancel',        'paid',                   '{buyer,seller}',        null,      false),
  ('cancellation_requested', 'ship',                 'shipped',                '{seller}',              null,      false),
  ('shipped',                'confirm_arrival',      'arrived',                '{buyer}',               'release', false),
  ('shipped',                'claim_not_arrived',    'not_arrived',            '{buyer}',               null,      false),
  ('shipped',                'timeout_auto_arrive',  'arrived',                '{system}',              'release', false),
  ('shipped',                'open_dispute',         'disputed',               '{buyer,seller}',        null,      false),
  ('not_arrived',            'confirm_arrival',      'arrived',                '{buyer}',               'release', false),
  ('not_arrived',            'seller_refund',        'refunded',               '{seller}',              'refund',  false),
  ('not_arrived',            'open_dispute',         'disputed',               '{buyer,seller}',        null,      false),
  ('disputed',               'seller_refund',        'refunded',               '{seller}',              'refund',  false),
  ('disputed',               'resolve_refund',       'refunded',               '{admin}',               'refund',  false),
  ('disputed',               'resolve_release',      'completed',              '{admin}',               'release', false),
  ('arrived',                'complete',             'completed',              '{buyer,system}',        null,      false),
  ('arrived',                'timeout_complete',     'completed',              '{system}',              null,      false);

-- Timeouts (days). Shortened values are not used; real-world-like defaults.
create or replace function public.order_timeouts()
returns jsonb language sql immutable as $$
  select '{"unshipped_days": 7, "auto_arrive_days": 28, "auto_complete_days": 7}'::jsonb;
$$;

create or replace function public.order_role(o public.orders, uid uuid)
returns text language sql stable as $$
  select case
    when uid is null then 'system'
    when uid = o.buyer_id then 'buyer'
    when uid = o.seller_id then 'seller'
    when public.is_admin(uid) then 'admin'
    else null end;
$$;

-- Apply one event. All checks, the event row, the projection and the money movement
-- happen atomically. p_actor null = system.
create or replace function public._order_apply(
  p_order uuid, p_actor uuid, p_event text, p_payload jsonb default '{}', p_at timestamptz default now()
) returns public.orders language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  t public.order_transitions;
  role text;
  next_seq int;
  last_req jsonb;
  escrow uuid := public.system_account('escrow');
  conv uuid;
  r record;
  msg text;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  role := public.order_role(o, p_actor);
  if role is null then raise exception 'not a party to this order'; end if;

  select * into t from public.order_transitions
    where from_status = (case when p_event = 'placed' then 'new' else o.status end) and event = p_event;
  if not found then
    raise exception 'invalid transition: % cannot happen while order is %', p_event, o.status using errcode = 'P0002';
  end if;
  if not (role = any (t.roles)) then
    raise exception 'role % may not perform %', role, p_event using errcode = 'P0003';
  end if;

  -- the other party must answer a cancellation request
  if p_event in ('accept_cancel', 'reject_cancel') then
    select payload into last_req from public.order_events where order_id = o.id and event = 'request_cancel' order by seq desc limit 1;
    if last_req->>'requested_by' = role then raise exception 'the other party must answer the cancellation request'; end if;
  end if;
  if p_event = 'ship' and o.tracked and coalesce(p_payload->>'tracking_code', '') = '' then
    raise exception 'tracking code required for tracked shipping';
  end if;
  if p_event = 'request_cancel' then
    p_payload := p_payload || jsonb_build_object('requested_by', role);
  end if;

  select coalesce(max(seq), 0) + 1 into next_seq from public.order_events where order_id = o.id;
  insert into public.order_events (order_id, seq, event, actor_id, actor_role, from_status, to_status, payload, created_at)
    values (o.id, next_seq, p_event, p_actor, role, case when p_event = 'placed' then null else o.status end, t.to_status, p_payload, p_at);

  -- money
  if p_event = 'placed' then
    perform public._transfer('order_payment', public.wallet_account(o.buyer_id), escrow, o.total_cents, o.id, 'Payment for order ' || o.code, o.buyer_id, p_at);
  elsif t.effect = 'release' then
    perform public._transfer('escrow_release', escrow, public.wallet_account(o.seller_id), o.total_cents - o.fee_cents, o.id, 'Sale ' || o.code, p_actor, p_at);
    if o.fee_cents > 0 then
      perform public._transfer('fee', escrow, public.system_account('fees'), o.fee_cents, o.id, 'Commission ' || o.code, p_actor, p_at);
    end if;
  elsif t.effect = 'refund' then
    perform public._transfer('refund', escrow, public.wallet_account(o.buyer_id), o.total_cents, o.id, 'Refund ' || o.code, p_actor, p_at);
  end if;

  if t.restock then
    for r in select listing_id, quantity from public.order_items where order_id = o.id and listing_id is not null loop
      update public.listings set quantity = quantity + r.quantity,
        status = case when status = 'sold_out' then 'active'::public.listing_status else status end
      where id = r.listing_id;
    end loop;
  end if;

  update public.orders set
    status = t.to_status,
    updated_at = p_at,
    tracking_code = coalesce(nullif(p_payload->>'tracking_code', ''), tracking_code),
    shipped_at = case when t.to_status = 'shipped' then p_at else shipped_at end,
    arrived_at = case when t.to_status = 'arrived' then p_at else arrived_at end,
    closed_at = case when t.to_status in ('completed', 'cancelled', 'refunded') then p_at else closed_at end
  where id = o.id returning * into o;

  -- order thread + notifications
  select id into conv from public.conversations where order_id = o.id;
  msg := case p_event
    when 'placed' then 'Order placed and paid (simulated escrow).'
    when 'ship' then 'Seller marked the order as shipped' || coalesce(' – tracking ' || nullif(p_payload->>'tracking_code', ''), '') || '.'
    when 'confirm_arrival' then 'Buyer confirmed arrival. Funds released to the seller.'
    when 'timeout_auto_arrive' then 'Order automatically marked as arrived. Funds released.'
    when 'request_cancel' then initcap(role) || ' requested cancellation' || coalesce(': ' || nullif(p_payload->>'reason', ''), '.')
    when 'accept_cancel' then 'Cancellation accepted. Buyer refunded.'
    when 'reject_cancel' then 'Cancellation request declined.'
    when 'seller_cancel' then 'Seller cancelled the order. Buyer refunded.'
    when 'timeout_unshipped' then 'Order was not shipped in time and has been cancelled. Buyer refunded.'
    when 'claim_not_arrived' then 'Buyer reported the order as not arrived.'
    when 'seller_refund' then 'Seller refunded the buyer.'
    when 'open_dispute' then 'A dispute was opened. A moderator will review it.'
    when 'resolve_refund' then 'Dispute resolved by moderation: buyer refunded.'
    when 'resolve_release' then 'Dispute resolved by moderation: funds released to the seller.'
    when 'complete' then 'Order completed.'
    when 'timeout_complete' then 'Order completed automatically.'
    else p_event end;
  if conv is not null then
    perform public._post_message(conv, null, msg, p_at);
  end if;
  if p_actor is distinct from o.buyer_id then
    perform public._notify(o.buyer_id, 'order', 'Order ' || o.code || ': ' || replace(t.to_status, '_', ' '), msg, '/orders/' || o.id);
  end if;
  if p_actor is distinct from o.seller_id and p_event <> 'placed' then
    perform public._notify(o.seller_id, 'order', 'Order ' || o.code || ': ' || replace(t.to_status, '_', ' '), msg, '/orders/' || o.id);
  end if;
  if p_event = 'placed' then
    perform public._notify(o.seller_id, 'sale', 'New sale ' || o.code, o.item_count || ' item(s), ship within 7 days', '/orders/' || o.id);
  end if;
  return o;
end $$;

-- Replay: rebuild the status from events alone (used by tests and the audit view).
create or replace function public.order_replay(p_order uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare s text := 'new'; e record; t public.order_transitions;
begin
  for e in select event from public.order_events where order_id = p_order order by seq loop
    select * into t from public.order_transitions where from_status = s and event = e.event;
    if not found then raise exception 'event log invalid at % from %', e.event, s; end if;
    s := t.to_status;
  end loop;
  return s;
end $$;

-- Shipping quote. Letter for few cards, large letter, or tracked parcel.
-- Zones: domestic, EU, Europe (non-EU: CH, GB, NO), world.
create or replace function public.shipping_quote(p_from text, p_to text, p_items int, p_value_cents int, p_tracked boolean)
returns jsonb language plpgsql immutable as $$
declare
  eu text[] := array['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE'];
  zone text; grams int := 20 + 2 * greatest(p_items, 1); method text; price int; tracked boolean := p_tracked;
begin
  zone := case
    when p_from = p_to then 'domestic'
    when p_from = any (eu) and p_to = any (eu) then 'eu'
    when p_to = any (array['CH','GB','NO','LI','IS']) or p_from = any (array['CH','GB','NO','LI','IS']) then 'europe'
    else 'world' end;
  -- valuable untracked post is not offered
  if p_value_cents >= 2500 then tracked := true; end if;
  if tracked then
    method := 'Tracked parcel';
    price := case zone when 'domestic' then 395 when 'eu' then 895 when 'europe' then 1190 else 1590 end;
    if grams > 1000 then price := price + 250; end if;
  elsif grams <= 30 then
    method := 'Standard letter';
    price := case zone when 'domestic' then 115 when 'eu' then 185 when 'europe' then 210 else 290 end;
  elsif grams <= 500 then
    method := 'Large letter';
    price := case zone when 'domestic' then 185 when 'eu' then 380 when 'europe' then 420 else 650 end;
  else
    method := 'Parcel';
    price := case zone when 'domestic' then 495 when 'eu' then 995 when 'europe' then 1290 else 1790 end;
    tracked := true;
  end if;
  return jsonb_build_object('zone', zone, 'grams', grams, 'method', method, 'price_cents', price, 'tracked', tracked);
end $$;

-- Checkout: one order per seller, all-or-nothing. Buyer pays from the simulated wallet.
-- p_items: [{listing_id, quantity}], p_ship_to: {name, street, zip, city, country}, p_tracked: [seller_id,...]
create or replace function public._checkout(p_buyer uuid, p_items jsonb, p_ship_to jsonb, p_tracked jsonb default '[]', p_at timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  buyer public.profiles;
  seller_rec record;
  it record;
  l public.listings;
  s public.profiles;
  o public.orders;
  items_total int; n int; q jsonb; fee_bps int; unit int;
  result jsonb := '[]'::jsonb;
  to_country text := upper(coalesce(p_ship_to->>'country', ''));
  conv uuid;
begin
  select * into buyer from public.profiles where id = p_buyer;
  if not found then raise exception 'not authenticated'; end if;
  if buyer.banned_at is not null then raise exception 'account suspended'; end if;
  if to_country !~ '^[A-Z]{2}$' then raise exception 'invalid shipping country'; end if;
  if coalesce(p_ship_to->>'name', '') = '' or coalesce(p_ship_to->>'city', '') = '' then raise exception 'shipping address incomplete'; end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'cart is empty'; end if;

  for seller_rec in
    select l2.seller_id from jsonb_to_recordset(p_items) as x(listing_id uuid, quantity int)
    join public.listings l2 on l2.id = x.listing_id group by l2.seller_id order by l2.seller_id
  loop
    select * into s from public.profiles where id = seller_rec.seller_id;
    if s.id = p_buyer then raise exception 'you cannot buy your own listings'; end if;
    if s.vacation then raise exception 'seller % is on vacation', s.username; end if;
    if s.banned_at is not null then raise exception 'seller % is unavailable', s.username; end if;
    if not (to_country = any (s.ships_to)) and to_country <> s.country then raise exception 'seller % does not ship to %', s.username, to_country; end if;

    items_total := 0; n := 0;
    for it in select x.listing_id, x.quantity, x.offer_id from jsonb_to_recordset(p_items) as x(listing_id uuid, quantity int, offer_id uuid)
              join public.listings l3 on l3.id = x.listing_id where l3.seller_id = s.id order by x.listing_id loop
      select * into l from public.listings where id = it.listing_id for update;
      if l.status <> 'active' or l.quantity < it.quantity or it.quantity < 1 then
        raise exception 'listing % is no longer available in that quantity', it.listing_id using errcode = 'P0004';
      end if;
      items_total := items_total + public._unit_price(l, p_buyer, it.offer_id, it.quantity) * it.quantity;
      n := n + it.quantity;
    end loop;

    q := public.shipping_quote(s.country, to_country, n, items_total, p_tracked ? s.id::text);
    if s.free_shipping_from is not null and items_total >= s.free_shipping_from and not (q->>'tracked')::boolean then
      q := q || '{"price_cents": 0, "method": "Standard letter (free)"}'::jsonb;
    end if;
    fee_bps := (public.level_rules(s.seller_level)->>'fee_bps')::int;

    insert into public.orders (buyer_id, seller_id, status, items_cents, shipping_cents, fee_cents, item_count, tracked, shipping_method, ship_to, created_at, updated_at)
      values (p_buyer, s.id, 'new', items_total, (q->>'price_cents')::int, (items_total * fee_bps / 10000), n, (q->>'tracked')::boolean, q->>'method', p_ship_to, p_at, p_at)
      returning * into o;

    for it in select x.listing_id, x.quantity, x.offer_id from jsonb_to_recordset(p_items) as x(listing_id uuid, quantity int, offer_id uuid)
              join public.listings l3 on l3.id = x.listing_id where l3.seller_id = s.id loop
      unit := public._unit_price((select l4 from public.listings l4 where l4.id = it.listing_id), p_buyer, it.offer_id, it.quantity);
      if it.offer_id is not null then update public.offers set status = 'used', updated_at = now() where id = it.offer_id; end if;
      update public.listings set quantity = quantity - it.quantity,
        status = case when quantity - it.quantity = 0 then 'sold_out'::public.listing_status else status end
        where id = it.listing_id returning * into l;
      insert into public.order_items (order_id, listing_id, card_id, quantity, unit_price_cents, snapshot)
      select o.id, l.id, l.card_id, it.quantity, unit, jsonb_build_object(
        'name', c.name, 'set_code', c.set_code, 'set_name', c.set_name, 'collector_number', c.collector_number,
        'image', c.image, 'condition', l.condition, 'language', l.language, 'finish', l.finish,
        'signed', l.signed, 'altered', l.altered, 'first_edition', l.first_edition, 'graded_by', l.graded_by, 'grade', l.grade)
      from public.cards c where c.id = l.card_id;
    end loop;

    insert into public.conversations (order_id, subject, created_at, last_message_at) values (o.id, 'Order ' || o.code, p_at, p_at) returning id into conv;
    insert into public.conversation_members (conversation_id, user_id, last_read_at) values (conv, p_buyer, p_at), (conv, s.id, 'epoch');

    o := public._order_apply(o.id, null, 'placed', '{}'::jsonb, p_at);
    result := result || jsonb_build_object('order_id', o.id, 'code', o.code, 'seller', s.username, 'total_cents', o.total_cents);
  end loop;
  return result;
end $$;

-- Public RPCs ---------------------------------------------------------------

create or replace function public.checkout(p_items jsonb, p_ship_to jsonb, p_tracked jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  return public._checkout(auth.uid(), p_items, p_ship_to, p_tracked);
end $$;

create or replace function public.order_action(p_order uuid, p_event text, p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_event in ('placed', 'timeout_unshipped', 'timeout_auto_arrive', 'timeout_complete') then
    raise exception 'system event';
  end if;
  o := public._order_apply(p_order, auth.uid(), p_event, coalesce(p_payload, '{}'::jsonb));
  return to_jsonb(o);
end $$;

create or replace function public.order_detail(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o public.orders; role text;
begin
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'order not found'; end if;
  role := public.order_role(o, auth.uid());
  if role is null or role = 'system' then raise exception 'not a party to this order'; end if;
  return to_jsonb(o) || jsonb_build_object(
    'my_role', role,
    'buyer', (select jsonb_build_object('id', id, 'username', username, 'country', country) from public.profiles where id = o.buyer_id),
    'seller', (select jsonb_build_object('id', id, 'username', username, 'country', country, 'shop_name', shop_name) from public.profiles where id = o.seller_id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'card_id', card_id, 'quantity', quantity, 'unit_price_cents', unit_price_cents, 'snapshot', snapshot) order by id), '[]') from public.order_items where order_id = o.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('seq', seq, 'event', event, 'actor_role', actor_role, 'from', from_status, 'to', to_status, 'payload', payload, 'at', created_at) order by seq), '[]') from public.order_events where order_id = o.id),
    'actions', (select coalesce(jsonb_agg(event), '[]') from public.order_transitions where from_status = o.status and role = any (roles) and event not like 'timeout%' and event <> 'placed'),
    'conversation_id', (select id from public.conversations where order_id = o.id),
    'rating', (select to_jsonb(r) from public.ratings r where r.order_id = o.id)
  );
end $$;

create or replace function public.list_orders(p_side text default 'buyer')
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select o.id, o.code, o.status, o.total_cents, o.item_count, o.created_at, o.updated_at, o.tracked,
      case when p_side = 'seller' then b.username else s.username end as counterparty,
      (select snapshot->>'image' from public.order_items where order_id = o.id order by id limit 1) as image
    from public.orders o join public.profiles b on b.id = o.buyer_id join public.profiles s on s.id = o.seller_id
    where (p_side = 'seller' and o.seller_id = auth.uid()) or (p_side <> 'seller' and o.buyer_id = auth.uid())
    order by o.created_at desc limit 300
  ) x;
$$;

-- Automatic timeouts; invoked by pg_cron (Supabase) or the local worker's scheduler.
create or replace function public.run_order_timeouts(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; cfg jsonb := public.order_timeouts();
begin
  for r in select id from public.orders where status = 'paid' and updated_at < p_now - make_interval(days => (cfg->>'unshipped_days')::int) loop
    perform public._order_apply(r.id, null, 'timeout_unshipped', '{}'::jsonb, p_now); n := n + 1;
  end loop;
  for r in select id from public.orders where status = 'shipped' and shipped_at < p_now - make_interval(days => (cfg->>'auto_arrive_days')::int) loop
    perform public._order_apply(r.id, null, 'timeout_auto_arrive', '{}'::jsonb, p_now); n := n + 1;
  end loop;
  for r in select id from public.orders where status = 'arrived' and arrived_at < p_now - make_interval(days => (cfg->>'auto_complete_days')::int) loop
    perform public._order_apply(r.id, null, 'timeout_complete', '{}'::jsonb, p_now); n := n + 1;
  end loop;
  return n;
end $$;
