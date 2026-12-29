/**
 * Multiplayer rooms (Phase 3.14), shared by the browser (lobby) and the server (which decides).
 * Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 * A room is an isolated game: its own code, host, mode, players, ready states and, once started,
 * its own world (positions, scores, power-ups, snowmen, snowballs). Players in different rooms
 * never see or reach each other. Everything is in memory on the one server process.
 *
 * Lifecycle
 *   waiting   the lobby: players join, get ready; the host changes settings and starts
 *   starting  the host pressed Start: a short moment (ROOM_STARTING_MS) before the world opens
 *   playing   a round is on (Phase 3.15, shared/rounds.ts): loading → countdown → active →
 *             results → returning, with Play Again starting a new round in the same room. Players
 *             can join if the mode allows it; the host can send everyone back to `waiting`
 *   closed    the room is gone (empty for the cleanup period); its code no longer works
 */

import type { LookWire } from './cosmetics.ts';
import { DEFAULT_MODE, isModeId, MODES, type ModeDefinition, type ModeId, type TeamId } from './modes.ts';
import { isRoundDuration, ROUND_DURATIONS, roundLabel, type RoundView } from './rounds.ts';
import type { WeaponId } from './weapons.ts';

// --- Room codes ---------------------------------------------------------------------------

/** Upper-case letters and digits without the ambiguous ones (I, L, O, 0, 1). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

/**
 * A typed room code as the server knows it, or null: case and spaces or dashes don't matter
 * ("abc-de" = "ABCDE"); a character outside the alphabet makes it invalid.
 */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 20) return null;
  const code = raw.replace(/[\s-]+/g, '').toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH) return null;
  for (const ch of code) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

// --- Settings -----------------------------------------------------------------------------

/** Room capacity limits (each mode narrows them: shared/modes.ts). */
export const ROOM_PLAYERS_MIN = 2;
export const ROOM_PLAYERS_MAX = 16;
export const ROOM_NAME_MAX = 24;
/** How long the room stays in `starting` before the game opens (ms). */
export const ROOM_STARTING_MS = 1200;

export interface RoomSettings {
  mode: ModeId;
  /** Capacity: mode minimum … mode maximum (2–16). */
  maxPlayers: number;
  /** Round length (s): one of ROUND_DURATIONS (0 = unlimited; test servers also ROUND_TEST_DURATIONS). */
  roundSeconds: number;
  /** Display name ('' = the server names it after the host). */
  name: string;
}

export function defaultRoomSettings(mode: ModeId = DEFAULT_MODE): RoomSettings {
  const m = MODES[mode];
  return { mode, maxPlayers: m.players.default, roundSeconds: m.roundSeconds, name: '' };
}

/**
 * A room name: same character rules as nicknames plus a few punctuation marks, any kind of space
 * collapsed, at most ROOM_NAME_MAX characters. '' is allowed (the server picks a name).
 */
