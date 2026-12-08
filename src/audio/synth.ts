/**
 * Small procedural-synthesis toolkit (Phase 3.11). Every sound in the game is generated from
 * these building blocks in an OfflineAudioContext, once, into an AudioBuffer that is then cached
 * and replayed: no audio files to download, no third-party recordings.
 *
 * All helpers schedule nodes on a BaseAudioContext at absolute times (s) and connect them to
 * `out`. They are only used while rendering offline, never in the live mix.
 */

/** Seeded random numbers (mulberry32), so every variant renders the same way each time. */
export function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

/** 2 s of white noise for this context (made once per context). */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.round(ctx.sampleRate * 2), ctx.sampleRate);
    const d = b.getChannelData(0);
    const r = rng(4242);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    noiseBuffers.set(ctx, b);
  }
  return b;
}

/**
 * Attack–decay envelope on `g`: 0 → `peak` in `attack` s, held `hold` s, then an exponential fall
 * with time constant `decay` s. Returns when it has died away (for stopping sources).
 */
export function envelope(g: AudioParam, t: number, peak: number, attack: number, hold: number, decay: number): number {
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(peak, t + Math.max(0.001, attack));
  g.setTargetAtTime(0, t + attack + hold, Math.max(0.002, decay));
  return t + attack + hold + decay * 7;
}

export interface ToneOpts {
  type?: OscillatorType;
  freq: number;
  /** Glides to this frequency over `glide` s (exponential). */
  freqTo?: number;
  glide?: number;
  gain: number;
  attack?: number;
  hold?: number;
  decay: number;
  /** Vibrato: rate (Hz) and depth (fraction of the frequency). */
  vibrato?: [number, number];
  detune?: number;
  pan?: number;
}

/** One oscillator note through its own envelope. */
export function tone(ctx: BaseAudioContext, out: AudioNode, t: number, o: ToneOpts): void {
  t = Math.max(0, t);
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.freqTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.freqTo), t + (o.glide ?? 0.1));
  if (o.detune) osc.detune.value = o.detune;
  const g = ctx.createGain();
  const end = envelope(g.gain, t, o.gain, o.attack ?? 0.003, o.hold ?? 0, o.decay);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.vibrato[0];
    const depth = ctx.createGain();
    depth.gain.value = o.freq * o.vibrato[1];
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(end);
  }
  osc.connect(g);
  connectPanned(ctx, g, out, o.pan);
  osc.start(t);
  osc.stop(end);
}

export interface NoiseOpts {
  gain: number;
  type?: BiquadFilterType;
  freq: number;
  /** Filter sweep target and its length (s). */
  freqTo?: number;
  sweep?: number;
  q?: number;
  attack?: number;
  hold?: number;
  decay: number;
  pan?: number;
  /** Where in the noise buffer to start (0..1.5 s), for variety. */
  offset?: number;
}

/** A filtered noise burst. */
export function noise(ctx: BaseAudioContext, out: AudioNode, t: number, o: NoiseOpts): void {
  t = Math.max(0, t);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq, t);
  if (o.freqTo !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqTo), t + (o.sweep ?? 0.1));
  f.Q.value = o.q ?? 0.8;
  const g = ctx.createGain();
  const end = envelope(g.gain, t, o.gain, o.attack ?? 0.002, o.hold ?? 0, o.decay);
  src.connect(f).connect(g);
  connectPanned(ctx, g, out, o.pan);
  src.start(t, o.offset ?? 0);
  src.stop(Math.min(end, t + 1.9));
}

/** Crunchy texture (snow, gravel, grass): `count` tiny noise clicks spread over `dur` s. */
export function grains(
  ctx: BaseAudioContext, out: AudioNode, t: number, dur: number, count: number, r: () => number,
  o: { gain: number; freq: number; spread?: number; q?: number; decay?: number; type?: BiquadFilterType },
): void {
  for (let i = 0; i < count; i++) {
    const u = r();
    // Denser at the start, thinning out (a foot pressing into snow).
    const at = t + dur * u * u;
    noise(ctx, out, at, {
      gain: o.gain * (0.45 + 0.55 * r()) * (1 - 0.5 * u),
      type: o.type ?? 'bandpass',
      freq: o.freq * (1 + (r() - 0.5) * (o.spread ?? 0.8)),
      q: o.q ?? 1.2,
      decay: (o.decay ?? 0.006) * (0.6 + r() * 0.8),
      offset: r() * 1.5,
    });
  }
}

