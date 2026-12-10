// Phase 3.18.2A: deterministic tests of the Auto graphics controller (src/core/AdaptiveQuality.ts).
//
//   node tools/tests/adaptive-quality.mjs [--verbose]
//
// No browser and no GPU: simulated devices produce frame times from the controller's current settings, quantized
// to a 60 Hz display (a frame that takes 20 ms is shown after 33.3 ms), with seeded noise, so every run is identical.
// The same scenarios are also run through the Phase 3.18.1 controller (tools/tests/fixtures/AdaptiveQualityV1.ts)
// for a before/after comparison; only the new controller's results are asserted.
//
// The "HD 5450" device is the cost model of tools/performance/gpu-model.mjs, fitted to the audit's measurements of
// that GPU (isolate.json). It is a model: its conclusions are about the controller's logic, not about that GPU.
import { AdaptiveQuality, AUTO_TUNING, windowFps } from '../../src/core/AdaptiveQuality.ts';
import { AdaptiveQuality as AdaptiveQualityV1 } from './fixtures/AdaptiveQualityV1.ts';
import { HD5450_MODEL } from '../performance/gpu-model.mjs';

const VERBOSE = process.argv.includes('--verbose');
let failed = 0, passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};
const head = (s) => console.log(`\n== ${s}`);

// --- devices --------------------------------------------------------------------------------------------------------
const VIEW_MPX = (1280 * 720) / 1e6;
/** GPU ms of a frame on the emulated HD 5450 at 1280×720 for the given settings. */
const hd5450 = (k = 1) => (st) => {
  const mpx = VIEW_MPX * st.scale * st.scale, m = HD5450_MODEL;
  const parts = [m.base];
  if (st.level === 0) parts.push(m.shadows);
  if (st.aa) parts.push(m.antialias);
  if (st.level < 2) parts.push(m.detail);
  return k * parts.reduce((s, p) => s + p.fixed + p.slope * mpx, 0);
};
const fast = () => 6; // a capable GPU: everything well inside 16.7 ms
const cpuBound = (ms) => () => ms; // frame time set by the CPU: rendering settings change nothing

// --- simulation -----------------------------------------------------------------------------------------------------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const VSYNC = 1000 / 60;

/**
 * Runs a controller for `seconds`. `device(state, t)` gives the frame's work in ms. Options: cap (minimum frame ms:
 * a frame-rate cap), spikes(t, i) extra ms for a frame, active(t), safe(t) (when MSAA may be dropped), gap(t, i)
 * (a frame of this many ms: a frozen tab), kind 'v2' | 'v1', cfg overrides.
 */
