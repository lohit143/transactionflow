begin;
create table public.space_payments (
 space_id uuid not null references public.spaces(id) on delete cascade,
 id uuid not null,
 payer uuid not null,
 recipient uuid not null check(recipient<>payer),
 amount_paise bigint not null check(amount_paise between 1 and 9007199254740991),
 status text not null default 'pending' check(status in ('pending','confirmed','declined','cancelled')),
 created_at timestamptz not null default now(),
 responded_at timestamptz,
 primary key(space_id,id)
);
create table public.space_budgets (
 space_id uuid not null references public.spaces(id) on delete cascade,
 period date not null check(isfinite(period) and extract(day from period)=1),
 amount_paise bigint not null check(amount_paise between 1 and 9007199254740991),
 primary key(space_id,period)
);
alter table public.space_payments enable row level security;
alter table public.space_budgets enable row level security;
revoke all on public.space_payments, public.space_budgets from public,anon,authenticated;
grant select on public.space_payments, public.space_budgets to authenticated;
create policy payment_history on public.space_payments for select to authenticated
 using(exists(select 1 from public.spaces s where s.id=space_id));
create policy budget_history on public.space_budgets for select to authenticated
 using(exists(select 1 from public.spaces s where s.id=space_id));

create function public.space_budget(sid uuid,month_start date,amount bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.spaces where id=sid for update;
 if not exists(select 1 from public.space_people(sid) where id=auth.uid() and role in ('owner','admin'))
 then raise exception 'Manager required'; end if;
 if amount=0 then delete from public.space_budgets where space_id=sid and period=month_start;
 else
 insert into public.space_budgets values(sid,month_start,amount)
 on conflict(space_id,period) do update set amount_paise=excluded.amount_paise;
 end if;
end $$;

-- Serialize changes with expense edits and membership changes. Reserve pending
-- amounts to prevent simultaneous submissions exceeding either open balance.
create function public.space_payment(sid uuid,pid uuid,action text,payee uuid default null,amount bigint default null)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); item public.space_payments; debt numeric; credit numeric;
begin
 perform 1 from public.spaces where id=sid and kind='group' for update;
 if not found or not exists(select 1 from public.space_people(sid) where id=me)
 then raise exception 'Membership required'; end if;
 if action='record' then
   if not exists(select 1 from public.space_people(sid) where id=payee) or
      exists(select 1 from public.space_people(sid) where id=me and role='viewer')
   then raise exception 'Invalid participants'; end if;
   select coalesce(sum(coalesce((portions->>me::text)::numeric,0)-coalesce((paid->>me::text)::numeric,0)),0),
     coalesce(sum(coalesce((paid->>payee::text)::numeric,0)-coalesce((portions->>payee::text)::numeric,0)),0)
   into debt,credit from public.space_transactions where space_id=sid;
   select debt+coalesce(sum(case when payer=me then -amount_paise when recipient=me and status='confirmed' then amount_paise else 0 end),0),
          credit+coalesce(sum(case when recipient=payee then -amount_paise when payer=payee and status='confirmed' then amount_paise else 0 end),0)
     into debt,credit from public.space_payments where space_id=sid and status in ('pending','confirmed');
   if amount>least(debt,credit) then raise exception 'Balance changed'; end if;
   insert into public.space_payments(space_id,id,payer,recipient,amount_paise) values(sid,pid,me,payee,amount);
   return;
 end if;
 select * into strict item from public.space_payments where space_id=sid and id=pid and status='pending';
 if (action in ('confirmed','declined') and me=item.recipient) or (action='cancelled' and me=item.payer) then
   update public.space_payments set status=action,responded_at=now() where space_id=sid and id=pid;
 else raise exception 'Invalid payment response'; end if;
end $$;
revoke all on function public.space_payment(uuid,uuid,text,uuid,bigint),public.space_budget(uuid,date,bigint) from public,anon;
grant execute on function public.space_payment(uuid,uuid,text,uuid,bigint),public.space_budget(uuid,date,bigint) to authenticated;

create function public.cancel_departing_payments() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.space_payments set status='cancelled',responded_at=now()
 where space_id=old.space_id and status='pending' and old.user_id in (payer,recipient);
 return old;
end $$;
revoke all on function public.cancel_departing_payments() from public,anon,authenticated;
create trigger cancel_departing_payments before delete on public.space_members
 for each row execute function public.cancel_departing_payments();

-- Send invalidations only. The existing private channel authenticates each recipient.
create function public.space_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare sid uuid; who uuid; special uuid;
begin
 if tg_table_name='spaces' then sid:=coalesce(new.id,old.id);special:=coalesce(new.owner_id,old.owner_id);
 else
   sid:=coalesce(new.space_id,old.space_id);
   if tg_table_name='space_invites' then special:=coalesce(new.recipient,old.recipient);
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
revoke all on function public.space_changed() from public,anon,authenticated;
do $$
declare tbl text;
begin
 foreach tbl in array array['spaces','space_members','space_invites','space_payments','space_budgets','space_transactions'] loop
   execute format('create trigger space_changed after insert or update or delete on public.%I for each row execute function public.space_changed()',tbl);
 end loop;
end $$;
commit;
