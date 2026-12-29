/**
 * Aliens vs. Zombies multiplayer protocol, shared by the browser client (bundled by
 * Vite) and the Node server (run directly with Node's type stripping).
 * Keep this file free of runtime imports and non-erasable TypeScript syntax.
 *
 * Events
 *   server → client  world:init     WorldInit          once per connection, before anything else
 *                    player:joined  PlayerInfo         another player connected
 *                    player:moved   MovedMessage       relayed movement of another player
 *                    player:left    PlayerId           another player disconnected
 *                    player:swung   SwungMessage       another player swung their axe (Phase 3.0)
 *                    player:ko      KnockoutMessage    someone was tagged (Phase 3.1, to everyone)
 *                    player:respawn RespawnMessage     a knocked-out player is back (Phase 3.1, to everyone)
 *                    world:count    number             connected players (including you)
 *                    powerup:spawned CollectibleMessage a power-up appeared (Phase 3.5, to everyone)
 *                    powerup:taken  TakenMessage       someone collected one (Phase 3.5, to everyone)
 *                    powerup:gone   number[]           these went uncollected (Phase 3.21.10: a Supply Drop's, when its wave ends)
 *                    player:look    LookMessage        another player changed their appearance (Phase 3.8)
 *                    snowman:state  SnowmanMessage     a snowman was knocked over (Phase 3.9.5, to everyone)
 *                    snowball:refilled RefilledMessage someone refilled at a supply point (Phase 3.10, to everyone)
 *                    snowball:thrown ThrownMessage     someone threw a snowball (Phase 3.10, to everyone, thrower included)
 *                    snowball:hit   SnowHitMessage     a snowball hit a player (Phase 3.10, to everyone; player:ko follows)
 *                    snowball:count number             your snowball count, after a refused refill or throw (Phase 3.10)
 *                    room:state     RoomView | null    your room changed (Phase 3.14; null = you are in no room)
 *                    room:host      HostChange         your room has a new host (Phase 3.14)
 *                    room:error     RoomError          a room request without an acknowledgement failed (Phase 3.14)
 *                    ability:used   UsedMessage        someone used their special ability (Phase 3.16, to everyone, user included)
 *                    ability:ready  number             ms until your special is ready, after a refused request (Phase 3.16)
 *                    bots:state     BotsMessage        zombie bots' changed positions (Phase 3.18.3A; world:init carries all of them)
 *                    survival:state SurvivalState      Survival's match state (Phase 3.19.1)
 *                    player:health  HealthMessage      a player's health changed (Survival, Phase 3.19.3; every mode since Phase 3.21.7; to everyone)
 *                    player:knock   KnockMessage       an Energy Pulse pushes a player back (Phase 3.21.7, to everyone; the victim's page moves them)
 *                    zombie:hit     ZombieHitMessage   a player's attack hit a zombie (Survival, Phase 3.19.3, to everyone)
 *                    weapon:shot    ShotMessage        what a Plasma or Arc Blaster shot did (Survival, Phase 3.21.8, to everyone)
 *                    upgrade:state  UpgradeState       your upgrade levels and cards (Survival, Phase 3.19.6, to you only)
 *                    crate:spawned  CrateMessage       a mystery crate appeared (Survival, Phase 3.21.11, shared/crates.ts; to everyone, like the next three)
 *                    crate:opening  CrateOpeningMessage someone is opening it (player 0: they stopped; it is closed again)
 *                    crate:opened   CrateOpenedMessage it is open: who, and what was in it
 *                    crate:gone     number[]           these went unopened (the wave is over)
 *   client → server  player:move    MoveMessage        your movement, ~15 Hz while moving
 *                    player:swing   SwingPayload       you swung your axe (your swing counter) or puffed the Flame Blaster
 *                    powerup:collect number            you touched this collectible (its id)
 *                    player:look    LookWire           your new appearance (Phase 3.8)
 *                    snowman:hit    number             you clicked this snowman (its id; Phase 3.9.5)
 *                    snowball:refill number            refill at this supply point (its id; Phase 3.10)
 *                    snowball:throw ThrowPayload       you threw a snowball (Phase 3.10)
 *                    room:create    settings, ack      create a room and enter its lobby as host (Phase 3.14)
 *                    room:join      code, ack          join a room by its code
 *                    room:leave     ack                leave your room (back to the mode selection)
 *                    room:ready     boolean, ack       you are (not) ready
 *                    room:settings  partial settings, ack  host: change mode, capacity, round length, name
 *                    room:start     { solo? }, ack     host: start the game
 *                    room:end       ack                host: everyone back to the room's lobby (from the results: Return
 *                                                       to Lobby; before or during a round: the round is cancelled)
 *                    round:loaded   number             your page shows round `id`'s world (Phase 3.15): the countdown waits for it
 *                    round:end      ack                host: end the active round now, with results (Phase 3.15)
 *                    round:rematch  ack                host, from the results: Play Again (a new round, same room)
 *                    room:team      TeamChoice, ack    your team in a team mode's lobby: aliens, zombies or auto (Phase 3.16)
 *                    room:balance   ack                host: even out the teams (Phase 3.16)
 *                    room:weapon    WeaponId, ack      your weapon for the next Survival match (Phase 3.21.8; not during a match)
 *                    ability:special SpecialPayload    you pressed Q (Phase 3.16): [counter, x, y, z] (the Teleport destination)
 *                    upgrade:pick   PickPayload, ack   you chose an upgrade card (Survival, Phase 3.19.6): [wave, upgrade id]
 *                    crate:open     number, ack        you want to open this mystery crate (Survival, Phase 3.21.11); the server says what is in it
 *   Every room request is answered through its acknowledgement (RoomReply); a request sent without
 *   one gets room:error on failure. The new state itself always arrives as room:state.
 *
 * Movement travels as small tuples to keep the per-message JSON short.
 *
 * Nicknames (Phase 3.4): the page connects only after the player presses Play, sending the
 * requested nickname in the handshake (`auth.name`). The server validates and normalises it
 * (shared/nickname.ts), makes it unique ("Anna 2") and puts the final name in `PlayerInfo.name`;
 * an unacceptable name is refused with the connect error "bad-name" before the player exists.
 *
 * Knockout game (Phase 3.1): the server alone decides tags, scores and respawns. Clients
 * only report their position and their swings; a tag is checked on the server at the
 * swing's impact moment against the latest positions. Times are sent as "ms from now",
 * so client and server clocks never need to agree.
 *
 * Power-ups (Phase 3.5, parameters in shared/powerups.ts): the server places the collectibles,
 * accepts or ignores each pickup (first valid request wins), picks the Mystery Box reward and
 * keeps every ability's end time. Clients animate collectibles locally and ask to collect when
 * their character overlaps one. Ability times travel as "ms left", like the knockout timers;
 * clients let them run out on their own, so no expiry messages are needed. Abilities end
 * when a player is tagged.
 *
 * Flame Blaster (Phase 3.6): while a player has it, their `player:swing` is shown as a magical
 * flame puff instead of an axe swing (everyone knows who has it from the ability timers). The
 * server relays it the same way.
 *
 * Flame tags (Phase 3.6.1): the puff tags like the axe, with a longer, narrower reach that grows
 * with the visible flame (POWERUPS.flame). The server checks it every few ms while the flame is
 * on, at most one tag per click. The server doesn't know the map, so the sender adds how far the
 * flame gets before a wall ([swing, reach]); the server never lets it exceed the flame's range.
 *
 * Appearance (Phase 3.8): only identifiers from shared/cosmetics.ts travel, never geometry or
 * textures: six short strings, one per slot ([body, hat, glasses, face, clothing, back]). The page
 * sends its appearance in the handshake (`auth.look`) and on Apply (`player:look`). The server
 * checks every identifier against the registry (anything unknown or oversized is rejected), keeps
 * the latest one per player, includes it in PlayerInfo for late joiners, and relays changes at most
 * once per LOOK_MIN_INTERVAL_MS (faster changes are merged: only the newest is sent, a moment later).
 * Appearance never affects collisions or gameplay.
 *
 * Snowmen (Phase 3.9.5, shared/snowmen.ts): a click sends `snowman:hit`; the server accepts it while
 * that snowman stands and the player is near it, and tells everyone when it fell ([id, ms ago]).
 * Active snowmen travel in world:init for late joiners. Purely decorative: no score.
 *
 * Snowballs (Phase 3.10, shared/snowballs.ts): every player's count is server state (PlayerInfo.snow,
 * kept over a reconnect, emptied by a knockout). `snowball:refill` near a supply point fills it up;
 * `snowball:throw` [counter, yaw, stop] spends one. The server flies the snowball itself along the
 * shared arc from the thrower's last reported position and tags the first taggable player it meets
 * (knockout, scores and respawn exactly like the axe). `stop` is how far the thrower's page says the
 * snowball gets before a wall or the ground: the server doesn't know the map, so it only caps it at the
 * range. Everyone draws the flight from snowball:thrown; misses end on their own at `stop`. Anything
 * invalid, too fast, out of reach or without snowballs is ignored; a refused throw or refill is answered
 * with the sender's real count (snowball:count) so its page never drifts.
 *
 * Rounds (Phase 3.15, shared/rounds.ts, server/round.ts): a playing room's state carries its round
 * (RoomView.round): id, state (loading, countdown, active, results, returning), length, server
 * timestamps for the start and end, how it ended, and the final standings. It is sent with every
 * transition only, never as a ticking clock: pages count down from the timestamps themselves. Each
 * round has its own world (a new world:init at every start and rematch), and outside the active
 * state that world ignores movement and every gameplay action, so nothing scores before GO or after
 * the end.
 *
 * Teams and species abilities (Phase 3.16, shared/abilities.ts): in Aliens vs. Zombies every member
 * has a team (RoomMemberView.team, chosen in the lobby; PlayerInfo.team in the game), and the team
 * decides the species: the server uses the player's saved look of that species (sent once in the
 * handshake as `looks`, kept up to date by player:look). Left click is the team's primary ability,
 * sent as player:swing like the axe (the server knows which ability it is and its reach, timing and
 * cooldown); Q is the special, ability:special. The server accepts a special only during the active
 * round, for a player in play whose cooldown is over (server clock), and tells everyone with
 * ability:used, which carries the user's new cooldown; a refusal is answered with ability:ready so the
 * page's cooldown never drifts. Team mates can't tag each other (axe, abilities, flame and snowballs
 * alike). Team totals travel with every player:ko (and in world:init); the final ones in the round's
 * results (RoundView.teams).
 *
 * Rooms (Phase 3.14, shared/rooms.ts, server/rooms.ts): the page connects when the player leaves
 * the character screen and starts in no room (room:state null). Creating or joining a room puts it
 * in that room's lobby; when the room's game starts, the server sends world:init and from then on
 * every gameplay event above is scoped to that room's world: the server keeps one world per playing
 * room, and gameplay messages from a player only ever reach their own room. Host privileges, room
 * membership and capacity are server state; a client's word is never taken for them. A page that
 * drops and reconnects within the reconnect window (same `session`) is put back into its room, and
 * into its game with its scores if the game is still running.
 */

