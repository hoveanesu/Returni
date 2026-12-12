-- RETURNi migration 011: only approved (active) businesses can record sales.
-- Safe to run again. Changes no existing data.
-- Approve your own businesses in the same sitting, or Record Sale will refuse them.

begin;

create or replace function public.receipts_require_active_merchant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select status from public.merchants where id = new.merchant_id)
     is distinct from 'active' then
    raise exception 'Your business is waiting for RETURNi approval and cannot record sales yet.';
  end if;
  return new;
end;
$$;

revoke all on function public.receipts_require_active_merchant() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.receipts_require_active_merchant() from anon, authenticated;
  end if;
end;
$$;

drop trigger if exists trg_receipts_require_active on public.receipts;
create trigger trg_receipts_require_active
  before insert on public.receipts
  for each row execute function public.receipts_require_active_merchant();

commit;
