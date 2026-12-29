/**
 * One room's game world (Phase 3.14): the knockout game, power-ups, snowmen and snowballs of
 * Phases 3.1–3.10, unchanged in their rules, but with all state belonging to one room. Every
 * playing room has its own GameWorld; the server process, the Socket.IO server and all
 * configuration are shared. Messages go only to the sockets in this world's channel, and every
 * check (tags, pickups, hits) looks only at this world's players, so nothing crosses rooms.
 *
 * The world knows nothing about lobbies: server/rooms.ts adds and removes players (on start, join,
 * leave, disconnect) and calls dispose() when the room's game ends or the room closes.
 *
 * Rounds (Phase 3.15): every round gets a fresh world (scores, power-ups, snowmen, snowballs and
 * reconnect reservations all start empty). The round controller switches play on and off: while
 * play is off (loading, countdown, results) the world ignores movement and every gameplay action,
 * and switching it off cancels whatever could still score (flames, snowballs in flight, an axe
 * swing about to land). Appearance changes are always relayed.
 *
 * Teams (Phase 3.16): in a team mode every player has a team (from the room). Team mates can't tag
 * each other, whatever the means (primary ability, Flame Blaster, snowball, Zombie Stomp); every
 * knockout adds to the tagger's team total, which stays even if that player leaves. The primary
 * ability (left click) and the special (Q) come from the team (shared/abilities.ts); the special's
 * cooldown is server time, kept over a reconnect like the power-up timers.
 */
import type { Server, Socket } from 'socket.io';
import { abilitiesFor, botSpeedFactor, parseSpecial, primaryRange, PRIMARIES, PULSE_WALL_SLACK, SPECIALS, STOMP, TEAM_SPECIES, TELEPORT, type PrimaryId, type SpecialId } from '../shared/abilities.ts';
import { maxHealthFor, playerKnockback, primaryDamageFor, withCombat, zombieKnockback, type CombatOverrides, type CombatSpecies, type CombatTuning } from '../shared/combat.ts';
import { LOOK_MIN_INTERVAL_MS, parseLook, type LookWire } from '../shared/cosmetics.ts';
import type { ModeDefinition, TeamId } from '../shared/modes.ts';
import { POWERUP_POINTS } from '../shared/powerup-points.ts';
import {
  ABILITY_INDEX,
  ABILITY_KINDS,
  COLLECTIBLES,
  COLLECTIBLE_KINDS,
  POWERUPS,
  flameFront,
  parseCollect,
  type AbilityKind,
  type AbilityTimes,
  type CollectibleKind,
} from '../shared/powerups.ts';
import {
  MAX_MOVES_PER_SECOND,
  MOVE_BURST,
  RESPAWN_MS,
  SPAWN_POINTS,
  SPAWN_PROTECTION_MS,
  SWING_IMPACT_MS,
  SWING_MIN_INTERVAL_MS,
  TAG_HALF_ANGLE,
  TAG_RANGE,
  parseMove,
  parseSwing,
  wrapAngle,
  type ClientToServerEvents,
  type CollectibleMessage,
  type KnockMessage,
  type KnockoutMessage,
  type LookMessage,
  type MovedMessage,
  type PlayerId,
  type PlayerInfo,
  type RefilledMessage,
  type RespawnMessage,
  type ServerToClientEvents,
  type SnowHitMessage,
  type SnowmanMessage,
  type RadarMessage,
  RADAR_REVEAL_MS,
  type SwungMessage,
  type TakenMessage,
  type ThrownMessage,
  type UsedMessage,
} from '../shared/protocol.ts';
import { RESPAWN_POINTS } from '../shared/respawn-points.ts';
import { SPAWN_POINTS as TOWN_SPAWNS } from '../shared/protocol.ts';
import { AREA_CELL, DISTANCE_BURST, EMPTY_STATS, MOVE_JUMP, MOVE_SPEED_CAP, type PlayerStats } from '../shared/awards.ts';
import { SNOWBALL_POINTS } from '../shared/snowball-points.ts';
import { SNOWBALLS, SNOWBALL_MAX_FLIGHT_S, parseSupplyId, parseThrow, snowballHeight, snowballSweep } from '../shared/snowballs.ts';
import { SNOWMAN, SNOWMAN_CYCLE_MS, SNOWMAN_SPOTS, parseSnowmanId } from '../shared/snowmen.ts';
import { BOT_TUNING } from '../shared/bots.ts';
import { BOSS_WIRE, HIT_CRIT, HIT_FROST, HIT_GOLD, HIT_SHOCK, withTuning, type HealthCause, type HealthMessage, type PausedMessage, type PauseReply, type SurvivalOverrides, type SurvivalResult, type SurvivalTuning, type ZombieHitMessage } from '../shared/survival.ts';
import {
  NO_MODS, availableUpgrades, chainDamage, damageTaken, fitsWeapon, levelOf, parsePick, rollOffer, upgradeMods, upgradedCooldownMs, upgradedDamage, upgradedHalfAngle, upgradedIntervalMs,
  upgradedKnockback, upgradedMaxHealth, upgradedRange, withCooldownFactor,
  UPGRADES, UPGRADE_DEFS, UPGRADE_IDS, type PickReply, type UpgradeId, type UpgradeLevels, type UpgradeMods, type UpgradeOffer, type UpgradePick, type UpgradeState, type UpgradeTestTuning,
} from '../shared/upgrades.ts';
import { attackDistance, cadenceDue, chainTargets, DEFAULT_WEAPON, SHOT_EXTRA, SHOT_THROUGH, WEAPON_IDS, weaponOf, type ChainBody, type ShotMessage, type WeaponDef, type WeaponId } from '../shared/weapons.ts';
import { eventCooldownFactor, supplyKinds, WAVE_EVENTS } from '../shared/events.ts';
import {
  BOOST_IDS, BOOST_INDEX, boostMs, CRATES, CRATE_REWARD_DEFS, nearCrate, parseCrateOpen, rapidFactor, rollReward,
  type BoostTimes, type CrateMessage, type CrateOpenedMessage, type CrateReply, type CrateRewardId,
} from '../shared/crates.ts';
import type { SurvivalDirector, SurvivalHost } from './survival.ts'; // the class arrives through WorldConfig.survival, only when Survival is possible
import type { BotHost, BotManager, BotTarget, BotView } from './bots.ts'; // the class itself arrives through WorldConfig.botManager, only when bots are on

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents>;
export type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

/** Server-wide gameplay configuration (environment variables), the same for every room. */
export interface WorldConfig {
  /** Power-ups lying in the town at once (MAX_POWERUPS). */
  maxPowerups: number;
  /** Testing aid (POWERUP_KINDS): only these collectible kinds appear; empty = all. */
  onlyKinds: readonly CollectibleKind[];
  /** Flame Blaster tagging reach (FLAME_RANGE), sent to clients so the visible flame matches. */
  flameRange: number;
  /** Development and tests (DEV_BOTS, only with solo testing): zombie bots in every round's town (Phase 3.18.3A); 0 = none, the normal game. */
  bots: number;
  /** The BotManager class, supplied by the server only when `bots` > 0 (so the normal game never loads the bots' code or navigation tables). */
  botManager?: typeof BotManager;
  /** Survival (Phase 3.19.1): the director class, supplied with `botManager` once the server has loaded them (never in a plain server's startup). */
  survival?: { director: typeof SurvivalDirector; tuning?: SurvivalOverrides & UpgradeTestTuning };
  /** Development and tests (COMBAT_TUNING, never in production): overrides of the health, damage and knockback numbers (shared/combat.ts). */
  combat?: CombatOverrides;
}

/** A player entering the world, as the room knows them (name already unique within the room). */
export interface Entrant {
  id: PlayerId;
  name: string;
  session: string | null;
  look: LookWire;
  socket: GameSocket;
  /** Position to continue from (a page reconnecting during the game), or null for a spawn point. */
  resume: [number, number, number, number] | null;
  /** Team modes (Phase 3.16): the player's team; null in Free-for-All. */
  team: TeamId | null;
  /** The weapon chosen in the lobby (Phase 3.21.8); only a Survival world uses it. */
  weapon?: WeaponId;
}

export interface PlayerRecord {
  info: PlayerInfo;
  session: string | null;
  socket: GameSocket;
  tokens: number;
  tokensAt: number;
  dropped: number;
  /** When the last swing was accepted (ms). */
  swingAt: number;
  /** Knockout game: when a knocked-out player respawns (ms, 0 = in play) and protection end (ms). */
  respawnAt: number;
  protectUntil: number;
  respawnTimer: ReturnType<typeof setTimeout> | undefined;
  /** Power-ups (Phase 3.5): when each ability ends (ms; [speed, jump, shield, flame]; 0 = not active). */
  abilityUntil: AbilityTimes;
  /**
   * Flame Blaster flame (Phase 3.6.1): when the current flame started growing and when it goes
   * out (ms), the latest click's wall reach (m), whether that click already tagged, and the
   * timer that checks it.
   */
  flameFrom: number;
  flameUntil: number;
  flameReach: number;
  flameTagged: boolean;
  /** The primary's reach for the swing in progress (m): its range, cut at the wall the page measured (Phase 3.20). */
  swingReach: number;
  /** Survival's Plasma and Arc Blasters (Phase 3.21.8): when the next attack is due (ms, see cadenceDue), and the aim sent with this one. */
  swingDue: number;
  swingYaw: number | null;
  flameTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Appearance changes (Phase 3.8): when the last one was relayed (ms), the newest change waiting
   * for the rate limit (validated), and the timer that relays it.
   */
  lookAt: number;
  lookPending: LookWire | null;
  lookTimer: ReturnType<typeof setTimeout> | undefined;
  /** Snowballs (Phase 3.10; the count itself is `info.snow`): last throw counter seen, when the last throw and refill were accepted (ms). */
  throwSeq: number;
  throwAt: number;
  refillAt: number;
  /**
   * Abilities (Phase 3.16): the team (null in Free-for-All), the primary ability (left click) and the
   * special (Q; null without a team), when the special is ready again (ms), the last special counter
   * seen, and a Zombie Stomp waiting for its impact.
   */
  team: TeamId | null;
  primary: PrimaryId;
  special: SpecialId | null;
  specialReadyAt: number;
  specialSeq: number;
  stompTimer: ReturnType<typeof setTimeout> | undefined;
  /** Round statistics (Phase 3.18): kept across a reconnect, measured only from validated events. */
  tally: Tally;
  /**
   * Health left (every mode since Phase 3.21.7: shared/combat.ts), and until when a new zombie hit does nothing (ms; Survival only).
   * At 0 the player is eliminated: out until their respawn (a Survival player: until the next intermission).
   */
  hp: number;
  hurtUntil: number;
  /** Energy Pulse knockback (Phase 3.21.7): no new shove may start on this player before then (the world's clock, ms). */
  knockUntil: number;
  /**
   * Survival upgrades (Phase 3.19.6): the player's build (kept by session, so a reconnect and an elimination keep it; it dies
   * with the world, so a rematch starts without any), and Regeneration's last step (world clock, ms) and fraction of an HP.
   */
  build: Build;
  regenAt: number;
  regenAcc: number;
  /** Mystery crates (Phase 3.21.11): when each boost ends (the world's clock, ms; [damage, speed, rapid fire]; 0 = not active), and the crate being opened. */
  boostUntil: BoostTimes;
  crate: Crate | null;
}

/** A player's upgrades for this match (Survival, Phase 3.19.6). Only the server changes it. */
interface Build {
  /** The weapon the player carries this match (Phase 3.21.9): its own upgrades are offered too, the other weapons' never. */
  weapon: WeaponId;
  levels: Record<UpgradeId, number>;
  mods: UpgradeMods;
  /** The cards on offer in this intermission (null between offers), and the last upgrade:state counter sent. */
  offer: UpgradeOffer | null;
  n: number;
  /** Every upgrade taken, in order (Phase 3.19.8: the results list them), crates' bonus levels included. The level limits keep it small. */
  picks: UpgradePick[];
}

const newBuild = (weapon: WeaponId = DEFAULT_WEAPON): Build => ({ weapon, levels: Object.fromEntries(UPGRADE_IDS.map((id) => [id, 0])) as Record<UpgradeId, number>, mods: { ...NO_MODS }, offer: null, n: 0, picks: [] });

/** One attack in flight: where it was made, which way and how far it reaches. What an upgrade adds (an echo, a second bolt) repeats exactly this. */
interface Attack {
  x: number;
  y: number;
  z: number;
  yaw: number;
  reach: number;
}

/** What the server measures for one player over one round (see shared/awards.ts). */
interface Tally {
  powerups: number;
  teleports: number;
  blocked: number;
  distance: number;
  cells: Set<number>;
  /** When the last accepted move arrived (ms; 0 = none yet) and the distance still creditable (m, see MOVE_SPEED_CAP). */
  lastAt: number;
  budget: number;
}

const newTally = (): Tally => ({ powerups: 0, teleports: 0, blocked: 0, distance: 0, cells: new Set(), lastAt: 0, budget: DISTANCE_BURST });

/**
 * A Plasma or Arc Blaster's line of fire on the server's own map (Phase 3.21.8, see resolveShot; measured against the town's collision world):
 * a target within SHOT_ON_AIM m of the aim line may stand behind at most SHOT_WALL_SLACK m of unwalkable ground (props an attack passes over
 * or beside; a building is thicker), one further off the line behind at most SHOT_ASIDE_SLACK m.
 */
const SHOT_ON_AIM = 0.8;
const SHOT_WALL_SLACK = 3;
const SHOT_ASIDE_SLACK = 1;

/** `v` to 1/k, for messages. */
const round = (v: number, k: number): number => Math.round(v * k) / k;

/** What a page keeps when it drops and reconnects (or refreshes) within the reconnect window. */
interface Reservation {
  ko: number;
  out: number;
  /** Still knocked out until then (ms; 0 = was in play). */
  respawnAt: number;
  /** Ability end times (ms): they keep running while away, so a reconnect never extends them. */
  abilityUntil: AbilityTimes;
  /** Snowballs carried (Phase 3.10): kept, like the scores. */
  snow: number;
  /** When the special ability is ready again (Phase 3.16, ms): a reconnect never resets the cooldown. */
  specialReadyAt: number;
  /** Survival (Phase 3.19.3): health, kept like the scores. */
  hp: number;
  /** Survival's slower weapons (Phase 3.21.8): when the next attack is due; a reconnect never resets it. */
  swingDue: number;
  /** Crate boosts' end times (Phase 3.21.11): they keep running while away, like the abilities. */
  boostUntil: BoostTimes;
  until: number;
}

interface Collectible {
  id: number;
  kind: CollectibleKind;
  /** Index into POWERUP_POINTS. */
  spot: number;
  /** A Supply Drop's (Phase 3.21.10): apart from the usual pickups' numbers, never replaced, gone when its wave ends. */
  supply?: true;
}

