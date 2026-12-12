-- RETURNi Gold Drop: prize claim + win sharing.
-- Adds claim columns to gold_drop_winners (existing rows, statuses and RLS are untouched),
-- customer functions to claim a prize and to read their wins, and an admin overview that
-- shows the claim details. Safe to run once; re-running is harmless.
begin;

alter table public.gold_drop_winners
  add column if not exists claim_code text,
  add column if not exists claim_deadline timestamptz,
  add column if not exists claim_method text,
  add column if not exists claim_contact text,
  add column if not exists claimed_at timestamptz,
  add column if not exists share_count integer not null default 0;

alter table public.gold_drop_winners drop constraint if exists gold_drop_winners_claim_method_check;
alter table public.gold_drop_winners add constraint gold_drop_winners_claim_method_check
  check (claim_method is null or claim_method in ('ecocash', 'collect'));

-- every winner gets a claim code and a 14 day claim window, automatically
create or replace function public.trg_winner_claim_defaults()
returns trigger language plpgsql as $$
begin
  if new.claim_code is null then
    new.claim_code := 'GD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  end if;
  if new.claim_deadline is null then
    new.claim_deadline := coalesce(new.selected_at, now()) + interval '14 days';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_winner_claim_defaults on public.gold_drop_winners;
create trigger trg_winner_claim_defaults before insert on public.gold_drop_winners
  for each row execute function public.trg_winner_claim_defaults();

update public.gold_drop_winners
set claim_code = 'GD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
where claim_code is null;
update public.gold_drop_winners set claim_deadline = selected_at + interval '14 days'
where claim_deadline is null;
create unique index if not exists gold_drop_winners_claim_code_key on public.gold_drop_winners (claim_code);

-- ---------- customer: claim my prize ----------
create or replace function public.customer_claim_prize(p_winner uuid, p_method text, p_contact text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.customers%rowtype;
  w public.gold_drop_winners%rowtype;
  v_contact text := nullif(trim(coalesce(p_contact, '')), '');
  v_digits text;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  select * into c from public.customers where profile_id = auth.uid();
  if not found then raise exception 'Your RETURNi account was not found.'; end if;
  select * into w from public.gold_drop_winners where id = p_winner and customer_id = c.id for update;
  if not found then raise exception 'This prize was not found on your account.'; end if;
  if w.status in ('claimed', 'paid') then raise exception 'This prize has already been claimed.'; end if;
  if w.status = 'cancelled' then raise exception 'This prize is no longer available.'; end if;
  if w.claim_deadline is not null and w.claim_deadline < now() then
    raise exception 'The claim window for this prize has closed. Please contact RETURNi support.';
  end if;
  if p_method not in ('ecocash', 'collect') then raise exception 'Choose how you want to receive your prize.'; end if;
  if p_method = 'ecocash' then
    v_digits := regexp_replace(coalesce(v_contact, ''), '\D', '', 'g');
    if char_length(v_digits) not between 9 and 13 then
      raise exception 'Enter the EcoCash number the prize should be sent to.';
    end if;
    v_contact := v_digits;
  else
    v_contact := null;
  end if;
  update public.gold_drop_winners
    set status = 'claimed', claim_method = p_method, claim_contact = v_contact, claimed_at = now()
    where id = w.id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'winner_claim_requested', 'winner', w.id,
          jsonb_build_object('from', w.status, 'method', p_method, 'code', w.claim_code));
  perform public.notify_customer(c.id, 'win', 'Prize claim received',
    'Your claim code is ' || w.claim_code || '. We will send your prize shortly.', null, null, 'claim:' || w.id);
  return jsonb_build_object('code', w.claim_code, 'method', p_method);
end;
$$;

-- ---------- customer: my wins + public excitement numbers ----------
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
        'method', w.claim_method, 'wonAt', w.selected_at)
        order by w.selected_at desc)
      from public.gold_drop_winners w where w.customer_id = c.id and w.status <> 'cancelled'), '[]'::jsonb),
    'winnersThisMonth', (select count(*) from public.gold_drop_winners where status <> 'cancelled' and selected_at >= v_month),
    'winnersTotal', (select count(*) from public.gold_drop_winners where status <> 'cancelled'),
    'paidOutCents', (select coalesce(sum(prize_value_cents), 0) from public.gold_drop_winners where status = 'paid'));
end;
$$;

-- counts a tap on a share button (no reward by itself; the invite entry rules stay in record_invite_share)
create or replace function public.record_win_share(p_winner uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  update public.gold_drop_winners w set share_count = least(w.share_count + 1, 1000)
  where w.id = p_winner and w.customer_id = (select id from public.customers where profile_id = auth.uid());
end;
$$;

-- ---------- admin: winners now show claim details ----------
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
            'claimedAt', w.claimed_at, 'deadline', w.claim_deadline, 'shares', w.share_count))
          from public.gold_drop_winners w join public.customers c on c.id = w.customer_id where w.gold_drop_id = d.id), '[]'::jsonb)
      ) order by d.draw_at desc)
      from (select * from public.gold_drops order by draw_at desc nulls last limit 30) d), '[]'::jsonb));
end;
$$;



revoke all on function public.customer_claim_prize(uuid, text, text) from public;
revoke all on function public.customer_gold_wins() from public;
revoke all on function public.record_win_share(uuid) from public;
grant execute on function public.customer_claim_prize(uuid, text, text) to authenticated;
grant execute on function public.customer_gold_wins() to authenticated;
grant execute on function public.record_win_share(uuid) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.customer_claim_prize(uuid, text, text) from anon;
    revoke all on function public.customer_gold_wins() from anon;
    revoke all on function public.record_win_share(uuid) from anon;
  end if;
end;
$$;

commit;
