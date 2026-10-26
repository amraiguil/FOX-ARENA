import { boxToWorld, type Rect } from './hitbox-system';
import type { ProjectileSpec } from './types';

let nextId = 1;

export class Projectile {
  readonly id = nextId++;
  readonly owner: 0 | 1;
  readonly spec: ProjectileSpec;
  readonly facing: 1 | -1;
  readonly strength: 0 | 1 | 2;
  readonly moveId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age = 0;
  hitsLeft: number;
  lastHitFrame = -999;
  durability: number;
  alive = true;
  /** set when the projectile has finished (for VFX fade) */
  endReason: '' | 'hit' | 'block' | 'clash' | 'expired' | 'wall' | 'ground' = '';

  constructor(owner: 0 | 1, spec: ProjectileSpec, x: number, y: number, facing: 1 | -1, strength: 0 | 1 | 2, moveId: string, speedMul: number) {
    this.owner = owner;
    this.spec = spec;
    this.x = x;
    this.y = y;
    this.facing = facing;
    this.strength = strength;
    this.moveId = moveId;
    this.vx = spec.vx * facing * speedMul;
    this.vy = spec.vy;
    this.hitsLeft = spec.hits;
    this.durability = spec.durability;
  }
  /** damage multiplier captured at spawn (EX specials, MAX Mode) */
  powerMul = 1;

  rect(out?: Rect): Rect {
    return boxToWorld({ x: 0, y: 0, w: this.spec.w, h: this.spec.h }, this.x, this.y, this.facing, out);
  }

  step(stageLeft: number, stageRight: number): void {
    if (!this.alive) return;
    this.age++;
    if (this.spec.trap && this.y <= this.spec.h / 2 + 0.001) {
      this.vx = 0;
      this.vy = 0;
    }
    this.vy -= this.spec.gravity ?? 0;
    this.x += this.vx;
    this.y += this.vy;
    const floor = this.spec.h / 2;
    if (this.y < floor) {
      this.y = floor;
      if (this.spec.diesOnGround) this.kill('ground');
      else if (!this.spec.trap) this.vy = 0;
    }
    if (this.age >= this.spec.lifetime) this.kill('expired');
    if (this.x < stageLeft - 1 || this.x > stageRight + 1) this.kill('wall');
  }

  canHit(frame: number): boolean {
    return this.alive && this.hitsLeft > 0 && frame - this.lastHitFrame >= this.spec.hitInterval;
  }

  kill(reason: Projectile['endReason']): void {
    if (!this.alive) return;
    this.alive = false;
    this.endReason = reason;
  }
}
