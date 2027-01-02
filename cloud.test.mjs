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

test('cloud snapshots isolate participants, restrict seen and revoke, and reject extra fields', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const [a,b,c] = [1,2,3].map(n => '00000000-0000-4000-8000-00000000000'+n);
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      deleted_at timestamptz, is_sso_user boolean default false);
    insert into auth.users(id,email,email_confirmed_at) values
      ('${a}','a@test.com',now()), ('${b}','b@test.com',now()), ('${c}','c@test.com',null);
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `);
  await db.exec(await readFile('supabase/migrations/20270102000100_transaction_shares.sql','utf8'));
  const as = id => db.exec(`set role authenticated; set request.jwt.claim.sub = '${id}'`);
  const send = (email, row={amount:42}) => db.query('select public.send_transaction_share($1,$2)',[Array.isArray(email) ? email : [email],JSON.stringify([row])]);
  const list = async () => (await db.query('select * from transaction_shares')).rows;
  await db.exec('set role anon');
  await assert.rejects(send('b@test.com'),{code:'42501'});
  await as(a);
  for (const email of ['c@test.com','a@test.com','missing@test.com']) await assert.rejects(send(email), /Recipient unavailable/);
  await assert.rejects(send('b@test.com',{uuid:'hidden'}), /Invalid share/);
  await assert.rejects(send('b@test.com',{remarks:{}}), /Invalid share/);
  await assert.rejects(send(['b@test.com','missing@test.com']),/Recipient unavailable/);
  assert.deepEqual(await list(),[]);
  await send(' B@test.com ');
  assert.equal((await list())[0].seen,false);
  await as(c);
  assert.deepEqual(await list(),[]);
  await as(b);
  assert.deepEqual((await list())[0].snapshot,[{amount:42}]);
  await assert.rejects(db.exec("update transaction_shares set snapshot='[]'"),{code:'42501'});
  await db.exec('update transaction_shares set seen=true; delete from transaction_shares');
  assert.equal((await list())[0].seen,true);
  await as(a);
  await db.exec('delete from transaction_shares');
  await as(b);
  assert.deepEqual(await list(),[]);
  await db.exec("reset role; update auth.users set email_confirmed_at=now()");
  await as(a);
  await send(['b@test.com',' C@test.com ','B@test.com']);
  assert.equal((await list()).length,2);
  await as(b);
  assert.deepEqual((await list()).map(r=>r.recipient),[b]);
  await as(a);
  await db.query('delete from transaction_shares where recipient=$1',[b]);
  await as(c);
  assert.deepEqual((await list()).map(r=>r.recipient),[c]);
});

test('Spaces isolate ledgers and enforce membership and immutable attribution', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const [owner,member,viewer,admin,other] = Array.from({length:5}, () => crypto.randomUUID())
  const run = sql => db.exec(sql)
  const as = id => run("set role authenticated; set request.jwt.claim.sub = '"+id+"'")
  const rows = async sql => (await db.query(sql)).rows
  const denied = sql => assert.rejects(run(sql), {code:'42501'})
  await run(`
    create role authenticated; create role anon;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${owner}'),('${member}'),('${viewer}'),('${admin}'),('${other}');
    alter default privileges in schema public grant all on tables to anon,authenticated;
  `)
  await run(await readFile('supabase/migrations/20261227000100_transactions.sql','utf8'))
  await as(owner)
  await run("insert into transactions(uuid,date,time,type,amount) values ('private',current_date,'12:00','credit',42); reset role")
  await run(await readFile('supabase/migrations/20270103000100_spaces.sql','utf8'))
  await run('set role anon')
  await denied('select * from spaces')
  await as(owner)
  assert.equal((await rows('select uuid from transactions'))[0].uuid,'private')
  const [{id}] = await rows("insert into spaces(name,kind) values ('Home','family') returning id")
  const add = "insert into space_transactions(space_id,kind,amount_paise,occurred_on) values ('"+id+"','expense',150,current_date)"
  await run(add)
  await run(`reset role; insert into space_members(space_id,owner_id,user_id,role) values
    ('${id}','${owner}','${member}','member'), ('${id}','${owner}','${viewer}','viewer'),
    ('${id}','${owner}','${admin}','admin')`)
  await as(other)
  await run("insert into spaces(name,kind) values ('Trip','group')")
  assert.deepEqual(await rows('select name from spaces'),[{name:'Trip'}])
  assert.deepEqual(await rows('select * from space_transactions'),[])
  await denied(add)
  await denied('update space_members set role=\'admin\'')
  await as(viewer)
  assert.equal((await rows('select * from space_transactions')).length,1)
  await denied(add)
  const edit = "update space_transactions set note='edited' returning author_id"
  assert.deepEqual(await rows(edit),[])
  await as(member)
  assert.deepEqual(await rows('select * from transactions'),[])
  await run(add)
  assert.deepEqual(await rows(edit),[{author_id:member}])
  await denied('update space_transactions set author_id=auth.uid()')
  await denied('update space_transactions set space_id=gen_random_uuid()')
  await as(admin)
  assert.equal((await rows(edit)).length,2)
  await run("reset role; delete from space_members where role='member'")
  await as(member)
  assert.deepEqual(await rows('select * from space_transactions'),[])
  await denied(add)
  await run(`reset role; alter table auth.users add column email text,
    add column email_confirmed_at timestamptz default now(), add column deleted_at timestamptz,
    add column is_sso_user boolean default false;
    update auth.users set email=id::text||'@example.org'`)
  await run(await readFile('supabase/migrations/20270103000200_space_collaboration.sql','utf8'))
  await as(other)
  const [{id:trip}]=await rows("select id from spaces where name='Trip'")
  const invite = "select space_manage('"+trip+"','invite','"+member+"@example.org')"
  await run(invite)
  await as(member)
  const [{id:token}]=await rows('select * from space_inbox()')
  assert.equal((await rows("select * from space_people('"+trip+"')")).length,0)
  await as(viewer)
  await assert.rejects(run("select space_reply('"+token+"',true)"))
  await as(member)
  await run("select space_reply('"+token+"',true)")
  assert.equal((await rows("select * from space_people('"+trip+"')")).length,2)
  await assert.rejects(run("select space_manage('"+trip+"','role','"+member+"','admin')"))
  const split=portions=>db.query("insert into space_transactions(space_id,kind,amount_paise,occurred_on,paid,portions) values ($1,'expense',501,current_date,$2,$3)",[trip,JSON.stringify({[member]:500,[other]:1}),JSON.stringify(portions)])
  await assert.rejects(split({[member]:500}),/Invalid split/)
  await assert.rejects(split({[viewer]:501}),/Invalid split/)
  await split({[member]:251,[other]:250})
  await run(`reset role; create schema realtime;
    create table realtime.events(body jsonb,topic text);
    create function realtime.send(jsonb,text,text,boolean) returns void language sql as
    $$ insert into realtime.events values($1,$3) $$;`)
  await run(await readFile('supabase/migrations/20270103000300_space_finance.sql','utf8'))
  const payment = crypto.randomUUID()
  const pay=(op,amount=100,pid=payment)=>db.query('select space_payment($1,$2,$3,$4,$5)',[trip,pid,op,member,amount])
  const budget = "select space_budget('"+trip+"','2027-01-01',12000)"
  await as(member)
  await assert.rejects(run(budget),/Manager required/)
  await as(other)
  await run(budget)
  await pay('record')
  await assert.rejects(pay('record',150,crypto.randomUUID()),/Balance changed/)
  await assert.rejects(pay('confirmed'),/Invalid payment response/)
  await denied("update space_payments set status='confirmed'")
  await as(viewer)
  assert.deepEqual(await rows('select * from space_payments'),[])
  assert.deepEqual(await rows('select * from space_budgets'),[])
  await assert.rejects(pay('confirmed'),/Membership required/)
  await as(member)
  await pay('confirmed')
  await assert.rejects(pay('confirmed'))
  assert.equal((await rows('select status from space_payments'))[0].status,'confirmed')
  await run('reset role')
  assert.equal((await rows('select distinct topic from realtime.events')).length,2)
  await as(other)
  await pay('record',149,crypto.randomUUID())
  await assert.rejects(pay('record',1,crypto.randomUUID()),/Balance changed/)
  await run("select space_manage('"+trip+"','role','"+member+"','viewer')")
  await as(member)
  await assert.rejects(split({[member]:501}),{code:'42501'})
  await as(other)
  await run("select space_manage('"+trip+"','remove','"+member+"')")
  assert.equal((await rows("update space_transactions set note='Travel' returning revision"))[0].revision,2)
  await assert.rejects(split({[member]:501}),/Invalid split/)
  await as(member)
  assert.deepEqual(await rows('select * from space_transactions'),[])
  await as(owner)
  await run("insert into space_transactions(space_id,kind,amount_paise,occurred_on) values ('"+id+"','income',1200,current_date)")
  assert.equal((await rows('select * from space_transactions')).length,3)
  await run('reset role')
  await run(await readFile('supabase/migrations/20270104000100_space_entry_details.sql','utf8'))
  await as(owner)
  const detail=(time,mode)=>run("insert into space_transactions(space_id,kind,amount_paise,occurred_on,occurred_time,payment_mode,counterparty,reference_id) values ('"+id+"','expense',300,current_date,'"+time+"','"+mode+"','Shop','INV-1')")
  await detail('14:32','online')
  await assert.rejects(detail('25:00','online'),{code:'23514'})
  await assert.rejects(detail('14:32','cheque'),{code:'23514'})
  assert.equal((await rows("update space_transactions set reference_id='INV-2' where counterparty='Shop' returning reference_id"))[0].reference_id,'INV-2')
  assert.equal((await rows("select distinct occurred_time from space_transactions where counterparty=''"))[0].occurred_time,'')
  assert.equal((await rows('select * from transactions')).length,1)

  await run('reset role')
  await run(await readFile('supabase/migrations/20270105000100_member_invites_and_categories.sql','utf8'))
  await as(owner)
  assert.equal((await rows('select category from transactions'))[0].category,'')
  assert.equal((await rows("update transactions set category='Food' returning category"))[0].category,'Food')
  // A member suggests. The recipient learns nothing until a manager approves.
  const manage=(op,target,level='member')=>db.query('select space_manage($1,$2,$3,$4)',[trip,op,target,level])
  const waiting=()=>rows("select * from space_pending('"+trip+"')")
  await as(other)
  await manage('invite',member+'@example.org')
  await as(member)
  const [direct]=await rows('select * from space_inbox()')
  await run("select space_reply('"+direct.id+"',true)")
  await run('reset role; delete from realtime.events')
  await as(member)
  await assert.rejects(manage('invite',viewer+'@example.org','admin'),/Owner required/)
  await manage('invite',viewer+'@example.org')
  const [suggestion]=await waiting()
  assert.equal(suggestion.approved,false)
  await assert.rejects(manage('approve',suggestion.id),/Owner required/)
  await assert.rejects(manage('role',member,'viewer'),/Owner required/)
  await as(viewer)
  assert.deepEqual(await rows('select * from space_inbox()'),[])
  assert.deepEqual(await waiting(),[])
  await assert.rejects(run("select space_reply('"+suggestion.id+"',true)"))
  await run('reset role')
  assert.equal((await rows("select * from realtime.events where topic='tf-sync:"+viewer+"'")).length,0)
  await as(other)
  assert.equal((await waiting())[0].inviter,member+'@example.org')
  await manage('approve',suggestion.id)
  await assert.rejects(manage('approve',suggestion.id),/Invitation unavailable/)
  await run('reset role')
  assert.ok((await rows("select * from realtime.events where topic='tf-sync:"+viewer+"'")).length)
  await as(viewer)
  assert.equal((await rows('select * from space_inbox()')).length,1)
  await run("select space_reply('"+suggestion.id+"',true)")
  assert.equal((await rows("select * from space_people('"+trip+"')")).length,3)
  await as(other)
  await manage('role',viewer,'viewer')
  await as(viewer)
  await assert.rejects(manage('invite',owner+'@example.org'),/Owner required/)
  // Withdrawing, and a manager inviting someone already suggested.
  await as(member)
  await manage('invite',owner+'@example.org')
  await manage('cancel',(await waiting())[0].id)
  assert.deepEqual(await waiting(),[])
  await manage('invite',owner+'@example.org')
  await as(other)
  await manage('invite',owner+'@example.org','viewer')
  const [settled]=await waiting()
  assert.deepEqual([settled.approved,settled.role,settled.inviter],[true,'viewer',other+'@example.org'])
})

test('Personal copies use the full family amount and only the group share', async()=>{
  const {personalCopy}=await import('./src/spaceLedger.ts')
  const entry={id:'e1',kind:'expense',note:'',category:'Food',occurred_on:'2027-01-02',amount_paise:1501,paid:{a:1501},portions:{a:751,b:750},method:'equal'}
  assert.equal(personalCopy(entry,false,'b').amount,15.01)
  assert.deepEqual(personalCopy(entry,true,'b'),{uuid:'e1',date:'2027-01-02',time:'00:00',amount:7.5,type:'debit',paymentMode:'',counterparty:'',remarks:'',category:'Food',refId:undefined})
  assert.equal(personalCopy(entry,true,'c').amount,0)
})

test('Split methods conserve every paisa', async()=>{
  const {allocate,paise}=await import('./src/spaceLedger.ts')
  assert.equal(paise('10.09'),1009)
  assert.equal(paise('1.003'),0)
  assert.deepEqual(allocate(501,'equal',{b:0,a:0}),{a:251,b:250})
  assert.deepEqual(allocate(501,'exact',{a:1,b:500}),{a:1,b:500})
  assert.deepEqual(allocate(501,'percent',{a:2000,b:8000}),{a:100,b:401})
  assert.deepEqual(allocate(501,'shares',{a:1,b:2}),{a:167,b:334})
  assert.throws(()=>allocate(501,'percent',{a:100}))
  assert.throws(()=>allocate(501,'exact',{a:500}))
})

test('Settlement reconciles multiple payers and only confirmed receipts',async()=>{
  const {settlement,byMonth}=await import('./src/spaceFinance.ts')
  const entries=[{paid:{a:800000,b:400000,c:600000,d:200000},
    portions:{a:500000,b:500000,c:500000,d:500000},amount_paise:2000000,kind:'expense',occurred_on:'2027-01-03'}]
  const payment={payer:'d',recipient:'a',amount_paise:100000}
  const initial=settlement(entries,[])
  assert.deepEqual(initial.transfers,[{from:'d',to:'a',amount:300000},{from:'b',to:'c',amount:100000}])
  for(const status of ['cancelled','declined','pending'])assert.deepEqual(settlement(entries,[{...payment,status}]),initial)
  const confirmed={...payment,status:'confirmed'}
  const partial=settlement(entries,[confirmed])
  assert.equal(partial.balances.get('d'),-200000)
  assert.deepEqual(settlement(entries,[confirmed,...partial.transfers.map(t=>({payer:t.from,recipient:t.to,amount_paise:t.amount,status:'confirmed'}))]).transfers,[])
  assert.equal(byMonth(entries)[0][1].expense,2000000)
})
