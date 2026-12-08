import { CatmullRomCurve3, Color, CylinderGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type BufferGeometry } from 'three';
import { BODY_PALETTES } from '../cosmetics/bodyColors';
import { merge, roundedBox, surface } from '../cosmetics/kit';
import { ZOMBIE, zombieEyeCenter, zombieHeadFrontZ, zombieHeadPoint, zombieTorsoR } from './anatomy';
import { col, ellipsoid, frontAz, orient, profileLathe, seg, shade, smooth, smoothNormals, taperTube, type Detail } from './rigKit';
import type { RigGeometry, RigPart } from './rigTypes';

/**
 * The zombie (Phase 3.12, refined in 3.12.1): an oversized, sculpted, slightly lopsided green head
 * (muzzle, brow ridge, a bulge on one side, a chin a little off centre) with small ears, two
 * mismatched eyes in soft sockets, a small nose set into the face and a lopsided grin with a buck
 * tooth and a puffed cheek; a short neck on a compact torso in a T-shirt (the jacket is an
 * accessory, jackets.ts); short arms with stubby fingers, short legs in rolled-up jeans and round
 * cartoon boots. Funny, friendly, nothing gory. See anatomy.ts for the frames (head parts are
 * head-local).
 */

type Palette = (typeof BODY_PALETTES)['zombie-green'];

const HD = ZOMBIE.head;
const SHIRT = '#eceae2', PANTS = '#3b4b70', PATCH = '#7c8fb8', BOOT = '#7a4a2a', TOE = '#9a6238', SOLE = '#2b201b', BROW = '#2c2236';

const v3 = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z);
/** Point on the face at (x, y) (head-local), `out` m in front of it. */
const onFace = (x: number, y: number, out: number) => new Vector3(x, y, zombieHeadFrontZ(x, y) + out);

// --- Head --------------------------------------------------------------------------

const MW = ZOMBIE.mouth.halfWidth;
const MY = ZOMBIE.mouth.y;
/** Lopsided grin: the left corner (+X) much higher than the right, a fuller left side. */
const upperLip = (x: number) => MY + 0.01 + 0.03 * (x / MW) ** 2 + 0.024 * (x / MW);
const mouthDepth = (x: number) => 0.062 * Math.pow(Math.max(0, 1 - (x / MW) ** 2), 0.75) * (1 + 0.12 * (x / MW));
const lowerLip = (x: number) => upperLip(x) - mouthDepth(x);

