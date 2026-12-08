import {
  BoxGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  IcosahedronGeometry,
  Matrix4,
  OctahedronGeometry,
  Shape,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type ColorRepresentation,
} from 'three';
import { ANIM, basis, HALO, phaseAt, place, rng, type DecorBuilder, type DecorLayer } from './decorBatch';

/**
 * Procedural low-poly Christmas decorations (Phase 3.9). Every function bakes its parts into a
 * DecorBuilder (merged, static meshes); nothing here keeps per-object state.
 * Proportions follow the player characters (≈1.25 m tall) and the town's flat-shaded low-poly style.
 *
 * Phase 3.9.3: bulbs, stars and the main tree's baubles are tagged for GPU animation (each bulb
 * on its own phase) and register glow sprites for the evening (atmosphere/glowFx.ts).
 *
 * Phase 3.9.5 (visual pass): layered, drooping tree tiers with snow lying on the branch tips and
 * evenly spaced ornaments; a smoother sleigh (rounded, bevelled sides, gold scrollwork, curled
 * runners, a velvet seat); presents with a lid, raised ribbons and a proper bow (loops and tails);
 * bushier garlands and wreaths (needle tufts, berries) hung flush on the wall from a ribbon.
 * The snowmen moved to snowmen/ (interactive).
 */

// --- Palette ------------------------------------------------------------------------------
export const C = {
  snow: '#f4f8fc',
  snowShade: '#dde7f1',
  coal: '#1c1c22',
  carrot: '#f07a1e',
  twig: '#5b3a22',
  trunk: '#5a3820',
  red: '#d42436',
  darkRed: '#9c1426',
  gold: '#f0b53a',
  blue: '#2f6fdb',
  silver: '#d4dbe3',
  green: '#22784a',
  white: '#ffffff',
  purple: '#7b4fd6',
};
const GREENS = ['#1d6b3b', '#22784a', '#1a5e35', '#2a8550', '#1f7041'];
/** Inner, shaded needles (the upper slope of a tier) and the brighter branch tips. */
const GREENS_DEEP = ['#15502f', '#185a35', '#1b6139'];
const GREENS_TIP = ['#26804b', '#2c8a52', '#2a8550', '#23794a'];
const ORNAMENTS = [C.red, C.gold, C.blue, C.silver, '#c4357e'];
export const BULBS = ['#ff3b3b', '#ffd23b', '#2fe05a', '#3b8bff'];
export const WARM_BULBS = ['#ffe6a8', '#ffdc8a'];
export const RED_GREEN_BULBS = ['#ff3b3b', '#2fe05a'];

// --- Shared template geometries (created once, baked into merged meshes) -------------------
const geo = {
  ball: new IcosahedronGeometry(1, 1),
  ball0: new IcosahedronGeometry(1, 0),
  bulb: new OctahedronGeometry(1, 0),
  /** Light-string bulb: a 6-triangle downward-pointing pyramid. */
  minibulb: new ConeGeometry(1, 1, 3).rotateX(Math.PI),
  box: new BoxGeometry(1, 1, 1),
  cyl6: new CylinderGeometry(1, 1, 1, 6),
  cyl8: new CylinderGeometry(1, 1, 1, 8),
  cone6: new ConeGeometry(1, 1, 6),
  cone8: new ConeGeometry(1, 1, 8),
  ring: new TorusGeometry(1, 0.32, 4, 10),
  wreath: new TorusGeometry(1, 0.34, 5, 14),
  /** Ribbon loop of a bow (36 triangles). */
  loop: new TorusGeometry(1, 0.3, 3, 6),
};

const UP = new Vector3(0, 1, 0);
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const pick = <T>(list: readonly T[], rand: () => number): T => list[Math.floor(rand() * list.length)];

/** Local→world helper for one object: position + yaw. */
class Frame {
  readonly m: Matrix4;
  constructor(x: number, y: number, z: number, yaw: number, readonly scale = 1) {
    this.m = place(x, y, z, yaw, scale);
  }
  /** World matrix of a part at local (x, y, z), with yaw/roll and non-uniform scale. */
  part(x: number, y: number, z: number, sx: number, sy = sx, sz = sx, yaw = 0, rx = 0, rz = 0): Matrix4 {
    return this.m.clone().multiply(place(x, y, z, yaw, sx, sy, sz, rx, rz));
  }
  point(x: number, y: number, z: number): Vector3 {
    return v(x, y, z).applyMatrix4(this.m);
  }
}

// --- Christmas trees ----------------------------------------------------------------------

interface Tier { r: number; y: number; h: number }

/** Radius of the tree's outer surface at height y (max over tiers), for lights and ornaments. */
function envelope(tiers: Tier[], y: number): number {
  let r = 0;
  for (const t of tiers) {
    if (y < t.y - 0.25 || y > t.y + t.h) continue;
    r = Math.max(r, t.r * Math.min(1, (t.y + t.h - y) / t.h));
  }
  return r;
}

/**
 * One tier: a shaded upper slope and a band of drooping branch tips of varied length, with snow
 * lying on top of some tips (a slightly raised white cap that follows the branch) and a dark
 * underside. Returns the branch-tip positions (world) for ornaments.
 */
