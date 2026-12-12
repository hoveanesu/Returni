-- RETURNi: Super Admin Dashboard - read calls, audited actions, case notes.
-- Run once in the Supabase SQL Editor. Adds new functions and one small notes table.
-- It uses the existing is_admin() check, the existing audit_log table, and does not
-- change any RLS policy. Every admin call refuses anyone who is not an admin.
begin;

-- ---------- helpers ----------
create or replace function public.admin_guard()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Admins only.';
  end if;
end;
$$;

create or replace function public.admin_audit(p_action text, p_entity text, p_id uuid, p_meta jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), p_action, p_entity, p_id, coalesce(p_meta, '{}'::jsonb));
end;
$$;

-- digits-only text for phone searching
create or replace function public.admin_digits(p text)
returns text language sql immutable as $$ select regexp_replace(coalesce(p, ''), '\D', '', 'g') $$;

-- ---------- case notes (append only: nobody can edit or delete them) ----------
create table if not exists public.admin_notes (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('merchant', 'customer', 'transaction', 'backpay', 'offer', 'winner')),
  entity_id uuid not null,
  note text not null check (char_length(note) between 3 and 1000),
  author_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists admin_notes_entity on public.admin_notes (entity_type, entity_id, created_at desc);
alter table public.admin_notes enable row level security;
revoke all on public.admin_notes from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.admin_notes from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on public.admin_notes from authenticated; end if;
end;
$$;

create or replace function public.admin_notes_for(p_entity text, p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'note', n.note, 'at', n.created_at,
      'author', (select coalesce(full_name, 'Admin') from public.profiles where id = n.author_id))
    order by n.created_at desc), '[]'::jsonb)
  from public.admin_notes n where n.entity_type = p_entity and n.entity_id = p_id
$$;

