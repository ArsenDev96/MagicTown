import { PerspectiveCamera, Vector3 } from 'three';
import { aimRayFrom, type AimRay } from '../combat/aim';
import type { CollisionWorld } from '../world/CollisionWorld';
import type { Heightfield } from '../world/Heightfield';

const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));

export interface CameraLimits {
  minPitch: number;
  maxPitch: number;
  minDistance: number;
  maxDistance: number;
}

/**
 * Orbit camera behind the character. Input sets target yaw/pitch/distance;
 * the rendered values follow with exponential damping. A ray from the
 * character's head toward the camera pulls it in front of buildings.
 */
export class ThirdPersonCamera {
  /** Orbit angle around Y. 0 = camera on the +Z side looking toward -Z. */
  yaw = 0;
  pitch = 0.32;
  distance = 6.5;

  private targetYaw = 0;
  private targetPitch = 0.32;
  private targetDistance = 6.5;
  private collidedDistance = 6.5;
  /** Distance allowed by tree canopies (Phase 3.3): eased in and out, never snapped. */
  private softDistance = 6.5;
  private readonly pivot = new Vector3();
  private readonly dir = new Vector3();
  private initialized = false;

  readonly limits: CameraLimits = {
    minPitch: -0.12,
    maxPitch: 1.25,
    minDistance: 2.2,
    maxDistance: 16,
  };

  /** Pivot height above the character's feet. */
  pivotHeight = 1.05;
  rotateSpeed = 0.0045;

  /**
   * Over-the-shoulder composition (tune here after playtesting). Both are fractions of the orbit
   * distance, so the character holds the same place on screen at any zoom:
   *  - side: how far right of the character the camera and its look-at point sit. The character
   *    appears left of centre and the crosshair (screen centre) stays clear of its head. 0.23 puts it
   *    at ~39% of the screen width at 16:9 and ~40% on a 19.5:9 phone (vertical FOV 60°).
   *  - lift: how far above the pivot the camera looks, which puts the character lower on screen.
   * The distance itself is unchanged. Set both to 0 for the old centred orbit.
   */
  readonly shoulder = { side: 0.23, lift: 0.07 };
  /** 0..1: how much of the shoulder composition is wanted now (0 on the welcome screen). Eased. */
  shoulderScale = 1;
  private blend = 0;
  private lateral = 0;
  /** 1 = the camera sits where the orbit puts it; less = pulled toward the character to clear a building's corner. */
  private corner = 1;
  /** The point the camera looks at (the pivot plus the shoulder offset): the crosshair's world anchor. */
  private readonly look = new Vector3();

  constructor(readonly camera: PerspectiveCamera) {}

  /** Point the camera behind a character facing `facingYaw`. */
  placeBehind(facingYaw: number): void {
    this.targetYaw = this.yaw = facingYaw + Math.PI;
  }

  /** Jump straight to the target on the next update (after a teleport/respawn) instead of gliding. */
  snap(): void {
    this.initialized = false;
  }

  rotate(dxPixels: number, dyPixels: number): void {
    this.targetYaw -= dxPixels * this.rotateSpeed;
    this.targetPitch = Math.min(
      this.limits.maxPitch,
      Math.max(this.limits.minPitch, this.targetPitch + dyPixels * this.rotateSpeed * 0.8),
    );
  }

  /** Positive = zoom out. `wheelDelta` in pixels-ish (WheelEvent.deltaY). */
  zoom(wheelDelta: number): void {
    const factor = Math.exp(wheelDelta * 0.0012);
    this.targetDistance = Math.min(
      this.limits.maxDistance,
      Math.max(this.limits.minDistance, this.targetDistance * factor),
    );
  }

  update(dt: number, target: { x: number; y: number; z: number }, world: CollisionWorld, ground: Heightfield): void {
    const px = target.x, py = target.y + this.pivotHeight, pz = target.z;
    if (!this.initialized) {
      this.pivot.set(px, py, pz);
      this.collidedDistance = this.softDistance = this.distance = this.targetDistance;
      this.initialized = true;
    }
    // Follow: tight horizontally, softer vertically (smooths curb steps and walk bob).
    this.pivot.x = damp(this.pivot.x, px, 14, dt);
    this.pivot.z = damp(this.pivot.z, pz, 14, dt);
    this.pivot.y = damp(this.pivot.y, py, 8, dt);

    this.yaw = damp(this.yaw, this.targetYaw, 16, dt);
    this.pitch = damp(this.pitch, this.targetPitch, 16, dt);
    this.distance = damp(this.distance, this.targetDistance, 10, dt);

    const cp = Math.cos(this.pitch);
    this.dir.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);