function addTier(b: DecorBuilder, f: Frame, t: Tier, segs: number, rand: () => number, snowChance: number, layer: DecorLayer): Vector3[] {
  const s = Math.min(1, t.r / 2);
  const apex = f.point(0, t.y + t.h, 0);
  const rot = rand() * Math.PI;
  const mid: Vector3[] = [], rim: Vector3[] = [], tips: Vector3[] = [];
  const n = segs * 2;
  for (let k = 0; k < n; k++) {
    const tip = k % 2 === 0;
    const a = rot + (k / n) * Math.PI * 2 + (tip ? (rand() - 0.5) * (0.5 / segs) : 0);
    const rm = t.r * 0.52 * (tip ? 1 : 0.93);
    mid.push(f.point(Math.cos(a) * rm, t.y + t.h * 0.46, Math.sin(a) * rm));
    const rr = t.r * (tip ? 0.94 + rand() * 0.12 : 0.74);
    const p = f.point(Math.cos(a) * rr, t.y + (tip ? -(0.15 + rand() * 0.12) * s : 0.1 * s), Math.sin(a) * rr);
    rim.push(p);
    if (tip) tips.push(p);
  }
  const centre = f.point(0, t.y + t.h * 0.5, 0);
  const out = new Vector3();
  const o = { mat: 'matte' as const, layer, shadow: true };
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    out.copy(mid[k]).add(mid[k2]).multiplyScalar(0.5).sub(centre).setY(0).normalize().addScaledVector(UP, 0.6);
    b.triFacing(apex, mid[k], mid[k2], out, pick(GREENS_DEEP, rand), o);
    // Lower band: the drooping tip (k even) and the notch beside it.
    b.triFacing(mid[k], rim[k], rim[k2], out, pick(k % 2 === 0 ? GREENS_TIP : GREENS, rand), o);
    b.triFacing(mid[k], rim[k2], mid[k2], out, pick(GREENS, rand), o);
  }
  // Snow lying on the branch tips: a white cap over the outer part of the tip, following its slope.
  const lift = new Vector3(0, 0.025 + 0.02 * s, 0);
  for (let k = 0; k < n; k += 2) {
    if (rand() >= snowChance) continue;
    const prev = rim[(k - 1 + n) % n], next = rim[(k + 1) % n];
    const root = mid[k].clone().lerp(rim[k], 0.3 + rand() * 0.15).add(lift);
    const left = rim[k].clone().lerp(prev, 0.42).add(lift);
    const right = rim[k].clone().lerp(next, 0.42).add(lift);
    const tip = rim[k].clone().add(lift).addScaledVector(UP, -0.01);
    const color = rand() < 0.7 ? C.snow : '#e6eef6';
    const so = { mat: 'matte' as const, layer };
    b.triFacing(root, left, tip, UP, color, so);
    b.triFacing(root, tip, right, UP, color, so);
  }
  // Underside (seen when standing close).
  const under = f.point(0, t.y + 0.25 * s, 0);
  const down = v(0, -1, 0);
  for (let k = 0; k < n; k++) b.triFacing(under, rim[k], rim[(k + 1) % n], down, '#123f25', { ...o, shadow: false });
  return tips;
}

/**
 * Ornaments spread evenly: candidates are taken in order and kept only if no ornament is closer
 * than `minD`; each one takes a colour none of its close neighbours has.
 */
function spreadOrnaments(candidates: Vector3[], minD: number, max: number, rand: () => number): { p: Vector3; color: string }[] {
  const kept: { p: Vector3; color: string }[] = [];
  const min2 = minD * minD, near2 = (minD * 1.8) ** 2;
  for (const p of candidates) {
    if (kept.length >= max) break;
    if (kept.some((k) => k.p.distanceToSquared(p) < min2)) continue;
    const used = new Set(kept.filter((k) => k.p.distanceToSquared(p) < near2).map((k) => k.color));
    const start = Math.floor(rand() * ORNAMENTS.length);
    let color = ORNAMENTS[start];
    for (let i = 0; i < ORNAMENTS.length; i++) {
      const c = ORNAMENTS[(start + i) % ORNAMENTS.length];
      if (!used.has(c)) { color = c; break; }
    }
    kept.push({ p, color });
  }
  return kept;
}

/**
 * Bauble: smooth (80 triangles, with a gold cap) for the big tree's branch tips, faceted (20) elsewhere.
 * `shimmer`: the main tree's baubles slowly brighten and dim (ornament material).
 */
function addOrnament(b: DecorBuilder, p: Vector3, r: number, color: ColorRepresentation, layer: DecorLayer, smooth = false, shimmer = false): void {
  const o = shimmer ? { mat: 'ornament' as const, layer, anim: { phase: phaseAt(p.x, p.y, p.z), kind: ANIM.shimmer } } : { mat: 'shiny' as const, layer };
  b.add(smooth ? geo.ball : geo.ball0, place(p.x, p.y, p.z, 0, r), color, o);
  if (smooth) b.add(geo.cone6, place(p.x, p.y + r * 1.02, p.z, 0, r * 0.3, r * 0.3, r * 0.3), C.gold, { mat: 'shiny', layer: 'detail' });
}

