import { CatmullRomCurve3, Color, CylinderGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type BufferGeometry } from 'three';
import { ZOMBIE, zombieTorsoR } from '../species/anatomy';
import type { AccessoryDef } from './types';
import { fluffy, merge, paint, smoothstep, surface, type Paint } from './kit';

/**
 * Zombie jackets (Phase 3.12, refined in 3.12.1): body-local over the torso (see anatomy.ts; hem ≈
 * 0.012, the neckline just under the neck) with arm-local sleeves. Each has a fold-down collar
 * lying on the shoulders (clear of the chin, whatever the head does), rolled edges along the
 * opening and the hem, side seams, soft folds near the hem, pockets, and buttons or studs seated
 * in the fabric. Christmas costumes are worn instead of the jacket; scarves, bow ties and capes go
 * over it (clothing sits ZOMBIE.jacket outside the torso).
 */

const HEM = 0.012;
/** Top of the shell: the neckline, just under the base of the neck. */
const NECK = ZOMBIE.torsoH - 0.03;
const T = ZOMBIE.jacket - 0.004;

/** Soft vertical folds, strongest at the hem and fading out by the chest. */
const fold = (a: number, y: number) => 0.0045 * Math.sin(a * 7 + 0.6) * (1 - smoothstep(HEM, 0.17, y));

/** Jacket surface radius at height y and angle a (a little flare at the hem, the folds). */
const jr = (y: number, a = 0, extra = 0) => zombieTorsoR(y) + T + extra + 0.01 * (1 - smoothstep(HEM, HEM + 0.05, y)) + fold(a, y);

interface JacketStyle {
  body: string;
  trim: string;
  sleeve: string;
  cuff: string;
  /** Half-angle of the opening at the front, at the hem and at the collar (0: closed). */
  open: [number, number];
  /** Metal details (zipper, buttons, studs). */
  metal: string;
  hood?: boolean;
  /** Paint for the body panels (stitching lines, stripes). */
  pattern?: (base: string) => Paint;
  pockets?: 'patch' | 'kangaroo';
  shiny?: boolean;
}

/** Front-opening half-angle at height y. */
const openAt = (s: JacketStyle, y: number) => s.open[0] + (s.open[1] - s.open[0]) * smoothstep(0.13, NECK, y);

/** Point on the jacket at angle a and height y, `out` m above it. */
const at = (a: number, y: number, out: number) => {
  const r = jr(y, a) + out;
  return new Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
};

/** Darker in the folds' valleys (vertex colour), from a base colour. */
function folded(paintBase: Paint): Paint {
  const c = new Color();
  return (x, y, z) => {
    c.set(typeof paintBase === 'string' ? paintBase : paintBase(x, y, z));
    const a = Math.atan2(x, z);
    const k = (1 - smoothstep(HEM, 0.17, y)) * 0.5 * (1 - Math.sin(a * 7 + 0.6));
    return '#' + c.multiplyScalar(1 - 0.12 * k).getHexString();
  };
}

/** A tube along the jacket at `out` m above it, through (angle, height) points. */
function along(points: [number, number][], out: number, radius: number, segments = 24): BufferGeometry {
  return new TubeGeometry(new CatmullRomCurve3(points.map(([a, y]) => at(a, y, out))), segments, radius, 5);
}

