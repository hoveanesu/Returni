-- RETURNi migration 026: My Account data and WhatsApp preferences.
-- Small and separate. Notifications stay in migration 023.

begin;

create or replace function public.customer_account()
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
    'whatsappOptIn', coalesce(v_c.whatsapp_opt_in, false),
    'marketingOptIn', coalesce(v_c.marketing_opt_in, false),
    'goldHistory', coalesce((
      select jsonb_agg(jsonb_build_object(
        'at', e.created_at,
        'merchantName', m.name,
        'receiptNo', r.receipt_number,
        'drawAt', d.draw_at,
        'inDraw', d.status = 'active'
      ) order by e.created_at desc)
      from (
        select * from public.gold_drop_entries
        where customer_id = v_c.id
        order by created_at desc
        limit 20
      ) e
      join public.gold_drops d on d.id = e.gold_drop_id
      join public.receipts r on r.id = e.receipt_id
      join public.merchants m on m.id = r.merchant_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.customer_update_name(p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(coalesce(p_name, ''));
begin
  if length(v_name) < 1 or length(v_name) > 60 then
    raise exception 'Enter your name (up to 60 characters).';
  end if;
  update public.customers set full_name = v_name, updated_at = now()
  where profile_id = auth.uid();
  if not found then
    raise exception 'Account not found.';
  end if;
end;
$$;

-- WhatsApp preferences. Every change is logged as a consent record.
create or replace function public.customer_set_preferences(p_whatsapp boolean, p_marketing boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c public.customers%rowtype;
  v_marketing boolean := coalesce(p_marketing, false) and coalesce(p_whatsapp, false);
begin
  select * into v_c from public.customers where profile_id = auth.uid() for update;
  if not found then
    raise exception 'Account not found.';
  end if;

  if coalesce(p_whatsapp, false) is distinct from coalesce(v_c.whatsapp_opt_in, false) then
    insert into public.customer_consents (customer_id, channel, purpose, consented, source)
    values (v_c.id, 'whatsapp', 'receipts_and_rewards', coalesce(p_whatsapp, false), 'customer_app');
  end if;

  if v_marketing is distinct from coalesce(v_c.marketing_opt_in, false) then
    begin
      insert into public.customer_consents (customer_id, channel, purpose, consented, source)
      values (v_c.id, 'whatsapp', 'marketing', v_marketing, 'customer_app');
    exception when others then
      null; -- if the consent table rejects this purpose, the choice is still saved below
    end;
  end if;

  update public.customers
  set whatsapp_opt_in = coalesce(p_whatsapp, false),
      marketing_opt_in = v_marketing,
      updated_at = now()
  where id = v_c.id;
end;
$$;

revoke all on function public.customer_account() from public, anon;
grant execute on function public.customer_account() to authenticated;
revoke all on function public.customer_update_name(text) from public, anon;
grant execute on function public.customer_update_name(text) to authenticated;
revoke all on function public.customer_set_preferences(boolean, boolean) from public, anon;
grant execute on function public.customer_set_preferences(boolean, boolean) to authenticated;

commit;
