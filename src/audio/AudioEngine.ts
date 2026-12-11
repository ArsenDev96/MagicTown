import type { AudioSettings } from './audioSettings';
import { SOUNDS, type SoundDef, type SoundId } from './sounds';
import { normalizeAll, rng, renderOffline } from './synth';
import { soundTier, type SoundTier } from './soundTiers';

/**
 * Central audio manager (Phase 3.11), on the browser's Web Audio API; no audio library.
 *
 * Mix: sound effects, music and ambience each have a channel (gain) into the master volume, then
 * a gentle limiter, then the speakers. Mute and the pause / hidden-tab ducking act on the gains
 * only, so nothing has to be rebuilt.
 *
 * - Autoplay: no AudioContext exists until the first real user gesture (click, tap or key) on the
 *   page; it is created and resumed inside that gesture. Until then every play is a no-op.
 * - Failure-safe: if Web Audio is missing or anything in it throws, the engine reports
 *   `failed` and stays silent; the game never depends on it.
 * - Sounds are generated procedurally once (sounds.ts) into cached buffers. Rendering happens on
 *   the browser's audio rendering thread, in the background, in a single queue.
 * - Voices: at most MAX_VOICES effects at once, and at most `max` copies of each sound; a new one
 *   replaces the oldest copy, or the least important voice, or is skipped. Every finished source
 *   is disconnected; nothing is reused or leaked.
 * - Positional sounds: distance attenuation and stereo panning relative to the camera; beyond a
 *   sound's range it is not played at all. Long sounds can follow a moving source.
 * - Lifecycle: hidden tab → the context is suspended and requests are dropped (nothing piles up to
 *   play on return); visible again → resumed. Pause menu → music and ambience ducked.
 */

export type EngineState = 'locked' | 'starting' | 'running' | 'suspended' | 'failed';

export interface PlayOptions {
  /** World position: positional sound (distance attenuation, panning, culling). Omit for local/UI sounds. */
  at?: { x: number; y: number; z: number };
  /** Re-reads the position every frame while the sound plays (moving remote players). */
  follow?: () => { x: number; y: number; z: number } | null;
  /** Extra volume factor (1 = the sound's own level). */
  gain?: number;
  /** Extra pitch factor (1 = as rendered). */
  rate?: number;
  /** Fixed pan (-1..1) for non-positional sounds (ambience). */
  pan?: number;
  /** Variant to use (default: a random one, never the same twice in a row when there are several). */
  variant?: number;
  /** Local player's own sound (higher priority, never culled). */
  local?: boolean;
  /** Send to this node instead of the sound's channel (ambience presets, for their crossfade). */
  dest?: AudioNode;
  /** Start this many seconds from now (a chime after a scoop). */
  delay?: number;
}

interface Voice {
  id: SoundId;
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode | null;
  base: number;
  priority: number;
  endsAt: number;
  follow?: () => { x: number; y: number; z: number } | null;
  ref: number;
  range: number;
  group: string | undefined;
  done: boolean;
}

/** Most sound effects (incl. ambience one-shots) playing at once. */
export const MAX_VOICES = 24;
/** Most voices of one group at once (Phase 3.16.6): all footsteps share eight, local ones first. */
const GROUP_MAX: Record<string, number> = { steps: 8 };
/** Ambience one-shots are limited separately (they're never important). */
const MAX_AMBIENT_VOICES = 3;
/** Effects are rendered at this rate unless a sound asks for more (mono, short). */
const SFX_RATE = 22050;
/** Music and ambience are quieter while the pause menu is open. */
const PAUSE_DUCK = 0.45;
/** Smoothing of volume changes (s, time constant). */
const RAMP = 0.06;

