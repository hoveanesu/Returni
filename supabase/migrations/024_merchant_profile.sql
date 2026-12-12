-- RETURNi: Merchant Profile ("My Business") - owner details, verification documents,
-- support requests and the profile data call.
-- Run once in the Supabase SQL Editor. Adds new things only; it does not change
-- existing tables' data, RLS policies or triggers.
begin;

-- 1. Verification documents (the files themselves live in private Storage)
create table if not exists public.merchant_documents (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  doc_type text not null check (doc_type in
    ('business_registration', 'owner_id', 'proof_of_address', 'tax_clearance')),
  file_name text not null check (char_length(file_name) between 1 and 200),
  storage_path text not null,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected')),
  review_note text,
  uploaded_by uuid references public.profiles(id),
  uploaded_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists merchant_documents_lookup
  on public.merchant_documents (merchant_id, doc_type, uploaded_at desc);
alter table public.merchant_documents enable row level security;
drop policy if exists merchant_documents_read on public.merchant_documents;
create policy merchant_documents_read on public.merchant_documents
  for select to authenticated
  using (public.is_merchant_member(merchant_id) or public.is_admin());
revoke all on public.merchant_documents from public;

-- 2. Support requests (problem reports and questions from merchants)
create table if not exists public.merchant_support_requests (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  profile_id uuid references public.profiles(id),
  category text not null check (category in
    ('problem', 'billing', 'verification', 'account', 'question')),
  message text not null check (char_length(message) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at timestamptz not null default now()
);
create index if not exists merchant_support_requests_merchant
  on public.merchant_support_requests (merchant_id, created_at desc);
alter table public.merchant_support_requests enable row level security;
drop policy if exists merchant_support_read on public.merchant_support_requests;
create policy merchant_support_read on public.merchant_support_requests
  for select to authenticated
  using (public.is_merchant_member(merchant_id) or public.is_admin());
revoke all on public.merchant_support_requests from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.merchant_documents from anon;
    revoke all on public.merchant_support_requests from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.merchant_documents from authenticated;
    revoke all on public.merchant_support_requests from authenticated;
    grant select on public.merchant_documents to authenticated;
    grant select on public.merchant_support_requests to authenticated;
  end if;
end;
$$;

-- 3. Private Storage bucket for the documents (skipped where Storage does not exist)
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('merchant-documents', 'merchant-documents', false, 5242880,
            array['application/pdf', 'image/jpeg', 'image/png'])
    on conflict (id) do nothing;

    execute 'drop policy if exists merchant_docs_upload on storage.objects';
    execute $p$
      create policy merchant_docs_upload on storage.objects for insert to authenticated
      with check (
        bucket_id = 'merchant-documents'
        and exists (select 1 from public.merchants m
                    where m.id::text = (storage.foldername(name))[1] and m.owner_id = auth.uid())
      )
    $p$;
    execute 'drop policy if exists merchant_docs_read on storage.objects';
    execute $p$
      create policy merchant_docs_read on storage.objects for select to authenticated
      using (
        bucket_id = 'merchant-documents'
        and (exists (select 1 from public.merchants m
                     where m.id::text = (storage.foldername(name))[1] and m.owner_id = auth.uid())
             or public.is_admin())
      )
    $p$;
  end if;
end;
$$;

-- 4. Owner details: only the account owner, and only their own name and phone.
create or replace function public.update_owner_details(p_full_name text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text := trim(coalesce(p_full_name, ''));
  v_phone text := trim(coalesce(p_phone, ''));
begin
  if auth.uid() is null
     or not exists (select 1 from public.merchants where owner_id = auth.uid()) then
    raise exception 'Only the account owner can change these details.';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'Enter the owner''s full name (2 to 80 characters).';
  end if;
  if v_phone !~ '^\+2637[0-9]{8}$' then
    raise exception 'Enter a valid Zimbabwe mobile number, for example +263771234567.';
  end if;
  update public.profiles set full_name = v_name, phone = v_phone, updated_at = now()
  where id = auth.uid();
end;
$$;

-- 5. Register an uploaded verification document (owner only)
create or replace function public.register_merchant_document(
  p_merchant_id uuid, p_doc_type text, p_file_name text, p_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_found boolean := true;
begin
  if auth.uid() is null
     or not exists (select 1 from public.merchants where id = p_merchant_id and owner_id = auth.uid()) then
    raise exception 'Only the account owner can upload verification documents.';
  end if;
  if p_doc_type not in ('business_registration', 'owner_id', 'proof_of_address', 'tax_clearance') then
    raise exception 'Unknown document type.';
  end if;
  if left(coalesce(p_path, ''), length(p_merchant_id::text) + 1) <> p_merchant_id::text || '/' then
    raise exception 'That file is not stored in your business folder.';
  end if;
  if (select count(*) from public.merchant_documents
      where merchant_id = p_merchant_id and uploaded_at > now() - interval '24 hours') >= 10 then
    raise exception 'Too many uploads today. Please try again tomorrow.';
  end if;
  -- make sure the file really exists in Storage (where Storage is present)
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)'
      into v_found using 'merchant-documents', p_path;
    if not v_found then raise exception 'The file was not uploaded. Please try again.'; end if;
  end if;
  insert into public.merchant_documents (merchant_id, doc_type, file_name, storage_path, uploaded_by)
  values (p_merchant_id, p_doc_type, left(trim(p_file_name), 200), p_path, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- 6. Platform admin reviews a document (the admin panel or the SQL Editor can call this)
create or replace function public.review_merchant_document(
  p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'Status must be approved or rejected.'; end if;
  update public.merchant_documents
  set status = p_status, review_note = nullif(trim(coalesce(p_note, '')), ''), reviewed_at = now()
  where id = p_id;
end;
$$;

-- 7. Support request from a merchant (any member, max 5 per day)
create or replace function public.submit_support_request(
  p_merchant_id uuid, p_category text, p_message text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_msg text := trim(coalesce(p_message, ''));
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;
  if p_category not in ('problem', 'billing', 'verification', 'account', 'question') then
    raise exception 'Choose what this is about.';
  end if;
  if char_length(v_msg) not between 10 and 1000 then
    raise exception 'Please write between 10 and 1000 characters.';
  end if;
  if (select count(*) from public.merchant_support_requests
      where merchant_id = p_merchant_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You have sent 5 requests today. We will reply to those first.';
  end if;
  insert into public.merchant_support_requests (merchant_id, profile_id, category, message)
  values (p_merchant_id, auth.uid(), p_category, v_msg) returning id into v_id;
  return v_id;
end;
$$;

-- 8. Everything the profile page needs in one call
create or replace function public.merchant_profile_data(p_merchant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  m public.merchants%rowtype;
  v_role text;
begin
  if auth.uid() is null or not public.is_merchant_member(p_merchant_id) then
    raise exception 'You are not allowed to access this business.';
  end if;
  select * into m from public.merchants where id = p_merchant_id;
  v_role := case
    when m.owner_id = auth.uid() then 'owner'
    else coalesce((select s.staff_role from public.merchant_staff s
                   where s.merchant_id = p_merchant_id and s.profile_id = auth.uid() and s.active), 'staff')
  end;
  return jsonb_build_object(
    'role', v_role,
    'status', m.status,
    'memberSince', m.created_at,
    'owner', jsonb_build_object(
      'fullName', (select full_name from public.profiles where id = m.owner_id),
      'phone', (select phone from public.profiles where id = m.owner_id),
      'email', (select email from auth.users where id = m.owner_id)
    ),
    'subscription', (
      select jsonb_build_object('plan', s.plan_name, 'status', s.status, 'amountCents', s.amount_cents,
                                'currency', s.currency, 'startsAt', s.starts_at, 'endsAt', s.ends_at)
      from public.subscriptions s where s.merchant_id = p_merchant_id
      order by s.created_at desc limit 1),
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'type', d.doc_type, 'fileName', d.file_name, 'path', d.storage_path,
        'status', d.status, 'note', d.review_note, 'at', d.uploaded_at, 'reviewedAt', d.reviewed_at)
        order by d.uploaded_at desc)
      from (select distinct on (doc_type) * from public.merchant_documents
            where merchant_id = p_merchant_id order by doc_type, uploaded_at desc) d
    ), '[]'::jsonb),
    'activeOffers', (select count(*) from public.offers o
                     where o.merchant_id = p_merchant_id and o.active
                       and (o.ends_at is null or o.ends_at > now())),
    'openRequests', (select count(*) from public.merchant_support_requests r
                     where r.merchant_id = p_merchant_id and r.status <> 'resolved')
  );
end;
$$;

revoke all on function public.update_owner_details(text, text) from public;
revoke all on function public.register_merchant_document(uuid, text, text, text) from public;
revoke all on function public.review_merchant_document(uuid, text, text) from public;
revoke all on function public.submit_support_request(uuid, text, text) from public;
revoke all on function public.merchant_profile_data(uuid) from public;
grant execute on function public.update_owner_details(text, text) to authenticated;
grant execute on function public.register_merchant_document(uuid, text, text, text) to authenticated;
grant execute on function public.review_merchant_document(uuid, text, text) to authenticated;
grant execute on function public.submit_support_request(uuid, text, text) to authenticated;
grant execute on function public.merchant_profile_data(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.update_owner_details(text, text) from anon;
    revoke all on function public.register_merchant_document(uuid, text, text, text) from anon;
    revoke all on function public.review_merchant_document(uuid, text, text) from anon;
    revoke all on function public.submit_support_request(uuid, text, text) from anon;
    revoke all on function public.merchant_profile_data(uuid) from anon;
  end if;
end;
$$;

commit;
