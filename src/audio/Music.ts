import type { AudioEngine } from './AudioEngine';
import { bell, foldLoop, midiHz, noise, renderOffline, reverb, rng, tone } from './synth';

/**
 * Background music (Phase 3.11): two original instrumental pieces written for MagicTown, each
 * with a day and a calmer evening arrangement. They are rendered (synthesised) in the browser
 * from the note data below into seamless loops; no recordings, so no licensing questions.
 *
 * - "Sunny Steps" (Classic Town): F major, 4/4, 96 bpm, 16 bars (40 s). Marimba melody,
 *   plucked bass, soft pad; the day version adds off-beat plucks, a shaker and a soft kick.
 * - "Lantern Waltz" (Christmas Town): G major, 3/4, 120 bpm, 24 bars (36 s). Celesta melody,
 *   "oom-pah-pah" accompaniment and light sleigh bells; the evening version is a music box over
 *   a warm pad, without the bells.
 *
 * Only the track for the current look is rendered (in the background, ~1–3 s of CPU on the
 * audio thread); at most two stay cached. Switching looks crossfades over about 3 s. With the
 * music volume at 0 nothing is rendered or played.
 */

export type TrackId = 'classic-day' | 'classic-evening' | 'christmas-day' | 'christmas-evening';

/** Rendering rate for music (stereo). */
const MUSIC_RATE = 22050;
/** Seconds rendered after the loop's end, folded back onto its start (reverb, ringing notes). */
const TAIL = 3;
/** Crossfade time constant (s): ~95 % after 3 τ. */
const FADE_TAU = 0.9;
const CACHE = 2;

type Note = readonly [bar: number, beat: number, dur: number, midi: number];

interface Piece {
  bpm: number;
  beats: number;
  /** One chord per bar: bass root and the chord tones (MIDI). */
  chords: readonly (readonly [bass: number, tones: readonly number[]])[];
  melody: readonly Note[];
}

// --- "Sunny Steps" (original) ----------------------------------------------------------------
const F = [41, [53, 57, 60]] as const, Am = [45, [52, 57, 60]] as const, Bb = [46, [53, 58, 62]] as const;
const C = [48, [52, 55, 60]] as const, Dm = [50, [53, 57, 62]] as const, C7 = [48, [52, 58, 60]] as const;

const SUNNY: Piece = {
  bpm: 96,
  beats: 4,
  chords: [F, Am, Bb, C, Dm, Bb, C, F, F, Am, Bb, C, Dm, Bb, C7, F],
  melody: ([
    [0, 0, 1, 72], [0, 1, 0.5, 69], [0, 1.5, 0.5, 72], [0, 2, 1.5, 77], [0, 3.5, 0.5, 76],
    [1, 0, 1.5, 76], [1, 1.5, 0.5, 74], [1, 2, 1, 72], [1, 3, 1, 69],
    [2, 0, 1, 70], [2, 1, 0.5, 74], [2, 1.5, 0.5, 72], [2, 2, 1.5, 70], [2, 3.5, 0.5, 69],
    [3, 0, 2, 67], [3, 2, 0.5, 64], [3, 2.5, 0.5, 67], [3, 3, 1, 72],
    [4, 0, 1, 74], [4, 1, 0.5, 72], [4, 1.5, 0.5, 74], [4, 2, 1, 77], [4, 3, 1, 74],
    [5, 0, 1.5, 72], [5, 1.5, 0.5, 70], [5, 2, 1, 69], [5, 3, 1, 65],
    [6, 0, 1, 67], [6, 1, 1, 69], [6, 2, 1, 70], [6, 3, 1, 72],
    [7, 0, 3, 69],
    [8, 0, 1, 72], [8, 1, 0.5, 69], [8, 1.5, 0.5, 72], [8, 2, 1.5, 77], [8, 3.5, 0.5, 79],
    [9, 0, 1.5, 81], [9, 1.5, 0.5, 79], [9, 2, 1, 76], [9, 3, 1, 72],
    [10, 0, 1, 74], [10, 1, 0.5, 77], [10, 1.5, 0.5, 74], [10, 2, 1.5, 70], [10, 3.5, 0.5, 72],
    [11, 0, 2, 76], [11, 2, 1, 74], [11, 3, 1, 72],
    [12, 0, 1, 69], [12, 1, 1, 74], [12, 2, 1, 72], [12, 3, 1, 69],
    [13, 0, 1, 70], [13, 1, 1, 69], [13, 2, 1, 67], [13, 3, 1, 65],
    [14, 0, 1.5, 67], [14, 1.5, 0.5, 64], [14, 2, 1, 67], [14, 3, 1, 70],
    [15, 0, 3, 65],
  ] as Note[]),
};

