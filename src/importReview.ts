import type { StoredTransaction, Transaction } from './storage'

export const columns = ['date','time','type','amount','counterparty','paymentMode','refId','category','remarks'] as const
export function value(row: Transaction, key: keyof Transaction) {
  return key === 'time' ? (row.time ?? '').replace(/^(\d\d:\d\d):00$/, '$1') : row[key] ?? ''
}

export function parseEntry(raw: Record<string,string>): Transaction {
  const uuid = raw.uuid?.trim()
  const date = raw.date?.trim()
  const time = raw.time?.trim()
  const type = raw.type?.trim().toLowerCase()
  const paymentMode = raw.paymentMode?.trim().toLowerCase() || ''
  const amount = Number(raw.amount)
  if (!uuid || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10) !== date ||
      !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time) ||
      (type !== 'credit' && type !== 'debit') || (paymentMode !== 'cash' && paymentMode !== 'online' && paymentMode !== '') ||
      !/^\d+(\.\d+)?$/.test(raw.amount?.trim()) || amount <= 0 || !Number.isSafeInteger(Math.round(amount*100)) ||
      Number(amount.toFixed(2)) !== amount) throw new Error('Invalid transaction')
  return {uuid,date,time,type,paymentMode,amount,counterparty:raw.counterparty || '',remarks:raw.remarks || '',refId:raw.refId || '',category:(raw.category || '').trim().slice(0,50)}
}

type Candidate = { row: Transaction; line?: number; deleted?: boolean }
export type Choice = 'keep' | 'import'
export type Conflict = { current: Candidate; incoming: Candidate; reason: string; separate: boolean }

// Replay decisions in file order so later rows compare against the version the user chose.
export function reviewImport(saved: StoredTransaction[], batch: Transaction[], choices: Choice[]) {
  const byId = new Map<string,Candidate>()
  const references = new Map<string,Set<string>>()
  const details = new Map<string,Set<string>>()
  const signature = (row: Transaction) => JSON.stringify(columns.map(key => value(row,key)))
  const reference = (row: Transaction) => row.refId?.trim().toLowerCase()
  function index(candidate: Candidate) {
    const {row} = candidate
    const prior = byId.get(row.uuid)
    const previous = prior?.deleted ? undefined : prior?.row
    byId.set(row.uuid,candidate)
    for (const [map, key] of [[references,reference],[details,signature]] as const) {
      if (previous) map.get(key(previous) || '')?.delete(row.uuid)
      if (candidate.deleted) continue
      const token = key(row)
      if (!token) continue
      if (!map.has(token)) map.set(token,new Set())
      map.get(token)!.add(row.uuid)
    }
  }
  saved.forEach(row => index({row,deleted:row.localMeta.deleted}))
  let conflicts = 0
  let identical = 0
  let conflict: Conflict | undefined
  for (const [i,row] of batch.entries()) {
    const incoming = {row,line:i+1}
    const same = byId.get(row.uuid)
    if (same && !same.deleted && signature(same.row) === signature(row)) {
      identical++
      continue
    }
    const ref = references.get(reference(row) || '')?.values().next().value
    const match = ref || details.get(signature(row))?.values().next().value
    const current = same || (match ? byId.get(match) : undefined)
    if (current) {
      const decision = choices[conflicts++]
      if (!decision) {
        const reason = same?.deleted ? 'This ID has a pending deletion. Only the ID was retained. Importing will restore the CSV copy.'
          : same ? 'Same transaction ID, different details.'
          : ref ? 'Same reference, different transaction IDs. These may be separate payments.'
          : 'Matching details with different transaction IDs. This may be a duplicate.'
        conflict = {current,incoming,reason,separate:!same}
        break
      }
      if (decision === 'keep') continue
    }
    index(incoming)
  }
  const originals = new Map(saved.map(row => [row.uuid,row]))
  const writes: Transaction[] = []
  let added = 0, restored = 0
  for (const {row,line} of byId.values()) {
    if (!line) continue
    const original = originals.get(row.uuid)
    if (!original) added++
    else if (original.localMeta.deleted) restored++
    else if (signature(original) === signature(row)) continue
    writes.push(row)
  }
  return {conflict, writes, added, restored, updated:writes.length-added-restored, identical}
}
