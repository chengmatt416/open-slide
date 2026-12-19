import type { Env } from './types.js';

export type AssetEntry = {
  name: string;
  size: number;
  createdAt: number;
  mtime: number;
  mime: string;
  url: string;
  unused: boolean;
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, mcp-session-id',
  'Access-Control-Allow-Credentials': 'true',
};

const memoryAssetsList = new Map<string, AssetEntry[]>();
const memoryAssetBytes = new Map<string, ArrayBuffer>();

function scopeKey(scope: string): string {
  return `assets_manifest:${scope}`;
}

function assetKey(scope: string, filename: string): string {
  return `asset_bytes:${scope}:${filename}`;
}

function buildAssetUrl(scope: string, filename: string): string {
  const encodedPath = filename
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/__assets/${encodeURIComponent(scope)}/${encodedPath}`;
}

function parseAssetFilename(rawPath: string): string | null {
  const segments = rawPath.split('/').map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return '';
    }
  });
  if (
    segments.length === 0 ||
    segments.some(
      (seg) => !seg || seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\'),
    )
  ) {
    return null;
  }
  return segments.join('/');
}

export async function deleteScopeAssets(env: Env, scope: string): Promise<void> {
  const list = await getAssetsList(env, scope);
  for (const entry of list) {
    if (env.OPENSLIDE_KV) {
      await env.OPENSLIDE_KV.delete(assetKey(scope, entry.name));
    } else {
      memoryAssetBytes.delete(assetKey(scope, entry.name));
    }
  }
  if (env.OPENSLIDE_KV) {
    await env.OPENSLIDE_KV.delete(scopeKey(scope));
  } else {
    memoryAssetsList.delete(scope);
  }
}

export async function getAssetsList(env: Env, scope: string): Promise<AssetEntry[]> {
  if (env.OPENSLIDE_KV) {
    const raw = await env.OPENSLIDE_KV.get(scopeKey(scope));
    return raw ? JSON.parse(raw) : [];
  }
  return memoryAssetsList.get(scope) ?? [];
}

export async function saveAssetsList(env: Env, scope: string, list: AssetEntry[]): Promise<void> {
  if (env.OPENSLIDE_KV) {
    await env.OPENSLIDE_KV.put(scopeKey(scope), JSON.stringify(list));
  } else {
    memoryAssetsList.set(scope, list);
  }
}

export async function addAssetFromData(
  env: Env,
  scope: string,
  filename: string,
  bytes: ArrayBuffer,
  mime: string,
): Promise<AssetEntry> {
  const entry: AssetEntry = {
    name: filename,
    size: bytes.byteLength,
    createdAt: Date.now(),
    mtime: Date.now(),
    mime,
    url: buildAssetUrl(scope, filename),
    unused: false,
  };
  if (env.OPENSLIDE_KV) {
    await env.OPENSLIDE_KV.put(assetKey(scope, filename), bytes);
  } else {
    memoryAssetBytes.set(assetKey(scope, filename), bytes);
  }
  const list = await getAssetsList(env, scope);
  const updated = list.filter((a) => a.name !== filename);
  updated.push(entry);
  await saveAssetsList(env, scope, updated);
  return entry;
}

export async function handleAssetsRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname, searchParams } = url;
  const method = request.method;

  // Path pattern matches:
  // /__assets/:scope/usages -> not valid, usages is under file
  // /__assets/:scope/:file/usages
  // /__assets/:scope/:file
  // /__assets/:scope

  const usagesMatch = pathname.match(/^\/__assets\/([^/]+)\/(.+)\/usages$/);
  if (usagesMatch && method === 'GET') {
    return new Response(JSON.stringify({ usages: [], totalCount: 0 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const listMatch = pathname.match(/^\/__assets\/([^/]+)\/?$/);
  if (listMatch && method === 'GET') {
    const scope = decodeURIComponent(listMatch[1]);
    const assets = await getAssetsList(env, scope);
    return new Response(JSON.stringify({ assets }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const fileMatch = pathname.match(/^\/__assets\/([^/]+)\/(.+)$/);
  if (fileMatch) {
    const scope = decodeURIComponent(fileMatch[1]);
    const filename = parseAssetFilename(fileMatch[2]);
    if (!filename) {
      return new Response(JSON.stringify({ error: 'Invalid asset path' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }

    if (method === 'GET') {
      let bytes: ArrayBuffer | null = null;
      if (env.OPENSLIDE_KV) {
        bytes = await env.OPENSLIDE_KV.get(assetKey(scope, filename), 'arrayBuffer');
      } else {
        bytes = memoryAssetBytes.get(assetKey(scope, filename)) ?? null;
      }

      if (!bytes) {
        return new Response('Asset not found', { status: 404, headers: CORS_HEADERS });
      }

      const list = await getAssetsList(env, scope);
      const meta = list.find((a) => a.name === filename);
      const ct = meta?.mime || 'application/octet-stream';

      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': ct,
          'Cache-Control': 'public, max-age=86400',
          ...CORS_HEADERS,
        },
      });
    }

    if (method === 'POST') {
      const overwrite = searchParams.get('overwrite') === '1';
      const list = await getAssetsList(env, scope);
      const existing = list.find((a) => a.name === filename);
      if (existing && !overwrite) {
        return new Response(JSON.stringify({ error: 'Asset already exists' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }

      const bytes = await request.arrayBuffer();
      const ct = request.headers.get('content-type') || 'application/octet-stream';

      if (env.OPENSLIDE_KV) {
        await env.OPENSLIDE_KV.put(assetKey(scope, filename), bytes);
      } else {
        memoryAssetBytes.set(assetKey(scope, filename), bytes);
      }

      const now = Date.now();
      const entry: AssetEntry = {
        name: filename,
        size: bytes.byteLength,
        createdAt: existing?.createdAt ?? now,
        mtime: now,
        mime: ct,
        url: buildAssetUrl(scope, filename),
        unused: false,
      };

      const filtered = list.filter((a) => a.name !== filename);
      filtered.push(entry);
      await saveAssetsList(env, scope, filtered);

      return new Response(JSON.stringify(entry), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }

    if (method === 'PATCH') {
      const body = ((await request.json().catch(() => ({}))) as any) || {};
      const newName = body.name?.trim();
      if (!newName) {
        return new Response(JSON.stringify({ error: 'Missing new name' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }

      let bytes: ArrayBuffer | null = null;
      if (env.OPENSLIDE_KV) {
        bytes = await env.OPENSLIDE_KV.get(assetKey(scope, filename), 'arrayBuffer');
      } else {
        bytes = memoryAssetBytes.get(assetKey(scope, filename)) ?? null;
      }

      if (!bytes) {
        return new Response(JSON.stringify({ error: 'Asset not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }

      // Store under new key and remove old
      if (env.OPENSLIDE_KV) {
        await env.OPENSLIDE_KV.put(assetKey(scope, newName), bytes);
        await env.OPENSLIDE_KV.delete(assetKey(scope, filename));
      } else {
        memoryAssetBytes.set(assetKey(scope, newName), bytes);
        memoryAssetBytes.delete(assetKey(scope, filename));
      }

      const list = await getAssetsList(env, scope);
      const target = list.find((a) => a.name === filename);
      if (target) {
        target.name = newName;
        target.mtime = Date.now();
        target.url = buildAssetUrl(scope, newName);
      }
      await saveAssetsList(env, scope, list);

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }

    if (method === 'DELETE') {
      if (env.OPENSLIDE_KV) {
        await env.OPENSLIDE_KV.delete(assetKey(scope, filename));
      } else {
        memoryAssetBytes.delete(assetKey(scope, filename));
      }

      const list = await getAssetsList(env, scope);
      const updated = list.filter((a) => a.name !== filename);
      await saveAssetsList(env, scope, updated);

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
  }

  return new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}
