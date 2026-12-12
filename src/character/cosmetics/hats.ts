import { type BufferGeometry, CylinderGeometry, LatheGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three';
import type { AccessoryDef } from './types';
import { bendY, fluffy, limb, merge, paint, smoothstep } from './kit';

/**
 * Hats (Phase 3.8), in the body-local frame: the head's top is at y = 0.78, the eyes reach up to
 * y ≈ 0.56, and the head is about 0.25 wide (radius) at y = 0.60 where most hats sit.
 */

const lathe = (pts: [number, number][], segments = 28) => new LatheGeometry(pts.map(([r, y]) => new Vector2(Math.max(0.0005, r), y)), segments);

/** Dome over the head top: an ellipsoid cap from `base` up to `base + height`. */
function dome(radius: number, height: number, base: number, segments = 24): SphereGeometry {
  const g = new SphereGeometry(radius, segments, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, height / radius, 1);
  g.translate(0, base, 0);
  return g;
}

const cap: AccessoryDef = {
  coversHair: true,
  build() {
    const BLUE = '#2f6fe0', DARK = '#2457b8';
    const crown = dome(0.262, 0.215, 0.585);
    // Six seams: slightly darker stripes running up the dome.
    const body = paint(crown, (x, _y, z) => (Math.abs(Math.sin(Math.atan2(x, z) * 3)) < 0.08 ? DARK : BLUE));
    const brimG = new CylinderGeometry(0.17, 0.17, 0.014, 20, 1, false, -Math.PI / 2, Math.PI);
    brimG.scale(1.05, 1, 1.25);
    brimG.rotateX(0.16);
    brimG.translate(0, 0.6, 0.215);
    const button = new SphereGeometry(0.022, 8, 6);
    button.translate(0, 0.8, 0);
    const band = new CylinderGeometry(0.265, 0.265, 0.03, 28, 1, true);
    band.translate(0, 0.6, 0);
    return { cloth: merge([body, paint(brimG, DARK), paint(button, '#ffffff'), paint(band, DARK)]) };
  },
};

const cowboyHat: AccessoryDef = {
  coversHair: true,
  build() {
    const BROWN = '#a86a3a', BAND = '#5a3620', STITCH = '#e8c38a';
    // Brim: a ring that curls up at the left and right and dips a little at the front and back.
    const brim = lathe([[0.18, 0], [0.26, 0.003], [0.34, 0.01], [0.38, 0.03], [0.392, 0.045], [0.375, 0.05], [0.33, 0.02], [0.18, 0.012]], 36);
    const p = brim.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
      const k = smoothstep(0.22, 0.39, r);
      p.setY(i, p.getY(i) + k * (0.11 * (x * x) / (r * r + 1e-6) - 0.02 * (z * z) / (r * r + 1e-6)));
    }
    brim.computeVertexNormals();
    brim.translate(0, 0.6, 0);
    // Crown with the classic dent along the top.
    const crown = lathe([[0.23, 0], [0.225, 0.06], [0.205, 0.14], [0.18, 0.2], [0.12, 0.225], [0.0, 0.215]], 28);
    const c = crown.attributes.position;
    for (let i = 0; i < c.count; i++) {
      const x = c.getX(i), y = c.getY(i);
      c.setY(i, y - 0.05 * Math.exp(-(x * x) / 0.004) * smoothstep(0.12, 0.215, y));
    }
    crown.computeVertexNormals();
    crown.translate(0, 0.6, 0);
    const band = new CylinderGeometry(0.228, 0.232, 0.04, 28, 1, true);
    band.translate(0, 0.635, 0);
    return {
      cloth: merge([
        paint(brim, (x, y, z) => (Math.hypot(x, z) > 0.372 && y > 0.6 ? STITCH : BROWN)),
        paint(crown, BROWN),
        paint(band, BAND),
      ]),
    };
  },
};

/** A crown's colours: the ring outside and inside, its rim, the balls on the points, and the six jewels (the first at the front). */
interface CrownColors {
  outer: string;
  inner: string;
  rim: string;
  balls: string;
  jewels: readonly string[];
}

const GOLD_CROWN: CrownColors = { outer: '#f7c232', inner: '#d9a11f', rim: '#e8ae1f', balls: '#ffe27a', jewels: ['#e0233b', '#2f6fe0', '#25a55a', '#e0233b', '#25a55a', '#2f6fe0'] };

