set check_function_bodies = off;
-- Seller tools: edit a single listing, manage a shop buylist.

create or replace function public.update_listing(p_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.listings;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.listings set
    price_cents = coalesce((p_patch->>'price_cents')::int, price_cents),
    quantity = coalesce((p_patch->>'quantity')::int, quantity),
    condition = coalesce((p_patch->>'condition')::public.card_condition, condition),
    comment = case when p_patch ? 'comment' then left(p_patch->>'comment', 300) else comment end,
    status = coalesce((p_patch->>'status')::public.listing_status, status),
    updated_at = now()
  where id = p_id and seller_id = auth.uid() and status <> 'removed'
  returning * into l;
  if not found then raise exception 'listing not found'; end if;
  if l.price_cents < 2 then raise exception 'minimum price is 0.02 EUR'; end if;
  if l.quantity < 0 then raise exception 'quantity cannot be negative'; end if;
  if l.quantity = 0 and l.status = 'active' then update public.listings set status = 'sold_out' where id = l.id; end if;
  if l.quantity > 0 and l.status = 'sold_out' then update public.listings set status = 'active' where id = l.id; end if;
  return to_jsonb(l);
end $$;

create or replace function public.save_buylist_entry(p_card jsonb, p_finish public.card_finish, p_min_condition public.card_condition, p_price_cents int, p_max_quantity int)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid; eid uuid; lvl public.seller_level;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select seller_level into lvl from public.profiles where id = auth.uid();
  if lvl = 'private' then raise exception 'buylists are for professional sellers'; end if;
  if p_price_cents < 1 or p_max_quantity < 1 then raise exception 'invalid price or quantity'; end if;
  cid := public._upsert_card(p_card);
  select id into eid from public.buylist_entries where shop_id = auth.uid() and card_id = cid and finish = p_finish;
  if eid is null then
    insert into public.buylist_entries (shop_id, card_id, finish, min_condition, price_cents, max_quantity)
      values (auth.uid(), cid, p_finish, p_min_condition, p_price_cents, p_max_quantity) returning id into eid;
  else
    update public.buylist_entries set min_condition = p_min_condition, price_cents = p_price_cents, max_quantity = p_max_quantity, active = true where id = eid;
  end if;
  return eid;
end $$;

create or replace function public.delete_buylist_entry(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.buylist_entries set active = false where id = p_id and shop_id = auth.uid();
$$;

create or replace function public.my_buylist_entries()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.name), '[]'::jsonb) from (
    select b.*, c.name, c.image, c.set_code from public.buylist_entries b join public.cards c on c.id = b.card_id
    where b.shop_id = auth.uid() and b.active) x;
$$;

-- Full-text-free lookup of active listings for a set of cards, used by deck import ("buy missing").
-- (offers_for_cards already covers it; nothing else needed here.)

-- my_offers with what the cart needs to add an accepted offer
create or replace function public.my_offers()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.updated_at desc), '[]'::jsonb) from (
    select o.*, case when o.buyer_id = auth.uid() then 'buyer' else 'seller' end as my_role,
      c.name, c.image, c.set_code, c.id as card_id, l.price_cents as asking_cents, l.condition, l.finish, l.language,
      l.quantity as listing_quantity, sp.username as seller_username, sp.country as seller_country,
      (select username from public.profiles where id = case when o.buyer_id = auth.uid() then o.seller_id else o.buyer_id end) as counterparty
    from public.offers o join public.listings l on l.id = o.listing_id join public.cards c on c.id = l.card_id
    join public.profiles sp on sp.id = o.seller_id
    where o.buyer_id = auth.uid() or o.seller_id = auth.uid()) x;
$$;
