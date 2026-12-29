/**
 * Survival between-wave upgrades (Phase 3.19.6). After every wave (Survival is endless since Phase 3.19.8), the server offers each player three random
 * upgrade cards; the player picks one (or the server picks one of the three for them when the intermission ends). Upgrades
 * stack up to a maximum level, last for the current match only (elimination and revival keep them; a rematch is a new world,
 * so they start from nothing), and exist only in Survival.
 *
 * Shared by the server (which rolls the offers, validates picks, keeps the levels and applies every gameplay modifier:
 * server/world.ts) and the page (which shows the cards and applies the modifiers the server's levels imply to its own movement,
 * cooldown display and pulse reach). One place for every definition, stacking rule, maximum level, balancing number and safety
 * limit: both sides call the functions below on the base values and never keep their own copy, so a multiplier is applied
 * exactly once. Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 */

export type UpgradeId =
  | 'vitality'
  | 'quick-pulse'
  | 'power-surge'
  | 'long-reach'
  | 'fast-feet'
  | 'resistance'
  | 'regeneration'
  | 'frost-touch'
  | 'recovery';

export const UPGRADE_IDS: readonly UpgradeId[] = [
  'vitality', 'quick-pulse', 'power-surge', 'long-reach', 'fast-feet', 'resistance', 'regeneration', 'frost-touch', 'recovery',
];

/**
 * Balancing: every number a playtest might want to change. Per-level amounts stack additively (level 3 of +20% damage is +60%),
 * then the `limits` clamp the result, so no combination can go past a safe value even if a maximum level is raised.
 */
export const UPGRADES = {
  /** Cards offered after each wave (fewer only if fewer upgrades are below their maximum level). */
  offerSize: 3,
  vitality: { maxLevel: 3, healthPerLevel: 25 },
  quickPulse: { maxLevel: 3, cooldownCutPerLevel: 0.15 },
  powerSurge: { maxLevel: 3, damagePerLevel: 0.2 },
  longReach: { maxLevel: 2, rangePerLevel: 0.15 },
  fastFeet: { maxLevel: 3, speedPerLevel: 0.1 },
  resistance: { maxLevel: 3, reductionPerLevel: 0.15 },
  regeneration: { maxLevel: 2, healthPerSecondPerLevel: 1 },
  /** A zombie hit by a player with Frost Touch moves at `slowFactor` of its speed for `slowMs` (index: level - 1). */
  frostTouch: { maxLevel: 2, slowFactor: [0.7, 0.5], slowMs: [1500, 2500] },
  recovery: { maxLevel: 2, healthPerDefeatPerLevel: 5 },
  /** Safety limits on the combined modifiers. */
  limits: {
    /** Most bonus maximum health (HP). */
    maxHealthBonus: 100,
    /** The primary's cooldown never goes below this share of its base, nor below these absolute times (page / server, ms). */
    minCooldownFactor: 0.5,
    minCooldownMs: 300,
    minServerIntervalMs: 160,
    /** Most damage multiplier. */
    maxDamageFactor: 2,
    /** Most primary reach multiplier, and the Energy Pulse's longest reach in metres (from 7.8; the other weapons': WeaponDef.maxRange). */
    maxRangeFactor: 1.3,
    maxRange: 10.5,
    /** Most movement multiplier from upgrades (the speed power-up still multiplies on top, as for everyone). */
    maxSpeedFactor: 1.3,
    /** Most incoming damage reduction (a zombie's swipe always takes at least 1 HP). */
    maxResistance: 0.6,
    /** Most regeneration (HP per second). */
    maxRegenPerSecond: 3,
    /** Slowest a frozen zombie gets (share of its speed). */
    minFrostFactor: 0.4,
    /** Most health back per defeated zombie (HP). */
    maxHealPerDefeat: 15,
  },
} as const;

/** What the cards show: a name, a short description of one level, and the icon's key (src/ui/UpgradePicker.ts draws it). */
export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  maxLevel: number;
  /** One level's effect, for the card ("+25 max HP"). */
  blurb: string;
  /** The total at `level` (for "Lv 2: +50 max HP"). */
  total(level: number): string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const U = UPGRADES;

