import fs from 'node:fs/promises';
import type { ViteDevServer } from 'vite';
import path from 'node:path';
import fg from 'fast-glob';
import type { BatchEdit } from '../../editing/batch-edit.ts';
import {editModules,editOffset,moduleOffset} from '../../editing/module-edits.ts';
import { applyEdit, type EditOp } from '../../editing/edit-ops.ts';
import { applyRevertAsset } from '../../editing/revert-asset.ts';
import { validateMutationRequest } from '../../http/request-guard.ts';
import { withFileLock } from '../file-lock.ts';
import {
  type ApiContext,
  json,
  readBody,
  readSlideSource,
  resolveSlideEntryPath,
} from './context.ts';

// POST /__edit                applyEdit({ slideId, line, column, ops })
// POST /__edit/revert-asset   applyRevertAsset({ slideId, assetPath })
// POST /__edit/batch          applyEdit × N — single FS write per request
// POST /__edit/restore        undo or redo a duplicated/inserted element { token, direction }

type EditBody = {
  slideId?: string;
  line?: number;
  column?: number;
  ops?: EditOp[];
};

type EditBatchBody = {
  slideId?: string;
  edits?: BatchEdit[];
  // Plans the edits without writing, for reading an element's source back.
  dryRun?: boolean;
  // Writes nothing unless every edit applies, so a structural change never
  // lands beside half of the edits it was planned against.
  atomic?: boolean;
};

type RestoreBody = { slideId?: string; token?: string; direction?: string };

// A restore swaps the whole file, so it only runs while the file still holds
// exactly what the journalled step left behind.
type Sources=Record<string,string>;
type StructureStep = { file: string; before: Sources; after: Sources };

async function readSources(entry:string, edits:BatchEdit[]){
  const sources:Sources={};
  const offsets=new Set(edits.map(e=>editOffset(e?.line)));
  const cwd=path.dirname(entry);
  const source=await readSlideSource(entry);
  if(source===null)return null;
  sources['index.tsx']=source;
  offsets.delete(0);
  if(offsets.size){
    const helpers=await fg('**/*.{tsx,jsx}',{cwd,onlyFiles:true,followSymbolicLinks:false,ignore:['**/node_modules/**']});
    for(const name of helpers)if(offsets.has(moduleOffset(name)))sources[name]=await fs.readFile(path.join(cwd,name),'utf8');
  }
  return sources;
}

async function writeSources(entry:string,sources:Sources){
  for(const [name,source] of Object.entries(sources)){
    await fs.writeFile(path.join(path.dirname(entry),name),source,'utf8');
  }
}
const STRUCTURE_JOURNAL_LIMIT = 100;
const structureJournal = new Map<string, StructureStep>();
let structureSeq = 0;

function journalStructure(step: StructureStep): string {
  const token = `s${++structureSeq}-${Math.random().toString(36).slice(2, 10)}`;
  structureJournal.set(token, step);
  for (const stale of structureJournal.keys()) {
    if (structureJournal.size <= STRUCTURE_JOURNAL_LIMIT) break;
    structureJournal.delete(stale);
  }
  return token;
}

