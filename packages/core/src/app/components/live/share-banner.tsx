import { ScreenShare } from 'lucide-react';
import { useLocale } from '@/lib/use-locale';

export function ShareBanner({ onShare }: { onShare: () => void }) {
  const t = useLocale().live;
  return (
    <div
      role="status"
      className="absolute top-4 left-1/2 z-30 flex -translate-x-1/2 cursor-default items-center gap-3 rounded-full bg-neutral-900/95 py-1.5 pr-1.5 pl-4 text-sm text-white shadow-xl ring-1 ring-white/15"
    >
      <span>{t.shareTitle}</span>
      <button
        type="button"
        onClick={onShare}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3 py-1.5 font-medium text-black hover:bg-white/90"
      >
        <ScreenShare className="size-4" />
        {t.shareButton}
      </button>
    </div>
  );
}
