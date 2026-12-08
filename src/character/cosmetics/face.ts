import {
  BoxGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  CylinderGeometry,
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
import { ALIEN, alienEyeCenter, alienFaceZ, alienSurfaceR } from '../species/anatomy';
import type { AccessoryDef } from './types';
import { faceFit, type FaceFit } from './fits';
import { fluffy, limb, merge, paint, radiusAt, smoothstep, surface } from './kit';

/**
 * Glasses, goggles and facial accessories (Phase 3.8; per species since Phase 3.12). Everything
 * sits in front of the face and is attached to the head, not to the eyes: blinking and squinting
 * still show, and nothing follows the eyelids.
 *
 * - Zombie glasses: two lenses in front of the two (mismatched) eyes, temples round the big head.
 * - Alien goggles: one lens for the one big eye; the frame follows the eye and the body around it,
 *   and a strap goes round the head below the horns.
 * - Noses, moustaches and beards: on the species' face anchors (fits.ts).
 */

// --- Zombie glasses -------------------------------------------------------------------

/** Eye centre and the direction it faces, for side s = ±1. */
function eye(F: FaceFit, s: number): { c: Vector3; yaw: number; n: Vector3 } {
  const x = s * F.eyeX;
  const z = F.front(x, F.eyeY) - 0.012;
  const yaw = Math.atan2(x, z);
  return { c: new Vector3(x, F.eyeY, z), yaw, n: new Vector3(Math.sin(yaw), 0, Math.cos(yaw)) };
}

/** Places a part made around the origin (facing +Z) in front of eye s, `ahead` beyond its centre. */
function onEye<T extends BufferGeometry>(F: FaceFit, g: T, s: number, ahead: number): T {
  const e = eye(F, s);
  g.rotateY(e.yaw);
  g.translate(e.c.x + e.n.x * ahead, e.c.y, e.c.z + e.n.z * ahead);
  return g;
}

/** Inner (nose side) and outer frame points of the lens in front of eye s, `dy` above its centre. */
function lensEdge(F: FaceFit, s: number, ahead: number, half: number, dy: number) {
  const e = eye(F, s);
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
 * (side s), ending where the ear is.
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
  build(species) {
    const F = faceFit(species);
    const LENS = '#1c2433', FRAME = '#0f0f14';
    const AHEAD = 0.088 + F.lensAhead;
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
      parts.push(paint(onEye(F, lens, s, AHEAD), (_x, y) => (y > F.eyeY + 0.055 ? FRAME : LENS)));
    }
    // Bridge and temples back to the sides of the head.
    const L = lensEdge(F, -1, AHEAD, 0.1, 0.045), R = lensEdge(F, 1, AHEAD, 0.1, 0.045);
    parts.push(...limb(L.inner, R.inner, 0.011, 0.011).map((g) => paint(g, FRAME)));
    for (const E of [L, R]) parts.push(temple(E.outer, Math.sign(E.outer.x), 0.009, FRAME));
    return { shiny: merge(parts) };
  },
};

const roundGlasses: AccessoryDef = {
  build(species) {
    const F = faceFit(species);
    const GOLD = '#d8a634';
    const AHEAD = 0.09 + F.lensAhead, R = 0.088;
    const parts: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      parts.push(paint(onEye(F, new TorusGeometry(R, 0.009, 6, 32), s, AHEAD), GOLD));
    }
    // A little arched bridge between the rims, and temples.
    const L = lensEdge(F, -1, AHEAD, R, 0.01), Rr = lensEdge(F, 1, AHEAD, R, 0.01);
    const bridge = new TubeGeometry(new CatmullRomCurve3([L.inner, new Vector3(0, F.eyeY + 0.035, (L.inner.z + Rr.inner.z) / 2 + 0.004), Rr.inner]), 10, 0.007, 5);
    parts.push(paint(bridge, GOLD));
    for (const E of [L, Rr]) parts.push(temple(E.outer, Math.sign(E.outer.x), 0.0065, GOLD));
    return { shiny: merge(parts) };
  },
};

