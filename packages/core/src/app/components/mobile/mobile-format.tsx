import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronRight,
  Crop,
  ImageIcon,
  Italic,
  type LucideIcon,
  Minus,
  PencilLine,
  Plus,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { readEditableText, useInspector } from '@/components/inspector/inspector-provider';
import { rgbToHex } from '@/lib/inspector/color';
import { findSlideSource } from '@/lib/inspector/fiber';
import { isEditableTextContainer } from '@/lib/inspector/pick-target';
import { styleContext } from '@/lib/inspector/text-selection';
import { beginTouchTextEdit } from '@/lib/inspector/touch-edit';
import type { EditOp } from '@/lib/inspector/use-editor';
import { useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

const SIZE_STEPS = [
  12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 72, 80, 96, 112, 128, 144, 160, 192, 224,
  256, 320,
];
const TEXT_STYLE_KEYS = new Set(['fontSize', 'fontWeight', 'fontStyle', 'fontFamily', 'color']);
const ALIGN_ORDER = ['left', 'center', 'right'] as const;
type Align = (typeof ALIGN_ORDER)[number];
const ALIGN_ICONS: Record<Align, LucideIcon> = {
  left: AlignLeft,
  center: AlignCenter,
  right: AlignRight,
};

// Slides are drawn on a 1920px canvas, so single-pixel steps barely show on a
// phone; sizes move along a type scale instead.
export function stepFontSize(current: number, direction: 1 | -1): number {
  if (direction > 0) return SIZE_STEPS.find((s) => s > current + 0.5) ?? Math.round(current * 1.15);
  return (
    [...SIZE_STEPS].reverse().find((s) => s < current - 0.5) ??
    Math.max(4, Math.round(current / 1.15))
  );
}

function readAlign(el: HTMLElement): Align {
  const value = getComputedStyle(el).textAlign;
  return value === 'center' || value === 'right' ? value : 'left';
}

function nextAlign(align: Align): Align {
  return ALIGN_ORDER[(ALIGN_ORDER.indexOf(align) + 1) % ALIGN_ORDER.length];
}

function readTextStyle(el: HTMLElement) {
  const cs = getComputedStyle(el);
  return {
    size: Math.round(Number.parseFloat(cs.fontSize) || 16),
    bold: Number.parseInt(cs.fontWeight, 10) >= 600,
    italic: cs.fontStyle === 'italic',
    color: rgbToHex(cs.color) ?? '#000000',
  };
}

function hasVisibleFill(el: HTMLElement): string | null {
  const value = getComputedStyle(el).backgroundColor;
  if (!value || value === 'transparent' || /rgba\(.*,\s*0\)$/.test(value)) return null;
  return rgbToHex(value);
}

export function QuickFormatBar({ onOpenFormat }: { onOpenFormat: () => void }) {
  const {
    selected,
    selection,
    slideId,
    bufferOps,
    opsVersion,
    startInlineEdit,
    openCrop,
    openReplace,
    committing,
  } = useInspector();
  const t = useLocale();
  void opsVersion;
  if (!selected?.anchor.isConnected) return null;

  const anchor = selected.anchor;
  const single = selection.length === 1;
  const text = single && isEditableTextContainer(anchor);
  const image = single && anchor instanceof HTMLImageElement ? anchor : null;
  const style = readTextStyle(anchor);
  const align = readAlign(anchor);
  const fill = hasVisibleFill(anchor);

  const apply = (ops: EditOp[]) => {
    const target = findSlideSource(anchor, slideId, { hostOnly: true }) ?? selected;
    const prevText = text ? readEditableText(target.anchor) : undefined;
    bufferOps(
      target.line,
      target.column,
      target.anchor,
      ops.map((op) =>
        op.kind === 'set-style' && prevText !== undefined && TEXT_STYLE_KEYS.has(op.key)
          ? { ...op, prevText }
          : op,
      ),
    );
  };
  const set = (key: string, value: string | null): EditOp => ({ kind: 'set-style', key, value });

  return (
    <div
      role="toolbar"
      aria-label={t.mobile.quickFormat}
      data-mobile-quick-format
      className="flex h-[76px] shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain border-t border-hairline bg-sidebar px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {text && (
        <BarButton
          label={t.mobile.editText}
          wide
          disabled={committing}
          onClick={() => beginTouchTextEdit(startInlineEdit, selected)}
        >
          <PencilLine className="size-4" />
          <span>{t.mobile.editText}</span>
        </BarButton>
      )}
      {text && (
        <>
          <Divider />
          <SizeStepper value={style.size} onChange={(px) => apply([set('fontSize', `${px}px`)])} />
          <Divider />
          <BarButton
            label={t.inspector.boldAria}
            pressed={style.bold}
            onClick={() => apply([set('fontWeight', style.bold ? '400' : '700')])}
          >
            <Bold className="size-[18px]" />
          </BarButton>
          <BarButton
            label={t.inspector.italicAria}
            pressed={style.italic}
            onClick={() => apply([set('fontStyle', style.italic ? 'normal' : 'italic')])}
          >
            <Italic className="size-[18px]" />
          </BarButton>
          <AlignButton
            align={align}
            onChange={(next) => apply([set('textAlign', next === 'left' ? null : next)])}
          />
          <ColorSwatch
            label={t.inspector.textColor}
            value={style.color}
            onChange={(hex) => apply([set('color', hex)])}
          />
        </>
      )}
      {image && (
        <>
          <BarButton label={t.inspector.replace} wide onClick={() => openReplace(image)}>
            <ImageIcon className="size-4" />
            <span>{t.inspector.replace}</span>
          </BarButton>
          <BarButton label={t.inspector.crop} wide onClick={() => openCrop(image)}>
            <Crop className="size-4" />
            <span>{t.inspector.crop}</span>
          </BarButton>
        </>
      )}
      {single && !text && !image && (
        <ColorSwatch
          label={t.inspector.fillSection}
          value={fill ?? '#d9d9d9'}
          empty={!fill}
          onChange={(hex) => apply([set('backgroundColor', hex)])}
        />
      )}
      <div className="ml-auto pl-1" />
      <BarButton label={t.mobile.tabFormat} wide onClick={onOpenFormat}>
        <span>{t.mobile.tabFormat}</span>
        <ChevronRight className="-mr-1 size-4 text-muted-foreground" />
      </BarButton>
    </div>
  );
}

