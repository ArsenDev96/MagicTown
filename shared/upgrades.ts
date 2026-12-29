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
 *
 * Phase 3.21.9: besides the nine general upgrades every weapon (shared/weapons.ts) has three of its own. They are offered only to players
 * carrying that weapon, and every offer has at least one of them for as long as one is left (`rollOffer`).
 */
import type { WeaponId } from './weapons.ts';

export type GeneralUpgradeId =
  | 'vitality'
  | 'quick-pulse'
  | 'power-surge'
  | 'long-reach'
  | 'fast-feet'
  | 'resistance'
  | 'regeneration'
  | 'frost-touch'
  | 'recovery';

/** The upgrades that belong to one weapon (Phase 3.21.9): three for the Energy Pulse, the Plasma Blaster and the Arc Blaster each. */
export type WeaponUpgradeId =
  | 'force-wave' | 'wide-pulse' | 'echo-pulse'
  | 'piercing-shot' | 'twin-shot' | 'critical-charge'
  | 'extended-chain' | 'overload' | 'paralysis';

export type UpgradeId = GeneralUpgradeId | WeaponUpgradeId;

/** The upgrades every player can get, whatever their weapon. */
export const GENERAL_UPGRADE_IDS: readonly GeneralUpgradeId[] = [
  'vitality', 'quick-pulse', 'power-surge', 'long-reach', 'fast-feet', 'resistance', 'regeneration', 'frost-touch', 'recovery',
];

export const WEAPON_UPGRADE_IDS: Readonly<Record<WeaponId, readonly WeaponUpgradeId[]>> = {
  'energy-pulse': ['force-wave', 'wide-pulse', 'echo-pulse'],
  'plasma-blaster': ['piercing-shot', 'twin-shot', 'critical-charge'],
  'arc-blaster': ['extended-chain', 'overload', 'paralysis'],
};

/** Every upgrade there is, the weapons' own last. */
export const UPGRADE_IDS: readonly UpgradeId[] = [...GENERAL_UPGRADE_IDS, ...Object.values(WEAPON_UPGRADE_IDS).flat()];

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

  // --- Energy Pulse only (Phase 3.21.9) ---
  /** A multiplier on each zombie type's own knockback (shared/combat.ts): a Tank still hardly moves, the Zombie King not at all. */
  forceWave: { maxLevel: 3, knockbackPerLevel: 0.25 },
  widePulse: { maxLevel: 2, conePerLevel: 0.15 },
  /** `delayMs` after the pulse the same one again (same place, direction and reach) with `share` of its damage; it does not push, and has no echo. */
  echoPulse: { maxLevel: 1, share: 0.4, delayMs: 250 },

  // --- Plasma Blaster only ---
  /** The bolt goes on through a zombie to the next one on its line, each taking the full damage; the first wall stops it as always. */
  piercingShot: { maxLevel: 2, targetsPerLevel: 1 },
  /** `delayMs` after the bolt a second one with `share` of the damage. It pierces and may be critical like any bolt, but brings no further one. */
  twinShot: { maxLevel: 1, share: 0.5, delayMs: 110 },
  /** Rolled by the server, once per bolt. */
  criticalCharge: { maxLevel: 2, chancePerLevel: 0.15, damageFactor: 2 },

  // --- Arc Blaster only ---
  /** `damage`: what the fourth and the fifth zombie take (base HP, going on from the weapon's 30, 20, 10). */
  extendedChain: { maxLevel: 2, targetsPerLevel: 1, damage: [8, 6] },
  /** More damage to every zombie after the first one (never as much as the one before it takes: `limits.chainFalloff`). */
  overload: { maxLevel: 3, damagePerLevel: 0.25 },
  /** Every zombie the lightning hits moves at `slowFactor` of its speed for `slowMs` (index: level - 1). Together with Frost Touch never below `limits.minFrostFactor`. */
  paralysis: { maxLevel: 2, slowFactor: [0.8, 0.65], slowMs: [1500, 2000] },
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
    /** Slowest a slowed zombie gets (share of its speed), Frost Touch and Paralysis together. */
    minFrostFactor: 0.4,
    /** Most health back per defeated zombie (HP). */
    maxHealPerDefeat: 15,
    /** Phase 3.21.9: the most knockback and cone width (×), further zombies a bolt pierces, and critical chance. */
    maxKnockFactor: 1.75,
    maxConeFactor: 1.3,
    maxPierce: 2,
    maxCritChance: 0.3,
    /** Most further chain targets, most Overload (×), and the most a chain hit may take as a share of the hit before it (it always falls off). */
    maxChainExtra: 2,
    maxChainFactor: 1.75,
    chainFalloff: 0.95,
    /** Most damage of any single hit, as a multiple of the weapon's base for it: Power Surge, a critical hit and everything else together. */
    maxHitFactor: 3.2,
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
  /** The only weapon it is for (Phase 3.21.9); missing: a general upgrade. */
  weapon?: WeaponId;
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
  'force-wave': {
    id: 'force-wave', weapon: 'energy-pulse', name: 'Force Wave', maxLevel: U.forceWave.maxLevel, blurb: `+${pct(U.forceWave.knockbackPerLevel)} knockback`,
    total: (l) => `+${pct(U.forceWave.knockbackPerLevel * l)} knockback`,
  },
  'wide-pulse': {
    id: 'wide-pulse', weapon: 'energy-pulse', name: 'Wide Pulse', maxLevel: U.widePulse.maxLevel, blurb: `+${pct(U.widePulse.conePerLevel)} pulse width`,
    total: (l) => `+${pct(U.widePulse.conePerLevel * l)} width`,
  },
  'echo-pulse': {
    id: 'echo-pulse', weapon: 'energy-pulse', name: 'Echo Pulse', maxLevel: U.echoPulse.maxLevel, blurb: `A second pulse: ${pct(U.echoPulse.share)} damage`,
    total: () => `echo with ${pct(U.echoPulse.share)} damage`,
  },
  'piercing-shot': {
    id: 'piercing-shot', weapon: 'plasma-blaster', name: 'Piercing Shot', maxLevel: U.piercingShot.maxLevel, blurb: 'Goes through 1 more zombie',
    total: (l) => `hits ${1 + U.piercingShot.targetsPerLevel * l} in a line`,
  },
  'twin-shot': {
    id: 'twin-shot', weapon: 'plasma-blaster', name: 'Twin Shot', maxLevel: U.twinShot.maxLevel, blurb: `A second bolt: ${pct(U.twinShot.share)} damage`,
    total: () => `2 bolts, 2nd ${pct(U.twinShot.share)} damage`,
  },
  'critical-charge': {
    id: 'critical-charge', weapon: 'plasma-blaster', name: 'Critical Charge', maxLevel: U.criticalCharge.maxLevel, blurb: `+${pct(U.criticalCharge.chancePerLevel)} double damage chance`,
    total: (l) => `${pct(U.criticalCharge.chancePerLevel * l)} critical chance`,
  },
  'extended-chain': {
    id: 'extended-chain', weapon: 'arc-blaster', name: 'Extended Chain', maxLevel: U.extendedChain.maxLevel, blurb: 'Jumps to 1 more zombie',
    total: (l) => `up to ${3 + U.extendedChain.targetsPerLevel * l} zombies`,
  },
  overload: {
    id: 'overload', weapon: 'arc-blaster', name: 'Overload', maxLevel: U.overload.maxLevel, blurb: `+${pct(U.overload.damagePerLevel)} damage on jumps`,
    total: (l) => `+${pct(U.overload.damagePerLevel * l)} chain damage`,
  },
  paralysis: {
    id: 'paralysis', weapon: 'arc-blaster', name: 'Paralysis', maxLevel: U.paralysis.maxLevel, blurb: 'Lightning slows zombies',
    total: (l) => l <= 0 ? 'no slow' : `${pct(1 - U.paralysis.slowFactor[l - 1])} slower for ${U.paralysis.slowMs[l - 1] / 1000} s`,
  },
};

