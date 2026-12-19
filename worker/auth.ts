import type { Env, InviteCode, User } from './types.js';

/** The admin account's email from the ADMIN_EMAIL setting, lower-cased; empty when unset. */
export function adminEmail(env: Env): string {
  return (env.ADMIN_EMAIL ?? '').trim().toLowerCase();
}

// Web Crypto PBKDF2 Password Hashing
export async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(salt),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
  const exported = await crypto.subtle.exportKey('raw', key);
  return Array.from(new Uint8Array(exported))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyPassword(
  password: string,
  hash: string,
  salt: string,
): Promise<boolean> {
  const calculated = await hashPassword(password, salt);
  return calculated === hash;
}

export function generateRandomHex(length = 32): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Generate human-friendly activation code: OPEN-XXXX-YYYY
export function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) p1 += chars[bytes[i] % chars.length];
  for (let i = 4; i < 8; i++) p2 += chars[bytes[i] % chars.length];
  return `OPEN-${p1}-${p2}`;
}

const memoryStore = new Map<string, string>();

async function kvGet(env: Env, key: string): Promise<string | null> {
  if (env.OPENSLIDE_KV) {
    return await env.OPENSLIDE_KV.get(key);
  }
  return memoryStore.get(key) ?? null;
}

async function kvPut(env: Env, key: string, value: string, ttlSeconds?: number): Promise<void> {
  if (env.OPENSLIDE_KV) {
    await env.OPENSLIDE_KV.put(key, value, ttlSeconds ? { expirationTtl: ttlSeconds } : undefined);
  } else {
    memoryStore.set(key, value);
  }
}

async function kvDelete(env: Env, key: string): Promise<void> {
  if (env.OPENSLIDE_KV) {
    await env.OPENSLIDE_KV.delete(key);
  } else {
    memoryStore.delete(key);
  }
}

export async function initAdminUser(env: Env): Promise<void> {
  const email = adminEmail(env);
  if (!email || !env.ADMIN_PASSWORD) return;
  const existing = await kvGet(env, `user:${email}`);
  if (!existing) {
    const salt = generateRandomHex(16);
    const passwordHash = await hashPassword(env.ADMIN_PASSWORD, salt);
    const adminUser: User = {
      email,
      passwordHash,
      salt,
      role: 'admin',
      createdAt: new Date().toISOString(),
    };
    await kvPut(env, `user:${email}`, JSON.stringify(adminUser));
    await createInvite(env, email, generateInviteCode());
  }
}

export async function createInvite(
  env: Env,
  createdBy: string,
  customCode?: string,
): Promise<InviteCode> {
  const code = customCode || generateInviteCode();
  const invite: InviteCode = {
    code,
    createdBy,
    createdAt: new Date().toISOString(),
    used: false,
  };
  await kvPut(env, `invite:${code}`, JSON.stringify(invite));

  // Add to index
  const indexRaw = await kvGet(env, 'invites_index');
  const index: string[] = indexRaw ? JSON.parse(indexRaw) : [];
  if (!index.includes(code)) {
    index.unshift(code);
    await kvPut(env, 'invites_index', JSON.stringify(index));
  }

  return invite;
}

export async function listInvites(env: Env): Promise<InviteCode[]> {
  const indexRaw = await kvGet(env, 'invites_index');
  if (!indexRaw) return [];
  const index: string[] = JSON.parse(indexRaw);
  const results: InviteCode[] = [];
  for (const code of index) {
    const raw = await kvGet(env, `invite:${code}`);
    if (raw) {
      try {
        results.push(JSON.parse(raw));
      } catch {}
    }
  }
  return results;
}

const SSO_ONLY = 'Password sign-in is turned off on this server. Sign in with single sign-on.';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_FAILED_LOGINS = 10;

async function startSession(
  env: Env,
  user: User,
): Promise<{ user: { email: string; role: 'admin' | 'user'; name?: string }; token: string }> {
  const token = `ost_${generateRandomHex(24)}`;
  await kvPut(
    env,
    `session:${token}`,
    JSON.stringify({
      token,
      email: user.email,
      role: user.role,
      name: user.name ?? '',
      avatar: user.avatar ?? '',
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
    }),
    SESSION_TTL_SECONDS,
  );
  return { user: { email: user.email, role: user.role, name: user.name }, token };
}

