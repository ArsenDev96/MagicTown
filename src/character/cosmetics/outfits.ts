import {
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  LatheGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import type { AccessoryDef } from './types';
import { backFit, clothingFit, type BackFit, type ClothingFit } from './fits';
import { flipped, fluffy, merge, noise3, paint, radiusAt, roundedBox, smoothstep, surface } from './kit';

/**
 * Clothing and back accessories (Phase 3.8; fitted per species in Phase 3.12, see fits.ts).
 *
 * Clothing is designed in the Phase 3.8 heights (hem ≈ 0.07, belt ≈ 0.19, collar ≈ 0.315) and
 * hugs whatever `radiusAt` returns: the alien's round body below its smile, or the zombie's torso
 * over its jacket. It leaves the arms and legs free; sleeves are separate arm-local parts that
 * swing with the arms. Back accessories sit on the species' back at its own height and size. All
 * are purely visual: collision and movement never see them.
 */

/** Shell hugging the body from y0 to y1, `off` outside its surface (a coat, a tunic). */
function shell(y0: number, y1: number, off: number, flare = 0): LatheGeometry {
  const pts: Vector2[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    pts.push(new Vector2(radiusAt(y) + off + flare * (1 - smoothstep(y0, y0 + 0.08, y)), y));
  }
  return new LatheGeometry(pts, 36);
}

/** Horizontal ring around the body at height y, `off` outside it, with a round tube. */
function ring(y: number, off: number, tube: number, radial = 8, around = 40): TorusGeometry {
  const g = new TorusGeometry(radiusAt(y) + off, tube, radial, around);
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** Band following the body between y0 and y1 (a belt): a short shell. */
const band = (y0: number, y1: number, off: number) => shell(y0, y1, off);

/** Square gold buckle at the front of a belt at height y. */
function buckle(y: number, off: number): BufferGeometry {
  const g = new TorusGeometry(0.034, 0.01, 4, 4);
  g.rotateZ(Math.PI / 4);
  g.scale(1.15, 1, 1);
  g.translate(0, y, radiusAt(y) + off);
  return g;
}

/** Arm-local sleeve: a short tube over the upper arm, with a cuff. */
function sleeve(fit: ClothingFit, color: string, cuffColor: string, fluffyCuff: boolean): BufferGeometry {
  const tube = new CylinderGeometry(0.036, 0.04, 0.15, 10, 1, true);
  tube.translate(0, -0.055, 0);
  const cuff = new TorusGeometry(0.041, fluffyCuff ? 0.019 : 0.012, 8, 16);
  if (fluffyCuff) fluffy(cuff, 0.005, 90, 0.8);
  cuff.rotateX(Math.PI / 2);
  cuff.translate(0, -0.132, 0);
  const cap = new SphereGeometry(0.036, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.translate(0, 0.02, 0);
  const g = merge([paint(tube, color), paint(cap, color), paint(cuff, cuffColor)]);
  // Sized to the species' arm (designed for a 0.026 m arm hanging 0.21 m to the hand).
  g.scale(fit.sleeve.r, fit.sleeve.len, fit.sleeve.r);
  g.computeBoundingBox();
  return g;
}

const santaSuit: AccessoryDef = {
  hidesJacket: true,
  build(species) {
    const RED = '#d7263d', WHITE = '#fbfaf5';
    const coat = shell(0.07, 0.315, 0.012, 0.02);
    const hem = fluffy(ring(0.075, 0.035, 0.03, 10, 36), 0.008, 60, 0.3);
    const collar = fluffy(ring(0.315, 0.014, 0.03, 10, 44), 0.009, 55, 1.1);
    // Fluffy white closure down the front, under the belt.
    const front = surface(4, 16, (u, v, out) => {
      const x = (u - 0.5) * 0.06, y = 0.3 - v * 0.215;
      out.set(x, y, Math.sqrt(Math.max(0, (radiusAt(y) + 0.012) ** 2 - x * x)) + 0.012);
    });
    fluffy(front, 0.006, 80, 2.2);
    const belt = band(0.17, 0.215, 0.024);
    const cloth = merge([paint(coat, RED), paint(hem, WHITE), paint(collar, WHITE), paint(front, WHITE), paint(belt, '#18161c')]);
    return { cloth, shiny: merge([paint(buckle(0.1925, 0.032), '#f2c230')]), sleeve: sleeve(clothingFit(species), RED, WHITE, true) };
  },
};

/** Ring of pointed flaps (zigzag edge) hanging from `yTop` down to `yTip`, alternating colours. */
function flaps(n: number, yTop: number, yTip: number, off: number, colors: string[]): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const da = (Math.PI * 2) / n;
    const g = surface(4, 4, (u, v, p) => {
      const a = a0 + da * (0.5 + (u - 0.5) * (1 - v));
      const y = yTop + (yTip - yTop) * v;
      const r = Math.max(radiusAt(yTop), radiusAt(y)) + off + 0.012 * v;
      p.set(Math.sin(a) * r, y, Math.cos(a) * r);
    });
    out.push(paint(g, colors[i % colors.length]));
  }
  return out;
}

const elfSuit: AccessoryDef = {
  hidesJacket: true,
  build(species) {
    const GREEN = '#2f9e44', RED = '#d7263d', GOLD = '#f2c230';
    const tunic = shell(0.1, 0.3, 0.012);
    const hem = flaps(12, 0.11, 0.035, 0.016, [GREEN, RED]);
    const collar = flaps(10, 0.325, 0.255, 0.022, [RED]);
    const belt = band(0.165, 0.205, 0.022);
    const cloth = merge([paint(tunic, GREEN), ...hem, ...collar, paint(belt, '#4a2c1a')]);
    const buttons = [0.235, 0.135].map((y) => {
      const b = new SphereGeometry(0.016, 8, 6);
      b.translate(0, y, radiusAt(y) + 0.02);
      return paint(b, GOLD);
    });
    return { cloth, shiny: merge([paint(buckle(0.185, 0.03), GOLD), ...buttons]), sleeve: sleeve(clothingFit(species), GREEN, RED, false) };
  },
};

const scarf: AccessoryDef = {
  build() {
    const RED = '#d63a3a', WHITE = '#f6f1e8';
    const Y = 0.3;
    // Snug knitted wrap: a little taller than deep, so it reads as fabric round the body.
    const wrap = new TorusGeometry(radiusAt(Y) + 0.016, 0.033, 10, 48);
    wrap.rotateX(Math.PI / 2);
    wrap.scale(1, 1.3, 1);
    wrap.translate(0, Y, 0);
    // Knitted ribs along the scarf.
    fluffy(wrap, 0.004, 140, 0.2);
    const stripes = (t: number) => (Math.abs(Math.sin(t)) > 0.86 ? WHITE : RED);
    const parts = [paint(wrap, (x, _y, z) => stripes(Math.atan2(x, z) * 6))];
    // Two loose ends hanging at the front right, with fringes.
    for (const [x0, len, lean] of [[0.11, 0.2, 0.05], [0.17, 0.16, 0.02]] as const) {
      const zTop = Math.sqrt(Math.max(0, (radiusAt(Y) + 0.03) ** 2 - x0 * x0)) + 0.005;
      const W = 0.075;
      const at = (u: number, v: number, back: number, p: Vector3) => {
        const x = x0 + (u - 0.5) * W + lean * v;
        const y = Y - 0.015 - v * len;
        const body = Math.sqrt(Math.max(0, (radiusAt(y) + 0.03) ** 2 - x * x));
        p.set(x, y, Math.max(body, zTop - 0.02 * v) + 0.012 - back);
      };
      const front = surface(4, 10, (u, v, p) => at(u, v, 0, p));
      const rear = flipped(surface(4, 10, (u, v, p) => at(u, v, 0.014, p)));
      const yEnd = Y - 0.015 - len;
      for (const g of [front, rear]) parts.push(paint(g, (_x, y) => stripes((y - yEnd) * 45 + 0.9)));
      for (let k = 0; k < 5; k++) {
        const f = new CylinderGeometry(0.005, 0.004, 0.03, 4);
        const x = x0 - W / 2 + (k + 0.5) * (W / 5) + lean;
        const body = Math.sqrt(Math.max(0, (radiusAt(yEnd) + 0.03) ** 2 - x * x));
        f.translate(x, yEnd - 0.014, Math.max(body, zTop - 0.02) + 0.005);
        parts.push(paint(f, RED));
      }
    }
    return { cloth: merge(parts) };
  },
};

/** A cape's colours: outside, lining, the edging, and its collar's fur and the fur's tips. */
interface CapeColors {
  outer: string;
  lining: string;
  edge: string;
  fur: string;
  tips: string;
}

const capeOf = (c: CapeColors): AccessoryDef => ({
  build(species) {
    const RED = c.outer, LINING = c.lining, GOLD = c.edge;
    // Hangs from the shoulders to just above the ground, round the back and sides, open at the front.
    const A = 1.95, TOP = 0.335, BOTTOM = Math.max(-0.215, clothingFit(species).groundRef);
    const at = (u: number, v: number, inset: number, p: Vector3) => {
      const a = Math.PI + (u * 2 - 1) * A;
      const y = TOP + (BOTTOM - TOP) * v;
      const r = radiusAt(TOP) + 0.035 + 0.12 * Math.pow(v, 1.2) + 0.012 * Math.sin(a * 9) * v - inset;
      p.set(Math.sin(a) * r, y, Math.cos(a) * r);
    };
    const outer = surface(48, 14, (u, v, p) => at(u, v, 0, p));
    const inner = flipped(surface(48, 14, (u, v, p) => at(u, v, 0.007, p)));
    const edge = (x: number, y: number, z: number) => y < BOTTOM + 0.035 || Math.abs(Math.atan2(x, z)) < Math.PI - A + 0.06;
    const parts = [paint(outer, (x, y, z) => (edge(x, y, z) ? GOLD : RED)), paint(inner, (x, y, z) => (edge(x, y, z) ? GOLD : LINING))];
    // Ermine collar: white fur with little black tips, round the back and over the shoulders.
    const arc = A * 2 + 0.5;
    const collar = new TorusGeometry(radiusAt(0.33) + 0.035, 0.048, 10, 44, arc);
    collar.rotateX(Math.PI / 2);
    collar.rotateY(Math.PI / 2 + arc / 2);
    collar.translate(0, 0.335, 0);
    fluffy(collar, 0.01, 50, 3.1);
    parts.push(paint(collar, (x, y, z) => (noise3(x * 60, y * 40, z * 60) > 0.72 && y > 0.345 ? c.tips : c.fur)));
    return { cloth: merge(parts) };
  },
});

const cape = capeOf({ outer: '#b01e3c', lining: '#7d1430', edge: '#e9b53a', fur: '#fbfaf5', tips: '#141218' });

/**
 * The Zombie King's cape (Phase 3.19.9), worn only by Survival's boss (not a player item): dark purple with a glowing green edge
 * and a collar of grey-violet fur with green tips.
 */
const kingCape = capeOf({ outer: '#2e1450', lining: '#170a26', edge: '#7dff4a', fur: '#5a4a6e', tips: '#8dff5a' });

const bandana: AccessoryDef = {
  build() {
    const RED = '#c8323a', DOT = '#fff4ec';
    const Y = 0.305;
    const dots = (x: number, y: number) => {
      const fx = (x * 38) % 1, fy = (y * 38 + 0.5 * Math.floor(x * 38)) % 1;
      return Math.hypot((fx + 1) % 1 - 0.5, (fy + 1) % 1 - 0.5) < 0.17 ? DOT : RED;
    };
    const knotBand = ring(Y, 0.01, 0.014, 6, 40);
    const at = (u: number, v: number, back: number, p: Vector3) => {
      const w = 0.175 * (1 - v);
      const x = (u * 2 - 1) * w;
      const y = Y + 0.005 - v * 0.16;
      p.set(x, y, Math.sqrt(Math.max(0, (radiusAt(y) + 0.012) ** 2 - x * x)) + 0.012 + 0.04 * v * v - back);
    };
    const front = surface(12, 8, (u, v, p) => at(u, v, 0, p));
    const rear = flipped(surface(12, 8, (u, v, p) => at(u, v, 0.006, p)));
    const knot = new SphereGeometry(0.03, 10, 8);
    knot.translate(0, Y, -(radiusAt(Y) + 0.02));
    const ends = [-1, 1].map((s) => {
      const e = new ConeGeometry(0.022, 0.07, 6);
      e.rotateZ(s * 2.6);
      e.translate(s * 0.03, Y - 0.03, -(radiusAt(Y) + 0.03));
      return paint(e, RED);
    });
    return { cloth: merge([paint(knotBand, RED), paint(front, dots), paint(rear, RED), paint(knot, RED), ...ends]) };
  },
};

const bowTie: AccessoryDef = {
  build() {
    const RED = '#d62839', DARK = '#a51b2a';
    const Y = 0.3, z0 = radiusAt(Y);
    const parts: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const wing = new ConeGeometry(0.045, 0.085, 12);
      wing.scale(1, 1, 0.45);
      wing.rotateZ(s * (Math.PI / 2)); // tip toward the knot
      wing.rotateY(-s * 0.18); // follow the curve of the body
      wing.translate(s * 0.05, Y, z0 + 0.012);
      parts.push(paint(wing, RED));
    }
    const knot = roundedBox(0.034, 0.036, 0.03, 0.4, 10);
    knot.translate(0, Y, z0 + 0.022);
    parts.push(paint(knot, DARK));
    return { cloth: merge(parts) };
  },
};