// --- "Lantern Waltz" (original) --------------------------------------------------------------
const G = [43, [55, 59, 62]] as const, Em = [40, [55, 59, 64]] as const, Cc = [48, [55, 60, 64]] as const;
const D = [50, [54, 57, 62]] as const, B7 = [47, [51, 54, 57]] as const, E7 = [40, [56, 59, 62]] as const;
const Amw = [45, [57, 60, 64]] as const, Cm = [48, [55, 60, 63]] as const, D7 = [50, [54, 57, 60]] as const;

const LANTERN: Piece = {
  bpm: 120,
  beats: 3,
  chords: [G, G, Em, Em, Cc, D, G, D, G, B7, Em, E7, Amw, D, G, G, Cc, Cm, G, Em, Amw, D7, G, G],
  melody: ([
    [0, 0, 1, 74], [0, 1, 1, 71], [0, 2, 1, 74],
    [1, 0, 2, 79], [1, 2, 1, 78],
    [2, 0, 1, 76], [2, 1, 1, 71], [2, 2, 1, 76],
    [3, 0, 2, 79], [3, 2, 1, 76],
    [4, 0, 1, 76], [4, 1, 1, 74], [4, 2, 1, 72],
    [5, 0, 1, 74], [5, 1, 1, 72], [5, 2, 1, 69],
    [6, 0, 1.5, 71], [6, 1.5, 0.5, 72], [6, 2, 1, 74],
    [7, 0, 3, 69],
    [8, 0, 1, 74], [8, 1, 1, 71], [8, 2, 1, 74],
    [9, 0, 2, 78], [9, 2, 1, 75],
    [10, 0, 1, 76], [10, 1, 1, 79], [10, 2, 1, 83],
    [11, 0, 2, 80], [11, 2, 1, 76],
    [12, 0, 1, 81], [12, 1, 1, 79], [12, 2, 1, 76],
    [13, 0, 1, 78], [13, 1, 1, 76], [13, 2, 1, 74],
    [14, 0, 3, 79],
    [15, 2, 1, 74],
    [16, 0, 1, 76], [16, 1, 1, 79], [16, 2, 1, 76],
    [17, 0, 1, 75], [17, 1, 1, 79], [17, 2, 1, 75],
    [18, 0, 2, 74], [18, 2, 1, 71],
    [19, 0, 1, 71], [19, 1, 1, 74], [19, 2, 1, 79],
    [20, 0, 2, 76], [20, 2, 1, 72],
    [21, 0, 1, 74], [21, 1, 1, 72], [21, 2, 1, 66],
    [22, 0, 3, 67],
    [23, 0, 0.5, 79], [23, 0.5, 0.5, 83], [23, 1, 2, 86],
  ] as Note[]),
};

// --- Instruments (offline only) --------------------------------------------------------------
type Ctx = BaseAudioContext;

function marimba(ctx: Ctx, out: AudioNode, t: number, m: number, vel: number): void {
  const f = midiHz(m);
  tone(ctx, out, t, { freq: f, gain: 0.5 * vel, attack: 0.004, decay: 0.32 });
  tone(ctx, out, t, { freq: f * 3.93, gain: 0.1 * vel, attack: 0.002, decay: 0.035 });
  tone(ctx, out, t, { freq: f * 2, gain: 0.06 * vel, attack: 0.003, decay: 0.12 });
}

function flute(ctx: Ctx, out: AudioNode, t: number, m: number, dur: number, vel: number): void {
  const f = midiHz(m);
  tone(ctx, out, t, { freq: f, gain: 0.32 * vel, attack: 0.07, hold: Math.max(0.05, dur * 0.75), decay: 0.18, vibrato: [5, 0.004] });
  tone(ctx, out, t, { type: 'triangle', freq: f * 2, gain: 0.03 * vel, attack: 0.08, hold: Math.max(0.05, dur * 0.6), decay: 0.12 });
}

function celesta(ctx: Ctx, out: AudioNode, t: number, m: number, vel: number, decay = 0.6): void {
  bell(ctx, out, t, midiHz(m), 0.36 * vel, decay, [[1, 1], [2, 0.26], [3, 0.07], [4.16, 0.04]]);
}

