import { Matrix4, Quaternion, Vector3 } from 'three';
import { SNOWMAN } from '../../../../shared/snowmen';
import { rng } from '../decorBatch';
import { BODY, PART, PART_COUNT, type PartRest } from './snowmanModel';

/**
 * The snowman's collapse and rebuild (Phase 3.9.5): procedural, no physics engine.
 *
 * Everything is a pure function of the time since the click (and the snowman's id, which seeds
 * the directions), so all players see the same fall: a short wobble; the head and the middle
 * ball tumble off and roll to a stop; the hat flips away, the carrot pops out, the scarf slides
 * down and the arms drop; the bottom ball slumps into a pile of snow. Ten seconds after the click
 * every part flies back along an arc, the pile shrinks away, and the snowman stands again.
 *
 * Times in ms from the click. `pose()` writes one matrix per part (snowman space).
 */

const UP = new Vector3(0, 1, 0);

interface Motion {
  /** Leaves its place at `launch` and lands `flight` ms later at `to`, rotated by (axis, spin). */
  launch: number;
  flight: number;
  arc: number;
  to: Vector3;
  axis: Vector3;
  spin: number;
  /** Final scale lying on the ground (snowballs flatten a little), and a bounce on landing. */
  scale: Vector3;
  squash: number;
  /** Rebuild: starts (ms after rebuilding begins) and takes `back` ms, along an arc of height `backArc`. */
  start: number;
  back: number;
  backArc: number;
}

export interface BurstEvent {
  t: number;
  /** Where (snowman space). */
  at: Vector3;
  count: number;
  speed: number;
  /** Rising sparkle puff (rebuild) rather than a burst of snow. */
  sparkle?: boolean;
}

/** Wobble before the fall: a growing rock about the base (ms, rad). */
const WOBBLE = { until: 520, amp: 0.13, hz: 3.2 };
/** The bottom ball slumps into the pile; the pile grows. */
const SLUMP = { from: 620, to: 1450, scale: new Vector3(1.3, 0.5, 1.3) };
const PILE = { from: 700, to: 1550 };

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const easeOut = (u: number) => 1 - (1 - u) ** 3;
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));

/**
 * Sound cues on the same timeline (Phase 3.11): the wobble, the snowman breaking apart, its two
 * balls landing (at their landing spots), the slump into a pile, the rebuild and its last sparkle.
 * `variant` picks a pitch (the head lands higher than the middle ball).
 */
export interface SoundCue {
  t: number;
  kind: 'wobble' | 'crack' | 'land' | 'slump' | 'rebuild' | 'rebuilt';
  /** Where (snowman space). */
  at: Vector3;
  variant?: number;
}

export class SnowmanChoreography {
  readonly events: BurstEvent[] = [];
  readonly sounds: SoundCue[] = [];
  private readonly motions: (Motion | null)[] = [];
  private readonly tiltAxis: Vector3;
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly qw = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly tmp = new Vector3();
  private readonly m = new Matrix4();
  private readonly back = new Matrix4();

