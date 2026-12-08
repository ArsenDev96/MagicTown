import { Color, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { BODY_PALETTES } from '../cosmetics/bodyColors';
import { merge, roundedBox, surface } from '../cosmetics/kit';
import { ALIEN, alienEyeCenter, alienFaceZ, alienFrontZ, alienR, alienSculpt, alienSurfaceR } from './anatomy';
import { col, ellipsoid, frontAz, seg, shade, smooth, smoothNormals, taperTube, type Detail } from './rigKit';
import type { RigGeometry, RigPart } from './rigTypes';

/**
 * The alien (Phase 3.12, refined in 3.12.1): a squat, wide body sculpted as one surface (the eye's
 * socket rim and the smile's puffed cheeks are part of it), with a soft lighter belly, a sheen on
 * the dome and flush organic spots; one big wide-open eye with lids and an arched brow; a wide
 * dimensional grin (thick lips, two teeth, a tongue); short chunky arms that grow out of the
 * body, mitten hands, short legs and big round feet. Horns are separate (horns.ts) so that they
 * can flex. See anatomy.ts for the frame.
 */

type Palette = (typeof BODY_PALETTES)['royal'];

const H = ALIEN.height;
const ER = ALIEN.eye.r;

/** Iris colours: outer ring, iris, inner glow. */
const IRIS = ['#0f6b35', '#35cf62', '#b4ff8f'] as const;
const WHITE = '#fbfdff';

/** Point on the sculpted body at (azimuth, height), `out` m further out. */
function bodyPoint(az: number, y: number, out = 0): Vector3 {
  const r = alienSurfaceR(az, y) + out;
  return new Vector3(Math.sin(az) * r, y, Math.cos(az) * r);
}

// --- The smile ---------------------------------------------------------------------

const MW = ALIEN.mouth.halfWidth;
const MY = ALIEN.mouth.y;
/** Upper lip line at x: rises to the corners, the left corner (+X) higher (a mischievous smirk). */
const upperLip = (x: number) => MY + 0.012 + 0.052 * (x / MW) ** 2 + 0.014 * (x / MW);
/** How far the open mouth reaches below the upper lip at x (deepest a little left of centre). */
const mouthDepth = (x: number) => 0.088 * Math.pow(Math.max(0, 1 - (x / MW) ** 2), 0.7) * (1 - 0.08 * (x / MW));
const lowerLip = (x: number) => upperLip(x) - mouthDepth(x);
const onFace = (x: number, y: number, out: number) => new Vector3(x, y, alienFrontZ(x, y) + out);

function mouth(detail: Detail, P: Palette): BufferGeometry[] {
  const inside = col(P.mouth), deep = new Color(P.mouth).multiplyScalar(0.55), tongue = col(P.tongue);
  // The opening: darkest under the upper lip (the teeth's shadow), lighter towards the tongue.
  const g = surface(seg(32, detail, 12), seg(8, detail, 4), (u, v, p) => {
    const x = (u * 2 - 1) * MW * 0.985;
    p.copy(onFace(x, upperLip(x) - v * mouthDepth(x), 0.003));
  });
  const parts = [
    shade(g, (x, y, _z, _n, out) => {
      const v = (upperLip(x) - y) / Math.max(0.001, mouthDepth(x));
      out.copy(deep).lerp(inside, smooth(0.05, 0.6, v));
    }),
  ];
  // Tongue: a soft bulge resting on the lower lip, a little left of centre, with a groove.
  const TX = -0.022, TW = 0.085;
  const tg = surface(seg(16, detail, 8), seg(6, detail, 3), (u, v, p) => {
    const x = TX + (u * 2 - 1) * TW;
    const k = 1 - ((x - TX) / TW) ** 2;
    const bottom = lowerLip(x) + 0.002;
    const top = bottom + 0.045 * Math.sqrt(Math.max(0, k)) * Math.min(1, mouthDepth(x) / 0.06);
    const y = bottom + (top - bottom) * (1 - v);
    p.copy(onFace(x, y, 0.004 + 0.011 * Math.sqrt(Math.max(0, k)) * Math.sin(Math.PI * Math.min(1, (1 - v) * 0.9 + 0.1))));
  });
  parts.push(shade(tg, (x, y, _z, _n, out) => {
    out.copy(tongue).lerp(deep, 0.25 * (1 - smooth(0.002, 0.008, Math.abs(x - TX))) * smooth(lowerLip(x) + 0.012, lowerLip(x) + 0.03, y));
  }));
  // Lips: a thin upper lip and a fuller lower lip, thickest in the middle.
  const line = (f: (x: number) => number, n: number) => {
    const pts: Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const x = (i / n * 2 - 1) * MW;
      pts.push(onFace(x, f(x), 0.0045));
    }
    return pts;
  };
  const lipC = new Color(P.dark);
  parts.push(...taperTube(line(upperLip, 16), 0, 0, seg(40, detail, 16), seg(6, detail, 4), (u) => 0.0058 + 0.0016 * Math.sin(Math.PI * u)).map((p) => shade(p, (_x, _y, _z, _n, out) => out.copy(lipC))));
  parts.push(...taperTube(line(lowerLip, 16), 0, 0, seg(40, detail, 16), seg(7, detail, 4), (u) => 0.006 + 0.0065 * Math.pow(Math.sin(Math.PI * u), 1.5)).map((p) =>
    shade(p, (_x, y, _z, n, out) => out.copy(lipC).lerp(col(P.base), 0.25 * smooth(-0.2, 0.8, n.y) * smooth(MY - 0.09, MY - 0.07, y)))));
  // Dimples curling up from both corners.
  for (const s of [-1, 1]) {
    const x0 = s * MW, y0 = upperLip(x0);
    const pts = [onFace(x0, y0, 0.004), onFace(x0 + s * 0.014, y0 + 0.008, 0.004), onFace(x0 + s * 0.018, y0 + 0.024, 0.004)];
    parts.push(...taperTube(pts, 0.0068, 0.004, 8, 5).map((p) => shade(p, P.dark)));
  }
  // Two teeth under the upper lip (the right one smaller, a cheeky gap between them).
  for (const [x, w, h] of [[-0.046, 0.044, 0.037], [0.022, 0.034, 0.029]] as const) {
    const t = roundedBox(w, h, 0.016, 0.32, seg(10, detail, 6));
    // Top edge just under the lip at its highest point over the tooth: nothing pokes through.
    const top = Math.min(upperLip(x - w / 2), upperLip(x + w / 2)) - 0.004;
    const y = top - h / 2;
    t.rotateZ(Math.atan(0.104 * x / (MW * MW) + 0.014 / MW) * 0.8);
    t.translate(x, y, alienFrontZ(x, y) + 0.004);
    parts.push(shade(t, (_x, yy, _z, _n, out) => out.set('#fffdf4').lerp(col('#e6e0d0'), smooth(y + h * 0.1, y - h * 0.5, yy))));
  }
  return parts;
}

