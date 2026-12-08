/**
 * Character registry (Phase 3.8; species added in Phase 3.12), shared by the browser and the server.
 *
 * This file is the single list of what a character can look like: the playable species, and the
 * cosmetic items with stable identifiers, display names, categories (slots), collections and
 * costume presets. The server uses it as the allowlist for appearance identifiers; the browser
 * builds the customization interface from it, and src/character/cosmetics/registry.ts adds a
 * procedural model for every item (TypeScript checks that none is missing).
 *
 * Species (Phase 3.12): Aliens and Zombies. Some slots exist for one species only (an alien's
 * horns and headphones, a zombie's hair and jacket) and some items are made for one species only
 * (alien goggles, zombie glasses, body and skin colours). Everything else (hats, Christmas
 * costumes, back accessories…) fits both: each species has its own attachment points.
 *
 * Adding a collection later (Halloween, Pirates, …): add it to COLLECTIONS, add its items to the
 * slots below with `collection: '<its id>'` and its presets to PRESETS, and give each item a model
 * in the client registry. Nothing else changes: the interface, validation and network code read
 * these lists.
 *
 * Identifiers are part of the network protocol and of saved appearances: never rename or reuse
 * one. Retired items can simply be removed (saved or received values then fall back to the
 * species' default for that slot).
 *
 * Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 */

// --- Species -------------------------------------------------------------------------

export const SPECIES = [
  { id: 'alien', name: 'Alien', icon: '👽', tagline: 'One big eye, two bendy horns, zero chill.' },
  { id: 'zombie', name: 'Zombie', icon: '🧟', tagline: 'Big head, wobbly walk, very friendly.' },
] as const;
export type SpeciesId = (typeof SPECIES)[number]['id'];
/** Everyone without a valid species (new players, older saved appearances, bad data) is an alien. */
export const DEFAULT_SPECIES: SpeciesId = 'alien';

export function isSpecies(value: unknown): value is SpeciesId {
  return value === 'alien' || value === 'zombie';
}

// --- Slots ---------------------------------------------------------------------------

/**
 * Appearance slots, in the order they travel on the network. The first six are the Phase 3.8
 * slots in their original positions; `species` and the species-only slots follow.
 */
export const LOOK_SLOTS = ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'] as const;
export type LookSlot = (typeof LOOK_SLOTS)[number];
/** Slots holding a cosmetic item (everything but the species itself). */
export type ItemSlot = Exclude<LookSlot, 'species'>;
export const ITEM_SLOTS = LOOK_SLOTS.filter((s): s is ItemSlot => s !== 'species');
/** Number of entries in the Phase 3.8 wire format (no species: those are aliens). */
const LEGACY_WIRE_LENGTH = 6;

/** Slots that exist for one species only (the others fit both). */
export const SLOT_SPECIES: Partial<Record<ItemSlot, SpeciesId>> = {
  horns: 'alien',
  headphones: 'alien',
  hair: 'zombie',
  jacket: 'zombie',
};

const SLOT_NAMES: Record<ItemSlot, string> = {
  body: 'Body color',
  hat: 'Hat',
  glasses: 'Glasses',
  face: 'Face',
  clothing: 'Clothing',
  back: 'Back',
  horns: 'Horns',
  headphones: 'Headphones',
  hair: 'Hairstyle',
  jacket: 'Jacket',
};

/** Display name of a slot for a species (an alien's eyewear are goggles, a zombie has skin). */
export function slotName(slot: ItemSlot, species: SpeciesId): string {
  if (slot === 'glasses' && species === 'alien') return 'Goggles';
  if (slot === 'body' && species === 'zombie') return 'Skin color';
  return SLOT_NAMES[slot];
}

/** True when the slot exists for the species. */
export const slotFits = (slot: ItemSlot, species: SpeciesId) => (SLOT_SPECIES[slot] ?? species) === species;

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
  /** Made for this species only (default: both). */
  readonly species?: SpeciesId;
}

/**
 * Every item, per slot. Body colours are palettes (alien body colours, zombie skin colours);
 * horns and hairstyles are part of the character; the rest are accessories ("none" first).
 */
