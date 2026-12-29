import { STEP_SOUNDS } from './footstepSounds';
import { bell, grains, midiHz, noise, tone } from './synth';

/**
 * Every sound effect of the game (Phase 3.11): original procedural recipes, rendered once into
 * cached buffers (see AudioEngine). Short, soft and cartoon-like; no realistic impacts or injury
 * sounds. Each recipe draws variant `v` with its own random numbers `r`, so repeated sounds differ
 * a little (on top of the small pitch and volume changes applied when they are played).
 */

export type SoundBus = 'sfx' | 'ambience';

export interface SoundDef {
  /** Rendered length (s) of one variant. */
  duration: number;
  variants: number;
  render(ctx: BaseAudioContext, out: AudioNode, v: number, r: () => number): void;
  /** Play volume (rendered sounds peak at 0.9). */
  gain: number;
  /** Most copies of this sound playing at once (the oldest is cut for a new one). */
  max: number;
  /** Higher survives when the voice limit is reached (local sounds get +2). */
  priority: number;
  /** Positional sounds: full volume within `ref` m, silent (not played) beyond `range` m. */
  ref: number;
  range: number;
  /** Random pitch (playback rate ±) and volume (±) changes per play. */
  pitch: number;
  vary: number;
  bus?: SoundBus;
  /**
   * Voice group (Phase 3.16.6): sounds of one group share a limit (GROUP_MAX in AudioEngine), so
   * eight players running past can't use up the engine: all footsteps are one group.
   */
  group?: 'steps';
  /** Positional sounds get darker with distance (a low-pass: far footsteps sound far, not just quiet). */
  darkenFar?: boolean;
  /** Sample rate it is rendered at (bright sounds need more). */
  rate?: number;
  /**
   * Optional recorded variants (URLs, e.g. 'audio/sfx/step-snow-1.ogg' under public/), used
   * instead of `render`; if one can't be loaded, the generated sound is used. None are set today.
   */
  files?: readonly string[];
}

type Recipe = Pick<SoundDef, 'duration' | 'variants' | 'render'> & Partial<Omit<SoundDef, 'duration' | 'variants' | 'render'>>;

const DEFAULTS = { gain: 0.6, max: 4, priority: 1, ref: 3, range: 35, pitch: 0.04, vary: 0.12 };

const def = (r: Recipe): SoundDef => ({ ...DEFAULTS, ...r });

/** A soft low thump (a foot, a landing, a snowball section). */
function thump(ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, gain: number, decay = 0.05): void {
  tone(ctx, out, t, { freq, freqTo: freq * 0.5, glide: decay * 1.4, gain, attack: 0.002, decay });
}

/** Rising sparkle: quick soft bell pings up a pentatonic scale. */
function sparkle(ctx: BaseAudioContext, out: AudioNode, t: number, notes: readonly number[], step: number, gain: number, r: () => number): void {
  notes.forEach((m, i) => bell(ctx, out, t + i * step + r() * 0.01, midiHz(m), gain * (0.7 + 0.3 * r()), 0.35, [[1, 1], [2.01, 0.2], [3.98, 0.08]], (r() - 0.5) * 0.6));
}

/** Airy whoosh: band-passed noise sweeping up then down. */
function whoosh(ctx: BaseAudioContext, out: AudioNode, t: number, from: number, peak: number, dur: number, gain: number, r: () => number): void {
  noise(ctx, out, t, { gain, type: 'bandpass', freq: from, freqTo: peak, sweep: dur * 0.55, q: 1.4, attack: dur * 0.45, decay: dur * 0.18, offset: r() * 1.5 });
}