// --- Body --------------------------------------------------------------------------

/** Spots: azimuth (0 = front), height, size, wobble seed. Back, sides, top and flanks. */
const SPOTS: readonly [number, number, number, number][] = [
  [2.6, 0.5, 0.056, 1], [3.1, 0.31, 0.07, 2], [-2.7, 0.42, 0.05, 3], [2.05, 0.23, 0.046, 4], [-2.1, 0.2, 0.06, 5],
  [-3.0, 0.6, 0.043, 6], [1.72, 0.5, 0.04, 7], [-1.68, 0.44, 0.046, 8], [2.85, 0.11, 0.046, 9], [-2.3, 0.66, 0.03, 10],
  [2.28, 0.65, 0.028, 11], [-1.05, 0.1, 0.034, 12], [1.1, 0.08, 0.03, 13],
];

/** A flush, organically outlined spot on the body (no raised edge), darker in its middle. */
function spot(detail: Detail, P: Palette, az0: number, y0: number, size: number, seed: number): BufferGeometry {
  const spotC = col(P.spot), deep = new Color(P.spot).lerp(col(P.dark), 0.35);
  const r0 = alienR(y0);
  const g = surface(seg(22, detail, 10), seg(3, detail, 2), (u, v, p) => {
    const th = -u * Math.PI * 2;
    const R = size * (1 + 0.13 * Math.sin(3 * th + seed) + 0.05 * Math.sin(5 * th + seed * 2.3));
    const rho = (1 - v) * R;
    const y = y0 + Math.sin(th) * rho * 0.92;
    const az = az0 + (Math.cos(th) * rho) / Math.max(0.05, alienR(y) || r0);
    p.copy(bodyPoint(az, y, 0.0022));
  });
  smoothNormals(g);
  return shade(g, (x, y, z, _n, out) => {
    const c = bodyPoint(az0, y0);
    out.copy(spotC).lerp(deep, 1 - smooth(0, size * 0.75, Math.hypot(x - c.x, y - c.y, z - c.z)));
  });
}

