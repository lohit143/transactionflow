-- Independent snapshots, never part of ledger sync.
create table public.transaction_shares (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  sender_email text not null,
  recipient_email text not null,
  created_at timestamptz not null default now(),
  seen boolean not null default false,
  snapshot jsonb not null,
  check (sender <> recipient)
);
create index shares_inbox on public.transaction_shares(recipient, created_at desc);
create index shares_outbox on public.transaction_shares(sender, created_at desc);
alter table public.transaction_shares enable row level security;
revoke all on public.transaction_shares from public, anon, authenticated;
grant select, delete, update(seen) on public.transaction_shares to authenticated;
create policy participants on public.transaction_shares for select to authenticated
using (sender = (select auth.uid()) or recipient = (select auth.uid()));
create policy acknowledge on public.transaction_shares for update to authenticated
using (recipient = (select auth.uid())) with check (recipient = (select auth.uid()) and seen);
create policy withdraw on public.transaction_shares for delete to authenticated
using (sender = (select auth.uid()));

create function public.send_transaction_share(addresses text[], entries jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  source_email text;
  address text;
  target_id uuid;
  target_email text;
  item jsonb;
begin
  select email into source_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if coalesce(cardinality(addresses),0) not between 1 and 20 then
    raise exception 'Recipient unavailable';
  end if;
  if entries is null or jsonb_typeof(entries) <> 'array' or jsonb_array_length(entries) not between 1 and 500
    or octet_length(entries::text) > 524288 then raise exception 'Invalid share'; end if;
  for item in select value from jsonb_array_elements(entries) loop
    if jsonb_typeof(item) <> 'object' or item = '{}' or
      item - array['date','time','type','amount','counterparty','paymentMode','refId','remarks'] <> '{}' or
      exists (select from jsonb_each(item) where
        jsonb_typeof(value) <> case when key = 'amount' then 'number' else 'string' end)
      then raise exception 'Invalid share'; end if;
  end loop;
  -- A failed lookup rolls back the entire batch.
  for address in select distinct lower(trim(x)) from unnest(addresses) x loop
    select id, email into target_id, target_email from auth.users
      where lower(email) = address and email_confirmed_at is not null
      and deleted_at is null and is_sso_user is false;
    if source_email is null or target_id is null or target_id = auth.uid() then
      raise exception 'Recipient unavailable';
    end if;
    insert into public.transaction_shares(sender,recipient,sender_email,recipient_email,snapshot)
      values(auth.uid(),target_id,source_email,target_email,entries);
  end loop;
end $$;
revoke all on function public.send_transaction_share(text[],jsonb) from public, anon;
grant execute on function public.send_transaction_share(text[],jsonb) to authenticated;
