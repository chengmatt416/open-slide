import {
  createHostedApi,
  newRoom,
  nextCurrentView,
  type RoomData,
  storeFs,
} from '@open-slide/core/hosting';
import { Auth, type Caller, cookieName, json } from './auth/routes.ts';
import { AuthStore, type User } from './auth/store.ts';
import { type AppEvent, eventsForChanges } from './changes.ts';
import { DeckCompiler } from './compile.ts';
import { type Db, int, text } from './db.ts';
import { type FileChange, MAX_FILE_BYTES, ROOT, SqlFileStore } from './files.ts';
import { deckEntry, FILE_CSP, fileUrl, hostedRoute } from './hosted.ts';
import { handleMcp, mcpPreflight } from './mcp/server.ts';
import type { CurrentViewReport, ToolContext } from './mcp/tools.ts';
import { OAuth } from './oauth.ts';
import { type BrowserRendering, screenshot } from './screenshot.ts';

export type WorkspaceConfig = {
  name: string;
  setupToken?: string;
  browser?: BrowserRendering;
  assets?: { fetch(request: Request): Promise<Response> };
  fetch?: typeof fetch;
  /** Starts a live session's room; without it, live sessions are off. */
  live?: (id: string, data: RoomData) => Promise<void>;
};

export const LIVE_SETUP =
  'Live sessions need the LIVE Durable Object binding. Run `npx open-slide-cloudflare init` again or see the README.';

export interface SocketHub {
  accept(request: Request, tags: string[]): Response;
  broadcast(message: string): void;
}