// --- Back -------------------------------------------------------------------------

/** Two straps from behind, round the sides, to the front of the body (a pack, a strapped present). */
function straps(color: string, yBack: number, yFront: number, radius: number): BufferGeometry[] {
  return [-1, 1].map((s) => {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const a = Math.PI - s * (0.35 + t * 2.2);
      const y = yBack + (yFront - yBack) * t;
      const r = radiusAt(y) + 0.012;
      pts.push(new Vector3(Math.sin(a) * r, y, Math.cos(a) * r));
    }
    return paint(new TubeGeometry(new CatmullRomCurve3(pts), 24, radius, 5), color);
  });
}

/**
 * The packs were designed on the Phase 3.8 mascot's back: centred 0.28 m up, its back 0.259 m
 * behind the axis. This moves (and scales) such a part onto the species' back.
 */
function onBack<T extends BufferGeometry>(g: T, fit: BackFit): T {
  g.translate(0, -0.28, 0.259);
  g.scale(fit.s, fit.s, fit.s);
  g.translate(0, fit.y, -fit.R(fit.y));
  return g;
}

/** A design height on the back → the species' height. */
const backY = (fit: BackFit, y: number) => fit.y + (y - 0.28) * fit.s;

const backpack: AccessoryDef = {
  build(species) {
    const fit = backFit(species);
    const BAG = '#f08c2a', POCKET = '#d9731b', STRAP = '#6b4b2a';
    const bag = roundedBox(0.3, 0.33, 0.15, 0.32);
    bag.rotateX(-0.14);
    bag.translate(0, 0.28, -0.318);
    const pocket = roundedBox(0.21, 0.13, 0.06, 0.35);
    pocket.rotateX(-0.14);
    pocket.translate(0, 0.21, -0.395);
    const flap = roundedBox(0.3, 0.06, 0.155, 0.4);
    flap.rotateX(-0.14);
    flap.translate(0, 0.43, -0.338);
    const pack = merge([paint(bag, BAG), paint(pocket, POCKET), paint(flap, POCKET)]);
    const parts = [onBack(pack, fit), ...straps(STRAP, backY(fit, 0.42), backY(fit, 0.18), 0.013 * Math.sqrt(fit.s))];
    return { cloth: merge(parts) };
  },
};

