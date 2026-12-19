import type { SlideDeck } from './types.js';

export const SKILL_DOCS: Record<
  string,
  {
    name: string;
    description: string;
    content: string;
  }
> = {
  'slide-authoring': {
    name: 'slide-authoring',
    description:
      'Technical reference for writing or editing open-slide pages — file contract, 1920×1080 canvas, type scale, layout, palette/visual direction, assets, speaker notes, stepped reveals, page transitions, and morph transitions.',
    content: `# Authoring open-slide pages

This skill is the **technical reference** for everything that happens inside an open-slide presentation. It defines the authoritative canvas contract, height budgeting, typography scales, speaker notes, and motion rules.

## Hard Rules
- Every page renders into a fixed **1920 × 1080** canvas.
- No scrolling allowed. Content past 1080px is silently cropped.
- Use **absolute pixel values** for font-size, padding, positioning. No rem, no vw/vh.
- Root element of each page must fill the canvas: \`width: 100%; height: 1080px\` (or \`height: 100%\`).
- Content padding: **100–160px** from canvas edges. Never let text touch the edge.
- Speaker notes belong in the \`notes\` export / array, index-aligned with the pages array. Never write notes to a separate markdown or text file.

## Type Scale
| Element | Size |
| --- | --- |
| Hero title | 140–200px |
| Section heading | 80–120px |
| Page heading | 56–80px |
| Body text | 32–44px (minimum 28px for projection readability) |
| Caption / label | 22–28px |

## Vertical Budget (The #1 Rule)
- **Usable height** = \`1080 − top_padding − bottom_padding\`.
  - With 120px padding on each side: **840px**.
  - With 160px padding on each side: **760px**.
- **Element height** = \`font_size × line_height × number_of_lines\`.
- Add gaps between elements (32–64px).
- If content exceeds the budget, **split into two pages**. Never shrink fonts below bounds or hide overflow.

## Stepped Reveals (<Steps> / <Step>)
- Wrap deferred parts in \`<Step>\`, wrap the group in \`<Steps>\`.
- Each forward advance reveals the next \`<Step>\`.
- Rule: \`<Step>\` must be a direct child of \`<Steps>\`.
- Jumping in via overview or backward navigation shows the page fully composed.

## Page Transitions (SlideTransition)
- Pick one motion DNA per deck. Duration: 200–280 ms.
- Magnitude ceiling: 12 px or 3% scale.
- Incoming page fades in on top; outgoing page holds opacity at 1.

## Morph Transitions (MorphElement)
- When the same visual object exists on two adjacent pages, wrap in \`<MorphElement id="..." />\` on both pages.
- Enables Keynote-style "Magic Move" FLIP interpolation across coordinates, size, radius, and colors.
- Geometry must be deterministic at mount. Never put transforms directly on the morph node.
`,
  },

  'create-slide': {
    name: 'create-slide',
    description:
      'Workflow for drafting a new deck — the compose_presentation fast path, then theme selection, scoping, page roles and self-review for custom pages.',
    content: `# Create a slide in open-slide

This skill owns the **workflow** for drafting a new deck.

## Fast path — the deck composer
For most decks, don't hand-build pages. Call \`list_storylines\` to see the use cases (pitch, lesson, postmortem…), themes and motion styles, then \`compose_presentation\` with a title, a use case, a theme, a motion style and a Markdown outline. The composer picks a layout for each slide from its content, applies the theme and motion, and links the outline to the deck so \`get_outline\` / \`update_outline\` can rewrite slides later without losing their styling.

Outline Markdown, one slide per \`# Title\` (or separated by \`---\`):
- A plain line under the title is the subtitle; \`- item\` lines are points.
- \`- Name: description\` points become cards; \`## Heading\` groups become columns.
- Lines starting with a number (\`42% — share\`, \`$3.1M — revenue\`) become big numbers.
- \`> quote\` then \`— Name\` is a quote; \`- Q1: …\` or \`- Step 1: …\` points become a timeline.
- A fenced code block is a code slide; \`Notes: …\` holds speaker notes.

Use the steps below only when a deck needs custom pages the composer can't express.

## Step 1 — Pick a Theme
- Check available registered themes (\`fieldwork\`, \`pommi\`, \`aero\`, \`rust-technical\`, \`light-clean\`, \`cyber-dark\`, \`warm-editorial\`).
- If a theme is selected, inherit its palette, typography, layout, and motion DNA.
- If "no theme — design from scratch" is chosen, proceed to custom visual direction.

## Step 2 — Clarify Requirements (The 4 Scoping Decisions)
Before authoring, lock in these 4 choices:
1. **Aesthetic direction**: Propose 3 visual directions tailored to the specific topic (e.g., rust-orange technical editorial, blueprint dev-doc, brutalist terminal).
2. **Page count**: Brackets: 3–5 (short), 6–10 (standard), 11–20 (deep dive).
3. **Text density per page**: minimal (one line / big number), light (heading + 2–3 bullets), standard (heading + 4–5 bullets), dense.
4. **Motion**: static, subtle (fades / entrance only), rich (keyframes, staggered reveals, looping visuals).

## Step 3 — Pick a Slide ID
- Use kebab-case, short and descriptive (\`q3-financial-review\`, \`ai-agent-keynote\`).

## Step 4 — Plan the Structure (Page Roles)
- Cover: Title + subtitle, strong focal visual.
- Agenda: 3–5 roadmap items.
- Section divider: High-impact chapter transition.
- Content: Heading + 2–5 bullets OR heading + one visual.
- Big number / Stat: Single statistic taking canvas prominence.
- Quote: Pull-quote with attribution.
- Comparison: Two-column before/after or A vs B.
- Animated / Telemetry: Live visualizer (radar, waveform, pipeline, gauge, matrix, chart).
- Closing: Summary, CTA, contact.

## Step 5 — Commit to Visual Direction
- Declare top-level design tokens (\`palette\`, \`fonts\`, \`typeScale\`, \`radius\`).
- Use \`var(--osd-*)\` tokens for dynamic tweaking.

## Step 6 — Author Deck & Speaker Notes
- Write index-aligned speaker notes in the \`notes\` array for every page.
`,
  },

  'create-theme': {
    name: 'create-theme',
    description:
      'Author or extract a reusable theme bundle — palette, typography, layout, fixed Title/Footer components, and motion.',
    content: `# Create a slide theme

A theme defines a complete, reusable visual identity bundle:
1. Palette: bg, text, accent, muted, surface, border.
2. Typography: display font, body font, type scale overrides, optional webfonts.
3. Layout: content padding (120px default), alignment, grid rhythm.
4. Fixed Components: Title, Footer with page numbers (\`useSlidePageNumber\`), Eyebrow chip.
5. Motion: philosophy (static / subtle / rich) and paste-ready keyframes.
`,
  },

  'current-slide': {
    name: 'current-slide',
    description:
      'Resolve which slide, page, and selected element the user is viewing in the dev viewer.',
    content: `# Current Slide Resolution

Resolves deictic references ("this page", "this slide", "the heading here", "what I am looking at").
- Reads the live navigation state: \`slideId\`, \`pageIndex\`, \`pageNumber\`, \`totalPages\`, and \`selection\` (line, column, tagName, text).
- Verifies staleness: under 5 minutes is trusted; older prompts user confirmation.
`,
  },

  'apply-comments': {
    name: 'apply-comments',
    description:
      'Process pending visual inspection comments left on the canvas by reviewers.',
    content: `# Apply Slide Comments

The visual inspector attaches comments directly to canvas elements or dragged regions:
- Marker syntax: \`{/* @slide-comment id="c-<8hex>" ts="<ISO>" text="<base64url(JSON)>" */}\`
- Decodes note, hint, rect coordinates (1920x1080 canvas), and page index.
- Edits are applied in reverse line order so offsets remain valid.
- Comments are marked resolved and removed upon successful application.
`,
  },

  'references/design-system': {
    name: 'design-system',
    description: 'Design system tokens and var(--osd-*) consumption.',
    content: `# Design System Tokens (var(--osd-X))

Available CSS Variables:
- \`var(--osd-bg)\`: Canvas background color
- \`var(--osd-text)\`: Primary copy color
- \`var(--osd-accent)\`: Accent highlight color
- \`var(--osd-font-display)\`: Display / headline font family
- \`var(--osd-font-body)\`: Body copy font family
- \`var(--osd-size-hero)\`: Hero title font size (px)
- \`var(--osd-size-body)\`: Body copy font size (px)
- \`var(--osd-radius)\`: Border radius (px)
`,
  },

  'references/steps': {
    name: 'steps',
    description: 'Stepped reveals contract and composition rules.',
    content: `# Stepped Reveals (<Steps> / <Step>)

\`\`\`tsx
import { Steps, Step } from '@open-slide/core';

<Steps>
  <Step><div>Point one reveals on first advance</div></Step>
  <Step><div>Point two reveals on second advance</div></Step>
</Steps>
\`\`\`

- \`<Step>\` must be a direct child of \`<Steps>\`.
- Non-step elements render immediately ("headline always, body in turn").
- Duration default: 180ms fade-in.
`,
  },

  'references/transitions': {
    name: 'transitions',
    description: 'SlideTransition page transition contract and tasteful families.',
    content: `# Page Transitions (SlideTransition)

- Incoming page wins. Navigating A -> B runs B's transition.
- Duration: 200–280 ms.
- Magnitude: <= 12px or 3% scale.
- Outgoing page holds opacity at 1 to prevent flashing the container background.
- \`throughBackground: true\` only when dipping to black at section breaks.
`,
  },

  'references/morph': {
    name: 'morph',
    description: 'Shared-element MorphElement contract (Keynote Magic Move).',
    content: `# Morph Transitions (MorphElement)

- Wrap identical visual elements on adjacent pages with \`<MorphElement id="unique-key" />\`.
- Enable \`morph: true\` or \`morph: { duration: 800, easing: '...' }\` on the incoming transition.
- No transforms on the morph node itself.
- Gate entrance animations behind \`useIsActivePage()\`.
`,
  },

  'references/webfonts': {
    name: 'webfonts',
    description: 'Module top-level webfont injection.',
    content: `# Webfonts Loading

- Prefer system fonts.
- When loading Google Fonts or webfonts, inject once at module top level into \`<head>\`.
- Key the element id to the slide (\`osd-webfont-<slide-id>\`) to prevent cross-slide collision.
`,
  },

  'references/assets': {
    name: 'assets',
    description: 'Asset imports and typed ImagePlaceholder.',
    content: `# Assets & Image Placeholders

- Slide-local assets live under \`./assets/\`.
- Placeholders: \`<ImagePlaceholder hint="..." width={...} height={...} />\`.
- Never use placeholders for generic decoration; only for real user-supplied images.
`,
  },

  'references/page-numbers': {
    name: 'page-numbers',
    description: 'useSlidePageNumber hook contract.',
    content: `# Page Numbers

\`\`\`tsx
import { useSlidePageNumber } from '@open-slide/core';

const Footer = () => {
  const { current, total } = useSlidePageNumber();
  return <div>{current} / {total}</div>;
};
\`\`\`
Never hardcode \`03 / 12\` in JSX.
`,
  },
};

