import { describe, expect, it } from 'vitest';
import {
  MCP_PROMPTS,
  MCP_RESOURCES,
  SKILL_DOCS,
  auditSlideDeck,
  validateVerticalBudget,
} from './skills.js';
import type { SlideDeck } from './types.js';

describe('worker/skills', () => {
  it('exposes complete native skill documents', () => {
    expect(SKILL_DOCS['slide-authoring']).toBeDefined();
    expect(SKILL_DOCS['create-slide']).toBeDefined();
    expect(SKILL_DOCS['create-theme']).toBeDefined();
    expect(SKILL_DOCS['current-slide']).toBeDefined();
    expect(SKILL_DOCS['apply-comments']).toBeDefined();

    expect(SKILL_DOCS['references/design-system']).toBeDefined();
    expect(SKILL_DOCS['references/steps']).toBeDefined();
    expect(SKILL_DOCS['references/transitions']).toBeDefined();
    expect(SKILL_DOCS['references/morph']).toBeDefined();
    expect(SKILL_DOCS['references/webfonts']).toBeDefined();
    expect(SKILL_DOCS['references/assets']).toBeDefined();
    expect(SKILL_DOCS['references/page-numbers']).toBeDefined();

    expect(SKILL_DOCS['slide-authoring'].content).toContain('1920 × 1080');
    expect(SKILL_DOCS['slide-authoring'].content).toContain('Vertical Budget');
    expect(SKILL_DOCS['create-slide'].content).toContain('The 4 Scoping Decisions');
  });

  it('exposes official MCP prompts and resources', () => {
    expect(MCP_PROMPTS.length).toBeGreaterThanOrEqual(5);
    const promptNames = MCP_PROMPTS.map((p) => p.name);
    expect(promptNames).toContain('create-slide');
    expect(promptNames).toContain('slide-authoring');
    expect(promptNames).toContain('apply-comments');
    expect(promptNames).toContain('create-theme');
    expect(promptNames).toContain('current-slide');

    expect(MCP_RESOURCES.length).toBeGreaterThanOrEqual(12);
    const resourceUris = MCP_RESOURCES.map((r) => r.uri);
    expect(resourceUris).toContain('skills://slide-authoring');
    expect(resourceUris).toContain('skills://create-slide');
    expect(resourceUris).toContain('skills://references/design-system');
  });

  describe('validateVerticalBudget', () => {
    it('passes for a well-budgeted slide', () => {
      const result = validateVerticalBudget({
        paddingY: 120,
        elements: [
          { type: 'heading', lines: 1, fontSize: 80, lineHeight: 1.2, gapBelow: 48 },
          { type: 'body', lines: 2, fontSize: 36, lineHeight: 1.5, gapBelow: 36 },
          { type: 'bullet', count: 4, lines: 1, fontSize: 32, lineHeight: 1.5 },
        ],
      });

      expect(result.usableHeight).toBe(840);
      expect(result.fits).toBe(true);
      expect(result.status).toBe('PASSED');
      expect(result.remainingHeight).toBeGreaterThan(0);
      expect(result.breakdown.length).toBe(3);
    });

    it('detects overflow and warns with actionable advice', () => {
      const result = validateVerticalBudget({
        paddingY: 160,
        elements: [
          { type: 'title', lines: 2, fontSize: 180, lineHeight: 1.1, gapBelow: 64 },
          { type: 'heading', lines: 3, fontSize: 100, lineHeight: 1.2, gapBelow: 64 },
          { type: 'custom', height: 400 },
        ],
      });

      expect(result.usableHeight).toBe(760);
      expect(result.fits).toBe(false);
      expect(result.status).toBe('OVERFLOW');
      expect(result.remainingHeight).toBeLessThan(0);
      expect(result.recommendation).toContain('EXCEEDS 1080px canvas');
    });
  });

  describe('auditSlideDeck', () => {
    it('audits a compliant presentation deck successfully', () => {
      const deck: SlideDeck = {
        id: 'compliant-keynote',
        meta: {
          id: 'compliant-keynote',
          title: 'Compliant Keynote',
          createdAt: new Date().toISOString(),
        },
        design: {
          palette: { bg: '#0b0c10', text: '#ffffff', accent: '#66fcf1' },
          fonts: { display: 'Inter', body: 'Inter' },
        },
        pages: [
          {
            id: 'p-1',
            layout: 'cover',
            title: 'Welcome to Future',
            subtitle: 'AI Agent Architectures',
          },
          {
            id: 'p-2',
            layout: 'headline-bullets',
            title: 'Core Advantages',
            points: ['Decentralized validation', 'Real-time telemetry', 'Deterministic budgets'],
          },
        ],
        notes: ['Opening remarks', 'Talk track for advantages'],
      };

      const audit = auditSlideDeck(deck);
      expect(audit.passed).toBe(true);
      expect(audit.score).toBe(100);
      expect(audit.issues.length).toBe(0);
    });

    it('flags misaligned notes and excessive bullets', () => {
      const deck: SlideDeck = {
        id: 'flawed-deck',
        meta: {
          id: 'flawed-deck',
          title: 'Flawed Deck',
          createdAt: new Date().toISOString(),
        },
        design: {
          palette: { bg: '#000000', text: '#ffffff', accent: '#ff0055' },
        },
        pages: [
          {
            id: 'p-1',
            layout: 'headline-bullets',
            title: 'Too Many Bullets',
            points: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], // 7 bullets > 5
          },
        ],
        notes: ['Note 1', 'Note 2', 'Note 3'], // Length 3 != 1
      };

      const audit = auditSlideDeck(deck);
      expect(audit.issues.some((i) => i.rule === 'notes-alignment')).toBe(true);
      expect(audit.issues.some((i) => i.rule === 'bullet-density')).toBe(true);
      expect(audit.score).toBeLessThan(100);
    });
  });
});
