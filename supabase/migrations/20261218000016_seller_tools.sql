set check_function_bodies = off;
-- Cart free-shipping info and seller repricing rules.

-- Free-shipping thresholds of the sellers in a cart (public profile data).
create or replace function public.seller_shipping_info(p_ids uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'free_shipping_from', p.free_shipping_from)), '[]'::jsonb)
  from public.profiles p where p.id = any(p_ids) and p.deleted_at is null
$$;

-- Repricing: for each of the caller's active listings, find the lowest comparable offer from other
-- sellers (same printing, finish, language, condition at least as good) and set
--   price = max(floor, lowest - undercut)      (mode 'undercut')
--   price = max(floor, lowest)                 (mode 'match')
--   price = max(floor, trend * pct / 100)      (mode 'trend')
-- Listings without a comparable offer keep their price. p_apply = false only previews.
create or replace function public.reprice_listings(p_mode text, p_undercut_cents int default 1, p_floor_cents int default 2,
  p_trend_pct int default 100, p_only_ids uuid[] default null, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  rows jsonb := '[]'::jsonb; r record; target int; changed int := 0;
  rank_of constant jsonb := '{"MT":0,"NM":1,"EX":2,"GD":3,"LP":4,"PL":5,"PO":6}';
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_mode not in ('undercut', 'match', 'trend') then raise exception 'unknown mode'; end if;
  for r in
    select l.id, l.card_id, l.price_cents, l.condition, l.finish, l.language, c.name, c.set_code,
      (select min(o.price_cents) from public.listings o
        where o.card_id = l.card_id and o.seller_id <> l.seller_id and o.status = 'active' and o.quantity > 0
          and o.finish = l.finish and o.language = l.language
          and (rank_of ->> o.condition::text)::int <= (rank_of ->> l.condition::text)::int) as low,
      case when l.finish = 'nonfoil' then g.trend_cents else coalesce(g.trend_foil_cents, g.trend_cents) end as trend
    from public.listings l join public.cards c on c.id = l.card_id
    left join public.price_guide g on g.card_id = l.card_id
    where l.seller_id = auth.uid() and l.status = 'active' and l.quantity > 0
      and (p_only_ids is null or l.id = any(p_only_ids))
    order by c.name
    limit 2000
  loop
    target := case p_mode
      when 'undercut' then r.low - greatest(0, coalesce(p_undercut_cents, 1))
      when 'match' then r.low
      else (r.trend * greatest(1, least(coalesce(p_trend_pct, 100), 500)) / 100) end;
    if target is null then continue; end if;
    target := greatest(target, greatest(2, coalesce(p_floor_cents, 2)));
    if target = r.price_cents then continue; end if;
    changed := changed + 1;
    if jsonb_array_length(rows) < 500 then
      rows := rows || jsonb_build_object('id', r.id, 'name', r.name, 'set_code', r.set_code, 'condition', r.condition,
        'finish', r.finish, 'old_cents', r.price_cents, 'new_cents', target, 'low_cents', r.low, 'trend_cents', r.trend);
    end if;
    if p_apply then
      update public.listings set price_cents = target, updated_at = now() where id = r.id;
    end if;
  end loop;
  return jsonb_build_object('changed', changed, 'applied', p_apply, 'rows', rows);
end $$;
