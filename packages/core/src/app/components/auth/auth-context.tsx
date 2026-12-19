import type React from 'react';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export interface User {
  email: string;
  role: 'admin' | 'user';
  name?: string;
  avatar?: string;
}

export interface InviteCode {
  code: string;
  createdBy: string;
  createdAt: string;
  used: boolean;
  usedBy?: string;
  usedAt?: string;
}

export interface AuthContextType {
  user: User | null;
  loading: boolean;
  loginWithSSO: (returnTo?: string) => void;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (
    email: string,
    password: string,
    activationCode: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  listInvites: () => Promise<InviteCode[]>;
  createInvite: () => Promise<InviteCode>;
  getMcpToken: () => Promise<{ token: string; scope: string }>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const SESSION_STORAGE_KEY = 'os_session_token';

function consumeUrlSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const sessionToken = url.searchParams.get('session_token');
  if (!sessionToken) return null;
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, sessionToken);
  } catch {}
  // biome-ignore lint/suspicious/noDocumentCookie: Needed for local dev loopback session sync
  document.cookie = `os_session=${sessionToken}; path=/; max-age=2592000; SameSite=Lax`;
  url.searchParams.delete('session_token');
  window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
  return sessionToken;
}

function getStoredSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  const fromUrl = consumeUrlSessionToken();
  if (fromUrl) return fromUrl;
  try {
    return window.localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function clearStoredSessionToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {}
  // biome-ignore lint/suspicious/noDocumentCookie: Clear client session cookie on logout
  document.cookie = 'os_session=; path=/; max-age=0; SameSite=Lax';
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const token = getStoredSessionToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

const authHeaders = getAuthHeaders;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      consumeUrlSessionToken();
      const res = await fetch('/api/auth/me', {
        headers: authHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as { user?: User | null };
        if (data.user) {
          setUser(data.user);
        } else {
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    consumeUrlSessionToken();
    refreshUser();
  }, [refreshUser]);

  const loginWithSSO = useCallback((returnTo?: string) => {
    const target = returnTo || (typeof window !== 'undefined' ? window.location.href : '/');
    window.location.href = `/auth/sso/login?return_to=${encodeURIComponent(target)}`;
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { user?: User; error?: string };
      if (!res.ok) {
        return { ok: false, error: data.error || 'Login failed' };
      }
      if (data.user) setUser(data.user);
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: (err as Error).message || 'Login failed' };
    }
  }, []);

  const register = useCallback(async (email: string, password: string, activationCode: string) => {
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ email, password, activationCode }),
      });
      const data = (await res.json()) as { user?: User; error?: string };
      if (!res.ok) {
        return { ok: false, error: data.error || 'Registration failed' };
      }
      if (data.user) setUser(data.user);
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: (err as Error).message || 'Registration failed' };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
      });
    } finally {
      clearStoredSessionToken();
      setUser(null);
    }
  }, []);

  const listInvites = useCallback(async (): Promise<InviteCode[]> => {
    const res = await fetch('/api/auth/invites', {
      headers: authHeaders(),
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to fetch activation codes');
    const data = (await res.json()) as { invites?: InviteCode[] };
    return data.invites || [];
  }, []);

  const createInvite = useCallback(async (): Promise<InviteCode> => {
    const res = await fetch('/api/auth/invites', {
      method: 'POST',
      headers: authHeaders(),
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to generate activation code');
    const data = (await res.json()) as { invite: InviteCode };
    return data.invite;
  }, []);

  const getMcpToken = useCallback(async () => {
    const res = await fetch('/api/auth/mcp-token', {
      method: 'POST',
      headers: authHeaders(),
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to generate MCP OAuth Token');
    return (await res.json()) as { token: string; scope: string };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        loginWithSSO,
        login,
        register,
        logout,
        listInvites,
        createInvite,
        getMcpToken,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
