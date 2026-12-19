-- @supabase-only
-- Ops helper used to apply this repo's migrations server-side: pg_net downloads each file
-- from raw.githubusercontent.com at a pinned commit, ops.apply() executes them in order and
-- records a checksum. Not reachable from the API (schema revoked from anon/authenticated).
-- Usage: select ops.queue('<commit sha>', array['2026..._x.sql', ...]); then select ops.apply();
create extension if not exists pg_net;
create schema if not exists ops;
revoke all on schema ops from public, anon, authenticated;
create table if not exists ops.applied_migrations (name text primary key, sha256 text not null, applied_at timestamptz not null default now());
create table if not exists ops.fetches (name text primary key, request_id bigint not null, ref text not null, created_at timestamptz not null default now());
create or replace function ops.queue(p_ref text, p_files text[]) returns int language plpgsql as $$
declare f text; n int := 0;
begin
  foreach f in array p_files loop
    insert into ops.fetches (name, request_id, ref)
    values (f, net.http_get('https://raw.githubusercontent.com/sleyh/cardmarketplace/' || p_ref || '/supabase/migrations/' || f), p_ref)
    on conflict (name) do update set request_id = excluded.request_id, ref = excluded.ref, created_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
create or replace function ops.apply() returns jsonb language plpgsql as $$
declare r record; body text; res jsonb := '[]';
begin
  for r in select f.name, f.request_id from ops.fetches f
           where not exists (select 1 from ops.applied_migrations a where a.name = f.name) order by f.name loop
    select content into body from net._http_response where id = r.request_id and status_code = 200;
    if body is null then res := res || jsonb_build_object('name', r.name, 'status', 'not fetched yet'); exit; end if;
    execute body;
    insert into ops.applied_migrations (name, sha256) values (r.name, encode(sha256(convert_to(body, 'UTF8')), 'hex'));
    res := res || jsonb_build_object('name', r.name, 'status', 'applied');
  end loop;
  return res;
end $$;
revoke all on all functions in schema ops from public, anon, authenticated;
