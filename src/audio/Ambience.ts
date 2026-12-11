import type { AudioEngine } from './AudioEngine';
import type { SoundId } from './sounds';
import { foldLoop, renderOffline, rng, tone } from './synth';

/**
 * Environmental ambience (Phase 3.11): one preset per look (Classic / Christmas × day / evening).
 * A preset is a few looping beds (wind, crickets), each through its own gain and filter, plus
 * occasional one-shots (birds, an owl, distant sleigh bells or church bells) at random times and
 * random places in the stereo field. Switching looks crossfades the presets over ~3 s; the
 * one-shots of a preset fading out are not started any more.
 *
 * The beds are generated once (procedurally, in the background) into seamless loops and cached:
 * wind-summer and wind-winter 16 s, crickets 8 s, stereo at 16 kHz (about 2 MB each).
 */

export type AmbienceId = 'classic-day' | 'classic-evening' | 'christmas-day' | 'christmas-evening';
type BedId = 'wind-summer' | 'wind-winter' | 'crickets';

interface BedUse {
  bed: BedId;
  gain: number;
  /** Low-pass on the bed (Hz), e.g. a calmer evening wind. */
  lowpass?: number;
}

interface EventSpec {
  sound: SoundId;
  /** Seconds between events (random in this range). */
  every: readonly [number, number];
  gain: readonly [number, number];
  /** Stereo spread (random pan within ±). */
  spread: number;
  /** Several strikes in a row (bells): count range and the gap between them (s). */
  peal?: { count: readonly [number, number]; gap: number };
  variants?: number;
}

interface Preset {
  beds: readonly BedUse[];
  events: readonly EventSpec[];
}

export const AMBIENCE: Record<AmbienceId, Preset> = {
  // Gentle outdoor wind, occasional birds; a soft distant town hum is part of the summer wind bed.
  'classic-day': {
    beds: [{ bed: 'wind-summer', gain: 0.9 }],
    events: [{ sound: 'bird-chirp', every: [3, 9], gain: [0.45, 1], spread: 0.85 }],
  },
  // Soft evening wind and crickets; now and then an owl.
  'classic-evening': {
    beds: [{ bed: 'wind-summer', gain: 0.55, lowpass: 520 }, { bed: 'crickets', gain: 0.55 }],
    events: [{ sound: 'owl', every: [16, 38], gain: [0.6, 1], spread: 0.7 }],
  },
  // Gentle winter wind; far-off sleigh bells and the odd winter bird.
  'christmas-day': {
    beds: [{ bed: 'wind-winter', gain: 0.85 }],
    events: [
      { sound: 'jingle', every: [14, 30], gain: [0.5, 1], spread: 0.8 },
      { sound: 'bird-chirp', every: [12, 28], gain: [0.25, 0.5], spread: 0.85 },
    ],
  },
  // Soft winter wind; now and then a short peal of distant bells.
  'christmas-evening': {
    beds: [{ bed: 'wind-winter', gain: 0.6, lowpass: 900 }],
    events: [{ sound: 'town-bell', every: [20, 42], gain: [0.6, 1], spread: 0.5, peal: { count: [3, 5], gap: 1.25 } }],
  },
};

const BED_RATE = 16000;
const BED_LENGTH: Record<BedId, number> = { 'wind-summer': 16, 'wind-winter': 16, crickets: 8 };
const FADE_TAU = 0.9;

/** Seeded noise longer than the beds' gust cycles (no audible repetition inside a loop). */
function longNoise(ctx: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = b.getChannelData(0);
  const r = rng(seed);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  return b;
}

/** A noise layer through a filter whose cutoff and level drift between random targets (gusts). */
function gustLayer(
  ctx: BaseAudioContext, out: AudioNode, len: number, r: () => number,
  o: { type: BiquadFilterType; q: number; lo: number; hi: number; gLo: number; gHi: number; step: readonly [number, number]; pan: number },
): void {
  const src = ctx.createBufferSource();
  src.buffer = longNoise(ctx, 7, Math.floor(r() * 1e6));
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = o.type;
  f.Q.value = o.q;
  const g = ctx.createGain();
  const p = ctx.createStereoPanner();
  p.pan.value = o.pan;
  let t = 0;
  const first = r();
  f.frequency.setValueAtTime(o.lo + (o.hi - o.lo) * first, 0);
  g.gain.setValueAtTime(o.gLo + (o.gHi - o.gLo) * first, 0);
  while (t < len) {
    t += o.step[0] + r() * (o.step[1] - o.step[0]);
    const k = r();
    f.frequency.linearRampToValueAtTime(o.lo + (o.hi - o.lo) * k, t);
    g.gain.linearRampToValueAtTime(o.gLo + (o.gHi - o.gLo) * k * k, t);
  }
  src.connect(f).connect(g).connect(p).connect(out);
  src.start(0, r() * 6);
  src.stop(len);
}