/** Glowing bulb, twinkling on its own phase, with an evening halo (`halo`: its diameter in m). */
function addBulb(b: DecorBuilder, p: Vector3, r: number, color: ColorRepresentation, layer: DecorLayer, mini = false, halo = r * 8): void {
  const phase = phaseAt(p.x, p.y, p.z);
  b.add(mini ? geo.minibulb : geo.bulb, place(p.x, p.y, p.z, mini ? p.x * 1.7 + p.z : 0, r * 0.8, r * (mini ? 1.5 : 1), r * 0.8), color, {
    mat: 'glow', layer, anim: { phase, kind: ANIM.twinkle },
  });
  if (halo > 0) b.halo(p, color, halo, HALO.bulb, layer, phase);
}

/** Five-pointed star in the XY plane of `f` at height y (glowing gold), facing local +Z. */
function addStar(b: DecorBuilder, f: Frame, y: number, R: number, layer: DecorLayer): void {
  const depth = R * 0.24;
  const front = f.point(0, y, depth), back = f.point(0, y, -depth);
  const rim: Vector3[] = [];
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (k / 10) * Math.PI * 2;
    const r = k % 2 === 0 ? R : R * 0.42;
    rim.push(f.point(Math.cos(a) * r, y + Math.sin(a) * r, 0));
  }
  const fz = v(0, 0, 1).transformDirection(f.m), bz = fz.clone().negate();
  const anim = { phase: phaseAt(front.x, y, front.z), kind: ANIM.star };
  for (let k = 0; k < 10; k++) {
    const k2 = (k + 1) % 10;
    const shade = k % 2 === 0 ? '#ffd84a' : '#ffc21f';
    b.triFacing(front, rim[k], rim[k2], fz, shade, { mat: 'glow', layer, anim });
    b.triFacing(back, rim[k], rim[k2], bz, shade, { mat: 'glow', layer, anim });
  }
  b.halo(f.point(0, y, 0), '#ffcf5a', R * 5.5, HALO.star, layer, anim.phase);
}

// --- Presents -----------------------------------------------------------------------------

/**
 * Wrapped present: box with a slightly wider lid, two raised ribbon bands, and a bow (two loops,
 * a knot and two tails lying on the lid). (x, y, z) is the centre of the bottom face.
 */
export function addGift(
  b: DecorBuilder, x: number, y: number, z: number, yaw: number,
  w: number, h: number, d: number, color: ColorRepresentation, ribbon: ColorRepresentation, layer: DecorLayer = 'core',
): void {
  const f = new Frame(x, y, z, yaw);
  const lid = Math.min(0.1, h * 0.22);
  const bodyH = h - lid * 0.55;
  const side = new Color(color).multiplyScalar(0.84);
  b.add(geo.box, f.part(0, bodyH / 2, 0, w, bodyH, d), color, { mat: 'matte', layer, shadow: h > 0.35 });
  b.add(geo.box, f.part(0, h - lid / 2, 0, w + 0.035, lid, d + 0.035), (_c, n) => (n.y > 0.5 ? color : side), { mat: 'matte', layer });
  const rw = Math.min(0.085, Math.min(w, d) * 0.17);
  b.add(geo.box, f.part(0, h / 2 + 0.004, 0, w + 0.05, h + 0.012, rw), ribbon, { mat: 'shiny', layer });
  b.add(geo.box, f.part(0, h / 2 + 0.004, 0, rw, h + 0.012, d + 0.05), ribbon, { mat: 'shiny', layer });
  const s = Math.min(w, d) * 0.3;
  const top = h + 0.012;
  const bow = { mat: 'shiny' as const, layer: 'detail' as const };
  for (const sd of [-1, 1]) {
    b.add(geo.loop, f.part(sd * s * 0.58, top + s * 0.36, 0, s * 0.6, s * 0.42, s * 1.1, 0, 0, sd * -0.55), ribbon, bow);
    b.add(geo.box, f.part(sd * s * 0.42, top + 0.006, s * 0.55, rw * 0.8, 0.012, s * 1.15, sd * 0.45), ribbon, bow);
  }
  b.add(geo.ball0, f.part(0, top + s * 0.16, 0, s * 0.24), ribbon, bow);
}

/** Wrapping paper and ribbon pairs. */
const GIFT_COLORS: [ColorRepresentation, ColorRepresentation][] = [
  [C.red, C.gold], ['#2a9d5b', '#f4f1e8'], [C.blue, C.silver], [C.gold, C.red], [C.purple, C.gold], ['#f4f1e8', C.red],
  ['#1f7a8c', C.gold], [C.darkRed, '#f4f1e8'], ['#e0558c', '#ffffff'], ['#1d5e3a', C.gold],
];

