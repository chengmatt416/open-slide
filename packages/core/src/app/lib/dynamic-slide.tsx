import type React from 'react';
import { Fragment, useLayoutEffect, useRef } from 'react';
import { isTextLayout } from './compose/layout';
import { ComposedPage } from './compose/render';
import type { DesignSystem, SlideDeck, SlideModule, SlidePage } from './sdk';
import { Step, Steps, useIsActivePage } from './step-context';
import { resolvePresetOrCustom, type SlideTransition } from './transition';

const SYSTEM_FONTS = new Set([
  'system-ui',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'roboto',
  'helvetica',
  'helvetica neue',
  'arial',
  'sans-serif',
  'serif',
  'georgia',
  'times',
  'times new roman',
  'monospace',
  'ui-monospace',
  'menlo',
  'monaco',
  'courier',
  'courier new',
]);

function isLikelyGoogleFont(name: string): boolean {
  if (!name || name.length < 2) return false;
  return !SYSTEM_FONTS.has(name.toLowerCase());
}

function buildGoogleFontsUrl(
  fonts?: { display?: string; body?: string },
  googleFonts?: string[],
  fontUrl?: string,
): string | null {
  if (fontUrl) return fontUrl;

  const families = new Set<string>();
  if (googleFonts && Array.isArray(googleFonts)) {
    for (const f of googleFonts) {
      if (f && typeof f === 'string') families.add(f.trim());
    }
  }

  if (fonts?.display) {
    const primary = fonts.display.split(',')[0].replace(/['"]/g, '').trim();
    if (isLikelyGoogleFont(primary)) families.add(primary);
  }
  if (fonts?.body) {
    const primary = fonts.body.split(',')[0].replace(/['"]/g, '').trim();
    if (isLikelyGoogleFont(primary)) families.add(primary);
  }

  if (families.size === 0) return null;

  const params = Array.from(families)
    .map(
      (name) =>
        `family=${encodeURIComponent(name).replace(/%20/g, '+')}:ital,wght@0,300..900;1,300..900`,
    )
    .join('&');

  return `https://fonts.googleapis.com/css2?${params}&display=swap`;
}

const BASE_ANIMATION_CSS = `
.mx-root { font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; }
.mx-root * { box-sizing: border-box; }
@keyframes mx-roll { from { transform: translateY(var(--from, 0lh)) } }
@keyframes mx-flip { from { transform: translateY(var(--from, 0px)) } }
@keyframes mx-shade { from { opacity: 0.85; transform: scaleY(1) } to { opacity: 0; transform: scaleY(0.12) } }
@keyframes mx-draw { from { stroke-dashoffset: 1 } }
@keyframes mx-ride { from { offset-distance: 0% } }
@keyframes mx-on { from { opacity: 0 } }
@keyframes mx-inv { from { background: var(--osd-accent); color: var(--osd-bg) } to { background: var(--osd-accent); color: var(--osd-bg) } }
@keyframes mx-blink { 50% { opacity: 0 } }
@keyframes mx-boot { 0% { opacity: 0 } 18% { opacity: 0.8 } 30% { opacity: 0.2 } 46% { opacity: 1 } 62% { opacity: 0.7 } 100% { opacity: 1 } }
@keyframes mx-pop { from { opacity: 0; transform: translateY(12px) } }
@keyframes mx-fade { from { opacity: 0 } }
@keyframes mx-tape { to { transform: translateX(-50%) } }
@keyframes mx-packet { from { stroke-dashoffset: 0.05 } to { stroke-dashoffset: -1 } }
@keyframes os-radar-sweep { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
@keyframes os-radar-ripple { 0% { transform: scale(0.1); opacity: 0.9; } 100% { transform: scale(3.2); opacity: 0; } }
@keyframes os-wave-bounce { 0%, 100% { transform: scaleY(0.15) } 50% { transform: scaleY(1) } }
@keyframes os-flow-dash { to { stroke-dashoffset: -32px } }
@keyframes os-float-y { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-8px) } }
@keyframes os-pulse-glow { 0%, 100% { filter: drop-shadow(0 0 6px var(--osd-accent, #3b82f6)); opacity: 0.85; } 50% { filter: drop-shadow(0 0 20px var(--osd-accent, #3b82f6)); opacity: 1; } }
@keyframes os-scan-line { 0% { transform: translateY(-100%); opacity: 0 } 15% { opacity: 0.8 } 85% { opacity: 0.8 } 100% { transform: translateY(1000%); opacity: 0 } }
@keyframes os-shimmer { 0% { transform: translateX(-100%) } 100% { transform: translateX(200%) } }
@keyframes os-card-tilt { 0%, 100% { transform: perspective(1000px) rotateX(3deg) rotateY(-3deg) translateY(0) } 50% { transform: perspective(1000px) rotateX(-2deg) rotateY(4deg) translateY(-6px) } }

.os-pulse-glow { animation: os-pulse-glow 2.4s ease-in-out infinite; }
.os-float { animation: os-float-y 3.5s ease-in-out infinite; }
.os-rotate-360 { animation: os-radar-sweep 8s linear infinite; }
.os-shimmer { animation: os-shimmer 2.5s infinite; }
.os-card-tilt { animation: os-card-tilt 6s ease-in-out infinite; }
.mx-live .mx-roll { animation: mx-roll var(--du, 1500ms) cubic-bezier(0.3, 0, 0, 1) var(--dl, 0ms) both }
.mx-live .mx-flip { animation: mx-flip var(--du, 700ms) steps(var(--n, 8), jump-none) var(--dl, 0ms) both }
.mx-live .mx-draw { animation: mx-draw var(--du, 1200ms) cubic-bezier(0.4, 0, 0.2, 1) var(--dl, 0ms) both }
.mx-live .mx-ch { animation: mx-on 1ms linear var(--dl, 0ms) both }
.mx-live .mx-boot { animation: mx-boot 560ms linear var(--dl, 0ms) both }
.mx-live .mx-pop { animation: mx-pop var(--du, 380ms) cubic-bezier(0.2, 0, 0, 1) var(--dl, 0ms) both }
.mx-live .mx-fade { animation: mx-fade var(--du, 320ms) linear var(--dl, 0ms) both }
.mx-live .mx-blink { animation: mx-blink 1.06s steps(1, end) infinite }
.mx-live .mx-tape { animation: mx-tape var(--du, 90s) linear infinite }
@media (prefers-reduced-motion: reduce) {
  .mx-root *, .mx-root *::before, .mx-root *::after { animation: none !important; }
}
`;

const Wheel = ({
  d,
  f,
  turns,
  dl,
  du,
}: {
  d: number;
  f: number;
  turns: number;
  dl: number;
  du: number;
}) => {
  const cells = '0123456789'.repeat(turns + 1);
  return (
    <span style={{ position: 'relative', display: 'inline-block' }}>
      <span style={{ visibility: 'hidden' }}>{d}</span>
      <span style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <span
          className="mx-roll"
          style={
            {
              display: 'block',
              transform: `translateY(${-(turns * 10 + d)}lh)`,
              '--from': `${-f}lh`,
              '--dl': `${dl}ms`,
              '--du': `${du}ms`,
            } as React.CSSProperties
          }
        >
          {[...cells].map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: odometer wheel cells are static string digits
            <span key={i} style={{ display: 'block' }}>
              {c}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
};

export const Odo = ({
  value,
  from,
  dl = 0,
  du = 1500,
  stagger = 80,
}: {
  value: string;
  from?: string;
  dl?: number;
  du?: number;
  stagger?: number;
}) => {
  const live = useIsActivePage();
  if (!live) return <span style={{ whiteSpace: 'pre' }}>{value}</span>;
  const src = from ? [...from] : null;
  let di = 0;
  return (
    <span style={{ whiteSpace: 'pre' }}>
      {[...value].map((c, i) => {
        // biome-ignore lint/suspicious/noArrayIndexKey: character order in value is fixed
        if (c < '0' || c > '9') return <span key={i}>{c}</span>;
        const d = Number(c);
        const fc = src?.[i];
        const f = fc && fc >= '0' && fc <= '9' ? Number(fc) : 0;
        const k = di++;
        // biome-ignore lint/suspicious/noArrayIndexKey: character order in value is fixed
        if (src && f === d) return <span key={i}>{c}</span>;
        // biome-ignore lint/suspicious/noArrayIndexKey: character order in value is fixed
        return <Wheel key={i} d={d} f={f} turns={src ? 1 : 1 + k} dl={dl + k * stagger} du={du} />;
      })}
    </span>
  );
};

export const Type = ({ text, dl = 0, iv = 16 }: { text: string; dl?: number; iv?: number }) => {
  const live = useIsActivePage();
  if (!live) return <>{text}</>;
  return (
    <>
      {[...text].map((c, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: text character index is static
          key={i}
          className="mx-ch"
          style={{ '--dl': `${dl + i * iv}ms`, '--du': `${iv}ms` } as React.CSSProperties}
        >
          {c}
        </span>
      ))}
    </>
  );
};

export const TraceChart: React.FC<{
  data?: number[];
  color?: string;
  width?: number;
  height?: number;
  area?: boolean;
}> = ({
  data = [20, 35, 28, 45, 62, 58, 85, 92, 115, 140],
  color = 'var(--osd-accent, #38bdf8)',
  width = 960,
  height = 320,
  area = true,
}) => {
  const min = Math.min(...data);
  const max = Math.max(...data) || 1;
  const range = max - min || 1;
  const padY = 24;
  const usableH = height - padY * 2;

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - padY - ((v - min) / range) * usableH;
    return { x, y };
  });

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${pathD} L ${width} ${height} L 0 ${height} Z`;
  const last = points[points.length - 1] || { x: width, y: height / 2 };

  return (
    <div className="relative overflow-visible" style={{ width, height }}>
      <svg
        role="img"
        aria-label="Telemetry Chart"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible"
      >
        <title>Telemetry Chart</title>
        <defs>
          <linearGradient id="trace-gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.25" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {area && (
          <path
            d={areaD}
            fill="url(#trace-gradient)"
            className="mx-fade"
            style={{ '--du': '800ms', '--dl': '600ms' } as React.CSSProperties}
          />
        )}
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray={1}
          className="mx-draw"
          style={{ '--du': '1400ms', '--dl': '200ms' } as React.CSSProperties}
        />
        <circle
          cx={last.x}
          cy={last.y}
          r={5}
          fill={color}
          className="mx-pop"
          style={{ '--du': '400ms', '--dl': '1500ms' } as React.CSSProperties}
        />
        <circle
          cx={last.x}
          cy={last.y}
          r={14}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          className="mx-ping"
          style={{ '--du': '2000ms', '--dl': '1500ms' } as React.CSSProperties}
        />
      </svg>
    </div>
  );
};

export const TickerTape: React.FC<{
  items?: { symbol: string; price: string; delta?: string; up?: boolean }[];
  accent?: string;
  speedSec?: number;
}> = ({
  items = [
    { symbol: 'BTC/USD', price: '$89,450.20', delta: '+4.12%', up: true },
    { symbol: 'ETH/USD', price: '$3,420.80', delta: '+2.85%', up: true },
    { symbol: 'SOL/USD', price: '$184.60', delta: '-1.24%', up: false },
    { symbol: 'EUR/USD', price: '1.0845', delta: '+0.15%', up: true },
    { symbol: 'GBP/USD', price: '1.2980', delta: '-0.32%', up: false },
    { symbol: 'USD/JPY', price: '154.20', delta: '+0.48%', up: true },
  ],
  accent = 'var(--osd-accent, #ffb21a)',
  speedSec = 45,
}) => {
  const live = useIsActivePage();
  const renderItemSet = (keyPrefix: string) => (
    <div key={keyPrefix} className="flex items-center gap-10 whitespace-nowrap pr-10">
      {items.map((it) => {
        const isUp = it.up !== undefined ? it.up : !it.delta?.startsWith('-');
        return (
          <div
            key={`${keyPrefix}-${it.symbol}`}
            className="flex items-center gap-3 font-mono text-sm tracking-wider"
          >
            <span className="font-bold opacity-90" style={{ color: accent }}>
              {it.symbol}
            </span>
            <span className="font-semibold tabular-nums">{it.price}</span>
            {it.delta && (
              <span
                className="rounded px-1.5 py-0.5 text-xs font-bold tabular-nums"
                style={{
                  backgroundColor: isUp ? 'rgba(86, 208, 139, 0.15)' : 'rgba(255, 90, 78, 0.15)',
                  color: isUp ? '#56D08B' : '#FF5A4E',
                }}
              >
                {it.delta}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      className="relative flex h-12 w-full items-center overflow-hidden border-y"
      style={{
        borderColor: 'rgba(255,255,255,0.08)',
        backgroundColor: 'rgba(0,0,0,0.4)',
      }}
    >
      <div
        className="flex w-max shrink-0"
        style={{
          animation: live ? `mx-tape ${speedSec}s linear infinite` : 'none',
        }}
      >
        {renderItemSet('set-a')}
        {renderItemSet('set-b')}
      </div>
    </div>
  );
};

export const FlapBoard: React.FC<{
  rows?: { label: string; value: string; status?: string }[];
  accent?: string;
}> = ({
  rows = [
    { label: 'LONDON LD4', value: '00:12.4ms', status: 'ACTIVE' },
    { label: 'NEW YORK NY4', value: '00:00.8ms', status: 'MATCHING' },
    { label: 'SINGAPORE SG1', value: '00:34.2ms', status: 'LIVE' },
    { label: 'TOKYO TY3', value: '00:28.9ms', status: 'CLEARED' },
  ],
  accent = 'var(--osd-accent, #38bdf8)',
}) => {
  return (
    <div
      className="flex flex-col gap-3 rounded-xl border p-6 font-mono"
      style={{
        backgroundColor: 'rgba(10,12,16,0.85)',
        borderColor: 'rgba(255,255,255,0.1)',
      }}
    >
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-center justify-between border-b pb-3 last:border-b-0 last:pb-0"
          style={{ borderColor: 'rgba(255,255,255,0.06)' }}
        >
          <span className="text-sm font-semibold tracking-wider opacity-70 w-44">{row.label}</span>
          <div className="flex gap-1">
            {Array.from(row.value)
              .map((char, cIdx) => ({ char, slot: `${row.label}-${cIdx}` }))
              .map((tile) => (
                <span
                  key={tile.slot}
                  className="flex size-8 items-center justify-center rounded-[3px] border text-base font-bold tabular-nums"
                  style={{
                    backgroundColor: '#161922',
                    borderColor: 'rgba(255,255,255,0.14)',
                    color: accent,
                    boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.1), 0 2px 4px rgba(0,0,0,0.5)',
                  }}
                >
                  {tile.char}
                </span>
              ))}
          </div>
          {row.status && (
            <span
              className="rounded px-2.5 py-0.5 text-xs font-bold uppercase tracking-widest"
              style={{
                backgroundColor: `${accent}20`,
                color: accent,
                border: `1px solid ${accent}40`,
              }}
            >
              {row.status}
            </span>
          )}
        </div>
      ))}
    </div>
  );
};

export const OrderBookLadder: React.FC<{
  bids?: { price: string; size: string; depth?: number }[];
  asks?: { price: string; size: string; depth?: number }[];
  mid?: string;
  spread?: string;
}> = ({
  bids = [
    { price: '62.13', size: '14,250', depth: 85 },
    { price: '62.12', size: '28,100', depth: 70 },
    { price: '62.11', size: '42,500', depth: 55 },
    { price: '62.10', size: '98,200', depth: 40 },
    { price: '62.09', size: '154,000', depth: 25 },
  ],
  asks = [
    { price: '62.18', size: '162,400', depth: 25 },
    { price: '62.17', size: '89,100', depth: 40 },
    { price: '62.16', size: '48,500', depth: 60 },
    { price: '62.15', size: '31,200', depth: 75 },
    { price: '62.14', size: '12,800', depth: 90 },
  ],
  mid = '62.135',
  spread = '0.010 (1.6 bps)',
}) => {
  return (
    <div
      className="flex flex-col gap-2 rounded-xl border p-6 font-mono w-full max-w-2xl"
      style={{
        backgroundColor: '#0c0e14',
        borderColor: 'rgba(255,255,255,0.1)',
      }}
    >
      <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider opacity-60 pb-2 border-b border-white/10">
        <span>Price</span>
        <span>Size</span>
        <span>Depth</span>
      </div>

      <div className="flex flex-col gap-1.5">
        {asks.map((a) => (
          <div
            key={`ask-${a.price}`}
            className="relative flex items-center justify-between text-sm py-0.5"
          >
            <div
              className="absolute right-0 top-0 bottom-0 rounded opacity-20"
              style={{
                width: `${a.depth || 50}%`,
                backgroundColor: '#FF5A4E',
              }}
            />
            <span className="font-bold text-[#FF5A4E] tabular-nums">{a.price}</span>
            <span className="tabular-nums opacity-90 z-10">{a.size}</span>
            <span className="text-xs opacity-50 z-10">{a.depth || 50}%</span>
          </div>
        ))}
      </div>

      <div
        className="my-1.5 flex items-center justify-between rounded px-3 py-1.5 text-xs font-bold uppercase tracking-wider"
        style={{
          backgroundColor: 'rgba(255, 178, 26, 0.12)',
          color: '#FFB21A',
          border: '1px solid rgba(255, 178, 26, 0.25)',
        }}
      >
        <span>MID: {mid}</span>
        <span>SPREAD: {spread}</span>
      </div>

      <div className="flex flex-col gap-1.5">
        {bids.map((b) => (
          <div
            key={`bid-${b.price}`}
            className="relative flex items-center justify-between text-sm py-0.5"
          >
            <div
              className="absolute right-0 top-0 bottom-0 rounded opacity-20"
              style={{
                width: `${b.depth || 50}%`,
                backgroundColor: '#56D08B',
              }}
            />
            <span className="font-bold text-[#56D08B] tabular-nums">{b.price}</span>
            <span className="tabular-nums opacity-90 z-10">{b.size}</span>
            <span className="text-xs opacity-50 z-10">{b.depth || 50}%</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const SonarRadar: React.FC<{
  targets?: { label: string; r: number; angle: number; status?: string }[];
  size?: number;
  accent?: string;
}> = ({
  targets = [
    { label: 'NODE-ALPHA', r: 0.45, angle: 45, status: 'LOCKED' },
    { label: 'RELAY-BETA', r: 0.75, angle: 160, status: 'SIGNAL' },
    { label: 'CLUSTER-GAMMA', r: 0.6, angle: 290, status: 'TRACKING' },
  ],
  size = 460,
  accent = 'var(--osd-accent, #38bdf8)',
}) => {
  const live = useIsActivePage();
  const radius = size / 2;

  return (
    <div
      className="relative flex items-center justify-center rounded-full border overflow-hidden font-mono"
      style={{
        width: size,
        height: size,
        backgroundColor: '#070a10',
        borderColor: 'rgba(255,255,255,0.14)',
        boxShadow: '0 0 40px rgba(0,0,0,0.8), inset 0 0 30px rgba(0,0,0,0.9)',
      }}
    >
      {[0.25, 0.5, 0.75, 1].map((pct) => (
        <div
          key={`ring-${pct}`}
          className="absolute rounded-full border pointer-events-none"
          style={{
            width: size * pct,
            height: size * pct,
            borderColor: pct === 1 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)',
            borderStyle: pct === 1 ? 'solid' : 'dashed',
          }}
        />
      ))}

      <div
        className="absolute w-full h-[1px]"
        style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
      />
      <div
        className="absolute h-full w-[1px]"
        style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
      />

      <div
        className="absolute inset-0 rounded-full pointer-events-none"
        style={{
          background: `conic-gradient(from 0deg, transparent 0deg, transparent 270deg, ${accent}33 345deg, ${accent}88 360deg)`,
          animation: live ? 'os-radar-sweep 4s linear infinite' : 'none',
        }}
      />

      <div
        className="absolute size-4 rounded-full"
        style={{
          backgroundColor: accent,
          boxShadow: `0 0 12px ${accent}`,
        }}
      />
      {live && (
        <div
          className="absolute size-4 rounded-full pointer-events-none"
          style={{
            border: `2px solid ${accent}`,
            animation: 'os-radar-ripple 2s cubic-bezier(0.1, 0.7, 0.3, 1) infinite',
          }}
        />
      )}

      {targets.map((t) => {
        const rad = (t.angle * Math.PI) / 180;
        const dist = t.r * (radius - 30);
        const x = radius + dist * Math.cos(rad);
        const y = radius + dist * Math.sin(rad);

        return (
          <div
            key={t.label}
            className="absolute flex items-center gap-1.5 transform -translate-x-1/2 -translate-y-1/2 z-10"
            style={{ left: x, top: y }}
          >
            <div
              className="size-2.5 rounded-full"
              style={{
                backgroundColor: accent,
                boxShadow: `0 0 8px ${accent}`,
              }}
            />
            <div className="flex flex-col bg-black/80 backdrop-blur-sm px-1.5 py-0.5 rounded border border-white/10 text-[10px] leading-tight">
              <span className="font-bold tracking-wider">{t.label}</span>
              {t.status && <span className="opacity-60 text-[8px]">{t.status}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const WaveformVisualizer: React.FC<{
  bars?: number[];
  accent?: string;
  height?: number;
}> = ({
  bars = [15, 30, 45, 65, 80, 95, 75, 60, 40, 85, 90, 70, 50, 65, 80, 95, 60, 40, 30, 20],
  accent = 'var(--osd-accent, #10b981)',
  height = 180,
}) => {
  const live = useIsActivePage();

  return (
    <div
      className="flex items-end justify-center gap-2 rounded-xl border p-8 w-full max-w-4xl"
      style={{
        height,
        backgroundColor: 'rgba(10,12,16,0.85)',
        borderColor: 'rgba(255,255,255,0.1)',
      }}
    >
      {bars
        .map((h, idx) => ({
          h,
          slot: `bar-slot-${idx}-${h}`,
          barHeight: Math.max(12, (h / 100) * (height - 60)),
          delay: (idx % 8) * 80,
          duration: 800 + (idx % 5) * 150,
        }))
        .map((b) => (
          <div
            key={b.slot}
            className="relative flex-1 flex flex-col justify-end items-center rounded-t overflow-visible"
            style={{ height: '100%' }}
          >
            <div
              className="w-full rounded-t transition-all"
              style={{
                height: `${b.barHeight}px`,
                backgroundColor: `${accent}40`,
                borderTop: `2px solid ${accent}`,
                boxShadow: `0 0 10px ${accent}40`,
                animation: live
                  ? `os-wave-bounce ${b.duration}ms ease-in-out infinite alternate ${b.delay}ms`
                  : 'none',
                transformOrigin: 'bottom',
              }}
            />
          </div>
        ))}
    </div>
  );
};

export const PipelineFlow: React.FC<{
  nodes?: { label: string; desc?: string; latency?: string; status?: string }[];
  accent?: string;
}> = ({
  nodes = [
    { label: 'INGEST', desc: 'Edge Proxy', latency: '0.2ms', status: 'READY' },
    { label: 'RESOLVE', desc: 'Route Cache', latency: '0.5ms', status: 'ACTIVE' },
    { label: 'MATCH', desc: 'Core Engine', latency: '1.2ms', status: 'MATCHING' },
    { label: 'LEDGER', desc: 'Global Raft', latency: '0.8ms', status: 'SYNCED' },
  ],
  accent = 'var(--osd-accent, #3b82f6)',
}) => {
  const live = useIsActivePage();

  return (
    <div className="flex items-center justify-between w-full max-w-5xl gap-4 font-mono">
      {nodes.map((node, i) => (
        <Fragment key={node.label}>
          <div
            className="flex-1 rounded-xl border p-5 flex flex-col gap-2 relative overflow-hidden"
            style={{
              backgroundColor: '#0f1117',
              borderColor: 'rgba(255,255,255,0.12)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wider" style={{ color: accent }}>
                {`0${i + 1} // NODE`}
              </span>
              {node.status && (
                <span
                  className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: `${accent}20`,
                    color: accent,
                    border: `1px solid ${accent}40`,
                  }}
                >
                  {node.status}
                </span>
              )}
            </div>
            <h4 className="text-xl font-bold tracking-tight">{node.label}</h4>
            {node.desc && <p className="text-xs opacity-70">{node.desc}</p>}
            {node.latency && (
              <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-xs font-bold tabular-nums">
                <span className="opacity-50">LATENCY</span>
                <span style={{ color: accent }}>{node.latency}</span>
              </div>
            )}
          </div>

          {i < nodes.length - 1 && (
            <div className="relative flex items-center justify-center w-12 shrink-0">
              <svg
                role="img"
                aria-label="Pipeline Flow Line"
                width="48"
                height="24"
                viewBox="0 0 48 24"
                className="overflow-visible"
              >
                <title>Pipeline Flow Line</title>
                <line
                  x1="0"
                  y1="12"
                  x2="48"
                  y2="12"
                  stroke={accent}
                  strokeWidth="2"
                  strokeDasharray="4 4"
                  style={{
                    animation: live ? 'os-flow-dash 1s linear infinite' : 'none',
                  }}
                />
              </svg>
            </div>
          )}
        </Fragment>
      ))}
    </div>
  );
};

