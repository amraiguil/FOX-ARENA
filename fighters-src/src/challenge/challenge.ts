/**
 * FOX Ultimate Challenge: the same two competitors play one game after another and the stage
 * results add up. Stages are listed here; a stage that is not built yet is `available: false` and
 * is shown as "Coming soon". Adding one later means flipping that flag and registering a runner for
 * its id in the app (see App.runStage): nothing else in the challenge changes.
 */
export type StageId = 'fight' | 'jetski' | 'stage3';

export interface StageDef {
  id: StageId;
  name: string;
  blurb: string;
  available: boolean;
}

export const STAGES: StageDef[] = [
  { id: 'fight', name: 'FOX Fighting Arena', blurb: 'Best of three rounds at the castle gate', available: true },
  { id: 'jetski', name: 'FOX Jetski Racing', blurb: 'Three races on three courses', available: true },
  { id: 'stage3', name: 'Stage 3', blurb: 'A third game is on its way', available: false },
];

/** Stage points: a stage win is worth 3, a loss 1, a drawn stage 2 each. */
export const STAGE_POINTS = { win: 3, loss: 1, draw: 2 } as const;

export interface StageResult {
  stage: StageId;
  /** competitor index (0 = the player, 1 = the rival), or null for a drawn stage */
  winner: 0 | 1 | null;
  /** one line for the results table, e.g. "2 rounds to 1" */
  detail: string;
}

export interface ChallengeVerdict {
  points: [number, number];
  leader: 0 | 1 | null;
  /** stages played out of the stages that exist so far */
  played: number;
  /** true while a listed stage is still "coming soon": the verdict is a preview, not a championship */
  preview: boolean;
}

export class Challenge {
  readonly results: StageResult[] = [];

  /** The next stage to play, or null when every available stage is done. */
  next(): StageDef | null {
    return STAGES.find((s) => s.available && !this.results.some((r) => r.stage === s.id)) ?? null;
  }

  /** Stage number (1-based) of a stage id. */
  static number(id: StageId): number {
    return STAGES.findIndex((s) => s.id === id) + 1;
  }

  record(r: StageResult): void {
    if (!this.results.some((x) => x.stage === r.stage)) this.results.push(r);
  }

  verdict(): ChallengeVerdict {
    const points: [number, number] = [0, 0];
    for (const r of this.results) {
      if (r.winner === null) {
        points[0] += STAGE_POINTS.draw;
        points[1] += STAGE_POINTS.draw;
      } else {
        points[r.winner] += STAGE_POINTS.win;
        points[1 - r.winner] += STAGE_POINTS.loss;
      }
    }
    return {
      points,
      leader: points[0] === points[1] ? null : points[0] > points[1] ? 0 : 1,
      played: this.results.length,
      preview: STAGES.some((s) => !s.available),
    };
  }
}
