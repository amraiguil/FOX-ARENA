import * as THREE from 'three';
import { Effects } from '../vfx/effects';
import type { HitEvent, Projectile3D } from './combat3d';
import type { Fighter3D } from './fighter3d';
import type { ArenaView } from './view3d';

interface Ring {
  mesh: THREE.Mesh;
  life: number;
  max: number;
  grow: number;
}

interface Trail {
  view: ArenaView;
  bone: string;
  mesh: THREE.Mesh;
  pts: THREE.Vector3[];
  color: THREE.Color;
  active: boolean;
}

interface Shard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

/**
 * Original FOX Fighters combat effects in 3D: neon impact sparks, shockwave rings, dust,
 * attack trails that follow the striking hand or foot, glowing projectiles, ultimate auras,
 * guard flashes and crystal shards. Colours come from each character (FOX neon green,
 * NULL dark red, ...).
 */
export class ArenaFx {
  readonly fx = new Effects(900);
  readonly group = new THREE.Group();
  private rings: Ring[] = [];
  private readonly ringGeo = new THREE.RingGeometry(0.85, 1, 48);
  private readonly trails: Trail[] = [];
  private readonly projMeshes = new Map<number, THREE.Mesh>();
  private readonly projGeo = new THREE.IcosahedronGeometry(1, 2);
  private shards: Shard[] = [];
  private readonly shardGeo = new THREE.OctahedronGeometry(0.16, 0);
  private readonly shardMat = new THREE.MeshStandardMaterial({ color: 0x7dff3a, emissive: 0x58ff14, emissiveIntensity: 1.4, transparent: true });
  quality: 'low' | 'medium' | 'high' = 'high';

  constructor() {
    this.group.add(this.fx.group);
  }

