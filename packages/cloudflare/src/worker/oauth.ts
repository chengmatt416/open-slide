import { b64url, randomToken, sha256 } from './auth/crypto.ts';
import { consentPage, htmlResponse, messagePage } from './auth/pages.ts';
import type { Auth } from './auth/routes.ts';
import type { User } from './auth/store.ts';

const MINUTE = 60_000;
const ACCESS_TTL = 60 * MINUTE;
const REFRESH_TTL = 60 * 24 * 60 * MINUTE;
const BLOCKED_SCHEMES = new Set(['javascript:', 'data:', 'file:', 'vbscript:', 'blob:']);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
  'access-control-max-age': '86400',
};

function oauthJson(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...CORS } });
}

const oauthError = (status: number, error: string, description: string) =>
  oauthJson(status, { error, error_description: description });

export function resourceUrl(origin: string): string {
  return `${origin}/mcp`;
}

export function protectedResourceMetadata(origin: string, workspace: string) {
  return {
    resource: resourceUrl(origin),
    resource_name: workspace,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['workspace'],
  };
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['workspace'],
  };
}

/** Redirects a public client may register: https, loopback http, or an app's own scheme. */
export function redirectProblem(uri: unknown): string | null {
  if (typeof uri !== 'string' || uri.length > 2000) return 'redirect_uris must be strings.';
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return `Invalid redirect URI: ${uri}`;
  }
  if (url.hash) return 'Redirect URIs must not have a fragment.';
  if (BLOCKED_SCHEMES.has(url.protocol)) return `Redirect URIs can't use ${url.protocol}`;
  if (url.protocol === 'http:' && !LOOPBACK.has(url.hostname)) {
    return 'Plain http redirects are only allowed to localhost.';
  }
  return null;
}

function matchesResource(value: string | null, origin: string): boolean {
  if (value === null) return true;
  const trimmed = value.replace(/\/$/, '');
  return trimmed === origin || trimmed === resourceUrl(origin);
}

async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(await sha256(verifier));
}

type AuthorizeRequest = {
  clientId: string;
  redirectUri: string;
  state: string | null;
  challenge: string;
};

export class OAuth {
  constructor(private readonly auth: Auth) {}

  async handle(request: Request, url: URL): Promise<Response | null> {
    const path = url.pathname;
    const isOAuth =
      path.startsWith('/oauth/') ||
      path.startsWith('/.well-known/oauth-') ||
      path === '/.well-known/openid-configuration';
    if (!isOAuth) return null;
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (path.startsWith('/.well-known/oauth-protected-resource')) {
      return oauthJson(200, protectedResourceMetadata(url.origin, this.auth.workspace));
    }
    if (
      path.startsWith('/.well-known/oauth-authorization-server') ||
      path === '/.well-known/openid-configuration'
    ) {
      return oauthJson(200, authorizationServerMetadata(url.origin));
    }
    if (path === '/oauth/register' && request.method === 'POST') return this.register(request);
    if (path === '/oauth/authorize' && request.method === 'GET')
      return this.authorizePage(request, url);
    if (path === '/oauth/authorize' && request.method === 'POST')
      return this.authorizeDecision(request, url);
    if (path === '/oauth/token' && request.method === 'POST') return this.token(request, url);
    if (path === '/oauth/revoke' && request.method === 'POST') return this.revoke(request);
    return oauthError(404, 'invalid_request', 'Unknown OAuth endpoint.');
  }

  async bearer(request: Request): Promise<{ user: User; clientName: string } | null> {
    const header = request.headers.get('authorization') ?? '';
    const match = header.match(/^Bearer\s+(\S+)$/i);
    if (!match || match[1].length > 200) return null;
    const found = await this.auth.store.token(match[1], ['access', 'pat']);
    if (!found) return null;
    const client = found.token.clientId ? this.auth.store.client(found.token.clientId) : null;
    return { user: found.user, clientName: client?.name ?? found.token.name };
  }

