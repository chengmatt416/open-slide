import fs from 'node:fs/promises';
import path from 'node:path';
import type { ViteDevServer } from 'vite';
import { EMPTY_SPEAKERS, isEmptySpeakers, normalizeSpeakers } from '../../app/lib/speakers.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { withFileLock } from '../file-lock.ts';
import { type ApiContext, json, readBody, resolveSlideEntryPath } from './context.ts';

async function sidecarOf(ctx: ApiContext, slideId: string | null) {
  const entry = slideId ? resolveSlideEntryPath(ctx, slideId) : null;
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
        const file = await sidecarOf(
          ctx,
          new URL(req.url ?? '/', 'http://x').searchParams.get('slideId'),
        );
        if (!file) return json(res, 404, { error: 'Unknown slide' });
        try {
          return json(res, 200, normalizeSpeakers(JSON.parse(await fs.readFile(file, 'utf8'))));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT')
            return json(res, 200, EMPTY_SPEAKERS);
          throw err;
        }
      }
      const check = validateMutationRequest(req, { requireJsonBody: true });
      if (!check.ok) return json(res, check.status, { error: check.error });
      const body = (await readBody(req, 700000)) as { slideId?: string };
      const file = await sidecarOf(ctx, typeof body.slideId === 'string' ? body.slideId : null);
      if (!file) return json(res, 404, { error: 'Unknown slide' });
      const data = normalizeSpeakers(body);
      await withFileLock(file, async () => {
        if (isEmptySpeakers(data)) await fs.rm(file, { force: true });
        else await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
      });
      return json(res, 200, data);
    } catch {
      return json(res, 400, { error: 'Invalid speakers' });
    }
  });
}