/** A small pile of presents around (x, z): `count` boxes, deterministic for `seed`. */
export function addGiftPile(b: DecorBuilder, x: number, y: number, z: number, count: number, seed: number, layer: DecorLayer = 'core', spread = 0.7): void {
  const rand = rng(seed);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2, r = i === 0 ? 0 : spread * (0.6 + rand() * 0.4);
    const w = 0.35 + rand() * 0.3, h = 0.25 + rand() * 0.3, d = 0.3 + rand() * 0.3;
    const [c, rb] = GIFT_COLORS[Math.floor(rand() * GIFT_COLORS.length)];
    addGift(b, x + Math.cos(a) * r, y, z + Math.sin(a) * r, rand() * Math.PI, w, h, d, c, rb, layer);
  }
}

// --- Trees --------------------------------------------------------------------------------

/** The town's main Christmas tree (≈11 m) with ornaments, lights, tinsel, star, snow mound and presents. */
export function addBigTree(b: DecorBuilder, x: number, y: number, z: number, faceYaw: number): void {
  const rand = rng(2026);
  const f = new Frame(x, y, z, faceYaw);
  // Snow mound under the tree: irregular rim slightly below the ground (no z-fighting).
  const mound = f.point(0, 0.16, 0);
  const rim: Vector3[] = [], mid: Vector3[] = [];
  const N = 20;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const r = 5.4 + Math.sin(a * 3) * 0.35 + rand() * 0.3;
    rim.push(f.point(Math.cos(a) * r, -0.03, Math.sin(a) * r));
    mid.push(f.point(Math.cos(a) * r * 0.62, 0.11, Math.sin(a) * r * 0.62));
  }
  for (let k = 0; k < N; k++) {
    const k2 = (k + 1) % N;
    b.triFacing(mound, mid[k], mid[k2], UP, C.snow, { mat: 'snow' });
    b.quadFacing(mid[k], rim[k], rim[k2], mid[k2], UP, C.snow, { mat: 'snow' });
  }
  // Trunk.
  b.add(geo.cyl8, f.part(0, 0.75, 0, 0.5, 1.5, 0.5), C.trunk, { mat: 'matte', shadow: true });
  // Tiers: seven overlapping layers, each drooping over the next.
  const tiers: Tier[] = [
    { r: 4.4, y: 1.0, h: 3.0 },
    { r: 3.85, y: 2.35, h: 2.9 },
    { r: 3.3, y: 3.6, h: 2.75 },
    { r: 2.75, y: 4.8, h: 2.55 },
    { r: 2.15, y: 5.95, h: 2.35 },
    { r: 1.55, y: 7.0, h: 2.15 },
    { r: 0.95, y: 8.05, h: 2.0 },
  ];
  const tips: Vector3[] = [];
  tiers.forEach((t, i) => tips.push(...addTier(b, f, t, 15 - i, rand, 0.5 + i * 0.04, 'core')));
  // Ornaments: hanging under branch tips first, then on the tier surfaces; evenly spaced, colours mixed.
  const candidates: Vector3[] = [];
  for (const p of tips) if (rand() < 0.8) candidates.push(p.clone().add(v(0, -0.24, 0)));
  for (let i = 0; i < 260; i++) {
    const hy = 1.4 + rand() * 7.6, a = rand() * Math.PI * 2;
    const r = envelope(tiers, hy) + 0.1;
    if (r > 0.3) candidates.push(f.point(Math.cos(a) * r, hy, Math.sin(a) * r));
  }
  for (const o of spreadOrnaments(candidates, 0.8, 72, rand)) {
    addOrnament(b, o.p, 0.19 + rand() * 0.07, o.color, 'core', true, true);
  }
  // Light spiral and gold tinsel (offset half a turn).
  const turns = 5.5, y0 = 1.35, y1 = 9.6, bulbs = 120;
  for (let i = 0; i < bulbs; i++) {
    const u = i / (bulbs - 1), hy = y0 + (y1 - y0) * u, a = u * turns * Math.PI * 2;
    const r = envelope(tiers, hy) * 0.92 + 0.1;
    addBulb(b, f.point(Math.cos(a) * r, hy, Math.sin(a) * r), 0.12, BULBS[i % BULBS.length], 'core', false, 0.95);
  }
  // Sparkles: brief glints on the branch tips (Medium/High).
  for (let i = 0; i < 36; i++) {
    const hy = 1.4 + rand() * 8.4, a = rand() * Math.PI * 2;
    const r = envelope(tiers, hy) + 0.08;
    b.halo(f.point(Math.cos(a) * r, hy, Math.sin(a) * r), '#fff4d6', 0.9 + rand() * 0.5, HALO.sparkle, 'detail', rand());
  }
  const pts: Vector3[] = [];
  for (let i = 0; i <= 90; i++) {
    const u = i / 90, hy = y0 + 0.3 + (y1 - y0 - 0.6) * u, a = u * turns * Math.PI * 2 + Math.PI;
    const r = envelope(tiers, hy) * 0.9 + 0.06;
    pts.push(v(Math.cos(a) * r, hy, Math.sin(a) * r));
  }
  const tinsel = new TubeGeometry(new CatmullRomCurve3(pts), 120, 0.05, 3, false);
  b.add(tinsel, f.m, C.gold, { mat: 'shiny', layer: 'detail' });
  tinsel.dispose();
  // Star on top, facing the town.
  addStar(b, f, 10.55, 0.78, 'core');
  b.add(geo.cyl6, f.part(0, 9.95, 0, 0.09, 0.5, 0.09), C.gold, { mat: 'shiny' });
  // Presents around the base, mostly on the street side (local +Z).
  for (let i = 0; i < 16; i++) {
    const a = Math.PI / 2 + (rand() - 0.5) * Math.PI * 1.7;
    const r = 3.0 + rand() * 1.9;
    const w = 0.45 + rand() * 0.5, h = 0.35 + rand() * 0.45, d = 0.4 + rand() * 0.45;
    const [c, rb] = GIFT_COLORS[i % GIFT_COLORS.length];
    const p = f.point(Math.cos(a) * r, 0, Math.sin(a) * r);
    const groundY = 0.13 * Math.max(0, 1 - r / 5.6);
    addGift(b, p.x, y + groundY - 0.02, p.z, rand() * Math.PI, w, h, d, c, rb, 'core');
    if (i % 4 === 0) {
      const [c2, rb2] = GIFT_COLORS[(i + 3) % GIFT_COLORS.length];
      addGift(b, p.x, y + groundY + h - 0.02, p.z, rand() * Math.PI, w * 0.6, h * 0.6, d * 0.6, c2, rb2, 'core');
    }
  }
}

