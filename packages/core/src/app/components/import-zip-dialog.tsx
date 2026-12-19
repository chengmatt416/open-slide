import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  FolderArchive,
  Loader2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { isReloadingForChunkError, tryReloadForChunkError } from '@/lib/chunk-reload';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import {
  type ParsedZipDeck,
  parsePresentationZip,
  slugifySlideId,
  uploadImportedDeck,
} from '@/lib/zip-import';

type DeckItemState = {
  id: string;
  deck: ParsedZipDeck;
  selected: boolean;
  slug: string;
  status: 'idle' | 'uploading' | 'done' | 'error';
  progressText?: string;
  finalSlideId?: string;
  replaced?: boolean;
  uploadError?: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingSlideIds: string[];
  initialFile?: File | null;
  onImported: () => Promise<void> | void;
};

export function ImportZipDialog({
  open,
  onOpenChange,
  existingSlideIds,
  initialFile,
  onImported,
}: Props) {
  const t = useLocale();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [phase, setPhase] = useState<'select' | 'parsing' | 'review' | 'importing' | 'done'>(
    'select',
  );
  const [fileName, setFileName] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [items, setItems] = useState<DeckItemState[]>([]);
  const [draggingOver, setDraggingOver] = useState(false);

  const existingSet = useMemo(() => new Set(existingSlideIds), [existingSlideIds]);

  const reset = useCallback(() => {
    setPhase('select');
    setFileName('');
    setParseError(null);
    setItems([]);
    setDraggingOver(false);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const processFile = useCallback(async (file: File) => {
    setFileName(file.name);
    setParseError(null);
    setItems([]);
    setPhase('parsing');
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const decks = /\.pdf$/i.test(file.name)
        ? [await (await import('@/lib/import-pdf')).importPdf(bytes, file.name)]
        : /\.pptx$/i.test(file.name)
          ? [await (await import('@/lib/import-pptx')).importPptx(bytes, file.name)]
          : (await parsePresentationZip(bytes, file.name)).decks;
      const nextItems: DeckItemState[] = decks.map((deck, idx) => ({
        id: `${deck.suggestedId}-${idx}`,
        deck,
        selected: !deck.error,
        slug: deck.suggestedId,
        status: 'idle',
      }));
      setItems(nextItems);
      setPhase('review');
    } catch (err) {
      if (tryReloadForChunkError(err) || isReloadingForChunkError()) return;
      setParseError((err as Error).message || String(err));
      setPhase('select');
    }
  }, []);

  useEffect(() => {
    if (!open) {
      reset();
      return;
    }
    if (initialFile) {
      void processFile(initialFile);
    }
  }, [open, initialFile, reset, processFile]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && phase === 'importing') return;
    onOpenChange(nextOpen);
    if (!nextOpen && import.meta.hot && items.some((item) => item.status === 'done'))
      window.location.reload();
  };

  const handleFileChange = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    void processFile(file);
  };

  const selectedCount = items.filter((item) => item.selected && !item.deck.error).length;

  const handleImport = async () => {
    if (selectedCount === 0 || phase === 'importing') return;
    setPhase('importing');
    let importedCount = 0;

    for (let i = 0; i < items.length; i++) {
      const current = items[i];
      if (!current.selected || current.deck.error) continue;

      const targetSlug = slugifySlideId(current.slug || current.deck.suggestedId);
      setItems((prev) =>
        prev.map((it, idx) =>
          idx === i ? { ...it, status: 'uploading', progressText: t.importZip.uploadingDeck } : it,
        ),
      );

      try {
        const result = await uploadImportedDeck(current.deck, {
          slideId: targetSlug,
          onAssetProgress: (uploaded, total) => {
            setItems((prev) =>
              prev.map((it, idx) =>
                idx === i
                  ? {
                      ...it,
                      progressText: format(t.importZip.uploadingAssets, {
                        current: uploaded,
                        total,
                      }),
                    }
                  : it,
              ),
            );
          },
        });
        importedCount++;
        setItems((prev) =>
          prev.map((it, idx) =>
            idx === i
              ? {
                  ...it,
                  status: 'done',
                  progressText: undefined,
                  finalSlideId: result.slideId,
                  replaced: result.replaced,
                }
              : it,
          ),
        );
      } catch (err) {
        setItems((prev) =>
          prev.map((it, idx) =>
            idx === i
              ? {
                  ...it,
                  status: 'error',
                  progressText: undefined,
                  uploadError: (err as Error).message || String(err),
                }
              : it,
          ),
        );
      }
    }

    if (importedCount > 0) {
      await onImported();
      toast.success(format(t.importZip.toastSuccess, { count: importedCount }));
    } else {
      toast.error(t.importZip.toastFailed);
    }
    setPhase('done');
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col overflow-hidden sm:max-w-[540px]">
        <DialogHeader>
          <span className="eyebrow">{t.importZip.eyebrow}</span>
          <DialogTitle>{t.importZip.title}</DialogTitle>
          <DialogDescription>{t.importZip.description}</DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          accept=".pptx,.pdf,.zip,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/zip,application/x-zip-compressed"
          className="hidden"
          onChange={(e) => handleFileChange(e.target.files)}
        />

        {phase === 'select' && (
          <div className="space-y-3">
            {/* biome-ignore lint/a11y/noStaticElementInteractions: file drop target wraps a clickable button */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingOver(true);
              }}
              onDragLeave={() => setDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingOver(false);
                handleFileChange(e.dataTransfer.files);
              }}
              className={cn(
                'flex flex-col items-center justify-center rounded-[8px] border border-dashed px-6 py-10 text-center transition-colors',
                draggingOver
                  ? 'border-foreground bg-muted/60'
                  : 'border-border bg-background hover:border-foreground/40',
              )}
            >
              <div className="flex size-10 items-center justify-center rounded-[8px] border border-border bg-card text-muted-foreground shadow-edge">
                <FolderArchive className="size-4" aria-hidden />
              </div>
              <p className="mt-3 font-heading text-[13.5px] font-semibold tracking-tight text-foreground">
                {t.importZip.dropzoneTitle}
              </p>
              <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-muted-foreground">
                {t.importZip.dropzoneHint}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => inputRef.current?.click()}
                className="mt-4 gap-1.5"
              >
                <Upload className="size-3.5" />
                <span>{t.importZip.chooseFile}</span>
              </Button>
            </div>

            {parseError && (
              <div className="flex items-start gap-2 rounded-[6px] border border-destructive/30 bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                <span className="break-words">{parseError}</span>
              </div>
            )}
          </div>
        )}

        {phase === 'parsing' && (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-muted-foreground">
            <div className="relative h-px w-48 overflow-hidden bg-hairline">
              <span
                aria-hidden
                className="line-loader-bar absolute inset-y-[-0.5px] left-0 w-1/4 bg-foreground"
              />
            </div>
            <p className="text-[12.5px]">{t.importZip.parsing}</p>
            {fileName && <span className="font-mono text-[11px] opacity-70">{fileName}</span>}
          </div>
        )}

        {(phase === 'review' || phase === 'importing' || phase === 'done') && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
            {items.length === 0 ? (
              <div className="rounded-[8px] border border-dashed border-border px-6 py-10 text-center">
                <p className="font-heading text-[13.5px] font-semibold text-foreground">
                  {t.importZip.noDecksFound}
                </p>
                <p className="mt-1 text-[12px] text-muted-foreground">{t.importZip.noDecksHint}</p>
              </div>
            ) : (
              <ul className="space-y-2">
                {items.map((item, idx) => {
                  const hasError = Boolean(item.deck.error);
                  const normalizedSlug = slugifySlideId(item.slug || item.deck.suggestedId);
                  const willUpdate = !hasError && existingSet.has(normalizedSlug);

                  return (
                    <li
                      key={item.id}
                      className={cn(
                        'rounded-[8px] border px-3.5 py-3 transition-colors',
                        hasError || item.status === 'error'
                          ? 'border-destructive/35 bg-destructive/[0.04]'
                          : 'border-border bg-background',
                      )}
                    >
                      <div className="flex items-start gap-3">
                        {phase === 'review' && (
                          <input
                            type="checkbox"
                            disabled={hasError}
                            checked={item.selected}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, selected: checked } : it,
                                ),
                              );
                            }}
                            className="mt-1 size-3.5 shrink-0 rounded border-border accent-foreground"
                          />
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-heading text-[13px] font-semibold text-foreground">
                              {item.deck.title}
                            </span>
                            {!hasError && (
                              <span className="rounded-[4px] bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                                {format(t.importZip.pagesCount, { count: item.deck.pageCount })}
                              </span>
                            )}
                            {item.deck.assets.length > 0 && (
                              <span className="rounded-[4px] bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                                {format(t.importZip.assetsCount, {
                                  count: item.deck.assets.length,
                                })}
                              </span>
                            )}
                            {phase === 'review' && willUpdate && item.selected && (
                              <span className="rounded-[4px] bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-400">
                                {t.importZip.willUpdate}
                              </span>
                            )}
                          </div>

                          {phase === 'review' && !hasError && (
                            <div className="mt-2 flex items-center gap-2">
                              <span className="text-[11px] text-muted-foreground">
                                {t.importZip.slugLabel}
                              </span>
                              <input
                                type="text"
                                value={item.slug}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setItems((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, slug: val } : it)),
                                  );
                                }}
                                className="h-7 min-w-0 flex-1 rounded-[5px] border border-border bg-card px-2 font-mono text-[11.5px] text-foreground outline-none focus-visible:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30"
                              />
                            </div>
                          )}

                          {hasError && (
                            <p className="mt-1.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-destructive">
                              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                              <span className="break-words">{item.deck.error}</span>
                            </p>
                          )}

                          {item.status === 'uploading' && (
                            <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                              <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
                              <span>{item.progressText}</span>
                            </p>
                          )}

                          {item.status === 'error' && item.uploadError && (
                            <p className="mt-1.5 flex items-start gap-1.5 text-[11.5px] text-destructive">
                              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                              <span className="break-words">{item.uploadError}</span>
                            </p>
                          )}

                          {item.status === 'done' && item.finalSlideId && (
                            <div className="mt-2 flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="size-3.5" />
                                <span>
                                  {item.replaced
                                    ? t.importZip.updatedBadge
                                    : t.importZip.importedBadge}
                                </span>
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  /s/{item.finalSlideId}
                                </span>
                              </span>
                              <Link
                                reloadDocument={Boolean(import.meta.hot)}
                                to={`/s/${encodeURIComponent(item.finalSlideId)}`}
                                onClick={() => onOpenChange(false)}
                                className={cn(
                                  buttonVariants({ variant: 'outline', size: 'sm' }),
                                  'h-7 gap-1 px-2.5 text-[11.5px]',
                                )}
                              >
                                <span>{t.importZip.openDeck}</span>
                                <ArrowUpRight className="size-3" />
                              </Link>
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-hairline pt-3">
          {phase === 'review' && (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={reset}>
                {t.importZip.chooseAnother}
              </Button>
              <Button type="button" size="sm" disabled={selectedCount === 0} onClick={handleImport}>
                {format(t.importZip.importAction, { count: selectedCount })}
              </Button>
            </>
          )}
          {phase === 'importing' && (
            <Button type="button" size="sm" disabled className="gap-1.5">
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
              <span>{t.importZip.importing}</span>
            </Button>
          )}
          {phase === 'done' && (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={reset}>
                {t.importZip.chooseAnother}
              </Button>
              <Button type="button" size="sm" onClick={() => handleOpenChange(false)}>
                {t.common.done}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