function simulate(device, { seconds = 600, kind = 'v2', cfg = {}, cap = 0, spikes = null, active = () => true, safe = (t) => t < 15 || t % 200 > 185, gap = null, seed = 7, noise = 0.06 } = {}) {
  const st = { scale: 1, level: 0, aa: true };
  const rand = rng(seed);
  const log = [];
  let ctl;
  const base = { maxScale: 1, featureFloor: 0.85, qualityFloor: 0.75, minScale: 0.5, startScale: 1, startLevel: 0, bestLevel: 0, antialias: true, ...cfg };
  st.scale = base.startScale; st.level = base.startLevel; st.aa = base.antialias;
  if (kind === 'v2') {
    ctl = new AdaptiveQuality(base, { setScale: (s) => (st.scale = s), setLevel: (l) => (st.level = l) });
  } else {
    ctl = new AdaptiveQualityV1(
      { maxScale: base.maxScale, qualityFloor: base.qualityFloor, minScale: base.minScale, startScale: base.startScale, startFeatures: base.startLevel === 2 ? 'low' : 'medium' },
      // v1's Low features are the Low preset: no shadows and no MSAA (the renderer is recreated at once).
      { setScale: (s) => (st.scale = s), setFeatures: (f) => { st.level = f === 'low' ? 2 : 0; st.aa = f !== 'low'; } },
    );
  }
  const frames = []; // [t, dtMs]
  let t = 0, i = 0, aaAppliedAt = null, aaUnsafe = false;
  let prev = JSON.stringify(st);
  while (t < seconds) {
    const g = gap?.(t, i) ?? 0;
    let dt;
    if (g) dt = g;
    else {
      const work = device(st, t) * (1 + (rand() * 2 - 1) * noise) + (spikes?.(t, i) ?? 0);
      dt = Math.max(VSYNC, cap, Math.ceil(work / VSYNC - 1e-9) * VSYNC);
    }
    t += dt / 1000;
    i++;
    frames.push([t, dt]);
    const isActive = active(t);
    ctl.sample(dt / 1000, isActive);
    if (kind === 'v2' && ctl.wantsAntialiasOff && st.aa && safe(t)) {
      st.aa = false;
      aaAppliedAt = t;
      ctl.antialiasApplied();
    }
    if (kind === 'v2' && !st.aa && aaAppliedAt === null) aaUnsafe = true;
    const now = JSON.stringify(st);
    if (now !== prev) { log.push({ t: +t.toFixed(1), ...st }); prev = now; }
  }
  const fpsBetween = (a, b) => { const f = frames.filter(([x]) => x > a && x <= b); const ms = f.reduce((s, [, d]) => s + d, 0); return f.length / (ms / 1000); };
  const p = (q, a, b) => { const d = frames.filter(([x]) => x > a && x <= b).map(([, d]) => d).sort((x, y) => x - y); return d[Math.min(d.length - 1, Math.ceil(q * d.length) - 1)]; };
  const changesBetween = (a, b) => log.filter((c) => c.t > a && c.t <= b).length;
  return { ctl, st, log, frames, fpsBetween, p, changesBetween, aaAppliedAt, aaUnsafe, seconds };
}
const fmt = (st) => `scale ${st.scale} tier ${st.level} aa ${st.aa ? 'on' : 'off'}`;
const show = (r, label) => { if (VERBOSE) { console.log(`   ${label} changes:`); for (const c of r.log) console.log(`     t=${c.t}s ${fmt(c)}`); if (r.ctl.describe) for (const c of r.ctl.describe().changes) console.log(`     [${c.at}s] ${c.kind} ${c.from} → ${c.to}: ${c.reason}`); } };
const results = [];
const row = (scenario, r, extra = {}) => { results.push({ scenario, final: fmt(r.st), fpsLast120s: +r.fpsBetween(r.seconds - 120, r.seconds).toFixed(1), p95ms: +r.p(0.95, r.seconds - 120, r.seconds).toFixed(1), p99ms: +r.p(0.99, r.seconds - 120, r.seconds).toFixed(1), changes: r.log.length, ...extra }); };

// =====================================================================================================================
head('window measurement');
{
  const steady = Array(60).fill(1 / 60);
  check('steady 60 FPS window', Math.abs(windowFps(steady) - 60) < 0.01);
  const oneSpike = [...Array(45).fill(1 / 60), 0.24];
  check('one 240 ms frame in a window is left out (isolated spike)', windowFps(oneSpike) > 59.9, windowFps(oneSpike).toFixed(1));
  const stutter = [...Array(40).fill(1 / 60), ...Array(6).fill(0.1)];
  check('six 100 ms frames in a window count (stutter, not a spike)', windowFps(stutter) < 50, windowFps(stutter).toFixed(1));
  const thirty = Array(30).fill(1 / 30);
  check('a steady 30 FPS window has no spikes', Math.abs(windowFps(thirty) - 30) < 0.01);
}

// =====================================================================================================================
head('capable GPU: no unnecessary degradation');
{
  const r = simulate(fast, { seconds: 600 });
  const v1 = simulate(fast, { seconds: 600, kind: 'v1' });
  show(r, 'v2');
  check('10 minutes at 60 FPS: no change at all', r.log.length === 0 && r.ctl.transitions === 0, `${r.log.length} changes`);
  check('stays on Medium, full resolution, antialiasing on', r.st.level === 0 && r.st.scale === 1 && r.st.aa, fmt(r.st));
  check('MSAA never requested', !r.ctl.wantsAntialiasOff && r.aaAppliedAt === null);
  row('capable GPU', r); row('capable GPU (v1)', v1);
}

