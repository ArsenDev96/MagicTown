import type { SpeciesId } from '../../shared/cosmetics.ts';
import type { SoundDef } from './sounds';
import { grains, noise, tone } from './synth';

/**
 * Footstep sounds (Phase 3.16.6): one recipe per species and surface, original and procedural like
 * every sound in the game. Each step is built from the same four layers, which is why it reads as a
 * footstep on a laptop speaker and on a phone alike:
 *
 *   1. contact   a short band-passed noise tick (1.5–3.5 kHz): where the foot meets the ground; the
 *                part the ear locks on to, and well inside what a phone speaker plays;
 *   2. body      a sine "thud" with a quick downward glide, 150–330 Hz, plus its second harmonic at
 *                twice that: small speakers can't play a 100 Hz thump, but they do play the
 *                harmonic, and the ear fills in the weight (the old 110–140 Hz thump was nearly lost);
 *   3. weight    low-passed noise (0.5–1.3 kHz): the soft cushion under the tick;
 *   4. surface   what the foot is on: tight and dry (asphalt), swish (grass), crunch (gravel),
 *                squeaky crunch (snow), hollow wood tap (roofs and solid props).
 *
 * The whole step passes a soft saturator before levelling: the same peak carries clearly more
 * energy (RMS), which is what makes short sounds audible next to music.
 *
 * Species (subtle, still footsteps):
 *   alien   lighter and quicker: higher body, brighter and shorter tick, a tiny rising "blip" on top;
 *   zombie  heavier and softer: lower, longer body, rounder tick, a second flop and a dragging scuff
 *           a moment later (the clumsy foot).
 *
 * Four variants per sound, each with its own pitch, tick and texture draws; the engine adds a small
 * pitch and volume change on top, and never repeats a variant twice in a row.
 */

export type StepSurface = 'asphalt' | 'grass' | 'gravel' | 'snow' | 'roof';

export const STEP_SURFACES: readonly StepSurface[] = ['asphalt', 'grass', 'gravel', 'snow', 'roof'];
export const STEP_SPECIES: readonly SpeciesId[] = ['alien', 'zombie'];

interface Surface {
  /** Contact tick: centre (Hz), Q, level, decay (s). */
  click: number; clickQ: number; clickG: number; clickDecay: number;
  /** Body thud: base (Hz), level, decay (s). */
  body: number; bodyG: number; bodyDecay: number;
  /** Weight noise: low-pass (Hz), level. */
  cushion: number; cushionG: number;
}

const SURFACE: Record<StepSurface, Surface> = {
  asphalt: { click: 2300, clickQ: 1.0, clickG: 0.62, clickDecay: 0.012, body: 230, bodyG: 0.6, bodyDecay: 0.04, cushion: 1000, cushionG: 0.3 },
  grass: { click: 2900, clickQ: 0.7, clickG: 0.2, clickDecay: 0.012, body: 215, bodyG: 0.5, bodyDecay: 0.045, cushion: 800, cushionG: 0.4 },
  gravel: { click: 2100, clickQ: 1.5, clickG: 0.34, clickDecay: 0.01, body: 210, bodyG: 0.5, bodyDecay: 0.04, cushion: 900, cushionG: 0.3 },
  snow: { click: 1800, clickQ: 1.1, clickG: 0.22, clickDecay: 0.01, body: 225, bodyG: 0.5, bodyDecay: 0.05, cushion: 650, cushionG: 0.45 },
  roof: { click: 1500, clickQ: 2.2, clickG: 0.38, clickDecay: 0.016, body: 300, bodyG: 0.6, bodyDecay: 0.03, cushion: 1200, cushionG: 0.2 },
};

/** A soft saturator on the way to `out`: more energy for the same peak. */
function saturate(ctx: BaseAudioContext, out: AudioNode, drive: number): AudioNode {
  const shaper = ctx.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  shaper.curve = curve;
  shaper.connect(out);
  const input = ctx.createGain();
  input.connect(shaper);
  return input;
}

