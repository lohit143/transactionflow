import type { Session } from '@supabase/supabase-js'

// Public browser configuration. RLS controls access to the project.
const url = 'https://tyskavvewmztmepetnnm.supabase.co'
const key = 'sb_publishable_qWlPNpSvcg78B7r8-gh6uA_rv1AT_fi'

export async function supabaseClient(signal?: AbortSignal) {
  const { createClient } = await import('@supabase/supabase-js')
  // No shared SDK storage, URL auto-login, or background refresh for local users.
  return createClient(url, key, {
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

// Consume email redirects separately. A link must never bind its user to an open local account.
function consumeRedirect() {
  const params = new URLSearchParams(location.hash.slice(1))
  if (!params.has('access_token') && !params.has('error_description')) return
  history.replaceState(null, '', location.pathname + location.search)
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  if (params.get('type') === 'recovery' && access_token && refresh_token) {
    return { access_token, refresh_token }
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
