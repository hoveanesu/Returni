-- RETURNi: customer Prices tab and BackPay leaderboard. Safe to run again.
-- Adds one column and three functions. Changes and deletes no existing data.
-- Leaderboard: all-time BackPay earned across all businesses, registered customers only.

begin;

alter table public.customers
  add column if not exists show_on_leaderboard boolean not null default true;

-- RETURNi Prices from the businesses this customer has bought from.
create or replace function public.customer_prices()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_customer uuid;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;
  select id into v_customer from public.customers where profile_id = auth.uid();
  if v_customer is null then return null; end if;

  return coalesce((
    select jsonb_agg(t.item order by (t.item ->> 'status') = 'ready' desc, t.shop, t.title)
    from (
      select
        s.name as shop,
        o.title,
        jsonb_build_object(
          'offerId', o.id,
          'merchantId', s.id,
          'merchantName', s.name,
          'product', o.title,
          'category', coalesce(o.category, 'General'),
          'standardCents', o.regular_price_cents,
          'returniCents', o.returni_price_cents,
          'backpayCents', o.backpay_required_cents,
          'balanceCents', s.balance,
          'purchases', s.purchases,
          'eligibility', o.eligibility,
          'endsAt', o.ends_at,
          'left', case when o.redemption_limit is null then null
                  else o.redemption_limit - (select count(*) from public.redemptions d
                         where d.offer_id = o.id and d.status = 'completed') end,
          'status', case
            when o.eligibility = 'Frequent customers (10+ purchases)' and s.purchases < 10
              then 'needs_purchases'
            when s.balance < o.backpay_required_cents then 'needs_backpay'
            else 'ready' end
        ) as item
      from public.offers o
      join (
        select m.id, m.name, count(r.id) as purchases,
               public.backpay_balance(m.id, v_customer) as balance
        from public.merchants m
        join public.receipts r on r.merchant_id = m.id and r.customer_id = v_customer
        where m.status not in ('suspended', 'closed')
        group by m.id, m.name
      ) s on s.id = o.merchant_id
      where o.active
        and (o.starts_at is null or o.starts_at <= now())
        and (o.ends_at is null or o.ends_at > now())
        and (o.redemption_limit is null or o.redemption_limit > (
          select count(*) from public.redemptions d
          where d.offer_id = o.id and d.status = 'completed'))
    ) t
  ), '[]'::jsonb);
end;
$$;

-- Top 10 customers by BackPay earned across all businesses, plus the caller's own rank.
-- Other customers appear as first name and last initial only, never a phone number.
create or replace function public.customer_leaderboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_customer uuid;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;
  select id into v_customer from public.customers where profile_id = auth.uid();
  if v_customer is null then return null; end if;

  return (
    with ranked as (
      select e.id as customer_id, e.visible, e.total as earned,
             rank() over (order by e.total desc) as rnk,
             case
               when nullif(trim(e.full_name), '') is null then 'RETURNi member'
               when split_part(trim(e.full_name), ' ', 1) = (regexp_match(trim(e.full_name), '(\S+)$'))[1]
                 then split_part(trim(e.full_name), ' ', 1)
               else split_part(trim(e.full_name), ' ', 1) || ' ' ||
                    upper(left((regexp_match(trim(e.full_name), '(\S+)$'))[1], 1)) || '.'
             end as label
      from (
        select c.id, c.full_name, c.show_on_leaderboard as visible, sum(l.amount_cents) as total
        from public.customers c
        join public.backpay_ledger l
          on l.customer_id = c.id and l.entry_type in ('earn', 'reverse')
        where c.profile_id is not null
        group by c.id, c.full_name, c.show_on_leaderboard
        having sum(l.amount_cents) > 0
      ) e
    )
    select jsonb_build_object(
      'me', coalesce(
        (select jsonb_build_object('rank', r.rnk, 'earnedCents', r.earned, 'visible', r.visible)
         from ranked r where r.customer_id = v_customer),
        jsonb_build_object('rank', null, 'earnedCents', 0,
          'visible', (select show_on_leaderboard from public.customers where id = v_customer))),
      'top', coalesce((
        select jsonb_agg(jsonb_build_object(
          'rank', x.rnk,
          'name', case when x.customer_id = v_customer then 'You'
                       when not x.visible then 'Private member'
                       else x.label end,
          'earnedCents', x.earned,
          'isMe', x.customer_id = v_customer
        ) order by x.rnk, x.earned desc)
        from (select * from ranked order by rnk limit 10) x
      ), '[]'::jsonb),
      'participants', (select count(*) from ranked)
    )
  );
end;
$$;

create or replace function public.set_leaderboard_visibility(p_visible boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;
  update public.customers set show_on_leaderboard = coalesce(p_visible, true)
  where profile_id = auth.uid();
end;
$$;

revoke all on function public.customer_prices() from public;
revoke all on function public.customer_leaderboard() from public;
revoke all on function public.set_leaderboard_visibility(boolean) from public;
grant execute on function public.customer_prices() to authenticated;
grant execute on function public.customer_leaderboard() to authenticated;
grant execute on function public.set_leaderboard_visibility(boolean) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.customer_prices() from anon;
    revoke all on function public.customer_leaderboard() from anon;
    revoke all on function public.set_leaderboard_visibility(boolean) from anon;
  end if;
end;
$$;

commit;
