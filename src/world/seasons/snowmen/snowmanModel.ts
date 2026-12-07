import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix3,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { rng } from '../decorBatch';

/**
 * Procedural snowman for the interactive snowmen (Phase 3.9.5).
 *
 * One BufferGeometry per snowman (one draw call), in the snowman's own space: ground at y = 0,
 * front (face, carrot) towards +X. Every vertex carries the index of the part it belongs to
 * (`aPart`); the rig shader (InteractiveSnowmen.ts) moves each part with its own matrix, so the
 * snowman can fall apart and rebuild without separate meshes. Parts are listed in PART.
 *
 * Style: smooth, slightly squashed snowballs (smooth normals, cool shading underneath), a cheerful
 * face (coal eyes with a glint, brows, rosy cheeks, a pebble smile, a carrot with grooves), a
 * striped knitted scarf with fringed tails, branch arms with twig fingers, and one of four hats.
 * Low quality drops the small face details and fringes and uses coarser balls.
 */

export const PART = { bottom: 0, middle: 1, head: 2, nose: 3, hat: 4, scarf: 5, armL: 6, armR: 7, broom: 8, pile: 9 } as const;
export const PART_COUNT = 10;

export interface SnowmanStyle {
  hat: 'top' | 'santa' | 'beanie' | 'bucket';
  scarf: ColorRepresentation;
  scarf2?: ColorRepresentation;
  scale?: number;
  arms?: boolean;
  buttons?: number;
  /** A little broom in the right hand. */
  broom?: boolean;
}

/** Rest layout (snowman space, before `scale`). */
export const BODY = {
  bottom: { y: 0.47, r: 0.56, sy: 0.9 },
  middle: { y: 1.19, r: 0.41, sy: 0.93 },
  head: { y: 1.8, r: 0.3, sy: 1 },
  hatY: 2.03,
  neckY: 1.53,
};

/** Where each part's pivot is at rest, and the bounding radius used for its landing height. */
export interface PartRest {
  pivot: Vector3;
  /** Lying on the ground, the pivot sits this high (m). */
  rest: number;
}

const COAL = '#24242c';
const TWIG = '#5b3a22';
const TWIG_DARK = '#46301e';
const CHEEK = '#f2a1ad';

/** Builds non-indexed triangles with per-vertex colour, normal and part index. */
class PartBuilder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly part: number[] = [];
  private readonly c = new Color();
  private readonly nm = new Matrix3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly d = new Vector3();
  private readonly n = new Vector3();
  private readonly e1 = new Vector3();
  private readonly e2 = new Vector3();

  /**
   * Adds `geo` transformed by `m`. `smooth` keeps the geometry's own normals (round snowballs);
   * otherwise faces are flat. `color` may depend on the local position and normal of the vertex.
   */
  add(geo: BufferGeometry, m: Matrix4, part: number, color: ColorRepresentation | ((p: Vector3, n: Vector3) => ColorRepresentation), smooth = false): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, nn = g.attributes.normal;
    this.nm.getNormalMatrix(m);
    const fixed = typeof color === 'function' ? null : new Color(color);
    for (let i = 0; i < p.count; i += 3) {
      const tri = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(p, i + k).applyMatrix4(m));
      this.e1.subVectors(tri[1], tri[0]);
      this.e2.subVectors(tri[2], tri[0]);
      const face = new Vector3().crossVectors(this.e1, this.e2);
      if (face.lengthSq() < 1e-14) continue;
      face.normalize();
      for (let k = 0; k < 3; k++) {
        const v = tri[k];
        if (smooth && nn) this.n.fromBufferAttribute(nn, i + k).applyMatrix3(this.nm).normalize();
        else this.n.copy(face);
        this.pos.push(v.x, v.y, v.z);
        this.nrm.push(this.n.x, this.n.y, this.n.z);
        this.c.set(fixed ?? (color as (p: Vector3, n: Vector3) => ColorRepresentation)(v, this.n));
        this.col.push(this.c.r, this.c.g, this.c.b);
        this.part.push(part);
      }
    }
    if (g !== geo) g.dispose();
  }

  /** A stick (cylinder) from a to b. */
  stick(geo: BufferGeometry, from: Vector3, to: Vector3, r0: number, part: number, color: ColorRepresentation): void {
    this.d.subVectors(to, from);
    const len = this.d.length();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), this.d.clone().normalize());
    const m = new Matrix4().compose(this.a.copy(from).add(to).multiplyScalar(0.5), q, this.b.set(r0, len, r0));
    this.add(geo, m, part, color);
  }

  build(): BufferGeometry {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3));
    geo.setAttribute('color', new BufferAttribute(Uint8Array.from(this.col, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 3, true));
    geo.setAttribute('aPart', new BufferAttribute(Uint8Array.from(this.part), 1));
    return geo;
  }
}

