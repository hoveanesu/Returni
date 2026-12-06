-- RETURNi migration 011: only active merchants can record sales

begin;

create or replace function public.require_active_merchant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from public.merchants where id = new.merchant_id;
  if v_status is distinct from 'active' then
    raise exception 'This business account is not active yet.';
  end if;
  return new;
end;
$$;

revoke all on function public.require_active_merchant() from public, anon, authenticated;

create trigger receipts_require_active_merchant
before insert on public.receipts
for each row execute function public.require_active_merchant();

commit;