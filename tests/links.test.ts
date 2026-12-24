import { describe, expect, it } from 'vitest';
import { splitLinks } from '../src/logic/links';

const urls = (s: string) => splitLinks(s).map((p) => p.url).filter(Boolean);

describe('web links in text', () => {
  it('keeps all the text and picks out the links', () => {
    const s = 'Timed entry. Change it at https://example.com/a?b=1&c=2#d, or call.\nMap: http://example.org/x';
    expect(splitLinks(s).map((p) => p.text).join('')).toBe(s);
    expect(urls(s)).toEqual(['https://example.com/a?b=1&c=2#d', 'http://example.org/x']);
    expect(splitLinks('No links here')).toEqual([{ text: 'No links here' }]);
    expect(splitLinks('')).toEqual([]);
  });

  it('leaves punctuation and outer brackets out of the link', () => {
    expect(urls('See (https://example.com/tickets).')).toEqual(['https://example.com/tickets']);
    expect(urls('https://example.com/Nara_(city)')).toEqual(['https://example.com/Nara_(city)']);
    expect(urls('予約はhttps://example.com/book。')).toEqual(['https://example.com/book']);
    expect(urls('予約は https://example.com/book。')).toEqual(['https://example.com/book']);
  });

  it('opens www links, and nothing that isn’t a web link', () => {
    expect(urls('www.example.com')).toEqual(['https://www.example.com']);
    expect(urls('javascript:alert(1) me@www.example.com https:// http://x 12:30')).toEqual([]);
  });
});
