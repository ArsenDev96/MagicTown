import { Vector3, type BufferGeometry } from 'three';
import type { CosmeticId } from '../../../shared/cosmetics.ts';
import { merge } from '../cosmetics/kit';
import { ALIEN } from './anatomy';
import { col, ellipsoid, mirrorX, seg, shade, smooth, taperTube, type Detail } from './rigKit';

/**
 * Alien horns (Phase 3.12). Each horn is built in its own pivot's frame (the root at the origin,
 * on the upper side of the body, see ALIEN.hornRoot), for the left side; the right one is the
 * mirror image. The character springs them about their roots as it moves (`stiffness`,
 * `damping`): curved horns sway, antennae wobble a lot, stubby ones hardly at all.
 */

export interface HornModel {
  /** Left and right horn geometry (pivot-local). */
  geometry: [BufferGeometry, BufferGeometry];
  stiffness: number;
  damping: number;
  /** How much the horn reacts to the body's motion. */
  gain: number;
}

const ORANGE = '#ff8a1f', TIP = '#ffd46b', RIDGE = '#e2621a';

interface Style {
  points: [number, number, number][];
  radius: (u: number) => number;
  /** Colour at distance u ∈ [0, 1] along the horn (from its length). */
  color?: (u: number) => string;
  stiffness: number;
  damping: number;
  gain: number;
  /** An extra ball at the tip (antennae). */
  bobble?: { r: number; color: string };
}

/** Root flare: the horn swells into the body where it grows out of it. */
const flare = (u: number) => 0.022 * (1 - Math.min(1, u / 0.16)) ** 2;

const STYLES: Record<CosmeticId<'horns'>, Style> = {
  // Short and thick: out from the sides, up, and curling in at the rounded tips.
  curved: {
    points: [[0, 0, 0], [0.046, 0.04, 0.01], [0.078, 0.095, 0.014], [0.086, 0.155, 0.004], [0.07, 0.2, -0.012], [0.046, 0.226, -0.02]],
    radius: (u) => 0.044 * Math.pow(1 - u, 0.8) + 0.027 + flare(u),
    stiffness: 160, damping: 10, gain: 0.9,
  },
  // A chunky ram's curl: back, over the top and round to the front.
  curly: {
    points: Array.from({ length: 13 }, (_, i) => {
      const t = i / 12, phi = t * Math.PI * 1.6, rho = 0.095 * (1 - 0.38 * t);
      return [0.02 + 0.11 * t, 0.095 - Math.cos(phi) * rho, -Math.sin(phi) * rho] as [number, number, number];
    }),
    radius: (u) => 0.046 * Math.pow(1 - u, 0.7) + 0.022 + flare(u),
    stiffness: 240, damping: 14, gain: 0.6,
  },
  stubby: {
    points: [[0, 0, 0], [0.032, 0.045, 0.01], [0.048, 0.092, 0.012]],
    radius: (u) => 0.058 * (1 - 0.45 * u) + flare(u),
    stiffness: 320, damping: 16, gain: 0.4,
  },
  antennae: {
    points: [[0, 0, 0], [0.028, 0.07, 0.012], [0.046, 0.15, 0.004], [0.04, 0.215, -0.01]],
    radius: (u) => 0.018 - 0.005 * u + flare(u) * 0.8,
    color: (u) => (u < 0.12 ? ORANGE : '#ff9e3d'),
    stiffness: 55, damping: 4, gain: 1.8,
    bobble: { r: 0.042, color: '#ffe24d' },
  },
  zigzag: {
    points: [[0, 0, 0], [0.052, 0.06, 0.01], [0.034, 0.1, 0.01], [0.09, 0.168, 0], [0.066, 0.196, -0.005], [0.112, 0.262, -0.014]],
    radius: (u) => 0.038 * (1 - u) + 0.016 + flare(u),
    color: (u) => (u < 0.2 ? ORANGE : u < 0.75 ? '#ffc23a' : '#fff07a'),
    stiffness: 150, damping: 10, gain: 0.9,
  },
};

const cache = new Map<string, HornModel>();

/** Default colouring: orange with darker ridges near the root, lighter towards the tip. */
const ridged = (u: number) => (u < 0.45 && Math.sin(u * 46) > 0.55 ? RIDGE : u > 0.7 ? TIP : ORANGE);

/** The horns of a style at a detail level (built once). */
export function hornModel(id: CosmeticId<'horns'>, detail: Detail): HornModel {
  const key = `${id}:${detail}`;
  let m = cache.get(key);
  if (m) return m;
  const s = STYLES[id] ?? STYLES.curved;
  const pts = s.points.map(([x, y, z]) => new Vector3(x, y, z));
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += pts[i].distanceTo(pts[i - 1]);
  const parts = taperTube(pts, 0, 0, seg(24, detail, 10), seg(13, detail, 7), s.radius);
  const tipColor = s.color ?? ridged;
  // Colour by distance from the root along the horn (≈ distance from the origin for these shapes).
  const orange = col(ORANGE);
  const painted = parts.map((g) =>
    shade(g, (x, y, z, _n, out) => {
      const u = Math.min(1, Math.hypot(x, y, z) / (length * 0.92));
      out.copy(col(tipColor(u))).lerp(orange, 0.25 * (1 - smooth(0, 0.3, u)));
    }),
  );
  if (s.bobble) {
    const end = pts[pts.length - 1];
    const ball = ellipsoid(s.bobble.r, s.bobble.r, s.bobble.r, end.x, end.y + s.bobble.r * 0.6, end.z, seg(14, detail, 8), seg(10, detail, 6));
    painted.push(shade(ball, (_x, y, _z, _n, out) => out.copy(col(s.bobble!.color)).lerp(col('#ffffff'), 0.5 * smooth(end.y + s.bobble!.r * 0.7, end.y + s.bobble!.r * 1.5, y))));
  }
  const left = merge(painted);
  m = { geometry: [left, mirrorX(left)], stiffness: s.stiffness, damping: s.damping, gain: s.gain };
  cache.set(key, m);
  return m;
}

/** Root of the left horn (body-local); the right one is mirrored. */
export const HORN_ROOT = ALIEN.hornRoot;