/** Matrix from a position, a scale and rotations (radians, XYZ order). */
const M = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));

/** Point on a sphere (centre c, radius r): up angle `th`, side angle `ph` from the front (+X). */
const onSphere = (c: Vector3, r: number, th: number, ph: number, out = 1) =>
  new Vector3(Math.cos(ph) * Math.cos(th), Math.sin(th), Math.sin(ph) * Math.cos(th)).multiplyScalar(r * out).add(c);

/** Template geometries (shared by every snowman build, disposed with disposeSnowmanTemplates). */
let tpl: ReturnType<typeof makeTemplates> | null = null;
function makeTemplates() {
  return {
    ball2: new IcosahedronGeometry(1, 3),
    ball1: new IcosahedronGeometry(1, 1),
    pebble: new IcosahedronGeometry(1, 0),
    cyl5: new CylinderGeometry(1, 1, 1, 5, 1),
    cyl10: new CylinderGeometry(1, 1, 1, 12, 1),
    cone8: new ConeGeometry(1, 1, 8, 2),
    torusScarf: new TorusGeometry(1, 0.3, 6, 16),
    torusFur: new TorusGeometry(1, 0.42, 6, 14),
    box: new BoxGeometry(1, 1, 1),
    hemi: new SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  };
}
export function disposeSnowmanTemplates(): void {
  if (!tpl) return;
  for (const g of Object.values(tpl)) g.dispose();
  tpl = null;
}

/** Snow shading: cool and a little darker underneath, bright on top. */
const snowShade = (_p: Vector3, n: Vector3): ColorRepresentation => {
  const t = Math.max(0, Math.min(1, n.y * 0.5 + 0.5));
  return new Color('#c5d2e2').lerp(new Color('#f7fafd'), t * t * (3 - 2 * t));
};

export interface SnowmanBuild {
  geometry: BufferGeometry;
  /** Pivot and lying height per part (PART index). Missing parts have rest = -1. */
  parts: PartRest[];
  /** Spheres used for clicking (snowman space): [x, y, z, r]. */
  hit: [number, number, number, number][];
}

