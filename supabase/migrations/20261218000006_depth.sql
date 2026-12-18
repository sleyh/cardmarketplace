-- Marketplace depth: wants lists, watchlist, follows, offers, price alerts,
-- collection & portfolio, store buylists.

set check_function_bodies = off;

create table public.wants_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  alerts boolean not null default true,
  created_at timestamptz not null default now()
);
create index wants_lists_user_idx on public.wants_lists (user_id);

create table public.want_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.wants_lists (id) on delete cascade,
  card_id uuid,            -- exact printing, or
  oracle_id uuid,          -- any printing of the card
  name text not null,
  quantity int not null default 1 check (quantity between 1 and 999),
  min_condition public.card_condition not null default 'EX',
  finish public.card_finish,
  language text,
  max_price_cents int,
  created_at timestamptz not null default now(),
  check (card_id is not null or oracle_id is not null)
);
create index want_items_list_idx on public.want_items (list_id);
create index want_items_card_idx on public.want_items (card_id);
create index want_items_oracle_idx on public.want_items (oracle_id);

create table public.watchlist (
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_id uuid not null,
  name text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, card_id)
);

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, seller_id),
  check (follower_id <> seller_id)
);

create table public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_id uuid not null,
  name text not null default '',
  finish public.card_finish not null default 'nonfoil',
  target_cents int not null check (target_cents > 0),
  triggered_at timestamptz,
  created_at timestamptz not null default now()
);
create index price_alerts_user_idx on public.price_alerts (user_id);

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  buyer_id uuid not null references public.profiles (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  quantity int not null default 1 check (quantity > 0),
  price_cents int not null check (price_cents > 0),
  counter_cents int,
  status text not null default 'open' check (status in ('open', 'countered', 'accepted', 'declined', 'withdrawn', 'used', 'expired')),
  message text not null default '' check (length(message) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 days'
);
create index offers_buyer_idx on public.offers (buyer_id, status);
create index offers_seller_idx on public.offers (seller_id, status);

create table public.collection_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_id uuid not null references public.cards (id),
  quantity int not null default 1 check (quantity > 0),
  finish public.card_finish not null default 'nonfoil',
  condition public.card_condition not null default 'NM',
  language text not null default 'en',
  purchase_cents int,
  added_at timestamptz not null default now()
);
create index collection_items_user_idx on public.collection_items (user_id);

create table public.collection_value_history (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  value_cents bigint not null,
  cards int not null,
  primary key (user_id, day)
);

