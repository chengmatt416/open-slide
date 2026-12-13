import { renderSVG } from 'uqr';
import { ACCOUNT_JS, AUTH_CSS, AUTH_JS } from './assets.ts';
import { fromB64url, randomCode, randomToken, safeEqual, secretHash } from './crypto.ts';
import {
  accountPage,
  approvePage,
  htmlResponse,
  invitePage,
  linkPage,
  loginPage,
  messagePage,
  setupPage,
} from './pages.ts';
import { hashPassword, passwordProblem, verifyPassword } from './password.ts';
import {
  AuthError,
  type AuthStore,
  cleanName,
  emailProblem,
  normalizeEmail,
  type Role,
  SESSION_TTL,
  type Session,
  type User,
} from './store.ts';
import {
  authenticationOptions,
  registrationOptions,
  verifyAuthentication,
  verifyRegistration,
  WebAuthnError,
} from './webauthn.ts';

const MINUTE = 60_000;
const RECENT_SIGN_IN = 15 * MINUTE;

export type Caller = { session: Session; user: User };

export type AuthOptions = { workspace: string; setupToken?: string };

type Body = Record<string, unknown>;

type Credential = {
  id?: unknown;
  response?: {
    clientDataJSON?: unknown;
    attestationObject?: unknown;
    authenticatorData?: unknown;
    signature?: unknown;
    userHandle?: unknown;
  };
};

type PendingAccount = {
  kind: 'setup' | 'invite' | 'add';
  userId: string;
  email?: string;
  name?: string;
  role?: Role;
  invite?: string;
};

export function describeAgent(agent: string | null): string {
  const ua = agent ?? '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'A browser';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  return os ? `${browser} on ${os}` : browser;
}

/** Only same-site paths, so a sign-in link can't forward somewhere else. */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || /^\/[/\\]/.test(value)) return '/';
  if (value.startsWith('/__auth/') && !/^\/__auth\/(account|approve)\b/.test(value)) return '/';
  return value;
}

/** Plain-http hosts other than localhost can't keep `Secure` cookies. */
export function cookieName(url: URL): string {
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return url.protocol === 'https:' || local ? '__Host-osd_session' : 'osd_session';
}

