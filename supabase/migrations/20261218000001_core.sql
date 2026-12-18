-- Cardloft core schema: games, profiles, cards, listings.
-- Runs unchanged on Supabase and on PGlite (local mode, see src/lib/backend/local/shim.sql).
-- Convention: all money is integer cents in EUR (the platform's settlement currency).

set check_function_bodies = off;

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.card_condition as enum ('MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO');
create type public.card_finish as enum ('nonfoil', 'foil', 'etched');
create type public.seller_level as enum ('private', 'professional', 'power');
create type public.user_role as enum ('user', 'moderator', 'admin');
create type public.product_kind as enum ('single', 'sealed', 'graded', 'accessory');
create type public.listing_status as enum ('active', 'paused', 'sold_out', 'removed');
create type public.kyc_status as enum ('none', 'pending', 'verified', 'rejected');

-- ---------------------------------------------------------------------------
-- Games (multi-game ready; Magic is the only one with catalogue data today)
-- ---------------------------------------------------------------------------
create table public.games (
  id text primary key,
  name text not null,
  enabled boolean not null default false,
  sort int not null default 0
);
insert into public.games (id, name, enabled, sort) values
  ('mtg', 'Magic: The Gathering', true, 1),
  ('pokemon', 'Pokémon TCG', false, 2),
  ('lorcana', 'Disney Lorcana', false, 3),
  ('onepiece', 'One Piece Card Game', false, 4);

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9][a-z0-9_-]{2,31}$'),
  display_name text not null default '',
  bio text not null default '' check (length(bio) <= 1000),
  avatar_url text,
  country text not null default 'DE' check (country ~ '^[A-Z]{2}$'),
  currency text not null default 'EUR' check (currency in ('EUR', 'CHF', 'USD')),
  language text not null default 'en' check (language in ('en', 'de')),
  role public.user_role not null default 'user',
  seller_level public.seller_level not null default 'private',
  vacation boolean not null default false,
  vacation_note text,
  banned_at timestamptz,
  ban_reason text,
  kyc public.kyc_status not null default 'none',
  is_demo boolean not null default false,
  shop_name text,
  ships_to text[] not null default array['DE','AT','CH','NL','FR','BE','IT','ES','LU','PL','DK','SE','GB','US'],
  free_shipping_from int, -- cents; null = never
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index profiles_username_trgm on public.profiles using gin (username gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- Cards: reference data for every product that has ever been listed.
-- The full catalogue lives client-side (built from Scryfall bulk data);
-- rows are upserted here the first time a printing is listed.
-- ---------------------------------------------------------------------------
create table public.cards (
  id uuid primary key, -- Scryfall id for Magic
  game text not null default 'mtg' references public.games (id),
  kind public.product_kind not null default 'single',
  oracle_id uuid,
  name text not null,
  set_code text not null,
  set_name text not null default '',
  collector_number text not null default '',
  rarity text not null default 'common',
  lang text not null default 'en',
  type_line text not null default '',
  image text,
  finishes public.card_finish[] not null default array['nonfoil']::public.card_finish[],
  ref_eur int, -- Scryfall reference price (cents), used for seeding and sanity checks
  ref_eur_foil int,
  search tsvector generated always as (
    to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(set_name, '') || ' ' || coalesce(type_line, ''))
  ) stored,
  updated_at timestamptz not null default now()
);
create index cards_search_idx on public.cards using gin (search);
create index cards_name_trgm on public.cards using gin (name gin_trgm_ops);
create index cards_oracle_idx on public.cards (oracle_id);
create index cards_set_idx on public.cards (set_code);

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles (id) on delete cascade,
  card_id uuid not null references public.cards (id),
  condition public.card_condition not null default 'NM',
  language text not null default 'en' check (language ~ '^[a-z]{2,3}$'),
  finish public.card_finish not null default 'nonfoil',
  signed boolean not null default false,
  altered boolean not null default false,
  first_edition boolean not null default false,
  graded_by text check (graded_by in ('PSA', 'BGS', 'CGC', 'SGC')),
  grade numeric(3, 1) check (grade between 1 and 10),
  quantity int not null check (quantity >= 0 and quantity <= 9999),
  price_cents int not null check (price_cents between 2 and 100000000),
  comment text not null default '' check (length(comment) <= 300),
  photos text[] not null default '{}',
  status public.listing_status not null default 'active',
  source text not null default 'manual', -- manual | csv | hobbit-vault | seed
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index listings_card_active_idx on public.listings (card_id, price_cents) where status = 'active' and quantity > 0;
create index listings_seller_idx on public.listings (seller_id, status);
create index listings_created_idx on public.listings (created_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admin(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and role in ('admin', 'moderator'));
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger listings_touch before update on public.listings for each row execute function public.touch_updated_at();

-- Seller level limits & fees (see DECISIONS.md D-012)
create or replace function public.level_rules(lvl public.seller_level)
returns jsonb language sql immutable as $$
  select case lvl
    when 'private' then jsonb_build_object('fee_bps', 500, 'max_listings', 500, 'max_price_cents', 500000)
    when 'professional' then jsonb_build_object('fee_bps', 400, 'max_listings', 20000, 'max_price_cents', 5000000)
    else jsonb_build_object('fee_bps', 300, 'max_listings', 200000, 'max_price_cents', 100000000)
  end;
$$;
