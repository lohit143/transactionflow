import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, X } from 'lucide-react'
import Papa from 'papaparse'
import { shareFields, type forAccount, type StoredTransaction, type Transaction } from './storage'
import { columns, parseEntry, reviewImport, value, type Choice } from './importReview'

type Props = { file: File; db: ReturnType<typeof forAccount>; close: () => void; reload: () => Promise<void> }
type Plan = { saved: StoredTransaction[]; batch: Transaction[] }

export default function ImportDialog({file,db,close,reload}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [plan,setPlan] = useState<Plan>()
  const [choices,setChoices] = useState<Choice[]>([])
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    let active = true
    async function read() {
      const parsed = Papa.parse<Record<string,string>>(await file.text(), {header:true,skipEmptyLines:'greedy'})
      if (parsed.errors.length || !parsed.data.length) throw new Error('Check the CSV headers, quotes and columns, then try again.')
      const batch = parsed.data.map((raw,i) => {
        try { return parseEntry(raw) }
        catch { throw new Error('Invalid transaction in CSV entry ' + (i+1) + '. Check the ID, date, time, type, amount and payment mode.') }
      })
      const saved = await db.syncRows()
      if (active) setPlan({saved,batch})
    }
    read().catch(reason => { if (active) setError(reason.message || 'Cannot read this file.') })
    return () => { active = false; node.close() }
  },[file,db])
  const review = useMemo(() => plan && reviewImport(plan.saved,plan.batch,choices),[plan,choices])
  const conflict = review?.conflict
  async function apply() {
    if (!plan || !review || conflict || busy) return
    setBusy(true)
    try {
      await db.importTransactions(review.writes,plan.saved)
    } catch {
      setBusy(false)
      setError('The ledger changed or the import failed. Reopen the CSV to review it again.')
      return
    }
    window.dispatchEvent(new Event('ledger-change'))
    close()
    await reload()
  }
  const choose = (choice: Choice) => {setChoices([...choices,choice]); dialog.current?.scrollTo(0,0)}
  return <dialog ref={dialog} className="new-dialog csv-review" aria-labelledby="review-title"
    onCancel={e => {e.preventDefault(); if (!busy) close()}}>
    <div className="dialog-heading"><h2 id="review-title"><FileSpreadsheet size={17} aria-hidden="true"/>{conflict ? 'Compare transactions' : 'Review CSV import'}</h2>
      <button aria-label="Cancel import" disabled={busy} onClick={close}><X size={18}/></button></div>
    <div className="csv-body">
      <small>{file.name} {plan && ' · ' + plan.batch.length + (plan.batch.length === 1 ? ' entry' : ' entries')}</small>
      {error ? <p role="alert">{error} No entries were imported.</p> : !review ? <p>Checking transactions…</p> :
        conflict ? <>
          <div role="status"><strong>Conflict {choices.length+1}</strong><p>{conflict.reason}</p></div>
          <table><thead><tr><th>Field</th><th>{conflict.current.line ? 'CSV entry ' + conflict.current.line : conflict.current.deleted ? 'Deleted' : 'Saved'}</th>
            <th>CSV entry {conflict.incoming.line}</th></tr></thead>
            <tbody>{(['uuid',...columns] as const).map(key => {
              const a = value(conflict.current.row,key), b = value(conflict.incoming.row,key)
              return <tr key={key} className={a !== b ? 'different' : ''}>
                <th scope="row">{key === 'uuid' ? 'ID' : key === 'category' ? 'Category' : shareFields[key]}{a !== b && <small>Changed</small>}</th>
                <td>{a || '—'}</td><td>{b || '—'}</td>
              </tr>
            })}</tbody></table>
          <div className="csv-actions">
            <button onClick={() => choose('keep')}>{conflict.current.deleted ? 'Keep deleted' : conflict.current.line ? 'Keep earlier CSV' : 'Keep saved'}</button>
            <button onClick={() => choose('import')}>{conflict.separate ? 'Keep both' : conflict.current.deleted ? 'Restore from CSV' : 'Use incoming CSV'}</button>
          </div>
        </> : <>
          <strong role="status">{review.added} new · {review.updated} updated · {review.restored} restored</strong>
          <p>{review.identical} identical entries skipped. {choices.length} conflicts reviewed.</p>
          {!!review.writes.length && <button className="csv-apply" disabled={busy} onClick={apply}>Import {review.writes.length} transaction{review.writes.length === 1 ? '' : 's'}</button>}
        </>}
      <div className="csv-nav">
        {!!choices.length && !error && <button disabled={busy} onClick={() => setChoices(choices.slice(0,-1))}>Back</button>}
        <button disabled={busy} onClick={close}>{review && !conflict && !review.writes.length ? 'Done' : 'Cancel'}</button>
      </div>
    </div>
  </dialog>
}
