import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBCursor } from 'fake-indexeddb';
import { forAccount, findAccount, createAccount, sessionKey } from './src/storage.ts';

const db = forAccount({ id: 'local-default' });
const row = { uuid: 'legacy', date: '2026-12-27', time: '11:00', type: 'credit',
  paymentMode: '', amount: 150.25, counterparty: 'A', remarks: 'food', refId: '01' };

function seed() {
  globalThis.indexedDB = new IDBFactory();
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('TransactionDB', 1);
    request.onupgradeneeded = () => {
      const connection = request.result;
      const store = connection.createObjectStore('transactions', { keyPath: 'uuid' });
      store.createIndex('date', 'date');
      store.add(row);
      store.add({ ...row, uuid: 'second', type: 'debit', paymentMode: 'cash' });
      const config = connection.createObjectStore('config', { keyPath: 'key' });
      for (const key of ['email', 'passwordHash', sessionKey]) config.add({ key, value: key });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

test('upgrade preserves rows, config and metadata on repeated opens', async () => {
  (await seed()).close();
  const rows = await db.getAllTransactions();
  assert.equal(rows.length, 2);
  const { localMeta, localAccountId, ...original } = rows[0];
  assert.deepEqual(original, row);
  assert.equal(localAccountId, 'local-default');
  assert.equal(localMeta.version, 1);
  assert.equal(localMeta.createdAt, null);
  assert.deepEqual(await db.getAllTransactions(), rows);
  await assert.rejects(createAccount('other', 'new'));
  assert.equal((await findAccount()).email, 'email');
  assert.equal(await db.password(), 'passwordHash');
  assert.equal(await db.session(), sessionKey);
});

test('failed upgrade rolls back and can retry', async t => {
  (await seed()).close();
  const update = IDBCursor.prototype.update;
  const mock = t.mock.method(IDBCursor.prototype, 'update', function (value) {
    if (this.key === 'second') return this.source.transaction.abort();
    return update.call(this, value);
  });
  await assert.rejects(db.getAllTransactions());
  mock.mock.restore();
  assert.equal((await indexedDB.databases())[0].version, 1);
  assert.equal((await db.getAllTransactions()).length, 2);
});

test('old tab blocks upgrade safely', async () => {
  const connection = await seed();
  await assert.rejects(db.getAllTransactions(), /Close older/);
  connection.close();
  assert.equal((await db.getAllTransactions()).length, 2);
});

test('fresh install, add, duplicate, CSV upsert, rollback and delete', async () => {
  globalThis.indexedDB = new IDBFactory();
  await createAccount('test', 'hash');
  await db.saveSession('token');
  await db.addTransaction(row);
  await assert.rejects(db.addTransaction(row));
  const before = await db.getAllTransactions();
  await assert.rejects(db.importTransactions([{ ...row, uuid: 'abc' }, { ...row, uuid: null }]));
  assert.deepEqual(await db.getAllTransactions(), before);
  await db.importTransactions([row, { ...row, amount: 2 }, { ...row, uuid: 'second' }]);
  const rows = await db.getAllTransactions();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].amount, 2);
  assert.equal(rows[0].localMeta.version, 2);
  assert.equal(rows[0].localMeta.createdAt, before[0].localMeta.createdAt);
  await db.deleteTransaction(row.uuid);
  assert.deepEqual(await db.getAllTransactions(), rows.slice(1));
});

test('legacy owner and two extra accounts isolate identical UUIDs, credentials and sessions', async () => {
  (await seed()).close();
  const original = await db.getAllTransactions();
  const b = forAccount(await createAccount('B@example.org', 'hash-b', true));
  const c = forAccount(await createAccount('C@example.org', 'hash-c', true));
  await assert.rejects(createAccount('EMAIL', 'overwrite', true));
  await assert.rejects(createAccount('b@example.org', 'overwrite', true));
  assert.deepEqual(await b.getAllTransactions(), []);
  assert.equal(await findAccount('missing@example.org'), undefined);
  await b.saveSession('digest-b');
  await c.saveSession('digest-c');
  await b.updatePassword('new-b');
  const reopened = forAccount(await findAccount('b@EXAMPLE.org'));
  assert.equal(await reopened.password(), 'new-b');
  assert.equal(await reopened.session(), 'digest-b');
  assert.equal(await c.session(), 'digest-c');
  assert.equal(await c.password(), 'hash-c');
  assert.equal(await db.session(), sessionKey);
  await b.addTransaction({ ...row, amount: 7 });
  await c.addTransaction({ ...row, amount: 9 });
  await reopened.importTransactions([{ ...row, amount: 11 }]);
  assert.equal((await b.getAllTransactions())[0].amount, 11);
  await b.deleteTransaction(row.uuid);
  assert.deepEqual(await reopened.getAllTransactions(), []);
  assert.equal((await c.getAllTransactions())[0].amount, 9);
  assert.deepEqual(await db.getAllTransactions(), original);
});

