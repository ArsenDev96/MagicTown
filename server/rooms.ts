/**
 * Rooms (Phase 3.14): the registry of isolated multiplayer rooms, their lobbies, hosts and
 * lifecycle. In memory only, on the one server process. Every room request is validated here:
 * membership, host privileges, capacity and phase are server state and never taken from a client.
 *
 * A connection (Conn) is in at most one room, as one Member. A member's page that drops keeps its
 * place (and, in a running game, its scores) for the reconnect window; a page coming back with the
 * same session is put back in. Only connected members count for starting and for hosting.
 *
 * Host rule: the host stays host while connected. When the host leaves or drops, the connected
 * member who joined the room earliest becomes host (join order, so the choice is deterministic).
 * With nobody connected the title waits for whoever connects first.
 *
 * Cleanup: a room with nobody connected closes after the cleanup period (its world stops, its code
 * stops working). Anyone who joins or reconnects in the meantime keeps it open.
 *
 * Rounds (Phase 3.15): a playing room always has one round (server/round.ts) and one world for it.
 * The round decides when play is on; this file gives it its players (who loads, who scores) and
 * turns its end into the final standings. Play Again replaces both with new ones.
 *
 * Scores of players who are not there when a round ends: a player whose page dropped keeps their
 * place and score for the reconnect window and is ranked with it (marked away); a player who left
 * the room, or whose window ran out, is not in the final standings.
 *
 * Teams (Phase 3.16): in a team mode every member has a team. Newcomers join the smaller team (equal:
 * the aliens); in the waiting lobby each player can pick a team or "auto" (the smaller one), and the
 * host can even the teams out. Switching a room to a team mode spreads everyone over both teams in
 * join order; back to Free-for-All, teams go. A team keeps its members through rematches, reconnects
 * and host changes; only the lobby changes them. Starting (and Play Again) needs a connected player on
 * each team. The team decides the species: the member is shown with their saved look of that species
 * (`looks`, from the handshake and every appearance change), never replacing their other look.
 * Team totals come from the world; a round with teams ends with the totals and the winner (or a draw).
 *
 * Infection (Phase 3.17): the room assigns the roles when a round begins (never a client): one
 * connected member, picked at random (not last round's first zombie while someone else is eligible),
 * is the first zombie; everyone else is an alien. `Member.team` is the role and the truth: the world
 * flips it on conversion (WorldHooks), a reconnecting page gets its current role back, and it is
 * cleared when the room returns to its lobby. The room counts survivors and infected over its
 * members (a dropped page keeps its role during the reconnect window), ends the round when the last
 * survivor is converted or leaves for good (zombies win), and aborts it when the last zombie leaves
 * for good. The timer's end is the aliens' win; the result keeps each player's starting and final role.
 */
import { randomInt } from 'node:crypto';
import { TEAM_SPECIES } from '../shared/abilities.ts';
import { DEFAULT_LOOK, DEFAULT_LOOKS, lookToWire, sanitizeLook, type LookWire, type SpeciesId } from '../shared/cosmetics.ts';
import { MODES, type TeamId } from '../shared/modes.ts';
import { nicknameKey, normalizeNickname, withSuffix } from '../shared/nickname.ts';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_STARTING_MS,
  defaultRoomSettings,
  isTeamChoice,
  normalizeRoomCode,
  parseRoomSettings,
  roomErrorMessage,
  smallerTeam,
  startProblem,
  type RoomErrorCode,
  type RoomPhase,
  type RoomReply,
  type RoomSettings,
  type RoomView,
} from '../shared/rooms.ts';
import { infectionWinner, rankByScore, teamWinner, UNLIMITED, type InfectionPlayer, type InfectionResult, type RoundView, type TeamResult } from '../shared/rounds.ts';
import type { InfectionCount } from '../shared/protocol.ts';
import { computeAwards, EMPTY_STATS, type AwardId, type PlayerStats } from '../shared/awards.ts';
import { SURVIVAL, type SurvivalResult } from '../shared/survival.ts';
import { Round, type RoundTiming } from './round.ts';
import { GameWorld, type GameServer, type GameSocket, type PlayerRecord, type WorldConfig, type WorldHooks } from './world.ts';

/** One connected page. */
export interface Conn {
  socket: GameSocket;
  session: string | null;
  /** Nickname this page asked for (normalised); the member's name may carry a suffix ("Anna 2"). */
  requested: string;
  /** Appearance sent with the handshake or changed since (null: none valid; a returning page keeps its previous one). */
  look: LookWire | null;
  /** The page's saved look of each species (Phase 3.16; from the handshake and every change). */
  looks: Partial<Record<SpeciesId, LookWire>>;
  /** Position to continue from if this page reconnects into a running game. */
  resume: [number, number, number, number] | null;
  member: Member | null;
  /** Token bucket for room requests. */
  tokens: number;
  tokensAt: number;
}

export interface Member {
  room: Room;
  /** Player id (a new one for every connection, like the game's). */
  id: number;
  /** Join order in the room (host transfer). */
  order: number;
  session: string | null;
  /** null while the page is disconnected (place kept until `expiry`). */
  conn: Conn | null;
  requested: string;
  /** Final name, unique within the room. */
  name: string;
  look: LookWire;
  /** Saved look of each species (Phase 3.16): a team mode shows the one of the team's species. */
  looks: Partial<Record<SpeciesId, LookWire>>;
  /** Team modes (Phase 3.16): the member's team; null in Free-for-All. */
  team: TeamId | null;
  ready: boolean;
  /** In the room's world (the game is running and this page is in it). */
  player: PlayerRecord | null;
  expiry: ReturnType<typeof setTimeout> | undefined;
}

