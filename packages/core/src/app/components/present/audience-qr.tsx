import { QRCodeSVG } from 'qrcode.react';
import { useLocale } from '@/lib/use-locale';

export function PresentAudienceQr({ url }: { url: string }) {
  const t = useLocale().live;
  return (
    <div className="pointer-events-none absolute top-6 right-6 z-20 rounded-xl bg-white p-2 text-center text-sm font-semibold text-black shadow-xl motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-300">
      <QRCodeSVG
        size={200}
        className="size-[min(24vw,32vh)]"
        value={url}
        marginSize={3}
        title={t.audience}
      />
      <p className="pb-1">{t.scan}</p>
    </div>
  );
}