export const UPGRADE_DEFS: Readonly<Record<UpgradeId, UpgradeDef>> = {
  vitality: {
    id: 'vitality', name: 'Vitality', maxLevel: U.vitality.maxLevel, blurb: `+${U.vitality.healthPerLevel} maximum health`,
    total: (l) => `+${U.vitality.healthPerLevel * l} max HP`,
  },
  'quick-pulse': {
    id: 'quick-pulse', name: 'Quick Pulse', maxLevel: U.quickPulse.maxLevel, blurb: `${pct(U.quickPulse.cooldownCutPerLevel)} faster attacks`,
    total: (l) => `−${pct(U.quickPulse.cooldownCutPerLevel * l)} cooldown`,
  },
  'power-surge': {
    id: 'power-surge', name: 'Power Surge', maxLevel: U.powerSurge.maxLevel, blurb: `+${pct(U.powerSurge.damagePerLevel)} attack damage`,
    total: (l) => `+${pct(U.powerSurge.damagePerLevel * l)} damage`,
  },
  'long-reach': {
    id: 'long-reach', name: 'Long Reach', maxLevel: U.longReach.maxLevel, blurb: `+${pct(U.longReach.rangePerLevel)} attack range`,
    total: (l) => `+${pct(U.longReach.rangePerLevel * l)} range`,
  },
  'fast-feet': {
    id: 'fast-feet', name: 'Fast Feet', maxLevel: U.fastFeet.maxLevel, blurb: `+${pct(U.fastFeet.speedPerLevel)} movement speed`,
    total: (l) => `+${pct(U.fastFeet.speedPerLevel * l)} speed`,
  },
  resistance: {
    id: 'resistance', name: 'Resistance', maxLevel: U.resistance.maxLevel, blurb: `${pct(U.resistance.reductionPerLevel)} less damage taken`,
    total: (l) => `−${pct(U.resistance.reductionPerLevel * l)} damage taken`,
  },
  regeneration: {
    id: 'regeneration', name: 'Regeneration', maxLevel: U.regeneration.maxLevel, blurb: `Recover ${U.regeneration.healthPerSecondPerLevel} HP every second`,
    total: (l) => `${U.regeneration.healthPerSecondPerLevel * l} HP / s`,
  },
  'frost-touch': {
    id: 'frost-touch', name: 'Frost Touch', maxLevel: U.frostTouch.maxLevel, blurb: 'Your hits slow zombies down',
    total: (l) => l <= 0 ? 'no slow' : `${pct(1 - U.frostTouch.slowFactor[l - 1])} slower for ${U.frostTouch.slowMs[l - 1] / 1000} s`,
  },
  recovery: {
    id: 'recovery', name: 'Recovery', maxLevel: U.recovery.maxLevel, blurb: `+${U.recovery.healthPerDefeatPerLevel} HP per zombie defeated`,
    total: (l) => `+${U.recovery.healthPerDefeatPerLevel * l} HP per defeat`,
  },
};

/** A player's upgrade levels (a missing id is level 0). */
export type UpgradeLevels = Partial<Record<UpgradeId, number>>;

/** The combined effect of a player's levels, clamped to the limits. Neutral values (no upgrades): 0, 1, 1, 1, 1, 0, 0, 1, 0, 0. */
export interface UpgradeMods {
  /** Extra maximum health (HP). */
  healthBonus: number;
  /** Multiplier on the primary's cooldown (< 1 is faster). */
  cooldownFactor: number;
  /** Multiplier on attack damage (the primary ability). */
  damageFactor: number;
  /** Multiplier on the primary's reach. */
  rangeFactor: number;
  /** Multiplier on walking and sprinting speed. */
  speedFactor: number;
  /** Share of incoming damage removed (0–maxResistance). */
  resistance: number;
  /** HP recovered per second. */
  regenPerSecond: number;
  /** A hit zombie's speed share and for how long (ms; 0 = no Frost Touch). */
  frostFactor: number;
  frostMs: number;
  /** HP recovered per zombie defeated. */
  healPerDefeat: number;
}

export const NO_MODS: Readonly<UpgradeMods> = {
  healthBonus: 0, cooldownFactor: 1, damageFactor: 1, rangeFactor: 1, speedFactor: 1, resistance: 0, regenPerSecond: 0, frostFactor: 1, frostMs: 0, healPerDefeat: 0,
};