export const SOUNDS = {
  // --- Footsteps (Phase 3.16.6): per species and surface, see footstepSounds.ts. ----------
  ...STEP_SOUNDS,

  // --- Jumping and landing. ----------------------------------------------------------------
  jump: def({
    duration: 0.3, variants: 3, gain: 0.32, max: 4, range: 25, priority: 2,
    render(ctx, out, _v, r) {
      tone(ctx, out, 0, { freq: 260 + r() * 30, freqTo: 600 + r() * 60, glide: 0.12, gain: 0.5, attack: 0.008, hold: 0.04, decay: 0.05, vibrato: [22, 0.015] });
      whoosh(ctx, out, 0, 500, 1800, 0.16, 0.2, r);
    },
  }),
  'jump-super': def({
    duration: 0.6, variants: 2, gain: 0.4, max: 3, range: 30, priority: 3,
    render(ctx, out, _v, r) {
      // A springy "boing" that climbs higher.
      tone(ctx, out, 0, { freq: 180, freqTo: 880 + r() * 80, glide: 0.24, gain: 0.55, attack: 0.006, hold: 0.12, decay: 0.12, vibrato: [16, 0.05] });
      whoosh(ctx, out, 0.02, 400, 2600, 0.3, 0.22, r);
    },
  }),
  land: def({
    duration: 0.22, variants: 3, gain: 0.34, max: 4, range: 22, priority: 2,
    render(ctx, out, _v, r) {
      thump(ctx, out, 0, 130 + r() * 20, 0.7, 0.06);
      noise(ctx, out, 0, { gain: 0.35, type: 'lowpass', freq: 700, decay: 0.045, offset: r() * 1.5 });
    },
  }),
  'land-snow': def({
    duration: 0.3, variants: 3, gain: 0.36, max: 4, range: 22, priority: 2,
    render(ctx, out, _v, r) {
      thump(ctx, out, 0, 115 + r() * 15, 0.5, 0.06);
      grains(ctx, out, 0, 0.18, 26, r, { gain: 0.4, freq: 1600, spread: 0.7, decay: 0.008 });
      noise(ctx, out, 0, { gain: 0.35, type: 'lowpass', freq: 600, decay: 0.08, offset: r() * 1.5 });
    },
  }),

  // --- Axe and Flame Blaster. ---------------------------------------------------------------
  swing: def({
    duration: 0.36, variants: 3, gain: 0.4, max: 4, range: 28, priority: 3,
    render(ctx, out, _v, r) {
      whoosh(ctx, out, 0.02, 500 + r() * 100, 2200 + r() * 400, 0.24, 0.8, r);
      noise(ctx, out, 0.11, { gain: 0.25, type: 'bandpass', freq: 1400, freqTo: 700, sweep: 0.12, q: 1, decay: 0.05, offset: r() * 1.5 });
    },
  }),
  'flame-puff': def({
    duration: 0.7, variants: 3, gain: 0.42, max: 4, range: 32, priority: 3,
    render(ctx, out, _v, r) {
      // Magical "fwoosh": a soft roar sweeping up, crackles and a few twinkles.
      noise(ctx, out, 0, { gain: 0.7, type: 'lowpass', freq: 300, freqTo: 2600, sweep: 0.18, q: 2, attack: 0.05, hold: 0.08, decay: 0.12, offset: r() * 1.5 });
      grains(ctx, out, 0.05, 0.35, 10, r, { gain: 0.25, freq: 3000, spread: 1.2, q: 3, decay: 0.006 });
      sparkle(ctx, out, 0.08, [84, 88, 91].map((m) => m + Math.floor(r() * 3)), 0.05, 0.16, r);
    },
  }),
  'flame-get': def({
    duration: 1.0, variants: 1, gain: 0.5, max: 2, range: 35, priority: 4,
    render(ctx, out, _v, r) {
      noise(ctx, out, 0, { gain: 0.5, type: 'bandpass', freq: 300, freqTo: 3000, sweep: 0.35, q: 1.5, attack: 0.25, decay: 0.12, offset: r() * 1.5 });
      sparkle(ctx, out, 0.2, [72, 76, 79, 84, 88], 0.06, 0.35, r);
      tone(ctx, out, 0.2, { freq: midiHz(60), gain: 0.18, attack: 0.05, hold: 0.2, decay: 0.2, type: 'triangle' });
    },
  }),

  // --- Knockout game. -----------------------------------------------------------------------
  'ko-bonk': def({
    duration: 1.1, variants: 2, gain: 0.55, max: 3, range: 40, priority: 5,
    render(ctx, out, v, r) {
      // Cartoon "bonk" (a hollow wood block), a wobbly spring, then little stars twinkling.
      tone(ctx, out, 0, { freq: 620 + v * 40, freqTo: 420, glide: 0.08, gain: 0.7, decay: 0.05, type: 'triangle' });
      tone(ctx, out, 0, { freq: 1350, gain: 0.2, decay: 0.02 });
      tone(ctx, out, 0.05, { freq: 190, gain: 0.35, attack: 0.01, hold: 0.1, decay: 0.15, vibrato: [17, 0.12] });
      [91, 88, 93, 89].forEach((m, i) => bell(ctx, out, 0.28 + i * 0.12, midiHz(m + Math.floor(r() * 2)), 0.16, 0.28, [[1, 1], [3.01, 0.12]], i % 2 ? 0.4 : -0.4));
    },
  }),
  'ko-score': def({
    duration: 0.7, variants: 1, gain: 0.4, max: 2, priority: 5,
    render(ctx, out, _v, r) {
      sparkle(ctx, out, 0, [79, 84, 88], 0.08, 0.45, r);
    },
  }),
  respawn: def({
    duration: 1.0, variants: 1, gain: 0.42, max: 3, range: 35, priority: 4,
    render(ctx, out, _v, r) {
      tone(ctx, out, 0, { freq: 330, freqTo: 990, glide: 0.4, gain: 0.25, attack: 0.1, hold: 0.25, decay: 0.12, vibrato: [7, 0.01] });
      sparkle(ctx, out, 0.12, [67, 72, 74, 79, 84], 0.07, 0.3, r);
    },
  }),

  // --- Power-ups: distinct cues per ability. ------------------------------------------------
  'pickup-speed': def({
    duration: 0.55, variants: 1, gain: 0.42, max: 2, range: 35, priority: 4,
    render(ctx, out, _v, r) {
      // Zippy double sweep up.
      tone(ctx, out, 0, { type: 'square', freq: 300, freqTo: 1200, glide: 0.12, gain: 0.12, decay: 0.04, hold: 0.1 });
      tone(ctx, out, 0.13, { type: 'square', freq: 500, freqTo: 1800, glide: 0.12, gain: 0.12, decay: 0.06, hold: 0.1 });
      whoosh(ctx, out, 0, 800, 4000, 0.3, 0.3, r);
    },
  }),
  'pickup-jump': def({
    duration: 0.7, variants: 1, gain: 0.38, max: 2, range: 35, priority: 4,
    render(ctx, out) {
      // Spring "boing".
      tone(ctx, out, 0, { freq: 150, freqTo: 460, glide: 0.18, gain: 0.6, attack: 0.005, hold: 0.25, decay: 0.12, vibrato: [14, 0.08] });
      tone(ctx, out, 0, { type: 'triangle', freq: 300, freqTo: 920, glide: 0.18, gain: 0.15, hold: 0.2, decay: 0.1 });
    },
  }),
  'pickup-shield': def({
    duration: 1.0, variants: 1, gain: 0.45, max: 2, range: 35, priority: 4,
    render(ctx, out, _v, r) {
      // A warm bubble "whoom" and a bright chime.
      tone(ctx, out, 0, { freq: 196, freqTo: 262, glide: 0.25, gain: 0.35, attack: 0.12, hold: 0.15, decay: 0.2 });
      tone(ctx, out, 0, { freq: 294, freqTo: 392, glide: 0.25, gain: 0.2, attack: 0.12, hold: 0.15, decay: 0.2 });
      bell(ctx, out, 0.18, midiHz(79), 0.3, 0.5, undefined, -0.2);
      bell(ctx, out, 0.26, midiHz(86), 0.22, 0.5, undefined, 0.2);
      noise(ctx, out, 0, { gain: 0.08, type: 'highpass', freq: 5000, attack: 0.1, decay: 0.15, offset: r() * 1.5 });
    },
  }),
  'pickup-mystery': def({
    duration: 1.2, variants: 1, gain: 0.45, max: 2, range: 35, priority: 4,
    render(ctx, out, _v, r) {
      // Music-box "ta-da": an arpeggio, then the chord.
      [72, 76, 79].forEach((m, i) => bell(ctx, out, i * 0.09, midiHz(m), 0.35, 0.35, [[1, 1], [2, 0.3], [3, 0.1]]));
      [72, 76, 79, 84].forEach((m) => bell(ctx, out, 0.33, midiHz(m), 0.25, 0.7, [[1, 1], [2, 0.3], [3, 0.1]], (r() - 0.5) * 0.5));
    },
  }),
  // --- Mystery crates (Phase 3.21.11). ------------------------------------------------------
  'crate-appear': def({
    duration: 0.9, variants: 1, gain: 0.36, max: 2, range: 75, ref: 12, priority: 3, // heard from about as far as crates appear
    render(ctx, out, _v, r) {
      // Lands with a wooden thud, then a curious little question of two notes.
      thump(ctx, out, 0.16, 150, 0.5, 0.07);
      noise(ctx, out, 0.16, { gain: 0.1, type: 'bandpass', freq: 900, q: 1, attack: 0.003, decay: 0.05, offset: r() * 1.5 });
      bell(ctx, out, 0.32, midiHz(76), 0.26, 0.25, [[1, 1], [2, 0.3]]);
      bell(ctx, out, 0.46, midiHz(83), 0.28, 0.4, [[1, 1], [2, 0.3]]);
    },
  }),
  'crate-rattle': def({
    duration: 0.85, variants: 2, gain: 0.4, max: 2, range: 28, priority: 4,
    render(ctx, out, _v, r) {
      // The lid clatters, faster and faster, over a rising hum.
      for (let t = 0, step = 0.13; t < 0.76; t += step, step *= 0.87) {
        thump(ctx, out, t, 230 + r() * 70, 0.3, 0.03);
        tone(ctx, out, t, { freq: 1500 + r() * 500, gain: 0.05, attack: 0.002, decay: 0.03 });
      }
      tone(ctx, out, 0, { freq: 180, freqTo: 520, glide: 0.75, gain: 0.14, attack: 0.2, hold: 0.45, decay: 0.12, vibrato: [11, 0.03] });
    },
  }),
  'crate-open': def({
    duration: 1.2, variants: 1, gain: 0.46, max: 2, range: 32, priority: 5,
    render(ctx, out, _v, r) {
      // Pop, a quick breath of air, and a bright rising chord.
      tone(ctx, out, 0, { freq: 260, freqTo: 760, glide: 0.06, gain: 0.5, attack: 0.003, decay: 0.05 });
      whoosh(ctx, out, 0, 700, 3600, 0.24, 0.35, r);
      sparkle(ctx, out, 0.08, [72, 76, 79, 84, 88], 0.055, 0.34, r);
      [72, 79, 88].forEach((m) => bell(ctx, out, 0.38, midiHz(m), 0.2, 0.6, [[1, 1], [2, 0.3], [3, 0.1]], (r() - 0.5) * 0.5));
    },
  }),
  'powerup-end': def({
    duration: 0.6, variants: 1, gain: 0.36, max: 2, priority: 3,
    render(ctx, out) {
      tone(ctx, out, 0, { freq: midiHz(76), freqTo: midiHz(74), glide: 0.1, gain: 0.4, attack: 0.02, hold: 0.06, decay: 0.07 });
      tone(ctx, out, 0.16, { freq: midiHz(71), freqTo: midiHz(67), glide: 0.18, gain: 0.4, attack: 0.02, hold: 0.08, decay: 0.12 });
    },
  }),

  // --- Snowballs (Phase 3.10 gameplay). -----------------------------------------------------
  'snow-scoop': def({
    duration: 0.45, variants: 2, gain: 0.42, max: 3, range: 25, priority: 3,
    render(ctx, out, _v, r) {
      // Scooping snow: a rising crunchy scrape, then two pats.
      grains(ctx, out, 0, 0.22, 30, r, { gain: 0.35, freq: 1500, spread: 0.6, decay: 0.008 });
      noise(ctx, out, 0, { gain: 0.3, type: 'bandpass', freq: 600, freqTo: 1600, sweep: 0.2, q: 1, attack: 0.08, decay: 0.05, offset: r() * 1.5 });
      thump(ctx, out, 0.25, 170, 0.35, 0.03);
      thump(ctx, out, 0.34, 190, 0.3, 0.03);
    },
  }),
  refilled: def({
    duration: 0.7, variants: 1, gain: 0.32, max: 2, priority: 3,
    render(ctx, out, _v, r) {
      sparkle(ctx, out, 0, [79, 83, 86], 0.07, 0.4, r);
    },
  }),
  'snow-full': def({
    duration: 0.35, variants: 1, gain: 0.26, max: 1, priority: 2,
    render(ctx, out) {
      tone(ctx, out, 0, { freq: midiHz(72), gain: 0.4, attack: 0.01, hold: 0.04, decay: 0.04 });
      tone(ctx, out, 0.11, { freq: midiHz(72), gain: 0.4, attack: 0.01, hold: 0.04, decay: 0.05 });
    },
  }),
  'snow-empty': def({
    duration: 0.55, variants: 1, gain: 0.28, max: 1, priority: 2,
    render(ctx, out) {
      [76, 72, 69].forEach((m, i) => tone(ctx, out, i * 0.11, { freq: midiHz(m), gain: 0.4, attack: 0.01, hold: 0.03, decay: 0.05, type: 'triangle' }));
    },
  }),
  toss: def({
    duration: 0.3, variants: 3, gain: 0.36, max: 4, range: 28, priority: 3,
    render(ctx, out, _v, r) {
      whoosh(ctx, out, 0, 900 + r() * 200, 3000, 0.16, 0.7, r);
      tone(ctx, out, 0, { freq: 420 + r() * 40, freqTo: 560, glide: 0.05, gain: 0.18, decay: 0.03 });
    },
  }),
  'snow-puff': def({
    duration: 0.35, variants: 4, gain: 0.34, max: 5, range: 28, priority: 2,
    render(ctx, out, _v, r) {
      // Soft "poof".
      noise(ctx, out, 0, { gain: 0.6, type: 'lowpass', freq: 1400 + r() * 400, freqTo: 400, sweep: 0.15, q: 0.7, attack: 0.008, decay: 0.07, offset: r() * 1.5 });
      grains(ctx, out, 0, 0.08, 10, r, { gain: 0.25, freq: 2200, decay: 0.006 });
    },
  }),
  'snow-hit': def({
    duration: 0.6, variants: 2, gain: 0.45, max: 3, range: 35, priority: 4,
    render(ctx, out, _v, r) {
      // A bigger "poof" with a playful "boop" and a sparkle; never an impact or a cry.
      noise(ctx, out, 0, { gain: 0.7, type: 'lowpass', freq: 1800, freqTo: 500, sweep: 0.2, q: 0.8, attack: 0.006, decay: 0.09, offset: r() * 1.5 });
      tone(ctx, out, 0, { freq: 700, freqTo: 330, glide: 0.12, gain: 0.3, decay: 0.07 });
      sparkle(ctx, out, 0.08, [88, 91], 0.06, 0.18, r);
    },
  }),

  // --- Snowmen (Phase 3.9.5 decorations). ---------------------------------------------------
  'snowman-wobble': def({
    duration: 0.65, variants: 2, gain: 0.32, max: 3, range: 30, priority: 2,
    render(ctx, out, v, r) {
      // A comic wobble and a soft creak of packed snow.
      tone(ctx, out, 0, { freq: 240 + v * 30, gain: 0.3, attack: 0.04, hold: 0.25, decay: 0.12, vibrato: [6.4, 0.08], type: 'triangle' });
      grains(ctx, out, 0.05, 0.4, 16, r, { gain: 0.18, freq: 900, spread: 0.4, q: 3, decay: 0.01 });
    },
  }),
  'snowman-crack': def({
    duration: 0.6, variants: 2, gain: 0.45, max: 3, range: 35, priority: 3,
    render(ctx, out, _v, r) {
      // The snowman comes apart: a crumbly "crumph".
      grains(ctx, out, 0, 0.28, 40, r, { gain: 0.4, freq: 1300, spread: 0.8, decay: 0.01 });
      noise(ctx, out, 0, { gain: 0.45, type: 'lowpass', freq: 500, decay: 0.12, offset: r() * 1.5 });
      thump(ctx, out, 0.01, 95, 0.4, 0.08);
    },
  }),
  'snowman-land': def({
    duration: 0.35, variants: 3, gain: 0.4, max: 4, range: 30, priority: 2,
    render(ctx, out, v, r) {
      // A section of the snowman plops onto the ground.
      thump(ctx, out, 0, 140 - v * 20, 0.6, 0.06);
      noise(ctx, out, 0, { gain: 0.4, type: 'lowpass', freq: 900, freqTo: 300, sweep: 0.1, decay: 0.06, offset: r() * 1.5 });
      grains(ctx, out, 0, 0.1, 12, r, { gain: 0.2, freq: 1800, decay: 0.006 });
    },
  }),
  'snowman-slump': def({
    duration: 0.9, variants: 1, gain: 0.35, max: 2, range: 30, priority: 2,
    render(ctx, out, _v, r) {
      grains(ctx, out, 0, 0.6, 50, r, { gain: 0.25, freq: 1100, spread: 0.6, decay: 0.012 });
      noise(ctx, out, 0, { gain: 0.3, type: 'lowpass', freq: 350, attack: 0.05, hold: 0.2, decay: 0.15, offset: r() * 1.5 });
    },
  }),
  'snowman-rebuild': def({
    duration: 1.8, variants: 1, gain: 0.3, max: 2, range: 30, priority: 2,
    render(ctx, out, _v, r) {
      // Magic swirl: snow drifting back together.
      noise(ctx, out, 0, { gain: 0.35, type: 'bandpass', freq: 400, freqTo: 2400, sweep: 1.3, q: 2, attack: 0.6, hold: 0.5, decay: 0.2, offset: r() * 1.5 });
      tone(ctx, out, 0.2, { freq: 392, freqTo: 784, glide: 1.2, gain: 0.12, attack: 0.4, hold: 0.7, decay: 0.15, vibrato: [5, 0.01] });
      sparkle(ctx, out, 0.3, [79, 84, 86, 91, 88, 93], 0.18, 0.14, r);
    },
  }),
  'snowman-rebuilt': def({
    duration: 1.0, variants: 1, gain: 0.32, max: 2, range: 30, priority: 2,
    render(ctx, out, _v, r) {
      sparkle(ctx, out, 0, [84, 88, 91, 96], 0.07, 0.35, r);
    },
  }),

  // --- Species abilities (Phase 3.16): playful, electronic for the aliens, comical for the zombies. --
  pulse: def({
    duration: 0.6, variants: 3, gain: 0.42, max: 4, range: 32, priority: 3,
    render(ctx, out, v, r) {
      // Energy Pulse: a quick rising "wub" charge, a square-wave zap sliding down, and a twinkle.
      tone(ctx, out, 0, { type: 'sawtooth', freq: 140 + v * 12, freqTo: 520, glide: 0.2, gain: 0.16, attack: 0.03, hold: 0.12, decay: 0.05, vibrato: [24, 0.08] });
      tone(ctx, out, 0.24, { type: 'square', freq: 1500 + r() * 200, freqTo: 260, glide: 0.16, gain: 0.2, attack: 0.002, hold: 0.04, decay: 0.12 });
      tone(ctx, out, 0.24, { freq: 760, freqTo: 190, glide: 0.2, gain: 0.35, attack: 0.002, hold: 0.05, decay: 0.12 });
      whoosh(ctx, out, 0.2, 900, 4200, 0.2, 0.25, r);
      sparkle(ctx, out, 0.3, [88, 93, 96].map((m) => m + Math.floor(r() * 2)), 0.04, 0.12, r);
    },
  }),
  // Survival's other weapons (Phase 3.21.8).
  plasma: def({
    duration: 0.42, variants: 3, gain: 0.4, max: 4, range: 34, priority: 3,
    render(ctx, out, v, r) {
      // Plasma Blaster: a tiny charge, then a clean, round "pyoo" sliding down with a glassy edge.
      tone(ctx, out, 0, { freq: 420 + v * 25, freqTo: 1150, glide: 0.1, gain: 0.12, attack: 0.01, hold: 0.07, decay: 0.03 });
      tone(ctx, out, 0.11, { type: 'triangle', freq: 2100 + r() * 160, freqTo: 330, glide: 0.2, gain: 0.4, attack: 0.002, hold: 0.05, decay: 0.14 });
      tone(ctx, out, 0.11, { type: 'square', freq: 1050 + v * 40, freqTo: 180, glide: 0.16, gain: 0.09, attack: 0.002, hold: 0.03, decay: 0.09 });
      whoosh(ctx, out, 0.1, 2600, 700, 0.18, 0.16, r);
    },
  }),
  arc: def({
    duration: 0.62, variants: 3, gain: 0.4, max: 4, range: 32, priority: 3,
    render(ctx, out, v, r) {
      // Arc Blaster: a buzzing build-up, a sharp snap and a crackle that dies away.
      tone(ctx, out, 0, { type: 'sawtooth', freq: 95 + v * 8, freqTo: 210, glide: 0.14, gain: 0.14, attack: 0.02, hold: 0.1, decay: 0.05, vibrato: [47, 0.12] });
      noise(ctx, out, 0.15, { gain: 0.42, type: 'highpass', freq: 2400, attack: 0.001, hold: 0.012, decay: 0.05, offset: r() * 1.5 });
      tone(ctx, out, 0.15, { type: 'sawtooth', freq: 1500 + r() * 300, freqTo: 120, glide: 0.09, gain: 0.2, attack: 0.001, hold: 0.03, decay: 0.08, vibrato: [60, 0.2] });
      grains(ctx, out, 0.17, 0.36, 26, r, { gain: 0.3, freq: 3400, spread: 0.7, decay: 0.014 });
      tone(ctx, out, 0.17, { type: 'square', freq: 118, freqTo: 96, glide: 0.3, gain: 0.07, attack: 0.005, hold: 0.16, decay: 0.16, vibrato: [31, 0.3] });
    },
  }),
  swipe: def({
    duration: 0.55, variants: 3, gain: 0.44, max: 4, range: 30, priority: 3,
    render(ctx, out, v, r) {
      // Zombie Swipe: a big lazy whoosh, a rubbery "bwoing" and a silly low grumble.
      whoosh(ctx, out, 0.05, 260 + r() * 60, 1500 + r() * 300, 0.3, 0.85, r);
      tone(ctx, out, 0.16, { type: 'triangle', freq: 210 + v * 15, freqTo: 95, glide: 0.22, gain: 0.45, attack: 0.01, hold: 0.06, decay: 0.16, vibrato: [13, 0.1] });
      tone(ctx, out, 0.02, { type: 'sawtooth', freq: 92 + r() * 10, freqTo: 76, glide: 0.25, gain: 0.07, attack: 0.04, hold: 0.12, decay: 0.12, vibrato: [8, 0.06] });
    },
  }),
  'teleport-out': def({
    duration: 0.5, variants: 2, gain: 0.42, max: 3, range: 32, priority: 4,
    render(ctx, out, _v, r) {
      // Vanish: a bubbly arpeggio zipping up and a "fwip".
      [72, 79, 84, 91, 96].forEach((m, i) => tone(ctx, out, i * 0.03, { type: 'square', freq: midiHz(m + Math.floor(r() * 2)), gain: 0.1, attack: 0.002, hold: 0.015, decay: 0.03 }));
      tone(ctx, out, 0, { freq: 300, freqTo: 2400, glide: 0.16, gain: 0.3, attack: 0.005, hold: 0.05, decay: 0.06 });
      whoosh(ctx, out, 0, 1200, 5000, 0.16, 0.3, r);
    },
  }),
  'teleport-in': def({
    duration: 0.65, variants: 2, gain: 0.44, max: 3, range: 32, priority: 4,
    render(ctx, out, _v, r) {
      // Arrival: a bright "pop" sliding down into place and a few sparkles.
      tone(ctx, out, 0, { freq: 2200, freqTo: 520, glide: 0.12, gain: 0.32, attack: 0.002, hold: 0.03, decay: 0.08 });
      tone(ctx, out, 0, { type: 'square', freq: 1046, gain: 0.08, attack: 0.002, hold: 0.02, decay: 0.04 });
      noise(ctx, out, 0, { gain: 0.2, type: 'highpass', freq: 3000, decay: 0.03, offset: r() * 1.5 });
      sparkle(ctx, out, 0.06, [91, 88, 96, 93], 0.05, 0.16, r);
    },
  }),
  stomp: def({
    duration: 0.8, variants: 2, gain: 0.5, max: 3, range: 38, priority: 4,
    render(ctx, out, v, r) {
      // Zombie Stomp: a springy "boing" up, a big cartoon "boomp" and a wobbly ring.
      tone(ctx, out, 0, { type: 'triangle', freq: 150, freqTo: 420, glide: 0.18, gain: 0.25, attack: 0.01, hold: 0.12, decay: 0.08, vibrato: [14, 0.05] });
      thump(ctx, out, 0.42, 120 + v * 8, 0.9, 0.12);
      thump(ctx, out, 0.44, 70, 0.6, 0.16);
      noise(ctx, out, 0.42, { gain: 0.35, type: 'lowpass', freq: 500, decay: 0.12, offset: r() * 1.5 });
      tone(ctx, out, 0.45, { freq: 330, freqTo: 250, glide: 0.25, gain: 0.18, attack: 0.01, hold: 0.08, decay: 0.2, vibrato: [11, 0.08] });
    },
  }),
  'special-ready': def({
    duration: 0.4, variants: 1, gain: 0.3, max: 1, priority: 4, pitch: 0, vary: 0,
    render(ctx, out) {
      // The special (Q) is ready again: two soft, quick chimes.
      bell(ctx, out, 0, midiHz(84), 0.3, 0.25, [[1, 1], [2.01, 0.2]]);
      bell(ctx, out, 0.07, midiHz(91), 0.28, 0.25, [[1, 1], [2.01, 0.2]]);
    },
  }),

  convert: def({
    duration: 0.7, variants: 3, gain: 0.44, max: 2, range: 34, priority: 4,
    render(ctx, out, v, r) {
      // An alien turns into a zombie (made for Phase 3.17's Infection; kept for reuse). A comical, wobbly "bloop-glorp" sliding
      // down from an electronic chirp to a rubbery grumble, a squelchy puff, and a last small sparkle.
      tone(ctx, out, 0, { type: 'square', freq: 1320 + v * 60, freqTo: 330, glide: 0.14, gain: 0.1, attack: 0.002, hold: 0.02, decay: 0.05 });
      tone(ctx, out, 0.08, { type: 'triangle', freq: 330 + r() * 20, freqTo: 120, glide: 0.3, gain: 0.45, attack: 0.01, hold: 0.1, decay: 0.2, vibrato: [15, 0.12] });
      tone(ctx, out, 0.1, { type: 'sawtooth', freq: 100 + r() * 8, freqTo: 70, glide: 0.3, gain: 0.07, attack: 0.04, hold: 0.12, decay: 0.12, vibrato: [8, 0.06] });
      noise(ctx, out, 0.06, { gain: 0.22, type: 'lowpass', freq: 900, decay: 0.12, offset: r() * 1.5 });
      sparkle(ctx, out, 0.38, [84, 79], 0.05, 0.1, r);
    },
  }),

  // --- Rounds (Phase 3.15): countdown, start, final-time warnings, the end and the winners. ----
  'round-tick': def({
    duration: 0.45, variants: 1, gain: 0.42, max: 2, priority: 5, pitch: 0, vary: 0,
    render(ctx, out) {
      // A soft wooden "tock" with a small bell on top: 3, 2, 1.
      tone(ctx, out, 0, { freq: midiHz(74), freqTo: midiHz(72), glide: 0.05, gain: 0.45, attack: 0.003, hold: 0.03, decay: 0.09, type: 'triangle' });
      bell(ctx, out, 0, midiHz(86), 0.22, 0.25, [[1, 1], [2.76, 0.15]]);
      thump(ctx, out, 0, 220, 0.25, 0.03);
    },
  }),
  'round-go': def({
    duration: 1.2, variants: 1, gain: 0.5, max: 1, priority: 6, pitch: 0, vary: 0,
    render(ctx, out, _v, r) {
      // GO!: a rising swoosh into a bright major chord.
      whoosh(ctx, out, 0, 500, 3800, 0.28, 0.5, r);
      tone(ctx, out, 0, { freq: midiHz(67), freqTo: midiHz(79), glide: 0.14, gain: 0.3, attack: 0.01, hold: 0.06, decay: 0.08, type: 'triangle' });
      [79, 83, 86, 91].forEach((m, i) => bell(ctx, out, 0.16 + i * 0.012, midiHz(m), 0.26, 0.75, [[1, 1], [2, 0.25], [3, 0.08]], (i - 1.5) * 0.25));
      sparkle(ctx, out, 0.22, [91, 95, 98], 0.05, 0.14, r);
    },
  }),
  'round-warning': def({
    duration: 0.8, variants: 2, gain: 0.42, max: 1, priority: 5, pitch: 0, vary: 0,
    render(ctx, out, v) {
      // 30 seconds left: two calm chimes. 10 seconds left: three quicker, higher ones.
      const notes = v === 0 ? [79, 74] : [84, 79, 84];
      const step = v === 0 ? 0.2 : 0.13;
      notes.forEach((m, i) => {
        bell(ctx, out, i * step, midiHz(m), 0.32, 0.35, [[1, 1], [2.01, 0.3], [3.02, 0.1]]);
        tone(ctx, out, i * step, { freq: midiHz(m - 12), gain: 0.16, attack: 0.005, hold: 0.04, decay: 0.08, type: 'triangle' });
      });
    },
  }),
  'round-end': def({
    duration: 1.3, variants: 1, gain: 0.46, max: 1, priority: 6, pitch: 0, vary: 0,
    render(ctx, out) {
      // Time's up: a cartoon slide whistle going down, and two soft drum taps.
      tone(ctx, out, 0, { freq: 1250, freqTo: 420, glide: 0.75, gain: 0.32, attack: 0.03, hold: 0.62, decay: 0.12, vibrato: [7, 0.012] });
      thump(ctx, out, 0.82, 150, 0.55, 0.07);
      thump(ctx, out, 0.98, 110, 0.6, 0.1);
    },
  }),
  'round-victory': def({
    duration: 2.0, variants: 1, gain: 0.48, max: 1, priority: 6, pitch: 0, vary: 0,
    render(ctx, out, _v, r) {
      // A little fanfare: up the major arpeggio, then the chord ringing with sparkles.
      [67, 72, 76].forEach((m, i) => tone(ctx, out, i * 0.12, { freq: midiHz(m), gain: 0.32, attack: 0.008, hold: 0.07, decay: 0.05, type: 'triangle' }));
      tone(ctx, out, 0.36, { freq: midiHz(79), gain: 0.34, attack: 0.01, hold: 0.42, decay: 0.3, type: 'triangle', vibrato: [5.5, 0.006] });
      [72, 76, 79, 84].forEach((m, i) => bell(ctx, out, 0.36 + i * 0.015, midiHz(m), 0.22, 1.1, [[1, 1], [2, 0.3], [3, 0.1]], (i - 1.5) * 0.3));
      sparkle(ctx, out, 0.5, [88, 91, 96, 100], 0.09, 0.16, r);
    },
  }),
  'round-shared': def({
    duration: 2.1, variants: 1, gain: 0.46, max: 1, priority: 6, pitch: 0, vary: 0,
    render(ctx, out, _v, r) {
      // Shared first place: two voices climbing together in thirds, meeting on one chord.
      const a = [67, 69, 71, 72], b = [64, 65, 67, 69];
      a.forEach((m, i) => tone(ctx, out, i * 0.14, { freq: midiHz(m), gain: 0.24, attack: 0.008, hold: 0.08, decay: 0.05, type: 'triangle' }));
      b.forEach((m, i) => tone(ctx, out, i * 0.14 + 0.07, { freq: midiHz(m), gain: 0.22, attack: 0.008, hold: 0.07, decay: 0.05, type: 'triangle' }));
      [72, 76, 79, 81].forEach((m, i) => bell(ctx, out, 0.62 + i * 0.02, midiHz(m), 0.2, 1.1, [[1, 1], [2, 0.25], [3, 0.08]], i % 2 ? 0.35 : -0.35));
      sparkle(ctx, out, 0.75, [86, 91, 93], 0.1, 0.14, r);
    },
  }),
  // --- Results celebrations (Phase 3.18): original, short, one per faction. ------------------
  'win-alien': def({
    duration: 1.9, variants: 1, gain: 0.46, max: 1, priority: 6, pitch: 0, vary: 0,
    render(ctx, out, _v, r) {
      // Alien: a playful futuristic run: a gliding sine up the scale with a shimmering chord and sparkle on top.
      [72, 76, 79, 84].forEach((m, i) => tone(ctx, out, i * 0.1, { freq: midiHz(m - 12), freqTo: midiHz(m), glide: 0.07, gain: 0.26, attack: 0.008, hold: 0.06, decay: 0.05, type: 'sine', vibrato: [9, 0.01] }));
      tone(ctx, out, 0.42, { freq: midiHz(88), freqTo: midiHz(91), glide: 0.25, gain: 0.22, attack: 0.02, hold: 0.45, decay: 0.4, type: 'triangle', vibrato: [7, 0.012] });
      [76, 83, 88, 95].forEach((m, i) => bell(ctx, out, 0.42 + i * 0.02, midiHz(m), 0.2, 1.0, [[1, 1], [2.76, 0.25], [5.4, 0.1]], (i - 1.5) * 0.35));
      sparkle(ctx, out, 0.62, [91, 95, 100, 103], 0.08, 0.1, r);
    },
  }),
  'win-zombie': def({
    duration: 1.9, variants: 1, gain: 0.46, max: 1, priority: 6, pitch: 0, vary: 0,
    render(ctx, out) {
      // Zombie: a goofy, wobbly little brass tune that sags and recovers, with soft thuds for a shuffle.
      [[55, 0.0], [57, 0.22], [60, 0.44]].forEach(([m, t]) => tone(ctx, out, t, { freq: midiHz(m), freqTo: midiHz(m) * 0.96, glide: 0.18, gain: 0.3, attack: 0.02, hold: 0.12, decay: 0.1, type: 'sawtooth', vibrato: [6, 0.03] }));
      tone(ctx, out, 0.7, { freq: midiHz(64), freqTo: midiHz(62), glide: 0.5, gain: 0.3, attack: 0.03, hold: 0.55, decay: 0.45, type: 'sawtooth', vibrato: [5, 0.045] });
      [0.1, 0.32, 0.54, 0.76, 0.98].forEach((t, i) => thump(ctx, out, t, i % 2 ? 90 : 110, 0.42, 0.09));
      bell(ctx, out, 0.7, midiHz(76), 0.12, 0.8, [[1, 1], [2, 0.2]], 0.2);
    },
  }),
  'win-draw': def({
    duration: 1.6, variants: 1, gain: 0.42, max: 1, priority: 6, pitch: 0, vary: 0,
    render(ctx, out, _v, r) {
      // A draw: two answering notes that settle on a calm, open fifth (nobody's tune).
      tone(ctx, out, 0, { freq: midiHz(67), gain: 0.28, attack: 0.01, hold: 0.18, decay: 0.12, type: 'triangle' });
      tone(ctx, out, 0.22, { freq: midiHz(64), gain: 0.28, attack: 0.01, hold: 0.18, decay: 0.12, type: 'triangle' });
      [60, 67].forEach((m, i) => tone(ctx, out, 0.5, { freq: midiHz(m), gain: 0.26, attack: 0.02, hold: 0.55, decay: 0.45, type: 'triangle', vibrato: [5, 0.004 * (i + 1)] }));
      bell(ctx, out, 0.5, midiHz(79), 0.14, 0.9, [[1, 1], [2, 0.2]], 0);
      sparkle(ctx, out, 0.7, [84, 88], 0.12, 0.07, r);
    },
  }),
  'award-reveal': def({
    duration: 0.6, variants: 2, gain: 0.4, max: 2, priority: 5, pitch: 0.03, vary: 0.05,
    render(ctx, out, v, r) {
      // A bright two-note chime when an award is shown.
      const base = 79 + v * 2;
      bell(ctx, out, 0, midiHz(base), 0.3, 0.45, [[1, 1], [2.01, 0.3], [3.98, 0.1]], -0.15);
      bell(ctx, out, 0.09, midiHz(base + 5), 0.3, 0.5, [[1, 1], [2.01, 0.3], [3.98, 0.1]], 0.15);
      sparkle(ctx, out, 0.12, [base + 12, base + 16], 0.06, 0.06, r);
    },
  }),

  // --- Ambience one-shots (played on the ambience channel). ---------------------------------
  'bird-chirp': def({
    duration: 1.4, variants: 5, gain: 0.3, max: 2, bus: 'ambience', pitch: 0.08, rate: 24000,
    render(ctx, out, v, r) {
      const base = 2400 + v * 350 + r() * 300;
      const n = 2 + Math.floor(r() * 4);
      let t = 0;
      for (let i = 0; i < n; i++) {
        const up = r() < 0.6;
        const f0 = base * (up ? 0.85 : 1.25), f1 = base * (up ? 1.35 : 0.8);
        tone(ctx, out, t, { freq: f0, freqTo: f1, glide: 0.06 + r() * 0.04, gain: 0.5, attack: 0.008, hold: 0.03, decay: 0.02, vibrato: [40 + r() * 20, 0.02] });
        t += 0.1 + r() * 0.12;
      }
    },
  }),
  owl: def({
    duration: 1.8, variants: 2, gain: 0.26, max: 1, bus: 'ambience', pitch: 0.03,
    render(ctx, out, v) {
      const f = 370 - v * 30;
      tone(ctx, out, 0, { freq: f, freqTo: f * 0.94, glide: 0.25, gain: 0.5, attack: 0.08, hold: 0.12, decay: 0.08 });
      tone(ctx, out, 0.55, { freq: f * 1.02, freqTo: f * 0.92, glide: 0.4, gain: 0.45, attack: 0.1, hold: 0.25, decay: 0.12 });
      if (v === 1) tone(ctx, out, 1.15, { freq: f, freqTo: f * 0.9, glide: 0.3, gain: 0.35, attack: 0.08, hold: 0.12, decay: 0.1 });
    },
  }),
  jingle: def({
    duration: 1.4, variants: 3, gain: 0.2, max: 1, bus: 'ambience', pitch: 0.03, rate: 32000,
    render(ctx, out, v, r) {
      // Distant sleigh bells: a few shakes of small metallic pings.
      const shakes = 3 + v;
      for (let s = 0; s < shakes; s++) {
        const t = s * 0.22 + r() * 0.03;
        for (let i = 0; i < 6; i++) {
          bell(ctx, out, t + r() * 0.05, 3600 + r() * 2400, 0.12, 0.09, [[1, 1], [1.47, 0.5], [2.09, 0.25]], (r() - 0.5) * 0.4);
        }
        noise(ctx, out, t, { gain: 0.06, type: 'highpass', freq: 6000, decay: 0.03, offset: r() * 1.5 });
      }
    },
  }),
  'town-bell': def({
    duration: 5, variants: 3, gain: 0.22, max: 2, bus: 'ambience', pitch: 0.01,
    render(ctx, out, v) {
      // Distant church bell: inharmonic partials with a long ring, softened by distance.
      const f = midiHz([55, 59, 62][v]);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      lp.connect(out);
      bell(ctx, lp, 0, f, 0.6, 1.6, [[0.5, 0.5], [1, 1], [1.19, 0.4], [1.5, 0.3], [2, 0.35], [2.5, 0.12], [3, 0.08]]);
    },
  }),
} satisfies Record<string, SoundDef>;

export type SoundId = keyof typeof SOUNDS;

export type { StepSurface } from './footstepSounds';