export async function registerUser(
  env: Env,
  email: string,
  password: string,
  activationCode: string,
): Promise<{ user: { email: string; role: 'admin' | 'user'; name?: string }; token: string }> {
  if (ssoEnabled(env)) throw new Error(SSO_ONLY);
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(address) || password.length < 8) {
    throw new Error('Use a valid email and a password of at least 8 characters.');
  }
  if (await kvGet(env, `user:${address}`)) throw new Error('An account with this email already exists.');
  const code = activationCode.trim().toUpperCase();
  const inviteRaw = await kvGet(env, `invite:${code}`);
  const invite = inviteRaw ? (JSON.parse(inviteRaw) as InviteCode) : null;
  if (!invite || invite.used) throw new Error('This activation code is not valid.');

  const salt = generateRandomHex(16);
  const user: User = {
    email: address,
    passwordHash: await hashPassword(password, salt),
    salt,
    role: address === adminEmail(env) ? 'admin' : 'user',
    createdAt: new Date().toISOString(),
  };
  await kvPut(env, `user:${address}`, JSON.stringify(user));
  await kvPut(
    env,
    `invite:${code}`,
    JSON.stringify({ ...invite, used: true, usedBy: address, usedAt: new Date().toISOString() }),
  );
  return startSession(env, user);
}

export async function loginUser(
  env: Env,
  email: string,
  password: string,
): Promise<{ user: { email: string; role: 'admin' | 'user'; name?: string }; token: string }> {
  if (ssoEnabled(env)) throw new Error(SSO_ONLY);
  const address = email.trim().toLowerCase();
  const failKey = `login_fail:${address}`;
  const failures = Number((await kvGet(env, failKey)) ?? 0);
  if (failures >= MAX_FAILED_LOGINS) {
    throw new Error('Too many failed attempts. Try again in 15 minutes.');
  }
  const raw = await kvGet(env, `user:${address}`);
  const user = raw ? (JSON.parse(raw) as User) : null;
  const ok = !!user?.passwordHash && (await verifyPassword(password, user.passwordHash, user.salt));
  if (!user || !ok) {
    await kvPut(env, failKey, String(failures + 1), 15 * 60);
    throw new Error('Wrong email or password.');
  }
  await kvDelete(env, failKey);
  return startSession(env, user);
}

async function resolveUserByToken(
  env: Env,
  token: string,
): Promise<{ email: string; role: 'admin' | 'user'; name?: string; avatar?: string } | null> {
  const sessionRaw = await kvGet(env, `session:${token}`);
  if (sessionRaw) {
    try {
      const session = JSON.parse(sessionRaw);
      if (session.expiresAt && Date.now() > session.expiresAt) {
        await kvDelete(env, `session:${token}`);
      } else {
        return {
          email: session.email,
          role: session.role,
          name: session.name,
          avatar: session.avatar,
        };
      }
    } catch {}
  }

  const oauthRaw = await kvGet(env, `oauth_token:${token}`);
  if (oauthRaw) {
    try {
      const oauth = JSON.parse(oauthRaw);
      if (oauth.expiresAt && Date.now() > oauth.expiresAt) {
        await kvDelete(env, `oauth_token:${token}`);
      } else {
        const userRaw = await kvGet(env, `user:${oauth.email}`);
        const user = userRaw ? JSON.parse(userRaw) : null;
        return {
          email: oauth.email,
          role: user?.role || 'user',
          name: user?.name,
          avatar: user?.avatar,
        };
      }
    } catch {}
  }

  return null;
}

export async function getUserFromRequest(
  request: Request,
  env: Env,
): Promise<{ email: string; role: 'admin' | 'user'; name?: string; avatar?: string } | null> {
  const candidates: string[] = [];

  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) candidates.push(bearer);
  }

  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader) {
    const matches = Array.from(cookieHeader.matchAll(/os_session=([a-zA-Z0-9_-]+)/g)).map(
      (m) => m[1],
    );
    const ostTokens = matches.filter((t) => t.startsWith('ost_'));
    const otherTokens = matches.filter((t) => !t.startsWith('ost_'));
    for (const t of [...ostTokens, ...otherTokens]) {
      if (t && !candidates.includes(t)) candidates.push(t);
    }
  }

  try {
    const url = new URL(request.url);
    const queryToken = url.searchParams.get('session_token') || url.searchParams.get('token');
    if (queryToken && !candidates.includes(queryToken)) {
      candidates.push(queryToken);
    }
  } catch {}

  for (const token of candidates) {
    const user = await resolveUserByToken(env, token);
    if (user) return user;
  }

  return null;
}

