import { Check } from 'lucide-react';
import { useEffect } from 'react';
import { FIELD_FILL, SEGMENT_ITEM, SEGMENT_TRACK } from '@/components/panel/panel-fields';
import { AudienceQrCard } from '@/components/present/audience-qr';
import { useDesign } from '@/components/style-panel/use-design';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { LOCALE_OPTIONS } from '@/lib/locale-store';
import {
  AUDIENCE_LANGUAGES,
  type AudienceLanguage,
  type AudienceQr,
  DEFAULT_AUDIENCE,
  QR_PLACES,
  QR_SIZES,
  QR_THEMES,
  type QrPlace,
} from '@/lib/speakers';
import { useLocale } from '@/lib/use-locale';
import { useSpeakers } from '@/lib/use-speakers';
import { cn } from '@/lib/utils';

const SAMPLE_URL = 'https://open-slide.dev/live/sample';
const FOLLOW = 'follow';

const PICKER_SPOT: Record<QrPlace, string> = {
  'top-left': 'top-1.5 left-1.5',
  'top-right': 'top-1.5 right-1.5',
  center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2',
  'bottom-left': 'bottom-1.5 left-1.5',
  'bottom-right': 'bottom-1.5 right-1.5',
};

const SWATCH: Record<AudienceQr['theme'], string> = {
  light: 'bg-white ring-foreground/15',
  dark: 'bg-[#111113] ring-foreground/20',
  accent: 'ring-foreground/10',
};

function labelOf(id: AudienceLanguage) {
  return LOCALE_OPTIONS.find((o) => o.id === id)?.label ?? id;
}

