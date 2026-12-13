import { describe, expect, it } from 'vitest';
import { b64url, fromB64url } from './crypto.ts';
import { hashPassword, verifyPassword } from './password.ts';
import { type Alg, softAuthenticator } from './test-authenticator.ts';
import { verifyAuthentication, verifyRegistration } from './webauthn.ts';

const site = { origin: 'https://decks.example', rpId: 'decks.example' };

describe('passkeys', () => {
  for (const alg of ['ES256', 'Ed25519', 'RS256'] as Alg[]) {
    it(`registers and signs in with ${alg}`, async () => {
      const device = await softAuthenticator(alg, site);
      const registered = await verifyRegistration(
        (await device.register('reg-challenge')).response,
        { ...site, challenge: 'reg-challenge' },
      );
      expect(registered.credentialId).toBe(device.id);
      device.counter = 1;
      const result = await verifyAuthentication(
        (await device.assert('login-challenge')).response,
        { ...site, challenge: 'login-challenge' },
        registered,
      );
      expect(result.signCount).toBe(1);
    });
  }

  it('refuses responses meant for another site, request or device', async () => {
    const device = await softAuthenticator('ES256', site);
    const registered = await verifyRegistration((await device.register('c')).response, {
      ...site,
      challenge: 'c',
    });
    const expected = { ...site, challenge: 'c2' };
    const check = async (
      response: Promise<{ response: Parameters<typeof verifyAuthentication>[0] }>,
      stored = registered,
    ) =>
      verifyAuthentication((await response).response, expected, stored).then(
        () => 'ok',
        (err: Error) => err.message,
      );

    expect(await check(device.assert('c2', { origin: 'https://evil.example' }))).toMatch(
      /different site/,
    );
    expect(await check(device.assert('other'))).toMatch(/expired/);
    expect(await check(device.assert('c2', { rpId: 'evil.example' }))).toMatch(/different site/);
    expect(await check(device.assert('c2', { flags: 0x01 }))).toMatch(/fingerprint, face or PIN/);

    const tampered = await device.assert('c2');
    const data = fromB64url(tampered.response.authenticatorData);
    data[36] ^= 0x01;
    tampered.response.authenticatorData = b64url(data);
    expect(await check(Promise.resolve(tampered))).toMatch(/signature is invalid/);

    device.counter = 3;
    expect(await check(device.assert('c2'), { ...registered, signCount: 5 })).toMatch(
      /old counter/,
    );
    const other = await softAuthenticator('ES256', site);
    other.counter = 1;
    expect(await check(other.assert('c2'))).toMatch(/signature is invalid/);
  });
});

describe('passwords', () => {
  it('verifies only the password that was hashed', async () => {
    const stored = await hashPassword('correct horse battery');
    expect(stored).toMatch(/^pbkdf2-sha256\$100000\$/);
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('correct horse battery!', stored)).toBe(false);
    expect(await verifyPassword('open-slide-placeholder', null)).toBe(false);
  });
});
