-- RETURNi Gold Drop: prizes are vouchers spent inside RETURNi (no cash or EcoCash payouts).
-- Run AFTER golddrop_claim.sql. The winner claims a voucher code; any active RETURNi
-- business can look it up and redeem it once. Safe to run once; re-running is harmless.
begin;

alter table public.gold_drop_winners
  add column if not exists voucher_expires_at timestamptz,
  add column if not exists redeemed_at timestamptz,
  add column if not exists redeemed_merchant_id uuid references public.merchants(id);

alter table public.gold_drop_winners drop constraint if exists gold_drop_winners_claim_method_check;
alter table public.gold_drop_winners add constraint gold_drop_winners_claim_method_check
  check (claim_method is null or claim_method in ('ecocash', 'collect', 'voucher'));

-- ---------- customer: claim the voucher ----------
drop function if exists public.customer_claim_prize(uuid, text, text);
create or replace function public.customer_claim_prize(p_winner uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.customers%rowtype;
  w public.gold_drop_winners%rowtype;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  select * into c from public.customers where profile_id = auth.uid();
  if not found then raise exception 'Your RETURNi account was not found.'; end if;
  select * into w from public.gold_drop_winners where id = p_winner and customer_id = c.id for update;
  if not found then raise exception 'This prize was not found on your account.'; end if;
  if w.status in ('claimed', 'paid') then raise exception 'This voucher has already been claimed.'; end if;
  if w.status = 'cancelled' then raise exception 'This prize is no longer available.'; end if;
  if w.claim_deadline is not null and w.claim_deadline < now() then
    raise exception 'The claim window for this prize has closed. Please contact RETURNi support.';
  end if;
  update public.gold_drop_winners
    set status = 'claimed', claim_method = 'voucher', claim_contact = null, claimed_at = now(),
        voucher_expires_at = now() + interval '60 days'
    where id = w.id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'winner_claim_requested', 'winner', w.id,
          jsonb_build_object('from', w.status, 'method', 'voucher', 'code', w.claim_code));
  perform public.notify_customer(c.id, 'win', 'Your Gold Drop voucher is ready',
    'Show code ' || w.claim_code || ' at any participating RETURNi store.', null, null, 'claim:' || w.id);
  return jsonb_build_object('code', w.claim_code);
end;
$$;

-- ---------- customer: my wins (now with voucher details) ----------
create or replace function public.customer_gold_wins()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.customers%rowtype;
  v_month timestamptz := date_trunc('month', now() at time zone 'Africa/Harare') at time zone 'Africa/Harare';
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  select * into c from public.customers where profile_id = auth.uid();
  if not found then return null; end if;
  return jsonb_build_object(
    'inviteCode', c.referral_code,
    'wins', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'prize', coalesce(nullif(trim(w.prize_description), ''), 'Gold Drop prize'),
        'prizeValueCents', w.prize_value_cents, 'status', w.status, 'code', w.claim_code,
        'deadline', w.claim_deadline, 'expired', (w.status in ('selected', 'notified') and w.claim_deadline < now()),
        'method', w.claim_method, 'wonAt', w.selected_at,
        'voucherExpiresAt', w.voucher_expires_at,
        'voucherExpired', (w.status = 'claimed' and w.voucher_expires_at < now()),
        'redeemedAt', w.redeemed_at,
        'redeemedMerchant', (select name from public.merchants where id = w.redeemed_merchant_id))
        order by w.selected_at desc)
      from public.gold_drop_winners w where w.customer_id = c.id and w.status <> 'cancelled'), '[]'::jsonb),
    'winnersThisMonth', (select count(*) from public.gold_drop_winners where status <> 'cancelled' and selected_at >= v_month),
    'winnersTotal', (select count(*) from public.gold_drop_winners where status <> 'cancelled'),
    'paidOutCents', (select coalesce(sum(prize_value_cents), 0) from public.gold_drop_winners where status = 'paid'));
end;
$$;

