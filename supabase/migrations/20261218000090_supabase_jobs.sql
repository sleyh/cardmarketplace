-- @supabase-only  (skipped in local mode; the local worker runs run_maintenance() on a timer)
create extension if not exists pg_cron;
select cron.schedule('cardloft-maintenance', '*/10 * * * *', $$select public.run_maintenance()$$);

-- Realtime: messages, notifications and order updates stream to clients (RLS applies).
do $$ begin
  alter publication supabase_realtime add table public.messages, public.notifications, public.orders;
exception when others then raise notice 'realtime publication: %', sqlerrm; end $$;

-- Storage buckets for listing photos and avatars (public read, owner write under <uid>/...)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
       ('avatars', 'avatars', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "public read photos" on storage.objects for select using (bucket_id in ('listing-photos', 'avatars'));
create policy "owner upload photos" on storage.objects for insert to authenticated
  with check (bucket_id in ('listing-photos', 'avatars') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "owner delete photos" on storage.objects for delete to authenticated
  using (bucket_id in ('listing-photos', 'avatars') and (storage.foldername(name))[1] = auth.uid()::text);
