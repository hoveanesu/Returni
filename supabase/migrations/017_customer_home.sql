-- RETURNi migration 017: the customer's own home data

begin;

create or replace function public.customer_home()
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
    'merchants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'merchantId', m.id,
        'merchantName', m.name,
        'purchases', s.purchases,
        'spendCents', s.spend,
        'lastAt', s.last_at,
        'backpayCents', public.backpay_balance(m.id, v_c.id)
      ) order by s.last_at desc)
      from (
        select merchant_id, count(*) as purchases, sum(total_cents) as spend,
               max(purchased_at) as last_at
        from public.receipts
        where customer_id = v_c.id
        group by merchant_id
      ) s
      join public.merchants m on m.id = s.merchant_id
    ), '[]'::jsonb),
    'goldDropEntries', (
      select count(*) from public.gold_drop_entries where customer_id = v_c.id
    )
  );
end;
$$;

revoke all on function public.customer_home() from public, anon;
grant execute on function public.customer_home() to authenticated;

commit;