import type { Session } from '@supabase/supabase-js'
import { forAccount, type Account } from './storage'

export function cloudError(reason: unknown) {
  const error = reason as { code?: string; status?: number }
  if (error?.code === 'over_email_send_rate_limit') return 'Email limit reached. Try again later. Your entries are safe on this device.'
  if (error?.status === 429) return 'Too many requests. Wait before trying again.'
  if (error?.code === 'email_not_confirmed') return 'Confirm your email, then sign in again to enable sync.'
  if (error?.code === 'invalid_credentials') return 'Incorrect email or password. Please try again.'
  return 'Cloud unavailable. Your entries stay on this device. Try Sync later.'
}

// Only profiles created with the unified setup may reuse a local login for Auth.
// A missing or incorrect cloud password must never overwrite an existing account.
export async function connectProfile(owner: Account, password: string) {
  const db = forAccount(owner)
  const setup = await db.setup()
  if (!setup || !navigator.onLine) return ''
  try {
    const client = await supabaseClient(AbortSignal.timeout(8000))
    const email = owner.email
    const login = await client.auth.signInWithPassword({ email, password })
    const result = setup === 'new' && login.error?.code === 'invalid_credentials'
      ? await client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + '/' } })
      : login
    if (result.error) throw result.error
    const session = result.data.session
    if (!session) {
      await db.saveSetup('verify')
      return 'Check your email for a confirmation link, then sign in again. Already registered? Use your existing password in Sync.'
    }
    if (session.user.email?.toLowerCase() !== email.toLowerCase()) return 'Cloud email mismatch. Sync is paused.'
    const identity = await db.identity()
    if (identity && identity !== session.user.id) return 'Account identity changed. Sync is paused.'
    await db.saveIdentity(session.user.id)
    await db.saveSetup('connected')
    remember(owner.id, session)
    return ''
  } catch (reason) {
    return cloudError(reason)
  }
}

// Public browser configuration. RLS controls access to the project.
const url = 'https://tyskavvewmztmepetnnm.supabase.co'
const key = 'sb_publishable_qWlPNpSvcg78B7r8-gh6uA_rv1AT_fi'

export async function supabaseClient(signal?: AbortSignal, readToken?: string) {
  const { createClient } = await import('@supabase/supabase-js')
  // No shared SDK storage, URL auto-login, or background refresh for local users.
  return createClient(url, key, {
    ...(readToken ? { accessToken: async () => readToken } : {}),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000) }) },
  })
}

export async function cloudClient() {
  return (await supabaseClient()).auth
}

const storageKey = 'transactionFlow.cloud'
export function remember(id: string, session: Session) {
  sessionStorage.setItem(storageKey, JSON.stringify({
    id, uid: session.user.id, access_token: session.access_token, refresh_token: session.refresh_token,
  }))
}

export function credentials(id: string) {
  const value = sessionStorage.getItem(storageKey)
  if (!value) return
  let saved
  try {
    saved = JSON.parse(value)
  } catch {
    clearCloud()
    return
  }
  if (typeof saved?.access_token !== 'string' || typeof saved?.refresh_token !== 'string') return
  if (saved.id === id) return { uid: String(saved.uid ?? ''), access_token: saved.access_token, refresh_token: saved.refresh_token }
}

export function clearCloud() {
  sessionStorage.removeItem(storageKey)
}

// A link can start a password step, never unlock the ledger directly.
const pendingKey = 'transactionFlow.emailCheck'
export async function requestEmailCheck(email: string) {
  const auth = await cloudClient()
  const { error } = await auth.signInWithOtp({
    email, options: { shouldCreateUser: true, data: { tf_password_pending: true }, emailRedirectTo: location.origin + '/' },
  })
  if (error) throw error
  const channel = pendingKey + '.' + crypto.randomUUID()
  localStorage.setItem(pendingKey + '.channel', channel)
  localStorage.setItem(pendingKey, email)
  return channel
}

type EmailLink = { access_token: string; refresh_token: string }

async function verifyLink(link: EmailLink, expected: string | null) {
  const client = await supabaseClient()
  const { error } = await client.auth.setSession(link)
  if (error) throw error
  const { data: { user } } = await client.auth.getUser()
  const email = user?.email?.toLowerCase()
  if (!email || email !== expected) throw new Error('Wrong browser or email')
  const result = await client.rpc('my_password_is_set')
  if (result.error || typeof result.data !== 'boolean') throw new Error('Password check unavailable')
  return { email, auth: client.auth, hasPassword: result.data }
}

export async function checkVerifiedEmail(link: EmailLink) {
  const key = pendingKey + '.channel'
  const channel = localStorage.getItem(key)
  const result = await verifyLink(link, localStorage.getItem(pendingKey))
  if (channel !== localStorage.getItem(key)) throw new Error('Request replaced')
  localStorage.removeItem(pendingKey)
  localStorage.removeItem(key)
  if (channel && typeof BroadcastChannel !== 'undefined') {
    const sender = new BroadcastChannel(channel)
    sender.postMessage({ access_token: link.access_token, refresh_token: link.refresh_token })
    sender.close()
  }
  return result
}

// Only the requesting tab listens. Recheck the identity and password state
// with Supabase before changing screens. Never persist the link in storage.
export function listenForEmail(channel: string, email: string,
  ready: (result: Awaited<ReturnType<typeof verifyLink>>) => void, failed: () => void) {
  if (typeof BroadcastChannel === 'undefined') return
  const receiver = new BroadcastChannel(channel)
  let active = true
  receiver.onmessage = async ({ data }) => {
    receiver.close()
    try {
      const result = await verifyLink(data, email)
      if (active) ready(result)
    } catch {
      if (active) failed()
    }
  }
  return () => { active = false; receiver.close() }
}

function consumeRedirect() {
  const params = new URLSearchParams(location.hash.slice(1))
  if (!params.has('access_token') && !params.has('error_description')) return
  history.replaceState(null, '', location.pathname + location.search)
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  if (params.get('type') === 'recovery' && access_token && refresh_token) {
    return { access_token, refresh_token }
  }
  if (['signup','magiclink'].includes(params.get('type') || '') && access_token && refresh_token && localStorage.getItem(pendingKey)) {
    return { kind: 'email' as const, access_token, refresh_token }
  }
  return params.get('type') === 'signup' && access_token ? 'verified' : 'expired'
}
export const redirect = consumeRedirect()

export function disconnect(id: string) {
  const saved = credentials(id)
  clearCloud()
  if (!saved || !navigator.onLine) return
  // Remove the tab's credentials immediately, even when revocation is unavailable.
  void fetch(url + '/auth/v1/logout?scope=local', {
    method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + saved.access_token },
    keepalive: true, signal: AbortSignal.timeout(8000),
  }).catch(() => undefined)
}