// Rides on top of the software keyboard while a text box is being typed in.
export function KeyboardBar() {
  const { inlineEdit, inlineSelection, applyInlineStyle, stopInlineEdit, opsVersion } =
    useInspector();
  const t = useLocale();
  const bottom = useKeyboardInset();
  void opsVersion;
  if (!inlineEdit?.anchor.isConnected) return null;

  const anchor = inlineEdit.anchor;
  const style = readTextStyle(styleContext(anchor, inlineSelection));
  const align = readAlign(anchor);
  const set = (key: string, value: string | null) =>
    applyInlineStyle([{ kind: 'set-style', key, value }]);

  return (
    <div
      role="toolbar"
      aria-label={t.mobile.keyboardBar}
      data-inspector-ui
      data-mobile-keyboard-bar
      className="fixed inset-x-0 z-50 flex items-center gap-0.5 border-t border-hairline bg-sidebar/95 px-1.5 backdrop-blur-md"
      style={{
        bottom,
        minHeight: 48,
        paddingLeft: 'max(6px, env(safe-area-inset-left))',
        paddingRight: 'max(6px, env(safe-area-inset-right))',
        paddingBottom: bottom > 0 ? 0 : 'env(safe-area-inset-bottom)',
      }}
      onPointerDown={(event) => {
        // Keeps focus, and with it the keyboard and the text selection, in the text box.
        event.preventDefault();
      }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <SizeStepper value={style.size} onChange={(px) => set('fontSize', `${px}px`)} compact />
        <Divider />
        <BarButton
          label={t.inspector.boldAria}
          pressed={style.bold}
          compact
          onClick={() => set('fontWeight', style.bold ? '400' : '700')}
        >
          <Bold className="size-[18px]" />
        </BarButton>
        <BarButton
          label={t.inspector.italicAria}
          pressed={style.italic}
          compact
          onClick={() => set('fontStyle', style.italic ? 'normal' : 'italic')}
        >
          <Italic className="size-[18px]" />
        </BarButton>
        <AlignButton
          align={align}
          compact
          onChange={(next) => set('textAlign', next === 'left' ? null : next)}
        />
        <ColorSwatch
          label={t.inspector.textColor}
          value={style.color}
          compact
          onChange={(hex) => set('color', hex)}
        />
      </div>
      <button
        type="button"
        onClick={stopInlineEdit}
        className="ml-1 h-9 shrink-0 rounded-full bg-foreground px-4 text-[14px] font-semibold text-background transition-[scale,opacity] duration-100 active:scale-95 active:opacity-90"
      >
        {t.mobile.done}
      </button>
    </div>
  );
}

// Distance from the layout viewport's bottom to the top of the keyboard. iOS
// keeps the layout viewport full height under the keyboard and only shrinks
// the visual one.
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}

