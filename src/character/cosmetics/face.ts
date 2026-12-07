import {
  BoxGeometry,
  CatmullRomCurve3,
  ExtrudeGeometry,
  LatheGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import { EYE_X, EYE_Y, radiusAt } from '../koreezBody';
import type { AccessoryDef } from './types';
import { fluffy, limb, merge, paint, smoothstep, surface } from './kit';

/**
 * Glasses and facial accessories (Phase 3.8). Everything sits in front of the face and is
 * attached to the body, not to the eyes: blinking and squinting (which scale the eyes) still
 * show, and nothing follows the eyelids.
 *
 * Face layout (body-local): eyes centred at y = 0.468, x = ±0.102, about 0.09 wide and 0.094
 * tall, bulging ~0.07 out of the surface; the smile just below them (y ≈ 0.35–0.39).
 */

/** Eye centre (as in KoreezCharacter) and the direction it faces, for side s = ±1. */
function eye(s: number): { c: Vector3; yaw: number; n: Vector3 } {
  const r = radiusAt(EYE_Y);
  const z = Math.sqrt(r * r - EYE_X * EYE_X) - 0.012;
  const yaw = Math.atan2(s * EYE_X, z);
  return { c: new Vector3(s * EYE_X, EYE_Y, z), yaw, n: new Vector3(Math.sin(yaw), 0, Math.cos(yaw)) };
}

/** Point on the face surface at (x, y), pushed `out` along +Z. */
const faceZ = (x: number, y: number, out = 0) => Math.sqrt(Math.max(0, radiusAt(y) ** 2 - x * x)) + out;

/** Places a part made around the origin (facing +Z) in front of eye s, `ahead` beyond its centre. */
function onEye<T extends BufferGeometry>(g: T, s: number, ahead: number): T {
  const e = eye(s);
  g.rotateY(e.yaw);
  g.translate(e.c.x + e.n.x * ahead, e.c.y, e.c.z + e.n.z * ahead);
  return g;
}

/** Inner (nose side) and outer frame points of the lens in front of eye s, `dy` above its centre. */
function lensEdge(s: number, ahead: number, half: number, dy: number) {
  const e = eye(s);
  const cx = e.c.x + e.n.x * ahead, cz = e.c.z + e.n.z * ahead;
  // The lens' local +X after turning it by the eye's yaw.
  const ax = Math.cos(e.yaw), az = -Math.sin(e.yaw);
  return {
    inner: new Vector3(cx - s * ax * half, e.c.y + dy, cz - s * az * half),
    outer: new Vector3(cx + s * ax * half, e.c.y + dy, cz + s * az * half),
  };
}

/**
 * Glasses arm from the frame's outer edge `from`, round the side of the head along its surface
 * (side s), ending where an ear would be.
 */
function temple(from: Vector3, s: number, radius: number, color: string): BufferGeometry {
  const y = from.y;
  const a0 = Math.atan2(Math.abs(from.x), from.z) + 0.12;
  const pts = [from.clone()];
  for (let i = 0; i <= 5; i++) {
    const a = a0 + ((1.5 - a0) * i) / 5;
    const r = radiusAt(y) + 0.008;
    pts.push(new Vector3(s * Math.sin(a) * r, y, Math.cos(a) * r));
  }
  return paint(new TubeGeometry(new CatmullRomCurve3(pts), 14, radius, 5), color);
}

const sunglasses: AccessoryDef = {
  build() {
    const LENS = '#1c2433', FRAME = '#0f0f14';
    const AHEAD = 0.088;
    // Wayfarer-like lens, drawn for the right eye and mirrored in 2D for the left (no negative scale).
    const lensShape = (m: number) => {
      const sh = new Shape();
      sh.moveTo(-0.1 * m, 0.055);
      sh.lineTo(0.1 * m, 0.06);
      sh.quadraticCurveTo(0.108 * m, -0.035, 0.065 * m, -0.07);
      sh.quadraticCurveTo(0.0, -0.09, -0.06 * m, -0.065);
      sh.quadraticCurveTo(-0.104 * m, -0.03, -0.1 * m, 0.055);
      return sh;
    };
    const parts: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const lens = new ExtrudeGeometry(lensShape(s), { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 });
      lens.translate(0, 0, -0.006);
      parts.push(paint(onEye(lens, s, AHEAD), (_x, y) => (y > EYE_Y + 0.055 ? FRAME : LENS)));
    }
    // Bridge and temples back to the sides of the head.
    const L = lensEdge(-1, AHEAD, 0.1, 0.045), R = lensEdge(1, AHEAD, 0.1, 0.045);
    parts.push(...limb(L.inner, R.inner, 0.011, 0.011).map((g) => paint(g, FRAME)));
    for (const E of [L, R]) parts.push(temple(E.outer, Math.sign(E.outer.x), 0.009, FRAME));
    return { shiny: merge(parts) };
  },
};

