import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** Resolve a public asset path against Vite's base URL (works at "/" and sub-paths). */
export function assetUrl(path: string): string {
  const base = import.meta.env?.BASE_URL ?? '/';
  const clean = path.replace(/^\/+/, '');
  return base.endsWith('/') ? base + clean : `${base}/${clean}`;
}

export class AssetLoadError extends Error {
  constructor(
    public readonly url: string,
    cause: unknown,
  ) {
    super(`Failed to load asset "${url}": ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export type ProgressFn = (loaded: number, total: number, url: string) => void;

/**
 * Loads and caches GLB models. Each request returns a fresh skinned clone so the
 * same character can appear twice (mirror matches) without re-downloading.
 */
export class AssetLoader {
  private readonly loader: GLTFLoader;
  private readonly cache = new Map<string, Promise<GLTF>>();
  private readonly textures = new Map<string, Promise<THREE.Texture>>();
  readonly manager: THREE.LoadingManager;

  constructor(onProgress?: ProgressFn) {
    this.manager = new THREE.LoadingManager();
    if (onProgress) this.manager.onProgress = (url, loaded, total) => onProgress(loaded, total, url);
    this.loader = new GLTFLoader(this.manager);
    // the FOX arena model is meshopt-compressed (same geometry, smaller download)
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  /**
   * Packaged builds (scripts/package-artifact.sh) ship models as "*.gltf.json" with a base64
   * geometry buffer and external textures. Some hosts block fetch() of data: URLs, so the
   * buffer is decoded here and handed to the parser as a GLB container in memory.
   */
  private async loadPackaged(url: string, onBytes?: (frac: number) => void): Promise<GLTF> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    onBytes?.(0.7);
    const json = (await res.json()) as { buffers: Array<{ uri?: string; byteLength: number }> };
    const uri = json.buffers[0]?.uri ?? '';
    const comma = uri.indexOf(',');
    if (!uri.startsWith('data:') || comma < 0) throw new Error('packaged model has no embedded buffer');
    const bin = atob(uri.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    delete json.buffers[0].uri;
    const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    const jsonLen = Math.ceil(jsonBytes.length / 4) * 4;
    const binLen = Math.ceil(bytes.length / 4) * 4;
    const glb = new ArrayBuffer(12 + 8 + jsonLen + 8 + binLen);
    const dv = new DataView(glb);
    const u8 = new Uint8Array(glb);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, glb.byteLength, true);
    dv.setUint32(12, jsonLen, true);
    dv.setUint32(16, 0x4e4f534a, true);
    u8.set(jsonBytes, 20);
    u8.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen);
    dv.setUint32(20 + jsonLen, binLen, true);
    dv.setUint32(24 + jsonLen, 0x004e4942, true);
    u8.set(bytes, 28 + jsonLen);
    const resourcePath = url.slice(0, url.lastIndexOf('/') + 1);
    onBytes?.(0.9);
    return new Promise<GLTF>((resolve, reject) => this.loader.parse(glb, resourcePath, resolve, reject));
  }

  loadGLTF(path: string, onBytes?: (frac: number) => void): Promise<GLTF> {
    const url = assetUrl(path);
    let p = this.cache.get(url);
    if (!p && url.endsWith('.gltf.json')) {
      p = this.loadPackaged(url, onBytes).catch((e) => {
        throw new AssetLoadError(url, e);
      });
      this.cache.set(url, p);
      p.catch(() => this.cache.delete(url));
    }
    if (!p) {
      p = new Promise<GLTF>((resolve, reject) => {
        try {
          this.loader.load(
            url,
            (g) => resolve(g),
            (ev) => {
              if (onBytes && ev.lengthComputable && ev.total > 0) onBytes(ev.loaded / ev.total);
            },
            (err) => reject(new AssetLoadError(url, err)),
          );
        } catch (err) {
          reject(new AssetLoadError(url, err));
        }
      });
      this.cache.set(url, p);
      p.catch(() => this.cache.delete(url));
    }
    return p;
  }

  /** Fresh, independently animatable copy of a skinned model. */
  async instance(path: string, onBytes?: (frac: number) => void): Promise<THREE.Object3D> {
    const g = await this.loadGLTF(path, onBytes);
    const obj = cloneSkinned(g.scene);
    // animation clips baked into the file (shared, read-only)
    obj.userData.clips = g.animations;
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false; // skinned bounds don't follow animation
        // independent material per instance so hit flashes don't leak to the mirror-match twin
        const mat = m.material as THREE.MeshStandardMaterial;
        m.material = mat.clone();
      }
    });
    return obj;
  }

  texture(path: string): Promise<THREE.Texture> {
    const url = assetUrl(path);
    let p = this.textures.get(url);
    if (!p) {
      p = new THREE.TextureLoader(this.manager).loadAsync(url).catch((e) => {
        throw new AssetLoadError(url, e);
      });
      this.textures.set(url, p);
    }
    return p;
  }

  dispose(): void {
    for (const p of this.cache.values()) {
      p.then((g) =>
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            const mat = m.material as THREE.MeshStandardMaterial;
            mat.map?.dispose();
            mat.normalMap?.dispose();
            mat.roughnessMap?.dispose();
            mat.dispose();
          }
        }),
      ).catch(() => undefined);
    }
    this.cache.clear();
  }
}