export interface Room {
  code: string;
  settings: RoomSettings;
  phase: RoomPhase;
  host: Member | null;
  /** In join order. */
  members: Member[];
  world: GameWorld | null;
  nextOrder: number;
  createdAt: number;
  emptyTimer: ReturnType<typeof setTimeout> | undefined;
  startTimer: ReturnType<typeof setTimeout> | undefined;
  /** Created by a development quick-play connection. */
  quick: boolean;
  /** The round being played (Phase 3.15; null unless `playing`), how many have been played, and its final standings. */
  round: Round | null;
  rounds: number;
  standings: Standing[] | null;
  /** Team modes (Phase 3.16): the last round's team totals and winner (with `standings`). */
  teamResult: TeamResult | null;
  /** The last start was a solo test start (a rematch may then be solo too). */
  solo: boolean;
  /** Infection (Phase 3.17): this round's roles and statistics (null unless an Infection round is on or just ended). */
  infection: InfectionRound | null;
  infectionResult: InfectionResult | null;
  /** The first zombie of the last Infection round (a rematch picks someone else if it can). */
  lastFirst: Member | null;
  /** Survival (Phase 3.19.1): how the last match ended (set by the world's director, or when the host ends it). */
  survivalResult: SurvivalResult | null;
}

/** One Infection round's record: the first zombie and, per member, the role they started with and what happened to them. */
interface InfectionRound {
  first: Member;
  /** Every conversion this round, including those of players who have left. */
  total: number;
  stats: Map<Member, { start: TeamId; conversions: number; convertedAt: number; by: string | null }>;
}

/** A line of a round's final standings (kept by member, so the view shows each player's current id). */
interface Standing {
  member: Member;
  name: string;
  look: LookWire;
  score: number;
  out: number;
  rank: number;
  away: boolean;
  team: TeamId | null;
  /** Phase 3.18: what the world measured, and the awards (set when the round ends). */
  stats: PlayerStats;
  awards: AwardId[];
}

export interface LobbyOptions {
  /** Most rooms at once (MAX_ROOMS). */
  maxRooms: number;
  /** A room with nobody connected closes after this long (ms; ROOM_CLEANUP_MS). */
  cleanupMs: number;
  /** A dropped page keeps its place this long (ms). */
  reservationMs: number;
  /** Hosts may start alone, and quick play is allowed (SOLO_TESTING). */
  soloTesting: boolean;
  world: WorldConfig;
  /** Survival: loads the bots' code once and puts it in `world` (false: it could not be loaded). */
  loadSurvival?: () => Promise<boolean>;
  nextPlayerId: () => number;
  /** Round timing overrides (tests); production uses shared/rounds.ts. */
  roundTiming?: Partial<RoundTiming>;
}

/** Room requests: sustained rate per second and burst. */
const ROOM_RATE = 6;
const ROOM_BURST = 12;
/** Quick play without a code (development and tests). */
const QUICK_DEFAULT_CODE = 'TESTS';

type Ack = ((reply: RoomReply) => void) | undefined;

export class Lobby {
  readonly rooms = new Map<string, Room>();
  /** Members by page session, for reconnects. */
  private readonly bySession = new Map<string, Member>();
  private readonly io: GameServer;
  private readonly opts: LobbyOptions;

  constructor(io: GameServer, opts: LobbyOptions) {
    this.io = io;
    this.opts = opts;
  }

  // --- Requests --------------------------------------------------------------------------------

  create(conn: Conn, raw: unknown, ack: unknown): void {
    const fail = this.precheck(conn, ack, false);
    if (fail) return;
    if (this.rooms.size >= this.opts.maxRooms) return this.reply(conn, ack, error('too-many-rooms'));
    const parsed = parseRoomSettings(raw ?? {}, defaultRoomSettings(), 1, this.opts.soloTesting);
    if (!parsed.ok) return this.reply(conn, ack, { ok: false, code: parsed.error, message: parsed.message });
    const room = this.newRoom(parsed.settings);
    const m = this.addMember(room, conn);
    if (!room.settings.name) room.settings.name = `${m.name}'s room`;
    this.log(room, `created by ${m.name} (${room.settings.mode}, up to ${room.settings.maxPlayers})`);
    this.reply(conn, ack, { ok: true });
    this.broadcast(room);
  }

  join(conn: Conn, raw: unknown, ack: unknown): void {
    if (this.precheck(conn, ack, false)) return;
    const code = normalizeRoomCode(raw);
    if (!code) return this.reply(conn, ack, error('bad-code'));
    const room = this.rooms.get(code);
    if (!room || room.phase === 'closed') return this.reply(conn, ack, error('not-found'));
    if (!normalizeNickname(conn.requested).ok) return this.reply(conn, ack, error('bad-name'));
    if (!this.accepting(room)) return this.reply(conn, ack, error('in-progress'));
    if (room.members.length >= room.settings.maxPlayers) return this.reply(conn, ack, error('full'));
    const m = this.addMember(room, conn);
    this.log(room, `${m.name} joined (${room.members.length}/${room.settings.maxPlayers})`);
    this.reply(conn, ack, { ok: true });
    this.broadcast(room);
    if (room.phase === 'playing') this.enterWorld(m);
  }

  leave(conn: Conn, ack: unknown): void {
    const m = conn.member;
    if (!m) {
      conn.socket.emit('room:state', null);
      return this.reply(conn, ack, error('not-in-room'));
    }
    this.removeMember(m, 'left');
    this.reply(conn, ack, { ok: true });
    conn.socket.emit('room:state', null);
  }

  ready(conn: Conn, raw: unknown, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    if (m.room.phase !== 'waiting') return this.reply(conn, ack, error('wrong-phase'));
    const ready = raw === true;
    this.reply(conn, ack, { ok: true });
    if (m.ready === ready) return;
    m.ready = ready;
    this.broadcast(m.room);
  }

  settings(conn: Conn, raw: unknown, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    const room = m.room;
    if (room.host !== m) return this.reply(conn, ack, error('not-host'));
    if (room.phase !== 'waiting') return this.reply(conn, ack, error('wrong-phase'));
    const parsed = parseRoomSettings(raw, room.settings, room.members.length, this.opts.soloTesting);
    if (!parsed.ok) return this.reply(conn, ack, { ok: false, code: parsed.error, message: parsed.message });
    const next = parsed.settings;
    if (!next.name) next.name = `${m.name}'s room`;
    // A different game: everyone confirms again (and, between team and no-team modes, teams change).
    const changed = next.mode !== room.settings.mode;
    if (changed) for (const x of room.members) x.ready = false;
    room.settings = next;
    if (changed) {
      this.setTeams(room);
      room.lastFirst = null;
    }
    this.reply(conn, ack, { ok: true });
    this.broadcast(room);
  }

