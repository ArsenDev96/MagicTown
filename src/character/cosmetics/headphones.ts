import { CatmullRomCurve3, CylinderGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type BufferGeometry } from 'three';
import { ALIEN, alienR } from '../species/anatomy';
import type { AccessoryDef } from './types';
import { fluffy, merge, paint } from './kit';

/**
 * Alien headphones (Phase 3.12). Aliens have no ears, so the cups sit on the sides of the round
 * body at mid-eye height. The band arcs over the top tilted backwards, behind the horns and
 * any (small) hat, so nothing pokes through it.
 */

/** Cups' height and the band's tilt back from vertical (rad). */
/** Cups a little below the eye's middle, on the sides of the body (Phase 3.12.1 proportions). */
const CUP_Y = ALIEN.eye.y - 0.035;
const TILT = 0.62;

/** Point of the band at angle θ (0 = left cup, π = right cup), `lift` m above the head's outline. */
function bandPoint(theta: number, lift: number): Vector3 {
  // Arc in the plane through both cups, tilted back by TILT.
  const R = alienR(CUP_Y) + 0.03 + lift;
  const up = Math.sin(theta) * (ALIEN.height - CUP_Y + 0.05 + lift);
  return new Vector3(Math.cos(theta) * R, CUP_Y + up * Math.cos(TILT), -up * Math.sin(TILT));
}

/** The headband: a tube following the arc, `r` thick. */
function band(lift: number, r: number): BufferGeometry {
  const pts: Vector3[] = [];
  for (let i = 0; i <= 16; i++) pts.push(bandPoint(0.12 + (i / 16) * (Math.PI - 0.24), lift));
  return new TubeGeometry(new CatmullRomCurve3(pts), 40, r, 8);
}

/** A cup on side s: a short cylinder facing sideways with a rounded cushion against the head. */
function cup(s: number, radius: number, depth: number): { shell: BufferGeometry; cushion: BufferGeometry; cap: BufferGeometry; x: number } {
  const x = s * (alienR(CUP_Y) + depth * 0.5 + 0.005);
  const shell = new CylinderGeometry(radius, radius * 0.94, depth, 24);
  shell.rotateZ(Math.PI / 2);
  shell.translate(x, CUP_Y, 0);
  const cushion = new TorusGeometry(radius * 0.82, radius * 0.24, 8, 24);
  cushion.rotateY(Math.PI / 2);
  cushion.translate(x - s * depth * 0.5, CUP_Y, 0);
  const cap = new SphereGeometry(radius * 0.9, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, 0.35, 1);
  cap.rotateZ(-s * Math.PI / 2);
  cap.translate(x + s * depth * 0.5, CUP_Y, 0);
  return { shell, cushion, cap, x };
}

const headphones: AccessoryDef = {
  build() {
    const SHELL = '#ff5f8f', CUSHION = '#2a2238', CAP = '#ffd1e0', BAND = '#ff5f8f';
    const parts: BufferGeometry[] = [paint(band(0.0, 0.018), BAND)];
    // A soft pad under the middle of the band.
    const pad: Vector3[] = [];
    for (let i = 0; i <= 8; i++) pad.push(bandPoint(Math.PI * (0.35 + 0.3 * (i / 8)), -0.012));
    parts.push(paint(new TubeGeometry(new CatmullRomCurve3(pad), 16, 0.016, 6), CUSHION));
    for (const s of [-1, 1]) {
      const c = cup(s, 0.085, 0.05);
      parts.push(paint(c.shell, SHELL), paint(c.cushion, CUSHION), paint(c.cap, CAP));
    }
    return { shiny: merge(parts) };
  },
};

const djHeadphones: AccessoryDef = {
  build() {
    const SHELL = '#22232e', NEON = '#3dfcff', BAND = '#2e3040';
    const parts: BufferGeometry[] = [paint(band(0.004, 0.022), BAND)];
    const glow: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const c = cup(s, 0.1, 0.065);
      parts.push(paint(c.shell, SHELL), paint(c.cushion, '#101018'), paint(c.cap, SHELL));
      // Glowing ring round the outside of each cup, and a small mic arm on the left.
      const ring = new TorusGeometry(0.083, 0.008, 6, 28);
      ring.rotateY(Math.PI / 2);
      ring.translate(c.x + s * 0.034, CUP_Y, 0);
      glow.push(paint(ring, NEON));
      if (s > 0) {
        const arm = new TubeGeometry(
          new CatmullRomCurve3([new Vector3(c.x, CUP_Y - 0.05, 0.03), new Vector3(c.x - 0.01, CUP_Y - 0.11, 0.12), new Vector3(c.x - 0.07, CUP_Y - 0.15, 0.2)]),
          12, 0.008, 5,
        );
        const mic = new SphereGeometry(0.02, 10, 8);
        mic.translate(c.x - 0.07, CUP_Y - 0.15, 0.2);
        parts.push(paint(arm, SHELL));
        glow.push(paint(mic, NEON));
      }
    }
    return { shiny: merge(parts), cloth: merge(glow) };
  },
};

const earmuffs: AccessoryDef = {
  build() {
    const FUR = '#f9f6f1', BAND = '#d7263d';
    const parts: BufferGeometry[] = [paint(band(0.0, 0.014), BAND)];
    for (const s of [-1, 1]) {
      const muff = fluffy(new SphereGeometry(0.095, 18, 14), 0.012, 55, s * 1.3);
      muff.scale(0.62, 1, 1);
      muff.translate(s * (alienR(CUP_Y) + 0.03), CUP_Y, 0);
      parts.push(paint(muff, FUR));
    }
    return { cloth: merge(parts) };
  },
};

export const HEADPHONES = {
  none: null,
  headphones,
  'dj-headphones': djHeadphones,
  earmuffs,
};