const pixelGlasses: AccessoryDef = {
  build(species) {
    const F = faceFit(species);
    // "8-bit" shades: black pixels with two white glints per lens (columns from the nose outward).
    const P = 0.027;
    const AHEAD = 0.09 + F.lensAhead;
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
          parts.push(paint(onEye(F, px, s, AHEAD), ch === 'W' ? '#ffffff' : '#111114'));
        }
      }
    }
    // Bridge: the top row continues across the nose.
    const L = lensEdge(F, -1, AHEAD, 0.105, 0.045 - P / 2), R = lensEdge(F, 1, AHEAD, 0.105, 0.045 - P / 2);
    const bridge = new BoxGeometry(R.inner.x - L.inner.x + 0.01, P, 0.018);
    bridge.translate(0, L.inner.y, (L.inner.z + R.inner.z) / 2);
    parts.push(paint(bridge, '#111114'));
    for (const E of [L, R]) parts.push(temple(E.outer, Math.sign(E.outer.x), 0.009, '#111114'));
    return { cloth: merge(parts) };
  },
};

const nerdGlasses: AccessoryDef = {
  build(species) {
    const F = faceFit(species);
    // Thick black rectangular frames, a strip of white tape on the bridge, slightly crooked.
    const FRAME = '#16141a', TAPE = '#f3efe4';
    const AHEAD = 0.088 + F.lensAhead;
    const parts: BufferGeometry[] = [];
    const glass: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const sh = new Shape();
      const w = 0.095, h = 0.07, r = 0.022;
      sh.moveTo(-w + r, -h);
      sh.lineTo(w - r, -h);
      sh.quadraticCurveTo(w, -h, w, -h + r);
      sh.lineTo(w, h - r);
      sh.quadraticCurveTo(w, h, w - r, h);
      sh.lineTo(-w + r, h);
      sh.quadraticCurveTo(-w, h, -w, h - r);
      sh.lineTo(-w, -h + r);
      sh.quadraticCurveTo(-w, -h, -w + r, -h);
      const hole = new Shape();
      const iw = w - 0.02, ih = h - 0.02;
      hole.moveTo(-iw, -ih);
      hole.lineTo(iw, -ih);
      hole.lineTo(iw, ih);
      hole.lineTo(-iw, ih);
      hole.lineTo(-iw, -ih);
      sh.holes.push(hole);
      const frame = new ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 4 });
      frame.translate(0, 0, -0.007);
      parts.push(paint(onEye(F, frame, s, AHEAD), FRAME));
      const lens = new BoxGeometry(iw * 2, ih * 2, 0.004);
      glass.push(paint(onEye(F, lens, s, AHEAD), '#cfe7ff'));
    }
    const L = lensEdge(F, -1, AHEAD, 0.095, 0.02), R = lensEdge(F, 1, AHEAD, 0.095, 0.02);
    parts.push(...limb(L.inner, R.inner, 0.013, 0.013).map((g) => paint(g, FRAME)));
    const tape = new CylinderGeometry(0.022, 0.022, 0.05, 10);
    tape.rotateZ(Math.PI / 2);
    tape.translate(0, L.inner.y, (L.inner.z + R.inner.z) / 2);
    parts.push(paint(tape, TAPE));
    for (const E of [L, R]) parts.push(temple(E.outer, Math.sign(E.outer.x), 0.01, FRAME));
    const out = { cloth: merge(parts), glass: merge(glass) };
    // A little crooked: higher on the big eye's side.
    for (const g of [out.cloth, out.glass]) {
      g.translate(0, -F.eyeY, 0);
      g.rotateZ(0.06);
      g.translate(0, F.eyeY, 0);
      g.computeBoundingBox();
    }
    return out;
  },
};

// --- Alien goggles --------------------------------------------------------------------

/**
 * Point on a ring of radius `r` round the alien's eye (seen from the front), at angle `a`, resting
 * `out` in front of whatever is there (the eyeball where it bulges, else the body).
 */