/** Small decorated Christmas tree (`height` ≈ 1.6–3 m). */
export function addSmallTree(b: DecorBuilder, x: number, y: number, z: number, height: number, seed: number, layer: DecorLayer = 'core'): void {
  const rand = rng(seed);
  const s = height / 3;
  const f = new Frame(x, y, z, rand() * Math.PI);
  b.add(geo.cyl6, f.part(0, 0.3 * s, 0, 0.16 * s, 0.6 * s, 0.16 * s), C.trunk, { mat: 'matte', layer, shadow: true });
  const tiers: Tier[] = [
    { r: 1.25 * s, y: 0.45 * s, h: 1.3 * s },
    { r: 1.0 * s, y: 0.95 * s, h: 1.2 * s },
    { r: 0.74 * s, y: 1.45 * s, h: 1.05 * s },
    { r: 0.46 * s, y: 1.95 * s, h: 0.95 * s },
  ];
  tiers.forEach((t, i) => addTier(b, f, t, 8 - i, rand, 0.55, layer));
  const candidates: Vector3[] = [];
  for (let i = 0; i < 60; i++) {
    const hy = (0.6 + rand() * 1.9) * s, a = rand() * Math.PI * 2, r = envelope(tiers, hy) + 0.05 * s;
    candidates.push(f.point(Math.cos(a) * r, hy, Math.sin(a) * r));
  }
  for (const o of spreadOrnaments(candidates, 0.42 * s + 0.1, 9, rand)) addOrnament(b, o.p, 0.09 * s + 0.03, o.color, layer);
  for (let i = 0; i < 12; i++) {
    const u = i / 11, hy = (0.55 + 2.0 * u) * s, a = u * Math.PI * 2 * 2.5 + 0.5;
    const r = envelope(tiers, hy) * 0.95 + 0.04;
    addBulb(b, f.point(Math.cos(a) * r, hy, Math.sin(a) * r), 0.07 * s + 0.03, BULBS[i % BULBS.length], layer);
  }
  addStar(b, f, 2.95 * s, 0.22 * s + 0.06, layer);
}

// --- Santa's sleigh -----------------------------------------------------------------------

/** Spiral (gold scroll) in the XY plane around (cx, cy), at depth z. */
function scroll(cx: number, cy: number, z: number, r: number, turns: number, flip: number): Vector3[] {
  const pts: Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24, a = flip * u * turns * Math.PI * 2;
    const rr = r * (0.25 + 0.75 * u);
    pts.push(v(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, z));
  }
  return pts;
}