  /**
   * Team selection (Phase 3.16), in a team mode's waiting lobby: a team, or `auto` (the smaller team,
   * counting everyone else; equal: stays, or the aliens). Ready states are kept.
   */
  team(conn: Conn, raw: unknown, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    const room = m.room;
    if (!this.teamMode(room)) return this.reply(conn, ack, error('no-teams'));
    if (room.phase !== 'waiting') return this.reply(conn, ack, error('wrong-phase'));
    if (!isTeamChoice(raw)) return this.reply(conn, ack, error('bad-settings'));
    let team: TeamId;
    if (raw === 'auto') {
      const sizes = this.teamSizes(room, false, m);
      team = sizes.aliens === sizes.zombies && m.team ? m.team : smallerTeam(sizes);
    } else team = raw;
    this.reply(conn, ack, { ok: true });
    if (team === m.team) return;
    m.team = team;
    this.log(room, `${m.name} joined the ${team}${raw === 'auto' ? ' (auto)' : ''}`);
    this.broadcast(room);
  }

  /**
   * Host, in a team mode's waiting lobby (Phase 3.16): evens out the teams. Players move from the
   * bigger team to the smaller one, most recently joined first, until the sizes differ by one at most.
   */
  balance(conn: Conn, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    const room = m.room;
    if (room.host !== m) return this.reply(conn, ack, error('not-host'));
    if (!this.teamMode(room)) return this.reply(conn, ack, error('no-teams'));
    if (room.phase !== 'waiting') return this.reply(conn, ack, error('wrong-phase'));
    this.reply(conn, ack, { ok: true });
    let moved = 0;
    for (;;) {
      const sizes = this.teamSizes(room, false, null);
      const big: TeamId = sizes.aliens > sizes.zombies ? 'aliens' : 'zombies';
      if (Math.abs(sizes.aliens - sizes.zombies) <= 1) break;
      const last = [...room.members].reverse().find((x) => x.team === big)!;
      last.team = big === 'aliens' ? 'zombies' : 'aliens';
      moved++;
    }
    this.log(room, `teams balanced by ${m.name} (${moved} moved)`);
    if (moved) this.broadcast(room);
  }

  start(conn: Conn, raw: unknown, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    const room = m.room;
    if (room.host !== m) return this.reply(conn, ack, error('not-host'));
    if (room.phase !== 'waiting') return this.reply(conn, ack, error('wrong-phase'));
    const solo = !!raw && typeof raw === 'object' && (raw as { solo?: unknown }).solo === true;
    const connected = room.members.filter((x) => x.conn);
    const problem = startProblem(MODES[room.settings.mode], connected.length, connected.filter((x) => x.ready).length, solo, this.opts.soloTesting, this.teamSizes(room, true, null));
    if (problem) return this.reply(conn, ack, { ok: false, ...problem });
    room.phase = 'starting';
    room.solo = solo;
    this.log(room, `starting${solo ? ' (solo test)' : ''} with ${connected.length} player${connected.length === 1 ? '' : 's'}`);
    this.reply(conn, ack, { ok: true });
    this.broadcast(room);
    if (this.survivalMode(room)) void this.opts.loadSurvival?.(); // the bots' code loads while the countdown to the world runs
    room.startTimer = setTimeout(() => this.open(room, solo), ROOM_STARTING_MS);
  }

  /**
   * Host: everyone back to the room's lobby (ready states cleared). From the results this is Return
   * to Lobby; before or during a round it cancels the round (no results). Either way the room passes
   * through the round's short `returning` state first.
   */
  end(conn: Conn, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    const room = m.room;
    if (room.host !== m) return this.reply(conn, ack, error('not-host'));
    if (room.phase === 'starting') {
      clearTimeout(room.startTimer);
      room.startTimer = undefined;
      this.toLobby(room, `back to the lobby (start cancelled by ${m.name})`);
      this.reply(conn, ack, { ok: true });
      this.broadcast(room);
      return;
    }
    const round = room.round;
    if (room.phase !== 'playing' || !round || round.state === 'returning') return this.reply(conn, ack, error('wrong-phase'));
    this.reply(conn, ack, { ok: true });
    if (round.state === 'results') {
      this.log(room, `round ${round.id}: back to the lobby (${m.name})`);
      round.returnToLobby();
    } else {
      this.log(room, `round ${round.id} cancelled by ${m.name} (${round.state})`);
      round.cancel();
    }
  }

  /** Host: ends the active round now, with results (also the way an unlimited round ends). */
  endRound(conn: Conn, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    const room = m.room;
    if (room.host !== m) return this.reply(conn, ack, error('not-host'));
    if (room.round?.state !== 'active') return this.reply(conn, ack, error('wrong-phase'));
    this.log(room, `round ${room.round.id} ended early by ${m.name}`);
    this.reply(conn, ack, { ok: true });
    room.round.endEarly();
  }

  /** Host, from the results: Play Again. Same room, players, settings and looks; a new round and a fresh world. */
  rematch(conn: Conn, ack: unknown): void {
    if (this.precheck(conn, ack, true)) return;
    const m = conn.member!;
    const room = m.room;
    if (room.host !== m) return this.reply(conn, ack, error('not-host'));
    if (room.round?.state !== 'results') return this.reply(conn, ack, error('wrong-phase'));
    const connected = room.members.filter((x) => x.conn).length;
    // Everyone is already in: readiness isn't asked again. Alone: only where solo starts are allowed.
    const solo = this.opts.soloTesting && connected === 1;
    const problem = startProblem(MODES[room.settings.mode], connected, connected, solo, this.opts.soloTesting, this.teamSizes(room, true, null));
    if (problem) return this.reply(conn, ack, { ok: false, ...problem });
    room.solo = solo;
    this.log(room, `rematch (${m.name})`);
    this.reply(conn, ack, { ok: true });
    this.beginRound(room, false);
  }

  /** A page reports that it is ready for round `raw` (world shown): the countdown waits for everyone. */
  roundLoaded(conn: Conn, raw: unknown): void {
    const m = conn.member;
    const round = m?.room.round;
    if (!m || !round || raw !== round.id || !m.player) return; // not this round (stale) or not in its world
    round.ready(m);
  }

