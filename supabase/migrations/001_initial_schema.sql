
-- =========================================================
-- RETURNi DATABASE MIGRATION 001
-- Core database, relationships, indexes and Row Level Security
-- =========================================================

create extension if not exists pgcrypto;

-- 1. USER PROFILES
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  role text not null default 'customer'
    check (role in ('customer', 'merchant_owner', 'merchant_staff', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. CUSTOMERS
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  full_name text,
  phone text not null unique,
  whatsapp_opt_in boolean not null default false,
  marketing_opt_in boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. MERCHANTS
create table public.merchants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  name text not null,
  business_type text,
  phone text,
  email text,
  address text,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'suspended', 'closed')),
  backpay_rate_bps integer not null
    check (backpay_rate_bps between 0 and 10000),
  backpay_expiry_days integer not null
    check (backpay_expiry_days > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. MERCHANT STAFF
create table public.merchant_staff (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  staff_role text not null default 'staff'
    check (staff_role in ('manager', 'staff')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (merchant_id, profile_id)
);

-- 5. SUBSCRIPTIONS
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id),
  plan_name text not null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'past_due', 'cancelled', 'expired')),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'USD',
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

-- 6. RECEIPTS
create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id),
  customer_id uuid not null references public.customers(id),
  receipt_number text,
  idempotency_key text not null,
  total_cents bigint not null check (total_cents > 0),
  currency text not null default 'USD',
  recorded_by uuid references public.profiles(id),
  purchased_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (merchant_id, idempotency_key)
);

-- 7. BACKPAY LEDGER
-- Positive amounts earn BackPay; negative amounts redeem or expire it.
-- Ledger records are intended to be append-only.
create table public.backpay_ledger (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id),
  customer_id uuid not null references public.customers(id),
  receipt_id uuid references public.receipts(id),
  entry_type text not null
    check (entry_type in ('earn', 'redeem', 'expire', 'adjust', 'reverse')),
  amount_cents bigint not null check (amount_cents <> 0),
  description text,
  idempotency_key text not null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (merchant_id, idempotency_key)
);

-- 8. OFFERS / RETURNi PRICES
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id),
  title text not null,
  description text,
  regular_price_cents bigint check (regular_price_cents >= 0),
  returni_price_cents bigint check (returni_price_cents >= 0),
  backpay_required_cents bigint not null default 0
    check (backpay_required_cents >= 0),
  active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

-- 9. REDEMPTIONS
create table public.redemptions (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id),
  customer_id uuid not null references public.customers(id),
  offer_id uuid references public.offers(id),
  ledger_entry_id uuid references public.backpay_ledger(id),
  redemption_code text not null unique,
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- 10. GOLD DROP CAMPAIGNS
create table public.gold_drops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'active', 'completed', 'cancelled')),
  starts_at timestamptz,
  ends_at timestamptz,
  draw_at timestamptz,
  created_at timestamptz not null default now()
);

-- 11. GOLD DROP PURCHASE ENTRIES
create table public.gold_drop_entries (
  id uuid primary key default gen_random_uuid(),
  gold_drop_id uuid not null references public.gold_drops(id),
  receipt_id uuid not null references public.receipts(id),
  customer_id uuid not null references public.customers(id),
  created_at timestamptz not null default now(),
  unique (gold_drop_id, receipt_id)
);

-- 12. GOLD DROP WINNERS
create table public.gold_drop_winners (
  id uuid primary key default gen_random_uuid(),
  gold_drop_id uuid not null references public.gold_drops(id),
  customer_id uuid not null references public.customers(id),
  prize_description text,
  prize_value_cents bigint check (prize_value_cents >= 0),
  status text not null default 'selected'
    check (status in ('selected', 'notified', 'claimed', 'paid', 'cancelled')),
  selected_at timestamptz not null default now(),
  unique (gold_drop_id, customer_id)
);

-- 13. CUSTOMER REFERRALS
create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_customer_id uuid not null references public.customers(id),
  referred_customer_id uuid not null unique references public.customers(id),
  status text not null default 'pending'
    check (status in ('pending', 'qualified', 'rejected')),
  created_at timestamptz not null default now(),
  qualified_at timestamptz,
  check (referrer_customer_id <> referred_customer_id)
);