function aroundEye(r: number, a: number, out: number): Vector3 {
  const e = alienEyeCenter();
  const x = Math.cos(a) * r, y = e.y + Math.sin(a) * r;
  return new Vector3(x, y, alienFaceZ(x, y) + out);
}

/** Closed tube round the eye, hugging the face (the goggles' frame). */
function eyeRing(r: number, out: number, tube: number, segments = 48): BufferGeometry {
  const pts: Vector3[] = [];
  for (let i = 0; i < segments; i++) pts.push(aroundEye(r, (i / segments) * Math.PI * 2, out));
  return new TubeGeometry(new CatmullRomCurve3(pts, true), segments, tube, 8, true);
}

/** Strap from the frame's sides round the back of the head at the eye's height. */
function strap(y: number, from: number, radius: number, width: number, color: string): BufferGeometry {
  const g = surface(36, 1, (u, v, p) => {
    const a = from + u * (Math.PI * 2 - 2 * from);
    const yy = y + (v - 0.5) * width;
    const r = alienSurfaceR(a, yy) + radius; // over the socket rim, not into it
    p.set(Math.sin(a) * r, yy, Math.cos(a) * r);
  });
  return paint(g, color);
}

/** Lens filling the ring: a disc bulging with the eye, `out` in front of it. */
function eyeLens(r: number, out: number, color: string): BufferGeometry {
  const g = new CircleGeometry(r, 32);
  const p = g.attributes.position;
  const e = alienEyeCenter();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = e.y + p.getY(i);
    p.setXYZ(i, x, y, alienFaceZ(x, y) + out);
  }
  g.computeVertexNormals();
  return paint(g, color);
}

const ALIEN_EYE = ALIEN.eye.r;
/** Angle (from the eye's middle, sideways) where the frame meets the head's sides (the strap starts). */
const STRAP_FROM = 0.62;

const spaceGoggles: AccessoryDef = {
  build() {
    const BRASS = '#d9a441', DARK = '#6d4a22', LEATHER = '#7a4b2a';
    const R = ALIEN_EYE + 0.02;
    const parts = [paint(eyeRing(R, 0.03, 0.026), BRASS), paint(eyeRing(R + 0.026, 0.018, 0.012), DARK)];
    // Rivets round the frame.
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + 0.3;
      const p = aroundEye(R, a, 0.055);
      const rivet = new SphereGeometry(0.009, 6, 4);
      rivet.translate(p.x, p.y, p.z);
      parts.push(paint(rivet, '#fff0b0'));
    }
    parts.push(strap(ALIEN.eye.y, STRAP_FROM, 0.008, 0.05, LEATHER));
    return { shiny: merge(parts), glass: merge([eyeLens(R, 0.024, '#9fe6ff')]) };
  },
};

const monoShades: AccessoryDef = {
  build() {
    // One big dark lens with a flat top bar, cool as can be.
    const R = ALIEN_EYE + 0.01;
    const lens = eyeLens(R, 0.022, '#141a28');
    const bar = surface(24, 2, (u, v, p) => {
      const a = Math.PI * (0.12 + 0.76 * u);
      const r = R + 0.012 - v * 0.03;
      const x = -Math.cos(a) * r * 1.08, y = ALIEN.eye.y + Math.sin(a) * r * 0.55 + ALIEN_EYE * 0.33;
      p.set(x, y, alienFaceZ(x, y) + 0.03);
    });
    const parts = [paint(eyeRing(R, 0.026, 0.012), '#0e0e14'), paint(bar, '#0e0e14')];
    parts.push(strap(ALIEN.eye.y + 0.02, STRAP_FROM, 0.006, 0.022, '#0e0e14'));
    // Glints on the lens.
    const e = alienEyeCenter();
    for (const [dx, dy, r] of [[-0.06, 0.06, 0.018], [-0.03, 0.085, 0.009]] as const) {
      const g = new SphereGeometry(r, 8, 6);
      g.scale(1, 1, 0.3);
      g.translate(dx, e.y + dy, alienFaceZ(dx, e.y + dy) + 0.027);
      parts.push(paint(g, '#dfe9ff'));
    }
    return { shiny: merge([lens, ...parts]) };
  },
};