const giftSack: AccessoryDef = {
  build(species) {
    const fit = backFit(species);
    const SACK = '#a87445', PATCH = '#94653b', ROPE = '#e6b33a';
    // A big, rounded sack over the right shoulder, tied at the top.
    const sack = fluffy(new SphereGeometry(0.2, 22, 16), 0.012, 14, 0.9);
    sack.scale(1.05, 1.12, 0.85);
    const neck = new CylinderGeometry(0.055, 0.075, 0.07, 14, 1, true);
    neck.translate(0, 0.245, 0);
    // Ruffled opening above the tie.
    const ruffle = new CylinderGeometry(0.095, 0.05, 0.075, 18, 1, true);
    const rp = ruffle.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      if (rp.getY(i) <= 0) continue;
      const a = Math.atan2(rp.getX(i), rp.getZ(i));
      rp.setY(i, rp.getY(i) + 0.012 * Math.sin(a * 7));
    }
    ruffle.computeVertexNormals();
    ruffle.translate(0, 0.31, 0);
    const inside = flipped(new CylinderGeometry(0.088, 0.046, 0.072, 18, 1, true));
    inside.translate(0, 0.31, 0);
    const rope = new TorusGeometry(0.062, 0.014, 6, 18);
    rope.rotateX(Math.PI / 2);
    rope.translate(0, 0.262, 0);
    // A little present peeking out of the sack.
    const toy = roundedBox(0.075, 0.075, 0.075, 0.2, 8);
    toy.rotateY(0.5);
    toy.rotateZ(0.2);
    toy.translate(0.01, 0.335, 0);
    const parts = [
      paint(sack, (x, y, z) => (noise3(x * 20, y * 20, z * 20) > 0.55 ? PATCH : SACK)),
      paint(neck, SACK),
      paint(ruffle, SACK),
      paint(inside, PATCH),
      paint(rope, ROPE),
      paint(toy, (x, y) => (Math.abs(x - 0.01) < 0.012 || Math.abs(y - 0.335) < 0.012 ? '#d7263d' : '#2a9d4a')),
    ];
    const out = merge(parts);
    out.rotateZ(-0.35);
    out.rotateX(-0.2);
    out.translate(0.09, 0.34, -0.4);
    onBack(out, fit);
    out.computeBoundingBox();
    return { cloth: out };
  },
};