  /**
   * A validated appearance change: kept for the room's lobby, relayed in the game (rate-limited there).
   * It is also the player's saved look of its species (Phase 3.16): in a team mode the player shows
   * the look of their team's species, so a change of the other species' look is kept but not shown.
   */
  look(conn: Conn, look: LookWire): void {
    const species = sanitizeLook(look).species;
    const m = conn.member;
    if (!m) {
      conn.look = look;
      conn.looks[species] = look;
      return;
    }
    const before = this.lookOf(m);
    const after = this.lookOf({ ...m, look, looks: { ...m.looks, [species]: look } });
    if (m.player && m.room.world) {
      if (!m.room.world.look(m.player, after)) return;
    } else if (!this.limit(conn)) {
      return;
    }
    conn.look = look;
    conn.looks[species] = look;
    m.look = look;
    m.looks[species] = look;
    const changed = after.some((v, i) => v !== before[i]);
    // The lobby shows everyone's avatar. During the game nobody sees it: the next lobby state carries it.
    if (changed && m.room.phase !== 'playing') this.broadcast(m.room);
  }

  /**
   * Development and tests: straight into the running Free-for-All game of room `raw` ('' or not a
   * string: TESTS), created if needed. Only with solo testing on.
   */
  quick(conn: Conn, raw: unknown): void {
    const deny = (code: RoomErrorCode) => {
      conn.socket.emit('room:error', { code, message: code === 'solo-disabled' ? 'Quick play is a development option (SOLO_TESTING) and is off on this server.' : roomErrorMessage(code) });
      conn.socket.emit('room:state', null);
    };
    if (!this.opts.soloTesting) return deny('solo-disabled');
    const code = typeof raw === 'string' && raw !== '' ? normalizeRoomCode(raw) : QUICK_DEFAULT_CODE;
    if (!code) return deny('bad-code');
    let room = this.rooms.get(code);
    if (!room) {
      if (this.rooms.size >= this.opts.maxRooms) return deny('too-many-rooms');
      // An unlimited round that is active at once (no countdown): the game as it was before rounds.
      room = this.newRoom({ ...defaultRoomSettings(), maxPlayers: MODES['free-for-all'].players.max, name: 'Quick play', roundSeconds: UNLIMITED }, code);
      room.quick = true;
      this.beginRound(room, true);
      this.log(room, 'created for quick play');
    } else if (!this.accepting(room)) {
      return deny('in-progress');
    } else if (room.members.length >= room.settings.maxPlayers) {
      return deny('full');
    }
    const m = this.addMember(room, conn);
    this.broadcast(room);
    if (room.phase === 'playing') this.enterWorld(m);
  }

  // --- Connections -------------------------------------------------------------------------------

  /**
   * A page connected. If it held a place in a room (same session, within the reconnect window) it
   * goes back there, and into the game if it is running; returns false otherwise (no room).
   */
  attach(conn: Conn): boolean {
    if (!conn.session) return false;
    const m = this.bySession.get(conn.session);
    if (!m || m.conn || m.room.phase === 'closed') return false;
    const room = m.room;
    clearTimeout(m.expiry);
    m.expiry = undefined;
    m.conn = conn;
    conn.member = m;
    m.id = this.opts.nextPlayerId();
    // Same nickname asked for: the same final name (no new suffix). A different one: picked again.
    if (nicknameKey(m.requested) !== nicknameKey(conn.requested)) {
      m.requested = conn.requested;
      m.name = this.pickName(room, conn.requested, m);
    }
    if (conn.look) m.look = conn.look;
    else conn.look = m.look;
    Object.assign(m.looks, conn.looks);
    clearTimeout(room.emptyTimer);
    room.emptyTimer = undefined;
    this.log(room, `${m.name} reconnected`);
    this.ensureHost(room, null);
    this.broadcast(room);
    if (room.phase === 'playing') this.enterWorld(m);
    return true;
  }

  /** A page disconnected: its member keeps the place for the reconnect window. */
  detach(conn: Conn, reason: string): void {
    const m = conn.member;
    if (!m) return;
    const room = m.room;
    conn.member = null;
    m.conn = null;
    if (m.player && room.world) room.world.remove(m.player, true, reason);
    m.player = null;
    room.round?.forget(m); // the countdown doesn't wait for a page that dropped
    m.expiry = setTimeout(() => this.expire(m), this.opts.reservationMs);
    this.log(room, `${m.name} disconnected (${reason}); place kept for ${Math.round(this.opts.reservationMs / 1000)} s`);
    if (room.host === m) this.ensureHost(room, m.name);
    this.afterChange(room);
  }

  // --- Internals -------------------------------------------------------------------------------

  /** Rate limit, then membership (`member`: must be in a room; otherwise must not be). True = refused (already answered). */
  private precheck(conn: Conn, ack: unknown, member: boolean): boolean {
    if (!this.limit(conn)) {
      this.reply(conn, ack, error('rate-limited'));
      return true;
    }
    if (member && !conn.member) {
      this.reply(conn, ack, error('not-in-room'));
      conn.socket.emit('room:state', null);
      return true;
    }
    if (!member && conn.member) {
      this.reply(conn, ack, error('in-room'));
      return true;
    }
    return false;
  }

  private limit(conn: Conn): boolean {
    const now = Date.now();
    conn.tokens = Math.min(ROOM_BURST, conn.tokens + ((now - conn.tokensAt) / 1000) * ROOM_RATE);
    conn.tokensAt = now;
    if (conn.tokens < 1) return false;
    conn.tokens -= 1;
    return true;
  }

  private reply(conn: Conn, ack: unknown, result: RoomReply): void {
    if (typeof ack === 'function') (ack as NonNullable<Ack>)(result);
    else if (!result.ok) conn.socket.emit('room:error', { code: result.code, message: result.message });
  }

  /** Can new players join now? The lobby, or a running game whose mode takes players mid-game. */
  private accepting(room: Room): boolean {
    if (room.phase === 'waiting') return true;
    if (room.phase === 'starting' || room.phase === 'playing') return MODES[room.settings.mode].rules.joinInProgress;
    return false;
  }