/** A struck bell / chime: decaying sine partials (ratio, relative level). */
export function bell(
  ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, gain: number, decay: number,
  partials: readonly (readonly [number, number])[] = [[1, 1], [2.76, 0.35], [5.4, 0.12]], pan?: number,
): void {
  for (const [ratio, level] of partials) {
    tone(ctx, out, t, { freq: freq * ratio, gain: gain * level, attack: 0.002, decay: decay / (1 + (ratio - 1) * 0.35), pan });
  }
}

function connectPanned(ctx: BaseAudioContext, node: AudioNode, out: AudioNode, pan: number | undefined): void {
  if (pan === undefined || pan === 0) {
    node.connect(out);
    return;
  }
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  node.connect(p).connect(out);
}

/** A soft room reverb (decaying stereo noise impulse), returned as the wet input node. */
export function reverb(ctx: BaseAudioContext, out: AudioNode, seconds: number, wet: number, seed = 7): AudioNode {
  const len = Math.round(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  const r = rng(seed);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      lp += ((r() * 2 - 1) - lp) * (0.55 - 0.4 * u); // darker as it decays
      d[i] = lp * (1 - u) ** 2.4;
    }
  }
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  const g = ctx.createGain();
  g.gain.value = wet;
  conv.connect(g).connect(out);
  return conv;
}

/**
 * Renders `build` offline (`seconds` long) and returns the buffer. Each channel is scaled so the
 * loudest sample is `peak` (sounds are levelled once here, then mixed by their play gain).
 */
export async function renderOffline(
  seconds: number, sampleRate: number, channels: number,
  build: (ctx: OfflineAudioContext, out: AudioNode) => void, peak = 0.9,
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(channels, Math.max(1, Math.ceil(seconds * sampleRate)), sampleRate);
  const master = ctx.createGain();
  master.connect(ctx.destination);
  build(ctx, master);
  const buf = await ctx.startRendering();
  if (peak > 0) normalize(buf, peak);
  return buf;
}

export function normalize(buf: AudioBuffer, peak: number): void {
  normalizeAll([buf], peak);
}

/** Scales several buffers by one factor so the loudest sample of all of them is peak. */
export function normalizeAll(bufs: readonly AudioBuffer[], peak: number): void {
  let max = 0;
  for (const buf of bufs) {
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) max = Math.max(max, Math.abs(d[i]));
    }
  }
  if (max < 1e-6) return;
  const k = peak / max;
  for (const buf of bufs) {
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= k;
    }
  }
}

/**
 * Makes a rendered `loop + tail` buffer loop seamlessly: the part after `loop` s (reverb tails,
 * notes still ringing, wind) is mixed back onto the start, with an equal-power crossfade over
 * `fade` s when the material is continuous (noise beds; 0 = plain add, for music whose tail is
 * just ringing notes). Returns a new buffer exactly `loop` s long.
 */
export function foldLoop(src: AudioBuffer, loop: number, fade = 0): AudioBuffer {
  const n = Math.round(loop * src.sampleRate);
  const out = new AudioBuffer({ length: n, numberOfChannels: src.numberOfChannels, sampleRate: src.sampleRate });
  const f = Math.round(fade * src.sampleRate);
  for (let c = 0; c < src.numberOfChannels; c++) {
    const s = src.getChannelData(c);
    const d = out.getChannelData(c);
    d.set(s.subarray(0, n));
    const tail = s.length - n;
    if (f > 0) {
      // Crossfade: the head fades in while the continuation of the end fades out.
      for (let i = 0; i < Math.min(f, tail); i++) {
        const u = i / f;
        d[i] = d[i] * Math.sin((u * Math.PI) / 2) + s[n + i] * Math.cos((u * Math.PI) / 2);
      }
    } else {
      for (let i = 0; i < tail && i < n; i++) d[i] += s[n + i];
    }
  }
  return out;
}
