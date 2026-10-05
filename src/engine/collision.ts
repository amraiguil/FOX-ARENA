import type { Box, Fighter } from '../types';

export const STAGE_MIN = -8;
export const STAGE_MAX = 8;
export const FIXED_DT = 1 / 60;

export function worldBox(fighter: Fighter, box: Box): Box {
  return { x: fighter.x + box.x * fighter.facing, y: fighter.y + box.y, w: box.w, h: box.h };
}
export function overlaps(a: Box, b: Box): boolean {
  return a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 && Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
}
export function hurtbox(fighter: Fighter): Box {
  const low = fighter.y <= .02 && (fighter.state === 'crouch' || fighter.currentInput.y < 0 && !fighter.move || fighter.move?.posture === 'crouch');
  const box = fighter.character.hurtbox;
  return worldBox(fighter, low ? { ...box, y: box.y * .6, h: box.h * .6 } : box);
}
export function pushbox(fighter: Fighter): Box {
  return { x: fighter.x, y: fighter.y + 1, w: fighter.character.hurtbox.w + .03, h: 2 };
}
export function attackBox(fighter: Fighter): Box | null {
  const move = fighter.move;
  if (!move || move.projectile || fighter.moveFrame < move.startup || fighter.moveFrame >= move.startup + move.active) return null;
  return worldBox(fighter, move.hitbox);
}
export function constrainFighters(fighters: [Fighter, Fighter]): void {
  for (const fighter of fighters) fighter.x = Math.max(STAGE_MIN, Math.min(STAGE_MAX, fighter.x));
  const [a, b] = fighters;
  const ap = pushbox(a), bp = pushbox(b);
  if (!overlaps(ap, bp)) return;
  const sign = a.x <= b.x ? 1 : -1;
  const penetration = (ap.w + bp.w) / 2 - Math.abs(a.x - b.x);
  a.x -= sign * penetration / 2;
  b.x += sign * penetration / 2;
  // If one fighter is cornered, transfer unresolved separation to the other.
  if (a.x < STAGE_MIN) { b.x += STAGE_MIN - a.x; a.x = STAGE_MIN; }
  if (a.x > STAGE_MAX) { b.x -= a.x - STAGE_MAX; a.x = STAGE_MAX; }
  if (b.x < STAGE_MIN) { a.x += STAGE_MIN - b.x; b.x = STAGE_MIN; }
  if (b.x > STAGE_MAX) { a.x -= b.x - STAGE_MAX; b.x = STAGE_MAX; }
}
