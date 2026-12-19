import { pageLayoutOfSource } from '../packages/core/src/editing/slide-ops';
import { type DeckSpeakers, EMPTY_SPEAKERS, isEmptySpeakers, normalizeSpeakers } from '../packages/core/src/app/lib/speakers';
import { entrySource, planCompiledEdits, recoverSources, updateSources, visibleDeck } from './compiled.js';
import { deleteScopeAssets } from './assets.js';
import { adminEmail } from './auth.js';
import type {
  CompiledSlideBundle,
  DesignSystem,
  Env,
  OfficialComment,
  ShareLink,
  SlideDeck,
  SlideMeta,
  SlidePage,
} from './types.js';

export interface FolderItem {
  id: string;
  name: string;
  icon: { type: 'emoji' | 'color'; value: string };
}

export interface FoldersManifest {
  folders: FolderItem[];
  assignments: Record<string, string>;
}

const memoryStore = new Map<string, string>();

export async function kvGet(env: Env, key: string): Promise<string | null> {
  if (env.OPENSLIDE_KV) {
    return await env.OPENSLIDE_KV.get(key);
  }
  return memoryStore.get(key) ?? null;
}

export async function kvPut(env: Env, key: string, value: string): Promise<void> {
  if (env.OPENSLIDE_KV) {
    await env.OPENSLIDE_KV.put(key, value);
  } else {
    memoryStore.set(key, value);
  }
}

async function kvDelete(env: Env, key: string): Promise<void> {
  if (env.OPENSLIDE_KV) {
    await env.OPENSLIDE_KV.delete(key);
  } else {
    memoryStore.delete(key);
  }
}

export const defaultDesign: DesignSystem = {
  palette: {
    bg: '#0a0a0b',
    text: '#f4f4f5',
    accent: '#3b82f6',
    muted: '#71717a',
    surface: '#18181b',
    border: '#27272a',
  },
  typeScale: {
    hero: 140,
    title: 64,
    body: 24,
  },
  radius: 16,
  fonts: {
    display: 'Inter, system-ui, -apple-system, sans-serif',
    body: 'Inter, system-ui, -apple-system, sans-serif',
  },
};

const DEFAULT_FOLDERS_MANIFEST: FoldersManifest = {
  folders: [
    { id: 'keynotes', name: 'Keynotes & Launches', icon: { type: 'emoji', value: '✨' } },
    { id: 'engineering', name: 'Engineering & Tech', icon: { type: 'emoji', value: '⚡' } },
  ],
  assignments: {},
};

export async function initStorage(env: Env): Promise<void> {
  const folders = await kvGet(env, 'folders_manifest');
  if (!folders) {
    await kvPut(env, 'folders_manifest', JSON.stringify(DEFAULT_FOLDERS_MANIFEST));
  }
}

// ==========================================
// Folders Management (Scoped to User Space)
// ==========================================

function foldersKey(userEmail?: string): string {
  return userEmail ? `folders_manifest:${userEmail.toLowerCase()}` : 'folders_manifest';
}

export async function getFoldersManifest(env: Env, userEmail?: string): Promise<FoldersManifest> {
  await initStorage(env);
  const key = foldersKey(userEmail);
  const raw = await kvGet(env, key);
  if (raw) return JSON.parse(raw);
  if (userEmail) {
    const defaultManifest: FoldersManifest = {
      folders: [
        { id: 'projects', name: 'Projects', icon: { type: 'emoji', value: '📁' } },
        { id: 'talks', name: 'Talks & Keynotes', icon: { type: 'emoji', value: '✨' } },
      ],
      assignments: {},
    };
    await kvPut(env, key, JSON.stringify(defaultManifest));
    return defaultManifest;
  }
  return DEFAULT_FOLDERS_MANIFEST;
}