import type { SpecialId, SpecialPayload } from './abilities.ts';
import type { LookWire } from './cosmetics.ts';
import type { TeamId } from './modes.ts';
import type { AbilityKind, AbilityTimes, CollectibleKind } from './powerups.ts';
import type { HostChange, RoomError, RoomReply, RoomSettings, RoomView, TeamChoice } from './rooms.ts';

import type { BotsMessage } from './bots.ts';
import type { HealthMessage, PausedMessage, PauseReply, SurvivalState, ZombieHitMessage } from './survival.ts';
import type { PickReply, UpgradeState } from './upgrades.ts';
import type { ShotMessage, WeaponId } from './weapons.ts';
import type { BoostTimes, CrateMessage, CrateOpenedMessage, CrateOpeningMessage, CrateReply } from './crates.ts';

export type PlayerId = number;

/**
 * Client → server movement: sequence, position (m), facing yaw (rad), horizontal velocity (m/s),
 * vertical velocity (m/s; Phase 3.2: non-zero exactly while in the air, 0 on the ground).
 * The 7-number form without `vy` (older clients, test bots) is still accepted as "on the ground".
 */
export type MoveMessage = [seq: number, x: number, y: number, z: number, yaw: number, vx: number, vz: number, vy: number];

/** Server → other clients: the validated MoveMessage prefixed with the sender's server-assigned id. */
export type MovedMessage = [id: PlayerId, seq: number, x: number, y: number, z: number, yaw: number, vx: number, vz: number, vy: number];

