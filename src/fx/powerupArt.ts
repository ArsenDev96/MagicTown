import type { AbilityKind, CollectibleKind } from '../../shared/powerups.ts';

/**
 * Power-up look (Phase 3.5), shared by the 3D collectibles, the effects around players and the
 * HUD: one colour and one flat silhouette per kind, so a bolt looks the same everywhere.
 */

export const POWERUP_COLORS: Record<CollectibleKind, number> = {
  speed: 0xffc21a, // yellow lightning bolt
  jump: 0x3fd35c, // green upward arrow
  shield: 0x3d9bff, // blue shield
  flame: 0xff4f1f, // red-orange flame (with a yellow-orange inner flame, FLAME_INNER_COLOR)
  mystery: 0xa05cf0, // purple box
  health: 0x2fe36b, // green medical cross (Survival's Full Health, Phase 3.19.3)
};

export const POWERUP_NAMES: Record<CollectibleKind, string> = {
  speed: 'Speed Boost',
  jump: 'Super Jump',
  shield: 'Protection Shield',
  flame: 'Flame Blaster',
  mystery: 'Mystery Box',
  health: 'Full Health',
};

/** Inner flame of the Flame Blaster icon (Phase 3.6). */
export const FLAME_INNER_COLOR = 0xffb21f;

export const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;

type Pt = [number, number];

/** Shield outline: a slightly dipped top edge, straight sides, curving to a point at the bottom. */
function shieldPoints(): Pt[] {
  const right: Pt[] = [[0.38, 0.46], [0.38, 0.06]];
  // Quadratic curve from the lower right corner down to the tip.
  const [x0, y0, cx, cy, x1, y1] = [0.38, 0.06, 0.36, -0.32, 0, -0.5];
  for (let i = 1; i <= 8; i++) {
    const t = i / 8, u = 1 - t;
    right.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]);
  }
  const left = right.slice(0, -1).reverse().map(([x, y]): Pt => [-x, y]);
  return [[0, 0.39], ...right, ...left];
}

/**
 * Flame (Phase 3.6): a round base rising to a tip that leans a little right, with a small second
 * tongue on the left; the inner flame is a smaller, simpler one sitting low inside it.
 */
export const FLAME_OUTER_POINTS: readonly Pt[] = [
  [0, -0.5], [0.19, -0.46], [0.32, -0.35], [0.38, -0.17], [0.37, 0.01], [0.3, 0.17], [0.2, 0.3], [0.12, 0.4], [0.07, 0.5],
  [0.01, 0.4], [-0.05, 0.29], [-0.1, 0.21], [-0.18, 0.25], [-0.25, 0.33], [-0.3, 0.19], [-0.36, 0.03], [-0.38, -0.16],
  [-0.32, -0.35], [-0.19, -0.46],
];
export const FLAME_INNER_POINTS: readonly Pt[] = [
  [0, -0.43], [0.12, -0.4], [0.2, -0.31], [0.22, -0.18], [0.18, -0.05], [0.1, 0.06], [0.05, 0.17],
  [-0.03, 0.06], [-0.13, -0.04], [-0.2, -0.17], [-0.2, -0.3], [-0.12, -0.4],
];

/** Survival's Full Health pickup (Phase 3.19.3): a plain medical cross. */
export const CROSS_POINTS: readonly Pt[] = [
  [-0.16, 0.46], [0.16, 0.46], [0.16, 0.16], [0.46, 0.16], [0.46, -0.16], [0.16, -0.16],
  [0.16, -0.46], [-0.16, -0.46], [-0.16, -0.16], [-0.46, -0.16], [-0.46, 0.16], [-0.16, 0.16],
];

/** A kind with a flat silhouette: every ability, and the Full Health cross. */
export type IconKind = AbilityKind | 'health';

/**
 * Silhouettes, about 1 unit tall and centred on the origin (y up).
 * The Mystery Box is a cube with a question mark instead (see mysteryTexture).
 */
export const ICON_POINTS: Record<IconKind, readonly Pt[]> = {
  speed: [[-0.02, 0.5], [-0.24, -0.06], [-0.02, -0.06], [-0.14, -0.5], [0.26, 0.12], [0.07, 0.12], [0.24, 0.5]],
  jump: [[-0.13, -0.5], [0.13, -0.5], [0.13, 0.02], [0.33, 0.02], [0, 0.5], [-0.33, 0.02], [-0.13, 0.02]],
  shield: shieldPoints(),
  flame: FLAME_OUTER_POINTS,
  health: CROSS_POINTS,
};

/** Inline SVG icon for the HUD (built with DOM calls; no HTML strings). */
export function iconSvg(kind: IconKind): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-0.62 -0.62 1.24 1.24');
  svg.setAttribute('aria-hidden', 'true');
  const poly = document.createElementNS(NS, 'polygon');
  poly.setAttribute('points', ICON_POINTS[kind].map(([x, y]) => `${x},${-y}`).join(' '));
  poly.setAttribute('fill', css(POWERUP_COLORS[kind]));
  poly.setAttribute('stroke', '#2a2140');
  poly.setAttribute('stroke-width', '0.07');
  poly.setAttribute('stroke-linejoin', 'round');
  svg.append(poly);
  if (kind === 'flame') {
    const inner = document.createElementNS(NS, 'polygon');
    inner.setAttribute('points', FLAME_INNER_POINTS.map(([x, y]) => `${x},${-y}`).join(' '));
    inner.setAttribute('fill', css(FLAME_INNER_COLOR));
    svg.append(inner);
  }
  return svg;
}

/** A small canvas with the icon on a soft white badge (sprites above players' heads). */
export function iconCanvas(kind: IconKind, size = 64): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const h = size / 2;
  g.beginPath();
  g.arc(h, h, h - 2, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = css(POWERUP_COLORS[kind]);
  g.stroke();
  const s = size * 0.62;
  g.beginPath();
  for (const [x, y] of ICON_POINTS[kind]) g.lineTo(h + x * s, h - y * s);
  g.closePath();
  g.fillStyle = css(POWERUP_COLORS[kind]);
  g.fill();
  g.lineJoin = 'round';
  g.lineWidth = size / 28;
  g.strokeStyle = '#2a2140';
  g.stroke();
  if (kind === 'flame') {
    g.beginPath();
    for (const [x, y] of FLAME_INNER_POINTS) g.lineTo(h + x * s, h - y * s);
    g.closePath();
    g.fillStyle = css(FLAME_INNER_COLOR);
    g.fill();
  }
  return c;
}

/** Face of the Mystery Box: purple with a white question mark. */
export function mysteryCanvas(size = 128): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = css(POWERUP_COLORS.mystery);
  g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = size * 0.06;
  g.strokeRect(size * 0.06, size * 0.06, size * 0.88, size * 0.88);
  g.fillStyle = '#fff';
  g.font = `bold ${Math.round(size * 0.72)}px system-ui, "Segoe UI", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('?', size / 2, size * 0.54);
  return c;
}

/** Soft round glow (white; tinted per kind by the material colour). */
export function glowCanvas(size = 64): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}