/** Builds one snowman. `detail` = false gives the Low-quality version. */
export function buildSnowman(st: SnowmanStyle, seed: number, detail: boolean): SnowmanBuild {
  tpl ??= makeTemplates();
  const t = tpl;
  const rand = rng(seed);
  const b = new PartBuilder();
  const ball = detail ? t.ball2 : t.ball1;
  const { bottom, middle, head } = BODY;
  const parts: PartRest[] = Array.from({ length: PART_COUNT }, () => ({ pivot: new Vector3(), rest: -1 }));
  const setPart = (i: number, pivot: Vector3, rest: number) => { parts[i] = { pivot, rest }; };

  // --- Snowballs, each with its details ---
  b.add(ball, M(0, bottom.y, 0, bottom.r, bottom.r * bottom.sy, bottom.r), PART.bottom, snowShade, true);
  setPart(PART.bottom, new Vector3(0, bottom.y, 0), bottom.r * bottom.sy);
  b.add(ball, M(0, middle.y, 0, middle.r, middle.r * middle.sy, middle.r), PART.middle, snowShade, true);
  setPart(PART.middle, new Vector3(0, middle.y, 0), middle.r * 0.85);
  const mc = new Vector3(0, middle.y, 0);
  const buttons = st.buttons ?? 3;
  for (let i = 0; i < buttons; i++) {
    const th = 0.42 - (i * 0.84) / Math.max(1, buttons - 1);
    const p = onSphere(mc, middle.r, th, 0, 0.99);
    p.y = middle.y + (p.y - middle.y) * middle.sy;
    b.add(t.pebble, M(p.x, p.y, p.z, 0.022, 0.04, 0.04, 0, 0, th), PART.middle, COAL);
  }
  const hc = new Vector3(0, head.y, 0);
  b.add(ball, M(0, head.y, 0, head.r), PART.head, snowShade, true);
  setPart(PART.head, hc.clone(), head.r * 0.92);
  // Eyes (with a glint), brows, cheeks, smile.
  for (const s of [-1, 1]) {
    const eye = onSphere(hc, head.r, 0.2, s * 0.32, 0.97);
    b.add(detail ? t.ball1 : t.pebble, M(eye.x, eye.y, eye.z, 0.03, 0.048, 0.04, 0, -s * 0.32), PART.head, COAL);
    if (detail) {
      const glint = onSphere(hc, head.r, 0.24, s * 0.32 - 0.04, 1.06);
      b.add(t.pebble, M(glint.x, glint.y, glint.z, 0.011), PART.head, '#ffffff');
      // Brows raised a little towards the middle: a friendly, curious look.
      const brow = onSphere(hc, head.r, 0.44, s * 0.33, 0.99);
      b.add(t.box, M(brow.x, brow.y, brow.z, 0.02, 0.02, 0.085, 0, -s * 0.33, 0).multiply(M(0, 0, 0, 1, 1, 1, -s * 0.22)), PART.head, COAL);
      const cheek = onSphere(hc, head.r, -0.06, s * 0.58, 0.985);
      b.add(t.ball1, M(cheek.x, cheek.y, cheek.z, 0.022, 0.045, 0.06, 0, -s * 0.58), PART.head, CHEEK);
    }
  }
  const pebbles = detail ? 7 : 5;
  for (let i = 0; i < pebbles; i++) {
    const u = i / (pebbles - 1) - 0.5;
    const p = onSphere(hc, head.r, -0.3 + u * u * 0.32, u * 0.78, 0.98);
    b.add(t.pebble, M(p.x, p.y, p.z, 0.022 + (0.5 - Math.abs(u)) * 0.01), PART.head, COAL);
  }
  // Carrot: points forward and a little up, with grooves.
  const noseBase = onSphere(hc, head.r, 0.03, 0, 0.9);
  b.add(t.cone8, new Matrix4().compose(
    noseBase.clone().add(new Vector3(0.16, 0.012, 0)), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(1, 0.08, 0).normalize()), new Vector3(0.062, 0.33, 0.062),
  ), PART.nose, (p) => (Math.abs(((p.x - noseBase.x) / 0.07) % 1) < 0.14 && p.x - noseBase.x > 0.05 ? '#c95b12' : '#f07a1e'));
  setPart(PART.nose, noseBase.clone().add(new Vector3(0.1, 0, 0)), 0.05);

  // --- Scarf: knitted stripes, two fringed tails on the side ---
  const sc1 = new Color(st.scarf), sc2 = new Color(st.scarf2 ?? new Color(st.scarf).multiplyScalar(0.72));
  const ny = BODY.neckY;
  b.add(t.torusScarf, M(0, ny, 0, 0.29, 0.29, 0.29, Math.PI / 2), PART.scarf, (p) => {
    const a = Math.atan2(p.z, p.x);
    return Math.floor((a + Math.PI) / (Math.PI / 6)) % 2 ? sc1 : sc2;
  });
  const tails: [number, number, number, number][] = [[0.17, -0.19, 0.42, 0.22], [0.08, -0.25, 0.34, 0.5]];
  for (const [tx, tz, len, swing] of tails) {
    const top = new Vector3(tx, ny - 0.04, tz);
    const tilt = M(top.x, top.y, top.z, 1, 1, 1, swing * 0.6, 0, -0.18 - swing * 0.2);
    b.add(t.box, tilt.clone().multiply(M(0, -len / 2, 0, 0.12, len, 0.035)), PART.scarf, (p) => (Math.floor((top.y - p.y) / 0.085) % 2 ? sc1 : sc2));
    if (detail) {
      for (let k = 0; k < 4; k++) b.add(t.box, tilt.clone().multiply(M(-0.045 + k * 0.03, -len - 0.04, 0, 0.016, 0.075, 0.025)), PART.scarf, sc2);
    }
  }
  setPart(PART.scarf, new Vector3(0.05, ny - 0.08, -0.08), 0.12);

  // --- Arms: bent branches with twigs and fingers ---
  if (st.arms !== false) {
    for (const [part, s] of [[PART.armL, 1], [PART.armR, -1]] as const) {
      const holding = st.broom && s === -1;
      const shoulder = new Vector3(0.02, 1.27, s * 0.35);
      const elbow = new Vector3(0.06 + rand() * 0.04, holding ? 1.3 : 1.42, s * 0.78);
      const hand = new Vector3(0.12, holding ? 1.24 : 1.68 + rand() * 0.08, s * 1.04);
      b.stick(t.cyl5, shoulder, elbow, 0.028, part, TWIG);
      b.stick(t.cyl5, elbow, hand, 0.022, part, TWIG);
      const twigFrom = shoulder.clone().lerp(elbow, 0.6);
      b.stick(t.cyl5, twigFrom, twigFrom.clone().add(new Vector3(-0.03, 0.2, s * 0.08)), 0.013, part, TWIG_DARK);
      if (detail && !holding) {
        for (const [fx, fy, fz] of [[0.02, 0.13, s * 0.05], [0.05, 0.05, s * 0.13], [-0.04, 0.1, s * 0.11]]) {
          b.stick(t.cyl5, hand, hand.clone().add(new Vector3(fx, fy, fz)), 0.01, part, TWIG_DARK);
        }
      }
      setPart(part, shoulder.clone().lerp(hand, 0.5), 0.04);
    }
  }
  if (st.broom) {
    const x = 0.16, z = -1.06;
    b.stick(t.cyl5, new Vector3(x, 0.32, z), new Vector3(x, 1.95, z - 0.02), 0.024, PART.broom, '#8a5a2b');
    b.add(t.cone8, M(x, 0.2, z, 0.16, 0.42, 0.16), PART.broom, (p) => (p.y > 0.33 ? '#9b7a35' : '#c9a24a'));
    b.add(t.cyl10, M(x, 0.4, z, 0.05, 0.05, 0.05), PART.broom, '#b0322a');
    setPart(PART.broom, new Vector3(x, 1.0, z), 0.07);
  }

  // --- Hat ---
  const hy = BODY.hatY;
  const hat = new Matrix4().compose(new Vector3(-0.01, hy, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.1 + rand() * 0.06), new Vector3(1, 1, 1));
  const H = (m: Matrix4) => hat.clone().multiply(m);
  let hatRest = 0.16;
  switch (st.hat) {
    case 'top':
      b.add(t.cyl10, H(M(0, 0, 0, 0.31, 0.03, 0.31)), PART.hat, COAL);
      b.add(t.cyl10, H(M(0, 0.21, 0, 0.2, 0.4, 0.2)), PART.hat, (_p, n) => (n.y > 0.9 ? '#33333d' : COAL));
      b.add(t.cyl10, H(M(0, 0.06, 0, 0.205, 0.075, 0.205)), PART.hat, st.scarf2 ?? '#d42436');
      if (detail) {
        // Sprig of holly on the band.
        for (const s of [-1, 1]) b.add(t.pebble, H(M(0.12, 0.08, 0.16, 0.06, 0.018, 0.035, 0, s * 0.6)), PART.hat, '#1f7a3e');
        for (const [bx, by] of [[0.17, 0.1], [0.2, 0.07], [0.18, 0.05]]) b.add(t.pebble, H(M(bx, by, 0.14, 0.018)), PART.hat, '#d01e2e');
      }
      hatRest = 0.2;
      break;
    case 'santa': {
      // Bent cone: three stacked, increasingly tilted sections ending in a pompom.
      let m = H(M(0, 0.02, 0));
      // Flops over to one side (towards +Z, so it shows from the front).
      const sections: [number, number, number, number][] = [[0.255, 0.21, 0.24, 0.3], [0.21, 0.15, 0.22, 0.55], [0.15, 0.06, 0.24, 0.65]];
      for (const [rb, rt, h, bend] of sections) {
        const g = new CylinderGeometry(rt, rb, h, 12, 1);
        b.add(g, m.clone().multiply(M(0, h / 2, 0)), PART.hat, '#d42436');
        g.dispose();
        m = m.multiply(M(0, h, 0)).multiply(M(0, 0, 0, 1, 1, 1, bend));
      }
      const tip = new Vector3().setFromMatrixPosition(m);
      b.add(t.ball1, M(tip.x, tip.y, tip.z, 0.075), PART.hat, '#ffffff');
      b.add(t.torusFur, H(M(0, 0.03, 0, 0.255, 0.255, 0.3, Math.PI / 2)), PART.hat, '#f8f8f8');
      break;
    }
    case 'beanie':
      b.add(t.hemi, H(M(0, -0.03, 0, 0.3, 0.27, 0.3)), PART.hat, (p) => (Math.floor((p.y - hy + 0.03) / 0.07) % 2 ? st.scarf : st.scarf2 ?? '#ffffff'));
      b.add(t.cyl10, H(M(0, -0.01, 0, 0.31, 0.09, 0.31)), PART.hat, st.scarf2 ?? '#ffffff');
      b.add(detail ? t.ball2 : t.ball1, H(M(0, 0.28, 0, 0.085)), PART.hat, st.scarf2 ?? '#ffffff', true);
      hatRest = 0.15;
      break;
    case 'bucket': {
      const g = new CylinderGeometry(0.15, 0.2, 0.28, 12, 1);
      b.add(g, H(M(0, 0.1, 0)), PART.hat, (_p, n) => (n.y > 0.9 ? '#c3ccd5' : '#a3adb7'));
      g.dispose();
      b.add(t.cyl10, H(M(0, -0.03, 0, 0.21, 0.03, 0.21)), PART.hat, '#8d97a1');
      if (detail) b.add(t.torusFur, H(M(0, 0.1, 0, 0.2, 0.2, 0.05, 0, 0, Math.PI / 2)), PART.hat, '#6f7881');
      hatRest = 0.19;
      break;
    }
  }
  setPart(PART.hat, new Vector3(-0.01, hy + 0.12, 0), hatRest);

  // --- Snow pile (hidden at rest: its matrix scales it to nothing) ---
  const pile = new IcosahedronGeometry(1, detail ? 2 : 1);
  const pp = pile.attributes.position;
  for (let i = 0; i < pp.count; i++) {
    const v = new Vector3().fromBufferAttribute(pp, i);
    const k = 1 + Math.sin(v.x * 5.1 + seed) * 0.08 + Math.cos(v.z * 4.3 + seed * 0.7) * 0.08;
    pp.setXYZ(i, v.x * k, Math.max(-0.1, v.y) * k, v.z * k);
  }
  // Smooth, rounded normals (the mound is a squashed sphere).
  const pn = pile.attributes.normal;
  for (let i = 0; i < pp.count; i++) {
    const v = new Vector3().fromBufferAttribute(pp, i).multiply(new Vector3(1, 2.2, 1)).normalize();
    pn.setXYZ(i, v.x, v.y, v.z);
  }
  b.add(pile, M(0, 0, 0, 0.95, 0.42, 0.95), PART.pile, snowShade, true);
  pile.dispose();
  setPart(PART.pile, new Vector3(0, 0, 0), 0);

  const geometry = b.build();
  geometry.boundingSphere = null;
  return {
    geometry,
    parts,
    hit: [
      [0, bottom.y, 0, bottom.r],
      [0, middle.y, 0, middle.r],
      [0, head.y, 0, head.r + 0.05],
      [0, hy + 0.2, 0, 0.25],
    ],
  };
}
