export type DesignPalette = {
  bg: string;
  text: string;
  accent: string;
};

export type DesignFonts = {
  display: string;
  body: string;
};

export type DesignTypeScale = {
  hero: number;
  body: number;
};

export type DesignSystem = {
  palette: DesignPalette;
  fonts: DesignFonts;
  typeScale: DesignTypeScale;
  radius: number;
};

export function designToCssVars(d?: Partial<DesignSystem>): Record<string, string> {
  if (!d) return {};
  const bg = d.palette?.bg ?? '#0a0a0b';
  const text = d.palette?.text ?? '#f4f4f5';
  const accent = d.palette?.accent ?? '#3b82f6';
  const fontDisplay =
    d.fonts?.display ?? '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const fontBody =
    d.fonts?.body ?? '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const hero = d.typeScale?.hero ?? 140;
  const body = d.typeScale?.body ?? 24;
  const radius = d.radius ?? 12;

  return {
    '--osd-bg': bg,
    '--osd-text': text,
    '--osd-accent': accent,
    '--osd-font-display': fontDisplay,
    '--osd-font-body': fontBody,
    '--osd-size-hero': `${hero}px`,
    '--osd-size-body': `${body}px`,
    '--osd-radius': `${radius}px`,
  };
}

export function cssVarsToString(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n');
}

export const defaultDesign: DesignSystem = {
  palette: {
    bg: '#f7f5f0',
    text: '#1a1814',
    accent: '#6d4cff',
  },
  fonts: {
    display: 'Georgia, "Times New Roman", serif',
    body: '-apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif',
  },
  typeScale: {
    hero: 168,
    body: 36,
  },
  radius: 12,
};
