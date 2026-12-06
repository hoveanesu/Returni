-- RETURNi migration 009: weekly Gold Drop campaign and merchant entry list.
-- Draw closes every Sunday 18:00 Harare time. Safe to run again.
-- No draw is run and no winner is chosen by this migration.

begin;

create unique index if not exists uq_weekly_gold_drop
  on public.gold_drops (draw_at) where name = 'Weekly Gold Drop';

-- Creates the campaign for the current week if it does not exist yet.
create or replace function public.ensure_weekly_gold_drop()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_local timestamp := now() at time zone 'Africa/Harare';
  v_draw timestamp := date_trunc('week', v_local) + interval '6 days 18 hours';
begin
  if v_draw <= v_local then
    v_draw := v_draw + interval '7 days';
  end if;

  insert into public.gold_drops (name, status, starts_at, ends_at, draw_at)
  values (
    'Weekly Gold Drop', 'active',
    (v_draw - interval '7 days') at time zone 'Africa/Harare',
    v_draw at time zone 'Africa/Harare',
    v_draw at time zone 'Africa/Harare'
  )
  on conflict (draw_at) where name = 'Weekly Gold Drop' do nothing;
end;
$$;

-- Runs just before any sale is saved, so record_sale always finds a campaign.
create or replace function public.receipts_ensure_gold_drop()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ensure_weekly_gold_drop();
  return new;
end;
$$;

drop trigger if exists trg_receipts_gold_drop on public.receipts;
create trigger trg_receipts_gold_drop
  before insert on public.receipts
  for each row execute function public.receipts_ensure_gold_drop();

-- Entries from one business's sales only.
create or replace function public.gold_drop_data(p_merchant_id uuid)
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

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id,
      'receiptNo', r.receipt_number,
      'phone', c.phone,
      'customer', coalesce(c.full_name, 'Customer'),
      'amountCents', r.total_cents,
      'createdAt', r.purchased_at,
      'status', case
        when exists (select 1 from public.backpay_ledger v
                     where v.receipt_id = r.id and v.entry_type = 'reverse') then 'Void'
        when c.profile_id is null then 'Held'
        else 'Confirmed' end,
      'drawAt', d.draw_at
    ) order by r.purchased_at desc)
    from public.gold_drop_entries g
    join public.gold_drops d on d.id = g.gold_drop_id
    join public.receipts r on r.id = g.receipt_id
    join public.customers c on c.id = g.customer_id
    where r.merchant_id = p_merchant_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.ensure_weekly_gold_drop() from public;
revoke all on function public.receipts_ensure_gold_drop() from public;
revoke all on function public.gold_drop_data(uuid) from public;
grant execute on function public.gold_drop_data(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.ensure_weekly_gold_drop() from anon, authenticated;
    revoke all on function public.receipts_ensure_gold_drop() from anon, authenticated;
    revoke all on function public.gold_drop_data(uuid) from anon;
  end if;
end;
$$;

select public.ensure_weekly_gold_drop();

commit;
