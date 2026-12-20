import { knockProgress } from '../../shared/combat';
import { SWING_COOLDOWN_MS } from '../../shared/protocol';
import { ROOF_MAX_SLOPE, roofStepOffset, STEP_UP, type CollisionWorld } from '../world/CollisionWorld';
import type { Heightfield } from '../world/Heightfield';
import { NO_SWING, type PlayerState } from './PlayerState';

/** Movement intent in camera space: x = right, y = forward, each in [-1, 1]; `sprint` = Shift held. */
export interface MoveIntent {
  x: number;
  y: number;
  sprint?: boolean;
}

/** All movement parameters in one place (Phase 3.2: sprint + jump added). */
export interface ControllerTuning {
  /** Walking speed (m/s). */
  walkSpeed: number;
  /** Sprinting speed while Shift is held (m/s). */
  sprintSpeed: number;
  /** How fast (1/s) the speed target moves between walking and sprinting (Shift pressed/released). */
  sprintRamp: number;
  /** Exponential approach rates (1/s) toward the target velocity / to a stop. */
  acceleration: number;
  deceleration: number;
  /** Rate used while airborne: steering still works, a little less snappy. */
  airAcceleration: number;
  /** Rate used while airborne with no movement key held: lets players stick a landing on a bench. */
  airBrake: number;
  turnRate: number;
  /**
   * Turn rate (1/s) while a combat-aim window is open (Phase 3.21.6): a little snappier than
   * `turnRate` so a swing lands where the player aims, but still eased (no snap).
   */
  aimTurnRate: number;
  radius: number;
  /** Peak jump height (m) and total airtime on flat ground (s); gravity and launch speed follow. */
  jumpHeight: number;
  jumpTime: number;
  /** Short crouch (s) before leaving the ground: the visible squash before takeoff. */
  jumpCrouch: number;
  /** A jump pressed this close to landing (s of fall left) is performed on landing. */
  jumpBuffer: number;
  /** Character height (m) for ceiling checks while jumping. */
  headHeight: number;
  /** Ground dropping away faster than this below the feet (m) starts a fall instead of gliding down. */
  fallStart: number;
  /** Minimum time between axe swing starts (s). */
  swingCooldown: number;
  /** A swing pressed this close (s) before the cooldown ends is played as soon as it ends. */
  swingBuffer: number;
}

export const DEFAULT_TUNING: ControllerTuning = {
  walkSpeed: 4.2,
  sprintSpeed: 6.5,
  sprintRamp: 5,
  acceleration: 9,
  deceleration: 12,
  airAcceleration: 5,
  airBrake: 10,
  turnRate: 12,
  aimTurnRate: 18,
  radius: 0.36,
  // Phase 3.3: 1.4 m (was 1.2) with the same gravity (15 m/s²), so the airtime grows to 0.86 s.
  // Measured: 1.2 m reaches benches, truck beds and small containers, but a van's hood only with
  // precise timing (4 of 9 takeoff distances); 1.4 m makes the hood → roof route easy (9 of 9).
  // Generators (1.5 m) and crate containers (1.7 m) would need 1.6 m.
  jumpHeight: 1.4,
  jumpTime: 0.86,
  jumpCrouch: 0.05,
  jumpBuffer: 0.12,
  headHeight: 1.2,
  fallStart: 0.25,
  swingCooldown: SWING_COOLDOWN_MS / 1000,
  swingBuffer: 0.15,
};

/** Gravity (m/s², positive down) and launch speed (m/s) for a jump of height h lasting t seconds. */
export function jumpPhysics(t: ControllerTuning): { gravity: number; launch: number } {
  const half = t.jumpTime / 2;
  const gravity = (2 * t.jumpHeight) / (half * half);
  return { gravity, launch: gravity * half };
}

const TWO_PI = Math.PI * 2;
const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));
const wrapAngle = (a: number) => a - TWO_PI * Math.floor((a + Math.PI) / TWO_PI);

/**
 * Local-player simulation. Pure function of (state, intent, camera yaw, dt)
 * plus the static world, so it can later be run on a server or used for
 * client-side prediction without changes.
 *
 * Jumping (Phase 3.2) is vertical only: horizontal collision always uses the ground under
 * the player, exactly as when walking, so a jump never carries anyone over or into solids.
 * The ceiling grid stops a jump under porch roofs, overhangs and tree canopies.
 */