function SizeStepper({
  value,
  onChange,
  compact = false,
}: {
  value: number;
  onChange: (px: number) => void;
  compact?: boolean;
}) {
  const t = useLocale();
  return (
    <div className="flex shrink-0 items-center">
      <BarButton
        label={t.inspector.decreaseFontSize}
        compact={compact}
        onClick={() => onChange(stepFontSize(value, -1))}
      >
        <Minus className="size-4" />
      </BarButton>
      <output
        aria-label={t.inspector.sizeLabel}
        className="min-w-9 text-center font-mono text-[13px] font-medium tabular-nums"
      >
        {value}
      </output>
      <BarButton
        label={t.inspector.increaseFontSize}
        compact={compact}
        onClick={() => onChange(stepFontSize(value, 1))}
      >
        <Plus className="size-4" />
      </BarButton>
    </div>
  );
}

function AlignButton({
  align,
  onChange,
  compact = false,
}: {
  align: Align;
  onChange: (align: Align) => void;
  compact?: boolean;
}) {
  const t = useLocale();
  const Icon = ALIGN_ICONS[align];
  return (
    <BarButton
      label={t.mobile.alignCycle}
      compact={compact}
      onClick={() => onChange(nextAlign(align))}
    >
      <Icon className="size-[18px]" />
    </BarButton>
  );
}

function ColorSwatch({
  label,
  value,
  onChange,
  empty = false,
  compact = false,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  empty?: boolean;
  compact?: boolean;
}) {
  return (
    <label
      aria-label={label}
      className={cn(
        'relative flex shrink-0 items-center justify-center rounded-[10px] transition-[background-color,scale] duration-100 active:scale-95 active:bg-muted',
        compact ? 'size-10' : 'size-11',
      )}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span
        className={cn(
          'size-6 rounded-full shadow-[inset_0_0_0_1px_oklch(0_0_0/0.15)]',
          empty &&
            'bg-[linear-gradient(135deg,transparent_45%,var(--destructive)_45%,var(--destructive)_55%,transparent_55%)]',
        )}
        style={empty ? undefined : { backgroundColor: value }}
      />
      <input
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}

function BarButton({
  label,
  pressed,
  wide = false,
  compact = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  wide?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={wide ? undefined : label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-medium text-foreground/90 transition-[background-color,scale] duration-100 active:scale-95 active:bg-muted disabled:opacity-40',
        compact ? 'h-10 min-w-10' : 'h-11 min-w-11',
        wide && 'px-3',
        pressed && 'bg-foreground/[0.08] text-foreground',
      )}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-hairline" />;
}
