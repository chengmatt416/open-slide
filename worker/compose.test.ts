import { describe, expect, it, vi } from 'vitest';
import { outlineOf } from '../packages/core/src/app/lib/compose/compose';
import { composeSlide, composeStatus, draftOutline, normalizeSettings, saveOutline } from './compose';
import { getSlide } from './storage';
import type { Env } from './types';

const env = {} as Env;

describe('normalizeSettings', () => {
  it('falls back to the storyline suggestions and rejects unknown values', () => {
    expect(normalizeSettings({ useCase: 'lesson', theme: 'nope', motion: { style: 'wild' }, length: 'huge' })).toEqual({
      useCase: 'lesson',
      theme: 'sage',
      motion: { style: 'cascade', pacing: 'balanced', reveal: 'auto' },
      length: 'standard',
      locale: 'en',
    });
    expect(normalizeSettings(undefined).useCase).toBe('blank');
  });
});

describe('composeSlide', () => {
  it('builds the storyline with sample text when no cards are sent', async () => {
    const deck = await composeSlide(env, 'a@example.com', {
      title: 'Seed deck',
      compose: { useCase: 'pitch', length: 'short', locale: 'zh-TW' },
    });
    expect(deck.pages).toHaveLength(6);
    expect(deck.pages[0]).toMatchObject({ layout: 'cover', title: 'Seed deck', subtitle: '種子輪 · 2027' });
    expect(deck.pages[0].sample).toBeUndefined();
    expect(deck.pages[1].sample).toBe(true);
    expect(deck.composer).toMatchObject({ useCase: 'pitch', theme: 'midnight', version: 1 });
    expect((await getSlide(env, deck.id))?.meta.ownerEmail).toBe('a@example.com');
  });

  it('uses the cards the user wrote and keeps ids unique', async () => {
    const body = { title: 'Seed deck', compose: { useCase: 'pitch' }, cards: [{ markdown: '# Hi' }, { markdown: '# Two\n- a\n- b' }] };
    const first = await composeSlide(env, 'a@example.com', body);
    const second = await composeSlide(env, 'a@example.com', body);
    expect(second.id).not.toBe(first.id);
    expect(second.pages.map((p) => p.layout)).toEqual(['cover', 'headline-bullets']);
  });
});

describe('saveOutline', () => {
  it('rewrites slides from outline cards and keeps notes in step', async () => {
    const deck = await composeSlide(env, 'a@example.com', {
      title: 'Outline deck',
      cards: [{ markdown: '# Cover' }, { markdown: '# Points\n- a\n- b' }],
    });
    const [cover, points] = outlineOf(deck);
    const saved = await saveOutline(env, deck.id, {
      cards: [{ key: cover.key }, { key: points.key, markdown: '# Points\n- a\n- b\n- c\nNotes: hi' }, { markdown: '# More\n- x' }],
    });
    expect(saved.pages.map((p) => p.title)).toEqual(['Cover', 'Points', 'More']);
    expect(saved.notes).toEqual([undefined, 'hi', undefined]);
    await expect(saveOutline(env, deck.id, { cards: [] })).rejects.toThrow();
  });
});

describe('draftOutline', () => {
  it('needs a key, counts drafts per day and strips code fences', async () => {
    await expect(draftOutline(env, 'b@example.com', { brief: 'x' })).rejects.toMatchObject({ status: 503 });
    const keyed = { OPENROUTER_API_KEY: 'k', COMPOSE_AI_DAILY_LIMIT: '1' } as Env;
    const fetchMock = vi.fn(async () =>
      Response.json({ choices: [{ message: { content: '```markdown\n# A\n- one\n---\n# B\n- two\n```' } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await draftOutline(keyed, 'b@example.com', { brief: 'A talk about tea', compose: { useCase: 'talk' } });
    expect(result).toEqual({ markdown: '# A\n- one\n---\n# B\n- two', remaining: 0 });
    const request = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(request.model).toBe('z-ai/glm-5.3-flash');
    expect(request.messages[1].content).toContain('A talk about tea');
    await expect(draftOutline(keyed, 'b@example.com', { brief: 'again' })).rejects.toMatchObject({ status: 429 });
    expect(await composeStatus(keyed, 'b@example.com')).toEqual({ ai: true, limit: 1, remaining: 0 });
    vi.unstubAllGlobals();
  });
});