export class PlayerController {
  private readonly normal = { x: 0, z: 0 };
  private readonly probe = { x: 0, z: 0 };
  private swingQueued = false;
  /** Set when a swing starts between frames: its clock starts at the next step, not a frame early. */
  private swingFresh = false;
  private jumpQueued = false;
  /**
   * Seconds left in the combat-aim window (Phase 3.21.6). While > 0 the character faces the camera's
   * aim direction instead of its movement, so directional attacks go where the player aims and they
   * can strafe or retreat while still facing the target. A directional attack opens it via faceAim.
   */
  private aimHold = 0;
  /**
   * The facing to hold during a combat-aim window, solved by the caller from the crosshair (combat/aim.ts: with the centred camera
   * this is the camera's own heading, but it stays the caller's to decide, e.g. for a weapon that aims differently). Null falls back
   * to the camera's aim direction.
   */
  aimYaw: number | null = null;
  /** 0 = walking speed, 1 = sprinting speed; eased toward Shift's state (smooth speed-up and slow-down). */
  private sprintBlend = 0;
  /** Called whenever a swing starts (immediately or from the buffer), e.g. to tell other players. */
  onSwing: (() => void) | null = null;
  /** False while knocked out (Phase 3.1): the player stands still and can't swing or jump. */
  enabled = true;
  /**
   * Power-ups (Phase 3.5). `speedMultiplier`: target factor for walking and sprinting speed (1 =
   * normal); the actual factor eases toward it at `speedRamp` (1/s), so boosts start and end
   * smoothly. `jumpHeight`: peak height of the next jumps (m; 0 = tuning.jumpHeight). Gravity never
   * changes, so a jump already in the air finishes its arc normally if the power-up ends.
   */
  speedMultiplier = 1;
  speedRamp = 5;
  jumpHeight = 0;
  /** The last support found was a roof (Phase 3.5.1): its slope is followed exactly. */
  onRoof = false;
  private speedFactor = 1;
  /**
   * Energy Pulse knockback (Phase 3.21.7): the server decided that we are pushed (direction, distance, duration); this carries it out.
   * The shove is displacement on top of our own movement (never a stun: input, facing and attacks go on), eased over its duration,
   * and moves through the same collision as walking, so it stops at walls and buildings. A new shove is absorbed into the one still
   * running, and what is left of both is capped at `maxPending`, so repeated hits can never accumulate.
   */
  private knockX = 0;
  private knockZ = 0;
  private knockTotal = 0;
  private knockMs = 0;
  private knockAt = 0;
  private knockDone = 0;
  /** The most displacement (m) that may be waiting at once (shared/combat.ts: COMBAT.knock.maxPendingM). */
  maxPending = 1;

  constructor(
    private readonly state: PlayerState,
    private readonly world: CollisionWorld,
    private readonly ground: Heightfield,
    private readonly ceiling: Heightfield | null = null,
    readonly tuning: ControllerTuning = { ...DEFAULT_TUNING },
  ) {}

  /**
   * Axe swing request (click). Starts at once if the cooldown has passed; a press just
   * before it ends is buffered, any earlier press is ignored. Movement is never blocked.
   */
  requestSwing(): void {
    if (!this.enabled) return;
    const remaining = this.tuning.swingCooldown - this.state.swingTime;
    if (remaining <= 0) {
      this.startSwing();
      this.swingFresh = true;
    } else if (remaining <= this.tuning.swingBuffer) this.swingQueued = true;
  }

  private startSwing(): void {
    this.swingQueued = false;
    this.state.swingTime = 0;
    this.state.swings++;
    this.onSwing?.();
  }

  /**
   * Face the camera's aim direction for the next `seconds` (Phase 3.21.6). A directional attack opens
   * this window so the character turns to the aim and holds it through the strike, letting the player
   * strafe or back away while still facing — and hitting — the target. Weapon-agnostic: the caller,
   * which knows the weapon's timing, decides how long, so melee, blasts, projectiles and future
   * weapons each open it for their own duration. Non-directional abilities (e.g. Zombie Stomp) don't
   * call it. Ignored while knocked out. Repeats extend, never shorten, the window.
   */
  faceAim(seconds: number): void {
    if (!this.enabled) return;
    this.aimHold = Math.max(this.aimHold, Math.max(0, seconds));
  }

  /** Whether a combat-aim window is open (the character is facing where the camera aims). */
  get aiming(): boolean {
    return this.aimHold > 0;
  }

