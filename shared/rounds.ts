/**
 * Timed rounds (Phase 3.15), shared by the browser (HUD, results) and the server (which decides).
 * Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 * A round lives inside a room's `playing` phase. The server's round controller (server/round.ts)
 * makes every transition; pages only show what it says:
 *
 *   loading    the room's new world exists and every player was put in it; the server waits until
 *              each page reports it is ready (round:loaded), at most ROUND_LOAD_TIMEOUT_MS
 *   countdown  ROUND_COUNTDOWN_MS (3 → 2 → 1 → GO!): everyone frozen at the spawn points, the camera
 *              free; nothing can be scored, collected or thrown
 *   active     the game runs; a timed round ends by itself at `endsAt` (server clock), an unlimited
 *              one when the host ends it
 *   results    final scores frozen (no movement, no scoring); the host picks Play Again (a new round,
 *              same room) or Return to Lobby
 *   returning  a short moment (ROUND_RETURN_MS) before the room goes back to its waiting lobby
 *
 * Times travel as server timestamps (ms since 1970, server clock) together with the server's clock
 * at sending (`serverNow`): a page measures every remaining time from the moment the state arrived,
 * so its own clock never needs to agree with the server's. Only transitions are sent (no ticks).
 */

import type { LookWire } from './cosmetics.ts';
import type { AwardId, PlayerStats } from './awards.ts';
import type { TeamId } from './modes.ts';
import type { SurvivalResult } from './survival.ts';

/** Round lengths the host can choose (s); 0 = unlimited (until the host ends it). */
export const ROUND_DURATIONS = [60, 180, 300, 600, 900, 0] as const;
/**
 * Short lengths (s) accepted only by development and test servers (SOLO_TESTING), so tests and
 * reviews can see a whole round quickly. Never offered by production servers.
 */
export const ROUND_TEST_DURATIONS = [5, 10, 20, 40] as const;
export const UNLIMITED = 0;
/** 3 → 2 → 1 → GO! */
export const ROUND_COUNTDOWN_MS = 3000;
/** Slow pages: the countdown starts anyway after this long (ms); they join as soon as they are ready. */
export const ROUND_LOAD_TIMEOUT_MS = 10_000;
/** Results → the room's lobby (or a cancelled round → the lobby): the moment in between (ms). */
export const ROUND_RETURN_MS = 800;
/** Final-time warnings (seconds left). */
export const ROUND_WARNINGS = [30, 10] as const;

export type RoundState = 'loading' | 'countdown' | 'active' | 'results' | 'returning';
/**
 * How a round ended: its time ran out (`completed`), the host ended it early or ended an unlimited
 * round (`host-ended`; results are shown either way), or it stopped without results (`cancelled`:
 * the host sent everyone back to the lobby, or too few players were left before it began).
 */
export type RoundOutcome = 'completed' | 'host-ended' | 'cancelled';

/** One line of the final leaderboard. */
export interface RoundStanding {
  /** The player's current id (it changes when a page reconnects). */
  id: number;
  name: string;
  look: LookWire;
  /** Knockouts scored: the Free-for-All score. */
  score: number;
  /** Times knocked out (shown, never used to rank). */
  out: number;
  /** 1 = first; equal scores share a place (1, 1, 3, …). */
  rank: number;
  /** Still in the room when the round ended, but disconnected (their reconnect window was running). */
  away: boolean;
  /** Their team (team modes, Phase 3.16); null in Free-for-All. */
  team: TeamId | null;
  /** Phase 3.18: what the server measured this round, and the awards earned (at most three; none unless the round was completed). */
  stats: PlayerStats;
  awards: AwardId[];
}

/**
 * A team round's result (Phase 3.16): each team's knockouts (every knockout a team member scored this
 * round, kept even if that player left) and the winner, or a draw when the totals are equal.
 */
export interface TeamResult {
  scores: Record<TeamId, number>;
  winner: TeamId | 'draw';
}

