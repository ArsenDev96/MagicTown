import type { CosmeticId } from '../../../shared/cosmetics.ts';

/**
 * Body colours (Phase 3.8) and, since Phase 3.12, the species' colour presets: alien body colours
 * and zombie skin colours. Each palette is a family of tones baked into the character's vertex
 * colours (a soft gradient, a lighter belly or face, darker soles and spots).
 */
export interface BodyPalette {
  /** Main colour, its lighter tone (alien belly, zombie forehead) and darker tone (shading). */
  base: string;
  light: string;
  dark: string;
  /** Alien body spots; zombie under-eye shadows and nose. */
  spot: string;
  /** Feet (alien) / lips and nose tip (zombie). */
  foot: string;
  /** Inside of the mouth, tongue and cheeks. */
  mouth: string;
  tongue: string;
  blush: string;
}

export const BODY_PALETTES: Record<CosmeticId<'body'>, BodyPalette> = {
  // Alien body colours.
  royal: { base: '#8c57ea', light: '#c9adff', dark: '#5a31b4', spot: '#6f40cf', foot: '#6b3fc8', mouth: '#3a0f45', tongue: '#ff7aa8', blush: '#e28df0' },
  ocean: { base: '#3f8fe8', light: '#aee0ff', dark: '#285ab6', spot: '#2f72cf', foot: '#2c5fbc', mouth: '#13244f', tongue: '#ff7aa0', blush: '#8fc0ff' },
  emerald: { base: '#31c07f', light: '#aaf1cb', dark: '#178657', spot: '#22a368', foot: '#1b8a5c', mouth: '#0e3424', tongue: '#ff7f9a', blush: '#8be8b4' },
  cherry: { base: '#ea4a5e', light: '#ffb8ae', dark: '#ad2440', spot: '#cc3550', foot: '#b52a45', mouth: '#3e0c19', tongue: '#ff9aa8', blush: '#ff8a92' },
  golden: { base: '#f6ba32', light: '#ffeaa6', dark: '#d0851a', spot: '#e2a024', foot: '#d68a1e', mouth: '#4a2208', tongue: '#ff7a8a', blush: '#ffcf7a' },
  original: { base: '#ff8fba', light: '#ffd6e6', dark: '#df5c8e', spot: '#f075a5', foot: '#e3679a', mouth: '#4c1331', tongue: '#ff5f8f', blush: '#ffb0cf' },
  snow: { base: '#e9eff9', light: '#ffffff', dark: '#b6c4db', spot: '#d2dcec', foot: '#c2cee2', mouth: '#2b2a44', tongue: '#ff8fa6', blush: '#f6d0dc' },
  midnight: { base: '#3d3477', light: '#6f63b4', dark: '#1d183f', spot: '#2c255d', foot: '#272052', mouth: '#0c0a1d', tongue: '#ff7aa8', blush: '#6a5fb0' },
  // Zombie skin colours.
  'zombie-green': { base: '#8dc95b', light: '#bde58f', dark: '#5f973a', spot: '#6e9a56', foot: '#72ab45', mouth: '#3b1a2c', tongue: '#ee7590', blush: '#a3d872' },
  swamp: { base: '#a0a85c', light: '#cdd38f', dark: '#6f7638', spot: '#7f8656', foot: '#868e45', mouth: '#3a2020', tongue: '#e87a88', blush: '#b8bf74' },
  mint: { base: '#8fdfc3', light: '#c9f6e5', dark: '#58b094', spot: '#6fb3a6', foot: '#6dc5a6', mouth: '#24303a', tongue: '#f0809a', blush: '#aeead4' },
  lime: { base: '#b9df4c', light: '#dff591', dark: '#83aa28', spot: '#8fae48', foot: '#9cc533', mouth: '#33281a', tongue: '#ef7891', blush: '#cfee75' },
  lilac: { base: '#b9a3e8', light: '#e0d4f9', dark: '#8670c2', spot: '#8f80b8', foot: '#9e87d6', mouth: '#2d1a3c', tongue: '#f27c9c', blush: '#cfbff3' },
  frost: { base: '#d5e7ef', light: '#f4fbfe', dark: '#9cb9c9', spot: '#a9bccb', foot: '#b5cfdb', mouth: '#263044', tongue: '#f08aa2', blush: '#e6f0f6' },
};

const palette = (id: string) => BODY_PALETTES[id as CosmeticId<'body'>] ?? BODY_PALETTES.royal;

/** CSS for a colour swatch: the colour's gradient, as on the character. */
export function bodySwatchGradient(id: CosmeticId<'body'>): string {
  const p = palette(id);
  return `linear-gradient(to top, ${p.dark}, ${p.base} 45%, ${p.light})`;
}

/** One representative colour (name-label dots, scoreboard). */
export function bodySwatch(id: CosmeticId<'body'>): string {
  return palette(id).base;
}
