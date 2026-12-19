import type { DeckComposer } from '../packages/core/src/app/lib/compose/compose';
export interface SlideMeta {
  id: string;
  title: string;
  createdAt: string;
  updatedAt?: string;
  author?: string;
  theme?: string;
  template?: string;
  tags?: string[];
  description?: string;
  ownerEmail?: string;
}

export interface DesignSystem {
  palette: {
    bg: string;
    text: string;
    accent: string;
    muted?: string;
    surface?: string;
    border?: string;
    [key: string]: string | undefined;
  };
  fonts?: {
    display?: string;
    body?: string;
    mono?: string;
  };
  typeScale?: {
    hero?: number;
    title?: number;
    body?: number;
  };
  radius?: number;
}

export interface SlidePage {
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
    children?: any[];
  }[];
  jsx?: string;
  notes?: string;
  transition?: any;
  stepped?: boolean;
  customCss?: string;
  customStyles?: Record<string, string>;
  animations?: Record<string, string>;
  sample?: boolean;
}

export interface CompiledSlideBundle {
  entry: string;
  modules: Record<string, string>;
  assets?: Record<string, string>;
  css?: string[];
}

export interface SlideDeck {
  id: string;
  meta: SlideMeta;
  design: DesignSystem;
  template?: string;
  renderMode?: 'template' | 'generic' | 'compiled';
  notes?: (string | undefined)[];
  pages: SlidePage[];
  pageCount?: number;
  bundle?: CompiledSlideBundle;
  sources?: Record<string, string>;
  transition?: any;
  googleFonts?: string[];
  fontUrl?: string;
  customCss?: string;
  composer?: DeckComposer;
}

export interface OfficialComment {
  id: string;
  slideId: string;
  line?: number;
  column?: number;
  text: string;
  hint?: string;
  rect?: { x: number; y: number; width?: number; height?: number };
  page?: number;
  resolved?: boolean;
  createdAt: string;
}

export interface User {
  email: string;
  passwordHash: string;
  salt: string;
  role: 'admin' | 'user';
  createdAt: string;
  name?: string;
  avatar?: string;
}

export interface InviteCode {
  code: string;
  createdBy: string;
  createdAt: string;
  used: boolean;
  usedBy?: string;
  usedAt?: string;
}

export interface Session {
  email: string;
  role: 'admin' | 'user';
  expiresAt: number;
}

export interface ShareLink {
  token: string;
  slideId: string;
  ownerEmail: string;
  createdAt: string;
}

export interface BrowserBinding {
  script(
    code: string,
    options?: { library?: 'puppeteer' | 'playwright'; timeout?: number; keepAlive?: number },
  ): Promise<Response>;
  closeSession?(sessionId: string): Promise<unknown>;
}

export interface Env {
  BROWSER?: BrowserBinding;
  LIVE_SESSIONS?: DurableObjectNamespace;
  OPENSLIDE_KV?: KVNamespace;
  ASSETS?: Fetcher;
  API_KEY?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  SUPPORT_EMAIL?: string;
  SSO_NAME?: string;
  SSO_CLIENT_ID?: string;
  SSO_CLIENT_SECRET?: string;
  SSO_AUTHORIZE_URL?: string;
  SSO_TOKEN_URL?: string;
  SSO_USERINFO_URL?: string;
  SSO_SCOPE?: string;
  SSO_REDIRECT_URI?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  COMPOSE_AI_DAILY_LIMIT?: string;
}