/** The winner of two team totals (equal totals: a draw). */
export function teamWinner(scores: Record<TeamId, number>): TeamId | 'draw' {
  return scores.aliens > scores.zombies ? 'aliens' : scores.zombies > scores.aliens ? 'zombies' : 'draw';
}

/**
 * One player's Infection round (Phase 3.17): the role they started with and the one they ended with
 * (kept apart: a converted player did not survive as an alien), how long they stayed an alien, and
 * whom they infected.
 */
export interface InfectionPlayer {
  id: number;
  name: string;
  look: LookWire;
  start: TeamId;
  end: TeamId;
  /** Aliens this player converted. */
  conversions: number;
  /** Time as an alien (ms): until converted, or the whole round (zombies who started as zombies: 0). */
  aliveMs: number;
  /** Name of the zombie who converted them (null: not converted). */
  by: string | null;
  away: boolean;
}

/** An Infection round's result: the winners, the first zombie and every player's round. */
export interface InfectionResult {
  winner: 'aliens' | 'zombies';
  /** The starting zombie's name. */
  first: string;
  conversions: number;
  survivors: number;
  infected: number;
  /** Everyone still in the room at the end, best first. */
  players: InfectionPlayer[];
}

/** The side that wins an Infection round: the aliens if anyone is still uninfected, else the zombies. */
export function infectionWinner(survivors: number): 'aliens' | 'zombies' {
  return survivors > 0 ? 'aliens' : 'zombies';
}

/** The room's current round as one player sees it (part of RoomView). */
export interface RoundView {
  /** Round number in this room: 1 for the first, a new one for every rematch. */
  id: number;
  state: RoundState;
  /** The chosen length (s); 0 = unlimited. */
  seconds: number;
  /** Server clock when this view was made (ms). */
  serverNow: number;
  /** When the round starts (the countdown's end); 0 while loading. */
  goAt: number;
  /** When a timed round ends; 0 for unlimited rounds and before the countdown. */
  endsAt: number;
  /** When it ended (results, returning); 0 before. */
  endedAt: number;
  outcome: RoundOutcome | null;
  /** Final leaderboard, best first (results and returning only). */
  standings: RoundStanding[] | null;
  /** Team modes (Phase 3.16): final team totals and the winner (results and returning only); null otherwise. */
  teams: TeamResult | null;
  /** Infection (Phase 3.17): the round's result (results and returning only); null otherwise. */
  infection: InfectionResult | null;
  /** Survival: how the match ended (results and returning only); null otherwise. */
  survival: SurvivalResult | null;
  /** Players the server is still waiting for (loading only). */
  waitingFor: number;
}

export function isRoundDuration(seconds: unknown, allowTest: boolean): seconds is number {
  return typeof seconds === 'number' && ((ROUND_DURATIONS as readonly number[]).includes(seconds) || (allowTest && (ROUND_TEST_DURATIONS as readonly number[]).includes(seconds)));
}

/** "5 min", "1 min", "40 s", "Unlimited". */
export function roundLabel(seconds: number): string {
  if (seconds === UNLIMITED) return 'Unlimited';
  return seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}

/** m:ss for a time left or played (ms, rounded up to whole seconds: 0:01 until it really is over). */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Ranks by score, highest first. Equal scores share a place and the next place is skipped
 * (competition ranking: 1, 1, 3). No tie-breaker: within a place the order is only for display
 * (by name).
 */
export function rankByScore<T extends { score: number; name: string }>(list: readonly T[]): (T & { rank: number })[] {
  const sorted = [...list].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, undefined, { numeric: true }));
  let rank = 0;
  return sorted.map((x, i) => {
    if (i === 0 || x.score !== sorted[i - 1].score) rank = i + 1;
    return { ...x, rank };
  });
}

/** A player's place among `scores` (1 + everyone with more), for the live ranking. */
export function placeOf(score: number, scores: Iterable<number>): number {
  let place = 1;
  for (const s of scores) if (s > score) place++;
  return place;
}

/** "1st", "2nd", "3rd", "4th", "11th", "22nd". */
export function ordinal(n: number): string {
  const t = n % 100;
  const s = t >= 11 && t <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${s}`;
}
