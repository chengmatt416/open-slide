import { describe, expect, it } from 'vitest';
import {
  adminEmail,
  createInvite,
  createSsoAuthorizationUrl,
  generatePkce,
  getUserFromRequest,
  initAdminUser,
  loginUser,
  registerUser,
  ssoConfig,
  ssoEnabled,
} from './auth.js';
import type { Env } from './types.js';

const ORIGIN = 'https://slides.example.com';

const ssoEnv: Env = {
  SSO_NAME: 'Acme SSO',
  SSO_CLIENT_ID: 'client-123',
  SSO_CLIENT_SECRET: 'secret-456',
  SSO_AUTHORIZE_URL: 'https://sso.example.com/oauth2/authorize',
  SSO_TOKEN_URL: 'https://sso.example.com/oauth2/token',
  SSO_USERINFO_URL: 'https://sso.example.com/oauth2/userinfo',
};

describe('worker/auth settings', () => {
  it('reads single sign-on from settings and leaves it off when any part is missing', () => {
    const sso = ssoConfig(ssoEnv, ORIGIN);
    expect(sso?.name).toBe('Acme SSO');
    expect(sso?.redirectUri).toBe(`${ORIGIN}/auth/sso/callback`);
    expect(sso?.scope).toContain('openid');
    expect(ssoConfig({ ...ssoEnv, SSO_REDIRECT_URI: 'https://x.test/cb' }, ORIGIN)?.redirectUri).toBe(
      'https://x.test/cb',
    );
    expect(ssoConfig({ ...ssoEnv, SSO_CLIENT_SECRET: '' }, ORIGIN)).toBeNull();
    expect(ssoEnabled({})).toBe(false);
  });

  it('reads the admin email from settings', () => {
    expect(adminEmail({ ADMIN_EMAIL: ' Admin@Example.com ' })).toBe('admin@example.com');
    expect(adminEmail({})).toBe('');
  });

  it('generates compliant PKCE verifier and S256 challenge', async () => {
    const { verifier, challenge } = await generatePkce();
    expect(verifier.length).toBeGreaterThan(20);
    expect(challenge.length).toBeGreaterThan(20);
    expect(verifier).not.toMatch(/[+/=]/);
    expect(challenge).not.toMatch(/[+/=]/);
  });

  it('builds the SSO authorization URL from settings', async () => {
    const { url, state } = await createSsoAuthorizationUrl(ssoEnv, ORIGIN, `${ORIGIN}/s/deck`);
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://sso.example.com');
    expect(parsed.searchParams.get('client_id')).toBe('client-123');
    expect(parsed.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/sso/callback`);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('state')).toBe(state);
    await expect(createSsoAuthorizationUrl({}, ORIGIN, '/')).rejects.toThrow(/not set up/);
  });

  it('only returns to this site or localhost after sign-in', async () => {
    const returnOf = async (target: string) => {
      const { cookieValue } = await createSsoAuthorizationUrl(ssoEnv, ORIGIN, target);
      const json = atob(cookieValue.replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(json).returnTo as string;
    };
    expect(await returnOf('https://evil.example/steal')).toBe('/');
    expect(await returnOf(`${ORIGIN}/s/deck`)).toBe(`${ORIGIN}/s/deck`);
    expect(await returnOf('http://localhost:5173/')).toBe('http://localhost:5173/');
    expect(await returnOf('/s/deck')).toBe('/s/deck');
  });

  it('turns off password sign-in and registration when SSO is set up', async () => {
    await expect(loginUser(ssoEnv, 'test@example.com', 'password123')).rejects.toThrow(/single sign-on/);
    await expect(registerUser(ssoEnv, 'test@example.com', 'password123', 'OPEN-1234-5678')).rejects.toThrow(
      /single sign-on/,
    );
  });

  it('signs in with a password and registers with an invite when SSO is off', async () => {
    const env: Env = { ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'correct horse' };
    await initAdminUser(env);
    const admin = await loginUser(env, 'Owner@example.com', 'correct horse');
    expect(admin.user.role).toBe('admin');
    expect(admin.token).toMatch(/^ost_/);
    await expect(loginUser(env, 'owner@example.com', 'wrong')).rejects.toThrow(/Wrong email or password/);

    const invite = await createInvite(env, 'owner@example.com');
    const member = await registerUser(env, 'member@example.com', 'long enough', invite.code);
    expect(member.user.role).toBe('user');
    await expect(registerUser(env, 'again@example.com', 'long enough', invite.code)).rejects.toThrow(
      /not valid/,
    );
  });

  it('extracts user session from query param session_token', async () => {
    const req = new Request('http://localhost:5173/?session_token=test_token_123');
    expect(await getUserFromRequest(req, {})).toBeNull();
  });
});
