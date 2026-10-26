import type { Box } from './types';

/** World-space axis-aligned rectangle */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Convert a facing-relative box at (ox, oy) into a world rectangle. */
export function boxToWorld(box: Box, ox: number, oy: number, facing: 1 | -1, out?: Rect): Rect {
  const cx = ox + box.x * facing;
  const cy = oy + box.y;
  const r = out ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
  r.x0 = cx - box.w / 2;
  r.x1 = cx + box.w / 2;
  r.y0 = cy - box.h / 2;
  r.y1 = cy + box.h / 2;
  return r;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

export function anyOverlap(as: Rect[], bs: Rect[]): boolean {
  for (const a of as) for (const b of bs) if (overlaps(a, b)) return true;
  return false;
}

/** Midpoint of the intersection of two rectangles - used to place hit sparks. */
export function contactPoint(a: Rect, b: Rect): { x: number; y: number } {
  const x0 = Math.max(a.x0, b.x0);
  const x1 = Math.min(a.x1, b.x1);
  const y0 = Math.max(a.y0, b.y0);
  const y1 = Math.min(a.y1, b.y1);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

export type Posture = 'stand' | 'crouch' | 'air' | 'down';

/** Standard hurtboxes derived from the character's body size and posture. */
export function bodyHurtboxes(height: number, width: number, posture: Posture): Box[] {
  switch (posture) {
    case 'stand':
      return [
        { x: 0.02, y: height * 0.82, w: width * 1.1, h: height * 0.36 }, // head + shoulders
        { x: 0, y: height * 0.4, w: width * 1.5, h: height * 0.8 }, // torso + legs
      ];
    case 'crouch':
      return [
        { x: 0.04, y: height * 0.48, w: width * 1.2, h: height * 0.3 },
        { x: 0, y: height * 0.2, w: width * 1.7, h: height * 0.4 },
      ];
    case 'air':
      return [{ x: 0, y: height * 0.5, w: width * 1.4, h: height * 0.75 }];
    case 'down':
      return [{ x: 0, y: 0.15, w: height * 0.9, h: 0.3 }];
  }
}
