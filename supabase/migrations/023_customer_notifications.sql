-- RETURNi: customer notification centre + pop-ups + merchant announcements.
-- Run once in the Supabase SQL Editor, after the earlier migrations (merchants, receipts, BackPay, Prices, Gold Drop).
-- Adds new things only. It does not change existing tables' data, RLS or triggers.
begin;

-- 1. Customer notification preferences (all on by default)
alter table public.customers
  add column if not exists notify_popups boolean not null default true,
  add column if not exists notify_rewards boolean not null default true,
  add column if not exists notify_offers boolean not null default true,
  add column if not exists notify_announcements boolean not null default true;

-- 2. The notification centre itself
create table if not exists public.customer_notifications (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  kind text not null check (kind in
    ('earned', 'receipt', 'entry', 'win', 'winner_announced', 'offer', 'announcement')),
  title text not null,
  detail text,
  amount_cents bigint,
  merchant_id uuid references public.merchants(id),
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  popup_shown_at timestamptz,
  unique (customer_id, dedupe_key) -- the same event can never notify twice
);
create index if not exists customer_notifications_recent
  on public.customer_notifications (customer_id, created_at desc);
create index if not exists customer_notifications_unread
  on public.customer_notifications (customer_id) where read_at is null;

-- The signed-in customer's id, readable without needing direct access to the customers table.
create or replace function public.my_customer_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.customers where profile_id = auth.uid() limit 1
$$;
revoke all on function public.my_customer_id() from public;
grant execute on function public.my_customer_id() to authenticated;

alter table public.customer_notifications enable row level security;
drop policy if exists customer_notifications_own on public.customer_notifications;
create policy customer_notifications_own on public.customer_notifications
  for select to authenticated
  using (customer_id = public.my_customer_id());
revoke all on public.customer_notifications from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.customer_notifications from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.customer_notifications from authenticated;
    grant select on public.customer_notifications to authenticated;
  end if;
end;
$$;

-- 3. Merchant announcements (history + daily limit)
create table if not exists public.merchant_announcements (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id),
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 240),
  sent_count integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.merchant_announcements enable row level security;
drop policy if exists merchant_announcements_members on public.merchant_announcements;
create policy merchant_announcements_members on public.merchant_announcements
  for select to authenticated using (public.is_merchant_member(merchant_id));
revoke all on public.merchant_announcements from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.merchant_announcements from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.merchant_announcements from authenticated;
    grant select on public.merchant_announcements to authenticated;
  end if;
end;
$$;

