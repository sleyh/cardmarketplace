-- Simulated money: double-entry ledger. DEMO – no real payments.
-- Every journal entry consists of postings whose amounts sum to zero (enforced by a
-- deferred constraint trigger). Balances are never stored; they are derived from postings.

set check_function_bodies = off;

create type public.account_kind as enum ('wallet', 'escrow', 'fees', 'external');

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  kind public.account_kind not null,
  owner_id uuid references public.profiles (id) on delete set null,
  label text not null,
  created_at timestamptz not null default now(),
  unique (kind, owner_id)
);
-- System accounts (owner null): escrow, fees, external world
create unique index accounts_system_kind on public.accounts (kind) where owner_id is null;
insert into public.accounts (kind, owner_id, label) values
  ('escrow', null, 'Platform escrow'),
  ('fees', null, 'Platform fees'),
  ('external', null, 'External (simulated bank)');

create table public.journal_entries (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('topup', 'payout', 'order_payment', 'escrow_release', 'fee', 'refund', 'adjustment')),
  order_id uuid,
  memo text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
create index journal_entries_order_idx on public.journal_entries (order_id);

create table public.postings (
  id bigint generated always as identity primary key,
  entry_id bigint not null references public.journal_entries (id) on delete restrict,
  account_id uuid not null references public.accounts (id),
  amount_cents bigint not null check (amount_cents <> 0)
);
create index postings_account_idx on public.postings (account_id);
create index postings_entry_idx on public.postings (entry_id);

-- Ledger is append-only
create or replace function public.ledger_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'ledger rows are immutable';
end $$;
create trigger postings_no_update before update or delete on public.postings for each row execute function public.ledger_immutable();
create trigger journal_no_update before update or delete on public.journal_entries for each row execute function public.ledger_immutable();

-- Balanced entries (checked at commit time)
create or replace function public.ledger_check_balanced()
returns trigger language plpgsql as $$
declare s bigint;
begin
  select coalesce(sum(amount_cents), 0) into s from public.postings where entry_id = new.entry_id;
  if s <> 0 then
    raise exception 'journal entry % is unbalanced (sum=%)', new.entry_id, s;
  end if;
  return null;
end $$;
create constraint trigger postings_balanced after insert on public.postings
  deferrable initially deferred for each row execute function public.ledger_check_balanced();

create or replace function public.system_account(k public.account_kind)
returns uuid language sql stable as $$
  select id from public.accounts where kind = k and owner_id is null;
$$;

create or replace function public.wallet_account(uid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  select id into a from public.accounts where kind = 'wallet' and owner_id = uid;
  if a is null then
    insert into public.accounts (kind, owner_id, label) values ('wallet', uid, 'Wallet') returning id into a;
  end if;
  return a;
end $$;

create or replace function public.account_balance(acc uuid)
returns bigint language sql stable as $$
  select coalesce(sum(amount_cents), 0)::bigint from public.postings where account_id = acc;
$$;

-- Core primitive: move money between accounts as one balanced entry.
-- Non-external accounts may not go negative (wallets must be funded).
create or replace function public._transfer(
  p_kind text, p_from uuid, p_to uuid, p_amount bigint, p_order uuid default null,
  p_memo text default '', p_actor uuid default null, p_at timestamptz default now()
) returns bigint language plpgsql security definer set search_path = public as $$
declare e bigint; from_kind public.account_kind;
begin
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  if p_from = p_to then raise exception 'cannot transfer to the same account'; end if;
  -- serialize per source account to avoid double spending
  perform 1 from public.accounts where id = p_from for update;
  select kind into from_kind from public.accounts where id = p_from;
  if from_kind <> 'external' and public.account_balance(p_from) < p_amount then
    raise exception 'insufficient funds' using errcode = 'P0001';
  end if;
  insert into public.journal_entries (kind, order_id, memo, created_by, created_at)
    values (p_kind, p_order, p_memo, p_actor, p_at) returning id into e;
  insert into public.postings (entry_id, account_id, amount_cents) values
    (e, p_from, -p_amount), (e, p_to, p_amount);
  return e;
end $$;

-- Public RPCs ---------------------------------------------------------------

create or replace function public.wallet_topup(p_amount_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e bigint;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_amount_cents < 100 or p_amount_cents > 500000 then raise exception 'top-up must be between 1 and 5000 EUR'; end if;
  e := public._transfer('topup', public.system_account('external'), public.wallet_account(uid), p_amount_cents, null, 'Simulated top-up (demo)', uid);
  return jsonb_build_object('entry_id', e, 'balance', public.account_balance(public.wallet_account(uid)));
end $$;

create or replace function public.wallet_payout(p_amount_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e bigint;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_amount_cents < 100 then raise exception 'minimum payout is 1 EUR'; end if;
  e := public._transfer('payout', public.wallet_account(uid), public.system_account('external'), p_amount_cents, null, 'Simulated payout to bank (demo)', uid);
  return jsonb_build_object('entry_id', e, 'balance', public.account_balance(public.wallet_account(uid)));
end $$;

create or replace function public.wallet_summary()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); acc uuid; held bigint;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select id into acc from public.accounts where kind = 'wallet' and owner_id = uid;
  -- money currently in escrow for this user's open sales
  select coalesce(sum(o.total_cents - o.fee_cents), 0) into held from public.orders o
    where o.seller_id = uid and o.status in ('paid', 'shipped', 'cancellation_requested', 'not_arrived', 'disputed');
  return jsonb_build_object(
    'balance', coalesce(public.account_balance(acc), 0),
    'pending_sales', held,
    'history', coalesce((
      select jsonb_agg(h order by h.created_at desc) from (
        select je.id, je.kind, je.order_id, je.memo, je.created_at, p.amount_cents
        from public.postings p join public.journal_entries je on je.id = p.entry_id
        where p.account_id = acc order by je.created_at desc, je.id desc limit 200
      ) h
    ), '[]'::jsonb)
  );
end $$;
