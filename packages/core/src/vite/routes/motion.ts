import fs from 'node:fs/promises';
import type { ViteDevServer } from 'vite';
import { setTransitionInSource } from '../../editing/transition-ops.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { withFileLock } from '../file-lock.ts';
import {
  type ApiContext,
  json,
  readBody,
  readSlideSource,
  resolveSlideEntryPath,
} from './context.ts';

type TransitionBody = { slideId?: string; page?: number | null; name?: string | null };

// POST /__motion/transition  { slideId, page: number | null, name: preset | null }
export function registerMotionRoutes(server: ViteDevServer, ctx: ApiContext) {
  server.middlewares.use('/__motion/transition', async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const check = validateMutationRequest(req, { requireJsonBody: true });
    if (!check.ok) return json(res, check.status, { error: check.error });
    try {
      const body = (await readBody(req)) as TransitionBody;
      const page = body.page ?? null;
      const name = body.name ?? null;
      if (page !== null && (!Number.isInteger(page) || page < 0))
        return json(res, 400, { error: 'Invalid page' });
      const entry =
        typeof body.slideId === 'string' ? resolveSlideEntryPath(ctx, body.slideId) : null;
      if (!entry) return json(res, 404, { error: 'Unknown slide' });
      const result = await withFileLock(entry, async () => {
        const source = await readSlideSource(entry);
        if (source === null) return { status: 404, error: 'Unknown slide' };
        const next = setTransitionInSource(source, page, name);
        if (next === null)
          return { status: 422, error: 'Could not set the transition in this file' };
        if (next !== source) await fs.writeFile(entry, next);
        return { status: 200, changed: next !== source };
      });
      if (result.status !== 200) return json(res, result.status, { error: result.error });
      return json(res, 200, { ok: true, changed: result.changed });
    } catch (err) {
      return json(res, 400, { error: String((err as Error).message ?? err) });
    }
  });
}
