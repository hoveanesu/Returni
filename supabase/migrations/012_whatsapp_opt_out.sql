-- RETURNi migration 012: a sale cannot undo a customer's WhatsApp opt-out

begin;

create or replace function public.whatsapp_opted_out(p_customer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select not c.consented
       from public.customer_consents c
      where c.customer_id = p_customer and c.channel = 'whatsapp'
      order by c.captured_at desc
      limit 1),
    false
  );
$$;

create or replace function public.keep_whatsapp_opt_out()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and old.whatsapp_opt_in is not true
     and new.whatsapp_opt_in is true
     and public.whatsapp_opted_out(new.id) then
    new.whatsapp_opt_in := false;
  end if;
  return new;
end;
$$;

create or replace function public.skip_consent_after_stop()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.source = 'merchant_record_sale'
     and new.channel = 'whatsapp'
     and public.whatsapp_opted_out(new.customer_id) then
    return null;
  end if;
  return new;
end;
$$;

revoke all on function public.whatsapp_opted_out(uuid) from public, anon, authenticated;
revoke all on function public.keep_whatsapp_opt_out() from public, anon, authenticated;
revoke all on function public.skip_consent_after_stop() from public, anon, authenticated;

create trigger customers_keep_opt_out
before update on public.customers
for each row execute function public.keep_whatsapp_opt_out();

create trigger consents_skip_after_stop
before insert on public.customer_consents
for each row execute function public.skip_consent_after_stop();

commit;