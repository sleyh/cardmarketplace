-- Row Level Security on every table + least-privilege grants.
-- Writes that involve money, orders or other users go through SECURITY DEFINER RPCs
-- that check auth.uid() themselves; direct table writes are only allowed for rows a
-- user fully owns (listings, wants, watchlist, collection, ...).

set check_function_bodies = off;

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- Public reference data
create policy games_read on public.games for select using (true);
create policy cards_read on public.cards for select using (true);
create policy transitions_read on public.order_transitions for select using (true);
create policy flags_read on public.feature_flags for select using (true);
create policy price_history_read on public.price_history for select using (true);
create policy ratings_read on public.ratings for select using (true);
create policy profiles_read on public.profiles for select using (deleted_at is null or id = auth.uid());

-- Listings: everyone sees active listings, owners see and manage their own
create policy listings_read on public.listings for select using (status = 'active' or seller_id = auth.uid() or public.is_admin());
create policy listings_insert on public.listings for insert to authenticated with check (seller_id = auth.uid() and source in ('manual', 'csv'));
create policy listings_update on public.listings for update to authenticated using (seller_id = auth.uid()) with check (seller_id = auth.uid());
create policy listings_delete on public.listings for delete to authenticated using (seller_id = auth.uid());

-- Ledger: users see their own wallet and its postings
create policy accounts_read on public.accounts for select to authenticated using (owner_id = auth.uid() or public.is_admin());
create policy postings_read on public.postings for select to authenticated using (
  exists (select 1 from public.accounts a where a.id = account_id and (a.owner_id = auth.uid() or public.is_admin())));
create policy journal_read on public.journal_entries for select to authenticated using (
  public.is_admin() or exists (select 1 from public.postings p join public.accounts a on a.id = p.account_id
    where p.entry_id = journal_entries.id and a.owner_id = auth.uid()));

-- Orders: parties and moderators
create policy orders_read on public.orders for select to authenticated using (auth.uid() in (buyer_id, seller_id) or public.is_admin());
create policy order_items_read on public.order_items for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and (auth.uid() in (o.buyer_id, o.seller_id) or public.is_admin())));
create policy order_events_read on public.order_events for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and (auth.uid() in (o.buyer_id, o.seller_id) or public.is_admin())));

-- Messaging
create policy conversations_read on public.conversations for select to authenticated using (public.is_member(id));
create policy members_read on public.conversation_members for select to authenticated using (public.is_member(conversation_id));
create policy messages_read on public.messages for select to authenticated using (public.is_member(conversation_id));
create policy notifications_read on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Owned rows
create policy wants_all on public.wants_lists for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy want_items_all on public.want_items for all to authenticated
  using (exists (select 1 from public.wants_lists w where w.id = list_id and w.user_id = auth.uid()))
  with check (exists (select 1 from public.wants_lists w where w.id = list_id and w.user_id = auth.uid()));
create policy watchlist_all on public.watchlist for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy follows_read on public.follows for select using (true);
create policy follows_write on public.follows for insert to authenticated with check (follower_id = auth.uid());
create policy follows_delete on public.follows for delete to authenticated using (follower_id = auth.uid());
create policy alerts_all on public.price_alerts for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy collection_all on public.collection_items for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy collection_hist_read on public.collection_value_history for select to authenticated using (user_id = auth.uid());
create policy offers_read on public.offers for select to authenticated using (auth.uid() in (buyer_id, seller_id));
create policy buylist_read on public.buylist_entries for select using (active or shop_id = auth.uid());
create policy buylist_write on public.buylist_entries for all to authenticated using (shop_id = auth.uid()) with check (shop_id = auth.uid());
create policy buylist_sub_read on public.buylist_submissions for select to authenticated using (auth.uid() in (shop_id, seller_id));
create policy reports_read on public.reports for select to authenticated using (reporter_id = auth.uid() or public.is_admin());
create policy audit_read on public.audit_log for select to authenticated using (public.is_admin());
create policy api_keys_read on public.api_keys for select to authenticated using (user_id = auth.uid());
create policy webhooks_all on public.webhooks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy deliveries_read on public.webhook_deliveries for select to authenticated using (
  exists (select 1 from public.webhooks w where w.id = webhook_id and w.user_id = auth.uid()));

-- Grants -------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on public.fraud_flags from anon, authenticated;
revoke insert, update, delete on public.price_guide from anon, authenticated;

-- Functions: EXECUTE is granted to PUBLIC by default in Postgres. Internal helpers
-- (prefixed with _) and maintenance jobs must not be callable from the client.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like '\_%' or p.proname in (
      'run_maintenance', 'run_order_timeouts', 'refresh_price_guide', 'api_authenticate', 'handle_new_user',
      'wallet_account', 'order_replay', 'listings_enforce_limits', 'orders_webhook_fanout', 'ledger_check_balanced', 'ledger_immutable'))
  loop
    execute format('revoke execute on function %s from public', f.sig);
    begin execute format('revoke execute on function %s from anon, authenticated', f.sig); exception when others then null; end;
    begin execute format('grant execute on function %s to service_role', f.sig); exception when others then null; end;
  end loop;
end $$;