export async function createFolder(
  env: Env,
  name: string,
  icon: { type: 'emoji' | 'color'; value: string },
  userEmail?: string,
): Promise<FolderItem> {
  const manifest = await getFoldersManifest(env, userEmail);
  const id = `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const newFolder: FolderItem = { id, name, icon };
  manifest.folders.push(newFolder);
  await kvPut(env, foldersKey(userEmail), JSON.stringify(manifest));
  return newFolder;
}

export async function updateFolder(
  env: Env,
  id: string,
  patch: { name?: string; icon?: { type: 'emoji' | 'color'; value: string } },
  userEmail?: string,
): Promise<FolderItem> {
  const manifest = await getFoldersManifest(env, userEmail);
  const folder = manifest.folders.find((f) => f.id === id);
  if (!folder) throw new Error('Folder not found');
  if (patch.name !== undefined) folder.name = patch.name;
  if (patch.icon !== undefined) folder.icon = patch.icon;
  await kvPut(env, foldersKey(userEmail), JSON.stringify(manifest));
  return folder;
}

export async function deleteFolder(env: Env, id: string, userEmail?: string): Promise<boolean> {
  const manifest = await getFoldersManifest(env, userEmail);
  manifest.folders = manifest.folders.filter((f) => f.id !== id);
  for (const [slideId, folderId] of Object.entries(manifest.assignments)) {
    if (folderId === id) delete manifest.assignments[slideId];
  }
  await kvPut(env, foldersKey(userEmail), JSON.stringify(manifest));
  return true;
}

export async function assignFolder(
  env: Env,
  slideId: string,
  folderId: string | null,
  userEmail?: string,
): Promise<void> {
  const manifest = await getFoldersManifest(env, userEmail);
  if (folderId === null) {
    delete manifest.assignments[slideId];
  } else {
    manifest.assignments[slideId] = folderId;
  }
  await kvPut(env, foldersKey(userEmail), JSON.stringify(manifest));
}

export async function reorderFolders(env: Env, ids: string[], userEmail?: string): Promise<void> {
  const manifest = await getFoldersManifest(env, userEmail);
  const map = new Map(manifest.folders.map((f) => [f.id, f]));
  const ordered: FolderItem[] = [];
  for (const id of ids) {
    const f = map.get(id);
    if (f) ordered.push(f);
  }
  for (const f of manifest.folders) {
    if (!ids.includes(f.id)) ordered.push(f);
  }
  manifest.folders = ordered;
  await kvPut(env, foldersKey(userEmail), JSON.stringify(manifest));
}

// ==========================================
// Slide Deck Management
// ==========================================

async function getAllSlidesRaw(env: Env): Promise<(SlideMeta & { pageCount: number })[]> {
  await initStorage(env);
  const raw = await kvGet(env, 'manifest');
  return raw ? JSON.parse(raw) : [];
}

export async function listSlides(
  env: Env,
  userEmail?: string,
): Promise<(SlideMeta & { pageCount: number })[]> {
  const all = await getAllSlidesRaw(env);
  if (!userEmail) return [];
  return all.filter((s) => s.ownerEmail?.toLowerCase() === userEmail.toLowerCase());
}

export async function getSlide(env: Env, id: string): Promise<SlideDeck | null> {
  await initStorage(env);
  const raw = await kvGet(env, `slide:${id}`);
  if(!raw)return null;
  const deck:SlideDeck=JSON.parse(raw);
  recoverSources(deck);
  return deck;
}


export async function getSlideOwner(env: Env, slideId: string): Promise<string> {
  const direct = await kvGet(env, `slide_owner:${slideId}`);
  if (direct) return direct;
  const slide = await getSlide(env, slideId);
  if (slide?.meta?.ownerEmail) return slide.meta.ownerEmail;
  const raw = await kvGet(env, 'manifest');
  const slides: (SlideMeta & { pageCount: number })[] = raw ? JSON.parse(raw) : [];
  const existing = slides.find((s) => s.id === slideId);
  if (existing?.ownerEmail) return existing.ownerEmail;
  return adminEmail(env);
}

export async function setSlideOwner(env: Env, slideId: string, ownerEmail: string): Promise<void> {
  await kvPut(env, `slide_owner:${slideId}`, ownerEmail);
  const slide = await getSlide(env, slideId);
  if (slide) {
    slide.meta.ownerEmail = ownerEmail;
    await saveSlide(env, slide, ownerEmail);
  }
}

export async function canUserEditSlide(
  env: Env,
  slideId: string,
  user: { email: string; role: 'admin' | 'user' } | null,
): Promise<{ allowed: boolean; isOwner: boolean; ownerEmail: string; reason?: string }> {
  const ownerEmail = await getSlideOwner(env, slideId);
  if (!user) {
    return {
      allowed: false,
      isOwner: false,
      ownerEmail,
      reason: 'Authentication required. Please sign in to edit.',
    };
  }
  // User isolation: Admin CANNOT view or edit another user's presentation space
  const isOwner = user.email.toLowerCase() === ownerEmail.toLowerCase();
  if (isOwner) {
    return { allowed: true, isOwner: true, ownerEmail };
  }
  return {
    allowed: false,
    isOwner: false,
    ownerEmail,
    reason: 'Permission denied: This presentation belongs to another user space.',
  };
}

export async function saveSlide(env: Env, slide: SlideDeck, ownerEmail?: string): Promise<void> {
  await initStorage(env);
  slide.meta.updatedAt = new Date().toISOString();
  if (!slide.meta.createdAt) {
    slide.meta.createdAt = slide.meta.updatedAt;
  }
  if (ownerEmail) {
    slide.meta.ownerEmail = ownerEmail;
  } else if (!slide.meta.ownerEmail) {
    slide.meta.ownerEmail = await getSlideOwner(env, slide.id);
  }

  const slides = await getAllSlidesRaw(env);
  const existingIndex = slides.findIndex((s) => s.id === slide.id);
  const summary: SlideMeta & { pageCount: number } = {
    ...slide.meta,
    pageCount: slide.pages.length || slide.pageCount || 0,
  };

  if (existingIndex >= 0) {
    slides[existingIndex] = summary;
  } else {
    slides.unshift(summary);
  }

  await kvPut(env, `slide:${slide.id}`, JSON.stringify(slide));
  await kvPut(env, `slide_owner:${slide.id}`, summary.ownerEmail || adminEmail(env));
  await kvPut(env, 'manifest', JSON.stringify(slides));
}

export async function patchSlideTitle(env: Env, slideId: string, title: string): Promise<void> {
  const slide = await getSlide(env, slideId);
  if (slide) {
    slide.meta.title = title;
    await saveSlide(env, slide);
  } else {
    // Check manifest
    const slides = await getAllSlidesRaw(env);
    const existing = slides.find((s) => s.id === slideId);
    if (existing) {
      existing.title = title;
      existing.updatedAt = new Date().toISOString();
      await kvPut(env, 'manifest', JSON.stringify(slides));
    }
  }
}

export async function duplicateSlide(
  env: Env,
  slideId: string,
  customNewId?: string,
  ownerEmail?: string,
): Promise<string> {
  const newId = customNewId || `${slideId}-copy-${Date.now().toString(36).slice(2, 6)}`;
  const resolvedOwner = ownerEmail || adminEmail(env);
  const slide = await getSlide(env, slideId);
  if (slide) {
    const clone: SlideDeck = JSON.parse(JSON.stringify(slide));
    clone.id = newId;
    clone.meta.id = newId;
    clone.meta.title = `${clone.meta.title} (Copy)`;
    clone.meta.ownerEmail = resolvedOwner;
    clone.meta.createdAt = new Date().toISOString();
    clone.meta.updatedAt = clone.meta.createdAt;
    await saveSlide(env, clone, resolvedOwner);
  } else {
    // If it's a pre-bundled demo slide or template not yet stored in KV
    const slides = await getAllSlidesRaw(env);
    const existing = slides.find((s) => s.id === slideId);
    const title = existing?.title ? `${existing.title} (Copy)` : `${slideId} (Copy)`;
    await createSlideFromTemplate(env, resolvedOwner, {
      title,
      id: newId,
      template: slideId,
      theme: existing?.theme,
    });
  }
  return newId;
}

export async function getSlideSpeakers(env: Env, slideId: string): Promise<DeckSpeakers> {
  const raw = await kvGet(env, `speakers:${slideId}`);
  if (!raw) return EMPTY_SPEAKERS;
  try {
    return normalizeSpeakers(JSON.parse(raw));
  } catch {
    return EMPTY_SPEAKERS;
  }
}

export async function saveSlideSpeakers(env: Env, slideId: string, raw: unknown): Promise<DeckSpeakers> {
  const data = normalizeSpeakers(raw);
  if (isEmptySpeakers(data)) await kvDelete(env, `speakers:${slideId}`);
  else await kvPut(env, `speakers:${slideId}`, JSON.stringify(data));
  return data;
}

export async function deleteSlide(env: Env, id: string): Promise<boolean> {
  await initStorage(env);
  const slides = await getAllSlidesRaw(env);
  const updated = slides.filter((s) => s.id !== id);

  await disableSlideShare(env, id);
  await deleteScopeAssets(env, id);
  await kvDelete(env, `slide:${id}`);
  await kvDelete(env, `comments:${id}`);
  await kvDelete(env, `design:${id}`);
  await kvDelete(env, `edits:${id}`);
  await kvDelete(env, `speakers:${id}`);
  await kvDelete(env, `slide_owner:${id}`);
  await kvPut(env, 'manifest', JSON.stringify(updated));

  // Remove from folders manifest
  const ownerEmail = await getSlideOwner(env, id);
  const manifest = await getFoldersManifest(env, ownerEmail);
  if (manifest.assignments[id]) {
    delete manifest.assignments[id];
    await kvPut(env, foldersKey(ownerEmail), JSON.stringify(manifest));
  }

  return true;
}

function generateShareToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sanitizeSlideForPublic(slide: SlideDeck): SlideDeck {
  const { ownerEmail: _ownerEmail, ...publicMeta } = slide.meta;
  const { notes: _notes, ...rest } = visibleDeck(slide);
  return {
    ...rest,
    meta: publicMeta,
    pages: (slide.pages || []).map(({ notes: _pageNotes, ...page }) => page),
  };
}

export async function getSlideShare(env: Env, slideId: string): Promise<ShareLink | null> {
  const raw = await kvGet(env, `share_slide:${slideId}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ShareLink;
  } catch {
    return null;
  }
}