create or replace function public.admin_add_note(p_entity text, p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_guard();
  insert into public.admin_notes (entity_type, entity_id, note, author_id)
  values (p_entity, p_id, trim(p_note), auth.uid());
  perform public.admin_audit('note_added', p_entity, p_id, jsonb_build_object('length', char_length(trim(p_note))));
end;
$$;

-- ---------- the BackPay ledger can never be edited or deleted ----------
create or replace function public.backpay_ledger_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'The BackPay ledger is append-only. Add a correcting entry instead of changing history.';
end;
$$;
drop trigger if exists trg_backpay_ledger_immutable on public.backpay_ledger;
create trigger trg_backpay_ledger_immutable
  before update or delete on public.backpay_ledger
  for each row execute function public.backpay_ledger_immutable();

-- ---------- 1. counters for the menu badges ----------
create or replace function public.admin_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_docs integer := 0;
  v_support integer := 0;
begin
  perform public.admin_guard();
  if to_regclass('public.merchant_documents') is not null then
    execute $q$select count(*) from public.merchant_documents d where d.status = 'submitted'
      and d.uploaded_at = (select max(x.uploaded_at) from public.merchant_documents x
                           where x.merchant_id = d.merchant_id and x.doc_type = d.doc_type)$q$ into v_docs;
  end if;
  if to_regclass('public.merchant_support_requests') is not null then
    execute $q$select count(*) from public.merchant_support_requests where status <> 'resolved'$q$ into v_support;
  end if;
  return jsonb_build_object(
    'pendingMerchants', (select count(*) from public.merchants where status = 'pending'),
    'receiptsToSend', (select count(*) from public.whatsapp_outbox where status = 'pending'),
    'documentsToReview', v_docs,
    'openRequests', v_support);
end;
$$;

-- ---------- 2. overview ----------
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_out bigint;
  v_series jsonb;
  v_recent jsonb;
begin
  perform public.admin_guard();

  select coalesce(sum(public.backpay_balance(p.merchant_id, p.customer_id)), 0) into v_out
  from (select distinct merchant_id, customer_id from public.backpay_ledger
        where entry_type = 'earn' and (expires_at is null or expires_at > now())) p;

  select jsonb_agg(jsonb_build_object(
    'month', to_char(m.m, 'YYYY-MM'),
    'customers', (select count(*) from public.customers c where c.profile_id is not null
                  and date_trunc('month', c.created_at at time zone 'Africa/Harare') = m.m),
    'merchants', (select count(*) from public.merchants x
                  where date_trunc('month', x.created_at at time zone 'Africa/Harare') = m.m),
    'sales', (select count(*) from public.receipts r
              where date_trunc('month', r.purchased_at at time zone 'Africa/Harare') = m.m),
    'valueCents', (select coalesce(sum(r.total_cents), 0) from public.receipts r
                   where date_trunc('month', r.purchased_at at time zone 'Africa/Harare') = m.m),
    'backpayCents', (select coalesce(sum(l.amount_cents), 0) from public.backpay_ledger l
                     where l.entry_type = 'earn'
                       and date_trunc('month', l.created_at at time zone 'Africa/Harare') = m.m)
  ) order by m.m) into v_series
  from (select date_trunc('month', now() at time zone 'Africa/Harare') - (g || ' months')::interval as m
        from generate_series(5, 0, -1) g) m;

  select coalesce(jsonb_agg(x.item order by x.at desc), '[]'::jsonb) into v_recent
  from (
    select * from (
      (select r.purchased_at as at, jsonb_build_object('kind', 'sale', 'at', r.purchased_at,
         'text', mm.name || ' recorded a sale', 'amountCents', r.total_cents) as item
       from public.receipts r join public.merchants mm on mm.id = r.merchant_id
       order by r.purchased_at desc limit 8)
      union all
      (select x.created_at, jsonb_build_object('kind', 'merchant', 'at', x.created_at,
         'text', x.name || ' registered (' || x.status || ')', 'amountCents', null)
       from public.merchants x order by x.created_at desc limit 5)
      union all
      (select d.completed_at, jsonb_build_object('kind', 'redemption', 'at', d.completed_at,
         'text', 'A RETURNi Price was redeemed at ' || mm.name, 'amountCents', d.amount_cents)
       from public.redemptions d join public.merchants mm on mm.id = d.merchant_id
       where d.status = 'completed' and d.completed_at is not null
       order by d.completed_at desc limit 5)
      union all
      (select w.selected_at, jsonb_build_object('kind', 'winner', 'at', w.selected_at,
         'text', 'Gold Drop winner selected', 'amountCents', w.prize_value_cents)
       from public.gold_drop_winners w order by w.selected_at desc limit 3)
    ) u order by u.at desc limit 12
  ) x;

  return jsonb_build_object(
    'customers', (select count(*) from public.customers where profile_id is not null),
    'customersAll', (select count(*) from public.customers),
    'merchantsActive', (select count(*) from public.merchants where status = 'active'),
    'merchantsPending', (select count(*) from public.merchants where status = 'pending'),
    'merchantsAll', (select count(*) from public.merchants),
    'sales', (select count(*) from public.receipts),
    'valueCents', (select coalesce(sum(total_cents), 0) from public.receipts),
    'backpayIssuedCents', (select coalesce(sum(amount_cents), 0) from public.backpay_ledger where entry_type = 'earn'),
    'backpayOutstandingCents', v_out,
    'goldEntries', (select count(*) from public.gold_drop_entries),
    'activeOffers', (select count(*) from public.offers where active and (ends_at is null or ends_at > now())),
    'subscriptionRevenueCents', (select coalesce(sum(amount_cents), 0) from public.subscriptions where status = 'active'),
    'activeSubscriptions', (select count(*) from public.subscriptions where status = 'active'),
    'messagesSent', (select count(*) from public.whatsapp_outbox where status = 'sent'),
    'messagesWaiting', (select count(*) from public.whatsapp_outbox where status = 'pending'),
    'series', coalesce(v_series, '[]'::jsonb),
    'recent', v_recent);
end;
$$;

-- ---------- 3. merchants ----------
create or replace function public.admin_merchants(
  p_search text default null, p_status text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q text := lower(trim(coalesce(p_search, '')));
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'total', (select count(*) from public.merchants m
              where (p_status is null or p_status = '' or m.status = p_status)
                and (q = '' or position(q in lower(m.name)) > 0 or position(q in lower(coalesce(m.email, ''))) > 0
                     or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(m.phone)) > 0))),
    'rows', coalesce((
      select jsonb_agg(rw order by (rw ->> 'createdAt') desc) from (
        select jsonb_build_object(
          'id', m.id, 'name', m.name, 'category', m.business_type, 'status', m.status,
          'phone', m.phone, 'email', m.email, 'createdAt', m.created_at,
          'ownerName', (select full_name from public.profiles where id = m.owner_id),
          'sales', (select count(*) from public.receipts r where r.merchant_id = m.id),
          'valueCents', (select coalesce(sum(total_cents), 0) from public.receipts r where r.merchant_id = m.id),
          'customers', (select count(distinct customer_id) from public.receipts r where r.merchant_id = m.id),
          'lastSaleAt', (select max(purchased_at) from public.receipts r where r.merchant_id = m.id),
          'plan', (select plan_name || ' (' || status || ')' from public.subscriptions s
                   where s.merchant_id = m.id order by created_at desc limit 1)
        ) as rw
        from public.merchants m
        where (p_status is null or p_status = '' or m.status = p_status)
          and (q = '' or position(q in lower(m.name)) > 0 or position(q in lower(coalesce(m.email, ''))) > 0
               or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(m.phone)) > 0))
        order by m.created_at desc limit lim offset greatest(coalesce(p_offset, 0), 0)
      ) t), '[]'::jsonb));
end;
$$;