export interface EngineStats {
  state: EngineState;
  /** Voices playing now (effects + ambience one-shots), and the loops (music, ambience beds). */
  voices: number;
  loops: number;
  started: number;
  finished: number;
  /** Not played: too far, voice limit, not rendered yet, context not running / tab hidden. */
  culled: number;
  limited: number;
  stolen: number;
  notReady: number;
  dropped: number;
  /** Buffers cached (sound ids rendered) and their total size (MB, decoded). */
  buffers: number;
  bufferMB: number;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  state: EngineState = 'locked';
  /** Channels; null until the context exists. */
  private master: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  readonly channels: { sfx: GainNode | null; music: GainNode | null; ambience: GainNode | null } = { sfx: null, music: null, ambience: null };
  private settings: AudioSettings;
  private paused = false;
  private hidden = typeof document !== 'undefined' && document.hidden;

  private readonly voices: Voice[] = [];
  /** Rendered variants per sound (a promise while rendering). */
  private readonly buffers = new Map<SoundId, AudioBuffer[]>();
  private readonly rendering = new Map<SoundId, Promise<AudioBuffer[]>>();
  /** Decoded audio files by URL (optional assets: public/audio/...). */
  private readonly files = new Map<string, Promise<AudioBuffer>>();
  private fileFetches = 0;
  private readonly lastVariant = new Map<SoundId, number>();
  private readonly jitter = rng(99);
  /** Long-running sources (music, ambience beds), registered by their owners for the stats. */
  readonly loops = new Set<AudioScheduledSourceNode>();

