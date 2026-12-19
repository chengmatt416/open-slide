import { unzipSync } from 'fflate';
import { getAuthHeaders } from '@/components/auth/auth-context';
import {
  evaluateCompiledBundle,
  normalizePosixPath,
  resolveRelativeSpecifier,
} from './compiled-slide';
import type { CompiledSlideBundle, DesignSystem } from './sdk';

export type ImportedAssetFile = {
  relPath: string;
  bytes: Uint8Array;
  mime: string;
};

export type ParsedZipDeck = {
  suggestedId: string;
  title: string;
  pageCount: number;
  createdAt: string;
  theme?: string;
  design?: DesignSystem;
  notes?: (string | undefined)[];
  bundle: CompiledSlideBundle;
  assets: ImportedAssetFile[];
  missingAssets: string[];
  rawFiles: Record<string, string>;
  error?: string;
};

export type ZipImportAnalysis = {
  decks: ParsedZipDeck[];
  ignoredFiles: number;
};

const IGNORED_SEGMENTS = new Set([
  '__MACOSX',
  'node_modules',
  '.git',
  'dist',
  '.turbo',
  '.next',
  '.wrangler',
  '.claude',
  '.agents',
]);

const IGNORED_FILENAMES = new Set([
  '.DS_Store',
  'Thumbs.db',
  '.gitkeep',
  '.folders.json',
  '.shares.json',
]);

const ENTRY_FILE_RE = /^index\.(tsx|jsx|ts|js)$/i;
const CODE_FILE_RE = /\.(tsx|jsx|ts|js)$/i;
const ASSET_FILE_RE =
  /\.(png|jpe?g|webp|gif|svg|avif|ico|mp4|webm|mov|mp3|wav|woff2?|ttf|otf|pdf)$/i;

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.css': 'text/css',
};

const PLACEHOLDER_ASSET_DATA_URL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function inferMimeType(filename: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return 'application/octet-stream';
  return MIME_MAP[filename.slice(dot).toLowerCase()] ?? 'application/octet-stream';
}

export function slugifySlideId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/\.(zip|pptx|pdf)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!cleaned) return `slide-${Date.now().toString(36).slice(-4)}`;
  return /^[a-z0-9]/.test(cleaned) ? cleaned : `s-${cleaned}`;
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function shouldIgnoreZipPath(rawPath: string): boolean {
  if (!rawPath || rawPath.endsWith('/')) return true;
  const normalized = normalizePosixPath(rawPath);
  if (!normalized || normalized.startsWith('..')) return true;
  const segments = normalized.split('/');
  const basename = segments[segments.length - 1];
  if (IGNORED_FILENAMES.has(basename) || basename.startsWith('._')) return true;
  return segments.some((seg) => IGNORED_SEGMENTS.has(seg));
}

function stripSingleRootFolder(files: Map<string, Uint8Array>): {
  files: Map<string, Uint8Array>;
  rootFolder: string | null;
} {
  const firstSegments = new Set<string>();
  let allNested = true;
  for (const key of files.keys()) {
    const slash = key.indexOf('/');
    if (slash < 0) {
      allNested = false;
      break;
    }
    firstSegments.add(key.slice(0, slash));
  }
  if (!allNested || firstSegments.size !== 1) {
    return { files, rootFolder: null };
  }
  const [root] = firstSegments;
  // Don't strip if the sole root directory is already `slides` or `assets`
  if (root === 'slides' || root === 'assets') {
    return { files, rootFolder: null };
  }
  const prefix = `${root}/`;
  const stripped = new Map<string, Uint8Array>();
  for (const [key, bytes] of files.entries()) {
    stripped.set(key.slice(prefix.length), bytes);
  }
  return { files: stripped, rootFolder: root };
}

type DiscoveredDeck = {
  suggestedId: string;
  slideRoot: string;
  entryFile: string;
  globalAssetsPrefix: string | null;
};