export const ProgressGauge: React.FC<{
  value?: number;
  max?: number;
  unit?: string;
  label?: string;
  accent?: string;
  size?: number;
}> = ({
  value = 88.4,
  max = 100,
  unit = '%',
  label = 'SYSTEM VELOCITY',
  accent = 'var(--osd-accent, #ffb21a)',
  size = 360,
}) => {
  const live = useIsActivePage();
  const radius = size * 0.38;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;
  const arcLength = circumference * 0.75;
  const pct = Math.min(1, Math.max(0, value / max));
  const strokeDashoffset = arcLength * (1 - pct);

  return (
    <div
      className="relative flex flex-col items-center justify-center font-mono"
      style={{ width: size, height: size }}
    >
      <svg
        role="img"
        aria-label="Progress Gauge"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible transform -rotate-225"
      >
        <title>{label}</title>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={strokeWidth}
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeLinecap="round"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={accent}
          strokeWidth={strokeWidth}
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeDashoffset={live ? strokeDashoffset : arcLength}
          strokeLinecap="round"
          style={{
            transition: 'stroke-dashoffset 1.4s cubic-bezier(0.2, 0.8, 0.2, 1)',
            filter: `drop-shadow(0 0 12px ${accent}66)`,
          }}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-xs font-bold tracking-widest opacity-60 uppercase mb-1">{label}</span>
        <div className="flex items-baseline gap-1">
          <span className="text-5xl font-black tabular-nums tracking-tight">{value}</span>
          <span className="text-2xl font-bold opacity-75">{unit}</span>
        </div>
        <span
          className="mt-2 text-xs font-bold px-2 py-0.5 rounded border"
          style={{
            backgroundColor: `${accent}15`,
            borderColor: `${accent}33`,
            color: accent,
          }}
        >
          TARGET: {max}
          {unit}
        </span>
      </div>
    </div>
  );
};

