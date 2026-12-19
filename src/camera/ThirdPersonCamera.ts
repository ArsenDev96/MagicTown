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
   * Framing (tune here after playtesting): the camera stays centred behind the character but looks a little above it, so the
   * character sits below the middle of the screen and the crosshair (screen centre) is clear of its head.
   *  - lift: metres above the pivot the camera looks, whatever the zoom (up there the crosshair clears the head even close up);
   *  - liftPerMetre: and this much more per metre of orbit distance (the character keeps a similar place on screen when zoomed out).
   * The distance, FOV and zoom are the plain orbit's. Both 0 = the character exactly in the middle.
   */
  readonly framing = { lift: 0.5, liftPerMetre: 0.04 };
  /** 0..1: how much of the framing is wanted now (0 on the welcome screen). Eased, never snapped. */
  framingScale = 1;
  private blend = 0;
  /** 1 = the camera sits where the orbit puts it; less = pulled toward the character to clear a building's corner. */
  private corner = 1;
  /** The point the camera looks at (the pivot lifted a little): the crosshair's world anchor. */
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

    // Framing: look a little above the character so it sits below the aiming area. Everything below orbits `look`.
    this.blend = damp(this.blend, this.framingScale, 4, dt);
    this.look.set(this.pivot.x, this.pivot.y + (this.framing.lift + this.framing.liftPerMetre * this.distance) * this.blend, this.pivot.z);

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
    // A building's corner can stand between the character and the camera while the orbit's own ray (from the lifted look-at point)
    // is clear. Check the line from the character too, and slide the camera in along it: at once when blocked, easing back out.
    // Never closer than 0.6 m, the orbit's own minimum (a roof or a tight spot is no worse than before).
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
   * The crosshair's ground-plane ray: from the camera along its view direction. The camera is centred behind the character, so
   * this ray runs through the character and its direction is the camera's yaw (see combat/aim.ts).
   */
  aimRay(out: AimRay): AimRay {
    return aimRayFrom(this.camera.position.x, this.camera.position.z, -Math.sin(this.yaw), -Math.cos(this.yaw), out);
  }
}
