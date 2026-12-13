import { type CborValue, decodeCbor } from './cbor.ts';
import { b64url, fromB64url, safeEqual, sha256 } from './crypto.ts';

const ES256 = -7;
const EDDSA = -8;
const RS256 = -257;

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_ATTESTED = 0x40;

export class WebAuthnError extends Error {}

export type Expected = { challenge: string; origin: string; rpId: string };

export type RegisteredPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  alg: number;
  signCount: number;
};

type AuthenticatorData = {
  rpIdHash: Uint8Array;
  flags: number;
  signCount: number;
  credential?: { id: Uint8Array; publicKey: Uint8Array };
};

export function registrationOptions(opts: {
  challenge: string;
  rpId: string;
  rpName: string;
  userId: string;
  userName: string;
  displayName: string;
  exclude: string[];
}) {
  return {
    challenge: opts.challenge,
    rp: { id: opts.rpId, name: opts.rpName },
    user: {
      id: b64url(new TextEncoder().encode(opts.userId)),
      name: opts.userName,
      displayName: opts.displayName,
    },
    pubKeyCredParams: [ES256, EDDSA, RS256].map((alg) => ({ type: 'public-key', alg })),
    timeout: 300_000,
    attestation: 'none',
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
    excludeCredentials: opts.exclude.map((id) => ({ type: 'public-key', id })),
  };
}

export function authenticationOptions(opts: { challenge: string; rpId: string }) {
  return {
    challenge: opts.challenge,
    rpId: opts.rpId,
    timeout: 300_000,
    userVerification: 'required',
    allowCredentials: [],
  };
}

export function parseAuthenticatorData(data: Uint8Array): AuthenticatorData {
  if (data.length < 37) throw new WebAuthnError('Authenticator data is too short.');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const flags = data[32];
  const out: AuthenticatorData = {
    rpIdHash: data.slice(0, 32),
    flags,
    signCount: view.getUint32(33),
  };
  if (flags & FLAG_ATTESTED) {
    if (data.length < 55) throw new WebAuthnError('Attested credential data is too short.');
    const idLength = view.getUint16(53);
    const keyStart = 55 + idLength;
    if (keyStart > data.length) throw new WebAuthnError('Credential id is truncated.');
    const { end } = decodeCbor(data, keyStart);
    out.credential = { id: data.slice(55, keyStart), publicKey: data.slice(keyStart, end) };
  }
  return out;
}

function checkClientData(raw: Uint8Array, type: string, expected: Expected): void {
  let data: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown };
  try {
    data = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new WebAuthnError('Client data is not valid JSON.');
  }
  if (data.type !== type) throw new WebAuthnError('Unexpected passkey ceremony.');
  if (typeof data.challenge !== 'string' || !safeEqual(data.challenge, expected.challenge)) {
    throw new WebAuthnError('The sign-in request expired. Try again.');
  }
  if (data.origin !== expected.origin || data.crossOrigin === true) {
    throw new WebAuthnError('This passkey was used on a different site.');
  }
}

async function checkAuthenticator(auth: AuthenticatorData, expected: Expected): Promise<void> {
  if (!safeEqual(auth.rpIdHash, await sha256(expected.rpId))) {
    throw new WebAuthnError('This passkey belongs to a different site.');
  }
  if (!(auth.flags & FLAG_USER_PRESENT)) throw new WebAuthnError('Presence was not confirmed.');
  if (!(auth.flags & FLAG_USER_VERIFIED)) {
    throw new WebAuthnError('Unlock the passkey with your fingerprint, face or PIN.');
  }
}

type ImportedKey = { alg: number; key: CryptoKey };

function field(map: Map<CborValue, CborValue>, key: number): Uint8Array {
  const value = map.get(key);
  if (!(value instanceof Uint8Array))
    throw new WebAuthnError('The passkey public key is malformed.');
  return value;
}