export function registerEditRoutes(server: ViteDevServer, ctx: ApiContext): void {
  server.middlewares.use('/__edit', async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const method = req.method ?? 'GET';
    if (method !== 'POST') return next();
    const requestCheck = validateMutationRequest(req, { requireJsonBody: true });
    if (!requestCheck.ok) return json(res, requestCheck.status, { error: requestCheck.error });

    try {
      if (url.pathname === '/') {
        const body = (await readBody(req)) as EditBody;
        const slideId = body.slideId ?? '';
        const file = resolveSlideEntryPath(ctx, slideId);
        if (!file) return json(res, 400, { error: 'invalid slideId' });
        if (!body.line || body.line < 1) return json(res, 400, { error: 'invalid line' });
        if (!Array.isArray(body.ops)) return json(res, 400, { error: 'missing ops' });

        const { line, column = 0, ops } = body;
        return await withFileLock(file, async () => {
          const sources=await readSources(file,[body]);
          if(!sources)return json(res,404,{error:'slide not found'});
          const offset=editOffset(line);
          const files=Object.keys(sources).filter(name=>moduleOffset(name)===offset);
          if(files.length!==1)return json(res,422,{error:'Unknown source file'});
          const source=sources[files[0]];
          const result = applyEdit(source, line-offset, column, ops);
          if (!result.ok) return json(res, result.status, { error: result.error });
          const changed = result.source !== source;
          if(changed)await writeSources(file,{[files[0]]:result.source});
          return json(res, 200, { ok: true, changed });
        });
      }

      if (url.pathname === '/revert-asset') {
        const body = (await readBody(req)) as { slideId?: string; assetPath?: string };
        const slideId = body.slideId ?? '';
        const assetPath = body.assetPath;
        const file = resolveSlideEntryPath(ctx, slideId);
        if (!file) return json(res, 400, { error: 'invalid slideId' });
        if (typeof assetPath !== 'string' || !assetPath) {
          return json(res, 400, { error: 'missing assetPath' });
        }
        if (!assetPath.startsWith('./assets/') && !assetPath.startsWith('@assets/')) {
          return json(res, 400, { error: 'asset path must start with ./assets/ or @assets/' });
        }

        return await withFileLock(file, async () => {
          const source = await readSlideSource(file);
          if (source === null) return json(res, 404, { error: 'slide not found' });

          const result = applyRevertAsset(source, assetPath);
          if (!result.ok) return json(res, result.status, { error: result.error });
          const changed = result.source !== source;
          if (changed) await fs.writeFile(file, result.source, 'utf8');
          return json(res, 200, { ok: true, changed });
        });
      }

      // One read-modify-write per batch so a multi-element edit session
      // lands as a single HMR. Per-edit failures are reported but don't
      // abort the batch.
      if (url.pathname === '/batch') {
        const body = (await readBody(req)) as EditBatchBody;
        const slideId = body.slideId ?? '';
        const file = resolveSlideEntryPath(ctx, slideId);
        if (!file) return json(res, 400, { error: 'invalid slideId' });
        if (!Array.isArray(body.edits)) return json(res, 400, { error: 'missing edits' });

        const edits = body.edits;
        return await withFileLock(file, async () => {
          const sources=await readSources(file,edits);
          if(!sources)return json(res,404,{error:'slide not found'});
          const {results,updates,before}=editModules(sources,'index.tsx',edits);
          const changed=Object.keys(updates).length>0;
          if (body.dryRun) return json(res, 200, { ok: true, changed: false, results });
          if (body.atomic && results.some((result) => !result.ok)) {
            return json(res, 200, { ok: true, changed: false, results, aborted: true });
          }
          if(changed)await writeSources(file,updates);
          const after=Object.fromEntries(Object.keys(before).map(name=>[name,updates[name]]));
          const undoToken=Object.keys(before).length?journalStructure({file,before,after}):undefined;
          return json(res, 200, { ok: true, changed, results, undoToken });
        });
      }

      if (url.pathname === '/restore') {
        const body = (await readBody(req)) as RestoreBody;
        const file = resolveSlideEntryPath(ctx, body.slideId ?? '');
        if (!file) return json(res, 400, { error: 'invalid slideId' });
        const step = typeof body.token === 'string' ? structureJournal.get(body.token) : undefined;
        if (!step || step.file !== file) return json(res, 404, { error: 'nothing to restore' });
        if (body.direction !== 'undo' && body.direction !== 'redo') {
          return json(res, 400, { error: 'invalid direction' });
        }
        const [from, to] =
          body.direction === 'undo' ? [step.after, step.before] : [step.before, step.after];
        return await withFileLock(file, async () => {
          for(const [name,expected] of Object.entries(from)){
            const source=await readSlideSource(path.join(path.dirname(file),name));
            if(source===null)return json(res,404,{error:'slide not found'});
            if(source!==expected)return json(res,409,{error:'the slide changed since this step was made'});
          }
          await writeSources(file,to);
          return json(res, 200, { ok: true });
        });
      }

      return next();
    } catch (err) {
      json(res, 500, { error: String((err as Error).message ?? err) });
    }
  });
}
