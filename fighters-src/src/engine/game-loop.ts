import { SIM_HZ } from '../combat/types';

/**
 * Fixed-step simulation (60 Hz) decoupled from the render loop.
 * Combat timing is identical on 30, 60, 144 Hz displays.
 */
export class GameLoop {
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  /** simulation speed multiplier (slow motion on KO) */
  timeScale = 1;
  readonly step = 1 / SIM_HZ;
  /** catch-up cap per render frame; raise with ?maxsteps=N for automated tests on software renderers */
  private readonly maxSteps = Math.max(1, Math.min(60, Number(new URLSearchParams(globalThis.location?.search ?? '').get('maxsteps')) || 6));
  simFrames = 0;

  constructor(
    private readonly simulate: () => void,
    private readonly render: (dt: number, alpha: number) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    const tick = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (dt > 0.25) dt = 0.25; // tab was hidden
      this.acc += dt * this.timeScale;
      let n = 0;
      while (this.acc >= this.step && n < this.maxSteps) {
        this.simulate();
        this.simFrames++;
        this.acc -= this.step;
        n++;
      }
      if (n === this.maxSteps) this.acc = 0;
      this.render(dt, this.acc / this.step);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  get isRunning(): boolean {
    return this.running;
  }
}
