/**
 * Character customization registry (Phase 3.8), shared by the browser and the server.
 *
 * This file is the single list of cosmetic items: stable identifiers, display names, categories
 * (slots), collections and costume presets. The server uses it as the allowlist for appearance
 * identifiers; the browser builds the customization interface from it, and
 * src/character/cosmetics/registry.ts adds a procedural model for every item (TypeScript checks
 * that none is missing).
 *
 * Adding a collection later (Halloween, Pirates, …): add it to COLLECTIONS, add its items to the
 * slots below with `collection: '<its id>'` and its presets to PRESETS, and give each item a model
 * in the client registry. Nothing else changes: the interface, validation and network code read
 * these lists.
 *
 * Identifiers are part of the network protocol and of saved appearances: never rename or reuse
 * one. Retired items can simply be removed (saved or received values then fall back to "none").
 *
 * Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 */

/** Appearance slots, in the order they travel on the network. */
export const LOOK_SLOTS = ['body', 'hat', 'glasses', 'face', 'clothing', 'back'] as const;
export type LookSlot = (typeof LOOK_SLOTS)[number];

export const SLOT_NAMES: Record<LookSlot, string> = {
  body: 'Body color',
  hat: 'Hat',
  glasses: 'Glasses',
  face: 'Face',
  clothing: 'Clothing',
  back: 'Back',
};

export const COLLECTIONS = [
  { id: 'classic', name: 'Classic', icon: '⭐' },
  { id: 'christmas', name: 'Christmas Collection', icon: '🎄' },
] as const;
export type CollectionId = (typeof COLLECTIONS)[number]['id'];

export interface CosmeticItem {
  /** Stable identifier (network and saved appearances): lowercase letters, digits and hyphens. */
  readonly id: string;
  readonly name: string;
  readonly collection: CollectionId;
  /** Small picture for the interface (emoji). */
  readonly icon: string;
}

/** Every slot except `body` starts with "none". Body colours are presets of the Koreez gradient. */
export const COSMETICS = {
  body: [
    { id: 'original', name: 'Original Koreez', collection: 'classic', icon: '' },
    { id: 'ocean', name: 'Ocean Blue', collection: 'classic', icon: '' },
    { id: 'emerald', name: 'Emerald Green', collection: 'classic', icon: '' },
    { id: 'royal', name: 'Royal Purple', collection: 'classic', icon: '' },
    { id: 'cherry', name: 'Cherry Red', collection: 'classic', icon: '' },
    { id: 'golden', name: 'Golden Yellow', collection: 'classic', icon: '' },
    { id: 'snow', name: 'Snow White', collection: 'classic', icon: '' },
    { id: 'midnight', name: 'Midnight Dark', collection: 'classic', icon: '' },
  ],
  hat: [
    { id: 'none', name: 'None', collection: 'classic', icon: '🚫' },
    { id: 'cap', name: 'Baseball Cap', collection: 'classic', icon: '🧢' },
    { id: 'cowboy-hat', name: 'Cowboy Hat', collection: 'classic', icon: '🤠' },
    { id: 'crown', name: 'Golden Crown', collection: 'classic', icon: '👑' },
    { id: 'beanie', name: 'Winter Beanie', collection: 'classic', icon: '🧶' },
    { id: 'top-hat', name: 'Top Hat', collection: 'classic', icon: '🎩' },
    { id: 'santa-hat', name: 'Santa Hat', collection: 'christmas', icon: '🎅' },
    { id: 'elf-hat', name: 'Christmas Elf Hat', collection: 'christmas', icon: '🧝' },
    { id: 'antlers', name: 'Reindeer Antlers', collection: 'christmas', icon: '🦌' },
  ],
  glasses: [
    { id: 'none', name: 'None', collection: 'classic', icon: '🚫' },
    { id: 'sunglasses', name: 'Sunglasses', collection: 'classic', icon: '🕶️' },
    { id: 'round-glasses', name: 'Round Glasses', collection: 'classic', icon: '👓' },
    { id: 'pixel-glasses', name: 'Pixel Glasses', collection: 'classic', icon: '👾' },
  ],
  face: [
    { id: 'none', name: 'None', collection: 'classic', icon: '🚫' },
    { id: 'santa-beard', name: 'Santa Beard', collection: 'christmas', icon: '🧔' },
    { id: 'moustache', name: 'White Moustache', collection: 'christmas', icon: '👨' },
    { id: 'red-nose', name: 'Reindeer Red Nose', collection: 'christmas', icon: '🔴' },
    { id: 'carrot-nose', name: 'Snowman Carrot Nose', collection: 'christmas', icon: '🥕' },
  ],
  clothing: [
    { id: 'none', name: 'None', collection: 'classic', icon: '🚫' },
    { id: 'santa-suit', name: 'Santa Claus Costume', collection: 'christmas', icon: '🎅' },
    { id: 'elf-suit', name: 'Christmas Elf Costume', collection: 'christmas', icon: '🧝' },
    { id: 'scarf', name: 'Winter Scarf', collection: 'classic', icon: '🧣' },
    { id: 'cape', name: 'Royal Cape', collection: 'classic', icon: '🦸' },
    { id: 'bandana', name: 'Cowboy Bandana', collection: 'classic', icon: '🤠' },
    { id: 'bow-tie', name: 'Bow Tie', collection: 'classic', icon: '🎀' },
  ],
  back: [
    { id: 'none', name: 'None', collection: 'classic', icon: '🚫' },
    { id: 'backpack', name: 'Backpack', collection: 'classic', icon: '🎒' },
    { id: 'gift-sack', name: 'Santa Gift Sack', collection: 'christmas', icon: '🛍️' },
    { id: 'present', name: 'Christmas Present', collection: 'christmas', icon: '🎁' },
  ],
} as const;

