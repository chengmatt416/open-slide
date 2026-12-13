import { describe, expect, it } from 'vitest';
import { b64url, fromB64url, sha256 } from './auth/crypto.ts';
import { softAuthenticator } from './auth/test-authenticator.ts';
import { testWorkspace } from './test-utils.ts';
import type { WorkspaceApp } from './workspace.ts';

const ORIGIN = 'https://decks.example';
const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

// biome-ignore lint/suspicious/noExplicitAny: the assertions check these response bodies
type Json = Record<string, any>;

function browser(app: WorkspaceApp, agent = CHROME_MAC) {
  let cookie = '';
  const send = async (
    method: string,
    path: string,
    payload?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const body = payload ?? (method === 'GET' ? undefined : {});
    const res = await app.handle(
      new Request(ORIGIN + path, {
        method,
        headers: {
          origin: ORIGIN,
          'user-agent': agent,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    return res;
  };
  return {
    send,
    async json(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
      const res = await send(method, path, body, headers);
      return { status: res.status, body: (await res.json().catch(() => ({}))) as Json, res };
    },
    get cookie() {
      return cookie;
    },
  };
}

async function owner(app: WorkspaceApp) {
  const b = browser(app);
  const res = await b.json('POST', '/__auth/setup/password', {
    token: 'setup-secret-token',
    name: 'Ada Lovelace',
    email: 'Ada@Example.com',
    password: 'analytical-engine',
  });
  expect(res.status).toBe(200);
  return b;
}

function mcpClient(app: WorkspaceApp, token: string) {
  let id = 0;
  const rpc = async (method: string, params?: unknown) => {
    const res = await app.handle(
      new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      }),
    );
    return { status: res.status, body: (await res.json().catch(() => null)) as Json, res };
  };
  const call = async (name: string, args: Json = {}) => {
    const { body } = await rpc('tools/call', { name, arguments: args });
    if (body.error) throw new Error(body.error.message);
    const text = body.result.content
      .filter((c: Json) => c.type === 'text')
      .map((c: Json) => c.text)
      .join('\n');
    return { text, isError: body.result.isError === true, content: body.result.content as Json[] };
  };
  return { rpc, call };
}

async function connectMcp(app: WorkspaceApp, user: ReturnType<typeof browser>) {
  const registered = (await (
    await app.handle(
      new Request(`${ORIGIN}/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Claude',
          redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
        }),
      }),
    )
  ).json()) as Json;
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await sha256(verifier));
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: registered.client_id,
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'xyz',
    resource: `${ORIGIN}/mcp`,
  });
  const consent = await user.send('GET', `/oauth/authorize?${query}`);
  expect(consent.status).toBe(200);
  expect(await consent.text()).toContain('Connect Claude?');
  const decision = await user.json('POST', '/oauth/authorize', {
    request: `?${query}`,
    approve: true,
  });
  const redirect = new URL(decision.body.next);
  expect(redirect.origin + redirect.pathname).toBe('https://claude.ai/api/mcp/auth_callback');
  expect(redirect.searchParams.get('state')).toBe('xyz');
  const exchange = async (form: Record<string, string>) =>
    app.handle(
      new Request(`${ORIGIN}/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form),
      }),
    );
  const tokens = (await (
    await exchange({
      grant_type: 'authorization_code',
      code: redirect.searchParams.get('code') as string,
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      client_id: registered.client_id,
      code_verifier: verifier,
    })
  ).json()) as Json;
  expect(tokens.token_type).toBe('Bearer');
  return { tokens, clientId: registered.client_id as string, exchange };
}

describe('sign-in', () => {
  it('sets up the owner with the setup token, then keeps everything else behind sign-in', async () => {
    const { app } = testWorkspace();
    const visitor = browser(app);
    const login = await visitor.send('GET', '/__auth/login');
    expect(login.headers.get('location')).toBe(`${ORIGIN}/__auth/setup`);
    expect((await visitor.json('GET', '/__hosted/slides')).status).toBe(401);
    const wrong = await visitor.json('POST', '/__auth/setup/password', {
      token: 'guess',
      name: 'Eve',
      email: 'eve@example.com',
      password: 'long enough password',
    });
    expect(wrong).toMatchObject({ status: 403, body: { error: 'That setup token is wrong.' } });

    const ada = await owner(app);
    expect(ada.cookie).toMatch(/^__Host-osd_session=/);
    expect((await ada.json('GET', '/__hosted/slides')).body).toEqual({ slides: [] });
    expect((await ada.json('GET', '/__auth/me')).body.user).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      role: 'owner',
    });
    const again = await browser(app).json('POST', '/__auth/setup/password', {
      token: 'setup-secret-token',
      name: 'Mallory',
      email: 'm@example.com',
      password: 'long enough password',
    });
    expect(again.status).toBe(409);
  });

  it('signs in with a password, and slows down guessing', async () => {
    const { app } = testWorkspace();
    await owner(app);
    const laptop = browser(app);
    const ok = await laptop.json('POST', '/__auth/password/login', {
      email: 'ada@example.com',
      password: 'analytical-engine',
      next: '/s/intro',
    });
    expect(ok).toMatchObject({ status: 200, body: { next: '/s/intro' } });
    const evil = await laptop.json('POST', '/__auth/password/login', {
      email: 'ada@example.com',
      password: 'analytical-engine',
      next: '//evil.example',
    });
    expect(evil.body.next).toBe('/');

    const attacker = browser(app);
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      statuses.push(
        (
          await attacker.json('POST', '/__auth/password/login', {
            email: 'ada@example.com',
            password: `guess-${i}`,
          })
        ).status,
      );
    }
    expect(statuses.slice(0, 8)).toEqual(Array(8).fill(401));
    expect(statuses.at(-1)).toBe(429);
  });

  it('creates an account with a passkey and signs in with it', async () => {
    const { app } = testWorkspace();
    const device = await softAuthenticator('ES256', { origin: ORIGIN, rpId: 'decks.example' });
    const phone = browser(app, SAFARI_IPHONE);
    const begin = await phone.json('POST', '/__auth/setup/passkey/options', {
      token: 'setup-secret-token',
      name: 'Grace',
      email: 'grace@example.com',
    });
    expect(begin.body.options.authenticatorSelection.userVerification).toBe('required');
    const credential = await device.register(begin.body.options.challenge);
    const done = await phone.json('POST', '/__auth/setup/passkey/verify', {
      id: begin.body.id,
      credential,
    });
    expect(done.status).toBe(200);
    const userId = new TextDecoder().decode(fromB64url(begin.body.options.user.id));

    const later = browser(app);
    const options = await later.json('POST', '/__auth/passkey/login/options');
    device.counter = 1;
    const assertion = await device.assert(options.body.options.challenge, { userHandle: userId });
    const signed = await later.json('POST', '/__auth/passkey/login/verify', {
      id: options.body.id,
      credential: assertion,
    });
    expect(signed.status).toBe(200);
    expect((await later.json('GET', '/__auth/me')).body.user.email).toBe('grace@example.com');

    const replay = await browser(app).json('POST', '/__auth/passkey/login/verify', {
      id: options.body.id,
      credential: assertion,
    });
    expect(replay.status).toBe(400);
    const account = await (await later.send('GET', '/__auth/account')).text();
    expect(account).toContain('Safari on iPhone');
  });

  it('signs a computer in by approving its QR code on a signed-in phone', async () => {
    const { app } = testWorkspace();
    const phone = await owner(app);
    const laptop = browser(app);
    const start = await laptop.json('POST', '/__auth/qr/start');
    expect(start.body.svg).toMatch(/^<svg/);
    expect(start.body.code).toMatch(/^\d{6}$/);
    const poll = () =>
      laptop.json('POST', '/__auth/qr/poll', {
        id: start.body.id,
        secret: start.body.secret,
        next: '/s/intro',
      });
    expect((await poll()).body.status).toBe('pending');

    const page = await (await phone.send('GET', `/__auth/approve?l=${start.body.id}`)).text();
    expect(page).toContain(start.body.code);
    expect(page).toContain('Chrome on macOS');
    expect(
      (await phone.json('POST', '/__auth/qr/approve', { id: start.body.id, approve: true })).status,
    ).toBe(200);

    const thief = await browser(app).json('POST', '/__auth/qr/poll', {
      id: start.body.id,
      secret: 'wrong',
    });
    expect(thief.status).toBe(403);
    const approved = await poll();
    expect(approved.body).toEqual({ next: '/s/intro', status: 'approved' });
    expect(laptop.cookie).toMatch(/^__Host-osd_session=/);
    expect((await poll()).body.status).toBe('expired');
  });

  it('signs a phone in from a signed-in computer once the codes are confirmed', async () => {
    const { app } = testWorkspace();
    const laptop = await owner(app);
    const start = await laptop.json('POST', '/__auth/link/start');
    const [id, secret] = new URL(start.body.url).hash.slice(1).split('.');
    expect(id).toBe(start.body.id);

    const phone = browser(app, SAFARI_IPHONE);
    const claim = await phone.json('POST', '/__auth/link/claim', { id, secret });
    expect(claim.body.code).toMatch(/^\d{6}$/);
    expect((await browser(app).json('POST', '/__auth/link/claim', { id, secret })).status).toBe(
      410,
    );

    const status = await laptop.json('POST', '/__auth/link/status', { id });
    expect(status.body).toEqual({
      status: 'claimed',
      code: claim.body.code,
      agent: 'Safari on iPhone',
    });
    const poll = () => phone.json('POST', '/__auth/link/poll', { id, claim: claim.body.claim });
    expect((await poll()).body.status).toBe('pending');
    await laptop.json('POST', '/__auth/link/approve', { id, approve: true });
    expect((await poll()).body.status).toBe('approved');
    expect((await phone.json('GET', '/__auth/me')).body.user.email).toBe('ada@example.com');
  });

  it('invites editors, who can edit but not manage members', async () => {
    const { app } = testWorkspace();
    const ada = await owner(app);
    const invite = await ada.json('POST', '/__auth/members/invite', {
      email: 'bob@example.com',
      role: 'editor',
    });
    const token = new URL(invite.body.url).hash.slice(1);
    const bob = browser(app);
    expect((await bob.json('POST', '/__auth/invite/info', { token })).body).toEqual({
      email: 'bob@example.com',
      role: 'editor',
    });
    const wrongEmail = await bob.json('POST', '/__auth/invite/password', {
      token,
      name: 'Bob',
      email: 'x@example.com',
      password: 'bobs password!',
    });
    expect(wrongEmail.status).toBe(400);
    const joined = await bob.json('POST', '/__auth/invite/password', {
      token,
      name: 'Bob',
      email: 'bob@example.com',
      password: 'bobs password!',
    });
    expect(joined.status).toBe(200);
    expect((await bob.json('POST', '/__slides')).status).toBe(200);
    expect((await bob.json('POST', '/__auth/members/invite', {})).status).toBe(403);
    expect(
      (
        await browser(app).json('POST', '/__auth/invite/password', {
          token,
          name: 'Eve',
          email: 'bob@example.com',
          password: 'whatever pass',
        })
      ).status,
    ).toBe(410);
  });

  it('refuses cross-site requests and sockets', async () => {
    const { app } = testWorkspace();
    const ada = await owner(app);
    const evil = { origin: 'https://evil.example' };
    expect((await ada.json('POST', '/__auth/tokens/create', { name: 'x' }, evil)).status).toBe(403);
    expect((await ada.json('POST', '/__slides', {}, evil)).status).toBe(403);
    expect(
      (await ada.json('GET', '/__events', undefined, { upgrade: 'websocket', ...evil })).status,
    ).toBe(403);
  });
});

