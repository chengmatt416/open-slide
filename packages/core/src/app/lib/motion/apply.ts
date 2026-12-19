import type { Edit } from '../inspector/use-editor';
import type { PageAnalysis } from './measure';
import { choreograph, type MotionEntry, type MotionOptions } from './styles';

export type MotionChange = { entries: MotionEntry[]; previous: MotionEntry[] };

/** The edits that turn what a page carries into `planned`, and the edits that undo them. */
export function diffPlan(planned: MotionEntry[], existing: Map<string, string>): MotionChange {
  const wanted = new Map(planned.map((e) => [e.loc, e.value]));
  for (const loc of existing.keys()) if (!wanted.has(loc)) wanted.set(loc, null);
  const entries: MotionEntry[] = [];
  const previous: MotionEntry[] = [];
  for (const [loc, value] of wanted) {
    const before = existing.get(loc) ?? null;
    if (value === before) continue;
    entries.push({ loc, value });
    previous.push({ loc, value: before });
  }
  return { entries, previous };
}

export function planPage(analysis: PageAnalysis, options: MotionOptions | null): MotionChange {
  const planned = options ? choreograph(analysis.blocks, options, analysis.shape) : [];
  return diffPlan(planned, analysis.existing);
}

/**
 * One change for many pages. A location drawn on several pages (a shared
 * component) keeps the first page's value, since one source holds one value.
 */
export function mergeChanges(changes: MotionChange[]): MotionChange {
  const seen = new Set<string>();
  const merged: MotionChange = { entries: [], previous: [] };
  for (const change of changes) {
    change.entries.forEach((entry, i) => {
      if (seen.has(entry.loc)) return;
      seen.add(entry.loc);
      merged.entries.push(entry);
      merged.previous.push(change.previous[i]);
    });
  }
  return merged;
}

export function toEdits(entries: MotionEntry[]): Edit[] {
  const edits: Edit[] = [];
  for (const { loc, value } of entries) {
    const match = /^(\d+):(\d+)$/.exec(loc);
    if (!match) continue;
    edits.push({
      line: Number(match[1]),
      column: Number(match[2]),
      ops: [{ kind: 'set-animate', value }],
    });
  }
  return edits;
}