test('sharing exposes only chosen fields and rows, with sender-only revocation', async () => {
  globalThis.indexedDB = new IDBFactory();
  const a = forAccount(await createAccount('a@test.com', 'a'));
  const b = forAccount(await createAccount('b@test.com', 'b', true));
  const c = forAccount(await createAccount('c@test.com', 'c', true));
  await a.addTransaction(row);
  await a.addTransaction({ ...row, uuid: 'private' });
  await b.addTransaction({ ...row, amount: 9 });
  await assert.rejects(a.share('A@test.com', [row], ['date']));
  await assert.rejects(a.share('unknown@test.com', [row], ['amount']));
  await assert.rejects(c.share('b@test.com', [row], ['amount']));
  await assert.rejects(a.share('b@test.com', [row], []));
  await assert.rejects(a.share(['b@test.com','missing@test.com'],[row],['amount']));
  assert.deepEqual(await b.listShares('recipient'),[]);
  await a.share(['b@test.com','B@test.com','c@test.com'],[row],['amount']);
  assert.equal((await a.listShares('sender')).length,2);
  await a.revoke((await b.listShares('recipient'))[0].shareId);
  assert.equal((await c.listShares('recipient')).length,1);
  await a.revoke((await c.listShares('recipient'))[0].shareId);
  await a.share('B@test.com', [row], ['amount', 'uuid', 'localMeta']);
  await a.importTransactions([{ ...row, amount: 300 }]);
  const [copy] = await b.listShares('recipient');
  assert.deepEqual(copy.rows, [{ amount: row.amount }]);
  assert.deepEqual(await c.listShares('recipient'), []);
  assert.deepEqual(await c.listShares('sender'), []);
  assert.deepEqual(await a.listShares('sender'), [copy]);
  await assert.rejects(b.revoke(copy.shareId));
  await assert.rejects(c.revoke(copy.shareId));
  await a.revoke(copy.shareId);
  assert.deepEqual(await b.listShares('recipient'), []);
  assert.equal((await a.getAllTransactions()).length, 2);
  assert.equal((await b.getAllTransactions())[0].amount, 9);
});

test('manual sync pairs accounts exclusively and keeps offline deletions pending', async () => {
  globalThis.indexedDB = new IDBFactory();
  const a = forAccount(await createAccount('a@test.com', 'a'));
  const b = forAccount(await createAccount('b@test.com', 'b', true));
  assert.equal(await a.bindCloud('uid-a'), true);
  assert.equal(await a.bindCloud('uid-a'), true);
  assert.equal(await b.bindCloud('uid-a'), false);
  assert.equal(await a.bindCloud('uid-b'), false);
  assert.equal(await b.bindCloud('uid-b'), true);
  await a.addTransaction(row);
  const [before] = await a.syncRows();
  await a.importTransactions([{ ...row, amount: 202 }]);
  assert.equal(await a.acceptSync(row.uuid, before, row, 1), false);
  const [edited] = await a.syncRows();
  assert.equal(edited.amount, 202);
  assert.ok(await a.acceptSync(row.uuid, edited, edited, 1));
  await a.deleteTransaction(row.uuid);
  assert.deepEqual(await a.getAllTransactions(), []);
  const [marker] = await a.syncRows();
  assert.equal(marker.localMeta.deleted, true);
  assert.equal(marker.localMeta.cloudVersion, 1);
  assert.equal(marker.remarks, undefined);
  assert.ok(await a.acceptSync(row.uuid, marker, null, 2));
  assert.deepEqual(await a.syncRows(), []);
});