  private newRoom(settings: RoomSettings, code = this.uniqueCode()): Room {
    const room: Room = {
      code, settings: { ...settings }, phase: 'waiting', host: null, members: [], world: null, nextOrder: 0,
      createdAt: Date.now(), emptyTimer: undefined, startTimer: undefined, quick: false,
      round: null, rounds: 0, standings: null, teamResult: null, solo: false,
      infection: null, infectionResult: null, lastFirst: null, survivalResult: null,
    };
    this.rooms.set(code, room);
    return room;
  }

  private uniqueCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  private survivalMode(room: Room): boolean {
    return MODES[room.settings.mode].rules.teams === 'survival';
  }

  /** The director says the match is won or lost: the round ends (once), with that result. */
  private survivalEnded(room: Room, round: number, result: SurvivalResult): void {
    const r = room.round;
    if (!r || r.id !== round || room.survivalResult) return;
    room.survivalResult = result;
    r.complete();
  }

  private newWorld(room: Room, round: number): GameWorld {
    const hooks: WorldHooks | null = this.infectionMode(room) ? {
      counts: () => this.infectionCounts(room),
      convert: (victim, by, now) => this.converted(room, victim, by, now),
      converted: () => this.afterConversion(room),
    } : null;
    const survivalEnd = this.survivalMode(room) ? (result: SurvivalResult) => this.survivalEnded(room, round, result) : null;
    return new GameWorld(this.io, room.code, round, MODES[room.settings.mode], this.opts.world, this.opts.reservationMs, hooks, survivalEnd);
  }

  private addMember(room: Room, conn: Conn): Member {
    const m: Member = {
      room, id: this.opts.nextPlayerId(), order: room.nextOrder++, session: conn.session, conn,
      requested: conn.requested, name: this.pickName(room, conn.requested, null), look: conn.look ?? lookToWire(DEFAULT_LOOK),
      looks: { ...conn.looks },
      // Team modes: the smaller team (the suggestion; the player can change it in the lobby).
      team: this.teamMode(room) ? smallerTeam(this.teamSizes(room, false, null)) : this.survivalMode(room) ? 'aliens' : null,
      ready: false, player: null, expiry: undefined,
    };
    room.members.push(m);
    conn.member = m;
    if (m.session) {
      // A page holds one place at most: an older one (left behind in another room) is dropped.
      const old = this.bySession.get(m.session);
      if (old && old !== m && !old.conn) this.removeMember(old, 'replaced');
      this.bySession.set(m.session, m);
    }
    clearTimeout(room.emptyTimer);
    room.emptyTimer = undefined;
    this.ensureHost(room, null);
    return m;
  }

  private removeMember(m: Member, reason: string): void {
    const room = m.room;
    const i = room.members.indexOf(m);
    if (i < 0) return;
    if (m.player && room.world) room.world.remove(m.player, false, reason);
    m.player = null;
    room.round?.forget(m);
    clearTimeout(m.expiry);
    m.expiry = undefined;
    room.members.splice(i, 1);
    if (m.session && this.bySession.get(m.session) === m) this.bySession.delete(m.session);
    if (m.conn) m.conn.member = null;
    m.conn = null;
    this.log(room, `${m.name} left (${reason}), ${room.members.length} in the room`);
    if (room.host === m) {
      room.host = null;
      this.ensureHost(room, m.name);
    }
    this.afterDeparture(room);
    this.afterChange(room);
  }

  /** The reconnect window of a disconnected member ran out. */
  private expire(m: Member): void {
    m.expiry = undefined;
    if (!m.conn) this.removeMember(m, 'did not come back');
  }

  /**
   * Keeps exactly one host: the current one while connected, otherwise the connected member who
   * joined first. Everyone in the room hears about a change.
   */
  private ensureHost(room: Room, previous: string | null): void {
    if (room.host?.conn) return;
    const next = room.members.find((x) => x.conn) ?? null; // members are in join order
    if (!next || next === room.host) return;
    const before = room.host?.name ?? previous;
    room.host = next;
    if (before === null) return; // a new room's first host: its state says so, no announcement
    this.log(room, `${next.name} is now the host (was ${before})`);
    for (const x of room.members) x.conn?.socket.emit('room:host', { id: next.id, name: next.name, previous: before });
  }

  private afterChange(room: Room): void {
    if (room.phase === 'closed') return;
    // Before the round begins, too few players left, or (team modes) a team emptied (a dropped page
    // still counts while its place is kept).
    const round = room.round;
    const min = MODES[room.settings.mode].players.min;
    if (round && (round.state === 'loading' || round.state === 'countdown') && !room.solo) {
      const sizes = this.teamSizes(room, false, null);
      const problem = room.members.length < min ? error('not-enough-players', min) : this.teamMode(room) && (sizes.aliens === 0 || sizes.zombies === 0) ? error('empty-team') : null;
      if (problem) {
        this.log(room, `round ${round.id} cancelled: players left`);
        room.host?.conn?.socket.emit('room:error', problem);
        round.cancel();
      }
    }
    if (room.members.some((x) => x.conn)) {
      clearTimeout(room.emptyTimer);
      room.emptyTimer = undefined;
    } else {
      room.emptyTimer ??= setTimeout(() => this.close(room), this.opts.cleanupMs);
    }
    this.broadcast(room);
  }

  /** Puts a connected member into the running game. */
  private enterWorld(m: Member): void {
    const world = m.room.world;
    if (!world || !m.conn || m.player) return;
    m.player = world.add({ id: m.id, name: m.name, session: m.session, look: this.lookOf(m), socket: m.conn.socket, resume: m.conn.resume, team: m.team, apart: this.infectionMode(m.room) && m.room.infection?.first === m });
    m.conn.resume = null; // only for the first entry after a reconnect
    m.room.round?.expect(m); // joined while the round is loading: the countdown waits for this page too
  }