/**
 * Client → server swing: the swing counter, or with the Flame Blaster [counter, reach]: metres
 * from the player's centre to the first wall along the flame (at most the flame's range). Survival's Plasma and Arc Blasters (Phase
 * 3.21.8) add the exact aim: [counter, reach, yaw].
 */
export type SwingPayload = number | [swing: number, reach: number] | [swing: number, reach: number, yaw: number];

/** Server → other clients: [sender's server-assigned id, sender's swing counter]. */
export type SwungMessage = [id: PlayerId, swing: number];

/**
 * [victim id, tagger id, tagger's knockouts, victim's times knocked out, ms until the victim respawns],
 * and in team modes (Phase 3.16) the team totals after this knockout: [..., aliens, zombies].
 */
export type KnockoutMessage =
  | [victim: PlayerId, by: PlayerId, byKnockouts: number, victimKnockedOut: number, respawnMs: number]
  | [victim: PlayerId, by: PlayerId, byKnockouts: number, victimKnockedOut: number, respawnMs: number, aliens: number, zombies: number];

/**
 * An Energy Pulse pushes player `id` back (Phase 3.21.7, Aliens vs. Zombies): [id, dx, dz (the unit direction, away from the attacker),
 * distance (m), duration (ms)]. The server decides whether, which way and how far; the victim's own page carries it out smoothly
 * and stops at walls (it alone knows the map) and its movement reaches everyone else through the usual player:moved. There is
 * never more than one shove at a time on a player: the server sends none while one is still running.
 */