test('encrypted backup rejects tampering, wrong account, wrong passphrase and invalid records', async () => {
  const { encryptBackup, decryptBackup } = await import('./src/backup.ts');
  const email = 'ledger@example.org';
  const password = 'only a test passphrase';
  const sample = { ...row, remarks: 'বাজার "A", groceries', localMeta: { cloudVersion: 1 }, session: 'private' };
  const file = await encryptBackup(email, [sample], password);
  const copy = await encryptBackup(email, [sample], password);
  assert.notDeepEqual(await file.arrayBuffer(), await copy.arrayBuffer());
  assert.ok(!(await file.text()).includes(email));
  const { rows } = await decryptBackup(email, file, password);
  assert.deepEqual(rows, [{ ...row, remarks: sample.remarks, category: '' }]);
  await assert.rejects(decryptBackup('other@example.org', file, password));
  await assert.rejects(decryptBackup(email, file, password + 'wrong'));
  const bytes = new Uint8Array(await file.arrayBuffer());
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(decryptBackup(email, new Blob([bytes]), password));
  await assert.rejects(decryptBackup(email, file.slice(0, 40), password));
  await assert.rejects(encryptBackup(email, [row, row], password));
  await assert.rejects(encryptBackup(email, [{ ...row, amount: NaN }], password));
});

test('restore is insert-only, atomic, account scoped and blocked during auto sync', async t => {
  globalThis.indexedDB = new IDBFactory();
  const a = forAccount(await createAccount('a@test.com', 'hash'));
  const b = forAccount(await createAccount('b@test.com', 'hash-b', true));
  await a.addTransaction({ ...row, amount: 400 });
  await a.acceptSync('deleted', undefined, { ...row, uuid: 'deleted' }, 3);
  await a.deleteTransaction('deleted');
  const batch = [row, { ...row, uuid:'deleted' }, { ...row, uuid:'new' }];
  const before = await a.syncRows();
  assert.deepEqual(await a.restoreBackup(batch, true), { added: 1, existing: 1, pending: 1 });
  assert.deepEqual(await a.syncRows(), before);
  await assert.rejects(a.restoreBackup([batch[2], { ...row, uuid:null }], false));
  assert.deepEqual(await a.syncRows(), before);
  assert.equal((await a.restoreBackup(batch, false)).added, 1);
  assert.equal((await a.restoreBackup(batch, false)).added, 0);
  assert.equal((await a.getAllTransactions()).length, 2);
  assert.equal((await a.getAllTransactions()).find(item => item.uuid === row.uuid).amount, 400);
  assert.equal((await b.getAllTransactions()).length, 0);
  assert.equal(await a.password(), 'hash');
  await a.bindCloud('uid-a');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'on' } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  await assert.rejects(a.restoreBackup([{...row, uuid:'never'}], false), /auto-enabled/);
  assert.equal((await a.getAllTransactions()).length, 2);
});

test('local password verification rejects wrong passwords and separates session digests', async () => {
  const { hashPassword, verifyPassword, sessionDigest, passwordError } = await import('./src/auth.ts');
  const password = 'local testing only passphrase';
  const hash = await hashPassword(password);
  assert.notEqual(hash, await hashPassword(password));
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('another test passphrase', hash), false);
  assert.ok(passwordError('short', 'a@test.com', false));
  assert.notEqual(await sessionDigest('session-a'), await sessionDigest('session-b'));
});

test('CSV review handles duplicates, prior choices, pending deletions and stale ledger rollback', async () => {
  const {reviewImport,parseEntry} = await import('./src/importReview.ts');
  globalThis.indexedDB = new IDBFactory();
  await db.addTransaction(row);
  const saved = await db.syncRows();
  const changed = {...row,amount:75};
  assert.throws(()=>parseEntry({...row,amount:'3oops'}));
  assert.equal(reviewImport(saved,[row],[]).writes.length,0);
  assert.equal(reviewImport(saved,[changed],[]).conflict.current.row.amount,row.amount);
  assert.equal(reviewImport(saved,[changed],['keep']).writes.length,0);
  assert.equal(reviewImport(saved,[changed],['import']).updated,1);
  assert.equal(reviewImport([], [row,changed],[]).conflict.current.line,1);
  assert.deepEqual(reviewImport([], [row,changed],['import']).writes,[changed]);
  const separate = {...changed,uuid:'another'};
  assert.equal(reviewImport(saved,[separate],[]).conflict.separate,true);
  assert.equal(reviewImport(saved,[separate],['import']).added,1);
  const deleted = [{uuid:row.uuid,localMeta:{...saved[0].localMeta,deleted:true}}];
  assert.equal(reviewImport(deleted,[row],[]).conflict.current.deleted,true);
  assert.equal(reviewImport(deleted,[row],['import']).restored,1);
  await db.importTransactions([changed],saved);
  await assert.rejects(db.importTransactions([row,separate],saved));
  assert.deepEqual((await db.getAllTransactions()).map(entry=>entry.amount),[75]);
});
