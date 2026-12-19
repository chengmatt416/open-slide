import buildManifest from 'virtual:open-slide/folders';
import { useCallback, useEffect, useState } from 'react';
import { getAuthHeaders } from '@/components/auth/auth-context';
import type { CreateDeckParams } from './compose/client';
import type { Folder, FolderIcon, FoldersManifest } from './sdk';

const EMPTY: FoldersManifest = { folders: [], assignments: {} };

export interface UserSlideItem {
  id: string;
  title: string;
  theme?: string;
  pageCount: number;
  ownerEmail?: string;
  createdAt: string;
}

async function getManifest(): Promise<FoldersManifest> {
  try {
    const res = await fetch('/__folders', {
      headers: getAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const raw = (await res.json()) as Partial<FoldersManifest>;
      return {
        folders: raw.folders ?? [],
        assignments: raw.assignments ?? {},
      };
    }
  } catch {}
  return {
    folders: buildManifest.folders ?? [],
    assignments: buildManifest.assignments ?? {},
  };
}

async function getUserSlides(): Promise<UserSlideItem[] | null> {
  try {
    const res = await fetch('/api/slides', {
      headers: getAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      return (await res.json()) as UserSlideItem[];
    }
  } catch {}
  return null;
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = {
    method,
    headers: getAuthHeaders(
      body !== undefined ? { 'content-type': 'application/json' } : undefined,
    ),
    credentials: 'include',
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(`${method} ${path} ${res.status}`);
  return res;
}

async function request(method: string, path: string, body?: unknown): Promise<void> {
  await send(method, path, body);
}

async function requestJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  return (await res.json()) as T;
}

function isFolderIcon(value: unknown): value is FolderIcon {
  if (!value || typeof value !== 'object') return false;
  const icon = value as { type?: unknown; value?: unknown };
  return (icon.type === 'emoji' || icon.type === 'color') && typeof icon.value === 'string';
}

function asFolder(value: unknown): Folder {
  const folder = value as Partial<Folder> | null;
  if (
    !folder ||
    typeof folder.id !== 'string' ||
    typeof folder.name !== 'string' ||
    !isFolderIcon(folder.icon)
  ) {
    throw new Error('malformed folder response');
  }
  return folder as Folder;
}

async function patchSlideName(slideId: string, name: string): Promise<void> {
  await request('PATCH', `/__slides/${slideId}`, { name });
}

async function createSlideReq(params: CreateDeckParams): Promise<string> {
  const body = await requestJson<{ ok: boolean; slideId: string }>(
    'POST',
    '/api/slides/create',
    params,
  );
  return body.slideId;
}

async function duplicateSlideReq(slideId: string, newId?: string): Promise<string> {
  const body = await requestJson<{ slideId?: unknown }>(
    'POST',
    `/__slides/${slideId}/duplicate`,
    newId === undefined ? undefined : { newId },
  );
  if (typeof body.slideId !== 'string') throw new Error('duplicate response missing slideId');
  return body.slideId;
}

async function deleteSlideReq(slideId: string): Promise<void> {
  await request('DELETE', `/__slides/${slideId}`);
}

async function postFolder(name: string, icon: FolderIcon): Promise<Folder> {
  return asFolder(await requestJson('POST', '/__folders', { name, icon }));
}

async function patchFolder(
  id: string,
  patch: { name?: string; icon?: FolderIcon },
): Promise<Folder> {
  return asFolder(await requestJson('PATCH', `/__folders/${id}`, patch));
}

async function deleteFolder(id: string): Promise<void> {
  await request('DELETE', `/__folders/${id}`);
}

async function putAssign(slideId: string, folderId: string | null): Promise<void> {
  await request('PUT', '/__folders/assign', { slideId, folderId });
}

async function putReorder(ids: string[]): Promise<void> {
  await request('PUT', '/__folders/reorder', { ids });
}

export type UseFoldersResult = {
  manifest: FoldersManifest;
  userSlides: UserSlideItem[] | null;
  loading: boolean;
  create: (name: string, icon: FolderIcon) => Promise<Folder>;
  update: (id: string, patch: { name?: string; icon?: FolderIcon }) => Promise<void>;
  remove: (id: string) => Promise<void>;
  reorder: (ids: string[]) => Promise<void>;
  assign: (slideId: string, folderId: string | null) => Promise<void>;
  renameSlide: (slideId: string, name: string) => Promise<void>;
  duplicateSlide: (slideId: string, newId?: string) => Promise<string>;
  deleteSlide: (slideId: string) => Promise<void>;
  createSlide: (params: CreateDeckParams) => Promise<string>;
  refresh: () => Promise<void>;
};

export function useFolders(): UseFoldersResult {
  const [manifest, setManifest] = useState<FoldersManifest>(EMPTY);
  const [userSlides, setUserSlides] = useState<UserSlideItem[] | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const [m, s] = await Promise.all([getManifest(), getUserSlides()]);
    setManifest(m);
    if (s !== null) setUserSlides(s);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getManifest(), getUserSlides()])
      .then(([m, s]) => {
        if (!cancelled) {
          setManifest(m);
          if (s !== null) setUserSlides(s);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!import.meta.hot) return;
    const handler = () => {
      refresh().catch(() => {});
    };
    import.meta.hot.on('open-slide:files-changed', handler);
    return () => {
      import.meta.hot?.off('open-slide:files-changed', handler);
    };
  }, [refresh]);

  const create = useCallback(
    async (name: string, icon: FolderIcon) => {
      const folder = await postFolder(name, icon);
      await refresh();
      return folder;
    },
    [refresh],
  );

  const update = useCallback(
    async (id: string, patch: { name?: string; icon?: FolderIcon }) => {
      await patchFolder(id, patch);
      await refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    async (id: string) => {
      await deleteFolder(id);
      await refresh();
    },
    [refresh],
  );

  const reorder = useCallback(
    async (ids: string[]) => {
      const prev = manifest;
      const byId = new Map(prev.folders.map((f) => [f.id, f]));
      const next = ids.map((id) => byId.get(id)).filter((f): f is Folder => Boolean(f));
      if (next.length !== prev.folders.length) return;
      setManifest({ ...prev, folders: next });
      try {
        await putReorder(ids);
      } catch (err) {
        setManifest(prev);
        throw err;
      }
    },
    [manifest],
  );

  const assign = useCallback(
    async (slideId: string, folderId: string | null) => {
      await putAssign(slideId, folderId);
      await refresh();
    },
    [refresh],
  );

  const renameSlide = useCallback(
    async (slideId: string, name: string) => {
      await patchSlideName(slideId, name);
      await refresh();
    },
    [refresh],
  );

  const duplicateSlide = useCallback(
    async (slideId: string, newId?: string) => {
      const duplicatedId = await duplicateSlideReq(slideId, newId);
      await refresh();
      return duplicatedId;
    },
    [refresh],
  );

  const deleteSlide = useCallback(
    async (slideId: string) => {
      await deleteSlideReq(slideId);
      await refresh();
    },
    [refresh],
  );

  const createSlide = useCallback(
    async (params: { title: string; id?: string; template?: string; theme?: string }) => {
      const newSlideId = await createSlideReq(params);
      await refresh();
      return newSlideId;
    },
    [refresh],
  );

  return {
    manifest,
    userSlides,
    loading,
    create,
    update,
    remove,
    reorder,
    assign,
    renameSlide,
    duplicateSlide,
    deleteSlide,
    createSlide,
    refresh,
  };
}