export type KnockMessage = [id: PlayerId, dx: number, dz: number, distance: number, durationMs: number];

/** [id, x, y, z, yaw, ms of spawn protection left]. */
export type RespawnMessage = [id: PlayerId, x: number, y: number, z: number, yaw: number, protectMs: number];

export interface PlayerInfo {
  id: PlayerId;
  /** Display name: the player's nickname as accepted by the server (Phase 3.4). Not an identifier. */
  name: string;
  /** Appearance (Phase 3.8): cosmetic identifiers, one per slot (shared/cosmetics.ts). */
  look: LookWire;
  /** Last accepted sequence number (-1 before the first update). */
  seq: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  /** Vertical velocity (m/s); non-zero while jumping. */
  vy: number;
  /** Last accepted axe-swing counter (-1 before the first swing). Only used to ignore duplicates. */
  swing: number;
  /** Knockouts scored (Phase 3.1). */
  ko: number;
  /** Times knocked out (Phase 3.1). */
  out: number;
  /** ms until this knocked-out player respawns; 0 = in play. */
  down: number;
  /** ms of spawn protection left; 0 = none. */
  protect: number;
  /** ms left of each power-up ability: [speed, jump, shield, flame] (Phase 3.5/3.6); 0 = not active. */
  abilities: AbilityTimes;
  /** Snowballs carried (Phase 3.10); missing from older servers (= 0). */
  snow?: number;
  /** Team modes (Phase 3.16): the player's team; null or missing in Free-for-All. */
  team?: TeamId | null;
  /** Survival (Phase 3.21.8): the weapon they play this match with (missing elsewhere and from older servers: the Energy Pulse). */
  weapon?: WeaponId;
  /** ms until the player's special ability is ready (0 = ready); in every mode since Phase 3.16.5 (team modes only before). */
  special?: number;
  /** Health left (shared/combat.ts, shared/survival.ts): every mode since Phase 3.21.7 (Survival only before); missing from older servers. */
  hp?: number;
}