const cyberVisor: AccessoryDef = {
  build() {
    // Wraparound band over the whole eye: a see-through cyan glass strip with glowing rims,
    // narrowing towards the temples where the strap takes over.
    const Y = ALIEN.eye.y, H = ALIEN_EYE * 2.15, A = 1.3;
    const at = (u: number, v: number, p: Vector3) => {
      const t = u * 2 - 1, a = t * A;
      // v runs top → bottom, so that the band faces outwards (it is drawn front side only).
      const y = Y + (0.5 - v) * H * (1 - 0.42 * t * t);
      const x0 = Math.sin(a), z0 = Math.cos(a);
      // Out from the axis until clear of the face (eye included), then out in front.
      let r = alienSurfaceR(a, y) * 0.8;
      while (r < 0.7 && alienFaceZ(x0 * r, y) > z0 * r - 0.002) r += 0.002;
      p.set(x0 * r, y, z0 * r);
    };
    // Smooth the band's depth across its height so it reads as one rigid visor.
    const band = surface(44, 8, (u, v, p) => {
      const q = new Vector3();
      let rmax = 0;
      for (const vv of [0, 0.25, 0.5, 0.75, 1]) {
        at(u, vv, q);
        rmax = Math.max(rmax, Math.hypot(q.x, q.z));
      }
      at(u, v, q);
      const k = (rmax + 0.022) / Math.hypot(q.x, q.z);
      p.set(q.x * k, q.y, q.z * k);
    });
    const edge = (v0: number, dy: number) => {
      const pts: Vector3[] = [];
      const pos = band.attributes.position;
      const row = 44 + 1, j = v0 === 0 ? 0 : 8;
      for (let i = 0; i < row; i++) pts.push(new Vector3(pos.getX(j * row + i), pos.getY(j * row + i) + dy, pos.getZ(j * row + i)));
      return new TubeGeometry(new CatmullRomCurve3(pts), 60, 0.009, 6);
    };
    const rims = [edge(0, 0.002), edge(1, -0.002)].map((g) => paint(g, '#38f6ff'));
    return { glass: merge([paint(band, '#4fd2ff')]), shiny: merge([...rims, strap(Y, A, 0.008, 0.04, '#2a2f45')]) };
  },
};

const pixelMonocle: AccessoryDef = {
  build() {
    // One 8-bit lens: black pixels and white glints, a pixel arm to the side.
    const P = 0.044;
    const rows = ['..######..', '.#WW#####.', '##W#######', '##########', '.########.', '..######..'];
    const e = alienEyeCenter();
    const parts: BufferGeometry[] = [];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const ch = rows[r][c];
        if (ch === '.') continue;
        const x = (c - rows[r].length / 2 + 0.5) * P, y = e.y + (rows.length / 2) * P - (r + 0.5) * P;
        const px = new BoxGeometry(P * 1.02, P * 1.02, 0.02);
        px.translate(x, y, Math.max(alienFaceZ(x, y), alienFaceZ(0, e.y) - 0.04) + 0.025);
        parts.push(paint(px, ch === 'W' ? '#ffffff' : '#111114'));
      }
    }
    parts.push(strap(e.y + P * 1.6, STRAP_FROM + 0.12, 0.006, 0.026, '#111114'));
    return { cloth: merge(parts) };
  },
};

