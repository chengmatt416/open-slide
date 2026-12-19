import type { InlineEditTarget, SelectedTarget } from '@/components/inspector/inspector-provider';
import { findSlideSource } from './fiber';
import { isEditableTextContainer, pickElement, pickInspectorTarget } from './pick-target';

export function editableTextAt(
  x: number,
  y: number,
  slideId: string,
): { line: number; column: number; anchor: HTMLElement } | null {
  const el = pickInspectorTarget(pickElement(x, y));
  if (!el) return null;
  const hit = findSlideSource(el, slideId, { hostOnly: true });
  if (!hit || hit.anchor instanceof HTMLImageElement) return null;
  return isEditableTextContainer(hit.anchor) ? hit : null;
}

// iOS only raises the keyboard for a focus made inside the tap's own handler,
// and the inline editor focuses from an effect, so the anchor is made editable
// and focused here first.
export function beginTouchTextEdit(
  start: (target: InlineEditTarget) => void,
  target: SelectedTarget,
  point?: { x: number; y: number },
) {
  target.anchor.setAttribute('contenteditable', 'true');
  target.anchor.focus({ preventScroll: true });
  start({ ...target, point });
}
