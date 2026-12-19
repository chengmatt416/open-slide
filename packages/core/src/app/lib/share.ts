import { getAuthHeaders } from '@/components/auth/auth-context';

export type ShareStatus = {
  enabled: boolean;
  token: string | null;
  url: string | null;
  createdAt: string | null;
};

export const EMPTY_SHARE_STATUS: ShareStatus = {
  enabled: false,
  token: null,
  url: null,
  createdAt: null,
};

async function parseShareResponse(res: Response): Promise<ShareStatus> {
  const body = (await res.json().catch(() => null)) as
    | (Partial<ShareStatus> & { error?: string })
    | null;
  if (!res.ok) {
    throw new Error(body?.error || `HTTP ${res.status}`);
  }
  return {
    enabled: Boolean(body?.enabled),
    token: typeof body?.token === 'string' ? body.token : null,
    url: typeof body?.url === 'string' ? body.url : null,
    createdAt: typeof body?.createdAt === 'string' ? body.createdAt : null,
  };
}

export async function getShareStatus(slideId: string): Promise<ShareStatus> {
  const res = await fetch(`/__slides/${encodeURIComponent(slideId)}/share`, {
    method: 'GET',
    headers: getAuthHeaders(),
    credentials: 'include',
    cache: 'no-store',
  });
  return parseShareResponse(res);
}

export async function enableShare(
  slideId: string,
  options?: { regenerate?: boolean },
): Promise<ShareStatus> {
  const res = await fetch(`/__slides/${encodeURIComponent(slideId)}/share`, {
    method: 'POST',
    headers: getAuthHeaders({ 'content-type': 'application/json' }),
    credentials: 'include',
    body: JSON.stringify({ regenerate: Boolean(options?.regenerate) }),
  });
  return parseShareResponse(res);
}

export async function disableShare(slideId: string): Promise<ShareStatus> {
  const res = await fetch(`/__slides/${encodeURIComponent(slideId)}/share`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
    credentials: 'include',
  });
  return parseShareResponse(res);
}

export function buildShareUrl(baseUrl: string, pageNumber?: number): string {
  if (!pageNumber || !Number.isInteger(pageNumber) || pageNumber <= 1) {
    return baseUrl;
  }
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set('p', String(pageNumber));
    return parsed.toString();
  } catch {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}p=${pageNumber}`;
  }
}
