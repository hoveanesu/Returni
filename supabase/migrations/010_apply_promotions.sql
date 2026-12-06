-- RETURNi migration 010: active promotions apply at Record Sale. Safe to run again.
-- Rules: one campaign per sale (the most valuable for the customer); RETURNi Price
-- lines are excluded; a campaign stops giving value once its budget is used.

begin;

create table if not exists public.promotion_uses (
  id uuid primary key default gen_random_uuid(),
  promotion_id uuid not null references public.promotions(id) on delete cascade,
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  receipt_id uuid not null unique references public.receipts(id) on delete cascade,
  customer_id uuid not null references public.customers(id),
  cost_cents bigint not null check (cost_cents > 0),
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  sale_total_cents bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_promotion_uses_promotion on public.promotion_uses(promotion_id);

alter table public.promotion_uses enable row level security;
drop policy if exists "Members read promotion uses" on public.promotion_uses;
create policy "Members read promotion uses" on public.promotion_uses
  for select to authenticated using (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.promotion_uses from authenticated;
grant select on public.promotion_uses to authenticated;

-- Picks the campaign for a sale. Internal: only other functions call it.
create or replace function public.sale_promotion(
  p_merchant_id uuid, p_customer_id uuid, p_items jsonb, p_discount_cents bigint
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rate integer;
  v_today date := (now() at time zone 'Africa/Harare')::date;
  v_count integer;
  v_first timestamptz;
  v_last timestamptz;
  v_segment text;
  v_subtotal bigint;
  v_offer_value bigint;
  v_manual bigint := greatest(coalesce(p_discount_cents, 0), 0);
  v_promo public.promotions%rowtype;
  v_match bigint;
  v_left bigint;
  v_qualifying bigint;
  v_base bigint;
  v_earned bigint;
  v_discount bigint;
  v_value bigint;
  v_best bigint := 0;
  v_result jsonb;
begin
  select backpay_rate_bps into v_rate from public.merchants where id = p_merchant_id;

  select count(*), min(purchased_at), max(purchased_at) into v_count, v_first, v_last
  from public.receipts where merchant_id = p_merchant_id and customer_id = p_customer_id;

  -- Same segment rules as the Customers screen.
  v_segment := case
    when v_count = 0 then 'New'
    when floor(extract(epoch from now() - v_last) / 86400) > 30 then 'Inactive'
    when floor(extract(epoch from now() - v_first) / 86400) <= 30 then 'New'
    when v_count >= 10 then 'Frequent'
    else 'Returning' end;

  select coalesce(sum((i ->> 'qty')::bigint * (i ->> 'unit_cents')::bigint), 0),
         coalesce(sum((i ->> 'qty')::bigint * (i ->> 'unit_cents')::bigint)
           filter (where nullif(i ->> 'offer_id', '') is not null), 0)
  into v_subtotal, v_offer_value
  from jsonb_array_elements(p_items) i;

  for v_promo in
    select * from public.promotions
    where merchant_id = p_merchant_id and not draft and not paused
      and promo_type in ('BackPay Boost', 'Limited-time discount')
      and v_today between start_date and end_date
      and audience in ('All customers', v_segment)
    order by created_at
  loop
    v_left := v_promo.budget_cents - coalesce(
      (select sum(cost_cents) from public.promotion_uses where promotion_id = v_promo.id), 0);
    continue when v_left <= 0;

    -- "All products", or a comma-separated list of product names or categories.
    select coalesce(sum((i ->> 'qty')::bigint * (i ->> 'unit_cents')::bigint), 0) into v_match
    from jsonb_array_elements(p_items) i
    where nullif(i ->> 'offer_id', '') is null
      and (lower(trim(v_promo.products)) = 'all products'
        or exists (
          select 1 from unnest(string_to_array(lower(v_promo.products), ',')) w
          where trim(w) <> '' and trim(w) in (
            lower(trim(i ->> 'name')), lower(trim(coalesce(i ->> 'category', ''))))
        ));
    continue when v_match <= 0;

    if v_promo.promo_type = 'Limited-time discount' then
      v_discount := least(
        floor(v_match * v_promo.discount_pct / 100)::bigint,
        v_left, v_subtotal - v_manual - 1);
      continue when v_discount is null or v_discount <= 0;
      v_qualifying := v_subtotal - v_manual - v_discount - v_offer_value;
      v_earned := case when v_qualifying >= 100
        then least(v_qualifying * v_rate / 10000, 500) else 0 end;
      v_value := v_discount;
    else
      v_discount := 0;
      v_qualifying := v_subtotal - v_manual - v_offer_value;
      continue when v_qualifying < 100;
      v_base := least(v_qualifying * v_rate / 10000, 500);
      v_value := least(
        floor(least(v_match, v_qualifying) * greatest(v_promo.boost_pct * 100 - v_rate, 0) / 10000)::bigint,
        500 - v_base, v_left);
      continue when v_value is null or v_value <= 0;
      v_earned := v_base + v_value;
    end if;

    if v_value > v_best then
      v_best := v_value;
      v_result := jsonb_build_object(
        'id', v_promo.id, 'name', v_promo.name, 'type', v_promo.promo_type,
        'discount_cents', v_discount, 'earned_cents', v_earned, 'cost_cents', v_value);
    end if;
  end loop;

  return v_result;
end;
$$;

-- What the Record Sale screen shows before the sale is saved.
create or replace function public.promotion_preview(
  p_merchant_id uuid, p_phone text, p_items jsonb, p_discount_cents bigint
)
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
  return public.sale_promotion(
    p_merchant_id,
    (select id from public.customers where phone = p_phone),
    p_items, p_discount_cents);
end;
$$;

revoke all on function public.sale_promotion(uuid, uuid, jsonb, bigint) from public;
revoke all on function public.promotion_preview(uuid, text, jsonb, bigint) from public;
grant execute on function public.promotion_preview(uuid, text, jsonb, bigint) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.sale_promotion(uuid, uuid, jsonb, bigint) from anon, authenticated;
    revoke all on function public.promotion_preview(uuid, text, jsonb, bigint) from anon;
  end if;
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
  v_promo jsonb;
  v_promo_discount bigint := 0;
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

    -- Chosen before this sale is saved, so it is not counted as a past purchase.
    v_promo := public.sale_promotion(p_merchant_id, v_customer_id, p_items, v_discount);
    v_promo_discount := coalesce((v_promo ->> 'discount_cents')::bigint, 0);
    v_discount := v_discount + v_promo_discount;
    v_total := v_subtotal - v_discount;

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

    if v_promo is not null then
      v_earned := (v_promo ->> 'earned_cents')::bigint;
      insert into public.promotion_uses (
        promotion_id, merchant_id, receipt_id, customer_id,
        cost_cents, discount_cents, sale_total_cents
      )
      values (
        (v_promo ->> 'id')::uuid, p_merchant_id, v_receipt.id, v_customer_id,
        (v_promo ->> 'cost_cents')::bigint, v_promo_discount, v_total
      );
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
    'promotion_name', (
      select p.name from public.promotion_uses u
      join public.promotions p on p.id = u.promotion_id
      where u.receipt_id = v_receipt.id
    ),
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

commit;
