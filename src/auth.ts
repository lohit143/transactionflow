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

const commonPasswords = /^(password|1234567890?|qwerty|abcdefghij|letmein|transactionflow)[0-9!@#$%]*$/;
const commonSequences = /^(password|qwerty|12345|12345678|abc|letmein)+$/;

export const accountPasswordMinimum = 8;

export function analyzePassword(password: string, email: string, minLength = accountPasswordMinimum) {
  const length = Array.from(password).length;
  const lengthOk = length >= minLength && length <= 128;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);
  const compact = password.toLowerCase().replace(/\s/g, '');
  const emailLower = email.trim().toLowerCase();
  const emailUser = emailLower.split('@')[0];
  const notCommonOrEmail =
    Boolean(compact) &&
    compact !== emailLower &&
    (!emailUser || compact !== emailUser) &&
    !/^(.)\1+$/u.test(compact) &&
    !commonPasswords.test(compact) &&
    !commonSequences.test(compact);

  const meetsAll = lengthOk && hasUpper && hasLower && hasDigit && hasSpecial && notCommonOrEmail;
  const checksMet = [lengthOk, hasUpper && hasLower, hasDigit, hasSpecial, notCommonOrEmail].filter(Boolean).length;

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (length > 0) {
    if (!meetsAll) {
      score = checksMet >= 3 ? 2 : 1;
    } else {
      score = length >= minLength + 4 ? 4 : 3;
    }
  }

  const label = (['', 'Weak', 'Fair', 'Good', 'Strong'] as const)[score];
  return {
    length,
    lengthOk,
    hasUpper,
    hasLower,
    hasDigit,
    hasSpecial,
    notCommonOrEmail,
    meetsAll,
    score,
    label,
  };
}

export function passwordError(password: string, email: string, login: boolean, minLength = accountPasswordMinimum) {
  if (!password) return 'Enter your password.';
  if (login) return '';
  const { lengthOk, hasUpper, hasLower, hasDigit, hasSpecial, notCommonOrEmail } = analyzePassword(
    password,
    email,
    minLength
  );
  if (!lengthOk) return `Use ${minLength} to 128 characters.`;
  if (!hasUpper || !hasLower) return 'Include both uppercase (A-Z) and lowercase (a-z) letters.';
  if (!hasDigit) return 'Include at least one digit (0-9).';
  if (!hasSpecial) return 'Include at least one special character (e.g., !@#$%).';
  if (!notCommonOrEmail) {
    return 'Choose a less predictable password, not your email or a common pattern.';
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
    if (stored.includes('$') || /[\u0100-\uffff]/.test(password)) return false;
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
