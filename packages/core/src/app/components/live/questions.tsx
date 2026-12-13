import {
  Check,
  ChevronUp,
  MessageCircleQuestion,
  MonitorOff,
  MonitorUp,
  NotebookPen,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { NOTE_MAX, QUESTION_MAX } from '@/lib/live-room';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import type { LiveConnection } from './use-live';

export function PersonalNotes({ live }: { live: LiveConnection }) {
  const t = useLocale().live;
  const index = live.view?.position?.index;
  if (index === undefined) return null;
  return (
    <label className="block space-y-2 rounded-xl border border-border bg-card p-3">
      <span className="flex items-center justify-between text-xs font-medium">
        <span className="inline-flex items-center gap-1.5">
          <NotebookPen className="size-3.5 text-muted-foreground" />
          {t.notes}
        </span>
        <span className="font-mono text-muted-foreground tabular-nums">
          {t.page} {index + 1}
        </span>
      </span>
      <textarea
        key={index}
        className="block w-full resize-y rounded-lg border border-transparent bg-muted/50 p-3 text-base leading-relaxed outline-none focus-visible:border-foreground/30 sm:text-sm"
        rows={4}
        maxLength={NOTE_MAX}
        placeholder={t.privateNote}
        disabled={live.note === undefined}
        value={live.note ?? ''}
        onChange={(e) => live.editNote(index, e.target.value)}
      />
    </label>
  );
}

export function Questions({
  live,
  moderate = false,
}: {
  live: LiveConnection;
  moderate?: boolean;
}) {
  const [text, setText] = useState('');
  const [popular, setPopular] = useState(true);
  const { live: t, common } = useLocale();
  const { view, send } = live;
  if (!view) return null;
  const questions = [...view.questions].sort(
    (a, b) => Number(a.answered) - Number(b.answered) || (popular ? b.votes - a.votes : 0),
  );
  const open = view.questions.filter((q) => !q.answered).length;
  const onScreen = view.questions.find((q) => q.id === view.spotlight);
  const submit = () => {
    if (!text.trim() || !view.connected) return;
    send({ type: 'ask', text: text.trim() });
    setText('');
  };
  return (
    <section className="space-y-4">
      {!moderate && (
        <form
          className="rounded-xl border border-border bg-card p-3 shadow-edge focus-within:border-foreground/40"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            aria-label={t.ask}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={t.ask}
            maxLength={QUESTION_MAX}
            rows={2}
            className="block w-full resize-none bg-transparent p-1 text-base outline-none placeholder:text-muted-foreground"
          />
          <div className="mt-2 flex items-center justify-between pl-1">
            <span className="text-xs text-muted-foreground tabular-nums">
              {t.anonymous} · {text.length}/{QUESTION_MAX}
            </span>
            <Button type="submit" size="lg" disabled={!text.trim() || !view.connected}>
              <Send className="size-4" />
              {t.send}
            </Button>
          </div>
        </form>
      )}

      {moderate && onScreen && (
        <div className="flex items-start gap-3 rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-3">
          <MonitorUp className="mt-0.5 size-4 shrink-0 text-emerald-300" />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold tracking-wide text-emerald-300 uppercase">
              {t.onScreen}
            </p>
            <p className="mt-0.5 line-clamp-3 text-sm leading-snug [overflow-wrap:anywhere]">
              {onScreen.text}
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => send({ type: 'spotlight', id: null })}
          >
            <MonitorOff />
            {t.clearScreen}
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-sm font-semibold">
          {format(t.questions, { count: questions.length })}
          {open > 0 && open !== questions.length && (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {format(t.openCount, { count: open })}
            </span>
          )}
        </h2>
        <div className="flex rounded-md bg-muted p-0.5 text-xs">
          {[true, false].map((top) => (
            <button
              key={String(top)}
              type="button"
              aria-pressed={popular === top}
              onClick={() => setPopular(top)}
              className={cn(
                'rounded px-2.5 py-1.5 transition-colors',
                popular === top
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {top ? t.popular : t.latest}
            </button>
          ))}
        </div>
      </div>

      {questions.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
          <MessageCircleQuestion className="size-6 text-muted-foreground" />
          <p className="text-sm font-medium">{t.empty}</p>
          <p className="text-xs text-muted-foreground">
            {moderate ? t.emptyHostHint : t.emptyHint}
          </p>
        </div>
      )}
      <ul className="space-y-2">
        {questions.map((q) => {
          const shown = q.id === view.spotlight;
          return (
            <li
              key={q.id}
              className={cn(
                'flex items-start gap-3 rounded-xl border p-3 transition-colors',
                shown ? 'border-emerald-400/50 bg-emerald-400/5' : 'border-border',
                q.answered && 'opacity-70',
              )}
            >
              <button
                type="button"
                aria-label={t.vote}
                aria-pressed={q.voted}
                disabled={q.answered || !view.connected}
                onClick={() => send({ type: 'vote', id: q.id })}
                className={cn(
                  'flex min-h-12 min-w-12 flex-col items-center justify-center rounded-lg border font-mono text-sm tabular-nums transition-colors',
                  q.voted
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                    : 'border-border hover:bg-muted',
                )}
              >
                <ChevronUp className="size-4" />
                {q.votes}
              </button>
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
                    moderate ? 'text-sm' : 'text-base',
                    q.answered && 'text-muted-foreground',
                  )}
                >
                  {q.text}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {shown && !moderate && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                      <MonitorUp className="size-3" />
                      {t.onScreen}
                    </span>
                  )}
                  {q.answered && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-300">
                      <Check className="size-3" />
                      {t.answered}
                    </span>
                  )}
                </div>
                {moderate && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {!q.answered && (
                      <Button
                        size="sm"
                        variant={shown ? 'brand' : 'secondary'}
                        aria-pressed={shown}
                        onClick={() => send({ type: 'spotlight', id: shown ? null : q.id })}
                      >
                        {shown ? <MonitorOff /> : <MonitorUp />}
                        {shown ? t.hideFromScreen : t.showOnScreen}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => send({ type: 'answer', id: q.id })}
                    >
                      {q.answered ? <Undo2 /> : <Check />}
                      {q.answered ? t.reopen : t.answer}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={common.delete}
                      onClick={() => send({ type: 'delete', id: q.id })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
