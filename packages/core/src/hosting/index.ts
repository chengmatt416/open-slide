import path from 'node:path';
import type { Connect } from 'vite';
import { foldersManifestPath } from '../files/folders.ts';
import type { ProjectFs } from '../files/project-fs.ts';
import { designRoutes } from '../vite/design-plugin.ts';
import { notesRoutes } from '../vite/notes-plugin.ts';
import { assetRoutes } from '../vite/routes/assets.ts';
import { commentRoutes } from '../vite/routes/comments.ts';
import type { ApiContext, ApiEvents } from '../vite/routes/context.ts';
import { editRoutes } from '../vite/routes/edit.ts';
import { folderRoutes } from '../vite/routes/folders.ts';
import { gfontsRoutes } from '../vite/routes/gfonts.ts';
import { importRoutes } from '../vite/routes/import.ts';
import { slideRoutes } from '../vite/routes/slides.ts';
import { speakerRoutes } from '../vite/routes/speakers.ts';
import { svglRoutes } from '../vite/routes/svgl.ts';
import { runConnect } from './connect.ts';

export {
  CLOSE_ENDED,
  FRAME_MAX_BYTES,
  LIVE_TTL,
  LiveRoom,
  newRoom,
  type Peer,
  type RoomData,
} from '../app/lib/live-room.ts';
export { resolveSlideEntry, SLIDE_ID_RE } from '../editing/slide-ops.ts';
export { mimeForFilename } from '../files/assets.ts';
export { foldersManifestPath, readManifest } from '../files/folders.ts';
export type { ProjectDirent, ProjectFs, ProjectStats } from '../files/project-fs.ts';
export { extractSlideMeta, parseCreatedAtMs, type SlideIndexMeta } from '../files/slide-meta.ts';
export { parseThemeFrontmatter, type ThemeFrontmatter } from '../files/theme-meta.ts';
export {
  type CurrentView,
  type IncomingPayload as CurrentViewReport,
  nextCurrentView,
} from '../vite/current-plugin.ts';
export { injectLocTags } from '../vite/loc-tags-plugin.ts';
export { hasRecentWrite } from '../vite/recent-writes.ts';
export type { ApiEvents } from '../vite/routes/context.ts';
export { type FileStore, memoryFileStore, type StoredEntry, storeFs } from './store-fs.ts';

export type HostedApiOptions = {
  /** Absolute path of the project on `fs`, e.g. `/project`. */
  root: string;
  fs: ProjectFs;
  events: ApiEvents;
  slidesDir?: string;
  assetsDir?: string;
  coreVersion?: string;
};

/**
 * The dev server's editing API (`/__edit`, `/__slides`, `/__assets`, …) for a
 * host that keeps the project on its own storage. The handler resolves to
 * null for any request the API does not serve.
 */
export function createHostedApi(
  opts: HostedApiOptions,
): (request: Request) => Promise<Response | null> {
  const slidesDir = opts.slidesDir ?? 'slides';
  const slidesRoot = path.resolve(opts.root, slidesDir);
  const ctx: ApiContext = {
    userCwd: opts.root,
    slidesDir,
    slidesRoot,
    globalAssetsRoot: path.resolve(opts.root, opts.assetsDir ?? 'assets'),
    manifestPath: foldersManifestPath(slidesRoot),
    coreVersion: opts.coreVersion ?? '0.0.0',
    agentEnabled: false,
    fs: opts.fs,
    events: opts.events,
  };
  const mounts: [string, Connect.NextHandleFunction][] = [
    ['/__edit', editRoutes(ctx)],
    ['/__comments', commentRoutes(ctx)],
    ['/__slides', slideRoutes(ctx)],
    ['/__import', importRoutes(ctx)],
    ['/__speakers', speakerRoutes(ctx)],
    ['/__assets', assetRoutes(ctx)],
    ['/__folders', folderRoutes(ctx)],
    ['/__notes', notesRoutes({ slidesRoot, fs: opts.fs })],
    ['/__design', designRoutes({ slidesRoot, fs: opts.fs })],
    ['/__svgl', svglRoutes()],
    ['/__gfonts', gfontsRoutes()],
  ];
  return async (request) => {
    const { pathname } = new URL(request.url);
    for (const [prefix, handler] of mounts) {
      if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) continue;
      return runConnect(handler, prefix, request);
    }
    return null;
  };
}