export async function enableSlideShare(
  env: Env,
  slideId: string,
  ownerEmail: string,
  options?: { regenerate?: boolean },
): Promise<ShareLink> {
  const existing = await getSlideShare(env, slideId);
  if (existing && !options?.regenerate) {
    return existing;
  }
  if (existing) {
    await kvDelete(env, `share_token:${existing.token}`);
  }
  const share: ShareLink = {
    token: generateShareToken(),
    slideId,
    ownerEmail,
    createdAt: new Date().toISOString(),
  };
  await kvPut(env, `share_slide:${slideId}`, JSON.stringify(share));
  await kvPut(env, `share_token:${share.token}`, JSON.stringify(share));
  return share;
}

export async function disableSlideShare(env: Env, slideId: string): Promise<boolean> {
  const existing = await getSlideShare(env, slideId);
  if (!existing) return false;
  await kvDelete(env, `share_token:${existing.token}`);
  await kvDelete(env, `share_slide:${slideId}`);
  return true;
}

export async function getSharedSlideByToken(
  env: Env,
  token: string,
): Promise<{ share: ShareLink; slide: SlideDeck | null; designOverride?: DesignSystem } | null> {
  if (!token) return null;
  const raw = await kvGet(env, `share_token:${token}`);
  if (!raw) return null;
  let share: ShareLink;
  try {
    share = JSON.parse(raw) as ShareLink;
  } catch {
    return null;
  }
  const active = await getSlideShare(env, share.slideId);
  if (!active || active.token !== token) {
    return null;
  }
  const slide = await getSlide(env, share.slideId);
  if (slide) {
    return { share: active, slide: sanitizeSlideForPublic(slide) };
  }
  const { design, exists } = await getSlideDesign(env, share.slideId);
  return {
    share: active,
    slide: null,
    designOverride: exists ? design : undefined,
  };
}

function sanitizeImportedSlideId(raw: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!cleaned) return `imported-${Date.now().toString(36).slice(-5)}`;
  return /^[a-z0-9]/.test(cleaned) ? cleaned : `s-${cleaned}`;
}

export async function importCompiledSlide(
  env: Env,
  ownerEmail: string,
  payload: {
    id?: string;
    meta?: Partial<SlideMeta>;
    design?: DesignSystem;
    notes?: (string | undefined)[];
    pageCount?: number;
    bundle?: CompiledSlideBundle;
    rawFiles?: Record<string,string>;
  },
): Promise<{ slideId: string; replaced: boolean; deck: SlideDeck }> {
  await initStorage(env);

  const bundle = payload.bundle;
  if (
    !bundle ||
    typeof bundle.entry !== 'string' ||
    !bundle.modules ||
    typeof bundle.modules !== 'object' ||
    Object.keys(bundle.modules).length === 0
  ) {
    throw new Error('Invalid compiled slide bundle: missing entry or modules.');
  }

  const baseId = sanitizeImportedSlideId(payload.id || payload.meta?.id || payload.meta?.title || '');
  const allSlides = await getAllSlidesRaw(env);
  const existingInManifest = allSlides.find((s) => s.id === baseId);
  const existingSlide = await getSlide(env, baseId);
  const existingOwnerDirect = await kvGet(env, `slide_owner:${baseId}`);
  const exists = Boolean(existingInManifest || existingSlide || existingOwnerDirect);

  let finalId = baseId;
  let replaced = false;

  if (exists) {
    const currentOwner = await getSlideOwner(env, baseId);
    if (currentOwner.toLowerCase() === ownerEmail.toLowerCase()) {
      replaced = true;
    } else {
      const suffix = Math.random().toString(36).slice(2, 6);
      finalId = `${baseId.slice(0, 58)}-${suffix}`;
    }
  }

  const now = new Date().toISOString();
  const pageCount =
    typeof payload.pageCount === 'number' && payload.pageCount > 0 ? payload.pageCount : 1;

  const deck: SlideDeck = {
    id: finalId,
    meta: {
      id: finalId,
      title: payload.meta?.title?.trim() || finalId,
      createdAt: payload.meta?.createdAt || existingInManifest?.createdAt || now,
      updatedAt: now,
      theme: payload.meta?.theme,
      ownerEmail,
    },
    design: payload.design || defaultDesign,
    renderMode: 'compiled',
    notes: Array.isArray(payload.notes) ? payload.notes : undefined,
    pages: [],
    pageCount,
    bundle: {
      entry: bundle.entry,
      modules: bundle.modules,
      assets: bundle.assets && typeof bundle.assets === 'object' ? bundle.assets : {},
      css: Array.isArray(bundle.css) ? bundle.css : undefined,
    },
  };

  if(payload.rawFiles) updateSources(deck,payload.rawFiles);
  await saveSlide(env, deck, ownerEmail);
  return { slideId: finalId, replaced, deck };
}