function headGeometry(detail: Detail, P: Palette): BufferGeometry {
  const base = col(P.base), light = col(P.light), dark = col(P.dark), blush = col(P.blush), socket = new Color(P.spot).lerp(col('#7a5a9a'), 0.25);
  const nu = seg(48, detail, 20), nv = seg(36, detail, 14);
  const g = surface(nu, nv, (u, v, p) => {
    // Rows a little denser across the face's height.
    const t = v + 0.1 * Math.sin(2 * Math.PI * v);
    const el = Math.PI / 2 - t * Math.PI;
    p.copy(v3(zombieHeadPoint(frontAz(u), el)));
  });
  smoothNormals(g);
  const eyes = [zombieEyeCenter(0), zombieEyeCenter(1)];
  const parts = [
    shade(g, (x, y, z, _n, out) => {
      out.copy(dark).lerp(base, smooth(HD.y - HD.ry, HD.y - 0.1, y));
      out.lerp(light, 0.4 * smooth(HD.y + 0.05, HD.y + 0.24, y) * smooth(-0.1, 0.2, z));
      if (z > 0) {
        // Rosy cheeks beside the grin (the puffed left one more), soft shadows under the eyes.
        const cl = Math.hypot((x - 0.15) / 0.07, (y - (MY + 0.05)) / 0.055);
        const cr = Math.hypot((x + 0.14) / 0.06, (y - (MY + 0.035)) / 0.05);
        out.lerp(blush, 0.45 * (1 - smooth(0.5, 1, cl)) + 0.3 * (1 - smooth(0.5, 1, cr)));
        for (const e of eyes) {
          const d = Math.hypot((x - e.x) / (e.r * 1.25), (y - (e.y - e.r * 0.55)) / (e.r * 0.75));
          out.lerp(socket, 0.5 * (1 - smooth(0.45, 1, d)) * smooth(e.y - e.r * 0.2, e.y - e.r * 0.75, y));
        }
      }
    }),
  ];
  // Ears: small and round, the left one a little lower and floppier.
  for (const s of [-1, 1]) {
    const y = ZOMBIE.ear.y - (s > 0 ? 0.02 : 0);
    const at = v3(zombieHeadPoint(s * 1.62, Math.asin((y - HD.y) / HD.ry), -0.012));
    const ear = ellipsoid(0.03, 0.064, 0.052, 0, 0, 0, seg(14, detail, 8), seg(10, detail, 6));
    const inner = ellipsoid(0.013, 0.038, 0.031, s * 0.016, 0, 0.004, seg(10, detail, 6), seg(8, detail, 4));
    for (const e of [ear, inner]) {
      e.rotateZ(s * (s > 0 ? -0.38 : -0.12));
      e.rotateY(s * 0.25);
      e.translate(at.x + s * 0.012, at.y, at.z - 0.015);
    }
    parts.push(shade(ear, (_x, _y, _z, n, out) => out.copy(base).lerp(dark, 0.2 * smooth(0.2, -0.6, n.y))), shade(inner, P.spot));
  }
  // Nose: a small round nose sunk into the muzzle, its base the colour of the face, with nostrils.
  const N = ZOMBIE.nose;
  const nz = zombieHeadFrontZ(N.x, N.y);
  const nose = ellipsoid(N.r, N.r * 0.86, N.r * 0.9, N.x, N.y, nz - N.r * 0.12, seg(16, detail, 8), seg(12, detail, 6));
  const tip = col(P.foot).clone().lerp(col(P.blush), 0.35);
  parts.push(shade(nose, (_x, y, z, n, out) => {
    out.copy(base).lerp(tip, smooth(nz - 0.004, nz + 0.022, z)).lerp(light, 0.4 * smooth(0.55, 0.95, n.y * 0.6 + n.z * 0.6) * smooth(N.y, N.y + N.r * 0.8, y));
  }));
  for (const s of [-1, 1]) {
    const nx = N.x + s * 0.017, ny = N.y - N.r * 0.52;
    const nostril = ellipsoid(0.008, 0.006, 0.004, 0, 0, 0, seg(8, detail, 6), seg(6, detail, 4));
    orient(nostril, new Vector3(nx, ny, nz - N.r * 0.12 + N.r * 0.66), new Vector3(s * 0.2, -0.75, 0.6));
    parts.push(shade(nostril, P.mouth));
  }
  parts.push(...mouth(detail, P));
  return merge(parts);
}

function mouth(detail: Detail, P: Palette): BufferGeometry[] {
  const inside = col(P.mouth), deep = new Color(P.mouth).multiplyScalar(0.55), tongue = col(P.tongue);
  const parts: BufferGeometry[] = [];
  const g = surface(seg(28, detail, 10), seg(7, detail, 3), (u, v, p) => {
    const x = (u * 2 - 1) * MW * 0.985;
    p.copy(onFace(x, upperLip(x) - v * mouthDepth(x), 0.003));
  });
  parts.push(shade(g, (x, y, _z, _n, out) => {
    const v = (upperLip(x) - y) / Math.max(0.001, mouthDepth(x));
    out.copy(deep).lerp(inside, smooth(0.05, 0.65, v));
  }));
  // A little tongue on the low (right) side.
  const TX = -0.04, TW = 0.055;
  const tg = surface(seg(12, detail, 6), seg(5, detail, 3), (u, v, p) => {
    const x = TX + (u * 2 - 1) * TW;
    const k = Math.max(0, 1 - ((x - TX) / TW) ** 2);
    const bottom = lowerLip(x) + 0.002;
    const y = bottom + 0.026 * Math.sqrt(k) * Math.min(1, mouthDepth(x) / 0.04) * (1 - v);
    p.copy(onFace(x, y, 0.004 + 0.008 * Math.sqrt(k) * (1 - v * v)));
  });
  parts.push(shade(tg, (_x, _y, _z, _n, out) => out.copy(tongue)));
  // Lips: a thin upper lip, a fuller lower lip, each a smooth tube along the line.
  const line = (f: (x: number) => number) => {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const x = (i / 14 * 2 - 1) * MW;
      pts.push(onFace(x, f(x), 0.0045));
    }
    return pts;
  };
  const lip = new Color(P.dark);
  parts.push(...taperTube(line(upperLip), 0, 0, seg(36, detail, 14), seg(6, detail, 4), (u) => 0.0055 + 0.0012 * Math.sin(Math.PI * u)).map((p) => shade(p, (_x, _y, _z, _n, out) => out.copy(lip))));
  parts.push(...taperTube(line(lowerLip), 0, 0, seg(36, detail, 14), seg(7, detail, 4), (u) => 0.0058 + 0.006 * Math.pow(Math.sin(Math.PI * u), 1.4)).map((p) =>
    shade(p, (_x, _y, _z, n, out) => out.copy(lip).lerp(col(P.base), 0.22 * smooth(-0.2, 0.8, n.y)))));
  // Corner creases: the high corner curls up into the puffed cheek.
  for (const s of [-1, 1]) {
    const x0 = s * MW, y0 = upperLip(x0);
    const pts = [onFace(x0, y0, 0.004), onFace(x0 + s * 0.012, y0 + (s > 0 ? 0.012 : 0.004), 0.004), onFace(x0 + s * 0.014, y0 + (s > 0 ? 0.028 : 0.01), 0.004)];
    parts.push(...taperTube(pts, 0.0062, 0.0035, 8, 5).map((p) => shade(p, P.dark)));
  }
  // A big buck tooth and a small one, wholly under the upper lip (nothing pokes through it).
  for (const [x, w, h] of [[-0.03, 0.04, 0.044], [0.05, 0.026, 0.024]] as const) {
    const t = roundedBox(w, h, 0.016, 0.3, seg(10, detail, 6));
    const top = Math.min(upperLip(x - w / 2), upperLip(x + w / 2)) - 0.004;
    const y = top - h / 2;
    t.rotateZ(Math.atan(0.06 * x / (MW * MW) + 0.024 / MW) * 0.7);
    t.translate(x, y, zombieHeadFrontZ(x, y) + 0.005);
    parts.push(shade(t, (_x, yy, _z, _n, out) => out.set('#fbf8e8').lerp(col('#ddd7bd'), smooth(y + h * 0.1, y - h * 0.5, yy))));
  }
  return parts;
}

