begin;
-- Personal remains the existing device ledger and public.transactions.
-- Ownership is implicit, so creating a space is a single atomic insert.
create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 60 and name = btrim(name) and name ~ '[^[:space:]]'),
  kind text not null check (kind in ('family','group')),
  created_at timestamptz not null default now(),
  unique(id,owner_id)
);
create index spaces_owner on public.spaces(owner_id);
create table public.space_members (
  space_id uuid not null,
  owner_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','member','viewer')),
  joined_at timestamptz not null default now(),
  primary key(space_id,user_id),
  foreign key(space_id,owner_id) references public.spaces(id,owner_id) on delete cascade,
  check(user_id <> owner_id)
);
create index space_members_user on public.space_members(user_id);
create table public.space_transactions (
  space_id uuid not null references public.spaces(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  author_id uuid not null default auth.uid(),
  kind text not null check(kind in ('income','expense')),
  amount_paise bigint not null check(amount_paise between 1 and 9007199254740991),
  occurred_on date not null,
  note text not null default '' check(char_length(note)<=1000),
  created_at timestamptz not null default now(),
  primary key(space_id,id)
);
create index space_activity on public.space_transactions(space_id,occurred_on desc);
alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_transactions enable row level security;
revoke all on public.spaces,public.space_members,public.space_transactions from public,anon,authenticated;
grant select on public.spaces,public.space_members,public.space_transactions to authenticated;
grant insert(id,name,kind),update(name) on public.spaces to authenticated;
-- Membership writes reserved for a future trusted invitation acceptance flow.
grant insert(space_id,id,kind,amount_paise,occurred_on,note),
      update(kind,amount_paise,occurred_on,note) on public.space_transactions to authenticated;

create policy own_membership on public.space_members for select to authenticated
  using (user_id=(select auth.uid()) or owner_id=(select auth.uid()));
create policy visible_spaces on public.spaces for select to authenticated using (
  owner_id=(select auth.uid()) or exists (
    select 1 from public.space_members m where m.space_id=spaces.id and m.user_id=(select auth.uid())
  )
);
create policy create_space on public.spaces for insert to authenticated
  with check(owner_id=(select auth.uid()));
create policy rename_space on public.spaces for update to authenticated
  using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));

-- Invoker rights. Only visible spaces and the caller's own role are considered.
create function public.can_write_space(p_space uuid, p_author uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select 1 from public.spaces s
    left join public.space_members m on m.space_id=s.id and m.user_id=auth.uid()
    where s.id=p_space and (s.owner_id=auth.uid() or m.role='admin'
      or (m.role='member' and p_author=auth.uid()))
  )
$$;
revoke all on function public.can_write_space(uuid,uuid) from public,anon;
grant execute on function public.can_write_space(uuid,uuid) to authenticated;
create policy read_entries on public.space_transactions for select to authenticated
  using(exists(select 1 from public.spaces s where s.id=space_id));
create policy add_entries on public.space_transactions for insert to authenticated
  with check(author_id=(select auth.uid()) and public.can_write_space(space_id,author_id));
create policy edit_entries on public.space_transactions for update to authenticated
  using(public.can_write_space(space_id,author_id))
  with check(public.can_write_space(space_id,author_id));
commit;