export async function getSlidePageLayout(env: Env, slideId: string): Promise<string> {
  const slide = await getSlide(env, slideId);
  if(slide?.sources) return pageLayoutOfSource(entrySource(slide).source);
  if (slide?.pages && slide.pages.length > 0) {
    const ids = slide.pages.map((p, i) => p.id || String(i)).join(',');
    return `pages:${slide.pages.length}:${ids}`;
  }
  const order = await kvGet(env, `page_order:${slideId}`);
  const count = slide?.pageCount ?? 0;
  return `static:${count}:${order ?? 'default'}`;
}

export async function reorderSlidePages(env: Env, slideId: string, order: number[]): Promise<string> {
  const slide = await getSlide(env, slideId);
  if (slide && slide.pages) {
    const reordered: SlidePage[] = [];
    for (const idx of order) {
      if (slide.pages[idx]) reordered.push(slide.pages[idx]);
    }
    slide.pages = reordered;
    if (slide.notes) {
      slide.notes = order.map((idx) => slide.notes?.[idx]);
    }
    await saveSlide(env, slide);
  }
  await kvPut(env, `page_order:${slideId}`, JSON.stringify(order));
  return await getSlidePageLayout(env, slideId);
}

export async function addSlidePage(
  env: Env,
  slideId: string,
  pageIndex: number,
): Promise<string> {
  const slide = await getSlide(env, slideId);
  if (slide && slide.pages && pageIndex >= 0 && pageIndex < slide.pages.length) {
    const blankPage: SlidePage = {
      id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      layout: 'statement',
      title: 'Untitled Slide',
    };
    slide.pages.splice(pageIndex + 1, 0, blankPage);
    if (slide.notes) {
      slide.notes.splice(pageIndex + 1, 0, undefined);
    }
    await saveSlide(env, slide);
  }
  return await getSlidePageLayout(env, slideId);
}

export async function duplicateSlidePage(
  env: Env,
  slideId: string,
  pageIndex: number,
): Promise<string> {
  const slide = await getSlide(env, slideId);
  if (slide && slide.pages && slide.pages[pageIndex]) {
    const cloned = JSON.parse(JSON.stringify(slide.pages[pageIndex]));
    cloned.id = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    slide.pages.splice(pageIndex + 1, 0, cloned);
    if (slide.notes) {
      slide.notes.splice(pageIndex + 1, 0, slide.notes[pageIndex]);
    }
    await saveSlide(env, slide);
  }
  return await getSlidePageLayout(env, slideId);
}

export async function deleteSlidePage(
  env: Env,
  slideId: string,
  pageIndex: number,
): Promise<string> {
  const slide = await getSlide(env, slideId);
  if (slide && slide.pages && slide.pages.length > 1) {
    slide.pages.splice(pageIndex, 1);
    if (slide.notes) {
      slide.notes.splice(pageIndex, 1);
    }
    await saveSlide(env, slide);
  }
  return await getSlidePageLayout(env, slideId);
}

// ==========================================
// Design Tokens Management
// ==========================================

export async function getSlideDesign(
  env: Env,
  slideId: string,
): Promise<{ design: DesignSystem; exists: boolean }> {
  const raw = await kvGet(env, `design:${slideId}`);
  if (raw) {
    return { design: JSON.parse(raw), exists: true };
  }
  const slide = await getSlide(env, slideId);
  if (slide?.design) {
    return { design: slide.design, exists: true };
  }
  return { design: defaultDesign, exists: false };
}

export async function saveSlideDesign(
  env: Env,
  slideId: string,
  patch: Partial<DesignSystem>,
): Promise<DesignSystem> {
  const current = await getSlideDesign(env, slideId);
  const merged: DesignSystem = {
    palette: { ...current.design.palette, ...(patch.palette || {}) },
    fonts: { ...current.design.fonts, ...(patch.fonts || {}) },
    typeScale: { ...current.design.typeScale, ...(patch.typeScale || {}) },
    radius: patch.radius !== undefined ? patch.radius : current.design.radius,
  };
  await kvPut(env, `design:${slideId}`, JSON.stringify(merged));

  const slide = await getSlide(env, slideId);
  if (slide) {
    slide.design = merged;
    await saveSlide(env, slide);
  }
  return merged;
}

// ==========================================
// Speaker Notes Management
// ==========================================

export async function saveSlideNote(
  env: Env,
  slideId: string,
  index: number,
  text: string,
): Promise<void> {
  await kvPut(env, `note:${slideId}:${index}`, text);
  const slide = await getSlide(env, slideId);
  if (slide) {
    if (!slide.notes) slide.notes = [];
    while (slide.notes.length <= index) slide.notes.push(undefined);
    slide.notes[index] = text;
    await saveSlide(env, slide);
  }
}

// ==========================================
// In-browser Inspector Edits
// ==========================================

type Snapshot = { before:Record<string,string>; after:Record<string,string> };

