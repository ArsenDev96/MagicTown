// Phase 3.18.1 controller (commit 02b0c0e), kept verbatim apart from this header for the before/after
// comparison in tools/tests/adaptive-quality.mjs (the constructor's parameter properties are written out so that
// Node can strip the types). Not used by the game.
type QualityLevel = 'low' | 'medium' | 'high';

/** Feature tiers Auto may use. Auto never goes above Medium features. */
export type AutoFeatures = Extract<QualityLevel, 'low' | 'medium'>;

export interface AdaptiveConfig {
  /** Highest render scale Auto may use (pixel ratio). */
  maxScale: number;
  /** Auto will not go below this scale just to chase 60 FPS (only to stay above 30). */
  qualityFloor: number;
  /** Absolute minimum render scale. */
  minScale: number;
  startScale: number;
  startFeatures: AutoFeatures;
}

export interface AdaptiveTarget {
  setScale(scale: number): void;
  setFeatures(features: AutoFeatures): void;
}

/** Frames per evaluation window are averaged over this many seconds. */
const WINDOW_S = 1.0;
/** Ignore frames longer than this (tab switches, GC, shader compiles). */
const HITCH_S = 0.25;
/** No decisions for this long after any change (buffer reallocation, recompiles). */
const SETTLE_S = 1.5;

const GOOD_FPS = 56; // treat as "at the 60 FPS target" (vsync jitter)
const DOWN_FPS = 50; // below this above the quality floor -> reduce resolution
const CRITICAL_FPS = 28; // below this -> reduce below the floor / drop features
const RECOVER_FPS = 42; // below the floor, enough headroom to climb back toward it

/**
 * Rolling frame-time controller for the Auto graphics mode.
 *
 * - Aims for 60 FPS by lowering render resolution down to `qualityFloor`.
 * - If 60 is out of reach there, accepts anything >= 30 FPS (fallback target).
 * - Below ~30 FPS it goes under the floor to `minScale`, then drops to Low
 *   features (no shadows, no MSAA). Features never go back up in a session.
 * - Steps are proportional (pixel cost ~ scale^2) and clamped; downgrades need
 *   2 consecutive bad windows, upgrades 4 good ones; a failed upgrade sets a
 *   ceiling that is only retried after a long back-off (hysteresis).
 */
export class AdaptiveQuality {
  scale: number;
  features: AutoFeatures;
  /** Latest windowed FPS, for display. */
  fps = 0;

  private winTime = 0;
  private winFrames = 0;
  private settle = SETTLE_S;
  private bad = 0;
  private critical = 0;
  private good = 0;
  private ceiling = Infinity;
  private ceilingRetryIn = 0;
  private lastUpgradeAt = -Infinity;
  private clock = 0;

  private readonly cfg: AdaptiveConfig;
  private readonly target: AdaptiveTarget;

  constructor(cfg: AdaptiveConfig, target: AdaptiveTarget) {
    this.cfg = cfg;
    this.target = target;
    this.scale = cfg.startScale;
    this.features = cfg.startFeatures;
  }

  /** Call once per frame with the real (unclamped) frame delta in seconds. */
  sample(dt: number): void {
    this.clock += dt;
    if (this.ceilingRetryIn > 0) this.ceilingRetryIn -= dt;
    if (dt > HITCH_S) return;
    if (this.settle > 0) {
      this.settle -= dt;
      return;
    }
    this.winTime += dt;
    this.winFrames++;
    if (this.winTime < WINDOW_S) return;
    this.fps = this.winFrames / this.winTime;
    this.winTime = 0;
    this.winFrames = 0;
    this.evaluate(this.fps);
  }

  private evaluate(fps: number): void {
    const c = this.cfg;
    this.critical = fps < CRITICAL_FPS ? this.critical + 1 : 0;
    const wantsDown = fps < CRITICAL_FPS || (fps < DOWN_FPS && this.scale > c.qualityFloor + 1e-3);
    this.bad = wantsDown ? this.bad + 1 : 0;
    const wantsUp = fps >= GOOD_FPS || (this.scale < c.qualityFloor - 1e-3 && fps >= RECOVER_FPS);
    this.good = wantsUp ? this.good + 1 : 0;

    if (this.bad >= 2) {
      this.bad = 0;
      // A downgrade shortly after an upgrade means that upgrade failed: remember a ceiling.
      if (this.clock - this.lastUpgradeAt < 4) {
        this.ceiling = this.scale - 1e-3;
        this.ceilingRetryIn = 30;
      }
      const floor = fps < CRITICAL_FPS ? c.minScale : c.qualityFloor;
      if (this.scale > floor + 1e-3) {
        const target = fps < CRITICAL_FPS ? 32 : 60;
        const factor = Math.min(0.92, Math.max(0.7, Math.sqrt(fps / target)));
        this.applyScale(Math.max(floor, this.scale * factor));
        return;
      }
      if (this.critical >= 3 && this.features === 'medium') {
        this.features = 'low';
        this.target.setFeatures('low');
        this.settle = SETTLE_S * 2;
        this.critical = 0;
      }
      return;
    }

    if (this.good >= 4) {
      this.good = 0;
      let cap = c.maxScale;
      if (this.ceilingRetryIn > 0) cap = Math.min(cap, this.ceiling);
      // Below the floor, recover only up to the floor; above it only when truly at 60 FPS.
      if (fps < GOOD_FPS) cap = Math.min(cap, c.qualityFloor);
      const next = Math.min(cap, this.scale * 1.1);
      if (next > this.scale + 0.01) {
        this.lastUpgradeAt = this.clock;
        this.applyScale(next);
      }
    }
  }

  private applyScale(scale: number): void {
    this.scale = Math.round(scale * 100) / 100;
    this.target.setScale(this.scale);
    this.settle = SETTLE_S;
    this.winTime = 0;
    this.winFrames = 0;
  }
}