/** Decorative sleigh (≈3 m long) facing local +X, with presents and a gift sack. */
export function addSleigh(b: DecorBuilder, x: number, y: number, z: number, yaw: number): void {
  const f = new Frame(x, y, z, yaw);
  const RED = '#c8102e', RED_IN = '#8e0c20', GOLD = '#e2a823', VELVET = '#a3142c';
  // Side panels: a smoothed profile with a curled front, extruded with rounded (bevelled) edges.
  const corners = [
    [-1.35, 0.4], [-1.36, 0.98], [-1.24, 1.12], [-0.6, 1.0], [-0.1, 0.92], [0.45, 0.94], [0.85, 1.08],
    [1.1, 1.32], [1.32, 1.47], [1.5, 1.38], [1.47, 1.2], [1.28, 1.0], [1.06, 0.62], [0.8, 0.4],
  ];
  const curve = new CatmullRomCurve3(corners.map(([px, py]) => v(px, py, 0)), true, 'catmullrom', 0.35);
  const outline = curve.getPoints(44);
  const shape = new Shape(outline.map((p) => new Vector2(p.x, p.y)));
  const side = new ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 1, curveSegments: 4 });
  for (const zz of [0.57, -0.63]) {
    b.add(side, f.part(0, 0, zz, 1), (_c, n) => (Math.abs(n.z) > 0.5 ? RED : RED_IN), { mat: 'matte', shadow: true });
  }
  side.dispose();
  // Floor, seat with a velvet cushion, backrest with a rolled top, dashboard.
  b.add(geo.box, f.part(-0.25, 0.43, 0, 2.15, 0.08, 1.12), RED_IN, { mat: 'matte', shadow: true });
  b.add(geo.box, f.part(0.25, 0.62, 0, 0.62, 0.32, 1.12), RED_IN);
  b.add(geo.box, f.part(0.27, 0.82, 0, 0.6, 0.1, 1.06), VELVET);
  b.add(geo.cyl8, f.part(0.27, 0.86, 0, 0.05, 1.04, 0.05, 0, Math.PI / 2), GOLD, { mat: 'shiny', layer: 'detail' });
  b.add(geo.box, f.part(-0.08, 0.86, 0, 0.1, 0.62, 1.12), RED, { mat: 'matte', shadow: true });
  b.add(geo.cyl8, f.part(-0.08, 1.18, 0, 0.075, 1.14, 0.075, 0, Math.PI / 2), RED);
  b.add(geo.box, f.part(0.98, 0.78, 0, 0.1, 0.7, 1.12, 0, 0, -0.5), RED, { mat: 'matte', shadow: true });
  // Gold trim along the top edge (back to the front curl) and the lower edge, on both sides.
  const top = curve.getPoints(60).filter((p) => p.y > 0.9 && p.x < 1.45 && !(p.x > 1.2 && p.y < 1.25));
  top.sort((p, q) => p.x - q.x);
  const lower = outline.filter((p) => p.y < 0.66 && p.x > -1.3).sort((p, q) => p.x - q.x);
  const trimTop = new TubeGeometry(new CatmullRomCurve3(top.map((p) => p.clone().setY(p.y + 0.02))), 36, 0.035, 4, false);
  const trimLow = new TubeGeometry(new CatmullRomCurve3(lower), 16, 0.025, 3, false);
  for (const zz of [0.68, -0.68]) {
    b.add(trimTop, f.part(0, 0, zz, 1), GOLD, { mat: 'shiny' });
    b.add(trimLow, f.part(0, 0, zz, 1), GOLD, { mat: 'shiny', layer: 'detail' });
  }
  trimTop.dispose();
  trimLow.dispose();
  // Gold scrollwork on the sides: two spirals each and a curl on the front.
  for (const zz of [0.69, -0.69]) {
    for (const [cx, cy, r, turns, flip] of [[0.15, 0.68, 0.16, 1.6, 1], [-0.75, 0.7, 0.13, 1.5, -1], [1.32, 1.3, 0.09, 1.3, 1]] as const) {
      const sc = new TubeGeometry(new CatmullRomCurve3(scroll(cx, cy, zz, r, turns, flip)), 20, 0.017, 3, false);
      b.add(sc, f.m, GOLD, { mat: 'shiny', layer: 'detail' });
      sc.dispose();
    }
  }
  // Runners: curling up at the front into a loop, with struts and a cross bar.
  const runPts = [
    v(-1.62, 0.1, 0), v(-1.5, 0.03, 0), v(-1.1, 0.02, 0), v(0.7, 0.02, 0), v(1.28, 0.08, 0), v(1.6, 0.36, 0),
    v(1.68, 0.64, 0), v(1.56, 0.84, 0), v(1.38, 0.82, 0), v(1.32, 0.66, 0), v(1.44, 0.56, 0), v(1.54, 0.62, 0),
  ];
  const runner = new TubeGeometry(new CatmullRomCurve3(runPts), 44, 0.055, 5, false);
  for (const zz of [0.56, -0.56]) {
    b.add(runner, f.part(0, 0, zz, 1), GOLD, { mat: 'shiny', shadow: true });
    for (const [sx, lean] of [[-0.95, 0.12], [-0.1, 0], [0.62, -0.15]]) b.add(geo.cyl6, f.part(sx, 0.23, zz, 0.035, 0.4, 0.035, 0, 0, lean), GOLD, { mat: 'shiny' });
  }
  runner.dispose();
  b.add(geo.cyl6, f.part(1.27, 0.08, 0, 0.035, 1.12, 0.035, 0, Math.PI / 2), GOLD, { mat: 'shiny' });
  // Cargo: gift sack and presents behind the seat.
  b.add(geo.ball, f.part(-0.78, 1.05, 0.12, 0.45, 0.58, 0.42, 0.4), '#7a4a28', { mat: 'matte', shadow: true });
  b.add(geo.ring, f.part(-0.82, 1.58, 0.12, 0.13, 0.13, 0.13, 0, Math.PI / 2), C.gold, { mat: 'shiny' });
  b.add(geo.cone6, f.part(-0.82, 1.72, 0.12, 0.16, 0.24, 0.16, 0.3), '#7a4a28');
  const fy = 0.47;
  const gifts: [number, number, number, number, number, number, number][] = [
    [-1.05, -0.32, 0.5, 0.5, 0.42, 0.2, 0], [-0.4, -0.3, 0.42, 0.62, 0.4, 0.6, 1], [-0.38, 0.33, 0.38, 0.38, 0.36, 1.1, 2], [-1.1, 0.35, 0.3, 0.7, 0.32, 0.4, 3],
  ];
  for (const [gx, gz, w, h, d, ry, ci] of gifts) {
    const p = f.point(gx, fy, gz);
    const [c, rb] = GIFT_COLORS[(ci * 2 + 1) % GIFT_COLORS.length];
    addGift(b, p.x, p.y, p.z, yaw + ry, w, h, d, c, rb, 'core');
  }
}