function musicBox(ctx: Ctx, out: AudioNode, t: number, m: number, vel: number): void {
  bell(ctx, out, t, midiHz(m), 0.3 * vel, 0.9, [[1, 1], [2, 0.16], [5.93, 0.04]]);
}

function pad(ctx: Ctx, out: AudioNode, t: number, notes: readonly number[], dur: number, vel: number, cutoff: number): void {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = cutoff;
  lp.Q.value = 0.4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.05 * vel, t + 0.45);
  g.gain.setValueAtTime(0.05 * vel, t + Math.max(0.5, dur - 0.1));
  g.gain.setTargetAtTime(0, t + Math.max(0.5, dur - 0.1), 0.35);
  lp.connect(g).connect(out);
  const end = t + dur + 2.5;
  notes.forEach((m, i) => {
    for (const d of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = midiHz(m);
      o.detune.value = d;
      const p = ctx.createStereoPanner();
      p.pan.value = (d < 0 ? -0.4 : 0.4) * (i % 2 ? -1 : 1);
      o.connect(p).connect(lp);
      o.start(t);
      o.stop(end);
    }
  });
}

function bass(ctx: Ctx, out: AudioNode, t: number, m: number, vel: number, decay: number): void {
  const f = midiHz(m);
  tone(ctx, out, t, { type: 'triangle', freq: f, gain: 0.42 * vel, attack: 0.008, decay });
  tone(ctx, out, t, { freq: f, gain: 0.3 * vel, attack: 0.01, decay: decay * 1.3 });
}

function pluck(ctx: Ctx, out: AudioNode, t: number, m: number, vel: number, pan: number): void {
  const f = midiHz(m);
  tone(ctx, out, t, { type: 'triangle', freq: f, gain: 0.16 * vel, attack: 0.003, decay: 0.1, pan });
  tone(ctx, out, t, { freq: f * 2, gain: 0.05 * vel, attack: 0.002, decay: 0.05, pan });
}

function shaker(ctx: Ctx, out: AudioNode, t: number, vel: number, r: () => number): void {
  noise(ctx, out, t, { gain: 0.05 * vel, type: 'highpass', freq: 6500, attack: 0.006, decay: 0.022, pan: 0.3, offset: r() * 1.5 });
}

function kick(ctx: Ctx, out: AudioNode, t: number, vel: number): void {
  tone(ctx, out, t, { freq: 115, freqTo: 48, glide: 0.09, gain: 0.32 * vel, attack: 0.002, decay: 0.09 });
}

function sleighBells(ctx: Ctx, out: AudioNode, t: number, vel: number, r: () => number): void {
  for (let i = 0; i < 4; i++) bell(ctx, out, t + r() * 0.03, 4200 + r() * 2600, 0.035 * vel, 0.06, [[1, 1], [1.47, 0.5]], -0.35);
  noise(ctx, out, t, { gain: 0.03 * vel, type: 'highpass', freq: 7000, decay: 0.03, pan: -0.35, offset: r() * 1.5 });
}