export function AudienceQrDialog({
  slideId,
  open,
  onOpenChange,
}: {
  slideId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useLocale();
  const tq = t.audienceQr;
  const { deck, update, flush } = useSpeakers(slideId);
  const accent = useDesign(slideId).design?.palette.accent;
  const qr = deck.audience ?? DEFAULT_AUDIENCE;
  const set = (patch: Partial<AudienceQr>) =>
    update((d) => ({ ...d, audience: { ...(d.audience ?? DEFAULT_AUDIENCE), ...patch } }));

  useEffect(() => {
    if (!open) void flush();
  }, [open, flush]);

  const toggleCaption = (id: AudienceLanguage) =>
    set({
      captions: qr.captions.includes(id)
        ? qr.captions.filter((c) => c !== id)
        : [...qr.captions, id],
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-[760px]" data-audience-qr-dialog>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle>{tq.title}</DialogTitle>
          <DialogDescription>{tq.description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 px-6 pb-6 sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-3">
            <Stage qr={qr} accent={accent} />
            <PlacePicker
              value={qr.place}
              label={tq.place}
              names={tq.places}
              onChange={(place) => set({ place })}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <Row label={tq.size}>
              <ToggleGroup
                size="sm"
                spacing={0.5}
                className={SEGMENT_TRACK}
                value={[qr.size]}
                onValueChange={(value) => {
                  const next = value[0] as AudienceQr['size'] | undefined;
                  if (next) set({ size: next });
                }}
                aria-label={tq.size}
              >
                {QR_SIZES.map((s) => (
                  <ToggleGroupItem key={s} value={s} className={SEGMENT_ITEM}>
                    {tq.sizes[s]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Row>

            <Row label={tq.theme}>
              <fieldset className="flex gap-2">
                <legend className="sr-only">{tq.theme}</legend>
                {QR_THEMES.map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    aria-pressed={qr.theme === theme}
                    onClick={() => set({ theme })}
                    className={cn(
                      'flex h-8 flex-1 items-center gap-2 rounded-md px-2 text-xs ring-1 ring-foreground/10 transition-colors',
                      qr.theme === theme
                        ? 'bg-foreground/[0.06] text-foreground ring-foreground/40'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span
                      className={cn('size-3.5 shrink-0 rounded-full ring-1', SWATCH[theme])}
                      style={theme === 'accent' ? { background: accent || '#e5484d' } : undefined}
                    />
                    {tq.themes[theme]}
                  </button>
                ))}
              </fieldset>
            </Row>

            <Row label={tq.captions} hint={tq.captionsHint}>
              <div className="flex flex-wrap gap-1.5">
                {AUDIENCE_LANGUAGES.map((id) => {
                  const order = qr.captions.indexOf(id);
                  const on = order >= 0;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={on}
                      disabled={!!qr.text}
                      onClick={() => toggleCaption(id)}
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded-full pr-3 pl-2 text-xs ring-1 transition-colors disabled:opacity-40',
                        on
                          ? 'bg-foreground text-background ring-foreground'
                          : 'text-muted-foreground ring-foreground/15 hover:text-foreground',
                      )}
                    >
                      <span
                        className={cn(
                          'grid size-4 place-items-center rounded-full font-mono text-[10px] tabular-nums',
                          on ? 'bg-background/20' : 'bg-foreground/[0.06]',
                        )}
                      >
                        {on ? order + 1 : ''}
                      </span>
                      {labelOf(id)}
                    </button>
                  );
                })}
              </div>
              <Input
                value={qr.text ?? ''}
                maxLength={120}
                placeholder={tq.customPlaceholder}
                aria-label={tq.custom}
                onChange={(e) => set({ text: e.target.value || undefined })}
                className={cn('mt-2 h-8 text-xs', FIELD_FILL)}
              />
            </Row>

            <Row label={tq.pageLanguage}>
              <Select
                items={{
                  [FOLLOW]: tq.followPhone,
                  ...Object.fromEntries(AUDIENCE_LANGUAGES.map((id) => [id, labelOf(id)])),
                }}
                value={qr.lang ?? FOLLOW}
                onValueChange={(next) =>
                  set({ lang: next && next !== FOLLOW ? (next as AudienceLanguage) : undefined })
                }
              >
                <SelectTrigger
                  size="sm"
                  className={cn('w-full min-w-0 text-xs', FIELD_FILL)}
                  aria-label={tq.pageLanguage}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FOLLOW} className="text-xs">
                    {tq.followPhone}
                  </SelectItem>
                  <SelectSeparator />
                  {AUDIENCE_LANGUAGES.map((id) => (
                    <SelectItem key={id} value={id} className="text-xs">
                      {labelOf(id)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
          </div>
        </div>
        <DialogFooter className="mx-0 mb-0 flex-row items-center justify-between rounded-b-xl border-t bg-muted/40 px-6 py-3 sm:justify-between">
          <Button
            variant="ghost"
            size="sm"
            disabled={!deck.audience}
            onClick={() => update((d) => ({ ...d, audience: undefined }))}
          >
            {tq.reset}
          </Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            <Check />
            {tq.done}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span className="text-xs font-medium text-foreground">{label}</span>
        {hint && <span className="text-[11px] leading-snug text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

// A stand-in slide behind the code, so position and size read at true scale.
function Stage({ qr, accent }: { qr: AudienceQr; accent?: string }) {
  return (
    <div
      className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#f4f3ef] ring-1 ring-foreground/10 [container-type:size]"
      aria-hidden="true"
    >
      <div className="absolute top-[12%] left-[7%] flex w-[52%] flex-col gap-[3.2cqmin]">
        <span className="h-[2cqmin] w-[22%] rounded-full bg-[#1d1d1f]/25" />
        <span className="h-[6cqmin] w-full rounded-[1cqmin] bg-[#1d1d1f]/80" />
        <span className="h-[6cqmin] w-[70%] rounded-[1cqmin] bg-[#1d1d1f]/80" />
        <span className="mt-[2cqmin] h-[2.2cqmin] w-[88%] rounded-full bg-[#1d1d1f]/15" />
        <span className="h-[2.2cqmin] w-[74%] rounded-full bg-[#1d1d1f]/15" />
      </div>
      <span
        className="absolute bottom-[10%] left-[7%] h-[1.6cqmin] w-[12%] rounded-full"
        style={{ background: accent || '#e5484d' }}
      />
      {qr.place === 'center' && <div className="absolute inset-0 bg-black/45" />}
      <AudienceQrCard url={SAMPLE_URL} style={qr} mode="both" accent={accent} />
    </div>
  );
}

function PlacePicker({
  value,
  label,
  names,
  onChange,
}: {
  value: QrPlace;
  label: string;
  names: Record<QrPlace, string>;
  onChange: (place: QrPlace) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <fieldset className="relative aspect-video w-24 shrink-0 rounded-md bg-foreground/[0.04] ring-1 ring-foreground/10">
        <legend className="sr-only">{label}</legend>
        {QR_PLACES.map((place) => (
          <button
            key={place}
            type="button"
            aria-pressed={value === place}
            aria-label={names[place]}
            title={names[place]}
            onClick={() => onChange(place)}
            className={cn(
              'absolute grid size-4 place-items-center rounded-[3px] transition-colors',
              PICKER_SPOT[place],
              value === place ? 'bg-foreground' : 'bg-foreground/15 hover:bg-foreground/35',
            )}
          />
        ))}
      </fieldset>
      <div className="flex min-w-0 flex-col">
        <span className="text-xs font-medium">{label}</span>
        <span className="truncate text-xs text-muted-foreground">{names[value]}</span>
      </div>
    </div>
  );
}