/** A mystery crate (Phase 3.21.11) and, while someone opens it, who, since when (the world's clock) and the timer that finishes it. */
interface Crate {
  id: number;
  /** Index into POWERUP_POINTS. */
  spot: number;
  opener: PlayerRecord | null;
  since: number;
  timer: PendingTimer | null;
}

/** A snowball in flight. Its path: from the thrower's feet (ox, oy, oz) offset to the throwing hand, along (dx, dz). */
interface Flight {
  id: number;
  owner: PlayerRecord;
  seq: number;
  ox: number; oy: number; oz: number;
  yaw: number;
  /** Start of the path line (the hand's side offset applied) and its direction (unit). */
  bx: number; bz: number;
  dx: number; dz: number;
  /** Metres along the path where it ends (wall or ground, as the thrower's page measured it; at most the range). */
  stop: number;
  /** When the throw arrived and when the snowball leaves the hand (ms). */
  thrownAt: number;
  releaseAt: number;
  /** Metres along the path already checked for hits. */
  s: number;
}

type SpawnSpot = (typeof RESPAWN_POINTS)[number];

/** A world timer that a pause can hold (Phase 3.20.1): what to run, when (the world's clock), and its live timeout, if any. */
interface PendingTimer {
  due: number;
  run: () => void;
  handle: ReturnType<typeof setTimeout> | undefined;
}

const SHIELD = ABILITY_INDEX.shield;
const FLAME = ABILITY_INDEX.flame;

export class GameWorld {
  readonly players = new Map<PlayerId, PlayerRecord>();
  /** Socket.IO room holding exactly this world's sockets. */
  readonly channel: string;
  private readonly reservations = new Map<string, Reservation>();
  /** Round statistics by session (Phase 3.18): they survive a reconnect and die with the world. */
  private readonly tallies = new Map<string, Tally>();
  /** Survival upgrades by session (Phase 3.19.6): like the tallies, they survive a reconnect and die with the world. */
  private readonly builds = new Map<string, Build>();
  private readonly collectibles = new Map<number, Collectible>();
  private nextCollectibleId = 1;
  /**
   * Mystery crates (Phase 3.21.11): the ones waiting in the town, whether they may come now (the fight of a wave that has them), the timer
   * of the next one, the rewards given so far (a test's plan goes through its list) and their dice.
   */
  private readonly crates = new Map<number, Crate>();
  private nextCrateId = 1;
  private cratesOn = false;
  private crateTimer: PendingTimer | null = null;
  private crateRewards = 0;
  private readonly crateDice: () => number = Math.random;
  /** Snowmen (Phase 3.9.5): when each one was knocked over (the world's clock); decoration only, no score. */
  private readonly snowmanFell = new Map<number, number>();
  private readonly flights = new Map<number, Flight>();
  private nextFlightId = 1;
  private flightTimer: ReturnType<typeof setInterval> | undefined;
  /** Pending power-up respawns (due on the world's clock), cancelled by dispose(), held during a pause. */
  private readonly timers = new Set<PendingTimer>();
  private disposed = false;
  /**
   * Solo Survival pause (Phase 3.20.1): when the current pause began (Date.now(), 0 = not paused), the time paused so far, and
   * the paused player. Every time the world keeps (abilities, cooldowns, immunity, protection, snowball flights, pickup
   * respawns) is on its own clock, now(), which stands still while paused: nothing expires during a pause.
   */
  private pausedAt = 0;
  private pausedFor = 0;
  private pausedBy: PlayerRecord | null = null;
  /** Radar (Phase 3.16.7): where and when each player last took an accepted offensive action. */
  private readonly reveals = new Map<PlayerId, { x: number; z: number; at: number }>();
  /** Play is on (the round is active): movement, actions and scoring are accepted. */
  private play = false;
  private readonly io: GameServer;
  /** Room code, for logs. */
  private readonly label: string;
  private readonly cfg: WorldConfig;
  /** How long a dropped page's scores are kept (ms). */
  private readonly reservationMs: number;
  private readonly maxPowerups: number;
  /** Collectible kinds that appear: the mode's, narrowed by POWERUP_KINDS. */
  private readonly kinds: readonly CollectibleKind[];
  /** The room's mode (Phase 3.16: teams, abilities, friendly tagging). */
  private readonly mode: ModeDefinition;
  /** Two teams (Phase 3.16). */
  readonly teamMode: boolean;
  /** Team totals this round (Phase 3.16): every knockout scored by a team member, kept when they leave. */
  readonly teamScores: Record<TeamId, number> = { aliens: 0, zombies: 0 };
  /** Zombie bots (Phase 3.18.3A): null in the normal game. They are this world's alone, play only while play is on, and go with dispose(). */
  readonly bots: BotManager | null;
  /** Survival (Phase 3.19.1): this round's cooperative match; null in every other mode. Its bots are the zombies. */
  readonly survival: boolean;
  readonly director: SurvivalDirector | null = null;
  private readonly survivalEnd: ((result: SurvivalResult) => void) | null;
  /** Survival's balance (shared/survival.ts, with the server's test tuning); null in every other mode. */
  private readonly sv: SurvivalTuning | null;
  /**
   * Full Health pickups (Survival: Phase 3.19.3; the player-versus-player modes: Phase 3.21.7): how many may lie in the town at once,
   * where, and how long a taken one takes to return (ms).
   */
  private readonly healthMax: number;
  private readonly healthSpots: readonly number[];
  private readonly healthRespawn: { min: number; max: number };
  /** Health, damage and knockback (shared/combat.ts, with the server's test overrides). */
  private readonly cb: CombatTuning;
  /** Survival upgrades (Phase 3.19.6): cards per offer (UPGRADES.offerSize; a development server's tests may ask for more). */
  private readonly cardCount: number;
  /** The dice for critical hits (Phase 3.21.9); tests load them. */
  private readonly roll: () => number = Math.random;

  constructor(io: GameServer, code: string, round: number, mode: ModeDefinition, cfg: WorldConfig, reservationMs: number, survivalEnd: ((result: SurvivalResult) => void) | null = null) {
    this.io = io;
    this.survivalEnd = survivalEnd;
    this.survival = mode.rules.teams === 'survival';
    this.sv = this.survival ? withTuning(cfg.survival?.tuning) : null;
    this.cb = withCombat(cfg.combat);
    // Survival's pickups need its director (the spots are checked against the navigation grid); the other modes use the ground-level power-up spots.
    this.healthMax = this.sv ? (cfg.survival ? Math.max(0, Math.floor(this.sv.healthPickups)) : 0) : mode.powerups.enabled ? Math.max(0, Math.floor(this.cb.pickups.count)) : 0;
    this.healthSpots = this.sv ? cfg.survival?.director.healthSpots ?? [] : GROUND_SPOTS;
    this.healthRespawn = this.sv ? { min: this.sv.healthRespawnMinMs, max: this.sv.healthRespawnMaxMs } : { min: this.cb.pickups.respawnMinMs, max: this.cb.pickups.respawnMaxMs };
    this.cardCount = Math.max(1, Math.min(UPGRADE_IDS.length, Math.floor(cfg.survival?.tuning?.upgradeCards ?? UPGRADES.offerSize)));
    this.label = `${code}#${round}`;
    // Its own channel per round: nothing addressed to an earlier round's world can reach this one.
    this.channel = `world:${code}#${round}`;
    this.cfg = cfg;
    this.reservationMs = reservationMs;
    this.mode = mode;
    this.teamMode = mode.rules.teams !== 'none'; // two teams, or Survival's (every player an alien)
    this.maxPowerups = mode.powerups.enabled ? cfg.maxPowerups : 0;
    const modeKinds = mode.powerups.kinds === 'all' ? COLLECTIBLE_KINDS : mode.powerups.kinds;
    const only = cfg.onlyKinds.filter((k) => modeKinds.includes(k));
    this.kinds = only.length ? only : modeKinds;
    // Power-ups lie in the town from the start, waiting for players.
    for (let i = 0; i < this.maxPowerups; i++) this.spawnCollectible();
    for (let i = 0; i < this.healthMax; i++) this.spawnHealth();
    // Bots (development only): placed away from where the players start; they move once the round's play begins.
    const spawns = TOWN_SPAWNS.map((s) => ({ x: s.x, z: s.z }));
    if (this.survival) {
      // Survival: a pool of zombie slots (all out of play) that the director fills wave by wave. Available on any server, development flags or not.
      if (!cfg.botManager || !cfg.survival) throw new Error('Survival needs the bot modules');
      this.bots = new cfg.botManager(this.botHost(), this.sv!.maxActive, hashString(this.channel), spawns, true);
      this.bots.attackCooldownMs = this.sv!.zombieTypes.normal.attackCooldownMs; // each zombie type brings its own (Phase 3.19.7)
      this.director = new cfg.survival.director(this.survivalHost(), this.bots, hashString(this.channel), cfg.survival.tuning);
    } else {
      this.bots = cfg.bots > 0 && cfg.botManager ? new cfg.botManager(this.botHost(), Math.min(cfg.bots, BOT_TUNING.maxBots), hashString(this.channel), spawns) : null;
    }
  }

  /** The world's clock (ms): Date.now() less the time spent paused; it stands still during a pause (Phase 3.20.1). */
  private now(): number {
    return (this.pausedAt || Date.now()) - this.pausedFor;
  }

  /** Runs `run` in `ms` (the world's clock: a pause holds it). Cancelled by dispose() and cancel(). */
  private later(ms: number, run: () => void): PendingTimer {
    const t: PendingTimer = { due: this.now() + ms, run, handle: undefined };
    this.arm(t);
    this.timers.add(t);
    return t;
  }

  private cancel(t: PendingTimer | null): void {
    if (!t) return;
    clearTimeout(t.handle);
    this.timers.delete(t);
  }

  private arm(t: PendingTimer): void {
    t.handle = setTimeout(() => {
      this.timers.delete(t);
      t.run();
    }, Math.max(0, t.due - this.now()));
  }

  get paused(): boolean {
    return this.pausedAt > 0;
  }

  /**
   * Solo Survival pause (Phase 3.20.1), asked by `rec`'s pause menu. Pausing needs a Survival match in active play, not over,
   * with `rec` the world's only player (the room checks it is the room's only member too). A repeat answers as before. On
   * pause the world's clock, the director, the zombies, snowball flights, pickup respawns and the player's flame stop; resuming
   * starts them again from the same state. The player is told their timers both times (world:paused).
   */
  setPaused(rec: PlayerRecord, on: boolean): PauseReply {
    if (!this.live(rec)) return { ok: false, code: 'not-in-game' };
    if (!this.survival || !this.director || !this.bots) return { ok: false, code: 'not-survival' };
    if (!on) {
      if (this.pausedBy === rec) this.resume();
      return { ok: true, paused: this.paused };
    }
    if (this.paused) return this.pausedBy === rec ? { ok: true, paused: true } : { ok: false, code: 'not-solo' };
    if (this.players.size !== 1) return { ok: false, code: 'not-solo' };
    if (!this.play) return { ok: false, code: 'not-playing' };
    if (this.director.over) return { ok: false, code: 'over' };
    if (!this.director.pause()) return { ok: false, code: 'not-playing' };
    this.pausedAt = Date.now();
    this.pausedBy = rec;
    this.bots.pause();
    // Held: snowballs in flight, pickup respawns, and the flame (no Flame Blaster in Survival, but nothing is left running).
    clearInterval(this.flightTimer);
    this.flightTimer = undefined;
    for (const t of this.timers) { clearTimeout(t.handle); t.handle = undefined; }
    for (const p of this.players.values()) {
      clearTimeout(p.flameTimer);
      p.flameTimer = undefined;
      p.flameUntil = 0;
      clearTimeout(p.respawnTimer); // a respawn due meanwhile waits for the resume
    }
    this.tellPaused(rec, 1);
    this.log(`paused by ${rec.info.name}`);
    return { ok: true, paused: true };
  }

  /** Ends a pause: the world's clock runs again (the paused time never counts) and everything held starts again. */
  private resume(): void {
    if (!this.pausedAt) return;
    const rec = this.pausedBy;
    this.pausedFor += Date.now() - this.pausedAt;
    this.pausedAt = 0;
    this.pausedBy = null;
    if (this.disposed) return;
    for (const t of this.timers) if (!t.handle) this.arm(t);
    if (this.flights.size) this.flightTimer ??= setInterval(() => this.flightTick(), SNOWBALLS.tickMs);
    for (const p of this.players.values()) if (p.respawnAt > 0) this.scheduleRespawn(p);
    // A moment to get back into it: no zombie swipe counts for the immunity time after a resume (no sudden damage).
    const now = this.now();
    if (this.sv) for (const p of this.players.values()) p.hurtUntil = Math.max(p.hurtUntil, now + this.sv.hurtImmunityMs);
    this.bots?.resume();
    this.director?.resume();
    if (rec && this.live(rec)) {
      this.tellPaused(rec, 0);
      this.log(`resumed by ${rec.info.name}`);
    }
  }

  /** The paused player's page sets its own timers from the server's (world:paused). */
  private tellPaused(rec: PlayerRecord, paused: 0 | 1): void {
    const w = wire(rec, this.now());
    const msg: PausedMessage = [paused, [...w.abilities], w.special ?? 0, w.protect, this.boostsLeft(rec)];
    rec.socket.emit('world:paused', msg);
  }

  /** What the director needs from this world (Survival). */
  private survivalHost(): SurvivalHost {
    return {
      eachPlayer: (fn) => {
        for (const rec of this.players.values()) {
          const i = rec.info;
          fn({ id: i.id, x: i.x, y: i.y, z: i.z, alive: rec.respawnAt === 0 });
        }
      },
      intermission: () => this.intermission(),
      intermissionEnd: () => this.closeOffers(),
      tick: () => this.regenerate(),
      send: (state) => { if (!this.disposed) this.emit('survival:state', state); },
      end: (result) => { if (!this.disposed) this.survivalEnd?.(result); },
      slam: (x, z, radius, damage, bossId) => this.bossSlam(x, z, radius, damage, bossId),
      eventStart: (id) => { this.log(`wave event: ${id}`); if (id === 'supply-drop') this.dropSupplies(); },
      eventEnd: (id) => { if (id === 'supply-drop') this.clearSupplies(); },
      waveStart: (wave) => this.startCrates(wave),
      waveEnd: () => this.endCrates(),
    };
  }

  /**
   * A boss's Ground Slam lands (Phase 3.19.9): every player in play within `radius` m of (x, z), with their feet on the ground (at
   * most `jumpClear` m up: a jump, a bench or a roof clears it) and not shielded or protected, takes `damage` less Resistance. It
   * comes on top of any swipe (a slam is not stopped by a swipe's moment of immunity), then gives that moment itself. Returns how
   * many were hit.
   */
  private bossSlam(x: number, z: number, radius: number, damage: number, bossId: number): number {
    if (!this.sv || !this.play || this.pausedAt) return 0;
    const now = this.now();
    const clear = this.sv.boss.slam.jumpClear;
    let hits = 0;
    for (const rec of [...this.players.values()]) {
      const i = rec.info;
      if (rec.hp <= 0 || !taggable(rec, now) || i.y > clear || Math.hypot(i.x - x, i.z - z) > radius) continue;
      hits++;
      this.injure(rec, damage, bossId, 0, now);
    }
    if (hits) this.log(`boss #${bossId}'s slam hit ${hits}`);
    return hits;
  }

