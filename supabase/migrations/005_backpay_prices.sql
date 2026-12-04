-- RETURNi migration 005: BackPay settings, RETURNi Price offers and redemption.
-- Run after 004. Safe to run again.

begin;

alter table public.offers
  add column if not exists category text,
  add column if not exists eligibility text not null default 'All customers'
    check (eligibility in ('All customers', 'Registered customers only', 'Frequent customers (10+ purchases)')),
  add column if not exists redemption_limit integer check (redemption_limit >= 1);

alter table public.redemptions
  add column if not exists receipt_id uuid references public.receipts(id);

-- Balance at a point in time. Spending uses the oldest unexpired BackPay first,
-- so expiry never pushes a balance below zero. Internal use only.
create or replace function public.backpay_balance(
  p_merchant_id uuid, p_customer_id uuid, p_at timestamptz default now()
)
returns bigint
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  e record;
  amounts bigint[] := '{}';
  expiries timestamptz[] := '{}';
  need bigint;
  take bigint;
  total bigint := 0;
  i integer;
begin
  for e in
    select amount_cents, expires_at, created_at from public.backpay_ledger
    where merchant_id = p_merchant_id and customer_id = p_customer_id
      and created_at <= p_at and entry_type <> 'expire'
    order by created_at, (amount_cents > 0), id
  loop
    if e.amount_cents > 0 then
      amounts := amounts || e.amount_cents;
      expiries := expiries || coalesce(e.expires_at, 'infinity'::timestamptz);
    else
      need := -e.amount_cents;
      for i in 1 .. cardinality(amounts) loop
        exit when need = 0;
        if expiries[i] > e.created_at and amounts[i] > 0 then
          take := least(amounts[i], need);
          amounts[i] := amounts[i] - take;
          need := need - take;
        end if;
      end loop;
    end if;
  end loop;

  for i in 1 .. cardinality(amounts) loop
    if expiries[i] > p_at then total := total + amounts[i]; end if;
  end loop;
  return total;
end;
$$;

create or replace function public.update_backpay_settings(
  p_merchant_id uuid, p_rate_bps integer, p_expiry_days integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.merchants where id = p_merchant_id and owner_id = auth.uid()
  ) then
    raise exception 'Only the business owner can change BackPay settings.';
  end if;
  if p_rate_bps not between 100 and 1000 or p_expiry_days not between 30 and 180 then
    raise exception 'Choose 1%% to 10%% and 30 to 180 days.';
  end if;
  update public.merchants
  set backpay_rate_bps = p_rate_bps, backpay_expiry_days = p_expiry_days, updated_at = now()
  where id = p_merchant_id;
end;
$$;