export async function registerOAuthClient(
  env: Env,
  params: {
    client_name?: string;
    redirect_uris?: string[] | string;
    grant_types?: string[];
    response_types?: string[];
    token_endpoint_auth_method?: string;
  },
): Promise<any> {
  const clientId = `client_${generateRandomHex(12)}`;
  const clientSecret = `cs_${generateRandomHex(24)}`;
  const redirectUris = Array.isArray(params.redirect_uris)
    ? params.redirect_uris
    : params.redirect_uris
      ? [params.redirect_uris]
      : [];
  const clientData = {
    client_id: clientId,
    client_secret: clientSecret,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: params.client_name || 'ChatGPT / AI Agent',
    redirect_uris: redirectUris,
    grant_types: params.grant_types || ['authorization_code'],
    response_types: params.response_types || ['code'],
    token_endpoint_auth_method: params.token_endpoint_auth_method || 'none',
  };
  await kvPut(env, `oauth_client:${clientId}`, JSON.stringify(clientData));
  return clientData;
}

export async function createOAuthCode(
  env: Env,
  email: string,
  clientId: string,
  redirectUri: string,
  codeChallenge?: string,
  codeChallengeMethod?: string,
): Promise<string> {
  const code = `oac_${generateRandomHex(16)}`;
  const data = {
    code,
    email,
    clientId,
    redirectUri,
    codeChallenge,
    codeChallengeMethod: codeChallengeMethod || (codeChallenge ? 'plain' : undefined),
    expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
  };
  await kvPut(env, `oauth_code:${code}`, JSON.stringify(data), 600);
  return code;
}