/** A level as stored: an integer between 0 and the upgrade's maximum. */
export function levelOf(levels: UpgradeLevels, id: UpgradeId): number {
  const v = levels[id];
  const max = UPGRADE_DEFS[id].maxLevel;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The one place levels turn into modifiers (server and page alike). */
export function upgradeMods(levels: UpgradeLevels): UpgradeMods {
  const L = (id: UpgradeId) => levelOf(levels, id);
  const lim = U.limits;
  const frost = L('frost-touch');
  return {
    healthBonus: clamp(U.vitality.healthPerLevel * L('vitality'), 0, lim.maxHealthBonus),
    cooldownFactor: clamp(1 - U.quickPulse.cooldownCutPerLevel * L('quick-pulse'), lim.minCooldownFactor, 1),
    damageFactor: clamp(1 + U.powerSurge.damagePerLevel * L('power-surge'), 1, lim.maxDamageFactor),
    rangeFactor: clamp(1 + U.longReach.rangePerLevel * L('long-reach'), 1, lim.maxRangeFactor),
    speedFactor: clamp(1 + U.fastFeet.speedPerLevel * L('fast-feet'), 1, lim.maxSpeedFactor),
    resistance: clamp(U.resistance.reductionPerLevel * L('resistance'), 0, lim.maxResistance),
    regenPerSecond: clamp(U.regeneration.healthPerSecondPerLevel * L('regeneration'), 0, lim.maxRegenPerSecond),
    frostFactor: frost > 0 ? clamp(U.frostTouch.slowFactor[frost - 1], lim.minFrostFactor, 1) : 1,
    frostMs: frost > 0 ? Math.max(0, U.frostTouch.slowMs[frost - 1]) : 0,
    healPerDefeat: clamp(U.recovery.healthPerDefeatPerLevel * L('recovery'), 0, lim.maxHealPerDefeat),
  };
}

// --- Applying the modifiers (always to base values) -----------------------------------------------------------------

/** Maximum health: the base plus the Vitality bonus. */
export function upgradedMaxHealth(base: number, m: UpgradeMods): number {
  return Math.max(1, Math.round(base + m.healthBonus));
}

/** The page's cooldown between two primary uses (ms), from the primary's base cooldown. */
export function upgradedCooldownMs(baseMs: number, m: UpgradeMods): number {
  if (m.cooldownFactor >= 1) return baseMs;
  return Math.max(Math.min(baseMs, U.limits.minCooldownMs), baseMs * m.cooldownFactor);
}

/** The server's minimum interval between two accepted primary uses (ms; lower than the cooldown, for network jitter). */
export function upgradedIntervalMs(baseMs: number, m: UpgradeMods): number {
  if (m.cooldownFactor >= 1) return baseMs;
  return Math.max(Math.min(baseMs, U.limits.minServerIntervalMs), baseMs * m.cooldownFactor);
}

/** An attack's damage (whole HP). */
export function upgradedDamage(base: number, m: UpgradeMods): number {
  return Math.max(0, Math.round(base * m.damageFactor));
}

/**
 * The primary's reach (m), from the reach the mode and species give it (primaryRange in shared/abilities.ts). `cap`: the longest reach
 * the weapon may get (Phase 3.21.8: WeaponDef.maxRange in shared/weapons.ts; the Energy Pulse's unless given).
 */
export function upgradedRange(range: number, m: UpgradeMods, cap: number = U.limits.maxRange): number {
  if (m.rangeFactor <= 1) return range;
  return Math.max(range, Math.min(cap, range * m.rangeFactor));
}

/** What a hit of `base` damage takes after Resistance (at least 1 HP, unless `base` is 0). */
export function damageTaken(base: number, m: UpgradeMods): number {
  if (base <= 0) return 0;
  return Math.max(1, Math.round(base * (1 - m.resistance)));
}

// --- Offers and picks ------------------------------------------------------------------------------------------------

/** Upgrades a player can still take (below their maximum level). */
export function availableUpgrades(levels: UpgradeLevels): UpgradeId[] {
  return UPGRADE_IDS.filter((id) => levelOf(levels, id) < UPGRADE_DEFS[id].maxLevel);
}

/** Up to `size` different random upgrades the player can still take (`rng`: a function like Math.random). */
export function rollOffer(levels: UpgradeLevels, rng: () => number = Math.random, size: number = UPGRADES.offerSize): UpgradeId[] {
  const pool = availableUpgrades(levels);
  const out: UpgradeId[] = [];
  while (out.length < size && pool.length > 0) {
    const i = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

export function isUpgradeId(v: unknown): v is UpgradeId {
  return typeof v === 'string' && (UPGRADE_IDS as readonly string[]).includes(v);
}

/**
 * `upgrade:pick` (page → server): [the wave whose intermission it is, the upgrade]. Returns a sanitised copy, or null if
 * malformed. The server answers with a PickReply.
 */
export type PickPayload = [wave: number, id: UpgradeId];

export function parsePick(payload: unknown): PickPayload | null {
  if (!Array.isArray(payload) || payload.length !== 2) return null;
  const [wave, id] = payload as unknown[];
  // Survival is endless (Phase 3.19.8): any whole wave number (the server then checks it is the current offer's).
  if (typeof wave !== 'number' || !Number.isSafeInteger(wave) || wave < 1) return null;
  if (!isUpgradeId(id)) return null;
  return [wave, id];
}

export type PickRefusal = 'not-in-game' | 'not-survival' | 'no-offer' | 'stale' | 'not-offered' | 'already-picked' | 'paused' | 'bad-request';
export type PickReply = { ok: true; id: UpgradeId; level: number } | { ok: false; code: PickRefusal };

/** One upgrade taken during a match (Phase 3.19.8, for the results): which, the level it reached, after which wave, and whether
 * the server chose it (the intermission ended first). */
export interface UpgradePick {
  id: UpgradeId;
  level: number;
  wave: number;
  auto?: boolean;
}

/** Every upgrade at its maximum level: no more cards are offered (Phase 3.19.8). */
export function allMaxed(levels: UpgradeLevels): boolean {
  return availableUpgrades(levels).length === 0;
}

/** The cards offered at one intermission: `wave` is the wave just cleared; `picked` once chosen (`auto`: by the server). */
export interface UpgradeOffer {
  wave: number;
  cards: UpgradeId[];
  picked: UpgradeId | null;
  auto?: boolean;
}

/**
 * `upgrade:state` (server → the player's own page; also in world:init): the player's levels and the current offer (null outside
 * an intermission). `n` counts up; a page ignores an older one.
 */
export interface UpgradeState {
  n: number;
  levels: UpgradeLevels;
  offer: UpgradeOffer | null;
}
