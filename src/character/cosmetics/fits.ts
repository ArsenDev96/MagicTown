import type { SpeciesId } from '../../../shared/cosmetics.ts';
import { ALIEN, alienFrontZ, alienR, ZOMBIE, zombieHeadFrontZ, zombieHeadR, zombieHeadTop, zombieTorsoR } from '../species/anatomy';

/**
 * Species attachment frames for the shared accessories (Phase 3.12).
 *
 * The accessories were designed in Phase 3.8 for one egg-shaped mascot. Each one is now built once
 * per species, fitted to that species with one of the fits below:
 *
 * - Clothing hugs the body (alien) or the torso (zombie). Its builders keep their design heights;
 *   `radiusAt` (kit.ts) returns the radius of the real surface at the matching height, and the
 *   finished geometry's heights are then remapped (`map`): coats keep their snug fit and clear the
 *   alien's mouth or reach the zombie's neck.
 * - Hats sit on the head top: a rigid move and scale (aliens wear small hats between their horns).
 * - Face items and glasses use named anchors (nose, mouth, beard line, eyes) on the face surface.
 * - Back items sit on the back surface at a species height and size.
 */

/** The surface an accessory hugs while it is being built: radius at height y, and its top. */
export interface Fit {
  R(y: number): number;
  top: number;
}

let current: Fit = { R: alienR, top: ALIEN.height };

/** The fit of the accessory being built (kit.ts `radiusAt`). */
export const activeFit = (): Fit => current;

/** Builds with `fit` active (builds are synchronous; the previous fit is restored afterwards). */
export function withFit<T>(fit: Fit, build: () => T): T {
  const prev = current;
  current = fit;
  try {
    return build();
  } finally {
    current = prev;
  }
}

/** Linear height map y → a·y + b (designed heights → the species' heights). */
export interface Remap {
  a: number;
  b: number;
}

// --- Clothing -------------------------------------------------------------------------

export interface ClothingFit extends Fit {
  map: Remap;
  /** Lowest design height that stays clear of the ground (capes). */
  groundRef: number;
  /** Sleeve size on the arm: radius and length factors. */
  sleeve: { r: number; len: number };
  /**
   * Raises the garment's upper part towards the back (the alien's face fills its front, so a
   * collar stays under the smile there and climbs higher round the sides and back): by `amount`
   * m at the back, fading in from the hem to the collar (design heights `from` → `to`). The
   * garment is drawn in to the body's radius at its new height.
   */
  backLift?: { amount: number; from: number; to: number; surface: (y: number) => number };
}

function clothing(map: Remap, surface: (y: number) => number, height: number, baseY: number, sleeve: ClothingFit['sleeve'], backLift?: number): ClothingFit {
  const toRef = (y: number) => (y - map.b) / map.a;
  return {
    backLift: backLift ? { amount: backLift, from: 0.07, to: 0.315, surface } : undefined,
    map,
    R: (y) => surface(map.a * y + map.b),
    top: toRef(height),
    groundRef: toRef(-(baseY - 0.03)),
    sleeve,
  };
}

const CLOTHING: Record<SpeciesId, ClothingFit> = {
  // Design hem 0.07 → 0.035, collar 0.315 → 0.17 (just under the alien's smile).
  alien: clothing({ a: 0.592, b: -0.0064 }, alienR, ALIEN.height, ALIEN.baseY, { r: 1.45, len: 0.72 }, 0.12),
  // Design hem 0.07 → 0.03, collar 0.315 → 0.29 (the base of the neck), over the jacket.
  zombie: clothing({ a: 1.061, b: -0.0443 }, (y) => (y < ZOMBIE.torsoH - 0.01 ? zombieTorsoR(y) + ZOMBIE.jacket : 0), ZOMBIE.torsoH, ZOMBIE.baseY, { r: 1.2, len: 1 }),
};

export const clothingFit = (species: SpeciesId) => CLOTHING[species];

// --- Back -----------------------------------------------------------------------------

export interface BackFit extends Fit {
  /** Height of the pack's centre on the back, and its size factor. */
  y: number;
  s: number;
}

const BACK: Record<SpeciesId, BackFit> = {
  alien: { R: alienR, top: ALIEN.height, y: 0.29, s: 1.02 },
  zombie: { R: (y) => zombieTorsoR(y) + ZOMBIE.jacket, top: ZOMBIE.torsoH, y: 0.165, s: 0.72 },
};