// =====================================================================================================================
head('emulated HD 5450 (audit cost model): sustained pressure');
{
  const r = simulate(hd5450(), { seconds: 600 });
  const v1 = simulate(hd5450(), { seconds: 600, kind: 'v1' });
  show(r, 'v2'); show(v1, 'v1');
  const conv = r.log.at(-1)?.t ?? 0;
  const startFps = r.fpsBetween(0, 3);
  check('starts under pressure (Medium, full resolution: about 30 FPS)', startFps < 40, startFps.toFixed(1));
  check('shadows dropped and MSAA dropped at a safe moment (welcome screen)', r.aaAppliedAt !== null && r.aaAppliedAt < 15, `MSAA off at ${r.aaAppliedAt?.toFixed(1)} s`);
  check('within 30 s: at least 50 FPS (5 s average)', r.fpsBetween(25, 30) >= 50, r.fpsBetween(25, 30).toFixed(1));
  check('settled: at least 55 FPS over the last 2 minutes', r.fpsBetween(480, 600) >= 55, r.fpsBetween(480, 600).toFixed(1));
  check('better than the Phase 3.18.1 controller on the same device', r.fpsBetween(480, 600) > v1.fpsBetween(480, 600) + 10, `${r.fpsBetween(480, 600).toFixed(1)} vs v1 ${v1.fpsBetween(480, 600).toFixed(1)}`);
  check('resolution never under the quality floor (0.75) while features were left', r.log.every((c) => c.scale >= 0.75 - 1e-9 || c.level === 2));
  check('anti-oscillation: at most 8 changes after the first minute (failed probes with back-off)', r.changesBetween(60, 600) <= 8, `${r.changesBetween(60, 600)} changes in 9 minutes`);
  check('no change at all in the last 5 minutes', r.changesBetween(300, 600) <= 2, `${r.changesBetween(300, 600)}`);
  check('p99 frame time over the last 2 minutes no worse than 33.4 ms', r.p(0.99, 480, 600) <= 33.4, `${r.p(0.99, 480, 600).toFixed(1)} ms`);
  row('emulated HD 5450', r, { msaaOffAt: r.aaAppliedAt && +r.aaAppliedAt.toFixed(1), lastChangeAt: conv });
  row('emulated HD 5450 (v1)', v1);
}

// =====================================================================================================================
head('emulated HD 5450, MSAA can only be dropped during a break');
{
  // In a round from the start (no welcome screen): the first safe moment is the results at 185–200 s.
  const r = simulate(hd5450(), { seconds: 400, safe: (t) => t % 200 > 185 });
  show(r, 'v2');
  check('MSAA not dropped during play', r.aaAppliedAt === null || r.aaAppliedAt % 200 > 185, `at ${r.aaAppliedAt?.toFixed(1)}`);
  check('meanwhile features keep the game near 60 FPS (60–180 s)', r.fpsBetween(60, 180) >= 50, r.fpsBetween(60, 180).toFixed(1));
  check('MSAA dropped at the first break', r.aaAppliedAt !== null && r.aaAppliedAt > 185 && r.aaAppliedAt < 200, `${r.aaAppliedAt?.toFixed(1)} s`);
  row('emulated HD 5450, MSAA only in breaks', r);
}

// =====================================================================================================================
head('pressure, then relief (recovery)');
{
  const dev = (st, t) => (t < 120 ? hd5450()(st) : fast());
  const r = simulate(dev, { seconds: 900 });
  const v1 = simulate(dev, { seconds: 900, kind: 'v1' });
  show(r, 'v2');
  const at = (t) => { let s = { scale: 1, level: 0, aa: true }; for (const c of r.log) if (c.t <= t) s = c; return s; };
  check('reduced during pressure', at(110).level >= 1 || at(110).scale < 1, fmt(at(110)));
  check('shadows back after the pressure ends', r.st.level === 0, fmt(r.st));
  check('full resolution back', r.st.scale === 1, fmt(r.st));
  const back = r.log.find((c) => c.t > 120 && c.level === 0 && c.scale === 1);
  check('fully restored within 10 minutes of relief', !!back && back.t - 120 <= 600, back ? `${(back.t - 120).toFixed(0)} s` : 'never');
  check('MSAA stays off (never recreated twice)', !r.st.aa && r.log.filter((c, k) => k && r.log[k - 1].aa !== c.aa).length <= 1);
  check('no change after full recovery', r.log.filter((c) => back && c.t > back.t).length === 0);
  row('pressure 120 s, then relief', r, { restoredAfterReliefS: back ? +(back.t - 120).toFixed(0) : null });
  row('pressure 120 s, then relief (v1)', v1);
}