export async function exchangeOAuthCode(
  env: Env,
  code: string,
  clientId?: string,
  _redirectUri?: string,
  codeVerifier?: string,
): Promise<{ access_token: string; token_type: string; expires_in: number; scope: string }> {
  const codeRaw = await kvGet(env, `oauth_code:${code}`);
  if (!codeRaw) {
    throw new Error('Invalid or expired authorization code');
  }

  const codeData = JSON.parse(codeRaw);
  if (Date.now() > codeData.expiresAt) {
    await kvDelete(env, `oauth_code:${code}`);
    throw new Error('Authorization code has expired');
  }

  // Validate PKCE if challenge was set
  if (codeData.codeChallenge) {
    if (!codeVerifier) {
      throw new Error('code_verifier is required for PKCE');
    }
    if (codeData.codeChallengeMethod === 'S256') {
      const encoder = new TextEncoder();
      const digest = await crypto.subtle.digest('SHA-256', encoder.encode(codeVerifier));
      const computed = btoa(String.fromCharCode(...new Uint8Array(digest)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      if (computed !== codeData.codeChallenge) {
        throw new Error('Invalid code_verifier for PKCE');
      }
    } else {
      // plain
      if (codeVerifier !== codeData.codeChallenge) {
        throw new Error('Invalid code_verifier for PKCE');
      }
    }
  }

  // Delete used code
  await kvDelete(env, `oauth_code:${code}`);

  // Generate long-lived access token
  const token = `ost_${generateRandomHex(24)}`;
  const tokenData = {
    token,
    email: codeData.email,
    clientId: clientId || codeData.clientId,
    scope: 'slides:read slides:write comments:manage',
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
  };
  await kvPut(env, `oauth_token:${token}`, JSON.stringify(tokenData), 90 * 24 * 60 * 60);

  return {
    access_token: token,
    token_type: 'Bearer',
    expires_in: 90 * 24 * 60 * 60,
    scope: tokenData.scope,
  };
}

export async function createDirectMcpToken(
  env: Env,
  email: string,
  name = 'AI Coding Agent',
): Promise<{ token: string; scope: string; expiresAt: string }> {
  const token = `ost_${generateRandomHex(24)}`;
  const tokenData = {
    token,
    email,
    name,
    clientId: 'cursor-claude-agent',
    scope: 'slides:read slides:write comments:manage',
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
  };
  await kvPut(env, `oauth_token:${token}`, JSON.stringify(tokenData), 90 * 24 * 60 * 60);
  return {
    token,
    scope: tokenData.scope,
    expiresAt: new Date(tokenData.expiresAt).toISOString(),
  };
}

export type SsoConfig = {
  name: string;
  clientId: string;
  clientSecret: string;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
  scope: string;
  redirectUri: string;
};

/**
 * Single sign-on settings, read from the Worker's settings and secrets. Returns
 * null unless the client ID, client secret and the three endpoint URLs are all
 * set; when it returns a config, password sign-in and registration are off.
 */
export function ssoConfig(env: Env, origin: string): SsoConfig | null {
  const clientId = env.SSO_CLIENT_ID?.trim();
  const clientSecret = env.SSO_CLIENT_SECRET?.trim();
  const authorizeEndpoint = env.SSO_AUTHORIZE_URL?.trim();
  const tokenEndpoint = env.SSO_TOKEN_URL?.trim();
  const userinfoEndpoint = env.SSO_USERINFO_URL?.trim();
  if (!clientId || !clientSecret || !authorizeEndpoint || !tokenEndpoint || !userinfoEndpoint) {
    return null;
  }
  return {
    name: env.SSO_NAME?.trim() || 'SSO',
    clientId,
    clientSecret,
    authorizeEndpoint,
    tokenEndpoint,
    userinfoEndpoint,
    scope: env.SSO_SCOPE?.trim() || 'openid profile email offline_access',
    redirectUri: env.SSO_REDIRECT_URI?.trim() || `${origin}/auth/sso/callback`,
  };
}

export function ssoEnabled(env: Env): boolean {
  return ssoConfig(env, '') !== null;
}

function requireSso(env: Env, origin: string): SsoConfig {
  const sso = ssoConfig(env, origin);
  if (!sso) throw new Error('Single sign-on is not set up on this server.');
  return sso;
}

export function base64UrlEncode(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function generatePkce(): Promise<{ verifier: string; challenge: string }> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const challenge = base64UrlEncode(digest);
  return { verifier, challenge };
}

/** Keeps sign-in returns on this site (or localhost, for the dev server) so the session token can't be sent elsewhere. */
function sanitizeReturnTo(returnTo: string | undefined, origin: string): string {
  if (!returnTo) return '/';
  try {
    const parsed = new URL(returnTo, origin || 'http://localhost');
    const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (origin && parsed.origin !== origin && !local) return '/';
    if (
      parsed.pathname === '/auth/sso/login' ||
      parsed.pathname === '/api/auth/sso/login' ||
      parsed.pathname === '/auth/sso/callback'
    ) {
      return '/';
    }
    return returnTo;
  } catch {
    return '/';
  }
}

export async function createSsoAuthorizationUrl(
  env: Env,
  origin: string,
  returnTo?: string,
): Promise<{ url: string; state: string; cookieValue: string }> {
  const sso = requireSso(env, origin);
  const state = generateRandomHex(16);
  const { verifier, challenge } = await generatePkce();
  const safeReturnTo = sanitizeReturnTo(returnTo, origin);
  const payload = {
    state,
    verifier,
    returnTo: safeReturnTo,
    createdAt: Date.now(),
  };

  await kvPut(env, `sso_state:${state}`, JSON.stringify(payload), 600);

  const cookieValue = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));

  const authUrl = new URL(sso.authorizeEndpoint);
  authUrl.searchParams.set('client_id', sso.clientId);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', sso.redirectUri);
  authUrl.searchParams.set('scope', sso.scope);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return { url: authUrl.toString(), state, cookieValue };
}