  /** `starting` is over: the world opens for everyone connected (unless too few players are left). */
  private open(room: Room, solo: boolean): void {
    room.startTimer = undefined;
    if (room.phase !== 'starting' || this.rooms.get(room.code) !== room) return;
    const connected = room.members.filter((x) => x.conn);
    const mode = MODES[room.settings.mode];
    const sizes = this.teamSizes(room, true, null);
    const emptyTeam = this.teamMode(room) && !solo && (sizes.aliens === 0 || sizes.zombies === 0);
    if (connected.length === 0 || (!solo && connected.length < mode.players.min) || emptyTeam) {
      room.phase = 'waiting';
      for (const x of room.members) x.ready = false;
      room.host?.conn?.socket.emit('room:error', emptyTeam ? error('empty-team') : error('not-enough-players', mode.players.min));
      this.log(room, 'start cancelled: players left');
      this.broadcast(room);
      return;
    }
    if (this.survivalMode(room) && !this.opts.world.survival) {
      // Survival's modules are not in yet: wait for them (a moment), then open; if they cannot load, the start is cancelled.
      room.startTimer = setTimeout(() => undefined, 60_000); // keeps the room 'starting' and nothing else from opening it meanwhile
      void (this.opts.loadSurvival?.() ?? Promise.resolve(false)).then((ok) => {
        clearTimeout(room.startTimer);
        room.startTimer = undefined;
        if (room.phase !== 'starting' || this.rooms.get(room.code) !== room) return;
        if (ok) return this.open(room, solo);
        room.phase = 'waiting';
        for (const x of room.members) x.ready = false;
        room.host?.conn?.socket.emit('room:error', error('mode-unavailable', mode.name));
        this.log(room, 'start cancelled: Survival could not be loaded');
        this.broadcast(room);
      });
      return;
    }
    this.log(room, `playing (${room.settings.mode})`);
    this.beginRound(room, false);
  }

  /**
   * A new round (first start or Play Again): a fresh world, everyone connected put in it at the
   * spawn points, then loading (the countdown waits for their pages). `instant` (quick play): active
   * at once, without a countdown.
   */
  private beginRound(room: Room, instant: boolean): void {
    this.closeWorld(room);
    const id = ++room.rounds;
    room.phase = 'playing';
    room.world = this.newWorld(room, id);
    if (this.infectionMode(room)) this.assignRoles(room);
    const round: Round = new Round(id, room.settings.roundSeconds, {
      onChange: () => this.roundChanged(room, round),
      onFinish: () => this.roundFinished(room, round),
      onReturn: () => this.roundReturned(room, round),
    }, this.opts.roundTiming);
    room.round = round;
    this.log(room, `round ${id} (${room.settings.roundSeconds ? room.settings.roundSeconds + ' s' : 'unlimited'})${instant ? ', active at once' : ''}`);
    // Loading waits for every connected page (each one reports round:loaded once its world is up).
    if (instant) round.startNow();
    else round.load(room.members.filter((x) => x.conn));
    // The new round's state first, then everyone's world:init: a page always knows which round it loads.
    this.broadcast(room);
    for (const x of room.members) this.enterWorld(x);
  }

  private roundChanged(room: Room, round: Round): void {
    if (room.round !== round) return;
    room.world?.setPlay(round.live, round.endsAt);
    if (round.state === 'countdown' || round.state === 'active') this.log(room, `round ${round.id} ${round.state}`);
    this.broadcast(room);
  }

  /** The round ended with results: play stops (scores freeze), and everyone still in the room is ranked. */
  private roundFinished(room: Room, round: Round): void {
    if (room.round !== round) return;
    const world = room.world;
    world?.setPlay(false);
    const list: Omit<Standing, 'rank'>[] = [];
    for (const m of room.members) {
      const s = m.player ? { ko: m.player.info.ko, out: m.player.info.out } : world?.reserved(m.session);
      if (s) list.push({ member: m, name: m.name, look: this.lookOf(m), score: s.ko, out: s.out, away: !m.conn, team: m.team, stats: world?.statsOf(m.player, m.session) ?? { ...EMPTY_STATS }, awards: [] });
    }
    room.standings = rankByScore(list);
    this.finishRound(room, round, world);
    this.assignAwards(room, round);
  }

  /** The mode's result (Infection roles, team totals, or the Free-for-All winners) is logged and kept. */
  private finishRound(room: Room, round: Round, world: GameWorld | null): void {
    if (this.survivalMode(room)) {
      // The director's own result (victory or defeat); the host ending the match early is `ended`.
      const d = world?.director;
      room.survivalResult ??= { result: 'ended', wave: d?.wave ?? 0, waves: SURVIVAL.waves, cells: d?.stats.pickups ?? 0 };
      this.log(room, `round ${round.id} ${round.outcome}: ${room.survivalResult.result} (wave ${room.survivalResult.wave} of ${room.survivalResult.waves}, ${room.survivalResult.cells} cells)`);
      return;
    }
    if (room.infection) return this.infectionFinished(room, round);
    // Team modes (Phase 3.16): the totals the world kept (including knockouts of players who left).
    if (world?.teamMode) {
      const scores = { ...world.teamScores };
      room.teamResult = { scores, winner: teamWinner(scores) };
      this.log(room, `round ${round.id} ${round.outcome}: aliens ${scores.aliens}, zombies ${scores.zombies} (${room.teamResult.winner === 'draw' ? 'draw' : `${room.teamResult.winner} win`})`);
      return;
    }
    const top = (room.standings ?? []).filter((x) => x.rank === 1);
    this.log(room, `round ${round.id} ${round.outcome}: ${top.length ? `${top.map((x) => x.name).join(' & ')} ${top.length > 1 ? 'share first place' : 'wins'} with ${top[0].score}` : 'no players'}`);
  }

  /**
   * Awards (Phase 3.18): decided here from what the world measured and the final result, once, when the round ends;
   * the rules are in shared/awards.ts. Only a round that ran its course gets any.
   */
  private assignAwards(room: Room, round: Round): void {
    const standings = room.standings;
    if (!standings) return;
    const inf = room.infection;
    const players = standings.map((s) => {
      const st = inf?.stats.get(s.member);
      return { id: s.member.id, name: s.name, score: s.score, out: s.out, rank: s.rank, team: s.team, start: st?.start ?? null, conversions: st?.conversions ?? 0, stats: s.stats };
    });
    const mode = room.settings.mode;
    const winner = room.infectionResult?.winner ?? room.teamResult?.winner ?? null;
    const awards = computeAwards({ mode, outcome: round.outcome ?? 'cancelled', winner, players });
    for (const s of standings) s.awards = awards.get(s.member.id) ?? [];
    if (awards.size) this.log(room, `awards: ${standings.filter((s) => s.awards.length).map((s) => `${s.name} ${s.awards.join('+')}`).join(', ')}`);
  }

