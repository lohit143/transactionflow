-- Local accounts stay in IndexedDB. The authenticated cloud identity owns each row.
-- Fail on an unexpected existing table rather than changing its policies.
create table public.transactions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- CSV imports may have legacy identifiers that are not PostgreSQL UUIDs.
  uuid text not null check (length(btrim(uuid)) > 0 and octet_length(uuid) <= 512),
  date date not null check (isfinite(date)),
  time time(0) without time zone not null,
  type text not null check (type in ('credit', 'debit')),
  amount numeric(18,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  payment_mode text not null default '' check (payment_mode in ('', 'cash', 'online')),
  counterparty text not null default '',
  remarks text not null default '',
  ref_id text not null default '',
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  deleted_at timestamptz,
  primary key (user_id, uuid)
);

alter table public.transactions enable row level security;
revoke all on public.transactions from public, anon, authenticated;

-- Explicit column grants prevent clients from rewriting identity or revision metadata.
grant select on public.transactions to authenticated;
grant insert (uuid, date, time, type, amount, payment_mode, counterparty, remarks, ref_id)
  on public.transactions to authenticated;
grant update (date, time, type, amount, payment_mode, counterparty, remarks, ref_id, deleted_at)
  on public.transactions to authenticated;

create policy read_own_transactions on public.transactions for select
  to authenticated using (user_id = (select auth.uid()));
create policy insert_own_transactions on public.transactions for insert
  to authenticated with check (user_id = (select auth.uid()));
create policy update_own_transactions on public.transactions for update
  to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Keep deletion markers for offline devices. No direct DELETE grant.
create function public.transaction_flow_stamp_revision()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  if new.deleted_at is not null then
    new.deleted_at := coalesce(old.deleted_at, new.updated_at);
  end if;
  return new;
end;
$$;
revoke all on function public.transaction_flow_stamp_revision() from public, anon, authenticated;

create trigger transaction_flow_revision before update on public.transactions
  for each row execute function public.transaction_flow_stamp_revision();

create index transactions_changes on public.transactions (user_id, updated_at, uuid);
create index transactions_activity on public.transactions (user_id, date desc, time desc)
  where deleted_at is null;