create table public.buylist_entries (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.profiles (id) on delete cascade,
  card_id uuid not null references public.cards (id),
  finish public.card_finish not null default 'nonfoil',
  min_condition public.card_condition not null default 'EX',
  price_cents int not null check (price_cents > 0),
  max_quantity int not null default 4 check (max_quantity > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index buylist_entries_card_idx on public.buylist_entries (card_id) where active;

create table public.buylist_submissions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.buylist_entries (id) on delete cascade,
  shop_id uuid not null references public.profiles (id),
  seller_id uuid not null references public.profiles (id),
  quantity int not null check (quantity > 0),
  price_cents int not null,
  status text not null default 'submitted' check (status in ('submitted', 'paid', 'rejected', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- condition ordering helper: MT best (0) .. PO worst (6)
create or replace function public.condition_rank(c public.card_condition)
returns int language sql immutable as $$
  select array_position(array['MT','NM','EX','GD','LP','PL','PO']::public.card_condition[], c) - 1;
$$;

-- RPCs ---------------------------------------------------------------------

-- Unit price for a cart line: the listing price, or an accepted offer of this buyer.
create or replace function public._unit_price(l public.listings, p_buyer uuid, p_offer uuid, p_qty int)
returns int language plpgsql stable security definer set search_path = public as $$
declare o public.offers;
begin
  if p_offer is null then return l.price_cents; end if;
  select * into o from public.offers where id = p_offer and buyer_id = p_buyer and listing_id = l.id and status = 'accepted';
  if not found then raise exception 'offer is not valid for this purchase'; end if;
  if o.quantity <> p_qty then raise exception 'offer quantity must be bought as agreed'; end if;
  return o.price_cents;
end $$;


create or replace function public.toggle_watch(p_card uuid, p_name text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists (select 1 from public.watchlist where user_id = auth.uid() and card_id = p_card) then
    delete from public.watchlist where user_id = auth.uid() and card_id = p_card; return false;
  end if;
  insert into public.watchlist (user_id, card_id, name) values (auth.uid(), p_card, left(coalesce(p_name, ''), 200)); return true;
end $$;

create or replace function public.toggle_follow(p_seller uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists (select 1 from public.follows where follower_id = auth.uid() and seller_id = p_seller) then
    delete from public.follows where follower_id = auth.uid() and seller_id = p_seller; return false;
  end if;
  insert into public.follows (follower_id, seller_id) values (auth.uid(), p_seller); return true;
end $$;

create or replace function public.my_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'watchlist', coalesce((select jsonb_agg(jsonb_build_object('card_id', w.card_id, 'name', w.name, 'created_at', w.created_at,
        'low', (select min(price_cents) from public.listings l where l.card_id = w.card_id and l.status = 'active'))
        order by w.created_at desc) from public.watchlist w where w.user_id = auth.uid()), '[]'::jsonb),
    'follows', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'country', p.country, 'shop_name', p.shop_name))
        from public.follows f join public.profiles p on p.id = f.seller_id where f.follower_id = auth.uid()), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from public.price_alerts a where a.user_id = auth.uid()), '[]'::jsonb),
    'wants', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'alerts', w.alerts,
        'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at) from public.want_items i where i.list_id = w.id), '[]'::jsonb))
        order by w.created_at) from public.wants_lists w where w.user_id = auth.uid()), '[]'::jsonb),
    'feed', coalesce((select jsonb_agg(x) from (
        select l.id, l.price_cents, l.condition, l.finish, l.created_at, c.id as card_id, c.name, c.image, c.set_code, p.username
        from public.follows f join public.listings l on l.seller_id = f.seller_id and l.status = 'active'
        join public.cards c on c.id = l.card_id join public.profiles p on p.id = l.seller_id
        where f.follower_id = auth.uid() order by l.created_at desc limit 24) x), '[]'::jsonb)
  );
$$;