const crownOf = (c: CrownColors): AccessoryDef => ({
  build() {
    // A gold ring with six points; the leaf grows up through the middle.
    const R = 0.208, base = 0.638, low = 0.07, peak = 0.19;
    const top = (i: number) => (i % 4 === 0 ? peak : i % 2 === 0 ? low : (low + peak) / 2);
    const ring = (radius: number) => {
      const g = new CylinderGeometry(radius, radius * 0.97, 1, 24, 1, true);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = Math.round(((Math.atan2(p.getX(i), p.getZ(i)) / (Math.PI * 2)) * 24 + 24)) % 24;
        p.setY(i, p.getY(i) > 0 ? base + top(k) : base);
      }
      g.computeVertexNormals();
      return g;
    };
    const outer = ring(R);
    const inner = ring(R - 0.012);
    // Inner wall faces inward (seen from above, looking into the crown).
    const ii = inner.index!;
    for (let i = 0; i < ii.count; i += 3) {
      const b = ii.getX(i + 1);
      ii.setX(i + 1, ii.getX(i + 2));
      ii.setX(i + 2, b);
    }
    inner.computeVertexNormals();
    const rim = new TorusGeometry(R + 0.002, 0.016, 6, 28);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, base + 0.01, 0);
    const parts = [paint(outer, c.outer), paint(inner, c.inner), paint(rim, c.rim)];
    // Balls on the six points.
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const b = new SphereGeometry(0.019, 8, 6);
      b.translate(Math.sin(a) * R * 0.99, base + peak + 0.012, Math.cos(a) * R * 0.99);
      parts.push(paint(b, c.balls));
    }
    // Jewels on the band: ruby at the front, sapphires and emeralds around.
    const jewels = c.jewels;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const j = new SphereGeometry(k === 0 ? 0.03 : 0.022, 10, 8);
      j.scale(1, 1, 0.55);
      j.rotateY(a);
      j.translate(Math.sin(a) * (R + 0.008), base + 0.045, Math.cos(a) * (R + 0.008));
      parts.push(paint(j, jewels[k]));
    }
    return { shiny: merge(parts) };
  },
});

const crown = crownOf(GOLD_CROWN);

/**
 * The Zombie King's crown (Phase 3.19.9), worn only by Survival's boss: not in the shared cosmetics registry, so never offered to (or
 * accepted from) a player. Old dark gold, with glowing green stones on its points and band.
 */
const kingCrown = crownOf({ outer: '#b8861c', inner: '#5a3a0c', rim: '#8a6414', balls: '#a8ff6a', jewels: ['#6dff3a', '#4fe02c', '#6dff3a', '#4fe02c', '#6dff3a', '#4fe02c'] });

const beanie: AccessoryDef = {
  coversHair: true,
  build() {
    const BLUE = '#3a7bd5', WHITE = '#f4f1ea';
    const knit = dome(0.258, 0.25, 0.6, 32);
    // Knitted ribs: tiny radial ripples around the dome.
    const p = knit.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
      if (r < 1e-4) continue;
      const k = 1 + 0.018 * Math.sin(Math.atan2(x, z) * 28) * (r / 0.258);
      p.setX(i, x * k);
      p.setZ(i, z * k);
    }
    knit.computeVertexNormals();
    const cuff = new CylinderGeometry(0.27, 0.268, 0.085, 40, 2, true);
    const q = cuff.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const x = q.getX(i), z = q.getZ(i);
      const k = 1 + 0.025 * Math.sin(Math.atan2(x, z) * 40);
      q.setX(i, x * k);
      q.setZ(i, z * k);
    }
    cuff.computeVertexNormals();
    cuff.translate(0, 0.625, 0);
    const pom = fluffy(new SphereGeometry(0.075, 16, 12), 0.012, 60);
    pom.translate(0, 0.86, 0);
    return {
      cloth: merge([
        paint(knit, (_x, y) => (Math.abs(y - 0.74) < 0.022 ? WHITE : BLUE)),
        paint(cuff, WHITE),
        paint(pom, WHITE),
      ]),
    };
  },
};

const topHat: AccessoryDef = {
  coversHair: true,
  build() {
    const BLACK = '#1d1b22', BAND = '#c62f3a';
    const base = 0.665;
    const brim = lathe([[0.0, 0], [0.24, 0.0], [0.3, 0.012], [0.305, 0.024], [0.29, 0.026], [0.0, 0.016]], 32);
    const p = brim.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
      p.setY(i, p.getY(i) + smoothstep(0.2, 0.3, r) * 0.04 * (x * x) / (r * r + 1e-6));
    }
    brim.computeVertexNormals();
    brim.translate(0, base, 0);
    const crown = lathe([[0.19, 0], [0.186, 0.12], [0.192, 0.24], [0.2, 0.29], [0.196, 0.3], [0.0, 0.3]], 32);
    crown.translate(0, base, 0);
    const band = new CylinderGeometry(0.19, 0.191, 0.05, 32, 1, true);
    band.translate(0, base + 0.04, 0);
    const out = merge([paint(brim, BLACK), paint(crown, BLACK), paint(band, BAND)]);
    out.rotateZ(-0.07); // a jaunty little tilt
    out.computeBoundingBox();
    return { cloth: out };
  },
};