create or replace function public.admin_merchant_detail(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  m public.merchants%rowtype;
  v_docs jsonb := '[]'::jsonb;
  v_liab bigint;
begin
  perform public.admin_guard();
  select * into m from public.merchants where id = p_id;
  if not found then raise exception 'Merchant not found.'; end if;
  if to_regclass('public.merchant_documents') is not null then
    execute $q$select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'type', d.doc_type, 'fileName', d.file_name,
      'path', d.storage_path, 'status', d.status, 'note', d.review_note, 'at', d.uploaded_at) order by d.uploaded_at desc), '[]'::jsonb)
      from (select distinct on (doc_type) * from public.merchant_documents where merchant_id = $1
            order by doc_type, uploaded_at desc) d$q$ into v_docs using p_id;
  end if;
  select coalesce(sum(public.backpay_balance(m.id, c.customer_id)), 0) into v_liab
  from (select distinct customer_id from public.backpay_ledger where merchant_id = m.id) c;
  return jsonb_build_object(
    'id', m.id, 'name', m.name, 'category', m.business_type, 'status', m.status,
    'phone', m.phone, 'whatsapp', m.whatsapp, 'email', m.email, 'address', m.address,
    'createdAt', m.created_at, 'backpayRateBps', m.backpay_rate_bps, 'backpayExpiryDays', m.backpay_expiry_days,
    'ownerName', (select full_name from public.profiles where id = m.owner_id),
    'ownerPhone', (select phone from public.profiles where id = m.owner_id),
    'subscription', (select jsonb_build_object('plan', s.plan_name, 'status', s.status, 'amountCents', s.amount_cents,
                       'currency', s.currency, 'endsAt', s.ends_at)
                     from public.subscriptions s where s.merchant_id = m.id order by s.created_at desc limit 1),
    'documents', v_docs,
    'stats', jsonb_build_object(
      'sales', (select count(*) from public.receipts where merchant_id = m.id),
      'salesCents', (select coalesce(sum(total_cents), 0) from public.receipts where merchant_id = m.id),
      'sales30', (select count(*) from public.receipts where merchant_id = m.id and purchased_at > now() - interval '30 days'),
      'sales30Cents', (select coalesce(sum(total_cents), 0) from public.receipts where merchant_id = m.id and purchased_at > now() - interval '30 days'),
      'customers', (select count(distinct customer_id) from public.receipts where merchant_id = m.id),
      'returning', (select count(*) from (select customer_id from public.receipts where merchant_id = m.id
                    group by customer_id having count(*) > 1) x),
      'backpayIssuedCents', (select coalesce(sum(amount_cents), 0) from public.backpay_ledger where merchant_id = m.id and entry_type = 'earn'),
      'backpayLiabilityCents', v_liab,
      'activeOffers', (select count(*) from public.offers where merchant_id = m.id and active and (ends_at is null or ends_at > now())),
      'redemptions', (select count(*) from public.redemptions where merchant_id = m.id and status = 'completed')),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'receiptNo', r.receipt_number,
                'totalCents', r.total_cents, 'at', r.purchased_at) order by r.purchased_at desc)
              from (select * from public.receipts where merchant_id = m.id order by purchased_at desc limit 10) r), '[]'::jsonb),
    'notes', public.admin_notes_for('merchant', m.id));
end;
$$;

create or replace function public.admin_set_merchant_status(p_id uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  cur text;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform public.admin_guard();
  select status into cur from public.merchants where id = p_id for update;
  if cur is null then raise exception 'Merchant not found.'; end if;
  if not ((cur = 'pending' and p_status in ('active', 'closed'))
       or (cur = 'active' and p_status = 'suspended')
       or (cur = 'suspended' and p_status in ('active', 'closed'))) then
    raise exception 'A merchant that is % cannot be changed to %.', cur, p_status;
  end if;
  if p_status in ('closed', 'suspended') and (v_reason is null or char_length(v_reason) < 5) then
    raise exception 'Please give a reason (at least 5 characters).';
  end if;
  update public.merchants set status = p_status, updated_at = now() where id = p_id;
  perform public.admin_audit('merchant_' || p_status, 'merchant', p_id,
    jsonb_build_object('from', cur, 'to', p_status, 'reason', v_reason));
end;
$$;

-- ---------- 4. customers ----------
create or replace function public.admin_customers(
  p_search text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q text := lower(trim(coalesce(p_search, '')));
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'total', (select count(*) from public.customers c
              where q = '' or position(q in lower(coalesce(c.full_name, ''))) > 0
                 or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(c.phone)) > 0)),
    'rows', coalesce((
      select jsonb_agg(rw order by (rw ->> 'createdAt') desc) from (
        select jsonb_build_object(
          'id', c.id, 'name', coalesce(c.full_name, 'Customer'), 'phone', c.phone,
          'registered', c.profile_id is not null, 'createdAt', c.created_at,
          'purchases', (select count(*) from public.receipts r where r.customer_id = c.id),
          'spendCents', (select coalesce(sum(total_cents), 0) from public.receipts r where r.customer_id = c.id),
          'lastPurchaseAt', (select max(purchased_at) from public.receipts r where r.customer_id = c.id)) as rw
        from public.customers c
        where q = '' or position(q in lower(coalesce(c.full_name, ''))) > 0
           or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(c.phone)) > 0)
        order by c.created_at desc limit lim offset greatest(coalesce(p_offset, 0), 0)
      ) t), '[]'::jsonb));
end;
$$;

