/**
 * Survival (Phase 3.19.1): cooperative mode. Every human is an alien; every zombie is a server-controlled bot
 * (server/bots.ts). The players collect energy cells scattered on the ground to finish each wave while the zombies hunt them.
 * Shared by the server (which decides everything: server/survival.ts) and the browser (HUD, markers).
 * Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 *   countdown → wave 1 → (cells collected) → intermission → wave 2 → … → wave 5 → victory
 *   every player tagged (eliminated) → defeat.  A tagged player is out until the next intermission, if a mate is alive.
 */

/** Balancing: every number a playtest might want to change is here (distances in metres, times in milliseconds). */
export const SURVIVAL = {
  /** Waves in a match. */
  waves: 5,
  /** Zombies in wave 1, and how many more each later wave adds (never more than `maxActive`). */
  startingZombies: 6,
  zombiesPerWave: 3,
  /** The most zombies alive at once (server limit, pressure included) and how many are drawn at once by a page. */
  maxActive: 24,
  targetVisible: 16,
  /** Pause between waves (the eliminated return at its start). */
  intermissionMs: 10_000,
  /** Energy cells needed in wave 1, and how many more each later wave needs. */
  startingCells: 3,
  cellsPerWave: 1,
  /** A player picks a cell up within this horizontal distance, and at most this high above it. */
  pickupRadius: 1.7,
  pickupHeight: 2.6,
  /** Cells are placed on reachable ground, at least this far from each other and from where the players stand. */
  cellSpacing: 28,
  cellClearOfPlayers: 18,
  /** Zombies appear at least this far from every player in play. */
  zombieClearOfPlayers: 24,
  /** Pressure: with no cell collected for `stallMs`, one more zombie joins every `pressureEveryMs` (until `maxActive`). */
  stallMs: 25_000,
  pressureEveryMs: 12_000,
  /** The director's step (cells, pressure, deaths are checked this often). */
  tickMs: 250,
  /** A page that lost the thread (reconnect) is sent the full state at least this often. */
  refreshMs: 5000,
  /** An eliminated player's own respawn timer is parked this long (the director brings them back at the intermission). */
  eliminatedHoldMs: 6 * 3600_000,
  /** A player is above the zombies' reach beyond this height over the ground (the town's ground is near 0). Chasing continues beneath. */
  chaseHeight: 2.0,
} as const;

export type SurvivalPhase = 'wave' | 'intermission' | 'victory' | 'defeat';

/** A cell on the wire: [id, x, z]. */
export type CellWire = [id: number, x: number, z: number];

/**
 * The whole authoritative state of the match, sent when it changes (a wave begins, a cell is taken, a player is eliminated or
 * returns, the zombie count changes) and in world:init. `n` counts up; pages ignore an older one. `leftMs` is the intermission's
 * remaining time when the message was sent (a page counts down from its arrival, so clocks never need to agree).
 */
export interface SurvivalState {
  n: number;
  phase: SurvivalPhase;
  wave: number;
  waves: number;
  need: number;
  got: number;
  /** Cells still to be taken (the current wave's). */
  cells: CellWire[];
  /** Zombies alive. */
  zombies: number;
  /** Players in play / players in the match. */
  alive: number;
  total: number;
  leftMs: number;
  /** Extra zombies added by pressure in this wave. */
  pressure: number;
  /** The pickup this message announces: [cell id, player id]. */
  took?: [number, number];
}

/** How a Survival match ended (`ended`: the host stopped it). Part of the round's results. */
export interface SurvivalResult {
  result: 'victory' | 'defeat' | 'ended';
  wave: number;
  waves: number;
  cells: number;
}

/** Zombies in a wave before pressure. */
export function zombiesForWave(wave: number): number {
  return Math.min(SURVIVAL.maxActive, SURVIVAL.startingZombies + SURVIVAL.zombiesPerWave * (wave - 1));
}

/** Cells needed to finish a wave. */
export function cellsForWave(wave: number): number {
  return SURVIVAL.startingCells + SURVIVAL.cellsPerWave * (wave - 1);
}
