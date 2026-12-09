-- RETURNi: customer Gold Drop screen with previous winners. Safe to run again.
-- Needs the Gold Drop migration (009) to be run already. Changes no existing data.
-- Winners are shown as first name and last initial. A customer who hides their name
-- on the BackPay leaderboard also appears as "Private winner".

begin;

alter table public.customers
  add column if not exists show_on_leaderboard boolean not null default true;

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
      join public.receipts r on r.id = g.receipt_id
      where g.gold_drop_id = v_draw.id and g.customer_id = v_customer
        and not exists (select 1 from public.backpay_ledger v
                        where v.receipt_id = r.id and v.entry_type = 'reverse')
    ), 0),
    'participants', coalesce((
      select count(distinct g.customer_id) from public.gold_drop_entries g
      where g.gold_drop_id = v_draw.id
    ), 0),
    'totalEntries', (
      select count(*) from public.gold_drop_entries g
      join public.receipts r on r.id = g.receipt_id
      where g.customer_id = v_customer
        and not exists (select 1 from public.backpay_ledger v
                        where v.receipt_id = r.id and v.entry_type = 'reverse')
    ),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'receiptNo', r.receipt_number,
        'merchantName', m.name,
        'amountCents', r.total_cents,
        'at', r.purchased_at,
        'drawAt', d.draw_at,
        'status', case
          when exists (select 1 from public.backpay_ledger v
                       where v.receipt_id = r.id and v.entry_type = 'reverse') then 'Void'
          when d.draw_at > now() then 'In next draw'
          else 'Drawn' end
      ) order by r.purchased_at desc)
      from (
        select * from public.gold_drop_entries
        where customer_id = v_customer order by created_at desc limit 20
      ) g
      join public.gold_drops d on d.id = g.gold_drop_id
      join public.receipts r on r.id = g.receipt_id
      join public.merchants m on m.id = r.merchant_id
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

revoke all on function public.customer_golddrop() from public;
grant execute on function public.customer_golddrop() to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.customer_golddrop() from anon;
  end if;
end;
$$;

commit;