/** Builds one arrangement of a piece into `out`. */
function arrange(ctx: Ctx, out: AudioNode, piece: Piece, id: TrackId, r: () => number): void {
  const beat = 60 / piece.bpm;
  const bar = beat * piece.beats;
  const evening = id.endsWith('evening');
  const christmas = id.startsWith('christmas');
  // A touch of human timing and dynamics.
  const at = (b: number, x: number) => Math.max(0, b * bar + x * beat + (r() - 0.5) * 0.012);
  const vel = (base: number) => base * (0.88 + r() * 0.24);

  const dry = ctx.createGain();
  const brightness = ctx.createBiquadFilter(); // the evening is darker
  brightness.type = 'lowpass';
  brightness.frequency.value = evening ? 3200 : 7000;
  dry.connect(brightness).connect(out);
  const wet = reverb(ctx, brightness, evening ? 2.4 : 1.7, evening ? 0.34 : 0.24, christmas ? 11 : 5);
  const send = (node: AudioNode) => {
    node.connect(dry);
    node.connect(wet);
    return node;
  };
  const lead = send(ctx.createGain());
  const accomp = send(ctx.createGain());
  const low = ctx.createGain();
  low.connect(dry);

  // Melody.
  for (const [b, x, d, m] of piece.melody) {
    const t = at(b, x);
    if (christmas) {
      if (evening) musicBox(ctx, lead, t, m, vel(0.85));
      else celesta(ctx, lead, t, m, vel(1));
    } else if (evening) {
      flute(ctx, lead, t, m, d * beat, vel(0.9));
    } else {
      marimba(ctx, lead, t, m, vel(1));
    }
  }

  piece.chords.forEach(([root, tones], b) => {
    // Pad: a soft bed under every bar (warmer and fuller in the evening).
    pad(ctx, accomp, b * bar, tones, bar, evening ? 1.2 : 0.7, evening ? 900 : 1400);
    if (christmas) {
      // Waltz: bass on 1, "pah-pah" plucks on 2 and 3 (day), sleigh bells on the downbeat (day).
      bass(ctx, low, at(b, 0), root, vel(evening ? 0.75 : 0.95), evening ? 1.0 : 0.35);
      if (!evening) {
        for (const x of [1, 2]) tones.forEach((m, i) => pluck(ctx, accomp, at(b, x), m, vel(0.9), (i - 1) * 0.3));
        sleighBells(ctx, accomp, at(b, 0), vel(b % 2 ? 0.6 : 1), r);
        if (b % 4 === 3) sleighBells(ctx, accomp, at(b, 2), vel(0.6), r);
      } else if (b % 2 === 1) {
        // Evening: a single soft chime every other bar.
        musicBox(ctx, accomp, at(b, 1.5), tones[2] + 12, vel(0.35));
      }
    } else {
      // Bass: root on 1, fifth on 3, a pickup on the "and" of 4 (day); whole notes (evening).
      if (evening) {
        bass(ctx, low, at(b, 0), root, vel(0.7), 1.1);
      } else {
        bass(ctx, low, at(b, 0), root, vel(1), 0.28);
        bass(ctx, low, at(b, 2), root + 7, vel(0.8), 0.25);
        bass(ctx, low, at(b, 3.5), root + 12, vel(0.55), 0.12);
        for (const x of [1.5, 3.5]) tones.forEach((m, i) => pluck(ctx, accomp, at(b, x), m + 12, vel(0.7), (i - 1) * 0.35));
        for (let x = 0.5; x < 4; x += 1) shaker(ctx, accomp, at(b, x), vel(1), r);
        kick(ctx, low, at(b, 0), vel(1));
        kick(ctx, low, at(b, 2), vel(0.8));
      }
    }
  });
}

const PIECES: Record<TrackId, Piece> = {
  'classic-day': SUNNY,
  'classic-evening': SUNNY,
  'christmas-day': LANTERN,
  'christmas-evening': LANTERN,
};

export const TRACK_NAMES: Record<TrackId, string> = {
  'classic-day': 'Sunny Steps',
  'classic-evening': 'Sunny Steps (evening)',
  'christmas-day': 'Lantern Waltz',
  'christmas-evening': 'Lantern Waltz (evening)',
};

/** Loop length (s) of a track. */
export function trackLength(id: TrackId): number {
  const p = PIECES[id];
  return (p.chords.length * p.beats * 60) / p.bpm;
}

/** Renders one track into a seamless stereo loop. */
export async function renderTrack(id: TrackId): Promise<AudioBuffer> {
  const loop = trackLength(id);
  const raw = await renderOffline(loop + TAIL, MUSIC_RATE, 2, (ctx, out) => arrange(ctx, out, PIECES[id], id, rng(id.length * 101 + 3)), 0.8);
  return foldLoop(raw, loop, 0);
}

interface Playing {
  id: TrackId;
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/** Rejection of a render skipped because another track was wanted by the time its turn came. */
const SKIPPED = new Error('music render skipped');

export class Music {
  /** The track for the current look (what should play). */
  wanted: TrackId = 'classic-day';
  private current: Playing | null = null;
  private readonly fading = new Set<Playing>();
  private readonly cache = new Map<TrackId, Promise<AudioBuffer>>();
  /** Renders queued or in progress (each track renders at most once at a time). */
  private readonly pending = new Map<TrackId, Promise<AudioBuffer>>();
  readonly renders: TrackId[] = [];
  /** Queued renders dropped because the look had changed again by their turn. */
  private skipped = 0;
  /** How long each render took (ms, wall clock: includes waiting for the audio thread). */
  readonly renderMs: Partial<Record<TrackId, number>> = {};
  switches = 0;