function bodyGeometry(detail: Detail, P: Palette): BufferGeometry {
  const base = col(P.base), light = col(P.light), dark = col(P.dark), blush = col(P.blush);
  const nu = seg(54, detail, 22), nv = seg(32, detail, 12);
  const g = surface(nu, nv, (u, v, p) => {
    // Rows packed closer near the poles, where the curvature is.
    const y = H * (0.5 + 0.5 * Math.cos(v * Math.PI));
    p.copy(bodyPoint(frontAz(u), y));
  });
  smoothNormals(g);
  const sheen = new Color(P.light).lerp(col('#ffffff'), 0.35);
  const parts = [
    shade(g, (x, y, z, n, out) => {
      const az = Math.atan2(x, z);
      // Darker towards the bottom and the back, lighter on the dome, a soft pale belly.
      out.copy(dark).lerp(base, smooth(0, 0.2, y));
      out.lerp(dark, 0.12 * smooth(1.6, 3.1, Math.abs(az)) * (1 - smooth(0.5, 0.72, y)));
      out.lerp(light, 0.22 * smooth(0.42, 0.74, y));
      const belly = Math.hypot(az / 0.95, (y - 0.12) / 0.13);
      out.lerp(light, 0.75 * (1 - smooth(0.55, 1, belly)));
      // A soft sheen on the upper front of the dome, where the light comes from.
      out.lerp(sheen, 0.35 * smooth(0.55, 0.95, n.y * 0.7 + n.z * 0.45 + n.x * 0.25) * smooth(0.45, 0.62, y));
      // The socket rim catches a little light; the puffed cheeks are rosy.
      out.lerp(light, 0.16 * smooth(0.006, 0.024, alienSculpt(az, y)) * smooth(ALIEN.eye.y - 0.06, ALIEN.eye.y + 0.08, y));
      for (const s of [-1, 1]) {
        const c = z > 0 ? Math.hypot((x - s * 0.205) / 0.05, (y - 0.296) / 0.034) : 9;
        out.lerp(blush, 0.8 * (1 - smooth(0.45, 1, c)));
      }
    }),
  ];
  for (const [az, y, r, seed] of SPOTS) parts.push(spot(detail, P, az, y, r, seed));
  parts.push(...mouth(detail, P));
  return merge(parts);
}

// --- Eye ---------------------------------------------------------------------------

/** Upper and lower eyelids (built around the eye's centre; they rotate about X to blink). */
function lids(detail: Detail, P: Palette): RigPart[] {
  const E = alienEyeCenter();
  const lidColor = new Color(P.base).lerp(col(P.light), 0.18);
  const line = col(P.dark);
  const w = seg(28, detail, 12), h = seg(10, detail, 5);
  // Front halves only: an open lid folds back into the socket instead of standing up behind it.
  const upper = new SphereGeometry(ER * 1.04, w, h, 0, Math.PI, 0, Math.PI / 2);
  const lower = new SphereGeometry(ER * 1.03, w, h, 0, Math.PI, Math.PI / 2, Math.PI / 2);
  // The rim (near y = 0 in the lid's frame) is a darker line: it reads as the lid's edge.
  const rim = (_x: number, y: number, _z: number, _n: Vector3, out: Color) => {
    out.copy(lidColor).lerp(line, 1 - smooth(0.01, 0.03, Math.abs(y)));
  };
  return [
    { geometry: shade(upper, rim), pivot: [E.x, E.y, E.z] },
    { geometry: shade(lower, rim), pivot: [E.x, E.y, E.z] },
  ];
}

