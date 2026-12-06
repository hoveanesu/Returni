-- RETURNi migration 013: save WhatsApp STOP / START replies
-- Callable only by the server (service role), never from the browser.

begin;

create or replace function public.apply_whatsapp_consent(
  p_phone text,
  p_opt_in boolean,
  p_source text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_customer uuid;
begin
  v_phone := case when p_phone ~ '^263[0-9]{9}$' then '+' || p_phone else p_phone end;

  if v_phone !~ '^\+263[0-9]{9}$' then
    return 'ignored';
  end if;

  -- An unknown number that sends STOP still gets a row, switched off,
  -- so a later sale cannot opt them in.
  insert into public.customers (phone, whatsapp_opt_in, marketing_opt_in)
  values (v_phone, p_opt_in, false)
  on conflict (phone) do update
    set whatsapp_opt_in = p_opt_in,
        marketing_opt_in = case when p_opt_in then public.customers.marketing_opt_in else false end,
        updated_at = now()
  returning id into v_customer;

  insert into public.customer_consents (customer_id, channel, purpose, consented, source)
  values (v_customer, 'whatsapp', 'receipts_and_rewards', p_opt_in,
          left(coalesce(nullif(p_source, ''), 'whatsapp_reply'), 60));

  return case when p_opt_in then 'opted_in' else 'opted_out' end;
end;
$$;

revoke all on function public.apply_whatsapp_consent(text, boolean, text) from public, anon, authenticated;
grant execute on function public.apply_whatsapp_consent(text, boolean, text) to service_role;

commit;