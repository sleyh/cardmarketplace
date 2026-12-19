set check_function_bodies = off;
-- Fixes after the first deploy:
--  * free shipping thresholds now also apply to tracked parcels (they never applied before, since
--    orders >= EUR 25 are always tracked)
--  * the demo seeder no longer runs a DELETE without WHERE (refused by Supabase's safeupdate)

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
    if s.free_shipping_from is not null and items_total >= s.free_shipping_from then
      q := q || jsonb_build_object('price_cents', 0, 'method', (q->>'method') || ' (free)');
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

-- Demo data generator. Everything it creates is clearly fake and flagged is_demo.
-- Called once by the `seed` edge function (Supabase) or by the local worker (PGlite)
-- after the demo auth users exist. Deterministic (setseed) so both modes look alike.
--
-- p_users:  [{id, username, display_name, country, role, seller_level, shop_name, kind}]  kind: shop|private|buyer|admin|simon
-- p_pool:   seed-pool.json (popular printings with Scryfall EUR reference prices)
-- p_hobbit: hobbit-vault.json (simon-demo's read-only imported collection)

set check_function_bodies = off;

create or replace function public._seed_demo(p_users jsonb, p_pool jsonb, p_hobbit jsonb, p_orders int default 450)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u jsonb; c jsonb; r record; l record; i int; k int;
  sellers uuid[]; buyers uuid[]; buyer uuid; seller uuid; shop uuid;
  simon uuid; buyer_demo uuid; admin_demo uuid;
  items jsonb; res jsonb; oid uuid; at timestamptz; age_days numeric; roll numeric;
  n_listings int; popular uuid[];
  conv uuid;
  conds public.card_condition[] := array['MT','NM','NM','NM','NM','NM','EX','EX','EX','GD','GD','LP','LP','PL','PO']::public.card_condition[];
  langs text[] := array['en','en','en','en','en','en','en','de','de','fr','it','es','ja'];
  comments text[] := array['', '', '', '', 'Sleeved straight from the pack', 'Ships in toploader', 'Minor edge wear', 'From a smoke-free home', 'Combined shipping available', 'Played once in a sleeve'];
  rating_comments text[] := array['Fast shipping, well packed. Thanks!', 'Exactly as described.', 'Great seller, would buy again.', 'Card arrived in perfect condition.', 'Super quick, thank you!', 'Packaging could be better, but card is fine.', 'Took a while but all good.', 'Top!', 'Schneller Versand, alles bestens.', 'Très bon vendeur.'];
begin
  if exists (select 1 from public.listings where source = 'seed') then
    return jsonb_build_object('skipped', true, 'reason', 'already seeded');
  end if;
  perform setseed(0.4242);

  -- 1. Profiles -------------------------------------------------------------
  for u in select * from jsonb_array_elements(p_users) loop
    update public.profiles set
      username = u->>'username', display_name = u->>'display_name', country = u->>'country',
      role = coalesce((u->>'role')::public.user_role, 'user'),
      seller_level = coalesce((u->>'seller_level')::public.seller_level, 'private'),
      shop_name = u->>'shop_name', is_demo = true,
      kyc = case when u->>'kind' in ('shop', 'simon', 'admin') then 'verified'::public.kyc_status else 'none'::public.kyc_status end,
      bio = case u->>'kind'
        when 'shop' then 'Demo shop – a fictional store generated for this demo. Not a real business.'
        when 'private' then 'Demo collector – fictional account for this demo.'
        when 'simon' then 'Simon''s Hobbit collection, imported read-only from hobbit-vault (demo).'
        else 'Demo account.' end,
      free_shipping_from = case when u->>'kind' = 'shop' then 5000 else null end,
      created_at = now() - make_interval(days => 120 + (random() * 600)::int)
    where id = (u->>'id')::uuid;
  end loop;
  select array_agg((x->>'id')::uuid) into sellers from jsonb_array_elements(p_users) x where x->>'kind' in ('shop', 'private');
  select array_agg((x->>'id')::uuid) into buyers from jsonb_array_elements(p_users) x where x->>'kind' in ('private', 'buyer', 'simon');
  select (x->>'id')::uuid into simon from jsonb_array_elements(p_users) x where x->>'kind' = 'simon';
  select (x->>'id')::uuid into buyer_demo from jsonb_array_elements(p_users) x where x->>'kind' = 'buyer';
  select (x->>'id')::uuid into admin_demo from jsonb_array_elements(p_users) x where x->>'kind' = 'admin';

  -- 2. Cards ------------------------------------------------------------------
  for c in select * from jsonb_array_elements(p_pool) loop
    perform public._upsert_card(c);
  end loop;

  -- 3. Listings -----------------------------------------------------------------
  create temporary table seed_pool on commit drop as
    select (x->>'id')::uuid as id, coalesce((x->>'eur')::int, 10) as eur, nullif(x->>'eur_foil', '')::int as eur_foil,
           (x->'finishes') ? 'foil' as has_foil, (x->'finishes') ? 'nonfoil' as has_nonfoil, row_number() over () as rn
    from jsonb_array_elements(p_pool) x;

  for u in select * from jsonb_array_elements(p_users) where value->>'kind' in ('shop', 'private') loop
    n_listings := case when u->>'kind' = 'shop' then 260 + (random() * 220)::int else 50 + (random() * 90)::int end;
    insert into public.listings (seller_id, card_id, condition, language, finish, quantity, price_cents, comment, source, created_at, updated_at, signed, altered)
    select (u->>'id')::uuid, p.id, x.cond, x.lang, x.fin,
      case when u->>'kind' = 'shop' then 1 + (random() * 7)::int else 1 + (random() * 2)::int end,
      greatest(2, round(
        (case when x.fin = 'foil' then coalesce(p.eur_foil, p.eur * 2) else p.eur end)
        * (case x.cond when 'MT' then 1.15 when 'NM' then 1.0 when 'EX' then 0.88 when 'GD' then 0.75 when 'LP' then 0.62 when 'PL' then 0.48 else 0.3 end)
        * (case when x.lang in ('de', 'fr', 'it', 'es') then 0.92 when x.lang = 'ja' then 1.1 else 1.0 end)
        * (0.86 + random() * 0.36)
      )::int),
      comments[1 + (random() * (array_length(comments, 1) - 1))::int],
      'seed', now() - make_interval(hours => (random() * 24 * 60)::int), now(),
      random() < 0.01, random() < 0.005
    from (select * from seed_pool order by random() limit n_listings) p
    cross join lateral (
      select conds[1 + (random() * (array_length(conds, 1) - 1))::int] as cond,
             langs[1 + (random() * (array_length(langs, 1) - 1))::int] as lang,
             (case when p.has_foil and (not p.has_nonfoil or random() < 0.22) then 'foil' else 'nonfoil' end)::public.card_finish as fin,
             p.id as pid
    ) x;
  end loop;

  -- 4. Simon's Hobbit collection (read-only import) ----------------------------
  if simon is not null and jsonb_array_length(coalesce(p_hobbit, '[]')) > 0 then
    for c in select * from jsonb_array_elements(p_hobbit) loop
      perform public._upsert_card(jsonb_build_object(
        'id', c->>'id', 'name', c->>'name', 'set_code', c->>'set_code',
        'set_name', coalesce((select set_name from public.cards where set_code = c->>'set_code' and set_name <> '' limit 1),
                             case c->>'set_code' when 'hob' then 'The Hobbit' else upper(c->>'set_code') end),
        'collector_number', c->>'collector_number', 'rarity', c->>'rarity', 'type_line', c->>'type_line',
        'image', c->>'image', 'finishes', jsonb_build_array(c->>'finish'), 'eur', c->>'eur'));
      insert into public.listings (seller_id, card_id, condition, language, finish, quantity, price_cents, comment, source)
      values (simon, (c->>'id')::uuid, 'NM', 'en', (c->>'finish')::public.card_finish, greatest(1, (c->>'qty')::int),
        greatest(5, round(coalesce((c->>'eur')::numeric, 20) * 1.05)::int),
        case when (c->>'surge')::boolean then 'Surge foil · from my Hobbit collection' else 'From my Hobbit collection' end,
        'hobbit-vault');
    end loop;
  end if;

  -- 5. Past orders, driven through the real state machine ------------------------
  select array_agg(id) into popular from (select id from seed_pool order by rn limit 120) x;
  for i in 1..p_orders loop
    age_days := power(random(), 1.4) * 88 + 0.05;
    at := now() - make_interval(secs => (age_days * 86400)::int);
    buyer := buyers[1 + (random() * (array_length(buyers, 1) - 1))::int];
    -- pick a seller with stock, favouring popular cards so price charts have data
    select l2.seller_id into seller from public.listings l2
      where l2.status = 'active' and l2.quantity > 0 and l2.seller_id <> buyer and l2.source = 'seed'
        and (random() < 0.4 or l2.card_id = any (popular))
      order by random() limit 1;
    if seller is null then continue; end if;
    k := 1 + (random() * random() * 4)::int;
    select jsonb_agg(jsonb_build_object('listing_id', id, 'quantity', 1)) into items from (
      select id from public.listings where seller_id = seller and status = 'active' and quantity > 0
      order by (card_id = any (popular)) desc, random() limit k) x;
    if items is null then continue; end if;
    -- fund the buyer (simulated top-up), then check out
    perform public._transfer('topup', public.system_account('external'), public.wallet_account(buyer), 20000, null, 'Simulated top-up (demo)', buyer, at - interval '1 minute');
    begin
      res := public._checkout(buyer, items, jsonb_build_object('name', 'Demo Buyer', 'street', 'Demostraße 1', 'zip', '10115', 'city', 'Demo City',
               'country', (select country from public.profiles where id = buyer)), '[]'::jsonb, at);
    exception when others then continue;
    end;
    oid := (res->0->>'order_id')::uuid;
    roll := random();
    if age_days > 1.5 or roll < 0.3 then
      if roll < 0.04 and age_days < 10 then
        perform public._order_apply(oid, seller, 'seller_cancel', '{"reason": "Card was damaged"}', at + interval '5 hours');
        continue;
      end if;
      perform public._order_apply(oid, seller, 'ship', jsonb_build_object('tracking_code', case when (select tracked from public.orders where id = oid) or random() < 0.4 then 'DEMO' || (100000 + (random() * 899999)::int) else '' end),
        at + make_interval(hours => 4 + (random() * 60)::int));
      if age_days > 6 then
        if roll > 0.985 then
          perform public._order_apply(oid, buyer, 'claim_not_arrived', '{}'::jsonb, at + interval '20 days');
          continue;
        end if;
        perform public._order_apply(oid, buyer, 'confirm_arrival', '{}'::jsonb, at + make_interval(hours => 72 + (random() * 96)::int));
        if random() < 0.8 then
          perform public._rate_order(buyer, oid, jsonb_build_object(
            'description', case when random() < 0.9 then 5 else 4 end, 'packaging', case when random() < 0.8 then 5 when random() < 0.9 then 4 else 3 end,
            'communication', case when random() < 0.85 then 5 else 4 end, 'speed', case when random() < 0.75 then 5 when random() < 0.9 then 4 else 3 end,
            'comment', rating_comments[1 + (random() * (array_length(rating_comments, 1) - 1))::int]),
            at + make_interval(hours => 170 + (random() * 48)::int));
        end if;
      end if;
    end if;
  end loop;

  -- 6. Demo accounts get some money and a lived-in feel ---------------------------
  if buyer_demo is not null then
    perform public._transfer('topup', public.system_account('external'), public.wallet_account(buyer_demo), 50000, null, 'Demo starting balance', buyer_demo);
    insert into public.wants_lists (user_id, name) values (buyer_demo, 'Commander staples') returning id into oid;
    insert into public.want_items (list_id, card_id, oracle_id, name, quantity, max_price_cents)
      select oid, null, c2.oracle_id, c2.name, 1, null from public.cards c2 where c2.id = any (popular[1:8]);
    insert into public.collection_items (user_id, card_id, quantity, finish, condition, purchase_cents, added_at)
      select buyer_demo, id, 1 + (random() * 2)::int, 'nonfoil', 'NM', (eur * (0.7 + random() * 0.5))::int, now() - interval '40 days'
      from seed_pool order by random() limit 40;
    insert into public.watchlist (user_id, card_id, name) select buyer_demo, c2.id, c2.name from public.cards c2 where c2.id = any (popular[9:14]);
  end if;
  if simon is not null then
    perform public._transfer('topup', public.system_account('external'), public.wallet_account(simon), 25000, null, 'Demo starting balance', simon);
  end if;
  if admin_demo is not null then
    insert into public.reports (reporter_id, target_type, target_id, reason)
      select buyer_demo, 'user', sellers[3]::text, 'Demo report: seller did not answer messages for a week.' where buyer_demo is not null;
    insert into public.reports (reporter_id, target_type, target_id, reason)
      select sellers[5], 'listing', (select id::text from public.listings where seller_id = sellers[7] limit 1), 'Demo report: photo looks like a proxy.';
  end if;

  -- 7. Direct message threads ------------------------------------------------------
  for i in 1..6 loop
    seller := sellers[1 + (i * 3) % array_length(sellers, 1)];
    buyer := case when i % 2 = 0 then buyer_demo else simon end;
    if buyer is null or seller is null then continue; end if;
    conv := public._ensure_dm(buyer, seller);
    perform public._post_message(conv, buyer, (array['Hi! Would you combine shipping if I buy three more cards?', 'Hallo, ist die Karte wirklich NM?', 'Do you have this one in German as well?'])[1 + i % 3], now() - make_interval(hours => 30 + i * 5));
    perform public._post_message(conv, seller, (array['Sure, add them to your cart and I will refund the difference.', 'Ja, direkt aus dem Booster in die Hülle.', 'Not at the moment, sorry – maybe next week!'])[1 + i % 3], now() - make_interval(hours => 28 + i * 5));
    if i % 2 = 1 then
      perform public._post_message(conv, buyer, 'Perfect, thanks!', now() - make_interval(hours => 27 + i * 5));
    end if;
  end loop;

  -- 8. Buylists of three shops ------------------------------------------------------
  for u in select * from jsonb_array_elements(p_users) where value->>'kind' = 'shop' limit 3 loop
    shop := (u->>'id')::uuid;
    perform public._transfer('topup', public.system_account('external'), public.wallet_account(shop), 200000, null, 'Shop buying budget (demo)', shop);
    insert into public.buylist_entries (shop_id, card_id, finish, min_condition, price_cents, max_quantity)
      select shop, id, 'nonfoil', 'EX', greatest(5, (eur * (0.5 + random() * 0.15))::int), 2 + (random() * 6)::int
      from seed_pool where eur >= 150 order by random() limit 40;
  end loop;

  -- seed-time notifications are noise; start every demo account with a clean inbox
  delete from public.notifications where true;
  for u in select * from jsonb_array_elements(p_users) where value->>'kind' in ('buyer', 'simon', 'admin') loop
    perform public._notify((u->>'id')::uuid, 'welcome', 'Welcome to Cardloft (demo)', 'Everything here is simulated – no real money moves.', '/help');
  end loop;

  perform public.refresh_price_guide();
  for u in select * from jsonb_array_elements(p_users) loop perform public._snapshot_collection((u->>'id')::uuid); end loop;

  return jsonb_build_object(
    'listings', (select count(*) from public.listings),
    'orders', (select count(*) from public.orders),
    'ratings', (select count(*) from public.ratings),
    'cards', (select count(*) from public.cards));
end $$;

revoke execute on function public._seed_demo(jsonb, jsonb, jsonb, int) from public;
do $$ begin
  execute 'revoke execute on function public._seed_demo(jsonb, jsonb, jsonb, int) from anon, authenticated';
  execute 'grant execute on function public._seed_demo(jsonb, jsonb, jsonb, int) to service_role';
exception when others then null; end $$;
