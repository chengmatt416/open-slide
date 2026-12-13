import { DurableObject } from 'cloudflare:workers';
import type { RoomData } from '@open-slide/core/hosting';
import { durableDb } from './db.ts';
import { LiveHost, type LiveSocket } from './live.ts';
import { isAppPath, SEED_PREFIX, WorkspaceApp } from './workspace.ts';

export interface Env {
  ASSETS: Fetcher;
  WORKSPACE: DurableObjectNamespace<Workspace>;
  LIVE?: DurableObjectNamespace<LiveSession>;
  OPEN_SLIDE_NAME?: string;
  OPEN_SLIDE_SETUP_TOKEN?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
}

export class Workspace extends DurableObject<Env> {
  private readonly app: WorkspaceApp;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.app = new WorkspaceApp(
      durableDb(ctx.storage),
      {
        accept: (_request, tags) => {
          const pair = new WebSocketPair();
          ctx.acceptWebSocket(pair[1], tags);
          return new Response(null, { status: 101, webSocket: pair[0] });
        },
        broadcast: (message) => {
          for (const socket of ctx.getWebSockets()) {
            try {
              socket.send(message);
            } catch {}
          }
        },
      },
      {
        name: env.OPEN_SLIDE_NAME || 'open-slide',
        setupToken: env.OPEN_SLIDE_SETUP_TOKEN,
        browser: { accountId: env.CLOUDFLARE_ACCOUNT_ID, apiToken: env.CLOUDFLARE_API_TOKEN },
        assets: env.ASSETS,
        live: env.LIVE
          ? (id, data) =>
              (env.LIVE as DurableObjectNamespace<LiveSession>).getByName(id).start(data)
          : undefined,
      },
    );
  }

  fetch(request: Request): Promise<Response> {
    return this.app.handle(request);
  }

  allowsStatic(url: string, cookie: string): Promise<boolean> {
    return this.app.allowsStatic(new Request(url, { headers: { cookie } }));
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message === 'string') this.app.onSocketMessage(this.ctx.getTags(socket), message);
  }

  webSocketClose(socket: WebSocket, code: number, reason: string): void {
    try {
      socket.close(code, reason);
    } catch {}
  }
}

export class LiveSession extends DurableObject<Env> {
  private readonly host: LiveHost;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.host = new LiveHost({
      load: () => ctx.storage.get<RoomData>('room'),
      save: (data) => ctx.storage.put('room', data),
      clear: () => ctx.storage.deleteAll(),
    });
    ctx.blockConcurrencyWhile(() => this.host.restore());
  }

  async start(data: RoomData): Promise<void> {
    await this.host.start(data);
    await this.ctx.storage.setAlarm(data.expires);
  }

  fetch(request: Request): Response {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket.', { status: 426 });
    }
    const pair = new WebSocketPair();
    this.host.connect(pair[1] as unknown as LiveSocket);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  alarm(): void {
    this.host.end();
  }
}

const ROOM_ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LIVE_SOCKET = new RegExp(`^/__live/(${ROOM_ID})$`);
const LIVE_PAGE = new RegExp(`^/live/${ROOM_ID}/?$`);

class AccountButton {
  element(element: Element) {
    element.append('<script src="/__auth/account.js" defer></script>', { html: true });
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith(SEED_PREFIX)) return new Response('Not found', { status: 404 });

    // The audience joins without an account: the room link is the invitation.
    const room = url.pathname.match(LIVE_SOCKET)?.[1];
    if (room) {
      if (!env.LIVE) return new Response('Not found', { status: 404 });
      if (request.headers.get('origin') !== url.origin)
        return new Response('Forbidden', { status: 403 });
      return env.LIVE.getByName(room).fetch(request);
    }
    if (LIVE_PAGE.test(url.pathname) || url.pathname.startsWith('/assets/')) {
      return withHeaders(await env.ASSETS.fetch(request));
    }

    const workspace = env.WORKSPACE.get(env.WORKSPACE.idFromName('workspace'));
    if (isAppPath(url.pathname)) return workspace.fetch(request);

    if (!(await workspace.allowsStatic(request.url, request.headers.get('cookie') ?? ''))) {
      if (request.method === 'GET' && (request.headers.get('accept') ?? '').includes('text/html')) {
        const login = new URL('/__auth/login', url);
        login.searchParams.set('next', url.pathname + url.search);
        return Response.redirect(login.toString(), 302);
      }
      return new Response('Sign in first.', { status: 401 });
    }

    const res = withHeaders(await env.ASSETS.fetch(request));
    if (!(res.headers.get('content-type') ?? '').startsWith('text/html')) return res;
    return new HTMLRewriter().on('body', new AccountButton()).transform(res);
  },
} satisfies ExportedHandler<Env>;

function withHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'same-origin');
  if ((headers.get('content-type') ?? '').startsWith('text/html'))
    headers.set('cache-control', 'no-store');
  return new Response(res.body, { status: res.status, headers });
}
