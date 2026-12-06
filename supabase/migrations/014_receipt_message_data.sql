-- RETURNi migration 014: saved-sale data for the receipt message.
-- Runs as the signed-in merchant, so Postgres itself checks the business.

begin;

create or replace function public.receipt_message_data(
  p_merchant_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_merchant public.merchants%rowtype;
  v_receipt public.receipts%rowtype;
  v_customer public.customers%rowtype;
  v_settings public.merchant_settings%rowtype;
  v_branch text;
  v_latest boolean;
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;

  select * into v_merchant from public.merchants where id = p_merchant_id;
  if v_merchant.status is distinct from 'active' then
    raise exception 'This business account is not active yet.';
  end if;

  select * into v_receipt from public.receipts
  where merchant_id = p_merchant_id and idempotency_key = p_idempotency_key;
  if not found then
    raise exception 'Sale not found.';
  end if;

  select * into v_customer from public.customers where id = v_receipt.customer_id;
  select * into v_settings from public.merchant_settings where merchant_id = p_merchant_id;

  select name into v_branch from public.branches
  where merchant_id = p_merchant_id and active
  order by created_at limit 1;

  select consented into v_latest from public.customer_consents
  where customer_id = v_customer.id and channel = 'whatsapp'
  order by captured_at desc limit 1;

  return jsonb_build_object(
    'merchantName', v_merchant.name,
    'branch', coalesce(v_branch, 'Main branch'),
    'receiptId', v_receipt.id,
    'receiptNo', v_receipt.receipt_number,
    'purchasedAt', v_receipt.purchased_at,
    'phone', v_customer.phone,
    'customerName', v_customer.full_name,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', i.name, 'qty', i.quantity, 'unitCents', i.unit_price_cents
      ) order by i.created_at, i.id)
      from public.receipt_items i where i.receipt_id = v_receipt.id
    ), '[]'::jsonb),
    'totalCents', v_receipt.total_cents,
    'earnedCents', coalesce((
      select sum(l.amount_cents) from public.backpay_ledger l
      where l.receipt_id = v_receipt.id and l.entry_type = 'earn'
    ), 0),
    'goldDrop', case
      when not exists (select 1 from public.gold_drop_entries g where g.receipt_id = v_receipt.id) then 'none'
      when v_customer.profile_id is null then 'pending'
      else 'active' end,
    'whatsappConsent', (v_customer.whatsapp_opt_in is true and coalesce(v_latest, false)),
    'receiptsEnabled', coalesce(v_settings.notify_whatsapp_receipts, true)
  );
end;
$$;

revoke all on function public.receipt_message_data(uuid, text) from public, anon;
grant execute on function public.receipt_message_data(uuid, text) to authenticated;

commit;