create or replace function public.save_want_list(p_id uuid, p_name text, p_items jsonb, p_alerts boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare lid uuid := p_id; it jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if lid is null then
    insert into public.wants_lists (user_id, name, alerts) values (auth.uid(), p_name, p_alerts) returning id into lid;
  else
    update public.wants_lists set name = p_name, alerts = p_alerts where id = lid and user_id = auth.uid();
    if not found then raise exception 'list not found'; end if;
    delete from public.want_items where list_id = lid;
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    insert into public.want_items (list_id, card_id, oracle_id, name, quantity, min_condition, finish, language, max_price_cents)
    values (lid, nullif(it->>'card_id', '')::uuid, nullif(it->>'oracle_id', '')::uuid, left(it->>'name', 200),
      coalesce((it->>'quantity')::int, 1), coalesce((it->>'min_condition')::public.card_condition, 'EX'),
      nullif(it->>'finish', '')::public.card_finish, nullif(it->>'language', ''), nullif(it->>'max_price_cents', '')::int);
  end loop;
  return lid;
end $$;

create or replace function public.delete_want_list(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.wants_lists where id = p_id and user_id = auth.uid();
$$;

-- Offers for the shopping wizard: all active offers for a set of cards (by printing or oracle).
create or replace function public.offers_for_cards(p_card_ids uuid[], p_oracle_ids uuid[], p_country text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select l.id as listing_id, l.card_id, c.oracle_id, c.name, c.set_code, c.image, l.condition, l.language, l.finish,
      l.quantity, l.price_cents, p.id as seller_id, p.username, p.country, p.free_shipping_from
    from public.listings l join public.cards c on c.id = l.card_id join public.profiles p on p.id = l.seller_id
    where l.status = 'active' and l.quantity > 0 and not p.vacation and p.banned_at is null
      and (p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'))
      and (l.card_id = any (p_card_ids) or c.oracle_id = any (p_oracle_ids))
      and (p_country is null or p_country = any (p.ships_to) or p.country = p_country)
      and not l.signed and not l.altered and l.graded_by is null
    order by l.price_cents limit 5000) x;
$$;

create or replace function public.make_offer(p_listing uuid, p_quantity int, p_price_cents int, p_message text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare l public.listings; oid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into l from public.listings where id = p_listing and status = 'active';
  if not found then raise exception 'listing not available'; end if;
  if l.seller_id = auth.uid() then raise exception 'cannot make an offer on your own listing'; end if;
  if p_quantity > l.quantity then raise exception 'not enough quantity'; end if;
  if p_price_cents >= l.price_cents then raise exception 'offer must be below the asking price'; end if;
  if p_price_cents < l.price_cents * 0.3 then raise exception 'offers below 30%% of the asking price are not allowed'; end if;
  insert into public.offers (listing_id, buyer_id, seller_id, quantity, price_cents, message)
    values (l.id, auth.uid(), l.seller_id, p_quantity, p_price_cents, left(coalesce(p_message, ''), 300)) returning id into oid;
  perform public._notify(l.seller_id, 'offer', 'New offer received', 'Someone offered ' || to_char(p_price_cents / 100.0, 'FM999990.00') || ' EUR', '/offers');
  return oid;
end $$;

create or replace function public.respond_offer(p_offer uuid, p_action text, p_counter_cents int default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.offers; uid uuid := auth.uid();
begin
  select * into o from public.offers where id = p_offer for update;
  if not found then raise exception 'offer not found'; end if;
  if o.expires_at < now() and o.status in ('open', 'countered') then
    update public.offers set status = 'expired' where id = o.id; raise exception 'offer expired';
  end if;
  if p_action = 'accept' and ((uid = o.seller_id and o.status = 'open') or (uid = o.buyer_id and o.status = 'countered')) then
    update public.offers set status = 'accepted', price_cents = coalesce(case when o.status = 'countered' then o.counter_cents end, price_cents), updated_at = now() where id = o.id;
    perform public._notify(case when uid = o.seller_id then o.buyer_id else o.seller_id end, 'offer', 'Offer accepted', 'Add it to your cart from the offers page.', '/offers');
  elsif p_action = 'decline' and ((uid = o.seller_id and o.status = 'open') or (uid = o.buyer_id and o.status = 'countered')) then
    update public.offers set status = 'declined', updated_at = now() where id = o.id;
    perform public._notify(case when uid = o.seller_id then o.buyer_id else o.seller_id end, 'offer', 'Offer declined', '', '/offers');
  elsif p_action = 'counter' and uid = o.seller_id and o.status = 'open' then
    if p_counter_cents is null or p_counter_cents <= o.price_cents then raise exception 'counteroffer must be above the offer'; end if;
    update public.offers set status = 'countered', counter_cents = p_counter_cents, updated_at = now(), expires_at = now() + interval '3 days' where id = o.id;
    perform public._notify(o.buyer_id, 'offer', 'Counteroffer received', to_char(p_counter_cents / 100.0, 'FM999990.00') || ' EUR', '/offers');
  elsif p_action = 'withdraw' and uid = o.buyer_id and o.status in ('open', 'countered') then
    update public.offers set status = 'withdrawn', updated_at = now() where id = o.id;
  else
    raise exception 'action not allowed';
  end if;
end $$;

create or replace function public.my_offers()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.updated_at desc), '[]'::jsonb) from (
    select o.*, case when o.buyer_id = auth.uid() then 'buyer' else 'seller' end as my_role,
      c.name, c.image, c.set_code, c.id as card_id, l.price_cents as asking_cents, l.condition, l.finish,
      (select username from public.profiles where id = case when o.buyer_id = auth.uid() then o.seller_id else o.buyer_id end) as counterparty
    from public.offers o join public.listings l on l.id = o.listing_id join public.cards c on c.id = l.card_id
    where o.buyer_id = auth.uid() or o.seller_id = auth.uid()) x;
$$;

create or replace function public.set_price_alert(p_card uuid, p_name text, p_finish public.card_finish, p_target_cents int)
returns uuid language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.price_alerts (user_id, card_id, name, finish, target_cents) values (auth.uid(), p_card, left(p_name, 200), p_finish, p_target_cents) returning id into a;
  return a;
end $$;

create or replace function public.delete_price_alert(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.price_alerts where id = p_id and user_id = auth.uid();
$$;

-- Collection
create or replace function public.collection_add(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare it jsonb; n int := 0;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    perform public._upsert_card(it->'card');
    insert into public.collection_items (user_id, card_id, quantity, finish, condition, language, purchase_cents)
    values (auth.uid(), (it->'card'->>'id')::uuid, coalesce((it->>'quantity')::int, 1), coalesce((it->>'finish')::public.card_finish, 'nonfoil'),
      coalesce((it->>'condition')::public.card_condition, 'NM'), coalesce(it->>'language', 'en'), nullif(it->>'purchase_cents', '')::int);
    n := n + 1;
  end loop;
  perform public._snapshot_collection(auth.uid());
  return jsonb_build_object('added', n);
end $$;

create or replace function public.collection_remove(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.collection_items where id = p_id and user_id = auth.uid();
$$;

create or replace function public._collection_value(p_user uuid)
returns table (value_cents bigint, cards int) language sql stable security definer set search_path = public as $$
  select coalesce(sum(ci.quantity * coalesce(
      case when ci.finish = 'nonfoil' then g.trend_cents else g.trend_foil_cents end,
      case when ci.finish = 'nonfoil' then c.ref_eur else coalesce(c.ref_eur_foil, c.ref_eur) end, 0)), 0)::bigint,
    coalesce(sum(ci.quantity), 0)::int
  from public.collection_items ci join public.cards c on c.id = ci.card_id
  left join public.price_guide g on g.card_id = ci.card_id
  where ci.user_id = p_user;
$$;

create or replace function public._snapshot_collection(p_user uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.collection_value_history (user_id, day, value_cents, cards)
  select p_user, current_date, v.value_cents, v.cards from public._collection_value(p_user) v
  on conflict (user_id, day) do update set value_cents = excluded.value_cents, cards = excluded.cards;
$$;

create or replace function public.collection_summary()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'value', (select to_jsonb(v) from public._collection_value(auth.uid()) v),
    'history', coalesce((select jsonb_agg(h order by h.day) from public.collection_value_history h where h.user_id = auth.uid()), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(x order by x.name) from (
      select ci.*, c.name, c.set_code, c.set_name, c.image, c.rarity, c.collector_number,
        coalesce(case when ci.finish = 'nonfoil' then g.trend_cents else g.trend_foil_cents end,
                 case when ci.finish = 'nonfoil' then c.ref_eur else coalesce(c.ref_eur_foil, c.ref_eur) end) as unit_value_cents
      from public.collection_items ci join public.cards c on c.id = ci.card_id left join public.price_guide g on g.card_id = ci.card_id
      where ci.user_id = auth.uid()) x), '[]'::jsonb)
  );
$$;

-- Buylists
create or replace function public.buylist_for_card(p_card uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.price_cents desc), '[]'::jsonb) from (
    select b.id, b.finish, b.min_condition, b.price_cents, b.max_quantity, p.username as shop, p.shop_name, p.country
    from public.buylist_entries b join public.profiles p on p.id = b.shop_id
    where b.card_id = p_card and b.active and not p.vacation) x;
$$;

create or replace function public.buylist_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select b.id, b.card_id, c.name, c.image, c.set_code, b.finish, b.min_condition, b.price_cents, b.max_quantity, p.username as shop, p.shop_name
    from public.buylist_entries b join public.cards c on c.id = b.card_id join public.profiles p on p.id = b.shop_id
    where b.active order by b.price_cents desc limit 120) x;
$$;

create or replace function public.sell_to_buylist(p_entry uuid, p_quantity int)
returns uuid language plpgsql security definer set search_path = public as $$
declare b public.buylist_entries; sid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into b from public.buylist_entries where id = p_entry and active;
  if not found then raise exception 'buylist entry not available'; end if;
  if b.shop_id = auth.uid() then raise exception 'cannot sell to yourself'; end if;
  if p_quantity < 1 or p_quantity > b.max_quantity then raise exception 'quantity not accepted'; end if;
  insert into public.buylist_submissions (entry_id, shop_id, seller_id, quantity, price_cents)
    values (b.id, b.shop_id, auth.uid(), p_quantity, b.price_cents) returning id into sid;
  perform public._notify(b.shop_id, 'buylist', 'New buylist submission', p_quantity || ' card(s)', '/seller');
  return sid;
end $$;

-- shop pays when cards have been received (simulated): shop wallet -> seller wallet
create or replace function public.buylist_settle(p_submission uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s public.buylist_submissions;
begin
  select * into s from public.buylist_submissions where id = p_submission and status = 'submitted' for update;
  if not found or s.shop_id <> auth.uid() then raise exception 'submission not found'; end if;
  if p_accept then
    perform public._transfer('adjustment', public.wallet_account(s.shop_id), public.wallet_account(s.seller_id), s.quantity * s.price_cents, null, 'Buylist purchase (demo)', auth.uid());
    update public.buylist_submissions set status = 'paid', updated_at = now() where id = s.id;
  else
    update public.buylist_submissions set status = 'rejected', updated_at = now() where id = s.id;
  end if;
  perform public._notify(s.seller_id, 'buylist', case when p_accept then 'Buylist sale paid' else 'Buylist submission rejected' end, '', '/wallet');
end $$;

create or replace function public.my_buylist_submissions()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select s.*, c.name, c.image, (select username from public.profiles where id = s.seller_id) as seller,
      (select username from public.profiles where id = s.shop_id) as shop
    from public.buylist_submissions s join public.buylist_entries b on b.id = s.entry_id join public.cards c on c.id = b.card_id
    where s.shop_id = auth.uid() or s.seller_id = auth.uid()) x;
$$;

-- Seller statistics for the seller dashboard
create or replace function public.seller_dashboard()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'stats', (select to_jsonb(s) from public.seller_stats s where s.seller_id = auth.uid()),
    'revenue_by_day', coalesce((select jsonb_agg(d order by d.day) from (
       select (created_at at time zone 'utc')::date as day, sum(items_cents)::int as revenue, count(*)::int as orders
       from public.orders where seller_id = auth.uid() and status not in ('cancelled', 'refunded') and created_at > now() - interval '60 days'
       group by 1) d), '[]'::jsonb),
    'to_ship', (select count(*) from public.orders where seller_id = auth.uid() and status = 'paid')::int,
    'open_offers', (select count(*) from public.offers where seller_id = auth.uid() and status = 'open')::int,
    'stock_value', (select coalesce(sum(price_cents * quantity), 0) from public.listings where seller_id = auth.uid() and status = 'active'),
    'top_cards', coalesce((select jsonb_agg(t) from (
       select oi.snapshot->>'name' as name, sum(oi.quantity)::int as sold, sum(oi.quantity * oi.unit_price_cents)::int as revenue
       from public.order_items oi join public.orders o on o.id = oi.order_id
       where o.seller_id = auth.uid() and o.status not in ('cancelled', 'refunded')
       group by 1 order by 3 desc limit 10) t), '[]'::jsonb),
    'level', (select jsonb_build_object('level', seller_level, 'rules', public.level_rules(seller_level), 'vacation', vacation) from public.profiles where id = auth.uid())
  );
$$;
create or replace function public.seller_profile(p_username text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'bio', p.bio,
       'avatar_url', p.avatar_url, 'country', p.country, 'seller_level', p.seller_level, 'vacation', p.vacation,
       'vacation_note', p.vacation_note, 'is_demo', p.is_demo, 'shop_name', p.shop_name, 'created_at', p.created_at,
       'kyc', p.kyc, 'free_shipping_from', p.free_shipping_from),
    'stats', (select to_jsonb(s) from public.seller_stats s where s.seller_id = p.id),
    'ratings', coalesce((select jsonb_agg(r order by r.created_at desc) from (
        select r.description, r.packaging, r.communication, r.speed, r.comment, r.created_at, b.username as rater
        from public.ratings r join public.profiles b on b.id = r.rater_id where r.seller_id = p.id order by r.created_at desc limit 30) r), '[]'::jsonb),
    'listings', coalesce((select jsonb_agg(x) from (
        select l.id, l.condition, l.language, l.finish, l.quantity, l.price_cents, l.signed, l.altered, l.first_edition,
          c.id as card_id, c.name, c.set_code, c.set_name, c.image, c.rarity, c.collector_number
        from public.listings l join public.cards c on c.id = l.card_id
        where l.seller_id = p.id and l.status = 'active' order by c.name limit 2000) x), '[]'::jsonb),
    'following', exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.seller_id = p.id)
  ) from public.profiles p where p.username = lower(p_username) and p.deleted_at is null;
$$;
