import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ViteDevServer } from 'vite';
import { resolveSlideEntry, SLIDE_ID_RE } from '../../editing/slide-ops.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { type ApiContext, json, readBody } from './context.ts';

// GET    /__slides/:id/share  get share status for a slide
// POST   /__slides/:id/share  enable or regenerate { regenerate?: boolean }
// DELETE /__slides/:id/share  disable sharing for a slide
// GET    /api/share/:token    resolve public share token to slideId

type LocalShareRecord = {
  token: string;
  slideId: string;
  createdAt: string;
};

type LocalSharesManifest = {
  bySlideId: Record<string, LocalShareRecord>;
};

function sharesManifestPath(slidesRoot: string): string {
  return path.join(slidesRoot, '.shares.json');
}

async function readShares(slidesRoot: string): Promise<LocalSharesManifest> {
  try {
    const raw = await fs.readFile(sharesManifestPath(slidesRoot), 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalSharesManifest>;
    return {
      bySlideId: parsed.bySlideId && typeof parsed.bySlideId === 'object' ? parsed.bySlideId : {},
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { bySlideId: {} };
    throw err;
  }
}

async function writeShares(slidesRoot: string, manifest: LocalSharesManifest): Promise<void> {
  const file = sharesManifestPath(slidesRoot);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

function generateShareToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export async function removeShareForSlide(slidesRoot: string, slideId: string): Promise<void> {
  const manifest = await readShares(slidesRoot);
  if (manifest.bySlideId[slideId]) {
    delete manifest.bySlideId[slideId];
    await writeShares(slidesRoot, manifest);
  }
}

function shareResponseBody(origin: string, record: LocalShareRecord | undefined) {
  if (!record) {
    return { enabled: false, token: null, url: null, createdAt: null };
  }
  return {
    enabled: true,
    token: record.token,
    url: `${origin}/p/${encodeURIComponent(record.token)}`,
    createdAt: record.createdAt,
  };
}

export function registerShareRoutes(server: ViteDevServer, ctx: ApiContext): void {
  server.middlewares.use('/__slides', async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const match = url.pathname.match(/^\/([^/]+)\/share$/);
    if (!match) return next();

    const slideId = decodeURIComponent(match[1]);
    if (!SLIDE_ID_RE.test(slideId)) return json(res, 400, { error: 'invalid slideId' });

    const entry = resolveSlideEntry(ctx.slidesRoot, slideId);
    if (!entry) return json(res, 404, { error: 'slide not found' });

    const host = req.headers.host || 'localhost:5173';
    const origin = `http://${host}`;
    const method = req.method ?? 'GET';

    try {
      if (method === 'GET') {
        const manifest = await readShares(ctx.slidesRoot);
        res.setHeader('cache-control', 'no-store');
        return json(res, 200, shareResponseBody(origin, manifest.bySlideId[slideId]));
      }

      if (method === 'POST') {
        const requestCheck = validateMutationRequest(req);
        if (!requestCheck.ok) {
          return json(res, requestCheck.status, { error: requestCheck.error });
        }
        const body = ((await readBody(req)) as { regenerate?: unknown }) || {};
        const regenerate = body.regenerate === true;
        const manifest = await readShares(ctx.slidesRoot);
        let record = manifest.bySlideId[slideId];
        if (!record || regenerate) {
          record = {
            token: generateShareToken(),
            slideId,
            createdAt: new Date().toISOString(),
          };
          manifest.bySlideId[slideId] = record;
          await writeShares(ctx.slidesRoot, manifest);
        }
        res.setHeader('cache-control', 'no-store');
        return json(res, 200, shareResponseBody(origin, record));
      }

      if (method === 'DELETE') {
        const requestCheck = validateMutationRequest(req);
        if (!requestCheck.ok) {
          return json(res, requestCheck.status, { error: requestCheck.error });
        }
        await removeShareForSlide(ctx.slidesRoot, slideId);
        res.setHeader('cache-control', 'no-store');
        return json(res, 200, shareResponseBody(origin, undefined));
      }

      return next();
    } catch (err) {
      json(res, 500, { error: String((err as Error).message ?? err) });
    }
  });

  server.middlewares.use('/api/share', async (req, res, next) => {
    if ((req.method ?? 'GET') !== 'GET') return next();
    const url = new URL(req.url ?? '/', 'http://local');
    const match = url.pathname.match(/^\/([^/]+)$/);
    if (!match) return next();

    const token = decodeURIComponent(match[1]);
    try {
      const manifest = await readShares(ctx.slidesRoot);
      const record = Object.values(manifest.bySlideId).find((r) => r.token === token);
      res.setHeader('cache-control', 'no-store');
      if (!record) {
        return json(res, 404, { error: 'Shared presentation not found or link has been revoked' });
      }
      return json(res, 200, {
        slideId: record.slideId,
        slide: null,
        bundled: true,
      });
    } catch (err) {
      json(res, 500, { error: String((err as Error).message ?? err) });
    }
  });
}
