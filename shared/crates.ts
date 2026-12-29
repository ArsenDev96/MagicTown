/**
 * Survival's mystery crates (Phase 3.21.11): now and then a crate appears somewhere in the town; whoever walks up to it and holds still by it
 * for a moment gets a random reward. The one place where the crates are defined: when and where they come, how they are opened, what is in
 * them and how likely it is. The server decides everything (server/world.ts); pages show it and ask to open. Keep this file free of
 * non-erasable TypeScript syntax (Node type stripping).
 *
 *   Full Health     back to the player's own maximum, at once
 *   Shield          the Protection Shield power-up (shared/powerups.ts), with its own duration
 *   Double Damage   every hit twice as strong for a while; UPGRADES.limits.maxHitFactor still holds
 *   Speed Boost     faster for a while; never on top of the Speed power-up (the faster of the two counts)
 *   Rapid Fire      shorter weapon cooldown for a while; UPGRADES.limits still holds with Quick Pulse and Supercharged
 *   Bonus Upgrade   one level of a random upgrade the player can still take, their weapon's own included
 */

export type CrateRewardId = 'health' | 'shield' | 'damage' | 'speed' | 'rapid' | 'upgrade';

export const CRATE_REWARD_IDS: readonly CrateRewardId[] = ['health', 'shield', 'damage', 'speed', 'rapid', 'upgrade'];

/** The rewards with a timer of their own (the Shield runs on the power-up's). The order is the wire order of `BoostTimes`. */
export type BoostId = 'damage' | 'speed' | 'rapid';
export const BOOST_IDS: readonly BoostId[] = ['damage', 'speed', 'rapid'];
export const BOOST_INDEX: Readonly<Record<BoostId, number>> = { damage: 0, speed: 1, rapid: 2 };

/** Milliseconds left of each boost, in BOOST_IDS order (0: not active). */
export type BoostTimes = [damage: number, speed: number, rapid: number];

/** Balancing: every number a playtest might want to change. */
export const CRATES = {
  /** Crates come from this wave on, boss waves included. */
  firstWave: 2,
  /** The first crate of a wave appears this long after the wave begins (random between the two). */
  firstMinMs: 15_000,
  firstMaxMs: 25_000,
  /** And the next ones this long after the last one appeared or, when there was no room for more, was opened. */
  respawnMinMs: 35_000,
  respawnMaxMs: 50_000,
  /** At most this many waiting in one room at a time (0: none at all). */
  max: 2,
  /** No good spot free: another look this much later. */
  retryMs: 2_000,
  /** Where: on open ground at least `playerClearance` m from every player in play, `zombieClearance` from every zombie and `spacing` from every pickup and other crate … */
  playerClearance: 6,
  zombieClearance: 3,
  spacing: 6,
  /** … and, when there is such a spot, between these distances of the nearest player: worth a detour, not a journey. */
  idealMin: 14,
  idealMax: 50,
  /** How near a player must be (m, on the ground; m up or down) to see the prompt, and what the server accepts and keeps accepting while it opens. */
  reach: 1.9,
  serverReach: 2.6,
  rise: 1.2,
  serverRise: 2.4,
  openMs: 800,
  /** Chance of each reward (they add up to 100). One that would be no use to the player is replaced by another, by the same weights. */
  weights: { health: 25, shield: 25, damage: 15, speed: 15, rapid: 15, upgrade: 5 } as Readonly<Record<CrateRewardId, number>>,
  damage: { factor: 2, durationMs: 12_000 },
  speed: { factor: 1.25, durationMs: 15_000 },
  /** This much off the weapon's cooldown. */
  rapid: { cooldownCut: 0.3, durationMs: 12_000 },
};

/** What a server under test may change (SURVIVAL_TUNING `crates`, never in production). */
export interface CrateTuning {
  firstWave: number;
  firstMinMs: number;
  firstMaxMs: number;
  respawnMinMs: number;
  respawnMaxMs: number;
  max: number;
  /** Tests: these rewards one after the other instead of the dice (one the player has no use for is still replaced). */
  plan?: readonly CrateRewardId[];
}

export const CRATE_TUNING_FIELDS: readonly Exclude<keyof CrateTuning, 'plan'>[] = ['firstWave', 'firstMinMs', 'firstMaxMs', 'respawnMinMs', 'respawnMaxMs', 'max'];

export interface CrateRewardDef {
  id: CrateRewardId;
  name: string;
  /** The power-ups' own colours (src/fx/powerupArt.ts) for the rewards that are power-ups. */
  color: number;
}

export const CRATE_REWARD_DEFS: Readonly<Record<CrateRewardId, CrateRewardDef>> = {
  health: { id: 'health', name: 'Full Health', color: 0x2fe36b },
  shield: { id: 'shield', name: 'Shield', color: 0x3d9bff },
  damage: { id: 'damage', name: 'Double Damage', color: 0xff5a3c },
  speed: { id: 'speed', name: 'Speed Boost', color: 0xffc21a },
  rapid: { id: 'rapid', name: 'Rapid Fire', color: 0x19c3e6 },
  upgrade: { id: 'upgrade', name: 'Bonus Upgrade', color: 0xb15cf5 },
};