const present: AccessoryDef = {
  build(species) {
    const fit = backFit(species);
    const BOX = '#2a9d4a', RIBBON = '#d7263d';
    const S = 0.27;
    const box = roundedBox(S, S, S * 0.92, 0.14, 14);
    const r1 = roundedBox(0.05, S + 0.008, S * 0.92 + 0.008, 0.14, 10);
    const r2 = roundedBox(S + 0.008, S + 0.008, 0.05, 0.14, 10);
    const parts = [paint(box, BOX), paint(r1, RIBBON), paint(r2, RIBBON)];
    // Bow: two loops and a knot on top.
    for (const s of [-1, 1]) {
      const loop = new TorusGeometry(0.045, 0.014, 6, 16);
      loop.scale(1, 0.75, 1);
      loop.rotateY(s * 0.5);
      loop.rotateZ(s * 0.5);
      loop.translate(s * 0.038, S / 2 + 0.04, 0);
      parts.push(paint(loop, RIBBON));
    }
    const knot = new SphereGeometry(0.022, 8, 6);
    knot.translate(0, S / 2 + 0.018, 0);
    parts.push(paint(knot, RIBBON));
    const out = merge(parts);
    out.rotateX(-0.12);
    out.translate(0, 0.3, -0.382);
    onBack(out, fit);
    // Carried on red ribbon straps, like a backpack.
    return { cloth: merge([out, ...straps(RIBBON, backY(fit, 0.4), backY(fit, 0.17), 0.011 * Math.sqrt(fit.s))]) };
  },
};

export const CLOTHING = {
  none: null,
  'santa-suit': santaSuit,
  'elf-suit': elfSuit,
  scarf,
  cape,
  'king-cape': kingCape,
  bandana,
  'bow-tie': bowTie,
};

export const BACK = {
  none: null,
  backpack,
  'gift-sack': giftSack,
  present,
};
