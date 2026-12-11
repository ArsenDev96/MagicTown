/**
 * Round statistics and awards (Phase 3.18), shared by the server (which measures and decides) and the
 * browser (which only shows). Keep this file free of runtime imports and non-erasable TypeScript
 * syntax (Node type stripping).
 *
 * Statistics are measured by the server from events it already validates (accepted tags, power-up
 * pickups, accepted teleports, attacks stopped by a Protection Shield, accepted movement messages);
 * a page never submits a total. Awards are temporary recognition for one round: nothing is stored.
 *
 * Rules (also in the README):
 *  - Only a round that ran its course (`completed`) gets awards; a host-ended round shows its
 *    numbers but never a winner's trophy.
 *  - An award needs a minimum (below): nobody gets one for a zero or trivial value.
 *  - Every award but the Free-for-All MVP has exactly one holder. Ties break the same way for all:
 *    the larger value, then the higher score, then fewer times knocked out, then the nickname (natural
 *    order), then the id.
 *  - A player shows at most MAX_AWARDS_PER_PLAYER, chosen in AWARD_ORDER.
 */

import type { TeamId } from './modes.ts';

export type AwardId = 'mvp' | 'last-survivor' | 'infection-master' | 'shield-master' | 'teleport-master' | 'collector' | 'speedster' | 'explorer';

/** Priority when a player earned more than MAX_AWARDS_PER_PLAYER: the first ones are kept. */
export const AWARD_ORDER: readonly AwardId[] = ['mvp', 'last-survivor', 'infection-master', 'shield-master', 'teleport-master', 'collector', 'speedster', 'explorer'];
export const MAX_AWARDS_PER_PLAYER = 3;

export interface AwardDefinition {
  id: AwardId;
  name: string;
  icon: string;
  /** What it is for, in one line (shown under the award). */
  text: string;
}

export const AWARDS: Record<AwardId, AwardDefinition> = {
  mvp: { id: 'mvp', name: 'MVP', icon: '🏆', text: 'Most knockouts on the winning side' },
  'last-survivor': { id: 'last-survivor', name: 'Last Survivor', icon: '🛡️', text: 'The only alien never infected' },
  'infection-master': { id: 'infection-master', name: 'Infection Master', icon: '🧟', text: 'Infected the most players' },
  'shield-master': { id: 'shield-master', name: 'Shield Master', icon: '🔰', text: 'Stopped the most attacks with a shield' },
  'teleport-master': { id: 'teleport-master', name: 'Teleport Master', icon: '🌀', text: 'Teleported the most' },
  collector: { id: 'collector', name: 'Collector', icon: '⭐', text: 'Collected the most power-ups' },
  speedster: { id: 'speedster', name: 'Speedster', icon: '⚡', text: 'Ran the farthest' },
  explorer: { id: 'explorer', name: 'Explorer', icon: '🧭', text: 'Visited the most parts of the town' },
};

/** Minimum values (the smallest value that can earn the award). */
export const AWARD_MIN = {
  speedster: 100, // metres of accepted movement
  explorer: 8, // distinct map cells
  collector: 1,
  'shield-master': 1,
  'teleport-master': 3,
  'infection-master': 1,
} as const;

/** Side of a map cell (m) for the Explorer's "areas visited". */
export const AREA_CELL = 24;
/**
 * Validated movement: distance is credited from a budget that refills at MOVE_SPEED_CAP m/s (a bit above the
 * fastest legitimate speed, a sprint with a speed boost) up to DISTANCE_BURST m, so no stream of messages can add more
 * than that; a step bigger than MOVE_JUMP plus the time's worth is a jump (a teleport, a respawn, a lag spike) and adds nothing.
 */
export const MOVE_SPEED_CAP = 11;
export const DISTANCE_BURST = 3;
export const MOVE_JUMP = 4;

/** What the server measured for one player over one round (all small integers; sent once, at the end). */
export interface PlayerStats {
  /** Power-ups collected. */
  powerups: number;
  /** Teleports accepted. */
  teleports: number;
  /** Attacks that reached this player but were stopped by their Protection Shield. */
  blocked: number;
  /** Accepted movement, metres (rounded down). */
  distance: number;
  /** Distinct map cells visited. */
  areas: number;
}

