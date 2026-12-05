-- RETURNi migration 008: saved promotion campaigns. Safe to run again.
-- Campaigns are stored only; they do not yet change what happens at checkout.

begin;

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  description text not null default '',
  promo_type text not null
    check (promo_type in ('BackPay Boost', 'RETURNi Prices', 'Limited-time discount')),
  boost_pct numeric check (boost_pct > 0 and boost_pct <= 10),
  discount_pct numeric check (discount_pct between 1 and 90),
  products text not null default 'All products',
  audience text not null default 'All customers'
    check (audience in ('All customers', 'New', 'Returning', 'Frequent', 'Inactive')),
  start_date date,
  end_date date,
  budget_cents bigint not null default 0 check (budget_cents >= 0),
  message text not null default '' check (length(message) <= 400),
  draft boolean not null default true,
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date),
  check (draft or (start_date is not null and end_date is not null))
);

create index if not exists idx_promotions_merchant on public.promotions(merchant_id, created_at desc);

alter table public.promotions enable row level security;

drop policy if exists "Members read promotions" on public.promotions;
create policy "Members read promotions" on public.promotions
  for select to authenticated using (public.is_merchant_member(merchant_id));
drop policy if exists "Members add promotions" on public.promotions;
create policy "Members add promotions" on public.promotions
  for insert to authenticated with check (public.is_merchant_member(merchant_id));
drop policy if exists "Members change promotions" on public.promotions;
create policy "Members change promotions" on public.promotions
  for update to authenticated
  using (public.is_merchant_member(merchant_id))
  with check (public.is_merchant_member(merchant_id));

grant select, insert, update on public.promotions to authenticated;

commit;