const roundGlasses: AccessoryDef = {
  build() {
    const GOLD = '#d8a634';
    const AHEAD = 0.09, R = 0.088;
    const parts: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      parts.push(paint(onEye(new TorusGeometry(R, 0.009, 6, 32), s, AHEAD), GOLD));
    }
    // A little arched bridge between the rims, and temples.
    const L = lensEdge(-1, AHEAD, R, 0.01), Rr = lensEdge(1, AHEAD, R, 0.01);
    const bridge = new TubeGeometry(new CatmullRomCurve3([L.inner, new Vector3(0, EYE_Y + 0.035, (L.inner.z + Rr.inner.z) / 2 + 0.004), Rr.inner]), 10, 0.007, 5);
    parts.push(paint(bridge, GOLD));
    for (const E of [L, Rr]) parts.push(temple(E.outer, Math.sign(E.outer.x), 0.0065, GOLD));
    return { shiny: merge(parts) };
  },
};

const pixelGlasses: AccessoryDef = {
  build() {
    // "8-bit" shades: black pixels with two white glints per lens (columns from the nose outward).
    const P = 0.027;
    const rows = ['########', '#WW#####', '.######.', '..####..'];
    const parts: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      for (let r = 0; r < rows.length; r++) {
        for (let c = 0; c < rows[r].length; c++) {
          const ch = rows[r][c];
          if (ch === '.') continue;
          const px = new BoxGeometry(P * 1.02, P * 1.02, 0.018);
          // Lens-local: x from the inner edge (nose) outward, row 0 at the top.
          px.translate(s * (-0.105 + (c + 0.5) * P), 0.045 - (r + 0.5) * P, 0);
          parts.push(paint(onEye(px, s, 0.09), ch === 'W' ? '#ffffff' : '#111114'));
        }
      }
    }
    // Bridge: the top row continues across the nose.
    const L = lensEdge(-1, 0.09, 0.105, 0.045 - P / 2), R = lensEdge(1, 0.09, 0.105, 0.045 - P / 2);
    const bridge = new BoxGeometry(R.inner.x - L.inner.x + 0.01, P, 0.018);
    bridge.translate(0, L.inner.y, (L.inner.z + R.inner.z) / 2);
    parts.push(paint(bridge, '#111114'));
    for (const E of [L, R]) parts.push(temple(E.outer, Math.sign(E.outer.x), 0.009, '#111114'));
    return { cloth: merge(parts) };
  },
};

/** Fluffy white tuft: a squashed, lumpy ball. */
function tuft(rx: number, ry: number, rz: number, seed: number): BufferGeometry {
  const g = new SphereGeometry(1, 14, 10);
  g.scale(rx, ry, rz);
  return fluffy(g, Math.min(rx, ry, rz) * 0.22, 32, seed);
}

/**
 * Tapered, curved moustache half for side s: a tube along the face from the middle outward,
 * curling up at the end; thick in the middle, thin at the tip.
 */
function moustacheHalf(s: number, y0: number, width: number, thick: number, curl: number): BufferGeometry {
  const pts = [
    [0.0, y0], [0.35, y0 - 0.008], [0.65, y0 - 0.004], [0.88, y0 + curl * 0.45], [1.0, y0 + curl],
  ].map(([u, y]) => new Vector3(s * u * width, y, faceZ(u * width, y, 0.018 + 0.012 * (1 - u))));
  const curve = new CatmullRomCurve3(pts);
  const N = 24, RAD = 10;
  const g = new TubeGeometry(curve, N, 1, RAD, false);
  // Taper: scale each ring around its centre (rings are generated in order along the curve).
  const pos = g.attributes.position;
  const c = new Vector3();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    curve.getPointAt(u, c);
    const r = thick * (1 - 0.75 * smoothstep(0.15, 1, u)) * (0.7 + 0.3 * smoothstep(0, 0.12, u));
    for (let j = 0; j <= RAD; j++) {
      const k = i * (RAD + 1) + j;
      pos.setXYZ(k, c.x + (pos.getX(k) - c.x) * r, c.y + (pos.getY(k) - c.y) * r * 0.8, c.z + (pos.getZ(k) - c.z) * r);
    }
  }
  g.computeVertexNormals();
  return g;
}

