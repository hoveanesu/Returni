-- RETURNi migration 019: every personal link signs the customer in.
-- The first link creates the account, later links sign the same account in.
-- Each link still works only once and expires after 14 days.

begin;

-- Admin: make a personal link for a customer (always returns a link).
create or replace function public.admin_issue_join_link(p_customer_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_registered boolean;
  v_token text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed';
  end if;

  select (profile_id is not null) into v_registered
  from public.customers where id = p_customer_id;
  if not found then
    raise exception 'Customer not found';
  end if;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.join_tokens (token_hash, customer_id, purpose, expires_at, created_by)
  values (
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    p_customer_id,
    case when v_registered then 'signin' else 'join' end,
    now() + interval '14 days',
    auth.uid()
  );
  return v_token;
end;
$$;

-- Server only: check a link without using it up.
create or replace function public.peek_join_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t public.join_tokens%rowtype;
  v_c public.customers%rowtype;
begin
  select * into v_t from public.join_tokens
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found or v_t.used_at is not null or v_t.expires_at <= now() then
    return null;
  end if;

  select * into v_c from public.customers where id = v_t.customer_id;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'tokenId', v_t.id,
    'customerId', v_c.id,
    'phone', v_c.phone,
    'name', v_c.full_name,
    'registered', v_c.profile_id is not null,
    'profileId', v_c.profile_id
  );
end;
$$;

-- Server only: use the link up. Joins a new customer, or confirms an existing one.
create or replace function public.complete_join(p_token_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t public.join_tokens%rowtype;
  v_c public.customers%rowtype;
begin
  select * into v_t from public.join_tokens where id = p_token_id for update;
  if not found or v_t.used_at is not null or v_t.expires_at <= now() then
    raise exception 'This link has already been used or has expired.';
  end if;

  select * into v_c from public.customers where id = v_t.customer_id for update;
  if not found then
    raise exception 'Customer not found.';
  end if;

  if v_c.profile_id is null then
    update public.customers
    set profile_id = p_profile_id, updated_at = now()
    where id = v_c.id;
  elsif v_c.profile_id <> p_profile_id then
    raise exception 'This link does not match the account.';
  end if;

  update public.join_tokens set used_at = now() where id = v_t.id;
end;
$$;

revoke all on function public.admin_issue_join_link(uuid) from public, anon;
grant execute on function public.admin_issue_join_link(uuid) to authenticated;

revoke all on function public.peek_join_token(text) from public, anon, authenticated;
grant execute on function public.peek_join_token(text) to service_role;

revoke all on function public.complete_join(uuid, uuid) from public, anon, authenticated;
grant execute on function public.complete_join(uuid, uuid) to service_role;

commit;