  /** `returning` is over: the room's waiting lobby again. */
  private roundReturned(room: Room, round: Round): void {
    if (room.round !== round) return;
    this.toLobby(room, `back to the lobby after round ${round.id}${round.outcome === 'cancelled' ? ' (cancelled)' : ''}`);
    this.broadcast(room);
  }

  private toLobby(room: Room, text: string): void {
    this.closeWorld(room);
    if (this.infectionMode(room)) for (const x of room.members) x.team = null; // roles last one round
    room.phase = 'waiting';
    for (const x of room.members) x.ready = false;
    this.log(room, text);
  }

  /** The world and the round go (their timers with them). */
  private closeWorld(room: Room): void {
    for (const x of room.members) x.player = null;
    room.round?.dispose();
    room.round = null;
    room.standings = null;
    room.teamResult = null;
    room.infection = null;
    room.infectionResult = null;
    room.survivalResult = null;
    room.world?.dispose();
    room.world = null;
  }

  /** The room was empty for the cleanup period: everything in it goes. */
  private close(room: Room): void {
    room.emptyTimer = undefined;
    if (room.phase === 'closed' || room.members.some((x) => x.conn)) return;
    clearTimeout(room.startTimer);
    this.closeWorld(room);
    room.phase = 'closed';
    for (const m of room.members) {
      clearTimeout(m.expiry);
      if (m.session && this.bySession.get(m.session) === m) this.bySession.delete(m.session);
    }
    room.members = [];
    room.host = null;
    this.rooms.delete(room.code);
    this.log(room, `closed (empty for ${Math.round(this.opts.cleanupMs / 1000)} s); ${this.rooms.size} room${this.rooms.size === 1 ? '' : 's'} open`);
  }

  /** Each member gets the room as they see it (their own id included). */
  private broadcast(room: Room): void {
    for (const m of room.members) if (m.conn) m.conn.socket.emit('room:state', this.view(room, m));
  }

  private view(room: Room, viewer: Member): RoomView {
    return {
      code: room.code,
      name: room.settings.name,
      mode: room.settings.mode,
      maxPlayers: room.settings.maxPlayers,
      roundSeconds: room.settings.roundSeconds,
      phase: room.phase,
      hostId: room.host?.id ?? null,
      you: viewer.id,
      soloTesting: this.opts.soloTesting,
      round: room.round ? this.roundView(room, room.round) : null,
      members: room.members.map((x) => {
        const wire = this.lookOf(x);
        const look = sanitizeLook(wire);
        return { id: x.id, name: x.name, species: look.species, body: look.body, look: wire, ready: x.ready, host: x === room.host, connected: !!x.conn, team: x.team };
      }),
    };
  }

  private roundView(room: Room, r: Round): RoundView {
    return {
      id: r.id, state: r.state, seconds: r.seconds, serverNow: Date.now(), goAt: r.goAt, endsAt: r.endsAt, endedAt: r.endedAt,
      outcome: r.outcome, waitingFor: r.waitingFor,
      standings: room.standings?.map((x) => ({ id: x.member.id, name: x.name, look: x.look, score: x.score, out: x.out, rank: x.rank, away: x.away, team: x.team, stats: { ...x.stats }, awards: [...x.awards] })) ?? null,
      teams: room.teamResult ? { scores: { ...room.teamResult.scores }, winner: room.teamResult.winner } : null,
      infection: room.infectionResult ? { ...room.infectionResult, players: room.infectionResult.players.map((p) => ({ ...p })) } : null,
      survival: room.survivalResult ? { ...room.survivalResult } : null,
    };
  }

  // --- Teams (Phase 3.16) ---------------------------------------------------------------------

  private teamMode(room: Room): boolean {
    return MODES[room.settings.mode].rules.teams === 'two-teams';
  }

  // --- Infection (Phase 3.17) -----------------------------------------------------------------

  private infectionMode(room: Room): boolean {
    return MODES[room.settings.mode].rules.teams === 'infection';
  }

  /** Survivors (aliens) and infected (zombies) over the room's members: a dropped page keeps its role for the reconnect window. */
  private infectionCounts(room: Room): InfectionCount {
    let survivors = 0, infected = 0;
    for (const x of room.members) {
      if (x.team === 'aliens') survivors++;
      else if (x.team === 'zombies') infected++;
    }
    return [survivors, infected];
  }

  /**
   * A new Infection round: one connected member (random, not last round's first zombie while another
   * is eligible) is the first zombie, everyone else an alien. The server alone decides.
   */
  private assignRoles(room: Room): void {
    const connected = room.members.filter((x) => x.conn);
    const others = connected.filter((x) => x !== room.lastFirst);
    const pool = others.length ? others : connected.length ? connected : room.members;
    const first = pool[randomInt(pool.length)];
    room.lastFirst = first;
    const stats: InfectionRound['stats'] = new Map();
    for (const x of room.members) {
      x.team = x === first ? 'zombies' : 'aliens';
      stats.set(x, { start: x.team, conversions: 0, convertedAt: 0, by: null });
    }
    room.infection = { first, total: 0, stats };
    this.log(room, `infection: ${first.name} is the first zombie (${room.members.length - 1} survivors)`);
  }

  /** The world converted `victim` (called before anyone is told): the member's role, the statistics, their zombie look. */
  private converted(room: Room, victim: PlayerRecord, by: PlayerRecord, now: number): { look: LookWire; counts: InfectionCount } {
    const m = room.members.find((x) => x.player === victim);
    const zombie = room.members.find((x) => x.player === by);
    if (m && room.infection) {
      m.team = 'zombies';
      room.infection.total++;
      const st = room.infection.stats.get(m);
      if (st) {
        st.convertedAt = now;
        st.by = zombie?.name ?? null;
      }
      if (zombie) {
        const zs = room.infection.stats.get(zombie);
        if (zs) zs.conversions++;
      }
    }
    return { look: m ? this.lookOf(m) : victim.info.look, counts: this.infectionCounts(room) };
  }

  /** Everyone knows about the conversion: with no survivor left the zombies have won (once; the round guards repeats). */
  private afterConversion(room: Room): void {
    const round = room.round;
    this.broadcast(room); // the room's view carries every member's current role (a few hundred bytes, once per conversion)
    if (!round || round.state !== 'active' || this.infectionCounts(room)[0] > 0) return;
    this.log(room, `round ${round.id}: no survivors left`);
    round.complete();
  }

