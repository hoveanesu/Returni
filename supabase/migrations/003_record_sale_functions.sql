-- RETURNi migration 003: secure functions used by Record Sale
-- Run after 002. Safe to run again.

begin;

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
    'backpay_cents', (
      select coalesce(sum(amount_cents), 0) from public.backpay_ledger
      where merchant_id = p_merchant_id and customer_id = v_customer.id
        and (entry_type <> 'earn' or expires_at is null or expires_at > now())
    )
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

    insert into public.receipt_items (receipt_id, name, category, quantity, unit_price_cents)
    select v_receipt.id, trim(value ->> 'name'), value ->> 'category',
           (value ->> 'qty')::integer, (value ->> 'unit_cents')::bigint
    from jsonb_array_elements(p_items);

    -- Same rules as the current screen: minimum $1.00, maximum $5.00 per sale.
    if v_total >= 100 then
      v_earned := least(v_total * v_merchant.backpay_rate_bps / 10000, 500);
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
    'balance_cents', (
      select coalesce(sum(amount_cents), 0) from public.backpay_ledger
      where merchant_id = p_merchant_id and customer_id = v_customer_id
        and (entry_type <> 'earn' or expires_at is null or expires_at > now())
    )
  );
end;
$$;

revoke all on function public.lookup_customer(uuid, text) from public;
revoke all on function public.record_sale(uuid, text, text, boolean, jsonb, bigint, text, text, text) from public;
grant execute on function public.lookup_customer(uuid, text) to authenticated;
grant execute on function public.record_sale(uuid, text, text, boolean, jsonb, bigint, text, text, text) to authenticated;

-- Supabase grants new functions to anonymous visitors by default.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.lookup_customer(uuid, text) from anon;
    revoke all on function public.record_sale(uuid, text, text, boolean, jsonb, bigint, text, text, text) from anon;
  end if;
end;
$$;

commit;
