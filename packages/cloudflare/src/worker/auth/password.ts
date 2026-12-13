import { b64url, fromB64url, randomBytes, safeEqual, toBytes } from './crypto.ts';

// Workers cap PBKDF2 at 100,000 iterations.
const ITERATIONS = 100_000;
export const PASSWORD_MIN = 10;
const PASSWORD_MAX = 256;

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', toBytes(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string') return 'Enter a password.';
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2-sha256$${ITERATIONS}$${b64url(salt)}$${b64url(hash)}`;
}

let dummy: Promise<string> | null = null;

// Without a hash it still does the work, so a missing account takes as long to
// refuse as a wrong password.
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  dummy ??= hashPassword('open-slide-placeholder');
  const [scheme, rounds, salt, hash] = (stored ?? (await dummy)).split('$');
  if (scheme !== 'pbkdf2-sha256' || !salt || !hash) return false;
  const iterations = Number(rounds);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > ITERATIONS) return false;
  const derived = await derive(password, fromB64url(salt), iterations);
  return safeEqual(derived, fromB64url(hash)) && stored !== null;
}
