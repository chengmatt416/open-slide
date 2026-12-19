import type { DesignSystem } from '../design';

export type ThemeDecor = 'glow' | 'rule' | 'grid' | 'corner' | 'none';

export type ComposeTheme = {
  id: string;
  name: string;
  mode: 'dark' | 'light';
  decor: ThemeDecor;
  design: DesignSystem;
  fontUrl: string;
};

const CJK_SANS =
  '"PingFang TC", "PingFang SC", "Hiragino Sans", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif';
const CJK_SERIF = '"Songti TC", "Noto Serif CJK TC", "Hiragino Mincho ProN", serif';

const sans = (name: string) => `"${name}", system-ui, -apple-system, ${CJK_SANS}`;
const serif = (name: string) => `"${name}", Georgia, ${CJK_SERIF}`;
const mono = (name: string) => `"${name}", ui-monospace, Menlo, monospace`;

const fonts = (...families: string[]) =>
  `https://fonts.googleapis.com/css2?${families.map((f) => `family=${f}`).join('&')}&display=swap`;

const theme = (
  id: string,
  name: string,
  mode: ComposeTheme['mode'],
  decor: ThemeDecor,
  palette: DesignSystem['palette'],
  display: string,
  body: string,
  fontUrl: string,
  hero: number,
  radius: number,
): ComposeTheme => ({
  id,
  name,
  mode,
  decor,
  design: { palette, fonts: { display, body }, typeScale: { hero, body: 34 }, radius },
  fontUrl,
});

export const COMPOSE_THEMES: readonly ComposeTheme[] = [
  theme(
    'midnight',
    'Midnight',
    'dark',
    'glow',
    { bg: '#0b0d12', text: '#eef1f6', accent: '#7c9cff' },
    sans('Inter Tight'),
    sans('Inter'),
    fonts('Inter+Tight:wght@500;600;700;800', 'Inter:wght@400;500;600'),
    132,
    18,
  ),
  theme(
    'paper',
    'Paper',
    'light',
    'rule',
    { bg: '#f5f1e8', text: '#1f1c17', accent: '#c2410c' },
    serif('Fraunces'),
    sans('Inter'),
    fonts('Fraunces:wght@400;500;600;700', 'Inter:wght@400;500;600'),
    136,
    6,
  ),
  theme(
    'swiss',
    'Swiss',
    'light',
    'grid',
    { bg: '#ffffff', text: '#0a0a0a', accent: '#e3262f' },
    sans('Inter Tight'),
    sans('Inter Tight'),
    fonts('Inter+Tight:wght@400;500;600;700;800'),
    148,
    0,
  ),
  theme(
    'graphite',
    'Graphite',
    'dark',
    'rule',
    { bg: '#17181b', text: '#ece7de', accent: '#d6b278' },
    serif('Playfair Display'),
    sans('Inter'),
    fonts('Playfair+Display:wght@400;500;600;700', 'Inter:wght@400;500;600'),
    128,
    10,
  ),
  theme(
    'lagoon',
    'Lagoon',
    'dark',
    'glow',
    { bg: '#071c27', text: '#e4f2f7', accent: '#34d1bf' },
    sans('Manrope'),
    sans('Manrope'),
    fonts('Manrope:wght@400;500;600;700;800'),
    128,
    20,
  ),
  theme(
    'sage',
    'Sage',
    'light',
    'corner',
    { bg: '#edf1e9', text: '#1d2b22', accent: '#2f7d4f' },
    serif('DM Serif Display'),
    sans('DM Sans'),
    fonts('DM+Serif+Display', 'DM+Sans:wght@400;500;600;700'),
    136,
    14,
  ),
  theme(
    'blush',
    'Blush',
    'light',
    'corner',
    { bg: '#fbefe9', text: '#3a1d2a', accent: '#db3f74' },
    serif('Instrument Serif'),
    sans('DM Sans'),
    fonts('Instrument+Serif', 'DM+Sans:wght@400;500;600;700'),
    150,
    24,
  ),
  theme(
    'terminal',
    'Terminal',
    'dark',
    'grid',
    { bg: '#0b0f0c', text: '#d8f3d3', accent: '#5ee08a' },
    mono('JetBrains Mono'),
    sans('IBM Plex Sans'),
    fonts('JetBrains+Mono:wght@400;500;700', 'IBM+Plex+Sans:wght@400;500;600'),
    112,
    4,
  ),
  theme(
    'sunrise',
    'Sunrise',
    'light',
    'glow',
    { bg: '#fff6ec', text: '#2b170b', accent: '#f2620f' },
    sans('Space Grotesk'),
    sans('Inter'),
    fonts('Space+Grotesk:wght@500;600;700', 'Inter:wght@400;500;600'),
    132,
    16,
  ),
  theme(
    'nebula',
    'Nebula',
    'dark',
    'glow',
    { bg: '#120f26', text: '#f0ecff', accent: '#a78bfa' },
    sans('Sora'),
    sans('Sora'),
    fonts('Sora:wght@400;500;600;700'),
    124,
    20,
  ),
  theme(
    'newsprint',
    'Newsprint',
    'light',
    'rule',
    { bg: '#f1efea', text: '#121212', accent: '#1f4fd1' },
    serif('Source Serif 4'),
    sans('Libre Franklin'),
    fonts('Source+Serif+4:wght@400;600;700', 'Libre+Franklin:wght@400;500;600;700'),
    132,
    2,
  ),
  theme(
    'studio',
    'Studio',
    'dark',
    'corner',
    { bg: '#1d2433', text: '#eef2f8', accent: '#ffb547' },
    sans('Bricolage Grotesque'),
    sans('Plus Jakarta Sans'),
    fonts('Bricolage+Grotesque:wght@500;600;700;800', 'Plus+Jakarta+Sans:wght@400;500;600'),
    128,
    14,
  ),
];

export const DEFAULT_THEME_ID = 'midnight';

export function composeTheme(id: string | undefined): ComposeTheme {
  return COMPOSE_THEMES.find((t) => t.id === id) ?? (COMPOSE_THEMES[0] as ComposeTheme);
}