  unauthorized(url: URL, invalidToken: boolean): Response {
    const metadata = `${url.origin}/.well-known/oauth-protected-resource`;
    const error = invalidToken ? ', error="invalid_token"' : '';
    return Response.json(
      {
        error: invalidToken ? 'invalid_token' : 'unauthorized',
        error_description: 'Sign in to use this workspace.',
      },
      {
        status: 401,
        headers: { 'www-authenticate': `Bearer resource_metadata="${metadata}"${error}`, ...CORS },
      },
    );
  }

  private async register(request: Request): Promise<Response> {
    const ip = request.headers.get('cf-connecting-ip') ?? 'local';
    if (!this.auth.store.allow(`register:${ip}`, 20, 60 * MINUTE)) {
      return oauthError(429, 'invalid_request', 'Too many registrations. Try again later.');
    }
    const body = (await request.json().catch(() => null)) as {
      client_name?: unknown;
      redirect_uris?: unknown;
    } | null;
    const uris = body?.redirect_uris;
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) {
      return oauthError(400, 'invalid_redirect_uri', 'Send one to ten redirect_uris.');
    }
    for (const uri of uris) {
      const problem = redirectProblem(uri);
      if (problem) return oauthError(400, 'invalid_redirect_uri', problem);
    }
    const name =
      typeof body?.client_name === 'string' && body.client_name.trim()
        ? body.client_name.trim().slice(0, 80)
        : 'MCP client';
    const client = this.auth.store.createClient(name, uris as string[]);
    return oauthJson(201, {
      client_id: client.id,
      client_name: client.name,
      client_id_issued_at: Math.floor(client.createdAt / 1000),
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
  }

  private parseAuthorize(
    params: URLSearchParams,
    origin: string,
  ): AuthorizeRequest | Response | string {
    const client = this.auth.store.client(params.get('client_id'));
    if (!client) return 'This app isn’t registered with the workspace. Reconnect it from the app.';
    const redirectUri = params.get('redirect_uri') ?? client.redirectUris[0];
    if (!client.redirectUris.includes(redirectUri)) {
      return 'This app asked to return to an address it didn’t register.';
    }
    const back = (error: string, description: string) => {
      const target = new URL(redirectUri);
      target.searchParams.set('error', error);
      target.searchParams.set('error_description', description);
      const state = params.get('state');
      if (state) target.searchParams.set('state', state);
      return Response.redirect(target.toString(), 302);
    };
    if (params.get('response_type') !== 'code') {
      return back('unsupported_response_type', 'Only response_type=code is supported.');
    }
    const challenge = params.get('code_challenge') ?? '';
    if (
      params.get('code_challenge_method') !== 'S256' ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)
    ) {
      return back('invalid_request', 'PKCE with S256 is required.');
    }
    if (!matchesResource(params.get('resource'), origin)) {
      return back('invalid_target', 'This server only grants access to its /mcp endpoint.');
    }
    return { clientId: client.id, redirectUri, state: params.get('state'), challenge };
  }

  private async authorizePage(request: Request, url: URL): Promise<Response> {
    const parsed = this.parseAuthorize(url.searchParams, url.origin);
    if (typeof parsed === 'string') {
      return messagePage(this.auth.workspace, 'Can’t connect this app', parsed, 400);
    }
    if (parsed instanceof Response) return parsed;
    const caller = await this.auth.caller(request, url);
    if (!caller) return this.auth.loginRedirect(url);
    const client = this.auth.store.client(parsed.clientId);
    if (!client)
      return messagePage(this.auth.workspace, 'Can’t connect this app', 'Unknown app.', 400);
    return htmlResponse(consentPage(this.auth.workspace, client, caller.user, url.search));
  }

