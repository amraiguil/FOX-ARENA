import { describe, expect, it } from 'vitest';
import { AssetLoader, AssetLoadError, assetUrl } from '../../src/engine/asset-loader';
import { ROSTER } from '../../src/characters/character-registry';
import { ARENAS, getArena } from '../../src/data/arenas/arenas';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('asset loading', () => {
  it('missing files reject with a descriptive AssetLoadError', async () => {
    const l = new AssetLoader();
    await expect(l.loadGLTF('assets/characters/nope/nope.glb')).rejects.toBeInstanceOf(AssetLoadError);
    await expect(l.loadGLTF('assets/characters/missing/missing.glb')).rejects.toThrow(/missing\.glb/);
  });

  it('asset urls are relative to the deployment base, never filesystem paths', () => {
    const u = assetUrl('assets/characters/fox/fox.glb');
    expect(u.endsWith('assets/characters/fox/fox.glb')).toBe(true);
    expect(u).not.toMatch(/^[A-Z]:\\|^\/home|^\/Users/);
    for (const c of ROSTER) {
      expect(c.modelPath).not.toMatch(/^\//);
      expect(c.modelPath.startsWith('assets/')).toBe(true);
    }
  });

  it('every roster model and portrait exists in public/ and is a valid GLB with a skin', () => {
    for (const c of ROSTER) {
      const p = resolve('public', c.modelPath);
      expect(existsSync(p), p).toBe(true);
      const buf = readFileSync(p);
      expect(buf.readUInt32LE(0)).toBe(0x46546c67); // 'glTF'
      const jsonLen = buf.readUInt32LE(12);
      const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
      expect(json.skins?.length, `${c.id} has no skin`).toBeGreaterThan(0);
      const nodeNames = json.nodes.map((n: { name?: string }) => n.name);
      for (const b of ['Hips', 'Head', 'UpperArm_L', 'LowerLeg_R']) expect(nodeNames, c.id).toContain(b);
      expect(json.images?.length, `${c.id} textures`).toBeGreaterThan(0);
      expect(existsSync(resolve('public', c.portraitPath!))).toBe(true);
    }
  });

  it('arena registry falls back to the first arena for unknown ids', () => {
    expect(getArena('does-not-exist').id).toBe(ARENAS[0].id);
  });
});
