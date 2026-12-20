set check_function_bodies = off;
-- Sealed Magic products (boosters, displays, bundles, Commander decks) live in public.cards with kind = 'sealed',
-- so listings, cart, checkout and orders work unchanged.

-- Lowest price and offer count for every sealed product with active offers.
create or replace function public.sealed_market()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.card_id, 'low_cents', x.low, 'offers', x.n, 'sellers', x.s)), '[]'::jsonb)
  from (
    select l.card_id, min(l.price_cents) as low, count(*) as n, count(distinct l.seller_id) as s
    from public.listings l join public.cards c on c.id = l.card_id join public.profiles p on p.id = l.seller_id
    where c.kind = 'sealed' and l.status = 'active' and l.quantity > 0 and not p.vacation and p.banned_at is null
    group by l.card_id
  ) x
$$;

-- Demo stock: every demo shop (non-private demo seller) lists a share of the sealed catalogue around the reference price.
create or replace function public._seed_sealed(p_products jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare pr jsonb; s record; n int := 0; ref int; h int;
begin
  if exists (select 1 from public.listings l join public.cards c on c.id = l.card_id where c.kind = 'sealed' and l.source = 'seed') then
    return 0;
  end if;
  for pr in select * from jsonb_array_elements(p_products) loop
    ref := nullif(pr->>'eur', '')::int;
    if ref is null then continue; end if;
    for s in select id, username from public.profiles where is_demo and seller_level <> 'private' and banned_at is null loop
      h := abs(hashtext(s.username || (pr->>'id')));
      if h % 100 >= 45 then continue; end if; -- ~45% of shops stock each product
      perform public._create_listing(s.id, pr || jsonb_build_object('kind', 'sealed'),
        jsonb_build_object('price_cents', greatest(50, round(ref * (0.9 + (h % 25) / 100.0))::int),
          'quantity', 1 + h % 6, 'condition', 'NM', 'language', case when h % 7 = 0 then 'de' else 'en' end,
          'comment', 'Factory sealed (demo stock)'), 'seed');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public._seed_sealed(jsonb) from public;
do $$ begin
  execute 'revoke execute on function public._seed_sealed(jsonb) from anon, authenticated';
  execute 'grant execute on function public._seed_sealed(jsonb) to service_role';
exception when others then null; end $$;
