import type { Account, StoredTransaction, Transaction } from './storage'
import { forAccount } from './storage'
import { credentials, remember, supabaseClient } from './cloud'

function toCloud(row: Transaction) {
  return {
    uuid: row.uuid, date: row.date,
    time: row.time.length === 5 ? row.time + ':00' : row.time,
    type: row.type, amount: row.amount, payment_mode: row.paymentMode ?? '',
    counterparty: row.counterparty || '', remarks: row.remarks || '', ref_id: row.refId || '', category: row.category || '',
  }
}

type Remote = ReturnType<typeof toCloud> & { version: number; deleted_at: string | null; user_id: string }

function fromCloud(row: Remote): Transaction {
  return {
    uuid: row.uuid, date: row.date, time: row.time.replace(/^(\d\d:\d\d):00$/, '$1'),
    type: row.type, amount: row.amount, paymentMode: row.payment_mode,
    counterparty: row.counterparty, remarks: row.remarks, refId: row.ref_id, category: row.category || '',
  }
}

function equal(a: Transaction, b: Transaction) {
  return JSON.stringify(toCloud(a)) === JSON.stringify(toCloud(b))
}

type Client = Awaited<ReturnType<typeof supabaseClient>>

async function download(client: Client, uid: string) {
  const rows = new Map<string, Remote>()
  // Request another page even if the server has a smaller page cap.
  let offset = 0
  for (;;) {
    const { data, error } = await client.from('transactions').select('*')
      .eq('user_id', uid).order('uuid').range(offset, offset + 499)
    if (error || !data) throw new Error('Cloud read failed')
    if (!data.length) return rows
    for (const row of data as Remote[]) {
      if (row.user_id !== uid || !Number.isSafeInteger(row.version)) throw new Error('Invalid response')
      rows.set(row.uuid, row)
    }
    offset += data.length
  }
}

export type Conflict = {
  uuid: string
  local: StoredTransaction
  cloud: Transaction | null
  version: number
}
export type Decision = { conflict: Conflict; keep: 'local' | 'cloud' }
export type SyncResult = { message: string; conflicts: Conflict[] }

async function reconcile(client: Client, uid: string, owner: Account, signal: AbortSignal, decision?: Decision): Promise<SyncResult> {
  const review: Conflict[] = []
  const db = forAccount(owner)
  if (!await db.bindCloud(uid)) return { message: 'Account mismatch. Use the original local and cloud account pair.', conflicts: [] }
  const remote = await download(client, uid)
  const local = new Map((await db.syncRows()).map(row => [row.uuid, row]))
  let sent = 0, received = 0, conflicts = 0

  async function apply(uuid: string, before: StoredTransaction | undefined, value: Transaction | null, version: number) {
    signal.throwIfAborted()
    const accepted = await db.acceptSync(uuid, before, value, version)
    if (!accepted) conflicts++
    return accepted
  }

  const keys = decision ? [decision.conflict.uuid] : new Set([...local.keys(), ...remote.keys()])
  for (const uuid of keys) {
    signal.throwIfAborted()
    const here = local.get(uuid)
    const there = remote.get(uuid)
    // A choice is valid only for the two revisions the user actually reviewed.
    if (decision && (there?.version !== decision.conflict.version ||
        JSON.stringify(here) !== JSON.stringify(decision.conflict.local))) {
      return { message: 'Entry changed during review. Sync again to compare the latest copies.', conflicts: [] }
    }
    const meta = here?.localMeta
    const base = meta?.cloudVersion
    const dirty = meta && meta.syncedRevision !== meta.version
    const deleted = Boolean(meta?.deleted)
    if (there) {
      const value = there.deleted_at ? null : fromCloud(there)
      // A previous write may have committed even if the response was lost.
      if (value ? here && !deleted && equal(here, value) : !here || deleted) {
        if (here && (dirty || base !== there.version)) await apply(uuid, here, value, there.version)
        continue
      }
      // An earlier app version stored this revision without its category.
      if (here && value && !dirty && base === there.version && here.category === undefined &&
          equal({ ...here, category: value.category }, value)) {
        await apply(uuid, here, value, there.version)
        continue
      }
      if (!here || (!dirty && base && there.version > base)) {
        if (await apply(uuid, here, value, there.version)) received++
        continue
      }
      if (decision?.keep === 'cloud') {
        if (await apply(uuid, here, value, there.version)) received++
        continue
      }
      // Includes first-contact UUID collisions. Never silently overwrite either copy.
      if (!decision && (!base || base !== there.version || !dirty)) {
        review.push({ uuid, local: here, cloud: value, version: there.version })
        conflicts++
        continue
      }
    } else if (base || deleted) {
      conflicts++
      continue
    }
    if (!here) continue
    const { uuid: identifier, ...values } = deleted ? { uuid } : toCloud(here)
    if (!deleted && (!Number.isSafeInteger(Math.round(here.amount * 100)) ||
        Number(here.amount.toFixed(2)) !== here.amount || here.amount <= 0)) {
      conflicts++
      continue
    }
    // Keep plain entries syncing if the category column has not been deployed yet.
    if ('category' in values && !values.category && !(there && 'category' in there)) {
      delete (values as Partial<typeof values>).category
    }
    const table = client.from('transactions')
    // INSERT relies on (user_id, uuid) uniqueness. PATCH uses optimistic concurrency.
    const request = there
      ? table.update(deleted ? { deleted_at: new Date().toISOString() } : { ...values, deleted_at: null })
          .eq('user_id', uid).eq('uuid', identifier).eq('version', there.version)
      : table.insert({ uuid: identifier, ...values })
    const { data, error } = await request.select().maybeSingle()
    if (error && error.code !== '23505' && !error.code.startsWith('22') && error.code !== '23514' && error.code !== 'PGRST204') {
      throw new Error('Cloud write failed')
    }
    if (!data || data.uuid !== uuid || data.user_id !== uid) {
      conflicts++
      continue
    }
    await apply(uuid, here, deleted ? null : here, data.version)
    sent++
  }
  const message = [sent + ' sent', received + ' received', conflicts ? conflicts + ' skipped (conflicting or invalid entries)' : 'Up to date'].join(' · ')
  return { message: decision ? (conflicts ? 'Entry changed or invalid. Sync again to review.' : 'Conflict resolved.') : message, conflicts: review }
}

export async function syncNow(owner: Account, signal: AbortSignal, decision?: Decision): Promise<SyncResult> {
  const execute = async () => {
    const saved = credentials(owner.id)
    if (!saved) throw new Error('No cloud session')
    const client = await supabaseClient(signal)
    signal.throwIfAborted()
    const { data, error } = await client.auth.setSession(saved)
    if (error || !data.session || !data.user) throw new Error('Session expired')
    signal.throwIfAborted()
    if (saved.uid && saved.uid !== data.user.id) throw new Error('Account changed')
    remember(owner.id, data.session)
    return reconcile(client, data.user.id, owner, signal, decision)
  }
  return navigator.locks
    ? navigator.locks.request('transactionFlow.sync.' + owner.id, { ifAvailable: true },
      lock => lock ? execute() : { message: 'Sync already running in another tab.', conflicts: [] })
    : execute()
}