  /**
   * `parts`: rest pivots from the model. `ground(x, z)`: ground height at a snowman-space point
   * (relative to the snowman's base), so parts land on the real terrain.
   */
  constructor(private readonly parts: PartRest[], seed: number, ground: (x: number, z: number) => number) {
    const rand = rng(seed * 7919 + 17);
    const a0 = rand() * Math.PI * 2;
    this.tiltAxis = new Vector3(Math.cos(a0 + Math.PI / 2), 0, Math.sin(a0 + Math.PI / 2));
    const dir = (a: number) => new Vector3(Math.cos(a), 0, Math.sin(a));
    const land = (from: Vector3, a: number, dist: number, rest: number) => {
      const to = from.clone().setY(0).addScaledVector(dir(a), dist);
      to.y = ground(to.x, to.z) + rest;
      return to;
    };
    const rollAxis = (a: number) => new Vector3().crossVectors(UP, dir(a)).normalize();
    const R = (i: number) => parts[i];
    const has = (i: number) => R(i).rest >= 0;

    for (let i = 0; i < PART_COUNT; i++) this.motions.push(null);
    const set = (i: number, m: Motion) => { if (has(i)) this.motions[i] = m; };

    // Head: flies off the top and rolls to a stop.
    const aHead = a0, dHead = 1.35 + rand() * 0.45;
    set(PART.head, {
      launch: 480, flight: 640, arc: 0.55, to: land(R(PART.head).pivot, aHead, dHead, R(PART.head).rest), axis: rollAxis(aHead),
      spin: dHead / BODY.head.r * 0.9, scale: new Vector3(1.02, 0.92, 1.02), squash: 0.22,
      start: 520, back: 700, backArc: 0.9,
    });
    // Middle ball: slides off the other way.
    const aMid = a0 + Math.PI + (rand() - 0.5) * 0.9, dMid = 0.95 + rand() * 0.3;
    set(PART.middle, {
      launch: 560, flight: 560, arc: 0.22, to: land(R(PART.middle).pivot, aMid, dMid, R(PART.middle).rest), axis: rollAxis(aMid),
      spin: dMid / BODY.middle.r * 0.8, scale: new Vector3(1.1, 0.84, 1.1), squash: 0.25,
      start: 260, back: 700, backArc: 0.55,
    });
    // Hat: pops up, flips 1¼ turns and lands on its side.
    const aHat = a0 + (rand() < 0.5 ? -1 : 1) * (Math.PI / 2 + (rand() - 0.5) * 0.6), dHat = 1.7 + rand() * 0.5;
    set(PART.hat, {
      launch: 440, flight: 900, arc: 1.05, to: land(R(PART.hat).pivot, aHat, dHat, R(PART.hat).rest), axis: rollAxis(aHat),
      spin: Math.PI * 2.5, scale: new Vector3(1, 1, 1), squash: 0.12,
      start: 1180, back: 600, backArc: 1.1,
    });
    // Carrot: pops out forward, spinning, and lies flat on its side.
    const aNose = (rand() - 0.5) * 1.0, dNose = 0.95 + rand() * 0.35;
    set(PART.nose, {
      launch: 500, flight: 560, arc: 0.45, to: land(R(PART.nose).pivot, aNose, dNose, R(PART.nose).rest), axis: UP.clone(),
      spin: Math.PI * (2.5 + rand() * 0.4), scale: new Vector3(1, 1, 1), squash: 0,
      start: 1080, back: 520, backArc: 0.7,
    });
    // Scarf: slides down the body and slumps on the pile.
    const aScarf = a0 + Math.PI * 0.5 + (rand() - 0.5) * 0.6;
    set(PART.scarf, {
      launch: 600, flight: 760, arc: 0.12, to: land(R(PART.scarf).pivot, aScarf, 1.0, 0.07), axis: rollAxis(aScarf),
      spin: 0.22, scale: new Vector3(1.2, 0.45, 0.8), squash: 0,
      start: 900, back: 520, backArc: 0.45,
    });
    // Arms: drop to either side and lie on the ground.
    for (const [part, side] of [[PART.armL, 1], [PART.armR, -1]] as const) {
      const a = Math.atan2(side, 0.15) + (rand() - 0.5) * 0.5;
      set(part, {
        launch: 520 + rand() * 120, flight: 520, arc: 0.18, to: land(R(part).pivot, a, 0.35 + rand() * 0.25, R(part).rest), axis: new Vector3(1, 0, 0),
        spin: side * (0.55 + rand() * 0.2), scale: new Vector3(1, 1, 1), squash: 0,
        start: 960, back: 520, backArc: 0.5,
      });
    }
    // Broom: tips over outwards.
    set(PART.broom, {
      launch: 640, flight: 700, arc: 0.05, to: land(R(PART.broom).pivot, -Math.PI / 2, 0.92, R(PART.broom).rest), axis: new Vector3(1, 0, 0),
      spin: Math.PI / 2, scale: new Vector3(1, 1, 1), squash: 0,
      start: 980, back: 560, backArc: 0.3,
    });

    // Snow bursts: the neck when it breaks, every ball landing, the slump, and a sparkle when rebuilt.
    this.events.push({ t: 470, at: new Vector3(0, BODY.neckY, 0), count: 26, speed: 1.7 });
    for (const i of [PART.head, PART.middle]) {
      const mo = this.motions[i];
      if (mo) this.events.push({ t: mo.launch + mo.flight, at: mo.to.clone(), count: 16, speed: 1.2 });
    }
    this.events.push({ t: 900, at: new Vector3(0, BODY.bottom.y, 0), count: 22, speed: 1.3 });
    this.events.push({ t: SNOWMAN.rebuildAtMs + 120, at: new Vector3(0, 0.3, 0), count: 14, speed: 0.9 });
    this.events.push({ t: SNOWMAN.rebuildAtMs + SNOWMAN.rebuildMs - 120, at: new Vector3(0, BODY.head.y, 0), count: 20, speed: 1.1, sparkle: true });
    this.events.sort((a, b) => a.t - b.t);

    const mid = new Vector3(0, BODY.middle.y, 0);
    this.sounds.push({ t: 20, kind: 'wobble', at: mid, variant: seed % 2 });
    this.sounds.push({ t: 470, kind: 'crack', at: new Vector3(0, BODY.neckY, 0) });
    [PART.head, PART.middle].forEach((i, k) => {
      const mo = this.motions[i];
      // The two balls land together: the middle one a beat later, so both are heard.
      if (mo) this.sounds.push({ t: mo.launch + mo.flight + k * 70, kind: 'land', at: mo.to.clone(), variant: k });
    });
    this.sounds.push({ t: 900, kind: 'slump', at: new Vector3(0, BODY.bottom.y, 0) });
    this.sounds.push({ t: SNOWMAN.rebuildAtMs + 120, kind: 'rebuild', at: mid });
    this.sounds.push({ t: SNOWMAN.rebuildAtMs + SNOWMAN.rebuildMs - 120, kind: 'rebuilt', at: new Vector3(0, BODY.head.y, 0) });
    this.sounds.sort((a, b) => a.t - b.t);
  }