-- Never returns passwords, tokens or sign-in details.
create or replace function public.admin_customer_detail(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.customers%rowtype;
begin
  perform public.admin_guard();
  select * into c from public.customers where id = p_id;
  if not found then raise exception 'Customer not found.'; end if;
  return jsonb_build_object(
    'id', c.id, 'name', coalesce(c.full_name, 'Customer'), 'phone', c.phone,
    'registered', c.profile_id is not null, 'createdAt', c.created_at,
    'whatsappOptIn', c.whatsapp_opt_in, 'marketingOptIn', c.marketing_opt_in,
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'receiptNo', r.receipt_number,
        'merchant', mm.name, 'totalCents', r.total_cents, 'at', r.purchased_at) order by r.purchased_at desc)
      from (select * from public.receipts where customer_id = c.id order by purchased_at desc limit 50) r
      join public.merchants mm on mm.id = r.merchant_id), '[]'::jsonb),
    'balances', coalesce((select jsonb_agg(jsonb_build_object('merchant', mm.name,
        'balanceCents', public.backpay_balance(mm.id, c.id),
        'earnedCents', (select coalesce(sum(amount_cents), 0) from public.backpay_ledger l where l.merchant_id = mm.id and l.customer_id = c.id and l.entry_type = 'earn'),
        'usedCents', (select coalesce(-sum(amount_cents), 0) from public.backpay_ledger l where l.merchant_id = mm.id and l.customer_id = c.id and l.entry_type in ('redeem', 'reverse'))))
      from public.merchants mm where exists (select 1 from public.backpay_ledger l where l.merchant_id = mm.id and l.customer_id = c.id)), '[]'::jsonb),
    'ledger', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'type', l.entry_type, 'amountCents', l.amount_cents,
        'merchant', mm.name, 'description', l.description, 'at', l.created_at, 'expiresAt', l.expires_at) order by l.created_at desc)
      from (select * from public.backpay_ledger where customer_id = c.id order by created_at desc limit 100) l
      join public.merchants mm on mm.id = l.merchant_id), '[]'::jsonb),
    'goldEntries', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'at', g.created_at, 'drawAt', d.draw_at,
        'source', coalesce(to_jsonb(g) ->> 'source', 'purchase'),
        'status', case when g.receipt_id is not null and exists (select 1 from public.backpay_ledger v where v.receipt_id = g.receipt_id and v.entry_type = 'reverse') then 'Void'
                       when c.profile_id is null then 'Held' else 'Confirmed' end) order by g.created_at desc)
      from (select * from public.gold_drop_entries where customer_id = c.id order by created_at desc limit 50) g
      join public.gold_drops d on d.id = g.gold_drop_id), '[]'::jsonb),
    'wins', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'prize', w.prize_description, 'status', w.status, 'at', w.selected_at) order by w.selected_at desc)
      from public.gold_drop_winners w where w.customer_id = c.id), '[]'::jsonb),
    'consents', coalesce((select jsonb_agg(jsonb_build_object('channel', x.channel, 'purpose', x.purpose, 'consented', x.consented, 'source', x.source, 'at', x.captured_at) order by x.captured_at desc)
      from (select * from public.customer_consents where customer_id = c.id order by captured_at desc limit 20) x), '[]'::jsonb),
    'notes', public.admin_notes_for('customer', c.id));
end;
$$;

-- ---------- 5. transactions ----------
create or replace function public.admin_transactions(
  p_search text default null, p_merchant uuid default null, p_from date default null, p_to date default null,
  p_status text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q text := lower(trim(coalesce(p_search, '')));
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'total', (select count(*) from public.receipts r join public.customers c on c.id = r.customer_id
      where (p_merchant is null or r.merchant_id = p_merchant)
        and (p_from is null or (r.purchased_at at time zone 'Africa/Harare')::date >= p_from)
        and (p_to is null or (r.purchased_at at time zone 'Africa/Harare')::date <= p_to)
        and (q = '' or position(q in lower(coalesce(r.receipt_number, ''))) > 0 or position(q in lower(coalesce(c.full_name, ''))) > 0
             or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(c.phone)) > 0))
        and (p_status is null or p_status = ''
             or (p_status = 'Reversed') = exists (select 1 from public.backpay_ledger v where v.receipt_id = r.id and v.entry_type = 'reverse'))),
    'rows', coalesce((
      select jsonb_agg(rw order by (rw ->> 'at') desc) from (
        select jsonb_build_object(
          'id', r.id, 'receiptNo', r.receipt_number, 'merchant', mm.name, 'merchantId', mm.id,
          'customer', coalesce(c.full_name, 'Customer'), 'phone', c.phone,
          'totalCents', r.total_cents, 'at', r.purchased_at,
          'earnedCents', coalesce((select sum(amount_cents) from public.backpay_ledger l where l.receipt_id = r.id and l.entry_type = 'earn'), 0),
          'goldDrop', case when not exists (select 1 from public.gold_drop_entries g where g.receipt_id = r.id) then 'none'
                           when exists (select 1 from public.backpay_ledger v where v.receipt_id = r.id and v.entry_type = 'reverse') then 'void'
                           when c.profile_id is null then 'held' else 'confirmed' end,
          'receiptStatus', coalesce((select o.status from public.whatsapp_outbox o where o.payload ->> 'receiptId' = r.id::text
                                     order by o.created_at desc limit 1), 'none'),
          'status', case when exists (select 1 from public.backpay_ledger v where v.receipt_id = r.id and v.entry_type = 'reverse') then 'Reversed' else 'Completed' end
        ) as rw
        from public.receipts r
        join public.customers c on c.id = r.customer_id
        join public.merchants mm on mm.id = r.merchant_id
        where (p_merchant is null or r.merchant_id = p_merchant)
          and (p_from is null or (r.purchased_at at time zone 'Africa/Harare')::date >= p_from)
          and (p_to is null or (r.purchased_at at time zone 'Africa/Harare')::date <= p_to)
          and (q = '' or position(q in lower(coalesce(r.receipt_number, ''))) > 0 or position(q in lower(coalesce(c.full_name, ''))) > 0
               or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(c.phone)) > 0))
          and (p_status is null or p_status = ''
               or (p_status = 'Reversed') = exists (select 1 from public.backpay_ledger v where v.receipt_id = r.id and v.entry_type = 'reverse'))
        order by r.purchased_at desc limit lim offset greatest(coalesce(p_offset, 0), 0)
      ) t), '[]'::jsonb));
