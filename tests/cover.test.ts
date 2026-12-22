import { describe, expect, it } from 'vitest';
import { defaultCover } from '../src/ui/Cover';
import { isOwnCover } from '../src/db/trips';

describe('default cover drawings', () => {
  it('picks a drawing from the trip name', () => {
    expect(defaultCover({ name: 'Hokkaido in the snow', subtitle: '' })).toBe('mountains');
    expect(defaultCover({ name: 'Swiss Alps', subtitle: '' })).toBe('mountains');
    expect(defaultCover({ name: 'Bali', subtitle: 'beaches and temples' })).toBe('coast');
    expect(defaultCover({ name: 'Tokyo, Kyoto, Osaka', subtitle: '' })).toBe('city');
  });

  it('only counts real photos as the user’s own', () => {
    expect(isOwnCover('att_123')).toBe(true);
    expect(isOwnCover('')).toBe(false);
    expect(isOwnCover('none')).toBe(false);
    expect(isOwnCover('builtin:lisbon')).toBe(false);
  });
});