create or replace function public.merchant_offers(p_merchant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'product', o.title,
      'category', coalesce(o.category, 'General'),
      'standardCents', o.regular_price_cents,
      'returniCents', o.returni_price_cents,
      'backpayCents', o.backpay_required_cents,
      'eligibility', o.eligibility,
      'start', to_char(coalesce(o.starts_at, o.created_at) at time zone 'Africa/Harare', 'YYYY-MM-DD'),
      'end', to_char((coalesce(o.ends_at, o.created_at + interval '1 year') - interval '1 second') at time zone 'Africa/Harare', 'YYYY-MM-DD'),
      'limit', o.redemption_limit,
      'active', o.active,
      'redeemed', (select count(*) from public.redemptions d where d.offer_id = o.id and d.status = 'completed'),
      'history', coalesce((
        select jsonb_agg(jsonb_build_object(
          'ref', d.redemption_code,
          'customer', coalesce(c.full_name, c.phone),
          'date', to_char(d.created_at at time zone 'Africa/Harare', 'YYYY-MM-DD'),
          'backpayCents', d.amount_cents
        ) order by d.created_at desc)
        from public.redemptions d
        join public.customers c on c.id = d.customer_id
        where d.offer_id = o.id and d.status = 'completed'
      ), '[]'::jsonb)
    ) order by o.created_at desc)
    from public.offers o where o.merchant_id = p_merchant_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.save_offer(p_merchant_id uuid, p_offer_id uuid, p_offer jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := trim(coalesce(p_offer ->> 'product', ''));
  v_standard bigint := (p_offer ->> 'standardCents')::bigint;
  v_returni bigint := (p_offer ->> 'returniCents')::bigint;
  v_backpay bigint := (p_offer ->> 'backpayCents')::bigint;
  v_start date := (p_offer ->> 'start')::date;
  v_end date := (p_offer ->> 'end')::date;
  v_id uuid;
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to change offers for this business.';
  end if;
  if v_title = '' or v_standard is null or v_returni is null or v_returni <= 0
     or v_returni >= v_standard or v_backpay is null or v_backpay < 0
     or v_start is null or v_end is null or v_end < v_start then
    raise exception 'Check the offer name, prices, BackPay and dates.';
  end if;

  if p_offer_id is null then
    insert into public.offers (merchant_id, title) values (p_merchant_id, v_title)
    returning id into v_id;
  else
    select id into v_id from public.offers where id = p_offer_id and merchant_id = p_merchant_id;
    if v_id is null then raise exception 'Offer not found.'; end if;
  end if;

  update public.offers set
    title = v_title,
    category = nullif(trim(p_offer ->> 'category'), ''),
    regular_price_cents = v_standard,
    returni_price_cents = v_returni,
    backpay_required_cents = v_backpay,
    eligibility = p_offer ->> 'eligibility',
    starts_at = v_start::timestamp at time zone 'Africa/Harare',
    ends_at = (v_end + 1)::timestamp at time zone 'Africa/Harare',
    redemption_limit = (p_offer ->> 'limit')::integer,
    active = coalesce((p_offer ->> 'active')::boolean, true)
  where id = v_id;
  return v_id;
end;
$$;

create or replace function public.lookup_customer(p_merchant_id uuid, p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_customer public.customers%rowtype;
  v_purchases integer;
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;

  select * into v_customer from public.customers where phone = p_phone;
  if not found then return null; end if;

  select count(*) into v_purchases from public.receipts
  where merchant_id = p_merchant_id and customer_id = v_customer.id;

  -- A merchant only sees customers who have bought from that merchant.
  if v_purchases = 0 then return null; end if;

  return jsonb_build_object(
    'name', v_customer.full_name,
    'registered', v_customer.profile_id is not null,
    'purchases', v_purchases,
    'backpay_cents', public.backpay_balance(p_merchant_id, v_customer.id)
  );
end;
$$;

create or replace function public.record_sale(
  p_merchant_id uuid,
  p_phone text,
  p_name text,
  p_consent boolean,
  p_items jsonb,
  p_discount_cents bigint,
  p_payment_method text,
  p_external_ref text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_merchant public.merchants%rowtype;
  v_receipt public.receipts%rowtype;
  v_customer_id uuid;
  v_item jsonb;
  v_name text;
  v_qty integer;
  v_price bigint;
  v_subtotal bigint := 0;
  v_discount bigint := coalesce(p_discount_cents, 0);
  v_total bigint;
  v_earned bigint := 0;
  v_expires timestamptz;
  v_gold_drop uuid;
  v_ref text := nullif(trim(p_external_ref), '');
  v_duplicate boolean := false;
  v_offer public.offers%rowtype;
  v_offer_id uuid;
  v_offer_ids uuid[] := '{}';
  v_cost bigint := 0;
  v_offer_value bigint := 0;
  v_ledger_id uuid;
  v_redemption_id uuid;
  v_purchases integer;
  v_registered boolean;
  v_n integer := 0;
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to record sales for this business.';
  end if;

  -- One sale at a time per merchant: protects receipt numbers and repeat clicks.
  select * into v_merchant from public.merchants where id = p_merchant_id for update;

  -- Pending businesses may record sales while testing. Tighten before launch.
  if v_merchant.status in ('suspended', 'closed') then
    raise exception 'This business account cannot record sales.';
  end if;

  if coalesce(trim(p_idempotency_key), '') = '' then
    raise exception 'Missing sale key.';
  end if;

  select * into v_receipt from public.receipts
  where merchant_id = p_merchant_id and idempotency_key = p_idempotency_key;

  if found then
    v_duplicate := true;
    v_customer_id := v_receipt.customer_id;
  else
    if p_phone is null or p_phone !~ '^\+263[0-9]{9}$' then
      raise exception 'Enter a valid customer WhatsApp number.';
    end if;
    if p_consent is not true then
      raise exception 'The customer must agree to receive their receipt.';
    end if;
    if coalesce(p_payment_method, '') not in ('Cash', 'EcoCash', 'Card', 'Bank transfer', 'Other') then
      raise exception 'Choose a payment method.';
    end if;
    if p_items is null or jsonb_typeof(p_items) <> 'array'
       or jsonb_array_length(p_items) not between 1 and 100 then
      raise exception 'Add between 1 and 100 items.';
    end if;

    for v_item in select value from jsonb_array_elements(p_items) loop
      v_name := trim(coalesce(v_item ->> 'name', ''));
      v_qty := (v_item ->> 'qty')::integer;
      v_price := (v_item ->> 'unit_cents')::bigint;
      v_offer_id := nullif(v_item ->> 'offer_id', '')::uuid;
      if v_offer_id is not null then
        select * into v_offer from public.offers
        where id = v_offer_id and merchant_id = p_merchant_id;
        if not found or not v_offer.active
           or (v_offer.starts_at is not null and v_offer.starts_at > now())
           or (v_offer.ends_at is not null and v_offer.ends_at <= now()) then
          raise exception 'That RETURNi Price is no longer available.';
        end if;
        if v_qty is distinct from 1 or v_price is distinct from v_offer.returni_price_cents then
          raise exception 'The price of "%" has changed. Remove it and add it again.', v_offer.title;
        end if;
        if v_offer.redemption_limit is not null and (
          select count(*) from public.redemptions
          where offer_id = v_offer.id and status = 'completed'
        ) + (select count(*) from unnest(v_offer_ids) x where x = v_offer.id) >= v_offer.redemption_limit then
          raise exception 'The redemption limit for "%" has been reached.', v_offer.title;
        end if;
        v_offer_ids := v_offer_ids || v_offer.id;
        v_cost := v_cost + v_offer.backpay_required_cents;
        v_offer_value := v_offer_value + v_price;
      end if;
      if v_name = '' or v_qty is null or v_qty not between 1 and 999
         or v_price is null or v_price not between 1 and 100000000 then
        raise exception 'One of the items has a missing or invalid value.';
      end if;
      v_subtotal := v_subtotal + v_qty * v_price;
    end loop;

    if v_discount < 0 or v_discount >= v_subtotal then
      raise exception 'The discount must be less than the subtotal.';
    end if;
    v_total := v_subtotal - v_discount;

    if v_ref is not null and exists (
      select 1 from public.receipts
      where merchant_id = p_merchant_id and lower(external_ref) = lower(v_ref)
    ) then
      raise exception 'That transaction reference is already used.';
    end if;

    insert into public.customers (phone, full_name, whatsapp_opt_in)
    values (p_phone, nullif(trim(p_name), ''), true)
    on conflict (phone) do update
      set whatsapp_opt_in = true, updated_at = now()
    returning id into v_customer_id;

    if cardinality(v_offer_ids) > 0 then
      select count(*) into v_purchases from public.receipts
      where merchant_id = p_merchant_id and customer_id = v_customer_id;
      select profile_id is not null into v_registered from public.customers where id = v_customer_id;
      if v_purchases = 0 then
        raise exception 'This customer has no BackPay with your business yet.';
      end if;
      if exists (select 1 from public.offers where id = any(v_offer_ids)
                 and eligibility = 'Registered customers only') and not v_registered then
        raise exception 'That RETURNi Price is for registered customers only.';
      end if;
      if exists (select 1 from public.offers where id = any(v_offer_ids)
                 and eligibility = 'Frequent customers (10+ purchases)') and v_purchases < 10 then
        raise exception 'That RETURNi Price is for customers with 10 or more purchases.';
      end if;
      if public.backpay_balance(p_merchant_id, v_customer_id) < v_cost then
        raise exception 'The customer does not have enough BackPay.';
      end if;
    end if;

    insert into public.customer_consents (customer_id, channel, purpose, consented, source)
    values (v_customer_id, 'whatsapp', 'receipts_and_rewards', true, 'merchant_record_sale');

    insert into public.receipts (
      merchant_id, customer_id, receipt_number, idempotency_key, total_cents,
      recorded_by, subtotal_cents, discount_cents, payment_method, external_ref
    )
    values (
      p_merchant_id, v_customer_id,
      'R-' || lpad(((select count(*) from public.receipts where merchant_id = p_merchant_id) + 1)::text, 6, '0'),
      p_idempotency_key, v_total, auth.uid(), v_subtotal, v_discount, p_payment_method, v_ref
    )
    returning * into v_receipt;

    for v_item in select value from jsonb_array_elements(p_items) loop
      v_redemption_id := null;
      v_offer_id := nullif(v_item ->> 'offer_id', '')::uuid;
      if v_offer_id is not null then
        v_n := v_n + 1;
        select * into v_offer from public.offers where id = v_offer_id;
        v_ledger_id := null;
        if v_offer.backpay_required_cents > 0 then
          insert into public.backpay_ledger (
            merchant_id, customer_id, receipt_id, entry_type, amount_cents,
            description, idempotency_key
          )
          values (
            p_merchant_id, v_customer_id, v_receipt.id, 'redeem', -v_offer.backpay_required_cents,
            'Redeemed: ' || v_offer.title, 'redeem:' || p_idempotency_key || ':' || v_n
          )
          returning id into v_ledger_id;
          -- A zero-cost offer has no redemption row: the table requires an amount.
          insert into public.redemptions (
            merchant_id, customer_id, offer_id, ledger_entry_id, receipt_id,
            redemption_code, amount_cents, status, completed_at
          )
          values (
            p_merchant_id, v_customer_id, v_offer.id, v_ledger_id, v_receipt.id,
            'RDM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
            v_offer.backpay_required_cents, 'completed', now()
          )
          returning id into v_redemption_id;
        end if;
      end if;

      insert into public.receipt_items (receipt_id, name, category, quantity, unit_price_cents, redemption_id)
      values (v_receipt.id, trim(v_item ->> 'name'), v_item ->> 'category',
              (v_item ->> 'qty')::integer, (v_item ->> 'unit_cents')::bigint, v_redemption_id);
    end loop;

    -- Same rules as the current screen: minimum $1.00, maximum $5.00 per sale.
    -- Items bought at a RETURNi Price do not earn BackPay again.
    if v_total - v_offer_value >= 100 then
      v_earned := least((v_total - v_offer_value) * v_merchant.backpay_rate_bps / 10000, 500);
    end if;

    if v_earned > 0 then
      insert into public.backpay_ledger (
        merchant_id, customer_id, receipt_id, entry_type, amount_cents,
        description, idempotency_key, expires_at
      )
      values (
        p_merchant_id, v_customer_id, v_receipt.id, 'earn', v_earned,
        'BackPay on ' || v_receipt.receipt_number, 'earn:' || p_idempotency_key,
        now() + make_interval(days => v_merchant.backpay_expiry_days)
      );
    end if;

    -- Entry is created only when a Gold Drop campaign is running.
    select id into v_gold_drop from public.gold_drops
    where status = 'active'
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at > now())
    order by draw_at nulls last
    limit 1;

    if v_gold_drop is not null and v_total >= 100 then
      insert into public.gold_drop_entries (gold_drop_id, receipt_id, customer_id)
      values (v_gold_drop, v_receipt.id, v_customer_id);
    end if;
  end if;

  select amount_cents, expires_at into v_earned, v_expires
  from public.backpay_ledger
  where receipt_id = v_receipt.id and entry_type = 'earn';

  return jsonb_build_object(
    'duplicate', v_duplicate,
    'merchant_name', v_merchant.name,
    'receipt_number', v_receipt.receipt_number,
    'reference', coalesce(v_receipt.external_ref, v_receipt.receipt_number),
    'purchased_at', v_receipt.purchased_at,
    'subtotal_cents', v_receipt.subtotal_cents,
    'discount_cents', v_receipt.discount_cents,
    'total_cents', v_receipt.total_cents,
    'earned_cents', coalesce(v_earned, 0),
    'expires_at', v_expires,
    'gold_drop_entered', exists (
      select 1 from public.gold_drop_entries where receipt_id = v_receipt.id
    ),
    'redeemed_cents', (
      select coalesce(sum(amount_cents), 0) from public.redemptions where receipt_id = v_receipt.id
    ),
    'balance_cents', public.backpay_balance(p_merchant_id, v_customer_id)
  );
end;
$$;

create or replace function public.merchant_data(p_merchant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;

  return jsonb_build_object(
    'merchantName', (select name from public.merchants where id = p_merchant_id),

    'transactions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', r.idempotency_key,
        'receiptNo', r.receipt_number,
        'ref', coalesce(r.external_ref, r.receipt_number),
        'phone', c.phone,
        'customerName', coalesce(c.full_name, 'Customer'),
        'registered', c.profile_id is not null,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'name', i.name, 'category', coalesce(i.category, 'General'),
            'qty', i.quantity, 'unitCents', i.unit_price_cents
          ) order by i.created_at, i.id)
          from public.receipt_items i where i.receipt_id = r.id
        ), '[]'::jsonb),
        'subtotalCents', coalesce(r.subtotal_cents, r.total_cents),
        'discountCents', r.discount_cents,
        'totalCents', r.total_cents,
        'method', coalesce(r.payment_method, 'Other'),
        'backpayEarnedCents', coalesce(e.amount_cents, 0),
        'backpayRedeemedCents', (
          select coalesce(sum(amount_cents), 0) from public.redemptions d where d.receipt_id = r.id
        ),
        'balanceAfterCents', public.backpay_balance(p_merchant_id, r.customer_id, r.created_at),
        'redemptionRefs', coalesce((
          select jsonb_agg(d.redemption_code) from public.redemptions d where d.receipt_id = r.id
        ), '[]'::jsonb),
        'goldDropEntry', case
          when not exists (select 1 from public.gold_drop_entries g where g.receipt_id = r.id) then 'none'
          when c.profile_id is null then 'pending'
          else 'active' end,
        'expiresAt', e.expires_at,
        'createdAt', r.purchased_at,
        'status', case when exists (
          select 1 from public.backpay_ledger v where v.receipt_id = r.id and v.entry_type = 'reverse'
        ) then 'Reversed' else 'Completed' end,
        'repeatCustomer', exists (
          select 1 from public.receipts p
          where p.merchant_id = p_merchant_id and p.customer_id = r.customer_id
            and p.purchased_at < r.purchased_at
        )
      ) order by r.purchased_at desc)
      from public.receipts r
      join public.customers c on c.id = r.customer_id
      left join public.backpay_ledger e on e.receipt_id = r.id and e.entry_type = 'earn'
      where r.merchant_id = p_merchant_id
    ), '[]'::jsonb),

    'redemptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'createdAt', d.created_at, 'costCents', d.amount_cents
      ))
      from public.redemptions d
      where d.merchant_id = p_merchant_id and d.status = 'completed'
    ), '[]'::jsonb),

    -- Only customers who have bought from this business.
    'customers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'phone', c.phone,
        'name', coalesce(c.full_name, 'Customer'),
        'registered', c.profile_id is not null,
        'purchases', s.purchases,
        'totalSpendCents', s.spend,
        'firstSeenAt', s.first_at,
        'lastSeenAt', s.last_at,
        'backpayCents', public.backpay_balance(p_merchant_id, c.id),
        'earnedCents', (
          select coalesce(sum(amount_cents), 0) from public.backpay_ledger l
          where l.merchant_id = p_merchant_id and l.customer_id = c.id and l.entry_type = 'earn'
        ),
        'redeemedCents', (
          select coalesce(-sum(amount_cents), 0) from public.backpay_ledger l
          where l.merchant_id = p_merchant_id and l.customer_id = c.id and l.entry_type = 'redeem'
        ),
        'returniPricesUsed', (
          select count(*) from public.redemptions d
          where d.merchant_id = p_merchant_id and d.customer_id = c.id and d.status = 'completed'
        ),
        'goldDropEntries', (
          select count(*) from public.gold_drop_entries g
          join public.receipts x on x.id = g.receipt_id
          where x.merchant_id = p_merchant_id and g.customer_id = c.id
        )
      ) order by s.last_at desc)
      from (
        select customer_id, count(*) as purchases, sum(total_cents) as spend,
               min(purchased_at) as first_at, max(purchased_at) as last_at
        from public.receipts where merchant_id = p_merchant_id group by customer_id
      ) s
      join public.customers c on c.id = s.customer_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.backpay_balance(uuid, uuid, timestamptz) from public;
revoke all on function public.update_backpay_settings(uuid, integer, integer) from public;
revoke all on function public.merchant_offers(uuid) from public;
revoke all on function public.save_offer(uuid, uuid, jsonb) from public;
grant execute on function public.update_backpay_settings(uuid, integer, integer) to authenticated;
grant execute on function public.merchant_offers(uuid) to authenticated;
grant execute on function public.save_offer(uuid, uuid, jsonb) to authenticated;

-- Supabase grants new functions to logged-in and anonymous users by default.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.backpay_balance(uuid, uuid, timestamptz) from anon, authenticated;
    revoke all on function public.update_backpay_settings(uuid, integer, integer) from anon;
    revoke all on function public.merchant_offers(uuid) from anon;
    revoke all on function public.save_offer(uuid, uuid, jsonb) from anon;
  end if;
end;
$$;

commit;