export async function editCompiled(env:Env, deck:SlideDeck, path:string, body:any) {
  const journalKey=(token:string)=>'structure:'+deck.id+':'+token;
  if(path==='/__edit/restore'){
    if(body.direction!=='undo' && body.direction!=='redo')throw new Error('Invalid restore direction');
    const raw = await kvGet(env,journalKey(body.token));
    if(!raw)throw new Error('Nothing to restore');
    const {before,after}:Snapshot=JSON.parse(raw);
    const [from,to]=body.direction==='undo'?[after,before]:[before,after];
    if(Object.entries(from).some(([file,source])=>deck.sources?.[file]!==source))throw new Error('The presentation has changed');
    updateSources(deck,to);
    await saveSlide(env,deck);
    return {ok:true,changed:true,slide:visibleDeck(deck)};
  }
  const revert=path==='/__edit/revert-asset' ? body.assetPath : undefined;
  const {results,updates,before}=planCompiledEdits(deck,path==='/__edit'?[body]:body.edits,revert);
  const failed=results.find(r=>!r.ok);
  if(failed && path==='/__edit')throw new Error(failed.error);
  if(body.dryRun || (body.atomic && failed))return {ok:true,changed:false,results,aborted:!body.dryRun};
  if(!Object.keys(updates).length)return {ok:true,changed:false,results};
  updateSources(deck,updates);
  let undoToken:string|undefined;
  if(Object.keys(before).length){
    undoToken=crypto.randomUUID();
    const after=Object.fromEntries(Object.keys(before).map(file=>[file,updates[file]]));
    const value=JSON.stringify({before,after});
    if(env.OPENSLIDE_KV)await env.OPENSLIDE_KV.put(journalKey(undoToken),value,{expirationTtl:3600});
    else await kvPut(env,journalKey(undoToken),value);
  }
  await saveSlide(env,deck);
  return {ok:true,changed:true,results,undoToken,slide:visibleDeck(deck)};
}

