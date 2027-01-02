import type { Transaction } from './storage'

const encoder = new TextEncoder()
const magic = 'TFB1'
export const maxBytes = 32 * 1024 * 1024

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

// Rebuild from a fixed field list on both boundaries. No local/session/sync metadata.
function clean(row: Transaction): Transaction {
  const { uuid, date, time, type, amount, paymentMode, counterparty, remarks, refId = '', category = '' } = row
  if (![uuid, date, time, type, paymentMode, counterparty, remarks, refId, category].every(v => typeof v === 'string') ||
      !uuid.trim() || !['credit', 'debit'].includes(type) || !['', 'online', 'cash'].includes(paymentMode) ||
      !Number.isFinite(amount) || amount <= 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date ||
      !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) throw new Error('Invalid transaction')
  return { uuid, date, time, type, amount, paymentMode, counterparty, remarks, refId, category }
}

function validate(rows: Transaction[]) {
  if (!Array.isArray(rows) || !rows.length || new Set(rows.map(row => row.uuid)).size !== rows.length) {
    throw new Error('Invalid backup records')
  }
  return rows.map(clean)
}

export async function encryptBackup(email: string, rows: Transaction[], password: string) {
  if (password.trim().length < 15 || password.length > 128) throw new Error('Invalid passphrase')
  const body = encoder.encode(JSON.stringify({
    email: email.toLowerCase(), created: new Date().toISOString(), rows: validate(rows),
  }))
  // 4-byte format tag, 16-byte salt, 12-byte IV and 16-byte GCM authentication tag.
  if (body.length + 48 > maxBytes) throw new Error('File too large')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await derive(password, salt)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body)
  return new Blob([magic, salt, iv, encrypted], { type: 'application/octet-stream' })
}

export async function decryptBackup(email: string, file: Blob, password: string) {
  if (file.size > maxBytes || file.size <= 48) throw new Error('Invalid file size')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const decoder = new TextDecoder('utf-8', { fatal: true })
  if (decoder.decode(bytes.slice(0, 4)) !== magic) throw new Error('Unknown format')
  const key = await derive(password, bytes.slice(4, 20))
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(20, 32) }, key, bytes.slice(32))
  const payload = JSON.parse(decoder.decode(plaintext))
  if (payload.email !== email.toLowerCase() || !Number.isFinite(Date.parse(payload.created))) {
    throw new Error('Invalid account or date')
  }
  return { created: new Date(payload.created), rows: validate(payload.rows) }
}