  /**
   * Starts a shove: `dist` metres along the unit direction (dx, dz) over `ms`. Ignored while knocked out.
   */
  knock(dx: number, dz: number, dist: number, ms: number): void {
    const len = Math.hypot(dx, dz);
    if (!this.enabled || !(len > 1e-6) || !(dist > 0) || !(ms > 0)) return;
    // What is still to travel of the shove in progress, plus the new one.
    const left = this.knockTotal * (1 - this.knockDone);
    let vx = this.knockX * left + (dx / len) * dist;
    let vz = this.knockZ * left + (dz / len) * dist;
    const total = Math.hypot(vx, vz);
    if (total > this.maxPending) { vx *= this.maxPending / total; vz *= this.maxPending / total; }
    const t = Math.hypot(vx, vz);
    if (!(t > 1e-6)) return;
    this.knockX = vx / t;
    this.knockZ = vz / t;
    this.knockTotal = t;
    this.knockMs = ms;
    this.knockAt = 0;
    this.knockDone = 0;
  }

  /** Whether a shove is still moving us. */
  get knocked(): boolean {
    return this.knockMs > 0;
  }

  /**
   * Jump request (one per Space press; holding Space does not repeat). Only from the ground:
   * no double jumps. A press just before landing is kept and performed on landing.
   */
  requestJump(): void {
    const s = this.state;
    if (!this.enabled || s.crouch > 0) return;
    if (!s.airborne) {
      s.crouch = this.tuning.jumpCrouch;
      return;
    }
    // Falling and about to land: remember the press for a moment.
    const { gravity } = jumpPhysics(this.tuning);
    const h = s.position.y - s.ground;
    const timeToLand = s.vy < 0 ? (s.vy + Math.sqrt(s.vy * s.vy + 2 * gravity * Math.max(0, h))) / gravity : Infinity;
    if (timeToLand <= this.tuning.jumpBuffer) this.jumpQueued = true;
  }

  /**
   * Height the feet can stand on at (x, z): the ground, or the highest standable top ≤ maxTop,
   * or a roof ≤ roofTop (Phase 3.5.1: a roof may be searched a little higher, since a slope
   * rises with the distance walked). Sets `onRoof` when the support is a roof.
   */
  supportAt(x: number, z: number, maxTop: number, roofTop = maxTop): number {
    const base = Math.max(this.ground.sample(x, z), this.world.surfaceBelow(x, z, maxTop));
    const roof = this.world.roofBelow(x, z, roofTop);
    this.onRoof = roof > base;
    return this.onRoof ? roof : base;
  }