  /** Is the snowman moving at time t (ms after the click)? (Lying still in its pile is not moving.) */
  static moving(t: number): boolean {
    return (t >= 0 && t < SNOWMAN.collapseMs) || (t >= SNOWMAN.rebuildAtMs && t < SNOWMAN.rebuildAtMs + SNOWMAN.rebuildMs);
  }

  /** Writes the part matrices for time t (ms after the click) into `out` (column-major, 16 per part). */
  pose(t: number, out: Float32Array): void {
    const rebuild = t - SNOWMAN.rebuildAtMs;
    // Wobble: rotation about the base, used by every part until it leaves.
    const wob = (time: number) => {
      const env = clamp01(time / WOBBLE.until);
      const ang = WOBBLE.amp * env * Math.sin((time / 1000) * Math.PI * 2 * WOBBLE.hz) * (time < WOBBLE.until ? 1 : 0.6);
      return this.qw.setFromAxisAngle(this.tiltAxis, ang);
    };
    for (let i = 0; i < PART_COUNT; i++) {
      const rest = this.parts[i];
      const mo = this.motions[i];
      const pivot = rest.pivot;
      this.s.set(1, 1, 1);
      if (i === PART.pile) {
        // Grows as the snowman falls, shrinks away while it rebuilds.
        let k = easeOut(clamp01((t - PILE.from) / (PILE.to - PILE.from)));
        if (rebuild > 0) k *= 1 - ease(clamp01(rebuild / 800));
        this.compose(i, this.p.copy(pivot), this.q.identity(), this.s.setScalar(Math.max(1e-4, k)), out);
        continue;
      }
      if (i === PART.bottom) {
        // Rocks with the wobble, then slumps; un-slumps (with a little overshoot) when rebuilt.
        let k = ease(clamp01((t - SLUMP.from) / (SLUMP.to - SLUMP.from)));
        if (rebuild > 0) {
          const u = clamp01((rebuild - 60) / 640);
          k *= 1 - ease(u);
          this.s.setScalar(1 + 0.08 * Math.sin(Math.PI * u) * (u > 0 && u < 1 ? 1 : 0));
        }
        this.s.multiply(this.tmp.set(1, 1, 1).lerp(SLUMP.scale, k));
        this.p.copy(pivot);
        this.p.y = pivot.y - (pivot.y - BODY.bottom.r * BODY.bottom.sy * SLUMP.scale.y * 0.82) * k;
        this.q.copy(wob(Math.min(t, SLUMP.from)));
        this.compose(i, this.p, this.q, this.s, out);
        continue;
      }
      if (!mo || rest.rest < 0) {
        this.compose(i, this.p.copy(pivot), this.q.identity(), this.s, out);
        continue;
      }
      // Pose at launch (after the wobble), and lying on the ground.
      const wq = this.q2.copy(wob(Math.min(Math.max(t, 0), mo.launch)));
      const start = this.tmp.copy(pivot).applyQuaternion(wq);
      if (rebuild > mo.start) {
        // Flying back to its place.
        const u = clamp01((rebuild - mo.start) / mo.back), e = ease(u);
        this.p.copy(mo.to).lerp(pivot, e).addScaledVector(UP, mo.backArc * 4 * e * (1 - e));
        // From its lying orientation back to upright.
        this.q.setFromAxisAngle(mo.axis, mo.spin).multiply(this.endWobble(mo)).slerp(this.q2.identity(), e);
        // A little "pop" as it snaps into place.
        this.s.copy(mo.scale).lerp(this.tmp.set(1, 1, 1), e).multiplyScalar(1 + 0.1 * Math.sin(Math.PI * clamp01((u - 0.75) / 0.25)));
      } else if (t < mo.launch) {
        // Still in place, rocking.
        this.p.copy(start);
        this.q.copy(wq);
      } else {
        // In flight, then lying with a little squash on landing.
        const u = clamp01((t - mo.launch) / mo.flight);
        this.p.copy(start).lerp(mo.to, u).addScaledVector(UP, mo.arc * 4 * u * (1 - u));
        this.q.setFromAxisAngle(mo.axis, mo.spin * easeOut(u)).multiply(wq);
        const landed = t - mo.launch - mo.flight;
        const k = clamp01(landed / 260);
        this.s.set(1, 1, 1).lerp(mo.scale, k);
        if (landed > 0 && landed < 260 && mo.squash > 0) {
          const b = Math.sin(Math.PI * k) * mo.squash * (1 - k);
          this.s.y *= 1 - b;
          this.s.x *= 1 + b * 0.5;
          this.s.z *= 1 + b * 0.5;
        }
      }
      this.compose(i, this.p, this.q, this.s, out);
    }
  }

  private readonly ew = new Quaternion();
  /** The wobble rotation a part carried when it left (part of its final orientation). */
  private endWobble(mo: Motion): Quaternion {
    const env = clamp01(mo.launch / WOBBLE.until);
    const ang = WOBBLE.amp * env * Math.sin((mo.launch / 1000) * Math.PI * 2 * WOBBLE.hz) * (mo.launch < WOBBLE.until ? 1 : 0.6);
    return this.ew.setFromAxisAngle(this.tiltAxis, ang);
  }

  /** out[i] = T(p) · R(q) · S(s) · T(−pivot). */
  private compose(i: number, p: Vector3, q: Quaternion, s: Vector3, out: Float32Array): void {
    const pv = this.parts[i].pivot;
    this.m.compose(p, q, s).multiply(this.back.makeTranslation(-pv.x, -pv.y, -pv.z));
    this.m.toArray(out, i * 16);
  }
}
