import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

// Opt-in, disposable account only. Both sign-ins are interactive; no credentials saved.
const address = process.env.TF_TEST_EMAIL
assert.match(address ?? '', /^tf-qa-[a-z0-9-]+@example\.com$/)
const server = await preview({ preview: {host: '127.0.0.1', port: 4184, strictPort: true} })
const browser = await chromium.launch({channel:'chrome', headless:false})
const devices = []
try {
  for (const name of ['a','b']) {
    const context = await browser.newContext()
    context.setDefaultTimeout(25000)
    const page = await context.newPage()
    const button = name => page.getByRole('button',{name,exact:true})
    const rows = page.locator('.transaction-line')
    const cloud = async () => { await button('Sync settings').click(); await button('Sync now').waitFor() }
    const close = () => button('Close cloud account').click()
    const sync = async () => {
      await button('Sync now').click()
      await page.getByText(/Up to date|interrupted|skipped|mismatch/).waitFor()
      assert.match(await page.locator('.cloud-panel [role=status]').innerText(), /Up to date/)
    }
    const calls = []
    page.on('response', res => {
      if (res.url().includes('/rest/v1/transactions') && (res.request().method() !== 'GET' || new URL(res.url()).searchParams.get('select') === '*')) {
        calls.push(res.request().method())
        console.log(name, res.request().method(), res.status())
      }
    })
    const add = async amount => {
      await button('Add transaction').click()
      await page.getByPlaceholder('0.00').fill(amount)
      await button('Save transaction').click()
      await page.locator('.transaction-line').filter({hasText:amount}).first().waitFor()
    }
    await page.goto(server.resolvedUrls.local[0])
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await context.setOffline(true)
    assert.ok((await page.reload()).fromServiceWorker())
    await page.locator('#email').fill(address)
    await button('Continue').click()
    await page.locator('#password').focus()
    console.log('Set the existing disposable test password offline on device',name)
    await button('Sync settings').waitFor({timeout:900000})
    await button('Sync settings').waitFor()
    if (name === 'a') await add('17.25')
    await page.reload()
    await button('Sync settings').waitFor()
    assert.equal(await rows.count(), name === 'a' ? 1 : 0)
    await context.setOffline(false)
    await button('Account menu').click()
    await button('Log out').click()
    await page.locator('#email').fill(address)
    await button('Continue').click()
    await page.locator('#password').focus()
    console.log('Waiting for disposable test sign-in',name)
    await button('Sync transactions').waitFor({timeout:900000})
    await cloud()
    assert.equal(await page.getByRole('switch').isChecked(),false)
    assert.equal(calls.length,0)
    devices.push({context,page,rows,button,cloud,close,sync,add,calls})
  }
  const [a,b] = devices
  await a.page.bringToFront()
  await a.sync()
  await a.sync()
  assert.equal(a.calls.filter(m=>m==='POST').length,1)
  await a.close()
  await b.page.bringToFront()
  await b.sync()
  await b.close()
  await b.rows.filter({hasText:'17.25'}).waitFor()
  assert.equal(await b.rows.count(),1)
  console.log('Live manual sync A to B and retry passed')
  await b.cloud()
  await b.page.getByRole('switch').check()
  await b.page.getByText(/Up to date/).waitFor()
  await b.close()
  await b.context.setOffline(true)
  await b.add('23.75')
  assert.equal(b.calls.includes('POST'),false)
  const sent=b.page.waitForResponse(r=>r.url().includes('/rest/v1/transactions')&&r.request().method()==='POST'&&r.ok())
  await b.context.setOffline(false)
  await sent
  await b.cloud()
  await b.page.getByText(/1 sent/).waitFor()
  await b.page.getByRole('switch').uncheck()
  await b.close()
  await a.page.bringToFront()
  await a.cloud()
  await a.sync()
  await a.close()
  await a.rows.filter({hasText:'23.75'}).waitFor()
  assert.equal(await a.rows.count(),2)
  console.log('Live auto reconnect B to A passed')
  for (const amount of ['17.25','23.75']) {
    const row=a.rows.filter({hasText:amount})
    await row.click()
    await a.button('Delete transaction').click()
    await a.button('Delete').click()
    await row.waitFor({state:'detached'})
  }
  await a.cloud()
  await a.sync()
  await b.page.bringToFront()
  await b.cloud()
  await b.sync()
  await b.rows.first().waitFor({state:'detached'})
  assert.equal(await b.rows.count(),0)
  console.log('Live deletion and convergence passed')
  for(const device of devices) await device.button('Disconnect from this tab').click()
} finally {
  await browser.close()
  server.httpServer.close()
}
