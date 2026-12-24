import { describe, expect, it } from 'vitest';
import { routeArrows } from '../src/ui/map/arrows';

describe('arrows between stops on the map', () => {
  it('point from each stop to the next, halfway along', () => {
    expect(routeArrows([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 200 }])).toEqual([
      { x: 50, y: 0, angle: 0 },
      { x: 100, y: 100, angle: 90 }, // down the screen
    ]);
    expect(routeArrows([{ x: 100, y: 0 }, { x: 0, y: 0 }])[0].angle).toBe(180);
  });

  it('are left out between stops too close to fit one', () => {
    expect(routeArrows([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 0 }, { x: 240, y: 0 }])).toHaveLength(1);
    expect(routeArrows([{ x: 0, y: 0 }])).toEqual([]);
    expect(routeArrows([])).toEqual([]);
  });

  it('don’t overlap when going somewhere and back', () => {
    const [there, back] = routeArrows([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }]);
    expect(there.angle).toBe(0);
    expect(back.angle).toBe(180);
    expect(there.x - back.x).toBeGreaterThan(20);
  });
});
