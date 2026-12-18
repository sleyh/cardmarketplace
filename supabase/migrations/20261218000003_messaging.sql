-- Messaging (direct + order threads) and notifications.

set check_function_bodies = off;

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid unique, -- set for order threads
  subject text not null default '',
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default 'epoch',
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on public.conversation_members (user_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null, -- null = system message
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index messages_conv_idx on public.messages (conversation_id, created_at);

create or replace function public.is_member(conv uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversation_members where conversation_id = conv and user_id = uid);
$$;

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  link text,
  read_at timestamptz,
  emailed_at timestamptz, -- simulated email digest
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create or replace function public._notify(p_user uuid, p_kind text, p_title text, p_body text default '', p_link text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, link) values (p_user, p_kind, p_title, p_body, p_link);
$$;

create or replace function public._ensure_dm(a uuid, b uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  select cm1.conversation_id into c
  from public.conversation_members cm1
  join public.conversation_members cm2 on cm2.conversation_id = cm1.conversation_id and cm2.user_id = b
  join public.conversations cv on cv.id = cm1.conversation_id and cv.order_id is null
  where cm1.user_id = a
  limit 1;
  if c is null then
    insert into public.conversations (subject) values ('') returning id into c;
    insert into public.conversation_members (conversation_id, user_id) values (c, a), (c, b);
  end if;
  return c;
end $$;

create or replace function public._post_message(p_conv uuid, p_sender uuid, p_body text, p_at timestamptz default now())
returns uuid language plpgsql security definer set search_path = public as $$
declare m uuid; r record;
begin
  insert into public.messages (conversation_id, sender_id, body, created_at) values (p_conv, p_sender, p_body, p_at) returning id into m;
  update public.conversations set last_message_at = p_at where id = p_conv;
  if p_sender is not null then
    update public.conversation_members set last_read_at = p_at where conversation_id = p_conv and user_id = p_sender;
    for r in select user_id from public.conversation_members where conversation_id = p_conv and user_id <> p_sender loop
      perform public._notify(r.user_id, 'message', 'New message', left(p_body, 140), '/messages/' || p_conv);
    end loop;
  end if;
  return m;
end $$;

-- Public RPCs ---------------------------------------------------------------

create or replace function public.start_conversation(p_user uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if uid = p_user then raise exception 'cannot message yourself'; end if;
  if not exists (select 1 from public.profiles where id = p_user and deleted_at is null) then raise exception 'user not found'; end if;
  return public._ensure_dm(uid, p_user);
end $$;

create or replace function public.send_message(p_conversation uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m uuid;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not public.is_member(p_conversation, uid) then raise exception 'not a member of this conversation'; end if;
  if exists (select 1 from public.profiles where id = uid and banned_at is not null) then raise exception 'account suspended'; end if;
  if length(trim(p_body)) = 0 then raise exception 'empty message'; end if;
  -- simple rate limit: max 30 messages per minute
  if (select count(*) from public.messages where sender_id = uid and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'rate limit: too many messages';
  end if;
  m := public._post_message(p_conversation, uid, trim(p_body));
  return jsonb_build_object('id', m);
end $$;

create or replace function public.list_conversations()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.last_message_at desc), '[]'::jsonb) from (
    select c.id, c.order_id, c.subject, c.last_message_at,
      (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url))
         from public.conversation_members m2 join public.profiles p on p.id = m2.user_id
         where m2.conversation_id = c.id and m2.user_id <> auth.uid()) as others,
      (select body from public.messages mm where mm.conversation_id = c.id order by created_at desc limit 1) as last_body,
      (select count(*) from public.messages mm where mm.conversation_id = c.id and mm.created_at > cm.last_read_at
         and coalesce(mm.sender_id, '00000000-0000-0000-0000-000000000000') <> auth.uid())::int as unread
    from public.conversation_members cm join public.conversations c on c.id = cm.conversation_id
    where cm.user_id = auth.uid()
  ) x;
$$;

create or replace function public.list_messages(p_conversation uuid, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_member(p_conversation) then raise exception 'not a member of this conversation'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at) from (
    select id, sender_id, body, created_at from public.messages
    where conversation_id = p_conversation and (p_before is null or created_at < p_before)
    order by created_at desc limit 200) x), '[]'::jsonb);
end $$;

create or replace function public.mark_read(p_conversation uuid)
returns void language sql security definer set search_path = public as $$
  update public.conversation_members set last_read_at = now()
  where conversation_id = p_conversation and user_id = auth.uid();
$$;

create or replace function public.unread_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'messages', (select coalesce(sum(cnt), 0)::int from (
      select (select count(*) from public.messages mm where mm.conversation_id = cm.conversation_id and mm.created_at > cm.last_read_at
              and coalesce(mm.sender_id, '00000000-0000-0000-0000-000000000000') <> auth.uid()) as cnt
      from public.conversation_members cm where cm.user_id = auth.uid()) s),
    'notifications', (select count(*)::int from public.notifications where user_id = auth.uid() and read_at is null)
  );
$$;

create or replace function public.list_notifications()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(n order by n.created_at desc), '[]'::jsonb) from (
    select id, kind, title, body, link, read_at, emailed_at, created_at from public.notifications
    where user_id = auth.uid() order by created_at desc limit 100) n;
$$;

create or replace function public.mark_notifications_read()
returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;

-- Simulated email digest: marks unread notifications as "emailed" and returns the digest text.
create or replace function public.email_digest_preview()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); items jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('title', title, 'body', body, 'at', created_at) order by created_at desc), '[]'::jsonb)
    into items from public.notifications where user_id = uid and read_at is null and emailed_at is null;
  update public.notifications set emailed_at = now() where user_id = uid and read_at is null and emailed_at is null;
  return jsonb_build_object('subject', 'Your Cardloft digest (demo – not actually sent)', 'items', items);
end $$;
