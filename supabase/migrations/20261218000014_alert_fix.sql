set check_function_bodies = off;
-- Price alerts without a finish now compare against the non-foil low price (they used the foil price).
create or replace function public.run_maintenance()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_timeouts int; n_alerts int := 0; r record;
begin
  n_timeouts := public.run_order_timeouts();
  update public.offers set status = 'expired' where status in ('open', 'countered') and expires_at < now();
  perform public.refresh_price_guide();
  for r in select a.id, a.user_id, a.name, a.card_id, a.target_cents, g.low_cents, g.low_foil_cents, a.finish
           from public.price_alerts a join public.price_guide g on g.card_id = a.card_id
           where a.triggered_at is null and (case when coalesce(a.finish, 'nonfoil') = 'nonfoil' then g.low_cents else g.low_foil_cents end) <= a.target_cents loop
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