end;
$$;

create or replace function public.admin_transaction_detail(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.receipts%rowtype;
begin
  perform public.admin_guard();
  select * into r from public.receipts where id = p_id;
  if not found then raise exception 'Transaction not found.'; end if;
  return jsonb_build_object(
    'id', r.id, 'receiptNo', r.receipt_number, 'reference', r.idempotency_key, 'totalCents', r.total_cents,
    'at', r.purchased_at, 'recordedAt', r.created_at,
    'merchant', (select name from public.merchants where id = r.merchant_id),
    'customer', (select coalesce(full_name, 'Customer') from public.customers where id = r.customer_id),
    'customerId', r.customer_id,
    'phone', (select phone from public.customers where id = r.customer_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.quantity, 'unitCents', i.unit_price_cents) order by i.created_at, i.id)
                       from public.receipt_items i where i.receipt_id = r.id), '[]'::jsonb),
    'ledger', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'type', l.entry_type, 'amountCents', l.amount_cents, 'description', l.description, 'at', l.created_at) order by l.created_at)
                        from public.backpay_ledger l where l.receipt_id = r.id), '[]'::jsonb),
    'redemptions', coalesce((select jsonb_agg(jsonb_build_object('code', d.redemption_code, 'amountCents', d.amount_cents, 'status', d.status))
                             from public.redemptions d where d.receipt_id = r.id), '[]'::jsonb),
    'goldEntries', (select count(*) from public.gold_drop_entries g where g.receipt_id = r.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('status', o.status, 'skipReason', o.skip_reason, 'createdAt', o.created_at, 'sentAt', o.sent_at) order by o.created_at desc)
                          from public.whatsapp_outbox o where o.payload ->> 'receiptId' = r.id::text), '[]'::jsonb),
    'notes', public.admin_notes_for('transaction', r.id));
end;
$$;

-- ---------- 6. BackPay ----------
create or replace function public.admin_backpay_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_net bigint;
  v_out bigint;
begin
  perform public.admin_guard();
  select coalesce(sum(amount_cents), 0) into v_net from public.backpay_ledger where entry_type <> 'expire';
  return jsonb_build_object(
    'merchants', coalesce((
      select jsonb_agg(rw order by (rw ->> 'liabilityCents')::bigint desc) from (
        select jsonb_build_object('id', m.id, 'name', m.name,
          'issuedCents', coalesce(sum(l.amount_cents) filter (where l.entry_type = 'earn'), 0),
          'redeemedCents', coalesce(-sum(l.amount_cents) filter (where l.entry_type = 'redeem'), 0),
          'reversedCents', coalesce(-sum(l.amount_cents) filter (where l.entry_type = 'reverse'), 0),
          'liabilityCents', (select coalesce(sum(public.backpay_balance(m.id, x.customer_id)), 0)
                             from (select distinct customer_id from public.backpay_ledger where merchant_id = m.id) x)) as rw
        from public.merchants m join public.backpay_ledger l on l.merchant_id = m.id
        group by m.id, m.name) t), '[]'::jsonb),
    'netLedgerCents', v_net,
    'issuedCents', (select coalesce(sum(amount_cents), 0) from public.backpay_ledger where entry_type = 'earn'),
    'redeemedCents', (select coalesce(-sum(amount_cents), 0) from public.backpay_ledger where entry_type = 'redeem'),
    'reversedCents', (select coalesce(-sum(amount_cents), 0) from public.backpay_ledger where entry_type = 'reverse'),
    'checks', jsonb_build_object(
      'negativeBalances', (select count(*) from (select distinct merchant_id, customer_id from public.backpay_ledger) p
                           where public.backpay_balance(p.merchant_id, p.customer_id) < 0),
      'salesWithoutEarn', (select count(*) from public.receipts r join public.merchants m on m.id = r.merchant_id
                           where m.backpay_rate_bps > 0 and r.total_cents * m.backpay_rate_bps / 10000 >= 1
                             and not exists (select 1 from public.backpay_ledger l where l.receipt_id = r.id and l.entry_type = 'earn')),
      'redemptionsWithoutLedger', (select count(*) from public.redemptions d where d.status = 'completed' and d.ledger_entry_id is null),
      'entriesOnClosedMerchants', (select count(*) from public.backpay_ledger l join public.merchants m on m.id = l.merchant_id where m.status = 'closed')));
end;
$$;

create or replace function public.admin_backpay_totals()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_out bigint;
  v_net bigint;
begin
  perform public.admin_guard();
  select coalesce(sum(public.backpay_balance(p.merchant_id, p.customer_id)), 0) into v_out
  from (select distinct merchant_id, customer_id from public.backpay_ledger) p;
  select coalesce(sum(amount_cents), 0) into v_net from public.backpay_ledger where entry_type <> 'expire';
  -- Expired is derived: what the ledger still holds minus what can still be spent
  return jsonb_build_object('outstandingCents', v_out, 'expiredCents', greatest(v_net - v_out, 0));
end;
$$;

