import type { MotionStyleId } from '../motion/styles';
import { en } from './copy/en';
import { es } from './copy/es';
import { ja } from './copy/ja';
import { zhCN } from './copy/zh-cn';
import { zhTW } from './copy/zh-tw';
import { splitOutline } from './markdown';

export type StorylineGroup = 'business' | 'education' | 'personal' | 'engineering';

export type StorylineId =
  | 'pitch'
  | 'launch'
  | 'review'
  | 'proposal'
  | 'lesson'
  | 'research'
  | 'exam-review'
  | 'workshop'
  | 'talk'
  | 'portfolio'
  | 'event'
  | 'design-review'
  | 'postmortem'
  | 'roadmap';

export type ComposeLength = 'short' | 'standard' | 'long';

export type ComposeLocale = 'en' | 'zh-TW' | 'zh-CN' | 'ja' | 'es';

export type StorylineCopy = {
  name: string;
  desc: string;
  /** Used on the cover when the user leaves the subtitle empty. */
  subtitle: string;
  /** One Markdown block per slide after the cover, split by `---`. */
  slides: string;
};

export type StorylineCopyBook = {
  groups: Record<StorylineGroup, string>;
  blank: StorylineCopy;
  closing: string;
  storylines: Record<StorylineId, StorylineCopy>;
};

export type Storyline = {
  id: StorylineId;
  group: StorylineGroup;
  icon: string;
  theme: string;
  motion: MotionStyleId;
  /**
   * The shortest length each slide after the cover appears in, one digit per
   * slide: 0 short, 1 standard, 2 long.
   */
  tiers: string;
};

export const STORYLINES: readonly Storyline[] = [
  {
    id: 'pitch',
    group: 'business',
    icon: 'rocket',
    theme: 'midnight',
    motion: 'keynote',
    tiers: '0010102210',
  },
  {
    id: 'launch',
    group: 'business',
    icon: 'sparkles',
    theme: 'nebula',
    motion: 'cinematic',
    tiers: '000112200',
  },
  {
    id: 'review',
    group: 'business',
    icon: 'chart',
    theme: 'studio',
    motion: 'subtle',
    tiers: '001012200',
  },
  {
    id: 'proposal',
    group: 'business',
    icon: 'file',
    theme: 'paper',
    motion: 'editorial',
    tiers: '001012200',
  },
  {
    id: 'lesson',
    group: 'education',
    icon: 'graduation',
    theme: 'sage',
    motion: 'cascade',
    tiers: '010012020',
  },
  {
    id: 'research',
    group: 'education',
    icon: 'flask',
    theme: 'newsprint',
    motion: 'subtle',
    tiers: '0100122102',
  },
  {
    id: 'exam-review',
    group: 'education',
    icon: 'book',
    theme: 'sunrise',
    motion: 'cascade',
    tiers: '001012020',
  },
  {
    id: 'workshop',
    group: 'education',
    icon: 'users',
    theme: 'blush',
    motion: 'playful',
    tiers: '001010220',
  },
  {
    id: 'talk',
    group: 'personal',
    icon: 'mic',
    theme: 'graphite',
    motion: 'cinematic',
    tiers: '001122000',
  },
  {
    id: 'portfolio',
    group: 'personal',
    icon: 'palette',
    theme: 'swiss',
    motion: 'swiss',
    tiers: '000112200',
  },
  {
    id: 'event',
    group: 'personal',
    icon: 'calendar',
    theme: 'sunrise',
    motion: 'playful',
    tiers: '00110200',
  },
  {
    id: 'design-review',
    group: 'engineering',
    icon: 'blocks',
    theme: 'terminal',
    motion: 'subtle',
    tiers: '000102120',
  },
  {
    id: 'postmortem',
    group: 'engineering',
    icon: 'siren',
    theme: 'studio',
    motion: 'subtle',
    tiers: '00001202',
  },
  {
    id: 'roadmap',
    group: 'engineering',
    icon: 'map',
    theme: 'lagoon',
    motion: 'momentum',
    tiers: '001012200',
  },
];

export const STORYLINE_GROUPS: readonly StorylineGroup[] = [
  'business',
  'education',
  'personal',
  'engineering',
];

const BOOKS: Record<ComposeLocale, StorylineCopyBook> = {
  en,
  'zh-TW': zhTW,
  'zh-CN': zhCN,
  ja,
  es,
};

export function copyBook(locale: string | undefined): StorylineCopyBook {
  return BOOKS[(locale ?? 'en') as ComposeLocale] ?? en;
}

export function storyline(id: string | undefined): Storyline | undefined {
  return STORYLINES.find((s) => s.id === id);
}

const MAX_TIER: Record<ComposeLength, number> = { short: 0, standard: 1, long: 2 };

export type CoverDetails = { title: string; subtitle?: string; author?: string };

/** The starting outline for a use case: a cover plus the storyline's slides for the length. */
export function storylineOutline(
  id: string | undefined,
  locale: string | undefined,
  length: ComposeLength,
  details: CoverDetails,
): string[] {
  const book = copyBook(locale);
  const line = storyline(id);
  const copy = line ? book.storylines[line.id] : book.blank;
  const subtitle = details.subtitle?.trim() || copy.subtitle;
  const cover = [`# ${details.title.trim() || copy.name}`, subtitle, details.author?.trim()]
    .filter(Boolean)
    .join('\n');
  if (!line) return [cover];
  const slides = splitOutline(copy.slides);
  const max = MAX_TIER[length];
  return [cover, ...slides.filter((_, i) => Number(line.tiers[i] ?? '2') <= max)];
}