    // Shoulder offset: slide the look-at point to the character's right (and a little up) so the
    // character reads left of centre and lower. The sideways step is checked against walls from the
    // character's own pivot — beside a building it shrinks, quickly, then eases back out — so the
    // camera never starts inside geometry. Everything below orbits `look` instead of the pivot.
    this.blend = damp(this.blend, this.shoulderScale, 4, dt);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw); // right of the camera's view
    const wantSide = this.shoulder.side * this.distance * this.blend;
    const sideHit = wantSide > 0.001
      ? world.raycastCamera(this.pivot.x, this.pivot.y, this.pivot.z, rx, 0, rz, wantSide + 0.35)
      : Infinity;
    const allowedSide = Math.max(0, Math.min(wantSide, sideHit - 0.35));
    this.lateral = damp(this.lateral, allowedSide, allowedSide < this.lateral ? 18 : 4, dt);
    this.look.set(
      this.pivot.x + rx * this.lateral,
      this.pivot.y + this.shoulder.lift * this.distance * this.blend,
      this.pivot.z + rz * this.lateral,
    );

    // Collision avoidance: snap in immediately, ease back out.
    const hit = world.raycastCamera(
      this.look.x, this.look.y, this.look.z,
      this.dir.x, this.dir.y, this.dir.z,
      this.distance + 0.3,
    );
    const allowed = Math.max(0.6, Math.min(this.distance, hit - 0.3));
    this.collidedDistance = allowed < this.collidedDistance
      ? allowed
      : damp(this.collidedDistance, allowed, 4, dt);

    // Tree canopies (soft): ease in front of them quickly but smoothly, and back out slowly, so the
    // character stays visible near trees without the camera pumping as leaves pass by.
    const softHit = world.raycastCamera(
      this.look.x, this.look.y, this.look.z,
      this.dir.x, this.dir.y, this.dir.z,
      this.distance + 0.3,
      true,
    );
    const softAllowed = Math.max(0.6, Math.min(this.distance, softHit - 0.4));
    this.softDistance = damp(this.softDistance, softAllowed, softAllowed < this.softDistance ? 12 : 3, dt);

    const cam = this.camera.position;
    cam.copy(this.look).addScaledVector(this.dir, Math.min(this.collidedDistance, this.softDistance));
    // With the camera off to the side, a building's corner can stand between the character and the camera while the orbit's own
    // ray (from the shifted look-at point) is clear. Check the line from the character too, and slide the camera in along it:
    // at once when blocked, easing back out. Never closer than 0.6 m, the orbit's own minimum (a roof or a tight spot is no worse than before).
    let wantCorner = 1;
    if (this.blend > 0.02) {
      const ex = cam.x - this.pivot.x, ey = cam.y - this.pivot.y, ez = cam.z - this.pivot.z;
      const len = Math.hypot(ex, ey, ez);
      if (len > 0.7) {
        const wall = world.raycastCamera(this.pivot.x, this.pivot.y, this.pivot.z, ex / len, ey / len, ez / len, len);
        if (wall < len) wantCorner = Math.max(0.6 / len, (wall - 0.3) / len);
      }
    }
    this.corner = wantCorner < this.corner ? wantCorner : damp(this.corner, wantCorner, 4, dt);
    if (this.corner < 0.999) {
      cam.x = this.pivot.x + (cam.x - this.pivot.x) * this.corner;
      cam.y = this.pivot.y + (cam.y - this.pivot.y) * this.corner;
      cam.z = this.pivot.z + (cam.z - this.pivot.z) * this.corner;
    }
    // Never dip below the walkable surface.
    const minY = ground.sample(cam.x, cam.z) + 0.25;
    if (cam.y < minY) cam.y = minY;
    this.camera.lookAt(this.look);
  }

  /**
   * The crosshair's ground-plane ray: from the camera along its view direction. The character is
   * `shoulder.side` to the left of this line, so attacks must be aimed at where it points (see
   * combat/aim.ts), not simply along the camera's yaw.
   */
  aimRay(out: AimRay): AimRay {
    return aimRayFrom(this.camera.position.x, this.camera.position.z, -Math.sin(this.yaw), -Math.cos(this.yaw), out);
  }
}
