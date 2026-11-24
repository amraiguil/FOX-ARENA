/**
 * Walkable-floor helpers for arenas whose floor is not a plain circle: a boundary polygon
 * (x/z pairs, measured from the arena model in Blender) and a ground height grid.
 */
export type Poly = Array<[number, number]>;

export function insidePoly(p: Poly, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Closest point on the polygon outline, and its distance. */
export function closestOnPoly(p: Poly, x: number, z: number): { x: number; z: number; d: number } {
  let best = { x, z, d: Infinity };
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[j];
    const [bx, bz] = p[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const cx = ax + dx * t;
    const cz = az + dz * t;
    const d = Math.hypot(x - cx, z - cz);
    if (d < best.d) best = { x: cx, z: cz, d };
  }
  return best;
}

export interface HeightGrid {
  origin: number;
  step: number;
  n: number;
  h: Array<Array<number | null>>;
}

/** Bilinear ground height; `fallback` where the grid has no floor. */
export function heightAt(g: HeightGrid, x: number, z: number, fallback: number): number {
  const fx = (x - g.origin) / g.step;
  const fz = (z - g.origin) / g.step;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= g.n - 1 || j >= g.n - 1) return fallback;
  const tx = fx - i;
  const tz = fz - j;
  const v = (jj: number, ii: number) => g.h[jj]?.[ii] ?? null;
  const a = v(j, i), b = v(j, i + 1), c = v(j + 1, i), d = v(j + 1, i + 1);
  const vals = [a, b, c, d].filter((q): q is number => q !== null);
  if (!vals.length) return fallback;
  const avg = vals.reduce((s, q) => s + q, 0) / vals.length;
  const A = a ?? avg, B = b ?? avg, C = c ?? avg, D = d ?? avg;
  return (A * (1 - tx) + B * tx) * (1 - tz) + (C * (1 - tx) + D * tx) * tz;
}
