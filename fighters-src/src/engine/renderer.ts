import * as THREE from 'three';

export class WebGLUnavailableError extends Error {}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export interface RendererOptions {
  quality: 'low' | 'high';
}

/** Owns the WebGL renderer, the canvas and resize handling. */
export class Renderer {
  readonly three: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private quality: 'low' | 'high';
  private onResizeCbs: Array<(w: number, h: number) => void> = [];

  constructor(container: HTMLElement, opts: RendererOptions) {
    if (!webglAvailable()) throw new WebGLUnavailableError('WebGL is not available in this browser.');
    this.quality = opts.quality;
    this.three = new THREE.WebGLRenderer({ antialias: opts.quality === 'high', powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.three.outputColorSpace = THREE.SRGBColorSpace;
    this.three.toneMapping = THREE.ACESFilmicToneMapping;
    this.three.toneMappingExposure = 1.05;
    this.three.shadowMap.enabled = opts.quality === 'high';
    this.three.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvas = this.three.domElement;
    this.canvas.id = 'game-canvas';
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      document.dispatchEvent(new CustomEvent('fox:context-lost'));
    });
    container.appendChild(this.canvas);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(q: 'low' | 'high'): void {
    this.quality = q;
    this.three.shadowMap.enabled = q === 'high';
    this.resize();
  }

  onResize(cb: (w: number, h: number) => void): void {
    this.onResizeCbs.push(cb);
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const maxRatio = this.quality === 'high' ? 2 : 1;
    this.three.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
    this.three.setSize(w, h);
    for (const cb of this.onResizeCbs) cb(w, h);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.three.render(scene, camera);
  }
}
