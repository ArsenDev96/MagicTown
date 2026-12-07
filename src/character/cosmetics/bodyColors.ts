import type { CosmeticId } from '../../../shared/cosmetics.ts';

/**
 * Body colour presets (Phase 3.8). Each keeps the Koreez look: a vertical five-stop gradient on
 * the body (bottom → top), matching arms, legs and feet, and a soft self-illumination so the
 * shaded side never turns muddy. "original" is the classic peach → pink Koreez.
 */
export interface BodyPalette {
  /** Gradient stops from the bottom of the body (t = 0) to the top of the head (t = 1). */
  stops: readonly [string, string, string, string, string];
  arm: string;
  leg: string;
  foot: string;
  emissive: string;
  emissiveIntensity: number;
  /** Smile colour (dark on light bodies, light on the dark one). */
  mouth: string;
}

export const BODY_PALETTES: Record<CosmeticId<'body'>, BodyPalette> = {
  original: {
    stops: ['#f4869e', '#fba08a', '#fdbb90', '#ffd2a6', '#ffe3c4'],
    arm: '#f4a39a', leg: '#dc93b9', foot: '#c97fb2', emissive: '#ff8a66', emissiveIntensity: 0.22, mouth: '#2f1b3a',
  },
  ocean: {
    stops: ['#3d6bd6', '#4b8fe8', '#68b0f2', '#98cff8', '#c4e6fc'],
    arm: '#6aa6ee', leg: '#4d6fcf', foot: '#3f5cb8', emissive: '#3a7bd5', emissiveIntensity: 0.2, mouth: '#1b2347',
  },
  emerald: {
    stops: ['#1d9468', '#2eb27a', '#4ccb8e', '#86dfac', '#bcefce'],
    arm: '#55c58c', leg: '#2a8f6a', foot: '#227a5a', emissive: '#2fb67c', emissiveIntensity: 0.18, mouth: '#173a2c',
  },
  royal: {
    stops: ['#6a3fc4', '#8156dc', '#9d76ea', '#bfa0f4', '#dccbfb'],
    arm: '#9b78e6', leg: '#6f4bc0', foot: '#5c3aa8', emissive: '#7b4fe0', emissiveIntensity: 0.2, mouth: '#251845',
  },
  cherry: {
    stops: ['#c41e3d', '#df384d', '#ee5c63', '#f78c86', '#fcbbaf'],
    arm: '#ec5a62', leg: '#b82a45', foot: '#9e2039', emissive: '#e0304a', emissiveIntensity: 0.2, mouth: '#3a1020',
  },
  golden: {
    stops: ['#e6951c', '#f3b22a', '#fac944', '#fddf78', '#ffefae'],
    arm: '#f8c040', leg: '#e09a2a', foot: '#c98420', emissive: '#f5b020', emissiveIntensity: 0.2, mouth: '#4a2a10',
  },
  snow: {
    stops: ['#c3d1e6', '#d9e3f1', '#ebf1f9', '#f7fafe', '#ffffff'],
    arm: '#e2e9f4', leg: '#c0cde0', foot: '#a9b9d1', emissive: '#d8e3f3', emissiveIntensity: 0.2, mouth: '#2a2a3a',
  },
  midnight: {
    stops: ['#1c1736', '#29224e', '#383066', '#4a4080', '#5d5496'],
    arm: '#3d3570', leg: '#262046', foot: '#1e1a3a', emissive: '#3b2f80', emissiveIntensity: 0.28, mouth: '#e9dcff',
  },
};

/** CSS for a body colour swatch: the gradient, as on the character. */
export function bodySwatchGradient(id: CosmeticId<'body'>): string {
  const s = BODY_PALETTES[id]?.stops ?? BODY_PALETTES.original.stops;
  return `linear-gradient(to top, ${s[0]}, ${s[1]} 30%, ${s[2]} 58%, ${s[3]} 82%, ${s[4]})`;
}

/** One representative colour (name-label dots, scoreboard). */
export function bodySwatch(id: CosmeticId<'body'>): string {
  return (BODY_PALETTES[id] ?? BODY_PALETTES.original).stops[1];
}