export async function saveSlideEdits(env: Env, slideId: string, edits: any[]): Promise<SlideDeck | null> {
  const slide = await getSlide(env, slideId);
  if (slide && slide.pages) {
    for (const edit of edits) {
      const pageIndex = (edit.line ?? 1) - 1;
      const col = edit.column ?? 0;
      const page = slide.pages[pageIndex];
      if (!page) continue;
      for (const op of edit.ops || []) {
        if (op.kind === 'set-animate') {
          const value = typeof op.value === 'string' ? op.value.trim() : '';
          if (value && /^[\w\s.;=#(),-]{1,600}$/.test(value)) {
            page.animations = { ...page.animations, [String(col)]: value };
          } else if (page.animations) {
            delete page.animations[String(col)];
            if (!Object.keys(page.animations).length) delete page.animations;
          }
          continue;
        }
        if (op.kind === 'set-text' && typeof op.value === 'string') {
          delete page.sample;
          if (col === 1) page.title = op.value;
          else if (col === 2) page.subtitle = op.value;
          else if (col === 3) page.badge = op.value;
          else if (col >= 10 && col < 20) {
            page.points ??= [];
            page.points[col - 10] = op.value;
          } else if (col === 20) page.stat = op.value;
          else if (col === 21) page.statLabel = op.value;
          else if (col === 22) page.statContext = op.value;
          else if (col === 30) page.quote = op.value;
          else if (col === 31) page.author = op.value;
          else if (col === 32) page.authorTitle = op.value;
          else if (col >= 35 && col < 40) {
            if (page.cards?.[col - 35]) page.cards[col - 35].badge = op.value;
          } else if (col >= 40 && col < 50) {
            if (page.cards?.[col - 40]) page.cards[col - 40].title = op.value;
          } else if (col >= 50 && col < 55) {
            if (page.cards?.[col - 50]) page.cards[col - 50].desc = op.value;
          } else if (col >= 55 && col < 60) {
            if (page.columns?.[col - 55]) page.columns[col - 55].title = op.value;
          } else if (col >= 60 && col < 70) {
            if (page.columns?.[0]?.items) page.columns[0].items[col - 60] = op.value;
          } else if (col >= 70 && col < 80) {
            if (page.columns?.[1]?.items) page.columns[1].items[col - 70] = op.value;
          } else if (col >= 90 && col < 100) {
            if (page.timeline?.[col - 90]) page.timeline[col - 90].step = op.value;
          } else if (col >= 100 && col < 110) {
            if (page.timeline?.[col - 100]) page.timeline[col - 100].title = op.value;
          } else if (col >= 110 && col < 120) {
            if (page.timeline?.[col - 110]) page.timeline[col - 110].desc = op.value;
          } else if (col === 80) page.code = op.value;
        }
      }
    }
    await saveSlide(env, slide);
  }
  const raw = await kvGet(env, `edits:${slideId}`);
  const existing: any[] = raw ? JSON.parse(raw) : [];
  existing.push(...edits);
  await kvPut(env, `edits:${slideId}`, JSON.stringify(existing));
  return slide;
}

// ==========================================
// Official Slide Canvas Comments
// ==========================================

export async function getOfficialComments(env: Env, slideId: string): Promise<OfficialComment[]> {
  await initStorage(env);
  const raw = await kvGet(env, `comments:${slideId}`);
  return raw ? JSON.parse(raw) : [];
}

export async function addOfficialComment(
  env: Env,
  comment: OfficialComment,
): Promise<OfficialComment> {
  const comments = await getOfficialComments(env, comment.slideId);
  comments.push(comment);
  await kvPut(env, `comments:${comment.slideId}`, JSON.stringify(comments));
  return comment;
}

export async function updateOfficialComment(
  env: Env,
  slideId: string,
  commentId: string,
  newText: string,
): Promise<boolean> {
  const comments = await getOfficialComments(env, slideId);
  const target = comments.find((c) => c.id === commentId);
  if (!target) return false;

  target.text = newText;
  await kvPut(env, `comments:${slideId}`, JSON.stringify(comments));
  return true;
}

export async function deleteOfficialComment(
  env: Env,
  slideId: string,
  commentId: string,
): Promise<boolean> {
  const comments = await getOfficialComments(env, slideId);
  const updated = comments.filter((c) => c.id !== commentId);
  if (updated.length === comments.length) return false;

  await kvPut(env, `comments:${slideId}`, JSON.stringify(updated));
  return true;
}

export async function resolveOfficialComment(
  env: Env,
  slideId: string,
  commentId: string,
): Promise<boolean> {
  const comments = await getOfficialComments(env, slideId);
  const target = comments.find((c) => c.id === commentId);
  if (!target) return false;

  target.resolved = !target.resolved;
  await kvPut(env, `comments:${slideId}`, JSON.stringify(comments));
  return true;
}

// ==========================================
// ==========================================
// Template Registry & Curated Font Pairings
// ==========================================

export const FONT_PAIRINGS: Record<
  string,
  {
    name: string;
    description: string;
    fonts: { display: string; body: string; mono?: string };
    googleFonts: string[];
  }
> = {
  'condensed-mono': {
    name: 'Condensed + Mono (Financial & Markets)',
    description: 'High-density tabular data, financial markets, and technical reporting. As used in Marlow Investor Day.',
    fonts: {
      display: '"IBM Plex Sans Condensed", "Arial Narrow", sans-serif',
      body: '"IBM Plex Mono", ui-monospace, Menlo, monospace',
      mono: '"IBM Plex Mono", ui-monospace, Menlo, monospace',
    },
    googleFonts: ['IBM Plex Sans Condensed', 'IBM Plex Mono'],
  },
  'modern-grotesk': {
    name: 'Space Grotesk + Inter (Developer & Infrastructure)',
    description: 'Sharp, geometric headings paired with readable neutral body copy. As used in Halden Core & Stackyard CLI.',
    fonts: {
      display: '"Space Grotesk", system-ui, sans-serif',
      body: '"Inter", system-ui, sans-serif',
      mono: 'ui-monospace, "SF Mono", monospace',
    },
    googleFonts: ['Space Grotesk', 'Inter'],
  },
  'futuristic-syne': {
    name: 'Syne + Outfit (Aerospace & Keynotes)',
    description: 'Expansive avant-garde title typeface with sleek modern body. As used in Aero 3 Launch & Lattice Ship.',
    fonts: {
      display: '"Syne", system-ui, sans-serif',
      body: '"Outfit", system-ui, sans-serif',
    },
    googleFonts: ['Syne', 'Outfit'],
  },
  'classic-serif': {
    name: 'Playfair Display + Source Sans (Editorial & Fashion)',
    description: 'Sophisticated editorial serif paired with clean humanist sans. As used in Maison Ardent & Solenne Bio.',
    fonts: {
      display: '"Playfair Display", Georgia, serif',
      body: '"Source Sans 3", system-ui, sans-serif',
    },
    googleFonts: ['Playfair Display', 'Source Sans 3'],
  },
  'tech-mono': {
    name: 'JetBrains Mono + Inter (Incident & Architecture)',
    description: 'Clean developer-focused monospace titles with high-legibility body. As used in Lanternfall Postmortem.',
    fonts: {
      display: '"JetBrains Mono", monospace',
      body: '"Inter", system-ui, sans-serif',
      mono: '"JetBrains Mono", monospace',
    },
    googleFonts: ['JetBrains Mono', 'Inter'],
  },
  'warm-editorial': {
    name: 'Newsreader + Inter (Essays & Thought Leadership)',
    description: 'Warm literary serif titles with balanced contemporary body text.',
    fonts: {
      display: '"Newsreader", Georgia, serif',
      body: '"Inter", system-ui, sans-serif',
    },
    googleFonts: ['Newsreader', 'Inter'],
  },
  'clean-system': {
    name: 'Inter + SF Mono (Minimal & Neutral)',
    description: 'Clean, reliable Apple-inspired system typography with zero external network overhead.',
    fonts: {
      display: '"Inter", -apple-system, system-ui, sans-serif',
      body: '"Inter", -apple-system, system-ui, sans-serif',
      mono: 'ui-monospace, "SF Mono", Menlo, monospace',
    },
    googleFonts: ['Inter'],
  },
};

export const THEME_REGISTRY: Record<
  string,
  {
    id: string;
    name: string;
    description: string;
    mode: 'dark' | 'light';
    design: DesignSystem;
  }
> = {
  fieldwork: {
    id: 'fieldwork',
    name: 'Fieldwork',
    description:
      'Notion-style operating plan — warm off-white page, heavy Inter headlines, Newsreader italic quotes, pastel tinted cards and coral hand-drawn annotations.',
    mode: 'light',
    design: {
      palette: {
        bg: '#FFFEFC',
        text: '#191919',
        accent: '#E8553B',
        muted: '#9B9A97',
        surface: '#FBF3DB',
        border: 'rgba(25,25,25,0.12)',
      },
      fonts: {
        display: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif',
        body: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif',
      },
      typeScale: { hero: 150, title: 104, body: 34 },
      radius: 24,
    },
  },
  pommi: {
    id: 'pommi',
    name: 'Pommi',
    description:
      'Playful consumer brand pitch — terracotta accents, cream backdrop, high-contrast display serif typography.',
    mode: 'light',
    design: {
      palette: {
        bg: '#F5F2EB',
        text: '#1C1917',
        accent: '#E35335',
        muted: '#78716C',
        surface: '#E7E2D6',
        border: '#D6CEBE',
      },
      fonts: {
        display: '"Newsreader", Georgia, serif',
        body: '"Inter", system-ui, sans-serif',
      },
      typeScale: { hero: 140, title: 72, body: 28 },
      radius: 20,
    },
  },
  aero: {
    id: 'aero',
    name: 'Aero',
    description:
      'Linear-inspired ultra-minimal dark technical aesthetic — obsidian canvas, electric blue accents, razor-sharp borders.',
    mode: 'dark',
    design: {
      palette: {
        bg: '#08090B',
        text: '#F4F3EF',
        accent: '#00F0FF',
        muted: '#8C8F96',
        surface: '#13151A',
        border: 'rgba(255,255,255,0.08)',
      },
      fonts: {
        display: '"Inter", system-ui, sans-serif',
        body: '"Inter", system-ui, sans-serif',
      },
      typeScale: { hero: 160, title: 80, body: 28 },
      radius: 12,
    },
  },
  'dark-modern': {
    id: 'dark-modern',
    name: 'Dark Modern',
    description:
      'Default contemporary dark presentation theme with sapphire blue accents and clean sans-serif typography.',
    mode: 'dark',
    design: defaultDesign,
  },
  'cyber-dark': {
    id: 'cyber-dark',
    name: 'Cyber Dark',
    description:
      'Futuristic technical keynote aesthetic with neon emerald highlights on deep black canvas.',
    mode: 'dark',
    design: {
      palette: {
        bg: '#050508',
        text: '#fafafa',
        accent: '#10b981',
        muted: '#64748b',
        surface: '#0f172a',
        border: '#1e293b',
      },
      fonts: {
        display: 'ui-monospace, "SF Mono", monospace',
        body: 'system-ui, sans-serif',
      },
      typeScale: { hero: 150, title: 72, body: 26 },
      radius: 8,
    },
  },
  'warm-editorial': {
    id: 'warm-editorial',
    name: 'Warm Editorial',
    description:
      'Sophisticated literary editorial style with amber accents and warm charcoal backgrounds.',
    mode: 'dark',
    design: {
      palette: {
        bg: '#1c1917',
        text: '#fafaf9',
        accent: '#d97706',
        muted: '#a8a29e',
        surface: '#292524',
        border: '#44403c',
      },
      fonts: {
        display: 'Georgia, serif',
        body: 'system-ui, sans-serif',
      },
      typeScale: { hero: 140, title: 68, body: 26 },
      radius: 16,
    },
  },
  'rust-technical': {
    id: 'rust-technical',
    name: 'Rust Technical',
    description:
      'Systems engineering & dev-doc presentation theme with rust-orange accents on dark slate.',
    mode: 'dark',
    design: {
      palette: {
        bg: '#0f172a',
        text: '#f8fafc',
        accent: '#f97316',
        muted: '#94a3b8',
        surface: '#1e293b',
        border: '#334155',
      },
      fonts: {
        display: '"Inter", monospace',
        body: 'system-ui, sans-serif',
      },
      typeScale: { hero: 140, title: 70, body: 26 },
      radius: 14,
    },
  },
  'light-clean': {
    id: 'light-clean',
    name: 'Light Clean',
    description:
      'Crisp, high-contrast daylight theme for investor updates and corporate reviews.',
    mode: 'light',
    design: {
      palette: {
        bg: '#ffffff',
        text: '#09090b',
        accent: '#2563eb',
        muted: '#71717a',
        surface: '#f4f4f5',
        border: '#e4e4e7',
      },
      fonts: {
        display: '"Inter", system-ui, sans-serif',
        body: '"Inter", system-ui, sans-serif',
      },
      typeScale: { hero: 140, title: 64, body: 24 },
      radius: 16,
    },
  },
};

export function listRegisteredThemes() {
  return Object.values(THEME_REGISTRY);
}

export function getThemeDefinition(themeId: string) {
  return THEME_REGISTRY[themeId] || null;
}

/** A stored copy of a bundled demo deck, which renders from the bundle by its template id. */
export async function createSlideFromTemplate(
  env: Env,
  ownerEmail: string,
  params: { title: string; id?: string; template?: string; theme?: string },
): Promise<SlideDeck> {
  const cleanTitle = params.title.trim() || 'Untitled Presentation';
  let slideId = (params.id || cleanTitle)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slideId) slideId = `deck-${Date.now().toString(36)}`;
  if ((await getSlide(env, slideId)) && !params.id) {
    slideId = `${slideId}-${Date.now().toString(36).slice(2, 6)}`;
  }
  const template = params.template || 'blank';
  const pages: SlidePage[] = [{ id: 'p-1', name: 'Cover', layout: 'cover', title: cleanTitle }];
  const now = new Date().toISOString();
  const newDeck: SlideDeck = {
    id: slideId,
    template,
    meta: { id: slideId, title: cleanTitle, createdAt: now, updatedAt: now, theme: params.theme, template, ownerEmail },
    design: {
      palette: defaultDesign.palette,
      typeScale: { hero: 140, title: 64, body: 24 },
      radius: 16,
      fonts: { display: 'Inter, system-ui, -apple-system, sans-serif', body: 'Inter, system-ui, -apple-system, sans-serif' },
    },
    transition: 'fade',
    pages,
    notes: [undefined],
  };
  await saveSlide(env, newDeck, ownerEmail);
  return newDeck;
}