function renderStep(ctx: BaseAudioContext, out: AudioNode, r: () => number, species: SpeciesId, surface: StepSurface): void {
  const S = SURFACE[surface];
  const alien = species === 'alien';
  const bus = saturate(ctx, out, 1.9);
  // Every draw varies: pitch, level and timing of each layer differ from step to step (the four
  // variants are measurably different waveforms, not one sound at four pitches).
  const j = (x: number, amount = 0.16) => x * (1 + (r() - 0.5) * amount);
  const lv = (g: number) => g * (1 + (r() - 0.5) * 0.34);
  const jt = () => r() * 0.004;

  // Species factors. The zombie's body stays above ~170 Hz (a phone speaker can't play lower): the
  // weight comes from a longer decay, a stronger second harmonic and the cushion, not from deep bass.
  const bodyHz = j(S.body, 0.26) * (alien ? 1.2 : 0.9);
  const bodyDecay = S.bodyDecay * (alien ? 0.8 : 1.45);
  const bodyLevel = S.bodyG * (alien ? 0.85 : 1.0);
  const harmonic = alien ? 0.5 : 1.0;
  const clickHz = j(S.click, 0.3) * (alien ? 1.18 : 0.85);
  const clickLevel = S.clickG * (alien ? 1.1 : 0.8);
  const clickDecay = S.clickDecay * (alien ? 0.8 : 1.3);

  // 2. body (with the harmonic that small speakers do reproduce).
  tone(ctx, bus, 0.001 + jt(), { freq: bodyHz * 1.45, freqTo: bodyHz, glide: 0.03 + r() * 0.015, gain: lv(bodyLevel), attack: 0.002, decay: bodyDecay });
  tone(ctx, bus, 0.001 + jt(), { freq: bodyHz * 2.02, freqTo: bodyHz * 1.9, glide: 0.04, gain: lv(bodyLevel * harmonic), attack: 0.002, decay: bodyDecay * 0.7 });
  // 3. weight.
  noise(ctx, bus, jt(), { gain: lv(S.cushionG * (alien ? 0.75 : 1.4)), type: 'lowpass', freq: j(S.cushion, 0.3) * (alien ? 1.2 : 0.95), q: 0.7, attack: 0.003, decay: bodyDecay * 0.9, offset: r() * 1.5 });
  // 1. contact.
  noise(ctx, bus, jt(), { gain: lv(clickLevel), type: 'bandpass', freq: clickHz, q: S.clickQ, attack: 0.001, decay: clickDecay, offset: r() * 1.5 });
  noise(ctx, bus, 0.003 + jt(), { gain: lv(clickLevel * 0.25), type: 'highpass', freq: 4300, attack: 0.001, decay: 0.007, offset: r() * 1.5 });

  // 4. surface.
  switch (surface) {
    case 'grass':
      // A soft swish through blades: a short rising band of noise plus a few small grains.
      noise(ctx, bus, 0.012, { gain: 0.22, type: 'bandpass', freq: 2200, freqTo: 3600, sweep: 0.07, q: 0.8, attack: 0.02, decay: 0.035, offset: r() * 1.5 });
      grains(ctx, bus, 0.006, 0.08, 5 + Math.floor(r() * 3), r, { gain: 0.22, freq: j(3000, 0.5), spread: 1, q: 0.7, decay: 0.01 });
      break;
    case 'gravel':
      grains(ctx, bus, 0.002, 0.1, 10 + Math.floor(r() * 5), r, { gain: 0.34, freq: j(2300, 0.3), spread: 0.9, q: 1.6, decay: 0.008 });
      break;
    case 'snow':
      // The squeaky crunch of cold snow, then the soft compress.
      grains(ctx, bus, 0.004, 0.14, 14 + Math.floor(r() * 6), r, { gain: 0.3, freq: j(1900, 0.3), spread: 0.7, q: 1.1, decay: 0.008 });
      noise(ctx, bus, 0.012, { gain: 0.2, type: 'bandpass', freq: j(900, 0.2), q: 0.8, attack: 0.01, decay: 0.05, offset: r() * 1.5 });
      break;
    case 'roof':
      // Hollow wood: a ringing knock above the body.
      tone(ctx, bus, 0.002, { type: 'triangle', freq: j(430), freqTo: 380, glide: 0.05, gain: 0.32, decay: 0.03 });
      tone(ctx, bus, 0.002, { freq: j(980), gain: 0.1, decay: 0.014 });
      break;
    default:
      // Asphalt: tight and dry, a little grit.
      grains(ctx, bus, 0.001, 0.03, 3, r, { gain: 0.12, freq: j(3600, 0.3), spread: 0.5, q: 1, decay: 0.006 });
  }

  // Species flavour.
  if (alien) {
    // A tiny, clean rising blip on top: the "futuristic" hint, far too small to be an effect.
    const f = j(1500, 0.3);
    tone(ctx, bus, 0.004, { freq: f, freqTo: f * 1.55, glide: 0.045, gain: 0.1, attack: 0.002, decay: 0.022 });
    tone(ctx, bus, 0.008, { freq: f * 2.01, freqTo: f * 3.1, glide: 0.04, gain: 0.04, attack: 0.002, decay: 0.014 });
  } else {
    // The clumsy foot: a second, softer flop and a short drag.
    tone(ctx, bus, 0.05 + r() * 0.02, { freq: bodyHz * 0.9, freqTo: bodyHz * 0.7, glide: 0.04, gain: lv(bodyLevel * 0.4), attack: 0.004, decay: bodyDecay * 0.8 });
    noise(ctx, bus, 0.045, { gain: 0.26, type: 'lowpass', freq: 650, freqTo: 320, sweep: 0.11, q: 0.6, attack: 0.012, decay: 0.05, offset: r() * 1.5 });
  }
}

/**
 * The step sounds: `step-<species>-<surface>`. Rendered at 24 kHz (the tick's top end), 0.3 s each
 * (a zombie's drag is the longest); 4 variants. Levelled so a walking step is about -21 dBFS RMS at
 * play gain, the same loudness as the ability cues (Energy Pulse -22, Zombie Swipe -23) but with a
 * lower peak (-9 dBFS against -8): about 7 dB above the Phase 3.11 steps, whose energy was mostly
 * under 120 Hz, which laptop and phone speakers don't play, so what was audible of them was about
 * 13 dB lower than now. Steps are constant, so they must not be the loudest thing in the mix.
 * The zombie's gain is lower because its steps are longer and carry more energy.
 */
export type StepSoundId = `step-${SpeciesId}-${StepSurface}`;

export const stepId = (species: SpeciesId, surface: StepSurface): StepSoundId => `step-${species}-${surface}`;

function makeStep(species: SpeciesId, surface: StepSurface): SoundDef {
  return {
    duration: species === 'zombie' ? 0.3 : 0.22, variants: 4, gain: species === 'zombie' ? 0.31 : 0.39, max: 8, priority: 2, ref: 3, range: 26, pitch: 0.04, vary: 0.1, rate: 24000, group: 'steps', darkenFar: true,
    render: (ctx, out, _v, r) => renderStep(ctx, out, r, species, surface),
  };
}

export const STEP_SOUNDS = Object.fromEntries(
  STEP_SPECIES.flatMap((sp) => STEP_SURFACES.map((su) => [stepId(sp, su), makeStep(sp, su)] as const)),
) as Record<StepSoundId, SoundDef>;
