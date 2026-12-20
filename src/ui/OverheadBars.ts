import type { PerspectiveCamera } from 'three';
import { Vector3 } from 'three';

/**
 * Enemy health bars (Phase 3.21.7): a small bar over an opponent's head, shown only for a moment, never as a permanent panel: after the
 * opponent was hurt, and while the crosshair is on them. One class for the opposing players and for Survival's zombies (a key says which:
 * `p3` is player 3, `b1000004` is zombie bot 4). It only draws what the server said: health arrives with player:health and zombie:hit, and
 * is kept for every opponent (so a bar shows the true value the first time the crosshair finds one).
 *
 * The bars are plain DOM in the labels' layer, positioned from the world each frame like the name labels, hidden behind buildings, and
 * touched only when a value changes. Only bars that are showing cost anything.
 */

/** Where to draw a bar: the point above the opponent's head (m) and how many screen pixels higher it sits (above a name label). */
export interface BarSpot {
  x: number;
  y: number;
  z: number;
  /** Pixels above the projected point. */
  lift: number;
  /** Width of the bar in pixels (a bigger body, a wider bar). */
  width?: number;
}

interface Bar {
  el: HTMLElement;
  fill: HTMLElement;
  /** Latest health known, and its maximum. */
  hp: number;
  max: number;
  /** The percentage drawn, and whether the bar is shown. */
  pct: number;
  shown: boolean;
  /** Showing until (s): after a hit, and while targeted. */
  until: number;
  /** The crosshair's stay (s): the targeted opponent's bar comes first when too many are up. */
  targetUntil: number;
  /** Fades in and out when hidden by or visible from behind an obstacle (0–1), and when its last test ran (s). */
  alpha: number;
  lastAlpha: number;
  occluded: boolean;
  testAt: number;
  lx: number;
  ly: number;
  width: number;
}

/** Bars farther than this (m) from the camera are not drawn. */
const MAX_DISTANCE = 45;
/** Seconds between the obstacle tests of one bar. */
const TEST_EVERY = 0.2;
/** Seconds a bar takes to fade in or out behind an obstacle. */
const FADE_TIME = 0.15;

export class OverheadBars {
  private readonly bars = new Map<string, Bar>();
  /** Bars that are showing (the only ones that cost anything each frame). */
  private readonly active = new Set<string>();
  private readonly v = new Vector3();

  /**
   * `limit`: the most bars drawn at once (Phase 3.21.7A): in a crowd the targeted opponent's bar comes first, then the most recently
   * hurt; the rest wait (they come back when a place frees up, as long as their time lasts). 0 or less: no limit.
   */
  constructor(private readonly layer: HTMLElement, private readonly limit: () => number = () => 0) {}

  private bar(key: string): Bar {
    let b = this.bars.get(key);
    if (b) return b;
    const el = document.createElement('div');
    el.className = 'ob';
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('i');
    el.append(fill);
    this.layer.append(el);
    b = { el, fill, hp: 1, max: 1, pct: 100, shown: false, until: 0, targetUntil: 0, alpha: 0, lastAlpha: -1, occluded: false, testAt: 0, lx: NaN, ly: NaN, width: 0 };
    this.bars.set(key, b);
    return b;
  }

  /** Records an opponent's health (what the server last said) without showing anything. */
  note(key: string, hp: number, max: number): void {
    const b = this.bar(key);
    b.hp = Math.max(0, hp);
    b.max = Math.max(1, max);
    this.paint(b);
  }

  /** Health known for `key` (null: never heard of). */
  known(key: string): { hp: number; max: number } | null {
    const b = this.bars.get(key);
    return b ? { hp: b.hp, max: b.max } : null;
  }

  /** The opponent was hurt: its bar shows for `seconds`, from `now`. */
  flash(key: string, now: number, seconds: number): void {
    this.show(this.bar(key), key, now + seconds);
  }

  /** The crosshair is on the opponent: its bar shows for `seconds` from `now` (never shortening a longer stay). */
  target(key: string, now: number, seconds: number): void {
    const b = this.bar(key);
    if (now + seconds > b.targetUntil) b.targetUntil = now + seconds;
    this.show(b, key, now + seconds);
  }

  private show(b: Bar, key: string, until: number): void {
    if (until > b.until) b.until = until;
    this.active.add(key);
  }

  /** The opponent is down, defeated or gone: its bar goes now. */
  forget(key: string): void {
    const b = this.bars.get(key);
    if (!b) return;
    b.el.remove();
    this.bars.delete(key);
    this.active.delete(key);
  }

  /** Every bar goes (a new world, leaving the game). */
  clear(): void {
    for (const b of this.bars.values()) b.el.remove();
    this.bars.clear();
    this.active.clear();
  }