  private async authorizeDecision(request: Request, url: URL): Promise<Response> {
    if (request.headers.get('origin') !== url.origin) {
      return Response.json({ error: 'Cross-site request refused.' }, { status: 403 });
    }
    const caller = await this.auth.caller(request, url);
    if (!caller) return Response.json({ error: 'Sign in first.' }, { status: 401 });
    const body = (await request.json().catch(() => null)) as {
      request?: unknown;
      approve?: unknown;
    } | null;
    const search = typeof body?.request === 'string' ? body.request : '';
    const parsed = this.parseAuthorize(new URLSearchParams(search), url.origin);
    if (typeof parsed === 'string') return Response.json({ error: parsed }, { status: 400 });
    if (parsed instanceof Response) return Response.json({ next: parsed.headers.get('location') });

    const target = new URL(parsed.redirectUri);
    if (body?.approve === true) {
      const code = await this.auth.store.saveCode({
        clientId: parsed.clientId,
        userId: caller.user.id,
        redirectUri: parsed.redirectUri,
        challenge: parsed.challenge,
      });
      target.searchParams.set('code', code);
    } else {
      target.searchParams.set('error', 'access_denied');
    }
    if (parsed.state) target.searchParams.set('state', parsed.state);
    target.searchParams.set('iss', url.origin);
    return Response.json({ next: target.toString() }, { headers: { 'cache-control': 'no-store' } });
  }

  private async params(request: Request): Promise<URLSearchParams> {
    const type = request.headers.get('content-type') ?? '';
    if (type.includes('application/json')) {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      return new URLSearchParams(
        Object.entries(body ?? {}).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
      );
    }
    return new URLSearchParams(await request.text());
  }

  private async issue(userId: string, clientId: string, family: string) {
    const store = this.auth.store;
    const name = store.client(clientId)?.name ?? 'MCP client';
    const access = await store.createToken({
      kind: 'access',
      userId,
      name,
      clientId,
      family,
      ttl: ACCESS_TTL,
    });
    const refresh = await store.createToken({
      kind: 'refresh',
      userId,
      name,
      clientId,
      family,
      ttl: REFRESH_TTL,
    });
    return oauthJson(200, {
      access_token: access.secret,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL / 1000,
      refresh_token: refresh.secret,
      scope: 'workspace',
    });
  }

  private async token(request: Request, url: URL): Promise<Response> {
    const ip = request.headers.get('cf-connecting-ip') ?? 'local';
    if (!this.auth.store.allow(`token:${ip}`, 60, 10 * MINUTE)) {
      return oauthError(429, 'invalid_request', 'Too many requests. Try again later.');
    }
    const params = await this.params(request);
    const clientId = params.get('client_id') ?? '';
    if (!matchesResource(params.get('resource'), url.origin)) {
      return oauthError(
        400,
        'invalid_target',
        'This server only grants access to its /mcp endpoint.',
      );
    }

    if (params.get('grant_type') === 'authorization_code') {
      const code = await this.auth.store.takeCode(params.get('code') ?? '');
      if (!code || code.clientId !== clientId) {
        return oauthError(400, 'invalid_grant', 'The authorization code is invalid or expired.');
      }
      if (params.get('redirect_uri') !== null && params.get('redirect_uri') !== code.redirectUri) {
        return oauthError(
          400,
          'invalid_grant',
          'redirect_uri does not match the authorization request.',
        );
      }
      const verifier = params.get('code_verifier') ?? '';
      if (
        !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
        (await pkceChallenge(verifier)) !== code.challenge
      ) {
        return oauthError(400, 'invalid_grant', 'The PKCE code_verifier is wrong.');
      }
      return this.issue(code.userId, clientId, randomToken(12));
    }

    if (params.get('grant_type') === 'refresh_token') {
      const found = await this.auth.store.token(params.get('refresh_token') ?? '', ['refresh']);
      if (!found || found.token.clientId !== clientId || !found.token.family) {
        return oauthError(400, 'invalid_grant', 'The refresh token is invalid or expired.');
      }
      this.auth.store.revokeFamily(found.token.family);
      return this.issue(found.user.id, clientId, found.token.family);
    }

    return oauthError(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }

  private async revoke(request: Request): Promise<Response> {
    const params = await this.params(request);
    const found = await this.auth.store.token(params.get('token') ?? '', ['access', 'refresh']);
    if (found?.token.family) this.auth.store.revokeFamily(found.token.family);
    return new Response(null, { status: 200, headers: CORS });
  }
}