export async function saveUserCurrentSlide(
  env: Env,
  userEmail: string,
  current: Record<string, any>,
): Promise<void> {
  const key = `current:${userEmail.toLowerCase()}`;
  const existingRaw = await kvGet(env, key);
  const existing = existingRaw ? JSON.parse(existingRaw) : {};
  const merged = {
    ...existing,
    ...current,
    updatedAt: new Date().toISOString(),
  };
  await kvPut(env, key, JSON.stringify(merged));
  await kvPut(env, 'current:global', JSON.stringify(merged));
}

export async function getUserCurrentSlide(
  env: Env,
  userEmail?: string,
): Promise<any | null> {
  if (userEmail) {
    const raw = await kvGet(env, `current:${userEmail.toLowerCase()}`);
    if (raw) return JSON.parse(raw);
  }
  const globalRaw = await kvGet(env, 'current:global');
  return globalRaw ? JSON.parse(globalRaw) : null;
}

export async function setUserNavigationTarget(
  env: Env,
  userEmail: string,
  target: { slideId: string; pageIndex?: number },
): Promise<void> {
  const payload = {
    targetSlideId: target.slideId,
    targetPageIndex: target.pageIndex ?? 0,
    timestamp: Date.now(),
  };
  await kvPut(env, `nav_target:${userEmail.toLowerCase()}`, JSON.stringify(payload));
  await kvPut(env, 'nav_target:global', JSON.stringify(payload));
}

export async function getUserNavigationTarget(
  env: Env,
  userEmail?: string,
): Promise<any | null> {
  if (userEmail) {
    const raw = await kvGet(env, `nav_target:${userEmail.toLowerCase()}`);
    if (raw) return JSON.parse(raw);
  }
  const globalRaw = await kvGet(env, 'nav_target:global');
  return globalRaw ? JSON.parse(globalRaw) : null;
}