  update(dt: number, intent: MoveIntent, cameraYaw: number): void {
    const s = this.state;
    const t = this.tuning;

    s.swingTime = this.swingFresh ? 0 : Math.min(s.swingTime + dt, NO_SWING);
    this.swingFresh = false;
    if (!this.enabled) {
      this.swingQueued = false;
      this.jumpQueued = false;
      this.aimHold = 0;
      this.knockMs = 0;
      s.velocity.x = 0;
      s.velocity.z = 0;
      s.vy = 0;
      s.crouch = 0;
      s.airborne = false;
      // Stays on what it stands on (a roof, a van...), or drops onto what is below.
      s.ground = this.supportAt(s.position.x, s.position.z, s.position.y + STEP_UP);
      s.position.y = s.ground;
      s.anim = 'idle';
      s.tick++;
      return;
    }
    if (this.swingQueued && s.swingTime >= t.swingCooldown) this.startSwing();

    // Camera-relative direction; diagonals normalised.
    let ix = intent.x, iy = intent.y;
    const il = Math.hypot(ix, iy);
    if (il > 1) { ix /= il; iy /= il; }
    const fx = -Math.sin(cameraYaw), fz = -Math.cos(cameraYaw);
    const rx = Math.cos(cameraYaw), rz = -Math.sin(cameraYaw);
    const dirX = fx * iy + rx * ix;
    const dirZ = fz * iy + rz * ix;
    this.sprintBlend = damp(this.sprintBlend, intent.sprint ? 1 : 0, t.sprintRamp, dt);
    if (Math.abs(this.sprintBlend - (intent.sprint ? 1 : 0)) < 1e-3) this.sprintBlend = intent.sprint ? 1 : 0;
    this.speedFactor = damp(this.speedFactor, this.speedMultiplier, this.speedRamp, dt);
    if (Math.abs(this.speedFactor - this.speedMultiplier) < 1e-3) this.speedFactor = this.speedMultiplier;
    const speedTarget = (t.walkSpeed + (t.sprintSpeed - t.walkSpeed) * this.sprintBlend) * this.speedFactor;
    const targetVx = dirX * speedTarget;
    const targetVz = dirZ * speedTarget;

    // Exponential approach: frame-rate independent acceleration/deceleration (also between
    // walking and sprinting speed). In the air, steering is a little softer.
    const rate = s.airborne ? (il > 0 ? t.airAcceleration : t.airBrake) : il > 0 ? t.acceleration : t.deceleration;
    s.velocity.x = damp(s.velocity.x, targetVx, rate, dt);
    s.velocity.z = damp(s.velocity.z, targetVz, rate, dt);
    if (il === 0 && !s.airborne && Math.hypot(s.velocity.x, s.velocity.z) < 0.02) {
      s.velocity.x = 0;
      s.velocity.z = 0;
    }

    // Integrate in sub-steps no longer than half the radius to avoid tunnelling.
    // Collision is height-aware (Phase 3.3): solids block while the feet are below their top,
    // so a jump clears a bench or fence rail but never passes through a side or a wall.
    const footY = s.position.y;
    // On or over a roof (Phase 3.5.1): walls and steps are judged from the roof surface under
    // each sub-step, which rises above `footY` mid-frame when moving uphill (walking, or landing
    // on a slope).
    const onRoof = this.onRoof || s.airborne;
    const x0 = s.position.x, z0 = s.position.z;
    // The shove's share of this frame (m along its direction): the next slice of the eased displacement.
    let shove = 0;
    if (this.knockMs > 0) {
      this.knockAt += dt * 1000;
      const f = knockProgress(this.knockAt, this.knockMs);
      shove = (f - this.knockDone) * this.knockTotal;
      this.knockDone = f;
      if (f >= 1) { this.knockMs = 0; this.knockTotal = 0; this.knockDone = 0; }
    }
    const dist = Math.hypot(s.velocity.x * dt + this.knockX * shove, s.velocity.z * dt + this.knockZ * shove);
    const steps = Math.min(8, Math.max(1, Math.ceil(dist / (t.radius * 0.5))));
    const h = dt / steps;
    const p = this.probe;
    p.x = s.position.x;
    p.z = s.position.z;
    const sx = (this.knockX * shove) / steps, sz = (this.knockZ * shove) / steps;
    for (let i = 0; i < steps; i++) {
      p.x += s.velocity.x * h + sx;
      p.z += s.velocity.z * h + sz;
      let standY = footY;
      if (onRoof) standY = Math.max(footY, this.world.roofBelow(p.x, p.z, footY + STEP_UP + ROOF_MAX_SLOPE * Math.hypot(p.x - x0, p.z - z0)));
      if (this.world.resolveCircle(p, t.radius, footY, this.normal, standY)) {
        // Remove the velocity component going into the wall -> slide along it.
        const vn = s.velocity.x * this.normal.x + s.velocity.z * this.normal.z;
        if (vn < 0) {
          s.velocity.x -= vn * this.normal.x;
          s.velocity.z -= vn * this.normal.z;
        }
        // A wall in the shove's way: the part going into it is lost (it slides along the wall, or stops).
        if (shove > 0) {
          const kn = this.knockX * this.normal.x + this.knockZ * this.normal.z;
          if (kn < 0) {
            this.knockX -= kn * this.normal.x;
            this.knockZ -= kn * this.normal.z;
            const kl = Math.hypot(this.knockX, this.knockZ);
            if (kl > 1e-3) { this.knockX /= kl; this.knockZ /= kl; this.knockTotal *= kl; } else this.knockMs = 0;
          }
        }
      }
    }
    s.position.x = p.x;
    s.position.z = p.z;
    // How far a roof slope can have risen or fallen under the feet this frame.
    const slack = ROOF_MAX_SLOPE * Math.hypot(p.x - x0, p.z - z0);

    // Pre-jump crouch, then launch.
    if (s.crouch > 0) {
      s.crouch -= dt;
      if (s.crouch <= 0) {
        s.crouch = 0;
        s.airborne = true;
        // Same gravity for every jump; a higher jump (Super Jump) just launches faster: v = √(2gh).
        const h = this.jumpHeight > 0 ? this.jumpHeight : t.jumpHeight;
        s.vy = h === t.jumpHeight ? jumpPhysics(t).launch : Math.sqrt(2 * jumpPhysics(t).gravity * h);
      }
    }

    if (s.airborne) {
      // Ballistic: v -= g·dt, y += v·dt (the half-step form keeps the apex height exact).
      const prevY = s.position.y;
      const g = jumpPhysics(t).gravity;
      s.position.y += (s.vy - 0.5 * g * dt) * dt;
      s.vy -= g * dt;
      // The highest surface we could land on: ground, or a standable top at or below the feet
      // (several heights can exist at one spot: ground, bench seat, van roof...).
      const support = this.supportAt(s.position.x, s.position.z, prevY + 0.05, prevY + 0.05 + slack);
      s.ground = support;
      // Head against a roof, overhang or canopy above us: stop rising. Over a roof, the ceiling
      // grid holds that roof itself (its nodes can be a little uphill): not a ceiling.
      const ceil = this.ceiling ? this.ceiling.nearest(s.position.x, s.position.z) : Infinity;
      if (ceil > Math.max(prevY + 0.3, this.onRoof ? support + 0.6 : -Infinity) && s.position.y + t.headHeight > ceil) {
        s.position.y = Math.max(support, ceil - t.headHeight);
        if (s.vy > 0) s.vy = 0;
      }
      if (s.position.y < support && s.vy > 0) s.position.y = support; // rising past a step (porch ramp)
      if (s.position.y <= support && s.vy <= 0) {
        // Landed on the highest surface crossed on the way down.
        s.position.y = support;
        s.vy = 0;
        s.airborne = false;
        if (this.jumpQueued) {
          this.jumpQueued = false;
          s.crouch = t.jumpCrouch;
        }
      }
    } else {
      // On the ground or a surface: follow it, stepping up at most STEP_UP (curbs, a van's
      // sloping hood). Walking into the side of anything taller never lifts the player onto it.
      const prevGround = s.ground;
      const support = this.supportAt(s.position.x, s.position.z, s.position.y + STEP_UP, s.position.y + STEP_UP + slack);
      s.ground = support;
      if (support < s.position.y - t.fallStart - (this.onRoof ? slack : 0) && s.crouch <= 0) {
        // Walked off an edge: fall (gravity, keeps horizontal speed, lands with the usual squash).
        s.airborne = true;
        s.vy = 0;
      } else if (this.onRoof) {
        // On a roof (Phase 3.5.1): the feet follow its slope exactly, uphill and downhill. Only a
        // small step between two roofs is eased in, as an offset from the surface that fades out.
        s.position.y = support + roofStepOffset(s.position.y - prevGround, support - prevGround, slack, dt);
      } else {
        // Fast but smoothed so curbs are stepped, not snapped.
        s.position.y = Math.abs(support - s.position.y) > 1 ? support : damp(s.position.y, support, 20, dt);
      }
    }

    // Orientation (Phase 3.21.6). While a combat-aim window is open the character faces the camera's
    // aim direction (cameraYaw + π), so attacks go where the player aims and they can strafe or back
    // away while still facing the target. Otherwise it turns toward movement (the current velocity
    // when coasting), as before. The turn is always eased, so the two blend with no snap.
    const speed = Math.hypot(s.velocity.x, s.velocity.z);
    const aiming = this.aimHold > 0;
    this.aimHold = Math.max(0, this.aimHold - dt);
    let targetYaw: number | null = null;
    if (aiming) {
      targetYaw = this.aimYaw ?? wrapAngle(cameraYaw + Math.PI);
    } else {
      let faceX = dirX, faceZ = dirZ;
      if (il === 0) { faceX = s.velocity.x; faceZ = s.velocity.z; }
      if (Math.hypot(faceX, faceZ) > 0.05 && (il > 0 || speed > 0.3)) targetYaw = Math.atan2(faceX, faceZ);
    }
    if (targetYaw !== null) {
      const diff = wrapAngle(targetYaw - s.yaw);
      s.yaw = wrapAngle(s.yaw + diff * (1 - Math.exp(-(aiming ? t.aimTurnRate : t.turnRate) * dt)));
    }

    s.anim = speed > 0.15 ? 'walk' : 'idle';
    s.tick++;
  }
}
