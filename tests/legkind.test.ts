import { describe, expect, it } from 'vitest';
import { kindFromText, legKind } from '../src/logic/transport';

describe('leg icon from the How text', () => {
  it('reads the way the text names', () => {
    expect(kindFromText('Walk')).toBe('walk');
    expect(kindFromText('Shuttle bus')).toBe('transit');
    expect(kindFromText('JR Nara Line')).toBe('transit');
    expect(kindFromText('Taxi')).toBe('taxi');
    expect(kindFromText('Sunbeam')).toBe('');
    // Walk then bus: not one clear way.
    expect(kindFromText('Walk to the stop, then bus')).toBe('');
  });
  it('lets the text win over an old pick, and keeps the pick otherwise', () => {
    expect(legKind({ mode: 'Walk', choice: 'transit' })).toBe('walk');
    expect(legKind({ mode: 'Sunbeam 12', choice: 'transit' })).toBe('transit');
    expect(legKind({ mode: '', choice: '' })).toBe('');
  });
});