function buildBed(id: BedId, ctx: BaseAudioContext, out: AudioNode, len: number): void {
  const r = rng(id.length * 977 + 13);
  if (id === 'wind-summer') {
    // Two decorrelated wind layers, rustling leaves that swell with the gusts, a distant town hum.
    gustLayer(ctx, out, len, r, { type: 'lowpass', q: 0.5, lo: 220, hi: 620, gLo: 0.35, gHi: 1, step: [1.3, 3], pan: -0.45 });
    gustLayer(ctx, out, len, r, { type: 'lowpass', q: 0.5, lo: 240, hi: 680, gLo: 0.35, gHi: 1, step: [1.4, 3.2], pan: 0.45 });
    gustLayer(ctx, out, len, r, { type: 'bandpass', q: 0.7, lo: 2400, hi: 4200, gLo: 0, gHi: 0.16, step: [0.8, 2], pan: 0.2 });
    gustLayer(ctx, out, len, r, { type: 'lowpass', q: 0.3, lo: 120, hi: 170, gLo: 0.25, gHi: 0.35, step: [3, 5], pan: 0 });
  } else if (id === 'wind-winter') {
    // Colder: band-passed gusts and a faint whistle that drifts in pitch.
    gustLayer(ctx, out, len, r, { type: 'bandpass', q: 0.9, lo: 380, hi: 950, gLo: 0.3, gHi: 1, step: [1.2, 2.8], pan: -0.4 });
    gustLayer(ctx, out, len, r, { type: 'bandpass', q: 0.9, lo: 420, hi: 1000, gLo: 0.3, gHi: 1, step: [1.3, 3], pan: 0.4 });
    gustLayer(ctx, out, len, r, { type: 'bandpass', q: 14, lo: 650, hi: 1150, gLo: 0.04, gHi: 0.22, step: [2, 4], pan: 0.1 });
  } else {
    // Crickets: three at different pitches and places, each a little trill every ~0.6–0.9 s.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 6000;
    lp.connect(out);
    [[4300, -0.6, 0.35], [4650, 0.15, 0.25], [5000, 0.7, 0.18]].forEach(([f, pan, gain]) => {
      const period = 0.55 + r() * 0.35;
      for (let t = r() * period; t < len; t += period * (0.9 + r() * 0.2)) {
        if (r() < 0.12) continue;
        for (let k = 0; k < 3; k++) tone(ctx, lp, t + k * 0.04, { freq: f, gain, attack: 0.004, hold: 0.012, decay: 0.006, pan });
      }
    });
  }
}

async function renderBed(id: BedId): Promise<AudioBuffer> {
  const len = BED_LENGTH[id];
  const fade = id === 'crickets' ? 0 : 2;
  const raw = await renderOffline(len + (fade || 0.5), BED_RATE, 2, (ctx, out) => buildBed(id, ctx, out, len + (fade || 0.5)), 0.8);
  return foldLoop(raw, len, fade);
}

interface Live {
  id: AmbienceId;
  gain: GainNode;
  sources: AudioBufferSourceNode[];
  nodes: AudioNode[];
  /** Next event time per spec (context seconds), and pending peal strikes. */
  next: number[];
  peals: { at: number; sound: SoundId; gain: number; pan: number; variant: number }[];
}

export class Ambience {
  wanted: AmbienceId = 'classic-day';
  private current: Live | null = null;
  private readonly fading = new Set<Live>();
  private readonly beds = new Map<BedId, Promise<AudioBuffer>>();
  private readonly r = rng(31337);
  /** One-shots started per sound (tests). */
  readonly events = new Map<string, number>();
  readonly renderMs: Partial<Record<BedId, number>> = {};
  switches = 0;

  constructor(private readonly engine: AudioEngine) {}

  set(id: AmbienceId): void {
    this.wanted = id;
    this.sync();
  }

  /** Brings what plays in line with what should; idempotent (never doubles a loop). */
  sync(): void {
    const e = this.engine;
    if (!e.ctx || e.state !== 'running') return;
    if (e.channelLevel('ambience') <= 0) {
      if (this.current) this.fadeOut(this.current);
      this.current = null;
      return;
    }
    if (this.current?.id === this.wanted) return;
    const id = this.wanted;
    const preset = AMBIENCE[id];
    Promise.all(preset.beds.map((b) => this.bed(b.bed))).then((bufs) => {
      if (this.wanted !== id || this.current?.id === id || e.state !== 'running' || e.channelLevel('ambience') <= 0) return;
      this.start(id, bufs);
    }, (err) => console.warn('[Aliens vs. Zombies] ambience unavailable', err));
  }

