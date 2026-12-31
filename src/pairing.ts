const storage = 'transactionFlow.pendingDevice'
const lifetime = 10 * 60_000
export type PendingDevice = {
  email: string
  channel: string
  expires: number
  key: JsonWebKey
  target: string
  mailbox: string
}

export function pendingDevice(): PendingDevice | undefined {
  try {
    const item = JSON.parse(sessionStorage.getItem(storage) || 'null')
    if (item?.expires > Date.now() && item.key?.d && item.channel) return item
  } catch { /* Discard a broken or expired request. */ }
  sessionStorage.removeItem(storage)
}

export function forgetDevice() {
  sessionStorage.removeItem(storage)
}

export async function mailboxFor(target: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(target))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

export function pairingCode(mailbox: string) {
  return (parseInt(mailbox.slice(0, 12), 16) % 1_000_000).toString().padStart(6, '0')
}

export async function newDevice(email: string) {
  const keys = await crypto.subtle.generateKey({name:'ECDH', namedCurve:'P-256'}, true, ['deriveBits'])
  const key = await crypto.subtle.exportKey('jwk', keys.privateKey)
  const target = key.x + '.' + key.y
  return { email, channel: crypto.randomUUID(), expires: Date.now() + lifetime,
    target, key, mailbox: await mailboxFor(target) }
}

export function saveDevice(device: PendingDevice) {
  sessionStorage.setItem(storage, JSON.stringify(device))
}

// Only the public coordinates go in the redirect. No refresh token is handed off.
export async function sealApproval(target: string, access: string) {
  const { CompactEncrypt, importJWK } = await import('jose')
  const [x,y] = target.split('.')
  const key = await importJWK({kty:'EC', crv:'P-256', x, y}, 'ECDH-ES')
  return new CompactEncrypt(new TextEncoder().encode(access))
    .setProtectedHeader({alg:'ECDH-ES', enc:'A256GCM'}).encrypt(key)
}

export async function openApproval(device: PendingDevice, sealed: string) {
  const { compactDecrypt, importJWK } = await import('jose')
  const key = await importJWK(device.key, 'ECDH-ES')
  const { plaintext } = await compactDecrypt(sealed, key, {
    keyManagementAlgorithms:['ECDH-ES'], contentEncryptionAlgorithms:['A256GCM'],
  })
  return new TextDecoder().decode(plaintext)
}
