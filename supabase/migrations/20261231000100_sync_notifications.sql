-- Only the owner can subscribe. The message contains no transaction fields.
create policy transaction_flow_receive_changes on realtime.messages
for select to authenticated
using (
  extension = 'broadcast'
  and (select realtime.topic()) = 'tf-sync:' || (select auth.uid())::text
);

create function public.transaction_flow_notify_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'tf-sync:' || new.user_id::text, true);
  return new;
exception when others then
  -- A notification outage must not prevent a transaction from being saved.
  raise warning 'Transaction Flow notification failed (%)', sqlstate;
  return new;
end;
$$;
revoke all on function public.transaction_flow_notify_sync() from public, anon, authenticated;

-- Deletions are updates to deleted_at.
create trigger transaction_flow_notify_sync
after insert or update on public.transactions
for each row execute function public.transaction_flow_notify_sync();