function readSsoStateFromCookie(
  request: Request | undefined,
  expectedState: string,
  origin: string,
): { verifier: string; returnTo: string } | null {
  if (!request) return null;
  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) return null;
  const matches = Array.from(cookieHeader.matchAll(/os_sso_state=([a-zA-Z0-9_-]+)/g)).map(
    (m) => m[1],
  );
  for (const encoded of matches) {
    try {
      const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const jsonStr = atob(padded);
      const parsed = JSON.parse(jsonStr);
      if (parsed && parsed.state === expectedState && typeof parsed.verifier === 'string') {
        return {
          verifier: parsed.verifier,
          returnTo: sanitizeReturnTo(parsed.returnTo, origin),
        };
      }
    } catch {}
  }
  return null;
}

export async function handleSsoCallback(
  env: Env,
  origin: string,
  code: string,
  state: string,
  request?: Request,
): Promise<{
  user: { email: string; role: 'admin' | 'user'; name?: string; avatar?: string };
  token: string;
  returnTo: string;
}> {
  const stateRaw = await kvGet(env, `sso_state:${state}`);
  let stateData: any = null;
  if (stateRaw) {
    try {
      stateData = JSON.parse(stateRaw);
    } catch {}
  }

  if (!stateData) {
    stateData = readSsoStateFromCookie(request, state, origin);
  }

  if (!stateData || !stateData.verifier) {
    throw new Error('Invalid or expired SSO state parameter');
  }

  if (stateData.completedResult) {
    return stateData.completedResult;
  }

  const sso = requireSso(env, origin);
  const verifier = stateData.verifier;
  const returnTo = sanitizeReturnTo(stateData.returnTo, origin);

  const basicAuth = btoa(`${sso.clientId}:${sso.clientSecret}`);
  const tokenParams = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: sso.redirectUri,
    code_verifier: verifier,
  });

  const tokenRes = await fetch(sso.tokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: tokenParams.toString(),
  });

  if (!tokenRes.ok) {
    const latestStateRaw = await kvGet(env, `sso_state:${state}`);
    if (latestStateRaw) {
      try {
        const latestState = JSON.parse(latestStateRaw);
        if (latestState?.completedResult) {
          return latestState.completedResult;
        }
      } catch {}
    }
    const errorBody = await tokenRes.text();
    throw new Error(`SSO token exchange failed (${tokenRes.status}): ${errorBody}`);
  }

  const tokenData = (await tokenRes.json()) as {
    access_token: string;
    token_type: string;
    id_token?: string;
  };

  const userinfoRes = await fetch(sso.userinfoEndpoint, {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
    },
  });

  if (!userinfoRes.ok) {
    const errorBody = await userinfoRes.text();
    throw new Error(`SSO userinfo fetch failed (${userinfoRes.status}): ${errorBody}`);
  }

  const userInfo = (await userinfoRes.json()) as {
    sub?: string;
    email?: string;
    name?: string;
    image?: string;
  };

  const email = (userInfo.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('SSO provider did not return a valid email address');
  }

  const role: 'admin' | 'user' = email === adminEmail(env) ? 'admin' : 'user';

  const existingUserRaw = await kvGet(env, `user:${email}`);
  const userRecord: User = existingUserRaw
    ? {
        ...JSON.parse(existingUserRaw),
        email,
        role,
        name: userInfo.name || (JSON.parse(existingUserRaw) as User).name,
        avatar: userInfo.image || (JSON.parse(existingUserRaw) as User).avatar,
      }
    : {
        email,
        passwordHash: '',
        salt: '',
        role,
        name: userInfo.name,
        avatar: userInfo.image,
        createdAt: new Date().toISOString(),
      };

  await kvPut(env, `user:${email}`, JSON.stringify(userRecord));

  const sessionToken = `ost_${generateRandomHex(24)}`;
  const sessionData = {
    token: sessionToken,
    email,
    role,
    name: userInfo.name || '',
    avatar: userInfo.image || '',
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
  };

  await kvPut(env, `session:${sessionToken}`, JSON.stringify(sessionData), 30 * 24 * 60 * 60);

  const completedResult = {
    user: {
      email,
      role,
      name: userInfo.name,
      avatar: userInfo.image,
    },
    token: sessionToken,
    returnTo,
  };

  await kvPut(
    env,
    `sso_state:${state}`,
    JSON.stringify({
      ...stateData,
      completedResult,
    }),
    60,
  );

  return completedResult;
}
