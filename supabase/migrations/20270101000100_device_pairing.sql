-- A short-lived encrypted envelope. Only a verified user may publish one.
create schema if not exists tf_private;
revoke all on schema tf_private from public, anon, authenticated;
create table tf_private.pairings (
  owner uuid primary key references auth.users(id) on delete cascade,
  mailbox text unique not null,
  envelope text not null,
  expires_at timestamptz not null
);
alter table tf_private.pairings enable row level security;
revoke all on tf_private.pairings from public, anon, authenticated;

create function public.approve_device(mailbox_id text, sealed text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null)
    or mailbox_id !~ '^[a-f0-9]{64}$' or length(sealed) not between 100 and 12000 then
    raise exception 'Invalid pairing';
  end if;
  delete from tf_private.pairings where expires_at <= now();
  insert into tf_private.pairings values (auth.uid(), mailbox_id, sealed, now() + interval '10 minutes')
  on conflict (owner) do update set mailbox = excluded.mailbox,
    envelope = excluded.envelope, expires_at = excluded.expires_at;
end $$;

-- The mailbox identifier alone cannot decrypt the envelope. Reads are
-- non-destructive so interrupted requests cannot consume the response.
create function public.read_device_pairing(mailbox_id text)
returns text language sql stable security definer set search_path = '' as $$
  select envelope from tf_private.pairings where mailbox = mailbox_id and expires_at > now()
$$;
revoke all on function public.approve_device(text,text), public.read_device_pairing(text) from public, anon, authenticated;
grant execute on function public.approve_device(text,text) to authenticated;
grant execute on function public.read_device_pairing(text) to anon, authenticated;
