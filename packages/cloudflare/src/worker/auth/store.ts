import { bytes, type Db, int, optionalText, type Row, text } from '../db.ts';
import { randomCode, randomToken, secretHash } from './crypto.ts';
import type { RegisteredPasskey } from './webauthn.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  password TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  public_key BLOB NOT NULL,
  alg INTEGER NOT NULL,
  sign_count INTEGER NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  method TEXT NOT NULL,
  agent TEXT NOT NULL,
  read_only INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  email TEXT,
  role TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  purpose TEXT NOT NULL,
  data TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS device_links (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  claim_hash TEXT,
  code TEXT,
  user_id TEXT,
  agent TEXT,
  status TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  client_id TEXT,
  family TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  last_used_at INTEGER
);
CREATE TABLE IF NOT EXISTS oauth_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_codes (
  hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
`;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const SESSION_TTL = 30 * DAY;
const SESSION_REFRESH = DAY;
const INVITE_TTL = 7 * DAY;
const CHALLENGE_TTL = 5 * MINUTE;
export const LINK_TTL = 5 * MINUTE;

export type Role = 'owner' | 'editor';

export type User = {
  id: string;
  email: string;
  name: string;
  role: Role;
  hasPassword: boolean;
  createdAt: number;
};

export type Session = {
  id: string;
  userId: string;
  method: string;
  agent: string;
  readOnly: boolean;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
};

export type TokenKind = 'pat' | 'access' | 'refresh';

export type Token = {
  id: string;
  kind: TokenKind;
  userId: string;
  name: string;
  clientId: string | null;
  family: string | null;
  createdAt: number;
  expiresAt: number | null;
  lastUsedAt: number | null;
};

export type DeviceLink = {
  id: string;
  kind: 'pull' | 'push';
  secretHash: string;
  claimHash: string | null;
  code: string | null;
  userId: string | null;
  agent: string | null;
  status: 'waiting' | 'claimed' | 'approved' | 'denied' | 'used';
  expiresAt: number;
};

export type OAuthClient = { id: string; name: string; redirectUris: string[]; createdAt: number };

export class AuthError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const toUser = (row: Row): User => ({
  id: text(row.id),
  email: text(row.email),
  name: text(row.name),
  role: text(row.role) === 'owner' ? 'owner' : 'editor',
  hasPassword: row.password != null,
  createdAt: int(row.created_at),
});

const toSession = (row: Row): Session => ({
  id: text(row.id),
  userId: text(row.user_id),
  method: text(row.method),
  agent: text(row.agent),
  readOnly: int(row.read_only) === 1,
  createdAt: int(row.created_at),
  lastSeenAt: int(row.last_seen_at),
  expiresAt: int(row.expires_at),
});

const toToken = (row: Row): Token => ({
  id: text(row.id),
  kind: text(row.kind) as TokenKind,
  userId: text(row.user_id),
  name: text(row.name),
  clientId: optionalText(row.client_id),
  family: optionalText(row.family),
  createdAt: int(row.created_at),
  expiresAt: row.expires_at == null ? null : int(row.expires_at),
  lastUsedAt: row.last_used_at == null ? null : int(row.last_used_at),
});

const toLink = (row: Row): DeviceLink => ({
  id: text(row.id),
  kind: text(row.kind) === 'push' ? 'push' : 'pull',
  secretHash: text(row.secret_hash),
  claimHash: optionalText(row.claim_hash),
  code: optionalText(row.code),
  userId: optionalText(row.user_id),
  agent: optionalText(row.agent),
  status: text(row.status) as DeviceLink['status'],
  expiresAt: int(row.expires_at),
});

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function emailProblem(email: unknown): string | null {
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return 'Enter a valid email address.';
  }
  return email.length > 254 ? 'That email address is too long.' : null;
}

export function cleanName(name: unknown, fallback: string): string {
  const value = typeof name === 'string' ? name.trim().slice(0, 80) : '';
  return value || fallback;
}

export class AuthStore {
  constructor(private readonly db: Db) {
    for (const statement of SCHEMA.split(';')) {
      if (statement.trim()) db.exec(statement);
    }
  }

  userCount(): number {
    return int(this.db.exec('SELECT count(*) AS n FROM users')[0]?.n);
  }

  users(): User[] {
    return this.db.exec('SELECT * FROM users ORDER BY created_at').map(toUser);
  }

  user(id: string): User | null {
    const row = this.db.exec('SELECT * FROM users WHERE id = ?', id)[0];
    return row ? toUser(row) : null;
  }

  credentialsFor(email: string): { user: User; password: string | null } | null {
    const row = this.db.exec('SELECT * FROM users WHERE email = ?', normalizeEmail(email))[0];
    return row ? { user: toUser(row), password: optionalText(row.password) } : null;
  }

  passwordHash(userId: string): string | null {
    return optionalText(
      this.db.exec('SELECT password FROM users WHERE id = ?', userId)[0]?.password,
    );
  }

  createUser(input: {
    id?: string;
    email: string;
    name: string;
    role: Role;
    password: string | null;
  }): User {
    const email = normalizeEmail(input.email);
    if (this.db.exec('SELECT 1 FROM users WHERE email = ?', email).length > 0) {
      throw new AuthError(409, 'An account with that email already exists.');
    }
    const id = input.id ?? randomToken(16);
    this.db.exec(
      'INSERT INTO users (id, email, name, role, password, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      email,
      input.name,
      input.role,
      input.password,
      Date.now(),
    );
    return this.user(id) as User;
  }

  createUserWithPasskey(
    input: Parameters<AuthStore['createUser']>[0],
    passkey: RegisteredPasskey,
    passkeyName: string,
    inviteId?: string,
  ): User {
    return this.db.transaction(() => {
      const user = this.createUser(input);
      this.addPasskey(user.id, passkey, passkeyName);
      if (inviteId) this.deleteInvite(inviteId);
      return user;
    });
  }

  updateUser(id: string, changes: { name?: string; role?: Role }): void {
    if (changes.name !== undefined)
      this.db.exec('UPDATE users SET name = ? WHERE id = ?', changes.name, id);
    if (changes.role !== undefined)
      this.db.exec('UPDATE users SET role = ? WHERE id = ?', changes.role, id);
  }

  setPassword(id: string, hash: string | null): void {
    this.db.exec('UPDATE users SET password = ? WHERE id = ?', hash, id);
  }

  deleteUser(id: string): void {
    this.db.transaction(() => {
      for (const table of ['passkeys', 'sessions', 'tokens']) {
        this.db.exec(`DELETE FROM ${table} WHERE user_id = ?`, id);
      }
      this.db.exec('DELETE FROM users WHERE id = ?', id);
    });
  }

  ownerCount(): number {
    return int(this.db.exec("SELECT count(*) AS n FROM users WHERE role = 'owner'")[0]?.n);
  }

  passkeys(userId: string) {
    return this.db
      .exec(
        'SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at',
        userId,
      )
      .map((row) => ({
        id: text(row.id),
        name: text(row.name),
        createdAt: int(row.created_at),
        lastUsedAt: row.last_used_at == null ? null : int(row.last_used_at),
      }));
  }

  passkey(credentialId: string) {
    const row = this.db.exec('SELECT * FROM passkeys WHERE id = ?', credentialId)[0];
    if (!row) return null;
    return {
      id: text(row.id),
      userId: text(row.user_id),
      publicKey: bytes(row.public_key),
      alg: int(row.alg),
      signCount: int(row.sign_count),
    };
  }

  addPasskey(userId: string, passkey: RegisteredPasskey, name: string): void {
    if (this.passkey(passkey.credentialId)) {
      throw new AuthError(409, 'This passkey is already registered.');
    }
    this.db.exec(
      'INSERT INTO passkeys (id, user_id, public_key, alg, sign_count, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      passkey.credentialId,
      userId,
      passkey.publicKey,
      passkey.alg,
      passkey.signCount,
      name,
      Date.now(),
    );
  }

  usePasskey(credentialId: string, signCount: number): void {
    this.db.exec(
      'UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?',
      signCount,
      Date.now(),
      credentialId,
    );
  }

  removePasskey(userId: string, credentialId: string): boolean {
    return (
      this.db.exec(
        'DELETE FROM passkeys WHERE id = ? AND user_id = ? RETURNING id',
        credentialId,
        userId,
      ).length > 0
    );
  }

  async createSession(
    userId: string,
    opts: { method: string; agent: string; readOnly?: boolean; ttl?: number },
  ): Promise<{ token: string; session: Session }> {
    const token = randomToken(32);
    const now = Date.now();
    const id = randomToken(9);
    this.db.exec(
      `INSERT INTO sessions (id, hash, user_id, method, agent, read_only, created_at, last_seen_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      await secretHash(token),
      userId,
      opts.method,
      opts.agent.slice(0, 300),
      opts.readOnly ? 1 : 0,
      now,
      now,
      now + (opts.ttl ?? SESSION_TTL),
    );
    this.prune();
    const session = toSession(this.db.exec('SELECT * FROM sessions WHERE id = ?', id)[0]);
    return { token, session };
  }

  /** The live session for a cookie token, sliding its expiry forward once a day. */
  async session(token: string): Promise<{ session: Session; user: User } | null> {
    const row = this.db.exec('SELECT * FROM sessions WHERE hash = ?', await secretHash(token))[0];
    if (!row) return null;
    const session = toSession(row);
    const now = Date.now();
    if (session.expiresAt <= now) {
      this.db.exec('DELETE FROM sessions WHERE id = ?', session.id);
      return null;
    }
    const user = this.user(session.userId);
    if (!user) return null;
    if (!session.readOnly && now - session.lastSeenAt > SESSION_REFRESH) {
      session.lastSeenAt = now;
      session.expiresAt = now + SESSION_TTL;
      this.db.exec(
        'UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?',
        now,
        session.expiresAt,
        session.id,
      );
    }
    return { session, user };
  }

  sessions(userId: string): Session[] {
    return this.db
      .exec(
        'SELECT * FROM sessions WHERE user_id = ? AND read_only = 0 AND expires_at > ? ORDER BY last_seen_at DESC',
        userId,
        Date.now(),
      )
      .map(toSession);
  }

  revokeSession(userId: string, id: string): boolean {
    return (
      this.db.exec('DELETE FROM sessions WHERE id = ? AND user_id = ? RETURNING id', id, userId)
        .length > 0
    );
  }

  revokeOtherSessions(userId: string, keepId: string): void {
    this.db.exec('DELETE FROM sessions WHERE user_id = ? AND id != ?', userId, keepId);
  }

  saveChallenge(purpose: string, data: unknown): { id: string; challenge: string } {
    const id = randomToken(12);
    const challenge = randomToken(32);
    this.db.exec(
      'INSERT INTO challenges (id, challenge, purpose, data, expires_at) VALUES (?, ?, ?, ?, ?)',
      id,
      challenge,
      purpose,
      JSON.stringify(data ?? null),
      Date.now() + CHALLENGE_TTL,
    );
    return { id, challenge };
  }

  /** Removes and returns a challenge; each can be answered once. */
  takeChallenge<T>(id: unknown, purpose: string): { challenge: string; data: T } | null {
    if (typeof id !== 'string') return null;
    const row = this.db.exec(
      'DELETE FROM challenges WHERE id = ? AND purpose = ? AND expires_at > ? RETURNING challenge, data',
      id,
      purpose,
      Date.now(),
    )[0];
    return row ? { challenge: text(row.challenge), data: JSON.parse(text(row.data)) as T } : null;
  }

  async createInvite(input: { email: string | null; role: Role; createdBy: string }) {
    const token = randomToken(24);
    const id = randomToken(9);
    const now = Date.now();
    this.db.exec(
      'INSERT INTO invites (id, hash, email, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      await secretHash(token),
      input.email ? normalizeEmail(input.email) : null,
      input.role,
      input.createdBy,
      now,
      now + INVITE_TTL,
    );
    return { id, token, expiresAt: now + INVITE_TTL };
  }

  async invite(token: unknown) {
    if (typeof token !== 'string' || token.length > 100) return null;
    const row = this.db.exec(
      'SELECT * FROM invites WHERE hash = ? AND expires_at > ?',
      await secretHash(token),
      Date.now(),
    )[0];
    if (!row) return null;
    return {
      id: text(row.id),
      email: optionalText(row.email),
      role: (text(row.role) === 'owner' ? 'owner' : 'editor') as Role,
    };
  }

  invites() {
    return this.db
      .exec('SELECT * FROM invites WHERE expires_at > ? ORDER BY created_at DESC', Date.now())
      .map((row) => ({
        id: text(row.id),
        email: optionalText(row.email),
        role: text(row.role),
        createdAt: int(row.created_at),
        expiresAt: int(row.expires_at),
      }));
  }

  deleteInvite(id: string): boolean {
    return this.db.exec('DELETE FROM invites WHERE id = ? RETURNING id', id).length > 0;
  }

  async createLink(kind: DeviceLink['kind'], init: { userId?: string; agent?: string }) {
    const id = randomToken(12);
    const secret = randomToken(32);
    this.db.exec(
      `INSERT INTO device_links (id, kind, secret_hash, code, user_id, agent, status, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?)`,
      id,
      kind,
      await secretHash(secret),
      kind === 'pull' ? randomCode() : null,
      init.userId ?? null,
      init.agent?.slice(0, 300) ?? null,
      Date.now() + LINK_TTL,
    );
    return { link: this.link(id) as DeviceLink, secret };
  }

  link(id: unknown): DeviceLink | null {
    if (typeof id !== 'string') return null;
    const row = this.db.exec(
      'SELECT * FROM device_links WHERE id = ? AND expires_at > ?',
      id,
      Date.now(),
    )[0];
    return row ? toLink(row) : null;
  }

  updateLink(
    id: string,
    changes: Partial<Pick<DeviceLink, 'status' | 'userId' | 'claimHash' | 'code' | 'agent'>>,
  ): void {
    const columns: Record<string, string> = {
      status: 'status',
      userId: 'user_id',
      claimHash: 'claim_hash',
      code: 'code',
      agent: 'agent',
    };
    for (const [key, value] of Object.entries(changes)) {
      this.db.exec(`UPDATE device_links SET ${columns[key]} = ? WHERE id = ?`, value ?? null, id);
    }
  }

  /** Marks an approved link used; true only for the one caller that does so. */
  consumeLink(id: string): boolean {
    return (
      this.db.exec(
        "UPDATE device_links SET status = 'used' WHERE id = ? AND status = 'approved' AND expires_at > ? RETURNING id",
        id,
        Date.now(),
      ).length > 0
    );
  }

  async createToken(input: {
    kind: TokenKind;
    userId: string;
    name: string;
    clientId?: string;
    family?: string;
    ttl?: number;
  }): Promise<{ secret: string; token: Token }> {
    const prefix = { pat: 'osp', access: 'osa', refresh: 'osr' }[input.kind];
    const secret = `${prefix}_${randomToken(32)}`;
    const id = randomToken(9);
    const now = Date.now();
    this.db.exec(
      `INSERT INTO tokens (id, hash, kind, user_id, name, client_id, family, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      await secretHash(secret),
      input.kind,
      input.userId,
      input.name.slice(0, 80),
      input.clientId ?? null,
      input.family ?? null,
      now,
      input.ttl ? now + input.ttl : null,
    );
    return { secret, token: toToken(this.db.exec('SELECT * FROM tokens WHERE id = ?', id)[0]) };
  }

  async token(secret: string, kinds: TokenKind[]): Promise<{ token: Token; user: User } | null> {
    const row = this.db.exec('SELECT * FROM tokens WHERE hash = ?', await secretHash(secret))[0];
    if (!row) return null;
    const token = toToken(row);
    if (!kinds.includes(token.kind)) return null;
    if (token.expiresAt !== null && token.expiresAt <= Date.now()) return null;
    const user = this.user(token.userId);
    if (!user) return null;
    if (!token.lastUsedAt || Date.now() - token.lastUsedAt > MINUTE) {
      this.db.exec('UPDATE tokens SET last_used_at = ? WHERE id = ?', Date.now(), token.id);
    }
    return { token, user };
  }

  tokens(userId: string, kinds: TokenKind[]): Token[] {
    return this.db
      .exec('SELECT * FROM tokens WHERE user_id = ? ORDER BY created_at DESC', userId)
      .map(toToken)
      .filter((t) => kinds.includes(t.kind) && (t.expiresAt === null || t.expiresAt > Date.now()));
  }

  deleteToken(id: string): void {
    this.db.exec('DELETE FROM tokens WHERE id = ?', id);
  }

  revokeToken(userId: string, id: string): boolean {
    const row = this.db.exec('SELECT * FROM tokens WHERE id = ? AND user_id = ?', id, userId)[0];
    if (!row) return false;
    const token = toToken(row);
    if (token.family) this.revokeFamily(token.family);
    else this.deleteToken(id);
    return true;
  }

  revokeFamily(family: string): void {
    this.db.exec('DELETE FROM tokens WHERE family = ?', family);
  }

  revokeClient(userId: string, clientId: string): void {
    this.db.exec('DELETE FROM tokens WHERE user_id = ? AND client_id = ?', userId, clientId);
  }

  createClient(name: string, redirectUris: string[]): OAuthClient {
    const id = randomToken(16);
    this.db.exec(
      'INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)',
      id,
      name,
      JSON.stringify(redirectUris),
      Date.now(),
    );
    return this.client(id) as OAuthClient;
  }

  client(id: unknown): OAuthClient | null {
    if (typeof id !== 'string') return null;
    const row = this.db.exec('SELECT * FROM oauth_clients WHERE id = ?', id)[0];
    if (!row) return null;
    return {
      id: text(row.id),
      name: text(row.name),
      redirectUris: JSON.parse(text(row.redirect_uris)) as string[],
      createdAt: int(row.created_at),
    };
  }

  async saveCode(input: {
    clientId: string;
    userId: string;
    redirectUri: string;
    challenge: string;
  }): Promise<string> {
    const code = randomToken(32);
    this.db.exec(
      'INSERT INTO oauth_codes (hash, client_id, user_id, redirect_uri, challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      await secretHash(code),
      input.clientId,
      input.userId,
      input.redirectUri,
      input.challenge,
      Date.now() + 10 * MINUTE,
    );
    return code;
  }

  async takeCode(code: string) {
    const row = this.db.exec(
      'DELETE FROM oauth_codes WHERE hash = ? RETURNING *',
      await secretHash(code),
    )[0];
    if (!row || int(row.expires_at) <= Date.now()) return null;
    return {
      clientId: text(row.client_id),
      userId: text(row.user_id),
      redirectUri: text(row.redirect_uri),
      challenge: text(row.challenge),
    };
  }

  allow(key: string, limit: number, windowMs: number): boolean {
    const now = Date.now();
    const row = this.db.exec('SELECT window_start, count FROM rate_limits WHERE key = ?', key)[0];
    if (!row || int(row.window_start) + windowMs <= now) {
      this.db.exec(
        'INSERT OR REPLACE INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)',
        key,
        now,
      );
      return true;
    }
    if (int(row.count) >= limit) return false;
    this.db.exec('UPDATE rate_limits SET count = count + 1 WHERE key = ?', key);
    return true;
  }

  prune(): void {
    const now = Date.now();
    this.db.exec('DELETE FROM sessions WHERE expires_at <= ?', now);
    this.db.exec('DELETE FROM invites WHERE expires_at <= ?', now);
    this.db.exec('DELETE FROM challenges WHERE expires_at <= ?', now);
    this.db.exec('DELETE FROM device_links WHERE expires_at <= ?', now);
    this.db.exec('DELETE FROM oauth_codes WHERE expires_at <= ?', now);
    this.db.exec('DELETE FROM tokens WHERE expires_at IS NOT NULL AND expires_at <= ?', now);
    this.db.exec('DELETE FROM rate_limits WHERE window_start <= ?', now - DAY);
    this.db.exec(
      `DELETE FROM oauth_clients WHERE created_at <= ?
         AND id NOT IN (SELECT client_id FROM tokens WHERE client_id IS NOT NULL)`,
      now - 30 * DAY,
    );
  }
}
