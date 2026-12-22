import { describe, expect, it } from 'vitest';
import { tabOrder } from '../src/features/trip/tabOrder';

describe('bottom bar tab order', () => {
  it('starts with Today, Plan, Bookings, Expenses', () => {
    expect(tabOrder(null).slice(0, 4)).toEqual(['today', 'itinerary', 'bookings', 'expenses']);
  });
  it('keeps a saved order, drops unknown tabs and adds missing ones', () => {
    const o = tabOrder(JSON.stringify(['packing', 'nope', 'today', 'packing']));
    expect(o.slice(0, 2)).toEqual(['packing', 'today']);
    expect(new Set(o).size).toBe(o.length);
    expect(o).toContain('settings');
    expect(o).not.toContain('nope');
  });
  it('falls back to the default on a broken value', () => {
    expect(tabOrder('{oops')[0]).toBe('today');
  });
});
