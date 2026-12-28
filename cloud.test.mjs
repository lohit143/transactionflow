import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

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
  const denied = sql => assert.rejects(db.query(sql), { code: '42501' });
  const insert = "insert into public.transactions(uuid,date,time,type,amount) values ('legacy',current_date,'12:30','credit',100)";
  await db.exec('set role anon');
  await denied('select * from public.transactions');
  await denied(insert);
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${a}'`);
  await db.exec(insert);
  await denied(`update public.transactions set user_id = '${b}'`);
  await denied('update public.transactions set version = 0');
  await denied('delete from public.transactions');
  await db.exec(`set request.jwt.claim.sub = '${b}'`);
  assert.equal((await db.query('select * from public.transactions')).rows.length, 0);
  assert.equal((await db.query('update public.transactions set amount=1')).affectedRows, 0);
  await db.exec(insert);
  await db.exec('update public.transactions set deleted_at=now()');
  const result = await db.query('select user_id, version::int, deleted_at=updated_at as removed from public.transactions');
  assert.deepEqual(result.rows, [{ user_id: b, version: 2, removed: true }]);
  await db.exec(`set request.jwt.claim.sub = '${a}'`);
  assert.deepEqual((await db.query('select amount::int from public.transactions')).rows, [{ amount: 100 }]);
});
