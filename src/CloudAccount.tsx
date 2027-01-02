import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useManualOrAutoSync } from './useManualOrAutoSync'
import { Cloud, Eye, EyeOff, X, Monitor, RefreshCw, ChevronDown, Unplug } from 'lucide-react'
import { cloudClient, credentials, disconnect, remember, redirect, clearCloud, cloudError } from './cloud'
import { emailError, passwordError } from './auth'
import PasswordStrength from './PasswordStrength'
import type { Account, Transaction } from './storage'

type Mode = 'login' | 'signup' | 'forgot' | 'reset'
const labels = {
  login: 'Sign in to cloud', signup: 'Create cloud account',
  forgot: 'Send reset link', reset: 'Save password',
}

export function CloudReturn() {
  const recovery = typeof redirect === 'object'
  return <main className="flow min-h-screen">
    {recovery ? <Panel onClose={() => location.reload()}/> :
      <section className="cloud-body max-w-md mx-auto">
        <h1 className="text-lg font-semibold">Transaction Flow</h1>
        <p>{redirect === 'expired' ? 'This link is invalid or expired. Request a new link.' :
          'Email confirmed. Return to the app and sign in to enable sync.'}</p>
        <a href="/" className="underline">Return to app</a>
      </section>}
  </main>
}

export function CloudAccount({ account, onSync, unified, onConnected, signIn }: { signIn: () => void; onConnected: () => void; unified: boolean; account: Account; onSync: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const sync = useManualOrAutoSync(account, onSync)
  const saved = credentials(account.id)
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener('tf-open-sync', show)
    return () => window.removeEventListener('tf-open-sync', show)
  }, [])
  return <>
    <div className="sync-tools">
      {saved && <button className="relative" aria-label="Sync transactions" aria-describedby="incoming-status"
        title={sync.incoming ? 'Cloud changes available. Sync now' : 'Sync now'} disabled={sync.running}
        onClick={() => navigator.onLine ? void sync.run() : setOpen(true)}>
        <RefreshCw className={sync.running ? 'motion-safe:animate-spin' : ''}/><span>Sync</span>
        {sync.incoming && <i aria-hidden="true" className="incoming-dot"/>}
      </button>}
      <button className="relative" aria-label="Sync settings" title="Sync settings" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {saved ? <ChevronDown/> : <><RefreshCw/><span>Sync</span></>}
        {sync.conflicts.length > 0 && <span className="conflict-dot">{sync.conflicts.length}</span>}
      </button>
    </div>
      <span className="sr-only" role="status" id="incoming-status">{sync.incoming ? 'New cloud changes available. Sync to receive them.' : ''}</span>
    {!open && sync.message && <SyncStatus message={sync.message}/>}
    {open && createPortal(<div className="flow"><Panel signIn={signIn} unified={unified} owner={account} sync={sync} onClose={() => { setOpen(false); if (credentials(account.id)) onConnected() }}/></div>, document.body)}
  </>
}

function SyncStatus({ message }: { message: string }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 5000)
    return () => window.clearTimeout(timer)
  }, [])
  return visible ? <div role="status" className="sync-status">{message}</div> : null
}

