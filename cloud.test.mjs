import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('device approvals require confirmed identity, isolate envelopes and expire', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const id = '11111111-1111-4111-8111-111111111111';
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key, email_confirmed_at timestamptz);
    insert into auth.users values ('${id}', null);
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
    set request.jwt.claim.sub = '${id}';
  `);
  await db.exec(await readFile('supabase/migrations/20270101000100_device_pairing.sql','utf8'));
  const approve = "select public.approve_device(repeat('a',64), repeat('x',250))";
  const read = async (key='a') => (await db.query('select public.read_device_pairing(repeat($1,64)) as value',[key])).rows[0].value;
  await db.exec('set role anon');
  await assert.rejects(db.query(approve), {code:'42501'});
  await db.exec('set role authenticated');
  await assert.rejects(db.query(approve), /Invalid pairing/);
  await db.exec('reset role; update auth.users set email_confirmed_at=now(); set role authenticated');
  await db.query(approve);
  await db.exec('set role anon');
  await assert.rejects(db.query('select * from tf_private.pairings'), {code:'42501'});
  assert.equal(await read('b'),null);
  assert.equal(await read(),'x'.repeat(250));
  await db.exec("reset role; update tf_private.pairings set expires_at=now(); set role anon");
  assert.equal(await read(),null);
  await db.exec('reset role; delete from auth.users');
  assert.equal((await db.query('select * from tf_private.pairings')).rows.length,0);
});

test('cloud grants and RLS isolate owners, protect revisions and preserve tombstones', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${a}'), ('${b}');
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
    grant usage on schema auth to authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `);
  await db.exec(await readFile('supabase/migrations/20261227000100_transactions.sql', 'utf8'));
  await db.exec("alter table auth.users add column encrypted_password text, add column raw_user_meta_data jsonb, add column email_confirmed_at timestamptz default now(); update auth.users set encrypted_password='test-verifier' where id='" + a + "'");
  await db.exec(await readFile('supabase/migrations/20261229000100_my_password_status.sql','utf8'));
  const status = async () => (await db.query('select public.my_password_is_set() as value')).rows[0].value;
  await db.exec(`
    create schema realtime;
    create table realtime.messages(extension text, topic text, payload jsonb, event text, private boolean);
    alter table realtime.messages enable row level security;
    grant usage on schema realtime to authenticated;
    grant select on realtime.messages to authenticated;
    create function realtime.topic() returns text language sql stable as
      $$ select current_setting('test.topic', true) $$;
    create function realtime.send(jsonb,text,text,boolean) returns void language sql as
      $$ insert into realtime.messages values('broadcast',$3,$1,$2,$4) $$;
  `);
  await db.exec(await readFile('supabase/migrations/20261231000100_sync_notifications.sql','utf8'));
  const denied = sql => assert.rejects(db.query(sql), { code: '42501' });
  const insert = "insert into public.transactions(uuid,date,time,type,amount) values ('legacy',current_date,'12:30','credit',100)";
  await db.exec('set role anon');
  await denied('select public.my_password_is_set()');
  await denied('select * from public.transactions');
  await denied(insert);
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${a}'`);
  assert.equal(await status(),true);
  await db.exec(insert);
  await denied(`update public.transactions set user_id = '${b}'`);
  await denied('update public.transactions set version = 0');
  await denied('delete from public.transactions');
  await db.exec(`set request.jwt.claim.sub = '${b}'`);
  assert.equal(await status(),false);
  await db.exec(`reset role;
    update auth.users set encrypted_password='generated', raw_user_meta_data='{"tf_password_pending":true}' where id='${b}';
    set role authenticated;`);
  assert.equal(await status(),false);
  await db.exec(`reset role;
    update auth.users set encrypted_password='chosen', raw_user_meta_data='{"tf_password_pending":false}' where id='${b}';
    set role authenticated;`);
  assert.equal(await status(),true);
  assert.equal((await db.query('select * from public.transactions')).rows.length, 0);
  assert.equal((await db.query('update public.transactions set amount=1')).affectedRows, 0);
  await db.exec(insert);
  await db.exec('update public.transactions set deleted_at=now()');
  await db.exec(`set test.topic='tf-sync:${a}'`);
  assert.equal((await db.query('select * from realtime.messages')).rows.length,0);
  await db.exec(`set test.topic='tf-sync:${b}'`);
  assert.equal((await db.query(`select * from realtime.messages where topic=realtime.topic() and private and event='changed' and payload='{}'`)).rows.length,2);
  const result = await db.query('select user_id, version::int, deleted_at=updated_at as removed from public.transactions');
  assert.deepEqual(result.rows, [{ user_id: b, version: 2, removed: true }]);
  await db.exec(`set request.jwt.claim.sub = '${a}'`);
  assert.deepEqual((await db.query('select amount::int from public.transactions')).rows, [{ amount: 100 }]);
});
