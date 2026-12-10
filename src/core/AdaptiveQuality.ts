import type { QualityLevel } from './quality';

/**
 * Auto graphics (Phase 3.18.2A): a frame-time controller that adapts rendering FEATURES as well as resolution.
 *
 * Tiers, best first. Each is a complete set of rendering features; the render scale is separate.
 *   0  Medium               shadows, Medium effect detail
 *   1  Medium, no shadows   shadows off (the largest single feature cost measured: 29 % of the GPU frame on the
 *                           audit's AMD HD 5450 at 1280×720, 8.4 of 28.8 ms)
 *   2  Low effects          Low preset features: no shadows, simpler decorations, fewer snowflakes and particles,
 *                           simpler character geometry, 170 m far plane, no anisotropic filtering
 * Antialiasing (MSAA) is fixed when the WebGL context is created. Auto asks for it to be turned off at most once per
 * session, and only once a downgrade sequence has proven that rendering cost is the bottleneck; the page then
 * recreates the renderer at a safe moment (not during active play). It is never turned back on automatically.
 *
 * Downgrade ladder (sustained poor frame rate):
 *   1. resolution, down to `featureFloor` (≈0.85): nearly invisible, no shader recompiles;
 *   2. one feature tier down (twice at most);
 *   3. resolution down to `qualityFloor` (0.75 = Low's pixel ratio);
 *   4. only below ~30 FPS: resolution down to `minScale` (0.5).
 * The steps taken from a good state form a sequence, verified as a whole (a single step often shows no gain on a
 * 60 Hz display: frame times snap to 16.7 / 33.3 / 50 ms, so 28 ms and 21 ms of GPU work both show as 30 FPS). The
 * sequence is proven once the frame rate is 10 % above where it started. If the ladder runs out without that, the
 * frame rate is limited by something rendering cannot change (a 30 FPS power-saving cap, a slow CPU): the starting
 * settings are restored at once and no further downgrade is taken until the frame rate gets clearly worse.
 * Upgrades go back up the ladder in reverse (features before any resolution above the feature floor), one probe at
 * a time, only after a long run of good windows; the first feature probe waits 30 s after a feature step down. A probe
 * that fails (poor frame rate within 10 s) is reverted and retried after 30 s, then 60, 120 s; after three failures
 * only every 10 minutes (no recurring shadow flicker or resolution pumping, yet recovery remains possible).
 *
 * Windows are 1 s long; an isolated slow frame (GC, a shader compile) is removed from its window, a frame over 0.25 s
 * is ignored, and nothing is measured while the page says it is inactive (hidden tab, loading) or right after a change.
 */

export type AutoLevel = 0 | 1 | 2;
export type AutoDetail = Extract<QualityLevel, 'low' | 'medium'>;

export interface AutoTier {
  id: 'medium' | 'medium-no-shadows' | 'low';
  label: string;
  shadows: boolean;
  /** Effect detail handed to the subsystems (decorations, snowfall, particles, characters, far plane, anisotropy). */
  detail: AutoDetail;
}

export const AUTO_TIERS: readonly AutoTier[] = [
  { id: 'medium', label: 'Medium', shadows: true, detail: 'medium' },
  { id: 'medium-no-shadows', label: 'Medium, no shadows', shadows: false, detail: 'medium' },
  { id: 'low', label: 'Low effects', shadows: false, detail: 'low' },
];

/**
 * Thresholds and timing, for a 60 Hz display. The benchmark evidence behind them is in
 * docs/performance/PERFORMANCE-AUDIT.md, section "Phase 3.18.2A".
 */