// --- House decorations --------------------------------------------------------------------

/** Needle tufts along a curve (bushy garlands): small flattened octahedra, every `step` m. */
function addTufts(b: DecorBuilder, curve: CatmullRomCurve3, step: number, size: number, seed: number, layer: DecorLayer): void {
  const rand = rng(seed);
  const len = curve.getLength();
  for (let s = step * 0.5; s < len; s += step) {
    const p = curve.getPointAt(s / len);
    b.add(geo.bulb, place(p.x + (rand() - 0.5) * size * 0.5, p.y + (rand() - 0.5) * size * 0.5, p.z + (rand() - 0.5) * size * 0.5,
      rand() * Math.PI * 2, size, size * 0.38, size * 0.55, (rand() - 0.5) * 1.6, (rand() - 0.5) * 1.6), pick(GREENS, rand), { mat: 'matte', layer });
  }
}

/**
 * Wreath hung on a wall at `p` (the wall's surface), facing `out` (horizontal): a bushy ring of
 * needle tufts with berries and baubles, a bow at the bottom, and a ribbon up to a little gold nail.
 * Its back rests on the wall.
 */
export function addWreath(b: DecorBuilder, p: Vector3, out: Vector3, size = 0.36): void {
  const z = out.clone().setY(0).normalize();
  const x = new Vector3().crossVectors(UP, z).normalize();
  const depth = 0.34 * 0.8 * size;
  const m = basis(p.clone().addScaledVector(z, depth + 0.012), x, UP, z, size);
  const rand = rng(Math.round(p.x * 31 + p.z * 17));
  const at = (lx: number, ly: number, lz: number) => new Vector3(lx, ly, lz).applyMatrix4(m);
  b.add(geo.wreath, m.clone().multiply(place(0, 0, 0, 0, 1, 1, 0.8)), () => pick(GREENS, rand), { mat: 'matte' });
  // Needle tufts around the ring.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rand() * 0.2;
    const r = 1 + (rand() - 0.5) * 0.3;
    b.add(geo.bulb, m.clone().multiply(place(Math.cos(a) * r, Math.sin(a) * r, 0.1 + rand() * 0.12, 0, 0.34, 0.13, 0.2, 0, a + Math.PI / 2 + (rand() - 0.5) * 0.8)),
      pick(GREENS, rand), { mat: 'matte', layer: 'detail' });
  }
  // Berry clusters and a few baubles.
  for (const a of [0.7, 2.3, 3.9, 5.4]) {
    for (let k = 0; k < 3; k++) {
      const q = at(Math.cos(a + k * 0.12) * (0.95 + k * 0.08), Math.sin(a + k * 0.12) * (0.95 + k * 0.08), 0.33);
      b.add(geo.bulb, place(q.x, q.y, q.z, 0, size * 0.085), '#c8102e', { mat: 'shiny', layer: 'detail' });
    }
  }
  for (const a of [1.5, 3.1, 4.6, 6.0]) {
    const q = at(Math.cos(a), Math.sin(a), 0.34);
    b.add(geo.bulb, place(q.x, q.y, q.z, 0, size * 0.12), C.gold, { mat: 'shiny', layer: 'detail' });
  }
  // Hung from a nail by a ribbon.
  const nail = at(0, 1.75, -0.6);
  const top = at(0, 1.1, -0.2);
  const rib = top.clone().lerp(nail, 0.5);
  b.add(geo.box, basis(rib, x, nail.clone().sub(top).normalize(), z, 1).multiply(place(0, 0, 0, 0, size * 0.16, top.distanceTo(nail), 0.012)), C.red, { mat: 'shiny', layer: 'detail' });
  b.add(geo.bulb, place(nail.x, nail.y, nail.z, 0, size * 0.06), C.gold, { mat: 'shiny', layer: 'detail' });
  addBow(b, at(0, -1.05, 0.3), z, size * 0.9);
}

/** Ribbon bow at `p`, facing `out`: two loops, a knot and two tails. */
export function addBow(b: DecorBuilder, p: Vector3, out: Vector3, size = 0.3, color: ColorRepresentation = C.red, layer: DecorLayer = 'core'): void {
  const z = out.clone().setY(0).normalize();
  const x = new Vector3().crossVectors(UP, z).normalize();
  const m = basis(p, x, UP, z, size);
  const o = { mat: 'shiny' as const, layer };
  for (const s of [-1, 1]) {
    b.add(geo.loop, m.clone().multiply(place(s * 0.4, 0.1, 0, 0, 0.4, 0.27, 0.5, 0, s * -0.4)), color, o);
    b.add(geo.box, m.clone().multiply(place(s * 0.15, -0.44, 0, 0, 0.13, 0.66, 0.04, 0, s * 0.28)), color, o);
  }
  b.add(geo.bulb, m.clone().multiply(place(0, 0.05, 0.03, 0, 0.17)), color, o);
}

