/**
 * Aim geometry, kept free of Three.js and of any weapon so that every weapon (melee cone, directional blast, projectile, area) asks
 * the same question: "which way does the crosshair point?" The camera sits centred behind the character, so the answer is the
 * camera's own heading; the solver is written for a ray that may be offset from the character (a camera that is not centred), by
 * converging on a far point of the crosshair line, so changing the framing later cannot silently misaim an attack.
 *
 * Only a facing is produced. Range, cone, damage and wall blocking stay with the weapon and the server, which still validates every
 * hit from the reported yaw; nothing here snaps toward enemies or widens an attack.
 */

/** The camera's aim ray in the ground plane: origin (camera) and unit forward. */
export interface AimRay {
  ox: number;
  oz: number;
  dx: number;
  dz: number;
}

/** Where the aim ray converges (m along the ray past the character). */
export const AIM_CONVERGENCE = 24;

/** Horizontal facing from a point to another, in the PlayerState.yaw convention (forward = (sin yaw, cos yaw)). */
export const yawToward = (fromX: number, fromZ: number, toX: number, toZ: number): number => Math.atan2(toX - fromX, toZ - fromZ);

/** Build the ground-plane aim ray from the camera's position and its look direction (any length). */
export function aimRayFrom(camX: number, camZ: number, lookX: number, lookZ: number, out: AimRay): AimRay {
  const len = Math.hypot(lookX, lookZ);
  out.ox = camX;
  out.oz = camZ;
  out.dx = len > 1e-6 ? lookX / len : 0;
  out.dz = len > 1e-6 ? lookZ / len : 1;
  return out;
}

/** The facing from the character at (px, pz) toward the far point of the crosshair line. For a centred camera: exactly its heading. */
export function solveAim(ray: AimRay, px: number, pz: number, convergence = AIM_CONVERGENCE): number {
  const u = (px - ray.ox) * ray.dx + (pz - ray.oz) * ray.dz + convergence;
  return yawToward(px, pz, ray.ox + ray.dx * u, ray.oz + ray.dz * u);
}