export const AUTO_TUNING = {
  /** Length of one measurement window (s). */
  windowS: 1.0,
  /** Frames longer than this are not counted at all (tab switch, shader compile, long GC). */
  hitchS: 0.25,
  /** A gap this long (hidden tab, frozen page) restarts measuring after a short settle. */
  resumeS: 1.0,
  /** No measurement for this long after a change (buffer reallocation; recompiles; a new renderer; a pause). */
  settleScaleS: 1.5,
  settleTierS: 2.5,
  settleAntialiasS: 3.0,
  settleResumeS: 1.0,
  /** At the 60 FPS target (vsync jitter included). */
  goodFps: 56,
  /** Below this, frames miss vsync regularly: reduce while anything above the floors remains. */
  downFps: 50,
  /** Below 30 FPS: the last resort, resolution under the quality floor. */
  criticalFps: 28,
  /** Under the quality floor, enough headroom to climb back to it. */
  recoverFps: 42,
  /** A frame is an isolated spike when longer than max(spikeMinS, spikeFactor × the window's median)… */
  spikeFactor: 2.5,
  spikeMinS: 0.05,
  /** …and spikes are removed from a window only while they are at most this share of its frames (else: stutter). */
  spikeShare: 0.1,
  /** Consecutive poor windows before a resolution step, a feature step, a feature step below 28 FPS. */
  badWindowsScale: 2,
  badWindowsTier: 3,
  badWindowsTierCritical: 2,
  /** Consecutive good windows before a resolution probe and before a feature probe. */
  goodWindowsScale: 4,
  goodWindowsTier: 8,
  /** Consecutive good windows that end a downgrade sequence (the device is fine again) and lift a block. */
  stableWindows: 4,
  /** A downgrade sequence is proven when the frame rate is this much above where it started… */
  minGain: 0.1,
  /** …for this many consecutive windows; at the bottom of the ladder, this many windows without proof restore it. */
  verifyWindows: 2,
  /** An upgrade followed by poor windows within this time failed. */
  probeS: 10,
  /** Poor windows that fail a probe. */
  probeFailWindows: 2,
  /** Back-off before retrying a failed upgrade: first, doubling up to the maximum (s)… */
  backoffS: 30,
  backoffMaxS: 120,
  /** …and once the same kind of upgrade has failed this often in a row, only this rarely. */
  longBackoffAfter: 3,
  longBackoffS: 600,
  /** After an unproven sequence, downgrades resume only when the frame rate falls under this share of its start. */
  blockRelease: 0.8,
} as const;

export interface AdaptiveConfig {
  /** Highest render scale Auto may use (pixel ratio). */
  maxScale: number;
  /** Resolution stays at or above this while a feature reduction is still available. */
  featureFloor: number;
  /** Auto will not go below this scale just to chase 60 FPS (only to stay above 30). */
  qualityFloor: number;
  /** Absolute minimum render scale. */
  minScale: number;
  startScale: number;
  startLevel: AutoLevel;
  /** Best tier Auto may restore (phones, tablets and software rasterisers stay on Low effects). */
  bestLevel: AutoLevel;
  /** The WebGL context was created with MSAA. */
  antialias: boolean;
}

export interface AdaptiveTarget {
  setScale(scale: number): void;
  setLevel(level: AutoLevel): void;
}

export type AutoChangeKind = 'scale' | 'tier' | 'antialias';

export interface AutoChange {
  /** Controller clock (s since Auto started). */
  at: number;
  kind: AutoChangeKind;
  from: string;
  to: string;
  reason: string;
  /** Windowed FPS that led to the change. */
  fps: number;
}

export interface AutoDiagnostics {
  tier: AutoTier['id'];
  tierLabel: string;
  level: AutoLevel;
  scale: number;
  limits: { maxScale: number; featureFloor: number; qualityFloor: number; minScale: number; bestLevel: AutoLevel };
  antialias: { context: boolean; wantOff: boolean };
  fps: number;
  /** FPS of the most recent windows, oldest first. */
  recentWindows: number[];
  /** The most recent frame times (ms), oldest first. */
  recentFrameMs: number[];
  transitions: number;
  lastChange: AutoChange | null;
  changes: AutoChange[];
  state: {
    settling: boolean;
    /** A downgrade sequence in progress: where it started and whether it has been proven. */
    sequence: { fromScale: number; fromTier: AutoTier['id']; fromFps: number; proven: boolean } | null;
    probing: AutoChangeKind | null;
    /** Downgrades held back after a sequence that gained nothing (FPS then), or null. */
    blockedAtFps: number | null;
    retryTierIn: number;
    retryScaleIn: number;
    /** Failed upgrades in a row, per kind. */
    probeFailures: { tier: number; scale: number };
  };
  clock: number;
}

type StepKind = 'scale' | 'tier';
interface Step { kind: StepKind; to: number; reason: string }

const EPS = 1e-3;
const round2 = (x: number) => Math.round(x * 100) / 100;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);

export class AdaptiveQuality {
  scale: number;
  level: AutoLevel;
  /** The context currently has MSAA. */
  antialias: boolean;
  /** Auto has decided MSAA should go; the page applies it at a safe moment and calls `antialiasApplied()`. */
  wantsAntialiasOff = false;
  /** Latest windowed FPS. */
  fps = 0;
  /** Changes made (scale, tier, antialiasing), reverts included. */
  transitions = 0;

