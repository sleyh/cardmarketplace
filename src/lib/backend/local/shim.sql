-- Local-mode shim: the bits of Supabase that the migrations rely on, recreated in PGlite.
-- auth.users / auth.uid() / roles. Passwords are hashed with SHA-256 + per-user salt
-- (demo only — the browser database belongs to the user anyway).
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema if not exists extensions;
set search_path = public, extensions;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  encrypted_password text,
  salt text,
  raw_user_meta_data jsonb default '{}',
  email_confirmed_at timestamptz default now(),
  totp_secret text,
  created_at timestamptz default now()
);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt()->>'sub', '')::uuid;
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(auth.jwt()->>'role', 'anon');
$$;
grant execute on all functions in schema auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