/**
 * Someone used their special ability (Phase 3.16): [player id, ability, x, y, z (where it happens: the
 * Teleport destination, the Stomp's centre), ms until that player can use it again, ox, oy, oz (where
 * the player was: the Teleport's start; the same as x, y, z for the Stomp)].
 */
export type UsedMessage = [id: PlayerId, special: SpecialId, x: number, y: number, z: number, readyInMs: number, ox: number, oy: number, oz: number];

/** [player id, their new appearance] (Phase 3.8). */
export type LookMessage = [id: PlayerId, look: LookWire];

/** A power-up lying in the town: [id, kind, x, y, z]; y = height of what it rests on (Phase 3.5). */
export type CollectibleMessage = [id: number, kind: CollectibleKind, x: number, y: number, z: number];

/**
 * A power-up was collected: [collectible id, player id, ability granted (a Mystery Box's reward
 * is already resolved), ms the ability lasts from now]. Survival's Full Health pickup (Phase 3.19.3) is
 * 'health' with 0 ms: it restores the taker's health at once (player:health follows).
 */
export type TakenMessage = [id: number, by: PlayerId, ability: AbilityKind | 'health', durationMs: number];

/** A snowman was knocked over `elapsedMs` ago (Phase 3.9.5): [snowman id, elapsed ms]. */
export type SnowmanMessage = [id: number, elapsedMs: number];

/**
 * Client → server throw (Phase 3.10): [throw counter (only used to ignore duplicates), aim yaw
 * (rad, the horizontal direction of the throw), metres along the path before a wall or the ground].
 */
export type ThrowPayload = [seq: number, yaw: number, stop: number];

/**
 * A snowball is flying (Phase 3.10): [snowball id, thrower id, thrower's throw counter, path origin
 * x, y, z (the thrower's feet), yaw, stop (m), snowballs the thrower has left, ms since the throw].
 */
export type ThrownMessage = [id: number, by: PlayerId, seq: number, x: number, y: number, z: number, yaw: number, stop: number, left: number, elapsedMs: number];

/** Snowball `id` hit player `victim` at (x, y, z) (Phase 3.10). A player:ko for the victim follows. */
export type SnowHitMessage = [id: number, victim: PlayerId, x: number, y: number, z: number];

/** Player `id` refilled at supply point `supply` and now carries `count` snowballs (Phase 3.10). */
export type RefilledMessage = [id: PlayerId, supply: number, count: number];

/**
 * Radar ping (Phase 3.16.7): an opponent's accepted offensive action (a primary ability, a Flame
 * Blaster puff, a Zombie Stomp or a snowball throw, hit or miss) happened at (x, z), `ageMs` ago:
 * [player id, x, z, ms since the action]. Sent by the server only to the actor's opponents, in the
 * actor's world; the position is the server's own last accepted one for the actor, never the client's word.
 * Movement-only abilities (Teleport) never produce one.
 */
export type RadarMessage = [id: PlayerId, x: number, z: number, ageMs: number];

/** How long a radar ping stays on the map (ms). */
export const RADAR_REVEAL_MS = 3000;