/**
 * String of lights along an edge (a→b), hanging just outside it (`out`) and gently sagging
 * between hooks. Bulbs are unlit glowing material; the wire is a thin dark line (detail layer).
 */
export function addLightString(b: DecorBuilder, a: Vector3, c: Vector3, out: Vector3, colors: readonly string[], start = 0, layer: DecorLayer = 'core'): number {
  const len = a.distanceTo(c);
  const count = Math.max(2, Math.round(len / 0.5));
  const pts: Vector3[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const sag = Math.sin((t * count * Math.PI) / 2) ** 2 * 0.07;
    pts.push(a.clone().lerp(c, t).addScaledVector(out, 0.07).add(new Vector3(0, -0.1 - sag, 0)));
  }
  pts.forEach((p, i) => addBulb(b, p.clone().add(new Vector3(0, -0.07, 0)), 0.085, colors[(start + i) % colors.length], layer, true));
  const wire = new TubeGeometry(new CatmullRomCurve3(pts), count, 0.014, 3, false);
  b.add(wire, new Matrix4(), '#1d3b25', { mat: 'matte', layer: 'detail' });
  wire.dispose();
  return start + pts.length;
}

/**
 * Evergreen garland swags along an edge (a→b): hooked right under the edge, dipping between the
 * hooks, bushy with needle tufts, a few baubles at the bottom of each swag, bows at the hooks.
 */
export function addGarland(b: DecorBuilder, a: Vector3, c: Vector3, out: Vector3, swag = 1.4, bows = true, layer: DecorLayer = 'core'): void {
  const len = a.distanceTo(c);
  const n = Math.max(1, Math.round(len / swag));
  const rand = rng(Math.round(a.x * 13 + a.z * 7));
  const pts: Vector3[] = [];
  const per = 6;
  for (let i = 0; i <= n * per; i++) {
    const t = i / (n * per);
    const dip = Math.sin(((i % per) / per) * Math.PI) * 0.24;
    pts.push(a.clone().lerp(c, t).addScaledVector(out, 0.07).add(new Vector3(0, -0.07 - dip, 0)));
  }
  const curve = new CatmullRomCurve3(pts);
  const tube = new TubeGeometry(curve, n * 8, 0.075, 5, false);
  b.add(tube, new Matrix4(), () => pick(GREENS, rand), { mat: 'matte', layer });
  tube.dispose();
  addTufts(b, curve, 0.26, 0.18, Math.round(a.x * 5 + a.z * 3), 'detail');
  for (let i = 0; i < n; i++) {
    const q = a.clone().lerp(c, (i + 0.5) / n).addScaledVector(out, 0.1).add(new Vector3(0, -0.07 - 0.24 - 0.09, 0));
    b.add(geo.bulb, place(q.x, q.y, q.z, 0, 0.065), i % 2 ? C.gold : C.red, { mat: 'shiny', layer: 'detail' });
  }
  if (bows) for (let i = 0; i <= n; i++) addBow(b, a.clone().lerp(c, i / n).addScaledVector(out, 0.13).add(new Vector3(0, -0.1, 0)), out, 0.22, C.red, layer === 'core' ? 'detail' : layer);
}

/** Spiral garland with lights and a bow on a street-lamp pole. `face`: horizontal direction for the bow. */
export function addLampGarland(b: DecorBuilder, x: number, y: number, z: number, face: Vector3): void {
  const pts: Vector3[] = [];
  const turns = 3.2, y0 = 0.7, y1 = 3.7, r = 0.2;
  for (let i = 0; i <= 64; i++) {
    const u = i / 64, a = u * turns * Math.PI * 2;
    pts.push(v(x + Math.cos(a) * r, y + y0 + (y1 - y0) * u, z + Math.sin(a) * r));
  }
  const rand = rng(Math.round(x * 11 + z * 5));
  const curve = new CatmullRomCurve3(pts);
  const tube = new TubeGeometry(curve, 48, 0.075, 4, false);
  b.add(tube, new Matrix4(), () => pick(GREENS, rand), { mat: 'matte', layer: 'detail' });
  tube.dispose();
  addTufts(b, curve, 0.24, 0.15, Math.round(x * 7 + z * 13), 'detail');
  for (let i = 2; i < 64; i += 5) {
    const p = pts[i].clone();
    const d = p.clone().sub(v(x, p.y, z)).setY(0).normalize();
    addBulb(b, p.addScaledVector(d, 0.08), 0.07, BULBS[Math.floor(i / 5) % BULBS.length], 'detail', true);
  }
  const f = face.clone().setY(0).normalize();
  addBow(b, v(x, y + 3.95, z).addScaledVector(f, 0.17), f, 0.42);
}

/** Every template geometry used here (for disposal). */
export function disposePropTemplates(): void {
  for (const g of Object.values(geo) as BufferGeometry[]) g.dispose();
}
