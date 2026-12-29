import { CatmullRomCurve3, LatheGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry } from 'three';
import { zombieHeadPoint, zombieHeadTop } from '../species/anatomy';
import { smoothNormals, taperTube } from '../species/rigKit';
import type { AccessoryDef } from './types';
import { fluffy, merge, paint, surface } from './kit';

/**
 * Zombie hairstyles (Phase 3.12, rebuilt in 3.12.1), in the head-local frame (see anatomy.ts).
 * Every style that covers the scalp sits on a continuous base shell that follows the sculpted
 * head a little above its surface (no scalp shows through anywhere) and tucks into the skin at
 * its edge (no sheet edge shows). Tufts are rounded, overlapping teardrops, not spikes. Most hats
 * cover the hair (it is hidden under them); crowns and antlers leave it showing.
 */

const DARK = '#2c2236', SHINE = '#4b3a5e';

/** Point on the head in the direction (dx, dy, dz) from its centre, `out` m above the surface. */
function headAt(dx: number, dy: number, dz: number, out: number): Vector3 {
  const len = Math.hypot(dx, dy, dz);
  const p = zombieHeadPoint(Math.atan2(dx, dz), Math.asin(Math.max(-1, Math.min(1, dy / len))), out);
  return new Vector3(p.x, p.y, p.z);
}

/** Direction at polar angle `pol` from the top and azimuth `az` (0 = front). */
const dirAt = (pol: number, az: number) => new Vector3(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az));

/** Point on the head at polar angle `pol` from the top and azimuth `az`, `out` m above it. */
function onHead(pol: number, az: number, out: number): Vector3 {
  const d = dirAt(pol, az);
  return headAt(d.x, d.y, d.z, out);
}

/** Outward surface normal at (pol, az), estimated from neighbouring points. */
function normalAt(pol: number, az: number): Vector3 {
  const e = 0.01;
  const p = onHead(pol, az, 0);
  const a = onHead(pol + e, az, 0).sub(p);
  const b = onHead(pol, az + e, 0).sub(p);
  const n = new Vector3().crossVectors(b, a).normalize();
  // Pointing away from the head's middle.
  if (n.dot(p.clone().setY(p.y - zombieHeadTop() * 0.5)) < 0) n.negate();
  return pol < 0.02 ? new Vector3(0, 1, 0) : n;
}

/**
 * A continuous hair base over the top of the head, down to `edge(az)` (polar angle): `lift` m
 * above the skin with a soft lumpy texture, tucking under the skin along its edge.
 */
function base(edge: (az: number) => number, lift: number, nu = 56, nv = 14, lumps = 0.006): BufferGeometry {
  const g = surface(nu, nv, (u, v, p) => {
    const az = -Math.PI + u * Math.PI * 2;
    const pol = edge(az) * v;
    const tuck = Math.min(1, (1 - v) / 0.12); // 0 at the edge
    const out = (lift + lumps * Math.sin(az * 9 + pol * 11) * Math.sin(az * 4 - pol * 7)) * tuck - 0.004 * (1 - tuck);
    p.copy(onHead(pol, az, out));
  });
  return smoothNormals(g);
}

/**
 * A rounded teardrop tuft from `root` along `dir`, curving by `bend` each step: fat near its root,
 * a round tip (no spikes).
 */
function tuft(root: Vector3, dir: Vector3, bend: Vector3, length: number, r0: number, radial = 9, tip = 0.38): BufferGeometry[] {
  const pts: Vector3[] = [];
  const p = root.clone(), d = dir.clone().normalize();
  for (let i = 0; i <= 4; i++) {
    pts.push(p.clone());
    p.addScaledVector(d, length / 4);
    d.add(bend).normalize();
  }
  return taperTube(pts, 0, 0, 8, radial, (u) => r0 * (tip + (1 - tip) * Math.pow(1 - u, 0.8)) * (0.85 + 0.3 * Math.sin(Math.PI * Math.min(1, u * 1.6))));
}

/** Paint for hair: a little lighter on top, where the light catches it. */
const hairPaint = (baseColor: string, shine: string, top: number) => (_x: number, y: number) => (y > top ? shine : baseColor);

const messyTufts = (dark: string, shine: string): AccessoryDef => ({
  build() {
    // A full base (forehead hairline, round over the ears, low at the back) under a crown of
    // rounded tufts sticking out every which way; the front ones flop forward.
    const edge = (az: number) => 0.8 + 0.5 * ((1 - Math.cos(az)) / 2) ** 1.2 + 0.05 * Math.sin(az * 6);
    const TOP = zombieHeadTop();
    const parts: BufferGeometry[] = [paint(base(edge, 0.016, 44, 12), hairPaint(dark, shine, TOP - 0.02))];
    // Clumps lying on the head in three overlapping rings, swept round to the right and a little
    // forward (a slept-on look), with two flicks standing up on the crown.
    const clump = (pol: number, az: number, len: number, r0: number, sweep: number, lift: number) => {
      const root = onHead(pol, az, 0.006);
      const n = normalAt(pol, az);
      // Sweep direction: along the surface, towards -X (the right) and the front.
      const t = new Vector3(-1, 0, 0.12).addScaledVector(n, -new Vector3(-1, 0, 0.12).dot(n)).normalize();
      const dir = t.multiplyScalar(sweep).addScaledVector(n, lift);
      parts.push(...tuft(root, dir, n.clone().multiplyScalar(-0.1 * sweep), len, r0, 8, 0.5).map((g) => paint(g, hairPaint(dark, shine, root.y + 0.02))));
    };
    for (let k = 0; k < 8; k++) {
      const az = -Math.PI + (k + 0.5) * (Math.PI / 4);
      clump(edge(az) - 0.24, az, 0.075, 0.05, 1, 0.4);
    }
    for (let k = 0; k < 6; k++) clump(0.48, -Math.PI + (k + 0.2) * (Math.PI / 3), 0.08, 0.054, 1, 0.5);
    for (let k = 0; k < 3; k++) clump(0.2, (k / 3) * Math.PI * 2 + 0.4, 0.08, 0.054, 0.9, 0.6);
    clump(0.05, 0.6, 0.095, 0.044, 0.35, 1);
    clump(0.14, -2.2, 0.085, 0.042, 0.45, 1);
    return { cloth: merge(parts) };
  },
});