function discoverDecks(files: Map<string, Uint8Array>, fallbackName: string): DiscoveredDeck[] {
  const paths = Array.from(files.keys()).sort();
  const hasGlobalAssets = paths.some((p) => p.startsWith('assets/'));
  const globalAssetsPrefix = hasGlobalAssets ? 'assets/' : null;

  // Pattern 1: project or slides/ zip (`slides/<id>/index.{tsx,jsx,ts,js}`)
  const pattern1: DiscoveredDeck[] = [];
  for (const p of paths) {
    const m = p.match(/^slides\/([^/]+)\/(index\.(?:tsx|jsx|ts|js))$/i);
    if (m) {
      pattern1.push({
        suggestedId: slugifySlideId(m[1]),
        slideRoot: `slides/${m[1]}/`,
        entryFile: m[2],
        globalAssetsPrefix,
      });
    }
  }
  if (pattern1.length > 0) return pattern1;

  // Pattern 2: single slide folder zip (`index.{tsx,jsx,ts,js}` at root)
  const rootEntry = paths.find((p) => !p.includes('/') && ENTRY_FILE_RE.test(p));
  if (rootEntry) {
    return [
      {
        suggestedId: slugifySlideId(fallbackName),
        slideRoot: '',
        entryFile: rootEntry,
        globalAssetsPrefix,
      },
    ];
  }

  // Pattern 3: multiple slide folders zipped together (`<id>/index.{tsx,jsx,ts,js}`)
  const pattern3: DiscoveredDeck[] = [];
  for (const p of paths) {
    const m = p.match(/^([^/]+)\/(index\.(?:tsx|jsx|ts|js))$/i);
    if (m && m[1] !== 'assets' && m[1] !== 'themes') {
      pattern3.push({
        suggestedId: slugifySlideId(m[1]),
        slideRoot: `${m[1]}/`,
        entryFile: m[2],
        globalAssetsPrefix,
      });
    }
  }
  if (pattern3.length > 0) return pattern3;

  // Pattern 4: standalone .tsx/.jsx file(s) at root
  const pattern4: DiscoveredDeck[] = [];
  for (const p of paths) {
    if (!p.includes('/') && /\.(tsx|jsx)$/i.test(p)) {
      const stem = p.replace(/\.(tsx|jsx)$/i, '');
      pattern4.push({
        suggestedId: slugifySlideId(stem),
        slideRoot: '',
        entryFile: p,
        globalAssetsPrefix,
      });
    }
  }
  return pattern4;
}