-- ---------- merchant: look up and redeem a voucher ----------
create or replace function public.merchant_lookup_voucher(p_merchant_id uuid, p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  w public.gold_drop_winners%rowtype;
  v_code text := upper(trim(coalesce(p_code, '')));
  v_state text;
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;
  if not exists (select 1 from public.merchants where id = p_merchant_id and status = 'active') then
    raise exception 'Your business must be approved before redeeming vouchers.';
  end if;
  if v_code !~ '^GD-' then v_code := 'GD-' || v_code; end if;
  select * into w from public.gold_drop_winners where claim_code = v_code;
  if not found then raise exception 'Voucher code not found. Check the code and try again.'; end if;
  v_state := case
    when w.status = 'paid' then 'redeemed'
    when w.status = 'cancelled' then 'cancelled'
    when w.status <> 'claimed' then 'not_claimed'
    when w.voucher_expires_at < now() then 'expired'
    else 'valid' end;
  return jsonb_build_object(
    'code', w.claim_code, 'state', v_state, 'prize', coalesce(nullif(trim(w.prize_description), ''), 'Gold Drop prize'),
    'valueCents', w.prize_value_cents, 'expiresAt', w.voucher_expires_at, 'redeemedAt', w.redeemed_at,
    'customer', (select split_part(coalesce(nullif(trim(full_name), ''), 'RETURNi member'), ' ', 1)
                 from public.customers where id = w.customer_id));
end;
$$;

create or replace function public.merchant_redeem_voucher(p_merchant_id uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.gold_drop_winners%rowtype;
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text;
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;
  select name into v_name from public.merchants where id = p_merchant_id and status = 'active';
  if v_name is null then raise exception 'Your business must be approved before redeeming vouchers.'; end if;
  if v_code !~ '^GD-' then v_code := 'GD-' || v_code; end if;
  select * into w from public.gold_drop_winners where claim_code = v_code for update;
  if not found then raise exception 'Voucher code not found. Check the code and try again.'; end if;
  if w.status = 'paid' then raise exception 'This voucher was already redeemed.'; end if;
  if w.status = 'cancelled' then raise exception 'This voucher has been cancelled.'; end if;
  if w.status <> 'claimed' then raise exception 'The winner has not claimed this voucher yet.'; end if;
  if w.voucher_expires_at < now() then raise exception 'This voucher has expired.'; end if;
  update public.gold_drop_winners
    set status = 'paid', redeemed_at = now(), redeemed_merchant_id = p_merchant_id
    where id = w.id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'voucher_redeemed', 'winner', w.id,
          jsonb_build_object('merchantId', p_merchant_id, 'code', w.claim_code, 'valueCents', w.prize_value_cents));
  perform public.notify_customer(w.customer_id, 'win', 'Voucher redeemed',
    'Your Gold Drop voucher was used at ' || v_name || '.', null, p_merchant_id, 'redeem:' || w.id);
  return jsonb_build_object('prize', coalesce(nullif(trim(w.prize_description), ''), 'Gold Drop prize'),
                            'valueCents', w.prize_value_cents);
end;
$$;

-- ---------- admin: winners show voucher + where it was redeemed ----------
create or replace function public.admin_gold_drop_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'draws', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'name', d.name, 'status', d.status, 'startsAt', d.starts_at, 'drawAt', d.draw_at,
        'entries', (select count(*) from public.gold_drop_entries g where g.gold_drop_id = d.id),
        'eligible', (select count(*) from public.gold_drop_entries g join public.customers c on c.id = g.customer_id
                     where g.gold_drop_id = d.id and c.profile_id is not null
                       and not (g.receipt_id is not null and exists (select 1 from public.backpay_ledger v where v.receipt_id = g.receipt_id and v.entry_type = 'reverse'))),
        'held', (select count(*) from public.gold_drop_entries g join public.customers c on c.id = g.customer_id
                 where g.gold_drop_id = d.id and c.profile_id is null),
        'drawable', d.status = 'active' and d.draw_at is not null and d.draw_at <= now()
                    and not exists (select 1 from public.gold_drop_winners w where w.gold_drop_id = d.id),
        'winners', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'customerId', w.customer_id,
            'customer', coalesce(c.full_name, 'Customer'), 'phone', c.phone, 'prize', w.prize_description,
            'prizeCents', w.prize_value_cents, 'status', w.status, 'at', w.selected_at,
            'claimCode', w.claim_code, 'claimMethod', w.claim_method, 'claimContact', w.claim_contact,
            'claimedAt', w.claimed_at, 'deadline', w.claim_deadline, 'shares', w.share_count,
            'voucherExpiresAt', w.voucher_expires_at, 'redeemedAt', w.redeemed_at,
            'redeemedMerchant', (select name from public.merchants where id = w.redeemed_merchant_id)))
          from public.gold_drop_winners w join public.customers c on c.id = w.customer_id where w.gold_drop_id = d.id), '[]'::jsonb)
      ) order by d.draw_at desc)
      from (select * from public.gold_drops order by draw_at desc nulls last limit 30) d), '[]'::jsonb));
end;
$$;


revoke all on function public.customer_claim_prize(uuid) from public;
revoke all on function public.merchant_lookup_voucher(uuid, text) from public;
revoke all on function public.merchant_redeem_voucher(uuid, text) from public;
grant execute on function public.customer_claim_prize(uuid) to authenticated;
grant execute on function public.merchant_lookup_voucher(uuid, text) to authenticated;
grant execute on function public.merchant_redeem_voucher(uuid, text) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.customer_claim_prize(uuid) from anon;
    revoke all on function public.merchant_lookup_voucher(uuid, text) from anon;
    revoke all on function public.merchant_redeem_voucher(uuid, text) from anon;
  end if;
end;
$$;

commit;