export const backFit = (species: SpeciesId) => BACK[species];

// --- Head: hats -----------------------------------------------------------------------

/** Rigid placement: the design's head-top ring (y = 0.6) → (0, y, dz) in the head frame, scaled. */
export interface HatFit {
  s: number;
  y: number;
  dz: number;
}

const HAT: Record<SpeciesId, HatFit> = {
  // Small hats perched on top of the dome, between the horns.
  alien: { s: 0.64, y: 0.702, dz: -0.012 },
  // On the crown (head top ≈ 0.59), tilted with the head.
  zombie: { s: 1.08, y: 0.408, dz: -0.012 },
};

/** Per-hat adjustments (antlers replace an alien's horns, so they are bigger and lower). */
const HAT_TWEAKS: Partial<Record<SpeciesId, Record<string, Partial<HatFit>>>> = {
  alien: { antlers: { s: 0.92, y: 0.6, dz: 0.0 }, crown: { s: 0.72, y: 0.69 }, beanie: { s: 0.7, y: 0.69 } },
  zombie: { antlers: { s: 1, y: 0.37 } },
};

export function hatFit(species: SpeciesId, id: string): HatFit {
  return { ...HAT[species], ...HAT_TWEAKS[species]?.[id] };
}

// --- Head: face items and glasses ----------------------------------------------------

export interface FaceFit extends Fit {
  /** Front surface z at (x, y) of the face frame. */
  front(x: number, y: number): number;
  /** Size of noses and moustaches relative to the design. */
  scale: number;
  noseY: number;
  moustacheY: number;
  moustacheW: number;
  /** Mouth corners: height and distance from the middle (the beard's moustache tufts). */
  mouthY: number;
  mouthX: number;
  /** Beard: top edge in the middle, how far it rises at the sides, bottom edge, fluff. */
  beardTop: number;
  beardRise: number;
  beardBottom: number;
  beardPuff: number;
  /** Glasses (zombie): eye height and distance from the middle; lenses' distance in front. */
  eyeY: number;
  eyeX: number;
  lensAhead: number;
  /** Size of the glasses round the eyes (zombie: bigger eyes since Phase 3.12.1). */
  glassesScale: number;
}

const zombieFaceR = (y: number) => Math.max(zombieHeadR(y), zombieTorsoR(y + ZOMBIE.headY) + ZOMBIE.jacket + 0.006);

const FACE: Record<SpeciesId, FaceFit> = {
  alien: {
    R: alienR,
    top: ALIEN.height,
    front: alienFrontZ,
    scale: 0.82,
    noseY: ALIEN.noseY,
    moustacheY: 0.284,
    moustacheW: 0.19,
    mouthY: 0.262,
    mouthX: 0.12,
    beardTop: 0.19,
    beardRise: 0.15,
    beardBottom: 0.01,
    beardPuff: 0.1,
    eyeY: ALIEN.eye.y,
    eyeX: 0,
    lensAhead: 0,
    glassesScale: 1,
  },
  zombie: {
    R: zombieFaceR,
    top: zombieHeadTop(),
    // The sculpted face where there is one (the muzzle comes forward), else the neck and collar.
    front: (x, y) => Math.max(zombieHeadFrontZ(x, y), Math.sqrt(Math.max(0, (zombieTorsoR(y + ZOMBIE.headY) + ZOMBIE.jacket + 0.006) ** 2 - x * x))),
    scale: 0.95,
    noseY: ZOMBIE.nose.y,
    moustacheY: 0.232,
    moustacheW: 0.14,
    mouthY: 0.214,
    mouthX: 0.092,
    beardTop: 0.15,
    beardRise: 0.13,
    beardBottom: -0.03,
    beardPuff: 0.085,
    eyeY: (ZOMBIE.eyes[0].y + ZOMBIE.eyes[1].y) / 2,
    eyeX: (ZOMBIE.eyes[0].x - ZOMBIE.eyes[1].x) / 2,
    lensAhead: -0.004,
    glassesScale: 1.14,
  },
};

export const faceFit = (species: SpeciesId) => FACE[species];

/** The zombie head surface (hair, glasses temples). */
export const ZOMBIE_HEAD_FIT: Fit = { R: zombieHeadR, top: zombieHeadTop() };
export { zombieHeadFrontZ };
