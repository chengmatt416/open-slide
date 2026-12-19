import { describe, expect, it } from 'vitest';
import { buildShareUrl } from './share';

describe('buildShareUrl', () => {
  it('returns base URL unchanged when page number is omitted or 1', () => {
    expect(buildShareUrl('https://slides.example.com/p/abc123')).toBe(
      'https://slides.example.com/p/abc123',
    );
    expect(buildShareUrl('https://slides.example.com/p/abc123', 1)).toBe(
      'https://slides.example.com/p/abc123',
    );
    expect(buildShareUrl('https://slides.example.com/p/abc123', 0)).toBe(
      'https://slides.example.com/p/abc123',
    );
  });

  it('appends page query parameter when page number is greater than 1', () => {
    expect(buildShareUrl('https://slides.example.com/p/abc123', 4)).toBe(
      'https://slides.example.com/p/abc123?p=4',
    );
    expect(buildShareUrl('https://slides.example.com/p/abc123?foo=bar', 3)).toBe(
      'https://slides.example.com/p/abc123?foo=bar&p=3',
    );
  });
});