create or replace function public.admin_backpay_ledger(
  p_type text default null, p_merchant uuid default null, p_search text default null,
  p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q text := lower(trim(coalesce(p_search, '')));
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'total', (select count(*) from public.backpay_ledger l join public.customers c on c.id = l.customer_id
      where (p_type is null or p_type = '' or l.entry_type = p_type) and (p_merchant is null or l.merchant_id = p_merchant)
        and (q = '' or position(q in lower(coalesce(c.full_name, ''))) > 0
             or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(c.phone)) > 0))),
    'rows', coalesce((
      select jsonb_agg(rw order by (rw ->> 'at') desc) from (
        select jsonb_build_object('id', l.id, 'type', l.entry_type, 'amountCents', l.amount_cents, 'merchant', mm.name,
          'customer', coalesce(c.full_name, 'Customer'), 'customerId', c.id, 'phone', c.phone,
          'receiptNo', (select receipt_number from public.receipts where id = l.receipt_id), 'receiptId', l.receipt_id,
          'description', l.description, 'at', l.created_at, 'expiresAt', l.expires_at) as rw
        from public.backpay_ledger l
        join public.customers c on c.id = l.customer_id
        join public.merchants mm on mm.id = l.merchant_id
        where (p_type is null or p_type = '' or l.entry_type = p_type) and (p_merchant is null or l.merchant_id = p_merchant)
          and (q = '' or position(q in lower(coalesce(c.full_name, ''))) > 0
               or (public.admin_digits(q) <> '' and position(public.admin_digits(q) in public.admin_digits(c.phone)) > 0))
        order by l.created_at desc limit lim offset greatest(coalesce(p_offset, 0), 0)
      ) t), '[]'::jsonb));
end;
$$;

-- ---------- 7. Gold Drop ----------
create or replace function public.admin_gold_drop_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'draws', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'name', d.name, 'status', d.status, 'startsAt', d.starts_at, 'drawAt', d.draw_at,
        'entries', (select count(*) from public.gold_drop_entries g where g.gold_drop_id = d.id),
        'eligible', (select count(*) from public.gold_drop_entries g join public.customers c on c.id = g.customer_id
                     where g.gold_drop_id = d.id and c.profile_id is not null
                       and not (g.receipt_id is not null and exists (select 1 from public.backpay_ledger v where v.receipt_id = g.receipt_id and v.entry_type = 'reverse'))),
        'held', (select count(*) from public.gold_drop_entries g join public.customers c on c.id = g.customer_id
                 where g.gold_drop_id = d.id and c.profile_id is null),
        'drawable', d.status = 'active' and d.draw_at is not null and d.draw_at <= now()
                    and not exists (select 1 from public.gold_drop_winners w where w.gold_drop_id = d.id),
        'winners', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'customerId', w.customer_id,
            'customer', coalesce(c.full_name, 'Customer'), 'phone', c.phone, 'prize', w.prize_description,
            'prizeCents', w.prize_value_cents, 'status', w.status, 'at', w.selected_at))
          from public.gold_drop_winners w join public.customers c on c.id = w.customer_id where w.gold_drop_id = d.id), '[]'::jsonb)
      ) order by d.draw_at desc)
      from (select * from public.gold_drops order by draw_at desc nulls last limit 30) d), '[]'::jsonb));
end;
$$;

