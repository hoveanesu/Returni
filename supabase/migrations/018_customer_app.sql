-- RETURNi migration 018: data for the customer app.
-- Every function reads only the signed-in customer's own records.

begin;

create or replace function public.customer_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_c public.customers%rowtype;
begin
  select * into v_c from public.customers where profile_id = auth.uid();
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'name', v_c.full_name,
    'phone', v_c.phone,
    'memberSince', v_c.created_at,
    'backpayCents', coalesce((
      select sum(public.backpay_balance(r.merchant_id, v_c.id))
      from (select distinct merchant_id from public.receipts where customer_id = v_c.id) r
    ), 0),
    'goldDropEntries', (
      select count(*) from public.gold_drop_entries e
      join public.gold_drops d on d.id = e.gold_drop_id
      where e.customer_id = v_c.id and d.status = 'active'
    ),
    'nextDrawAt', (
      select min(d.draw_at) from public.gold_drops d
      where d.status = 'active' and d.draw_at > now()
    ),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', t.kind, 'title', t.title, 'amountCents', t.amount, 'at', t.ts
      ) order by t.ts desc)
      from (
        select * from (
          select 'purchase'::text as kind, 'Purchase at ' || m.name as title,
                 r.total_cents as amount, r.purchased_at as ts
          from public.receipts r
          join public.merchants m on m.id = r.merchant_id
          where r.customer_id = v_c.id
          union all
          select 'backpay'::text,
                 case l.entry_type
                   when 'earn' then 'BackPay earned'
                   when 'redeem' then 'BackPay redeemed'
                   when 'reverse' then 'BackPay reversed'
                   else 'BackPay adjustment' end,
                 l.amount_cents, l.created_at
          from public.backpay_ledger l
          where l.customer_id = v_c.id
        ) u
        order by u.ts desc
        limit 6
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.customer_purchases(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_c public.customers%rowtype;
begin
  select * into v_c from public.customers where profile_id = auth.uid();
  if not found then
    return null;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'receiptNo', r.receipt_number,
      'merchantName', m.name,
      'totalCents', r.total_cents,
      'discountCents', r.discount_cents,
      'at', r.purchased_at,
      'earnedCents', coalesce((
        select sum(l.amount_cents) from public.backpay_ledger l
        where l.receipt_id = r.id and l.entry_type = 'earn'
      ), 0),
      'redeemedCents', coalesce((
        select -sum(l.amount_cents) from public.backpay_ledger l
        where l.receipt_id = r.id and l.entry_type = 'redeem'
      ), 0),
      'reversed', exists (
        select 1 from public.backpay_ledger l
        where l.receipt_id = r.id and l.entry_type = 'reverse'
      ),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', i.name, 'qty', i.quantity, 'unitCents', i.unit_price_cents
        ) order by i.created_at, i.id)
        from public.receipt_items i where i.receipt_id = r.id
      ), '[]'::jsonb)
    ) order by r.purchased_at desc)
    from (
      select * from public.receipts
      where customer_id = v_c.id
      order by purchased_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) r
    join public.merchants m on m.id = r.merchant_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.customer_backpay()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_c public.customers%rowtype;
begin
  select * into v_c from public.customers where profile_id = auth.uid();
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'balanceCents', coalesce((
      select sum(public.backpay_balance(x.merchant_id, v_c.id))
      from (select distinct merchant_id from public.receipts where customer_id = v_c.id) x
    ), 0),
    'earnedCents', coalesce((
      select sum(amount_cents) from public.backpay_ledger
      where customer_id = v_c.id and entry_type = 'earn'
    ), 0),
    'redeemedCents', coalesce((
      select -sum(amount_cents) from public.backpay_ledger
      where customer_id = v_c.id and entry_type = 'redeem'
    ), 0),
    'merchants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'merchantId', m.id,
        'merchantName', m.name,
        'balanceCents', public.backpay_balance(m.id, v_c.id),
        'earnedCents', coalesce((
          select sum(l.amount_cents) from public.backpay_ledger l
          where l.merchant_id = m.id and l.customer_id = v_c.id and l.entry_type = 'earn'
        ), 0),
        'redeemedCents', coalesce((
          select -sum(l.amount_cents) from public.backpay_ledger l
          where l.merchant_id = m.id and l.customer_id = v_c.id and l.entry_type = 'redeem'
        ), 0)
      ) order by m.name)
      from public.merchants m
      where m.id in (select merchant_id from public.receipts where customer_id = v_c.id)
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', h.entry_type,
        'merchantName', h.merchant_name,
        'description', h.description,
        'amountCents', h.amount_cents,
        'at', h.created_at,
        'expiresAt', h.expires_at
      ) order by h.created_at desc)
      from (
        select l.entry_type, m.name as merchant_name, l.description,
               l.amount_cents, l.created_at, l.expires_at
        from public.backpay_ledger l
        join public.merchants m on m.id = l.merchant_id
        where l.customer_id = v_c.id
        order by l.created_at desc
        limit 30
      ) h
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.customer_overview() from public, anon;
grant execute on function public.customer_overview() to authenticated;
revoke all on function public.customer_purchases(integer) from public, anon;
grant execute on function public.customer_purchases(integer) to authenticated;
revoke all on function public.customer_backpay() from public, anon;
grant execute on function public.customer_backpay() to authenticated;

commit;
