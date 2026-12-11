/**
 * Game modes (Phase 3.13), shared by the browser (mode cards, room settings) and the server
 * (room validation, the per-room world). Keep this file free of runtime imports and
 * non-erasable TypeScript syntax (Node type stripping).
 *
 * A mode is configuration, not code: every room runs the same game engine (server/world.ts) and
 * the mode only says how it is set up. Three modes, all playable: Free-for-All (Phase 3.13),
 * Aliens vs. Zombies (Phase 3.16) and Infection (Phase 3.17). A mode with `available: false` would
 * stay out of rooms (the server refuses to create or start one) and show as Coming Soon.
 *
 * What the engine reads: player limits, `roundSeconds`, `powerups`, `rules.joinInProgress`,
 * `rules.teams` (two teams: team selection, team species and abilities, shared/abilities.ts; infection: the same two teams, assigned by the server and changing during the round),
 * `rules.friendlyTagging`, `rules.scoring` / `victory` / `results` through the round controller,
 * and `teams`. `rules.spawns` and `startingZombies` describe Infection's planned rules.
 */

import type { SpeciesId } from './cosmetics.ts';
import type { CollectibleKind } from './powerups.ts';
import { SURVIVAL } from './survival.ts';

export const MODE_IDS = ['free-for-all', 'aliens-vs-zombies', 'infection', 'survival'] as const;
export type ModeId = (typeof MODE_IDS)[number];
export type TeamId = 'aliens' | 'zombies';

export interface ModeRules {
  /** How players are grouped: not at all, by team (alien / zombie), or infection (one zombie to start, tagged aliens convert). */
  teams: 'none' | 'two-teams' | 'infection' | 'survival';
  /** Who decides each player's species: the player (either is allowed), or the team they are on. */
  species: 'player' | 'team';
  /** Whether team mates can tag each other (meaningless without teams). */
  friendlyTagging: boolean;
  /** What is scored: knockouts per player; team totals plus individual knockouts; survival. */
  scoring: 'individual' | 'team-and-individual' | 'survival' | 'cells';
  /** Where players (re)appear: the shared spawn points, each team on its own side, or the first zombie away from the aliens. */
  spawns: 'shared' | 'team-sides' | 'zombie-apart';
  /** How a round is won: `most-knockouts` (Phase 3.15: the highest score wins, ties share first place), `team-knockouts` (Phase 3.16: the higher team total wins, equal totals are a draw). */
  victory: 'most-knockouts' | 'team-knockouts' | 'all-converted-or-time' | 'waves';
  /** What a round's results would show. */
  results: 'individual' | 'team' | 'survivors' | 'waves';
  /** Can players join a room while its game is running (drop-in)? */
  joinInProgress: boolean;
  /** Players who start the round as zombies, picked at random (Infection: one; 0 = none). */
  startingZombies: number;
}

export interface ModeDefinition {
  id: ModeId;
  name: string;
  /** Card subtitle. */
  tagline: string;
  /** One or two sentences for the card and the room settings. */
  description: string;
  /** Playable now. Unavailable modes are shown as Coming Soon and refused by the server. */
  available: boolean;
  /** Players in a room: the fewest to start, the most allowed, and the default capacity. */
  players: { min: number; max: number; default: number };
  /** Default round length (s; one of ROUND_DURATIONS in shared/rounds.ts). */
  roundSeconds: number;
  /** Can the host choose an unlimited round? Infection can't (Phase 3.17): the survivors need a deadline to win. */
  unlimitedRounds: boolean;
  /** Power-ups in this mode: on or off, and which collectible kinds appear ('all' = the server's choice). */
  powerups: { enabled: boolean; kinds: 'all' | readonly CollectibleKind[] };
  rules: ModeRules;
  /** Teams in this mode (empty = everyone for themselves) and the species each team plays. */
  teams: readonly { id: TeamId; name: string; species: SpeciesId }[];
}

const SPECIES_TEAMS = [
  { id: 'aliens', name: 'Aliens', species: 'alien' },
  { id: 'zombies', name: 'Zombies', species: 'zombie' },
] as const;

export const MODES: Readonly<Record<ModeId, ModeDefinition>> = {
  'free-for-all': {
    id: 'free-for-all',
    name: 'Free-for-All',
    tagline: 'Everyone competes against everyone.',
    description: 'Tag anyone you can catch. Play either species, grab power-ups and snowballs, and top the scoreboard.',
    available: true,
    players: { min: 2, max: 16, default: 8 },
    roundSeconds: 300,
    unlimitedRounds: true,
    powerups: { enabled: true, kinds: 'all' },
    rules: {
      teams: 'none',
      species: 'player',
      friendlyTagging: true,
      scoring: 'individual',
      spawns: 'shared',
      victory: 'most-knockouts',
      results: 'individual',
      joinInProgress: true,
      startingZombies: 0,
    },
    teams: [],
  },
  'aliens-vs-zombies': {
    id: 'aliens-vs-zombies',
    name: 'Aliens vs. Zombies',
    tagline: 'Two teams compete for victory.',
    description: 'Aliens on one side, zombies on the other, each with their own powers. Team mates can’t tag each other; every knockout counts for your team.',
    available: true,
    players: { min: 2, max: 16, default: 8 },
    roundSeconds: 300,
    unlimitedRounds: true,
    powerups: { enabled: true, kinds: 'all' },
    rules: {
      teams: 'two-teams',
      species: 'team',
      friendlyTagging: false,
      scoring: 'team-and-individual',
      spawns: 'team-sides',
      victory: 'team-knockouts',
      results: 'team',
      joinInProgress: false,
      startingZombies: 0,
    },
    teams: SPECIES_TEAMS,
  },
  infection: {
    id: 'infection',
    name: 'Infection',
    tagline: 'Survive or join the zombies.',
    description: 'One zombie. Everyone else must survive. Get tagged and join the infected.',
    available: true,
    players: { min: 3, max: 16, default: 8 },
    roundSeconds: 180,
    unlimitedRounds: false,
    powerups: { enabled: true, kinds: 'all' },
    rules: {
      teams: 'infection',
      species: 'team',
      friendlyTagging: false,
      scoring: 'survival',
      spawns: 'zombie-apart',
      victory: 'all-converted-or-time',
      results: 'survivors',
      joinInProgress: false,
      startingZombies: 1,
    },
    teams: SPECIES_TEAMS,
  },
  survival: {
    id: 'survival',
    name: 'Survival',
    tagline: 'Team up against the horde.',
    description: `Everyone is an alien; the zombies are computer-controlled. Collect the energy cells in each of ${SURVIVAL.waves} waves without being tagged. Play alone or with friends.`,
    available: true,
    players: { min: 1, max: 16, default: 4 },
    roundSeconds: 0,
    unlimitedRounds: true,
    powerups: { enabled: true, kinds: ['speed', 'jump', 'shield'] },
    rules: {
      teams: 'survival',
      species: 'team',
      friendlyTagging: false,
      scoring: 'cells',
      spawns: 'shared',
      victory: 'waves',
      results: 'waves',
      joinInProgress: false,
      startingZombies: 0,
    },
    teams: [],
  },
};

/** The modes in display order. */
export const MODE_LIST: readonly ModeDefinition[] = MODE_IDS.map((id) => MODES[id]);

export const DEFAULT_MODE: ModeId = 'free-for-all';

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && (MODE_IDS as readonly string[]).includes(value);
}
