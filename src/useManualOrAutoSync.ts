import { useCallback, useEffect, useRef, useState } from 'react'
import { credentials } from './cloud'
import { useIncomingChanges } from './useIncomingChanges'
import { syncNow, type Conflict, type Decision } from './sync'
import type { Account } from './storage'

export function useManualOrAutoSync(account: Account, refresh: () => Promise<void>) {
  const [uid, setUid] = useState(() => credentials(account.id)?.uid)
  const preference = uid ? 'transactionFlow.auto.' + account.id + '.' + uid : ''
  const [enabled, setEnabled] = useState(() => !!preference && localStorage.getItem(preference) === 'on')
  const [running, setRunning] = useState(false)
  const incomingStamp = useIncomingChanges(account, uid, running)
  const incoming = Boolean(incomingStamp)
  const scheduleAuto = useRef<(() => void) | null>(null)
  const [message, setMessage] = useState('')
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const current = useRef<AbortController | null>(null)
  const queued = useRef(false)

  const stop = useCallback(() => {
    queued.current = false
    current.current?.abort()
  }, [])

  const changeSession = useCallback(() => {
    const next = credentials(account.id)?.uid
    if (next === uid) return
    stop()
    setUid(next)
    setEnabled(!!next && localStorage.getItem('transactionFlow.auto.' + account.id + '.' + next) === 'on')
    setMessage('')
    setConflicts([])
  }, [account.id, uid, stop])

  function toggle(value: boolean) {
    if (!preference) return
    if (value) localStorage.setItem(preference, 'on')
    else {
      localStorage.removeItem(preference)
      stop()
    }
    setEnabled(value)
    setMessage('')
  }

  const run = useCallback(async (decision?: Decision, automatic = false) => {
    if (!navigator.onLine || !uid || credentials(account.id)?.uid !== uid) return
    if (automatic && localStorage.getItem(preference) !== 'on') return
    if (current.current) {
      if (automatic) queued.current = true
      return
    }
    const controller = new AbortController()
    current.current = controller
    setRunning(true)
    setMessage('')
    try {
      const result = await syncNow(account, controller.signal, decision)
      if (controller.signal.aborted) return
      setMessage(result.message)
      setConflicts(prev => decision
        ? prev.filter(item => item.uuid !== decision.conflict.uuid)
        : result.conflicts)
    } catch {
      if (!controller.signal.aborted) setMessage('Sync interrupted. Check your connection and cloud sign-in, then retry.')
    } finally {
      await refresh()
      current.current = null
      setRunning(false)
      if (queued.current && !controller.signal.aborted) {
        queued.current = false
        window.dispatchEvent(new Event('ledger-change'))
      }
    }
  }, [account, preference, refresh, uid])

  useEffect(() => {
    function updated(event: StorageEvent) {
      if (event.key !== preference && event.key !== null) return
      const on = !!preference && localStorage.getItem(preference) === 'on'
      if (!on) stop()
      setEnabled(on)
    }
    window.addEventListener('storage', updated)
    return () => {
      window.removeEventListener('storage', updated)
      stop()
    }
  }, [preference, stop])

  useEffect(() => {
    if (!enabled || !preference) return
    let timer = 0
    function schedule() {
      window.clearTimeout(timer)
      if (navigator.onLine && !document.hidden) {
        timer = window.setTimeout(() => void run(undefined, true), 1100)
      }
    }
    scheduleAuto.current = schedule
    schedule()
    const interval = window.setInterval(schedule, 300_000)
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('online', schedule)
    window.addEventListener('ledger-change', schedule)
    return () => {
      scheduleAuto.current = null
      window.clearTimeout(timer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('online', schedule)
      window.removeEventListener('ledger-change', schedule)
    }
  }, [enabled, preference, run])

  // Rejoining after a failed sync can report the same pending revision again.
  useEffect(() => {
    if (incomingStamp) scheduleAuto.current?.()
  }, [incomingStamp])

  return { enabled, toggle, running, incoming, message, conflicts, run, changeSession, stop }
}