  constructor(private readonly engine: AudioEngine) {}

  /** Sets the track for the current look; plays it as soon as audio runs (crossfading). */
  set(id: TrackId): void {
    this.wanted = id;
    this.sync();
  }

  /** Brings what plays in line with what should (track, volume 0 = nothing). Idempotent. */
  sync(): void {
    const e = this.engine, c = e.ctx;
    if (!c || e.state !== 'running') return;
    const on = e.channelLevel('music') > 0;
    if (!on) {
      if (this.current) this.fadeOut(this.current);
      this.current = null;
      return;
    }
    if (this.current?.id === this.wanted) return;
    const id = this.wanted;
    this.buffer(id).then((buf) => {
      // Still wanted, audio still running, and not started meanwhile?
      if (this.wanted !== id || this.current?.id === id || e.state !== 'running' || e.channelLevel('music') <= 0) return;
      this.start(id, buf);
    }, (err) => {
      if (err !== SKIPPED) console.warn('[Aliens vs. Zombies] music unavailable', err);
    });
  }

  private buffer(id: TrackId): Promise<AudioBuffer> {
    const done = this.cache.get(id);
    if (done) {
      // Most recently used last.
      this.cache.delete(id);
      this.keep(id, done);
      return done;
    }
    // Already queued or rendering: the same render serves every request.
    const pending = this.pending.get(id);
    if (pending) return pending;
    const job: Promise<AudioBuffer> = this.engine.enqueue(async () => {
      // The look changed again before this render's turn (rapid switching): skip it, rather than
      // spending seconds of CPU on a track nobody will hear (a newer request renders it if it is
      // wanted again).
      if (this.wanted !== id) {
        this.skipped++;
        throw SKIPPED;
      }
      this.renders.push(id);
      const t0 = performance.now();
      const buf = await renderTrack(id);
      this.renderMs[id] = Math.round(performance.now() - t0);
      // Only finished tracks are cached, so a queued request never pushes out a ready one.
      this.keep(id, job);
      return buf;
    }, 1, null, 'bed'); // its own lane (Phase 3.18.2B): a five-second render must not hold up the effects
    this.pending.set(id, job);
    const settle = () => {
      if (this.pending.get(id) === job) this.pending.delete(id);
    };
    job.then(settle, settle);
    return job;
  }

  /** Caches a track as the most recently used, keeping only the latest few (a few MB each). */
  private keep(id: TrackId, p: Promise<AudioBuffer>): void {
    this.cache.set(id, p);
    while (this.cache.size > CACHE) this.cache.delete(this.cache.keys().next().value as TrackId);
  }

  private start(id: TrackId, buf: AudioBuffer): void {
    const e = this.engine, c = e.ctx!;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0, c.currentTime);
    gain.gain.setTargetAtTime(1, c.currentTime, FADE_TAU);
    src.connect(gain).connect(e.channels.music!);
    src.start();
    e.loops.add(src);
    if (this.current) this.fadeOut(this.current);
    this.current = { id, src, gain };
    this.switches++;
  }

  private fadeOut(p: Playing): void {
    const c = this.engine.ctx!;
    this.fading.add(p);
    p.gain.gain.cancelScheduledValues(c.currentTime);
    p.gain.gain.setTargetAtTime(0, c.currentTime, FADE_TAU * 0.8);
    try {
      p.src.stop(c.currentTime + FADE_TAU * 5);
    } catch { /* ignore */ }
    p.src.onended = () => {
      p.src.disconnect();
      p.gain.disconnect();
      this.engine.loops.delete(p.src);
      this.fading.delete(p);
    };
  }

  /** The loop playing now (tests: seam check). */
  get playingBuffer(): AudioBuffer | null {
    return this.current?.src.buffer ?? null;
  }

  describe(): { wanted: TrackId; playing: TrackId | null; fading: number; cached: TrackId[]; renders: TrackId[]; skipped: number; renderMs: Partial<Record<TrackId, number>>; switches: number; name: string | null } {
    return {
      renderMs: { ...this.renderMs },
      wanted: this.wanted,
      playing: this.current?.id ?? null,
      fading: this.fading.size,
      cached: [...this.cache.keys()],
      renders: [...this.renders],
      skipped: this.skipped,
      switches: this.switches,
      name: this.current ? TRACK_NAMES[this.current.id] : null,
    };
  }
}