export function normalizeRoomName(raw: unknown): { ok: true; name: string } | { ok: false; message: string } {
  if (raw === undefined || raw === null) return { ok: true, name: '' };
  if (typeof raw !== 'string' || raw.length > 200) return { ok: false, message: 'That room name can’t be used.' };
  const name = raw.normalize('NFC').replace(/\p{Zs}+/gu, ' ').trim();
  if ([...name].length > ROOM_NAME_MAX) return { ok: false, message: `Room names can have at most ${ROOM_NAME_MAX} characters.` };
  if (name && !/^[\p{L}\p{M}\p{Nd} _\-'!?.,&#()]+$/u.test(name)) return { ok: false, message: 'Use letters, numbers, spaces and simple punctuation in the room name.' };
  return { ok: true, name };
}

export type SettingsResult = { ok: true; settings: RoomSettings } | { ok: false; error: RoomErrorCode; message: string };

/**
 * Validates room settings sent by a client: `raw` fields override `base` (a partial update keeps the
 * rest). Capacity must fit the mode and hold the players already in the room (`present`).
 * `testRounds`: also accept the short test round lengths (development and test servers only).
 */
export function parseRoomSettings(raw: unknown, base: RoomSettings, present = 0, testRounds = false): SettingsResult {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return fail('bad-settings', 'Those room settings are not valid.');
  const r = raw as Record<string, unknown>;
  const out: RoomSettings = { ...base };
  if (r.mode !== undefined) {
    if (!isModeId(r.mode)) return fail('bad-settings', 'Unknown game mode.');
    out.mode = r.mode;
  }
  const mode = MODES[out.mode];
  if (!mode.available) return fail('mode-unavailable', roomErrorMessage('mode-unavailable', mode.name));
  if (r.maxPlayers !== undefined) {
    if (typeof r.maxPlayers !== 'number' || !Number.isInteger(r.maxPlayers)) return fail('bad-settings', 'Maximum players must be a whole number.');
    out.maxPlayers = r.maxPlayers;
  } else if (r.mode !== undefined && r.mode !== base.mode) {
    out.maxPlayers = Math.min(mode.players.max, Math.max(mode.players.min, base.maxPlayers));
  }
  if (out.maxPlayers < mode.players.min || out.maxPlayers > mode.players.max) {
    return fail('bad-settings', `${mode.name} needs room for ${mode.players.min}–${mode.players.max} players.`);
  }
  if (out.maxPlayers < present) return fail('bad-settings', `There are already ${present} players in the room.`);
  if (r.roundSeconds !== undefined) {
    if (!isRoundDuration(r.roundSeconds, testRounds)) {
      return fail('bad-settings', `Round length must be one of ${ROUND_DURATIONS.map(roundLabel).join(', ')}.`);
    }
    if (r.roundSeconds === 0 && !mode.unlimitedRounds) return fail('bad-settings', `${mode.name} rounds need a time limit.`);
    out.roundSeconds = r.roundSeconds;
  } else if (r.mode !== undefined && r.mode !== base.mode) {
    out.roundSeconds = mode.roundSeconds;
  }
  // A Survival match ends with its waves, never on a clock: whatever length is sent, it plays untimed.
  if (mode.rules.teams === 'survival') out.roundSeconds = mode.roundSeconds;
  if (r.name !== undefined) {
    const n = normalizeRoomName(r.name);
    if (!n.ok) return fail('bad-settings', n.message);
    out.name = n.name;
  }
  return { ok: true, settings: out };
}

const fail = (error: RoomErrorCode, message: string): SettingsResult => ({ ok: false, error, message });

// --- State sent to the room's players -------------------------------------------------------

export type RoomPhase = 'waiting' | 'starting' | 'playing' | 'closed';

export interface RoomMemberView {
  /** Server-assigned player id (a new one after a reconnect, like in the game). */
  id: number;
  name: string;
  species: 'alien' | 'zombie';
  /** Body colour id (for the dot next to the name). */
  body: string;
  /** Whole appearance (validated by the server), for the avatar. */
  look: LookWire;
  ready: boolean;
  host: boolean;
  /** false while the player's page is reconnecting (their place is kept for a moment). */
  connected: boolean;
  /**
   * Team modes (Phase 3.16): the player's team, which decides their species (`species` and `look`
   * are already their saved look of that species). null in Free-for-All; always 'aliens' in Survival.
   */
  team: TeamId | null;
  /** Survival rooms (Phase 3.21.8): the weapon this player chose (missing in the other modes and from older servers). */
  weapon?: WeaponId;
}

/** What a player asks for in the team selection (Phase 3.16): a team, or the smaller one. */
export type TeamChoice = TeamId | 'auto';

export function isTeamChoice(value: unknown): value is TeamChoice {
  return value === 'aliens' || value === 'zombies' || value === 'auto';
}

/** What one player knows about their room (sent to each member on every change). */
export interface RoomView {
  code: string;
  name: string;
  mode: ModeId;
  maxPlayers: number;
  roundSeconds: number;
  phase: RoomPhase;
  hostId: number | null;
  /** The receiving player's own id. */
  you: number;
  /** Members in join order (the host is marked). */
  members: RoomMemberView[];
  /** The server allows the host to start alone (development and test servers only). */
  soloTesting: boolean;
  /** The round being played (Phase 3.15): set while `playing`, null otherwise. */
  round: RoundView | null;
}

/** The host changed (left or dropped): the new host's id and name, and who held it before. Not sent for a new room's first host. */
export interface HostChange {
  id: number;
  name: string;
  previous: string;
}

// --- Errors and replies ---------------------------------------------------------------------

export type RoomErrorCode =
  | 'bad-code'
  | 'not-found'
  | 'full'
  | 'in-progress'
  | 'bad-name'
  | 'in-room'
  | 'not-in-room'
  | 'not-host'
  | 'wrong-phase'
  | 'bad-settings'
  | 'mode-unavailable'
  | 'not-enough-players'
  | 'not-ready'
  | 'empty-team'
  | 'no-teams'
  | 'no-weapons'
  | 'solo-disabled'
  | 'solo-only-alone'
  | 'too-many-rooms'
  | 'rate-limited'
  | 'offline'
  | 'timeout';

export interface RoomError {
  code: RoomErrorCode;
  message: string;
}

/** Acknowledgement of every room request. */
export type RoomReply = { ok: true } | ({ ok: false } & RoomError);

/** Player-facing text for an error (`detail`: a mode name or a count, where the message uses one). */
export function roomErrorMessage(code: RoomErrorCode, detail?: string | number): string {
  switch (code) {
    case 'bad-code':
      return `Room codes have ${ROOM_CODE_LENGTH} letters and numbers, like “K7QX2”.`;
    case 'not-found':
      return 'No room with that code. Check the code, or the room may have closed.';
    case 'full':
      return 'That room is full.';
    case 'in-progress':
      return 'That room’s game has already started and isn’t taking new players.';
    case 'bad-name':
      return 'Your nickname can’t be used. Go back and choose another one.';
    case 'in-room':
      return 'You are already in a room. Leave it first.';
    case 'not-in-room':
      return 'You are not in a room.';
    case 'not-host':
      return 'Only the host can do that.';
    case 'wrong-phase':
      return 'That can’t be done right now.';
    case 'bad-settings':
      return 'Those room settings are not valid.';
    case 'mode-unavailable':
      return `${detail ?? 'That mode'} is coming soon and can’t be played yet.`;
    case 'not-enough-players':
      return `At least ${detail ?? ROOM_PLAYERS_MIN} players are needed to start.`;
    case 'not-ready':
      return 'Everyone must be ready to start.';
    case 'empty-team':
      return 'Both teams need at least one player.';
    case 'no-teams':
      return 'This mode has no teams.';
    case 'no-weapons':
      return 'Weapons can only be chosen in Survival.';
    case 'solo-disabled':
      return 'Solo starts are a development option and are off on this server.';
    case 'solo-only-alone':
      return 'A solo start is only possible while you are alone in the room.';
    case 'too-many-rooms':
      return 'The server has as many rooms as it can hold. Try again later or join an existing room.';
    case 'rate-limited':
      return 'Too many requests. Wait a moment and try again.';
    case 'offline':
      return 'Not connected to the multiplayer server.';
    case 'timeout':
      return 'The server did not answer. Try again.';
    default:
      return 'Something went wrong.';
  }
}

/**
 * Why the game can't start (null: it can), from the host's point of view. Normal starts need the
 * mode's minimum of connected players, all of them ready, and in team modes (Phase 3.16) at least
 * one connected player on each team (`teams`: connected players per team). A solo start (testing
 * servers only) needs the host alone in the room. The server checks this itself; the lobby uses it
 * to explain the button.
 */
export function startProblem(
  mode: ModeDefinition,
  connected: number,
  ready: number,
  solo: boolean,
  soloTesting: boolean,
  teams: Record<TeamId, number> | null = null,
): RoomError | null {
  if (!mode.available) return err('mode-unavailable', mode.name);
  if (solo) {
    if (!soloTesting) return err('solo-disabled');
    if (connected !== 1) return err('solo-only-alone');
    return null;
  }
  if (connected < mode.players.min) return err('not-enough-players', mode.players.min);
  if (mode.rules.teams === 'two-teams' && teams && (teams.aliens < 1 || teams.zombies < 1)) return err('empty-team');
  if (ready < connected) return err('not-ready');
  return null;
}

/**
 * Balanced teams (Phase 3.16): which team a newcomer should join given the current sizes: the
 * smaller one; equal sizes go to the aliens (deterministic).
 */
export function smallerTeam(sizes: Record<TeamId, number>): TeamId {
  return sizes.zombies < sizes.aliens ? 'zombies' : 'aliens';
}

const err = (code: RoomErrorCode, detail?: string | number): RoomError => ({ code, message: roomErrorMessage(code, detail) });
