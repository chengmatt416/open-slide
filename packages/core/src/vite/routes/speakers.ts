import fs from 'node:fs/promises';
import path from 'node:path';
import type { ViteDevServer } from 'vite';
import { EMPTY_SPEAKERS, normalizeSpeakers } from '../../app/lib/speakers.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { withFileLock } from '../file-lock.ts';
import { type ApiContext, json, readBody, resolveSlideEntryPath } from './context.ts';

// GET /__speakers?slideId=<id>   → the deck's speakers (slides/<id>/speakers.json)
// PUT /__speakers                { slideId, speakers, pages } → the saved speakers

async function sidecarOf(ctx: ApiContext, slideId: unknown) {
  const entry = typeof slideId === 'string' ? resolveSlideEntryPath(ctx, slideId) : null;
  if (!entry) return null;
  try {
    await fs.access(entry);
  } catch {
    return null;
  }
  return path.join(path.dirname(entry), 'speakers.json');
}

export function registerSpeakerRoutes(server: ViteDevServer, ctx: ApiContext) {
  server.middlewares.use('/__speakers', async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'PUT') return next();
    try {
      if (req.method === 'GET') {
        const slideId = new URL(req.url ?? '/', 'http://local').searchParams.get('slideId');
        const file = await sidecarOf(ctx, slideId);
        if (!file) return json(res, 404, { error: 'slide not found' });
        try {
          return json(res, 200, normalizeSpeakers(JSON.parse(await fs.readFile(file, 'utf8'))));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            return json(res, 200, EMPTY_SPEAKERS);
          }
          throw err;
        }
      }
      const check = validateMutationRequest(req, { requireJsonBody: true });
      if (!check.ok) return json(res, check.status, { error: check.error });
      const body = (await readBody(req, 700000)) as { slideId?: unknown };
      const file = await sidecarOf(ctx, body.slideId);
      if (!file) return json(res, 404, { error: 'slide not found' });
      const data = normalizeSpeakers(body);
      await withFileLock(file, async () => {
        if (data.speakers.length === 0) await fs.rm(file, { force: true });
        else await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
      });
      return json(res, 200, data);
    } catch {
      return json(res, 400, { error: 'invalid speakers' });
    }
  });
}