  /**
   * Someone left for good (not a dropped page: that keeps its role). Everyone hears the new counts;
   * with no zombie left the round is aborted (nobody is made zombie silently); with no survivor left the zombies win.
   */
  private afterDeparture(room: Room): void {
    const round = room.round;
    if (!room.infection || !round || room.phase !== 'playing') return;
    if (round.state !== 'loading' && round.state !== 'countdown' && round.state !== 'active') return;
    const counts = this.infectionCounts(room);
    room.world?.announceCounts(counts);
    if (counts[1] === 0) {
      this.log(room, `round ${round.id} aborted: no zombies left`);
      const problem = error('round-aborted');
      for (const x of room.members) x.conn?.socket.emit('room:error', problem);
      round.cancel();
    } else if (counts[0] === 0 && round.state === 'active') {
      this.log(room, `round ${round.id}: no survivors left`);
      round.complete();
    }
  }

  /** The round's result: the winner, the first zombie and every player's starting and final role. */
  private infectionFinished(room: Room, round: Round): void {
    const inf = room.infection!;
    const [survivors, infected] = this.infectionCounts(room);
    const played = Math.max(0, round.endedAt - round.goAt);
    const players: InfectionPlayer[] = [];
    const conversions = inf.total;
    for (const m of room.members) {
      const st = inf.stats.get(m);
      if (!st || !m.team) continue;
      players.push({
        id: m.id, name: m.name, look: this.lookOf(m), start: st.start, end: m.team, conversions: st.conversions,
        aliveMs: st.start === 'zombies' ? 0 : Math.min(played, st.convertedAt ? Math.max(0, st.convertedAt - round.goAt) : played),
        by: st.by, away: !m.conn,
      });
    }
    players.sort((a, b) => (a.end === 'aliens' ? 0 : 1) - (b.end === 'aliens' ? 0 : 1) || b.conversions - a.conversions || b.aliveMs - a.aliveMs || a.name.localeCompare(b.name, undefined, { numeric: true }));
    room.infectionResult = { winner: infectionWinner(survivors), first: inf.first.name, conversions, survivors, infected, players };
    this.log(room, `round ${round.id} ${round.outcome}: ${room.infectionResult.winner === 'aliens' ? 'the aliens survived' : 'the town is infected'} (${survivors} survivors, ${infected} infected, ${conversions} conversions)`);
  }

  /** Members per team: everyone (`connected` false: dropped pages too) except `skip`. */
  private teamSizes(room: Room, connected: boolean, skip: Member | null): Record<TeamId, number> {
    const sizes: Record<TeamId, number> = { aliens: 0, zombies: 0 };
    for (const x of room.members) if (x !== skip && x.team && (!connected || x.conn)) sizes[x.team]++;
    return sizes;
  }

  /**
   * After a mode change: a team mode spreads everyone over both teams in join order (alternately,
   * the smaller team first); Free-for-All has no teams.
   */
  private setTeams(room: Room): void {
    const teams = this.teamMode(room);
    for (const x of room.members) x.team = null;
    if (this.survivalMode(room)) for (const x of room.members) x.team = 'aliens'; // everyone plays the aliens
    if (!teams) return;
    for (const x of room.members) x.team = smallerTeam(this.teamSizes(room, false, x));
  }

  /**
   * The look a member is shown with: in a team mode the saved look of their team's species (or, if
   * the page never sent one, their current look if it is that species, else the species' default);
   * otherwise the look they chose.
   */
  private lookOf(m: Pick<Member, 'room' | 'team' | 'look' | 'looks'>): LookWire {
    if (!m.team) return m.look;
    const species = TEAM_SPECIES[m.team];
    return m.looks[species] ?? (sanitizeLook(m.look).species === species ? m.look : lookToWire(DEFAULT_LOOKS[species]));
  }

  /** The requested nickname, or with the lowest free suffix ("Anna 2", …) if someone in this room has it. */
  private pickName(room: Room, requested: string, self: Member | null): string {
    const taken = new Set<string>();
    for (const x of room.members) if (x !== self) taken.add(nicknameKey(x.name));
    if (!taken.has(nicknameKey(requested))) return requested;
    let n = 2;
    while (taken.has(nicknameKey(withSuffix(requested, n)))) n++;
    return withSuffix(requested, n);
  }

  private log(room: Room, text: string): void {
    console.log(`[room ${room.code}] ${text}`);
  }

  /** Whether a room member holds this id (asked on every new id; rooms are few and small). */
  idInUse(id: number): boolean {
    for (const r of this.rooms.values()) for (const m of r.members) if (m.id === id) return true;
    return false;
  }

  /** Development report of every room's bots (Phase 3.18.3A): GET /__bots, only with DEV_BOTS on. */
  botReport(): { room: string; round: number | null; players: number; bots: number; active: number; running: boolean; states: Record<string, number>; stats: unknown }[] {
    const out = [];
    for (const r of this.rooms.values()) {
      const b = r.world?.bots;
      if (!b) continue;
      out.push({ room: r.code, round: r.round?.id ?? null, players: r.world?.size ?? 0, bots: b.size, active: b.active, running: b.running, states: b.stateCounts(), stats: b.stats });
    }
    return out;
  }

  /** Totals for logs and tests: rooms, members, players in worlds, rounds running and pending timers. */
  stats(): { rooms: number; members: number; playing: number; rounds: number; timers: number } {
    let members = 0, playing = 0, rounds = 0, timers = 0;
    for (const r of this.rooms.values()) {
      members += r.members.length;
      playing += r.world?.size ?? 0;
      if (r.round) rounds++;
      timers += (r.round?.pending ? 1 : 0) + (r.emptyTimer ? 1 : 0) + (r.startTimer ? 1 : 0) + (r.world?.describe().timers ?? 0);
      for (const m of r.members) if (m.expiry) timers++;
    }
    return { rooms: this.rooms.size, members, playing, rounds, timers };
  }
}

function error(code: RoomErrorCode, detail?: string | number): { ok: false; code: RoomErrorCode; message: string } {
  return { ok: false, code, message: roomErrorMessage(code, detail) };
}