// --- Face items -----------------------------------------------------------------------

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
function moustacheHalf(F: FaceFit, s: number, y0: number, width: number, thick: number, curl: number): BufferGeometry {
  const pts = [
    [0.0, y0], [0.35, y0 - 0.008], [0.65, y0 - 0.004], [0.88, y0 + curl * 0.45], [1.0, y0 + curl],
  ].map(([u, y]) => new Vector3(s * u * width, y, F.front(u * width, y) + 0.018 + 0.012 * (1 - u)));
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
  build(species) {
    const F = faceFit(species);
    const WHITE = '#f8f7f2';
    // A thick, rounded beard below the smile, wrapping round to sideburns. Its top edge stays under
    // the smile and the eyes, so the face keeps its friendly expression.
    const A = 1.78;
    const beard = surface(40, 18, (u, v, out) => {
      const a = (u * 2 - 1) * A;
      const side = smoothstep(0.62, 1.45, Math.abs(a));
      const top = F.beardTop + F.beardRise * side;
      const bottom = F.beardBottom + 0.12 * smoothstep(0.25, 1.6, Math.abs(a));
      const y = top + (bottom - top) * v;
      const puff = F.beardPuff * Math.cos(Math.min(1, Math.abs(a) / A) * Math.PI * 0.5) ** 1.5 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.08)), 0.6);
      // Edges hug the face (no visible sheet edge); the fluff swells right after them.
      const edge = Math.min(1, Math.sin(Math.PI * v) * 3.5) * Math.min(1, (A - Math.abs(a)) / 0.3);
      const r = radiusAt(y) + 0.005 + (0.03 + puff) * edge;
      out.set(Math.sin(a) * r, y - 0.03 * Math.sin(Math.PI * v) * (1 - side), Math.cos(a) * r);
    });
    fluffy(beard, 0.014, 38, 0.4);
    const parts = [paint(beard, WHITE)];
    // Curly moustache tucked under the smile's corners (the smile stays visible).
    for (const s of [-1, 1]) {
      const m = tuft(0.06 * F.scale, 0.028 * F.scale, 0.03, s * 1.7);
      m.rotateZ(s * 0.32);
      m.translate(s * F.mouthX, F.mouthY, F.front(F.mouthX, F.mouthY) + 0.026);
      parts.push(paint(m, WHITE));
    }
    return { cloth: merge(parts) };
  },
};

const moustache: AccessoryDef = {
  build(species) {
    const F = faceFit(species);
    const parts = [-1, 1].map((s) => paint(moustacheHalf(F, s, F.moustacheY, F.moustacheW, 0.03 * F.scale, 0.045 * F.scale), '#f6f5f0'));
    return { cloth: merge(parts) };
  },
};

const redNose: AccessoryDef = {
  build(species) {
    const F = faceFit(species);
    const Y = F.noseY, R = 0.044 * (species === 'zombie' ? 1.2 : 0.95);
    const z = F.front(0, Y) + R * 0.5;
    const g = new SphereGeometry(R, 18, 14);
    g.translate(0, Y, z);
    // A soft highlight dot, painted on the upper side.
    return { shiny: merge([paint(g, (x, y, zz) => (y > Y + R * 0.5 && x < -0.006 && zz > z + R * 0.5 ? '#ff9a9a' : '#e3262f'))]) };
  },
};

const carrotNose: AccessoryDef = {
  build(species) {
    const F = faceFit(species);
    const L = 0.18 * F.scale, Y = F.noseY;
    const pts: Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const s = i / 10;
      pts.push(new Vector2(Math.max(0.0008, (0.04 * (1 - s) ** 0.9 + 0.004 * (1 - s)) * F.scale), s * L));
    }
    const g = new LatheGeometry(pts, 12);
    g.rotateX(Math.PI / 2 + 0.12); // along +Z, the tip a little down
    const base = F.front(0, Y) - 0.02;
    g.translate(0, Y, base);
    // Darker rings across the carrot.
    return { cloth: merge([paint(g, (_x, _y, z) => (Math.abs(Math.sin((z - base) * 95)) < 0.18 ? '#c9611a' : '#f08a24'))]) };
  },
};

export const GLASSES = {
  none: null,
  'space-goggles': spaceGoggles,
  'mono-shades': monoShades,
  'cyber-visor': cyberVisor,
  'pixel-monocle': pixelMonocle,
  sunglasses,
  'round-glasses': roundGlasses,
  'pixel-glasses': pixelGlasses,
  'nerd-glasses': nerdGlasses,
};

export const FACE = {
  none: null,
  'santa-beard': santaBeard,
  moustache,
  'red-nose': redNose,
  'carrot-nose': carrotNose,
};