/** Can a player carrying `weapon` get this upgrade? */
export function fitsWeapon(id: UpgradeId, weapon: WeaponId): boolean {
  const own = UPGRADE_DEFS[id].weapon;
  return own === undefined || own === weapon;
}

/** A player's upgrade levels (a missing id is level 0). */
export type UpgradeLevels = Partial<Record<UpgradeId, number>>;

/** The combined effect of a player's levels, clamped to the limits (neutral values, no upgrades: NO_MODS). */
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
  /** Energy Pulse (Phase 3.21.9): multipliers on the knockback and on the cone's half-angle; the echo's share of the damage (0: no echo). */
  knockFactor: number;
  coneFactor: number;
  echoShare: number;
  /** Plasma Blaster: further zombies a bolt goes through, the second bolt's share of the damage (0: none), the chance of a critical hit (0–1). */
  pierce: number;
  twinShare: number;
  critChance: number;
  /** Arc Blaster: further zombies in the chain, the multiplier on every hit after the first, and Paralysis (as Frost Touch; 0 ms: none). */
  chainExtra: number;
  chainFactor: number;
  shockFactor: number;
  shockMs: number;
}

export const NO_MODS: Readonly<UpgradeMods> = {
  healthBonus: 0, cooldownFactor: 1, damageFactor: 1, rangeFactor: 1, speedFactor: 1, resistance: 0, regenPerSecond: 0, frostFactor: 1, frostMs: 0, healPerDefeat: 0,
  knockFactor: 1, coneFactor: 1, echoShare: 0, pierce: 0, twinShare: 0, critChance: 0, chainExtra: 0, chainFactor: 1, shockFactor: 1, shockMs: 0,
};