export interface ElementBudget {
  type: 'title' | 'heading' | 'subheading' | 'body' | 'bullet' | 'code' | 'custom';
  label?: string;
  fontSize?: number;
  lineHeight?: number;
  lines?: number;
  count?: number;
  height?: number;
  gapBelow?: number;
}

export function validateVerticalBudget(params: {
  paddingY?: number;
  paddingTop?: number;
  paddingBottom?: number;
  elements: ElementBudget[];
}) {
  const canvasHeight = 1080;
  const padTop = params.paddingTop ?? params.paddingY ?? 120;
  const padBottom = params.paddingBottom ?? params.paddingY ?? 120;
  const usableHeight = canvasHeight - padTop - padBottom;

  let totalHeight = 0;
  const breakdown: Array<{
    item: string;
    type: string;
    height: number;
    gapBelow: number;
    subtotal: number;
  }> = [];

  for (let i = 0; i < params.elements.length; i++) {
    const el = params.elements[i];
    let elHeight = 0;
    const gap = el.gapBelow ?? (i === params.elements.length - 1 ? 0 : 36);

    if (el.type === 'custom' || el.height) {
      elHeight = el.height || 100;
    } else if (el.type === 'bullet') {
      const fontSize = el.fontSize ?? 32;
      const lineHeight = el.lineHeight ?? 1.5;
      const linesPerBullet = el.lines ?? 1;
      const bulletCount = el.count ?? 1;
      const itemH = fontSize * lineHeight * linesPerBullet;
      const itemGap = 20;
      elHeight = bulletCount * itemH + Math.max(0, bulletCount - 1) * itemGap;
    } else {
      let defaultFont = 32;
      let defaultLH = 1.5;
      if (el.type === 'title') {
        defaultFont = 140;
        defaultLH = 1.05;
      } else if (el.type === 'heading') {
        defaultFont = 72;
        defaultLH = 1.2;
      } else if (el.type === 'subheading') {
        defaultFont = 44;
        defaultLH = 1.3;
      } else if (el.type === 'code') {
        defaultFont = 24;
        defaultLH = 1.6;
      }

      const fontSize = el.fontSize ?? defaultFont;
      const lineHeight = el.lineHeight ?? defaultLH;
      const lineCount = el.lines ?? 1;
      elHeight = Math.round(fontSize * lineHeight * lineCount);
    }

    totalHeight += elHeight + gap;
    breakdown.push({
      item: el.label || `${el.type} (${el.lines || 1} lines)`,
      type: el.type,
      height: elHeight,
      gapBelow: gap,
      subtotal: totalHeight,
    });
  }

  const remaining = usableHeight - totalHeight;
  const fits = remaining >= 0;

  return {
    canvasHeight,
    paddingTop: padTop,
    paddingBottom: padBottom,
    usableHeight,
    totalHeight,
    remainingHeight: remaining,
    fits,
    status: fits ? 'PASSED' : 'OVERFLOW',
    breakdown,
    recommendation: fits
      ? `Fits comfortably within 1080px canvas with ${remaining}px breathing room.`
      : `EXCEEDS 1080px canvas by ${Math.abs(remaining)}px! Content will be cropped. Split into two slides or decrease heading size / bullet count.`,
  };
}

