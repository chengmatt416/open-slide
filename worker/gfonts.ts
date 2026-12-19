import type { Env } from './types.js';

const CATALOG_URL = 'https://fonts.google.com/metadata/fonts';
const CATALOG_TTL = 60 * 60 * 1000;
const LEGACY_UA = 'Mozilla/5.0';
const FONT_EXTS = new Set(['ttf', 'otf', 'woff', 'woff2']);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, mcp-session-id',
  'Access-Control-Allow-Credentials': 'true',
};

export type CatalogEntry = {
  family: string;
  category: string;
  variants: string[];
  popularity: number;
};

let memoryCatalogCache: { at: number; entries: CatalogEntry[] } | null = null;
let catalogInflight: Promise<CatalogEntry[]> | null = null;

export async function loadCatalog(env?: Env): Promise<CatalogEntry[]> {
  if (memoryCatalogCache && Date.now() - memoryCatalogCache.at < CATALOG_TTL) {
    return memoryCatalogCache.entries;
  }
  if (catalogInflight) return catalogInflight;

  catalogInflight = (async () => {
    // Check KV cache
    if (env?.OPENSLIDE_KV) {
      try {
        const cached = await env.OPENSLIDE_KV.get('gfonts:catalog');
        if (cached) {
          const parsed = JSON.parse(cached) as CatalogEntry[];
          memoryCatalogCache = { at: Date.now(), entries: parsed };
          return parsed;
        }
      } catch {}
    }

    const res = await fetch(CATALOG_URL);
    if (!res.ok) throw new Error(`metadata ${res.status}`);
    const text = await res.text();
    const start = text.indexOf('{');
    const data = JSON.parse(start > 0 ? text.slice(start) : text) as {
      familyMetadataList?: Array<{
        family: string;
        category?: string;
        fonts?: Record<string, unknown>;
        popularity?: number;
      }>;
    };
    const entries: CatalogEntry[] = (data.familyMetadataList ?? []).map((f) => ({
      family: f.family,
      category: f.category ?? '',
      variants: Object.keys(f.fonts ?? {}),
      popularity: typeof f.popularity === 'number' ? f.popularity : Number.MAX_SAFE_INTEGER,
    }));

    memoryCatalogCache = { at: Date.now(), entries };
    if (env?.OPENSLIDE_KV) {
      await env.OPENSLIDE_KV.put('gfonts:catalog', JSON.stringify(entries), {
        expirationTtl: 86400,
      }).catch(() => {});
    }
    return entries;
  })();

  try {
    return await catalogInflight;
  } finally {
    catalogInflight = null;
  }
}

function cssFamilyParam(family: string): string {
  return encodeURIComponent(family).replace(/%20/g, '+');
}

export async function resolveFontFile(
  family: string,
  variant: string,
): Promise<{ url: string; ext: string } | null> {
  const italic = /i(talic)?$/.test(variant);
  const weight = variant.replace(/i(talic)?$/, '') || '400';
  const style = italic ? `${weight}italic` : weight;
  const cssUrl = `https://fonts.googleapis.com/css?family=${cssFamilyParam(family)}:${style}`;
  const css = await fetch(cssUrl, { headers: { 'user-agent': LEGACY_UA } });
  if (!css.ok) return null;
  const body = await css.text();
  const match = body.match(/url\((https:\/\/[^)]+)\)/);
  if (!match) return null;
  let parsed: URL;
  try {
    parsed = new URL(match[1]);
  } catch {
    return null;
  }
  if (!parsed.hostname.toLowerCase().endsWith('gstatic.com')) return null;
  const rawExt = parsed.pathname.split('.').pop()?.toLowerCase() ?? '';
  const ext = FONT_EXTS.has(rawExt) ? rawExt : 'ttf';
  return { url: parsed.toString(), ext };
}

export async function handleGfontsRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname, searchParams } = url;

  if (pathname === '/__gfonts/search') {
    try {
      const q = (searchParams.get('q') ?? '').trim().toLowerCase();
      const limit = Number(searchParams.get('limit')) || 30;
      let entries = await loadCatalog(env);
      if (q) entries = entries.filter((e) => e.family.toLowerCase().includes(q));
      const items = entries
        .slice()
        .sort((a, b) => a.popularity - b.popularity)
        .slice(0, limit)
        .map((e) => ({ family: e.family, category: e.category, variants: e.variants }));
      return new Response(JSON.stringify(items), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600',
          ...CORS_HEADERS,
        },
      });
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message || 'Failed to search Google Fonts' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
  }

  if (pathname === '/__gfonts/download') {
    try {
      const family = searchParams.get('family');
      const variant = searchParams.get('variant') || '400';
      if (!family) {
        return new Response(JSON.stringify({ error: 'missing family' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      const resolved = await resolveFontFile(family, variant);
      if (!resolved) {
        return new Response(JSON.stringify({ error: 'font not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      const upstream = await fetch(resolved.url);
      if (!upstream.ok) {
        return new Response(JSON.stringify({ error: `gstatic ${upstream.status}` }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      const ct = upstream.headers.get('content-type') ?? 'font/ttf';
      const body = await upstream.arrayBuffer();
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': ct,
          'x-font-ext': resolved.ext,
          'Cache-Control': 'public, max-age=86400',
          ...CORS_HEADERS,
        },
      });
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message || 'Failed to download font' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
  }

  return new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

export async function handleSvglRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const { pathname, searchParams } = url;

  if (pathname === '/__svgl/search') {
    try {
      const params = new URLSearchParams();
      const q = searchParams.get('q');
      const limit = searchParams.get('limit');
      if (q) params.set('search', q);
      if (limit) params.set('limit', limit);
      const qs = params.toString();
      const target = `https://api.svgl.app/${qs ? `?${qs}` : ''}`;
      const upstream = await fetch(target);
      if (upstream.status === 404) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      const data = await upstream.text();
      return new Response(data, {
        status: upstream.status,
        headers: {
          'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
          'Cache-Control': 'public, max-age=3600',
          ...CORS_HEADERS,
        },
      });
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message || 'SVGL search failed' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
  }

  if (pathname === '/__svgl/svg') {
    try {
      const u = searchParams.get('u');
      if (!u) {
        return new Response(JSON.stringify({ error: 'missing u' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      let parsed: URL;
      try {
        parsed = new URL(u);
      } catch {
        return new Response(JSON.stringify({ error: 'invalid u' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      if (parsed.protocol !== 'https:') {
        return new Response(JSON.stringify({ error: 'https only' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      const host = parsed.hostname.toLowerCase();
      if (host !== 'svgl.app' && !host.endsWith('.svgl.app')) {
        return new Response(JSON.stringify({ error: 'host not allowed' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
      }
      const upstream = await fetch(parsed.toString());
      const ct = upstream.headers.get('content-type') ?? 'image/svg+xml';
      const body = await upstream.arrayBuffer();
      return new Response(body, {
        status: upstream.status,
        headers: {
          'Content-Type': ct,
          'Cache-Control': 'public, max-age=86400',
          ...CORS_HEADERS,
        },
      });
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message || 'SVGL download failed' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }
  }

  return new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}
