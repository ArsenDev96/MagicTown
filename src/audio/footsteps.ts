/**
 * Footstep timing (Phase 3.16.6). Pure: no browser, no audio, no imports, so a script can run it
 * (it is also used by tools/tests/audio.mjs without a browser).
 *
 * Why not the animation's step counter (as in Phase 3.11)? The legs are drawn with a short cartoon
 * stride (one planted foot every 0.55 m, about 7.6 a second at walking speed), which is a rattle,
 * not a rhythm: the sounds blur together and each one is too short to hear. Footsteps are therefore
 * timed from the distance actually travelled on the ground, with their own, longer stride:
 *
 *   walking   one step every 1.25 m  ≈ 3.4 steps/s at 4.2 m/s
 *   sprinting one step every 1.55 m  ≈ 4.2 steps/s at 6.5 m/s
 *
 * Because it is distance, the rhythm is the same at every frame rate (the tests feed the same walk at
 * 15, 30, 60 and 144 fps), stops when the player stops, never runs while airborne, and does not
 * advance while a wall holds the player (position does not change, whatever the controls say).
 * A long pause between two frames (a lag spike, a hidden tab) or a jump in position (a teleport, a
 * respawn) restarts the count instead of replaying what was missed: at most one step per frame.
 */

export interface StepEvent {
  /** Sprinting (faster, slightly louder and higher steps). */
  sprint: boolean;
  /** 0 or 1: alternates, so the two feet can differ a little. */
  foot: 0 | 1;
  /** Measured ground speed (m/s). */
  speed: number;
  /** 0.55..1: how hard the step lands (a light stick push is quieter than a full run). */
  weight: number;
}

export const STEP_TUNING = {
  walkStride: 1.25,
  sprintStride: 1.55,
  /** Smoothed speed (m/s) above which it is a sprint (walking is 4.2, sprinting 6.5), with hysteresis. */
  sprintOn: 5.4,
  sprintOff: 4.9,
  /** Below this smoothed speed (m/s) the character is not walking. */
  minSpeed: 0.9,
  /** The first step after starting to move comes after this fraction of a stride. */
  firstStride: 0.55,
  /** A frame longer than this (s) is a lag spike or a hidden tab: restart. */
  maxFrame: 0.25,
  /** Moving further than this in one frame (m) is a teleport or a respawn: restart. */
  maxJump: 1.8,
  /** Speed smoothing (1/s). */
  smoothing: 14,
  /** The speed the full weight belongs to (walking speed, m/s). */
  fullSpeed: 4.2,
} as const;

export class StepTracker {
  private x = 0;
  private z = 0;
  private primed = false;
  private speed = 0;
  private dist = 0;
  private moving = false;
  private sprinting = false;
  private foot: 0 | 1 = 0;

  /** Forgets the position and the distance (a new character, a respawn, a reconnect). */
  reset(): void {
    this.primed = false;
    this.speed = 0;
    this.dist = 0;
    this.moving = false;
    this.sprinting = false;
  }

  /** Current smoothed ground speed (m/s), for tests and the soundboard. */
  get measuredSpeed(): number {
    return this.speed;
  }

  /**
   * One frame: the character is at (x, z), `grounded` (standing on something, not knocked out or
   * hidden), `dt` seconds after the last call. Returns the step to play now, or null.
   */
  update(x: number, z: number, grounded: boolean, dt: number): StepEvent | null {
    const T = STEP_TUNING;
    const px = this.x, pz = this.z, was = this.primed;
    this.x = x;
    this.z = z;
    this.primed = true;
    if (!(dt > 0)) return null;
    if (!grounded || !was || dt > T.maxFrame) {
      // In the air, first frame, or after a long gap: nothing to count, and the next landing or
      // start begins a fresh stride.
      this.speed = 0;
      this.dist = 0;
      this.moving = false;
      this.sprinting = false;
      return null;
    }
    const delta = Math.hypot(x - px, z - pz);
    if (delta > T.maxJump) {
      this.speed = 0;
      this.dist = 0;
      this.moving = false;
      this.sprinting = false;
      return null;
    }
    this.speed += (delta / dt - this.speed) * (1 - Math.exp(-T.smoothing * dt));
    if (this.speed < T.minSpeed) {
      this.moving = false;
      this.sprinting = false;
      this.dist = 0;
      return null;
    }
    if (!this.moving) {
      this.moving = true;
      this.dist = T.walkStride * T.firstStride; // the first step comes soon after setting off
    }
    if (this.sprinting ? this.speed < T.sprintOff : this.speed > T.sprintOn) this.sprinting = !this.sprinting;
    this.dist += delta;
    const stride = this.sprinting ? T.sprintStride : T.walkStride;
    if (this.dist < stride) return null;
    this.dist = Math.min(this.dist - stride, stride * 0.5); // never a burst: at most one step a frame
    this.foot = this.foot === 0 ? 1 : 0;
    return { sprint: this.sprinting, foot: this.foot, speed: this.speed, weight: Math.min(1, 0.55 + 0.45 * (this.speed / T.fullSpeed)) };
  }
}