export function auditSlideDeck(deck: SlideDeck) {
  const issues: Array<{
    pageIndex?: number;
    rule: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
  }> = [];

  if (!deck.pages || deck.pages.length === 0) {
    issues.push({
      rule: 'non-empty-pages',
      severity: 'error',
      message: 'Slide deck must have at least one page in the export array.',
    });
    return { score: 0, passed: false, issues };
  }

  // 1. Check notes alignment
  if (deck.notes && deck.notes.length !== deck.pages.length) {
    issues.push({
      rule: 'notes-alignment',
      severity: 'warning',
      message: `Speaker notes array length (${deck.notes.length}) does not match pages count (${deck.pages.length}). Shifting indices misaligns scripts in presenter view.`,
    });
  }

  // 2. Check each page
  deck.pages.forEach((p, idx) => {
    // Bullet count check
    if (p.points && p.points.length > 5) {
      issues.push({
        pageIndex: idx,
        rule: 'bullet-density',
        severity: 'warning',
        message: `Page ${idx + 1} has ${p.points.length} bullets. Maximum recommended is 5 bullets to prevent overflow and maintain high audience focus.`,
      });
    }

    // Long bullet wrap check
    if (p.points) {
      p.points.forEach((pt, bIdx) => {
        if (pt.length > 90) {
          issues.push({
            pageIndex: idx,
            rule: 'bullet-line-wrap',
            severity: 'info',
            message: `Bullet #${bIdx + 1} on page ${idx + 1} is long (${pt.length} chars) and may wrap to 2+ lines on a 1920x1080 canvas.`,
          });
        }
      });
    }

    // Title length check
    if (p.title && p.title.length > 80) {
      issues.push({
        pageIndex: idx,
        rule: 'title-length',
        severity: 'warning',
        message: `Title on page ${idx + 1} is ${p.title.length} characters long. Consider shortening to prevent vertical overflow.`,
      });
    }

    // Vertical budget heuristic
    let estimatedHeight = 0;
    if (p.title) estimatedHeight += 120;
    if (p.subtitle) estimatedHeight += 70;
    if (p.badge) estimatedHeight += 40;
    if (p.points) estimatedHeight += p.points.length * 60;
    if (p.quote) estimatedHeight += 180;
    if (p.code) estimatedHeight += 260;
    if (p.cards) estimatedHeight += 320;
    if (p.timeline) estimatedHeight += 300;
    if (p.chartData) estimatedHeight += 360;
    if (p.radarTargets || p.waveformBars || p.pipelineNodes || p.matrixColumns) {
      estimatedHeight += 400;
    }

    if (estimatedHeight > 840) {
      issues.push({
        pageIndex: idx,
        rule: 'vertical-budget',
        severity: 'warning',
        message: `Estimated content height on page ${idx + 1} (~${estimatedHeight}px) exceeds usable height (840px with 120px padding). Verify with validate_vertical_budget.`,
      });
    }
  });

  // 3. Design token check
  if (!deck.design || !deck.design.palette) {
    issues.push({
      rule: 'design-tokens',
      severity: 'warning',
      message: 'Slide deck should declare design tokens (palette, fonts) for Design panel live tweaking.',
    });
  }

  // 4. Morph elements cross-page check
  const morphIdsPerPage: string[][] = deck.pages.map((p) => {
    const ids: string[] = [];
    if (p.elements) {
      p.elements.forEach((el) => {
        if (el.className?.includes('data-osd-morph') || el.style?.['data-osd-morph']) {
          ids.push(String(el.style?.['data-osd-morph'] || 'morph-node'));
        }
      });
    }
    return ids;
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const score = Math.max(0, 100 - errorCount * 30 - warningCount * 10);

  return {
    slideId: deck.id,
    title: deck.meta.title,
    totalPages: deck.pages.length,
    score,
    passed: errorCount === 0,
    issues,
    summary:
      errorCount === 0 && warningCount === 0
        ? 'Deck passed all open-slide design and vertical budget checks.'
        : `Deck has ${errorCount} errors and ${warningCount} warnings to review.`,
  };
}

export const MCP_PROMPTS = [
  {
    name: 'create-slide',
    description:
      'Workflow for drafting a new open-slide presentation: theme selection, 4 scoping decisions (aesthetic, count, density, motion), page roles structure, and index-aligned speaker notes.',
    arguments: [
      {
        name: 'topic',
        description: 'The topic or mission of the presentation deck',
        required: true,
      },
      {
        name: 'theme',
        description:
          'Optional registered theme ID (e.g. fieldwork, pommi, aero, rust-technical, cyber-dark, warm-editorial, light-clean)',
        required: false,
      },
      {
        name: 'pageCount',
        description: 'Target page count or bracket (e.g. 5, 8, 12)',
        required: false,
      },
      {
        name: 'motion',
        description: 'Motion level: static, subtle, or rich',
        required: false,
      },
    ],
  },
  {
    name: 'slide-authoring',
    description:
      'Technical authoring reference: 1920x1080 canvas rules, 840px usable vertical budget, type scale, stepped reveals, morph transitions, and speaker notes.',
    arguments: [
      {
        name: 'slideId',
        description: 'Identifier of the slide to author or edit',
        required: false,
      },
      {
        name: 'task',
        description: 'Specific authoring or editing instruction',
        required: false,
      },
    ],
  },
  {
    name: 'apply-comments',
    description:
      'Process pending visual inspector comments on a slide deck and apply reverse-ordered JSX modifications.',
    arguments: [
      {
        name: 'slideId',
        description: 'Identifier of the slide to process comments for',
        required: true,
      },
    ],
  },
  {
    name: 'create-theme',
    description:
      'Create or extract a theme specification bundle (palette, typography, layout, fixed components, and motion).',
    arguments: [
      {
        name: 'themeId',
        description: 'Kebab-case identifier for the theme',
        required: true,
      },
      {
        name: 'description',
        description: 'Aesthetic direction and visual cues',
        required: true,
      },
    ],
  },
  {
    name: 'current-slide',
    description:
      'Resolve the active presentation page and inspect the selected element from the dev viewer cursor.',
    arguments: [],
  },
];

export const MCP_RESOURCES = [
  {
    uri: 'skills://slide-authoring',
    name: 'Skill: slide-authoring',
    description: 'Complete technical reference for authoring 1920x1080 canvas pages',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://create-slide',
    name: 'Skill: create-slide',
    description: 'Authoritative workflow for scoping and authoring new presentations',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://create-theme',
    name: 'Skill: create-theme',
    description: 'Guide for defining and extracting reusable themes',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://current-slide',
    name: 'Skill: current-slide',
    description: 'Protocol for resolving deictic references and active viewer cursor',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://apply-comments',
    name: 'Skill: apply-comments',
    description: 'Protocol for processing visual inspector canvas comments',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://references/design-system',
    name: 'Reference: Design System & Tokens',
    description: 'Typed tokens and var(--osd-*) consumption contract',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://references/steps',
    name: 'Reference: Stepped Reveals (<Steps> / <Step>)',
    description: 'Sequential reveal staging rules and composition',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://references/transitions',
    name: 'Reference: Page Transitions (SlideTransition)',
    description: 'Tasteful transition families and timing',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://references/morph',
    name: 'Reference: Morph Transitions (MorphElement)',
    description: 'FLIP interpolation and Magic Move continuity',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://references/webfonts',
    name: 'Reference: Webfonts Loading',
    description: 'Safe module-level font injection in head',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://references/assets',
    name: 'Reference: Assets & Placeholders',
    description: 'Local assets and typed ImagePlaceholder rules',
    mimeType: 'text/markdown',
  },
  {
    uri: 'skills://references/page-numbers',
    name: 'Reference: Page Numbers',
    description: 'useSlidePageNumber hook contract',
    mimeType: 'text/markdown',
  },
];