export interface WorldInit {
  you: PlayerInfo;
  /** Everyone else currently connected. */
  players: PlayerInfo[];
  count: number;
  /** Power-ups currently lying in the town (Phase 3.5). */
  powerups: CollectibleMessage[];
  /** The Flame Blaster's tagging reach in m (Phase 3.6.1; the server may override the default). */
  flameRange: number;
  /** Snowmen in the middle of a collapse/rebuild (Phase 3.9.5); missing from older servers. */
  snowmen?: SnowmanMessage[];
  /** Snowballs in flight right now (Phase 3.10); missing from older servers. */
  snowballs?: ThrownMessage[];
  /** Team modes (Phase 3.16): the team totals so far, [aliens, zombies]; missing in Free-for-All. */
  teamScores?: [aliens: number, zombies: number];
  /** Radar pings (Phase 3.16.7) of this player's opponents that are still showing (a reconnect keeps them); missing from older servers. */
  radar?: RadarMessage[];
  /** Zombie bots (Phase 3.18.3A): every bot in this world right now (a full snapshot, see BotsMessage); missing without bots. */
  bots?: BotsMessage;
  /** Survival: the match as it stands (wave, zombies left, who is alive). */
  survival?: SurvivalState;
  /** Survival (Phase 3.19.6): your upgrade levels and the cards on offer, if any (a reconnect gets them back). */
  upgrades?: UpgradeState;
  /** Your maximum health: Vitality included in Survival (Phase 3.19.8), the species' own in Aliens vs. Zombies, 100 in Free-for-All (Phase 3.21.7); missing from older servers. */
  maxHp?: number;
  /** Survival (Phase 3.21.11): the mystery crates in the town, and the ms left of your crate boosts (damage, speed, rapid fire). */
  crates?: CrateMessage[];
  boosts?: BoostTimes;
}

/** Sent in the Socket.IO handshake (`auth`). Neither field is trusted as an identity. */
export interface HandshakeAuth {
  /** Random per-page key: lets the server drop this page's previous, half-dead connection. */
  session?: string;
  /** Position to resume at after a reconnect: [x, y, z, yaw]. */
  resume?: [number, number, number, number];
  /** Requested nickname (Phase 3.4); required. The server decides the final name. */
  name?: string;
  /** Appearance (Phase 3.8). Missing or invalid: the server uses the default alien. Phase 3.12 adds the species (an 11-field LookWire; the 6-field Phase 3.8 form is still accepted, as an alien). */
  look?: LookWire;
  /**
   * The player's saved look of each species, [alien, zombie] (Phase 3.16): a team mode shows the look of
   * the team's species without changing the other one. Missing or invalid: that species' look is the
   * player's `look` if it is of that species, otherwise the species' default.
   */
  looks?: [alien: LookWire, zombie: LookWire];
  /** The weapon last chosen on this page (Phase 3.21.8), for the next Survival room it joins. Missing or unknown: the Energy Pulse. */
  weapon?: string;
  /**
   * Development and tests only (Phase 3.14): go straight into the running Free-for-All game of room
   * `quick` (created if needed; '' = room TESTS), skipping the lobby. Ignored unless the server runs
   * with solo testing on (SOLO_TESTING=1, on by default with --dev); refused with room:error otherwise.
   */
  quick?: string;
}

/** Callback of a room request. */
export type RoomAck = (reply: RoomReply) => void;

export interface ServerToClientEvents {
  'world:init': (msg: WorldInit) => void;
  'player:joined': (player: PlayerInfo) => void;
  'player:moved': (msg: MovedMessage) => void;
  'player:left': (id: PlayerId) => void;
  'player:swung': (msg: SwungMessage) => void;
  'player:ko': (msg: KnockoutMessage) => void;
  'player:respawn': (msg: RespawnMessage) => void;
  'world:count': (count: number) => void;
  'powerup:spawned': (msg: CollectibleMessage) => void;
  'powerup:taken': (msg: TakenMessage) => void;
  'powerup:gone': (ids: number[]) => void;
  'player:look': (msg: LookMessage) => void;
  'snowman:state': (msg: SnowmanMessage) => void;
  'snowball:refilled': (msg: RefilledMessage) => void;
  'snowball:thrown': (msg: ThrownMessage) => void;
  'snowball:hit': (msg: SnowHitMessage) => void;
  'snowball:count': (count: number) => void;
  'room:state': (room: RoomView | null) => void;
  'room:host': (change: HostChange) => void;
  'room:error': (error: RoomError) => void;
  'ability:used': (msg: UsedMessage) => void;
  'ability:ready': (readyInMs: number) => void;
  'radar:ping': (msg: RadarMessage) => void;
  /** Zombie bots (Phase 3.18.3A): what changed since the last snapshot (about 10 per second while any bot moves), or every bot. */
  'bots:state': (msg: BotsMessage) => void;
  'survival:state': (msg: SurvivalState) => void;
  'player:health': (msg: HealthMessage) => void;
  'player:knock': (msg: KnockMessage) => void;
  'zombie:hit': (msg: ZombieHitMessage) => void;
  'weapon:shot': (msg: ShotMessage) => void;
  /** Solo Survival pause (Phase 3.20.1): to the paused player's page only. */
  'world:paused': (msg: PausedMessage) => void;
  /** Survival between-wave upgrades (Phase 3.19.6): to the player's own page only. */
  'upgrade:state': (msg: UpgradeState) => void;
  /** Survival's mystery crates (Phase 3.21.11). */
  'crate:spawned': (msg: CrateMessage) => void;
  'crate:opening': (msg: CrateOpeningMessage) => void;
  'crate:opened': (msg: CrateOpenedMessage) => void;
  'crate:gone': (ids: number[]) => void;
}