export const MatrixStream: React.FC<{
  columns?: string[][];
  accent?: string;
}> = ({
  columns = [
    ['0x8F4A', 'SYNC_OK', '74.2μs', '00101', 'ACK', 'HASH_9B'],
    ['0xA2C1', 'MATCHED', '12.8μs', '11010', 'LOCK', 'HASH_3C'],
    ['0x4E7D', 'VERIFY', '34.5μs', '01110', 'CONF', 'HASH_7A'],
    ['0x1F9E', 'CLEARED', '08.1μs', '10101', 'AUTH', 'HASH_2F'],
    ['0x9B3D', 'ACTIVE', '22.4μs', '11100', 'EXEC', 'HASH_8D'],
  ],
  accent = 'var(--osd-accent, #10b981)',
}) => {
  const live = useIsActivePage();

  return (
    <div
      className="grid grid-cols-5 gap-4 rounded-xl border p-6 font-mono w-full max-w-4xl overflow-hidden"
      style={{
        backgroundColor: '#06080d',
        borderColor: 'rgba(255,255,255,0.1)',
      }}
    >
      {columns
        .map((col, cIdx) => ({
          port: `PORT.0${cIdx + 1}`,
          cIdx,
          items: col.map((item, rIdx) => ({
            item,
            slot: `val-${cIdx}-${rIdx}-${item}`,
            isFirst: rIdx === 0,
            isSecond: rIdx === 1,
            isBold: rIdx < 2,
          })),
        }))
        .map((col) => (
          <div
            key={col.port}
            className="flex flex-col gap-2 text-xs"
            style={{
              animation: live
                ? `os-float-y ${3 + (col.cIdx % 3)}s ease-in-out infinite alternate ${col.cIdx * 120}ms`
                : 'none',
            }}
          >
            <span
              className="text-[10px] font-bold pb-2 border-b border-white/10"
              style={{ color: accent }}
            >
              {col.port}
            </span>
            {col.items.map((it) => (
              <span
                key={it.slot}
                className="py-0.5 tabular-nums transition-opacity"
                style={{
                  color: it.isFirst ? '#ffffff' : it.isSecond ? accent : 'rgba(255,255,255,0.5)',
                  fontWeight: it.isBold ? 700 : 400,
                }}
              >
                {it.item}
              </span>
            ))}
          </div>
        ))}
    </div>
  );
};

