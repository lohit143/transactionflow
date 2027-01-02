begin;
create table public.space_invites (
 id uuid primary key default gen_random_uuid(),
 space_id uuid not null references public.spaces on delete cascade,
 recipient uuid not null references auth.users on delete cascade,
 inviter uuid not null references auth.users on delete cascade,
 role text not null check(role in ('viewer','member','admin')),
 unique(space_id,recipient)
);
alter table public.space_invites enable row level security;
revoke all on public.space_invites from public,anon,authenticated;
-- Never expose auth.users globally. Return only the caller's invitations.
create function public.space_inbox() returns table(id uuid, name text, email text, role text)
language sql stable security definer set search_path='' as $$
 select i.id,s.name,u.email::text,i.role from public.space_invites i
 join public.spaces s on s.id=i.space_id join auth.users u on u.id=i.inviter
 where i.recipient=auth.uid()
$$;

create function public.space_people(sid uuid) returns table(id uuid,email text,role text)
language sql stable security definer set search_path='' as $$
 with people as (
   select owner_id as person,'owner' as r from public.spaces where id=sid
   union all select user_id,role from public.space_members where space_id=sid
 )
 select p.person,u.email::text,p.r from people p join auth.users u on u.id=p.person
 where exists(select 1 from people where person=auth.uid())
 order by p.r='owner' desc,p.person
$$;

create function public.space_manage(sid uuid, op text, target text default '', level_name text default 'member')
returns void language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 boss uuid;
 person uuid;
 mine text;
 prior text;

begin
 if me is null then raise exception 'Sign in required'; end if;
 select owner_id into strict boss from public.spaces where id=sid for update;
 select role into mine from public.space_members where space_id=sid and user_id=me;
 if op='delete' and me=boss and target=(select name from public.spaces where id=sid) then
   delete from public.spaces where id=sid;
   return;
 end if;
 if op='leave' and mine is not null then
   person:=me;
 else
   if me<>boss and (mine is distinct from 'admin' or level_name='admin') then
     raise exception 'Owner required';
   end if;
   if op='invite' then
     select id into person from auth.users where lower(email)=lower(trim(target))
       and email_confirmed_at is not null and deleted_at is null and not is_sso_user;
     if person is null or person=boss or exists(select 1 from public.space_members where space_id=sid and user_id=person)
       then raise exception 'Recipient unavailable'; end if;
     insert into public.space_invites(space_id,recipient,inviter,role) values(sid,person,me,level_name);
     return;
   end if;
   if op='cancel' then
     delete from public.space_invites where space_id=sid and id=target::uuid and (me=boss or inviter=me);
     return;
   end if;
   person:=target::uuid;
   select role into strict prior from public.space_members where space_id=sid and user_id=person;
   if me<>boss and prior='admin' then raise exception 'Owner required'; end if;
 end if;
 if op in ('remove','leave') or (op='role' and level_name<>'admin') then
   delete from public.space_invites where space_id=sid and inviter=person;
 end if;
 if op in ('remove','leave') then
   delete from public.space_members where space_id=sid and user_id=person;
 elsif op='role' then
   update public.space_members set role=level_name where space_id=sid and user_id=person;
 else raise exception 'Unknown action';
 end if;
end $$;

create function public.space_pending(sid uuid) returns table(id uuid,email text,role text)
language sql stable security definer set search_path='' as $$
 select i.id,u.email::text,i.role from public.space_invites i join auth.users u on i.recipient=u.id
 join public.spaces s on s.id=i.space_id
 where i.space_id=sid and (s.owner_id=auth.uid() or i.inviter=auth.uid())
$$;

create function public.space_reply(invite uuid, accepted boolean)
returns void language plpgsql security definer set search_path='' as $$
declare boss uuid; item public.space_invites;
begin
 select owner_id into strict boss from public.spaces where id=(
   select space_id from public.space_invites where id=invite and recipient=auth.uid()
 ) for update;
 delete from public.space_invites where id=invite and recipient=auth.uid() returning * into strict item;
 if accepted then
   insert into public.space_members(space_id,owner_id,user_id,role)
   values(item.space_id,boss,auth.uid(),item.role);
 end if;
end $$;
revoke all on function public.space_inbox(),public.space_people(uuid),public.space_pending(uuid),
 public.space_manage(uuid,text,text,text),public.space_reply(uuid,boolean) from public,anon;
grant execute on function public.space_inbox(),public.space_people(uuid),public.space_pending(uuid),
 public.space_manage(uuid,text,text,text),public.space_reply(uuid,boolean) to authenticated;

-- One atomic row per expense. Store final allocations in paise, including zero
-- for a selected participant whose rounded portion is less than one paisa.
alter table public.space_transactions
 add column category text not null default 'Other' check(length(trim(category)) between 1 and 50),
 add column paid jsonb not null default '{}',
 add column portions jsonb not null default '{}',
 add column method text not null default 'equal' check(method in ('equal','exact','percent','shares')),
 add column revision integer not null default 1;
update public.space_transactions t set paid=jsonb_build_object(author_id::text,amount_paise),
 portions=jsonb_build_object(author_id::text,amount_paise)
 from public.spaces s where s.id=t.space_id and s.kind='group';
grant insert(category,paid,portions,method),update(category,paid,portions,method),delete
 on public.space_transactions to authenticated;
create policy delete_entries on public.space_transactions for delete to authenticated
 using(public.can_write_space(space_id,author_id));

create function public.check_space_entry() returns trigger
language plpgsql security definer set search_path='' as $$
declare typ text; allocation jsonb;
begin
 select kind into strict typ from public.spaces where id=new.space_id for share;
 if tg_op='UPDATE' then new.revision:=old.revision+1; end if;
 if not isfinite(new.occurred_on) then raise exception 'Invalid date'; end if;
 if typ='family' then
   if new.paid<>'{}' or new.portions<>'{}' then raise exception 'Unexpected split'; end if;
   return new;
 end if;
 if new.kind<>'expense' then raise exception 'Group expenses only'; end if;
 -- Keep historical allocations intact when only the description/date changes.
 if tg_op='UPDATE' and new.amount_paise=old.amount_paise and new.paid=old.paid
    and new.portions=old.portions and new.method=old.method then return new; end if;
 foreach allocation in array array[new.paid,new.portions] loop
   if jsonb_typeof(allocation)<>'object' or exists (
     select 1 from jsonb_each(allocation) x
     where jsonb_typeof(x.value)<>'number' or x.value::text !~ '^[0-9]+$'
       or not exists(select 1 from public.space_people(new.space_id) p where p.id::text=x.key)
   ) or (select sum(value::numeric) from jsonb_each_text(allocation)) is distinct from new.amount_paise::numeric
     then raise exception 'Invalid split'; end if;
 end loop;
 return new;
end $$;
revoke all on function public.check_space_entry() from public,anon,authenticated;
create trigger validate_space_entry before insert or update on public.space_transactions
 for each row execute function public.check_space_entry();
commit;
