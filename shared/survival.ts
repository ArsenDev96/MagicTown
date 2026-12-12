/**
 * Survival (Phase 3.19.1, reworked in Phase 3.19.3): cooperative zombie combat. Every human is an alien; every zombie is a
 * server-controlled bot (server/bots.ts). The players defeat each wave's zombies with their attacks while the zombies wear
 * their health down. Shared by the server (which decides everything: server/survival.ts, server/world.ts) and the browser
 * (HUD, effects). Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 *   countdown → wave 1 → (every zombie of the wave defeated) → intermission → wave 2 → … → wave 5 → victory
 *   every player eliminated (health 0) → defeat.  An eliminated player is out until the next intermission, if a mate survives.
 */

/** Balancing: every number a playtest might want to change is here (health in points, distances in metres, times in ms). */
export const SURVIVAL = {
  /** Waves in a match. */
  waves: 5,
  /** Zombies to defeat in each wave when playing alone (wave 1 first). */
  soloZombies: [6, 9, 12, 15, 18],
  /** Each player beyond the first adds this share of the solo count (0.5: two players face 1.5×, four players 2.5×)... */
  zombiesPerExtraPlayer: 0.5,
  /** ...and this share of a zombie's health (0.1: four players' zombies have 1.3× the health). */
  healthPerExtraPlayer: 0.1,
  /** A wave never asks for more zombies than this, however many players there are. */
  maxWaveZombies: 80,
  /** The most zombies in play at once (a bigger wave sends replacements as zombies fall), and how many a page draws at once. */
  maxActive: 24,
  targetVisible: 16,
  /** Pause between waves (survivors recover some health, the eliminated return at its start). */
  intermissionMs: 10_000,
  /** Zombies appear at least this far from every player in play. */
  zombieClearOfPlayers: 24,

  /** Players' health, and what a zombie's swipe takes (at most one landed swipe per zombie every `zombieAttackCooldownMs`). */
  playerHealth: 100,
  zombieDamage: 15,
  zombieAttackCooldownMs: 1500,
  /** After a hit, a player takes no damage for this long. */
  hurtImmunityMs: 800,
  /** A zombie's health (before the multiplayer scaling) and what the players' attacks take from it. */
  zombieHealth: 60,
  primaryDamage: 25,
  snowballDamage: 25,
  /** At each intermission: survivors recover this much (never above the maximum); the eliminated return with `reviveHealth`. */
  intermissionHeal: 30,
  reviveHealth: 50,

  /** Full Health pickups (Survival only): at most this many lie in the town, and a collected one returns after 25–40 s. */
  healthPickups: 2,
  healthRespawnMinMs: 25_000,
  healthRespawnMaxMs: 40_000,

  /** The director's step (replacements, deaths are checked this often). */
  tickMs: 250,
  /** A page that lost the thread (reconnect) is sent the full state at least this often. */
  refreshMs: 5000,
  /** An eliminated player's own respawn timer is parked this long (the director brings them back at the intermission). */
  eliminatedHoldMs: 6 * 3600_000,
};

export type SurvivalTuning = typeof SURVIVAL;

export type SurvivalPhase = 'wave' | 'intermission' | 'victory' | 'defeat';

/**
 * The whole authoritative state of the match, sent when it changes (a wave begins, a zombie is defeated, a player is eliminated
 * or returns) and in world:init. `n` counts up; pages ignore an older one. `leftMs` is the intermission's remaining time when the
 * message was sent (a page counts down from its arrival, so clocks never need to agree).
 */
export interface SurvivalState {
  n: number;
  phase: SurvivalPhase;
  wave: number;
  waves: number;
  /** Zombies to defeat in this wave, and how many are defeated so far (remaining = goal - defeated). */
  goal: number;
  defeated: number;
  /** Zombies in play now. */
  zombies: number;
  /** Players in play / players in the match. */
  alive: number;
  total: number;
  leftMs: number;
  /** Solo pause (Phase 3.20.1): the match is paused; `leftMs` is frozen (a page shows it without counting down). */
  paused?: boolean;
}

/**
 * Solo pause (Phase 3.20.1). A lone Survival player's pause menu pauses the whole match on the server: zombies, their attacks,
 * the wave and intermission timers, pickup respawns and ability timers all stop, and continue from the same state on resume.
 * In every other case (more than one member in the room, another mode, outside active play, the match over) the request is
 * refused and nothing changes: Escape only opens the local menu.
 *
 * `game:pause` (page → server): true to pause, false to resume; answered with a PauseReply. Repeats are harmless.
 */
export type PauseReply = { ok: true; paused: boolean } | { ok: false; code: PauseRefusal };
export type PauseRefusal = 'not-in-game' | 'not-survival' | 'not-solo' | 'not-playing' | 'over' | 'bad-request';

/**
 * `world:paused` (server → the paused player's page): [1 paused / 0 resumed, our power-ups' ms left (speed, jump, shield,
 * flame), our special's cooldown ms left, our spawn protection ms left]: the page sets its own timers from these.
 */
export type PausedMessage = [paused: 0 | 1, abilities: number[], special: number, protect: number];

/** How a Survival match ended (`ended`: the host stopped it). Part of the round's results. */
export interface SurvivalResult {
  result: 'victory' | 'defeat' | 'ended';
  wave: number;
  waves: number;
  /** Zombies defeated over the whole match. */
  defeated: number;
}

/**
 * Why a player's health changed: a zombie's hit, the intermission's recovery, a Full Health pickup, returning to play, or (Phase
 * 3.19.6 upgrades) a quiet top-up from Regeneration or Recovery (`regen`) or a Vitality pick raising the maximum (`upgrade`).
 */
export type HealthCause = 'hit' | 'heal' | 'pickup' | 'revive' | 'regen' | 'upgrade';

/** `player:health` (Survival): [player id, health, maximum, cause, by (the zombie's id for a hit, else 0)]. */
export type HealthMessage = [id: number, hp: number, max: number, cause: HealthCause, by: number];

/**
 * `zombie:hit` (Survival): [zombie id, its health left, its maximum, the player who hit it, their defeats so far, 1 if defeated,
 * 1 if the hit froze it (Frost Touch, Phase 3.19.6; missing from older servers)].
 */
export type ZombieHitMessage = [id: number, hp: number, max: number, by: number, byDefeats: number, defeated: 0 | 1, frost?: 0 | 1];

/** The part of the tuning the population rules read. */
type PopulationTuning = { soloZombies: readonly number[]; zombiesPerExtraPlayer: number; maxWaveZombies: number };

/** Zombies to defeat in a wave for `players` players (at least 1). */
export function zombiesForWave(wave: number, players = 1, t: PopulationTuning = SURVIVAL): number {
  const list = t.soloZombies;
  const base = list[Math.min(list.length, Math.max(1, Math.floor(wave))) - 1] ?? 1;
  const n = Math.round(base * (1 + t.zombiesPerExtraPlayer * Math.max(0, players - 1)));
  return Math.max(1, Math.min(t.maxWaveZombies, n));
}

/** A zombie's health for `players` players. */
export function zombieHealthFor(players = 1, t: { zombieHealth: number; healthPerExtraPlayer: number } = SURVIVAL): number {
  return Math.max(1, Math.round(t.zombieHealth * (1 + t.healthPerExtraPlayer * Math.max(0, players - 1))));
}
