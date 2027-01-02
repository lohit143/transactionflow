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
  const [marked, setMarked] = useState<{ uid: string; stamp: string }>()
  useEffect(() => {
    if (!uid || running) return
    let stamp: string | undefined
    let checking = false
    let queued = false
    let debounce = 0
    let socket: Awaited<ReturnType<typeof supabaseClient>> | undefined
    let token: string | undefined
    const controller = new AbortController()

    function changed() {
      window.clearTimeout(debounce)
      debounce = window.setTimeout(() => {
        stamp = undefined
        void check()
      }, 150)
    }

    async function subscribe() {
      const saved = credentials(owner.id)
      if (!saved || saved.uid !== uid || token === saved.access_token) return
      const client = await supabaseClient(controller.signal, saved.access_token)
      if (controller.signal.aborted) return
      void socket?.removeAllChannels()
      socket = client
      token = saved.access_token
      client.channel('tf-sync:' + uid, { config: { private: true } })
        .on('broadcast', { event: 'spaces' }, ({payload}) => {
          if (!controller.signal.aborted && payload?.space)
            window.dispatchEvent(new CustomEvent('tf-space-change',{detail:{uid,sid:payload.space}}))
        })
        .on('broadcast', { event: 'changed' }, changed)
        .subscribe(status => {
          // Close the gap between the first read and a successful join/rejoin.
          if (status === 'SUBSCRIBED' && !controller.signal.aborted) changed()
        })
    }

    async function check() {
      if (!uid || controller.signal.aborted || document.hidden || !navigator.onLine) return
      if (checking) { queued = true; return }
      checking = true
      try {
        const result = await probe(owner, uid, stamp, controller.signal)
        if (result && !controller.signal.aborted && credentials(owner.id)?.uid === uid) {
          stamp = result.stamp
          setMarked(result.pending ? { uid, stamp: result.stamp } : undefined)
        }
        if (!controller.signal.aborted) await subscribe()
      } catch {
        // A failed check must not hide a previously detected change.
      } finally {
        checking = false
        if (queued) {
          queued = false
          stamp = undefined
          void check()
        }
      }
    }
    void check()
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('focus', check)
    return () => {
      controller.abort()
      window.clearTimeout(debounce)
      void socket?.removeAllChannels()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      window.removeEventListener('focus', check)
    }
  }, [owner, uid, running])
  return marked?.uid === uid ? marked?.stamp : undefined
}
