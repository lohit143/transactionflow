const encoder = new TextEncoder();
const iterations = 600_000;
const tag = 'pbkdf2-sha256$' + iterations + '$';
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export function emailError(email: string, login: boolean) {
  if (!email) return 'Enter your email address.';
  const [user, host, ...rest] = email.split('@');
  const invalid = 'Enter a valid email address, such as name@example.com.';
  if (!host || !user || rest.length || /\s/.test(email)) return invalid;
  // Allow previously accepted addresses to sign in.
  if (login) return '';
  if (email.length > 254 || user.length > 64 || user.startsWith('.') ||
      user.endsWith('.') || user.includes('..') || !host.includes('.') ||
      host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return invalid;
  return '';
}

export function passwordError(password: string, email: string, login: boolean) {
  if (!password) return 'Enter your password.';
  if (login) return '';
  const length = Array.from(password).length;
  if (length < 15 || length > 128) return 'Use 15 to 128 characters.';
  const compact = password.toLowerCase().replace(/\s/g, '');
  if (!compact || compact === email.toLowerCase() || compact === email.split('@')[0].toLowerCase() ||
      /^(.)\1+$/u.test(compact) || /^(password|1234567890?|qwerty|abcdefghij|letmein|transactionflow)[0-9!@#$%]*$/.test(compact)
      || /^(password|qwerty|12345|12345678|abc|letmein)+$/.test(compact)) {
    return 'Choose a less predictable password, such as several unrelated words.';
  }
  return '';
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations, salt }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return tag + base64(salt) + '$' + base64(await derive(password, salt));
}

export async function verifyPassword(password: string, stored: string) {
  if (!stored.startsWith(tag)) {
    // Old accounts stored the exact Latin-1 password in Base64.
    if (stored.includes('$') || /[^\x00-\xff]/.test(password)) return false;
    return btoa(password) === stored;
  }
  const [encodedSalt, digest] = stored.slice(tag.length).split('$');
  const salt = Uint8Array.from(atob(encodedSalt), c => c.charCodeAt(0));
  if (salt.length !== 16) return false;
  const candidate = await derive(password, salt);
  const expected = atob(digest);
  if (candidate.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < candidate.length; i++) difference |= candidate[i] ^ expected.charCodeAt(i);
  return difference === 0;
}

export async function sessionDigest(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return base64(new Uint8Array(digest));
}