export type CosmeticId<S extends LookSlot> = (typeof COSMETICS)[S][number]['id'];
export type Look = { [S in LookSlot]: CosmeticId<S> };
/** On the network: one identifier per slot, in LOOK_SLOTS order. */
export type LookWire = [body: string, hat: string, glasses: string, face: string, clothing: string, back: string];

/** Original Koreez: no accessories. Everyone without a saved appearance looks like this. */
export const DEFAULT_LOOK: Look = { body: 'original', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none' };

export interface CostumePreset {
  readonly id: string;
  readonly name: string;
  readonly collection: CollectionId;
  readonly icon: string;
  /**
   * The costume's items. Accessory slots not listed become "none"; the body colour is kept
   * unless listed (a Cherry Red Koreez stays red as a cowboy).
   */
  readonly look: Partial<Look>;
}

export const PRESETS: readonly CostumePreset[] = [
  { id: 'original', name: 'Original Koreez', collection: 'classic', icon: '🌱', look: { body: 'original' } },
  { id: 'santa', name: 'Santa Claus', collection: 'christmas', icon: '🎅', look: { hat: 'santa-hat', face: 'santa-beard', clothing: 'santa-suit', back: 'gift-sack' } },
  { id: 'elf', name: 'Christmas Elf', collection: 'christmas', icon: '🧝', look: { hat: 'elf-hat', clothing: 'elf-suit' } },
  { id: 'reindeer', name: 'Reindeer', collection: 'christmas', icon: '🦌', look: { hat: 'antlers', face: 'red-nose', clothing: 'scarf' } },
  { id: 'snowman', name: 'Snowman', collection: 'christmas', icon: '⛄', look: { body: 'snow', hat: 'top-hat', face: 'carrot-nose', clothing: 'scarf' } },
  { id: 'king', name: 'King', collection: 'classic', icon: '👑', look: { hat: 'crown', clothing: 'cape' } },
  { id: 'cowboy', name: 'Cowboy', collection: 'classic', icon: '🤠', look: { hat: 'cowboy-hat', clothing: 'bandana' } },
  { id: 'cool', name: 'Cool Koreez', collection: 'classic', icon: '😎', look: { hat: 'cap', glasses: 'sunglasses', back: 'backpack' } },
];

/** The look after applying a preset to `current` (see CostumePreset.look). */
export function applyPreset(current: Look, preset: CostumePreset): Look {
  return { ...DEFAULT_LOOK, body: current.body, ...preset.look };
}

/** True when `look` is exactly what the preset gives (any body colour, unless the preset sets one). */
export function matchesPreset(look: Look, preset: CostumePreset): boolean {
  const target = applyPreset(look, preset);
  return LOOK_SLOTS.every((s) => look[s] === target[s]);
}

export function findItem(slot: LookSlot, id: unknown): CosmeticItem | undefined {
  if (typeof id !== 'string' || id.length > MAX_ID_LENGTH) return undefined;
  return (COSMETICS[slot] as readonly CosmeticItem[]).find((c) => c.id === id);
}

export const sameLook = (a: Look, b: Look) => LOOK_SLOTS.every((s) => a[s] === b[s]);

export function lookToWire(look: Look): LookWire {
  return [look.body, look.hat, look.glasses, look.face, look.clothing, look.back];
}

/** Longest identifier accepted (longer strings are rejected before any lookup). */
const MAX_ID_LENGTH = 24;

/**
 * Strict check of a received appearance (server: handshake and `player:look`; client: messages):
 * exactly one known identifier per slot, or null. Oversized or unknown data is rejected whole.
 */
export function parseLook(value: unknown): Look | null {
  if (!Array.isArray(value) || value.length !== LOOK_SLOTS.length) return null;
  const out = {} as Record<LookSlot, string>;
  for (let i = 0; i < LOOK_SLOTS.length; i++) {
    const item = findItem(LOOK_SLOTS[i], value[i]);
    if (!item) return null;
    out[LOOK_SLOTS[i]] = item.id;
  }
  return out as Look;
}

/**
 * Lenient repair of a saved appearance (localStorage, older versions): an object or wire array;
 * each unknown, missing or malformed slot falls back to Original Koreez's value for that slot.
 */
export function sanitizeLook(value: unknown): Look {
  const out = { ...DEFAULT_LOOK } as Record<LookSlot, string>;
  if (value === null || typeof value !== 'object') return out as Look;
  const get = Array.isArray(value)
    ? (i: number) => (value as unknown[])[i]
    : (i: number) => (value as Record<string, unknown>)[LOOK_SLOTS[i]];
  for (let i = 0; i < LOOK_SLOTS.length; i++) {
    const item = findItem(LOOK_SLOTS[i], get(i));
    if (item) out[LOOK_SLOTS[i]] = item.id;
  }
  return out as Look;
}

/** Server limit: appearance changes from one player are applied at most this often (ms). */
export const LOOK_MIN_INTERVAL_MS = 1000;
