-- RETURNi migration 004: one read-only function for Recent Transactions,
-- Analytics and Customers. Safe to run again.

begin;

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
        'backpayRedeemedCents', 0,
        'balanceAfterCents', (
          select coalesce(sum(l.amount_cents), 0) from public.backpay_ledger l
          where l.merchant_id = p_merchant_id and l.customer_id = r.customer_id
            and l.created_at <= r.created_at
        ),
        'redemptionRefs', '[]'::jsonb,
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
        'backpayCents', (
          select coalesce(sum(amount_cents), 0) from public.backpay_ledger l
          where l.merchant_id = p_merchant_id and l.customer_id = c.id
            and (l.entry_type <> 'earn' or l.expires_at is null or l.expires_at > now())
        ),
        'earnedCents', (
          select coalesce(sum(amount_cents), 0) from public.backpay_ledger l
          where l.merchant_id = p_merchant_id and l.customer_id = c.id and l.entry_type = 'earn'
        ),
        'redeemedCents', (
          select coalesce(-sum(amount_cents), 0) from public.backpay_ledger l
          where l.merchant_id = p_merchant_id and l.customer_id = c.id and l.entry_type = 'redeem'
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

revoke all on function public.merchant_data(uuid) from public;
grant execute on function public.merchant_data(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.merchant_data(uuid) from anon;
  end if;
end;
$$;

commit;
