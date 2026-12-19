import fs from 'node:fs/promises';
import path from 'node:path';
import type { ViteDevServer } from 'vite';
import { SLIDE_ID_RE } from '../../editing/slide-ops.ts';
import { ASSET_MAX_BYTES, mimeForFilename } from '../../files/assets.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { invalidateSlidesModule } from '../open-slide-plugin.ts';
import { recordWrite } from '../recent-writes.ts';
import { type ApiContext, json, readBody } from './context.ts';

// POST /api/slides/import            write imported rawFiles into slides/<id>/
// POST /__assets/:scope/:nestedPath  write nested asset files into slides/<scope>/assets/<nestedPath>

function sanitizeRelPath(raw: string): string | null {
  const segments = raw
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
    return null;
  }
  return segments.join('/');
}

async function readRawBody(req: NodeJS.ReadableStream, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Asset exceeds maximum allowed size');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function registerImportRoutes(server: ViteDevServer, ctx: ApiContext): void {
  server.middlewares.use('/api/slides/import', async (req, res, next) => {
    if ((req.method ?? 'GET') !== 'POST') return next();
    const requestCheck = validateMutationRequest(req, { requireJsonBody: true });
    if (!requestCheck.ok) {
      return json(res, requestCheck.status, { error: requestCheck.error });
    }

    try {
      const body = (await readBody(req)) as {
        id?: unknown;
        rawFiles?: Record<string, unknown>;
        bundle?: {entry?:string;assets?:Record<string,string>};
      };
      const rawId = typeof body.id === 'string' ? body.id.trim().toLowerCase() : '';
      if (!SLIDE_ID_RE.test(rawId)) {
        return json(res, 400, { error: 'Invalid slide ID' });
      }
      if (!body.rawFiles || typeof body.rawFiles !== 'object') {
        return json(res, 400, { error: 'Missing rawFiles for local import' });
      }

      const entry = body.bundle?.entry?.replace(/^\.\//,'') ?? 'index.tsx';
      if(!/^[^/]+\.[jt]sx?$/i.test(entry) || typeof body.rawFiles[entry]!=='string'){
        return json(res,400,{error:'Missing presentation entry'});
      }
      const slideDir = path.join(ctx.slidesRoot, rawId);
      let replaced = false;
      try {
        await fs.access(slideDir);
        replaced = true;
      } catch {}

      await fs.mkdir(slideDir, { recursive: true });
      for (const [rawRel, content] of Object.entries(body.rawFiles)) {
        if (typeof content !== 'string') continue;
        const safeRel = sanitizeRelPath(rawRel===entry?'index.tsx':rawRel);
        if (!safeRel || !/\.(?:[jt]sx?|css|json)$/i.test(safeRel))continue;
        const dir=path.posix.dirname(safeRel);
        const rewritten = content.replace(/(\b(?:from|import)\s*['"])([^'"]+)(['"])/g,(full,prefix,spec,quote)=>{
          const resolved='./'+path.posix.join(dir,spec);
          const asset=body.bundle?.assets?.[resolved] ?? body.bundle?.assets?.[spec];
          if(typeof asset!=='string' || !sanitizeRelPath(asset))return full;
          const rel=path.posix.relative(dir,'assets/'+asset);
          return prefix+(rel.startsWith('.')?rel:'./'+rel)+quote;
        });
        const dest = path.join(slideDir, safeRel);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        if (safeRel==='index.tsx' && !replaced)recordWrite(dest);
        await fs.writeFile(dest, rewritten, 'utf8');
      }

      invalidateSlidesModule(server);
      return json(res, 200, { ok: true, slideId: rawId, replaced });
    } catch (err) {
      return json(res, 500, { error: String((err as Error).message ?? err) });
    }
  });

  // Handle nested asset uploads/downloads (e.g. /__assets/<slideId>/figma/ipad-home.png) in local dev
  server.middlewares.use('/__assets', async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const method = req.method ?? 'GET';
    const nestedMatch = url.pathname.match(/^\/([^/]+)\/(.+\/.+)$/);
    if (!nestedMatch || nestedMatch[2].endsWith('/usages')) return next();

    const scope = decodeURIComponent(nestedMatch[1]);
    if (!SLIDE_ID_RE.test(scope)) return next();

    const rawPath = nestedMatch[2]
      .split('/')
      .map((s) => decodeURIComponent(s))
      .join('/');
    const safeRel = sanitizeRelPath(rawPath);
    if (!safeRel) return json(res, 400, { error: 'invalid asset path' });

    const dest = path.join(ctx.slidesRoot, scope, 'assets', safeRel);

    try {
      if (method === 'GET') {
        const bytes = await fs.readFile(dest);
        res.statusCode = 200;
        res.setHeader('content-type', mimeForFilename(safeRel));
        res.end(bytes);
        return;
      }

      if (method === 'POST') {
        const requestCheck = validateMutationRequest(req);
        if (!requestCheck.ok) {
          return json(res, requestCheck.status, { error: requestCheck.error });
        }
        const bytes = await readRawBody(req, ASSET_MAX_BYTES);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, bytes);
        const now = Date.now();
        return json(res, 200, {
          name: safeRel,
          size: bytes.length,
          createdAt: now,
          mtime: now,
          mime: mimeForFilename(safeRel),
          url: `/__assets/${encodeURIComponent(scope)}/${safeRel.split('/').map(encodeURIComponent).join('/')}`,
          unused: false,
        });
      }

      return next();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return json(res, 404, { error: 'asset not found' });
      }
      return json(res, 500, { error: String((err as Error).message ?? err) });
    }
  });
}