describe('MCP', () => {
  it('connects a chat app with OAuth, then edits decks through tools', async () => {
    const { app, messages } = testWorkspace();
    const ada = await owner(app);

    const anonymous = await app.handle(
      new Request(`${ORIGIN}/mcp`, { method: 'POST', body: '{}' }),
    );
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('www-authenticate')).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
    );
    const metadata = (await (
      await app.handle(new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`))
    ).json()) as Json;
    expect(metadata.authorization_servers).toEqual([ORIGIN]);

    const evilClient = await app.handle(
      new Request(`${ORIGIN}/oauth/register`, {
        method: 'POST',
        body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }),
      }),
    );
    expect(evilClient.status).toBe(400);

    const { tokens, clientId, exchange } = await connectMcp(app, ada);
    const mcp = mcpClient(app, tokens.access_token);
    const init = await mcp.rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test' },
    });
    expect(init.body.result.protocolVersion).toBe('2025-06-18');
    const names = (await mcp.rpc('tools/list')).body.result.tools.map((t: Json) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'guide',
        'get_current_view',
        'read_file',
        'write_file',
        'edit_file',
        'glob',
        'grep',
        'check_deck',
        'screenshot',
      ]),
    );

    const deck = `import type { Page } from '@open-slide/core';

export const meta = { title: 'Q3 review' };

const Cover: Page = () => (
  <div style={{ padding: 120 }}>
    <h1>Q3 review</h1>
  </div>
);

export default [Cover] satisfies Page[];
`;
    const created = await mcp.call('write_file', { path: 'slides/q3/index.tsx', content: deck });
    expect(created.text).toMatch(/Created slides\/q3\/index.tsx[\s\S]*compiles/);
    app.flush();
    expect(messages).toContainEqual({ event: 'open-slide:slides-changed' });

    const edited = await mcp.call('edit_file', {
      path: 'slides/q3/index.tsx',
      old_string: '<h1>Q3 review</h1>',
      new_string: '<h1>Q3 in review</h1>',
    });
    expect(edited.text).toContain('Q3 in review');
    app.flush();
    expect(messages).toContainEqual({
      event: 'open-slide:slide-changed',
      data: { slideIds: ['q3'] },
    });

    const ambiguous = await mcp.call('edit_file', {
      path: 'slides/q3/index.tsx',
      old_string: 'Q3',
      new_string: 'Q4',
    });
    expect(ambiguous).toMatchObject({ isError: true });
    expect(ambiguous.text).toMatch(/matches \d+ places/);

    const broken = await mcp.call('edit_file', {
      path: 'slides/q3/index.tsx',
      old_string: '</h1>',
      new_string: '</h1>{',
    });
    expect(broken.text).toMatch(/no longer compiles/);
    expect((await mcp.call('check_deck', { slide_id: 'q3' })).isError).toBe(true);
    const history = await mcp.call('file_history', { path: 'slides/q3/index.tsx' });
    expect(history.text).toContain('changed by mcp:Claude');
    const revision = Number(history.text.match(/#(\d+)/)?.[1]);
    expect(
      (await mcp.call('restore_file', { path: 'slides/q3/index.tsx', revision_id: revision })).text,
    ).toMatch(/compiles/);

    expect(
      (await mcp.call('read_file', { path: 'slides/q3/index.tsx', offset: 7, limit: 1 })).text,
    ).toMatch(/^ {5}7\t {4}<h1>Q3 in review<\/h1>\n… \d+ more line\(s\); read on with offset 8\.$/);
    expect((await mcp.call('glob', { pattern: 'slides/**/*.tsx' })).text).toBe(
      'slides/q3/index.tsx',
    );
    expect((await mcp.call('grep', { pattern: 'review', output_mode: 'content' })).text).toContain(
      'slides/q3/index.tsx:7:',
    );
    expect((await mcp.call('read_file', { path: '../secrets' })).isError).toBe(true);
    const decks = JSON.parse((await mcp.call('list_decks')).text);
    expect(decks[0]).toMatchObject({ id: 'q3', title: 'Q3 review', url: `${ORIGIN}/s/q3` });
    expect((await mcp.call('guide')).text).toContain('Working in a hosted open-slide workspace');

    const png = b64url(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10))
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    const asset = await mcp.call('import_asset', { to: 'slides/q3/assets/logo.png', base64: png });
    expect(asset.text).toContain("import logo from './assets/logo.png';");
    expect(
      (await mcp.call('read_file', { path: 'slides/q3/assets/logo.png' })).content[1],
    ).toMatchObject({ type: 'image', mimeType: 'image/png' });
    const copy = await mcp.call('manage_deck', {
      action: 'duplicate',
      slide_id: 'q3',
      new_id: 'q3-copy',
    });
    expect(copy.text).toContain('q3-copy');

    const refreshed = (await (
      await exchange({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: clientId,
      })
    ).json()) as Json;
    expect(refreshed.access_token).not.toBe(tokens.access_token);
    const reused = await exchange({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(reused.status).toBe(400);
    expect((await mcp.rpc('ping')).status).toBe(401);
    expect((await mcpClient(app, refreshed.access_token).rpc('ping')).body.result).toEqual({});

    const account = await (await ada.send('GET', '/__auth/account')).text();
    expect(account).toContain('Claude');
    await ada.json('POST', '/__auth/apps/revoke', { clientId });
    expect((await mcpClient(app, refreshed.access_token).rpc('ping')).status).toBe(401);
  });

  it('tells the agent what the user has open', async () => {
    const { app, sockets } = testWorkspace();
    const ada = await owner(app);
    const socket = await ada.send('GET', '/__events', undefined, { upgrade: 'websocket' });
    expect(socket.status).toBe(200);
    const created = await ada.json('POST', '/__auth/tokens/create', { name: 'Desktop app' });
    const mcp = mcpClient(app, created.body.secret);
    expect((await mcp.call('get_current_view')).text).toMatch(/no deck open/);

    app.onSocketMessage(
      sockets[0],
      JSON.stringify({
        event: 'open-slide:current',
        data: { slideId: 'q3', pageIndex: 1, totalPages: 4, slideTitle: 'Q3' },
      }),
    );
    app.onSocketMessage(
      [sockets[0][0], 'ro'],
      JSON.stringify({ event: 'open-slide:current', data: { slideId: 'other' } }),
    );
    const view = JSON.parse((await mcp.call('get_current_view')).text);
    expect(view).toMatchObject({
      slideId: 'q3',
      pageNumber: 2,
      totalPages: 4,
      pagePath: 'slides/q3/index.tsx',
      url: `${ORIGIN}/s/q3?p=2`,
    });
  });

  it('screenshots a page through Browser Rendering with a view-only session', async () => {
    const requests: Json[] = [];
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff);
    const { app } = testWorkspace({
      browser: { accountId: 'acct', apiToken: 'api-token' },
      fetch: async (input, init) => {
        requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
        return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } });
      },
    });
    const ada = await owner(app);
    const pat = (await ada.json('POST', '/__auth/tokens/create', { name: 'cli' })).body.secret;
    const mcp = mcpClient(app, pat);
    await mcp.call('write_file', {
      path: 'slides/q3/index.tsx',
      content: 'export default [() => <h1>Hi</h1>];',
    });
    const shot = await mcp.call('screenshot', { slide_id: 'q3', page: 1 });
    expect(shot.content[1]).toEqual({ type: 'image', data: '/9j/', mimeType: 'image/jpeg' });
    expect(requests[0].url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acct/browser-rendering/screenshot',
    );
    expect(requests[0].body.url).toBe(`${ORIGIN}/s/q3/preview?p=1`);

    const cookie = `${requests[0].body.cookies[0].name}=${requests[0].body.cookies[0].value}`;
    const viewer = (method: string, path: string) =>
      app.handle(
        new Request(ORIGIN + path, {
          method,
          headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
          body: method === 'GET' ? undefined : '{}',
        }),
      );
    expect((await viewer('GET', '/__hosted/slides')).status).toBe(200);
    expect((await viewer('POST', '/__slides')).status).toBe(403);
    expect(await (await ada.send('GET', '/__auth/account')).text()).not.toContain('mcp:cli');

    const { app: bare } = testWorkspace();
    const b = await owner(bare);
    const bareMcp = mcpClient(
      bare,
      (await b.json('POST', '/__auth/tokens/create', { name: 'x' })).body.secret,
    );
    await bareMcp.call('write_file', {
      path: 'slides/q3/index.tsx',
      content: 'export default [];',
    });
    const missing = await bareMcp.call('screenshot', { slide_id: 'q3' });
    expect(missing).toMatchObject({ isError: true });
    expect(missing.text).toContain('CLOUDFLARE_API_TOKEN');
  });
});

describe('live sessions', () => {
  it('starts a room for a deck, only for signed-in editors', async () => {
    const started: [string, Json][] = [];
    const { app } = testWorkspace({
      live: async (id, data) => {
        started.push([id, data as Json]);
      },
    });
    const ada = await owner(app);
    app.files.put('slides/q3/index.tsx', new TextEncoder().encode('export default [];'), 'test');
    const res = await ada.json('POST', '/__live', {
      slideId: 'q3',
      title: 'Q3',
      mode: 'both',
      pageCount: 4,
    });
    expect(res.status).toBe(200);
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(started[0][0]).toBe(res.body.id);
    expect(started[0][1]).toMatchObject({ title: 'Q3', mode: 'both', host: res.body.key });
    expect((await ada.json('POST', '/__live', { slideId: 'nope', mode: 'qa' })).status).toBe(404);
    expect((await browser(app).json('POST', '/__live', { slideId: 'q3', mode: 'qa' })).status).toBe(
      401,
    );

    const { app: off } = testWorkspace();
    const b = await owner(off);
    off.files.put('slides/q3/index.tsx', new TextEncoder().encode('export default [];'), 'test');
    const disabled = await b.json('POST', '/__live', { slideId: 'q3', mode: 'qa' });
    expect(disabled.status).toBe(501);
    expect(disabled.body.error).toContain('LIVE');
  });
});

describe('workspace files', () => {
  it('seeds a new workspace from the build once', async () => {
    const seed: Record<string, string> = {
      '/__open-slide-seed/manifest.json': JSON.stringify({
        files: [
          { path: 'slides/intro/index.tsx', key: '0' },
          { path: 'slides/.folders.json', key: '1' },
          { path: '../escape', key: '2' },
        ],
      }),
      '/__open-slide-seed/0': 'export default [];',
      '/__open-slide-seed/1': '{"folders":[],"assignments":{}}',
    };
    const assets = {
      fetch: async (request: Request) => {
        const body = seed[new URL(request.url).pathname];
        return body ? new Response(body) : new Response('missing', { status: 404 });
      },
    };
    const { app } = testWorkspace({ assets });
    const ada = await owner(app);
    expect(app.files.list('').map((f) => f.path)).toEqual([
      'slides/.folders.json',
      'slides/intro/index.tsx',
    ]);
    expect((await ada.json('GET', '/__hosted/slides')).body.slides).toEqual([{ id: 'intro' }]);
    const module = await ada.json('GET', '/__hosted/slides/intro/module');
    expect(module.body.entry).toBe('slides/intro/index.tsx');

    app.files.delete(['slides/intro/index.tsx', 'slides/.folders.json'], 'test');
    await ada.json('GET', '/__hosted/slides');
    expect(app.files.isEmpty()).toBe(true);
  });

  it('pushes and pulls with an access token', async () => {
    const { app } = testWorkspace();
    const ada = await owner(app);
    const token = (await ada.json('POST', '/__auth/tokens/create', { name: 'Laptop CLI' })).body
      .secret;
    const cli = (method: string, path: string, body?: string) =>
      app.handle(
        new Request(ORIGIN + path, { method, headers: { authorization: `Bearer ${token}` }, body }),
      );
    expect(
      (await cli('PUT', '/__workspace/files/slides/a/index.tsx', 'export default [];')).status,
    ).toBe(200);
    const listed = (await (await cli('GET', '/__workspace/files')).json()) as Json;
    expect(listed.files).toEqual([
      expect.objectContaining({ path: 'slides/a/index.tsx', size: 18 }),
    ]);
    expect(listed.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await (await cli('GET', '/__workspace/files/slides/a/index.tsx')).text()).toBe(
      'export default [];',
    );
    expect((await cli('PUT', '/__workspace/files/slides/..%2F..%2Fsecret', 'x')).status).toBe(400);
    expect((await cli('PUT', '/__workspace/files/package.json', 'x')).status).toBe(400);
    expect(app.files.revisions('slides/a/index.tsx')[0].actor).toBe('cli:Laptop CLI');
    expect((await cli('DELETE', '/__workspace/files/slides/a/index.tsx')).status).toBe(200);
    expect(app.files.isEmpty()).toBe(true);
  });
});