  private bed(id: BedId): Promise<AudioBuffer> {
    let p = this.beds.get(id);
    if (!p) {
      p = this.engine.enqueue(async () => {
        const t0 = performance.now();
        const buf = await renderBed(id);
        this.renderMs[id] = Math.round(performance.now() - t0);
        return buf;
      }, 1, null, 'bed');
      this.beds.set(id, p);
      p.catch(() => this.beds.delete(id));
    }
    return p;
  }

  private start(id: AmbienceId, bufs: AudioBuffer[]): void {
    const e = this.engine, c = e.ctx!;
    const now = c.currentTime;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.setTargetAtTime(1, now, FADE_TAU);
    gain.connect(e.channels.ambience!);
    const live: Live = { id, gain, sources: [], nodes: [gain], next: [], peals: [] };
    AMBIENCE[id].beds.forEach((use, i) => {
      const src = c.createBufferSource();
      src.buffer = bufs[i];
      src.loop = true;
      const g = c.createGain();
      g.gain.value = use.gain;
      let tail: AudioNode = g;
      if (use.lowpass) {
        const f = c.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = use.lowpass;
        g.connect(f);
        tail = f;
        live.nodes.push(f);
      }
      src.connect(g);
      tail.connect(gain);
      // Start somewhere random in the loop, so a switch back doesn't always begin the same way.
      src.start(now, this.r() * bufs[i].duration);
      e.loops.add(src);
      live.sources.push(src);
      live.nodes.push(g);
    });
    live.next = AMBIENCE[id].events.map((s) => now + this.gap(s) * 0.5);
    if (this.current) this.fadeOut(this.current);
    this.current = live;
    this.switches++;
  }

  private gap(s: EventSpec): number {
    return s.every[0] + this.r() * (s.every[1] - s.every[0]);
  }

  private fadeOut(l: Live): void {
    const e = this.engine, c = e.ctx!;
    this.fading.add(l);
    l.gain.gain.cancelScheduledValues(c.currentTime);
    l.gain.gain.setTargetAtTime(0, c.currentTime, FADE_TAU * 0.8);
    l.peals.length = 0;
    const end = c.currentTime + FADE_TAU * 5;
    let left = l.sources.length;
    const done = () => {
      for (const n of l.nodes) n.disconnect();
      this.fading.delete(l);
    };
    if (left === 0) done();
    for (const s of l.sources) {
      try {
        s.stop(end);
      } catch { /* ignore */ }
      s.onended = () => {
        s.disconnect();
        e.loops.delete(s);
        if (--left === 0) done();
      };
    }
  }

  /** Per frame: starts the current preset's one-shots when they're due. */
  update(): void {
    const e = this.engine, l = this.current;
    if (!l || !e.live) return;
    const now = e.ctx!.currentTime;
    const specs = AMBIENCE[l.id].events;
    for (let i = 0; i < specs.length; i++) {
      if (now < l.next[i]) continue;
      const s = specs[i];
      // Behind by more than a gap (e.g. the context was suspended): just reschedule.
      const late = now - l.next[i] > 2;
      l.next[i] = now + this.gap(s);
      if (late) continue;
      const pan = (this.r() * 2 - 1) * s.spread;
      const gain = s.gain[0] + this.r() * (s.gain[1] - s.gain[0]);
      const variant = Math.floor(this.r() * 8);
      if (s.peal) {
        const n = s.peal.count[0] + Math.floor(this.r() * (s.peal.count[1] - s.peal.count[0] + 1));
        for (let k = 0; k < n; k++) l.peals.push({ at: now + k * s.peal.gap, sound: s.sound, gain: gain * (k % 2 ? 0.8 : 1), pan, variant: (variant + k) % 3 });
      } else {
        this.fire(l, s.sound, gain, pan);
      }
    }
    for (let i = l.peals.length - 1; i >= 0; i--) {
      const p = l.peals[i];
      if (now < p.at) continue;
      l.peals.splice(i, 1);
      if (now - p.at < 1) this.fire(l, p.sound, p.gain, p.pan, p.variant);
    }
  }

  private fire(l: Live, sound: SoundId, gain: number, pan: number, variant?: number): void {
    if (this.engine.play(sound, { gain, pan, dest: l.gain, variant })) this.events.set(sound, (this.events.get(sound) ?? 0) + 1);
  }

  /** The beds playing now (tests: seam check). */
  get buffers(): AudioBuffer[] {
    return this.current?.sources.map((s) => s.buffer!).filter(Boolean) ?? [];
  }

  describe(): { wanted: AmbienceId; playing: AmbienceId | null; fading: number; beds: number; events: Record<string, number>; switches: number; bedsCached: string[]; renderMs: Partial<Record<BedId, number>> } {
    return {
      renderMs: { ...this.renderMs },
      wanted: this.wanted,
      playing: this.current?.id ?? null,
      fading: this.fading.size,
      beds: this.current?.sources.length ?? 0,
      events: Object.fromEntries(this.events),
      switches: this.switches,
      bedsCached: [...this.beds.keys()],
    };
  }
}