  /** Listener: the local character (x, y, z) and the camera's right vector on the ground (rx, rz). */
  private readonly ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 };

  readonly stats = { started: 0, finished: 0, culled: 0, limited: 0, stolen: 0, notReady: 0, dropped: 0, peakVoices: 0, renderMs: 0, buildMs: 0 };
  /** Every sound started (id → count), and the last few with where they were heard (tests, debug). */
  readonly played = new Map<string, number>();
  readonly recent: { id: string; t: number; gain: number; pan: number; positional: boolean; local: boolean; dist: number }[] = [];

  /** Called once the context is running (music and ambience start then). */
  onRunning: (() => void) | null = null;

  constructor(settings: AudioSettings) {
    this.settings = settings;
    if (typeof window === 'undefined') return;
    if (!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)) {
      this.state = 'failed';
      return;
    }
    // The first trusted gesture starts audio (browsers block it before that). The listeners stay
    // (Phase 3.16.2): iOS Safari can suspend or "interrupt" a running context (a call, the lock
    // screen, another app's audio), and only another gesture can resume it then. Once running they
    // only check the state.
    const unlock = (e: Event) => {
      if (!e.isTrusted || this.state === 'failed') return;
      if (this.ctx && this.ctx.state === 'running' && this.state === 'running') return;
      this.unlock();
    };
    for (const t of UNLOCK_EVENTS) window.addEventListener(t, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => this.setHidden(document.hidden));
  }

  /** Creates or resumes the context. Must run inside a user gesture the first time. */
  unlock(): void {
    if (this.state === 'failed') return;
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new Ctor({ latencyHint: 'interactive' });
        this.build(this.ctx);
        this.ctx.onstatechange = () => this.syncState();
        // Older WebKit unlocks output only when something plays inside the gesture: one silent sample.
        try {
          const src = this.ctx.createBufferSource();
          src.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
          src.connect(this.ctx.destination);
          src.start(0);
        } catch { /* not needed elsewhere */ }
      }
      if (this.ctx.state !== 'running' && !this.hidden) {
        this.state = 'starting';
        this.ctx.resume().then(() => this.syncState(), () => this.syncState());
      }
      this.syncState();
    } catch (err) {
      console.warn('[Aliens vs. Zombies] audio unavailable', err);
      this.state = 'failed';
      this.ctx = null;
    }
  }

  private syncState(): void {
    const c = this.ctx;
    if (!c || this.state === 'failed') return;
    const was = this.state;
    this.state = c.state === 'running' ? 'running' : this.hidden ? 'suspended' : was === 'starting' ? 'starting' : 'suspended';
    if (this.state === 'running' && was !== 'running') this.onRunning?.();
  }

  private build(ctx: AudioContext): void {
    this.master = ctx.createGain();
    // A soft limiter keeps many sounds at once from clipping.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -8;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 10;
    this.limiter.attack.value = 0.004;
    this.limiter.release.value = 0.2;
    this.master.connect(this.limiter).connect(ctx.destination);
    for (const k of ['sfx', 'music', 'ambience'] as const) {
      const g = ctx.createGain();
      g.connect(this.master);
      this.channels[k] = g;
    }
    this.applySettings(this.settings, true);
  }

  /** Applies volumes and mute at once (smoothly). */
  applySettings(s: AudioSettings, instant = false): void {
    this.settings = s;
    const c = this.ctx;
    if (!c || !this.master) return;
    const set = (p: AudioParam, v: number) => {
      if (instant) {
        p.cancelScheduledValues(0);
        p.value = v;
      } else {
        p.setTargetAtTime(v, c.currentTime, RAMP);
      }
    };
    // Perceptual curve: slider² (50 % on the slider is about half as loud, not barely quieter).
    const curve = (v: number) => v * v;
    set(this.master.gain, s.muted ? 0 : curve(s.master));
    const duck = this.paused ? PAUSE_DUCK : 1;
    set(this.channels.sfx!.gain, curve(s.sfx));
    set(this.channels.music!.gain, curve(s.music) * duck);
    set(this.channels.ambience!.gain, curve(s.ambience) * duck);
  }

  /** Pause menu open: music and ambience get quieter (effects go on: the game doesn't stop). */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    this.applySettings(this.settings);
  }

  get isPaused(): boolean {
    return this.paused;
  }

  private setHidden(hidden: boolean): void {
    this.hidden = hidden;
    const c = this.ctx;
    if (!c || this.state === 'failed') return;
    try {
      if (hidden) {
        // Everything stops where it is; requests while hidden are dropped, so nothing piles up.
        c.suspend().then(() => this.syncState(), () => {});
        this.state = 'suspended';
      } else {
        c.resume().then(() => this.syncState(), () => this.syncState());
      }
    } catch { /* ignore */ }
  }

  /** True while sounds can start (context running, tab visible). */
  get live(): boolean {
    return this.state === 'running' && !this.hidden && this.ctx !== null;
  }

  get muted(): boolean {
    return this.settings.muted;
  }

  /** Effective volume of a channel (0..1, before mute), for skipping work on silent channels. */
  channelLevel(ch: 'sfx' | 'music' | 'ambience'): number {
    return this.settings.muted ? 0 : this.settings.master * this.settings[ch];
  }

  /** Listener position (the local character) and the camera's facing yaw (rad; looks along (sin, cos)). */
  setListener(x: number, y: number, z: number, lookYaw: number): void {
    const e = this.ear;
    e.x = x; e.y = y; e.z = z;
    // Right of the view on the ground plane.
    e.rx = -Math.cos(lookYaw);
    e.rz = Math.sin(lookYaw);
  }

  /** Volume factor (0..1) and pan (-1..1) of a source at (x, y, z) for this sound's distances. */
  spatial(x: number, y: number, z: number, ref: number, range: number, out = { gain: 0, pan: 0, dist: 0 }): { gain: number; pan: number; dist: number } {
    const e = this.ear;
    const dx = x - e.x, dy = (y - e.y) * 0.5, dz = z - e.z;
    const d = Math.hypot(dx, dy, dz);
    out.dist = d;
    if (d >= range) {
      out.gain = 0;
      out.pan = 0;
      return out;
    }
    // Inverse distance beyond `ref`, faded to nothing over the last quarter of the range.
    const inv = d <= ref ? 1 : ref / (ref + (d - ref));
    const u = Math.min(1, Math.max(0, (d - range * 0.7) / (range * 0.3)));
    out.gain = inv * (1 - u * u * (3 - 2 * u));
    const h = Math.hypot(dx, dz);
    // Close sources are centred (no hard flips when walking past).
    out.pan = h < 0.01 ? 0 : ((dx * e.rx + dz * e.rz) / h) * 0.8 * Math.min(1, h / 2);
    return out;
  }

  private readonly sp = { gain: 0, pan: 0, dist: 0 };

  /** Plays sound `id`. Returns false if it wasn't started (see stats for why). */
  play(id: SoundId, o: PlayOptions = {}): boolean {
    if (!this.live) {
      if (this.ctx) this.stats.dropped++;
      return false;
    }
    const c = this.ctx!;
    const def: SoundDef = SOUNDS[id];
    const bufs = this.buffers.get(id);
    if (!bufs) {
      this.stats.notReady++;
      void this.prepare(id, 0); // needed now: to the front of the queue
      return false;
    }
    let gain = def.gain * (o.gain ?? 1) * (1 + (this.jitter() - 0.5) * 2 * def.vary);
    let pan = o.pan ?? 0;
    let dist = 0;
    const pos = o.follow?.() ?? o.at;
    const positional = !!pos && !o.local;
    if (positional) {
      const s = this.spatial(pos.x, pos.y, pos.z, def.ref, def.range, this.sp);
      if (s.gain <= 0.004) {
        this.stats.culled++;
        return false;
      }
      gain *= s.gain;
      pan = s.pan;
      dist = s.dist;
    }
    const ambient = def.bus === 'ambience';
    const priority = def.priority + (o.local ? 2 : 0) + (positional ? -Math.min(1.5, dist / 20) : 0);
    // Per-sound limit: the oldest copy makes room.
    let same = 0, oldest: Voice | null = null, ambientCount = 0, grouped = 0, groupWorst: Voice | null = null;
    for (const v of this.voices) {
      if (v.done) continue;
      if (v.id === id) {
        same++;
        if (!oldest || v.endsAt < oldest.endsAt) oldest = v;
      }
      if (def.group && v.group === def.group) {
        grouped++;
        if (!groupWorst || v.priority < groupWorst.priority || (v.priority === groupWorst.priority && v.endsAt < groupWorst.endsAt)) groupWorst = v;
      }
      if (SOUNDS[v.id].bus === 'ambience') ambientCount++;
    }
    // The group's limit (footsteps): a new voice replaces the least important one of its group, or is skipped.
    if (def.group && grouped >= (GROUP_MAX[def.group] ?? Infinity) && groupWorst) {
      if (groupWorst.priority > priority) {
        this.stats.limited++;
        return false;
      }
      this.stop(groupWorst);
      this.stats.stolen++;
      if (groupWorst.id === id) same--;
    }
    if (ambient && ambientCount >= MAX_AMBIENT_VOICES) {
      this.stats.limited++;
      return false;
    }
    if (same >= def.max && oldest) {
      this.stop(oldest);
      this.stats.stolen++;
    } else if (this.activeCount() >= MAX_VOICES) {
      // Global limit: replace the least important voice, if it matters less than this one.
      let worst: Voice | null = null;
      for (const v of this.voices) if (!v.done && (!worst || v.priority < worst.priority || (v.priority === worst.priority && v.endsAt < worst.endsAt))) worst = v;
      if (!worst || worst.priority > priority) {
        this.stats.limited++;
        return false;
      }
      this.stop(worst);
      this.stats.stolen++;
    }

    let variant = o.variant ?? Math.floor(this.jitter() * bufs.length);
    if (o.variant === undefined && bufs.length > 1 && variant === this.lastVariant.get(id)) variant = (variant + 1) % bufs.length;
    variant = ((Math.floor(variant) % bufs.length) + bufs.length) % bufs.length;
    this.lastVariant.set(id, variant);
    const buf = bufs[variant];

    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      const rate = (o.rate ?? 1) * (1 + (this.jitter() - 0.5) * 2 * def.pitch);
      src.playbackRate.value = rate;
      const g = c.createGain();
      g.gain.value = gain;
      let p: StereoPannerNode | null = null;
      // Far positional footsteps get darker with distance (one low-pass; local sounds stay bright).
      if (positional && def.darkenFar) {
        const lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 12000 * Math.pow(0.16, Math.min(1, dist / def.range));
        lp.Q.value = 0.5;
        src.connect(lp).connect(g);
        src.addEventListener('ended', () => lp.disconnect(), { once: true });
      } else {
        src.connect(g);
      }
      const dest = o.dest ?? (ambient ? this.channels.ambience! : this.channels.sfx!);
      if (positional || pan !== 0 || o.follow) {
        p = c.createStereoPanner();
        p.pan.value = pan;
        g.connect(p).connect(dest);
      } else {
        g.connect(dest);
      }
      const v: Voice = {
        id, src, gain: g, pan: p, base: def.gain * (o.gain ?? 1), priority,
        endsAt: c.currentTime + (o.delay ?? 0) + buf.duration / rate, follow: positional ? o.follow : undefined,
        ref: def.ref, range: def.range, group: def.group, done: false,
      };
      src.onended = () => this.release(v);
      src.start(c.currentTime + Math.max(0, o.delay ?? 0));
      this.voices.push(v);
      this.stats.started++;
      this.stats.peakVoices = Math.max(this.stats.peakVoices, this.activeCount());
      this.played.set(id, (this.played.get(id) ?? 0) + 1);
      this.recent.push({ id, t: performance.now(), gain: Math.round(gain * 1000) / 1000, pan: Math.round(pan * 100) / 100, positional, local: !!o.local, dist: Math.round(dist * 10) / 10 });
      if (this.recent.length > 60) this.recent.shift();
      return true;
    } catch (err) {
      console.warn('[Aliens vs. Zombies] could not play', id, err);
      return false;
    }
  }

  private activeCount(): number {
    let n = 0;
    for (const v of this.voices) if (!v.done) n++;
    return n;
  }

  private stop(v: Voice): void {
    if (v.done) return;
    v.done = true;
    const c = this.ctx!;
    try {
      v.gain.gain.setTargetAtTime(0, c.currentTime, 0.012);
      v.src.stop(c.currentTime + 0.06);
    } catch { /* already stopped */ }
  }

  private release(v: Voice): void {
    v.done = true;
    try {
      v.src.disconnect();
      v.gain.disconnect();
      v.pan?.disconnect();
    } catch { /* ignore */ }
    const i = this.voices.indexOf(v);
    if (i >= 0) {
      this.voices.splice(i, 1);
      this.stats.finished++;
    }
  }

  /** Per frame: moving sources follow their player; lost voices are swept. Cheap when idle. */
  update(): void {
    const c = this.ctx;
    if (!c || !this.live || this.voices.length === 0) return;
    const now = c.currentTime;
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const v = this.voices[i];
      // Safety net: a source whose 'ended' never arrived.
      if (now > v.endsAt + 1) {
        this.release(v);
        continue;
      }
      if (v.done || !v.follow || !v.pan) continue;
      const p = v.follow();
      if (!p) continue;
      const s = this.spatial(p.x, p.y, p.z, v.ref, v.range, this.sp);
      v.gain.gain.setTargetAtTime(v.base * s.gain, now, 0.05);
      v.pan.pan.setTargetAtTime(s.pan, now, 0.05);
    }
  }

  /** Stops every effect voice at once. */
  stopAll(): void {
    for (const v of this.voices) this.stop(v);
  }

  /** Stops the voices that follow a moving source (remote players), e.g. when disconnected. */
  stopFollowing(): void {
    for (const v of this.voices) if (v.follow) this.stop(v);
  }

  /**
   * Renders a sound's variants, or loads its files (once; cached). Queued by tier (soundTiers.ts); asking for a sound
   * that is already queued at a later tier moves it forward.
   */
  prepare(id: SoundId, tier: SoundTier = soundTier(id)): Promise<AudioBuffer[]> {
    const have = this.buffers.get(id);
    if (have) return Promise.resolve(have);
    let p = this.rendering.get(id);
    if (p) {
      this.promote(id, tier);
      return p;
    }
    const def: SoundDef = SOUNDS[id];
    p = this.enqueue(async () => {
      if (def.files?.length) {
        try {
          const files = await Promise.all(def.files.map((url) => this.loadFile(url)));
          this.buffers.set(id, files);
          return files;
        } catch (err) {
          console.warn('[Aliens vs. Zombies] audio file unavailable, using the generated sound', id, err);
        }
      }
      const out: AudioBuffer[] = [];
      for (let v = 0; v < def.variants; v++) {
        const r = rng(hash(id) + v * 7919);
        const t0 = performance.now();
        out.push(await renderOffline(def.duration, def.rate ?? SFX_RATE, 1, (ctx, dest) => {
          const t1 = performance.now();
          def.render(ctx, dest, v, r);
          this.stats.buildMs += performance.now() - t1; // the part that runs on the main thread
        }, 0));
        this.stats.renderMs += performance.now() - t0;
        // One variant at a time with a breath between them: a sound with several variants is never one long task.
        if (v + 1 < def.variants) await this.breathe(tier);
      }
      // Levelled together: the loudest variant peaks at 0.9, the others keep their differences.
      const t2 = performance.now();
      normalizeAll(out, 0.9);
      this.stats.buildMs += performance.now() - t2;
      this.buffers.set(id, out);
      return out;
    }, tier, id);
    this.rendering.set(id, p);
    p.catch((err) => {
      console.warn('[Aliens vs. Zombies] could not render sound', id, err);
      this.rendering.delete(id);
    });
    return p;
  }

  /** Prepares every sound planned for `maxTier` or earlier (see soundTiers.ts); resolves when they are all cached. */
  prepareTier(maxTier: Exclude<SoundTier, 0>): Promise<unknown> {
    if (this.state === 'failed' || typeof OfflineAudioContext === 'undefined') return Promise.resolve();
    const ids = (Object.keys(SOUNDS) as SoundId[]).filter((id) => soundTier(id) <= maxTier);
    return Promise.all(ids.map((id) => this.prepare(id).catch(() => null)));
  }

  /** Renders every effect in the background (footsteps first). Safe to call before audio is unlocked. */
  prepareAll(first: readonly SoundId[] = []): Promise<unknown> {
    if (this.state === 'failed' || typeof OfflineAudioContext === 'undefined') return Promise.resolve();
    const ids = [...first, ...(Object.keys(SOUNDS) as SoundId[]).filter((k) => !first.includes(k))];
    return Promise.all(ids.map((id) => this.prepare(id).catch(() => null)));
  }

  /**
   * Two lanes, each running one job at a time: `fx` (the sound effects, by tier) and `bed` (the music tracks and
   * ambience beds: a few long renders that must not hold up the effects, nor be held up by them).
   */
  private readonly lanes: Record<'fx' | 'bed', { jobs: { tier: number; seq: number; id: SoundId | null; run: () => Promise<unknown> }[]; busy: boolean }> = {
    fx: { jobs: [], busy: false },
    bed: { jobs: [], busy: false },
  };
  private jobSeq = 0;

  /**
   * Runs `job` when its turn comes: one job at a time per lane (weak CPUs stay responsive), the most urgent tier
   * first, and a pause between jobs (an idle moment, or a macrotask for the urgent ones) so input and rendering are
   * never starved.
   */
  enqueue<T>(job: () => Promise<T>, tier: SoundTier = 2, id: SoundId | null = null, lane: 'fx' | 'bed' = 'fx'): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.lanes[lane].jobs.push({ tier, seq: this.jobSeq++, id, run: () => job().then(resolve, reject) });
      void this.pump(lane);
    });
  }

  private promote(id: SoundId, tier: SoundTier): void {
    const j = this.lanes.fx.jobs.find((x) => x.id === id);
    if (j && tier < j.tier) j.tier = tier;
  }

  private async pump(name: 'fx' | 'bed'): Promise<void> {
    const lane = this.lanes[name];
    if (lane.busy) return;
    lane.busy = true;
    try {
      while (lane.jobs.length) {
        let best = 0;
        for (let i = 1; i < lane.jobs.length; i++) {
          const a = lane.jobs[i], b = lane.jobs[best];
          if (a.tier < b.tier || (a.tier === b.tier && a.seq < b.seq)) best = i;
        }
        const [job] = lane.jobs.splice(best, 1);
        await job.run().catch(() => undefined);
        await this.breathe(job.tier);
      }
    } finally {
      lane.busy = false;
    }
  }

  /** A pause between jobs: a macrotask for urgent tiers, an idle period (at most ~120 ms away) for the rest. */
  private breathe(tier: number): Promise<void> {
    if (tier <= 1 || typeof requestIdleCallback === 'undefined') return new Promise((r) => setTimeout(r, 0));
    return new Promise((r) => requestIdleCallback(() => r(), { timeout: 120 }));
  }

  /**
   * An audio file (optional assets under public/audio/), fetched and decoded once, then cached.
   * Decoding needs no running context, so it can happen before the first gesture.
   */
  loadFile(url: string): Promise<AudioBuffer> {
    let p = this.files.get(url);
    if (!p) {
      this.fileFetches++;
      p = fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((data) => (this.ctx ?? new OfflineAudioContext(1, 1, 44100)).decodeAudioData(data));
      this.files.set(url, p);
      p.catch(() => this.files.delete(url));
    }
    return p;
  }

  /** The rendered variants of a sound (waits for the render), for the analysis tools. */
  async variantsOf(id: SoundId): Promise<readonly AudioBuffer[]> {
    return this.buffers.get(id) ?? this.prepare(id);
  }

  /** Voices playing now (not finished), by sound id. */
  activeBy(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const v of this.voices) if (!v.done) out[v.id] = (out[v.id] ?? 0) + 1;
    return out;
  }

  /** Rendered level of every cached sound at its play gain: peak and RMS (dBFS), length (s), variants. */
  levels(): Record<string, { peakDb: number; rmsDb: number; seconds: number; variants: number }> {
    const out: Record<string, { peakDb: number; rmsDb: number; seconds: number; variants: number }> = {};
    const db = (v: number) => Math.round(20 * Math.log10(Math.max(v, 1e-6)) * 10) / 10;
    for (const [id, bufs] of this.buffers) {
      const g = SOUNDS[id].gain;
      let peak = 0, sum = 0, n = 0;
      for (const b of bufs) {
        const d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) {
          const v = Math.abs(d[i]);
          if (v > peak) peak = v;
          // RMS over the audible part only (the decay tail would dilute it).
          if (v > 0.01) { sum += v * v; n++; }
        }
      }
      out[id] = { peakDb: db(peak * g), rmsDb: db(Math.sqrt(sum / Math.max(1, n)) * g), seconds: bufs[0].duration, variants: bufs.length };
    }
    return out;
  }

  describe(): EngineStats & { fileFetches: number; channels: Record<string, number>; sampleRate: number; contextState: string; time: number; paused: boolean; hidden: boolean } {
    let bytes = 0;
    for (const list of this.buffers.values()) for (const b of list) bytes += b.length * b.numberOfChannels * 4;
    const ch = this.channels;
    return {
      state: this.state,
      voices: this.activeCount(),
      loops: this.loops.size,
      ...this.stats,
      buffers: this.buffers.size,
      bufferMB: Math.round((bytes / 1048576) * 100) / 100,
      fileFetches: this.fileFetches,
      channels: {
        master: this.master?.gain.value ?? -1,
        sfx: ch.sfx?.gain.value ?? -1,
        music: ch.music?.gain.value ?? -1,
        ambience: ch.ambience?.gain.value ?? -1,
      },
      sampleRate: this.ctx?.sampleRate ?? 0,
      contextState: this.ctx?.state ?? 'none',
      time: Math.round((this.ctx?.currentTime ?? 0) * 1000) / 1000,
      paused: this.paused,
      hidden: this.hidden,
    };
  }
}

const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'keydown', 'touchend', 'click'] as const;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
