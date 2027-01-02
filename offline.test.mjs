import { readFile } from 'node:fs/promises';
import Papa from 'papaparse';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 4179, open: false } });
let context;
try {
  context = await chromium.launchPersistentContext('', { channel: 'chrome', headless: true });
  context.setDefaultTimeout(8000);
  const url = server.resolvedUrls.local[0];
  // Intercept the cloud boundary. No real signups, resets or authentication requests.
  const requests = [];
  await context.route('https://*.supabase.co/rest/v1/rpc/space_inbox',route=>route.fulfill({json:[]}));
  // No network sockets to production in the browser tests.
  const listeners = new Map();
  await context.routeWebSocket(/supabase\.co\/realtime\//, socket => {
    socket.onClose(() => listeners.delete(socket));
    socket.onMessage(raw => {
      const [join,ref,topic,event,payload] = JSON.parse(raw.toString());
      if (event==='phx_join') {
        assert.equal(payload.config.private,true);
        assert.ok(topic.startsWith('realtime:tf-sync:'));
        listeners.set(socket, topic);
      }
      if (event==='phx_leave') listeners.delete(socket);
      socket.send(JSON.stringify([join,ref,topic,'phx_reply',{status:'ok',response:{}}]));
    });
  });
  const cloudRows = new Map();
  let writes = 0;
  let transfers = 0;
  let loseFirstReply = true;
  await context.route('https://*.supabase.co/rest/v1/transactions**', async route => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    if (req.method()==='GET' && params.get('select') !== '*') {
      const scope = params.get('user_id');
      const rows = [...cloudRows.values()].filter(row => 'eq.' + row.user_id === scope);
      if (params.get('select')==='updated_at') {
        return route.fulfill({json: rows.length ? [{updated_at: rows.map(row=>row.uuid+row.version).join(',')}] : []});
      }
      assert.equal(params.get('select'),'uuid,version,deleted_at');
      return route.fulfill({json: params.get('offset')==='0' ? rows.map(({uuid,version,deleted_at})=>({uuid,version,deleted_at})) : []});
    }
    transfers++;
    if (req.method() === 'GET') {
      assert.equal(params.get('user_id'), 'eq.' + user.id);
      const start = Number(params.get('offset'));
      return route.fulfill({ json: [...cloudRows.values()].slice(start, start + 1) });
    }
    writes++;
    const body = req.postDataJSON();
    assert.ok(!('localMeta' in body || 'localAccountId' in body || 'user_id' in body));
    // This mock has no category column, like a database that has not been migrated yet.
    assert.ok(!('category' in body));
    if (req.method() === 'POST') {
      assert.ok(!cloudRows.has(body.uuid), 'duplicate insert');
      const row = { ...body, user_id: user.id, version: 1, deleted_at: null };
      cloudRows.set(body.uuid, row);
      if (loseFirstReply) {
        loseFirstReply = false;
        return route.abort();
      }
      return route.fulfill({ json: [row] });
    }
    assert.equal(req.method(), 'PATCH');
    const row = cloudRows.get(params.get('uuid').slice(3));
    assert.equal(params.get('version'), 'eq.' + row.version);
    Object.assign(row, body, { version: row.version + 1 });
    return route.fulfill({ json: [row] });
  });
  const user = { id: 'cloud-user', email: 'cloud@example.org' };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  const session = { user, access_token: 'e30.' + payload + '.YWJj', refresh_token: 'test-only', expires_in: 3600, expires_at: exp, token_type: 'bearer' };
  await context.route('https://*.supabase.co/**', async route => {
    const req = route.request();
    if (req.url().includes('/rest/v1/')) return route.fallback();
    requests.push(req);
    const path = new URL(req.url()).pathname;
    const json = path.endsWith('/token') ? session : path.endsWith('/user') || path.endsWith('/signup') ? user : {};
    await route.fulfill({ json });
  });
  let outgoing, incomingShare, targets;
  await context.route('https://*.supabase.co/rest/v1/rpc/send_transaction_share', route => {
    const {addresses, entries} = route.request().postDataJSON();
    targets = addresses;
    outgoing = { id:'sent', sender_email:user.email, recipient_email:addresses[0], snapshot:entries, created_at:new Date().toISOString() };
    return route.fulfill({status:204});
  });
  await context.route('https://*.supabase.co/rest/v1/transaction_shares**', route => {
    const req = route.request();
    const query = new URL(req.url()).searchParams;
    if (req.method()==='DELETE') outgoing = undefined;
    if (req.method()==='PATCH') incomingShare.seen = true;
    const item = query.has('sender') ? outgoing : incomingShare;
    return route.fulfill({json:item && !(query.has('seen') && item.seen) ? [item] : []});
  });
  // Playwright matches the last registered route first.
  const first = await context.newPage();
  await first.goto(url);
  await first.waitForFunction(() => !!navigator.serviceWorker.controller);
  const client = await context.newCDPSession(first);
  await client.send('Page.enable');
  const { installabilityErrors } = await client.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors, []);
  await first.close();
  await context.setOffline(true);
  const page = await context.newPage();
  const button = name => page.getByRole('button', { name });
  assert.ok((await page.goto(url)).fromServiceWorker());
  const login = async () => {
    await page.locator('#email').fill('offline@example.org');
    await button('Continue').click();
    await page.locator('#password').fill('Test!729');
  };
  await login();
  await page.locator('#password').fill('Test!72');
  await page.locator('#confirm').fill('Test!72');
  await button('Set password').click();
  await page.getByText('Use 8 to 128 characters.').waitFor();
  await page.locator('#password').fill('Test!729long');
  await page.locator('#password-help .pw-strength-label').getByText('Strong').waitFor();
  await page.locator('#password').fill('Test!729');
  await page.locator('#password-help .pw-strength-label').getByText('Good').waitFor();
  await page.locator('#confirm').fill('Test!729');
  await button('Set password').click();
  await button('Add transaction').click();
  await page.getByPlaceholder('0.00').fill('123');
  await button('Save transaction').click();
  await page.locator('.transaction-line').first().waitFor();
  const openBackup = async () => {
    await button('Import or export transactions').click();
    await button('Backup & restore').click();
  };
  const backupPassword = 'separate backup password';
  await openBackup();
  await page.getByLabel('Backup passphrase').fill(backupPassword);
  await page.getByLabel('Confirm passphrase').fill(backupPassword);
  const pendingFile = page.waitForEvent('download');
  await button('Download encrypted backup').click();
  const backupFile = await (await pendingFile).path();
  await button('Close backup').click();
  await page.locator('.transaction-line').first().click();
  await button('Delete transaction').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('.transaction-line').first().waitFor({state:'detached'});
  await openBackup();
  await button('Restore').click();
  await page.locator('input[name=file]').setInputFiles(backupFile);
  await page.getByLabel('Backup passphrase').fill(backupPassword + 'wrong');
  await button('Preview backup').click();
  await page.getByText(/Could not open backup/).waitFor();
  await page.getByLabel('Backup passphrase').fill(backupPassword);
  await button('Preview backup').click();
  await page.getByText(/1 new/).waitFor();
  await button('Restore missing entries').click();
  await page.getByText(/1 restored/).waitFor();
  await button('Close backup').click();
  console.log('Encrypted offline backup, wrong password rejection and restore passed.');
  await page.reload();
  await page.locator('.transaction-line').first().waitFor();
  await button('Share transactions').click();
  assert.equal(new URL(page.url()).hash, '#sharing');
  await page.locator('.share-page').waitFor();
  assert.equal(await page.locator('.transaction-line').count(),0);
  await page.getByText('You’re offline',{exact:true}).waitFor();
  assert.equal(await page.getByText('This browser').count(),0);
  assert.equal(await page.locator('.share-tabs').count(),0);
  await page.keyboard.press('Escape');
  await button('Account menu').click();
  await button('Log out').click();
  await login();
  await button('Sign in').click();
  await page.locator('.transaction-line').first().waitFor();
  for (const type of ['PDF', 'CSV']) {
    await button('Import or export transactions').click();
    const download = page.waitForEvent('download');
    await button('Export ' + type).click();
    const exported = await download;
    assert.equal(await exported.failure(), null);
    if (type === 'CSV') {
      const original = Papa.parse(await readFile(await exported.path(),'utf8'),{header:true}).data[0];
      const openCsv = async amount => {
        const buffer = Buffer.from(Papa.unparse([{...original,amount}]));
        await page.locator('input[accept=".csv"]').setInputFiles({name:'review.csv',mimeType:'text/csv',buffer});
        await page.locator('.csv-review .different').getByText('Changed').waitFor();
      };
      await openCsv(789);
      await button('Use incoming CSV').click();
      await button('Back').click();
      await button('Keep saved').click();
      await button('Done').click();
      await page.locator('.transaction-line').filter({hasText:'123.00'}).waitFor();
      for (const amount of [789,123]) {
        await openCsv(amount);
        await button('Use incoming CSV').click();
        await button(/^Import 1 transaction/).click();
        await page.locator('.transaction-line').filter({hasText:amount+'.00'}).waitFor();
      }
      console.log('CSV comparison, back, keep saved and apply incoming passed.');
    }
  }
  console.log('Offline launch, setup, save, refresh, login and PDF/CSV downloads passed.');
  await button('Sync settings').click();
  assert.ok(await button('Return to sign in').isDisabled());
  await button('Close cloud account').click();
  // Simulate an account created before unified setup for legacy pairing tests.
  await page.evaluate(() => new Promise((resolve,reject) => {
    const req = indexedDB.open('TransactionDB');
    req.onsuccess = () => {
      const tx = req.result.transaction('config','readwrite');
      tx.objectStore('config').delete('setup:local-default');
      tx.oncomplete = () => { req.result.close(); resolve(); };
      tx.onerror = reject;
    };
  }));
  await page.reload();
  await button('Sync settings').click();
  assert.ok(await button('Sign in to cloud').isDisabled());
  await button('Close cloud account').click();
  assert.equal(requests.length, 0);
  await context.setOffline(false);
  await button('Share transactions').click();
  await page.getByText('Sign in to share').waitFor();
  await page.locator('.share-blocked button').click();
  await button('Create cloud account').click();
  await page.getByLabel('Cloud email').fill(user.email);
  await page.locator('.cloud-panel input[name=password]').fill('Test cloud registration password!72');
  await page.locator('.cloud-panel input[name=confirm]').fill('Test cloud registration password!72');
  await button('Create cloud account').click();
  await page.getByText(/Check your inbox to confirm/).waitFor();
  await button('Forgot password?').click();
  await button('Send reset link').click();
  await page.getByText(/If your account is eligible/).waitFor();
  await button('Close cloud account').click();
  await button('Back to transactions').click();
  const callback = await context.newPage();
  const fragment = '#access_token=' + session.access_token + '&refresh_token=test-only&type=';
  await callback.goto(url + fragment + 'signup');
  await callback.getByText(/Email confirmed/).waitFor();
  assert.equal(callback.url(), url);
  assert.equal(await callback.evaluate(() => sessionStorage.getItem('transactionFlow.cloud')), null);
  await callback.goto(url + fragment + 'recovery');
  await callback.reload();
  await callback.locator('.cloud-panel input[name=password]').fill('New cloud password for testing!72');
  await callback.locator('.cloud-panel input[name=confirm]').fill('New cloud password for testing!72');
  await callback.getByText('Save password').click();
  await callback.getByText(/Password updated/).waitFor();
  await callback.close();
  await button('Sync settings').click();
  await page.getByLabel('Cloud email').fill(user.email);
  await page.locator('.cloud-panel input[name=password]').fill('Test-only cloud password!72');
  await button('Sign in to cloud').click();
  await page.getByText(user.email, {exact:true}).waitFor();
  await page.reload();
  await button('Sync settings').click();
  await page.getByText(user.email, {exact:true}).waitFor();
  const auto = page.getByRole('switch', {name:'Auto sync'});
  assert.equal(await auto.isChecked(), false);
  if (process.env.TF_UI_PREVIEW) {
    for (const [width, dark] of [[900, false], [360, true]]) {
      await page.setViewportSize({width, height: 760});
      await page.evaluate(value => document.documentElement.classList.toggle('dark', value), dark);
      const panel = page.locator('.sync-panel');
      await panel.getByText('How sync works').waitFor();
      assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
      await panel.screenshot({path: process.env.TF_UI_PREVIEW + width + '.png', animations:'disabled'});
    }
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await page.setViewportSize({width:1280, height:800});
  }
  assert.equal(transfers, 0, 'no transaction request before Sync now');
  const sync = async text => {
    await button('Sync now').click();
    await page.getByText(text).waitFor();
    await button('Sync now').waitFor();
  };
  await sync(/Sync interrupted/);
  assert.equal(cloudRows.size, 1);
  await sync(/Up to date/);
  assert.equal(writes, 1);
  const firstRow = [...cloudRows.values()][0];
  const incoming = page.locator('.sync-tools .incoming-dot');
  const notifyDevice = () => {
    const topic='realtime:tf-sync:'+user.id;
    const socket=[...listeners].find(([,t])=>t===topic)?.[0];
    assert.ok(socket,'private sync channel connected');
    socket.send(JSON.stringify([null,null,topic,'broadcast',{type:'broadcast',event:'changed',payload:{}}]));
  };
  const checkIncoming = async () => {
    const count = transfers;
    notifyDevice();
    await incoming.waitFor({state:'attached',timeout:3000});
    assert.equal(transfers,count,'checking metadata must not transfer transactions');
    await page.locator('.incoming-note').waitFor();
  };
  async function waitForSubscription() {
    for (let i=0;i<60 && ![...listeners.values()].includes('realtime:tf-sync:'+user.id);i++) await page.waitForTimeout(50);
    await page.waitForTimeout(450);
  }
  await waitForSubscription();
  assert.equal(await incoming.count(),0,'no dot on sending device');
  cloudRows.set('other-device', { ...firstRow, uuid: 'other-device', amount: 321 });
  await checkIncoming();
  assert.equal(await page.locator('.transaction-line').count(),1);
  await sync(/1 received/);
  await incoming.waitFor({state:'detached'});
  assert.equal(await page.locator('.transaction-line').count(), 2);
  await sync(/0 received/);
  assert.equal(writes, 1);
  await waitForSubscription();
  cloudRows.get('other-device').amount = 432;
  cloudRows.get('other-device').version++;
  await checkIncoming();
  assert.ok(!(await page.locator('.transaction-line').allTextContents()).join('').includes('432.00'));
  await sync(/1 received/);
  await incoming.waitFor({state:'detached'});
  await page.locator('.transaction-line').filter({hasText:'432.00'}).waitFor();
  await waitForSubscription();
  cloudRows.get('other-device').deleted_at = new Date().toISOString();
  cloudRows.get('other-device').version++;
  await checkIncoming();
  await sync(/1 received/);
  await incoming.waitFor({state:'detached'});
  console.log('Cloud change dot for remote insertion, update and deletion passed.');
  await page.locator('.transaction-line').nth(1).waitFor({ state: 'detached' });
  assert.equal(await page.locator('.transaction-line').count(), 1);
  await button('Close cloud account').click();
  const modal = page.locator('.share-page');
  await page.locator('.share-trigger').click();
  const shareSearch = page.getByLabel('Search transactions',{exact:true});
  await shareSearch.fill('nothing-matches');
  await page.getByText(/No matching transactions/).waitFor();
  await shareSearch.fill('123');
  await page.locator('.share-picker .entry').waitFor();
  await shareSearch.clear();
  await page.evaluate(()=>{
    window.slides=[];
    document.addEventListener('animationstart',e=>window.slides.push(e.animationName));
  });
  const slide=async(name,preview)=>{
    await button(name).click();
    if(process.env.TF_MOTION_PREVIEW&&preview){
      await page.waitForFunction(()=>document.getAnimations().some(a=>a.animationName?.startsWith('slide-')));
      await page.evaluate(()=>document.getAnimations().forEach(a=>{if(a.effect.pseudoElement?.includes('share-content')){a.pause();a.currentTime=90}}));
      await page.screenshot({path:process.env.TF_MOTION_PREVIEW+preview+'.png',animations:'allow'});
      await page.evaluate(()=>document.getAnimations().forEach(a=>{if(a.effect.pseudoElement?.includes('share-content'))a.finish()}));
    }
    await page.waitForFunction(()=>!document.documentElement.dataset.slide);
  };
  await slide('Received','tab-next');
  assert.ok(await page.evaluate(()=>window.slides.includes('slide-from-right')&&window.slides.includes('slide-to-left')));
  await page.getByText('Nothing received yet').waitFor();
  await slide(/^Share$/,'tab-previous');
  assert.ok(await page.evaluate(()=>window.slides.includes('slide-from-left')&&window.slides.includes('slide-to-right')));
  await page.locator('.share-picker .entry').waitFor();
  await slide('Received');
  await page.getByText('Nothing received yet').waitFor();
  await button('Check for shares').click();
  await page.getByText('Nothing received yet').waitFor();
  if (process.env.TF_SHARE_PREVIEW) {
    for (const width of [1200,320,390]) {
      await page.setViewportSize({width,height:760});
      await page.evaluate(dark=>document.documentElement.classList.toggle('dark',dark),width===390);
      const panel = page.locator('.sharing');
      assert.ok(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth));
      await panel.screenshot({path:process.env.TF_SHARE_PREVIEW+'inbox'+width+'.png', animations:'disabled'});
    }
    await page.evaluate(()=>document.documentElement.classList.remove('dark'));
    await page.setViewportSize({width:1280,height:800});
  }
  await button('Sent').click();
  await page.getByText('Nothing shared yet').waitFor();
  await button('Start sharing').click();
  await button('Date range').click();
  assert.equal(await page.locator('.sharing input[type=date]').count(), 2);
  await button('Date range').click();
  await button('Latest 4').click();
  await button('Deselect all').click();
  await page.locator('.share-picker input').first().check();
  if (process.env.TF_SHARE_PREVIEW) {
    for (const [width, dark] of [[1280, false], [900, false], [360, true]]) {
      await page.setViewportSize({width, height: 760});
      await page.evaluate(value => document.documentElement.classList.toggle('dark', value), dark);
      const panel = page.locator('.sharing');
      await panel.getByText('Quick select').waitFor();
      assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
      await panel.screenshot({path: process.env.TF_SHARE_PREVIEW + width + '.png', animations:'disabled'});
    }
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await page.setViewportSize({width:1280, height:800});
  }
  await context.setOffline(true);
  await page.getByText('Your selection is kept while this page stays open.').waitFor();
  await context.setOffline(false);
  await button('Share (1)').click();
  await page.getByText('Enter a valid email for each recipient.').waitFor();
  await page.locator('.share-picker input').first().uncheck();
  const recipient = modal.locator('#share-address');
  await recipient.fill('recipient@example.org, extra@example.org');
  await recipient.press('Enter');
  await modal.getByRole('button',{name:'Remove extra@example.org'}).click();
  await recipient.fill('RECIPIENT@example.org, second@example.org');
  await modal.locator('.share-picker label').first().click();
  await modal.locator('summary').click();
  await modal.getByText('Remarks',{exact:true}).click();
  await modal.locator('.share-action').click();
  await modal.getByText('To recipient@example.org').waitFor();
  assert.deepEqual(targets,['recipient@example.org','second@example.org']);
  assert.equal(outgoing.snapshot.length,1);
  assert.ok(!('remarks' in outgoing.snapshot[0]) && !('uuid' in outgoing.snapshot[0]));
  incomingShare = {...outgoing, id:'received', sender_email:'sender@example.org', recipient_email:user.email};
  await modal.getByText('Revoke access').click();
  await modal.getByText('Nothing shared yet').waitFor();
  assert.equal(outgoing,undefined);
  await page.evaluate(()=>{
    window.shareMotion=[];
    document.addEventListener('animationstart',e=>window.shareMotion.push(e.animationName));
  });
  await page.goBack();
  await page.locator('.transaction-line').first().waitFor();
  await page.waitForFunction(()=>window.shareMotion.includes('share-close') && !document.documentElement.dataset.share);
  assert.equal(await page.evaluate(()=>document.activeElement.className),'share-trigger');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.locator('.share-dot').waitFor();
  await page.locator('.share-trigger').click();
  await modal.getByText('From sender@example.org').waitFor();
  await page.waitForFunction(()=>window.shareMotion.includes('share-open') && !document.documentElement.dataset.share);
  if (process.env.TF_MOTION_PREVIEW) {
    const frame = async name => {
      await page.waitForFunction(()=>document.getAnimations().some(a=>/^share-/.test(a.animationName)));
      for (const t of [90,190]) {
        await page.evaluate(t=>document.getAnimations().forEach(a=>{if(/^share-/.test(a.animationName)){a.pause();a.currentTime=t}}),t);
        await page.screenshot({path:process.env.TF_MOTION_PREVIEW+name+t+'.png',animations:'allow'});
      }
      await page.evaluate(()=>document.getAnimations().forEach(a=>{if(/^share-/.test(a.animationName))a.finish()}));
      await page.waitForFunction(()=>!document.documentElement.dataset.share);
    };
    await page.evaluate(()=>{history.back()}); await frame('close');
    await page.evaluate(()=>{document.querySelector('.share-trigger').click()}); await frame('open');
  }
  await page.locator('.share-dot').waitFor({state:'detached'});
  await modal.getByText('Back to transactions').click();
  await modal.waitFor({state:'detached'});
  assert.equal(await page.locator('.transaction-line').count(),1);
  console.log('Cloud share selection, revoke, inbox and badge passed.');
  await context.setOffline(true);
  await page.locator('.transaction-line').first().click();
  await button('Delete transaction').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('.transaction-line').first().waitFor({state:'detached'});
  const beforeReconnect = transfers;
  await context.setOffline(false);
  await button('Sync settings').click();
  await button('Sync now').waitFor();
  assert.equal(transfers, beforeReconnect);
  assert.equal(firstRow.deleted_at, null);
  firstRow.amount = 321;
  firstRow.version++;
  await sync(/1 skipped/);
  assert.equal(firstRow.deleted_at, null);
  assert.equal(writes, 1);
  assert.equal(await page.locator('.transaction-line').count(), 0);
  firstRow.amount = 322;
  firstRow.version++;
  await button('Keep local').click();
  await page.getByText(/Entry changed during review/).waitFor();
  assert.equal(firstRow.deleted_at, null);
  await sync(/1 skipped/);
  await button('Keep local').click();
  await page.getByText('Conflict resolved.').waitFor();
  assert.ok(firstRow.deleted_at);
  await sync(/Up to date/);
  assert.equal(writes, 2);
  console.log('Manual sync retries, pagination, two-way deletions and conflicts passed.');
  const nextRead = () => page.waitForRequest(req => req.url().includes('/rest/v1/transactions') && req.method() === 'GET' && new URL(req.url()).searchParams.get('select') === '*');
  const initialAuto = nextRead();
  await auto.check();
  await initialAuto;
  await page.getByText(/Up to date/).waitFor();
  await button('Close cloud account').click();
  const remoteAuto = {...firstRow, uuid:'auto-remote', version:1, deleted_at:null};
  for (const amount of [654,655,null]) {
    await waitForSubscription();
    if (amount) remoteAuto.amount = amount;
    else remoteAuto.deleted_at = new Date().toISOString();
    remoteAuto.version++;
    cloudRows.set(remoteAuto.uuid, remoteAuto);
    notifyDevice();
    const lines = page.locator('.transaction-line');
    if (amount) await lines.filter({hasText:amount+'.00'}).waitFor({timeout:6000});
    else await lines.first().waitFor({state:'detached',timeout:6000});
    await incoming.waitFor({state:'detached',timeout:3000});
    assert.equal(writes,2,'remote changes should not be uploaded again');
  }
  console.log('Realtime auto receive, update and deletion passed.');
  await context.setOffline(true);
  await button('Add transaction').click();
  await page.getByPlaceholder('0.00').fill('456');
  await button('Save transaction').click();
  await page.locator('.transaction-line').first().waitFor();
  assert.equal(writes, 2);
  const autoPost = page.waitForResponse(res => res.url().includes('/rest/v1/transactions') && res.request().method() === 'POST');
  await context.setOffline(false);
  await autoPost;
  await button('Sync settings').click();
  await page.getByText(/1 sent/).waitFor();
  assert.equal(await auto.isChecked(), true);
  await button('Close cloud account').click();
  const autoDelete = page.waitForResponse(res => res.url().includes('/rest/v1/transactions') && res.request().method() === 'PATCH');
  await page.locator('.transaction-line').first().click();
  await button('Delete transaction').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await autoDelete;
  await button('Sync settings').click();
  await page.getByText(/1 sent/).waitFor();
  assert.equal(writes, 4);
  await button('Close cloud account').click();
  await context.setOffline(true);
  await button('Sync settings').click();
  await auto.uncheck();
  await button('Close cloud account').click();
  const beforeOnline = transfers;
  await context.setOffline(false);
  await button('Add transaction').click();
  await page.getByPlaceholder('0.00').fill('789');
  await button('Save transaction').click();
  await page.locator('.transaction-line').first().waitFor();
  await button('Sync settings').click();
  await button('Sync now').waitFor();
  assert.equal(await auto.isChecked(), false);
  assert.equal(transfers, beforeOnline);
  await sync(/1 sent/);
  const lastRow = [...cloudRows.values()].at(-1);
  await button('Close cloud account').click();
  await page.locator('.transaction-line').first().click();
  await button('Delete transaction').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('.transaction-line').first().waitFor({state:'detached'});
  lastRow.amount = 890;
  lastRow.version++;
  await button('Sync settings').click();
  await sync(/1 skipped/);
  await button('Keep cloud').click();
  await page.getByText('Conflict resolved.').waitFor();
  await page.locator('.transaction-line').first().waitFor();
  assert.match(await page.locator('.transaction-line').first().innerText(), /890/);
  await sync(/Up to date/);
  assert.equal(writes, 5);
  console.log('Default off, stale resolution, keep local, automatic reconnect and disable passed.');
  const afterSync = transfers;
  await button('Disconnect from this tab').click();
  await button('Sync settings').click();
  await button('Sign in to cloud').waitFor();
  await page.getByLabel('Cloud email').fill(user.email);
  await page.locator('.cloud-panel input[name=password]').fill('Test-only cloud password!72');
  await button('Sign in to cloud').click();
  await page.getByText(user.email, {exact:true}).waitFor();
  await button('Close cloud account').click();
  await button('Account menu').click();
  await button('Log out').click();
  await page.locator('#email').waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem('transactionFlow.cloud')), null);
  assert.equal(transfers, afterSync, 'no automatic sync after reconnect');
  assert.ok(requests.every(req => new URL(req.url()).pathname.startsWith('/auth/v1/') &&
    !req.postData()?.includes('offline@example.org') && !req.postData()?.includes('Test phrase for offline only!72')));
  let profile = 'newuser@example.org';
  await context.route('https://*.supabase.co/rest/v1/rpc/read_device_pairing',route=>route.fulfill({body:'null',contentType:'application/json'}));
  let registered = false;
  let emails = 0;
  let updates = 0;
  const identity = () => ({...user,email:profile,id:registered?'returning':'new-user'});
  await context.route('https://*.supabase.co/rest/v1/rpc/my_password_is_set',route=>route.fulfill({json:registered}));
  await context.route('https://*.supabase.co/auth/v1/**', async route => {
    const req=route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/logout')) return route.fulfill({json:{}});
    if (path.endsWith('/user')) {
      if(req.method()==='PUT') {
        assert.equal(registered,false);
        assert.equal(req.postDataJSON().password,'Test!729');
        assert.equal(req.postDataJSON().data.tf_password_pending,false);
        updates++;
      }
      return route.fulfill({json:identity()});
    }
    const body = req.postDataJSON();
    assert.equal(body.email, profile);
    if (path.endsWith('/otp')) {
      assert.equal(body.data.tf_password_pending,true);
      emails++;
      if (emails === 1) return route.fulfill({status:429,json:{error_code:'over_email_send_rate_limit',message:'rate limit'}});
      return route.fulfill({json:{}});
    }
    assert.ok(path.endsWith('/token'));
    if(body.password!=='Test!729') return route.fulfill({status:400,json:{error_code:'invalid_credentials',message:'wrong'}});
    return route.fulfill({json:{...session,user:identity()}});
  });
  await page.locator('#email').fill(profile);
  assert.equal(await page.locator('#password').count(),0);
  await button('Continue').click();
  await page.getByText(/Email limit reached/).waitFor();
  await button('Continue').click();
  await page.getByText('Check your inbox').waitFor();
  const steps=page.locator('.step-slide');
  await page.waitForFunction(()=>document.querySelector('.step-slide').getAnimations().length||!document.querySelector('[data-leaving]'));
  if(process.env.TF_MOTION_PREVIEW&&await page.locator('[data-leaving]').count()){
    await page.evaluate(()=>document.querySelector('.auth-panel').getAnimations({subtree:true}).forEach(a=>{a.pause();a.currentTime=90}));
    await page.screenshot({path:process.env.TF_MOTION_PREVIEW+'login.png',animations:'allow'});
    await page.evaluate(()=>document.querySelector('.auth-panel').getAnimations({subtree:true}).forEach(a=>a.play()));
  }
  await page.locator('[data-leaving]').waitFor({state:'detached'});
  await page.waitForFunction(()=>!document.querySelector('.step-slide').getAnimations().length);
  assert.ok(await steps.evaluate(el=>Math.abs(el.offsetHeight-el.firstElementChild.offsetHeight)<=1),'the card settles at the height of its step');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'otp');
  const verificationTab = await context.newPage();
  await verificationTab.goto(url + '?callback=1' + fragment + 'signup');
  await verificationTab.locator('#confirm').waitFor({timeout:6000});
  await page.locator('#confirm').waitFor({timeout:6000});
  assert.equal(await page.locator('#email').inputValue(),profile);
  await verificationTab.close();
  await page.bringToFront();
  console.log('Email confirmation opened password setup in both tabs.');
  await page.locator('#password').fill('Test!729');
  await page.locator('#confirm').fill('Test!729');
  await button('Set password').click();
  await button('Sync transactions').waitFor();
  assert.equal(updates,1);
  assert.equal(transfers,afterSync);
  await page.setViewportSize({width:360,height:740});
  assert.ok(await page.locator('header').evaluate(el=>el.scrollWidth<=el.clientWidth));
  const spaces = [];
  const sharedLedger = [];
  const limits = [];
  await context.route('https://*.supabase.co/rest/v1/space_budgets**',route=>route.fulfill({json:limits}));
  const receipts=[];
  let guestRole='member',removed=0;
  const suggested=[{id:'i1',email:'friend@example.org',role:'member',approved:false,inviter:'guest@example.org'}];
  await context.route('https://*.supabase.co/rest/v1/space_payments**',route=>route.fulfill({json:receipts}));
  await context.route('https://*.supabase.co/rest/v1/rpc/space_*', route=>{
    if(route.request().url().endsWith('space_payment')){
      const {pid,action}=route.request().postDataJSON();
      assert.equal(action,'confirmed');
      receipts.find(p=>p.id===pid).status=action;
      return route.fulfill({status:204,body:''});
    }
    if(route.request().url().endsWith('space_budget')){
      const {month_start,amount}=route.request().postDataJSON();
      limits.splice(0,limits.length,...limits.filter(b=>b.period!==month_start),...(amount?[{period:month_start,amount_paise:amount}]:[]));
      return route.fulfill({status:204,body:''});
    }
    const people=[{id:'new-user',email:profile,role:'owner'},{id:'guest',email:'guest@example.org',role:guestRole}];
    if(route.request().url().endsWith('space_manage')){
      const {op,target,level_name}=route.request().postDataJSON();
      if(op==='remove'){
        assert.equal(target,'guest');removed++;
        return route.fulfill({status:204,body:''});
      }
      if(op==='role'||op==='invite'){
        if(op==='role')guestRole=level_name;
        else suggested.push({id:'i2',email:target,role:level_name,approved:true,inviter:profile});
        return route.fulfill({status:204,body:''});
      }
      if(op==='delete'){
        assert.equal(target,'Our home');
        spaces.splice(spaces.findIndex(s=>s.name===target),1);
        return route.fulfill({status:204,body:''});
      }
      assert.equal(op,'approve');
      suggested.find(i=>i.id===target).approved=true;
      return route.fulfill({status:204,body:''});
    }
    if(route.request().url().endsWith('space_pending'))return route.fulfill({json:suggested});
    return route.fulfill({json:route.request().url().endsWith('space_people')?people:[]});
  });
  await context.route('https://*.supabase.co/rest/v1/space_transactions**',route=>{
    if(route.request().method()==='POST'){
      sharedLedger.push({...route.request().postDataJSON(),author_id:'new-user',revision:1});
      return route.fulfill({status:201,body:''});
    }
    return route.fulfill({json:sharedLedger.filter(e=>'eq.'+e.space_id===new URL(route.request().url()).searchParams.get('space_id'))});
  });
  await context.route('https://*.supabase.co/rest/v1/spaces**', async route => {
    if (route.request().method()==='POST') {
      const payload = route.request().postDataJSON();
      assert.deepEqual(Object.keys(payload).sort(), ['id','kind','name']);
      assert.equal(payload.kind,'group');
      spaces.push({...payload,owner_id:'new-user',space_members:[]});
      return route.fulfill({status:201,body:''});
    }
    const sid=new URL(route.request().url()).searchParams.get('id');
    if(route.request().method()==='PATCH')Object.assign(spaces.find(s=>'eq.'+s.id===sid),route.request().postDataJSON());
    return route.fulfill({json:sid?spaces.find(s=>'eq.'+s.id===sid):spaces});
  });
  await button('Spaces, Personal').click();
  const spaceSearch = page.getByLabel('Find a space');
  assert.equal(await page.locator('dialog.space-panel,header .account-switch').count(),0);
  // Phones get a modal that keeps focus inside and closes from the backdrop.
  const spaceModal=page.getByRole('dialog',{name:'Spaces'});
  await spaceModal.waitFor();
  await page.locator('.sp-list .sp-foot button:enabled').waitFor();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await spaceModal.evaluate(el=>el.contains(document.activeElement)));
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Close spaces');
  await page.locator('.space-backdrop').click({position:{x:5,y:5}});
  await spaceModal.waitFor({state:'detached'});
  await button('Spaces, Personal').click();
  await spaceSearch.fill('no space');
  await page.getByText('No matching spaces. Try a different name.').waitFor();
  await spaceSearch.press('Escape');
  await page.locator('.space-panel').waitFor({state:'detached'});
  await button('Spaces, Personal').click();
  await button('Create space').click();
  await button('Group').click();
  await page.getByLabel('Space name').fill('Trip');
  assert.ok(await page.locator('.space-panel').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await button('Create space').click();
  await page.locator('.space-row').filter({hasText:'Trip'}).waitFor();
  assert.equal(spaces.length,1);
  assert.equal(transfers,afterSync);
  // Hold the entries back so the switch and the skeleton can be checked.
  let release;
  const held=new Promise(done=>release=done);
  const hold=async route=>{await held;await route.fallback()};
  await page.route('**/rest/v1/space_transactions?*',hold);
  await page.evaluate(()=>{
    window.spaceMotion=[];
    document.addEventListener('animationstart',e=>window.spaceMotion.push(e.pseudoElement||e.animationName));
  });
  const shot=async name=>{if(process.env.TF_MOTION_PREVIEW)await page.screenshot({path:process.env.TF_MOTION_PREVIEW+name+'.png',animations:'allow'})};
  await page.locator('.space-row').filter({hasText:'Trip'}).click();
  if(process.env.TF_MOTION_PREVIEW){
    const moving=()=>document.getAnimations().filter(a=>a.effect.pseudoElement?.startsWith('::view-transition'));
    await page.waitForFunction(()=>document.getAnimations().some(a=>a.effect.pseudoElement==='::view-transition-group(space-name)'));
    for(const t of [60,170]){
      await page.evaluate(`(${moving})().forEach(a=>{a.pause();a.currentTime=${t}})`);
      await shot('space'+t);
    }
    await page.evaluate(`(${moving})().forEach(a=>a.play())`);
  }
  await page.waitForFunction(()=>window.spaceMotion.some(n=>n.includes('space-name')) && !document.documentElement.dataset.space);
  await page.locator('.sb-skeleton').waitFor();
  await page.locator('.sb-identity .sp-icon').waitFor();
  assert.equal(await page.locator('.sb-identity h2').innerText(),'Trip');
  await shot('skeleton');
  const cardTop=()=>page.locator('.sb-activity').evaluate(el=>Math.round(el.getBoundingClientRect().top));
  const before=await cardTop();
  release();
  await page.locator('.sb-panel').waitFor();
  await shot('arrived');
  assert.equal(await page.locator('.sb-skeleton').count(),0);
  assert.ok(Math.abs(await cardTop()-before)<=2,'content replaces the skeleton without a jump: '+before+' to '+await cardTop());
  await page.unroute('**/rest/v1/space_transactions?*',hold);
  assert.equal(await page.locator('header .space-trigger').innerText(),'Trip');
  await button('Add expense').click();
  await page.getByLabel('Amount',{exact:true}).fill('15.01');
  await page.getByText('Split equally',{exact:true}).waitFor();
  assert.equal(await page.locator('.split select').count(),1);
  const result = page.locator('.split-result');
  await result.getByText('You get back ₹7.51').waitFor();
  await page.locator('#expense-payer').selectOption('guest');
  await result.getByText('You owe ₹7.50').waitFor();
  await page.locator('#expense-payer').selectOption('new-user');
  await page.locator('.split-row').filter({hasText:'guest@example.org'}).locator('input').uncheck();
  await result.getByText('Your share ₹15.01').waitFor();
  await page.locator('.split-count button').click();
  await result.getByText('You get back ₹7.51').waitFor();
  await button('Optional details').click();
  await page.getByLabel(/^Remarks/).fill('Taxi');
  await button(/^Save (expense|transaction)$/).click();
  await page.getByText('Taxi',{exact:false}).first().waitFor();
  assert.deepEqual(sharedLedger[0].portions,{guest:751,'new-user':750});
  assert.deepEqual(sharedLedger[0].paid,{'new-user':1501});
  await button('Settle up').click();
  await button('Back to overview').waitFor();
  assert.ok(await page.locator('.sb-panel').evaluate(panel=>{
    const target=document.querySelector('.sb-actions button:has(.lucide-hand-coins)').getBoundingClientRect();
    const [x,y]=panel.style.transformOrigin.split(' ').map(parseFloat);
    const box=panel.getBoundingClientRect();
    const scale=box.width/panel.offsetWidth;
    return Math.abs(box.left+x*scale-target.left-target.width/2)<2 &&
      Math.abs(box.top+y*scale-target.top-target.height/2)<2;
  }));
  await page.getByText('Owes ₹7.51').waitFor();
  async function openPersonal(){
    await page.locator('.space-trigger').click();
    await page.locator('.space-row').filter({hasText:'Personal'}).click();
    await button('Spaces, Personal').waitFor();
  }
  const spaceTopic='realtime:tf-sync:new-user';
  function notifySpace(){
    const socket=[...listeners].find(([,t])=>t===spaceTopic)?.[0];
    assert.ok(socket);
    socket.send(JSON.stringify([null,null,spaceTopic,'broadcast',{type:'broadcast',event:'spaces',payload:{space:spaces[0].id}}]));
  }
  receipts.push({id:'p1',payer:'guest',recipient:'new-user',amount_paise:300,status:'pending',created_at:new Date().toISOString()});
  notifySpace();
  await button('Confirm receipt').click();
  await page.getByRole('alertdialog',{name:'Payment received?'}).getByRole('button',{name:'Confirm'}).click();
  await page.getByText('Owes ₹4.51').waitFor();
  receipts.push({...receipts[0],id:'p2',amount_paise:451});
  notifySpace();
  await page.getByText('All settled').waitFor();
  assert.equal(await page.getByRole('button',{name:/sync/i}).count(),0);
  assert.equal(await page.getByLabel(/auto sync/i).count(),0);
  console.log('Private space broadcasts, receipt confirmation and automatic settlement update passed.');
  await button('Back to overview').click();
  // Spaces are online only. Losing the connection mid-update explains why instead of failing.
  const offlineCard=page.getByRole('status').filter({hasText:'You’re offline'});
  const taxi=page.locator('summary.sb-line').filter({hasText:'Taxi'});
  await taxi.waitFor();
  let dropRequest;
  const dropped = new Promise(resolve=>{dropRequest=resolve});
  await context.route('https://*.supabase.co/rest/v1/rpc/space_people',async route=>{await dropped;await route.abort()},{times:1});
  const interrupted = page.waitForRequest(/space_people/);
  notifySpace();
  await interrupted;
  await context.setOffline(true);
  dropRequest();
  await offlineCard.waitFor();
  assert.equal(await taxi.count(),0);
  assert.equal(await page.locator('.sb [role=alert]').count(),0);
  assert.equal(await button('Add expense').count(),0);
  await page.reload();
  await offlineCard.waitFor();
  assert.equal(await page.locator('.sb h2').innerText(),'Trip');
  await context.setOffline(false);
  await taxi.waitFor();
  assert.equal(await offlineCard.count(),0);
  // A form that is already open keeps its values and saves after reconnecting.
  await button('Add expense').click();
  await page.getByLabel('Amount',{exact:true}).fill('5');
  await button('Optional details').click();
  await page.getByLabel(/^Remarks/).fill('Tea');
  await context.setOffline(true);
  await button('Save expense').click();
  await page.getByText(/Your details are still here/).waitFor();
  assert.equal(sharedLedger.length,1);
  await context.setOffline(false);
  await taxi.waitFor();
  await button('Save expense').click();
  await page.locator('summary.sb-line').filter({hasText:'Tea'}).waitFor();
  assert.equal(sharedLedger.length,2);
  // Entries queued by the previous offline version upload without any action.
  await page.evaluate(draft=>new Promise((resolve,reject)=>{
    const {id:sid,key}=JSON.parse(sessionStorage.getItem('transactionFlow.space'));
    const scope=JSON.stringify(key.split(':'));
    const open=indexedDB.open('transaction-flow-spaces');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const tx=open.result.transaction('queue','readwrite');
      tx.objectStore('queue').add({scope,sid,draft},[scope,sid,draft.id]);
      tx.oncomplete=()=>{open.result.close();resolve()};
    };
  }),{...sharedLedger[0],id:crypto.randomUUID(),note:'Queued',author_id:undefined,revision:undefined,space_id:undefined});
  await page.reload();
  await page.locator('summary.sb-line').filter({hasText:'Queued'}).waitFor();
  assert.equal(sharedLedger.length,3);
  await context.setOffline(true);
  await offlineCard.waitFor();
  await button('Open Personal').click();
  await button('Spaces, Personal').click();
  await page.getByText(/Connect to the internet to open your shared spaces/).waitFor();
  assert.equal(await page.locator('.space-row').count(),1);
  await context.setOffline(false);
  await page.locator('.space-row').filter({hasText:'Trip'}).click();
  await taxi.waitFor();
  console.log('Online-only spaces, offline message, kept form and queued upload passed.');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await button('Add or view members, 1 waiting for approval').click();
  await page.getByText('2 members').waitFor();
  assert.equal(await page.getByText('Updates automatically').count(),0);
  await page.getByText('Suggested by guest@example.org').waitFor();
  await button('Approve friend@example.org').click();
  await page.getByText('Waiting for your approval').waitFor({state:'detached'});
  await page.getByText('Invited · Member').waitFor();
  // The role is a tag that expands to the other roles.
  await button('Role for guest@example.org, Member').click();
  await button('Change role to Viewer').click();
  await button('Role for guest@example.org, Viewer').waitFor();
  await button('Remove guest@example.org').waitFor();
  // Phones get the invitation form as a sheet resting on the bottom edge.
  await button('Add new').click();
  const sheet=page.getByRole('dialog',{name:'Invite a member'});
  await page.waitForFunction(()=>{const d=document.querySelector('.sheet-dialog');return d&&!d.getAnimations().length&&Math.abs(d.getBoundingClientRect().bottom-innerHeight)<1});
  await page.getByLabel('Account email').fill('cousin@example.org');
  await sheet.getByRole('button',{name:'Viewer'}).click();
  await button('Send invitation').click();
  await sheet.waitFor({state:'detached'});
  await page.getByText('Invitation sent to cousin@example.org.').waitFor();
  await page.getByText('Invited · Viewer').waitFor();
  // Removing someone asks in the app's own dialog first.
  const removal=page.getByRole('alertdialog',{name:'Remove member?'});
  await button('Remove guest@example.org').click();
  await removal.getByText('guest@example.org will lose access').waitFor();
  await removal.getByRole('button',{name:'Cancel'}).click();
  await removal.waitFor({state:'detached'});
  assert.equal(removed,0);
  await button('Remove guest@example.org').click();
  await removal.getByRole('button',{name:'Remove'}).click();
  await removal.waitFor({state:'detached'});
  assert.equal(removed,1);
  await button('Back to overview').click();
  await page.locator('.sb-panel .sb-summary').waitFor();
  await openPersonal();
  spaces.push({id:'home',kind:'family',name:'Home',owner_id:'new-user',space_members:[]});
  await button('Spaces, Personal').click();
  await page.locator('.space-row').filter({hasText:'Home'}).click();
  await button('Add entry').click();
  assert.ok(await page.locator('dialog.new-dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.getByText('Credit',{exact:true}).click();
  await button('Optional details').click();
  await button('Online').click();
  await page.getByLabel(/^Received from/).fill('Employer');
  await page.getByLabel(/^Reference ID/).fill('PAY-7');
  await page.getByLabel('Also add to Personal').check();
  await page.getByLabel('Amount',{exact:true}).fill('1000');
  await button(/^Save (expense|transaction)$/).click();
  await button('Add entry').click();
  await page.getByLabel('Amount',{exact:true}).fill('250.25');
  const category=page.getByRole('combobox',{name:/^Category/});
  await category.fill('foo');
  await page.getByRole('option',{name:'Food'}).click();
  assert.equal(await category.inputValue(),'Food');
  await button(/^Save (expense|transaction)$/).click();
  const income=sharedLedger.find(e=>e.kind==='income');
  assert.deepEqual([income.payment_mode,income.counterparty,income.reference_id],['online','Employer','PAY-7']);
  assert.match(income.occurred_time,/^\d\d:\d\d$/);
  await page.locator('.sb-summary').getByText('₹749.75').waitFor();
  // Turned digits must spell the same amount that screen readers get.
  await page.waitForFunction(()=>[...document.querySelectorAll('.sb-summary .rolling')].every(amount=>{
    const shown=[...amount.childNodes].map(node=>{
      if(node.nodeType===3)return node.data;
      const box=node.getBoundingClientRect(),strip=node.firstChild.getBoundingClientRect();
      return String((box.top-strip.top)/box.height).slice(0,4).replace(/^(\d)(\.0.*)?$/,'$1');
    }).join('');
    return shown===amount.previousSibling.textContent;
  }));
  // Other takes a typed name, which is offered as an option from then on.
  await button('Add entry').click();
  await page.getByLabel('Amount',{exact:true}).fill('1');
  await category.click();
  await page.getByRole('option',{name:/^Other/}).click();
  await page.getByLabel('Other category').fill('Gym');
  await button(/^Save (expense|transaction)$/).click();
  await page.locator('.sb-summary').getByText('₹748.75').waitFor();
  assert.equal(sharedLedger.at(-1).category,'Gym');
  await button('Add entry').click();
  await category.fill('gy');
  await page.getByRole('option',{name:'Gym'}).click();
  assert.equal(await category.inputValue(),'Gym');
  assert.equal(await page.getByLabel('Other category').count(),0);
  await button('Close dialog').click();
  sharedLedger.pop();
  await page.reload();
  await page.locator('.sb-summary').getByText('₹749.75').waitFor();
  const personalCopies=ids=>page.evaluate(ids=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('TransactionDB');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const names=['transactions','accountTransactions'];
      const tx=open.result.transaction(names);
      const reads=names.map(name=>tx.objectStore(name).getAll());
      tx.oncomplete=()=>{open.result.close();resolve(reads.flatMap(r=>r.result).filter(r=>ids.includes(r.uuid)))};
    };
  }),ids);
  const food=sharedLedger.find(e=>e.category==='Food');
  const copied=await personalCopies([income.id,food.id]);
  assert.equal(copied.length,1);
  assert.deepEqual([copied[0].amount,copied[0].type,copied[0].paymentMode,copied[0].counterparty,copied[0].refId,copied[0].time],
    [1000,'credit','online','Employer','PAY-7',income.occurred_time]);
  await page.locator('summary.sb-line').filter({hasText:'Employer'}).click();
  await page.getByText('In Personal',{exact:true}).waitFor();
  await page.locator('summary.sb-line').filter({hasText:'Food'}).click();
  await button('Add to Personal').click();
  await page.getByText('In Personal',{exact:true}).nth(1).waitFor();
  assert.equal(await button('Add to Personal').count(),0);
  assert.equal((await personalCopies([food.id]))[0].amount,250.25);
  assert.equal((await personalCopies([food.id]))[0].category,'Food');
  console.log('Personal copy from the dialog and from the list passed.');
  assert.equal(await page.locator('.sb').getByText('Taxi').count(),0);
  assert.equal(await page.locator('.sb-bar').getAttribute('aria-valuenow'),'25025');
  await page.reload();
  await page.locator('.sb-summary').getByText('₹749.75').waitFor();
  assert.equal(await page.locator('header .space-trigger').innerText(),'Home');
  console.log('Refresh kept the open space.');
  // The account menu holds the login details, theme and logout.
  await button('Account menu').click();
  await page.locator('.profile-panel').getByText(profile).waitFor();
  const wasDark=await page.evaluate(()=>document.documentElement.classList.contains('dark'));
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await page.waitForFunction(was=>document.documentElement.classList.contains('dark')!==was,wasDark);
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await page.keyboard.press('Escape');
  await page.locator('.profile-panel').waitFor({state:'detached'});
  await button('Reports').click();
  await page.getByLabel('Budget (₹)').fill('500');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByText(/₹249.75 remaining/).waitFor();
  // Once a budget exists, its input gives way to update and delete buttons.
  await page.getByLabel('Budget (₹)').waitFor({state:'detached'});
  await button('Update budget').click();
  assert.equal(await page.getByLabel('Budget (₹)').inputValue(),'500');
  await page.getByLabel('Budget (₹)').fill('600');
  await page.getByRole('button',{name:'Update',exact:true}).click();
  await page.getByText(/₹349.75 remaining/).waitFor();
  await button('Delete budget').click();
  await page.getByRole('alertdialog',{name:'Delete budget?'}).getByRole('button',{name:'Delete'}).click();
  await page.getByLabel('Budget (₹)').waitFor();
  assert.equal(await button('Update budget').count(),0);
  const report=page.waitForEvent('download');
  await button('Export CSV').click();
  assert.match((await report).suggestedFilename(),/^report-.*csv$/);
  await button('Edit space').click();
  await page.getByLabel('Space name').fill('Our home');
  await page.getByRole('button',{name:'Save',exact:true}).last().click();
  await page.locator('.sb-identity').getByText('Our home').waitFor();
  await page.locator('.space-dialog').waitFor({state:'detached'});
  await button('Delete space').click();
  const remove=page.locator('.space-dialog').getByRole('button',{name:'Delete space'});
  assert.ok(await remove.isDisabled());
  await page.getByLabel(/^Type/).fill('Our home');
  await remove.click();
  await button('Spaces, Personal').waitFor();
  console.log('Mobile space switching, group splitting and family dashboard passed.');
  assert.equal(transfers,afterSync);
  await page.locator('.space-panel').waitFor({state:'detached'});
  const uploaded=[];
  await context.route('https://*.supabase.co/rest/v1/transactions**',async route=>{
    if (route.request().method()==='POST') {
      const row=route.request().postDataJSON();
      uploaded.push(row.uuid);
      return route.fulfill({status:201,json:{...row,user_id:'new-user',version:1,deleted_at:null}});
    }
    if (new URL(route.request().url()).searchParams.get('select')!=='*') return route.fulfill({json:[]});
    transfers++;
    assert.equal(new URL(route.request().url()).searchParams.get('user_id'),'eq.new-user');
    await route.fulfill({json:[]});
  });
  await button('Sync transactions').click();
  await page.getByText(/Up to date/).waitFor();
  assert.equal(transfers,afterSync+1);
  // Personal copies sync like any other personal transaction.
  assert.deepEqual(uploaded.sort(),[income.id,food.id].sort());
  await button('Account menu').click();
  await button('Log out').click();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('transactionFlow.space')),null);
  registered=true;
  profile='another@example.org';
  await page.locator('#email').fill(profile);
  await button('Continue').click();
  await page.getByText('Check your inbox').waitFor();
  await page.goto(url + '?callback=2' + fragment + 'magiclink');
  await page.locator('#password').fill('wrong');
  assert.equal(await page.locator('#confirm').count(),0);
  await button('Sign in').click();
  await page.getByText(/Incorrect email or password/).waitFor();
  await page.locator('#password').fill('Test!729');
  await button('Sign in').click();
  await button('Sync transactions').waitFor();
  assert.equal(updates,1);
  assert.equal(transfers,afterSync+1);
  console.log('Existing global login, wrong password rejection and no overwrite passed.');
  console.log('Unified signup, email limit, verification, manual-only sync and mobile layout passed.');
  console.log('Optional cloud login, session restore, disconnect and local logout passed with mock Auth.');
} finally {
  await context?.close();
  server.httpServer.close();
}