-- 14. CUSTOMER NOTIFICATIONS
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  notification_type text not null,
  title text not null,
  body text not null,
  payload jsonb not null default '{}'::jsonb,
  deduplication_key text unique,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (customer_id is not null or profile_id is not null)
);

-- 15. CUSTOMER CONSENT HISTORY
create table public.customer_consents (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  channel text not null
    check (channel in ('whatsapp', 'sms', 'email', 'push')),
  purpose text not null,
  consented boolean not null,
  source text,
  captured_at timestamptz not null default now()
);

-- 16. SIGNUP LINKS
create table public.signup_links (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete cascade,
  merchant_id uuid references public.merchants(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- 17. WHATSAPP SESSIONS
create table public.whatsapp_sessions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete cascade,
  merchant_id uuid references public.merchants(id) on delete cascade,
  phone text not null,
  session_data jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 18. WHATSAPP MESSAGES
create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete set null,
  merchant_id uuid references public.merchants(id) on delete set null,
  provider_message_id text unique,
  direction text not null
    check (direction in ('inbound', 'outbound')),
  message_type text,
  message_body text,
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'delivered', 'read', 'failed', 'received')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 19. CONFIGURATION
create table public.config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- 20. AUDIT LOG
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- =========================================================
-- INDEXES
-- =========================================================

create index idx_customers_profile on public.customers(profile_id);
create index idx_receipts_merchant_date on public.receipts(merchant_id, purchased_at desc);
create index idx_receipts_customer_date on public.receipts(customer_id, purchased_at desc);
create index idx_ledger_customer_date on public.backpay_ledger(customer_id, created_at desc);
create index idx_ledger_merchant_date on public.backpay_ledger(merchant_id, created_at desc);
create index idx_ledger_expiry on public.backpay_ledger(expires_at);
create index idx_offers_merchant_active on public.offers(merchant_id, active);
create index idx_redemptions_customer on public.redemptions(customer_id, created_at desc);
create index idx_gold_entries_customer on public.gold_drop_entries(customer_id);
create index idx_referrals_referrer on public.referrals(referrer_customer_id, status);
create index idx_notifications_customer on public.notifications(customer_id, created_at desc);
create index idx_notifications_profile on public.notifications(profile_id, created_at desc);
create index idx_whatsapp_messages_merchant on public.whatsapp_messages(merchant_id, created_at desc);
create index idx_whatsapp_messages_customer on public.whatsapp_messages(customer_id, created_at desc);
create index idx_audit_log_created on public.audit_log(created_at desc);

-- =========================================================
-- SECURITY HELPER FUNCTIONS
-- SECURITY DEFINER allows membership checks without RLS recursion.
-- =========================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.is_merchant_member(target_merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.merchants m
    where m.id = target_merchant_id
      and m.owner_id = auth.uid()
  )
  or exists (
    select 1 from public.merchant_staff s
    where s.merchant_id = target_merchant_id
      and s.profile_id = auth.uid()
      and s.active = true
  );
$$;

create or replace function public.is_customer_self(target_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.customers c
    where c.id = target_customer_id
      and c.profile_id = auth.uid()
  );
$$;

-- =========================================================
-- ENABLE ROW LEVEL SECURITY ON EVERY TABLE
-- No direct client write policies are granted in this migration.
-- Sensitive writes will go through authenticated server-side logic.
-- =========================================================

alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.merchants enable row level security;
alter table public.merchant_staff enable row level security;
alter table public.subscriptions enable row level security;
alter table public.receipts enable row level security;
alter table public.backpay_ledger enable row level security;
alter table public.offers enable row level security;
alter table public.redemptions enable row level security;
alter table public.gold_drops enable row level security;
alter table public.gold_drop_entries enable row level security;
alter table public.gold_drop_winners enable row level security;
alter table public.referrals enable row level security;
alter table public.notifications enable row level security;
alter table public.customer_consents enable row level security;
alter table public.signup_links enable row level security;
alter table public.whatsapp_sessions enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.config enable row level security;
alter table public.audit_log enable row level security;

-- PROFILES
create policy "Profiles can read themselves"
on public.profiles for select to authenticated
using (id = auth.uid() or public.is_admin());

-- CUSTOMERS
create policy "Customers can read their own record"
on public.customers for select to authenticated
using (profile_id = auth.uid() or public.is_admin());

-- MERCHANTS
create policy "Merchant members can read their merchants"
on public.merchants for select to authenticated
using (public.is_merchant_member(id) or public.is_admin());

-- MERCHANT STAFF
create policy "Staff can read their membership"
on public.merchant_staff for select to authenticated
using (profile_id = auth.uid() or public.is_merchant_member(merchant_id) or public.is_admin());

-- SUBSCRIPTIONS
create policy "Merchant members can read subscriptions"
on public.subscriptions for select to authenticated
using (public.is_merchant_member(merchant_id) or public.is_admin());

-- RECEIPTS
create policy "Customers and merchant members can read receipts"
on public.receipts for select to authenticated
using (
  public.is_customer_self(customer_id)
  or public.is_merchant_member(merchant_id)
  or public.is_admin()
);

-- BACKPAY LEDGER
create policy "Customers and merchant members can read BackPay ledger"
on public.backpay_ledger for select to authenticated
using (
  public.is_customer_self(customer_id)
  or public.is_merchant_member(merchant_id)
  or public.is_admin()
);

-- OFFERS
create policy "Active offers and merchant offers are readable"
on public.offers for select to authenticated
using (
  (active = true and (starts_at is null or starts_at <= now())
   and (ends_at is null or ends_at > now()))
  or public.is_merchant_member(merchant_id)
  or public.is_admin()
);

-- REDEMPTIONS
create policy "Customers and merchant members can read redemptions"
on public.redemptions for select to authenticated
using (
  public.is_customer_self(customer_id)
  or public.is_merchant_member(merchant_id)
  or public.is_admin()
);

-- GOLD DROP CAMPAIGNS
create policy "Authenticated users can read Gold Drop campaigns"
on public.gold_drops for select to authenticated
using (true);

-- GOLD DROP ENTRIES
create policy "Customers can read their own Gold Drop entries"
on public.gold_drop_entries for select to authenticated
using (public.is_customer_self(customer_id) or public.is_admin());

-- GOLD DROP WINNERS
create policy "Customers can read their own Gold Drop wins"
on public.gold_drop_winners for select to authenticated
using (public.is_customer_self(customer_id) or public.is_admin());

-- REFERRALS
create policy "Referral participants can read their referrals"
on public.referrals for select to authenticated
using (
  public.is_customer_self(referrer_customer_id)
  or public.is_customer_self(referred_customer_id)
  or public.is_admin()
);

-- NOTIFICATIONS
create policy "Recipients can read their notifications"
on public.notifications for select to authenticated
using (
  (customer_id is not null and public.is_customer_self(customer_id))
  or profile_id = auth.uid()
  or public.is_admin()
);

-- CONSENT HISTORY
create policy "Customers can read their consent history"
on public.customer_consents for select to authenticated
using (public.is_customer_self(customer_id) or public.is_admin());

-- SIGNUP LINKS
create policy "Customers can read their signup links"
on public.signup_links for select to authenticated
using (
  (customer_id is not null and public.is_customer_self(customer_id))
  or (merchant_id is not null and public.is_merchant_member(merchant_id))
  or public.is_admin()
);

-- WHATSAPP SESSIONS
create policy "Participants can read WhatsApp sessions"
on public.whatsapp_sessions for select to authenticated
using (
  (customer_id is not null and public.is_customer_self(customer_id))
  or (merchant_id is not null and public.is_merchant_member(merchant_id))
  or public.is_admin()
);

-- WHATSAPP MESSAGES
create policy "Participants can read WhatsApp messages"
on public.whatsapp_messages for select to authenticated
using (
  (customer_id is not null and public.is_customer_self(customer_id))
  or (merchant_id is not null and public.is_merchant_member(merchant_id))
  or public.is_admin()
);

-- CONFIGURATION
create policy "Only admins can read configuration"
on public.config for select to authenticated
using (public.is_admin());

-- AUDIT LOG
create policy "Only admins can read audit logs"
on public.audit_log for select to authenticated
using (public.is_admin());

-- Grant authenticated users permission to execute the helper functions.
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_merchant_member(uuid) to authenticated;
grant execute on function public.is_customer_self(uuid) to authenticated;

commit;