// --- Eyes --------------------------------------------------------------------------

/** Where each pupil looks (eye-local direction): the big one up and out, the small one in and down. */
const GAZE: readonly [number, number, number][] = [[0.26, 0.16, 1], [0.22, -0.1, 1]];

function eyes(detail: Detail): { eyes: BufferGeometry; glints: BufferGeometry } {
  const white = col('#f8f6e6'), edge = col('#d9d5bb'), irisC = col('#6b4b2e'), irisIn = col('#9b7446');
  const balls: BufferGeometry[] = [], shine: BufferGeometry[] = [];
  for (const i of [0, 1] as const) {
    const e = zombieEyeCenter(i);
    const c = new Vector3(e.x, e.y, e.z);
    const ball = new SphereGeometry(e.r, seg(22, detail, 10), seg(16, detail, 8));
    ball.translate(e.x, e.y, e.z);
    balls.push(shade(ball, (_x, _y, _z, n, out) => out.copy(white).lerp(edge, (1 - Math.max(0, n.z)) ** 2)));
    const dir = new Vector3(...GAZE[i]).normalize();
    const A = i === 0 ? 0.5 : 0.56;
    const ir = new SphereGeometry(e.r * 1.006, seg(22, detail, 10), seg(6, detail, 3), 0, Math.PI * 2, 0, A);
    ir.rotateX(Math.PI / 2);
    orient(ir, c, dir);
    balls.push(shade(ir, (x, y, z, _n, out) => {
      const a = new Vector3(x - c.x, y - c.y, z - c.z).normalize().angleTo(dir) / A;
      out.copy(irisIn).lerp(irisC, smooth(0.5, 0.95, a));
    }));
    const pupil = new SphereGeometry(e.r * 1.012, seg(20, detail, 8), seg(5, detail, 3), 0, Math.PI * 2, 0, A * 0.62);
    pupil.rotateX(Math.PI / 2);
    orient(pupil, c, dir);
    balls.push(shade(pupil, '#120d18'));
    // Catch-light on the iris, low enough to stay under the upper lid and flat on the eyeball.
    const gl = new SphereGeometry(e.r * 0.15, seg(10, detail, 6), seg(8, detail, 4));
    gl.scale(1, 1, 0.3);
    const gd = dir.clone().add(new Vector3(-0.2, 0.14, 0)).normalize();
    gl.lookAt(gd);
    gl.translate(c.x + gd.x * e.r, c.y + gd.y * e.r, c.z + gd.z * e.r);
    shine.push(shade(gl, '#ffffff'));
  }
  return { eyes: merge(balls), glints: merge(shine) };
}

