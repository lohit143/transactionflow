import { useEffect, useRef, useState } from 'react'
import { HardDrive, X } from 'lucide-react'
import { decryptBackup, encryptBackup } from './backup'
import type { forAccount, Transaction } from './storage'

type Props = {
  email: string
  db: ReturnType<typeof forAccount>
  onClose: () => void
  onRestore: () => Promise<void>
}
type Preview = {
  rows: Transaction[]
  created: Date
  counts: { added: number; existing: number; pending: number }
}

export default function BackupDialog({ email, db, onClose, onRestore }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [restore, setRestore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [preview, setPreview] = useState<Preview>()

  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])

  function switchMode(next: boolean) {
    setRestore(next)
    setPreview(undefined)
    setStatus('')
    setError('')
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const password = String(data.get('passphrase'))
    setBusy(true)
    setError('')
    setStatus('')
    try {
      if (preview) {
        const result = await db.restoreBackup(preview.rows, false)
        setPreview(undefined)
        setStatus(result.added + ' restored. ' + (result.existing + result.pending) + ' skipped. Existing data kept.')
        await onRestore()
      } else if (restore) {
        const decoded = await decryptBackup(email, data.get('file') as File, password)
        const counts = await db.restoreBackup(decoded.rows, true)
        setPreview({ ...decoded, counts })
      } else {
        if (password.trim().length < 15) return setError('Use a passphrase of at least 15 characters.')
        if (password !== data.get('confirm')) return setError('Passphrases do not match.')
        const rows = await db.getAllTransactions()
        if (!rows.length) return setError('There are no transactions to back up.')
        const blob = await encryptBackup(email, rows, password)
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = 'transaction-flow-' + new Date().toISOString().replace(/[:.]/g, '-') + '.tfb'
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
        form.reset()
        setStatus('Backup prepared for ' + rows.length + ' transactions. Check your downloads.')
      }
    } catch (reason) {
      if (reason instanceof Error && reason.message === 'auto-enabled') {
        setError('Turn off Auto sync in Cloud account before restoring, then try again.')
      } else if (preview) setError('Restore failed. No changes were saved.')
      else if (restore) setError('Could not open backup. Check the file, passphrase and local account email. Maximum size is 32 MB.')
      else setError('Could not create backup. Check transaction data and the 32 MB file limit.')
    } finally { setBusy(false) }
  }

  return <dialog ref={ref} className="new-dialog cloud-panel" aria-labelledby="backup-title"
    onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
    <div className="dialog-heading">
      <h2 id="backup-title"><HardDrive size={17} aria-hidden="true"/>Backup &amp; restore</h2>
      <button aria-label="Close backup" disabled={busy} onClick={onClose}><X size={18}/></button>
    </div>
    <div className="cloud-body">
      <div className="share-tabs backup-tabs">
        <button disabled={busy} aria-pressed={!restore} onClick={() => switchMode(false)}>Back up</button>
        <button disabled={busy} aria-pressed={restore} onClick={() => switchMode(true)}>Restore</button>
      </div>
      <strong>{email}</strong>
      <form onSubmit={submit} key={String(restore) + String(!!preview)}>
        {preview ? <>
          <p>Backup from {preview.created.toLocaleString()}</p>
          <strong>{preview.counts.added} new · {preview.counts.existing} existing · {preview.counts.pending} pending deletion</strong>
          <p>Only missing entries will be added. Existing entries and pending deletions stay unchanged. Future sync includes restored entries.</p>
          <button className="share-action" disabled={busy || !preview.counts.added}>Restore missing entries</button>
          <button disabled={busy} type="button" onClick={() => switchMode(true)}>Choose another file</button>
        </> : <>
          {restore ? <>
            <p>Use the same local email as the backup. Turn off Auto sync before restoring.</p>
            <label>Backup file (.tfb)<input type="file" name="file" accept=".tfb" required/></label>
          </> : <p>Includes all active transactions, even filtered ones. Excludes login credentials and shared copies. Keep your passphrase safe. It cannot be recovered.</p>}
          <label>Backup passphrase<input type="password" autoComplete="new-password" name="passphrase" required
            minLength={15} maxLength={128} placeholder="At least 15 characters"/></label>
          {!restore && <label>Confirm passphrase<input type="password" autoComplete="new-password" name="confirm" required maxLength={128}/></label>}
          <button className="share-action" disabled={busy}>{busy ? 'Working…' : restore ? 'Preview backup' : 'Download encrypted backup'}</button>
        </>}
      </form>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
    </div>
  </dialog>
}
