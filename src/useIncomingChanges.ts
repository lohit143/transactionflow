import { useEffect, useState } from 'react'
import { credentials, remember, supabaseClient } from './cloud'
import { forAccount, type Account } from './storage'

// Poll the indexed timestamp. Compare revisions only on first load, after a
// sync or when the cloud changes. Never bind accounts or change the ledger.
async function probe(owner: Account, uid: string, previous: string | undefined, signal: AbortSignal) {
  const saved = credentials(owner.id)
  if (!saved || saved.uid !== uid) return
  let client = await supabaseClient(signal, saved.access_token)
  const latest = () => client.from('transactions').select('updated_at')
    .eq('user_id', uid).order('updated_at', { ascending: false }).limit(1)
  let head = await latest()
  if (head.status === 401) {
    client = await supabaseClient(signal)
    const { data } = await client.auth.setSession(saved)
    if (signal.aborted || data.session?.user.id !== uid ||
        credentials(owner.id)?.refresh_token !== saved.refresh_token) return
    remember(owner.id, data.session)
    head = await latest()
  }
  if (!head.data || head.error) return
  const stamp: string = head.data[0]?.updated_at ?? ''
  if (stamp === previous) return
  if (!stamp) return { stamp, pending: false }
  const db = forAccount(owner)
  const identity = await db.identity()
  if (identity && identity !== uid) return
  const local = new Map((await db.syncRows()).map(row => [row.uuid, row.localMeta]))
  let offset = 0
  while (!signal.aborted) {
    const { data, error } = await client.from('transactions').select('uuid,version,deleted_at')
      .eq('user_id', uid).order('updated_at', { ascending: false }).order('uuid', { ascending: false })
      .range(offset, offset + 499)
    if (error || !data) return
    if (!data.length) return { stamp, pending: false }
    for (const row of data) {
      const meta = local.get(row.uuid)
      if (row.deleted_at ? meta && !meta.deleted : !meta || row.version !== meta.cloudVersion) {
        return { stamp, pending: true }
      }
    }
    offset += data.length
  }
}

export function useIncomingChanges(owner: Account, uid: string | undefined, running: boolean) {
  const [marked, setMarked] = useState<string>()
  useEffect(() => {
    if (!uid || running) return
    let stamp: string | undefined
    let checking = false
    const controller = new AbortController()
    async function check() {
      if (!uid || checking || document.hidden || !navigator.onLine) return
      checking = true
      try {
        const result = await probe(owner, uid, stamp, controller.signal)
        if (result && !controller.signal.aborted && credentials(owner.id)?.uid === uid) {
          stamp = result.stamp
          setMarked(result.pending ? uid : undefined)
        }
      } catch {
        // A failed check must not hide a previously detected change.
      } finally { checking = false }
    }
    void check()
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('focus', check)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      window.removeEventListener('focus', check)
    }
  }, [owner, uid, running])
  return !!uid && marked === uid
}
