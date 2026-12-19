import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isChunkLoadError,
  isReloadingForChunkError,
  resetChunkReloadStateForTests,
  tryReloadForChunkError,
} from './chunk-reload';

describe('chunk-reload', () => {
  beforeEach(() => {
    resetChunkReloadStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('recognizes dynamic module and CSS preload failures', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://slides.example.com/assets/browser-DrrqFCw_.js',
        ),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for assets/index.css'))).toBe(true);
    expect(isChunkLoadError('error loading dynamically imported module')).toBe(true);
    expect(isChunkLoadError(new Error('Invalid slide syntax'))).toBe(false);
  });

  it('reloads once on chunk errors and respects cooldown to prevent loops', () => {
    const reload = vi.fn();
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      location: { reload },
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    });

    const err = new TypeError(
      'Failed to fetch dynamically imported module: https://slides.example.com/assets/browser-DrrqFCw_.js',
    );

    expect(tryReloadForChunkError(err, 1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(isReloadingForChunkError()).toBe(true);

    // Within 15s cooldown: do not trigger an infinite reload loop
    expect(tryReloadForChunkError(err, 1_005_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // After cooldown expires (a later deployment): allow reload again
    expect(tryReloadForChunkError(err, 1_020_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('ignores non-chunk errors', () => {
    const reload = vi.fn();
    vi.stubGlobal('window', {
      location: { reload },
      sessionStorage: { getItem: () => null, setItem: () => {} },
    });

    expect(tryReloadForChunkError(new Error('Regular validation error'), 1_000_000)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