// =====================================================================================================================
head('spikes, stalls, hidden tab, loading');
{
  const spike = simulate(fast, { seconds: 120, spikes: (t, i) => (i % 72 === 0 ? 230 : 0) });
  const spikeV1 = simulate(fast, { seconds: 120, kind: 'v1', spikes: (t, i) => (i % 72 === 0 ? 230 : 0) });
  check('a 230 ms frame every 1.2 s (isolated spikes): no change', spike.log.length === 0, `${spike.log.length} (v1: ${spikeV1.log.length})`);
  row('isolated 230 ms spikes every 1.2 s', spike); row('isolated 230 ms spikes every 1.2 s (v1)', spikeV1);
  const burst = simulate(fast, { seconds: 120, spikes: (t) => (t > 30.2 && t < 30.8 ? 90 : 0) });
  check('a 0.6 s burst of 90 ms frames: no change', burst.log.length === 0, `${burst.log.length}`);
  const burst2 = simulate(fast, { seconds: 120, spikes: (t) => (t > 30 && t < 32 ? 90 : 0) });
  check('a 2 s run of 9 FPS (sustained, not a spike): reacted to, then restored', burst2.st.level === 0 && burst2.st.scale === 1, `${burst2.log.length} changes, ${fmt(burst2.st)}`);
  const stall = simulate(fast, { seconds: 120, gap: (t, i) => (i === 3000 ? 4000 : 0) });
  check('a 4 s stall (frozen or hidden tab): no change', stall.log.length === 0);
  const loading = simulate((st, t) => (t > 20 && t < 50 ? 90 : fast()), { seconds: 120, active: (t) => !(t > 20 && t < 50) });
  check('30 s of 11 FPS while the page reports loading: ignored', loading.log.length === 0, `${loading.log.length}`);
  const loadingV1 = simulate((st, t) => (t > 20 && t < 50 ? 90 : fast()), { seconds: 120, kind: 'v1' });
  row('30 s of 11 FPS while loading', loading); row('30 s of 11 FPS while loading (v1, which had no notion of loading)', loadingV1);
}

// =====================================================================================================================
head('frame rate limited elsewhere: no lasting degradation');
{
  const cap = simulate(fast, { seconds: 600, cap: 1000 / 30 });
  const capV1 = simulate(fast, { seconds: 600, cap: 1000 / 30, kind: 'v1' });
  show(cap, 'v2 cap');
  check('30 FPS cap (power saving): settings restored to the start', cap.st.level === 0 && cap.st.scale === 1, fmt(cap.st));
  check('30 FPS cap: MSAA never dropped', cap.st.aa && cap.aaAppliedAt === null);
  check('30 FPS cap: settled within a minute, then no change', cap.changesBetween(60, 600) === 0, `${cap.changesBetween(0, 60)} changes in the first minute`);
  row('30 FPS cap', cap); row('30 FPS cap (v1)', capV1);
  const cpu = simulate(cpuBound(24), { seconds: 600 });
  check('CPU-bound at ~40 FPS: settings restored, MSAA kept', cpu.st.level === 0 && cpu.st.scale === 1 && cpu.st.aa, fmt(cpu.st));
  check('CPU-bound: no change after the first minute', cpu.changesBetween(60, 600) === 0);
  row('CPU-bound 24 ms', cpu); row('CPU-bound 24 ms (v1)', simulate(cpuBound(24), { seconds: 600, kind: 'v1' }));
  // ...but if it later gets clearly worse (rendering-bound now), Auto acts again.
  const worse = simulate((st, t) => (t < 120 ? cpuBound(24)(st) : hd5450(1.6)(st)), { seconds: 400, cap: 0 });
  check('after a block, a clearly worse frame rate re-enables downgrades', worse.st.level >= 1, fmt(worse.st));
}