/** What a server under test may change (SURVIVAL_TUNING, never in production): cards per offer, and the levels every player starts a match with. */
export interface UpgradeTestTuning {
  upgradeCards?: number;
  startUpgrades?: UpgradeLevels;
}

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
  const shock = L('paralysis');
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
    knockFactor: clamp(1 + U.forceWave.knockbackPerLevel * L('force-wave'), 1, lim.maxKnockFactor),
    coneFactor: clamp(1 + U.widePulse.conePerLevel * L('wide-pulse'), 1, lim.maxConeFactor),
    echoShare: L('echo-pulse') > 0 ? U.echoPulse.share : 0,
    pierce: clamp(U.piercingShot.targetsPerLevel * L('piercing-shot'), 0, lim.maxPierce),
    twinShare: L('twin-shot') > 0 ? U.twinShot.share : 0,
    critChance: clamp(U.criticalCharge.chancePerLevel * L('critical-charge'), 0, lim.maxCritChance),
    chainExtra: clamp(U.extendedChain.targetsPerLevel * L('extended-chain'), 0, lim.maxChainExtra),
    chainFactor: clamp(1 + U.overload.damagePerLevel * L('overload'), 1, lim.maxChainFactor),
    shockFactor: shock > 0 ? clamp(U.paralysis.slowFactor[shock - 1], lim.minFrostFactor, 1) : 1,
    shockMs: shock > 0 ? Math.max(0, U.paralysis.slowMs[shock - 1]) : 0,
  };
}

// --- Applying the modifiers (always to base values) -----------------------------------------------------------------

/** Maximum health: the base plus the Vitality bonus. */
export function upgradedMaxHealth(base: number, m: UpgradeMods): number {
  return Math.max(1, Math.round(base + m.healthBonus));
}

/**
 * The modifiers with another factor on the cooldown (Phase 3.21.10: the Supercharged wave event), on top of Quick Pulse. The two together stay
 * within the same limits as Quick Pulse alone. The player's own modifiers are not changed.
 */
export function withCooldownFactor(m: UpgradeMods, factor: number): UpgradeMods {
  return factor === 1 ? m : { ...m, cooldownFactor: clamp(m.cooldownFactor * factor, U.limits.minCooldownFactor, 1) };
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

/**
 * An attack's damage (whole HP). `factor` (Phase 3.21.9): what this one hit is worth besides Power Surge (an echo's or a second bolt's share,
 * a critical hit); all of it together is held under `limits.maxHitFactor`.
 */
export function upgradedDamage(base: number, m: UpgradeMods, factor = 1): number {
  return Math.max(0, Math.round(base * Math.min(U.limits.maxHitFactor, m.damageFactor * factor)));
}

/** The Energy Pulse's knockback (m) from the zombie type's own: Force Wave multiplies it, so a type that is not pushed stays where it is. */
export function upgradedKnockback(dist: number, m: UpgradeMods): number {
  return Math.max(0, dist * m.knockFactor);
}

/** The Energy Pulse's cone (half-angle, radians) with Wide Pulse. */
export function upgradedHalfAngle(halfAngle: number, m: UpgradeMods): number {
  return halfAngle * m.coneFactor;
}

/**
 * The base damage to each zombie of the Arc Blaster's chain (its length: the most zombies one attack hits), from the weapon's own: Extended
 * Chain adds zombies, Overload raises every hit after the first. Each one stays below the one before it.
 */
export function chainDamage(damage: readonly number[], m: UpgradeMods): number[] {
  const all = m.chainExtra > 0 ? [...damage, ...U.extendedChain.damage.slice(0, m.chainExtra)] : [...damage];
  for (let i = 1; i < all.length; i++) all[i] = Math.min(all[i] * m.chainFactor, all[i - 1] * U.limits.chainFalloff);
  return all;
}

/** The speed share left to a zombie under Frost Touch and Paralysis at once (1: not affected): they add up, but only down to the limit. */
export function slowedBy(frost: number, shock: number): number {
  return Math.min(1, Math.max(U.limits.minFrostFactor, frost * shock));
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

/** Upgrades a player carrying `weapon` can still take (below their maximum level): the general ones and that weapon's. */
export function availableUpgrades(levels: UpgradeLevels, weapon: WeaponId): UpgradeId[] {
  return UPGRADE_IDS.filter((id) => fitsWeapon(id, weapon) && levelOf(levels, id) < UPGRADE_DEFS[id].maxLevel);
}

/**
 * Up to `size` different random upgrades the player can still take (`rng`: a function like Math.random). A draw without any of the weapon's
 * own upgrades gets one (Phase 3.21.9), in the place of a random card, for as long as the weapon has one left.
 */
export function rollOffer(levels: UpgradeLevels, weapon: WeaponId, rng: () => number = Math.random, size: number = UPGRADES.offerSize): UpgradeId[] {
  const pool = availableUpgrades(levels, weapon);
  const at = (n: number) => Math.min(n - 1, Math.floor(rng() * n));
  const out: UpgradeId[] = [];
  while (out.length < size && pool.length > 0) out.push(pool.splice(at(pool.length), 1)[0]);
  const own = pool.filter((id) => UPGRADE_DEFS[id].weapon);
  if (own.length && out.length && !out.some((id) => UPGRADE_DEFS[id].weapon)) out[at(out.length)] = own[at(own.length)];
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

/** Every upgrade this weapon's player can get is at its maximum level: no more cards are offered (Phase 3.19.8). */
export function allMaxed(levels: UpgradeLevels, weapon: WeaponId): boolean {
  return availableUpgrades(levels, weapon).length === 0;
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