const secs = (ms: number) => `${Math.round(ms / 1000)} s`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** What a reward does, in a few words (`ms`: how long it lasts, 0 for the instant ones). */
export function rewardText(id: CrateRewardId, ms: number): string {
  switch (id) {
    case 'health': return 'health restored';
    case 'shield': return `protected for ${secs(ms)}`;
    case 'damage': return `×${CRATES.damage.factor} damage for ${secs(ms)}`;
    case 'speed': return `+${pct(CRATES.speed.factor - 1)} speed for ${secs(ms)}`;
    case 'rapid': return `${pct(CRATES.rapid.cooldownCut)} shorter cooldown for ${secs(ms)}`;
    case 'upgrade': return 'one level up';
  }
}

export function isCrateReward(v: unknown): v is CrateRewardId {
  return typeof v === 'string' && (CRATE_REWARD_IDS as readonly string[]).includes(v);
}

/** How long a boost lasts (ms). */
export function boostMs(id: BoostId): number {
  return CRATES[id].durationMs;
}

/** What the server knows about the player who opens a crate. */
export interface RewardNeeds {
  /** Below full health. */
  hurt: boolean;
  /** Any protection shield is up. */
  shielded: boolean;
  /** A speed effect (the crate's or the power-up's) is active. */
  fast: boolean;
  /** Double Damage, Rapid Fire are active. */
  damage: boolean;
  rapid: boolean;
  /** Rapid Fire would shorten the cooldown any further (it is not at its limit yet). */
  rapidHelps: boolean;
  /** Upgrades the player can still take. */
  upgrades: number;
}

/** Would this reward be of any use? What is active already is never given again, so nothing stacks and nothing is a duplicate. */
export function rewardUseful(id: CrateRewardId, n: RewardNeeds): boolean {
  switch (id) {
    case 'health': return n.hurt;
    case 'shield': return !n.shielded;
    case 'damage': return !n.damage;
    case 'speed': return !n.fast;
    case 'rapid': return !n.rapid && n.rapidHelps;
    case 'upgrade': return n.upgrades > 0;
  }
}

/** A draw by weight among `ids` (null: nothing to draw from). `rng` like Math.random. */
export function drawReward(ids: readonly CrateRewardId[], rng: () => number, weights: Readonly<Record<CrateRewardId, number>> = CRATES.weights): CrateRewardId | null {
  let total = 0;
  for (const id of ids) total += Math.max(0, weights[id]);
  if (!(total > 0)) return ids[0] ?? null;
  let r = rng() * total;
  for (const id of ids) {
    r -= Math.max(0, weights[id]);
    if (r < 0) return id;
  }
  return ids[ids.length - 1];
}

/**
 * The reward of a crate: `wanted` (a test's plan) or a draw among all of them; one that is of no use to the player is replaced by a draw
 * among those that are. Null when none is (everything is active and maxed): the server then restarts the boost that ends first.
 */
export function rollReward(n: RewardNeeds, rng: () => number, wanted?: CrateRewardId): CrateRewardId | null {
  const first = wanted ?? drawReward(CRATE_REWARD_IDS, rng);
  if (first && rewardUseful(first, n)) return first;
  return drawReward(CRATE_REWARD_IDS.filter((id) => rewardUseful(id, n)), rng);
}

/** The speed multiplier of the two speed effects together: the faster one, never both. */
export function speedFactor(powerup: number, crate: boolean): number {
  return Math.max(powerup, crate ? CRATES.speed.factor : 1);
}

/** The factor on the weapon's cooldown while Rapid Fire is active. */
export const rapidFactor = (active: boolean): number => (active ? 1 - CRATES.rapid.cooldownCut : 1);

/** Near enough to `at` to open a crate there? The server allows a little more than the page (it knows where the player was a moment ago, and a hop is not leaving). */
export function nearCrate(p: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }, server: boolean): boolean {
  return Math.hypot(p.x - at.x, p.z - at.z) <= (server ? CRATES.serverReach : CRATES.reach) && Math.abs(p.y - at.y) <= (server ? CRATES.serverRise : CRATES.rise);
}

// --- Messages -------------------------------------------------------------------------------------

/** `crate:spawned`, and in world:init: [id, x, y, z, the player opening it (0: nobody), for how long already (ms)]. */
export type CrateMessage = [id: number, x: number, y: number, z: number, opener: number, elapsedMs: number];
/** `crate:opening`: a player started to open it; player 0: they stopped, it is closed again. */
export type CrateOpeningMessage = [id: number, player: number];
/** `crate:opened`: [id, by, reward, how long it lasts (ms; 0: at once), the upgrade and its new level (Bonus Upgrade)]. */
export type CrateOpenedMessage = [id: number, by: number, reward: CrateRewardId, ms: number, upgrade?: string, level?: number];

/** The answer to `crate:open`. */
export type CrateReply =
  | { ok: true }
  | { ok: false; code: 'not-in-game' | 'not-survival' | 'paused' | 'down' | 'gone' | 'too-far' | 'busy' | 'bad-request' };

/** `crate:open` (page → server): the crate's id, or null if malformed. */
export function parseCrateOpen(payload: unknown): number | null {
  return typeof payload === 'number' && Number.isSafeInteger(payload) && payload > 0 ? payload : null;
}