export async function moveSlidePage(
  env: Env,
  slideId: string,
  fromIndex: number,
  toIndex: number,
): Promise<SlideDeck | null> {
  const slide = await getSlide(env, slideId);
  if (!slide || !slide.pages) return null;
  if (
    fromIndex < 0 ||
    fromIndex >= slide.pages.length ||
    toIndex < 0 ||
    toIndex >= slide.pages.length ||
    fromIndex === toIndex
  ) {
    return slide;
  }
  const [moved] = slide.pages.splice(fromIndex, 1);
  slide.pages.splice(toIndex, 0, moved);
  if (slide.notes) {
    const [movedNote] = slide.notes.splice(fromIndex, 1);
    slide.notes.splice(toIndex, 0, movedNote);
  }
  await saveSlide(env, slide);
  return slide;
}

export async function editSlideContent(
  env: Env,
  slideId: string,
  pageIndex: number,
  updates: Record<string, any>,
): Promise<SlideDeck | null> {
  const slide = await getSlide(env, slideId);
  if (!slide || !slide.pages || !slide.pages[pageIndex]) return null;
  const page = slide.pages[pageIndex];

  for (const [key, val] of Object.entries(updates)) {
    if (key === 'notes') {
      page.notes = String(val);
      if (slide.notes) slide.notes[pageIndex] = String(val);
    } else {
      (page as any)[key] = val;
    }
  }

  await saveSlide(env, slide);
  return slide;
}

export async function shuffleSlideDesign(
  env: Env,
  slideId: string,
): Promise<DesignSystem | null> {
  const PALETTES: DesignSystem['palette'][] = [
    {
      bg: '#08090B',
      text: '#F4F3EF',
      accent: '#00F0FF',
      muted: '#8C8F96',
      surface: '#13151A',
      border: 'rgba(255,255,255,0.08)',
    },
    {
      bg: '#FFFEFC',
      text: '#191919',
      accent: '#E8553B',
      muted: '#9B9A97',
      surface: '#FBF3DB',
      border: 'rgba(25,25,25,0.12)',
    },
    {
      bg: '#F5F2EB',
      text: '#1C1917',
      accent: '#E35335',
      muted: '#78716C',
      surface: '#E7E2D6',
      border: '#D6CEBE',
    },
    {
      bg: '#050508',
      text: '#fafafa',
      accent: '#10b981',
      muted: '#64748b',
      surface: '#0f172a',
      border: '#1e293b',
    },
    {
      bg: '#1c1917',
      text: '#fafaf9',
      accent: '#d97706',
      muted: '#a8a29e',
      surface: '#292524',
      border: '#44403c',
    },
    {
      bg: '#0f172a',
      text: '#f8fafc',
      accent: '#f97316',
      muted: '#94a3b8',
      surface: '#1e293b',
      border: '#334155',
    },
    {
      bg: '#ffffff',
      text: '#09090b',
      accent: '#2563eb',
      muted: '#71717a',
      surface: '#f4f4f5',
      border: '#e4e4e7',
    },
    {
      bg: '#111827',
      text: '#f9fafb',
      accent: '#a855f7',
      muted: '#9ca3af',
      surface: '#1f2937',
      border: '#374151',
    },
    {
      bg: '#0b132b',
      text: '#e0e1dd',
      accent: '#48cae4',
      muted: '#778da9',
      surface: '#1c2541',
      border: '#3a506b',
    },
  ];
  const slide = await getSlide(env, slideId);
  if (!slide) return null;
  const currentBg = slide.design?.palette?.bg;
  const filtered = PALETTES.filter((p) => p.bg !== currentBg);
  const picked = filtered[Math.floor(Math.random() * filtered.length)] || PALETTES[0];
  const nextDesign: DesignSystem = {
    ...slide.design,
    palette: picked,
  };
  await saveSlideDesign(env, slideId, nextDesign);
  return nextDesign;
}

export async function updateSlideTransition(
  env: Env,
  slideId: string,
  transition: any,
  pageIndex?: number,
): Promise<SlideDeck | null> {
  const slide = await getSlide(env, slideId);
  if (!slide) return null;

  if (pageIndex !== undefined && pageIndex !== null) {
    if (slide.pages && slide.pages[pageIndex]) {
      slide.pages[pageIndex].transition = transition;
    }
  } else {
    slide.transition = transition;
  }

  await saveSlide(env, slide);
  return slide;
}

export async function updateSlideFonts(
  env: Env,
  slideId: string,
  options: {
    pairing?: string;
    fonts?: { display?: string; body?: string; mono?: string };
    googleFonts?: string[];
    fontUrl?: string;
  },
): Promise<SlideDeck | null> {
  const slide = await getSlide(env, slideId);
  if (!slide) return null;

  let fontsToApply = options.fonts || slide.design?.fonts;
  let googleFontsToApply = options.googleFonts || slide.googleFonts;

  if (options.pairing && FONT_PAIRINGS[options.pairing]) {
    const pair = FONT_PAIRINGS[options.pairing];
    fontsToApply = pair.fonts;
    googleFontsToApply = pair.googleFonts;
  }

  slide.design = {
    ...slide.design,
    fonts: fontsToApply,
  };

  if (googleFontsToApply) {
    slide.googleFonts = googleFontsToApply;
  }
  if (options.fontUrl) {
    slide.fontUrl = options.fontUrl;
  }

  await saveSlide(env, slide);
  return slide;
}

export async function setSteppedReveals(
  env: Env,
  slideId: string,
  pageIndex: number,
  enabled: boolean,
): Promise<SlideDeck | null> {
  const slide = await getSlide(env, slideId);
  if (!slide || !slide.pages || !slide.pages[pageIndex]) return null;

  slide.pages[pageIndex].stepped = enabled;
  await saveSlide(env, slide);
  return slide;
}

export async function addSlideCustomCss(
  env: Env,
  slideId: string,
  css: string,
  pageIndex?: number,
): Promise<SlideDeck | null> {
  const slide = await getSlide(env, slideId);
  if (!slide) return null;

  if (pageIndex !== undefined && pageIndex !== null) {
    if (slide.pages && slide.pages[pageIndex]) {
      slide.pages[pageIndex].customCss = css;
    }
  } else {
    slide.customCss = css;
  }

  await saveSlide(env, slide);
  return slide;
}