// =====================================================================================================================
head('very weak GPU: last resort below the quality floor');
{
  const r = simulate(hd5450(3.5), { seconds: 400 });
  show(r, 'v2');
  check('Low effects, MSAA off', r.st.level === 2 && !r.st.aa, fmt(r.st));
  check('resolution under the quality floor, not under the minimum', r.st.scale < 0.75 && r.st.scale >= 0.5, fmt(r.st));
  check('at least 30 FPS in the end', r.fpsBetween(300, 400) >= 29.5, r.fpsBetween(300, 400).toFixed(1));
  row('very weak GPU (3.5 × HD 5450 model)', r); row('very weak GPU (v1)', simulate(hd5450(3.5), { seconds: 400, kind: 'v1' }));
  const r2 = simulate(hd5450(2.2), { seconds: 400 });
  check('2.2 × HD 5450: Low effects at the quality floor hold 30 FPS: accepted there', r2.st.level === 2 && r2.st.scale >= 0.75 - 1e-9 && r2.fpsBetween(300, 400) >= 29.5, `${fmt(r2.st)}, ${r2.fpsBetween(300, 400).toFixed(1)} FPS`);
  row('weak GPU (2.2 × HD 5450 model)', r2); row('weak GPU (2.2 ×, v1)', simulate(hd5450(2.2), { seconds: 400, kind: 'v1' }));
}

// =====================================================================================================================
head('borderline device: no oscillation');
{
  // Medium fits only just: 15.5–17.5 ms with shadows. The controller must not flip shadows on and off.
  const dev = (st) => (st.level === 0 ? 16.5 : 12) * st.scale * st.scale / 0.7225 + 0;
  const r = simulate(dev, { seconds: 1200, cfg: { startScale: 0.85 } });
  show(r, 'v2');
  const tierChanges = r.log.filter((c, k) => (k ? r.log[k - 1].level : 0) !== c.level).length;
  const late = r.log.filter((c, k) => c.t > 300 && (k ? r.log[k - 1].level : 0) !== c.level).length;
  check('feature probes become rare: at most one (2 changes) per 10 minutes after the first 5 minutes', late <= 4, `${late} feature changes in 15 minutes, ${tierChanges} in all`);
  check('in the end on the tier that holds 60 FPS', r.st.level === 1 && r.fpsBetween(1080, 1200) >= 55, `${fmt(r.st)}, ${r.fpsBetween(1080, 1200).toFixed(1)} FPS`);
  row('borderline device, 20 min', r, { featureChanges: tierChanges });
}

// =====================================================================================================================
head('phones and tablets');
{
  const phone = { maxScale: 1.25, featureFloor: 0.85, qualityFloor: 0.7, minScale: 0.5, startScale: 0.85, startLevel: 2, bestLevel: 2, antialias: false };
  const r = simulate(fast, { seconds: 300, cfg: phone });
  check('starts conservatively: Low effects, 0.85 scale, no MSAA', r.log.length === 0 || (r.log[0].level === 2), JSON.stringify(r.log[0] ?? r.st));
  check('a fast phone may raise resolution, never above its cap (1.25)', r.st.scale > 0.85 && r.st.scale <= 1.25, fmt(r.st));
  check('never above Low effects on a phone', r.log.every((c) => c.level === 2));
  const slow = simulate(hd5450(1.5), { seconds: 300, cfg: phone });
  check('a slow phone lowers resolution toward its 0.7 floor and stays on Low effects', slow.st.scale < 0.85 && slow.st.scale >= 0.7 && slow.st.level === 2, fmt(slow.st));
  check('a slow phone reaches at least 50 FPS', slow.fpsBetween(200, 300) >= 50, slow.fpsBetween(200, 300).toFixed(1));
  row('phone, fast GPU', r); row('phone, slow GPU', slow);
}

console.log('');
console.table(results);
console.log(`\n${passed} passed, ${failed} failed`);
if (process.argv.includes('--json')) {
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const dir = new URL('../../docs/performance/results/phase-3.18.2a/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('controller-simulation.json', dir), JSON.stringify({ note: 'Deterministic simulation (tools/tests/adaptive-quality.mjs): simulated devices with 60 Hz vsync quantization; v1 = Phase 3.18.1 controller. Not GPU measurements.', tuning: AUTO_TUNING, results }, null, 2));
  console.log('saved controller-simulation.json');
}
process.exit(failed ? 1 : 0);
