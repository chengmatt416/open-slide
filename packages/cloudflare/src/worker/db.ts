export type SqlValue = ArrayBuffer | Uint8Array | string | number | null;
export type Row = Record<string, SqlValue>;

/** The slice of SQLite the workspace uses, so tests can run it on `node:sqlite`. */
export interface Db {
  exec(query: string, ...bindings: SqlValue[]): Row[];
  transaction<T>(fn: () => T): T;
}

export function durableDb(storage: DurableObjectStorage): Db {
  return {
    exec(query, ...bindings) {
      const values = bindings.map((v) =>
        v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v,
      );
      return storage.sql.exec(query, ...values).toArray();
    },
    transaction: (fn) => storage.transactionSync(fn),
  };
}

export function bytes(value: SqlValue | undefined): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new TextEncoder().encode(value == null ? '' : String(value));
}

export function text(value: SqlValue | undefined): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return new TextDecoder().decode(bytes(value));
}

export function int(value: SqlValue | undefined): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}

export function optionalText(value: SqlValue | undefined): string | null {
  return value == null ? null : text(value);
}
