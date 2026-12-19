import { isImportFailure } from './slide-errors';

const CHUNK_LOAD_EXTRA_RE = /Unable to preload CSS|Loading (?:CSS )?chunk [\w-]+ failed/i;
const RELOAD_TS_KEY = 'open-slide:chunk-reload-at';
const RELOAD_COOLDOWN_MS = 15_000;

let reloading = false;

export function isChunkLoadError(error: unknown): boolean {
  if (isImportFailure(error)) return true;
  const msg = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return Boolean(msg) && (isImportFailure(new Error(msg)) || CHUNK_LOAD_EXTRA_RE.test(msg));
}

export function isReloadingForChunkError(): boolean {
  return reloading;
}

export function resetChunkReloadStateForTests(): void {
  reloading = false;
}

export function tryReloadForChunkError(error?: unknown, now = Date.now()): boolean {
  if (import.meta.hot || typeof window === 'undefined') return false;
  if (error !== undefined && !isChunkLoadError(error)) return false;

  try {
    const prevRaw = window.sessionStorage.getItem(RELOAD_TS_KEY);
    const prev = prevRaw ? Number(prevRaw) : NaN;
    if (Number.isFinite(prev) && now - prev < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_TS_KEY, String(now));
  } catch {
    if (reloading) return false;
  }

  reloading = true;
  window.location.reload();
  return true;
}

export function installChunkErrorRecovery(): () => void {
  if (import.meta.hot || typeof window === 'undefined') return () => {};

  const onPreloadError = (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    tryReloadForChunkError(payload ?? new Error('Unable to preload CSS'));
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    if (isChunkLoadError(event.reason) && tryReloadForChunkError(event.reason)) {
      event.preventDefault();
    }
  };

  window.addEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
