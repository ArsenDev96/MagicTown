/**
 * Combat tuning (Phase 3.21.7): every health, damage and knockback number of the game in one place. Shared by the server (which decides
 * every hit) and the browser (which only shows what the server says). Keep this file free of runtime imports and non-erasable TypeScript
 * syntax (Node type stripping).
 *
 * Health-based fights replace the one-hit knockout of the earlier phases:
 *
 *   Aliens vs. Zombies   alien 100 HP, primary 25 HP, Energy Pulse knockback 0.8 m;  zombie 150 HP, primary 35 HP, no knockback.
 *   Free-for-All         every player 100 HP, primary 25 HP, no knockback (both species play by the same numbers).
 *   Survival             the players are aliens (100 HP, primary 25 HP); the Energy Pulse pushes zombies back by their type:
 *                        Runner 1.0 m, Normal 0.8 m, Tank 0.3 m, the Zombie King not at all. Survival's own health numbers (upgrades,
 *                        zombie damage) stay in shared/survival.ts and shared/upgrades.ts, which read the player's base values from here.
 *
 * A player is eliminated only when their health reaches zero (then the earlier rules apply: the respawn countdown, the score for the
 * one who defeated them, the team total); a respawn gives full health. The attack's reach (alien 7.8 m, zombie 2 m in the team modes)
 * stays with the abilities (shared/abilities.ts: PRIMARIES and SPECIES_STRENGTHS).
 *
 * The server may run with overrides (development and tests only: the COMBAT_TUNING environment variable, see `withCombat`).
 */

/** The species a fight is between (the same ids as shared/cosmetics.ts SpeciesId). */
export type CombatSpecies = 'alien' | 'zombie';

/** What a species brings into a team-mode fight. */
export interface SpeciesCombat {
  /** Health at the start and after every respawn (HP). */
  maxHealth: number;
  /** What one landed primary attack takes (HP). */
  primaryDamage: number;
  /** How far one landed primary attack pushes the opponent back (m); 0: it does not. */
  knockback: number;
}

/** The kinds a zombie bot is pushed back by in Survival. */
export type KnockbackKind = 'normal' | 'runner' | 'tank' | 'king';

export interface CombatTuning {
  /** Aliens vs. Zombies: each team's species. */
  species: Record<CombatSpecies, SpeciesCombat>;
  /** Free-for-All: every player, whatever their species (equal balance, no species knockback). */
  freeForAll: { maxHealth: number; primaryDamage: number };
  /**
   * What the other ways of tagging take in the player-versus-player modes (HP): a snowball, a Flame Blaster flame and a Zombie Stomp
   * ring. None of them eliminates in one hit from full health. (Survival has no snowballs; its players never meet these.)
   */
  snowballDamage: number;
  flameDamage: number;
  stompDamage: number;
  /** Survival: how far the Energy Pulse pushes each kind of zombie back (m). The King is immune. */
  survivalKnockback: Record<KnockbackKind, number>;
  /**
   * The shove itself. `durationMs`: how long the displacement takes (eased: quick at first, then settling); `gapMs`: after it ends,
   * this much longer before the same target can be shoved again, so a second hit never adds to a shove in progress; `maxPendingM`:
   * the page never holds more than this much displacement still to travel, whatever arrives.
   */
  knock: { durationMs: number; gapMs: number; maxPendingM: number };
  /** Full Health pickups in the player-versus-player modes (Survival keeps its own in SURVIVAL): how many lie in the town, and how long a taken one takes to return (ms). */
  pickups: { count: number; respawnMinMs: number; respawnMaxMs: number };
  /** Display only: how long an enemy's health bar stays after it was hurt, and after the crosshair left it (ms). */
  bars: { hurtMs: number; targetMs: number };
}

export const COMBAT: CombatTuning = {
  species: {
    alien: { maxHealth: 100, primaryDamage: 25, knockback: 0.8 },
    zombie: { maxHealth: 150, primaryDamage: 35, knockback: 0 },
  },
  freeForAll: { maxHealth: 100, primaryDamage: 25 },
  snowballDamage: 10,
  flameDamage: 10,
  stompDamage: 20,
  survivalKnockback: { runner: 1.0, normal: 0.8, tank: 0.3, king: 0 },
  knock: { durationMs: 220, gapMs: 120, maxPendingM: 1.0 },
  pickups: { count: 3, respawnMinMs: 25_000, respawnMaxMs: 40_000 },
  bars: { hurtMs: 3500, targetMs: 1200 },
};