function extractRequireSpecifiers(compiledCode: string): string[] {
  const specs = new Set<string>();
  const re = /\brequire\(\s*(['"])([^'"]+)\1\s*\)/g;
  let match: RegExpExecArray | null = re.exec(compiledCode);
  while (match !== null) {
    specs.add(match[2]);
    match = re.exec(compiledCode);
  }
  return Array.from(specs);
}

function transformsForFile(filename: string): Array<'typescript' | 'jsx' | 'imports'> {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tsx')) return ['typescript', 'jsx', 'imports'];
  if (lower.endsWith('.ts')) return ['typescript', 'imports'];
  if (lower.endsWith('.jsx')) return ['jsx', 'imports'];
  return ['imports'];
}

export function unzipPresentation(bytes: Uint8Array){
  let total=0;
  let count=0;
  return unzipSync(bytes,{filter:file=>{
    if(shouldIgnoreZipPath(file.name) && !file.name.endsWith('/')) return false;
    total+=file.originalSize;
    if(++count>10000 || total>256*1024*1024 || file.originalSize>32*1024*1024)throw new Error('Presentation archive too large');
    return true;
  }});
}

export async function parsePresentationZip(
  zipBytes: Uint8Array,
  zipFileName = 'presentation.zip',
): Promise<ZipImportAnalysis> {
  const { transform } = await import('sucrase');

  const rawEntries = unzipPresentation(zipBytes);
  const filtered = new Map<string, Uint8Array>();
  let ignoredFiles = 0;

  for (const [rawPath, bytes] of Object.entries(rawEntries)) {
    if (shouldIgnoreZipPath(rawPath)) {
      ignoredFiles++;
      continue;
    }
    filtered.set(normalizePosixPath(rawPath), bytes);
  }

  const { files, rootFolder } = stripSingleRootFolder(filtered);
  const fallbackName = rootFolder || zipFileName.replace(/\.zip$/i, '');
  const discovered = discoverDecks(files, fallbackName);

  const decoder = new TextDecoder('utf-8');
  const decks: ParsedZipDeck[] = [];

  for (const item of discovered) {
    const modules: Record<string, string> = {};
    const rawFiles: Record<string, string> = {};
    const assetSpecToRelPath: Record<string, string> = {};
    const assetsByRelPath = new Map<string, ImportedAssetFile>();
    const cssChunks: string[] = [];
    const missingAssets: string[] = [];

    const addAsset = (specifier: string, relPath: string, bytes: Uint8Array) => {
      const cleanRel = normalizePosixPath(relPath);
      assetSpecToRelPath[specifier] = cleanRel;
      if (!assetsByRelPath.has(cleanRel)) {
        assetsByRelPath.set(cleanRel, {
          relPath: cleanRel,
          bytes,
          mime: inferMimeType(cleanRel),
        });
      }
    };

    try {
      const slidePrefix = item.slideRoot;
      const localFiles = new Map<string, Uint8Array>();

      for (const [zipPath, bytes] of files.entries()) {
        if (slidePrefix) {
          if (!zipPath.startsWith(slidePrefix)) continue;
          const rel = zipPath.slice(slidePrefix.length);
          if (rel) localFiles.set(rel, bytes);
        } else {
          // For single-deck root zip, include everything except other sibling slide folders
          localFiles.set(zipPath, bytes);
        }
      }

      // Transpile all local code/json files and collect local assets
      for (const [relPath, bytes] of localFiles.entries()) {
        const modKey = `./${relPath}`;
        if (CODE_FILE_RE.test(relPath)) {
          const source = decoder.decode(bytes);
          rawFiles[relPath] = source;
          const out = transform(source, {
            transforms: transformsForFile(relPath),
            jsxRuntime: 'automatic',
            production: true,
            filePath: modKey,
          });
          modules[modKey] = out.code;
        } else if (relPath.toLowerCase().endsWith('.json')) {
          const source = decoder.decode(bytes);
          rawFiles[relPath] = source;
          modules[modKey] = source;
        } else if (relPath.toLowerCase().endsWith('.css')) {
          const source = decoder.decode(bytes);
          rawFiles[relPath] = source;
          cssChunks.push(source);
        } else if (ASSET_FILE_RE.test(relPath)) {
          const strippedRel = relPath.startsWith('assets/')
            ? relPath.slice('assets/'.length)
            : relPath;
          addAsset(modKey, strippedRel, bytes);
        }
      }

      // Resolve @assets/... and relative asset imports referenced from compiled code
      for (const [modKey, code] of Object.entries(modules)) {
        if (modKey.endsWith('.json')) continue;
        const specifiers = extractRequireSpecifiers(code);
        for (const spec of specifiers) {
          if (spec.startsWith('@assets/')) {
            const subPath = normalizePosixPath(spec.slice('@assets/'.length));
            const candidates = [
              item.globalAssetsPrefix ? `${item.globalAssetsPrefix}${subPath}` : null,
              `assets/${subPath}`,
              `${slidePrefix}assets/${subPath}`,
              subPath,
            ].filter((c): c is string => Boolean(c));
            const foundPath = candidates.find((c) => files.has(c));
            if (foundPath) {
              const bytes = files.get(foundPath);
              if (bytes) addAsset(spec, subPath, bytes);
            } else if (!missingAssets.includes(spec)) {
              missingAssets.push(spec);
            }
          } else if (
            (spec.startsWith('./') || spec.startsWith('../')) &&
            ASSET_FILE_RE.test(spec)
          ) {
            const resolvedLocal = resolveRelativeSpecifier(modKey, spec);
            if (Object.hasOwn(assetSpecToRelPath, resolvedLocal)) {
              assetSpecToRelPath[spec] = assetSpecToRelPath[resolvedLocal];
              continue;
            }
            const zipRelative = normalizePosixPath(
              `${slidePrefix}${resolvedLocal.replace(/^\.\//, '')}`,
            );
            const directBytes = files.get(zipRelative);
            if (directBytes) {
              const relOut = zipRelative.includes('/assets/')
                ? zipRelative.split('/assets/').slice(1).join('/assets/')
                : zipRelative.replace(/^assets\//, '');
              addAsset(resolvedLocal, relOut, directBytes);
              assetSpecToRelPath[spec] = normalizePosixPath(relOut);
            } else if (!missingAssets.includes(spec)) {
              missingAssets.push(spec);
            }
          }
        }
      }

      if (missingAssets.length > 0) {
        throw new Error(
          `Missing asset(s) in ZIP: ${missingAssets.join(', ')}. Zip the parent folder containing both slides/ and assets/.`,
        );
      }

      const bundle: CompiledSlideBundle = {
        entry: `./${item.entryFile}`,
        modules,
        assets: assetSpecToRelPath,
        css: cssChunks.length > 0 ? cssChunks : undefined,
      };

      // Validate by evaluating the compiled bundle with placeholder asset URLs
      const evaluated = evaluateCompiledBundle(item.suggestedId, bundle, {
        skipCssInjection: true,
        assetUrlResolver: () => PLACEHOLDER_ASSET_DATA_URL,
      });

      decks.push({
        suggestedId: item.suggestedId,
        title: evaluated.meta?.title || humanizeSlug(item.suggestedId),
        pageCount: evaluated.default.length,
        createdAt: evaluated.meta?.createdAt || new Date().toISOString(),
        theme: evaluated.meta?.theme,
        design: evaluated.design,
        notes: evaluated.notes,
        bundle,
        assets: Array.from(assetsByRelPath.values()),
        missingAssets,
        rawFiles,
      });
    } catch (err) {
      decks.push({
        suggestedId: item.suggestedId,
        title: humanizeSlug(item.suggestedId),
        pageCount: 0,
        createdAt: new Date().toISOString(),
        bundle: { entry: `./${item.entryFile}`, modules, assets: assetSpecToRelPath },
        assets: Array.from(assetsByRelPath.values()),
        missingAssets,
        rawFiles,
        error: (err as Error).message || String(err),
      });
    }
  }

  return { decks, ignoredFiles };
}

export async function uploadImportedDeck(
  deck: ParsedZipDeck,
  options?: {
    slideId?: string;
    onAssetProgress?: (uploaded: number, total: number) => void;
  },
): Promise<{ slideId: string; replaced: boolean }> {
  const targetId = slugifySlideId(options?.slideId || deck.suggestedId);
  const res = await fetch('/api/slides/import', {
    method: 'POST',
    headers: getAuthHeaders({ 'content-type': 'application/json' }),
    credentials: 'include',
    body: JSON.stringify({
      id: targetId,
      meta: {
        id: targetId,
        title: deck.title,
        createdAt: deck.createdAt,
        theme: deck.theme,
      },
      design: deck.design,
      notes: deck.notes,
      pageCount: deck.pageCount,
      bundle: deck.bundle,
      rawFiles: deck.rawFiles,
    }),
  });

  const body = (await res.json().catch(() => null)) as {
    ok?: boolean;
    slideId?: string;
    replaced?: boolean;
    error?: string;
  } | null;

  if (!res.ok || !body?.slideId) {
    throw new Error(body?.error || `Import failed (HTTP ${res.status})`);
  }

  const finalSlideId = body.slideId;
  const totalAssets = deck.assets.length;

  for (let i = 0; i < totalAssets; i++) {
    const asset = deck.assets[i];
    const encodedPath = asset.relPath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const assetRes = await fetch(
      `/__assets/${encodeURIComponent(finalSlideId)}/${encodedPath}?overwrite=1`,
      {
        method: 'POST',
        headers: getAuthHeaders({ 'content-type': asset.mime }),
        credentials: 'include',
        body: new Blob(
          [
            asset.bytes.buffer.slice(
              asset.bytes.byteOffset,
              asset.bytes.byteOffset + asset.bytes.byteLength,
            ) as ArrayBuffer,
          ],
          {
            type: asset.mime,
          },
        ),
      },
    );
    if (!assetRes.ok) {
      throw new Error(`Failed to upload asset "${asset.relPath}" (HTTP ${assetRes.status})`);
    }
    options?.onAssetProgress?.(i + 1, totalAssets);
  }

  return {
    slideId: finalSlideId,
    replaced: Boolean(body.replaced),
  };
}