/** Upper lids, one per eye (front half-shells, built around the eye's centre). */
function lids(detail: Detail, P: Palette): RigPart[] {
  const lid = new Color(P.base).lerp(col(P.dark), 0.12);
  const line = col(P.dark);
  return ([0, 1] as const).map((i) => {
    const e = zombieEyeCenter(i);
    const g = new SphereGeometry(e.r * 1.07, seg(20, detail, 10), seg(8, detail, 5), 0, Math.PI, 0, Math.PI / 2);
    const geometry = shade(g, (_x, y, _z, _n, out) => out.copy(lid).lerp(line, 1 - smooth(0.008, 0.026, Math.abs(y))));
    return { geometry, pivot: [e.x, e.y, e.z] as [number, number, number] };
  });
}

/** Brows: the big eye's high and arched, the small eye's low and flat. Thick, tapered tubes. */
function brows(detail: Detail): RigPart[] {
  const specs = [
    { i: 0 as const, dy: 0.06, tilt: 0.3, len: 0.078, arch: 0.014 },
    { i: 1 as const, dy: 0.034, tilt: -0.1, len: 0.066, arch: 0.004 },
  ];
  return specs.map(({ i, dy, tilt, len, arch }) => {
    const e = zombieEyeCenter(i);
    const cy = e.y + e.r + dy * 0.5;
    const pts: Vector3[] = [];
    for (let k = 0; k <= 6; k++) {
      const u = k / 6 - 0.5;
      const x = e.x + u * len * 2 * Math.cos(tilt), y = cy + u * len * 2 * Math.sin(tilt) * Math.sign(e.x) + arch * (1 - 4 * u * u);
      pts.push(onFace(x, y, 0.011));
    }
    const mid = pts[3].clone();
    const g = merge(taperTube(pts, 0, 0, seg(16, detail, 6), seg(7, detail, 4), (u) => 0.006 + 0.012 * Math.pow(Math.sin(Math.PI * u), 0.5) * (1.1 - 0.25 * u)).map((p) => shade(p, BROW)));
    g.translate(-mid.x, -mid.y, -mid.z);
    return { geometry: g, pivot: [mid.x, mid.y, mid.z] as [number, number, number] };
  });
}

// --- Torso and limbs ---------------------------------------------------------------

function torso(detail: Detail, P: Palette): BufferGeometry {
  const shirt = col(SHIRT), pants = col(PANTS), skin = col(P.base), belt = col('#3a2a22'), skinDark = col(P.dark);
  const top = ZOMBIE.torsoH;
  const lathe = profileLathe((y) => (y < top - 0.0005 ? zombieTorsoR(y) : 0), 0, top, seg(22, detail, 10), seg(36, detail, 14));
  const body = shade(lathe, (_x, y, _z, _n, out) => {
    if (y < 0.04) out.copy(pants);
    else if (y < 0.054) out.copy(belt);
    else if (y > top - 0.028) out.copy(skin);
    else out.copy(shirt);
  });
  // Ribbed T-shirt neckline round the base of the neck.
  const ny = top - 0.03;
  const collar = new TorusGeometry(zombieTorsoR(ny) + 0.001, 0.009, seg(6, detail, 4), seg(28, detail, 12));
  collar.rotateX(Math.PI / 2);
  collar.translate(0, ny, 0);
  // The neck: a short column from the shoulders up into the head, darker underneath the jaw.
  const neck = new CylinderGeometry(ZOMBIE.neckR, ZOMBIE.neckR * 1.08, 0.12, seg(18, detail, 8), 1, true);
  neck.translate(0, top + 0.03, 0);
  return merge([body, shade(collar, '#d6d3c8'), shade(neck, (_x, y, _z, _n, out) => out.copy(skin).lerp(skinDark, 0.35 * smooth(top - 0.01, top + 0.05, y)))]);
}