  private readonly cfg: AdaptiveConfig;
  private readonly target: AdaptiveTarget;
  private readonly changes: AutoChange[] = [];
  private readonly windows: number[] = [];
  private readonly frames: number[] = [];
  private clock = 0;
  private winTime = 0;
  private winDts: number[] = [];
  private settle: number = AUTO_TUNING.settleScaleS;
  private bad = 0;
  private good = 0;
  /** The downgrade sequence in progress (from a good or accepted state). */
  private seq: { scale: number; level: AutoLevel; fps: number; proven: boolean; proof: number; bottom: number } | null = null;
  /** The latest upgrade while on trial; it fails when the frame rate falls under `failBelow`. */
  private probe: { kind: StepKind; at: number; prevScale: number; prevLevel: AutoLevel; failBelow: number } | null = null;
  private readonly retry = {
    scale: { until: -Infinity, next: AUTO_TUNING.backoffS as number, failures: 0, ceiling: Infinity },
    tier: { until: -Infinity, next: AUTO_TUNING.backoffS as number, failures: 0 },
  };
  /** FPS when an unproven sequence was undone (downgrades held back), or null. */
  private blockedAt: number | null = null;

  constructor(cfg: AdaptiveConfig, target: AdaptiveTarget) {
    this.cfg = cfg;
    this.target = target;
    this.scale = cfg.startScale;
    this.level = cfg.startLevel;
    this.antialias = cfg.antialias;
  }

  get tier(): AutoTier {
    return AUTO_TIERS[this.level];
  }

  /**
   * Once per frame with the real (unclamped) frame delta in seconds. `active` false while the frame is not
   * representative of play (hidden tab, loading, a lobby picture being drawn): nothing is measured then.
   */
  sample(dt: number, active = true): void {
    const T = AUTO_TUNING;
    this.clock += dt;
    if (dt > 0) {
      this.frames.push(Math.round(Math.min(dt, 10) * 10000) / 10);
      if (this.frames.length > 120) this.frames.shift();
    }
    if (!active || dt >= T.resumeS) {
      this.restart(T.settleResumeS);
      return;
    }
    if (dt > T.hitchS) return;
    if (this.settle > 0) {
      this.settle -= dt;
      return;
    }
    this.winTime += dt;
    this.winDts.push(dt);
    if (this.winTime < T.windowS) return;
    const fps = windowFps(this.winDts);
    this.winTime = 0;
    this.winDts = [];
    this.fps = fps;
    this.windows.push(Math.round(fps * 10) / 10);
    if (this.windows.length > 30) this.windows.shift();
    this.evaluate(fps);
  }

  /** The page recreated the renderer without MSAA (at Auto's request). */
  antialiasApplied(): void {
    if (!this.antialias) return;
    this.antialias = false;
    this.wantsAntialiasOff = false;
    this.record('antialias', 'on', 'off', 'requested after a proven downgrade sequence; applied at a safe moment', this.fps);
    this.probe = null;
    this.restart(AUTO_TUNING.settleAntialiasS);
  }

  private restart(settle: number): void {
    this.winTime = 0;
    this.winDts = [];
    this.bad = 0;
    this.good = 0;
    this.settle = Math.max(this.settle, settle);
  }

  private evaluate(fps: number): void {
    const T = AUTO_TUNING;
    // A probe that lasted its whole trial without trouble succeeded.
    if (this.probe && this.clock - this.probe.at >= T.probeS) {
      const r = this.probe.kind === 'tier' ? this.retry.tier : this.retry.scale;
      r.next = T.backoffS;
      r.failures = 0;
      if (this.probe.kind === 'tier' && this.level === 0) this.wantsAntialiasOff = false;
      this.probe = null;
    }
    if (this.blockedAt !== null && fps < this.blockedAt * T.blockRelease) this.blockedAt = null;

    const s = this.seq;
    if (s && !s.proven) {
      s.proof = fps >= s.fps * (1 + T.minGain) ? s.proof + 1 : 0;
      if (s.proof >= T.verifyWindows) s.proven = true;
    }
    if (s?.proven && this.level >= 1 && this.antialias) this.wantsAntialiasOff = true;

    const down = this.nextDown(fps);
    // The bottom of the ladder without any gain: rendering is not what limits the frame rate. Undo the sequence.
    if (s && !s.proven && !down && fps < T.goodFps) {
      if (++s.bottom >= T.verifyWindows) {
        this.restoreSequence(fps);
        return;
      }
    }

    const probing = !!this.probe && this.clock - this.probe.at < T.probeS;
    const isBad = (probing && fps < this.probe!.failBelow) || (down !== null && fps < T.downFps);
    const recovering = this.scale < this.cfg.qualityFloor - EPS && fps >= T.recoverFps;
    const isGood = fps >= T.goodFps || recovering;
    this.bad = isBad ? this.bad + 1 : 0;
    this.good = isGood ? this.good + 1 : 0;
    if (this.good >= T.stableWindows && fps >= T.goodFps) {
      this.seq = null;
      this.blockedAt = null;
    }

    if (isBad) {
      if (probing && this.bad >= T.probeFailWindows) {
        this.revertProbe(fps);
        return;
      }
      if (!down) return;
      const needed = down.kind === 'tier' ? (fps < T.criticalFps ? T.badWindowsTierCritical : T.badWindowsTier) : T.badWindowsScale;
      if (this.bad >= needed) this.stepDown(down, fps);
      return;
    }
    if (isGood && !probing) {
      const up = this.nextUp(fps);
      if (up && this.good >= (up.kind === 'tier' ? T.goodWindowsTier : T.goodWindowsScale)) this.stepUp(up, fps);
    }
  }