const santaBeard: AccessoryDef = {
  build() {
    const WHITE = '#f8f7f2';
    // A thick, rounded beard below the smile, wrapping round to sideburns behind the eyes. Its top
    // edge stays under the smile and the eyes, so the face keeps its friendly expression.
    const A = 1.78;
    const beard = surface(40, 18, (u, v, out) => {
      const a = (u * 2 - 1) * A;
      const side = smoothstep(0.62, 1.45, Math.abs(a));
      const top = 0.333 + 0.18 * side;
      const bottom = 0.03 + 0.12 * smoothstep(0.25, 1.6, Math.abs(a));
      const y = top + (bottom - top) * v;
      const puff = 0.1 * Math.cos(Math.min(1, Math.abs(a) / A) * Math.PI * 0.5) ** 1.5 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.08)), 0.6);
      // Edges hug the body (no visible sheet edge); the fluff swells right after them.
      const edge = Math.min(1, Math.sin(Math.PI * v) * 3.5) * Math.min(1, (A - Math.abs(a)) / 0.3);
      const r = radiusAt(Math.max(0.005, y)) + 0.005 + (0.03 + puff) * edge;
      out.set(Math.sin(a) * r, y - 0.03 * Math.sin(Math.PI * v) * (1 - side), Math.cos(a) * r);
    });
    fluffy(beard, 0.014, 38, 0.4);
    const parts = [paint(beard, WHITE)];
    // Curly moustache tucked under the smile's corners (the smile stays visible).
    for (const s of [-1, 1]) {
      const m = tuft(0.06, 0.028, 0.03, s * 1.7);
      m.rotateZ(s * 0.32);
      m.translate(s * 0.068, 0.348, faceZ(0.068, 0.348, 0.026));
      parts.push(paint(m, WHITE));
    }
    return { cloth: merge(parts) };
  },
};

const moustache: AccessoryDef = {
  build() {
    const parts = [-1, 1].map((s) => paint(moustacheHalf(s, 0.358, 0.15, 0.03, 0.045), '#f6f5f0'));
    return { cloth: merge(parts) };
  },
};

const redNose: AccessoryDef = {
  build() {
    const Y = 0.43;
    const g = new SphereGeometry(0.044, 18, 14);
    g.translate(0, Y, faceZ(0, Y, 0.022));
    // A soft highlight dot, painted on the upper side.
    return { shiny: merge([paint(g, (x, y, z) => (y > Y + 0.022 && x < -0.006 && z > faceZ(0, Y, 0.045) ? '#ff9a9a' : '#e3262f'))]) };
  },
};

const carrotNose: AccessoryDef = {
  build() {
    const L = 0.18;
    const pts: Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const s = i / 10;
      pts.push(new Vector2(Math.max(0.0008, 0.04 * (1 - s) ** 0.9 + 0.004 * (1 - s)), s * L));
    }
    const g = new LatheGeometry(pts, 12);
    g.rotateX(Math.PI / 2 + 0.12); // along +Z, the tip a little down
    g.translate(0, 0.42, faceZ(0, 0.42, -0.02));
    const base = faceZ(0, 0.42, -0.02);
    // Darker rings across the carrot.
    return { cloth: merge([paint(g, (_x, _y, z) => (Math.abs(Math.sin((z - base) * 95)) < 0.18 ? '#c9611a' : '#f08a24'))]) };
  },
};

export const GLASSES = {
  none: null,
  sunglasses,
  'round-glasses': roundGlasses,
  'pixel-glasses': pixelGlasses,
};

export const FACE = {
  none: null,
  'santa-beard': santaBeard,
  moustache,
  'red-nose': redNose,
  'carrot-nose': carrotNose,
};