/** Iris and pupil: caps on the front of the eyeball (built around its centre). */
function iris(detail: Detail): RigPart {
  const E = alienEyeCenter();
  const [ring, mid, glow] = IRIS.map(col);
  const A = 0.64;
  const g = new SphereGeometry(ER * 1.004, seg(36, detail, 14), seg(9, detail, 4), 0, Math.PI * 2, 0, A);
  g.rotateX(Math.PI / 2);
  const ir = shade(g, (x, y, z, _n, out) => {
    const a = Math.acos(Math.min(1, z / (ER * 1.004))) / A; // 0 centre → 1 edge
    // Radial streaks for a lively iris.
    const streak = 0.12 * Math.sin(Math.atan2(y, x) * 11) * smooth(0.4, 0.75, a) * (1 - smooth(0.85, 0.95, a));
    out.copy(glow).lerp(mid, smooth(0.38, 0.66, a) + streak).lerp(ring, smooth(0.82, 0.97, a));
  });
  const pupil = new SphereGeometry(ER * 1.009, seg(28, detail, 10), seg(5, detail, 3), 0, Math.PI * 2, 0, 0.31);
  pupil.rotateX(Math.PI / 2);
  return { geometry: merge([ir, shade(pupil, '#0d0a16')]), pivot: [E.x, E.y, E.z] };
}

function eyeball(detail: Detail): BufferGeometry {
  const E = alienEyeCenter();
  const g = new SphereGeometry(ER, seg(32, detail, 14), seg(20, detail, 10));
  g.translate(E.x, E.y, E.z);
  const edge = col('#cfd8ee'), white = col(WHITE);
  return shade(g, (_x, _y, _z, n, out) => out.copy(white).lerp(edge, (1 - Math.max(0, n.z)) ** 2));
}

function glints(detail: Detail): BufferGeometry {
  const E = alienEyeCenter();
  const parts: BufferGeometry[] = [];
  for (const [dx, dy, r] of [[-0.36, 0.36, 0.03], [0.3, -0.26, 0.013], [-0.16, 0.5, 0.009]] as const) {
    const d = new Vector3(dx, dy, 1).normalize();
    const g = new SphereGeometry(r, seg(12, detail, 6), seg(8, detail, 4));
    g.scale(1, 1, 0.35);
    g.lookAt(d);
    g.translate(E.x + d.x * ER * 1.01, E.y + d.y * ER * 1.01, E.z + d.z * ER * 1.01);
    parts.push(shade(g, '#ffffff'));
  }
  return merge(parts);
}

/** A thick, arched brow over the socket rim, higher and fuller at its outer (+X) end. */
function brow(detail: Detail, P: Palette): RigPart {
  const E = alienEyeCenter();
  const R = ER + 0.048;
  const pts: Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * (0.17 + 0.66 * (i / 10));
    const x = Math.cos(a) * R * 1.02, y = E.y + Math.sin(a) * R * 0.9 + 0.022 * Math.cos(a);
    pts.push(new Vector3(x, y, alienFaceZ(x, y) + 0.011));
  }
  const top = pts[5].clone();
  const g = taperTube(pts, 0, 0, seg(24, detail, 10), seg(8, detail, 5), (u) => 0.006 + 0.019 * Math.pow(Math.sin(Math.PI * u), 0.55) * (1.15 - 0.3 * u));
  const m = merge(g.map((p) => shade(p, (_x, _y, _z, n, out) => out.copy(col(P.dark)).lerp(col(P.base), 0.18 * smooth(0.3, 1, n.y)))));
  m.translate(-top.x, -top.y, -top.z);
  return { geometry: m, pivot: [top.x, top.y, top.z] };
}