function build(s: JacketStyle) {
  const cloth: BufferGeometry[] = [];
  const shiny: BufferGeometry[] = [];
  const paintBody = folded(s.pattern ? s.pattern(s.body) : s.body);
  const darker = '#' + new Color(s.body).multiplyScalar(0.72).getHexString();
  // The shell: clockwise seen from above (u runs towards -x at the front), facing outwards.
  cloth.push(paint(surface(48, 16, (u, v, p) => {
    const y = HEM + (NECK - HEM) * v;
    const g = openAt(s, y);
    p.copy(at(-(g + u * (Math.PI * 2 - 2 * g)), y, 0));
  }), paintBody));
  // Rolled edges: round piping along the hem and down both sides of the opening.
  const hem: [number, number][] = [];
  const g0 = openAt(s, HEM);
  for (let i = 0; i <= 32; i++) hem.push([g0 + (i / 32) * (Math.PI * 2 - 2 * g0), HEM + 0.002]);
  cloth.push(paint(along(hem, 0.001, 0.0075, 44), s.trim));
  if (s.open[1] > 0) {
    for (const side of [-1, 1]) {
      const edge: [number, number][] = [];
      for (let i = 0; i <= 10; i++) {
        const y = HEM + 0.002 + (NECK - 0.012 - HEM) * (i / 10);
        edge.push([side * openAt(s, y), y]);
      }
      cloth.push(paint(along(edge, 0.001, 0.0075, 14), s.trim));
    }
  }
  // Side seams and a seam across the back yoke.
  for (const side of [-1, 1]) {
    const seam: [number, number][] = [];
    for (let i = 0; i <= 6; i++) seam.push([side * Math.PI / 2, HEM + 0.015 + (NECK - 0.08 - HEM) * (i / 6)]);
    cloth.push(paint(along(seam, 0.0005, 0.0024, 8), darker));
  }
  const yoke: [number, number][] = [];
  for (let i = 0; i <= 12; i++) yoke.push([Math.PI / 2 + (i / 12) * Math.PI, NECK - 0.07]);
  cloth.push(paint(along(yoke, 0.0005, 0.0024, 14), darker));
  // Fold-down collar: from the neckline out and down over the shoulders, open at the front.
  const c0 = s.open[1] > 0 ? s.open[1] * 0.9 : 0.42;
  const collarAt = (u: number, v: number, out: number, p: Vector3) => {
    const a = -(c0 + u * (Math.PI * 2 - 2 * c0));
    // The collar's front tips are a little longer (lapel points).
    const front = Math.max(0, Math.cos(a)) ** 4;
    const y = NECK + 0.012 - v * (0.05 + 0.03 * front);
    const r = jr(NECK - 0.01, a) + 0.004 + out + v * (0.018 + 0.012 * front) * (1 - 0.3 * v);
    p.set(Math.sin(a) * r, y, Math.cos(a) * r);
  };
  cloth.push(paint(surface(32, 3, (u, v, p) => collarAt(u, v, 0.006, p)), s.trim));
  cloth.push(paint(surface(32, 3, (u, v, p) => collarAt(1 - u, v, 0.0, p)), s.body));
  const roll: Vector3[] = [];
  for (let i = 0; i <= 40; i++) {
    const p = new Vector3();
    collarAt(i / 40, 1, 0.003, p);
    roll.push(p);
  }
  cloth.push(paint(new TubeGeometry(new CatmullRomCurve3(roll), 40, 0.005, 4), s.trim));
  if (s.hood) {
    // A hood bunched up behind the neck, over the collar.
    const hood = fluffy(new SphereGeometry(0.13, 18, 12), 0.008, 30, 0.7);
    hood.scale(1.25, 0.5, 0.6);
    hood.translate(0, NECK + 0.0, -jr(NECK - 0.03) + 0.002);
    cloth.push(paint(hood, s.body));
    for (const side of [-1, 1]) {
      const cord = new CylinderGeometry(0.006, 0.006, 0.1, 5);
      cord.translate(side * 0.035, NECK - 0.07, jr(NECK - 0.07) + 0.008);
      const tip = new SphereGeometry(0.011, 6, 5);
      tip.translate(side * 0.035, NECK - 0.125, jr(NECK - 0.125) + 0.008);
      cloth.push(paint(cord, '#f2f2f2'), paint(tip, s.metal));
    }
  }
  // Pockets: patches that follow the jacket, each with a flap and piping along its top.
  if (s.pockets === 'kangaroo') {
    cloth.push(paint(surface(14, 4, (u, v, p) => {
      const y = 0.045 + (1 - v) * 0.08;
      p.copy(at((u - 0.5) * (1.25 - 0.35 * (1 - v)), y, 0.006));
    }), s.trim));
    cloth.push(paint(along([[-0.62, 0.126], [0, 0.128], [0.62, 0.126]], 0.007, 0.004), darker));
  } else if (s.pockets === 'patch') {
    for (const side of [-1, 1]) {
      const a0 = side * 0.98, w = 0.24;
      cloth.push(paint(surface(8, 4, (u, v, p) => p.copy(at(a0 + (u - 0.5) * w, 0.115 - v * 0.065, 0.005))), s.trim));
      cloth.push(paint(surface(8, 2, (u, v, p) => p.copy(at(a0 + (u - 0.5) * (w + 0.02), 0.128 - v * 0.022, 0.009))), s.body));
      cloth.push(paint(along([[a0 - w / 2 - 0.01, 0.128], [a0, 0.129], [a0 + w / 2 + 0.01, 0.128]], 0.009, 0.0035, 10), darker));
    }
  }
  // Buttons (or studs) down the left edge of the opening, seated in the fabric.
  if (s.open[1] > 0) {
    for (let k = 0; k < 3; k++) {
      const y = 0.065 + k * 0.07;
      const a = -(openAt(s, y) + 0.04);
      const b = new SphereGeometry(0.012, 8, 5);
      b.scale(1, 1, 0.45);
      b.lookAt(new Vector3(Math.sin(a), 0, Math.cos(a)));
      b.translate(Math.sin(a) * (jr(y, a) + 0.004), y, Math.cos(a) * (jr(y, a) + 0.004));
      shiny.push(paint(b, s.metal));
    }
  }
  // Leather shines all over; other fabrics are matte with shiny buttons.
  if (s.shiny) return { shiny: merge([...cloth, ...shiny]), sleeve: sleeve(s) };
  return { cloth: merge(cloth), shiny: shiny.length ? merge(shiny) : undefined, sleeve: sleeve(s) };
}

