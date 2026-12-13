import { hasRecentWrite, SLIDE_ID_RE } from '@open-slide/core/hosting';
import { type FileChange, ROOT } from './files.ts';

export type AppEvent = { event: string; data?: unknown };

const GLOBAL_ASSETS = '@global';
const ENTRY_RE = /^index\.(tsx|jsx|ts|js)$/;

// Writes the editing API made itself are already announced, so they must not
// remount the canvas or reload the page a second time.
export function eventsForChanges(changes: FileChange[]): AppEvent[] {
  const changedDecks = new Set<string>();
  const assetScopes = new Set<string>();
  let reload = false;
  let folders = false;

  for (const { path, kind } of changes) {
    if (path.endsWith('/')) continue;
    const parts = path.split('/');
    if (parts[0] === 'themes') {
      reload = true;
    } else if (parts[0] === 'assets' && parts.length > 1) {
      assetScopes.add(GLOBAL_ASSETS);
    } else if (path === 'slides/.folders.json') {
      folders = true;
    } else if (parts[0] === 'slides' && parts.length > 2 && SLIDE_ID_RE.test(parts[1])) {
      const slideId = parts[1];
      if (parts[2] === 'assets') {
        if (parts.length > 3) assetScopes.add(slideId);
      } else if (!hasRecentWrite(`${ROOT}/${path}`)) {
        if (parts.length === 3 && ENTRY_RE.test(parts[2]) && kind !== 'update') reload = true;
        else changedDecks.add(slideId);
      }
    }
  }

  const events: AppEvent[] = [];
  if (reload) events.push({ event: 'open-slide:slides-changed' });
  if (changedDecks.size > 0) {
    events.push({ event: 'open-slide:slide-changed', data: { slideIds: [...changedDecks] } });
  }
  for (const slideId of assetScopes) {
    events.push({ event: 'open-slide:assets-changed', data: { slideId } });
  }
  if (folders) events.push({ event: 'open-slide:files-changed' });
  return events;
}
