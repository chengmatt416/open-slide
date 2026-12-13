import { b64url, fromB64url, sha256 } from './crypto.ts';

type Cbor = number | string | Uint8Array | Cbor[] | Map<Cbor, Cbor> | { [key: string]: Cbor };

function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n];
  if (n < 0x100) return [(major << 5) | 24, n];
  if (n < 0x10000) return [(major << 5) | 25, n >> 8, n & 0xff];
  return [(major << 5) | 26, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** Just enough CBOR encoding to play an authenticator in tests. */
export function encodeCbor(value: Cbor): Uint8Array {
  const out: number[] = [];
  const write = (v: Cbor) => {
    if (typeof v === 'number') out.push(...(v >= 0 ? head(0, v) : head(1, -1 - v)));
    else if (typeof v === 'string') {
      const b = new TextEncoder().encode(v);
      out.push(...head(3, b.length), ...b);
    } else if (v instanceof Uint8Array) out.push(...head(2, v.length), ...v);
    else if (Array.isArray(v)) {
      out.push(...head(4, v.length));
      v.forEach(write);
    } else {
      const entries = v instanceof Map ? [...v.entries()] : Object.entries(v);
      out.push(...head(5, entries.length));
      for (const [k, x] of entries) {
        write(k);
        write(x);
      }
    }
  };
  write(value);
  return Uint8Array.from(out);
}

function rawToDer(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    const v = b.slice(i);
    return v[0] & 0x80 ? [0x02, v.length + 1, 0, ...v] : [0x02, v.length, ...v];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}

export type Alg = 'ES256' | 'Ed25519' | 'RS256';

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** A software passkey: makes registration and assertion responses like a browser would. */
export async function softAuthenticator(alg: Alg, opts: { origin: string; rpId: string }) {
  const params =
    alg === 'ES256'
      ? { name: 'ECDSA', namedCurve: 'P-256' }
      : alg === 'RS256'
        ? {
            name: 'RSASSA-PKCS1-v1_5',
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: 'SHA-256',
          }
        : { name: 'Ed25519' };
  const keys = (await crypto.subtle.generateKey(params, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey;
  const cose =
    alg === 'ES256'
      ? new Map<Cbor, Cbor>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, fromB64url(jwk.x as string)],
          [-3, fromB64url(jwk.y as string)],
        ])
      : alg === 'RS256'
        ? new Map<Cbor, Cbor>([
            [1, 3],
            [3, -257],
            [-1, fromB64url(jwk.n as string)],
            [-2, fromB64url(jwk.e as string)],
          ])
        : new Map<Cbor, Cbor>([
            [1, 1],
            [3, -8],
            [-1, 6],
            [-2, fromB64url(jwk.x as string)],
          ]);
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  let counter = 0;

  const authData = async (flags: number, rpId: string, attested: boolean) => {
    const count = new Uint8Array(4);
    new DataView(count.buffer).setUint32(0, counter);
    const parts = [await sha256(rpId), Uint8Array.of(flags), count];
    if (attested) {
      const len = new Uint8Array(2);
      new DataView(len.buffer).setUint16(0, credentialId.length);
      parts.push(new Uint8Array(16), len, credentialId, encodeCbor(cose));
    }
    return concat(...parts);
  };
  const clientData = (type: string, challenge: string, origin: string) =>
    new TextEncoder().encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

  return {
    id: b64url(credentialId),
    set counter(value: number) {
      counter = value;
    },
    async register(challenge: string, o: { origin?: string; rpId?: string; flags?: number } = {}) {
      const attestationObject = encodeCbor({
        fmt: 'none',
        attStmt: new Map(),
        authData: await authData(o.flags ?? 0x45, o.rpId ?? opts.rpId, true),
      });
      return {
        id: b64url(credentialId),
        type: 'public-key',
        response: {
          clientDataJSON: b64url(clientData('webauthn.create', challenge, o.origin ?? opts.origin)),
          attestationObject: b64url(attestationObject),
        },
      };
    },
    async assert(
      challenge: string,
      o: { origin?: string; rpId?: string; flags?: number; userHandle?: string } = {},
    ) {
      const data = await authData(o.flags ?? 0x05, o.rpId ?? opts.rpId, false);
      const client = clientData('webauthn.get', challenge, o.origin ?? opts.origin);
      const signed = concat(data, await sha256(client));
      const algorithm = alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : params.name;
      let signature: Uint8Array = new Uint8Array(
        await crypto.subtle.sign(algorithm, keys.privateKey, signed),
      );
      if (alg === 'ES256') signature = rawToDer(signature);
      return {
        id: b64url(credentialId),
        type: 'public-key',
        response: {
          clientDataJSON: b64url(client),
          authenticatorData: b64url(data),
          signature: b64url(signature),
          userHandle: o.userHandle ? b64url(new TextEncoder().encode(o.userHandle)) : undefined,
        },
      };
    },
  };
}
