import { CRATE_REWARD_DEFS, type CrateRewardId } from '../../shared/crates.ts';
import { css, ICON_POINTS } from './powerupArt';

/**
 * Mystery crates (Phase 3.21.11): the flat pictures: the glowing question mark, one icon per reward (the power-ups' own silhouettes for the
 * rewards that are power-ups), the card that rises out of an open crate, the mini-map's marker and the HUD's icons. Drawn once, no images loaded.
 */

type Pt = readonly [number, number];

const star = (points: number, outer: number, inner: number, turn = 0): Pt[] =>
  Array.from({ length: points * 2 }, (_, i) => {
    const a = turn + (i / (points * 2)) * Math.PI * 2, r = i % 2 ? inner : outer;
    return [Math.sin(a) * r, Math.cos(a) * r] as const;
  });

const chevron = (x: number): Pt[] => [[x - 0.12, 0.42], [x + 0.06, 0.42], [x + 0.3, 0], [x + 0.06, -0.42], [x - 0.12, -0.42], [x + 0.12, 0]];

/** Silhouettes, about 1 unit tall and centred on the origin (y up), like ICON_POINTS; one or more closed outlines. */
const REWARD_SHAPES: Readonly<Record<CrateRewardId, readonly (readonly Pt[])[]>> = {
  health: [ICON_POINTS.health],
  shield: [ICON_POINTS.shield],
  speed: [ICON_POINTS.speed],
  damage: [star(8, 0.52, 0.27)],
  rapid: [chevron(-0.3), chevron(0), chevron(0.3)],
  upgrade: [star(5, 0.54, 0.24)],
};

const INK = '#2a2140';

/** Inline SVG icon for the HUD (built with DOM calls; no HTML strings). */
export function rewardSvg(id: CrateRewardId): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-0.66 -0.66 1.32 1.32');
  svg.setAttribute('aria-hidden', 'true');
  for (const shape of REWARD_SHAPES[id]) {
    const poly = document.createElementNS(NS, 'polygon');
    poly.setAttribute('points', shape.map(([x, y]) => `${x.toFixed(3)},${(-y).toFixed(3)}`).join(' '));
    poly.setAttribute('fill', css(CRATE_REWARD_DEFS[id].color));
    poly.setAttribute('stroke', INK);
    poly.setAttribute('stroke-width', '0.07');
    poly.setAttribute('stroke-linejoin', 'round');
    svg.append(poly);
  }
  return svg;
}

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
};

const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';

/** The card that rises out of an open crate: the reward's icon on a white badge, its name underneath. 256 × 160. */
export function rewardCanvas(id: CrateRewardId): HTMLCanvasElement {
  const [c, g] = canvas(256, 160);
  const def = CRATE_REWARD_DEFS[id];
  const color = css(def.color);
  g.beginPath();
  g.arc(128, 56, 50, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.96)';
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = color;
  g.stroke();
  g.lineJoin = 'round';
  for (const shape of REWARD_SHAPES[id]) {
    g.beginPath();
    for (const [x, y] of shape) g.lineTo(128 + x * 62, 56 - y * 62);
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = INK;
    g.stroke();
  }
  g.font = `900 30px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 9;
  g.strokeStyle = INK;
  g.strokeText(def.name, 128, 136, 244);
  g.fillStyle = '#fff';
  g.fillText(def.name, 128, 136, 244);
  return c;
}

/** The question mark: white with a warm glow and a violet edge, on nothing (crate sides and the one floating above). */
export function questionCanvas(size = 128): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  g.font = `900 ${Math.round(size * 0.78)}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.shadowColor = '#ffd95e';
  g.shadowBlur = size * 0.14;
  g.lineWidth = size * 0.13;
  g.strokeStyle = '#6a2bc4';
  g.strokeText('?', size / 2, size * 0.54);
  g.shadowBlur = 0;
  g.lineWidth = size * 0.045;
  g.strokeStyle = '#ffd95e';
  g.strokeText('?', size / 2, size * 0.54);
  g.fillStyle = '#fffbe8';
  g.fillText('?', size / 2, size * 0.54);
  return c;
}

/** The mini-map's marker: a small crate, purple with a light lid line, and its question mark. */
export function crateMarkerCanvas(size = 48): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const m = size * 0.07;
  g.beginPath();
  g.roundRect(m, m, size - m * 2, size - m * 2, size * 0.2);
  g.fillStyle = '#7a35d8';
  g.fill();
  g.lineWidth = size * 0.1;
  g.strokeStyle = '#ffd95e';
  g.stroke();
  g.fillStyle = '#fff';
  g.font = `900 ${Math.round(size * 0.66)}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('?', size / 2, size * 0.54);
  return c;
}
