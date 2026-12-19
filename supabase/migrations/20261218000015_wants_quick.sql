set check_function_bodies = off;
-- Wants as a first-class feature: add a card from anywhere with one click, edit items in place.

-- A printing to show for "any printing" items (matching still uses oracle_id when card_id is null).
alter table public.want_items add column if not exists preview_card_id uuid;

-- The user's default wants list (first one), created on demand.
create or replace function public._default_want_list(p_user uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  select id into lid from public.wants_lists where user_id = p_user order by created_at, id limit 1;
  if lid is null then
    insert into public.wants_lists (user_id, name, alerts) values (p_user, 'My wants', true) returning id into lid;
  end if;
  return lid;
end $$;
revoke execute on function public._default_want_list(uuid) from public;
do $$ begin revoke execute on function public._default_want_list(uuid) from anon, authenticated; exception when others then null; end $$;

-- Add (or bump) a card. p_exact = true pins the printing, otherwise any printing of the card matches.
create or replace function public.add_want(p_card_id uuid, p_oracle_id uuid, p_name text, p_quantity int default 1,
  p_exact boolean default false, p_list uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare lid uuid; iid uuid; q int := greatest(1, least(coalesce(p_quantity, 1), 99));
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_card_id is null and p_oracle_id is null then raise exception 'card required'; end if;
  if p_list is not null then
    select id into lid from public.wants_lists where id = p_list and user_id = auth.uid();
    if lid is null then raise exception 'list not found'; end if;
  else
    lid := public._default_want_list(auth.uid());
  end if;
  if p_exact or p_oracle_id is null then
    select id into iid from public.want_items where list_id = lid and card_id = p_card_id limit 1;
  else
    select id into iid from public.want_items where list_id = lid and card_id is null and oracle_id = p_oracle_id limit 1;
  end if;
  if iid is not null then
    update public.want_items set quantity = least(999, quantity + q) where id = iid;
  else
    insert into public.want_items (list_id, card_id, oracle_id, preview_card_id, name, quantity, min_condition)
    values (lid, case when p_exact or p_oracle_id is null then p_card_id end, p_oracle_id, p_card_id, left(p_name, 200), q, 'EX')
    returning id into iid;
  end if;
  return jsonb_build_object('list_id', lid, 'item_id', iid);
end $$;

create or replace function public.update_want_item(p_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.want_items i set
    quantity = case when p_patch ? 'quantity' then greatest(1, least(999, (p_patch->>'quantity')::int)) else i.quantity end,
    min_condition = case when p_patch ? 'min_condition' then (p_patch->>'min_condition')::public.card_condition else i.min_condition end,
    finish = case when p_patch ? 'finish' then nullif(p_patch->>'finish', '')::public.card_finish else i.finish end,
    language = case when p_patch ? 'language' then nullif(p_patch->>'language', '') else i.language end,
    max_price_cents = case when p_patch ? 'max_price_cents' then nullif(p_patch->>'max_price_cents', '')::int else i.max_price_cents end,
    card_id = case when p_patch ? 'exact' and i.oracle_id is not null
      then (case when (p_patch->>'exact')::boolean then coalesce(i.card_id, i.preview_card_id) end) else i.card_id end
  from public.wants_lists w
  where i.id = p_id and w.id = i.list_id and w.user_id = auth.uid();
  if not found then raise exception 'item not found'; end if;
end $$;

create or replace function public.remove_want_item(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.want_items i using public.wants_lists w
  where i.id = p_id and w.id = i.list_id and w.user_id = auth.uid();
$$;

-- Lightweight state for badges and "already wanted" buttons.
create or replace function public.my_want_keys()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'units', coalesce(sum(i.quantity), 0),
    'items', count(i.id),
    'cards', coalesce(jsonb_agg(distinct i.card_id) filter (where i.card_id is not null), '[]'::jsonb),
    'oracles', coalesce(jsonb_agg(distinct i.oracle_id) filter (where i.oracle_id is not null), '[]'::jsonb))
  from public.want_items i join public.wants_lists w on w.id = i.list_id
  where w.user_id = auth.uid();
$$;

-- Keep preview_card_id when lists are saved in bulk.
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
    insert into public.want_items (list_id, card_id, oracle_id, preview_card_id, name, quantity, min_condition, finish, language, max_price_cents)
    values (lid, nullif(it->>'card_id', '')::uuid, nullif(it->>'oracle_id', '')::uuid,
      coalesce(nullif(it->>'preview_card_id', ''), nullif(it->>'card_id', ''))::uuid, left(it->>'name', 200),
      coalesce((it->>'quantity')::int, 1), coalesce((it->>'min_condition')::public.card_condition, 'EX'),
      nullif(it->>'finish', '')::public.card_finish, nullif(it->>'language', ''), nullif(it->>'max_price_cents', '')::int);
  end loop;
  return lid;
end $$;