const META_SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS current_views (user_id TEXT PRIMARY KEY, view TEXT NOT NULL, updated_at INTEGER NOT NULL)
`;

export const SEED_PREFIX = '/__open-slide-seed/';
const API_PREFIXES = [
  '/__edit',
  '/__comments',
  '/__slides',
  '/__import',
  '/__speakers',
  '/__assets',
  '/__folders',
  '/__notes',
  '/__design',
  '/__svgl',
  '/__gfonts',
];
const SCREENSHOT_TTL = 5 * 60_000;

export const isAppPath = (path: string) =>
  path.startsWith('/__') ||
  path === '/mcp' ||
  path.startsWith('/oauth/') ||
  path.startsWith('/.well-known/');

export class WorkspaceApp {
  readonly files: SqlFileStore;
  readonly auth: Auth;
  readonly oauth: OAuth;
  readonly compiler: DeckCompiler;
  private pending: FileChange[] = [];
  private extraEvents: AppEvent[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private seeding: Promise<void> | null = null;

  constructor(
    private readonly db: Db,
    private readonly sockets: SocketHub,
    private readonly config: WorkspaceConfig,
  ) {
    for (const statement of META_SCHEMA.split(';')) if (statement.trim()) db.exec(statement);
    this.files = new SqlFileStore(db, (changes) => this.queue(changes, []));
    this.auth = new Auth(new AuthStore(db), {
      workspace: config.name,
      setupToken: config.setupToken,
    });
    this.oauth = new OAuth(this.auth);
    this.compiler = new DeckCompiler(this.files, fileUrl);
  }

  async allowsStatic(request: Request): Promise<boolean> {
    return (await this.auth.caller(request, new URL(request.url))) !== null;
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    await this.seed(url);

    const auth = await this.auth.handle(request, url);
    if (auth) return auth;
    const oauth = await this.oauth.handle(request, url);
    if (oauth) return oauth;
    if (url.pathname === '/mcp') return this.mcp(request, url);
    if (url.pathname.startsWith('/__workspace/')) return this.sync(request, url);

    const caller = await this.auth.caller(request, url);
    if (!caller) {
      if (request.headers.get('upgrade')?.toLowerCase() === 'websocket')
        return json(401, { error: 'Sign in first.' });
      return json(401, { error: 'Sign in first.', login: '/__auth/login' });
    }
    const readOnly = caller.session.readOnly;
    if (readOnly && request.method !== 'GET' && request.method !== 'HEAD') {
      return json(403, { error: 'This session can only view.' });
    }

    if (url.pathname === '/__events') return this.events(request, url, caller);
    if (url.pathname === '/__live') return this.startLive(request, url);
    const hosted = hostedRoute(this.files, this.compiler, request, url);
    if (hosted) return hosted;
    if (API_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`))) {
      const res = await this.api(`editor:${caller.user.email}`)(request);
      return res ? sandboxFiles(res) : json(404, { error: 'not found' });
    }
    return json(404, { error: 'not found' });
  }

  api(actor: string): (request: Request) => Promise<Response | null> {
    return createHostedApi({
      root: ROOT,
      fs: storeFs(this.files.view(actor)),
      events: {
        send: (event, data) => this.queue([], [{ event, data }]),
        reload: () => this.queue([], [{ event: 'open-slide:slides-changed' }]),
        slidesChanged: () => this.queue([], [{ event: 'open-slide:slides-changed' }]),
      },
    });
  }

  onSocketMessage(tags: string[], raw: string): void {
    const [userId, mode] = tags;
    if (mode !== 'rw' || raw.length > 20_000) return;
    let message: { event?: unknown; data?: unknown };
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (message.event !== 'open-slide:current') return;
    const previous = this.currentView(userId);
    const next = nextCurrentView(previous as never, message.data as never, 'slides');
    if (!next) return;
    this.db.exec(
      'INSERT OR REPLACE INTO current_views (user_id, view, updated_at) VALUES (?, ?, ?)',
      userId,
      JSON.stringify(next),
      Date.now(),
    );
  }

  currentView(userId: string): CurrentViewReport | null {
    const row = this.db.exec(
      'SELECT view, updated_at FROM current_views WHERE user_id = ?',
      userId,
    )[0];
    if (!row) return null;
    return {
      ...JSON.parse(text(row.view)),
      updatedAt: new Date(int(row.updated_at)).toISOString(),
    };
  }

  private queue(changes: FileChange[], events: AppEvent[]): void {
    this.pending.push(...changes);
    this.extraEvents.push(...events);
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), 30);
  }

  flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const events = [...eventsForChanges(this.pending.splice(0)), ...this.extraEvents.splice(0)];
    const seen = new Set<string>();
    for (const event of events) {
      const message = JSON.stringify(event);
      if (seen.has(message)) continue;
      seen.add(message);
      this.sockets.broadcast(message);
    }
  }

  private events(request: Request, url: URL, caller: Caller): Response {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return json(426, { error: 'Expected a WebSocket.' });
    }
    if (request.headers.get('origin') !== url.origin)
      return json(403, { error: 'Cross-site socket refused.' });
    return this.sockets.accept(request, [caller.user.id, caller.session.readOnly ? 'ro' : 'rw']);
  }

  private async mcp(request: Request, url: URL): Promise<Response> {
    if (request.method === 'OPTIONS') return mcpPreflight();
    const bearer = await this.oauth.bearer(request);
    if (!bearer) return this.oauth.unauthorized(url, request.headers.has('authorization'));
    return handleMcp(request, this.toolContext(url, bearer.user, bearer.clientName));
  }

  toolContext(url: URL, user: User, clientName: string): ToolContext {
    const actor = `mcp:${clientName}`;
    const api = this.api(actor);
    return {
      user,
      actor,
      origin: url.origin,
      files: this.files,
      compiler: this.compiler,
      fetch: this.config.fetch ?? fetch,
      currentView: () => this.currentView(user.id),
      api: async (method, path, body) => {
        const binary = body instanceof Uint8Array;
        const res = await api(
          new Request(new URL(path, url.origin), {
            method,
            headers: {
              origin: url.origin,
              host: url.host,
              ...(body === undefined
                ? {}
                : { 'content-type': binary ? 'application/octet-stream' : 'application/json' }),
            },
            body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
          }),
        );
        if (!res) return { status: 404, data: { error: 'not found' } };
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        return { status: res.status, data };
      },
      screenshot: async ({ slideId, page, step }) => {
        const { token } = await this.auth.store.createSession(user.id, {
          method: 'screenshot',
          agent: actor,
          readOnly: true,
          ttl: SCREENSHOT_TTL,
        });
        return screenshot(
          this.config.browser ?? {},
          {
            origin: url.origin,
            slideId,
            page,
            step,
            cookie: { name: cookieName(url), value: token },
          },
          this.config.fetch ?? fetch,
        );
      },
    };
  }

  private async startLive(request: Request, url: URL): Promise<Response> {
    if (request.method !== 'POST') return json(405, { error: 'method not allowed' });
    if (request.headers.get('origin') !== url.origin) {
      return json(403, { error: 'Cross-site request refused.' });
    }
    if (!this.config.live) return json(501, { error: LIVE_SETUP });
    let body: {
      slideId?: unknown;
      title?: unknown;
      mode?: unknown;
      pageCount?: unknown;
      plan?: unknown;
    };
    try {
      body = await request.json();
    } catch {
      return json(400, { error: 'invalid session' });
    }
    if (typeof body.slideId !== 'string' || !deckEntry(this.files, body.slideId)) {
      return json(404, { error: 'slide not found' });
    }
    const pageCount =
      Number.isInteger(body.pageCount) && (body.pageCount as number) > 0
        ? Math.min(10000, body.pageCount as number)
        : 0;
    const data = newRoom(body.title, body.mode, body.plan, pageCount);
    if (!data) return json(400, { error: 'invalid session' });
    const id = crypto.randomUUID();
    await this.config.live(id, data);
    return json(200, { id, key: data.host });
  }

  private async sync(request: Request, url: URL): Promise<Response> {
    const bearer = await this.oauth.bearer(request);
    const caller = bearer ? null : await this.auth.caller(request, url);
    if (!bearer && (!caller || caller.session.readOnly))
      return this.oauth.unauthorized(url, request.headers.has('authorization'));
    if (!bearer && request.method !== 'GET' && request.headers.get('origin') !== url.origin) {
      return json(403, { error: 'Cross-site request refused.' });
    }
    const actor = bearer ? `cli:${bearer.clientName}` : `editor:${caller?.user.email}`;
    if (url.pathname === '/__workspace/files' && request.method === 'GET') {
      const files = await Promise.all(
        this.files.list('').map(async (f) => ({
          path: f.path,
          size: f.size,
          mtime: f.mtime,
          sha256: await sha256Hex(this.files.get(f.path) as Uint8Array),
        })),
      );
      return json(200, { files });
    }
    const match = url.pathname.match(/^\/__workspace\/files\/(.+)$/);
    const path = match?.[1].split('/').map(decodeURIComponent).join('/');
    if (
      !path ||
      !/^(slides|themes|assets)\//.test(path) ||
      path.split('/').some((p) => p === '..' || p === '')
    ) {
      return json(400, { error: 'Paths must be inside slides/, themes/ or assets/.' });
    }
    if (request.method === 'GET') {
      const data = this.files.get(path);
      return data
        ? new Response(data, { headers: { 'content-type': 'application/octet-stream' } })
        : json(404, { error: 'not found' });
    }
    if (request.method === 'PUT') {
      const data = new Uint8Array(await request.arrayBuffer());
      if (data.length > MAX_FILE_BYTES) return json(413, { error: 'Files can be up to 25 MB.' });
      this.files.put(path, data, actor);
      return json(200, { ok: true });
    }
    if (request.method === 'DELETE') {
      if (this.files.info(path)) this.files.delete([path], actor);
      return json(200, { ok: true });
    }
    return json(405, { error: 'method not allowed' });
  }

  private seed(url: URL): Promise<void> {
    if (!this.config.assets) return Promise.resolve();
    this.seeding ??= (async () => {
      const done = this.db.exec("SELECT 1 FROM meta WHERE key = 'seeded'").length > 0;
      if (done) return;
      if (this.files.isEmpty()) {
        const assets = this.config.assets as NonNullable<WorkspaceConfig['assets']>;
        const manifest = await assets.fetch(
          new Request(new URL(`${SEED_PREFIX}manifest.json`, url.origin)),
        );
        if (manifest.ok) {
          const { files } = (await manifest.json()) as { files: { path: string; key: string }[] };
          for (const { path, key } of files) {
            if (!/^(slides|themes|assets)\//.test(path) || path.split('/').includes('..')) continue;
            if (!/^\d+$/.test(key)) continue;
            const res = await assets.fetch(
              new Request(new URL(`${SEED_PREFIX}${key}`, url.origin)),
            );
            if (res.ok) this.files.put(path, new Uint8Array(await res.arrayBuffer()), 'seed');
          }
        }
      }
      this.db.exec(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', ?)",
        String(Date.now()),
      );
    })().catch((err) => {
      console.error('open-slide: seeding the workspace failed', err);
      this.seeding = null;
    });
    return this.seeding;
  }
}

/** Uploaded files open with the same sandbox as `/__hosted/files`. */
function sandboxFiles(res: Response): Response {
  const type = res.headers.get('content-type') ?? '';
  if (type.startsWith('application/json')) return res;
  const headers = new Headers(res.headers);
  headers.set('content-security-policy', FILE_CSP);
  headers.set('x-content-type-options', 'nosniff');
  return new Response(res.body, { status: res.status, headers });
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}
