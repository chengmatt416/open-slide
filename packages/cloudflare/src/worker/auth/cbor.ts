export type CborValue =
  | number
  | bigint
  | string
  | boolean
  | null
  | undefined
  | Uint8Array
  | CborValue[]
  | Map<CborValue, CborValue>;

/** Decodes one CBOR item (RFC 8949), as WebAuthn uses it; returns where it ended. */
export function decodeCbor(data: Uint8Array, start = 0): { value: CborValue; end: number } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = start;

  const need = (n: number) => {
    if (pos + n > data.length) throw new Error('CBOR: unexpected end of data');
  };
  const readLength = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      need(1);
      return data[pos++];
    }
    if (info === 25) {
      need(2);
      const v = view.getUint16(pos);
      pos += 2;
      return v;
    }
    if (info === 26) {
      need(4);
      const v = view.getUint32(pos);
      pos += 4;
      return v;
    }
    if (info === 27) {
      need(8);
      const v = view.getBigUint64(pos);
      pos += 8;
      if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('CBOR: length too large');
      return Number(v);
    }
    throw new Error('CBOR: indefinite lengths are not supported');
  };

  const item = (depth: number): CborValue => {
    if (depth > 16) throw new Error('CBOR: nested too deeply');
    need(1);
    const initial = data[pos++];
    const major = initial >> 5;
    const info = initial & 0x1f;
    switch (major) {
      case 0:
        return readLength(info);
      case 1:
        return -1 - readLength(info);
      case 2: {
        const length = readLength(info);
        need(length);
        const out = data.slice(pos, pos + length);
        pos += length;
        return out;
      }
      case 3: {
        const length = readLength(info);
        need(length);
        const out = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(
          data.subarray(pos, pos + length),
        );
        pos += length;
        return out;
      }
      case 4: {
        const length = readLength(info);
        const out: CborValue[] = [];
        for (let i = 0; i < length; i++) out.push(item(depth + 1));
        return out;
      }
      case 5: {
        const length = readLength(info);
        const out = new Map<CborValue, CborValue>();
        for (let i = 0; i < length; i++) {
          const key = item(depth + 1);
          out.set(key, item(depth + 1));
        }
        return out;
      }
      case 6:
        readLength(info);
        return item(depth + 1);
      default:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        if (info === 23) return undefined;
        throw new Error('CBOR: unsupported simple value');
    }
  };

  const value = item(0);
  return { value, end: pos };
}
