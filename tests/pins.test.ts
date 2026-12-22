import { describe, expect, it } from 'vitest';
import { linkWithoutPin } from '../src/ui/pins';

describe('links that can’t put a pin on the map', () => {
  it('flags short share links', () => {
    expect(linkWithoutPin('https://maps.app.goo.gl/AbC123xyz')).toEqual({ short: true });
    expect(linkWithoutPin('Time Out Market\nhttps://maps.app.goo.gl/AbC123xyz')).toEqual({ short: true });
  });

  it('flags Google search links and place links without a position', () => {
    expect(linkWithoutPin('https://www.google.com/search?q=pasteis+de+nata+lisbon')).toEqual({ short: false });
    expect(linkWithoutPin('https://www.google.com/maps/search/?api=1&query=Time+Out+Market')).toEqual({ short: false });
  });

  it('accepts links and text that carry a position', () => {
    expect(linkWithoutPin('https://www.google.com/maps/place/Time+Out+Market/@38.7069,-9.1459,17z')).toBeNull();
    expect(linkWithoutPin('https://www.google.com/maps/place/X/data=!3d38.7069!4d-9.1459')).toBeNull();
    expect(linkWithoutPin('38.7139, -9.1394')).toBeNull();
  });

  it('leaves plain searches and empty fields alone', () => {
    expect(linkWithoutPin('Time Out Market Lisbon')).toBeNull();
    expect(linkWithoutPin('')).toBeNull();
  });
});
