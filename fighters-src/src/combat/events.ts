/** Events emitted by the simulation each frame; consumed by rendering, audio, UI and tests. */
export type GameEventType =
  | 'move-start'
  | 'hit'
  | 'block'
  | 'whiff-invuln'
  | 'armor'
  | 'counter'
  | 'projectile-spawn'
  | 'projectile-end'
  | 'clash'
  | 'super'
  | 'throw'
  | 'tech'
  | 'heal'
  | 'teleport'
  | 'jump'
  | 'land'
  | 'dash'
  | 'knockdown'
  | 'getup'
  | 'ko'
  | 'trap-set';

export interface GameEvent {
  type: GameEventType;
  frame: number;
  /** fighter index that caused the event */
  by: 0 | 1;
  target?: 0 | 1;
  x: number;
  y: number;
  moveId?: string;
  damage?: number;
  combo?: number;
  counterHit?: boolean;
  heavy?: boolean;
  color?: string;
  vfx?: string;
  sfx?: string;
}
