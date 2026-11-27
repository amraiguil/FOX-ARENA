import * as THREE from 'three';

/**
 * Speed blur for the chase camera (the user's reference video): the frame is drawn into a
 * multisampled target, then streaked toward a point just above the jetski. The middle of the
 * screen (the rider) stays sharp; the water rushing under the camera at the bottom and the edges
 * smear the most. A soft warm vignette sits over it. Strength follows the speed (0 = off).
 * Tone mapping and the sRGB output happen here, so the scene is drawn linear into the target.
 */
const FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform vec2 uCenter;
uniform float uAmt;
uniform vec3 uVignette;
varying vec2 vUv;
void main() {
  vec2 d = vUv - uCenter;
  // sharp in the middle, smeared toward the bottom and the sides
  float mask = smoothstep(0.3, 0.75, length(d * vec2(1.0, 1.35)));
  float k = uAmt * mask * 0.03;
  vec3 col = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 12; i++) {
    float t = float(i) / 11.0;
    float w = 1.0 - t * 0.6;
    col += texture2D(tColor, vUv - d * k * t).rgb * w;
    wsum += w;
  }
  col /= wsum;
  float v = smoothstep(0.95, 0.35, length(d * vec2(0.9, 1.1)));
  col *= mix(uVignette, vec3(1.0), v);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SpeedBlur {
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly mat: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scene = new THREE.Scene();
  /** 0..1 */
  amount = 0;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, uCenter: { value: new THREE.Vector2(0.5, 0.46) }, uAmt: { value: 0 }, uVignette: { value: new THREE.Color('#5a3a55') } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** keep this screen point (0..1 uv) sharp: the player's jetski */
  setCenter(u: number, v: number): void {
    this.mat.uniforms.uCenter.value.set(u, v);
  }

  setVignette(c: THREE.ColorRepresentation): void {
    this.mat.uniforms.uVignette.value.set(c);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.target || this.target.width !== size.x || this.target.height !== size.y) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    }
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    this.mat.uniforms.tColor.value = this.target.texture;
    this.mat.uniforms.uAmt.value = this.amount;
    renderer.render(this.scene, this.cam);
  }

  dispose(): void {
    this.target?.dispose();
    this.mat.dispose();
    this.quad.geometry.dispose();
  }
}
