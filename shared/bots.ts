/**
 * Zombie bots (Phase 3.18.3A): the wire format and the tunables, shared by the server (which plays them) and the
 * browser (which draws them). Keep this file free of runtime imports and non-erasable TypeScript syntax.
 *
 * Bots are not players: they have no connection, no room place and no player id. They live inside one round's world,
 * are simulated only by the server (server/bots.ts) on the shared navigation grid (shared/nav-grid.ts), and reach pages
 * as a small stream of snapshots. Their ids start at BOT_ID_BASE so they can never be taken for a player's id.
 */

/** Bot ids are BOT_ID_BASE + n (n counts from 0 in each world): above every player id, so a `player:ko` can name a bot as the tagger. */
export const BOT_ID_BASE = 1_000_000;
export const isBotId = (id: number): boolean => id >= BOT_ID_BASE;

/** What a bot is doing (see server/bots.ts). The numbers travel on the wire. */
export const BotState = {
  Idle: 0,
  Wander: 1,
  Pursue: 2,
  Navigate: 3,
  Tag: 4,
  Recover: 5,
  Inactive: 6,
} as const;
export type BotStateId = (typeof BotState)[keyof typeof BotState];
export const BOT_STATE_NAMES = ['idle', 'wander', 'pursue', 'navigate', 'tag', 'recover', 'inactive'] as const;

/**
 * One bot on the wire: [id, x, z, yaw, speed, state, swing]. Position in metres (centimetres kept), yaw in radians as the
 * characters use it (the direction of travel is (sin yaw, cos yaw)), speed in m/s along it, the BotState, and a swing counter
 * that counts up with every tagging swipe (the page plays the swipe when it changes). Height is the town's ground.
 * A zombie that is hurt also carries its health left in percent (1–99) as a 9th entry, in the full lists only: a page that joins or
 * reconnects learns how hurt each zombie is (its health bar); later hits tell it exactly (zombie:hit).
 * Survival's zombies add their kind (Phase 3.19.7: 0 Normal, 1 Runner, 2 Tank; shared/survival.ts ZOMBIE_KINDS); without it, Normal.
 */
export type BotWire = [id: number, x: number, z: number, yaw: number, speed: number, state: number, swing: number, kind?: number, hp?: number];

/**
 * A snapshot: `n` counts up with every one (pages ignore an older one), `full` says the list is every bot in the world
 * (sent about every two seconds and in world:init), otherwise only the bots that changed since the last one.
 * A bot in state Inactive is gone.
 */
export interface BotsMessage {
  n: number;
  full?: 1;
  bots: BotWire[];
}

/** Tunables. Distances in metres, times in milliseconds, speeds in m/s. Players walk at 4.2 and sprint at 6.5. */
export const BOT_TUNING = {
  /** The simulation step and the snapshot rate (one tick = one snapshot of what changed). */
  tickMs: 100,
  /** Every this many ticks the snapshot is the full list (late and re-synchronising pages). */
  fullEvery: 20,
  /** Speeds: wandering, and chasing an alien (slower than a walking player, so a runner always gets away). */
  wanderSpeed: 1.5,
  pursueSpeed: 3.2,
  /** Turning rate (rad/s) and acceleration (m/s²) of the visible movement. */
  turnRate: 7,
  accel: 9,
  /** An alien is noticed within this distance (with a clear line; any distance up to `hearRange` counts without), and lost beyond `loseRange`. */
  detectRange: 28,
  hearRange: 9,
  loseRange: 40,
  /** How often a bot looks for a target (ms; staggered between bots). */
  scanMs: 400,
  /** Tagging: reach to start a swipe (centre to centre), the impact comes SWING_IMPACT_MS later if still in reach (tagSlack), then this long before the next. */
  tagRange: 1.35,
  tagSlack: 1.6,
  tagCooldownMs: 1600,
  /** A player above this height over the ground (a roof, a ledge) is out of reach: the zombies gather beneath instead of chasing; ordinary jumps stay below it. A swipe reaches up to `tagHeight`. */
  chaseHeight: 2.0,
  tagHeight: 1.0,
  /** Idle pauses between wandering legs, and how far a wander goal is. */
  idleMs: [500, 2600],
  wanderLeg: [6, 28],
  /** Path requests: a chasing bot re-plans at most this often, and the server computes at most this many paths per tick (the rest wait their turn). */
  repathMs: 800,
  pathsPerTick: 6,
  /** A* gives up after expanding this many cells. */
  maxExpand: 9000,
  /** Stuck: less than `stuckDist` covered in `stuckMs` while moving → Recover for `recoverMs`; after `stuckGiveUp` in a row the bot is put on a free spot. */
  stuckMs: 1500,
  stuckDist: 0.25,
  recoverMs: 700,
  stuckGiveUp: 4,
  /** Bots keep this far apart (centre to centre) when they can, pushing each other apart at up to `separationSpeed`. */
  separation: 0.95,
  separationSpeed: 1.6,
  /** The most bots a room may be given (the development setting is clamped to it). Experimental above 16. */
  maxBots: 48,
} as const;
