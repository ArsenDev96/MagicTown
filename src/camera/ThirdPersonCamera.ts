import { PerspectiveCamera, Vector3 } from 'three';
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

    // Collision avoidance: snap in immediately, ease back out.
    const hit = world.raycastCamera(
      this.pivot.x, this.pivot.y, this.pivot.z,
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
      this.pivot.x, this.pivot.y, this.pivot.z,
      this.dir.x, this.dir.y, this.dir.z,
      this.distance + 0.3,
      true,
    );
    const softAllowed = Math.max(0.6, Math.min(this.distance, softHit - 0.4));
    this.softDistance = damp(this.softDistance, softAllowed, softAllowed < this.softDistance ? 12 : 3, dt);

    const cam = this.camera.position;
    cam.copy(this.pivot).addScaledVector(this.dir, Math.min(this.collidedDistance, this.softDistance));
    // Never dip below the walkable surface.
    const minY = ground.sample(cam.x, cam.z) + 0.25;
    if (cam.y < minY) cam.y = minY;
    this.camera.lookAt(this.pivot);
  }
}
