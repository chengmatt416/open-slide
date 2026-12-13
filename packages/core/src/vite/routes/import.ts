import path from 'node:path';
import type { Connect, ViteDevServer } from 'vite';
import { reserveSlideDir, slugifyTitle } from '../../editing/slide-ops.ts';
import { ARCHIVE_MAX_BYTES, DeckArchiveError, readDeckArchive } from '../../files/deck-archive.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { recordWrite } from '../recent-writes.ts';
import { type ApiContext, json } from './context.ts';

// POST /__import?name=<file name>   body: a zipped deck folder → { slideId }

async function readArchive(req: NodeJS.ReadableStream): Promise<Uint8Array | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > ARCHIVE_MAX_BYTES) return null;
    chunks.push(buf);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function importRoutes(ctx: ApiContext): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const requestCheck = validateMutationRequest(req);
    if (!requestCheck.ok) return json(res, requestCheck.status, { error: requestCheck.error });
    // A form can't send this type, so a cross-site page can't post an archive here.
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/zip') {
      return json(res, 415, { error: 'content-type must be application/zip' });
    }

    let dir: string | null = null;
    try {
      const bytes = await readArchive(req);
      if (!bytes) return json(res, 413, { error: 'archive too large' });
      const archive = readDeckArchive(bytes);

      const fileName = new URL(req.url ?? '/', 'http://local').searchParams.get('name') ?? '';
      const label = archive.name || fileName.replace(/\.zip$/i, '');
      const reserved = await reserveSlideDir(ctx.slidesRoot, slugifyTitle(label), ctx.fs);
      if (!reserved.ok) return json(res, 409, { error: reserved.error });
      dir = reserved.dir;

      for (const [rel, data] of archive.files) {
        const dest = path.resolve(dir, rel);
        if (!dest.startsWith(dir + path.sep)) continue;
        await ctx.fs.mkdir(path.dirname(dest), { recursive: true });
        await ctx.fs.writeFile(dest, data);
      }
      recordWrite(path.join(dir, 'index.tsx'));
      ctx.events.slidesChanged();
      return json(res, 200, { ok: true, slideId: reserved.slideId });
    } catch (err) {
      if (dir) await ctx.fs.rm(dir, { recursive: true, force: true });
      if (err instanceof DeckArchiveError) return json(res, 400, { error: err.message });
      return json(res, 500, { error: String((err as Error).message ?? err) });
    }
  };
}

export function registerImportRoutes(server: ViteDevServer, ctx: ApiContext): void {
  server.middlewares.use('/__import', importRoutes(ctx));
}