export const CustomContentRenderer: React.FC<{
  page: SlidePage;
}> = ({ page }) => {
  if (page.jsx) {
    return (
      <div
        className="custom-canvas relative w-full h-full overflow-hidden flex flex-col justify-center"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: intentional author/agent custom markup
        dangerouslySetInnerHTML={{ __html: page.jsx }}
      />
    );
  }

  if (page.elements && Array.isArray(page.elements)) {
    const renderElement = (el: Record<string, unknown>, key: string): React.ReactNode => {
      const Tag = (
        typeof el.tag === 'string' ? el.tag : 'div'
      ) as keyof React.JSX.IntrinsicElements;
      const children = Array.isArray(el.children)
        ? (el.children as Record<string, unknown>[]).map((child, idx) =>
            renderElement(child, `${key}-${idx}`),
          )
        : (el.content as string) || null;

      return (
        <Tag key={key} className={el.className as string} style={el.style as React.CSSProperties}>
          {children}
        </Tag>
      );
    };

    const rootSlots = page.elements.map((el, idx) => ({ el, slot: `el-root-${idx}` }));

    return (
      <div className="custom-canvas relative w-full h-full overflow-hidden flex flex-col justify-center">
        {rootSlots.map((item) => renderElement(item.el, item.slot))}
      </div>
    );
  }

  return null;
};

