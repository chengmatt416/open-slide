import type React from 'react';
import type { DesignSystem, SlideDeck, SlidePage } from '../sdk';
import { useLocale } from '../use-locale';
import { composeTheme, type ThemeDecor } from './themes';

type Rgb = [number, number, number];

function hexToRgb(color: string): Rgb | null {
  const hex = color.trim().replace(/^#/, '');
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

/** `amount` of `a` over `b`; plain hex so exports and PowerPoint read the result. */
export function mix(a: string, b: string, amount: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  if (!x || !y) return `color-mix(in srgb, ${a} ${Math.round(amount * 100)}%, ${b})`;
  const out = x.map((v, i) => Math.round(v * amount + y[i] * (1 - amount)));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function luminance(color: string): number {
  const rgb = hexToRgb(color);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export type Tone = {
  bg: string;
  text: string;
  accent: string;
  muted: string;
  faint: string;
  surface: string;
  border: string;
  accentSoft: string;
  onAccent: string;
  dark: boolean;
  radius: number;
  display: string;
  body: string;
  hero: number;
  bodySize: number;
};

export function toneOf(design: DesignSystem | undefined): Tone {
  const bg = design?.palette?.bg ?? '#0b0d12';
  const text = design?.palette?.text ?? '#eef1f6';
  const accent = design?.palette?.accent ?? '#7c9cff';
  const dark = luminance(bg) < 0.4;
  return {
    bg,
    text,
    accent,
    muted: mix(text, bg, 0.66),
    faint: mix(text, bg, 0.4),
    surface: mix(text, bg, dark ? 0.06 : 0.045),
    border: mix(text, bg, dark ? 0.14 : 0.12),
    accentSoft: mix(accent, bg, dark ? 0.18 : 0.14),
    onAccent: luminance(accent) > 0.45 ? '#0b0b0c' : '#ffffff',
    dark,
    radius: design?.radius ?? 16,
    display: 'var(--osd-font-display, system-ui)',
    body: 'var(--osd-font-body, system-ui)',
    hero: design?.typeScale?.hero ?? 132,
    bodySize: design?.typeScale?.body ?? 34,
  };
}

/** A size that steps down as text gets longer, so long titles never overflow the canvas. */
const fit = (text: string | undefined, base: number, steps: [number, number][]) => {
  const n = [...(text ?? '')].reduce(
    (sum, ch) => sum + (/[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1.8 : 1),
    0,
  );
  let size = base;
  for (const [over, scale] of steps) if (n > over) size = base * scale;
  return Math.round(size);
};

const loc = (line: number, column: number) => ({ 'data-slide-loc': `${line}:${column}` });

function Decor({ decor, tone, cover }: { decor: ThemeDecor; tone: Tone; cover: boolean }) {
  if (decor === 'glow')
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute"
        style={{
          right: cover ? -260 : -420,
          top: cover ? -260 : -480,
          width: cover ? 1100 : 900,
          height: cover ? 1100 : 900,
          borderRadius: '50%',
          background: `radial-gradient(closest-side, ${mix(tone.accent, tone.bg, tone.dark ? 0.34 : 0.22)}, ${tone.bg})`,
          opacity: cover ? 1 : 0.7,
        }}
      />
    );
  if (decor === 'grid')
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(${tone.border} 1px, transparent 1px), linear-gradient(90deg, ${tone.border} 1px, transparent 1px)`,
          backgroundSize: '120px 120px',
          backgroundPosition: '-1px -1px',
          opacity: cover ? 0.55 : 0.3,
          maskImage: 'linear-gradient(180deg, black, transparent 85%)',
        }}
      />
    );
  if (decor === 'corner')
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute"
        style={{
          right: 0,
          bottom: 0,
          width: cover ? 560 : 220,
          height: cover ? 560 : 220,
          background: tone.accent,
          opacity: cover ? 0.95 : 0.9,
          borderTopLeftRadius: cover ? 560 : 220,
        }}
      />
    );
  if (decor === 'rule' && cover)
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute"
        style={{
          left: 128,
          right: 128,
          bottom: 168,
          height: 2,
          background: tone.accent,
          opacity: 0.85,
        }}
      />
    );
  return null;
}

function Eyebrow({ line, text, tone }: { line: number; text?: string; tone: Tone }) {
  if (!text) return null;
  return (
    <div
      {...loc(line, 3)}
      data-osd-morph="badge"
      style={{
        color: tone.accent,
        fontFamily: tone.body,
        fontSize: 22,
        fontWeight: 600,
        letterSpacing: '0.14em',
        textTransform: 'uppercase',
        marginBottom: 28,
      }}
    >
      {text}
    </div>
  );
}

function Heading({
  line,
  page,
  tone,
  size,
}: {
  line: number;
  page: SlidePage;
  tone: Tone;
  size?: number;
}) {
  return (
    <>
      <Eyebrow line={line} text={page.badge} tone={tone} />
      <h2
        {...loc(line, 1)}
        data-osd-morph="title"
        style={{
          fontFamily: tone.display,
          fontSize:
            size ??
            fit(page.title, 80, [
              [40, 0.88],
              [72, 0.74],
            ]),
          fontWeight: 700,
          lineHeight: 1.08,
          letterSpacing: '-0.02em',
          margin: 0,
          textWrap: 'balance',
          maxWidth: 1500,
        }}
      >
        {page.title}
      </h2>
      {page.subtitle && (
        <p
          {...loc(line, 2)}
          style={{
            fontFamily: tone.body,
            fontSize: 30,
            lineHeight: 1.45,
            color: tone.muted,
            margin: '22px 0 0',
            maxWidth: 1240,
            textWrap: 'pretty',
          }}
        >
          {page.subtitle}
        </p>
      )}
    </>
  );
}

const Card = ({
  tone,
  children,
  style,
}: {
  tone: Tone;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) => (
  <div
    style={{
      background: tone.surface,
      border: `1px solid ${tone.border}`,
      borderRadius: tone.radius,
      padding: '40px 40px 44px',
      display: 'flex',
      flexDirection: 'column',
      gap: 16,
      minWidth: 0,
      ...style,
    }}
  >
    {children}
  </div>
);

function Body({
  page,
  line,
  tone,
  sectionNumber,
}: {
  page: SlidePage;
  line: number;
  tone: Tone;
  sectionNumber: number;
}) {
  const layout = page.layout ?? 'cover';
  switch (layout) {
    case 'cover':
      return (
        <div
          style={{ marginTop: 'auto', marginBottom: 'auto', maxWidth: 1420, position: 'relative' }}
        >
          <Eyebrow line={line} text={page.badge} tone={tone} />
          <h1
            {...loc(line, 1)}
            data-osd-morph="title"
            style={{
              fontFamily: tone.display,
              fontSize: fit(page.title, tone.hero, [
                [26, 0.84],
                [44, 0.7],
                [70, 0.56],
              ]),
              fontWeight: 700,
              lineHeight: 1.02,
              letterSpacing: '-0.03em',
              margin: 0,
              textWrap: 'balance',
            }}
          >
            {page.title}
          </h1>
          {page.subtitle && (
            <p
              {...loc(line, 2)}
              style={{
                fontFamily: tone.body,
                fontSize: 36,
                lineHeight: 1.4,
                color: tone.muted,
                margin: '36px 0 0',
                maxWidth: 1100,
              }}
            >
              {page.subtitle}
            </p>
          )}
          {page.author && (
            <p
              {...loc(line, 31)}
              style={{
                fontFamily: tone.body,
                fontSize: 26,
                fontWeight: 600,
                color: tone.text,
                margin: '64px 0 0',
                letterSpacing: '0.02em',
              }}
            >
              {page.author}
            </p>
          )}
        </div>
      );
    case 'section':
      return (
        <div
          style={{
            marginTop: 'auto',
            marginBottom: 'auto',
            display: 'flex',
            alignItems: 'flex-end',
            gap: 64,
          }}
        >
          <div
            {...(page.badge ? loc(line, 3) : {})}
            style={{
              fontFamily: tone.display,
              fontSize: 240,
              fontWeight: 700,
              lineHeight: 0.8,
              color: tone.accent,
              letterSpacing: '-0.04em',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {page.badge || String(sectionNumber).padStart(2, '0')}
          </div>
          <div style={{ paddingBottom: 8, maxWidth: 1200 }}>
            <h2
              {...loc(line, 1)}
              data-osd-morph="title"
              style={{
                fontFamily: tone.display,
                fontSize: fit(page.title, 96, [
                  [30, 0.8],
                  [60, 0.64],
                ]),
                fontWeight: 700,
                lineHeight: 1.04,
                letterSpacing: '-0.025em',
                margin: 0,
                textWrap: 'balance',
              }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                {...loc(line, 2)}
                style={{
                  fontFamily: tone.body,
                  fontSize: 32,
                  color: tone.muted,
                  margin: '24px 0 0',
                  lineHeight: 1.4,
                }}
              >
                {page.subtitle}
              </p>
            )}
          </div>
        </div>
      );
    case 'statement':
      return (
        <div style={{ marginTop: 'auto', marginBottom: 'auto', maxWidth: 1480 }}>
          <Eyebrow line={line} text={page.badge} tone={tone} />
          <div
            aria-hidden
            style={{
              width: 96,
              height: 6,
              background: tone.accent,
              borderRadius: 3,
              marginBottom: 48,
            }}
          />
          <h2
            {...loc(line, 1)}
            data-osd-morph="title"
            style={{
              fontFamily: tone.display,
              fontSize: fit(page.title, 104, [
                [30, 0.82],
                [60, 0.68],
                [110, 0.56],
              ]),
              fontWeight: 700,
              lineHeight: 1.06,
              letterSpacing: '-0.025em',
              margin: 0,
              textWrap: 'balance',
            }}
          >
            {page.title}
          </h2>
          {page.subtitle && (
            <p
              {...loc(line, 2)}
              style={{
                fontFamily: tone.body,
                fontSize: fit(page.subtitle, 38, [
                  [120, 0.84],
                  [220, 0.74],
                ]),
                lineHeight: 1.45,
                color: tone.muted,
                margin: '44px 0 0',
                maxWidth: 1240,
                textWrap: 'pretty',
              }}
            >
              {page.subtitle}
            </p>
          )}
        </div>
      );
    case 'headline-bullets': {
      const points = page.points ?? [];
      const two = points.length > 5;
      const size = fit(points.join(''), two ? 34 : Math.round(tone.bodySize * 1.3), [
        [220, 0.9],
        [380, 0.8],
      ]);
      return (
        <>
          <Heading line={line} page={page} tone={tone} />
          <div
            style={{
              margin: 'auto 0',
              paddingTop: 48,
              display: 'grid',
              gridTemplateColumns: two ? '1fr 1fr' : '1fr',
              columnGap: 72,
              rowGap: two ? 26 : 34,
              maxWidth: two ? 1660 : 1400,
            }}
          >
            {points.map((point, i) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: each slot is tied to a fixed data-slide-loc position
                key={i}
                style={{
                  display: 'flex',
                  gap: 32,
                  alignItems: 'baseline',
                  borderTop: `1px solid ${tone.border}`,
                  paddingTop: two ? 22 : 30,
                }}
              >
                <span
                  style={{
                    fontFamily: tone.display,
                    fontSize: 26,
                    fontWeight: 700,
                    color: tone.accent,
                    fontVariantNumeric: 'tabular-nums',
                    minWidth: 36,
                  }}
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span
                  {...loc(line, 10 + i)}
                  style={{
                    fontFamily: tone.body,
                    fontSize: size,
                    lineHeight: 1.38,
                    textWrap: 'pretty',
                  }}
                >
                  {point}
                </span>
              </div>
            ))}
          </div>
        </>
      );
    }
    case 'big-stat': {
      const stat = page.stat ?? '';
      return (
        <div
          style={{
            marginTop: 'auto',
            marginBottom: 'auto',
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)',
            gap: 96,
            alignItems: 'end',
          }}
        >
          <div>
            <Eyebrow line={line} text={page.badge} tone={tone} />
            <h2
              {...loc(line, 1)}
              data-osd-morph="title"
              style={{
                fontFamily: tone.body,
                fontSize: 30,
                fontWeight: 600,
                color: tone.muted,
                margin: '0 0 24px',
                letterSpacing: '0.01em',
              }}
            >
              {page.title}
            </h2>
            <div
              {...loc(line, 20)}
              style={{
                fontFamily: tone.display,
                fontSize: fit(stat, 280, [
                  [4, 0.82],
                  [6, 0.66],
                  [8, 0.54],
                ]),
                fontWeight: 700,
                lineHeight: 0.9,
                letterSpacing: '-0.045em',
                color: tone.accent,
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
              }}
            >
              {stat}
            </div>
          </div>
          <div style={{ paddingBottom: 18 }}>
            {page.statLabel && (
              <div
                {...loc(line, 21)}
                style={{
                  fontFamily: tone.display,
                  fontSize: fit(page.statLabel, 48, [[40, 0.84]]),
                  fontWeight: 700,
                  lineHeight: 1.15,
                  letterSpacing: '-0.015em',
                }}
              >
                {page.statLabel}
              </div>
            )}
            {page.statContext && (
              <p
                {...loc(line, 22)}
                style={{
                  fontFamily: tone.body,
                  fontSize: 28,
                  lineHeight: 1.5,
                  color: tone.muted,
                  margin: '24px 0 0',
                  textWrap: 'pretty',
                }}
              >
                {page.statContext}
              </p>
            )}
          </div>
        </div>
      );
    }
    case 'split-columns':
      return (
        <>
          <Heading line={line} page={page} tone={tone} />
          <div
            style={{
              margin: 'auto 0',
              paddingTop: 48,
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 40,
            }}
          >
            {(page.columns ?? []).slice(0, 2).map((col, c) => (
              <Card
                // biome-ignore lint/suspicious/noArrayIndexKey: each slot is tied to a fixed data-slide-loc position
                key={c}
                tone={tone}
                style={
                  c === 1 ? { background: tone.accentSoft, borderColor: 'transparent' } : undefined
                }
              >
                {col.title && (
                  <h3
                    {...loc(line, 55 + c)}
                    style={{
                      fontFamily: tone.display,
                      fontSize: 46,
                      fontWeight: 700,
                      margin: '0 0 14px',
                      letterSpacing: '-0.01em',
                      color: c === 1 ? tone.accent : tone.text,
                    }}
                  >
                    {col.title}
                  </h3>
                )}
                {(col.items ?? []).map((item, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: each slot is tied to a fixed data-slide-loc position
                  <div key={i} style={{ display: 'flex', gap: 20, alignItems: 'baseline' }}>
                    <span
                      aria-hidden
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        background: c === 1 ? tone.accent : tone.faint,
                        flexShrink: 0,
                        transform: 'translateY(-4px)',
                      }}
                    />
                    <span
                      {...loc(line, 60 + c * 10 + i)}
                      style={{ fontFamily: tone.body, fontSize: 36, lineHeight: 1.4 }}
                    >
                      {item}
                    </span>
                  </div>
                ))}
              </Card>
            ))}
          </div>
        </>
      );
    case 'cards-grid': {
      const cards = page.cards ?? [];
      const cols = cards.length === 4 ? 4 : cards.length === 2 ? 2 : 3;
      const numeric =
        cards.length > 0 && cards.every((c) => /^[+\-−~≈<>$€£¥₹]?\s?\d/.test(c.title ?? ''));
      return (
        <>
          <Heading line={line} page={page} tone={tone} />
          <div
            style={{
              margin: 'auto 0',
              paddingTop: 48,
              display: 'grid',
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gap: 32,
            }}
          >
            {cards.map((card, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: each slot is tied to a fixed data-slide-loc position
              <Card key={i} tone={tone} style={{ minHeight: cards.length > cols ? 220 : 300 }}>
                {!numeric && (
                  <span
                    aria-hidden
                    style={{
                      fontFamily: tone.display,
                      fontSize: 26,
                      fontWeight: 700,
                      color: tone.accent,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                )}
                <h3
                  {...loc(line, 40 + i)}
                  style={{
                    fontFamily: tone.display,
                    fontSize: numeric
                      ? fit(card.title, 96, [
                          [5, 0.8],
                          [8, 0.62],
                        ])
                      : fit(card.title, cols === 4 ? 40 : 46, [[24, 0.86]]),
                    fontWeight: 700,
                    lineHeight: numeric ? 1 : 1.18,
                    letterSpacing: numeric ? '-0.035em' : '-0.01em',
                    color: numeric ? tone.accent : tone.text,
                    margin: numeric ? '0 0 8px' : '8px 0 0',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {card.title}
                </h3>
                {card.desc && (
                  <p
                    {...loc(line, 50 + i)}
                    style={{
                      fontFamily: tone.body,
                      fontSize: cols === 4 ? 28 : 31,
                      lineHeight: 1.45,
                      color: tone.muted,
                      margin: 0,
                      textWrap: 'pretty',
                    }}
                  >
                    {card.desc}
                  </p>
                )}
              </Card>
            ))}
          </div>
        </>
      );
    }
    case 'timeline': {
      const steps = page.timeline ?? [];
      return (
        <>
          <Heading line={line} page={page} tone={tone} />
          <div
            style={{
              margin: 'auto 0',
              paddingTop: 48,
              position: 'relative',
              display: 'grid',
              gridTemplateColumns: `repeat(${Math.max(steps.length, 1)}, minmax(0, 1fr))`,
              gap: 40,
            }}
          >
            <div
              aria-hidden
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: 59,
                height: 2,
                background: tone.border,
              }}
            />
            {steps.map((step, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: each slot is tied to a fixed data-slide-loc position
              <div key={i} style={{ position: 'relative', paddingTop: 52, minWidth: 0 }}>
                <span
                  aria-hidden
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: 24,
                    height: 24,
                    borderRadius: 12,
                    background: tone.accent,
                    boxShadow: `0 0 0 8px ${tone.bg}`,
                  }}
                />
                <div
                  {...loc(line, 90 + i)}
                  style={{
                    fontFamily: tone.body,
                    fontSize: 24,
                    fontWeight: 700,
                    color: tone.accent,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                  }}
                >
                  {step.step || String(i + 1).padStart(2, '0')}
                </div>
                <h3
                  {...loc(line, 100 + i)}
                  style={{
                    fontFamily: tone.display,
                    fontSize: fit(step.title, steps.length > 4 ? 34 : 42, [[22, 0.86]]),
                    fontWeight: 700,
                    lineHeight: 1.2,
                    margin: '16px 0 0',
                    letterSpacing: '-0.01em',
                  }}
                >
                  {step.title}
                </h3>
                {step.desc && (
                  <p
                    {...loc(line, 110 + i)}
                    style={{
                      fontFamily: tone.body,
                      fontSize: steps.length > 4 ? 25 : 29,
                      lineHeight: 1.45,
                      color: tone.muted,
                      margin: '12px 0 0',
                      textWrap: 'pretty',
                    }}
                  >
                    {step.desc}
                  </p>
                )}
              </div>
            ))}
          </div>
        </>
      );
    }
    case 'quote':
      return (
        <div style={{ marginTop: 'auto', marginBottom: 'auto', maxWidth: 1500 }}>
          {page.title && (
            <div
              {...loc(line, 1)}
              style={{
                fontFamily: tone.body,
                fontSize: 22,
                fontWeight: 600,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: tone.accent,
                marginBottom: 32,
              }}
            >
              {page.title}
            </div>
          )}
          <div
            aria-hidden
            style={{
              fontFamily: tone.display,
              fontSize: 220,
              lineHeight: 0.6,
              height: 110,
              color: tone.accent,
              opacity: 0.9,
            }}
          >
            “
          </div>
          <blockquote
            {...loc(line, 30)}
            style={{
              fontFamily: tone.display,
              fontSize: fit(page.quote, 68, [
                [90, 0.84],
                [160, 0.72],
                [240, 0.6],
              ]),
              lineHeight: 1.2,
              letterSpacing: '-0.015em',
              margin: 0,
              textWrap: 'balance',
            }}
          >
            {page.quote}
          </blockquote>
          {(page.author || page.authorTitle) && (
            <div style={{ marginTop: 56, display: 'flex', alignItems: 'center', gap: 24 }}>
              <span aria-hidden style={{ width: 56, height: 2, background: tone.accent }} />
              {page.author && (
                <span
                  {...loc(line, 31)}
                  style={{ fontFamily: tone.body, fontSize: 28, fontWeight: 700 }}
                >
                  {page.author}
                </span>
              )}
              {page.authorTitle && (
                <span
                  {...loc(line, 32)}
                  style={{ fontFamily: tone.body, fontSize: 26, color: tone.muted }}
                >
                  {page.authorTitle}
                </span>
              )}
            </div>
          )}
        </div>
      );
    case 'code':
      return (
        <>
          <Heading line={line} page={page} tone={tone} size={fit(page.title, 60, [[44, 0.86]])} />
          <pre
            style={{
              marginTop: 'auto',
              marginBottom: 0,
              background: tone.dark ? mix('#000000', tone.bg, 0.45) : '#14161b',
              color: '#e8eaef',
              border: `1px solid ${tone.dark ? tone.border : '#14161b'}`,
              borderRadius: Math.min(tone.radius, 18),
              padding: '44px 52px',
              fontFamily: '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace',
              fontSize: fit(page.code, 30, [
                [240, 0.86],
                [480, 0.74],
                [800, 0.64],
              ]),
              lineHeight: 1.55,
              overflow: 'hidden',
              whiteSpace: 'pre-wrap',
            }}
          >
            <code {...loc(line, 80)}>{page.code}</code>
          </pre>
        </>
      );
    default:
      return <Heading line={line} page={page} tone={tone} />;
  }
}

export function ComposedPage({
  deck,
  page,
  pageIndex,
}: {
  deck: SlideDeck;
  page: SlidePage;
  pageIndex: number;
}) {
  const t = useLocale();
  const tone = toneOf(deck.design);
  const theme = composeTheme(deck.composer?.theme);
  const layout = page.layout ?? 'cover';
  const line = pageIndex + 1;
  const cover = layout === 'cover';
  const total = deck.pages?.length ?? 0;
  const sectionNumber = (deck.pages ?? [])
    .slice(0, pageIndex + 1)
    .filter((p) => p.layout === 'section').length;
  return (
    <>
      <Decor decor={theme.decor} tone={tone} cover={cover || layout === 'section'} />
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          padding: cover ? '120px 128px 128px' : '104px 128px 132px',
        }}
      >
        <Body page={page} line={line} tone={tone} sectionNumber={sectionNumber} />
      </div>
      {!cover && (
        <div
          style={{
            position: 'absolute',
            left: 128,
            right: 128,
            bottom: 52,
            display: 'flex',
            justifyContent: 'space-between',
            fontFamily: tone.body,
            fontSize: 18,
            letterSpacing: '0.08em',
            color: tone.faint,
          }}
        >
          <span
            style={{
              textTransform: 'uppercase',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 1200,
            }}
          >
            {deck.meta?.title}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {String(pageIndex + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
          </span>
        </div>
      )}
      {page.sample && (
        <span
          className="osd-sample-chip"
          style={{ borderColor: tone.border, color: tone.muted, background: tone.bg }}
        >
          {t.compose.sampleChip}
        </span>
      )}
    </>
  );
}