  private nextDown(fps: number): Step | null {
    const c = this.cfg, T = AUTO_TUNING;
    if (this.blockedAt !== null) return null;
    const factor = clamp(Math.sqrt(fps / (fps < T.criticalFps ? 32 : 60)), 0.7, 0.92);
    if (this.scale > c.featureFloor + EPS) {
      return { kind: 'scale', to: Math.max(c.featureFloor, this.scale * factor), reason: 'resolution first (no recompile, nearly invisible)' };
    }
    if (this.level < 2) {
      return { kind: 'tier', to: this.level + 1, reason: this.level === 0 ? 'shadows off' : 'Low effects' };
    }
    if (this.scale > c.qualityFloor + EPS) {
      return { kind: 'scale', to: Math.max(c.qualityFloor, this.scale * factor), reason: 'resolution to the quality floor' };
    }
    if (fps < T.criticalFps && this.scale > c.minScale + EPS) {
      return { kind: 'scale', to: Math.max(c.minScale, this.scale * factor), reason: 'below 30 FPS: resolution under the quality floor' };
    }
    return null;
  }

  private nextUp(fps: number): Step | null {
    const c = this.cfg, T = AUTO_TUNING;
    const r = this.retry.scale;
    const scaleTo = (limit: number) => {
      const cap = this.clock < r.until ? Math.min(limit, r.ceiling) : limit;
      const to = Math.min(cap, this.scale * 1.1);
      return to > this.scale + 0.01 ? to : null;
    };
    if (this.scale < c.qualityFloor - EPS && fps >= T.recoverFps) {
      const to = scaleTo(c.qualityFloor);
      if (to !== null) return { kind: 'scale', to, reason: 'headroom: resolution back toward the quality floor' };
    }
    if (fps < T.goodFps) return null;
    if (this.scale < c.featureFloor - EPS) {
      const to = scaleTo(c.featureFloor);
      if (to !== null) return { kind: 'scale', to, reason: 'at 60 FPS: resolution back toward the feature floor' };
    }
    const t = this.retry.tier;
    if (this.level > c.bestLevel && this.clock >= t.until) {
      return { kind: 'tier', to: this.level - 1, reason: this.level === 2 ? 'at 60 FPS: Medium effects back' : 'at 60 FPS: shadows back' };
    }
    // Above the feature floor only once every feature Auto may use is back (the mirror of the way down).
    if (this.level <= c.bestLevel && this.scale < c.maxScale - EPS) {
      const to = scaleTo(c.maxScale);
      if (to !== null) return { kind: 'scale', to, reason: 'at 60 FPS: higher resolution' };
    }
    return null;
  }

  private stepDown(step: Step, fps: number): void {
    if (!this.seq) this.seq = { scale: this.scale, level: this.level, fps: avg(this.windows.slice(-2)), proven: false, proof: 0, bottom: 0 };
    this.probe = null;
    // The tier just left was measured too slow: no probe back to it for a while.
    if (step.kind === 'tier') this.retry.tier.until = Math.max(this.retry.tier.until, this.clock + AUTO_TUNING.backoffS);
    this.apply(step, `${fps.toFixed(0)} FPS sustained: ${step.reason}`, fps);
  }

  private stepUp(step: Step, fps: number): void {
    // Climbing back to the quality floor only has to keep 30 FPS; anything above it has to keep 50.
    const failBelow = step.kind === 'scale' && step.to <= this.cfg.qualityFloor + EPS ? AUTO_TUNING.criticalFps + 2 : AUTO_TUNING.downFps;
    this.probe = { kind: step.kind, at: this.clock, prevScale: this.scale, prevLevel: this.level, failBelow };
    this.apply(step, step.reason, fps);
  }

