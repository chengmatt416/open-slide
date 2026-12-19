import {
  ChevronDown,
  ChevronUp,
  Copy,
  Eraser,
  Minus,
  NotebookPen,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { PANEL_TRANSITION_MS, usePanelMount } from '@/components/panel/panel-shell';
import { Button } from '@/components/ui/button';
import {
  MAX_SPEAKERS,
  NOTE_LIMIT,
  newSpeakerId,
  type PageSpeaker,
  removeSpeaker,
  setPageSpeakers,
  speakersOnPage,
} from '@/lib/speakers';
import { format, useLocale } from '@/lib/use-locale';
import { useSpeakers } from '@/lib/use-speakers';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'open-slide:speakers-drawer-open';
const DRAWER_CONTENT_H = 232;

type Props = { slideId: string; index: number; total: number };

export function SpeakersDrawer({ slideId, index, total }: Props) {
  const t = useLocale();
  const d = t.speakersDrawer;
  const [open, setOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  });
  const [managing, setManaging] = useState(false);
  const [name, setName] = useState('');
  const [notesOf, setNotesOf] = useState<string | null>(null);
  const { deck, status, update, flush } = useSpeakers(slideId);
  const { mounted, animVisible } = usePanelMount(open);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, open ? '1' : '0');
  }, [open]);

  const onPage = speakersOnPage(deck, index);
  const free = deck.speakers.filter((s) => !onPage.some((entry) => entry.speaker === s.id));
  const duplicate = deck.speakers.some((s) => s.name === name.trim());

  const edit = (change: (entries: PageSpeaker[]) => PageSpeaker[]) =>
    update((current) => setPageSpeakers(current, index, change(current.pages[index] ?? [])));
  const assign = (id: string) => edit((entries) => [...entries, { speaker: id, priority: 1 }]);
  const unassign = (id: string) => edit((entries) => entries.filter((e) => e.speaker !== id));
  const patch = (id: string, change: Partial<PageSpeaker>) =>
    edit((entries) => entries.map((e) => (e.speaker === id ? { ...e, ...change } : e)));
  const setPriority = (id: string, value: number) =>
    patch(id, { priority: Math.min(99, Math.max(1, value)) });
  const setNote = (id: string, text: string) => patch(id, { notes: text || undefined });

  const addSpeaker = () => {
    const clean = name.trim();
    if (!clean || duplicate || deck.speakers.length >= MAX_SPEAKERS) return;
    const speaker = { id: newSpeakerId(), name: clean };
    update((current) =>
      setPageSpeakers({ ...current, speakers: [...current.speakers, speaker] }, index, [
        ...(current.pages[index] ?? []),
        { speaker: speaker.id, priority: 1 },
      ]),
    );
    setName('');
  };

  const statusLabel =
    status.kind === 'saving'
      ? t.notesDrawer.statusSaving
      : status.kind === 'saved'
        ? t.notesDrawer.statusSaved
        : status.kind === 'error'
          ? format(t.notesDrawer.statusError, { msg: status.message })
          : '';
  const mode = onPage.length === 0 ? d.nobody : onPage.length === 1 ? d.solo : d.shared;

  return (
    <aside
      data-speakers-drawer
      className="hidden shrink-0 border-t border-border/60 bg-sidebar md:block"
    >
      <button
        type="button"
        onClick={() => {
          setOpen((o) => {
            if (o) void flush();
            return !o;
          });
        }}
        className="flex h-9 w-full items-center gap-2 px-3 text-[12px] text-foreground/80 transition-colors duration-150 hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30"
        aria-expanded={open}
      >
        <Users className="size-3.5 text-muted-foreground" />
        <span className="font-medium">{d.toggle}</span>
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
          {format(t.notesDrawer.pageLabel, { n: index + 1, total })}
        </span>
        {onPage.length > 0 && (
          <span className="min-w-0 truncate rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground/80">
            {onPage.map((entry) => entry.name).join(' · ')}
          </span>
        )}
        <span
          className={cn(
            'ml-auto shrink-0 truncate text-[11px]',
            status.kind === 'error' ? 'text-destructive' : 'text-muted-foreground',
          )}
          aria-live="polite"
        >
          {statusLabel}
        </span>
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronUp className="size-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>
      {mounted && (
        <div
          className="overflow-hidden transition-[height] ease-swift motion-reduce:transition-none"
          style={{
            height: animVisible ? DRAWER_CONTENT_H : 0,
            transitionDuration: `${PANEL_TRANSITION_MS}ms`,
          }}
        >
          <div className="h-full space-y-3 overflow-y-auto px-3 py-2">
            {managing ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium">{d.manage}</span>
                  <Button size="sm" variant="secondary" onClick={() => setManaging(false)}>
                    {d.done}
                  </Button>
                </div>
                {deck.speakers.length === 0 && (
                  <p className="text-[12px] text-muted-foreground">{d.emptyRoster}</p>
                )}
                <ul className="space-y-1.5">
                  {deck.speakers.map((speaker) => {
                    const pages = Object.values(deck.pages).filter((entries) =>
                      entries.some((e) => e.speaker === speaker.id),
                    ).length;
                    return (
                      <li key={speaker.id} className="flex items-center gap-2">
                        <input
                          aria-label={d.renameSpeaker}
                          defaultValue={speaker.name}
                          maxLength={40}
                          onBlur={(e) => {
                            const clean = e.target.value.trim();
                            if (!clean || clean === speaker.name) {
                              e.target.value = speaker.name;
                              return;
                            }
                            if (deck.speakers.some((s) => s.name === clean)) {
                              e.target.value = speaker.name;
                              return;
                            }
                            update((current) => ({
                              speakers: current.speakers.map((s) =>
                                s.id === speaker.id ? { ...s, name: clean } : s,
                              ),
                              pages: current.pages,
                            }));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          className="h-8 min-w-0 flex-1 rounded-[6px] border border-border bg-card px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                        />
                        <span className="w-16 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                          {pages}/{total}
                        </span>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={format(d.removeSpeaker, { name: speaker.name })}
                          onClick={() => update((current) => removeSpeaker(current, speaker.id))}
                        >
                          <Trash2 />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 font-medium',
                      onPage.length === 0
                        ? 'bg-muted text-muted-foreground'
                        : onPage.length === 1
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
                    )}
                  >
                    {mode}
                  </span>
                  {onPage.length >= 2 && <span>{d.sharedHint}</span>}
                  {onPage.length === 1 && <span>{d.soloHint}</span>}
                  <span className="ml-auto flex gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={index === 0 || !(deck.pages[index - 1]?.length ?? 0)}
                      onClick={() =>
                        update((current) =>
                          setPageSpeakers(
                            current,
                            index,
                            (current.pages[index - 1] ?? []).map(({ speaker, priority }) => ({
                              speaker,
                              priority,
                            })),
                          ),
                        )
                      }
                    >
                      <Copy />
                      {d.copyPrevious}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={onPage.length === 0}
                      onClick={() => edit(() => [])}
                    >
                      <Eraser />
                      {d.clearPage}
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => setManaging(true)}>
                      <Pencil />
                      {d.manage}
                    </Button>
                  </span>
                </div>

                {onPage.length > 0 && (
                  <ul className="space-y-1.5" aria-label={d.onPage}>
                    {onPage.map((entry) => (
                      <li
                        key={entry.speaker}
                        className="rounded-[8px] border border-border bg-card p-2"
                      >
                        <div className="flex items-center gap-2">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold uppercase">
                            {entry.name.slice(0, 1)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                            {entry.name}
                          </span>
                          <span className="text-[11px] text-muted-foreground">{d.priority}</span>
                          <div className="flex items-center rounded-[6px] border border-border">
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label={d.lowerPriority}
                              disabled={entry.priority <= 1}
                              onClick={() => setPriority(entry.speaker, entry.priority - 1)}
                            >
                              <Minus />
                            </Button>
                            <span className="w-7 text-center font-mono text-[12px] tabular-nums">
                              {entry.priority}
                            </span>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label={d.raisePriority}
                              disabled={entry.priority >= 99}
                              onClick={() => setPriority(entry.speaker, entry.priority + 1)}
                            >
                              <Plus />
                            </Button>
                          </div>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`${d.notes}: ${entry.name}`}
                            aria-pressed={notesOf === entry.speaker}
                            className={cn(entry.notes && 'text-foreground')}
                            onClick={() =>
                              setNotesOf(notesOf === entry.speaker ? null : entry.speaker)
                            }
                          >
                            <NotebookPen className={cn(entry.notes && 'text-emerald-500')} />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={format(d.removeFromPage, { name: entry.name })}
                            onClick={() => unassign(entry.speaker)}
                          >
                            <X />
                          </Button>
                        </div>
                        {notesOf === entry.speaker && (
                          <textarea
                            value={entry.notes ?? ''}
                            onChange={(e) => setNote(entry.speaker, e.target.value)}
                            onBlur={() => void flush()}
                            maxLength={NOTE_LIMIT}
                            rows={3}
                            placeholder={format(d.notesPlaceholder, { name: entry.name })}
                            className="mt-2 block w-full resize-y rounded-[6px] border border-border bg-background px-2.5 py-2 text-[13px] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  {free.length > 0 && (
                    <span className="text-[11.5px] text-muted-foreground">{d.addToPage}</span>
                  )}
                  {free.map((speaker) => (
                    <button
                      type="button"
                      key={speaker.id}
                      onClick={() => assign(speaker.id)}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[12px] transition-colors hover:bg-muted"
                    >
                      <Plus className="size-3 text-muted-foreground" />
                      {speaker.name}
                    </button>
                  ))}
                  <form
                    className="ml-auto flex items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addSpeaker();
                    }}
                  >
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={40}
                      placeholder={d.newSpeaker}
                      aria-label={d.newSpeaker}
                      className="h-7 w-40 rounded-[6px] border border-border bg-card px-2 text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      disabled={!name.trim() || duplicate || deck.speakers.length >= MAX_SPEAKERS}
                    >
                      <UserPlus />
                      {d.add}
                    </Button>
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
