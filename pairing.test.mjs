import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({preview:{host:'127.0.0.1',port:4188,open:false}})
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({channel:'chrome'})
try {
  const email = 'mobile@example.org'
  const attempts = []
  const exp = Math.floor(Date.now()/1000)+3600
  const user = {id:'pair-test', email}
  const session = {user, access_token:'e30.'+Buffer.from(JSON.stringify({exp})).toString('base64url')+'.YWJj',
    refresh_token:'test-only', expires_in:3600, expires_at:exp, token_type:'bearer'}
  let redirect, sent=0, updates=0, envelope
  async function device() {
    const ctx = await browser.newContext({viewport:{width:375,height:760}})
    ctx.setDefaultTimeout(9000)
    await ctx.route('https://*.supabase.co/**',async route=>{
      const req = route.request()
      const endpoint = new URL(req.url())
      const path = endpoint.pathname.split('/').pop()
      const data = req.postDataJSON()
      const ok = json=>route.fulfill({body:JSON.stringify(json),contentType:'application/json'})
      if(path==='otp'){
        redirect = endpoint.searchParams.get('redirect_to')
        sent++
        return ok({})
      }
      if(path==='verify'){
        attempts.push(data.token)
        assert.equal(data.type,'email')
        return data.token==='12345678'?ok(session):route.fulfill({status:403,json:{error_code:'otp_expired'}})
      }
      if(path==='user'){
        if(req.method()==='PUT'){
          assert.equal(req.headers().authorization,'Bearer '+session.access_token)
          assert.equal(data.data.tf_password_pending,false)
          updates++
        }
        return ok(user)
      }
      if(path==='token') return ok(session)
      if(path==='transactions') return ok([])
      if(path==='my_password_is_set') return ok(false)
      if(path==='approve_device'){
        assert.equal(req.headers().authorization,'Bearer '+session.access_token)
        assert.ok(!data.sealed.includes(session.access_token))
        assert.ok(!data.sealed.includes(session.refresh_token))
        envelope=data
        return ok(null)
      }
      if(path==='read_device_pairing') return ok(envelope?.mailbox_id===data.mailbox_id?envelope.sealed:null)
      return route.abort()
    })
    await ctx.routeWebSocket(/supabase\.co/,s=>s.close())
    const page=await ctx.newPage()
    page.on('pageerror',e=>console.log(e.message))
    return page
  }
  const phone=await device(), desktop=await device()
  const start=async page=>{
    await page.goto(url)
    await page.locator('#email').fill(email)
    await page.getByRole('button',{name:'Continue',exact:true}).click()
    await page.locator('#otp').waitFor()
  }
  await start(phone)
  const number=await phone.locator('.pair-hint strong').innerText()
  await phone.reload()
  assert.equal(await phone.locator('.pair-hint strong').innerText(),number)
  await desktop.goto(redirect+'#access_token='+session.access_token+'&refresh_token=test-only&type=signup')
  assert.equal(await desktop.locator('.pair-hint strong').innerText(),number)
  assert.equal(await phone.locator('#confirm').count(),0)
  await desktop.getByText('Numbers match, approve').click()
  await desktop.getByText('Device approved').waitFor()
  await phone.locator('#confirm').waitFor()
  assert.equal(sent,1)
  await phone.locator('#password').fill('Test!729')
  await phone.locator('#confirm').fill('Test!729')
  await phone.getByRole('button',{name:'Set password'}).click()
  await phone.getByRole('button',{name:'Sync transactions'}).waitFor()
  assert.equal(updates,1)
  console.log('Cross-device confirmation, pending refresh and password setup passed')
  const other=await device()
  await start(other)
  const boxes = other.locator('input[name=otp]')
  assert.equal(await boxes.count(),8)
  await other.setViewportSize({width:320,height:720})
  assert.ok(await other.locator('.email-code').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await other.locator('#otp').pressSequentially('01')
  await other.keyboard.press('Backspace')
  assert.equal(await boxes.nth(1).inputValue(),'')
  await other.keyboard.type('000000')
  assert.equal(attempts.length,0)
  await other.keyboard.type('0')
  await other.getByText(/Code invalid/).waitFor()
  assert.deepEqual(attempts,['00000000'])
  await boxes.nth(2).evaluate(el=>{
    const clipboardData=new DataTransfer()
    clipboardData.setData('text','1234 5678')
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}))
  })
  await other.locator('#confirm').waitFor()
  assert.deepEqual(attempts,['00000000','12345678'])
  assert.equal(sent,2)
  console.log('OTP rejection and success without resend passed')
  const waiting = await device()
  const linkBrowser = await device()
  await start(waiting)
  const previous = envelope
  await linkBrowser.goto(redirect+'#access_token='+session.access_token+'&refresh_token=test-only&type=magiclink')
  await linkBrowser.getByText('Continue on this device only').click()
  await linkBrowser.locator('#confirm').waitFor()
  assert.equal(envelope,previous)
  assert.equal(await waiting.locator('#otp').count(),1)
  await waiting.getByText('Use a different email').click()
  await waiting.reload()
  await waiting.getByRole('button',{name:'Continue',exact:true}).waitFor()
  assert.equal(sent,3)
  const autofill=await device()
  await start(autofill)
  await autofill.locator('#otp').fill('12345678')
  await autofill.locator('#confirm').waitFor()
  assert.equal(attempts.length,3)
  console.log('Declining pairing leaves the requesting device unverified. Cancellation survives reload.')
} finally {
  await browser.close()
  server.httpServer.close()
}