export interface ClientToServerEvents {
  'player:move': (msg: MoveMessage) => void;
  'player:swing': (swing: SwingPayload) => void;
  'powerup:collect': (id: number) => void;
  'player:look': (look: LookWire) => void;
  'snowman:hit': (id: number) => void;
  'snowball:refill': (id: number) => void;
  'snowball:throw': (msg: ThrowPayload) => void;
  'room:create': (settings: Partial<RoomSettings>, ack: RoomAck) => void;
  'room:join': (code: string, ack: RoomAck) => void;
  'room:leave': (ack: RoomAck) => void;
  'room:ready': (ready: boolean, ack: RoomAck) => void;
  'room:settings': (settings: Partial<RoomSettings>, ack: RoomAck) => void;
  'room:start': (options: { solo?: boolean }, ack: RoomAck) => void;
  'room:end': (ack: RoomAck) => void;
  'round:loaded': (id: number) => void;
  'round:end': (ack: RoomAck) => void;
  'round:rematch': (ack: RoomAck) => void;
  'room:team': (choice: TeamChoice, ack: RoomAck) => void;
  'room:weapon': (weapon: WeaponId, ack: RoomAck) => void;
  'room:balance': (ack: RoomAck) => void;
  'ability:special': (msg: SpecialPayload) => void;
  /** Solo Survival pause (Phase 3.20.1): true pauses, false resumes; the server decides whether the room qualifies. */
  'game:pause': (paused: boolean, ack: (reply: PauseReply) => void) => void;
  /** Survival between-wave upgrades (Phase 3.19.6): [wave, upgrade id]; the server checks it was offered and not yet picked. */
  'upgrade:pick': (pick: unknown, ack: (reply: PickReply) => void) => void;
  /** Survival's mystery crates (Phase 3.21.11): open this one (its id); answered at once, the reward comes with crate:opened. */
  'crate:open': (id: number, ack: (reply: CrateReply) => void) => void;
}

// --- Tuning shared by both sides -------------------------------------------

/** Movement updates per second while moving. */
export const SEND_RATE_HZ = 15;
/** Server-side flood limit: sustained messages/second and burst size per player. */
export const MAX_MOVES_PER_SECOND = 25;
export const MOVE_BURST = 30;
/** Axe swing (Phase 3.0): animation length and the minimum time between swing starts (ms). */
export const SWING_DURATION_MS = 420;
export const SWING_COOLDOWN_MS = 400;
/**
 * The server drops swings closer together than this. Lower than the cooldown because network
 * jitter can bunch two correctly spaced swings together on arrival.
 */
export const SWING_MIN_INTERVAL_MS = SWING_COOLDOWN_MS / 2;
/** Knockout game (Phase 3.1). */
/** The swing's chop lands this long after it starts (u = 0.5 of the animation); the tag is checked then. */
export const SWING_IMPACT_MS = SWING_DURATION_MS / 2;
/** Tag reach (m, centre to centre) and half-angle of the cone in front of the swinger. */
export const TAG_RANGE = 1.7;
export const TAG_HALF_ANGLE = (75 * Math.PI) / 180;
/** Tagged players sit out this long, then respawn with this much protection. */
export const RESPAWN_MS = 3000;
export const SPAWN_PROTECTION_MS = 2000;