function arm(detail: Detail, P: Palette, s: number): BufferGeometry {
  const skin = col(P.base), dark = col(P.dark);
  const r = seg(10, detail, 6);
  const paintSkin = (g: BufferGeometry) => shade(g, (_x, y, _z, _n, out) => out.copy(skin).lerp(dark, 0.3 * smooth(-0.22, -0.26, y)));
  const upper = taperTube([new Vector3(0, 0.03, 0), new Vector3(0, -0.07, 0.004), new Vector3(0, -0.165, 0.01)], 0.042, 0.036, seg(8, detail, 4), r);
  const hand = ellipsoid(0.05, 0.052, 0.044, 0, -0.198, 0.012, seg(14, detail, 8), seg(10, detail, 6));
  const parts = [...upper.map(paintSkin), paintSkin(hand)];
  for (const x of [-0.025, 0, 0.025]) {
    parts.push(...taperTube([new Vector3(x, -0.215, 0.02), new Vector3(x * 1.1, -0.245, 0.03), new Vector3(x * 1.15, -0.262, 0.036)], 0.0155, 0.013, 4, seg(6, detail, 4)).map(paintSkin));
  }
  parts.push(paintSkin(ellipsoid(0.017, 0.027, 0.017, -s * 0.04, -0.188, 0.035, seg(8, detail, 6), seg(6, detail, 4))));
  // Short T-shirt sleeve (hidden under a jacket's sleeve).
  const sleeve = taperTube([new Vector3(0, 0.012, 0), new Vector3(0, -0.06, 0.005)], 0.052, 0.048, 2, seg(12, detail, 6));
  parts.push(shade(sleeve[0], SHIRT), shade(ellipsoid(0.052, 0.034, 0.052, 0, 0.012, 0, seg(12, detail, 6), seg(6, detail, 4)), SHIRT));
  return merge(parts);
}

/** Leg (leg-local, the sole at y = −hipY): jeans with a rolled cuff and a round cartoon boot. */
function leg(detail: Detail, patch: boolean): BufferGeometry {
  const pants = col(PANTS), patchC = col(PATCH);
  const G = -ZOMBIE.hipY;
  const r = seg(10, detail, 6);
  const parts = taperTube([new Vector3(0, 0.045, 0), new Vector3(0, -0.05, 0.005), new Vector3(0, G + 0.085, 0.008)], 0.058, 0.054, seg(8, detail, 4), r).map((g) =>
    shade(g, (x, y, z, _n, out) => {
      out.copy(pants);
      if (patch && z > 0.02 && Math.abs(x) < 0.03 && Math.abs(y + 0.045) < 0.026) out.copy(patchC);
    }),
  );
  const cuff = new TorusGeometry(0.055, 0.014, seg(8, detail, 4), seg(18, detail, 8));
  cuff.rotateX(Math.PI / 2);
  cuff.translate(0, G + 0.09, 0.008);
  parts.push(shade(cuff, '#4c5f8a'));
  // Boot: a rounded shaft, a big round toe cap and a rounded heel on a thick soft sole.
  const boot = col(BOOT), toe = col(TOE);
  const paintBoot = (g: BufferGeometry) => shade(g, (_x, y, z, n, out) => out.copy(boot).lerp(toe, 0.6 * smooth(0.03, 0.09, z) * smooth(0, 0.8, n.y + n.z * 0.5)).lerp(col('#3b2414'), 0.35 * (1 - smooth(G + 0.012, G + 0.03, y))));
  const shaft = ellipsoid(0.06, 0.05, 0.062, 0, G + 0.062, 0.004, seg(12, detail, 8), seg(9, detail, 6));
  const front = ellipsoid(0.064, 0.048, 0.078, 0, G + 0.046, 0.052, seg(16, detail, 8), seg(10, detail, 6));
  const heel = ellipsoid(0.058, 0.042, 0.05, 0, G + 0.044, -0.026, seg(12, detail, 8), seg(8, detail, 6));
  parts.push(paintBoot(shaft), paintBoot(front), paintBoot(heel));
  const sole = ellipsoid(0.069, 0.016, 0.112, 0, G + 0.015, 0.026, seg(16, detail, 8), seg(6, detail, 4));
  parts.push(shade(sole, SOLE));
  // Two laces across the top of the toe.
  for (const [y, z] of [[G + 0.082, 0.034], [G + 0.074, 0.056]] as const) {
    const lace = new TubeGeometry(new CatmullRomCurve3([new Vector3(-0.024, y - 0.004, z - 0.006), new Vector3(0, y + 0.004, z + 0.004), new Vector3(0.024, y - 0.004, z - 0.006)]), 8, 0.0042, 5);
    parts.push(shade(lace, '#f1e6cf'));
  }
  return merge(parts);
}

export function buildZombie(detail: Detail, colorId: string): RigGeometry {
  const P = BODY_PALETTES[colorId as keyof typeof BODY_PALETTES] ?? BODY_PALETTES['zombie-green'];
  const e = eyes(detail);
  return {
    body: torso(detail, P),
    head: headGeometry(detail, P),
    eyes: e.eyes,
    iris: null,
    glints: e.glints,
    lids: lids(detail, P),
    brows: brows(detail),
    arms: [arm(detail, P, 1), arm(detail, P, -1)],
    legs: [leg(detail, true), leg(detail, false)],
  };
}
