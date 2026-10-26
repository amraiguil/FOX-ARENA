import type { GameEvent } from '../combat/events';

import { assetUrl } from '../engine/asset-loader';
import { SFX_FILES } from './sfx-manifest';

/**
 * Sound: recorded effects (generated with ElevenLabs, listed in sfx-manifest.ts and stored in
 * public/assets/audio/sfx) are played when they have loaded; anything missing falls back to a
 * sound synthesized at runtime with WebAudio, so the game is never silent.
 */

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private musicNodes: AudioNode[] = [];
  volume = 0.7;
  musicVolume = 0.35;
  private musicTimer = 0;
  private samples = new Map<string, AudioBuffer>();
  private loading = false;
  private fighters: [string, string] = ['', ''];
  private lastVoice = [0, 0];
  private ambience: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wantAmbience = false;

  /** Must be called from a user gesture (browser autoplay rules). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
    void this.loadSamples();
  }

  /** Fetch and decode every recorded effect; failures just leave the synthesized fallback. */
  private async loadSamples(): Promise<void> {
    if (!this.ctx || this.loading) return;
    this.loading = true;
    const ctx = this.ctx;
    const load = async (name: string) => {
      try {
        const res = await fetch(assetUrl(`assets/audio/sfx/${name}.mp3`));
        if (!res.ok) return;
        this.samples.set(name, await ctx.decodeAudioData(await res.arrayBuffer()));
        if (name === 'ambience_castle' && this.wantAmbience) this.startAmbience();
      } catch {
        /* keep the synthesized fallback */
      }
    };
    // small batches keep the first fight responsive while the rest stream in
    // announcer lines first so the first round's "Round 1... Ready... GO!" is never missed
    const order = [...SFX_FILES.filter((n) => n.startsWith('ann_')), ...SFX_FILES.filter((n) => !n.startsWith('ann_'))];
    for (let i = 0; i < order.length; i += 8) await Promise.all(order.slice(i, i + 8).map(load));
  }

  /**
   * Announcer voice (ElevenLabs recordings). Returns false when there is no line for this call
   * or it has not loaded, so the caller can fall back to the synthesized sting.
   */
  announcer(text: string): boolean {
    const t = text.toUpperCase();
    const name =
      t === 'ROUND 1' ? 'ann_round1' : t === 'ROUND 2' ? 'ann_round2' : t === 'FINAL ROUND' ? 'ann_final' :
      t === 'READY' ? 'ann_ready' : t === 'GO!' ? 'ann_go' : t === 'K.O.' || t === 'DOUBLE K.O.' ? 'ann_ko' :
      t === 'TIME' ? 'ann_timeover' : t === 'PERFECT' ? 'ann_perfect' : t === 'MAX MODE' ? 'ann_maxmode' : t === 'CLIMAX' ? 'ann_climax' : null;
    if (!name) return false;
    if (this.sample(name, 1.1)) return true;
    // until the recorded announcer lines are in, READY and GO use the browser's own voice
    if (t === 'READY' || t === 'GO!') return this.speak(t === 'READY' ? 'Reaaady' : 'Go!', t === 'READY' ? 0.55 : 1.05);
    return false;
  }

  /** Speech-synthesis stand-in for the announcer (deep, loud, English voice if the browser has one). */
  private speak(text: string, rate: number): boolean {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || !this.ctx || this.volume <= 0) return false;
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const voices = synth.getVoices();
      u.voice = voices.find((v) => /en-(US|GB)/i.test(v.lang) && /male|david|daniel|guy|george|fred/i.test(v.name)) ?? voices.find((v) => /^en/i.test(v.lang)) ?? null;
      u.rate = rate;
      u.pitch = 0.55;
      u.volume = Math.min(1, this.volume * 1.2);
      synth.speak(u);
      return true;
    } catch {
      return false;
    }
  }

  /** Which characters are fighting, so their own voices and specials are used. */
  setFighters(ids: [string, string]): void {
    this.fighters = ids;
  }

  /** Play a recorded effect if it is loaded. Returns false when it is not, so callers can fall back. */
  private sample(name: string, gain = 1, rate = 1): boolean {
    const buf = this.samples.get(name);
    if (!buf || !this.ctx || !this.master) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start();
    return true;
  }

  private voice(i: 0 | 1, kind: 'attack' | 'hurt' | 'ko', gain = 0.8): void {
    const id = this.fighters[i];
    if (!id || !this.ctx) return;
    // one voice line at a time per fighter, so a combo does not turn into a stream of cries
    const now = this.ctx.currentTime;
    if (kind !== 'ko' && now - this.lastVoice[i] < 0.9) return;
    if (this.sample(`vo_${id}_${kind}`, gain, 0.97 + Math.random() * 0.06)) this.lastVoice[i] = now;
  }

  /** Looping castle ambience under a fight. */
  startAmbience(): void {
    this.wantAmbience = true;
    const buf = this.samples.get('ambience_castle');
    if (!buf || !this.ctx || !this.master || this.ambience) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.45, this.ctx.currentTime + 1.5);
    src.connect(gain).connect(this.master);
    src.start();
    this.ambience = { src, gain };
  }

  stopAmbience(): void {
    this.wantAmbience = false;
    if (!this.ambience || !this.ctx) return;
    const { src, gain } = this.ambience;
    gain.gain.setValueAtTime(gain.gain.value, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.6);
    src.stop(this.ctx.currentTime + 0.7);
    this.ambience = null;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private noise(dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = 'bandpass', sweepTo?: number): void {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', slideTo?: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  play(name: string): void {
    const rec = SAMPLE_FOR[name];
    if (rec && this.sample(rec, rec.startsWith('ui_') ? 0.6 : 1, rec.startsWith('whoosh') || rec.startsWith('hit') ? 0.94 + Math.random() * 0.12 : 1)) return;
    switch (name) {
      case 'light':
        this.noise(0.08, 2400, 1.2, 0.25, 'highpass');
        break;
      case 'medium':
        this.noise(0.12, 1500, 1, 0.3);
        break;
      case 'heavy':
      case 'special':
        this.noise(0.18, 900, 0.8, 0.32, 'bandpass', 300);
        break;
      case 'hit_light':
        this.noise(0.09, 1800, 0.9, 0.55);
        this.tone(160, 0.08, 0.35, 'sine', 80);
        break;
      case 'hit_heavy':
        this.noise(0.22, 900, 0.7, 0.75);
        this.tone(110, 0.25, 0.6, 'sine', 45);
        break;
      case 'block':
        this.tone(880, 0.07, 0.18, 'square', 600);
        this.noise(0.06, 4000, 2, 0.2, 'highpass');
        break;
      case 'projectile':
        this.tone(320, 0.25, 0.18, 'sawtooth', 900);
        this.noise(0.25, 1200, 1, 0.12, 'bandpass', 3000);
        break;
      case 'clash':
        this.tone(1200, 0.3, 0.2, 'triangle', 300);
        this.noise(0.25, 3000, 1, 0.3);
        break;
      case 'super':
        [261.6, 329.6, 392, 523.3].forEach((f, i) => this.tone(f, 0.6, 0.12, 'sawtooth', f * 1.5, i * 0.05));
        this.noise(0.6, 400, 0.6, 0.25, 'lowpass', 4000);
        break;
      case 'jump':
        this.noise(0.08, 600, 1, 0.1, 'lowpass');
        break;
      case 'land':
        this.tone(90, 0.1, 0.25, 'sine', 50);
        break;
      case 'knockdown':
        this.tone(70, 0.3, 0.5, 'sine', 35);
        this.noise(0.3, 300, 0.7, 0.35, 'lowpass');
        break;
      case 'ko':
        this.tone(55, 1.2, 0.6, 'sine', 30);
        this.noise(1.0, 600, 0.5, 0.4, 'lowpass', 80);
        break;
      case 'counter':
        this.tone(1320, 0.18, 0.2, 'triangle', 1980);
        break;
      case 'heal':
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.3, 0.1, 'sine', undefined, i * 0.08));
        break;
      case 'grab':
        this.noise(0.1, 700, 1.5, 0.3);
        break;
      case 'ui_move':
        this.tone(660, 0.05, 0.08, 'triangle');
        break;
      case 'ui_confirm':
        this.tone(660, 0.07, 0.12, 'triangle');
        this.tone(990, 0.12, 0.12, 'triangle', undefined, 0.06);
        break;
      case 'ui_back':
        this.tone(440, 0.08, 0.1, 'triangle', 330);
        break;
      case 'announce':
        this.tone(196, 0.5, 0.25, 'sawtooth', 392);
        this.noise(0.4, 800, 0.6, 0.2, 'bandpass', 2400);
        break;
    }
  }

  handle(ev: GameEvent): void {
    const by = ev.by;
    switch (ev.type) {
      case 'move-start': {
        if (ev.ex) this.sample('super_flash', 0.45, 1.5);
        const special = ev.sfx === 'special' || ev.sfx === 'super';
        if (special && ev.moveId && this.sample(specialSample(ev.moveId), 1)) {
          this.voice(by, 'attack');
          break;
        }
        this.play(ev.sfx === 'heavy' ? 'heavy' : ev.sfx === 'medium' ? 'medium' : ev.sfx === 'special' ? 'special' : ev.sfx === 'grab' ? 'grab' : ev.sfx === 'super' ? 'heavy' : 'light');
        if (ev.sfx === 'heavy' || special) this.voice(by, 'attack', 0.7);
        break;
      }
      case 'hit':
        if (!this.sample((ev.damage ?? 0) >= 90 || ev.heavy ? 'hit_heavy' : (ev.damage ?? 0) >= 50 ? 'hit_medium' : 'hit_light')) this.play(ev.heavy ? 'hit_heavy' : 'hit_light');
        if (ev.heavy && ev.target !== undefined) this.voice(ev.target, 'hurt');
        break;
      case 'block':
      case 'armor':
        this.play('block');
        break;
      case 'projectile-spawn':
        // a special's own sound already played at move start; fall back only when none exists
        if (!(ev.moveId && this.samples.has(specialSample(ev.moveId)))) this.play('projectile');
        break;
      case 'clash':
        this.play('clash');
        break;
      case 'super':
        this.play('super');
        // climax supers get a second, lower sting under the normal one
        if (ev.climax && !this.sample('super_flash', 1, 0.7)) this.play('super');
        break;
      case 'max-mode':
        if (!this.sample('super_flash', 0.9, 1.2)) this.play('super');
        this.voice(by, 'attack', 0.8);
        break;
      case 'guard-cancel':
        this.sample('dash', 0.8);
        if (!this.sample('whoosh_heavy', 0.7)) this.play('light');
        break;
      case 'jump':
        this.play('jump');
        break;
      case 'land':
        this.play('land');
        break;
      case 'dash':
        this.sample('dash', 0.8);
        break;
      case 'knockdown':
        this.play('knockdown');
        break;
      case 'ko':
        this.play('ko');
        if (ev.target !== undefined) this.voice(ev.target, 'ko', 1);
        break;
      case 'counter':
        this.play('counter');
        break;
      case 'heal':
        this.play('heal');
        break;
      case 'throw':
        this.play('grab');
        break;
      default:
        break;
    }
  }

  /** Simple generative drum + drone loop (placeholder music). */
  startMusic(): void {
    if (!this.ctx || !this.master || this.musicTimer) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = this.musicVolume * 0.5;
    out.connect(this.master);
    this.musicNodes.push(out);
    const drone = ctx.createOscillator();
    drone.type = 'sawtooth';
    drone.frequency.value = 55;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 220;
    const dg = ctx.createGain();
    dg.gain.value = 0.12;
    drone.connect(lp).connect(dg).connect(out);
    drone.start();
    this.musicNodes.push(drone, lp, dg);
    let step = 0;
    const bass = [55, 55, 65.4, 49];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      if (step % 4 === 0) {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(120, t);
        o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.5, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.25);
      }
      if (step % 8 === 4 && this.noiseBuf) {
        const s = ctx.createBufferSource();
        s.buffer = this.noiseBuf;
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = 1800;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.25, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        s.connect(f).connect(g).connect(out);
        s.start(t, 0, 0.15);
      }
      drone.frequency.setValueAtTime(bass[Math.floor(step / 16) % bass.length], t);
      step++;
    }, 125);
  }

  stopMusic(): void {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = 0;
    for (const n of this.musicNodes) {
      try {
        (n as OscillatorNode).stop?.();
      } catch {
        /* already stopped */
      }
      n.disconnect();
    }
    this.musicNodes = [];
  }
}

/** Synth cue name -> recorded effect name. */
const SAMPLE_FOR: Record<string, string> = {
  light: 'whoosh_light',
  medium: 'whoosh_light',
  heavy: 'whoosh_heavy',
  special: 'whoosh_heavy',
  hit_light: 'hit_light',
  hit_heavy: 'hit_heavy',
  block: 'block',
  clash: 'clash',
  super: 'super_flash',
  jump: 'jump',
  land: 'land',
  knockdown: 'knockdown',
  ko: 'ko',
  grab: 'throw',
  heal: 'meter_full',
  ui_move: 'ui_move',
  ui_confirm: 'ui_confirm',
  ui_back: 'ui_back',
  announce: 'round_start',
};

/** Recorded effect for a special move id such as "fox.neon_bolt" (variants share their base sound). */
export function specialSample(moveId: string): string {
  const [char, raw] = moveId.split('.');
  const move = raw?.replace(/_climax$/, '');
  const alias: Record<string, string> = { 'nyx.air_feather': 'shadow_feather' };
  return `sp_${char}_${alias[moveId] ?? move}`;
}
