import { DatabaseSync } from 'node:sqlite';
import type { Db, Row, SqlValue } from './db.ts';
import { WorkspaceApp, type WorkspaceConfig } from './workspace.ts';

/** The workspace's SQL on `node:sqlite`, as a Durable Object would run it. */
export function memoryDb(): Db {
  const db = new DatabaseSync(':memory:');
  return {
    exec(query: string, ...bindings: SqlValue[]): Row[] {
      const statement = db.prepare(query);
      const values = bindings.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v));
      if (statement.columns().length > 0) return statement.all(...values) as Row[];
      statement.run(...values);
      return [];
    },
    transaction<T>(fn: () => T): T {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export function testWorkspace(config: Partial<WorkspaceConfig> = {}) {
  const messages: { event: string; data?: unknown }[] = [];
  const sockets: string[][] = [];
  const app = new WorkspaceApp(
    memoryDb(),
    {
      accept: (_request, tags) => {
        sockets.push(tags);
        return new Response(null, { status: 200, headers: { 'x-socket': tags.join(',') } });
      },
      broadcast: (message) => messages.push(JSON.parse(message)),
    },
    { name: 'Test decks', setupToken: 'setup-secret-token', ...config },
  );
  return { app, messages, sockets };
}