-- The winner is chosen by the database from confirmed entries only. The admin cannot
-- pick, repeat or undo a draw. Every draw is written to the audit log.
create or replace function public.admin_run_gold_draw(p_drop_id uuid, p_prize text, p_prize_cents bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.gold_drops%rowtype;
  v_prize text := trim(coalesce(p_prize, ''));
  v_entry uuid;
  v_customer uuid;
  v_count integer;
  v_winner uuid;
begin
  perform public.admin_guard();
  select * into d from public.gold_drops where id = p_drop_id for update;
  if not found then raise exception 'Draw not found.'; end if;
  if d.status <> 'active' then raise exception 'This draw is not open (status: %).', d.status; end if;
  if d.draw_at is null or d.draw_at > now() then raise exception 'The draw time has not arrived yet.'; end if;
  if exists (select 1 from public.gold_drop_winners where gold_drop_id = d.id) then
    raise exception 'A winner has already been selected for this draw.';
  end if;
  if char_length(v_prize) not between 2 and 120 then raise exception 'Describe the prize (2 to 120 characters).'; end if;
  if p_prize_cents is not null and p_prize_cents < 0 then raise exception 'The prize value cannot be negative.'; end if;

  select count(*) into v_count from public.gold_drop_entries g
  join public.customers c on c.id = g.customer_id
  where g.gold_drop_id = d.id and c.profile_id is not null
    and not (g.receipt_id is not null and exists (select 1 from public.backpay_ledger v where v.receipt_id = g.receipt_id and v.entry_type = 'reverse'));
  if v_count = 0 then raise exception 'There are no confirmed entries in this draw.'; end if;

  select g.id, g.customer_id into v_entry, v_customer from public.gold_drop_entries g
  join public.customers c on c.id = g.customer_id
  where g.gold_drop_id = d.id and c.profile_id is not null
    and not (g.receipt_id is not null and exists (select 1 from public.backpay_ledger v where v.receipt_id = g.receipt_id and v.entry_type = 'reverse'))
  order by gen_random_uuid() limit 1;

  insert into public.gold_drop_winners (gold_drop_id, customer_id, prize_description, prize_value_cents)
  values (d.id, v_customer, v_prize, p_prize_cents) returning id into v_winner;
  update public.gold_drops set status = 'completed' where id = d.id;
  perform public.admin_audit('gold_drop_draw', 'gold_drop', d.id,
    jsonb_build_object('winnerId', v_winner, 'entryId', v_entry, 'eligibleEntries', v_count, 'prize', v_prize, 'prizeCents', p_prize_cents));
  return jsonb_build_object('winnerId', v_winner, 'eligibleEntries', v_count);
end;
$$;

create or replace function public.admin_set_winner_status(p_winner uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  cur text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.admin_guard();
  select status into cur from public.gold_drop_winners where id = p_winner for update;
  if cur is null then raise exception 'Winner record not found.'; end if;
  if not ((cur = 'selected' and p_status in ('notified', 'cancelled'))
       or (cur = 'notified' and p_status in ('claimed', 'cancelled'))
       or (cur = 'claimed' and p_status in ('paid', 'cancelled'))) then
    raise exception 'A winner marked % cannot be changed to %.', cur, p_status;
  end if;
  if p_status = 'cancelled' and (v_note is null or char_length(v_note) < 5) then
    raise exception 'Please give a reason for cancelling (at least 5 characters).';
  end if;
  update public.gold_drop_winners set status = p_status where id = p_winner;
  perform public.admin_audit('winner_' || p_status, 'winner', p_winner, jsonb_build_object('from', cur, 'to', p_status, 'note', v_note));
  if v_note is not null then
    insert into public.admin_notes (entity_type, entity_id, note, author_id) values ('winner', p_winner, v_note, auth.uid());
  end if;
end;
$$;

-- ---------- 8. RETURNi Prices ----------
create or replace function public.admin_offers(
  p_filter text default null, p_search text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q text := lower(trim(coalesce(p_search, '')));
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'summary', jsonb_build_object(
      'active', (select count(*) from public.offers where active and (ends_at is null or ends_at > now())),
      'expired', (select count(*) from public.offers where ends_at is not null and ends_at <= now()),
      'switchedOff', (select count(*) from public.offers where not active),
      'redemptions', (select count(*) from public.redemptions where status = 'completed'),
      'redeemedCents', (select coalesce(sum(amount_cents), 0) from public.redemptions where status = 'completed')),
    'rows', coalesce((
      select jsonb_agg(rw order by (rw ->> 'createdAt') desc) from (
        select jsonb_build_object('id', o.id, 'title', o.title, 'merchant', mm.name, 'active', o.active,
          'standardCents', o.regular_price_cents, 'returniCents', o.returni_price_cents, 'backpayCents', o.backpay_required_cents,
          'startsAt', o.starts_at, 'endsAt', o.ends_at, 'createdAt', o.created_at,
          'state', case when not o.active then 'Off' when o.ends_at is not null and o.ends_at <= now() then 'Expired' else 'Active' end,
          'redemptions', (select count(*) from public.redemptions d where d.offer_id = o.id and d.status = 'completed'),
          'notes', public.admin_notes_for('offer', o.id)) as rw
        from public.offers o join public.merchants mm on mm.id = o.merchant_id
        where (q = '' or position(q in lower(o.title)) > 0 or position(q in lower(mm.name)) > 0)
          and (coalesce(p_filter, '') = ''
               or (p_filter = 'active' and o.active and (o.ends_at is null or o.ends_at > now()))
               or (p_filter = 'expired' and o.ends_at is not null and o.ends_at <= now())
               or (p_filter = 'off' and not o.active))
        order by o.created_at desc limit lim offset greatest(coalesce(p_offset, 0), 0)
      ) t), '[]'::jsonb),
    'recentRedemptions', coalesce((
      select jsonb_agg(jsonb_build_object('code', d.redemption_code, 'merchant', mm.name, 'offer', coalesce(o.title, 'Offer'),
        'customer', coalesce(c.full_name, 'Customer'), 'amountCents', d.amount_cents, 'status', d.status, 'at', d.created_at) order by d.created_at desc)
      from (select * from public.redemptions order by created_at desc limit 30) d
      join public.merchants mm on mm.id = d.merchant_id
      join public.customers c on c.id = d.customer_id
      left join public.offers o on o.id = d.offer_id), '[]'::jsonb));
end;
$$;

create or replace function public.admin_set_offer_active(p_id uuid, p_active boolean, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
begin
  perform public.admin_guard();
  if char_length(v_reason) < 5 then raise exception 'Please give a reason (at least 5 characters).'; end if;
  update public.offers set active = p_active where id = p_id;
  if not found then raise exception 'Offer not found.'; end if;
  perform public.admin_audit(case when p_active then 'offer_switched_on' else 'offer_switched_off' end, 'offer', p_id,
    jsonb_build_object('reason', v_reason));
  insert into public.admin_notes (entity_type, entity_id, note, author_id) values ('offer', p_id, v_reason, auth.uid());
end;
$$;

-- ---------- 9. WhatsApp ----------
create or replace function public.admin_whatsapp_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_notif jsonb := '[]'::jsonb;
begin
  perform public.admin_guard();
  if to_regclass('public.customer_notifications') is not null then
    execute $q$select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'total', total, 'unread', unread)), '[]'::jsonb)
      from (select kind, count(*) as total, count(*) filter (where read_at is null) as unread
            from public.customer_notifications group by kind order by kind) x$q$ into v_notif;
  end if;
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'sent', (select count(*) from public.whatsapp_outbox where status = 'sent'),
      'pending', (select count(*) from public.whatsapp_outbox where status = 'pending'),
      'skipped', (select count(*) from public.whatsapp_outbox where status = 'skipped'),
      'sent7', (select count(*) from public.whatsapp_outbox where status = 'sent' and sent_at > now() - interval '7 days')),
    'skipReasons', coalesce((select jsonb_agg(jsonb_build_object('reason', coalesce(skip_reason, 'No reason recorded'), 'n', n) order by n desc)
      from (select skip_reason, count(*) as n from public.whatsapp_outbox where status = 'skipped' group by skip_reason) s), '[]'::jsonb),
    'outbox', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'status', o.status, 'reason', o.skip_reason, 'phone', o.phone,
        'receiptNo', o.payload ->> 'receiptNo', 'merchant', o.payload ->> 'merchantName', 'createdAt', o.created_at, 'sentAt', o.sent_at) order by o.created_at desc)
      from (select * from public.whatsapp_outbox order by created_at desc limit 100) o), '[]'::jsonb),
    'consents', coalesce((select jsonb_agg(jsonb_build_object('customer', coalesce(c.full_name, 'Customer'), 'phone', c.phone, 'channel', x.channel,
        'purpose', x.purpose, 'consented', x.consented, 'source', x.source, 'at', x.captured_at) order by x.captured_at desc)
      from (select * from public.customer_consents where channel = 'whatsapp' order by captured_at desc limit 100) x
      join public.customers c on c.id = x.customer_id), '[]'::jsonb),
    'consentTotals', jsonb_build_object(
      'optedIn', (select count(distinct customer_id) from public.customer_consents x where channel = 'whatsapp' and consented
                  and captured_at = (select max(captured_at) from public.customer_consents y where y.customer_id = x.customer_id and y.channel = 'whatsapp' and y.purpose = x.purpose)),
      'stopped', (select count(distinct customer_id) from public.customer_consents x where channel = 'whatsapp' and not consented
                  and captured_at = (select max(captured_at) from public.customer_consents y where y.customer_id = x.customer_id and y.channel = 'whatsapp' and y.purpose = x.purpose))),
    'notifications', v_notif);
