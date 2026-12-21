import { describe, expect, it } from 'vitest';
import { dayViews, isSwapped, resetDays, swapDays } from '../src/logic/dayswap';
import { nightsSummary } from '../src/logic/itinerary';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';

const trip = () => normalizeTrip(demo);

describe('day swap', () => {
  it('starts in the original order', () => {
    const v = dayViews(trip());
    expect(v.map((d) => d.content.id)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
    expect(v.every((d) => d.movedFrom === null)).toBe(true);
  });

  it('swaps plans but keeps dates in place', () => {
    const t = swapDays(trip(), 1, 2);
    const v = dayViews(t);
    expect(v.map((d) => d.date)).toEqual(['2027-05-12', '2027-05-13', '2027-05-14', '2027-05-15', '2027-05-16']);
    expect(v[1].content.title).toBe(demo.days[2].title);
    expect(v[2].content.title).toBe(demo.days[1].title);
    expect(v[1].movedFrom).toBe(3);
    expect(v[2].movedFrom).toBe(2);
    expect(isSwapped(t)).toBe(true);
  });

  it('chains swaps', () => {
    let t = swapDays(trip(), 0, 1);
    t = swapDays(t, 1, 4);
    expect(dayViews(t).map((d) => d.content.id)).toEqual(['d2', 'd5', 'd3', 'd4', 'd1']);
  });

  it('swapping back clears the order', () => {
    const t = swapDays(swapDays(trip(), 1, 3), 1, 3);
    expect(t.planOrder).toEqual([]);
    expect(isSwapped(t)).toBe(false);
  });

  it('reset restores the original plan', () => {
    const t = resetDays(swapDays(trip(), 0, 4));
    expect(dayViews(t).map((d) => d.content.id)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
  });

  it('ignores out-of-range and same-day swaps', () => {
    const t = trip();
    expect(swapDays(t, 2, 2)).toBe(t);
    expect(swapDays(t, -1, 2)).toBe(t);
    expect(swapDays(t, 0, 9)).toBe(t);
  });

  it('survives export and import', () => {
    const t = normalizeTrip(JSON.parse(JSON.stringify(swapDays(trip(), 0, 2))));
    expect(dayViews(t)[0].content.id).toBe('d3');
  });

  it('falls back to the original order if the saved order is broken', () => {
    const t = { ...trip(), planOrder: ['d1', 'd2'] };
    expect(dayViews(t).map((d) => d.content.id)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
  });
});

describe('nights summary', () => {
  it('counts consecutive nights per base', () => {
    expect(nightsSummary(trip())).toBe('3 nights Lisbon, 1 night Porto');
  });
});