// --- Limbs -------------------------------------------------------------------------

/**
 * Arm (arm-local, hanging from the shoulder pivot inside the body): a round shoulder that swells
 * out of the body, a short thick forearm and a mitten hand with a thumb.
 */
function arm(detail: Detail, P: Palette, s: number): BufferGeometry {
  const base = col(P.base), light = col(P.light), dark = col(P.dark);
  const r = seg(12, detail, 6);
  const paint = (g: BufferGeometry) => shade(g, (_x, y, _z, _n, out) => out.copy(base).lerp(dark, 0.15 * smooth(0.0, 0.04, y)).lerp(light, 0.16 * smooth(-0.09, -0.15, y)));
  const shoulder = ellipsoid(0.07, 0.074, 0.068, 0, 0.004, 0, seg(14, detail, 8), seg(10, detail, 6));
  const fore = taperTube([new Vector3(0, 0, 0), new Vector3(0, -0.045, 0.005), new Vector3(0, -0.09, 0.012)], 0.068, 0.058, seg(8, detail, 4), r, (u) => 0.068 - 0.012 * u + 0.004 * Math.sin(Math.PI * u));
  const hand = ellipsoid(0.072, 0.066, 0.064, 0, -0.128, 0.016, seg(16, detail, 8), seg(12, detail, 6));
  const thumb = ellipsoid(0.028, 0.036, 0.026, -s * 0.05, -0.108, 0.05, seg(10, detail, 6), seg(8, detail, 4));
  return merge([paint(shoulder), ...fore.map(paint), paint(hand), paint(thumb)]);
}

/** Leg (leg-local, the sole at y = −hipY): a short chunky leg on a big round foot with toe bumps. */
function leg(detail: Detail, P: Palette): BufferGeometry {
  const base = col(P.base), foot = col(P.foot), dark = col(P.dark), light = col(P.light);
  const r = seg(12, detail, 6);
  const G = -ALIEN.hipY;
  const shin = taperTube([new Vector3(0, 0.03, 0), new Vector3(0, -0.04, 0.004), new Vector3(0, -0.095, 0.012)], 0.074, 0.066, seg(8, detail, 4), r);
  const sole = ellipsoid(0.09, 0.062, 0.122, 0, G + 0.062, 0.045, seg(20, detail, 10), seg(14, detail, 8));
  const parts = [
    ...shin.map((g) => shade(g, (_x, y, _z, _n, out) => out.copy(base).lerp(foot, smooth(-0.06, -0.11, y)))),
    shade(sole, (_x, y, _z, n, out) => out.copy(foot).lerp(light, 0.18 * smooth(0.3, 0.9, n.y)).lerp(dark, 1 - smooth(G + 0.008, G + 0.02, y))),
  ];
  for (const x of [-0.042, 0, 0.042]) {
    const toe = ellipsoid(0.032, 0.03, 0.03, x, G + 0.034, 0.138 - Math.abs(x) * 0.35, seg(10, detail, 6), seg(8, detail, 4));
    parts.push(shade(toe, (_x, y, _z, _n, out) => out.copy(foot).lerp(light, 0.22).lerp(dark, 1 - smooth(G + 0.006, G + 0.016, y))));
  }
  return merge(parts);
}

export function buildAlien(detail: Detail, colorId: string): RigGeometry {
  const P = BODY_PALETTES[colorId as keyof typeof BODY_PALETTES] ?? BODY_PALETTES.royal;
  return {
    body: bodyGeometry(detail, P),
    head: null,
    eyes: eyeball(detail),
    iris: iris(detail),
    glints: glints(detail),
    lids: lids(detail, P),
    brows: [brow(detail, P)],
    arms: [arm(detail, P, 1), arm(detail, P, -1)],
    legs: ((g) => [g, g] as [BufferGeometry, BufferGeometry])(leg(detail, P)),
  };
}