export function sessionCookie(url: URL, token: string, maxAgeMs: number): string {
  const name = cookieName(url);
  const secure = name.startsWith('__Host-') ? '; Secure' : '';
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`;
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=') || null;
  }
  return null;
}

export function json(status: number, body: unknown, headers: HeadersInit = {}): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });
}

const fail = (status: number, error: string) => json(status, { error });

function str(body: Body, key: string, max = 300): string {
  const value = body[key];
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function credentialOf(body: Body) {
  const credential = (body.credential ?? {}) as Credential;
  const response = credential.response ?? {};
  const field = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    id: field(credential.id),
    clientDataJSON: field(response.clientDataJSON),
    attestationObject: field(response.attestationObject),
    authenticatorData: field(response.authenticatorData),
    signature: field(response.signature),
    userHandle: field(response.userHandle),
  };
}

export class Auth {
  constructor(
    readonly store: AuthStore,
    private readonly opts: AuthOptions,
  ) {}

  get workspace(): string {
    return this.opts.workspace;
  }

  async caller(request: Request, url: URL): Promise<Caller | null> {
    const token = readCookie(request, cookieName(url));
    if (!token || token.length > 100) return null;
    return this.store.session(token);
  }

  /** A signed-in session's cookie, for a response that completes sign-in. */
  async signIn(url: URL, request: Request, userId: string, method: string): Promise<string> {
    const { token } = await this.store.createSession(userId, {
      method,
      agent: request.headers.get('user-agent') ?? '',
    });
    return sessionCookie(url, token, SESSION_TTL);
  }

  loginRedirect(url: URL): Response {
    const target = new URL('/__auth/login', url);
    target.searchParams.set('next', url.pathname + url.search);
    return Response.redirect(target.toString(), 302);
  }

  async handle(request: Request, url: URL): Promise<Response | null> {
    if (!url.pathname.startsWith('/__auth/')) return null;
    const path = url.pathname.slice('/__auth/'.length);
    try {
      if (request.method === 'GET' || request.method === 'HEAD')
        return await this.page(request, url, path);
      if (request.method !== 'POST') return fail(405, 'Method not allowed.');
      if (request.headers.get('origin') !== url.origin)
        return fail(403, 'Cross-site request refused.');
      if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) {
        return fail(415, 'Send JSON.');
      }
      const body = ((await request.json().catch(() => null)) ?? {}) as Body;
      if (typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Send a JSON object.');
      return await this.action(request, url, path, body);
    } catch (err) {
      if (err instanceof AuthError) return fail(err.status, err.message);
      if (err instanceof WebAuthnError) return fail(400, err.message);
      throw err;
    }
  }

  private async page(request: Request, url: URL, path: string): Promise<Response> {
    const workspace = this.opts.workspace;
    if (path === 'auth.css') return asset(AUTH_CSS, 'text/css');
    if (path === 'auth.js') return asset(AUTH_JS, 'text/javascript');
    if (path === 'account.js') return asset(ACCOUNT_JS, 'text/javascript');
    const caller = await this.caller(request, url);

    if (path === 'me') {
      if (!caller) return fail(401, 'Not signed in.');
      const { name, email, role } = caller.user;
      return json(200, { user: { name, email, role } });
    }
    if (path === 'login') {
      if (this.store.userCount() === 0)
        return Response.redirect(new URL('/__auth/setup', url).toString(), 302);
      if (caller)
        return Response.redirect(
          new URL(safeNext(url.searchParams.get('next')), url).toString(),
          302,
        );
      return htmlResponse(loginPage(workspace));
    }
    if (path === 'setup') {
      if (this.store.userCount() > 0)
        return Response.redirect(new URL('/__auth/login', url).toString(), 302);
      return htmlResponse(setupPage(workspace, !!this.opts.setupToken));
    }
    if (path === 'invite') return htmlResponse(invitePage(workspace));
    if (path === 'link') return htmlResponse(linkPage(workspace));
    if (!caller) return this.loginRedirect(url);

    if (path === 'account') return htmlResponse(accountPage(workspace, this.accountData(caller)));
    if (path === 'approve') {
      const link = this.store.link(url.searchParams.get('l'));
      if (link?.kind !== 'pull' || link.status !== 'waiting') {
        return messagePage(
          workspace,
          'This code has expired',
          'Start again on the other device.',
          410,
        );
      }
      return htmlResponse(approvePage(workspace, link, describeAgent(link.agent)));
    }
    return messagePage(workspace, 'Not found', 'There is nothing at this address.', 404);
  }

  private accountData(caller: Caller) {
    const { store } = this;
    const user = caller.user;
    const apps = new Map<string, { clientId: string; name: string; lastUsedAt: number | null }>();
    for (const token of store.tokens(user.id, ['access', 'refresh'])) {
      if (!token.clientId) continue;
      const known = apps.get(token.clientId);
      const lastUsedAt = Math.max(known?.lastUsedAt ?? 0, token.lastUsedAt ?? 0) || null;
      apps.set(token.clientId, {
        clientId: token.clientId,
        name: store.client(token.clientId)?.name ?? token.name,
        lastUsedAt,
      });
    }
    return {
      user,
      session: caller.session,
      passkeys: store.passkeys(user.id),
      sessions: store.sessions(user.id),
      tokens: store.tokens(user.id, ['pat']),
      apps: [...apps.values()],
      members: user.role === 'owner' ? store.users() : null,
      invites: user.role === 'owner' ? store.invites() : [],
      describe: describeAgent,
    };
  }

  private limit(key: string, limit: number, windowMs: number): void {
    if (!this.store.allow(key, limit, windowMs)) {
      throw new AuthError(429, 'Too many attempts. Wait a few minutes and try again.');
    }
  }

  private async action(request: Request, url: URL, path: string, body: Body): Promise<Response> {
    const ip = request.headers.get('cf-connecting-ip') ?? 'local';
    const agent = request.headers.get('user-agent') ?? '';
    const rp = { origin: url.origin, rpId: url.hostname };
    const next = safeNext(body.next);
    const signedIn = async (userId: string, method: string, extra: Body = {}) =>
      json(
        200,
        { next, ...extra },
        { 'set-cookie': await this.signIn(url, request, userId, method) },
      );

    switch (path) {
      case 'password/login': {
        const email = normalizeEmail(str(body, 'email', 254));
        this.limit(`login:${ip}`, 30, 10 * MINUTE);
        this.limit(`login:${email}`, 10, 10 * MINUTE);
        const found = this.store.credentialsFor(email);
        const ok = await verifyPassword(str(body, 'password'), found?.password ?? null);
        if (!ok || !found) return fail(401, 'That email and password don’t match.');
        return signedIn(found.user.id, 'password');
      }
      case 'passkey/login/options': {
        this.limit(`passkey:${ip}`, 60, 10 * MINUTE);
        const { id, challenge } = this.store.saveChallenge('login', null);
        return json(200, { id, options: authenticationOptions({ challenge, rpId: rp.rpId }) });
      }
      case 'passkey/login/verify': {
        const pending = this.store.takeChallenge(body.id, 'login');
        if (!pending) return fail(400, 'The sign-in request expired. Try again.');
        const credential = credentialOf(body);
        const passkey = this.store.passkey(credential.id);
        if (!passkey) return fail(401, 'This passkey isn’t registered here.');
        if (credential.userHandle) {
          const handle = new TextDecoder().decode(fromB64url(credential.userHandle));
          if (handle !== passkey.userId)
            return fail(401, 'This passkey belongs to a different account.');
        }
        const { signCount } = await verifyAuthentication(
          credential,
          { ...rp, challenge: pending.challenge },
          passkey,
        );
        this.store.usePasskey(passkey.id, signCount);
        return signedIn(passkey.userId, 'passkey');
      }
      case 'logout': {
        const caller = await this.caller(request, url);
        if (caller) this.store.revokeSession(caller.user.id, caller.session.id);
        return json(200, { next: '/__auth/login' }, { 'set-cookie': sessionCookie(url, '', 0) });
      }
      case 'setup/password':
      case 'setup/passkey/options': {
        this.limit(`setup:${ip}`, 10, 60 * MINUTE);
        this.checkSetup(body);
        const account = this.newAccount(body, 'owner');
        if (path === 'setup/password') {
          const password = await this.newPassword(body);
          const user = this.store.createUser({ ...account, password });
          return signedIn(user.id, 'password', { next: '/' });
        }
        return this.registrationOptions(rp, { kind: 'setup', userId: randomToken(16), ...account });
      }
      case 'invite/info': {
        const invite = await this.store.invite(body.token);
        if (!invite) return fail(410, 'This invite link has expired or was already used.');
        return json(200, { email: invite.email, role: invite.role });
      }
      case 'invite/password':
      case 'invite/passkey/options': {
        this.limit(`invite:${ip}`, 20, 60 * MINUTE);
        const invite = await this.store.invite(body.token);
        if (!invite) return fail(410, 'This invite link has expired or was already used.');
        const account = this.newAccount(body, invite.role);
        if (invite.email && invite.email !== account.email) {
          return fail(400, 'Use the email address the invite was sent to.');
        }
        if (path === 'invite/password') {
          const password = await this.newPassword(body);
          const user = this.store.createUser({ ...account, password });
          this.store.deleteInvite(invite.id);
          return signedIn(user.id, 'password', { next: '/' });
        }
        return this.registrationOptions(rp, {
          kind: 'invite',
          userId: randomToken(16),
          invite: invite.id,
          ...account,
        });
      }
      case 'setup/passkey/verify':
      case 'invite/passkey/verify':
      case 'passkey/add/verify':
        return this.finishRegistration(request, url, path, body, rp);
    }

    const caller = await this.caller(request, url);

    switch (path) {
      case 'qr/start': {
        this.limit(`qr:${ip}`, 20, 10 * MINUTE);
        const { link, secret } = await this.store.createLink('pull', { agent });
        const target = `${url.origin}/__auth/approve?l=${link.id}`;
        return json(200, { id: link.id, secret, code: link.code, svg: qrSvg(target) });
      }
      case 'qr/poll': {
        const link = this.store.link(body.id);
        if (link?.kind !== 'pull') return json(200, { status: 'expired' });
        if (!safeEqual(await secretHash(str(body, 'secret')), link.secretHash)) {
          return fail(403, 'This code belongs to another device.');
        }
        if (link.status === 'waiting') return json(200, { status: 'pending' });
        if (link.status === 'approved' && link.userId && this.store.consumeLink(link.id)) {
          return signedIn(link.userId, 'phone', { status: 'approved' });
        }
        return json(200, { status: link.status === 'denied' ? 'denied' : 'expired' });
      }
      case 'link/claim': {
        this.limit(`link:${ip}`, 20, 10 * MINUTE);
        const link = this.store.link(body.id);
        if (
          link?.kind !== 'push' ||
          link.status !== 'waiting' ||
          !safeEqual(await secretHash(str(body, 'secret')), link.secretHash)
        ) {
          return fail(410, 'This QR code has expired or was already used. Show a new one.');
        }
        const claim = randomToken(32);
        const code = randomCode();
        this.store.updateLink(link.id, {
          status: 'claimed',
          claimHash: await secretHash(claim),
          code,
          agent: agent.slice(0, 300),
        });
        return json(200, { claim, code });
      }
      case 'link/poll': {
        const link = this.store.link(body.id);
        if (link?.kind !== 'push' || !link.claimHash) return json(200, { status: 'expired' });
        if (!safeEqual(await secretHash(str(body, 'claim')), link.claimHash)) {
          return fail(403, 'This link belongs to another device.');
        }
        if (link.status === 'claimed') return json(200, { status: 'pending' });
        if (link.status === 'approved' && link.userId && this.store.consumeLink(link.id)) {
          return signedIn(link.userId, 'phone', { status: 'approved', next: '/' });
        }
        return json(200, { status: link.status === 'denied' ? 'denied' : 'expired' });
      }
    }

    if (!caller) return fail(401, 'Sign in first.');
    const user = caller.user;

    switch (path) {
      case 'qr/approve': {
        const link = this.store.link(body.id);
        if (link?.kind !== 'pull' || link.status !== 'waiting') {
          return fail(410, 'This code has expired.');
        }
        this.store.updateLink(link.id, {
          status: body.approve === true ? 'approved' : 'denied',
          userId: user.id,
        });
        return json(200, { next: '/' });
      }
      case 'link/start': {
        const { link, secret } = await this.store.createLink('push', { userId: user.id });
        const target = `${url.origin}/__auth/link#${link.id}.${secret}`;
        return json(200, { id: link.id, url: target, svg: qrSvg(target) });
      }
      case 'link/status': {
        const link = this.store.link(body.id);
        if (link?.kind !== 'push' || link.userId !== user.id)
          return json(200, { status: 'expired' });
        return json(200, {
          status: link.status,
          code: link.code,
          agent: describeAgent(link.agent),
        });
      }
      case 'link/approve': {
        const link = this.store.link(body.id);
        if (link?.kind !== 'push' || link.userId !== user.id || link.status !== 'claimed') {
          return fail(410, 'This request has expired.');
        }
        this.store.updateLink(link.id, { status: body.approve === true ? 'approved' : 'denied' });
        return json(200, { ok: true });
      }
      case 'passkey/add/options': {
        return this.registrationOptions(rp, { kind: 'add', userId: user.id }, user);
      }
      case 'passkey/remove': {
        const remaining = this.store.passkeys(user.id).length;
        if (remaining <= 1 && !user.hasPassword) {
          return fail(400, 'Add a password before removing your last passkey.');
        }
        if (!this.store.removePasskey(user.id, str(body, 'id')))
          return fail(404, 'Passkey not found.');
        return json(200, { ok: true });
      }
      case 'password/set': {
        if (user.hasPassword) {
          const current = this.store.passwordHash(user.id);
          if (!(await verifyPassword(str(body, 'current'), current))) {
            return fail(400, 'Your current password is wrong.');
          }
        } else if (Date.now() - caller.session.createdAt > RECENT_SIGN_IN) {
          return fail(403, 'For safety, sign out and back in, then add your password.');
        }
        this.store.setPassword(user.id, await this.newPassword(body));
        this.store.revokeOtherSessions(user.id, caller.session.id);
        return json(200, { ok: true });
      }
      case 'sessions/revoke': {
        this.store.revokeSession(user.id, str(body, 'id'));
        return json(200, { ok: true });
      }
      case 'tokens/create': {
        const name = cleanName(body.name, 'Access token');
        const { secret } = await this.store.createToken({ kind: 'pat', userId: user.id, name });
        return json(200, { secret });
      }
      case 'tokens/revoke': {
        this.store.revokeToken(user.id, str(body, 'id'));
        return json(200, { ok: true });
      }
      case 'apps/revoke': {
        this.store.revokeClient(user.id, str(body, 'clientId'));
        return json(200, { ok: true });
      }
    }

    if (user.role !== 'owner') return fail(403, 'Only owners can manage members.');

    switch (path) {
      case 'members/invite': {
        const email = str(body, 'email', 254).trim();
        if (email && emailProblem(email))
          return fail(400, 'Enter a valid email address, or leave it empty.');
        const role: Role = body.role === 'owner' ? 'owner' : 'editor';
        const { token } = await this.store.createInvite({
          email: email || null,
          role,
          createdBy: user.id,
        });
        return json(200, { url: `${url.origin}/__auth/invite#${token}` });
      }
      case 'members/invites/revoke': {
        this.store.deleteInvite(str(body, 'id'));
        return json(200, { ok: true });
      }
      case 'members/role': {
        const target = this.store.user(str(body, 'userId'));
        if (!target) return fail(404, 'Member not found.');
        const role: Role = body.role === 'owner' ? 'owner' : 'editor';
        if (target.role === 'owner' && role === 'editor' && this.store.ownerCount() <= 1) {
          return fail(400, 'A workspace needs at least one owner.');
        }
        this.store.updateUser(target.id, { role });
        return json(200, { ok: true });
      }
      case 'members/remove': {
        const target = this.store.user(str(body, 'userId'));
        if (!target) return fail(404, 'Member not found.');
        if (target.id === user.id) return fail(400, 'You can’t remove yourself.');
        this.store.deleteUser(target.id);
        return json(200, { ok: true });
      }
    }
    return fail(404, 'Unknown action.');
  }

  private checkSetup(body: Body): void {
    if (this.store.userCount() > 0) throw new AuthError(409, 'This workspace is already set up.');
    const expected = this.opts.setupToken;
    if (!expected) throw new AuthError(403, 'Set the OPEN_SLIDE_SETUP_TOKEN secret first.');
    if (!safeEqual(str(body, 'token', 200).trim(), expected)) {
      throw new AuthError(403, 'That setup token is wrong.');
    }
  }

  private newAccount(body: Body, role: Role) {
    const problem = emailProblem(body.email);
    if (problem) throw new AuthError(400, problem);
    const email = normalizeEmail(str(body, 'email', 254));
    if (this.store.credentialsFor(email)) {
      throw new AuthError(409, 'An account with that email already exists. Sign in instead.');
    }
    return { email, name: cleanName(body.name, email.split('@')[0]), role };
  }

  private async newPassword(body: Body): Promise<string> {
    const problem = passwordProblem(body.password);
    if (problem) throw new AuthError(400, problem);
    return hashPassword(body.password as string);
  }

  private registrationOptions(
    rp: { rpId: string },
    pending: PendingAccount,
    user?: User,
  ): Response {
    const { id, challenge } = this.store.saveChallenge('register', pending);
    const options = registrationOptions({
      challenge,
      rpId: rp.rpId,
      rpName: this.opts.workspace,
      userId: pending.userId,
      userName: user?.email ?? pending.email ?? '',
      displayName: user?.name ?? pending.name ?? '',
      exclude: user ? this.store.passkeys(user.id).map((p) => p.id) : [],
    });
    return json(200, { id, options });
  }

  private async finishRegistration(
    request: Request,
    url: URL,
    path: string,
    body: Body,
    rp: { origin: string; rpId: string },
  ): Promise<Response> {
    const pending = this.store.takeChallenge<PendingAccount>(body.id, 'register');
    const expectedKind = path.startsWith('setup')
      ? 'setup'
      : path.startsWith('invite')
        ? 'invite'
        : 'add';
    if (!pending || pending.data.kind !== expectedKind) {
      return fail(400, 'The request expired. Try again.');
    }
    const account = pending.data;
    const passkey = await verifyRegistration(credentialOf(body), {
      ...rp,
      challenge: pending.challenge,
    });
    const name = describeAgent(request.headers.get('user-agent'));

    if (account.kind === 'add') {
      const caller = await this.caller(request, url);
      if (!caller || caller.user.id !== account.userId) return fail(401, 'Sign in first.');
      this.store.addPasskey(caller.user.id, passkey, name);
      return json(200, { ok: true });
    }

    if (account.kind === 'setup' && this.store.userCount() > 0) {
      return fail(409, 'This workspace is already set up.');
    }
    if (account.kind === 'invite' && !this.store.invites().some((i) => i.id === account.invite)) {
      return fail(410, 'This invite link has expired or was already used.');
    }
    this.store.createUserWithPasskey(
      {
        id: account.userId,
        email: account.email ?? '',
        name: account.name ?? '',
        role: account.role ?? 'editor',
        password: null,
      },
      passkey,
      name,
      account.invite,
    );
    return json(
      200,
      { next: '/' },
      { 'set-cookie': await this.signIn(url, request, account.userId, 'passkey') },
    );
  }
}

function asset(body: string, type: string): Response {
  return new Response(body, {
    headers: {
      'content-type': `${type}; charset=utf-8`,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    },
  });
}

function qrSvg(text: string): string {
  return renderSVG(text, { border: 2, ecc: 'M' });
}
