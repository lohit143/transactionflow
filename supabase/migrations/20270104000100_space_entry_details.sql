-- Give shared entries the same optional details as personal transactions.
-- Existing rows keep an empty time because none was recorded.
begin;
alter table public.space_transactions
 add column occurred_time text not null default '' check(occurred_time ~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$'),
 add column payment_mode text not null default '' check(payment_mode in ('','cash','online')),
 add column counterparty text not null default '' check(char_length(counterparty)<=200),
 add column reference_id text not null default '' check(char_length(reference_id)<=200);
grant insert(occurred_time,payment_mode,counterparty,reference_id),
      update(occurred_time,payment_mode,counterparty,reference_id)
 on public.space_transactions to authenticated;
commit;
