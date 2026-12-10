/**
 * Offline analysis of a rendered sound (Phase 3.16.6, tests and the soundboard's diagnosis): level,
 * length and where the energy is in frequency. Loaded on demand (a dynamic import from the debug
 * hook); the game itself never runs it.
 */

export interface SoundAnalysis {
  variants: number;
  sampleRate: number;
  seconds: number;
  /** Peak and RMS (dBFS) of the loudest variant at gain 1; RMS over the audible part (> 1 % of the peak). */
  peakDb: number;
  rmsDb: number;
  /** Seconds from the peak until the 5 ms RMS envelope is 30 dB lower (the sound's audible length). */
  decay30Ms: number;
  /** Spectral centroid (Hz) of the first 4096 samples, and the share of energy in four bands. */
  centroidHz: number;
  bands: { below120: number; from120to200: number; from200to6k: number; above6k: number };
  /** Mean RMS difference between variants (dB): how much consecutive steps differ in loudness. */
  variantSpreadDb: number;
  /** Largest normalised correlation between two different variants (1 = identical). */
  maxVariantCorrelation: number;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = i + k + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));

export function analyze(buffers: readonly AudioBuffer[]): SoundAnalysis {
  const sr = buffers[0].sampleRate;
  const N = 4096;
  let peak = 0, loudRms = 0;
  const rmsList: number[] = [];
  const bands = [0, 0, 0, 0];
  let centroidNum = 0, centroidDen = 0, decay = 0;
  for (const b of buffers) {
    const d = b.getChannelData(0);
    let p = 0;
    for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i]));
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > p * 0.01) { sum += d[i] * d[i]; n++; }
    const rms = Math.sqrt(sum / Math.max(1, n));
    rmsList.push(rms);
    peak = Math.max(peak, p);
    if (rms > loudRms) loudRms = rms;
    // Spectrum of this variant's first 4096 samples.
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < Math.min(N, d.length); i++) re[i] = d[i];
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const f = (k * sr) / N, e = re[k] * re[k] + im[k] * im[k];
      bands[f < 120 ? 0 : f < 200 ? 1 : f < 6000 ? 2 : 3] += e;
      centroidNum += f * e;
      centroidDen += e;
    }
    // Decay: the 5 ms RMS envelope's last window within 30 dB of its maximum.
    const w = Math.max(1, Math.round(sr * 0.005));
    const env: number[] = [];
    for (let i = 0; i + w <= d.length; i += w) {
      let s = 0;
      for (let j = 0; j < w; j++) s += d[i + j] * d[i + j];
      env.push(Math.sqrt(s / w));
    }
    const max = Math.max(...env), at = env.indexOf(max);
    let last = at;
    for (let i = at; i < env.length; i++) if (env[i] > max * 0.0316) last = i;
    decay = Math.max(decay, ((last - at) * w) / sr);
  }
  const total = bands.reduce((s, v) => s + v, 0) || 1;
  let maxCorr = 0;
  for (let i = 0; i < buffers.length; i++) {
    for (let j = i + 1; j < buffers.length; j++) {
      const a = buffers[i].getChannelData(0), c = buffers[j].getChannelData(0);
      const n = Math.min(a.length, c.length);
      let ab = 0, aa = 0, cc = 0;
      for (let k = 0; k < n; k++) { ab += a[k] * c[k]; aa += a[k] * a[k]; cc += c[k] * c[k]; }
      maxCorr = Math.max(maxCorr, Math.abs(ab) / Math.sqrt(Math.max(1e-12, aa * cc)));
    }
  }
  const meanRms = rmsList.reduce((s, v) => s + v, 0) / rmsList.length;
  const spread = rmsList.reduce((s, v) => s + Math.abs(db(v) - db(meanRms)), 0) / rmsList.length;
  return {
    variants: buffers.length,
    sampleRate: sr,
    seconds: buffers[0].duration,
    peakDb: Math.round(db(peak) * 10) / 10,
    rmsDb: Math.round(db(loudRms) * 10) / 10,
    decay30Ms: Math.round(decay * 1000),
    centroidHz: Math.round(centroidNum / Math.max(1e-9, centroidDen)),
    bands: { below120: bands[0] / total, from120to200: bands[1] / total, from200to6k: bands[2] / total, above6k: bands[3] / total },
    variantSpreadDb: Math.round(spread * 10) / 10,
    maxVariantCorrelation: Math.round(maxCorr * 1000) / 1000,
  };
}