  /**
   * Survival: a wave was cleared. Survivors recover some health (never above the maximum) and every eliminated player returns
   * (respawn gives them `reviveHealth`), including pages that dropped while out.
   */
  private intermission(): void {
    const sv = this.sv!;
    for (const rec of [...this.players.values()]) {
      rec.hurtUntil = 0;
      const max = this.maxHp(rec.build);
      if (rec.respawnAt > 0) this.respawn(rec);
      else if (rec.hp < max) this.setHealth(rec, Math.min(max, rec.hp + sv.intermissionHeal), 'heal', 0);
    }
    for (const [session, r] of this.reservations) {
      if (r.respawnAt > 0) r.respawnAt = 1; // back as soon as the page returns
      else r.hp = Math.min(this.maxHp(this.buildFor(session)), r.hp + sv.intermissionHeal);
    }
    this.openOffers();
  }

  /** Survival: a player's maximum health (the base, plus Vitality: Phase 3.19.6). */
  private maxHp(build: Build): number {
    return upgradedMaxHealth(this.sv?.playerHealth ?? 0, build.mods);
  }

  /**
   * A player's maximum health in any mode (Phase 3.21.7): Survival's (the base, Vitality included); in Aliens vs. Zombies the species'
   * own (alien 100, zombie 150); the same for everybody in Free-for-All (100).
   */
  private maxHealth(rec: PlayerRecord): number {
    if (this.sv) return this.maxHp(rec.build);
    return maxHealthFor(this.cb, this.mode.rules.teams === 'two-teams' && rec.team ? (TEAM_SPECIES[rec.team] as CombatSpecies) : null);
  }

  /** A player's health is now `hp` (everyone is told: the HUD's bar, the enemy bars, and the team mates'). */
  private setHealth(rec: PlayerRecord, hp: number, cause: HealthCause, by: number): void {
    rec.hp = hp;
    rec.info.hp = hp;
    const msg: HealthMessage = [rec.info.id, hp, this.maxHealth(rec), cause, by];
    this.emit('player:health', msg);
  }

  // --- Survival upgrades (Phase 3.19.6): the server rolls the cards, checks every pick and keeps the levels ----------

  /** The build of a session (or a page without one: '#id'), created on first use, when the player enters the match with `weapon`. */
  private buildFor(key: string, weapon?: WeaponId): Build {
    let b = this.builds.get(key);
    if (!b) {
      this.builds.set(key, (b = newBuild(weapon)));
      const start = this.cfg.survival?.tuning?.startUpgrades; // a server under test only
      if (start) {
        for (const id of UPGRADE_IDS) if (fitsWeapon(id, b.weapon)) b.levels[id] = levelOf(start, id);
        b.mods = upgradeMods(b.levels);
      }
    }
    return b;
  }

  /** The player in the world holding `build`, if connected. */
  private holderOf(build: Build): PlayerRecord | null {
    for (const rec of this.players.values()) if (rec.build === build) return rec;
    return null;
  }

  private upgradeState(build: Build): UpgradeState {
    const levels: UpgradeLevels = {};
    for (const id of UPGRADE_IDS) if (build.levels[id] > 0) levels[id] = build.levels[id];
    return { n: build.n, levels, offer: build.offer ? { ...build.offer, cards: [...build.offer.cards] } : null };
  }

  /** Tells the build's player (if connected) their levels and cards. */
  private sendUpgrades(build: Build): void {
    build.n++;
    const rec = this.holderOf(build);
    if (rec && !this.disposed) rec.socket.emit('upgrade:state', this.upgradeState(build));
  }

  /**
   * A wave was cleared (Survival is endless: every wave, Phase 3.19.8): every player of the match, in play, eliminated (they are
   * back by now) or with a dropped page (it gets them back on reconnecting), is offered up to three random upgrades still below
   * their maximum level: fewer when fewer are left, and none at all (no cards, nothing to wait for) once every upgrade is maxed.
   * Phase 3.21.9: the general upgrades and their own weapon's, at least one of the latter while one is left.
   */
  private openOffers(): void {
    if (!this.director) return;
    const wave = this.director.wave;
    const builds = new Set<Build>();
    for (const rec of this.players.values()) builds.add(rec.build);
    for (const session of this.reservations.keys()) builds.add(this.buildFor(session));
    for (const b of builds) {
      const cards = rollOffer(b.levels, b.weapon, Math.random, this.cardCount);
      b.offer = cards.length ? { wave, cards, picked: null } : null;
      this.sendUpgrades(b);
    }
  }

  /** The intermission is over: a player who has not picked gets one of their cards at random; then no cards are open. */
  private closeOffers(): void {
    for (const b of this.builds.values()) {
      if (!b.offer) continue;
      if (!b.offer.picked && b.offer.cards.length) {
        const id = b.offer.cards[Math.floor(Math.random() * b.offer.cards.length)];
        this.applyUpgrade(b, id, true);
      }
      b.offer = null;
      this.sendUpgrades(b);
    }
  }

  /** One more level of `id` (already validated): the new modifiers apply at once; Vitality raises health by what it adds. */
  private applyUpgrade(b: Build, id: UpgradeId, auto: boolean): number {
    const before = this.maxHp(b);
    b.levels[id] = Math.min(UPGRADE_DEFS[id].maxLevel, levelOf(b.levels, id) + 1);
    b.mods = upgradeMods(b.levels);
    b.picks.push({ id, level: b.levels[id], wave: b.offer?.wave ?? this.director?.wave ?? 0, ...(auto ? { auto: true } : {}) });
    if (b.offer) { b.offer.picked = id; if (auto) b.offer.auto = true; }
    const gain = this.maxHp(b) - before;
    const rec = this.holderOf(b);
    if (gain > 0) {
      if (rec) this.setHealth(rec, rec.hp > 0 ? Math.min(this.maxHp(b), rec.hp + gain) : rec.hp, 'upgrade', 0);
      else for (const [session, r] of this.reservations) if (this.builds.get(session) === b && r.hp > 0) r.hp = Math.min(this.maxHp(b), r.hp + gain);
    }
    this.sendUpgrades(b);
    this.log(`${rec?.info.name ?? 'a dropped player'} took ${UPGRADE_DEFS[id].name} ${b.levels[id]}${auto ? ' (auto)' : ''}`);
    return b.levels[id];
  }

  /**
   * `upgrade:pick` (Phase 3.19.6): [wave, upgrade]. Accepted once per intermission, only for one of the cards this player was
   * offered for that wave, and not while the solo match is paused. Everything else is refused and changes nothing.
   */
  pickUpgrade(rec: PlayerRecord, payload: unknown): PickReply {
    if (!this.live(rec)) return { ok: false, code: 'not-in-game' };
    if (!this.survival || !this.director) return { ok: false, code: 'not-survival' };
    if (!this.takeToken(rec, this.now())) return { ok: false, code: 'bad-request' };
    const pick = parsePick(payload);
    if (!pick) return { ok: false, code: 'bad-request' };
    if (this.pausedAt) return { ok: false, code: 'paused' };
    const offer = rec.build.offer;
    if (!offer || !this.play || !this.director.inIntermission) return { ok: false, code: 'no-offer' };
    const [wave, id] = pick;
    if (wave !== offer.wave) return { ok: false, code: 'stale' };
    if (offer.picked) return { ok: false, code: 'already-picked' };
    if (!offer.cards.includes(id) || levelOf(rec.build.levels, id) >= UPGRADE_DEFS[id].maxLevel) return { ok: false, code: 'not-offered' };
    return { ok: true, id, level: this.applyUpgrade(rec.build, id, false) };
  }

  /** Regeneration (every director step while the match runs; never during a pause): whole HP as they accumulate. */
  private regenerate(): void {
    if (!this.sv || !this.play || this.pausedAt) return;
    const now = this.now();
    for (const rec of this.players.values()) {
      const rate = rec.build.mods.regenPerSecond;
      const max = this.maxHp(rec.build);
      const dt = rec.regenAt > 0 ? Math.max(0, Math.min(1000, now - rec.regenAt)) : 0;
      rec.regenAt = now;
      if (rate <= 0 || rec.respawnAt > 0 || rec.hp <= 0 || rec.hp >= max) { rec.regenAcc = 0; continue; }
      rec.regenAcc += (rate * dt) / 1000;
      if (rec.regenAcc < 1) continue;
      const add = Math.floor(rec.regenAcc);
      rec.regenAcc -= add;
      this.setHealth(rec, Math.min(max, rec.hp + add), 'regen', 0);
    }
  }

  /**
   * Survival (Phase 3.19.3): a zombie's swipe landed. It takes the zombie type's damage (Phase 3.19.7), less Resistance, unless the
   * player was hit less than `hurtImmunityMs`
   * ago; at 0 health the player is out for the rest of the wave (they return at the next intermission).
   */
  private hurt(rec: PlayerRecord, bot: BotView, now: number): void {
    const sv = this.sv!;
    if (now < rec.hurtUntil || rec.hp <= 0) return;
    this.injure(rec, bot.damage > 0 ? bot.damage : sv.zombieTypes.normal.damage, bot.id, bot.tags, now);
  }

  /** Survival: `rec` takes `dmg` (less Resistance) from bot `by`, then a moment of immunity; at 0 they are out until the intermission. */
  private injure(rec: PlayerRecord, dmg: number, by: number, byTags: number, now: number): void {
    const sv = this.sv!;
    rec.hurtUntil = now + sv.hurtImmunityMs;
    this.setHealth(rec, Math.max(0, rec.hp - damageTaken(dmg, rec.build.mods)), 'hit', by);
    if (rec.hp > 0) return;
    this.takeOut(rec, by, byTags, now, sv.eliminatedHoldMs, 0);
    this.log(`bot #${by} eliminated ${rec.info.name}`);
    this.director?.changed();
  }

  /**
   * Survival (Phase 3.19.3): `rec`'s attack reached zombie `id`. Its health goes down; at 0 it is defeated: `rec` scores, everyone
   * hears of it before the zombie leaves play, and the director counts it. A zombie already defeated is never hit again.
   * Phase 3.21.9: `share`: an echo's or a second bolt's part of the damage; `crit`: a critical hit; `push`: false for an echo. A hit never
   * causes another attack: those are made only where a click's attack is (resolveSwing, resolveShot).
   */
  private hitZombie(rec: PlayerRecord, id: number, base: number, { share = 1, crit = false, push = true } = {}): void {
    if (!this.play || this.pausedAt || !this.bots || !this.director) return; // no damage is dealt during a pause
    const mods = rec.build.mods;
    const double = this.boosted(rec, 'damage') ? CRATES.damage.factor : 1; // a crate's Double Damage (Phase 3.21.11), under the same limit as all the rest
    const r = this.bots.damage(id, upgradedDamage(base, mods, share * double * (crit ? UPGRADES.criticalCharge.damageFactor : 1))); // Power Surge (Phase 3.19.6)
    if (!r) return;
    if (r.defeated) rec.info.ko++;
    // Frost Touch (Phase 3.19.6): a zombie that survives the hit is slowed for a moment; a boss shrugs part of it off (Phase 3.19.9).
    const resist = (this.bots.info(id)?.kind ?? 0) >= BOSS_WIRE ? Math.max(0, Math.min(0.95, this.sv!.boss.frostResist)) : 0;
    const slowed = (factor: number, ms: number, shock: boolean): boolean =>
      !r.defeated && ms > 0 && this.bots!.slow(id, 1 - (1 - factor) * (1 - resist), ms * (1 - resist), shock);
    const effects = (slowed(mods.frostFactor, mods.frostMs, false) ? HIT_FROST : 0)
      | (slowed(mods.shockFactor, mods.shockMs, true) ? HIT_SHOCK : 0) // Paralysis (Phase 3.21.9), by the same rules
      | (crit ? HIT_CRIT : 0);
    const golden = r.defeated && this.director.takeGolden(id); // the Golden Zombie (Phase 3.21.10): true for one hit only
    const pushed = r.defeated || !push ? 0 : this.knockZombie(rec, id);
    const msg: ZombieHitMessage = [id, r.hp, r.max, rec.info.id, rec.info.ko, r.defeated ? 1 : 0];
    if (effects || pushed > 0 || golden) msg.push(effects | (golden ? HIT_GOLD : 0));
    if (pushed > 0) msg.push(pushed);
    this.emit('zombie:hit', msg);
    if (!r.defeated) return;
    this.bots.deactivate(id);
    // Recovery (Phase 3.19.6): health back for every zombie defeated, if in play and not full.
    const max = this.maxHp(rec.build);
    // The golden one: all of it (a player who went down in the meantime stays down, as with Recovery).
    if ((golden || mods.healPerDefeat > 0) && this.live(rec) && rec.respawnAt === 0 && rec.hp > 0 && rec.hp < max) {
      if (golden) this.setHealth(rec, max, 'pickup', 0);
      else this.setHealth(rec, Math.min(max, rec.hp + mods.healPerDefeat), 'regen', 0);
    }
    this.director.zombieDefeated(id);
  }

