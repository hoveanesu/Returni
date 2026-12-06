-- RETURNi migration 015: receipt outbox for the admin dashboard

begin;

create table public.whatsapp_outbox (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null unique references public.receipts(id) on delete cascade,
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  phone text not null,
  payload jsonb not null,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'skipped')),
  skip_reason text,
  sent_by uuid references public.profiles(id),
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index idx_outbox_status on public.whatsapp_outbox(status, created_at);
create index idx_outbox_merchant on public.whatsapp_outbox(merchant_id, created_at desc);

alter table public.whatsapp_outbox enable row level security;

-- Read only. All changes go through the functions below.
create policy "Admins and merchant members can read the outbox"
on public.whatsapp_outbox for select to authenticated
using (public.is_admin() or public.is_merchant_member(merchant_id));

-- Merchant side: queue the receipt for a saved sale
create or replace function public.queue_receipt_message(p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_receipt public.receipts%rowtype;
  v_data jsonb;
  v_status text;
  v_reason text;
  v_row public.whatsapp_outbox%rowtype;
  v_created boolean := true;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;

  select * into v_receipt from public.receipts r
  where r.idempotency_key = p_idempotency_key
    and public.is_merchant_member(r.merchant_id)
  limit 1;
  if not found then
    raise exception 'Sale not found.';
  end if;

  select * into v_row from public.whatsapp_outbox where receipt_id = v_receipt.id;
  if found then
    return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'created', false);
  end if;

  v_data := public.receipt_message_data(v_receipt.merchant_id, p_idempotency_key);

  if not coalesce((v_data ->> 'receiptsEnabled')::boolean, true) then
    v_status := 'skipped';
    v_reason := 'Receipts are switched off in Settings';
  elsif not coalesce((v_data ->> 'whatsappConsent')::boolean, false) then
    v_status := 'skipped';
    v_reason := 'No WhatsApp consent on record';
  else
    v_status := 'pending';
  end if;

  insert into public.whatsapp_outbox
    (receipt_id, merchant_id, customer_id, phone, payload, status, skip_reason)
  values
    (v_receipt.id, v_receipt.merchant_id, v_receipt.customer_id,
     v_data ->> 'phone', v_data, v_status, v_reason)
  on conflict (receipt_id) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.whatsapp_outbox where receipt_id = v_receipt.id;
    v_created := false;
  end if;

  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'created', v_created);
end;
$$;

-- Admin side: mark a receipt sent (or undo)
create or replace function public.admin_mark_outbox(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed';
  end if;
  if p_status not in ('pending', 'sent') then
    raise exception 'Invalid status';
  end if;
  update public.whatsapp_outbox
  set status = p_status,
      sent_by = case when p_status = 'sent' then auth.uid() else null end,
      sent_at = case when p_status = 'sent' then now() else null end
  where id = p_id and status in ('pending', 'sent');
end;
$$;

-- Admin side: a customer replied STOP in WhatsApp
create or replace function public.admin_mark_stop(p_phone text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_result text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed';
  end if;
  if v_digits ~ '^0[0-9]{9}$' then
    v_digits := '263' || substr(v_digits, 2);
  end if;
  v_result := public.apply_whatsapp_consent(v_digits, false, 'admin_marked_stop');
  update public.whatsapp_outbox
  set status = 'skipped', skip_reason = 'Customer sent STOP'
  where phone = '+' || v_digits and status = 'pending';
  return v_result;
end;
$$;

revoke all on function public.queue_receipt_message(text) from public, anon;
grant execute on function public.queue_receipt_message(text) to authenticated;
revoke all on function public.admin_mark_outbox(uuid, text) from public, anon;
grant execute on function public.admin_mark_outbox(uuid, text) to authenticated;
revoke all on function public.admin_mark_stop(text) from public, anon;
grant execute on function public.admin_mark_stop(text) to authenticated;

commit;