-- RETURNi: customer Engagement tab (offers, invite a friend, notifications) and Gold Drop
-- with previous winners. Safe to run again. Replaces customer_golddrop.sql: run this one only.
-- Needs the Gold Drop migration (009). Deletes no data.
--
-- Invite a friend: each customer earns 1 Gold Drop entry for each of the first 3 invites
-- they send in a draw week. Entries from invites have no receipt, so receipt_id may be empty.

begin;

alter table public.customers
  add column if not exists show_on_leaderboard boolean not null default true,
  add column if not exists referral_code text;
create unique index if not exists uq_customers_referral_code
  on public.customers (referral_code) where referral_code is not null;

alter table public.gold_drop_entries alter column receipt_id drop not null;
alter table public.gold_drop_entries
  add column if not exists source text not null default 'purchase';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gold_drop_entries_source_check') then
    alter table public.gold_drop_entries
      add constraint gold_drop_entries_source_check check (source in ('purchase', 'invite'));
  end if;
end;
$$;

create table if not exists public.invite_shares (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  gold_drop_id uuid not null references public.gold_drops(id),
  rewarded boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_invite_shares_customer on public.invite_shares(customer_id, gold_drop_id);
alter table public.invite_shares enable row level security;
revoke all on public.invite_shares from public;

create or replace function public.customer_golddrop()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer uuid;
  v_draw public.gold_drops%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;
  select id into v_customer from public.customers where profile_id = auth.uid();
  if v_customer is null then return null; end if;

  -- Make sure this week's campaign exists, so there is always a next draw to show.
  perform public.ensure_weekly_gold_drop();

  select * into v_draw from public.gold_drops
  where status = 'active' and draw_at > now()
  order by draw_at limit 1;

  return jsonb_build_object(
    'nextDrawAt', v_draw.draw_at,
    'thisDrawEntries', coalesce((
      select count(*) from public.gold_drop_entries g
      left join public.receipts r on r.id = g.receipt_id
      where g.gold_drop_id = v_draw.id and g.customer_id = v_customer
        and (r.id is null or not exists (select 1 from public.backpay_ledger v
                        where v.receipt_id = r.id and v.entry_type = 'reverse'))
    ), 0),
    'participants', coalesce((
      select count(distinct g.customer_id) from public.gold_drop_entries g
      where g.gold_drop_id = v_draw.id
    ), 0),
    'totalEntries', (
      select count(*) from public.gold_drop_entries g
      left join public.receipts r on r.id = g.receipt_id
      where g.customer_id = v_customer
        and (r.id is null or not exists (select 1 from public.backpay_ledger v
                        where v.receipt_id = r.id and v.entry_type = 'reverse'))
    ),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'receiptNo', r.receipt_number,
        'merchantName', coalesce(m.name, 'Invite a friend'),
        'amountCents', r.total_cents,
        'at', coalesce(r.purchased_at, g.created_at),
        'drawAt', d.draw_at,
        'status', case
          when r.id is not null and exists (select 1 from public.backpay_ledger v
                       where v.receipt_id = r.id and v.entry_type = 'reverse') then 'Void'
          when d.draw_at > now() then 'In next draw'
          else 'Drawn' end
      ) order by coalesce(r.purchased_at, g.created_at) desc)
      from (
        select * from public.gold_drop_entries
        where customer_id = v_customer order by created_at desc limit 20
      ) g
      join public.gold_drops d on d.id = g.gold_drop_id
      left join public.receipts r on r.id = g.receipt_id
      left join public.merchants m on m.id = r.merchant_id
    ), '[]'::jsonb),
    'winners', coalesce((
      select jsonb_agg(jsonb_build_object(
        'drawAt', d.draw_at,
        'prize', coalesce(nullif(trim(w.prize_description), ''), 'Gold Drop prize'),
        'prizeValueCents', w.prize_value_cents,
        'name', case
          when c.id = v_customer then 'You'
          when not c.show_on_leaderboard then 'Private winner'
          when nullif(trim(c.full_name), '') is null then 'RETURNi member'
          when split_part(trim(c.full_name), ' ', 1) = (regexp_match(trim(c.full_name), '(\S+)$'))[1]
            then split_part(trim(c.full_name), ' ', 1)
          else split_part(trim(c.full_name), ' ', 1) || ' ' ||
               upper(left((regexp_match(trim(c.full_name), '(\S+)$'))[1], 1)) || '.'
          end,
        'isMe', c.id = v_customer,
        'status', case when c.id = v_customer then w.status else null end
      ) order by d.draw_at desc, w.selected_at desc)
      from (
        select * from public.gold_drop_winners
        where status <> 'cancelled' order by selected_at desc limit 20
      ) w
      join public.gold_drops d on d.id = w.gold_drop_id
      join public.customers c on c.id = w.customer_id
    ), '[]'::jsonb)
  );
end;
$$;


-- Called when the customer taps "Send on WhatsApp".
create or replace function public.record_invite_share()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer uuid;
  v_draw public.gold_drops%rowtype;
  v_used integer;
  v_total integer;
  v_awarded boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;
  -- One tap at a time per customer, so the weekly limit cannot be beaten by double taps.
  select id into v_customer from public.customers where profile_id = auth.uid() for update;
  if v_customer is null then
    raise exception 'Your RETURNi account was not found.';
  end if;

  perform public.ensure_weekly_gold_drop();
  select * into v_draw from public.gold_drops
  where status = 'active' and draw_at > now() order by draw_at limit 1;
  if v_draw.id is null then
    raise exception 'No draw is open right now.';
  end if;

  select count(*) filter (where rewarded), count(*) into v_used, v_total
  from public.invite_shares where customer_id = v_customer and gold_drop_id = v_draw.id;

  if v_total >= 30 then
    raise exception 'You have reached the invite limit for this week.';
  end if;

  if v_used < 3 then
    insert into public.invite_shares (customer_id, gold_drop_id, rewarded)
    values (v_customer, v_draw.id, true);
    insert into public.gold_drop_entries (gold_drop_id, receipt_id, customer_id, source)
    values (v_draw.id, null, v_customer, 'invite');
    v_used := v_used + 1;
    v_awarded := true;
  else
    insert into public.invite_shares (customer_id, gold_drop_id, rewarded)
    values (v_customer, v_draw.id, false);
  end if;

  return jsonb_build_object('awarded', v_awarded, 'used', v_used, 'remaining', 3 - v_used);
