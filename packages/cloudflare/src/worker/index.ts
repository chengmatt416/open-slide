import { DurableObject } from 'cloudflare:workers';
import { durableDb } from './db.ts';
import { isAppPath, SEED_PREFIX, WorkspaceApp } from './workspace.ts';

export interface Env {
  ASSETS: Fetcher;
  WORKSPACE: DurableObjectNamespace<Workspace>;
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

class AccountButton {
  element(element: Element) {
    element.append('<script src="/__auth/account.js" defer></script>', { html: true });
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith(SEED_PREFIX)) return new Response('Not found', { status: 404 });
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

    const res = await env.ASSETS.fetch(request);
    const headers = new Headers(res.headers);
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'same-origin');
    if (!(headers.get('content-type') ?? '').startsWith('text/html')) {
      return new Response(res.body, { status: res.status, headers });
    }
    headers.set('cache-control', 'no-store');
    return new HTMLRewriter()
      .on('body', new AccountButton())
      .transform(new Response(res.body, { status: res.status, headers }));
  },
} satisfies ExportedHandler<Env>;
