import { useEffect, useState } from 'react'
import { credentials, supabaseClient } from './cloud'
import { forAccount, type Account, type Share, type SharedRow } from './storage'

export async function shareClient(owner: Account, uid: string) {
  const identity = await forAccount(owner).identity()
  const saved = credentials(owner.id)
  if (!saved || saved.uid !== uid || (identity && identity !== uid))
    throw new Error('Sign in again with the linked cloud account.')
  if (!navigator.onLine) throw new Error('Connect to the internet for cloud sharing.')
  return supabaseClient(undefined, saved.access_token)
}

export async function sendCloud(owner: Account, uid: string, addresses: string[], entries: SharedRow[]) {
  const client = await shareClient(owner, uid)
  const { error } = await client.rpc('send_transaction_share', { addresses, entries })
  if (error) {
    if (error.message === 'Recipient unavailable') throw new Error('Check that every recipient has a verified account and that you are not on the list. No shares were sent.')
    if (error.message === 'Invalid share') throw new Error('Select fewer entries (up to 500) and try again.')
    throw new Error('Could not confirm delivery. Check Cloud → Sent before retrying.')
  }
}

export async function cloudList(owner: Account, uid: string, sent: boolean): Promise<Share[]> {
  const client = await shareClient(owner, uid)
  const result: Share[] = []
  for (;;) {
    const { data, error } = await client.from('transaction_shares').select('*')
      .eq(sent ? 'sender' : 'recipient', uid).order('created_at', { ascending: false }).order('id')
      .range(result.length, result.length + 49)
    if (error) throw new Error('Could not load cloud shares. Check your connection and sign in again.')
    for (const row of data) result.push({
      shareId: row.id, sender: row.sender, recipient: row.recipient, from: row.sender_email,
      to: row.recipient_email, created: Date.parse(row.created_at), rows: row.snapshot,
    })
    if (data.length < 50) return result
  }
}

export function useShareBadge(owner?: Account) {
  const [unread, setUnread] = useState('')
  const [uid, setUid] = useState('')
  useEffect(() => {
    if (!owner) return
    let active = true
    let sequence = 0
    async function check(account: Account) {
      const current = ++sequence
      const id = credentials(account.id)?.uid || ''
      setUid(id)
      if (!id || document.hidden || !navigator.onLine) return
      const client = await shareClient(account, id)
      const { data } = await client.from('transaction_shares').select('id')
        .eq('recipient', id).eq('seen', false).limit(1)
      if (active && current === sequence && data) setUnread(data.length ? id : '')
    }
    const update = () => { void check(owner).catch(() => {}) }
    update()
    const timer = window.setInterval(update, 30000)
    const events = ['focus', 'online', 'tf-share-change']
    events.forEach(name => window.addEventListener(name, update))
    return () => {
      active = false
      clearInterval(timer)
      events.forEach(name => window.removeEventListener(name, update))
    }
  }, [owner])
  return { uid, unread: !!uid && uid === unread }
}