/** Overrides of the tuning: any numeric field, nested as in the tuning itself. */
export type CombatOverrides = {
  species?: { [S in CombatSpecies]?: Partial<SpeciesCombat> };
  freeForAll?: Partial<CombatTuning['freeForAll']>;
  snowballDamage?: number;
  flameDamage?: number;
  stompDamage?: number;
  survivalKnockback?: Partial<Record<KnockbackKind, number>>;
  knock?: Partial<CombatTuning['knock']>;
  pickups?: Partial<CombatTuning['pickups']>;
  bars?: Partial<CombatTuning['bars']>;
};

/** Damage so large that any single hit eliminates (the old one-hit game, for tests of the rules around it). */
export const ONE_HIT = 100_000;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pick = <T extends object>(base: T, over: Partial<Record<keyof T, unknown>> | undefined): T => {
  const out = { ...base };
  if (over && typeof over === 'object') for (const k of Object.keys(base) as (keyof T)[]) if (finite(over[k])) out[k] = over[k] as T[keyof T];
  return out;
};

/** The tuning with overrides applied (unknown or non-numeric fields are ignored); `COMBAT` itself is never changed. */
export function withCombat(over: CombatOverrides | undefined = undefined): CombatTuning {
  const o = (over && typeof over === 'object' ? over : {}) as CombatOverrides;
  return {
    species: { alien: pick(COMBAT.species.alien, o.species?.alien), zombie: pick(COMBAT.species.zombie, o.species?.zombie) },
    freeForAll: pick(COMBAT.freeForAll, o.freeForAll),
    snowballDamage: finite(o.snowballDamage) ? o.snowballDamage : COMBAT.snowballDamage,
    flameDamage: finite(o.flameDamage) ? o.flameDamage : COMBAT.flameDamage,
    stompDamage: finite(o.stompDamage) ? o.stompDamage : COMBAT.stompDamage,
    survivalKnockback: pick(COMBAT.survivalKnockback, o.survivalKnockback),
    knock: pick(COMBAT.knock, o.knock),
    pickups: pick(COMBAT.pickups, o.pickups),
    bars: pick(COMBAT.bars, o.bars),
  };
}

/** The one-hit tuning: every attack eliminates at once (the game as it was before Phase 3.21.7). Knockback is switched off with it. */
export function oneHitCombat(): CombatOverrides {
  return {
    species: { alien: { primaryDamage: ONE_HIT, knockback: 0 }, zombie: { primaryDamage: ONE_HIT } },
    freeForAll: { primaryDamage: ONE_HIT },
    snowballDamage: ONE_HIT,
    flameDamage: ONE_HIT,
    stompDamage: ONE_HIT,
    pickups: { count: 0 },
  };
}

/** A player's maximum health: the species' own in Aliens vs. Zombies (`teamSpecies`), the same for everybody in Free-for-All (null). */
export function maxHealthFor(t: CombatTuning, teamSpecies: CombatSpecies | null): number {
  return teamSpecies ? t.species[teamSpecies].maxHealth : t.freeForAll.maxHealth;
}

/** What one landed primary attack takes (HP) from a player of `teamSpecies` (null: Free-for-All). */
export function primaryDamageFor(t: CombatTuning, teamSpecies: CombatSpecies | null): number {
  return teamSpecies ? t.species[teamSpecies].primaryDamage : t.freeForAll.primaryDamage;
}

/** How far a landed Energy Pulse pushes a player back in Aliens vs. Zombies (m): the alien's value; no other primary pushes. */
export function playerKnockback(t: CombatTuning, teamSpecies: CombatSpecies | null, primary: string): number {
  return teamSpecies === 'alien' && primary === 'energy-pulse' ? Math.max(0, t.species.alien.knockback) : 0;
}

/** How far a landed Energy Pulse pushes a Survival zombie back (m): by kind; a boss is the King and is immune. */
export function zombieKnockback(t: CombatTuning, kind: number): number {
  const names: readonly KnockbackKind[] = ['normal', 'runner', 'tank'];
  const name: KnockbackKind = kind >= 3 ? 'king' : names[kind] ?? 'normal';
  return Math.max(0, t.survivalKnockback[name]);
}

/**
 * The shove's displacement after `ms` of a `durationMs`-long one, as a fraction of its distance (0 to 1): an ease-out curve (quick
 * start, soft finish), the same on the page that moves a player and on the server that moves a zombie.
 */
export function knockProgress(ms: number, durationMs: number): number {
  if (!(durationMs > 0)) return 1;
  const u = Math.max(0, Math.min(1, ms / durationMs));
  return 1 - (1 - u) * (1 - u) * (1 - u);
}
