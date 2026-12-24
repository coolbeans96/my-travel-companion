export interface Pixel { x: number; y: number }
export interface Arrow extends Pixel {
  /** Clockwise from pointing right, in degrees. */
  angle: number;
}

/** Stops closer together than this on screen get no arrow: it would cover their numbers. */
const MIN_GAP = 64;

/**
 * One arrow between each stop and the next, from their places on the screen.
 * Halfway along, or a little further on when the same way is also walked
 * back, so the two arrows don't sit on top of each other.
 */
export function routeArrows(stops: Pixel[]): Arrow[] {
  const same = (a: Pixel, b: Pixel) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
  const out: Arrow[] = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const [a, b] = [stops[i], stops[i + 1]];
    if (Math.hypot(b.x - a.x, b.y - a.y) < MIN_GAP) continue;
    const back = stops.some((s, j) => j + 1 < stops.length && same(s, b) && same(stops[j + 1], a));
    const t = back ? 0.62 : 0.5;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI });
  }
  return out;
}
