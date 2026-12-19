import { Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { type ComposeStatus, draftOutline } from '@/lib/compose/client';
import type { ComposeSettings } from '@/lib/compose/compose';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

export function WriteForMe({
  status,
  settings,
  details,
  compact,
  onDrafted,
  onCancel,
}: {
  status: ComposeStatus;
  settings: ComposeSettings;
  details: { title: string; subtitle?: string; author?: string };
  compact: boolean;
  onDrafted: (markdown: string) => void;
  onCancel: () => void;
}) {
  const t = useLocale();
  const tc = t.compose;
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(status.remaining);

  const send = async () => {
    if (!brief.trim() || busy) return;
    setBusy(true);
    try {
      const result = await draftOutline({ brief, ...details, compose: settings });
      setRemaining(result.remaining);
      onDrafted(result.markdown);
    } catch (err) {
      toast.error(tc.draftFailed, { description: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-2.5 rounded-[10px] bg-brand-soft/60 p-3 shadow-[0_0_0_1px_var(--color-hairline)]"
      data-write-for-me
    >
      <label className="flex items-center gap-1.5 text-[13px] font-medium" htmlFor="compose-brief">
        <Sparkles className="size-3.5 text-brand" />
        {tc.briefLabel}
      </label>
      <textarea
        id="compose-brief"
        value={brief}
        disabled={busy}
        onChange={(e) => setBrief(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void send();
          }
        }}
        placeholder={tc.briefPlaceholder}
        rows={compact ? 4 : 3}
        className={cn(
          'w-full resize-y rounded-[7px] bg-background px-3 py-2 leading-relaxed outline-none shadow-[0_0_0_1px_var(--color-hairline)] placeholder:text-muted-foreground focus:shadow-[0_0_0_1.5px_var(--color-brand)]',
          compact ? 'text-[16px]' : 'text-[13.5px]',
        )}
      />
      <div className={cn('flex gap-2', compact ? 'flex-col' : 'items-center justify-between')}>
        <p className="text-[11.5px] leading-snug text-muted-foreground">
          {tc.draftPrivacy} {format(tc.draftsLeft, { count: remaining })}
        </p>
        <div className="flex shrink-0 items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            {t.common.cancel}
          </Button>
          <Button
            variant="brand"
            size="sm"
            onClick={() => void send()}
            disabled={!brief.trim() || busy || remaining <= 0}
            data-write-send
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {busy ? tc.drafting : tc.briefSend}
          </Button>
        </div>
      </div>
    </div>
  );
}