export const EMPTY_STATS: Readonly<PlayerStats> = { powerups: 0, teleports: 0, blocked: 0, distance: 0, areas: 0 };

/** One player as the award rules see them. */
export interface AwardCandidate {
  id: number;
  name: string;
  /** Knockouts (Free-for-All, Aliens vs. Zombies) or conversions' knockouts counted by the world. */
  score: number;
  out: number;
  /** Free-for-All rank (1 = first); ignored in team modes. */
  rank: number;
  /** The team at the end (team modes); Infection: the final role. */
  team: TeamId | null;
  /** Infection: the role the player started with, and aliens they infected. */
  start: TeamId | null;
  conversions: number;
  stats: PlayerStats;
}

export interface AwardInput {
  mode: 'free-for-all' | 'aliens-vs-zombies' | 'infection' | 'survival';
  /** Only 'completed' rounds are awarded. */
  outcome: 'completed' | 'host-ended' | 'cancelled';
  /** Team modes: the winning team or a draw; Infection: the winning side. */
  winner: TeamId | 'draw' | null;
  players: readonly AwardCandidate[];
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Single holder of a "most X" award: the larger value, then the standard tie-breakers. */
function holder(players: readonly AwardCandidate[], value: (p: AwardCandidate) => number, min: number): AwardCandidate | null {
  let best: AwardCandidate | null = null;
  for (const p of players) {
    if (value(p) < min) continue;
    if (!best) best = p;
    else {
      const d = value(p) - value(best) || p.score - best.score || best.out - p.out || byName(best.name, p.name) || best.id - p.id;
      if (d > 0) best = p;
    }
  }
  return best;
}

/**
 * The awards of a finished round: player id → awards (in AWARD_ORDER, at most MAX_AWARDS_PER_PLAYER).
 * Pure and deterministic: the same input always gives the same awards.
 */
export function computeAwards(input: AwardInput): Map<number, AwardId[]> {
  const out = new Map<number, AwardId[]>();
  if (input.outcome !== 'completed') return out;
  const earned = new Map<number, Set<AwardId>>();
  const give = (p: AwardCandidate | null, id: AwardId) => {
    if (!p) return;
    if (!earned.has(p.id)) earned.set(p.id, new Set());
    earned.get(p.id)!.add(id);
  };
  const all = input.players;

  // MVP: Free-for-All: the winner(s) by the existing ranking (shared first place shares it);
  // Aliens vs. Zombies: the best scorer of the winning team (no MVP in a draw). Infection has none.
  if (input.mode === 'free-for-all') {
    for (const p of all) if (p.rank === 1 && p.score > 0) give(p, 'mvp');
  } else if (input.mode === 'aliens-vs-zombies' && input.winner && input.winner !== 'draw') {
    give(holder(all.filter((p) => p.team === input.winner), (p) => p.score, 1), 'mvp');
  }

  if (input.mode === 'infection') {
    give(holder(all, (p) => p.conversions, AWARD_MIN['infection-master']), 'infection-master');
    // Last Survivor: the aliens won and exactly one player was never infected.
    if (input.winner === 'aliens') {
      const alive = all.filter((p) => p.team === 'aliens' && p.start === 'aliens');
      if (alive.length === 1) give(alive[0], 'last-survivor');
    }
  }
  give(holder(all, (p) => p.stats.blocked, AWARD_MIN['shield-master']), 'shield-master');
  give(holder(all, (p) => p.stats.teleports, AWARD_MIN['teleport-master']), 'teleport-master');
  give(holder(all, (p) => p.stats.powerups, AWARD_MIN.collector), 'collector');
  give(holder(all, (p) => p.stats.distance, AWARD_MIN.speedster), 'speedster');
  give(holder(all, (p) => p.stats.areas, AWARD_MIN.explorer), 'explorer');

  for (const [id, set] of earned) {
    const list = AWARD_ORDER.filter((a) => set.has(a)).slice(0, MAX_AWARDS_PER_PLAYER);
    if (list.length) out.set(id, list);
  }
  return out;
}