  /**
   * Survival's Energy Pulse knockback (Phase 3.21.7): a zombie that survives the hit is pushed straight away from the player by its
   * type's distance (Runner 1.0 m, Normal 0.8 m, Tank 0.3 m; the Zombie King is immune), smoothly and never through a wall or a
   * building (the zombie manager moves it on the navigation grid). Force Wave (Phase 3.21.9) multiplies the type's own distance.
   * Returns the distance it was pushed (0: not at all).
   */
  private knockZombie(rec: PlayerRecord, id: number): number {
    if (!this.bots || rec.primary !== 'energy-pulse') return 0;
    const b = this.bots.info(id);
    if (!b) return 0;
    const dist = upgradedKnockback(zombieKnockback(this.cb, b.kind), rec.build.mods);
    if (!(dist > 0)) return 0;
    const a = rec.info;
    let dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.05) { dx /= len; dz /= len; } else { dx = Math.sin(a.yaw); dz = Math.cos(a.yaw); }
    return this.bots.knock(id, dx, dz, dist, this.cb.knock.durationMs, this.cb.knock.gapMs) ? dist : 0;
  }

  /**
   * Survival: the zombie a primary attack reaches, the way it would reach a player (nearest in range, inside the cone in front,
   * at about the same height: the zombies stand on the town's ground, near 0), or null. (The Energy Pulse; the other weapons: resolveShot.)
   * What only Wide Pulse reaches (Phase 3.21.9: from `halfAngle` out to `wide`) is so far off the aim that the page's measurement of the
   * first wall says little: there the server's own map must show a clear line, as beside the other weapons' aim.
   */
  private zombieInReach(a: Attack, halfAngle: number, wide: number, maxRise: number): number | null {
    const bots = this.bots;
    if (!bots) return null;
    if (a.y > maxRise) return null; // on a roof or high in a jump: nothing below is in reach
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    const inner = Math.cos(halfAngle), outer = Math.cos(wide);
    let best: number | null = null;
    let bestD = a.reach;
    const bossPad = this.sv?.boss.king.hitRadius ?? 0;
    bots.forEachActive((b) => {
      const dx = b.x - a.x, dz = b.z - a.z;
      const centre = Math.hypot(dx, dz);
      const d = b.kind >= BOSS_WIRE ? Math.max(0, centre - bossPad) : centre; // a boss's big body is reached sooner (Phase 3.19.9)
      if (d > bestD) return;
      const dot = centre > 0.3 && d > 0.3 ? (dx * fx + dz * fz) / centre : 1;
      if (dot < outer) return; // behind or beside
      if (dot < inner && !bots.sightClear(a.x, a.z, b.x, b.z, SHOT_ASIDE_SLACK)) return;
      best = b.id;
      bestD = d;
    });
    return best;
  }

  /** Repeats part of an attack `ms` later (Echo Pulse, Twin Shot), if the player is still in play then; a pause holds it like everything else. */
  private followUp(rec: PlayerRecord, ms: number, run: () => void): void {
    this.later(ms, () => { if (this.live(rec) && this.play && rec.respawnAt === 0) run(); });
  }

  /** The Energy Pulse in Survival, at its moment of impact; Echo Pulse (Phase 3.21.9) sends the same one out again a moment later. */
  private resolvePulse(rec: PlayerRecord, halfAngle: number, maxRise: number): void {
    const { x, y, z, yaw } = rec.info;
    const at: Attack = { x, y, z, yaw, reach: rec.swingReach };
    const base = this.sv!.primaryDamage;
    const { echoShare } = rec.build.mods;
    const wide = upgradedHalfAngle(halfAngle, rec.build.mods);
    const first = this.zombieInReach(at, halfAngle, wide, maxRise);
    if (first !== null) this.hitZombie(rec, first, base);
    if (echoShare <= 0) return;
    this.followUp(rec, UPGRADES.echoPulse.delayMs, () => {
      const id = this.zombieInReach(at, halfAngle, wide, maxRise);
      this.emit('weapon:shot', [rec.info.id, WEAPON_IDS.indexOf(DEFAULT_WEAPON), round(yaw, 1000), round(at.reach, 100), id === null ? [] : [id], SHOT_EXTRA]);
      if (id !== null) this.hitZombie(rec, id, base, { share: echoShare, push: false });
    });
  }

  /**
   * Survival's Plasma and Arc Blasters (Phase 3.21.8), at the moment the attack leaves the weapon: picks who is hit (the weapon's own
   * geometry, nearest first; the Arc Blaster then jumps on), tells every page what to draw, and deals the damage: at once, or when the bolt gets there. Everyone
   * is picked before anyone is hurt, so a defeat that brings in new zombies never changes this attack.
   *
   * Walls: the reach was already cut where the page measured the first solid along the aim. The server's own map adds two checks: a
   * first target may not stand behind anything as thick as a building, and one well off the aim line (where the page's
   * measurement says little) hardly behind anything at all. A jump from zombie to zombie needs a completely clear line.
   *
   * Upgrades (Phase 3.21.9): Twin Shot fires a second bolt from the same spot along the same line a moment later.
   */
  private resolveShot(rec: PlayerRecord, w: WeaponDef): void {
    const { x, y, z, yaw } = rec.info;
    const at: Attack = { x, y, z, yaw: rec.swingYaw ?? yaw, reach: rec.swingReach };
    const { twinShare } = rec.build.mods;
    this.fireShot(rec, w, at, 1, false);
    if (twinShare > 0) this.followUp(rec, UPGRADES.twinShot.delayMs, () => this.fireShot(rec, w, at, twinShare, true));
  }

  /** One bolt, or one stroke of lightning with all its jumps. `share`: of the damage; `extra`: it is the one Twin Shot added. */
  private fireShot(rec: PlayerRecord, w: WeaponDef, a: Attack, share: number, extra: boolean): void {
    const bots = this.bots;
    if (!bots || !this.play) return;
    const mods = rec.build.mods;
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    const bossPad = this.sv?.boss.king.hitRadius ?? 0;
    type Body = ChainBody & { bot: BotView; d: number };
    const bodies: Body[] = [];
    if (a.y <= w.maxRise) { // on a roof or high in a jump: nothing below is in reach (as for the Energy Pulse)
      bots.forEachActive((b) => {
        const pad = b.kind >= BOSS_WIRE ? bossPad : 0;
        bodies.push({ id: b.id, x: b.x, z: b.z, pad, bot: b, d: attackDistance(w.shape, a.reach, b.x - a.x, b.z - a.z, fx, fz, pad) });
      });
    }
    const inSight = (b: Body): boolean => {
      const aside = Math.abs((b.x - a.x) * fz - (b.z - a.z) * fx) > SHOT_ON_AIM + b.pad;
      return bots.sightClear(a.x, a.z, b.x, b.z, aside ? SHOT_ASIDE_SLACK : SHOT_WALL_SLACK);
    };
    // In the attack's way, the nearest first: a bolt hits the first of them, and with Piercing Shot the next ones behind it too (each with its own look at the walls).
    const most = w.chainRange > 0 ? 1 : w.damage.length + mods.pierce;
    let hit: Body[] = [];
    for (const b of bodies.filter((b) => b.d >= 0).sort((p, q) => p.d - q.d)) {
      if (hit.length >= most) break;
      if (inSight(b)) hit.push(b);
    }
    let damage: readonly number[] = w.damage;
    if (w.chainRange > 0) {
      damage = chainDamage(w.damage, mods); // Extended Chain, Overload
      if (hit.length) hit = chainTargets(hit[0], bodies, w.chainRange, damage.length, (p, q) => bots.sightClear(p.x, p.z, q.x, q.z));
    }
    const flags = (extra ? SHOT_EXTRA : 0) | (mods.pierce > 0 && hit.length > 0 && hit.length < most ? SHOT_THROUGH : 0);
    const msg: ShotMessage = [rec.info.id, WEAPON_IDS.indexOf(w.id), round(a.yaw, 1000), round(a.reach, 100), hit.map((b) => b.id)];
    if (flags) msg.push(flags);
    this.emit('weapon:shot', msg);
    const crit = mods.critChance > 0 && this.roll() < mods.critChance; // Critical Charge: once per bolt
    const land = (b: Body, i: number) => {
      if (this.live(rec) && bots.same(b.bot)) this.hitZombie(rec, b.id, damage[Math.min(i, damage.length - 1)], { share, crit });
    };
    hit.forEach((b, i) => {
      if (w.projectileSpeed > 0) this.later((b.d / w.projectileSpeed) * 1000, () => land(b, i)); // the world's clock: a pause holds the bolt
      else land(b, i);
    });
  }

  /** What the bots need from this world: the aliens to hunt, the tagging rules, and the way to tell the pages. */
  private botHost(): BotHost {
    return {
      targets: (out: BotTarget[]) => {
        const now = this.now();
        let n = 0;
        for (const p of this.players.values()) {
          if (n >= out.length) break;
          // Aliens in play, tag-able, on the ground (not on a roof or high in a jump); never the zombie team.
          if (!taggable(p, now) || (this.teamMode && p.team === 'zombies')) continue; // out-of-reach heights are the bots' business (they gather beneath)
          out[n++] = p;
        }
        return n;
      },
      tag: (bot: BotView, victim: BotTarget) => this.botTag(bot, victim as PlayerRecord),
      lure: this.survival ? (r: number) => {
        // A random player in play (any height): the wanderers drift that way, so the horde finds people instead of the empty town.
        const now = this.now();
        let k = Math.floor(r * this.players.size);
        for (const p of this.players.values()) {
          if (k-- > 0) continue;
          return taggable(p, now) ? p.info : null;
        }
        return null;
      } : undefined,
      send: (msg) => { if (!this.disposed) this.emit('bots:state', msg); },
      hunt: this.survival, // Survival's horde always knows where the players are (Phase 3.19.3)
      speedFactor: botSpeedFactor(this.teamMode), // the zombies' strength in a team mode (Phase 3.20)
    };
  }

  private emit<E extends keyof ServerToClientEvents>(event: E, ...args: Parameters<ServerToClientEvents[E]>): void {
    this.io.to(this.channel).emit(event, ...args);
  }

  /** Everyone in this world except `rec`. */
  private others(rec: PlayerRecord) {
    return rec.socket.to(this.channel);
  }

  private log(text: string): void {
    console.log(`[mp ${this.label}] ${text}`);
  }

  get size(): number {
    return this.players.size;
  }

  // --- Entering and leaving ---------------------------------------------------------------

  /**
   * Puts a player in the world: their page gets world:init, everyone else player:joined. A page
   * coming back within the reconnect window keeps its scores, abilities, snowballs and knockout.
   */
  add(e: Entrant): PlayerRecord {
    if (this.pausedAt) this.resume(); // someone else entering: no longer a solo match (never expected: Survival takes no one mid-game)
    const now = this.now();
    let reserved: Reservation | undefined;
    if (e.session) {
      reserved = this.reservations.get(e.session);
      this.reservations.delete(e.session);
      if (reserved && reserved.until < now) reserved = undefined;
    }
    const spawn: { x: number; z: number; yaw: number; y?: number } = e.resume ? { x: e.resume[0], z: e.resume[2], yaw: e.resume[3] } : this.pickSpawn(e.id);
    const info: PlayerInfo = {
      id: e.id,
      name: e.name,
      look: e.look,
      seq: -1,
      x: spawn.x,
      y: e.resume ? e.resume[1] : (spawn.y ?? 0),
      z: spawn.z,
      yaw: spawn.yaw,
      vx: 0,
      vz: 0,
      vy: 0,
      swing: -1,
      ko: reserved?.ko ?? 0,
      out: reserved?.out ?? 0,
      down: 0,
      protect: 0,
      abilities: [0, 0, 0, 0],
      // Snowballs carried before a refresh or a dropped connection are kept (none if knocked out meanwhile).
      snow: this.mode.snowballs && reserved && reserved.respawnAt === 0 ? Math.min(SNOWBALLS.capacity, reserved.snow) : 0,
    };
    const team = this.teamMode ? e.team : null;
    // Phase 3.16.5: the species decides the abilities in every mode (the team's in a team mode, the
    // look's own in Free-for-All); only the team (null here) decides who may tag whom.
    const kit = abilitiesFor(this.mode, team, parseLook(e.look)?.species ?? 'alien');
    info.special = 0;
    if (this.teamMode) info.team = team;
    // Survival (Phase 3.21.8): the chosen weapon takes the Energy Pulse's place for this match.
    if (this.sv) info.weapon = e.weapon ?? DEFAULT_WEAPON;
    const others = [...this.players.values()].map((p) => wire(p, now));
    const rec: PlayerRecord = {
      info, session: e.session, socket: e.socket, tokens: MOVE_BURST, tokensAt: now, dropped: 0, swingAt: 0,
      respawnAt: 0, protectUntil: 0, respawnTimer: undefined,
      flameFrom: 0, flameUntil: 0, flameReach: 0, flameTagged: false, flameTimer: undefined, swingReach: 0, swingDue: reserved?.swingDue ?? 0, swingYaw: null,
      lookAt: 0, lookPending: null, lookTimer: undefined,
      throwSeq: -1, throwAt: 0, refillAt: 0,
      // Abilities picked up before a refresh or a dropped connection keep their original end times.
      abilityUntil: reserved ? [...reserved.abilityUntil] : [0, 0, 0, 0],
      team, primary: info.weapon ?? kit.primary, special: kit.special,
      // A special's cooldown keeps running while away (a reconnect never resets it).
      specialReadyAt: reserved?.specialReadyAt ?? 0, specialSeq: -1, stompTimer: undefined,
      tally: this.tallyFor(e.session ?? `#${e.id}`),
      hp: 0, hurtUntil: 0, knockUntil: 0,
      // Survival upgrades (Phase 3.19.6): a returning page finds its build (levels and open cards) where it left it.
      build: this.sv ? this.buildFor(e.session ?? `#${e.id}`, info.weapon) : newBuild(), regenAt: 0, regenAcc: 0,
      boostUntil: reserved ? [...reserved.boostUntil] : [0, 0, 0], crate: null,
    };
    // Full health (Survival: with Vitality's bonus), or what a returning page had.
    {
      const max = this.maxHealth(rec);
      rec.hp = reserved ? Math.max(0, Math.min(max, reserved.hp)) : max;
      info.hp = rec.hp;
    }
    this.players.set(e.id, rec);
    // Knocked out when the page dropped: still out for the rest of the countdown, then a normal
    // respawn (straight away if the countdown already ran out while disconnected).
    if (reserved && reserved.respawnAt > 0) {
      rec.respawnAt = Math.max(reserved.respawnAt, now + 1);
      this.scheduleRespawn(rec);
    }
    e.socket.join(this.channel);
    e.socket.emit('world:init', {
      you: wire(rec, now),
      players: others,
      count: this.players.size,
      powerups: [...this.collectibles.values()].map(collectibleMessage),
      flameRange: this.cfg.flameRange,
      snowmen: this.activeSnowmen(now),
      snowballs: this.activeFlights(now),
      ...(this.teamMode && !this.survival ? { teamScores: [this.teamScores.aliens, this.teamScores.zombies] as [number, number] } : {}),
      radar: this.radarFor(rec, now),
      ...(this.bots ? { bots: this.bots.snapshot() } : {}),
      maxHp: this.maxHealth(rec),
      ...(this.director ? {
        survival: this.director.state(), upgrades: this.upgradeState(rec.build),
        crates: [...this.crates.values()].map((c) => crateMessage(c, now)), boosts: this.boostsLeft(rec),
      } : {}),
    });
    this.others(rec).emit('player:joined', wire(rec, now));
    this.emit('world:count', this.players.size);
    this.log(`+ ${info.name} (#${e.id}${team ? `, ${team}` : ''}${e.resume ? ', resumed' : ''}${reserved ? ', returning' : ''}), ${this.players.size} in game`);
    this.director?.changed();
    return rec;
  }

  /**
   * Takes a player out (left the room, the game ended for them, or their page dropped). With
   * `reserve`, their scores and timers are kept for a page coming back with the same session.
   */
  remove(rec: PlayerRecord, reserve: boolean, reason: string): void {
    if (this.players.get(rec.info.id) !== rec) return;
    // The paused player left or their page dropped: the match goes on (a returning page finds it running, as before).
    if (this.pausedBy === rec) this.resume();
    this.players.delete(rec.info.id);
    this.reveals.delete(rec.info.id);
    this.stopOpening(rec); // a crate they were opening is closed again, for the others
    clearTimeout(rec.respawnTimer);
    clearTimeout(rec.lookTimer);
    clearTimeout(rec.flameTimer);
    clearTimeout(rec.stompTimer);
    rec.flameTimer = undefined;
    rec.stompTimer = undefined;
    const info = rec.info;
    if (reserve && rec.session) {
      this.reservations.set(rec.session, {
        ko: info.ko, out: info.out, respawnAt: rec.respawnAt, abilityUntil: [...rec.abilityUntil],
        snow: info.snow ?? 0, specialReadyAt: rec.specialReadyAt, hp: rec.hp, swingDue: rec.swingDue, boostUntil: [...rec.boostUntil], until: this.now() + this.reservationMs,
      });
    }
    rec.socket.leave(this.channel);
    this.emit('player:left', info.id);
    this.emit('world:count', this.players.size);
    this.log(`- ${info.name} (#${info.id}, ${reason}), ${this.players.size} in game`);
    this.director?.changed();
  }

  /** Ends the world: everyone leaves its channel and every timer stops. The room decides what players see next. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.director?.dispose();
    this.bots?.dispose();
    for (const rec of this.players.values()) {
      clearTimeout(rec.respawnTimer);
      clearTimeout(rec.lookTimer);
      clearTimeout(rec.flameTimer);
      clearTimeout(rec.stompTimer);
      rec.socket.leave(this.channel);
    }
    this.players.clear();
    this.reveals.clear();
    this.reservations.clear();
    this.tallies.clear();
    this.builds.clear();
    for (const t of this.timers) clearTimeout(t.handle);
    this.timers.clear();
    this.pausedAt = 0;
    this.pausedBy = null;
    clearInterval(this.flightTimer);
    this.flightTimer = undefined;
    this.flights.clear();
    this.collectibles.clear();
    this.crates.clear();
    this.crateTimer = null;
    this.cratesOn = false;
    this.snowmanFell.clear();
  }

  /**
   * Play on (active round) or off (loading, countdown, results). Off cancels everything that could
   * still change a score: flames, snowballs in flight, and (through `knockout`) swings about to land.
   */
  setPlay(on: boolean): void {
    if (this.disposed) return;
    if (on === this.play) return;
    if (!on) this.resume(); // a pause never outlives play (the round ended or was ended from the pause menu)
    this.play = on;
    this.reveals.clear(); // radar pings never outlive the round's play phase
    if (on) { this.bots?.start(); this.director?.start(); return; }
    this.director?.stop();
    this.bots?.stop();
    for (const rec of this.players.values()) {
      clearTimeout(rec.flameTimer);
      rec.flameTimer = undefined;
      rec.flameUntil = 0;
      clearTimeout(rec.stompTimer); // a Zombie Stomp about to land scores nothing either
      rec.stompTimer = undefined;
    }
    clearInterval(this.flightTimer);
    this.flightTimer = undefined;
    this.flights.clear();
  }

  get playing(): boolean {
    return this.play && !this.disposed;
  }

  /** Scores kept for a page that dropped (within the reconnect window), by its session. */
  reserved(session: string | null): { ko: number; out: number } | null {
    const r = session ? this.reservations.get(session) : undefined;
    return r && r.until >= this.now() ? { ko: r.ko, out: r.out } : null;
  }

  /** The appearance a page has asked for (waiting for the relay's rate limit) or wears now. */
  lookOf(rec: PlayerRecord): LookWire {
    return rec.lookPending ?? rec.info.look;
  }

  private pickSpawn(id: number): { x: number; z: number; yaw: number } {
    // First spawn point with nobody standing on it (by last known position).
    for (const s of SPAWN_POINTS) {
      let free = true;
      for (const p of this.players.values()) {
        if (Math.hypot(p.info.x - s.x, p.info.z - s.z) < 1.2) { free = false; break; }
      }
      if (free) return s;
    }
    return SPAWN_POINTS[(id - 1) % SPAWN_POINTS.length];
  }

  // --- Message handlers (the socket's player is in this world) ------------------------------

  /**
   * Token bucket shared by all player messages: tolerates bursts (e.g. the "stopped" update)
   * but caps the sustained rate.
   */
  private takeToken(rec: PlayerRecord, now: number): boolean {
    rec.tokens = Math.min(MOVE_BURST, rec.tokens + ((now - rec.tokensAt) / 1000) * MAX_MOVES_PER_SECOND);
    rec.tokensAt = now;
    if (rec.tokens < 1) {
      if (++rec.dropped === 500) {
        console.warn(`[mp ${this.label}] ${rec.info.name} (#${rec.info.id}) is flooding; disconnecting`);
        rec.socket.disconnect(true);
      }
      return false;
    }
    rec.tokens -= 1;
    return true;
  }

  private live(rec: PlayerRecord): boolean {
    return !this.disposed && this.players.get(rec.info.id) === rec;
  }

  move(rec: PlayerRecord, payload: unknown): void {
    if (!this.live(rec) || !this.takeToken(rec, this.now()) || !this.play || this.pausedAt) return; // frozen: countdown, results, a solo pause
    const info = rec.info;
    const move = parseMove(payload);
    if (!move || move[0] <= info.seq) return; // malformed or out of date
    if (rec.respawnAt > 0) return; // knocked out: can't move until respawned
    const [seq, x, y, z, yaw, vx, vz, vy] = move;
    this.measure(rec, x, z);
    info.seq = seq; info.x = x; info.y = y; info.z = z; info.yaw = yaw; info.vx = vx; info.vz = vz; info.vy = vy;
    const msg: MovedMessage = [info.id, seq, x, y, z, yaw, vx, vz, vy];
    this.others(rec).emit('player:moved', msg);
    this.checkOpening(rec);
  }

  swing(rec: PlayerRecord, payload: unknown): void {
    const now = this.now();
    if (!this.live(rec) || !this.takeToken(rec, now) || !this.play || this.pausedAt) return;
    const info = rec.info;
    const parsed = parseSwing(payload);
    if (parsed === null) return;
    const [swing, reach, yaw] = parsed;
    // With the Flame Blaster (Phase 3.6) the same input puffs a magical flame instead of the primary
    // ability; the flame keeps the axe's pace in every mode. Otherwise the primary's own pace
    // (Phase 3.16; the axe: SWING_MIN_INTERVAL_MS, as before).
    const flame = rec.abilityUntil[FLAME] > now;
    let minInterval = flame || rec.primary === 'axe' ? SWING_MIN_INTERVAL_MS : PRIMARIES[rec.primary].minIntervalMs;
    const pace = this.sv ? this.pace(rec, this.boosted(rec, 'rapid')) : NO_MODS; // Quick Pulse (Phase 3.19.6), Supercharged (Phase 3.21.10), Rapid Fire (Phase 3.21.11)
    if (this.sv && !flame && rec.primary !== 'axe') minInterval = upgradedIntervalMs(minInterval, pace);
    // Duplicate/out of date, or faster than the cooldown allows.
    if (swing <= info.swing || now - rec.swingAt < minInterval) return;
    if (rec.respawnAt > 0) return; // knocked out players can't swing
    // The slower Survival weapons (Phase 3.21.8) also keep their cooldown over several attacks, Quick Pulse included.
    const shot = this.sv && !flame ? this.shotWeapon(rec) : null;
    if (shot) {
      const cooldown = upgradedCooldownMs(shot.cooldownMs, pace);
      const due = cadenceDue(now, rec.swingDue, cooldown, Math.min(cooldown, minInterval));
      if (due < 0) return;
      rec.swingDue = due;
    }
    rec.swingYaw = yaw;
    info.swing = swing;
    rec.swingAt = now;
    rec.protectUntil = 0; // swinging ends your own spawn protection (clients do the same on player:swung)
    const msg: SwungMessage = [info.id, swing];
    this.others(rec).emit('player:swung', msg);
    this.reveal(rec, now);
    if (flame) this.startFlame(rec, reach, now);
    else {
      rec.swingReach = this.swingReach(rec, reach);
      setTimeout(() => this.resolveSwing(rec), rec.primary === 'axe' ? SWING_IMPACT_MS : PRIMARIES[rec.primary].impactMs);
    }
  }

  /** Survival: the player's modifiers with everything that shortens their weapon's cooldown right now, together held by the upgrades' limits. */
  private pace(rec: PlayerRecord, rapid: boolean): UpgradeMods {
    return withCooldownFactor(rec.build.mods, eventCooldownFactor(this.director?.event) * rapidFactor(rapid));
  }

  /** Survival (Phase 3.21.8): `rec`'s Plasma or Arc Blaster; null for the Energy Pulse and everything else, which work as they always did. */
  private shotWeapon(rec: PlayerRecord): WeaponDef | null {
    return rec.primary === DEFAULT_WEAPON ? null : weaponOf(rec.primary);
  }

  /**
   * The reach of `rec`'s primary for this swing (Phase 3.20). The base reach as before, except the aliens' longer Energy Pulse
   * in a team mode: it is cut where the page measured the first solid in its way (the server can't see the map; the same trust
   * as the snowballs' and the flame's stop), and a swing sent without that measurement gets only the base reach. Survival's Plasma and
   * Arc Blasters (Phase 3.21.8) always need the measurement: without one they reach only as far as an unmeasured Energy Pulse.
   */
  private swingReach(rec: PlayerRecord, wall: number): number {
    if (rec.primary === 'axe') return TAG_RANGE;
    const shot = this.shotWeapon(rec);
    if (shot) return Math.min(upgradedRange(shot.range, rec.build.mods, shot.maxRange), wall < 0 ? PRIMARIES[DEFAULT_WEAPON].range : wall + PULSE_WALL_SLACK);
    const base = PRIMARIES[rec.primary].range;
    let range = primaryRange(rec.primary, this.teamMode ? rec.team : null);
    if (this.sv) range = upgradedRange(range, rec.build.mods); // Long Reach (Phase 3.19.6), on the strength-adjusted reach, once
    if (range === base) return base; // unchanged primaries (and Free-for-All) behave exactly as before
    return wall < 0 ? base : Math.min(range, wall + PULSE_WALL_SLACK);
  }

  /**
   * Special ability, Q (Phase 3.16): only in a team mode, during the active round, for a placed player
   * in play whose cooldown is over (server clock). Teleport: the page measured a destination along a
   * straight, unobstructed line (the server can't see the map); the server accepts it only within the
   * hop's distance and height limits from the last reported position, and moves the player there.
   * Zombie Stomp: the bounce lands STOMP.impactMs later and tags every opponent in play within reach.
   * Everyone is told (ability:used, with the new cooldown); a refused request gets the real cooldown
   * back (ability:ready). Malformed payloads and repeats are ignored silently.
   */
  special(rec: PlayerRecord, payload: unknown): void {
    const now = this.now();
    if (!this.live(rec) || !this.takeToken(rec, now)) return;
    const parsed = parseSpecial(payload);
    if (!parsed || parsed[0] <= rec.specialSeq) return;
    rec.specialSeq = parsed[0];
    const info = rec.info;
    const kind = rec.special;
    const refuse = (): void => {
      rec.socket.emit('ability:ready', Math.max(0, rec.specialReadyAt - now));
    };
    if (!kind || !this.play || this.pausedAt || rec.respawnAt > 0 || info.seq < 0 || now < rec.specialReadyAt) return refuse();
    const [, x, y, z] = parsed;
    const ox = info.x, oy = info.y, oz = info.z;
    if (kind === 'teleport') {
      const d = Math.hypot(x - ox, z - oz);
      const dy = y - oy;
      if (d > TELEPORT.distance + TELEPORT.slack || dy > TELEPORT.maxRise || dy < -TELEPORT.maxDrop) return refuse();
      info.x = x; info.y = y; info.z = z; info.vx = 0; info.vz = 0; info.vy = 0;
      rec.tally.teleports++;
      this.checkOpening(rec);
    } else {
      rec.stompTimer = setTimeout(() => this.resolveStomp(rec), STOMP.impactMs);
      this.reveal(rec, now); // offensive: shows where the stomp started (a Teleport never does)
    }
    rec.specialReadyAt = now + SPECIALS[kind].cooldownMs;
    rec.protectUntil = 0; // using an ability ends your own spawn protection, like swinging
    const msg: UsedMessage = [info.id, kind, info.x, info.y, info.z, SPECIALS[kind].cooldownMs, ox, oy, oz];
    this.emit('ability:used', msg);
  }

  /** Zombie Stomp impact: every opponent in play within the ring's reach, at about the same height, is tagged. */
  private resolveStomp(rec: PlayerRecord): void {
    rec.stompTimer = undefined;
    if (!this.live(rec) || rec.respawnAt > 0 || !this.play || this.pausedAt) return;
    const now = this.now();
    const a = rec.info;
    const hits: PlayerRecord[] = [];
    for (const p of this.players.values()) {
      if (p === rec) continue;
      const tag = this.canTag(rec, p, now);
      if (!tag && !this.shielded(rec, p, now)) continue;
      if (Math.hypot(p.info.x - a.x, p.info.z - a.z) > STOMP.radius || Math.abs(p.info.y - a.y) > STOMP.maxRise) continue;
      if (tag) hits.push(p);
      else p.tally.blocked++; // the ring reached a shielded foe
    }
    for (const p of hits) this.strike(rec, p, this.cb.stompDamage, now);
  }

  /**
   * Power-ups: the first valid request for a collectible wins it. Everything else is ignored without
   * a reply: malformed ids, unknown or already collected ones, players knocked out or not yet
   * placed, and players too far away by their last reported position.
   */
  collect(rec: PlayerRecord, payload: unknown): void {
    const now = this.now();
    if (!this.live(rec) || !this.takeToken(rec, now) || !this.play || this.pausedAt) return;
    const info = rec.info;
    const cid = parseCollect(payload);
    if (cid === null || rec.respawnAt > 0 || info.seq < 0) return;
    const c = this.collectibles.get(cid);
    if (!c || !canReach(info, POWERUP_POINTS[c.spot])) return;
    if (c.kind === 'health') return this.collectHealth(rec, c, cid);
    this.collectibles.delete(cid); // synchronous: a second request for it finds nothing
    const ability: AbilityKind = c.kind === 'mystery' ? ABILITY_KINDS[Math.floor(Math.random() * ABILITY_KINDS.length)] : c.kind;
    const durationMs = POWERUPS[ability].durationMs;
    rec.abilityUntil[ABILITY_INDEX[ability]] = now + durationMs; // picking it up again restarts it; never stacks
    rec.tally.powerups++;
    const msg: TakenMessage = [cid, info.id, ability, durationMs];
    this.emit('powerup:taken', msg);
    if (!c.supply) this.scheduleCollectible(c.spot);
    this.log(`${info.name} collected ${c.kind}${c.kind === 'mystery' ? ' → ' + ability : ''}`);
  }

  /**
   * The Full Health pickup (Survival: Phase 3.19.3; the player-versus-player modes: Phase 3.21.7): restores the taker's health at once,
   * to their own maximum. A player already at full health leaves it lying (it is not used up); an eliminated one can't reach
   * collect() at all. Another appears 25–40 s later.
   */
  private collectHealth(rec: PlayerRecord, c: Collectible, cid: number): void {
    const max = this.maxHealth(rec); // Survival: the upgraded maximum (Vitality, Phase 3.19.6)
    if ((this.healthMax <= 0 && !c.supply) || rec.hp <= 0 || rec.hp >= max) return;
    this.collectibles.delete(cid); // synchronous: a second request for it finds nothing
    rec.tally.powerups++;
    const msg: TakenMessage = [cid, rec.info.id, 'health', 0];
    this.emit('powerup:taken', msg);
    this.setHealth(rec, max, 'pickup', 0);
    if (!c.supply) this.scheduleHealth(c.spot);
    this.log(`${rec.info.name} collected Full Health`);
  }

  /**
   * Appearance changes (Phase 3.8), already validated: relayed to the others at most once per
   * LOOK_MIN_INTERVAL_MS. A faster change replaces the one waiting, so the newest always arrives
   * and nothing piles up. Returns false if rate-limited (the change is then ignored).
   */
  look(rec: PlayerRecord, look: LookWire): boolean {
    const now = this.now();
    if (!this.live(rec) || !this.takeToken(rec, now)) return false;
    rec.lookPending = look;
    if (rec.lookTimer) return true; // already waiting: it will relay this newer one
    const wait = rec.lookAt + LOOK_MIN_INTERVAL_MS - now;
    if (wait <= 0) this.applyLook(rec);
    else rec.lookTimer = setTimeout(() => this.applyLook(rec), wait);
    return true;
  }

  /**
   * Snowmen (Phase 3.9.5): the first click on a standing snowman knocks it over for everyone in this
   * world. Ignored without a reply while it is already down or rebuilding (no restart, nothing
   * duplicated), from players not placed yet or knocked out, and from too far away (by the last
   * reported position, with some slack for the time since). No score, no effect on the game.
   */
  snowmanHit(rec: PlayerRecord, payload: unknown): void {
    const now = this.now();
    if (!this.live(rec) || !this.takeToken(rec, now) || !this.play || this.pausedAt) return;
    const info = rec.info;
    const sid = parseSnowmanId(payload);
    if (sid === null || rec.respawnAt > 0 || info.seq < 0) return;
    const at = this.snowmanFell.get(sid);
    if (at !== undefined && now - at < SNOWMAN_CYCLE_MS) return;
    const spot = SNOWMAN_SPOTS[sid];
    if (Math.hypot(info.x - spot.x, info.z - spot.z) > SNOWMAN.reach + 3) return;
    this.snowmanFell.set(sid, now);
    const msg: SnowmanMessage = [sid, 0];
    this.emit('snowman:state', msg);
  }

  /**
   * Snowballs (Phase 3.10). Refill: a placed player in play, near the supply point (by the last
   * reported position, with some slack), not full, at most once per refillMinIntervalMs. Malformed
   * payloads and unknown ids are ignored silently; any other refusal is answered with the real count.
   */
  refill(rec: PlayerRecord, payload: unknown): void {
    const now = this.now();
    if (!this.live(rec) || !this.takeToken(rec, now)) return;
    if (!this.mode.snowballs) { rec.socket.emit('snowball:count', 0); return; } // none in this mode (Survival, Phase 3.21)
    const info = rec.info;
    const sid = parseSupplyId(payload, SNOWBALL_POINTS.length);
    if (sid === null || info.seq < 0) return;
    const spot = SNOWBALL_POINTS[sid];
    const near = Math.hypot(info.x - spot.x, info.z - spot.z) <= SNOWBALLS.supplyReach + SNOWBALLS.supplySlack
      && Math.abs(info.y - spot.y) <= SNOWBALLS.supplyRise + 0.3;
    const snow = info.snow ?? 0;
    if (!this.play || this.pausedAt || rec.respawnAt > 0 || !near || snow >= SNOWBALLS.capacity || now - rec.refillAt < SNOWBALLS.refillMinIntervalMs) {
      rec.socket.emit('snowball:count', snow);
      return;
    }
    rec.refillAt = now;
    info.snow = SNOWBALLS.capacity;
    const msg: RefilledMessage = [info.id, sid, info.snow];
    this.emit('snowball:refilled', msg);
  }

  /** Throw: a new throw counter, in play, at least one snowball, not faster than throwMinIntervalMs; never in a mode without snowballs. */
  throwSnowball(rec: PlayerRecord, payload: unknown): void {
    const now = this.now();
    if (!this.live(rec) || !this.takeToken(rec, now)) return;
    if (!this.mode.snowballs) { rec.socket.emit('snowball:count', 0); return; } // none in this mode (Survival, Phase 3.21)
    const info = rec.info;
    const parsed = parseThrow(payload);
    if (!parsed || info.seq < 0) return;
    const [seq, yaw, stop] = parsed;
    if (seq <= rec.throwSeq) return; // duplicate or out of date
    rec.throwSeq = seq;
    const snow = info.snow ?? 0;
    if (!this.play || this.pausedAt || rec.respawnAt > 0 || snow <= 0 || now - rec.throwAt < SNOWBALLS.throwMinIntervalMs) {
      rec.socket.emit('snowball:count', snow);
      return;
    }
    info.snow = snow - 1;
    rec.throwAt = now;
    rec.protectUntil = 0; // throwing ends your own spawn protection, like swinging (clients do the same)
    this.emit('snowball:thrown', thrownMessage(this.launch(rec, seq, wrapAngle(yaw), stop, now), now));
    this.reveal(rec, now);
  }

  // --- Radar (Phase 3.16.7) ---------------------------------------------------------------

  /** Whether `p` is an opponent of `rec` for radar purposes: everyone else in Free-for-All, the other team in team modes. */
  private opponents(rec: PlayerRecord, p: PlayerRecord): boolean {
    if (p === rec) return false;
    return !(this.teamMode && rec.team !== null && rec.team === p.team);
  }

  /**
   * An offensive action of `rec` was accepted (hit or miss): remember where, and tell the actor's
   * opponents. Called only after every check passed, so a refused or cooldown-blocked input never
   * gets here; the position is the server's last accepted one, never a client-sent value.
   */
  private reveal(rec: PlayerRecord, now: number): void {
    const info = rec.info;
    this.reveals.set(info.id, { x: info.x, z: info.z, at: now });
    const msg: RadarMessage = [info.id, info.x, info.z, 0];
    for (const p of this.players.values()) if (this.opponents(rec, p)) p.socket.emit('radar:ping', msg);
  }

  /** The pings still showing that `rec` may see (for world:init after a reconnect). */
  private radarFor(rec: PlayerRecord, now: number): RadarMessage[] {
    const out: RadarMessage[] = [];
    for (const [id, r] of this.reveals) {
      const who = this.players.get(id);
      if (!who || now - r.at >= RADAR_REVEAL_MS || !this.opponents(who, rec)) continue;
      out.push([id, r.x, r.z, now - r.at]);
    }
    return out;
  }

  // --- Appearance ------------------------------------------------------------------------

  /**
   * Relays a player's newest appearance change to everyone else in the world (Phase 3.8), unless
   * it's what they already wear. Called at most once per LOOK_MIN_INTERVAL_MS per player.
   */
  private applyLook(rec: PlayerRecord): void {
    rec.lookTimer = undefined;
    const look = rec.lookPending;
    rec.lookPending = null;
    if (!look || !this.live(rec)) return;
    if (look.every((v, i) => v === rec.info.look[i])) return;
    rec.info.look = look;
    // Free-for-All: changing species changes the abilities (a team mode's species is the team's).
    if (!this.teamMode) {
      const kit = abilitiesFor(this.mode, null, parseLook(look)?.species ?? 'alien');
      if (kit.special !== rec.special) rec.specialReadyAt = 0;
      rec.primary = kit.primary;
      rec.special = kit.special;
    }
    rec.lookAt = this.now();
    const msg: LookMessage = [rec.info.id, look];
    this.others(rec).emit('player:look', msg);
  }

  // --- Knockout game (Phase 3.1): the server decides tags, scores and respawns ---------

  /** A random respawn spot with nobody in play within 6 m (any spot if all are busy). */
  private pickRespawn(self: PlayerRecord): SpawnSpot {
    const clear = RESPAWN_POINTS.filter((s) => {
      for (const p of this.players.values()) {
        if (p !== self && p.respawnAt === 0 && Math.hypot(p.info.x - s.x, p.info.z - s.z) < 6) return false;
      }
      return true;
    });
    const list = clear.length ? clear : RESPAWN_POINTS;
    return list[Math.floor(Math.random() * list.length)];
  }

  /** Puts a knocked-out player back in play at a random spot, with spawn protection. */
  private respawn(rec: PlayerRecord): void {
    clearTimeout(rec.respawnTimer);
    if (!this.live(rec)) return;
    const s = this.pickRespawn(rec);
    const info = rec.info;
    rec.respawnAt = 0;
    rec.protectUntil = this.now() + SPAWN_PROTECTION_MS;
    rec.abilityUntil.fill(0); // already cleared by the tag; abilities never carry over a respawn
    info.x = s.x; info.y = s.y; info.z = s.z; info.yaw = s.yaw; info.vx = 0; info.vz = 0; info.vy = 0;
    const msg: RespawnMessage = [info.id, s.x, s.y, s.z, s.yaw, SPAWN_PROTECTION_MS];
    this.emit('player:respawn', msg);
    rec.knockUntil = 0;
    // An eliminated player returns with their health back: Survival (at an intermission) some of it, the other modes all of it (Phase 3.21.7).
    if (rec.hp <= 0) this.setHealth(rec, this.sv ? Math.min(this.maxHealth(rec), this.sv.reviveHealth) : this.maxHealth(rec), 'revive', 0);
  }

  private scheduleRespawn(rec: PlayerRecord): void {
    clearTimeout(rec.respawnTimer);
    rec.respawnTimer = setTimeout(() => this.respawn(rec), Math.max(0, rec.respawnAt - this.now()));
  }

  /**
   * Runs at the swing's impact moment: tags the nearest other player in play, unprotected,
   * within TAG_RANGE and inside the cone in front of the swinger (by the latest reported
   * positions). One tag per swing.
   */
  private resolveSwing(rec: PlayerRecord): void {
    if (!this.live(rec) || rec.respawnAt > 0 || this.pausedAt) return; // a swing still in the air when the game paused lands on nothing
    const now = this.now();
    const a = rec.info;
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    // The axe as in Phase 3.1; a species primary with its own reach and cone (Phase 3.16).
    const axe = rec.primary === 'axe';
    const def = PRIMARIES[rec.primary];
    const minDot = Math.cos(axe ? TAG_HALF_ANGLE : def.halfAngle);
    const maxRise = axe ? 1.2 : def.maxRise;
    // Survival (Phase 3.19.3): the attack is for the zombies (team mates are never hit).
    if (this.survival) {
      const shot = this.shotWeapon(rec);
      if (shot) return this.resolveShot(rec, shot);
      return this.resolvePulse(rec, axe ? TAG_HALF_ANGLE : def.halfAngle, maxRise);
    }
    let best: PlayerRecord | null = null;
    const reach = rec.swingReach;
    let bestD = reach;
    let stopped: PlayerRecord | null = null; // the nearest shielded foe the swing reached (Phase 3.18 statistic)
    let stoppedD = Infinity;
    for (const p of this.players.values()) {
      if (p === rec) continue;
      const tag = this.canTag(rec, p, now);
      if (!tag && !this.shielded(rec, p, now)) continue;
      const dx = p.info.x - a.x, dz = p.info.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > (tag ? bestD : reach) || Math.abs(p.info.y - a.y) > maxRise) continue;
      if (d > 0.3 && (dx * fx + dz * fz) / d < minDot) continue; // behind or beside the swinger
      if (!tag) {
        if (d < stoppedD) { stopped = p; stoppedD = d; }
        continue;
      }
      best = p;
      bestD = d;
    }
    // Counted when the shield stood between the swing and its target: the shielded player was nearer than whoever was hit (or nobody was).
    if (stopped && (!best || stoppedD <= bestD)) stopped.tally.blocked++;
    // A landed primary takes the species' damage; an Energy Pulse in Aliens vs. Zombies also pushes the opponent back (Phase 3.21.7).
    // A shielded or protected foe was never a candidate above, so a blocked attack neither hurts nor pushes.
    if (best) this.strike(rec, best, this.primaryDamage(rec), now, true);
  }

  /**
   * Flame Blaster (Phase 3.6.1): a click starts or continues the flame. A new flame grows from the
   * nozzle like the visible one; clicking during a flame keeps it at its length. Each click can tag
   * one player.
   */
  private startFlame(rec: PlayerRecord, reach: number, now: number): void {
    if (now > rec.flameUntil) rec.flameFrom = now;
    rec.flameUntil = now + POWERUPS.flame.puffMs;
    // Without a reach (not sent) assume nothing in the way; never beyond the flame's range.
    rec.flameReach = Math.min(this.cfg.flameRange, reach < 0 ? this.cfg.flameRange : reach);
    rec.flameTagged = false;
    if (!rec.flameTimer) rec.flameTimer = setTimeout(() => this.flameTick(rec), POWERUPS.flame.tickMs);
  }

  /** Checks a burning flame for a tag; reschedules itself until the flame goes out. */
  private flameTick(rec: PlayerRecord): void {
    rec.flameTimer = undefined;
    const now = this.now();
    // Gone, knocked out, out of Flame Blaster time, or the flame went out: stop checking.
    if (!this.live(rec) || rec.respawnAt > 0 || rec.abilityUntil[FLAME] <= now || now > rec.flameUntil) return;
    if (!rec.flameTagged) {
      const best = this.flameTarget(rec, Math.min(rec.flameReach, flameFront(now - rec.flameFrom, this.cfg.flameRange)), now);
      if (best) {
        rec.flameTagged = true; // this click has scored; the next click can tag again
        this.strike(rec, best, this.cb.flameDamage, now);
      }
    }
    rec.flameTimer = setTimeout(() => this.flameTick(rec), POWERUPS.flame.tickMs);
  }

  /**
   * The nearest taggable player inside the flame: ahead of the player (centre to centre at most
   * `reach`, along the flame's axis), within the flame's widening half-width of the axis, and at
   * about the same height. Uses the latest reported positions, like the axe.
   */
  private flameTarget(rec: PlayerRecord, reach: number, now: number): PlayerRecord | null {
    const f = POWERUPS.flame;
    const a = rec.info;
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    // The character's +x (the side the gadget is held on); the flame's axis is offset by nozzleSide.
    const sx = Math.cos(a.yaw), sz = -Math.sin(a.yaw);
    let best: PlayerRecord | null = null;
    let bestD = Infinity;
    for (const p of this.players.values()) {
      if (p === rec || !this.canTag(rec, p, now)) continue;
      const dx = p.info.x - a.x, dz = p.info.z - a.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > reach || Math.abs(p.info.y - a.y) > f.maxRise) continue;
      const side = Math.abs(dx * sx + dz * sz - f.nozzleSide);
      if (side > f.halfWidth + f.widen * ahead || ahead >= bestD) continue;
      best = p;
      bestD = ahead;
    }
    return best;
  }

  /** `p` is an opponent in play whose Protection Shield (and nothing else) makes them untaggable now (Phase 3.18: counted when an attack reaches one). */
  private shielded(by: PlayerRecord, p: PlayerRecord, now: number): boolean {
    if (p.respawnAt !== 0 || p.protectUntil > now || p.abilityUntil[SHIELD] <= now) return false;
    return !(this.teamMode && !this.mode.rules.friendlyTagging && by.team !== null && by.team === p.team);
  }

  /** The round's tally for a session (a reconnect keeps it), created on first use. */
  private tallyFor(key: string): Tally {
    let t = this.tallies.get(key);
    if (!t) this.tallies.set(key, (t = newTally()));
    return t;
  }

  /**
   * Accepted movement (Phase 3.18): the horizontal distance between two consecutive accepted positions, credited from a
   * budget that refills at MOVE_SPEED_CAP m/s (so no stream of messages adds more than a person could run), never for a
   * jump (the server's own respawns and teleports, lag spikes), and adding the map cell to the areas visited.
   */
  private measure(rec: PlayerRecord, x: number, z: number): void {
    const now = this.now();
    const t = rec.tally;
    const info = rec.info;
    if (info.seq >= 0 && t.lastAt > 0) {
      const dt = Math.min(1, (now - t.lastAt) / 1000);
      t.budget = Math.min(DISTANCE_BURST, t.budget + MOVE_SPEED_CAP * dt);
      const step = Math.hypot(x - info.x, z - info.z);
      if (step <= MOVE_JUMP + MOVE_SPEED_CAP * dt) {
        const credit = Math.min(step, t.budget);
        t.budget -= credit;
        t.distance += credit;
        if (credit > 0) t.cells.add((Math.floor(x / AREA_CELL) + 100) * 1000 + Math.floor(z / AREA_CELL) + 100);
      }
    }
    t.lastAt = now;
  }

  /** Survival (Phase 3.19.8): the upgrades a player took this match, in order (their record, else their session's); null elsewhere. */
  upgradesOf(rec: PlayerRecord | null, session: string | null): UpgradePick[] | null {
    if (!this.survival) return null;
    const b = rec ? rec.build : session ? this.builds.get(session) : undefined;
    return b ? b.picks.map((p) => ({ ...p })) : [];
  }

  /** What the round measured for a player (their record if in the game, else the kept tally), as sent with the results. */
  statsOf(rec: PlayerRecord | null, session: string | null): PlayerStats {
    const t = rec ? rec.tally : session ? this.tallies.get(session) : undefined;
    if (!t) return { ...EMPTY_STATS };
    return { powerups: t.powerups, teleports: t.teleports, blocked: t.blocked, distance: Math.floor(t.distance), areas: t.cells.size };
  }

  /**
   * Can `by` tag `p` right now? `p` in play and unprotected, and (team modes without friendly tagging,
   * Phase 3.16) on the other team. Every way of tagging asks this.
   */
  private canTag(by: PlayerRecord, p: PlayerRecord, now: number): boolean {
    if (!taggable(p, now)) return false;
    return !(this.teamMode && !this.mode.rules.friendlyTagging && by.team !== null && by.team === p.team);
  }

  /** The species a player fights as in a team mode (Aliens vs. Zombies), or null in Free-for-All. */
  private teamSpecies(rec: PlayerRecord): CombatSpecies | null {
    return this.mode.rules.teams === 'two-teams' && rec.team ? (TEAM_SPECIES[rec.team] as CombatSpecies) : null;
  }

  /** What one landed primary attack of `rec` takes from a player (HP): the species' in Aliens vs. Zombies, the same for everybody in Free-for-All. */
  private primaryDamage(rec: PlayerRecord): number {
    return primaryDamageFor(this.cb, this.teamSpecies(rec));
  }

  /**
   * `rec`'s attack landed on `victim` (Phase 3.21.7: health-based fights; every way of tagging comes here: the primary, the Flame
   * Blaster, a snowball, a Zombie Stomp): it takes `damage`, and everyone hears the health. Only at 0 is the victim eliminated (the
   * score, the team total and the respawn countdown are knockout()'s, as before); otherwise the Energy Pulse may push them back
   * (`push`). A foe who can't be tagged (a team mate, shielded, protected, already down) is never hurt or pushed.
   */
  private strike(rec: PlayerRecord, victim: PlayerRecord, damage: number, now: number, push = false): void {
    if (!this.play || this.pausedAt) return; // the round is over (or not started): nothing counts
    if (!this.canTag(rec, victim, now) || victim.hp <= 0) return;
    const hp = Math.max(0, victim.hp - Math.max(0, damage));
    this.setHealth(victim, hp, 'hit', rec.info.id);
    if (hp <= 0) return this.knockout(rec, victim, now);
    if (push) this.pushPlayer(rec, victim, now);
  }

  /**
   * The Energy Pulse's knockback on a player (Phase 3.21.7, Aliens vs. Zombies only): the alien species' distance, straight away from
   * the attacker. Never while a shove is still running on the victim (no accumulation). The victim's page carries it out with its own
   * collision, so nobody is pushed through a wall; this message only decides whether, which way and how far.
   */
  private pushPlayer(by: PlayerRecord, victim: PlayerRecord, now: number): void {
    if (by.primary === 'axe' || by.abilityUntil[FLAME] > now) return;
    const dist = playerKnockback(this.cb, this.teamSpecies(by), by.primary);
    if (!(dist > 0) || now < victim.knockUntil) return;
    const a = by.info, v = victim.info;
    let dx = v.x - a.x, dz = v.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.05) { dx /= len; dz /= len; } else { dx = Math.sin(a.yaw); dz = Math.cos(a.yaw); } // standing on each other: along the attacker's facing
    const { durationMs, gapMs } = this.cb.knock;
    victim.knockUntil = now + durationMs + gapMs;
    const msg: KnockMessage = [v.id, Math.round(dx * 100) / 100, Math.round(dz * 100) / 100, dist, durationMs];
    this.emit('player:knock', msg);
  }

  /** `rec` defeated `best` (health 0): scores, the three-second respawn and the knockout message (axe, flame and snowball alike). */
  private knockout(rec: PlayerRecord, best: PlayerRecord, now: number): void {
    if (!this.play) return; // the round is over (or not started): nothing scores
    if (!this.canTag(rec, best, now)) return; // a team mate (or already down): never scores
    const a = rec.info;
    a.ko++;
    if (this.teamMode && rec.team) this.teamScores[rec.team]++;
    this.takeOut(best, a.id, a.ko, now);
    this.log(`${a.name} tagged ${best.info.name} (${a.ko} knockouts / ${best.info.out} times out)`);
  }

  /** A bot's swipe landed on `best` (Phase 3.18.3A): the same knockout as any tag, credited to the bot (and, in a team mode, to the zombies); in Survival, damage. */
  private botTag(bot: BotView, best: PlayerRecord): void {
    const now = this.now();
    if (!this.play || this.pausedAt || this.disposed || !this.live(best) || !taggable(best, now)) return;
    if (this.survival) return this.hurt(best, bot, now);
    // Development bots in a player-versus-player round: a swipe takes the zombie's damage, like a zombie player's.
    if (best.hp <= 0) return;
    const hp = Math.max(0, best.hp - this.cb.species.zombie.primaryDamage);
    this.setHealth(best, hp, 'hit', bot.id);
    if (hp > 0) return;
    if (this.teamMode) this.teamScores.zombies++;
    this.takeOut(best, bot.id, bot.tags, now);
    this.log(`bot #${bot.id} tagged ${best.info.name} (${best.info.out} times out)`);
  }

  /** The victim's side of every tag: out for the respawn time, equipment and snowballs gone, and everyone told (`by` may be a bot). */
  private takeOut(best: PlayerRecord, by: number, byKnockouts: number, now: number, hold = RESPAWN_MS, shown = hold): void {
    const v = best.info;
    v.out++;
    v.vx = 0; v.vz = 0; v.vy = 0;
    v.snow = 0; // a knockout empties the snowball pockets (clients do the same on player:ko)
    best.respawnAt = now + hold;
    best.protectUntil = 0;
    best.abilityUntil.fill(0);
    best.boostUntil.fill(0);
    this.stopOpening(best);
    this.scheduleRespawn(best);
    clearTimeout(best.stompTimer); // a stomp still in the air when its zombie is tagged lands on nothing
    best.stompTimer = undefined;
    const msg: KnockoutMessage = this.teamMode && !this.survival
      ? [v.id, by, byKnockouts, v.out, shown, this.teamScores.aliens, this.teamScores.zombies]
      : [v.id, by, byKnockouts, v.out, shown];
    this.emit('player:ko', msg);
  }

  // --- Power-ups (Phase 3.5): the server places them, accepts pickups and keeps the ability timers ---

  private pickKind(): CollectibleKind {
    const w = COLLECTIBLES.weights;
    let total = 0;
    for (const k of this.kinds) total += Math.max(0, w[k]);
    let r = Math.random() * total;
    for (const k of this.kinds) {
      r -= Math.max(0, w[k]);
      if (r < 0) return k;
    }
    return this.kinds[0] ?? 'mystery';
  }

  /**
   * A random free spot (never one holding a power-up, and not `avoid`, the spot just emptied, unless
   * nothing else is free). Preferred: away from other power-ups and from players in play; then
   * just away from players; then anywhere free.
   */
  private pickSpot(avoid: number, pool: readonly number[] | null = null): number | null {
    const used = new Set<number>();
    for (const c of this.collectibles.values()) used.add(c.spot);
    for (const c of this.crates.values()) used.add(c.spot);
    const quality = (i: number): number => {
      const s = POWERUP_POINTS[i];
      for (const p of this.players.values()) {
        if (p.respawnAt === 0 && Math.hypot(p.info.x - s.x, p.info.z - s.z) < COLLECTIBLES.playerClearance) return 0;
      }
      for (const c of this.collectibles.values()) {
        const o = POWERUP_POINTS[c.spot];
        if (Math.hypot(o.x - s.x, o.z - s.z) < COLLECTIBLES.minSpacing) return 1;
      }
      return 2;
    };
    const free: number[] = [];
    if (pool) { for (const i of pool) if (!used.has(i) && i !== avoid) free.push(i); }
    else for (let i = 0; i < POWERUP_POINTS.length; i++) if (!used.has(i) && i !== avoid) free.push(i);
    if (free.length === 0) return avoid >= 0 && !used.has(avoid) ? avoid : null;
    const scored = free.map((i) => [i, quality(i)] as const);
    for (const level of [2, 1, 0]) {
      const list = scored.filter(([, q]) => q >= level);
      if (list.length) return list[Math.floor(Math.random() * list.length)][0];
    }
    return null;
  }

  /** Collectibles of the random kinds lying in the town (Survival's Full Health pickups are counted apart; a Supply Drop's never count). */
  private countOf(health: boolean): number {
    let n = 0;
    for (const c of this.collectibles.values()) if (!c.supply && (c.kind === 'health') === health) n++;
    return n;
  }

  private spawnCollectible(avoid = -1): void {
    if (this.disposed || this.countOf(false) >= this.maxPowerups) return;
    const spot = this.pickSpot(avoid);
    if (spot === null) return;
    const c: Collectible = { id: this.nextCollectibleId++, kind: this.pickKind(), spot };
    this.collectibles.set(c.id, c);
    this.emit('powerup:spawned', collectibleMessage(c));
  }

  /** A Full Health pickup on reachable ground (Survival: Phase 3.19.3; the other modes: Phase 3.21.7; never while a Survival match is over). */
  private spawnHealth(avoid = -1): void {
    if (this.disposed || this.director?.over || this.countOf(true) >= this.healthMax) return;
    const spot = this.pickSpot(avoid, this.healthSpots);
    if (spot === null) return;
    const c: Collectible = { id: this.nextCollectibleId++, kind: 'health', spot };
    this.collectibles.set(c.id, c);
    this.emit('powerup:spawned', collectibleMessage(c));
  }

  /**
   * The Supply Drop event (Phase 3.21.10): its pickups appear on free spots of reachable ground, near the players when there are enough such
   * spots. They are on top of the usual ones and never replaced.
   */
  private dropSupplies(): void {
    const { count, nearPlayers } = WAVE_EVENTS.supplyDrop;
    const near = this.healthSpots.filter((i) => [...this.players.values()].some((p) => Math.hypot(p.info.x - POWERUP_POINTS[i].x, p.info.z - POWERUP_POINTS[i].z) <= nearPlayers));
    for (const kind of supplyKinds(Math.random)) {
      const spot = this.pickSpot(-1, near.length >= count * 2 ? near : this.healthSpots);
      if (spot === null) return;
      const c: Collectible = { id: this.nextCollectibleId++, kind, spot, supply: true };
      this.collectibles.set(c.id, c);
      this.emit('powerup:spawned', collectibleMessage(c));
    }
  }

  /** Its wave is over: what nobody took goes. */
  private clearSupplies(): void {
    const ids: number[] = [];
    for (const c of this.collectibles.values()) if (c.supply) ids.push(c.id);
    for (const id of ids) this.collectibles.delete(id);
    if (ids.length && !this.disposed) this.emit('powerup:gone', ids);
  }

  /** A taken Full Health pickup is replaced after a random delay (healthRespawnMinMs–healthRespawnMaxMs). */
  private scheduleHealth(emptied: number): void {
    const { min, max } = this.healthRespawn;
    this.later(min + Math.random() * Math.max(0, max - min), () => this.spawnHealth(emptied));
  }

  /** A replacement appears after a random delay (COLLECTIBLES.respawnMinMs–respawnMaxMs). */
  private scheduleCollectible(emptied: number): void {
    const { respawnMinMs: min, respawnMaxMs: max } = COLLECTIBLES;
    this.later(min + Math.random() * (max - min), () => this.spawnCollectible(emptied));
  }

  // --- Snowmen ----------------------------------------------------------------------------

  /** Snowmen still collapsing, lying in a pile or rebuilding, as [id, ms since they fell]. */
  private activeSnowmen(now: number): SnowmanMessage[] {
    const out: SnowmanMessage[] = [];
    for (const [id, at] of this.snowmanFell) {
      if (now - at < SNOWMAN_CYCLE_MS) out.push([id, now - at]);
      else this.snowmanFell.delete(id);
    }
    return out;
  }

  // --- Snowballs (Phase 3.10): the server flies every snowball and decides hits ---------------

  /**
   * The first taggable player (not the thrower) the snowball meets between `s0` and `s1` metres
   * along its path: its centre within hitRadius of the path (horizontally) and the snowball at body
   * height there. Swept, so a fast snowball never skips anyone between two ticks. Latest reported
   * positions, like the axe and the flame.
   */
  private flightTarget(f: Flight, s0: number, s1: number, now: number): { p: PlayerRecord; s: number } | null {
    let best: PlayerRecord | null = null;
    let bestS = Infinity;
    const handY = f.oy + SNOWBALLS.handUp;
    for (const p of this.players.values()) {
      if (p === f.owner || !this.canTag(f.owner, p, now) || p.info.seq < 0) continue;
      const s = snowballSweep(f.bx, f.bz, f.dx, f.dz, handY, s0, s1, p.info.x, p.info.y, p.info.z);
      if (s < 0 || s >= bestS) continue;
      best = p;
      bestS = s;
    }
    return best ? { p: best, s: bestS } : null;
  }

  /** Advances every snowball to now: hits end it (one knockout per snowball), the end of its path removes it. */
  private flightTick(): void {
    const now = this.now();
    for (const f of this.flights.values()) {
      if (!this.live(f.owner)) { this.flights.delete(f.id); continue; } // thrower left: no one to score
      if (now < f.releaseAt) continue;
      const s1 = Math.min(f.stop, SNOWBALLS.handAhead + (SNOWBALLS.speed * (now - f.releaseAt)) / 1000);
      const hit = this.flightTarget(f, f.s, s1, now);
      if (hit) {
        this.flights.delete(f.id); // synchronous: never scores twice
        const x = f.bx + f.dx * hit.s, z = f.bz + f.dz * hit.s;
        const msg: SnowHitMessage = [f.id, hit.p.info.id, x, f.oy + SNOWBALLS.handUp + snowballHeight(hit.s), z];
        this.emit('snowball:hit', msg);
        this.strike(f.owner, hit.p, this.cb.snowballDamage, now);
        continue;
      }
      f.s = s1;
      if (s1 >= f.stop || now - f.releaseAt > SNOWBALL_MAX_FLIGHT_S * 1000 + 100) this.flights.delete(f.id);
    }
    if (this.flights.size === 0) {
      clearInterval(this.flightTimer);
      this.flightTimer = undefined;
    }
  }

  private launch(rec: PlayerRecord, seq: number, yaw: number, stop: number, now: number): Flight {
    const a = rec.info;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    // The character's +x is (cos yaw, -sin yaw); the throwing hand is on its right (handSide < 0).
    const f: Flight = {
      id: this.nextFlightId++, owner: rec, seq, ox: a.x, oy: a.y, oz: a.z, yaw,
      bx: a.x + Math.cos(yaw) * SNOWBALLS.handSide, bz: a.z - Math.sin(yaw) * SNOWBALLS.handSide,
      dx, dz, stop: Math.max(SNOWBALLS.handAhead, stop), thrownAt: now, releaseAt: now + SNOWBALLS.releaseMs, s: SNOWBALLS.handAhead,
    };
    this.flights.set(f.id, f);
    this.flightTimer ??= setInterval(() => this.flightTick(), SNOWBALLS.tickMs);
    return f;
  }

  // --- Mystery crates (Phase 3.21.11, shared/crates.ts): only while a Survival wave is being fought -----------------

  /** A wave's fight begins: from `firstWave` on, crates come. */
  private startCrates(wave: number): void {
    const t = this.sv?.crates;
    if (!t || this.disposed || t.max < 1 || wave < t.firstWave || !this.healthSpots.length) return;
    this.cratesOn = true;
    this.nextCrate(t.firstMinMs, t.firstMaxMs);
  }

  /** The fight is over, however it ended: no more crates, and those nobody opened go (one being opened too). */
  private endCrates(): void {
    this.cratesOn = false;
    this.cancel(this.crateTimer);
    this.crateTimer = null;
    if (!this.crates.size) return;
    const ids = [...this.crates.keys()];
    for (const c of this.crates.values()) {
      this.cancel(c.timer);
      if (c.opener) c.opener.crate = null;
    }
    this.crates.clear();
    if (!this.disposed) this.emit('crate:gone', ids);
  }

  /** The next crate in a random time between the two, unless one is on its way already. */
  private nextCrate(minMs: number, maxMs: number): void {
    if (!this.cratesOn || this.crateTimer) return;
    this.crateTimer = this.later(minMs + Math.random() * Math.max(0, maxMs - minMs), () => {
      this.crateTimer = null;
      this.spawnCrate();
    });
  }

  private spawnCrate(): void {
    const t = this.sv?.crates;
    if (!t || !this.cratesOn || this.crates.size >= t.max) return; // full: opening one schedules the next
    const spot = this.crateSpot();
    if (spot === null) return this.nextCrate(CRATES.retryMs, CRATES.retryMs);
    const c: Crate = { id: this.nextCrateId++, spot, opener: null, since: 0, timer: null };
    this.crates.set(c.id, c);
    this.emit('crate:spawned', crateMessage(c, this.now()));
    this.log(`mystery crate #${c.id} at ${POWERUP_POINTS[spot].x}, ${POWERUP_POINTS[spot].z}`);
    this.nextCrate(t.respawnMinMs, t.respawnMaxMs);
  }

  /**
   * Where the next crate goes: open, reachable ground (the Full Health pickups' spots), clear of the players, the zombies, the pickups and the
   * other crate; a detour away from the nearest player when there is such a spot, otherwise any of the rest. Null: none right now.
   */
  private crateSpot(): number | null {
    const good: number[] = [], ideal: number[] = [];
    for (const i of this.healthSpots) {
      const s = POWERUP_POINTS[i];
      const near = (x: number, z: number, d: number): boolean => Math.hypot(x - s.x, z - s.z) < d;
      let clear = true, nearest = Infinity;
      for (const p of this.players.values()) if (p.respawnAt === 0) nearest = Math.min(nearest, Math.hypot(p.info.x - s.x, p.info.z - s.z));
      if (nearest < CRATES.playerClearance) continue;
      for (const c of this.collectibles.values()) if (near(POWERUP_POINTS[c.spot].x, POWERUP_POINTS[c.spot].z, CRATES.spacing)) clear = false;
      for (const c of this.crates.values()) if (near(POWERUP_POINTS[c.spot].x, POWERUP_POINTS[c.spot].z, CRATES.spacing)) clear = false;
      this.bots?.forEachActive((b) => { if (near(b.x, b.z, CRATES.zombieClearance)) clear = false; });
      if (!clear) continue;
      good.push(i);
      if (nearest >= CRATES.idealMin && nearest <= CRATES.idealMax) ideal.push(i);
    }
    const list = ideal.length ? ideal : good;
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  }

  /**
   * `crate:open`: `rec` starts to open a crate they stand by. It takes CRATES.openMs on the world's clock (a pause holds it), during which
   * the player can move, fight and be hurt as usual; leaving its reach or going down stops it. The first to start has it; nobody else can
   * open it meanwhile. What is inside is decided here, when it is open: the page has no say in it.
   */
  openCrate(rec: PlayerRecord, payload: unknown): CrateReply {
    if (!this.live(rec)) return { ok: false, code: 'not-in-game' };
    if (!this.sv) return { ok: false, code: 'not-survival' };
    if (!this.takeToken(rec, this.now())) return { ok: false, code: 'bad-request' };
    const id = parseCrateOpen(payload);
    if (id === null) return { ok: false, code: 'bad-request' };
    if (this.pausedAt) return { ok: false, code: 'paused' };
    if (rec.respawnAt > 0 || rec.hp <= 0) return { ok: false, code: 'down' };
    const c = this.crates.get(id);
    if (!c || !this.play) return { ok: false, code: 'gone' };
    if (rec.info.seq < 0 || !nearCrate(rec.info, POWERUP_POINTS[c.spot], true)) return { ok: false, code: 'too-far' };
    if (c.opener === rec) return { ok: true }; // asked again: it goes on as it was
    if (c.opener || rec.crate) return { ok: false, code: 'busy' };
    c.opener = rec;
    c.since = this.now();
    c.timer = this.later(CRATES.openMs, () => this.crateOpened(c));
    rec.crate = c;
    this.emit('crate:opening', [c.id, rec.info.id]);
    return { ok: true };
  }

  /** The player moved: too far from the crate they were opening, it is closed again. */
  private checkOpening(rec: PlayerRecord): void {
    if (rec.crate && !nearCrate(rec.info, POWERUP_POINTS[rec.crate.spot], true)) this.stopOpening(rec);
  }

  private stopOpening(rec: PlayerRecord): void {
    const c = rec.crate;
    if (!c) return;
    rec.crate = null;
    this.cancel(c.timer);
    c.timer = null;
    c.opener = null;
    if (!this.disposed && this.crates.has(c.id)) this.emit('crate:opening', [c.id, 0]);
  }

  /** The time is up: the crate is used up, once and for all, and its opener has the reward. */
  private crateOpened(c: Crate): void {
    const rec = c.opener;
    c.timer = null;
    if (!rec || !this.crates.has(c.id)) return;
    if (!this.live(rec) || rec.respawnAt > 0 || !this.play || !nearCrate(rec.info, POWERUP_POINTS[c.spot], true)) return this.stopOpening(rec);
    this.crates.delete(c.id);
    c.opener = null;
    rec.crate = null;
    rec.tally.powerups++;
    const msg = this.reward(rec, c.id);
    this.emit('crate:opened', msg);
    this.log(`${rec.info.name} opened mystery crate #${c.id}: ${CRATE_REWARD_DEFS[msg[2]].name}${msg[4] ? ` (${msg[4]} ${msg[5]})` : ''}`);
    this.nextCrate(this.sv!.crates.respawnMinMs, this.sv!.crates.respawnMaxMs);
  }

  /** Rolls and gives `rec` the reward of crate `id`: never something they have already or have no use for, and never on top of itself. */
  private reward(rec: PlayerRecord, id: number): CrateOpenedMessage {
    const now = this.now();
    const b = rec.build;
    const base = (this.shotWeapon(rec) ?? PRIMARIES[rec.primary]).cooldownMs;
    const open = availableUpgrades(b.levels, b.weapon);
    const plan = this.sv!.crates.plan;
    const wanted = plan?.length ? plan[this.crateRewards++ % plan.length] : undefined;
    let kind: CrateRewardId | null = rollReward({
      hurt: rec.hp < this.maxHp(b),
      shielded: rec.abilityUntil[SHIELD] > now,
      fast: rec.abilityUntil[ABILITY_INDEX.speed] > now || this.boosted(rec, 'speed'),
      damage: this.boosted(rec, 'damage'),
      rapid: this.boosted(rec, 'rapid'),
      rapidHelps: upgradedCooldownMs(base, this.pace(rec, true)) < upgradedCooldownMs(base, this.pace(rec, false)),
      upgrades: open.length,
    }, this.crateDice, wanted);
    // Nothing would be new (all of it active, every upgrade maxed): the boost that would end first runs its full time again.
    kind ??= BOOST_IDS.filter((k) => this.boosted(rec, k)).sort((x, y) => rec.boostUntil[BOOST_INDEX[x]] - rec.boostUntil[BOOST_INDEX[y]])[0] ?? 'shield';
    switch (kind) {
      case 'health':
        this.setHealth(rec, this.maxHp(b), 'pickup', 0);
        return [id, rec.info.id, kind, 0];
      case 'shield': // the power-up's own shield, on the power-up's own timer
        rec.abilityUntil[SHIELD] = now + POWERUPS.shield.durationMs;
        return [id, rec.info.id, kind, POWERUPS.shield.durationMs];
      case 'upgrade': {
        const up = open[Math.min(open.length - 1, Math.floor(this.crateDice() * open.length))];
        return [id, rec.info.id, kind, 0, up, this.applyUpgrade(b, up, false)];
      }
      default:
        rec.boostUntil[BOOST_INDEX[kind]] = now + boostMs(kind); // set, never added to
        return [id, rec.info.id, kind, boostMs(kind)];
    }
  }

  private boosted(rec: PlayerRecord, kind: 'damage' | 'speed' | 'rapid'): boolean {
    return rec.boostUntil[BOOST_INDEX[kind]] > this.now();
  }

  private boostsLeft(rec: PlayerRecord): BoostTimes {
    const now = this.now();
    return rec.boostUntil.map((t) => Math.max(0, t - now)) as BoostTimes;
  }

  /** Snowball flights in progress, for late joiners. */
  private activeFlights(now: number): ThrownMessage[] {
    return [...this.flights.values()].map((f) => thrownMessage(f, now));
  }

  /** Test and log aid: what this world holds right now. */
  describe(): { players: number; powerups: number; health: number; flights: number; snowmenDown: number; play: boolean; timers: number; teams: Record<TeamId, number> | null; bots: number; paused: boolean; crates: number } {
    let stomps = 0;
    for (const p of this.players.values()) if (p.stompTimer) stomps++;
    return {
      players: this.players.size, powerups: this.countOf(false), health: this.countOf(true), flights: this.flights.size, snowmenDown: this.activeSnowmen(this.now()).length,
      play: this.play, timers: this.timers.size + (this.flightTimer ? 1 : 0) + stomps + (this.bots?.running ? 1 : 0), teams: this.teamMode ? { ...this.teamScores } : null,
      bots: this.bots?.active ?? 0, paused: this.paused, crates: this.crates.size,
    };
  }
}

