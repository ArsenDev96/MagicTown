/**
 * Koreez body proportions (metres, before `CHARACTER_SCALE`), shared by the character and its
 * cosmetic accessories (Phase 3.8), which are modelled against the same egg-shaped profile.
 *
 * Body-local frame (the character's `bodyPivot`): origin at the bottom of the body, +Y up to the
 * top of the head at BODY_H, the face looking along +Z.
 */
export const BODY_H = 0.78;
export const BODY_R = 0.29;
export const BODY_BASE_Y = 0.24;
export const HIP_Y = 0.28;
export const CHARACTER_SCALE = 1.15;

/** Egg/mango profile radius at normalised height t∈[0,1]. Widest just above the middle. */
export function bodyRadius(t: number): number {
  const s = Math.sin(Math.PI * Math.pow(Math.min(1, Math.max(0, t)), 1.15));
  return BODY_R * Math.pow(Math.max(0, s), 0.58);
}

/** Profile radius at body-local height y (m). */
export const radiusAt = (y: number) => bodyRadius(y / BODY_H);

/** Eyes (body-local): centre height, horizontal offset of each eye, and the smile's height. */
export const EYE_Y = 0.6 * BODY_H;
export const EYE_X = 0.102;
export const SMILE_Y = 0.46 * BODY_H + 0.036;
/** Shoulder height (where the arms hang from), as a fraction of BODY_H. */
export const SHOULDER_T = 0.4;