// Layout pages carry their animations as data, keyed by the column each field
// is tagged with; they are set before the page's animation timeline scans.
function usePageAnimations(
  rootRef: React.RefObject<HTMLDivElement | null>,
  line: number,
  animations: Record<string, string> | undefined,
) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    for (const el of root.querySelectorAll<HTMLElement>('[data-slide-loc]')) {
      const [l, column] = (el.getAttribute('data-slide-loc') ?? '').split(':');
      if (Number(l) !== line) continue;
      const value = animations?.[column];
      if (value) {
        if (el.getAttribute('data-animate') !== value) el.setAttribute('data-animate', value);
      } else if (el.hasAttribute('data-animate')) el.removeAttribute('data-animate');
    }
  }, [rootRef, line, animations]);
}

export function renderDynamicDeck(deck: SlideDeck): SlideModule {
  const palette = deck.design?.palette || {
    bg: '#0a0a0b',
    text: '#f4f4f5',
    accent: '#3b82f6',
    muted: '#71717a',
    surface: '#18181b',
    border: '#27272a',
  };

  const deckTransition = resolvePresetOrCustom(deck.transition);
  const fontHref = buildGoogleFontsUrl(deck.design?.fonts, deck.googleFonts, deck.fontUrl);

  const pages = (deck.pages || []).map((page, pageIndex) => {
    const pageTransition = resolvePresetOrCustom(page.transition) || deckTransition;

    const PageComponent: React.FC & { transition?: SlideTransition } = () => {
      const live = useIsActivePage();
      const rootRef = useRef<HTMLDivElement>(null);
      usePageAnimations(rootRef, pageIndex + 1, page.animations);
      if (deck.composer && isTextLayout(page.layout)) {
        return (
          <div
            ref={rootRef}
            className={`mx-root ${live ? 'mx-live' : ''} relative h-full w-full overflow-hidden`}
            data-osd-sample={page.sample ? '' : undefined}
            style={{
              backgroundColor: palette.bg,
              color: palette.text,
              fontFamily: deck.design?.fonts?.body || 'system-ui, sans-serif',
              ['--osd-font-display' as string]: deck.design?.fonts?.display,
              ['--osd-font-body' as string]: deck.design?.fonts?.body,
              ...page.customStyles,
            }}
          >
            {fontHref && <link rel="stylesheet" href={fontHref} />}
            <style>{`${BASE_ANIMATION_CSS}\n${deck.customCss || ''}\n${page.customCss || ''}`}</style>
            <ComposedPage deck={deck} page={page} pageIndex={pageIndex} />
          </div>
        );
      }
      return (
        <div
          ref={rootRef}
          className={`mx-root ${live ? 'mx-live' : ''} relative flex h-full w-full flex-col justify-between overflow-hidden p-24`}
          style={{
            backgroundColor: palette.bg,
            color: palette.text,
            fontFamily: deck.design?.fonts?.body || 'system-ui, sans-serif',
            ...page.customStyles,
          }}
        >
          {fontHref && <link rel="stylesheet" href={fontHref} />}
          <style>{`${BASE_ANIMATION_CSS}\n${deck.customCss || ''}\n${page.customCss || ''}`}</style>

          {renderPageContent(page, palette, pageIndex, deck.design)}

          {page.tickerItems && page.layout !== 'ticker-tape' && (
            <div className="mt-auto pt-4 -mx-24 -mb-16">
              <TickerTape items={page.tickerItems} accent={palette.accent} />
            </div>
          )}

          {/* Slide Footer */}
          <div className="flex items-center justify-between text-xs tracking-wider opacity-40">
            <span className="font-medium uppercase">{deck.meta?.title || deck.id}</span>
            <span className="font-mono">{pageIndex + 1}</span>
          </div>
        </div>
      );
    };

    PageComponent.displayName = `SlidePage_${pageIndex + 1}`;
    PageComponent.transition = pageTransition;
    return PageComponent;
  });

  return {
    default: pages,
    meta: deck.meta,
    design: deck.design,
    notes: deck.pages?.map((p) => p.notes),
    transition: deckTransition,
  };
}

