-- RETURNi migration 006: merchant profile fields, branches, merchant settings
-- Adds to the existing schema. Deletes and changes no existing data.

begin;

-- 1. Extra business profile fields
alter table public.merchants
  add column description text,
  add column whatsapp text;

-- 2. Branches (deactivated, never deleted, so past sales keep their branch)
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  address text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_branches_merchant on public.branches(merchant_id);

alter table public.branches enable row level security;

create policy "Merchant members can read branches"
on public.branches for select to authenticated
using (public.is_merchant_member(merchant_id) or public.is_admin());

create policy "Merchant owners can add branches"
on public.branches for insert to authenticated
with check (
  exists (select 1 from public.merchants m
          where m.id = merchant_id and m.owner_id = auth.uid())
);

create policy "Merchant owners can update branches"
on public.branches for update to authenticated
using (
  exists (select 1 from public.merchants m
          where m.id = merchant_id and m.owner_id = auth.uid())
)
with check (
  exists (select 1 from public.merchants m
          where m.id = merchant_id and m.owner_id = auth.uid())
);

-- 3. Receipt, notification and security settings (one row per merchant)
create table public.merchant_settings (
  merchant_id uuid primary key references public.merchants(id) on delete cascade,
  receipt_footer text not null
    default 'Thank you for shopping with us. Every purchase deserves more.',
  receipt_contact_line text not null default '',
  receipt_show_branch boolean not null default true,
  receipt_show_backpay_balance boolean not null default true,
  receipt_show_registration_link boolean not null default true,
  notify_whatsapp_receipts boolean not null default true,
  notify_reward_alerts boolean not null default true,
  notify_expiry_reminders boolean not null default true,
  notify_promotional boolean not null default false,
  notify_new_customer boolean not null default false,
  notify_large_redemption boolean not null default true,
  session_timeout_min integer not null default 30
    check (session_timeout_min in (15, 30, 60, 120)),
  require_approval_for_reversal boolean not null default true,
  mask_phones_for_cashiers boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.merchant_settings enable row level security;

create policy "Merchant members can read settings"
on public.merchant_settings for select to authenticated
using (public.is_merchant_member(merchant_id) or public.is_admin());

create policy "Merchant owners can add settings"
on public.merchant_settings for insert to authenticated
with check (
  exists (select 1 from public.merchants m
          where m.id = merchant_id and m.owner_id = auth.uid())
);

create policy "Merchant owners can update settings"
on public.merchant_settings for update to authenticated
using (
  exists (select 1 from public.merchants m
          where m.id = merchant_id and m.owner_id = auth.uid())
)
with check (
  exists (select 1 from public.merchants m
          where m.id = merchant_id and m.owner_id = auth.uid())
);

-- 4. Profile update through one function, so owners can change profile
--    fields but never the BackPay rate, expiry or account status.
create or replace function public.update_merchant_profile(
  p_merchant_id uuid,
  p_name text,
  p_business_type text,
  p_description text,
  p_whatsapp text,
  p_phone text,
  p_email text,
  p_address text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.merchants
    where id = p_merchant_id and owner_id = auth.uid()
  ) then
    raise exception 'Not allowed';
  end if;

  if length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'Business name is required';
  end if;

  update public.merchants
  set name = trim(p_name),
      business_type = p_business_type,
      description = p_description,
      whatsapp = p_whatsapp,
      phone = p_phone,
      email = p_email,
      address = p_address,
      updated_at = now()
  where id = p_merchant_id;
end;
$$;

revoke all on function public.update_merchant_profile(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.update_merchant_profile(uuid, text, text, text, text, text, text, text) to authenticated;

-- 5. Give existing merchants (Netro, Aneash) their starting rows
insert into public.merchant_settings (merchant_id)
select id from public.merchants
on conflict (merchant_id) do nothing;

insert into public.branches (merchant_id, name)
select m.id, 'Main branch'
from public.merchants m
where not exists (select 1 from public.branches b where b.merchant_id = m.id);

commit;