const mohawk: AccessoryDef = {
  build() {
    const PINK = '#ff4fa3', ROOT = '#c22f7a', LIGHT = '#ff8cc6';
    const parts: BufferGeometry[] = [];
    // A narrow base strip from the forehead over the top to the nape.
    const strip = surface(10, 40, (u, v, p) => {
      const t = -1.0 + v * 2.25; // front (negative) → back
      const s = u * 2 - 1;
      const tuck = Math.min(1, (1 - Math.abs(s)) / 0.3);
      p.copy(headAt(s * 0.16, Math.cos(t), -Math.sin(t), 0.012 * tuck - 0.004 * (1 - tuck)));
    });
    parts.push(paint(smoothNormals(strip), ROOT));
    // A row of rounded fins, tallest in the middle, sweeping back.
    for (let i = 0; i < 7; i++) {
      const t = -0.82 + (i / 6) * 1.85;
      const dir = new Vector3(0, Math.cos(t), -Math.sin(t));
      const root = headAt(dir.x, dir.y, dir.z, 0.002);
      const len = 0.085 + 0.06 * Math.cos(((i - 3) / 3.5) * Math.PI * 0.5);
      for (const g of tuft(root, dir.clone().add(new Vector3(0, 0, -0.3)), new Vector3(0, -0.02, -0.1), len, 0.05, 8, 0.55)) {
        // Flattened sideways round the fin's own axis: a fin, not a cone.
        const pos = g.attributes.position;
        for (let k = 0; k < pos.count; k++) pos.setX(k, pos.getX(k) * 0.5);
        g.computeVertexNormals();
        parts.push(paint(g, (_x, y) => (y < root.y + 0.03 ? ROOT : y > root.y + len * 0.55 ? LIGHT : PINK)));
      }
    }
    return { cloth: merge(parts) };
  },
};

const combover: AccessoryDef = {
  build() {
    // Strands combed from a low parting on the left over the top: a hopeful comb-over. The base
    // is tilted, so the parting sits low on the left and the hair is thin on the right.
    const COLOR = '#3a2c25', STRAND = '#5e4a3e';
    const edge = (az: number) => 0.95 + 0.4 * Math.sin(az) * 0.5 + 0.2 * ((1 - Math.cos(az)) / 2);
    const g = base(edge, 0.011, 56, 14, 0.002);
    const strands = paint(g, (x, y, z) => (Math.sin(z * 110 + x * 20 + y * 30) > 0.6 ? STRAND : COLOR));
    // One rebellious curl at the front.
    const root = onHead(0.55, -0.25, 0.006);
    const curl = tuft(root, new Vector3(0.1, 0.6, 1), new Vector3(0.05, -0.28, -0.2), 0.08, 0.016, 7);
    return { cloth: merge([strands, ...curl.map((c) => paint(c, COLOR))]) };
  },
};

const puff: AccessoryDef = {
  build() {
    // A big round cloud of curls on top of the head, its rim tucked down round the crown.
    const BROWN = '#4a2f24', LIGHT = '#6a4635';
    const TOP = zombieHeadTop();
    const pts: Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI;
      pts.push(new Vector2(Math.max(0.0005, Math.sin(a) * 0.31), TOP - 0.18 + (1 - Math.cos(a)) * 0.155));
    }
    const g = fluffy(new LatheGeometry(pts.reverse(), 32), 0.022, 26, 2.2);
    g.translate(0.008, 0, -0.022);
    const parts = [paint(g, (x, y, z) => (Math.sin(x * 60) * Math.sin(z * 60 + y * 30) > 0.5 ? LIGHT : BROWN))];
    // A base under the cloud, so no scalp shows between it and the head at any angle.
    parts.push(paint(base((az) => 0.95 + 0.15 * ((1 - Math.cos(az)) / 2), 0.01, 40, 10, 0.003), BROWN));
    return { cloth: merge(parts) };
  },
};

const sprout: AccessoryDef = {
  build() {
    // One lonely hair, curling up from the top of the head like a question mark, with a little
    // leaf-shaped tuft at its root.
    const TOP = zombieHeadTop();
    const pts: Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const a = t * Math.PI * 1.6;
      pts.push(new Vector3(0.01 + Math.sin(a) * 0.035 * t, TOP - 0.012 + t * 0.12 + Math.cos(a) * 0.01 * t, 0.02 - (1 - Math.cos(a)) * 0.03 * t));
    }
    const g = new TubeGeometry(new CatmullRomCurve3(pts), 30, 0.0065, 6);
    return { cloth: merge([paint(g, DARK)]) };
  },
};

export const HAIR = {
  none: null,
  messy: messyTufts(DARK, SHINE),
  mohawk,
  combover,
  puff,
  sprout,
  // The Golden Zombie's (Phase 3.21.10): worn only by a computer-controlled zombie, so not in the shared registry and never a player's.
  'golden-tufts': messyTufts('#e0a01c', '#ffd84f'),
};