/** Arm-local sleeve over the zombie's upper arm: a rounded shoulder cap and a rolled cuff. */
function sleeve(s: JacketStyle): BufferGeometry {
  // Wider than the T-shirt sleeve under it (r 0.052, up to arm-local y ≈ 0.046).
  const tube = new CylinderGeometry(0.058, 0.06, 0.16, 14, 1, true);
  tube.translate(0, -0.05, 0);
  const cap = new SphereGeometry(0.058, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, 0.9, 1);
  cap.translate(0, 0.03, 0);
  const cuff = new TorusGeometry(0.058, 0.012, 6, 16);
  cuff.rotateX(Math.PI / 2);
  cuff.translate(0, -0.13, 0);
  return merge([paint(tube, s.sleeve), paint(cap, s.sleeve), paint(cuff, s.cuff)]);
}

/** Thin stitching lines across the panels every `step` m. */
const stitched = (line: string, step: number) => (base: string): Paint => (_x, y) => (Math.abs(((y / step) % 1) - 0.5) < 0.06 ? line : base);

const STYLES: Record<string, JacketStyle> = {
  'purple-jacket': { body: '#7b3fc4', trim: '#5a2c96', sleeve: '#7b3fc4', cuff: '#5a2c96', open: [0.12, 0.42], metal: '#e9d36a', pockets: 'patch' },
  'denim-jacket': {
    body: '#4f7cc2', trim: '#3d64a3', sleeve: '#4f7cc2', cuff: '#3d64a3', open: [0.2, 0.48], metal: '#c8a25a', pockets: 'patch',
    pattern: stitched('#9cbbe6', 0.07),
  },
  'varsity-jacket': {
    body: '#c8283c', trim: '#f4ecd8', sleeve: '#f4ecd8', cuff: '#c8283c', open: [0.12, 0.4], metal: '#f4ecd8',
    pattern: (base) => (_x, y) => (y > 0.215 && y < 0.229 ? '#f4ecd8' : base),
  },
  hoodie: { body: '#3fae5f', trim: '#2f8a4a', sleeve: '#3fae5f', cuff: '#2f8a4a', open: [0, 0], metal: '#f2f2f2', hood: true, pockets: 'kangaroo' },
  'leather-jacket': { body: '#22202a', trim: '#121118', sleeve: '#22202a', cuff: '#121118', open: [0.16, 0.6], metal: '#d9dde6', pockets: 'patch', shiny: true },
  // Survival's zombie types (Phase 3.19.7), worn only by computer-controlled zombies: not in the shared cosmetics registry, so
  // never offered to (or accepted from) a player. A Runner's bright orange hoodie; a Tank's closed, quilted dark-red coat.
  'runner-hoodie': { body: '#f27a12', trim: '#c65a08', sleeve: '#f27a12', cuff: '#c65a08', open: [0, 0], metal: '#fff1dc', hood: true, pockets: 'kangaroo' },
  'golden-jacket': { body: '#ffc629', trim: '#d98a12', sleeve: '#ffc629', cuff: '#d98a12', open: [0.12, 0.42], metal: '#fff6cf', pockets: 'patch', shiny: true }, // the Golden Zombie (Phase 3.21.10)
  'tank-coat': {
    body: '#7c1420', trim: '#4a0a12', sleeve: '#7c1420', cuff: '#4a0a12', open: [0, 0], metal: '#4a0a12', pockets: 'patch',
    pattern: stitched('#561019', 0.055),
  },
  // The Zombie King's armour (Phase 3.19.9; Survival's boss only): dark purple plates with glowing green seams, trim and rune.
  'king-armor': {
    body: '#3a1d63', trim: '#7dff4a', sleeve: '#2c1450', cuff: '#7dff4a', open: [0, 0], metal: '#9dff6a', shiny: true,
    pattern: (base) => (x, y, z) => {
      if (z > 0 && Math.abs(x) < 0.014 && y > 0.05) return '#8dff5a'; // a glowing seam down the front
      if (z > 0 && Math.abs(Math.abs(x) - (0.29 - y) * 0.55) < 0.011 && y > 0.12 && y < 0.29) return '#8dff5a'; // a V of light on the chest
      return Math.abs(((y / 0.06) % 1) - 0.5) < 0.07 ? '#1f0d38' : base; // the plates' dark joins
    },
  },
};

const jacket = (id: string): AccessoryDef => ({ build: () => build(STYLES[id]) });

export const JACKETS = {
  none: null,
  'purple-jacket': jacket('purple-jacket'),
  'denim-jacket': jacket('denim-jacket'),
  'varsity-jacket': jacket('varsity-jacket'),
  hoodie: jacket('hoodie'),
  'leather-jacket': jacket('leather-jacket'),
  'runner-hoodie': jacket('runner-hoodie'),
  'tank-coat': jacket('tank-coat'),
  'golden-jacket': jacket('golden-jacket'),
  'king-armor': jacket('king-armor'),
};
