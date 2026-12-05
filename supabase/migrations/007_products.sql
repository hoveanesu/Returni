-- RETURNi migration 007: merchant products. Safe to run again.

begin;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  category text not null default 'General',
  price_cents bigint not null check (price_cents between 1 and 100000000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_products_merchant_name
  on public.products (merchant_id, lower(name));

alter table public.products enable row level security;

drop policy if exists "Members read products" on public.products;
create policy "Members read products" on public.products
  for select to authenticated using (public.is_merchant_member(merchant_id));
drop policy if exists "Members add products" on public.products;
create policy "Members add products" on public.products
  for insert to authenticated with check (public.is_merchant_member(merchant_id));
drop policy if exists "Members change products" on public.products;
create policy "Members change products" on public.products
  for update to authenticated
  using (public.is_merchant_member(merchant_id))
  with check (public.is_merchant_member(merchant_id));

grant select, insert, update on public.products to authenticated;

commit;
