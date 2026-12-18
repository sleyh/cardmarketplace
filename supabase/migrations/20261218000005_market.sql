-- Listings RPCs, ratings & reputation, price guide.

set check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- Listing limits (seller level) enforced for every write path
-- ---------------------------------------------------------------------------
create or replace function public.listings_enforce_limits()
returns trigger language plpgsql security definer set search_path = public as $$
declare rules jsonb; lvl public.seller_level; cnt int; banned timestamptz;
begin
  select seller_level, banned_at into lvl, banned from public.profiles where id = new.seller_id;
  if banned is not null then raise exception 'account suspended'; end if;
  rules := public.level_rules(lvl);
  if new.price_cents > (rules->>'max_price_cents')::int then
    raise exception 'price exceeds the limit for % sellers', lvl;
  end if;
  if tg_op = 'INSERT' then
    select count(*) into cnt from public.listings where seller_id = new.seller_id and status in ('active', 'paused');
    if cnt >= (rules->>'max_listings')::int then
      raise exception 'listing limit reached for % sellers (%)', lvl, rules->>'max_listings';
    end if;
  end if;
  if new.quantity = 0 and new.status = 'active' then new.status := 'sold_out'; end if;
  if new.quantity > 0 and new.status = 'sold_out' then new.status := 'active'; end if;
  return new;
end $$;
create trigger listings_limits before insert or update of price_cents, quantity, status on public.listings
  for each row execute function public.listings_enforce_limits();