function Panel({ owner, onClose, sync, unified, signIn }: { signIn?: () => void; unified?: boolean; owner?: Account; sync?: ReturnType<typeof useManualOrAutoSync>; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const changeSession = sync?.changeSession
  const [mode, setMode] = useState<Mode>(owner ? 'login' : 'reset')
  const [email, setEmail] = useState(unified && owner ? owner.email : '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string; confirm?: string }>({})
  const [isShaking, setIsShaking] = useState(false)
  const shakeTimer = useRef<number | null>(null)
  const [connected, setConnected] = useState('')
  const [pending, setPending] = useState(Boolean(owner && credentials(owner.id)))
  const [online, setOnline] = useState(navigator.onLine)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const node = ref.current!
    node.showModal()
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      node.close()
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  useEffect(() => {
    if (!owner || !online || !pending) return
    const saved = credentials(owner.id)
    if (!saved) return
    let active = true
    async function restore() {
      const auth = await cloudClient()
      if (!active) return
      const { data, error } = await auth.setSession(saved!)
      if (!active) return
      if (error || !data.session) {
        if (error?.status && [400, 401, 403].includes(error.status)) {
          clearCloud()
          changeSession?.()
          setPending(false)
          setError('Session expired. Sign in again.')
        } else setError('Could not verify the cloud session. Reopen to retry.')
        return
      }
      remember(owner!.id, data.session)
      changeSession?.()
      setConnected(data.session.user.email || 'Cloud account')
      setPending(false)
    }
    restore().catch(() => { if (active) setError('Cloud unavailable. Reopen to retry.') })
    return () => { active = false }
  }, [owner, online, pending, changeSession])

  useEffect(() => {
    return () => {
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current)
    }
  }, [])

  function triggerShake() {
    if (shakeTimer.current) window.clearTimeout(shakeTimer.current)
    setIsShaking(false)
    requestAnimationFrame(() => {
      setIsShaking(true)
      shakeTimer.current = window.setTimeout(() => setIsShaking(false), 450)
    })
  }

  function change(next: Mode) {
    setMode(next)
    setPassword('')
    setConfirm('')
    setShowPassword(false)
    setShowConfirm(false)
    setFieldErrors({})
    setIsShaking(false)
    setError('')
    setNotice('')
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !online) return
    const form = new FormData(event.currentTarget)
    const passwordValue = String(form.get('password') ?? '')
    const confirmValue = String(form.get('confirm') ?? '')
    const address = email.trim()
    setNotice('')
    setError('')
    const nextErrors: { email?: string; password?: string; confirm?: string } = {}
    if (mode !== 'reset') {
      const emailIssue = emailError(address, mode === 'login')
      if (emailIssue) nextErrors.email = emailIssue
    }
    if (mode !== 'forgot') {
      const passwordIssue = passwordError(passwordValue, address, mode === 'login', 8)
      if (passwordIssue) nextErrors.password = passwordIssue
    }
    if (mode === 'signup' || mode === 'reset') {
      if (!confirmValue) nextErrors.confirm = 'Confirm your cloud password.'
      else if (passwordValue !== confirmValue) nextErrors.confirm = 'Passwords do not match.'
    }
    if (nextErrors.email || nextErrors.password || nextErrors.confirm) {
      setFieldErrors(nextErrors)
      triggerShake()
      return
    }
    setFieldErrors({})
    setBusy(true)
    try {
      const auth = await cloudClient()
      if (mode === 'reset' && typeof redirect === 'object') {
        const result = await auth.setSession(redirect)
        if (result.error) return setError('This reset link expired. Request a new one.')
        const { error } = await auth.updateUser({ password: passwordValue, data: { tf_password_pending: false } })
        if (error) return setError('Could not update the cloud password. Try a different password or request a new link.')
        await auth.signOut({ scope: 'local' })
        clearCloud()
        setNotice('Password updated. Close to return to the app.')
        return
      }
      const destination = location.origin + '/'
      if (mode === 'forgot') {
        const { error } = await auth.resetPasswordForEmail(address, { redirectTo: destination })
        if (error) throw error
        change('login')
        setNotice('If your account is eligible, check your inbox for a reset link.')
        return
      }
      const { data, error } = mode === 'signup'
        ? await auth.signUp({ email: address, password: passwordValue, options: { emailRedirectTo: destination } })
        : await auth.signInWithPassword({ email: address, password: passwordValue })
      if (error) throw error
      if (!data.session) {
        change('login')
        setNotice('Check your inbox to confirm your email, then sign in.')
      } else if (owner) {
        remember(owner.id, data.session)
        changeSession?.()
        setConnected(data.session.user.email || address)
      }
    } catch (reason) {
      setError(cloudError(reason))
    } finally { setBusy(false) }
  }

  const managing = Boolean(connected || pending)
  return <dialog ref={ref} className={'new-dialog cloud-panel' + (managing ? ' sync-panel' : '')} aria-labelledby="cloud-title"
    onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
    <div className="dialog-heading">
      <h2 id="cloud-title"><Cloud size={17} aria-hidden="true"/>{owner ? 'Sync settings' : 'Reset password'}</h2>
      {managing && <span className="connection-state" data-ready={online && !!connected}>
        {!online ? 'Offline' : connected ? 'Connected' : error ? 'Unverified' : 'Checking…'}
      </span>}
      <button disabled={busy} aria-label="Close cloud account" onClick={onClose}><X size={18}/></button>
    </div>
    <div className="cloud-body">
      {owner && !managing && <p>{owner.email}</p>}
      {owner && !managing && <p>{unified ? 'Sign in again while online to reconnect sync. Your saved transactions will stay on this device.' : 'Connect your existing cloud account to sync this browser.'}</p>}
      {!online && <p role="status">You can keep working locally. Reconnect to use the cloud.</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {connected || pending ? <>
        {unified ? <strong>{owner?.email}</strong> : <div className="sync-identities">
          <div><Monitor aria-hidden="true"/><div><small>Local account</small><strong>{owner?.email}</strong></div></div>
          <div><Cloud aria-hidden="true"/><div><small>Cloud account</small><strong>{connected || (online && !error ? 'Checking session…' : 'Session not verified')}</strong></div></div>
        </div>}
        {sync && (connected || pending) && <>
          {sync.incoming && <p className="incoming-note"><i aria-hidden="true" className="incoming-dot"/>Changes from another device are ready to sync.</p>}
          <label className="auto-control">
            <span>Auto sync<small>{sync.enabled ? 'On changes from any device, on reconnect and every 5 minutes while visible.' : 'Only sync when you choose Sync now.'}</small></span>
            <input type="checkbox" role="switch" aria-label="Auto sync" checked={sync.enabled} disabled={!sync.enabled && (!online || !connected)}
              onChange={e => sync.toggle(e.target.checked)}/>
          </label>
          <details className="sync-help">
            <summary>How sync works <ChevronDown size={15}/></summary>
            <p>The first sync pairs these accounts in this browser. Sync includes filtered entries. Shared copies are not synced.</p>
            <p>This browser remembers your auto sync setting. Disconnecting ends this tab’s session and keeps the pairing and saved data.</p>
          </details>
          <button className="share-action" disabled={!connected || !online || sync.running} onClick={() => sync.run()}>
            <RefreshCw size={16} aria-hidden="true" className={sync.running ? 'motion-safe:animate-spin' : ''}/>
            {sync.running ? 'Syncing…' : 'Sync now'}
          </button>
          <small className="sync-scope">All transactions and deletions sync both ways.</small>
          {sync.message && <p role="status">{sync.message}</p>}
          {sync.conflicts.map(item => <section className="sync-review" key={item.uuid}>
            <strong>Choose which copy to keep</strong>
            <p>This replaces the other copy on both sides. Choosing a deletion removes the entry.</p>
            <CopyView source="Local" row={item.local.localMeta.deleted ? null : item.local}/>
            <CopyView source="Cloud" row={item.cloud}/>
            <div className="flex gap-2">
              {(['local','cloud'] as const).map(keep => <button key={keep} disabled={!online || sync.running}
                onClick={() => sync.run({ conflict: item, keep })}>Keep {keep}</button>)}
            </div>
          </section>)}
        </>}
        <button className="sync-disconnect" disabled={busy} onClick={() => { sync?.stop(); if (owner) disconnect(owner.id); changeSession?.(); onClose() }}><Unplug size={15}/>Disconnect from this tab</button>
      </> : unified ? <button disabled={!online || busy} className="share-action" onClick={signIn}>Return to sign in</button> : !(notice && mode === 'reset') && <>
        <form key={mode} noValidate onSubmit={submit}>
          {!unified && mode !== 'reset' && <div>
            <label>Cloud email
              <input
                required
                type="email"
                autoComplete="username"
                value={email}
                onChange={e => {
                  setEmail(e.target.value)
                  if (fieldErrors.email) setFieldErrors(prev => ({ ...prev, email: undefined }))
                }}
                aria-invalid={!!fieldErrors.email}
                className={fieldErrors.email && isShaking ? 'field-shake' : undefined}
                placeholder="you@example.com"
              />
            </label>
            {fieldErrors.email && <p className="cloud-field-error" role="alert">{fieldErrors.email}</p>}
          </div>}
          {mode !== 'forgot' && <div>
            <label>{unified && mode === 'login' ? 'Password' : 'Cloud password'}
              <div className={`cloud-password-wrap ${fieldErrors.password && isShaking ? 'field-shake' : ''}`}>
                <input required type={showPassword ? 'text' : 'password'} name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={e => {
                    setPassword(e.target.value)
                    if (fieldErrors.password || fieldErrors.confirm) {
                      setFieldErrors(prev => ({ ...prev, password: undefined, confirm: undefined }))
                    }
                  }}
                  aria-invalid={!!fieldErrors.password}
                  placeholder={mode === 'login' ? 'Enter your password' : 'Use at least 8 characters'}/>
                <button
                  type="button"
                  className="cloud-password-toggle"
                  aria-label={showPassword ? 'Hide cloud password' : 'Show cloud password'}
                  onClick={() => setShowPassword(prev => !prev)}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>
            {fieldErrors.password && <p className="cloud-field-error" role="alert">{fieldErrors.password}</p>}
            {(mode === 'signup' || mode === 'reset') && (
              <PasswordStrength password={password} email={email} minLength={8} />
            )}
          </div>}
          {(mode === 'signup' || mode === 'reset') && <div>
            <label>Confirm cloud password
              <div className={`cloud-password-wrap ${fieldErrors.confirm && isShaking ? 'field-shake' : ''}`}>
                <input required type={showConfirm ? 'text' : 'password'} name="confirm" autoComplete="new-password"
                  value={confirm}
                  onChange={e => {
                    setConfirm(e.target.value)
                    if (fieldErrors.confirm) setFieldErrors(prev => ({ ...prev, confirm: undefined }))
                  }}
                  aria-invalid={!!fieldErrors.confirm}
                  placeholder="Repeat cloud password"/>
                <button
                  type="button"
                  className="cloud-password-toggle"
                  aria-label={showConfirm ? 'Hide confirm cloud password' : 'Show confirm cloud password'}
                  onClick={() => setShowConfirm(prev => !prev)}
                >
                  {showConfirm ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>
            {fieldErrors.confirm ? (
              <p className="cloud-field-error" role="alert">{fieldErrors.confirm}</p>
            ) : confirm.length > 0 ? (
              <p className={`pw-match ${confirm === password ? 'match' : 'mismatch'}`} role={confirm !== password ? 'alert' : undefined}>
                {confirm === password ? 'Passwords match.' : 'Passwords do not match.'}
              </p>
            ) : null}
          </div>}
          <button className="share-action" disabled={!online || busy}>{busy ? 'Please wait…' : unified && mode === 'login' ? 'Connect to sync' : labels[mode]}</button>
        </form>
        {owner && <div className="flex flex-wrap justify-between gap-3">
          {(!unified || mode !== 'login') && <button disabled={busy} onClick={() => change(mode === 'login' ? 'signup' : 'login')}>
            {mode === 'login' ? labels.signup : 'Back to cloud sign in'}
          </button>}
          {mode === 'login' && <button disabled={busy} onClick={() => change('forgot')}>Forgot password?</button>}
        </div>}
      </>}
    </div>
  </dialog>
}

function CopyView({ source, row }: { source: string; row: Transaction | null }) {
  return <div>
    <b>{source}</b>
    {row ? <>
      <div>{row.type} · ₹{row.amount.toFixed(2)} · {row.date} · {row.time}</div>
      <div>{[row.category, row.paymentMode, row.counterparty, row.refId && 'Ref ' + row.refId, row.remarks].filter(Boolean).join(' · ')}</div>
    </> : <div>Deleted</div>}
  </div>
}