export async function importCoseKey(cose: Uint8Array): Promise<ImportedKey> {
  const { value } = decodeCbor(cose);
  if (!(value instanceof Map)) throw new WebAuthnError('The passkey public key is malformed.');
  const kty = value.get(1);
  const alg = value.get(3);
  if (kty === 2 && alg === ES256 && value.get(-1) === 1) {
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: b64url(field(value, -2)),
      y: b64url(field(value, -3)),
    };
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return { alg, key };
  }
  if (kty === 3 && alg === RS256) {
    const jwk = {
      kty: 'RSA',
      n: b64url(field(value, -1)),
      e: b64url(field(value, -2)),
      alg: 'RS256',
    };
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    return { alg, key };
  }
  if (kty === 1 && alg === EDDSA && value.get(-1) === 6) {
    const key = await crypto.subtle.importKey('raw', field(value, -2), { name: 'Ed25519' }, false, [
      'verify',
    ]);
    return { alg, key };
  }
  throw new WebAuthnError('This kind of passkey is not supported.');
}

/** An ECDSA signature from DER to the fixed-width form WebCrypto verifies. */
export function derToRaw(der: Uint8Array): Uint8Array {
  let pos = 0;
  const fail = () => new WebAuthnError('The passkey signature is malformed.');
  if (der[pos++] !== 0x30) throw fail();
  const length = der[pos++];
  if (length & 0x80) pos += length & 0x7f;
  const integer = (): Uint8Array => {
    if (der[pos++] !== 0x02) throw fail();
    const size = der[pos++];
    let value = der.slice(pos, pos + size);
    pos += size;
    while (value.length > 32 && value[0] === 0) value = value.slice(1);
    if (value.length > 32 || pos > der.length) throw fail();
    const out = new Uint8Array(32);
    out.set(value, 32 - value.length);
    return out;
  };
  const raw = new Uint8Array(64);
  raw.set(integer(), 0);
  raw.set(integer(), 32);
  return raw;
}

async function verifySignature(
  imported: ImportedKey,
  signature: Uint8Array,
  data: Uint8Array,
): Promise<boolean> {
  if (imported.alg === ES256) {
    return crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      imported.key,
      derToRaw(signature),
      data,
    );
  }
  const name = imported.alg === RS256 ? 'RSASSA-PKCS1-v1_5' : 'Ed25519';
  return crypto.subtle.verify(name, imported.key, signature, data);
}

export async function verifyRegistration(
  response: { clientDataJSON: string; attestationObject: string },
  expected: Expected,
): Promise<RegisteredPasskey> {
  checkClientData(fromB64url(response.clientDataJSON), 'webauthn.create', expected);
  const { value } = decodeCbor(fromB64url(response.attestationObject));
  const authData = value instanceof Map ? value.get('authData') : null;
  if (!(authData instanceof Uint8Array))
    throw new WebAuthnError('The passkey response is malformed.');
  const auth = parseAuthenticatorData(authData);
  await checkAuthenticator(auth, expected);
  if (!auth.credential) throw new WebAuthnError('The passkey response has no credential.');
  const { alg } = await importCoseKey(auth.credential.publicKey);
  return {
    credentialId: b64url(auth.credential.id),
    publicKey: auth.credential.publicKey,
    alg,
    signCount: auth.signCount,
  };
}

export async function verifyAuthentication(
  response: { clientDataJSON: string; authenticatorData: string; signature: string },
  expected: Expected,
  stored: { publicKey: Uint8Array; signCount: number },
): Promise<{ signCount: number }> {
  const clientData = fromB64url(response.clientDataJSON);
  checkClientData(clientData, 'webauthn.get', expected);
  const authBytes = fromB64url(response.authenticatorData);
  const auth = parseAuthenticatorData(authBytes);
  await checkAuthenticator(auth, expected);
  const signed = new Uint8Array(authBytes.length + 32);
  signed.set(authBytes);
  signed.set(await sha256(clientData), authBytes.length);
  const imported = await importCoseKey(stored.publicKey);
  if (!(await verifySignature(imported, fromB64url(response.signature), signed))) {
    throw new WebAuthnError('The passkey signature is invalid.');
  }
  if ((auth.signCount > 0 || stored.signCount > 0) && auth.signCount <= stored.signCount) {
    throw new WebAuthnError('This passkey reported an old counter; it may have been copied.');
  }
  return { signCount: auth.signCount };
}