/** Floppy cone hats: a cone built upright, then bent over toward (dx, dz). */
function floppyCone(baseR: number, length: number, bend: number, dx: number, dz: number, color: string) {
  const pts: [number, number][] = [];
  const n = 20;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    pts.push([baseR * Math.pow(1 - s, 0.85) + 0.012 * (1 - s), s * length]);
  }
  const g = lathe(pts, 24);
  bendY(g, length, bend, dx, dz);
  // The tip after bending: the lathe's last profile point (vertex n of the first column).
  const p = g.attributes.position;
  const tipPos = new Vector3(p.getX(n), p.getY(n), p.getZ(n));
  return { cone: paint(g, color), tip: tipPos };
}

const santaHat: AccessoryDef = {
  coversHair: true,
  build() {
    const RED = '#d7263d', WHITE = '#fbfaf5';
    const { cone, tip } = floppyCone(0.235, 0.46, 2.1, -0.45, -1, RED);
    cone.translate(0, 0.6, 0);
    const trim = fluffy(new TorusGeometry(0.242, 0.052, 12, 40), 0.014, 45, 1.3);
    trim.rotateX(Math.PI / 2);
    trim.translate(0, 0.6, 0);
    const pom = fluffy(new SphereGeometry(0.068, 16, 12), 0.013, 55, 2.1);
    pom.translate(tip.x, tip.y + 0.6, tip.z);
    const out = merge([cone, paint(trim, WHITE), paint(pom, WHITE)]);
    out.rotateX(-0.12); // sits a little back on the head, the trim clear of the eyes
    out.computeBoundingBox();
    return { cloth: out };
  },
};

const elfHat: AccessoryDef = {
  coversHair: true,
  build() {
    const GREEN = '#2e9e4f', RED = '#d7263d';
    const { cone, tip } = floppyCone(0.232, 0.52, 1.1, -0.3, -1, GREEN);
    cone.translate(0, 0.62, 0);
    // Red cuff with a zigzag lower edge.
    const cuff = new CylinderGeometry(0.248, 0.255, 0.075, 48, 1, true);
    const p = cuff.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0) continue;
      const a = Math.atan2(p.getX(i), p.getZ(i));
      p.setY(i, p.getY(i) - 0.025 * Math.abs(Math.sin(a * 6)));
    }
    cuff.computeVertexNormals();
    cuff.translate(0, 0.635, 0);
    const stripe = new TorusGeometry(0.236, 0.01, 6, 32);
    stripe.rotateX(Math.PI / 2);
    stripe.translate(0, 0.675, 0);
    const bell = new SphereGeometry(0.035, 12, 10);
    bell.translate(tip.x, tip.y + 0.62 - 0.02, tip.z);
    const out = { cloth: merge([cone, paint(cuff, RED)]), shiny: merge([paint(stripe, '#f2c94c'), paint(bell, '#f2c94c')]) };
    for (const g of [out.cloth, out.shiny]) {
      g.rotateX(-0.08);
      g.computeBoundingBox();
    }
    return out;
  },
};

const antlers: AccessoryDef = {
  hidesHorns: true,
  build() {
    const horn: BufferGeometry[] = [], ears: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const v = (x: number, y: number, z: number) => new Vector3(s * x, y, z);
      const root = v(0.12, 0.66, -0.02);
      const mid = v(0.2, 0.8, -0.04);
      const top = v(0.24, 0.93, -0.01);
      horn.push(...limb(root, mid, 0.026, 0.022), ...limb(mid, top, 0.022, 0.016));
      horn.push(...limb(mid, v(0.3, 0.86, 0.03), 0.018, 0.013)); // outer tine
      horn.push(...limb(v(0.22, 0.86, -0.03), v(0.17, 0.95, 0.02), 0.016, 0.012)); // inner tine
      horn.push(...limb(v(0.16, 0.73, -0.03), v(0.25, 0.74, 0.02), 0.016, 0.012)); // low tine
      // Soft ears just below the antlers.
      const ear = new SphereGeometry(0.05, 10, 8);
      ear.scale(1.4, 0.55, 0.8);
      ear.rotateZ(s * -0.5);
      ear.translate(s * 0.22, 0.64, -0.02);
      ears.push(ear);
    }
    return { cloth: merge([...horn.map((g) => paint(g, '#8b5a2b')), ...ears.map((g) => paint(g, '#b07a4a'))]) };
  },
};

export const HATS = {
  none: null,
  cap,
  'cowboy-hat': cowboyHat,
  crown,
  'king-crown': kingCrown,
  beanie,
  'top-hat': topHat,
  'santa-hat': santaHat,
  'elf-hat': elfHat,
  antlers,
};