-- Card reference rows may be created by any signed-in user (they come from the public catalogue).
create or replace function public._upsert_card(c jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := (c->>'id')::uuid;
begin
  if cid is null or coalesce(c->>'name', '') = '' or coalesce(c->>'set_code', '') = '' then
    raise exception 'invalid card reference';
  end if;
  insert into public.cards (id, game, kind, oracle_id, name, set_code, set_name, collector_number, rarity, lang, type_line, image, finishes, ref_eur, ref_eur_foil)
  values (cid, coalesce(c->>'game', 'mtg'), coalesce((c->>'kind')::public.product_kind, 'single'), nullif(c->>'oracle_id', '')::uuid,
    left(c->>'name', 200), lower(left(c->>'set_code', 10)), left(coalesce(c->>'set_name', ''), 120), left(coalesce(c->>'collector_number', ''), 20),
    coalesce(c->>'rarity', 'common'), coalesce(c->>'lang', 'en'), left(coalesce(c->>'type_line', ''), 200),
    case when c->>'image' like 'https://cards.scryfall.io/%' then c->>'image' else null end,
    coalesce((select array_agg(x::public.card_finish) from jsonb_array_elements_text(c->'finishes') x
              where x in ('nonfoil', 'foil', 'etched')), array['nonfoil']::public.card_finish[]),
    nullif(c->>'eur', '')::int, nullif(c->>'eur_foil', '')::int)
  on conflict (id) do update set
    image = coalesce(public.cards.image, excluded.image),
    ref_eur = coalesce(excluded.ref_eur, public.cards.ref_eur),
    ref_eur_foil = coalesce(excluded.ref_eur_foil, public.cards.ref_eur_foil);
  return cid;
end $$;

create or replace function public._create_listing(p_seller uuid, p_card jsonb, p_l jsonb, p_source text default 'manual', p_at timestamptz default now())
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid; lid uuid;
begin
  cid := public._upsert_card(p_card);
  insert into public.listings (seller_id, card_id, condition, language, finish, signed, altered, first_edition, graded_by, grade,
    quantity, price_cents, comment, photos, source, created_at, updated_at)
  values (p_seller, cid,
    coalesce((p_l->>'condition')::public.card_condition, 'NM'),
    coalesce(p_l->>'language', 'en'),
    coalesce((p_l->>'finish')::public.card_finish, 'nonfoil'),
    coalesce((p_l->>'signed')::boolean, false), coalesce((p_l->>'altered')::boolean, false), coalesce((p_l->>'first_edition')::boolean, false),
    nullif(p_l->>'graded_by', ''), nullif(p_l->>'grade', '')::numeric,
    coalesce((p_l->>'quantity')::int, 1), (p_l->>'price_cents')::int,
    left(coalesce(p_l->>'comment', ''), 300),
    coalesce((select array_agg(x) from jsonb_array_elements_text(p_l->'photos') x), '{}'),
    p_source, p_at, p_at)
  returning id into lid;
  return lid;
end $$;

create or replace function public.create_listing(p_card jsonb, p_listing jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare lid uuid; r record;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  lid := public._create_listing(auth.uid(), p_card, p_listing);
  -- wants-list alerts and followers
  for r in select distinct w.user_id from public.want_items wi join public.wants_lists w on w.id = wi.list_id
           where (wi.card_id = (p_card->>'id')::uuid or (wi.oracle_id is not null and wi.oracle_id = nullif(p_card->>'oracle_id', '')::uuid))
             and (wi.max_price_cents is null or wi.max_price_cents >= (p_listing->>'price_cents')::int)
             and w.user_id <> auth.uid() and w.alerts loop
    perform public._notify(r.user_id, 'want', 'Wanted card listed: ' || (p_card->>'name'), 'A card on your wants list is now available.', '/card/' || (p_card->>'id'));
  end loop;
  return lid;
end $$;

-- rows: [{card: {...}, listing: {...}}]; returns counts, all-or-nothing per call
create or replace function public.bulk_import_listings(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'max 2000 rows per batch'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    perform public._create_listing(auth.uid(), r->'card', r->'listing', 'csv');
    n := n + 1;
  end loop;
  return jsonb_build_object('imported', n);
end $$;

-- Mass price update: set price to (trend or current) * (1 + pct/100), with a floor.
create or replace function public.mass_price_update(p_basis text, p_pct numeric, p_listing_ids uuid[] default null, p_min_cents int default 2)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_pct < -90 or p_pct > 500 then raise exception 'percentage out of range'; end if;
  update public.listings l set price_cents = greatest(p_min_cents, round(
      (case when p_basis = 'trend' then coalesce((select case when l.finish = 'nonfoil' then g.trend_cents else g.trend_foil_cents end
                                                  from public.price_guide g where g.card_id = l.card_id), l.price_cents)
            else l.price_cents end) * (1 + p_pct / 100.0))::int)
  where l.seller_id = auth.uid() and l.status in ('active', 'paused')
    and (p_listing_ids is null or l.id = any (p_listing_ids));
  get diagnostics n = row_count;
  return jsonb_build_object('updated', n);
end $$;

create or replace function public.my_listings()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select l.*, c.name, c.set_code, c.set_name, c.collector_number, c.image, c.rarity,
      g.low_cents, g.trend_cents, g.trend_foil_cents
    from public.listings l join public.cards c on c.id = l.card_id
    left join public.price_guide g on g.card_id = l.card_id
    where l.seller_id = auth.uid() and l.status <> 'removed'
    order by l.created_at desc limit 5000
  ) x;
$$;

-- ---------------------------------------------------------------------------
-- Ratings & reputation
-- ---------------------------------------------------------------------------
create table public.ratings (
  order_id uuid primary key references public.orders (id) on delete cascade,
  rater_id uuid not null references public.profiles (id),
  seller_id uuid not null references public.profiles (id),
  description smallint not null check (description between 1 and 5),
  packaging smallint not null check (packaging between 1 and 5),
  communication smallint not null check (communication between 1 and 5),
  speed smallint not null check (speed between 1 and 5),
  comment text not null default '' check (length(comment) <= 500),
  created_at timestamptz not null default now()
);
create index ratings_seller_idx on public.ratings (seller_id, created_at desc);

create or replace function public._rate_order(p_actor uuid, p_order uuid, p jsonb, p_at timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order;
  if o.buyer_id is distinct from p_actor then raise exception 'only the buyer can rate this order'; end if;
  if o.status not in ('arrived', 'completed') then raise exception 'you can rate once the order has arrived'; end if;
  insert into public.ratings (order_id, rater_id, seller_id, description, packaging, communication, speed, comment, created_at)
  values (o.id, p_actor, o.seller_id, (p->>'description')::smallint, (p->>'packaging')::smallint,
          (p->>'communication')::smallint, (p->>'speed')::smallint, left(coalesce(p->>'comment', ''), 500), p_at);
  if o.status = 'arrived' then perform public._order_apply(o.id, p_actor, 'complete', '{}'::jsonb, p_at); end if;
  perform public._notify(o.seller_id, 'rating', 'New rating for order ' || o.code, coalesce(p->>'comment', ''), '/orders/' || o.id);
end $$;

create or replace function public.rate_order(p_order uuid, p_rating jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._rate_order(auth.uid(), p_order, p_rating);
end $$;

create or replace view public.seller_stats with (security_invoker = false) as
select p.id as seller_id,
  (select count(*) from public.orders o where o.seller_id = p.id and o.status in ('arrived', 'completed'))::int as sales,
  (select count(*) from public.ratings r where r.seller_id = p.id)::int as ratings,
  (select round(avg((r.description + r.packaging + r.communication + r.speed) / 4.0), 2) from public.ratings r where r.seller_id = p.id) as score,
  (select round(100.0 * count(*) filter (where (r.description + r.packaging + r.communication + r.speed) >= 15) / nullif(count(*), 0), 1)
     from public.ratings r where r.seller_id = p.id) as positive_pct,
  (select round(avg(extract(epoch from (o.shipped_at - o.created_at)) / 86400.0)::numeric, 1) from public.orders o where o.seller_id = p.id and o.shipped_at is not null) as avg_ship_days,
  (select count(*) from public.listings l where l.seller_id = p.id and l.status = 'active')::int as active_listings
from public.profiles p;

-- ---------------------------------------------------------------------------
-- Price guide (materialised, refreshed by cron)
-- ---------------------------------------------------------------------------
create materialized view public.price_guide as
with active as (
  select card_id, finish, price_cents from public.listings
  where status = 'active' and quantity > 0 and condition in ('MT', 'NM', 'EX') and not signed and not altered and graded_by is null
), sales as (
  select oi.card_id, (oi.snapshot->>'finish') as finish, oi.unit_price_cents as price, o.created_at
  from public.order_items oi join public.orders o on o.id = oi.order_id
  where o.status not in ('cancelled', 'refunded') and o.created_at > now() - interval '30 days'
), ids as (
  select card_id from active union select card_id from sales
)
select ids.card_id,
  (select min(price_cents) from active a where a.card_id = ids.card_id and a.finish = 'nonfoil') as low_cents,
  (select min(price_cents) from active a where a.card_id = ids.card_id and a.finish <> 'nonfoil') as low_foil_cents,
  (select count(*) from active a where a.card_id = ids.card_id)::int as available,
  (select round(avg(price)) from sales s where s.card_id = ids.card_id and s.finish = 'nonfoil' and s.created_at > now() - interval '1 day')::int as avg1_cents,
  (select round(avg(price)) from sales s where s.card_id = ids.card_id and s.finish = 'nonfoil' and s.created_at > now() - interval '7 days')::int as avg7_cents,
  (select round(avg(price)) from sales s where s.card_id = ids.card_id and s.finish = 'nonfoil')::int as avg30_cents,
  -- trend: 7-day sales average if there is enough data, else the median of the five cheapest offers
  coalesce(
    (select case when count(*) >= 3 then round(avg(price))::int end from sales s where s.card_id = ids.card_id and s.finish = 'nonfoil' and s.created_at > now() - interval '7 days'),
    (select round(percentile_cont(0.5) within group (order by price_cents))::int from (
      select price_cents from active a where a.card_id = ids.card_id and a.finish = 'nonfoil' order by price_cents limit 5) x)
  ) as trend_cents,
  coalesce(
    (select case when count(*) >= 3 then round(avg(price))::int end from sales s where s.card_id = ids.card_id and s.finish <> 'nonfoil' and s.created_at > now() - interval '7 days'),
    (select round(percentile_cont(0.5) within group (order by price_cents))::int from (
      select price_cents from active a where a.card_id = ids.card_id and a.finish <> 'nonfoil' order by price_cents limit 5) x)
  ) as trend_foil_cents,
  (select count(*) from sales s where s.card_id = ids.card_id)::int as sales30,
  now() as refreshed_at
from ids;
create unique index price_guide_card_idx on public.price_guide (card_id);

create table public.price_history (
  card_id uuid not null references public.cards (id) on delete cascade,
  day date not null,
  low_cents int,
  trend_cents int,
  avg_cents int,
  sales int not null default 0,
  primary key (card_id, day)
);

create or replace function public.refresh_price_guide()
returns void language plpgsql security definer set search_path = public as $$
begin
  refresh materialized view public.price_guide;
  insert into public.price_history (card_id, day, low_cents, trend_cents, avg_cents, sales)
  select card_id, current_date, low_cents, trend_cents, avg1_cents, sales30 from public.price_guide
  on conflict (card_id, day) do update set low_cents = excluded.low_cents, trend_cents = excluded.trend_cents,
    avg_cents = excluded.avg_cents, sales = excluded.sales;
end $$;

-- Product market data: offers, guide, chart, other printings with offers
create or replace function public.product_market(p_card uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'card', (select to_jsonb(c) - 'search' from public.cards c where c.id = p_card),
    'guide', (select to_jsonb(g) from public.price_guide g where g.card_id = p_card),
    'offers', coalesce((select jsonb_agg(x order by x.price_cents, x.created_at) from (
        select l.id, l.condition, l.language, l.finish, l.signed, l.altered, l.first_edition, l.graded_by, l.grade,
          l.quantity, l.price_cents, l.comment, l.photos, l.created_at,
          jsonb_build_object('id', p.id, 'username', p.username, 'country', p.country, 'seller_level', p.seller_level,
            'is_demo', p.is_demo, 'shop_name', p.shop_name, 'sales', st.sales, 'score', st.score, 'avg_ship_days', st.avg_ship_days) as seller
        from public.listings l join public.profiles p on p.id = l.seller_id join public.seller_stats st on st.seller_id = p.id
        where l.card_id = p_card and l.status = 'active' and l.quantity > 0 and not p.vacation and p.banned_at is null
        order by l.price_cents limit 300) x), '[]'::jsonb),
    'chart', coalesce((select jsonb_agg(d order by d.day) from (
        select (o.created_at at time zone 'utc')::date as day, round(avg(oi.unit_price_cents))::int as avg_cents, sum(oi.quantity)::int as sold
        from public.order_items oi join public.orders o on o.id = oi.order_id
        where oi.card_id = p_card and o.status not in ('cancelled', 'refunded') and o.created_at > now() - interval '120 days'
          and oi.snapshot->>'finish' = 'nonfoil'
        group by 1) d), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(h order by h.day) from public.price_history h where h.card_id = p_card and h.day > current_date - 120), '[]'::jsonb)
  );
$$;

-- Front page / discovery
create or replace function public.market_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'recent', coalesce((select jsonb_agg(y) from (
      select * from (
        select distinct on (c.id) c.id, c.name, c.set_code, c.set_name, c.image, l.price_cents, l.created_at
        from public.listings l join public.cards c on c.id = l.card_id
        where l.status = 'active' and c.image is not null
        order by c.id, l.created_at desc) x
      order by x.created_at desc, x.id limit 12) y), '[]'::jsonb),
    'trending', coalesce((select jsonb_agg(x) from (
      select c.id, c.name, c.set_code, c.set_name, c.image, g.trend_cents, g.low_cents, g.sales30
      from public.price_guide g join public.cards c on c.id = g.card_id
      where c.image is not null and g.sales30 > 0 order by g.sales30 desc, g.trend_cents desc nulls last limit 12) x), '[]'::jsonb),
    'stats', jsonb_build_object(
      'listings', (select count(*) from public.listings where status = 'active'),
      'sellers', (select count(distinct seller_id) from public.listings where status = 'active'),
      'cards', (select count(distinct card_id) from public.listings where status = 'active'))
  );
$$;

-- Offers count/low per card for search results (batch)
create or replace function public.market_lows(p_cards uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(card_id, jsonb_build_object('low', low, 'n', n)), '{}'::jsonb) from (
    select l.card_id, min(l.price_cents) as low, count(*)::int as n
    from public.listings l join public.profiles p on p.id = l.seller_id
    where l.card_id = any (p_cards) and l.status = 'active' and l.quantity > 0 and not p.vacation
    group by l.card_id) x;
$$;