  /** How many bars are showing now (tests). */
  get showing(): number {
    let n = 0;
    for (const b of this.bars.values()) if (b.shown) n++;
    return n;
  }

  /** What is on each bar now (tests): key, health, whether shown. */
  describe(): { key: string; hp: number; max: number; shown: boolean; pct: number; opacity: number }[] {
    return [...this.bars].map(([key, b]) => ({ key, hp: b.hp, max: b.max, shown: b.shown, pct: b.pct, opacity: b.alpha }));
  }

  private paint(b: Bar): void {
    const pct = Math.round(Math.max(0, Math.min(100, (100 * b.hp) / b.max)));
    if (pct === b.pct && b.fill.style.width) return;
    b.pct = pct;
    b.fill.style.width = `${pct}%`;
    b.el.classList.toggle('low', pct <= 30);
  }

  /**
   * Places the showing bars. Call after rendering, so the camera's matrices are current. \`locate\` gives where a key's bar goes (null: it is
   * gone); \`blocked\` says whether something solid stands between the camera and the point (a building, a roof, a tree).
   */
  update(
    camera: PerspectiveCamera,
    now: number,
    dt: number,
    locate: (key: string) => BarSpot | null,
    blocked: (cx: number, cy: number, cz: number, x: number, y: number, z: number) => boolean,
  ): void {
    if (this.active.size === 0) return;
    const w = window.innerWidth, h = window.innerHeight;
    const cam = camera.position;
    const fade = dt / FADE_TIME;
    const crowd = this.crowd(now);
    for (const key of this.active) {
      const b = this.bars.get(key);
      if (!b) { this.active.delete(key); continue; }
      const spot = now < b.until ? locate(key) : null;
      if (!spot) { // time is up, or the opponent is gone
        this.hide(b);
        this.active.delete(key);
        continue;
      }
      this.paint(b);
      const dist = Math.hypot(spot.x - cam.x, spot.y - cam.y, spot.z - cam.z);
      let onScreen = dist < MAX_DISTANCE && dist > 0.01;
      let sx = 0, sy = 0;
      if (onScreen) {
        const v = this.v.set(spot.x, spot.y, spot.z).applyMatrix4(camera.matrixWorldInverse);
        if (-v.z < camera.near) onScreen = false; // behind the camera
        else {
          v.applyMatrix4(camera.projectionMatrix);
          sx = (v.x * 0.5 + 0.5) * w;
          sy = (-v.y * 0.5 + 0.5) * h - spot.lift;
          if (sx < -60 || sx > w + 60 || sy < -30 || sy > h + 30) onScreen = false;
        }
      }
      if (onScreen) {
        if (now >= b.testAt) {
          b.testAt = now + TEST_EVERY * (0.8 + 0.4 * Math.random());
          b.occluded = blocked(cam.x, cam.y, cam.z, spot.x, spot.y, spot.z);
        }
        b.alpha = b.occluded || (crowd !== null && !crowd.has(key)) ? Math.max(0, b.alpha - fade) : Math.min(1, b.alpha + fade);
      } else b.alpha = 0;
      // The bar leaves with its time: it fades over its last quarter second.
      const fadeOut = Math.min(1, (b.until - now) / 0.25);
      const opacity = Math.round(b.alpha * fadeOut * 16) / 16;
      const show = opacity > 0;
      if (show !== b.shown) {
        b.shown = show;
        b.el.hidden = !show;
      }
      if (!show) continue;
      if (opacity !== b.lastAlpha) {
        b.lastAlpha = opacity;
        b.el.style.opacity = String(opacity);
      }
      const width = spot.width ?? 44;
      if (width !== b.width) {
        b.width = width;
        b.el.style.width = `${width}px`;
        b.el.style.marginLeft = `${-width / 2}px`;
      }
      if (!(Math.abs(sx - b.lx) <= 0.3 && Math.abs(sy - b.ly) <= 0.3)) { // NaN-safe: the first frame always writes
        b.lx = sx;
        b.ly = sy;
        b.el.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0)`;
      }
    }
  }

  /** The bars that may show now when more are up than the limit allows (null: all of them may). */
  private crowd(now: number): Set<string> | null {
    const cap = this.limit();
    if (cap <= 0 || this.active.size <= cap) return null;
    const rank = (b: Bar) => (b.targetUntil > now ? 1e6 : 0) + b.until;
    const keys = [...this.active].filter((k) => this.bars.has(k)).sort((a, c) => rank(this.bars.get(c)!) - rank(this.bars.get(a)!));
    return new Set(keys.slice(0, cap));
  }

  private hide(b: Bar): void {
    if (b.shown) {
      b.shown = false;
      b.el.hidden = true;
    }
    b.alpha = 0;
    b.lastAlpha = -1;
    b.lx = b.ly = NaN;
  }
}
