import { Buffer } from 'node:buffer';
import type { Connect } from 'vite';

type Listener = (...args: unknown[]) => void;

/**
 * Runs a Connect handler mounted at `prefix` on a web `Request`. Resolves to
 * null when the handler passes the request on with `next()`.
 */
export async function runConnect(
  handler: Connect.NextHandleFunction,
  prefix: string,
  request: Request,
): Promise<Response | null> {
  const url = new URL(request.url);
  const rest = url.pathname.slice(prefix.length) || '/';
  const body =
    request.method === 'GET' || request.method === 'HEAD'
      ? null
      : Buffer.from(await request.arrayBuffer());

  const listeners = new Map<string, Listener[]>();
  let flushed = false;
  const flush = () => {
    if (body && body.length > 0) for (const fn of listeners.get('data') ?? []) fn(body);
    for (const fn of listeners.get('end') ?? []) fn();
  };
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  headers.host ??= url.host;
  const req = {
    url: rest + url.search,
    originalUrl: url.pathname + url.search,
    method: request.method,
    headers,
    socket: { encrypted: url.protocol === 'https:', remoteAddress: '' },
    on(event: string, fn: Listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), fn]);
      if (!flushed && (event === 'data' || event === 'end')) {
        flushed = true;
        queueMicrotask(flush);
      }
      return req;
    },
    destroy() {},
    async *[Symbol.asyncIterator]() {
      if (body && body.length > 0) yield body;
    },
  };

  return await new Promise<Response | null>((resolve, reject) => {
    const outHeaders = new Headers();
    const chunks: Uint8Array[] = [];
    const res = {
      statusCode: 200,
      headersSent: false,
      setHeader(name: string, value: string | number | readonly string[]) {
        outHeaders.set(name, Array.isArray(value) ? value.join(', ') : String(value));
        return res;
      },
      getHeader(name: string) {
        return outHeaders.get(name) ?? undefined;
      },
      removeHeader(name: string) {
        outHeaders.delete(name);
      },
      writeHead(status: number, extra?: Record<string, string | number>) {
        res.statusCode = status;
        for (const [name, value] of Object.entries(extra ?? {})) res.setHeader(name, value);
        return res;
      },
      write(chunk: string | Uint8Array) {
        res.headersSent = true;
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        return true;
      },
      end(chunk?: string | Uint8Array) {
        if (chunk !== undefined) res.write(chunk);
        const status = res.statusCode;
        const payload = status === 204 || status === 304 ? null : Buffer.concat(chunks);
        resolve(new Response(payload, { status, headers: outHeaders }));
        return res;
      },
    };
    const next = (err?: unknown) => (err ? reject(err) : resolve(null));
    try {
      const out = handler(
        req as unknown as Connect.IncomingMessage,
        res as unknown as Parameters<Connect.NextHandleFunction>[1],
        next,
      ) as unknown;
      if (out instanceof Promise) out.catch(reject);
    } catch (err) {
      reject(err);
    }
  });
}
