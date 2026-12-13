import type { DesignSystem } from '../design';
import type { Page } from '../sdk';
import { hostedUrl, loadHostedModule } from './slides';

export type ThemeMeta = {
  id: string;
  name: string;
  description: string;
  mode: 'dark' | 'light' | null;
  file: string;
  body: string;
  hasDemo: boolean;
};

const res = await fetch(hostedUrl('themes'), { cache: 'no-store' });
export const themes: ThemeMeta[] = res.ok
  ? ((await res.json()) as { themes: ThemeMeta[] }).themes
  : [];

export function loadThemeDemo(id: string): Promise<{ default: Page[]; design?: DesignSystem }> {
  return loadHostedModule(`themes/${encodeURIComponent(id)}/demo`, `Theme demo not found: ${id}`);
}
