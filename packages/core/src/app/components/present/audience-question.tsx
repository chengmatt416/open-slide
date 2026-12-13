import { ChevronUp, MessageCircleQuestion } from 'lucide-react';
import { useLocale } from '@/lib/use-locale';

export type SpotlightQuestion = { text: string; votes: number };

function fontSize(length: number) {
  if (length > 220) return 'clamp(18px, 2.3vw, 34px)';
  if (length > 90) return 'clamp(22px, 3vw, 44px)';
  return 'clamp(26px, 3.9vw, 58px)';
}

export function PresentAudienceQuestion({ question }: { question: SpotlightQuestion }) {
  const t = useLocale().live;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-[4vw] pb-[5vh]">
      <figure
        key={question.text}
        className="w-full max-w-[min(92vw,72rem)] rounded-[1.4vw] bg-white/95 px-[2.6vw] py-[2.4vh] text-black shadow-2xl ring-1 ring-black/10 backdrop-blur-md motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 motion-safe:duration-300"
      >
        <figcaption className="mb-[1.2vh] flex items-center gap-2 text-[clamp(11px,1.1vw,16px)] font-semibold tracking-[0.08em] text-black/55 uppercase">
          <MessageCircleQuestion className="size-[1.4em]" />
          {t.audienceQuestion}
          {question.votes > 0 && (
            <span className="ml-auto inline-flex items-center gap-0.5 rounded-full bg-black/8 px-2 py-0.5 tabular-nums">
              <ChevronUp className="size-[1.2em]" />
              {question.votes}
            </span>
          )}
        </figcaption>
        <blockquote
          className="font-heading leading-[1.25] font-medium tracking-tight whitespace-pre-wrap [overflow-wrap:anywhere]"
          style={{ fontSize: fontSize(question.text.length) }}
        >
          {question.text}
        </blockquote>
      </figure>
    </div>
  );
}