export const COSMETICS = {
  body: [
    // Alien body colours. "original" (the Phase 3.8 default) is kept as a colour of its own.
    { id: 'royal', name: 'Cosmic Purple', collection: 'classic', icon: '', species: 'alien' },
    { id: 'ocean', name: 'Ocean Blue', collection: 'classic', icon: '', species: 'alien' },
    { id: 'emerald', name: 'Emerald Green', collection: 'classic', icon: '', species: 'alien' },
    { id: 'cherry', name: 'Cherry Red', collection: 'classic', icon: '', species: 'alien' },
    { id: 'golden', name: 'Golden Yellow', collection: 'classic', icon: '', species: 'alien' },
    { id: 'original', name: 'Bubblegum Pink', collection: 'classic', icon: '', species: 'alien' },
    { id: 'snow', name: 'Snow White', collection: 'classic', icon: '', species: 'alien' },
    { id: 'midnight', name: 'Midnight Dark', collection: 'classic', icon: '', species: 'alien' },
    // Zombie skin colours.
    { id: 'zombie-green', name: 'Zombie Green', collection: 'classic', icon: '', species: 'zombie' },
    { id: 'swamp', name: 'Swamp Olive', collection: 'classic', icon: '', species: 'zombie' },
    { id: 'mint', name: 'Minty Fresh', collection: 'classic', icon: '', species: 'zombie' },
    { id: 'lime', name: 'Sour Lime', collection: 'classic', icon: '', species: 'zombie' },
    { id: 'lilac', name: 'Lilac Ghoul', collection: 'classic', icon: '', species: 'zombie' },
    { id: 'frost', name: 'Frosty Pale', collection: 'classic', icon: '', species: 'zombie' },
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
    // Alien goggles: one lens for the one big eye.
    { id: 'space-goggles', name: 'Space Goggles', collection: 'classic', icon: '🥽', species: 'alien' },
    { id: 'mono-shades', name: 'Cyclops Shades', collection: 'classic', icon: '🕶️', species: 'alien' },
    { id: 'cyber-visor', name: 'Cyber Visor', collection: 'classic', icon: '🤖', species: 'alien' },
    { id: 'pixel-monocle', name: 'Pixel Shade', collection: 'classic', icon: '👾', species: 'alien' },
    // Zombie glasses.
    { id: 'sunglasses', name: 'Sunglasses', collection: 'classic', icon: '🕶️', species: 'zombie' },
    { id: 'round-glasses', name: 'Round Glasses', collection: 'classic', icon: '👓', species: 'zombie' },
    { id: 'pixel-glasses', name: 'Pixel Glasses', collection: 'classic', icon: '👾', species: 'zombie' },
    { id: 'nerd-glasses', name: 'Taped Nerd Glasses', collection: 'classic', icon: '🤓', species: 'zombie' },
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
  horns: [
    { id: 'curved', name: 'Curved Horns', collection: 'classic', icon: '🌙' },
    { id: 'curly', name: 'Curly Horns', collection: 'classic', icon: '🌀' },
    { id: 'stubby', name: 'Stubby Horns', collection: 'classic', icon: '🔺' },
    { id: 'antennae', name: 'Bobble Antennae', collection: 'classic', icon: '📡' },
    { id: 'zigzag', name: 'Zigzag Horns', collection: 'classic', icon: '⚡' },
  ],
  headphones: [
    { id: 'none', name: 'None', collection: 'classic', icon: '🚫' },
    { id: 'headphones', name: 'Bubble Headphones', collection: 'classic', icon: '🎧' },
    { id: 'dj-headphones', name: 'Neon DJ Headphones', collection: 'classic', icon: '🎛️' },
    { id: 'earmuffs', name: 'Fluffy Earmuffs', collection: 'christmas', icon: '❄️' },
  ],
  hair: [
    { id: 'none', name: 'Bald', collection: 'classic', icon: '🥚' },
    { id: 'messy', name: 'Messy Tufts', collection: 'classic', icon: '🌾' },
    { id: 'mohawk', name: 'Mohawk', collection: 'classic', icon: '🦔' },
    { id: 'combover', name: 'Comb-over', collection: 'classic', icon: '💇' },
    { id: 'puff', name: 'Curly Puff', collection: 'classic', icon: '☁️' },
    { id: 'sprout', name: 'Lonely Sprout', collection: 'classic', icon: '🌱' },
  ],
  jacket: [
    { id: 'none', name: 'T-shirt Only', collection: 'classic', icon: '👕' },
    { id: 'purple-jacket', name: 'Purple Jacket', collection: 'classic', icon: '🟣' },
    { id: 'denim-jacket', name: 'Denim Jacket', collection: 'classic', icon: '👖' },
    { id: 'varsity-jacket', name: 'Varsity Jacket', collection: 'classic', icon: '🏈' },
    { id: 'hoodie', name: 'Green Hoodie', collection: 'classic', icon: '🟢' },
    { id: 'leather-jacket', name: 'Leather Jacket', collection: 'classic', icon: '🖤' },
  ],
} as const;

export type CosmeticId<S extends ItemSlot> = (typeof COSMETICS)[S][number]['id'];
export type Look = { species: SpeciesId } & { [S in ItemSlot]: CosmeticId<S> };
/** On the network: one identifier per slot, in LOOK_SLOTS order. */
export type LookWire = [
  body: string, hat: string, glasses: string, face: string, clothing: string, back: string,
  species: string, horns: string, headphones: string, hair: string, jacket: string,
];

/** Each species' default appearance: what a new player of that species looks like. */
export const DEFAULT_LOOKS: Record<SpeciesId, Look> = {
  alien: {
    species: 'alien', body: 'royal', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none',
    horns: 'curved', headphones: 'none', hair: 'none', jacket: 'none',
  },
  zombie: {
    species: 'zombie', body: 'zombie-green', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none',
    horns: 'curved', headphones: 'none', hair: 'messy', jacket: 'purple-jacket',
  },
};
/** The default alien. Everyone without a saved appearance looks like this. */
export const DEFAULT_LOOK: Look = DEFAULT_LOOKS[DEFAULT_SPECIES];

/** True when the item can be worn by the species (its slot exists for it, and it's made for it). */
export function itemFits(slot: ItemSlot, item: CosmeticItem, species: SpeciesId): boolean {
  return slotFits(slot, species) && (item.species ?? species) === species;
}

/** Items of a slot that the species can choose from (empty for a slot it doesn't have). */
export function itemsFor(slot: ItemSlot, species: SpeciesId): readonly CosmeticItem[] {
  return (COSMETICS[slot] as readonly CosmeticItem[]).filter((c) => itemFits(slot, c, species));
}

// --- Costumes ------------------------------------------------------------------------

export interface CostumePreset {
  readonly id: string;
  readonly name: string;
  readonly collection: CollectionId;
  readonly icon: string;
  /**
   * The costume's items. Accessory slots not listed become "none"; the body colour, horns,
   * hairstyle and jacket are kept unless listed (a Cherry Red alien stays red as a cowboy).
   */
  readonly look: Partial<Omit<Look, 'species'>>;
  /** Changes for one species (its own eyewear, a body colour of its own). */
  readonly bySpecies?: Partial<Record<SpeciesId, Partial<Omit<Look, 'species'>>>>;
  /** The whole default appearance of the species (the "Classic" costume). */
  readonly reset?: boolean;
}

export const PRESETS: readonly CostumePreset[] = [
  { id: 'original', name: 'Classic', collection: 'classic', icon: '✨', look: {}, reset: true },
  { id: 'santa', name: 'Santa Claus', collection: 'christmas', icon: '🎅', look: { hat: 'santa-hat', face: 'santa-beard', clothing: 'santa-suit', back: 'gift-sack' } },
  { id: 'elf', name: 'Christmas Elf', collection: 'christmas', icon: '🧝', look: { hat: 'elf-hat', clothing: 'elf-suit' } },
  {
    id: 'reindeer', name: 'Reindeer', collection: 'christmas', icon: '🦌', look: { hat: 'antlers', face: 'red-nose', clothing: 'scarf' },
    bySpecies: { alien: { headphones: 'earmuffs' } },
  },
  {
    id: 'snowman', name: 'Snowman', collection: 'christmas', icon: '⛄', look: { hat: 'top-hat', face: 'carrot-nose', clothing: 'scarf' },
    bySpecies: { alien: { body: 'snow' }, zombie: { body: 'frost' } },
  },
  { id: 'king', name: 'King', collection: 'classic', icon: '👑', look: { hat: 'crown', clothing: 'cape' } },
  { id: 'cowboy', name: 'Cowboy', collection: 'classic', icon: '🤠', look: { hat: 'cowboy-hat', clothing: 'bandana' } },
  {
    id: 'cool', name: 'Too Cool', collection: 'classic', icon: '😎', look: { hat: 'cap', back: 'backpack' },
    bySpecies: { alien: { glasses: 'mono-shades', headphones: 'headphones' }, zombie: { glasses: 'sunglasses', jacket: 'leather-jacket' } },
  },
];

/** Slots a costume keeps from the current look unless it sets them (the character itself). */
const KEPT_BY_COSTUMES: readonly ItemSlot[] = ['body', 'horns', 'hair', 'jacket'];

/** The look after applying a preset to `current` (see CostumePreset.look). */
export function applyPreset(current: Look, preset: CostumePreset): Look {
  const species = current.species;
  const base = DEFAULT_LOOKS[species];
  const next = { ...base } as Record<LookSlot, string>;
  if (!preset.reset) for (const s of KEPT_BY_COSTUMES) next[s] = current[s];
  Object.assign(next, preset.look, preset.bySpecies?.[species]);
  return normalizeLook(next as Look);
}

/** True when `look` is exactly what the preset gives. */
export function matchesPreset(look: Look, preset: CostumePreset): boolean {
  return sameLook(look, applyPreset(look, preset));
}

// --- Lookups and validation ----------------------------------------------------------

/** Longest identifier accepted (longer strings are rejected before any lookup). */
const MAX_ID_LENGTH = 24;

export function findItem(slot: ItemSlot, id: unknown): CosmeticItem | undefined {
  if (typeof id !== 'string' || id.length > MAX_ID_LENGTH) return undefined;
  return (COSMETICS[slot] as readonly CosmeticItem[]).find((c) => c.id === id);
}

export const sameLook = (a: Look, b: Look) => LOOK_SLOTS.every((s) => a[s] === b[s]);

/**
 * Makes a look consistent with its species: items the species can't wear, and slots it doesn't
 * have, take the species' default value. (Switching species never leaves alien goggles on a zombie.)
 */
export function normalizeLook(look: Look): Look {
  const species = isSpecies(look.species) ? look.species : DEFAULT_SPECIES;
  const base = DEFAULT_LOOKS[species];
  const out = { ...base } as Record<LookSlot, string>;
  for (const slot of ITEM_SLOTS) {
    const item = findItem(slot, look[slot]);
    if (item && itemFits(slot, item, species)) out[slot] = item.id;
  }
  return out as Look;
}

export function lookToWire(look: Look): LookWire {
  return [look.body, look.hat, look.glasses, look.face, look.clothing, look.back, look.species, look.horns, look.headphones, look.hair, look.jacket];
}

/**
 * Strict check of a received appearance (server: handshake and `player:look`; client: messages).
 *
 * - The wire must be an array of the current length (or the Phase 3.8 one, without a species) of
 *   short strings, and every item identifier must exist: otherwise null (oversized or unknown
 *   data is rejected whole).
 * - An unknown or missing species falls back to the default species, and items the species can't
 *   wear fall back to its defaults (see normalizeLook): a valid look always comes out.
 */
export function parseLook(value: unknown): Look | null {
  if (!Array.isArray(value) || (value.length !== LOOK_SLOTS.length && value.length !== LEGACY_WIRE_LENGTH)) return null;
  if (!value.every((v) => typeof v === 'string' && v.length <= MAX_ID_LENGTH)) return null;
  const raw = {} as Record<LookSlot, string>;
  for (let i = 0; i < LOOK_SLOTS.length; i++) {
    const slot = LOOK_SLOTS[i];
    const v = value[i] as string | undefined;
    if (slot === 'species') {
      raw.species = isSpecies(v) ? v : DEFAULT_SPECIES;
      continue;
    }
    if (v === undefined) continue; // legacy wire: the species slots take their defaults
    if (!findItem(slot, v)) return null;
    raw[slot] = v;
  }
  return normalizeLook(raw as Look);
}

/**
 * Lenient repair of a saved appearance (localStorage, older versions): an object or wire array;
 * the species falls back to the default one, and each unknown, missing or malformed slot to that
 * species' default value.
 */
export function sanitizeLook(value: unknown): Look {
  if (value === null || typeof value !== 'object') return { ...DEFAULT_LOOK };
  const get = Array.isArray(value)
    ? (i: number) => (value as unknown[])[i]
    : (i: number) => (value as Record<string, unknown>)[LOOK_SLOTS[i]];
  const raw = {} as Record<LookSlot, unknown>;
  for (let i = 0; i < LOOK_SLOTS.length; i++) raw[LOOK_SLOTS[i]] = get(i);
  return normalizeLook(raw as Look);
}

/** Server limit: appearance changes from one player are applied at most this often (ms). */
export const LOOK_MIN_INTERVAL_MS = 1000;