/** Generous sanity limits; the walkable town is roughly ±108 m. */
export const WORLD_LIMIT_XZ = 150;
export const WORLD_MIN_Y = -20;
export const WORLD_MAX_Y = 60;
/** Horizontal speed limit (sprinting is 6.5 m/s, 8.8 m/s boosted) and vertical speed limit (a jump starts
 * at 6.5 m/s, a Super Jump at 12.9 m/s; a Super Jump off the highest roof lands at about 19 m/s). */
export const MAX_SPEED = 12;
export const MAX_VERTICAL_SPEED = 25;

/** Walkable spawn spots around the original single-player spawn (0, 12), facing up the street. */
export const SPAWN_POINTS: readonly { x: number; z: number; yaw: number }[] = [
  { x: 0, z: 12, yaw: Math.PI },
  { x: 1.6, z: 12.6, yaw: Math.PI },
  { x: -1.6, z: 12.6, yaw: Math.PI },
  { x: 0.8, z: 14.2, yaw: Math.PI },
  { x: -0.8, z: 14.2, yaw: Math.PI },
  { x: 2.4, z: 14.6, yaw: Math.PI },
  { x: -2.4, z: 14.6, yaw: Math.PI },
  { x: 0, z: 16, yaw: Math.PI },
];

// --- Validation (used by the server on every incoming payload) -------------

const TWO_PI = Math.PI * 2;

export function wrapAngle(a: number): number {
  return a - TWO_PI * Math.floor((a + Math.PI) / TWO_PI);
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function inWorld(x: number, y: number, z: number): boolean {
  return Math.abs(x) <= WORLD_LIMIT_XZ && Math.abs(z) <= WORLD_LIMIT_XZ && y >= WORLD_MIN_Y && y <= WORLD_MAX_Y;
}

/** Returns a sanitised copy of a `player:move` payload, or null if it is malformed. */
export function parseMove(payload: unknown): MoveMessage | null {
  if (!Array.isArray(payload) || (payload.length !== 7 && payload.length !== 8)) return null;
  const [seq, x, y, z, yaw, vx, vz, vy = 0] = payload as unknown[];
  if (!finite(seq) || !finite(x) || !finite(y) || !finite(z) || !finite(yaw) || !finite(vx) || !finite(vz) || !finite(vy)) return null;
  if (!Number.isInteger(seq) || seq < 0 || seq > 0x7fffffff) return null;
  if (!inWorld(x, y, z)) return null;
  if (Math.abs(yaw) > 1000) return null;
  if (Math.hypot(vx, vz) > MAX_SPEED || Math.abs(vy) > MAX_VERTICAL_SPEED) return null;
  return [seq, x, y, z, wrapAngle(yaw), vx, vz, vy];
}

const swingCounter = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0x7fffffff;

/**
 * Validates a `player:swing` payload: [swing counter, wall reach in m, or -1 if not sent, aim or null if not sent], or null.
 * The reach is only clamped to be non-negative; the server caps it at the flame's range.
 */
export function parseSwing(payload: unknown): [swing: number, reach: number, yaw: number | null] | null {
  if (swingCounter(payload)) return [payload, -1, null];
  if (!Array.isArray(payload) || (payload.length !== 2 && payload.length !== 3)) return null;
  const [swing, reach, yaw = null] = payload as unknown[];
  if (!swingCounter(swing) || !finite(reach)) return null;
  if (yaw !== null && (!finite(yaw) || Math.abs(yaw) > 1000)) return null;
  return [swing, Math.max(0, reach), yaw === null ? null : wrapAngle(yaw)];
}

/** Validates the optional resume position from the handshake. */
export function parseResume(value: unknown): [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const [x, y, z, yaw] = value as unknown[];
  if (!finite(x) || !finite(y) || !finite(z) || !finite(yaw) || !inWorld(x, y, z) || Math.abs(yaw) > 1000) return null;
  return [x, y, z, wrapAngle(yaw)];
}

export function parseSession(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;
}