end;
$$;

-- Everything on the Engagement tab in one call.
create or replace function public.customer_engagement()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer uuid;
  v_code text;
  v_draw public.gold_drops%rowtype;
  v_used integer;
  v_today date := (now() at time zone 'Africa/Harare')::date;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;
  select id, referral_code into v_customer, v_code
  from public.customers where profile_id = auth.uid();
  if v_customer is null then return null; end if;

  if v_code is null then
    loop
      v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      begin
        update public.customers set referral_code = v_code where id = v_customer;
        exit;
      exception when unique_violation then
        null; -- very unlikely clash: try another code
      end;
    end loop;
  end if;

  perform public.ensure_weekly_gold_drop();
  select * into v_draw from public.gold_drops
  where status = 'active' and draw_at > now() order by draw_at limit 1;
  select count(*) filter (where rewarded) into v_used
  from public.invite_shares where customer_id = v_customer and gold_drop_id = v_draw.id;

  return jsonb_build_object(
    'inviteCode', v_code,
    'invite', jsonb_build_object(
      'used', coalesce(v_used, 0), 'perWeek', 3, 'drawAt', v_draw.draw_at),

    'promotions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'merchantName', s.name, 'name', p.name, 'type', p.promo_type,
        'boostPct', p.boost_pct, 'discountPct', p.discount_pct, 'products', p.products,
        'endsOn', p.end_date) order by p.end_date, p.created_at)
      from (
        select m.id, m.name,
          case
            when floor(extract(epoch from now() - max(r.purchased_at)) / 86400) > 30 then 'Inactive'
            when floor(extract(epoch from now() - min(r.purchased_at)) / 86400) <= 30 then 'New'
            when count(*) >= 10 then 'Frequent'
            else 'Returning' end as segment
        from public.merchants m
        join public.receipts r on r.merchant_id = m.id and r.customer_id = v_customer
        where m.status not in ('suspended', 'closed')
        group by m.id, m.name
      ) s
      join public.promotions p on p.merchant_id = s.id
      where not p.draft and not p.paused
        and p.promo_type in ('BackPay Boost', 'Limited-time discount')
        and v_today between p.start_date and p.end_date
        and p.audience in ('All customers', s.segment)
        and p.budget_cents > coalesce(
          (select sum(u.cost_cents) from public.promotion_uses u where u.promotion_id = p.id), 0)
    ), '[]'::jsonb),

    'notifications', coalesce((
      select jsonb_agg(n.item order by n.at desc)
      from (
        (select l.created_at as at, jsonb_build_object(
           'kind', 'earned',
           'title', 'You earned BackPay',
           'detail', m.name,
           'amountCents', l.amount_cents, 'at', l.created_at) as item
         from public.backpay_ledger l join public.merchants m on m.id = l.merchant_id
         where l.customer_id = v_customer and l.entry_type = 'earn'
           and l.created_at > now() - interval '14 days'
         order by l.created_at desc limit 5)
        union all
        (select now() as at, jsonb_build_object(
           'kind', 'expiring',
           'title', 'BackPay expires within 7 days',
           'detail', x.name,
           'amountCents', x.expiring, 'at', now()) as item
         from (
           select m.id, m.name,
                  public.backpay_balance(m.id, v_customer)
                    - public.backpay_balance(m.id, v_customer, now() + interval '7 days') as expiring
           from public.merchants m
           where exists (select 1 from public.receipts r
                         where r.merchant_id = m.id and r.customer_id = v_customer)
         ) x where x.expiring > 0)
        union all
        (select w.selected_at as at, jsonb_build_object(
           'kind', 'win',
           'title', 'You won ' || coalesce(nullif(trim(w.prize_description), ''), 'a Gold Drop prize'),
           'detail', 'Gold Drop', 'amountCents', null, 'at', w.selected_at) as item
         from public.gold_drop_winners w
         where w.customer_id = v_customer and w.status <> 'cancelled'
         order by w.selected_at desc limit 3)
        union all
        (select o.created_at as at, jsonb_build_object(
           'kind', 'offer',
           'title', 'New RETURNi Price: ' || o.title,
           'detail', m.name, 'amountCents', null, 'at', o.created_at) as item
         from public.offers o join public.merchants m on m.id = o.merchant_id
         where o.active and o.created_at > now() - interval '7 days'
           and exists (select 1 from public.receipts r
                       where r.merchant_id = m.id and r.customer_id = v_customer)
         order by o.created_at desc limit 3)
      ) n
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.customer_golddrop() from public;
revoke all on function public.record_invite_share() from public;
revoke all on function public.customer_engagement() from public;
grant execute on function public.customer_golddrop() to authenticated;
grant execute on function public.record_invite_share() to authenticated;
grant execute on function public.customer_engagement() to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.customer_golddrop() from anon;
    revoke all on function public.record_invite_share() from anon;
    revoke all on function public.customer_engagement() from anon;
  end if;
end;
$$;

commit;
