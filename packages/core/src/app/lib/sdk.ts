import type { ComponentType } from 'react';
import type { DeckComposer } from './compose/compose.ts';
import type { DesignSystem } from './design.ts';
import type { SlideTransition } from './transition.ts';

export type { DesignSystem };

export type Page = ComponentType & { transition?: SlideTransition };

export type SlideMeta = {
  title?: string;
  theme?: string;
  template?: string;
  /** ISO 8601 timestamp. Set once at scaffold time; used to sort the slide list. */
  createdAt?: string;
};

export type SlidePage = {
  id?: string;
  name?: string;
  layout?:
    | 'cover'
    | 'section'
    | 'statement'
    | 'headline-bullets'
    | 'big-stat'
    | 'split-columns'
    | 'cards-grid'
    | 'quote'
    | 'timeline'
    | 'code'
    | 'animated-chart'
    | 'ticker-tape'
    | 'split-flap'
    | 'orderbook'
    | 'radar'
    | 'waveform'
    | 'pipeline'
    | 'gauge'
    | 'matrix'
    | 'custom-jsx';
  title?: string;
  subtitle?: string;
  badge?: string;
  points?: string[];
  stat?: string;
  statLabel?: string;
  statContext?: string;
  quote?: string;
  author?: string;
  authorTitle?: string;
  code?: string;
  codeLanguage?: string;
  columns?: { title: string; items: string[] }[];
  cards?: { title: string; desc: string; icon?: string; badge?: string }[];
  timeline?: { step: string; title: string; desc: string }[];
  tickerItems?: { symbol: string; price: string; delta?: string; up?: boolean }[];
  chartData?: number[];
  chartLabel?: string;
  chartValue?: string;
  chartDelta?: string;
  chartContext?: string;
  flapRows?: { label: string; value: string; status?: string }[];
  ladder?: {
    bids: { price: string; size: string; depth?: number }[];
    asks: { price: string; size: string; depth?: number }[];
    mid?: string;
    spread?: string;
  };
  radarTargets?: { label: string; r: number; angle: number; status?: string }[];
  waveformBars?: number[];
  pipelineNodes?: { label: string; desc?: string; latency?: string; status?: string }[];
  gaugeValue?: number;
  gaugeMax?: number;
  gaugeUnit?: string;
  matrixColumns?: string[][];
  elements?: {
    tag?: string;
    className?: string;
    style?: Record<string, string | number>;
    content?: string;
    children?: Record<string, unknown>[];
  }[];
  jsx?: string;
  notes?: string;
  transition?: SlideTransition | string;
  stepped?: boolean;
  customCss?: string;
  customStyles?: Record<string, string>;
  /** `data-animate` values keyed by the column of each field's `data-slide-loc`. */
  animations?: Record<string, string>;
  /** Still holds the storyline's example text. */
  sample?: boolean;
};

export type CompiledSlideBundle = {
  entry: string;
  modules: Record<string, string>;
  assets?: Record<string, string>;
  css?: string[];
};

export type SlideDeck = {
  id: string;
  meta: SlideMeta & { id: string; title: string };
  design: DesignSystem;
  template?: string;
  renderMode?: 'template' | 'generic' | 'compiled';
  notes?: (string | undefined)[];
  pages: SlidePage[];
  pageCount?: number;
  bundle?: CompiledSlideBundle;
  transition?: SlideTransition | string;
  googleFonts?: string[];
  fontUrl?: string;
  customCss?: string;
  /** How the deck composer built it; present on decks made from a storyline. */
  composer?: DeckComposer;
};

export type SlideModule = {
  default: Page[];
  meta?: SlideMeta;
  design?: DesignSystem;
  // Index-aligned with `default`.
  notes?: (string | undefined)[];
  // Seconds budgeted per page, index-aligned with `default`.
  durations?: (number | undefined)[];
  transition?: SlideTransition;
};

export type FolderIcon = { type: 'emoji'; value: string } | { type: 'color'; value: string };

export type Folder = {
  id: string;
  name: string;
  icon: FolderIcon;
};

export type FoldersManifest = {
  folders: Folder[];
  assignments: Record<string, string>;
};

export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;
