-- RETURNi migration 002: sale details for Record Sale
-- Adds to the existing schema. Deletes and changes no existing data.

begin;

alter table public.receipts
  add column subtotal_cents bigint check (subtotal_cents >= 0),
  add column discount_cents bigint not null default 0 check (discount_cents >= 0),
  add column payment_method text,
  add column external_ref text;

create table public.receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts(id) on delete cascade,
  name text not null,
  category text,
  quantity integer not null check (quantity between 1 and 999),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  line_total_cents bigint generated always as (quantity * unit_price_cents) stored,
  redemption_id uuid references public.redemptions(id),
  created_at timestamptz not null default now()
);

create index idx_receipt_items_receipt on public.receipt_items(receipt_id);

alter table public.receipt_items enable row level security;

-- Read only. No write policy: sales will be saved by one secure database function.
create policy "Customers and merchant members can read receipt items"
on public.receipt_items for select to authenticated
using (
  exists (
    select 1 from public.receipts r
    where r.id = receipt_id
      and (
        public.is_customer_self(r.customer_id)
        or public.is_merchant_member(r.merchant_id)
        or public.is_admin()
      )
  )
);

commit;
