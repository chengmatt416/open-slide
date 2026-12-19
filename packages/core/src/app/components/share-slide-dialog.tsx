import { Check, Copy, ExternalLink, Globe, Loader2, Lock, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  buildShareUrl,
  disableShare,
  EMPTY_SHARE_STATUS,
  enableShare,
  getShareStatus,
  type ShareStatus,
} from '@/lib/share';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slideId: string;
  slideTitle?: string;
  currentPage?: number;
  initialStatus?: ShareStatus;
  onStatusChange?: (status: ShareStatus) => void;
};

export function ShareSlideDialog({
  open,
  onOpenChange,
  slideId,
  slideTitle,
  currentPage,
  initialStatus,
  onStatusChange,
}: Props) {
  const t = useLocale();
  const [status, setStatus] = useState<ShareStatus>(initialStatus ?? EMPTY_SHARE_STATUS);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<'toggle' | 'reset' | null>(null);
  const [startAtCurrent, setStartAtCurrent] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (initialStatus) setStatus(initialStatus);
  }, [initialStatus]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open || !slideId) return;
    let cancelled = false;
    setLoading(true);
    setStartAtCurrent(false);
    setCopied(false);
    getShareStatus(slideId)
      .then((next) => {
        if (!cancelled) {
          setStatus(next);
          onStatusChange?.(next);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, slideId, onStatusChange]);

  const applyStatus = (next: ShareStatus) => {
    setStatus(next);
    onStatusChange?.(next);
  };

  const handleToggle = async () => {
    if (busy) return;
    setBusy('toggle');
    try {
      if (status.enabled) {
        const next = await disableShare(slideId);
        applyStatus(next);
        toast.success(t.share.toastDisabled);
      } else {
        const next = await enableShare(slideId);
        applyStatus(next);
        toast.success(t.share.toastEnabled);
      }
    } catch (err) {
      toast.error(`${t.share.toastFailed}: ${(err as Error).message || String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleReset = async () => {
    if (busy) return;
    setBusy('reset');
    try {
      const next = await enableShare(slideId, { regenerate: true });
      applyStatus(next);
      toast.success(t.share.toastReset);
    } catch (err) {
      toast.error(`${t.share.toastFailed}: ${(err as Error).message || String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const shareUrl = status.url
    ? buildShareUrl(status.url, startAtCurrent ? currentPage : undefined)
    : null;

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success(t.share.toastCopied);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t.slide.toastCopyLinkFailed);
    }
  };

  const showStartAtPage = Boolean(currentPage && currentPage > 1);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <span className="eyebrow">{t.share.eyebrow}</span>
          <DialogTitle className="truncate">{slideTitle || t.share.title}</DialogTitle>
          <DialogDescription>{t.share.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-[8px] border border-border bg-background px-3.5 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-[6px] border',
                  status.enabled
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-border bg-muted/60 text-muted-foreground',
                )}
              >
                {status.enabled ? (
                  <Globe className="size-4" aria-hidden />
                ) : (
                  <Lock className="size-4" aria-hidden />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-medium leading-tight text-foreground">
                  {t.share.publicLinkLabel}
                </p>
                <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">
                  {status.enabled ? t.share.statusActive : t.share.statusPrivate}
                </p>
              </div>
            </div>

            <Button
              size="sm"
              variant={status.enabled ? 'outline' : 'default'}
              disabled={loading || busy !== null}
              onClick={handleToggle}
              className="shrink-0"
            >
              {busy === 'toggle' || loading ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
              ) : null}
              <span>{status.enabled ? t.share.disable : t.share.enable}</span>
            </Button>
          </div>

          {status.enabled && shareUrl && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label={t.share.publicLinkLabel}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-9 min-w-0 flex-1 rounded-[6px] border border-border bg-background px-3 font-mono text-[12px] text-foreground outline-none focus-visible:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30"
                />
                <Button size="sm" onClick={handleCopy} className="h-9 shrink-0 gap-1.5 px-3">
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  <span>{copied ? t.share.copied : t.share.copyLink}</span>
                </Button>
              </div>

              {showStartAtPage && currentPage && (
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted-foreground select-none hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={startAtCurrent}
                    onChange={(e) => setStartAtCurrent(e.target.checked)}
                    className="size-3.5 rounded border-border accent-foreground"
                  />
                  <span>{format(t.share.startAtPage, { n: currentPage })}</span>
                </label>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: 'ghost', size: 'sm' }),
                    'h-7 gap-1.5 px-2 text-[12px] text-muted-foreground hover:text-foreground',
                  )}
                >
                  <ExternalLink className="size-3.5" />
                  <span>{t.share.openPreview}</span>
                </a>

                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  onClick={handleReset}
                  className="h-7 gap-1.5 px-2 text-[12px] text-muted-foreground hover:text-foreground"
                >
                  <RefreshCw
                    className={cn(
                      'size-3.5',
                      busy === 'reset' && 'animate-spin motion-reduce:animate-none',
                    )}
                  />
                  <span>{t.share.resetLink}</span>
                </Button>
              </div>
            </div>
          )}

          <p className="border-t border-hairline pt-3 text-[11.5px] leading-relaxed text-muted-foreground">
            {t.share.visitorHint}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
