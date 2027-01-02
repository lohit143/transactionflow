-- Members may suggest people. The owner or an admin approves before anyone is notified.
-- Personal transactions gain the category that shared entries already have.
begin;
alter table public.transactions
 add column category text not null default '' check(char_length(category)<=50);
grant insert(category),update(category) on public.transactions to authenticated;

alter table public.space_invites add column approved boolean not null default true;

-- Recipients never see a suggestion that is still waiting.
create or replace function public.space_inbox() returns table(id uuid, name text, email text, role text)
language sql stable security definer set search_path='' as $$
 select i.id,s.name,u.email::text,i.role from public.space_invites i
 join public.spaces s on s.id=i.space_id join auth.users u on u.id=i.inviter
 where i.recipient=auth.uid() and i.approved
$$;

drop function public.space_pending(uuid);
create function public.space_pending(sid uuid)
returns table(id uuid,email text,role text,approved boolean,inviter text)
language sql stable security definer set search_path='' as $$
 select i.id,u.email::text,i.role,i.approved,b.email::text from public.space_invites i
 join auth.users u on i.recipient=u.id join auth.users b on i.inviter=b.id
 join public.spaces s on s.id=i.space_id
 where i.space_id=sid and (s.owner_id=auth.uid() or i.inviter=auth.uid() or (not i.approved and exists(
   select 1 from public.space_members m where m.space_id=sid and m.user_id=auth.uid() and m.role='admin')))
 order by i.approved,u.email
$$;
revoke all on function public.space_pending(uuid) from public,anon;
grant execute on function public.space_pending(uuid) to authenticated;

create or replace function public.space_manage(sid uuid, op text, target text default '', level_name text default 'member')
returns void language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 boss uuid;
 person uuid;
 mine text;
 prior text;
 manager boolean;
begin
 if me is null then raise exception 'Sign in required'; end if;
 select owner_id into strict boss from public.spaces where id=sid for update;
 select role into mine from public.space_members where space_id=sid and user_id=me;
 manager := me=boss or mine is not distinct from 'admin';
 if op='delete' and me=boss and target=(select name from public.spaces where id=sid) then
   delete from public.spaces where id=sid;
   return;
 end if;
 if op='leave' and mine is not null then
   person:=me;
 else
   -- Members can only suggest people and withdraw their own suggestions.
   if not manager and not (mine is not distinct from 'member' and op in ('invite','cancel')) then
     raise exception 'Owner required';
   end if;
   if me<>boss and level_name='admin' then raise exception 'Owner required'; end if;
   if op='invite' then
     select id into person from auth.users where lower(email)=lower(trim(target))
       and email_confirmed_at is not null and deleted_at is null and not is_sso_user;
     if person is null or person=boss or exists(select 1 from public.space_members where space_id=sid and user_id=person)
       then raise exception 'Recipient unavailable'; end if;
     if manager then
       -- Inviting someone a member already suggested settles that suggestion.
       update public.space_invites set approved=true,inviter=me,role=level_name
         where space_id=sid and recipient=person and not approved;
       if found then return; end if;
     end if;
     insert into public.space_invites(space_id,recipient,inviter,role,approved) values(sid,person,me,level_name,manager);
     return;
   end if;
   if op='approve' then
     update public.space_invites set approved=true where space_id=sid and id=target::uuid and not approved;
     if not found then raise exception 'Invitation unavailable'; end if;
     return;
   end if;
   if op='cancel' then
     delete from public.space_invites where space_id=sid and id=target::uuid
       and (me=boss or inviter=me or (manager and not approved));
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

create or replace function public.space_reply(invite uuid, accepted boolean)
returns void language plpgsql security definer set search_path='' as $$
declare boss uuid; item public.space_invites;
begin
 select owner_id into strict boss from public.spaces where id=(
   select space_id from public.space_invites where id=invite and recipient=auth.uid() and approved
 ) for update;
 delete from public.space_invites where id=invite and recipient=auth.uid() and approved returning * into strict item;
 if accepted then
   insert into public.space_members(space_id,owner_id,user_id,role)
   values(item.space_id,boss,auth.uid(),item.role);
 end if;
end $$;

create or replace function public.space_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare sid uuid; who uuid; special uuid;
begin
 if tg_table_name='spaces' then sid:=coalesce(new.id,old.id);special:=coalesce(new.owner_id,old.owner_id);
 else
   sid:=coalesce(new.space_id,old.space_id);
   if tg_table_name='space_invites' then
     if coalesce(new.approved,old.approved) then special:=coalesce(new.recipient,old.recipient); end if;
   elsif tg_table_name='space_members' then special:=coalesce(new.user_id,old.user_id);
   end if;
 end if;
 for who in select owner_id from public.spaces where id=sid union
   select user_id from public.space_members where space_id=sid union select special
 loop
   if who is not null then
     perform realtime.send(jsonb_build_object('space',sid,'source',auth.uid()),'spaces','tf-sync:'||who::text,true);
   end if;
 end loop;
 return null;
exception when others then
 raise warning 'Space notification unavailable (%)',sqlstate;
 return null;
end $$;
commit;