  /** One ribbon trail per striking limb of each fighter. */
  addFighter(view: ArenaView, f: Fighter3D): void {
    for (const bone of ['Hand_R', 'Hand_L', 'Foot_R', 'Foot_L']) {
      const n = 14;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
      geo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(n * 2), 1));
      const idx: number[] = [];
      for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      geo.setIndex(idx);
      const color = new THREE.Color(f.def.color);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uColor: { value: color } },
        vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor * 1.6, vA * 0.85); }',
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.trails.push({ view, bone, mesh, pts: [], color, active: false });
    }
  }

  ring(pos: THREE.Vector3, color: string, size: number, life = 0.35, flat = true): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.copy(pos);
    if (flat) mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(0.2);
    this.group.add(mesh);
    this.rings.push({ mesh, life, max: life, grow: size });
  }

  dust(at: THREE.Vector3, amount: number, color = '#c9bda0'): void {
    for (let i = 0; i < amount; i++) {
      const a = Math.random() * Math.PI * 2;
      this.fx.emit({ tex: 'smoke', pos: new THREE.Vector3(at.x + Math.cos(a) * 0.3, at.y + 0.1, at.z + Math.sin(a) * 0.3), vel: new THREE.Vector3(Math.cos(a) * (1 + Math.random()), 0.4 + Math.random() * 0.6, Math.sin(a) * (1 + Math.random())), color, life: 0.6 + Math.random() * 0.3, size: 0.5, size1: 1.3, additive: false, opacity: 0.55 });
    }
  }

  sparks(at: THREE.Vector3, color: string, n: number, speed: number): void {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      this.fx.emit({ tex: 'spark', pos: at.clone(), vel: v, color, life: 0.25 + Math.random() * 0.25, size: 0.28, size1: 0.05, gravity: 6 });
    }
  }

  /** React to combat events. */
  handle(ev: HitEvent, floorY: number): void {
    const c = ev.color;
    switch (ev.type) {
      case 'hit': {
        const s = ev.strength;
        this.fx.emit({ tex: 'star', pos: ev.pos.clone(), color: '#ffffff', life: 0.12, size: 0.6 + s * 0.35, size1: 1.2 + s * 0.6, onTop: true });
        this.fx.emit({ tex: 'glow', pos: ev.pos.clone(), color: c, life: 0.22, size: 1 + s * 0.5, size1: 2 + s, opacity: 0.9 });
        this.sparks(ev.pos, c, 8 + s * 6, 5 + s * 2);
        if (s >= 2) this.ring(ev.pos, c, 1.4 + s * 0.8, 0.3, false);
        if (s >= 3) this.dust(new THREE.Vector3(ev.pos.x, floorY, ev.pos.z), 10);
        break;
      }
      case 'block':
        this.fx.emit({ tex: 'ring', pos: ev.pos.clone(), color: '#9fe8ff', life: 0.18, size: 0.8, size1: 1.6 });
        this.sparks(ev.pos, '#d8f6ff', 6, 4);
        break;
      case 'perfect':
        this.ring(ev.pos, '#ffffff', 3.2, 0.4, false);
        this.fx.emit({ tex: 'star', pos: ev.pos.clone(), color: '#ffffff', life: 0.25, size: 1, size1: 2.6, onTop: true });
        break;
      case 'guard_break':
        this.ring(ev.pos, '#ffd23a', 3, 0.45, false);
        this.sparks(ev.pos, '#ffd23a', 24, 7);
        break;
      case 'evade':
        this.ring(ev.pos, ev.color, 2.2, 0.35, false);
        break;
      case 'ko':
        this.ring(new THREE.Vector3(ev.pos.x, floorY + 0.05, ev.pos.z), c, 7, 0.8);
        this.sparks(ev.pos, c, 40, 9);
        break;
      case 'break':
        for (let i = 0; i < 16; i++) {
          const m = new THREE.Mesh(this.shardGeo, this.shardMat);
          m.position.set(ev.pos.x + (Math.random() - 0.5) * 0.8, floorY + 0.3 + Math.random() * 1.6, ev.pos.z + (Math.random() - 0.5) * 0.8);
          m.scale.setScalar(0.6 + Math.random() * 1.4);
          this.group.add(m);
          this.shards.push({ mesh: m, vel: new THREE.Vector3((Math.random() - 0.5) * 7, 3 + Math.random() * 5, (Math.random() - 0.5) * 7), spin: new THREE.Vector3(Math.random() * 9, Math.random() * 9, 0), life: 1.6 });
        }
        this.ring(new THREE.Vector3(ev.pos.x, floorY + 0.05, ev.pos.z), '#9dff4a', 4, 0.5);
        this.sparks(ev.pos, '#b6ff3b', 20, 6);
        break;
      case 'obstacle_hit':
        this.sparks(ev.pos, '#b6ff3b', 10, 4);
        break;
      case 'clash':
        this.ring(ev.pos, '#ffffff', 3, 0.35, false);
        this.sparks(ev.pos, '#ffffff', 24, 8);
        break;
      case 'ultimate_connect':
        this.ring(ev.pos, c, 5, 0.6, false);
        break;
    }
  }

  /** Fighter-driven effects every frame: trails on strikes, auras, dust on landings. */
  updateFighters(fighters: Fighter3D[], floorY: number): void {
    for (const f of fighters) {
      if (f.state === 'attack' && f.move) {
        const d = f.move.def;
        if (d.kind === 'ultimate' || d.kind === 'special') {
          if (Math.random() < (this.quality === 'low' ? 0.3 : 0.8)) {
            const p = new THREE.Vector3(f.pos.x + (Math.random() - 0.5) * 0.9, f.pos.y + Math.random() * f.stats.height, f.pos.z + (Math.random() - 0.5) * 0.9);
            this.fx.emit({ tex: 'glow', pos: p, vel: new THREE.Vector3(0, 2 + Math.random() * 2, 0), color: d.color, life: 0.5, size: 0.55, size1: 0.05 });
          }
        }
      }
      if (f.state === 'move' && f.sprinting && f.grounded && Math.random() < 0.3) this.dust(new THREE.Vector3(f.pos.x, floorY, f.pos.z), 1);
      for (const e of f.events) {
        if (e.type === 'land' && (e.speed as number) > 7) this.dust(new THREE.Vector3(f.pos.x, floorY, f.pos.z), 6);
        if (e.type === 'land_hard') {
          this.dust(new THREE.Vector3(f.pos.x, floorY, f.pos.z), 12);
          this.ring(new THREE.Vector3(f.pos.x, floorY + 0.04, f.pos.z), '#d9cfb0', 2.6, 0.45);
        }
        if (e.type === 'dodge') {
          this.dust(new THREE.Vector3(f.pos.x, floorY, f.pos.z), 4);
          this.fx.emit({ tex: 'glow', pos: f.chest(), color: f.def.color, life: 0.25, size: 1.4, size1: 0.2, opacity: 0.5 });
        }
        if (e.type === 'double_jump') this.ring(new THREE.Vector3(f.pos.x, f.pos.y, f.pos.z), f.def.color, 1.6, 0.3);
        if (e.type === 'attack_start' && (e.kind === 'ultimate' || e.kind === 'special')) this.ring(new THREE.Vector3(f.pos.x, floorY + 0.05, f.pos.z), f.def.color, e.kind === 'ultimate' ? 6 : 3, 0.5);
        if (e.type === 'wall') this.sparks(f.chest(), '#ffffff', 12, 5);
      }
    }
  }

  syncProjectiles(list: readonly Projectile3D[]): void {
    const live = new Set<number>();
    for (const p of list) {
      live.add(p.id);
      let m = this.projMeshes.get(p.id);
      if (!m) {
        m = new THREE.Mesh(this.projGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(p.spec.color).multiplyScalar(1.8), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
        m.scale.setScalar(p.spec.radius * 0.8);
        this.group.add(m);
        this.projMeshes.set(p.id, m);
      }
      m.position.copy(p.pos);
      m.rotation.y += 0.3;
      this.fx.emit({ tex: 'glow', pos: p.pos.clone(), color: p.spec.color, life: 0.3, size: p.spec.radius * 2.6, size1: 0.1, opacity: 0.8 });
      if (Math.random() < 0.5) this.fx.emit({ tex: 'spark', pos: p.pos.clone(), vel: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2), color: '#ffffff', life: 0.2, size: 0.15 });
    }
    for (const [id, m] of this.projMeshes)
      if (!live.has(id)) {
        (m.material as THREE.Material).dispose();
        m.removeFromParent();
        this.projMeshes.delete(id);
        this.ring(m.position.clone(), '#ffffff', 1.4, 0.25, false);
      }
  }

  update(dt: number): void {
    this.fx.update(dt);
    for (const r of this.rings) {
      r.life -= dt;
      const t = 1 - r.life / r.max;
      r.mesh.scale.setScalar(0.2 + r.grow * t);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      if (r.life <= 0) {
        (r.mesh.material as THREE.Material).dispose();
        r.mesh.removeFromParent();
      }
    }
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const s of this.shards) {
      s.life -= dt;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.mesh.position.y < 0.1) {
        s.mesh.position.y = 0.1;
        s.vel.multiplyScalar(0.5);
        s.vel.y = Math.abs(s.vel.y) * 0.3;
      }
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      if (s.life <= 0) s.mesh.removeFromParent();
    }
    this.shards = this.shards.filter((s) => s.life > 0);
    // attack trails
    for (const tr of this.trails) {
      const f = tr.view.f;
      const striking = f.state === 'attack' && !!f.move && f.move.frame >= f.move.def.startup - 2 && f.move.frame <= f.move.def.startup + f.move.def.active + 3;
      const pos = tr.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const al = tr.mesh.geometry.attributes.alpha as THREE.BufferAttribute;
      const p = striking ? tr.view.bone(tr.bone) : null;
      if (p) {
        tr.pts.unshift(p.clone());
        if (tr.pts.length > 14) tr.pts.pop();
      } else if (tr.pts.length) tr.pts.pop();
      const n = 14;
      for (let i = 0; i < n; i++) {
        const q = tr.pts[Math.min(i, tr.pts.length - 1)];
        if (!q) {
          al.setX(i * 2, 0);
          al.setX(i * 2 + 1, 0);
          continue;
        }
        const w = 0.16 * (1 - i / n);
        pos.setXYZ(i * 2, q.x, q.y + w, q.z);
        pos.setXYZ(i * 2 + 1, q.x, q.y - w, q.z);
        const a = i < tr.pts.length ? 1 - i / n : 0;
        al.setX(i * 2, a);
        al.setX(i * 2 + 1, a);
      }
      pos.needsUpdate = true;
      al.needsUpdate = true;
    }
  }

  dispose(): void {
    this.fx.dispose();
    for (const tr of this.trails) {
      tr.mesh.geometry.dispose();
      (tr.mesh.material as THREE.Material).dispose();
    }
    for (const m of this.projMeshes.values()) (m.material as THREE.Material).dispose();
    this.ringGeo.dispose();
    this.projGeo.dispose();
    this.shardGeo.dispose();
    this.shardMat.dispose();
    this.group.removeFromParent();
  }
}