-- 4. Internal helper: create one notification, respecting the customer's preferences.
create or replace function public.notify_customer(
  p_customer uuid, p_kind text, p_title text, p_detail text,
  p_amount bigint, p_merchant uuid, p_key text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.customers%rowtype;
begin
  select * into c from public.customers where id = p_customer;
  if not found or c.profile_id is null then return; end if; -- only app users have a centre
  -- receipts and prize wins are important, so they are always delivered
  if p_kind in ('earned', 'entry', 'winner_announced') and not c.notify_rewards then return; end if;
  if p_kind = 'offer' and not c.notify_offers then return; end if;
  if p_kind = 'announcement' and not c.notify_announcements then return; end if;
  insert into public.customer_notifications
    (customer_id, kind, title, detail, amount_cents, merchant_id, dedupe_key)
  values (p_customer, p_kind, p_title, p_detail, p_amount, p_merchant, p_key)
  on conflict (customer_id, dedupe_key) do nothing;
end;
$$;
revoke all on function public.notify_customer(uuid, text, text, text, bigint, uuid, text) from public;

-- 5. Triggers that create notifications when things happen

create or replace function public.trg_notify_backpay()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.entry_type = 'earn' and new.amount_cents > 0 then
    perform public.notify_customer(new.customer_id, 'earned', 'You earned BackPay',
      (select name from public.merchants where id = new.merchant_id),
      new.amount_cents, new.merchant_id, 'earn:' || new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_notify_backpay on public.backpay_ledger;
create trigger trg_notify_backpay after insert on public.backpay_ledger
  for each row execute function public.trg_notify_backpay();

create or replace function public.trg_notify_receipt()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_customer(new.customer_id, 'receipt', 'Purchase confirmed',
    (select name from public.merchants where id = new.merchant_id)
      || ' · Receipt ' || coalesce(new.receipt_number, ''),
    new.total_cents, new.merchant_id, 'receipt:' || new.id);
  return new;
end;
$$;
drop trigger if exists trg_notify_receipt on public.receipts;
create trigger trg_notify_receipt after insert on public.receipts
  for each row execute function public.trg_notify_receipt();

create or replace function public.trg_notify_entry()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_customer(new.customer_id, 'entry',
    case when coalesce(to_jsonb(new) ->> 'source', 'purchase') = 'invite'
         then 'Gold Drop entry for your invite' else 'Gold Drop entry awarded' end,
    'You are in this week''s draw', null, null, 'entry:' || new.id);
  return new;
end;
$$;
drop trigger if exists trg_notify_entry on public.gold_drop_entries;
create trigger trg_notify_entry after insert on public.gold_drop_entries
  for each row execute function public.trg_notify_entry();

create or replace function public.trg_notify_winner()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if new.status = 'cancelled' then return new; end if;
  perform public.notify_customer(new.customer_id, 'win',
    'You won ' || coalesce(nullif(trim(new.prize_description), ''), 'a Gold Drop prize') || '!',
    'Gold Drop', null, null, 'win:' || new.id);
  -- everyone else who was in that draw hears that the winner is announced (no name shared)
  for e in
    select distinct customer_id from public.gold_drop_entries
    where gold_drop_id = new.gold_drop_id and customer_id <> new.customer_id
  loop
    perform public.notify_customer(e.customer_id, 'winner_announced',
      'Gold Drop winner announced', 'See this week''s result in Gold Drop',
      null, null, 'winner:' || new.gold_drop_id);
  end loop;
  return new;
end;
$$;
drop trigger if exists trg_notify_winner on public.gold_drop_winners;
create trigger trg_notify_winner after insert on public.gold_drop_winners
  for each row execute function public.trg_notify_winner();

create or replace function public.trg_notify_offer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  -- The offer screen inserts a bare row and then fills it in, so we wait for the filled-in save:
  -- notify when an offer first gets its price, or is switched back on. Edits never re-notify.
  if not new.active or new.returni_price_cents is null
     or (new.ends_at is not null and new.ends_at < now()) then return new; end if;
  if old.active and old.returni_price_cents is not null then return new; end if;
  for e in select distinct customer_id from public.receipts where merchant_id = new.merchant_id loop
    perform public.notify_customer(e.customer_id, 'offer',
      'New RETURNi Price: ' || new.title,
      (select name from public.merchants where id = new.merchant_id),
      null, new.merchant_id, 'offer:' || new.id);
  end loop;
  return new;
end;
$$;
drop trigger if exists trg_notify_offer on public.offers;
create trigger trg_notify_offer after update of active, returni_price_cents on public.offers
  for each row execute function public.trg_notify_offer();

-- 6. Functions the customer app calls (a customer can only reach their own rows)

create or replace function public.my_notifications()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.customers%rowtype;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  select * into c from public.customers where profile_id = auth.uid();
  if not found then return null; end if;
  return jsonb_build_object(
    'customerId', c.id,
    'prefs', jsonb_build_object('popups', c.notify_popups, 'rewards', c.notify_rewards,
                                'offers', c.notify_offers, 'announcements', c.notify_announcements),
    'unread', (select count(*) from public.customer_notifications n
               where n.customer_id = c.id and n.read_at is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'kind', n.kind, 'title', n.title, 'detail', n.detail,
        'amountCents', n.amount_cents, 'at', n.created_at,
        'read', n.read_at is not null, 'popped', n.popup_shown_at is not null,
        'merchantName', (select name from public.merchants m where m.id = n.merchant_id)
      ) order by n.created_at desc)
      from (select * from public.customer_notifications
            where customer_id = c.id order by created_at desc limit 40) n
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  update public.customer_notifications n set read_at = now()
  where n.read_at is null
    and n.customer_id in (select id from public.customers where profile_id = auth.uid())
    and (p_ids is null or n.id = any (p_ids));
end;
$$;

-- Called when a pop-up is shown or dismissed, so it never pops up again (on any device).
create or replace function public.mark_notifications_popped(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  update public.customer_notifications n set popup_shown_at = now()
  where n.popup_shown_at is null and n.id = any (p_ids)
    and n.customer_id in (select id from public.customers where profile_id = auth.uid());
end;
$$;

create or replace function public.set_notification_prefs(
  p_popups boolean, p_rewards boolean, p_offers boolean, p_announcements boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  update public.customers set notify_popups = coalesce(p_popups, notify_popups),
    notify_rewards = coalesce(p_rewards, notify_rewards),
    notify_offers = coalesce(p_offers, notify_offers),
    notify_announcements = coalesce(p_announcements, notify_announcements)
  where profile_id = auth.uid();
end;
$$;

-- 7. Merchant announcements: only an active business, max 2 per rolling 24 hours,
--    sent only to registered customers who have bought from that business.
create or replace function public.post_merchant_announcement(
  p_merchant_id uuid, p_title text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_n integer;
  v_title text := trim(coalesce(p_title, ''));
  v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;
  if not exists (select 1 from public.merchants where id = p_merchant_id and status = 'active') then
    raise exception 'Your business must be approved before sending announcements.';
  end if;
  if char_length(v_title) not between 1 and 80 then raise exception 'Title must be 1 to 80 characters.'; end if;
  if char_length(v_body) not between 1 and 240 then raise exception 'Message must be 1 to 240 characters.'; end if;
  if (select count(*) from public.merchant_announcements
      where merchant_id = p_merchant_id and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'You can send 2 announcements every 24 hours. Please try again later.';
  end if;

  insert into public.merchant_announcements (merchant_id, title, body)
  values (p_merchant_id, v_title, v_body) returning id into v_id;

  insert into public.customer_notifications
    (customer_id, kind, title, detail, merchant_id, dedupe_key)
  select c.id, 'announcement', v_title, v_body, p_merchant_id, 'ann:' || v_id
  from public.customers c
  where c.profile_id is not null and c.notify_announcements
    and c.id in (select customer_id from public.receipts where merchant_id = p_merchant_id)
  on conflict (customer_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count;

  update public.merchant_announcements set sent_count = v_n where id = v_id;
  return jsonb_build_object('id', v_id, 'sent', v_n);
end;
$$;

create or replace function public.merchant_announcements_list(p_merchant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'title', a.title, 'body', a.body, 'sent', a.sent_count, 'at', a.created_at)
      order by a.created_at desc)
    from (select * from public.merchant_announcements
          where merchant_id = p_merchant_id order by created_at desc limit 20) a
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.my_notifications() from public;
revoke all on function public.mark_notifications_read(uuid[]) from public;
revoke all on function public.mark_notifications_popped(uuid[]) from public;
revoke all on function public.set_notification_prefs(boolean, boolean, boolean, boolean) from public;
revoke all on function public.post_merchant_announcement(uuid, text, text) from public;
revoke all on function public.merchant_announcements_list(uuid) from public;
grant execute on function public.my_notifications() to authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
grant execute on function public.mark_notifications_popped(uuid[]) to authenticated;
grant execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.post_merchant_announcement(uuid, text, text) to authenticated;
grant execute on function public.merchant_announcements_list(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.my_notifications() from anon;
    revoke all on function public.mark_notifications_read(uuid[]) from anon;
    revoke all on function public.mark_notifications_popped(uuid[]) from anon;
    revoke all on function public.set_notification_prefs(boolean, boolean, boolean, boolean) from anon;
    revoke all on function public.post_merchant_announcement(uuid, text, text) from anon;
    revoke all on function public.merchant_announcements_list(uuid) from anon;
  end if;
end;
$$;

-- 8. Real-time: let the app hear about new notifications as they are created.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and tablename = 'customer_notifications') then
    alter publication supabase_realtime add table public.customer_notifications;
  end if;
end;
$$;

commit;