function renderPageContent(
  page: SlidePage,
  palette: DesignSystem['palette'],
  pageIndex: number,
  design?: DesignSystem,
): React.ReactNode {
  const layout =
    page.layout === 'section' || page.layout === 'statement' ? 'cover' : page.layout || 'cover';
  const line = pageIndex + 1;
  const displayFont = design?.fonts?.display ? 'var(--osd-font-display)' : undefined;
  const bodyFont = design?.fonts?.body ? 'var(--osd-font-body)' : undefined;

  switch (layout) {
    case 'cover':
      return (
        <div className="my-auto flex flex-col items-start gap-6 max-w-4xl">
          {page.badge && (
            <span
              data-slide-loc={`${line}:3`}
              data-osd-morph="badge"
              className="rounded-full px-4 py-1.5 text-xs font-semibold uppercase tracking-widest"
              style={{
                backgroundColor: `${palette.accent}20`,
                color: palette.accent,
                border: `1px solid ${palette.accent}40`,
              }}
            >
              {page.badge}
            </span>
          )}
          <h1
            data-slide-loc={`${line}:1`}
            data-osd-morph="title"
            className="text-7xl font-extrabold tracking-tight leading-[1.08]"
            style={{ color: palette.text, fontFamily: displayFont }}
          >
            {page.title || 'Untitled Slide'}
          </h1>
          {page.subtitle && (
            <p
              data-slide-loc={`${line}:2`}
              className="text-2xl font-normal leading-relaxed opacity-80 max-w-2xl"
              style={{ color: palette.text, fontFamily: bodyFont }}
            >
              {page.subtitle}
            </p>
          )}
        </div>
      );

    case 'headline-bullets':
      return (
        <div className="my-auto flex flex-col gap-10 max-w-5xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest mb-3 block"
                style={{ color: palette.accent }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-5xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-3 text-xl opacity-75"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-4">
            {page.stepped ? (
              <Steps>
                {(page.points || []).map((point, i) => (
                  <Step key={point}>
                    <div
                      className="flex items-start gap-4 rounded-xl p-5 border"
                      style={{
                        backgroundColor: 'rgba(255,255,255,0.03)',
                        borderColor: 'rgba(255,255,255,0.08)',
                      }}
                    >
                      <span
                        className="mt-1 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                        style={{ backgroundColor: palette.accent, color: '#000' }}
                      >
                        {i + 1}
                      </span>
                      <span
                        data-slide-loc={`${line}:${10 + i}`}
                        className="text-xl leading-relaxed"
                        style={{ fontFamily: bodyFont }}
                      >
                        {point}
                      </span>
                    </div>
                  </Step>
                ))}
              </Steps>
            ) : (
              (page.points || []).map((point, i) => (
                <div
                  key={point}
                  className="flex items-start gap-4 rounded-xl p-5 border"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    borderColor: 'rgba(255,255,255,0.08)',
                  }}
                >
                  <span
                    className="mt-1 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                    style={{ backgroundColor: palette.accent, color: '#000' }}
                  >
                    {i + 1}
                  </span>
                  <span
                    data-slide-loc={`${line}:${10 + i}`}
                    className="text-xl leading-relaxed"
                    style={{ fontFamily: bodyFont }}
                  >
                    {point}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      );

    case 'big-stat':
      return (
        <div className="my-auto flex flex-col items-center text-center gap-6 max-w-4xl mx-auto">
          {page.badge && (
            <span
              data-slide-loc={`${line}:3`}
              data-osd-morph="badge"
              className="text-xs font-semibold uppercase tracking-widest"
              style={{ color: palette.accent }}
            >
              {page.badge}
            </span>
          )}
          <h2
            data-slide-loc={`${line}:1`}
            data-osd-morph="title"
            className="text-4xl font-bold tracking-tight"
            style={{ fontFamily: displayFont }}
          >
            {page.title}
          </h2>
          <div
            data-slide-loc={`${line}:20`}
            className="text-[140px] font-black leading-none tracking-tight my-4 font-mono select-none"
            style={{ color: palette.accent, fontFamily: displayFont || 'monospace' }}
          >
            <Odo value={page.stat || '10x'} />
          </div>
          {page.statLabel && (
            <div
              data-slide-loc={`${line}:21`}
              className="text-2xl font-semibold tracking-wide uppercase opacity-90"
              style={{ fontFamily: bodyFont }}
            >
              {page.statLabel}
            </div>
          )}
          {page.statContext && (
            <p
              data-slide-loc={`${line}:22`}
              className="text-lg opacity-70 max-w-xl"
              style={{ fontFamily: bodyFont }}
            >
              {page.statContext}
            </p>
          )}
        </div>
      );

    case 'split-columns':
      return (
        <div className="my-auto flex flex-col gap-8 w-full max-w-6xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest mb-2 block"
                style={{ color: palette.accent }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-8">
            {(page.columns || []).map((col, colIdx) => (
              <div
                key={col.title}
                className="rounded-2xl p-8 border flex flex-col gap-4"
                style={{
                  backgroundColor: 'rgba(255,255,255,0.03)',
                  borderColor: 'rgba(255,255,255,0.08)',
                }}
              >
                <h3
                  data-slide-loc={`${line}:${55 + colIdx}`}
                  className="text-2xl font-bold"
                  style={{ fontFamily: displayFont }}
                >
                  {col.title}
                </h3>
                <ul className="flex flex-col gap-3">
                  {page.stepped ? (
                    <Steps>
                      {(col.items || []).map((item, itemIdx) => (
                        <Step key={item}>
                          <li className="flex items-center gap-2.5 text-lg opacity-85">
                            <span
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: palette.accent }}
                            />
                            <span
                              data-slide-loc={`${line}:${60 + colIdx * 10 + itemIdx}`}
                              style={{ fontFamily: bodyFont }}
                            >
                              {item}
                            </span>
                          </li>
                        </Step>
                      ))}
                    </Steps>
                  ) : (
                    (col.items || []).map((item, itemIdx) => (
                      <li key={item} className="flex items-center gap-2.5 text-lg opacity-85">
                        <span
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                        <span
                          data-slide-loc={`${line}:${60 + colIdx * 10 + itemIdx}`}
                          style={{ fontFamily: bodyFont }}
                        >
                          {item}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            ))}
          </div>
        </div>
      );

    case 'cards-grid':
      return (
        <div className="my-auto flex flex-col gap-8 w-full max-w-6xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest mb-2 block"
                style={{ color: palette.accent }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-2 text-lg opacity-75"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-6">
            {page.stepped ? (
              <Steps>
                {(page.cards || []).map((card, i) => (
                  <Step key={card.title}>
                    <div
                      className="rounded-2xl p-7 border flex flex-col justify-between gap-4 h-full"
                      style={{
                        backgroundColor: 'rgba(255,255,255,0.03)',
                        borderColor: 'rgba(255,255,255,0.08)',
                      }}
                    >
                      <div>
                        {card.badge && (
                          <span
                            data-slide-loc={`${line}:${35 + i}`}
                            className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-3 inline-block"
                            style={{
                              backgroundColor: `${palette.accent}20`,
                              color: palette.accent,
                            }}
                          >
                            {card.badge}
                          </span>
                        )}
                        <h3
                          data-slide-loc={`${line}:${40 + i}`}
                          className="text-xl font-bold"
                          style={{ fontFamily: displayFont }}
                        >
                          {card.title}
                        </h3>
                        <p
                          data-slide-loc={`${line}:${50 + i}`}
                          className="mt-2 text-sm leading-relaxed opacity-75"
                          style={{ fontFamily: bodyFont }}
                        >
                          {card.desc}
                        </p>
                      </div>
                    </div>
                  </Step>
                ))}
              </Steps>
            ) : (
              (page.cards || []).map((card, i) => (
                <div
                  key={card.title}
                  className="rounded-2xl p-7 border flex flex-col justify-between gap-4"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    borderColor: 'rgba(255,255,255,0.08)',
                  }}
                >
                  <div>
                    {card.badge && (
                      <span
                        data-slide-loc={`${line}:${35 + i}`}
                        className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-3 inline-block"
                        style={{
                          backgroundColor: `${palette.accent}20`,
                          color: palette.accent,
                        }}
                      >
                        {card.badge}
                      </span>
                    )}
                    <h3
                      data-slide-loc={`${line}:${40 + i}`}
                      className="text-xl font-bold"
                      style={{ fontFamily: displayFont }}
                    >
                      {card.title}
                    </h3>
                    <p
                      data-slide-loc={`${line}:${50 + i}`}
                      className="mt-2 text-sm leading-relaxed opacity-75"
                      style={{ fontFamily: bodyFont }}
                    >
                      {card.desc}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      );

    case 'timeline':
      return (
        <div className="my-auto flex flex-col gap-8 w-full max-w-6xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest mb-2 block"
                style={{ color: palette.accent }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-2 text-lg opacity-75"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>
          <div className="grid grid-cols-4 gap-6 relative">
            {page.stepped ? (
              <Steps>
                {(page.timeline || []).map((step, i) => (
                  <Step key={step.title || i}>
                    <div
                      className="rounded-2xl p-6 border flex flex-col gap-3 relative h-full"
                      style={{
                        backgroundColor: 'rgba(255,255,255,0.03)',
                        borderColor: 'rgba(255,255,255,0.08)',
                      }}
                    >
                      <div
                        data-slide-loc={`${line}:${90 + i}`}
                        className="font-mono text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded w-fit"
                        style={{
                          backgroundColor: `${palette.accent}20`,
                          color: palette.accent,
                        }}
                      >
                        {step.step || `Phase ${i + 1}`}
                      </div>
                      <h3
                        data-slide-loc={`${line}:${100 + i}`}
                        className="text-xl font-bold"
                        style={{ fontFamily: displayFont }}
                      >
                        {step.title}
                      </h3>
                      <p
                        data-slide-loc={`${line}:${110 + i}`}
                        className="text-sm opacity-75 leading-relaxed"
                        style={{ fontFamily: bodyFont }}
                      >
                        {step.desc}
                      </p>
                    </div>
                  </Step>
                ))}
              </Steps>
            ) : (
              (page.timeline || []).map((step, i) => (
                <div
                  key={step.title || i}
                  className="rounded-2xl p-6 border flex flex-col gap-3 relative"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    borderColor: 'rgba(255,255,255,0.08)',
                  }}
                >
                  <div
                    data-slide-loc={`${line}:${90 + i}`}
                    className="font-mono text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded w-fit"
                    style={{
                      backgroundColor: `${palette.accent}20`,
                      color: palette.accent,
                    }}
                  >
                    {step.step || `Phase ${i + 1}`}
                  </div>
                  <h3
                    data-slide-loc={`${line}:${100 + i}`}
                    className="text-xl font-bold"
                    style={{ fontFamily: displayFont }}
                  >
                    {step.title}
                  </h3>
                  <p
                    data-slide-loc={`${line}:${110 + i}`}
                    className="text-sm opacity-75 leading-relaxed"
                    style={{ fontFamily: bodyFont }}
                  >
                    {step.desc}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      );

    case 'quote':
      return (
        <div className="my-auto flex flex-col items-center text-center gap-8 max-w-4xl mx-auto">
          <span
            className="text-7xl font-serif leading-none opacity-40 select-none"
            style={{ color: palette.accent }}
          >
            &ldquo;
          </span>
          <blockquote
            data-slide-loc={`${line}:30`}
            className="text-4xl font-light italic leading-snug tracking-tight"
            style={{ fontFamily: displayFont }}
          >
            {page.quote}
          </blockquote>
          {(page.author || page.authorTitle) && (
            <div className="flex flex-col items-center gap-1">
              {page.author && (
                <div
                  data-slide-loc={`${line}:31`}
                  className="text-xl font-semibold"
                  style={{ fontFamily: bodyFont }}
                >
                  {page.author}
                </div>
              )}
              {page.authorTitle && (
                <div
                  data-slide-loc={`${line}:32`}
                  className="text-sm opacity-60 uppercase tracking-widest"
                  style={{ fontFamily: bodyFont }}
                >
                  {page.authorTitle}
                </div>
              )}
            </div>
          )}
        </div>
      );

    case 'code':
      return (
        <div className="my-auto flex flex-col gap-6 w-full max-w-5xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest mb-2 block"
                style={{ color: palette.accent }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
          </div>
          <div
            className="rounded-xl border p-6 font-mono text-base overflow-x-auto"
            style={{
              backgroundColor: '#050507',
              borderColor: 'rgba(255,255,255,0.1)',
            }}
          >
            <pre>
              <code data-slide-loc={`${line}:80`}>
                <Type text={page.code || '// No code provided'} />
              </code>
            </pre>
          </div>
        </div>
      );

    case 'animated-chart':
      return (
        <div className="my-auto flex flex-col gap-8 w-full max-w-6xl">
          <div className="flex items-start justify-between">
            <div className="flex flex-col gap-2">
              {page.badge && (
                <span
                  data-slide-loc={`${line}:3`}
                  data-osd-morph="badge"
                  className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit"
                  style={{
                    color: palette.accent,
                    borderColor: `${palette.accent}33`,
                    backgroundColor: `${palette.accent}14`,
                  }}
                >
                  {page.badge}
                </span>
              )}
              <h2
                data-slide-loc={`${line}:1`}
                data-osd-morph="title"
                className="text-5xl font-bold tracking-tight"
                style={{ fontFamily: displayFont }}
              >
                {page.title}
              </h2>
              {page.subtitle && (
                <p
                  data-slide-loc={`${line}:2`}
                  className="text-lg opacity-75 max-w-2xl"
                  style={{ fontFamily: bodyFont }}
                >
                  {page.subtitle}
                </p>
              )}
            </div>

            {(page.chartValue || page.stat) && (
              <div className="flex flex-col items-end text-right">
                <span className="text-xs font-bold uppercase tracking-wider opacity-60">
                  {page.chartLabel || page.statLabel || 'Current Metric'}
                </span>
                <span
                  className="text-5xl font-black font-mono tracking-tight tabular-nums"
                  style={{ color: palette.accent }}
                >
                  <Odo value={page.chartValue || page.stat || '0'} />
                </span>
                {page.chartDelta && (
                  <span className="text-sm font-bold text-[#56D08B] tabular-nums mt-1">
                    {page.chartDelta}
                  </span>
                )}
              </div>
            )}
          </div>

          <div
            className="rounded-2xl border p-6 flex flex-col items-center justify-center relative overflow-hidden"
            style={{
              backgroundColor: 'rgba(255,255,255,0.02)',
              borderColor: 'rgba(255,255,255,0.08)',
            }}
          >
            <TraceChart data={page.chartData} color={palette.accent} width={1000} height={320} />
            {page.chartContext && (
              <p
                data-slide-loc={`${line}:22`}
                className="text-sm opacity-60 font-mono mt-4 text-center"
                style={{ fontFamily: bodyFont }}
              >
                {page.chartContext}
              </p>
            )}
          </div>
        </div>
      );

    case 'ticker-tape':
      return (
        <div className="my-auto flex flex-col gap-10 w-full max-w-6xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit block mb-3"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-5xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-3 text-xl opacity-75 max-w-3xl"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <div
            className="rounded-xl overflow-hidden border"
            style={{ borderColor: 'rgba(255,255,255,0.1)' }}
          >
            <TickerTape items={page.tickerItems} accent={palette.accent} speedSec={35} />
          </div>

          {page.cards && page.cards.length > 0 && (
            <div className="grid grid-cols-3 gap-6">
              {page.cards.map((c) => (
                <div
                  key={c.title || c.badge || c.desc}
                  className="rounded-xl border p-5 flex flex-col gap-2"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    borderColor: 'rgba(255,255,255,0.08)',
                  }}
                >
                  <span
                    className="text-xs font-bold font-mono tracking-wider"
                    style={{ color: palette.accent }}
                  >
                    {c.badge || 'METRIC'}
                  </span>
                  <h3 className="text-xl font-bold" style={{ fontFamily: displayFont }}>
                    {c.title}
                  </h3>
                  <p className="text-sm opacity-75 leading-relaxed">{c.desc}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      );

    case 'split-flap':
      return (
        <div className="my-auto flex flex-col gap-8 w-full max-w-5xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit block mb-2"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-5xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-2 text-xl opacity-75"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <FlapBoard rows={page.flapRows} accent={palette.accent} />
        </div>
      );

    case 'orderbook':
      return (
        <div className="my-auto flex flex-col gap-6 w-full max-w-6xl">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit block mb-2"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-1 text-lg opacity-75"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <div className="flex items-center justify-center">
            <OrderBookLadder
              bids={page.ladder?.bids}
              asks={page.ladder?.asks}
              mid={page.ladder?.mid}
              spread={page.ladder?.spread}
            />
          </div>
        </div>
      );

    case 'radar':
      return (
        <div className="my-auto flex flex-col items-center gap-6 w-full max-w-5xl mx-auto">
          <div className="text-center">
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit mx-auto block mb-2"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-1 text-lg opacity-75 max-w-2xl mx-auto"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <SonarRadar targets={page.radarTargets} accent={palette.accent} />
        </div>
      );

    case 'waveform':
      return (
        <div className="my-auto flex flex-col items-center gap-8 w-full max-w-5xl mx-auto">
          <div className="text-center">
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit mx-auto block mb-2"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-1 text-lg opacity-75 max-w-2xl mx-auto"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <WaveformVisualizer bars={page.waveformBars} accent={palette.accent} />
        </div>
      );

    case 'pipeline':
      return (
        <div className="my-auto flex flex-col gap-10 w-full max-w-6xl mx-auto">
          <div>
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit block mb-2"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-1 text-lg opacity-75"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <PipelineFlow nodes={page.pipelineNodes} accent={palette.accent} />
        </div>
      );

    case 'gauge':
      return (
        <div className="my-auto flex flex-col items-center gap-6 w-full max-w-4xl mx-auto">
          <div className="text-center">
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit mx-auto block mb-2"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-1 text-lg opacity-75 max-w-xl mx-auto"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <ProgressGauge
            value={page.gaugeValue}
            max={page.gaugeMax}
            unit={page.gaugeUnit}
            label={page.statLabel}
            accent={palette.accent}
          />
        </div>
      );

    case 'matrix':
      return (
        <div className="my-auto flex flex-col items-center gap-8 w-full max-w-5xl mx-auto">
          <div className="text-center">
            {page.badge && (
              <span
                data-slide-loc={`${line}:3`}
                data-osd-morph="badge"
                className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit mx-auto block mb-2"
                style={{
                  color: palette.accent,
                  borderColor: `${palette.accent}33`,
                  backgroundColor: `${palette.accent}14`,
                }}
              >
                {page.badge}
              </span>
            )}
            <h2
              data-slide-loc={`${line}:1`}
              data-osd-morph="title"
              className="text-4xl font-bold tracking-tight"
              style={{ fontFamily: displayFont }}
            >
              {page.title}
            </h2>
            {page.subtitle && (
              <p
                data-slide-loc={`${line}:2`}
                className="mt-1 text-lg opacity-75 max-w-2xl mx-auto"
                style={{ fontFamily: bodyFont }}
              >
                {page.subtitle}
              </p>
            )}
          </div>

          <MatrixStream columns={page.matrixColumns} accent={palette.accent} />
        </div>
      );

    case 'custom-jsx':
      return (
        <div className="my-auto flex flex-col gap-6 w-full h-full">
          {(page.title || page.badge) && (
            <div>
              {page.badge && (
                <span
                  data-slide-loc={`${line}:3`}
                  data-osd-morph="badge"
                  className="text-xs font-semibold uppercase tracking-widest px-3 py-1 rounded-full border w-fit block mb-2"
                  style={{
                    color: palette.accent,
                    borderColor: `${palette.accent}33`,
                    backgroundColor: `${palette.accent}14`,
                  }}
                >
                  {page.badge}
                </span>
              )}
              {page.title && (
                <h2
                  data-slide-loc={`${line}:1`}
                  data-osd-morph="title"
                  className="text-4xl font-bold tracking-tight"
                  style={{ fontFamily: displayFont }}
                >
                  {page.title}
                </h2>
              )}
              {page.subtitle && (
                <p
                  data-slide-loc={`${line}:2`}
                  className="mt-1 text-lg opacity-75"
                  style={{ fontFamily: bodyFont }}
                >
                  {page.subtitle}
                </p>
              )}
            </div>
          )}

          <div className="flex-1 flex flex-col justify-center overflow-hidden">
            <CustomContentRenderer page={page} />
          </div>
        </div>
      );

    default:
      return (
        <div className="my-auto flex flex-col gap-4">
          <h2
            data-slide-loc={`${line}:1`}
            className="text-4xl font-bold"
            style={{ fontFamily: displayFont }}
          >
            {page.title || 'Slide'}
          </h2>
          {page.subtitle && (
            <p
              data-slide-loc={`${line}:2`}
              className="text-xl opacity-75"
              style={{ fontFamily: bodyFont }}
            >
              {page.subtitle}
            </p>
          )}
        </div>
      );
  }
}
