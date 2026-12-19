import { QRCodeSVG } from 'qrcode.react';
import type { LiveMode } from '@/lib/live-room';
import { type LocaleId, localeOf } from '@/lib/locale-store';
import { type AudienceQr, DEFAULT_AUDIENCE } from '@/lib/speakers';
import { useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

const PLACE: Record<AudienceQr['place'], string> = {
  'top-left': 'top-[4%] left-[3%]',
  'top-right': 'top-[4%] right-[3%]',
  'bottom-left': 'bottom-[7%] left-[3%]',
  'bottom-right': 'bottom-[7%] right-[3%]',
  center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2',
};

// Fractions of the stage's shorter side, so a preview and the projector agree.
const SIZE: Record<AudienceQr['size'], number> = { sm: 0.2, md: 0.27, lg: 0.36 };

function captionOf(id: LocaleId, mode: LiveMode | undefined) {
  const t = localeOf(id).live;
  return mode === 'qa'
    ? t.scanAsk
    : mode === 'slides'
      ? t.scanFollow
      : mode === 'both'
        ? t.scanBoth
        : t.scan;
}

/**
 * The join code as the audience sees it on the projected screen. It sizes
 * against the nearest container, so the editor's preview is the same picture.
 */
export function AudienceQrCard({
  url,
  style = DEFAULT_AUDIENCE,
  mode,
  accent,
  className,
}: {
  url: string;
  style?: AudienceQr;
  mode?: LiveMode;
  accent?: string;
  className?: string;
}) {
  const t = useLocale();
  const captions = style.text
    ? [style.text]
    : (style.captions.length ? style.captions : [t.id]).map((id) => captionOf(id, mode));
  const side = SIZE[style.size] * (style.place === 'center' ? 1.4 : 1);
  const tone =
    style.theme === 'dark'
      ? 'bg-[#111113] text-white'
      : style.theme === 'accent'
        ? 'text-white'
        : 'bg-white text-[#111113]';
  return (
    <div
      className={cn(
        'pointer-events-none absolute z-20 flex flex-col items-center rounded-[1.2cqmin] p-[1.1cqmin] shadow-[0_1.2cqmin_4cqmin_rgb(0_0_0/0.28)]',
        tone,
        PLACE[style.place],
        className,
      )}
      style={style.theme === 'accent' ? { background: accent || '#e5484d' } : undefined}
      data-audience-qr
    >
      <div className="rounded-[0.7cqmin] bg-white p-[0.6cqmin]">
        <QRCodeSVG
          value={url}
          size={256}
          marginSize={1}
          title={t.live.audience}
          style={{ width: `${side * 100}cqmin`, height: `${side * 100}cqmin` }}
        />
      </div>
      <div
        className="flex flex-col items-center gap-[0.25cqmin] px-[0.6cqmin] pt-[0.9cqmin] pb-[0.3cqmin] text-center leading-tight"
        style={{ maxWidth: `${(side + 0.08) * 100}cqmin` }}
      >
        {captions.map((caption, i) => (
          <span
            key={caption}
            className={cn('font-semibold', i > 0 && 'font-medium opacity-75')}
            style={{ fontSize: `${(i === 0 ? 2.4 : 1.8) * (side / 0.27)}cqmin` }}
          >
            {caption}
          </span>
        ))}
      </div>
    </div>
  );
}
