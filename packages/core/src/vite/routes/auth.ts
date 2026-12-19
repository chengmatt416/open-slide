import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ViteDevServer } from 'vite';
import { json } from './context.ts';

/** Set to a deployed Worker's URL to sign in through it while developing; unset, the dev server signs you in as a local admin. */
const REMOTE_AUTH_ORIGIN = process.env.OPEN_SLIDE_AUTH_ORIGIN?.replace(/\/+$/, '') || '';
const LOCAL_USER = { email: 'local@localhost', role: 'admin', name: 'Local' } as const;

async function proxyAuthJson(req: IncomingMessage, res: ServerResponse, path: string) {
  try {
    const headers: Record<string, string> = {};
    if (req.headers.cookie) headers.Cookie = req.headers.cookie;
    if (req.headers.authorization) headers.Authorization = String(req.headers.authorization);
    if (req.headers['content-type']) headers['Content-Type'] = String(req.headers['content-type']);

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

    const upstream = await fetch(`${REMOTE_AUTH_ORIGIN}${path}`, {
      method: req.method || 'GET',
      headers,
      body:
        req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' ? body : undefined,
    });

    const setCookie = upstream.headers.get('set-cookie');
    if (setCookie) {
      res.setHeader('set-cookie', setCookie.replace(/;\s*Secure/gi, ''));
    }

    const text = await upstream.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { error: text };
    }
    json(res, upstream.status, parsed);
  } catch (err) {
    json(res, 502, { error: (err as Error).message || 'Auth upstream unavailable' });
  }
}

export function registerAuthRoutes(server: ViteDevServer): void {
  if (!REMOTE_AUTH_ORIGIN) {
    registerLocalAuthRoutes(server);
    return;
  }
  const handleSsoRedirect = (req: IncomingMessage, res: ServerResponse) => {
    const host = req.headers.host || 'localhost:5173';
    const reqUrl = new URL(req.url || '/', `http://${host}`);
    const returnTo = reqUrl.searchParams.get('return_to') || `http://${host}/`;
    const target = new URL('/auth/sso/login', REMOTE_AUTH_ORIGIN);
    target.searchParams.set('return_to', returnTo);
    res.statusCode = 302;
    res.setHeader('Location', target.toString());
    res.end();
  };

  server.middlewares.use('/auth/sso/login', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    handleSsoRedirect(req, res);
  });

  server.middlewares.use('/api/auth/sso/login', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    handleSsoRedirect(req, res);
  });

  server.middlewares.use('/api/auth/me', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    void proxyAuthJson(req, res, '/api/auth/me');
  });

  server.middlewares.use('/api/auth/config', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    void proxyAuthJson(req, res, '/api/auth/config');
  });

  server.middlewares.use('/api/auth/logout', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'POST') return next();
    res.setHeader('set-cookie', 'os_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    json(res, 200, { ok: true });
  });

  server.middlewares.use('/api/auth/invites', (req, res, next) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'POST') return next();
    void proxyAuthJson(req, res, '/api/auth/invites');
  });

  server.middlewares.use('/api/auth/mcp-token', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'POST') return next();
    void proxyAuthJson(req, res, '/api/auth/mcp-token');
  });
}

function registerLocalAuthRoutes(server: ViteDevServer): void {
  server.middlewares.use('/api/auth/me', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    json(res, 200, { user: LOCAL_USER });
  });
  server.middlewares.use('/api/auth/config', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    json(res, 200, { sso: null, passwordSignIn: false, contact: null });
  });
  server.middlewares.use('/api/auth/logout', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'POST') return next();
    json(res, 200, { ok: true });
  });
  server.middlewares.use('/api/auth/invites', (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    json(res, 200, { invites: [] });
  });
}
