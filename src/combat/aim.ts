/**
 * Aim solving for the over-the-shoulder camera. Pure geometry — no Three.js, no weapon knowledge — so
 * any weapon (melee cone, directional blast, projectile, area) can ask the same question: "given where
 * the camera looks, which way should the character face to hit what the crosshair is on?"
 *
 * The camera sits to the side of the character (see ThirdPersonCamera.shoulder), so the crosshair ray
 * and the character's forward are parallel but a little apart. Facing the camera's yaw would make every
 * attack land beside the crosshair, worst at close range. Instead the character faces the *point the
 * crosshair is on*: the best candidate target along the camera ray, or else a point far down it.
 *
 * Only a facing is produced. Range, cone, damage and wall blocking stay with the weapon and the server,
 * which still validates every hit from the reported yaw; this never widens an attack.
 */

/** The camera's aim ray in the ground plane: origin (camera) and unit forward. */
export interface AimRay {
  ox: number;
  oz: number;
  dx: number;
  dz: number;
}

/** Where the aim ray converges when nothing is targeted (m along the ray past the character). */
export const AIM_CONVERGENCE = 24;
/** How far (m) from the ray a candidate may be and still count as "on the crosshair", at the character. */
export const AIM_PICK_RADIUS = 0.7;
/** Extra pick radius per metre of distance past the character, so far targets stay forgiving. */
export const AIM_PICK_GROWTH = 0.03;

export interface AimSolution {
  /** Facing (same convention as PlayerState.yaw: forward = (sin yaw, cos yaw)). */
  yaw: number;
  /** True when a candidate was picked rather than the far convergence point. */
  picked: boolean;
}

/** Horizontal facing from a point to another, in the PlayerState.yaw convention. */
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

/**
 * Where the character should face. With no candidates (or none acceptable) it faces the far point on
 * the ray; otherwise the acceptable candidate nearest the ray — "the intended target".
 *
 * `forEach` yields candidate feet positions; `accept` is the weapon's own test (range, rise, walls…),
 * called only for candidates already near the ray, so it may be a little expensive.
 */
export function solveAim(
  ray: AimRay,
  px: number,
  pz: number,
  forEach: ((visit: (x: number, y: number, z: number) => void) => void) | null,
  accept: ((x: number, y: number, z: number) => boolean) | null,
  convergence = AIM_CONVERGENCE,
): AimSolution {
  const rx = -ray.dz, rz = ray.dx; // right of the ray
  const along0 = (px - ray.ox) * ray.dx + (pz - ray.oz) * ray.dz; // the character's place along the ray
  let bestPerp = Infinity;
  let bx = 0, bz = 0;
  if (forEach) {
    forEach((x, y, z) => {
      const ax = x - ray.ox, az = z - ray.oz;
      const along = ax * ray.dx + az * ray.dz;
      if (along < along0 - 0.3) return; // beside or behind the character, not under the crosshair
      const perp = Math.abs(ax * rx + az * rz);
      if (perp > AIM_PICK_RADIUS + (along - along0) * AIM_PICK_GROWTH || perp >= bestPerp) return;
      if (accept && !accept(x, y, z)) return;
      bestPerp = perp;
      bx = x;
      bz = z;
    });
  }
  if (bestPerp !== Infinity && Math.hypot(bx - px, bz - pz) > 0.05) return { yaw: yawToward(px, pz, bx, bz), picked: true };
  const u = along0 + convergence;
  return { yaw: yawToward(px, pz, ray.ox + ray.dx * u, ray.oz + ray.dz * u), picked: false };
}