end;
$$;

-- ---------- 10. audit trail ----------
create or replace function public.admin_audit_list(p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'total', (select count(*) from public.audit_log),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'entityType', a.entity_type, 'entityId', a.entity_id,
        'actor', (select coalesce(full_name, 'Admin') from public.profiles where id = a.actor_id), 'metadata', a.metadata, 'at', a.created_at) order by a.created_at desc)
      from (select * from public.audit_log order by created_at desc
            limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) a), '[]'::jsonb));
end;
$$;


-- ---------- 11. merchant support requests (from My Business > Help & Support) ----------
create or replace function public.admin_support_requests(p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
begin
  perform public.admin_guard();
  if to_regclass('public.merchant_support_requests') is not null then
    execute $q$select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'merchant', m.name, 'merchantId', m.id, 'category', r.category,
        'message', r.message, 'status', r.status, 'at', r.created_at,
        'from', (select coalesce(full_name, 'Merchant') from public.profiles where id = r.profile_id)) order by r.created_at desc), '[]'::jsonb)
      from (select * from public.merchant_support_requests
            where ($1 is null or $1 = '' or status = $1) order by created_at desc limit 100) r
      join public.merchants m on m.id = r.merchant_id$q$ into v using p_status;
  end if;
  return v;
end;
$$;

create or replace function public.admin_set_support_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_guard();
  if p_status not in ('open', 'in_progress', 'resolved') then raise exception 'Unknown status.'; end if;
  if to_regclass('public.merchant_support_requests') is null then raise exception 'Support requests are not set up.'; end if;
  execute 'update public.merchant_support_requests set status = $1 where id = $2' using p_status, p_id;
  perform public.admin_audit('support_' || p_status, 'support_request', p_id, '{}'::jsonb);
end;
$$;

-- ---------- permissions: signed-in users may call these; each one checks is_admin() itself ----------
do $$
declare
  f text;
begin
  foreach f in array array[
    'admin_counts()', 'admin_overview()', 'admin_merchants(text,text,integer,integer)', 'admin_merchant_detail(uuid)',
    'admin_set_merchant_status(uuid,text,text)', 'admin_customers(text,integer,integer)', 'admin_customer_detail(uuid)',
    'admin_transactions(text,uuid,date,date,text,integer,integer)', 'admin_transaction_detail(uuid)',
    'admin_backpay_overview()', 'admin_backpay_totals()', 'admin_backpay_ledger(text,uuid,text,integer,integer)',
    'admin_gold_drop_overview()', 'admin_run_gold_draw(uuid,text,bigint)', 'admin_set_winner_status(uuid,text,text)',
    'admin_offers(text,text,integer,integer)', 'admin_set_offer_active(uuid,boolean,text)',
    'admin_whatsapp_overview()', 'admin_audit_list(integer,integer)', 'admin_add_note(text,uuid,text)',
    'admin_support_requests(text)', 'admin_set_support_status(uuid,text)']
  loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function public.%s from anon', f);
    end if;
  end loop;
  -- internal helpers are not callable from the app at all
  foreach f in array array['admin_guard()', 'admin_audit(text,text,uuid,jsonb)', 'admin_notes_for(text,uuid)', 'admin_digits(text)']
  loop
    execute format('revoke all on function public.%s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function public.%s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function public.%s from authenticated', f);
    end if;
  end loop;
end;
$$;

commit;