  private restoreSequence(fps: number): void {
    const s = this.seq!;
    this.seq = null;
    this.blockedAt = s.fps;
    const reason = `no gain from the reductions (${s.fps.toFixed(0)} → ${fps.toFixed(0)} FPS): the frame rate is limited elsewhere; settings restored`;
    if (this.level !== s.level) this.apply({ kind: 'tier', to: s.level, reason }, reason, fps);
    if (Math.abs(this.scale - s.scale) > EPS) this.apply({ kind: 'scale', to: s.scale, reason }, reason, fps);
  }

  private revertProbe(fps: number): void {
    const T = AUTO_TUNING;
    const p = this.probe!;
    this.probe = null;
    const r = p.kind === 'tier' ? this.retry.tier : this.retry.scale;
    r.failures++;
    r.until = this.clock + r.next;
    r.next = r.failures >= T.longBackoffAfter ? T.longBackoffS : Math.min(T.backoffMaxS, r.next * 2);
    const reason = `upgrade failed (${fps.toFixed(0)} FPS): reverted, retry in ${Math.round(r.until - this.clock)} s`;
    if (p.kind === 'scale') {
      // Until the retry, no resolution above the last good one (not "just under" the failed one, which rounds back).
      this.retry.scale.ceiling = p.prevScale;
      this.apply({ kind: 'scale', to: p.prevScale, reason }, reason, fps);
    } else {
      this.apply({ kind: 'tier', to: p.prevLevel, reason }, reason, fps);
    }
  }

  private apply(step: Step, reason: string, fps: number): void {
    const T = AUTO_TUNING;
    if (step.kind === 'scale') {
      const from = this.scale;
      this.scale = round2(step.to);
      this.target.setScale(this.scale);
      this.record('scale', from.toFixed(2), this.scale.toFixed(2), reason, fps);
      this.restart(T.settleScaleS);
    } else {
      const from = this.level;
      this.level = clamp(Math.round(step.to), 0, 2) as AutoLevel;
      this.target.setLevel(this.level);
      this.record('tier', AUTO_TIERS[from].id, AUTO_TIERS[this.level].id, reason, fps);
      this.restart(T.settleTierS);
    }
  }

  private record(kind: AutoChangeKind, from: string, to: string, reason: string, fps: number): void {
    this.transitions++;
    this.changes.push({ at: Math.round(this.clock * 10) / 10, kind, from, to, reason, fps: Math.round(fps * 10) / 10 });
    if (this.changes.length > 24) this.changes.shift();
  }

  describe(): AutoDiagnostics {
    const c = this.cfg, s = this.seq;
    return {
      tier: this.tier.id,
      tierLabel: this.tier.label,
      level: this.level,
      scale: this.scale,
      limits: { maxScale: c.maxScale, featureFloor: c.featureFloor, qualityFloor: c.qualityFloor, minScale: c.minScale, bestLevel: c.bestLevel },
      antialias: { context: this.antialias, wantOff: this.wantsAntialiasOff },
      fps: Math.round(this.fps * 10) / 10,
      recentWindows: [...this.windows],
      recentFrameMs: [...this.frames],
      transitions: this.transitions,
      lastChange: this.changes.at(-1) ?? null,
      changes: [...this.changes],
      state: {
        settling: this.settle > 0,
        sequence: s ? { fromScale: s.scale, fromTier: AUTO_TIERS[s.level].id, fromFps: Math.round(s.fps * 10) / 10, proven: s.proven } : null,
        probing: this.probe?.kind ?? null,
        blockedAtFps: this.blockedAt === null ? null : Math.round(this.blockedAt * 10) / 10,
        retryTierIn: Math.max(0, Math.round(this.retry.tier.until - this.clock)),
        retryScaleIn: Math.max(0, Math.round(this.retry.scale.until - this.clock)),
        probeFailures: { tier: this.retry.tier.failures, scale: this.retry.scale.failures },
      },
      clock: Math.round(this.clock * 10) / 10,
    };
  }
}

/**
 * Frames per second of one window. Isolated spikes (a GC pause, a shader compile: at most 5 % of the frames, each
 * well above the window's median) are left out; more of them is stutter, and counts.
 */
export function windowFps(dts: readonly number[]): number {
  const T = AUTO_TUNING;
  if (!dts.length) return 0;
  const sorted = [...dts].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const limit = Math.max(T.spikeMinS, median * T.spikeFactor);
  let n = 0, total = 0, spikes = 0, spikeTime = 0;
  for (const d of dts) {
    n++;
    total += d;
    if (d > limit) {
      spikes++;
      spikeTime += d;
    }
  }
  if (spikes > 0 && spikes <= Math.max(1, Math.floor(n * T.spikeShare)) && n > spikes) {
    n -= spikes;
    total -= spikeTime;
  }
  return total > 0 ? n / total : 0;
}