// --- Helpers (no world state) ---------------------------------------------------------------

/** A small stable number from a string (seeds the bots' placement from the world's channel name). */
function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The record as sent to clients, with the countdowns as "ms from now". */
function wire(rec: PlayerRecord, now = Date.now()): PlayerInfo {
  rec.info.down = rec.respawnAt > 0 ? Math.max(1, rec.respawnAt - now) : 0;
  rec.info.protect = Math.max(0, rec.protectUntil - now);
  const a = rec.info.abilities;
  for (let i = 0; i < a.length; i++) a[i] = Math.max(0, rec.abilityUntil[i] - now);
  if (rec.info.special !== undefined) rec.info.special = Math.max(0, rec.specialReadyAt - now);
  return rec.info;
}

/** In play and unprotected: spawn protection and the Protection Shield power-up each save you. */
function taggable(p: PlayerRecord, now: number): boolean {
  return p.respawnAt === 0 && p.protectUntil <= now && p.abilityUntil[SHIELD] <= now;
}

/** Power-up spots on the ground (indices into POWERUP_POINTS): where the player-versus-player modes' Full Health pickups may lie. */
const GROUND_SPOTS: readonly number[] = POWERUP_POINTS.map((p, i) => ({ p, i })).filter(({ p }) => p.y <= 0.5).map(({ i }) => i);

function collectibleMessage(c: Collectible): CollectibleMessage {
  const s = POWERUP_POINTS[c.spot];
  return [c.id, c.kind, s.x, s.y, s.z];
}

function crateMessage(c: Crate, now: number): CrateMessage {
  const s = POWERUP_POINTS[c.spot];
  return [c.id, s.x, s.y, s.z, c.opener?.info.id ?? 0, c.opener ? Math.max(0, now - c.since) : 0];
}

/** Can this player touch the power-up at `s`, judging by its last reported position? */
function canReach(info: PlayerInfo, s: (typeof POWERUP_POINTS)[number]): boolean {
  const dy = info.y - s.y;
  return Math.hypot(info.x - s.x, info.z - s.z) <= COLLECTIBLES.serverReach && dy >= -COLLECTIBLES.serverBelow && dy <= COLLECTIBLES.serverAbove;
}

function thrownMessage(f: Flight, now: number): ThrownMessage {
  return [f.id, f.owner.info.id, f.seq, f.ox, f.oy, f.oz, f.yaw, f.stop, f.owner.info.snow ?? 0, now - f.thrownAt];
}
