/**
 * Zombie bots (Phase 3.18.3A): the server-side simulation of computer-controlled zombies inside one round's world.
 *
 * A BotManager belongs to one GameWorld and dies with it: it has its own timer (started when play starts, stopped when
 * play stops and in dispose()), its own bots with ids BOT_ID_BASE + n, and no sockets. It never touches another room.
 * The world supplies the players to hunt and the tagging rules (BotHost); the manager moves the bots on the shared
 * navigation grid (server/navigation.ts) and reports what changed once per tick as a BotsMessage.
 *
 * Behaviour is a small state machine per bot (BotState): Idle (a short pause), Wander (towards a goal somewhere in the
 * town), Pursue (an alien in a clear line: straight at it), Navigate (the line is blocked: follow an A* path around the
 * obstacles), Tag (stand and swipe), Recover (stuck: back away, then wander on), Inactive (gone). Everything is bounded:
 * one tick every BOT_TUNING.tickMs for the whole world, targets scanned every scanMs (staggered), a few paths per tick
 * (the rest wait their turn), no allocation in the loop except the snapshot's list.
 *
 * Phase 3.21.2 (behaviour): on top of those wire states each bot has a behaviour mode (BotMode, server-only: the pages never
 * see it). A hunter Pursues (fanning out on its own line, leading a moving player a little), Repositions round the player when
 * the way in is taken (claimed slots on an inner ring, then an outer ring to wait its turn), Attacks, Gathers beneath a player
 * out of reach (each on its own claimed spot, shuffling now and then), Searches the last known spot when its player vanishes,
 * Recovers and, still hunting, gets Unstuck (backs off further each time, then plans afresh). Decisions (which player, which
 * slot) are taken on a staggered per-bot clock; movement runs every tick. Each bot has small persistent traits (reaction,
 * persistence, spacing, flank side, lead, wander rhythm), so a crowd never moves in step. Speeds, health and damage are the
 * type's own and are never changed here.
 *
 * Phase 3.21.3 (personalities): those traits are drawn from ranges shaped by the bot's type (KindProfile), so each type feels
 * distinct without new states or speeds. A Runner reacts quickly, turns briskly, is restless and repositions readily; a Tank is
 * deliberate, relentless on one player, turns slowly and heavily, plods and seldom repositions; a Normal keeps its balanced
 * shuffle; a boss stays heavy and keeps all its abilities. It is all feel: reaction pace, turn rate, target persistence, wander
 * energy and how willingly a place round the player is given up — never health, damage, speed or cooldown.
 */
import { BOT_ID_BASE, BOT_TUNING as T, BotState, type BotStateId, type BotsMessage, type BotWire } from '../shared/bots.ts';
import { SWING_IMPACT_MS, wrapAngle } from '../shared/protocol.ts';
import { RESPAWN_POINTS } from '../shared/respawn-points.ts';
import { knockProgress } from '../shared/combat.ts';
import { slowedBy } from '../shared/upgrades.ts';
import { NAV, blockedStretch, centreX, centreZ, findPath, lineClear, nearestWalkable, pathOut, room, walkable } from './navigation.ts';

/** The part of a player the bots read (the world's PlayerRecord satisfies it). */
export interface BotTarget {
  readonly info: { readonly id: number; readonly x: number; readonly y: number; readonly z: number };
}

/** What a bot needs from its world. */
export interface BotHost {
  /** Players the bots may hunt (in play, tag-able, not on the zombie team), written to `out`; returns how many. */
  targets(out: BotTarget[]): number;
  /** A bot's swipe lands on `victim`: the world decides (and tells everyone). */
  tag(bot: BotView, victim: BotTarget): void;
  /** Sends a snapshot to every page in the world. */
  send(msg: BotsMessage): void;
  /** Survival: where a wandering bot should drift (a random player in play; `r` is a random number in [0, 1)), or null. */
  lure?(r: number): { x: number; z: number } | null;
  /**
   * Survival (Phase 3.19.3): a horde that knows where the players are. Bots notice players at any distance and through walls (they
   * still find their way on the grid, within the same path budget) and never lose them to distance.
   */
  hunt?: boolean;
  /**
   * Factor on the bots' movement speeds (BOT_TUNING's wander and pursue speeds, which stay the base values): the zombies'
   * strength in a team mode (Phase 3.20, shared/abilities.ts botSpeedFactor). Default 1.
   */
  speedFactor?: number;
}

/** What the host may read of a bot. */
export interface BotView {
  readonly id: number;
  x: number;
  z: number;
  tags: number;
  /** Survival's zombie type (Phase 3.19.7): its number on the wire (-1: a bot without one), what its swipe takes (0: the host's default), its size. */
  kind: number;
  damage: number;
  scale: number;
}

/**
 * Survival's zombie types (Phase 3.19.7): what a bot brought into play is like. `speed` is its final chase speed (m/s; the host's
 * speedFactor is not applied on top); it wanders at the same share of BOT_TUNING's wander speed.
 */
export interface BotSpec {
  kind: number;
  health: number;
  speed: number;
  damage: number;
  cooldownMs: number;
  scale: number;
  /** Its swipe's reach (centre to centre, m; Phase 3.19.9's boss). Default BOT_TUNING.tagRange. */
  reach?: number;
}

interface Bot extends BotView {
  index: number;
  /** Survival (Phase 3.19.3): health left and the maximum (0: a bot without health, the development bots). */
  hp: number;
  maxHp: number;
  state: BotStateId;
  yaw: number;
  /** Current speed along the facing (m/s). */
  speed: number;
  /** Its own chase and wander speeds (m/s) and the time between its landed swipes (Phase 3.19.7: they depend on its type). */
  pursue: number;
  wander: number;
  cooldownMs: number;
  /** Its swipe's reach (m, centre to centre; 0: BOT_TUNING.tagRange). */
  reach: number;
  /** Standing still, no swipes, until then (the bots' clock, ms): a boss rising or slamming (Phase 3.19.9). */
  holdUntil: number;
  /** Frost Touch (Phase 3.19.6): moves at `slowFactor` of its speed until `slowUntil` (the bots' clock, ms). */
  slowUntil: number;
  slowFactor: number;
  /** The Arc Blaster's Paralysis (Phase 3.21.9), the same way; the two together: `slowedBy`. */
  shockUntil: number;
  shockFactor: number;
  /**
   * Energy Pulse knockback (Phase 3.21.7): the shove's unit direction and distance (m), its length (ms; 0: none running), how far into
   * it the bot is (ms), the share of it already applied (0–1), and when another shove may start (the bots' clock, ms).
   */
  knockX: number;
  knockZ: number;
  knockDist: number;
  knockMs: number;
  knockAt: number;
  knockDone: number;
  knockFreeAt: number;
  swing: number;
  /** A tagging bot's target and its swipe's impact time; the next swipe may start at `tagReadyAt`. */
  target: BotTarget | null;
  impactAt: number;
  tagReadyAt: number;
  /** The way being followed: waypoint pairs in `path`, the next one at `pathAt`. */
  path: Float32Array;
  pathLen: number;
  pathAt: number;
  /** The place being walked to (wander goal or, when chasing, the target's last known spot). */
  goalX: number;
  goalZ: number;
  hasGoal: boolean;
  /** A path is wanted (the goal is not in a clear line) and, once planned, how old it is. */
  needsPath: boolean;
  pathedAt: number;
  planFails: number;
  pathGoalX: number;
  pathGoalZ: number;
  /** When the current Idle / Recover ends, and the next target scan. */
  until: number;
  scanAt: number;
  /** Progress check: where the bot was at `checkAt`, and how many checks failed in a row. */
  checkX: number;
  checkZ: number;
  checkAt: number;
  stuck: number;
  /** Recovery direction. */
  rx: number;
  rz: number;
  /** Gathering beneath an out-of-reach player: the target it was worked out for, until when it holds, and the spot (NaN = none). */
  gatherFor: BotTarget | null;
  gatherAt: number;
  gatherX: number;
  gatherZ: number;
  /** Phase 3.21.2: the behaviour mode (server-only) and when it began. */
  mode: BotModeId;
  modeAt: number;
  /** Persistent traits (drawn once from its own random numbers): see BotTraits. */
  traits: BotTraits;
  /** The next decision (target and slot choice; the bots' clock) and when it last changed target. */
  decideAt: number;
  switchedAt: number;
  /** Its claimed place round its target: angle (rad, NaN = none), radius (m), and for whom. */
  slotA: number;
  slotR: number;
  slotFor: BotTarget | null;
  /** How close to the goal counts as there (m): the player itself, a slot, a gathering spot. */
  goalSlack: number;
  /** Where its target was last seen (searching), and until when it searches. */
  lastX: number;
  lastZ: number;
  searchUntil: number;
  /** A target its paths failed to reach lately (chosen less readily until `failUntil`), and the next path attempt. */
  failFor: BotTarget | null;
  failUntil: number;
  pathRetryAt: number;
  /** Ticks of the current progress window in which other zombies blocked its way (a jam is not being stuck). */
  crowded: number;
  jams: number;
  /** What was last sent (centimetres, units of 0.1 m/s), so only changes travel. */
  sentX: number;
  sentZ: number;
  sentYaw: number;
  sentSpeed: number;
  sentState: number;
  sentSwing: number;
  wire: BotWire;
  rng: () => number;
}

/**
 * What a bot is doing, in more detail than its wire state (Phase 3.21.2; server-only). Wander (and Idle pauses), Pursue (a
 * player, from afar), Reposition (round the player to a free place, or waiting on the outer ring), Search (where a lost player
 * was last seen), Attack (a swipe), Recover (backing off a blocked spot), Gather (beneath a player out of reach), Unstuck
 * (recovering while still hunting: then a fresh path to the same player).
 */
export const BotMode = { Wander: 0, Pursue: 1, Reposition: 2, Search: 3, Attack: 4, Recover: 5, Gather: 6, Unstuck: 7 } as const;
export type BotModeId = (typeof BotMode)[keyof typeof BotMode];
export const BOT_MODE_NAMES = ['wander', 'pursue', 'reposition', 'search', 'attack', 'recover', 'gather', 'unstuck'] as const;

/** A bot's own small, persistent differences (Phase 3.21.2). Never its speed, health or damage. */
export interface BotTraits {
  /** Time between its decisions (ms) and its scans for a player: a slower or quicker reaction. */
  decideMs: number;
  scanK: number;
  /** How readily it keeps its player (×: the bonus its current target gets, and the time before it may switch). */
  persist: number;
  /** Personal space (× the separation). */
  space: number;
  /** The side it fans out to and walks round others on (−1…1), and how far ahead of a moving player it aims (s). */
  flank: number;
  lead: number;
  /** Turn rate in movement (×): its type's heaviness (Phase 3.21.3). */
  turnK: number;
  /** Wandering: leg length and pause (×), and how strongly it drifts towards the players (×). */
  legK: number;
  idleK: number;
  lureK: number;
  /** How long it stands at a gathering spot before shuffling to another (ms). */
  millMs: number;
}

/**
 * Per-kind personality (Phase 3.21.2's groundwork, filled in by Phase 3.21.3): how a zombie type feels to play against, on top of
 * its own speed, health and damage (which are the type's own and are never changed here). Kinds: −1 development bot, 0 Normal,
 * 1 Runner, 2 Tank, BOSS_WIRE (100) and up bosses.
 *   `lead`:        aim this far ahead of a moving player (s, a range).
 *   `flank`:       how wide it fans out on the way in (×).
 *   `push`:        a big body that does not give way to smaller moving zombies (they step aside for it).
 *   `decideK`:     reaction pace (× its decision and scan intervals): a Runner reacts quickly, a Tank deliberately.
 *   `persistK`:    target persistence (×): a Tank keeps after one player relentlessly, a Runner changes its mind more freely.
 *   `turnK`:       turn rate in movement (×): a Tank turns slowly and heavily, a Runner briskly; others as the base.
 *   `energyK`:     wandering energy (× the leg length, ÷ the pause): a Runner is restless, a Tank plods.
 *   `repositionK`: how readily it gives up a place round the player for a slightly better one: a Tank seldom bothers (< 1).
 */
interface KindProfile {
  lead: readonly [number, number]; flank: number; push: boolean;
  decideK: number; persistK: number; turnK: number; energyK: number; repositionK: number;
}
const PROFILE_NORMAL: KindProfile = { lead: [0, 0.35], flank: 1, push: false, decideK: 1, persistK: 1, turnK: 1, energyK: 1, repositionK: 1 };
const KIND_PROFILES: Record<number, KindProfile> = {
  0: PROFILE_NORMAL,
  // a Runner cuts the player off: quick to react and to change its mind, brisk turns, restless, repositions readily
  1: { lead: [0.25, 0.7], flank: 1.3, push: false, decideK: 0.7, persistK: 0.75, turnK: 1.2, energyK: 1.3, repositionK: 1.3 },
  // a Tank comes straight on: deliberate, relentless on one player, slow heavy turns, plodding, seldom repositions
  2: { lead: [0, 0.15], flank: 0.5, push: true, decideK: 1.35, persistK: 1.6, turnK: 0.68, energyK: 0.82, repositionK: 0.45 },
};
const PROFILE_BOSS: KindProfile = { lead: [0.15, 0.3], flank: 0, push: true, decideK: 1.2, persistK: 1.5, turnK: 0.75, energyK: 0.85, repositionK: 0.5 };
const profileOf = (kind: number): KindProfile => (kind >= 100 ? PROFILE_BOSS : KIND_PROFILES[kind] ?? PROFILE_NORMAL);

export interface BotStats {
  ticks: number;
  /** Time spent in the update (ms): total and the slowest tick. */
  updateMs: number;
  maxUpdateMs: number;
  /** Paths asked for, and the A* time they took (ms). */
  paths: number;
  pathMs: number;
  /** Snapshots sent, bots in them, and an estimate of the JSON bytes. */
  snapshots: number;
  wires: number;
  bytes: number;
  /** Tagging swipes, tags that landed, stuck episodes, and bots put back on their feet. */
  swipes: number;
  tags: number;
  recoveries: number;
  relocations: number;
  /** Phase 3.21.2: paths that found no way, path ends moved instead of planning again, target switches between players, searches. */
  pathFails: number;
  pathExtends: number;
  switches: number;
  searches: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wandering stays inside the town's built-up area, away from the edge of the map. */
const WANDER_HALF = 85;
const WAYPOINT = 0.4;
/** A path corner is rounded off from this far when the next corner is already in sight (Phase 3.21.2). */
const CORNER = 0.75;
const TARGETS_MAX = 64;
/** A bot this big (scale) keeps off the walls (Phase 3.19.9's boss) and appears only where there is plenty of room. */
const BIG_BODY = 1.6;

/** Scratch shared by every manager (all ticks run to completion on the one thread). */
const scratchTargets: BotTarget[] = new Array(TARGETS_MAX);
const near = { x: 0, z: 0 };
const CELL_SIZE = 2;
const GRID_W = Math.ceil((NAV.maxX - NAV.minX) / CELL_SIZE);
const GRID_H = Math.ceil((NAV.maxZ - NAV.minZ) / CELL_SIZE);
const gridHead = new Int32Array(GRID_W * GRID_H);
gridHead.fill(-1);

/** Phase 3.21.2 behaviour distances (m). */
/** Closer than this to its player a hunter takes a place round them (a slot) instead of heading for their middle. */
const ENGAGE = 3.6;
/** Places round a player (and gathering spots) closer than this to another's claim are taken: a little over the separation, so
 * zombies settled in their places never push one another out of them. */
const CLAIM = T.separation * 1.12;
/** Gathering rings round the ground beneath a player out of reach. */
const GATHER_RINGS = [1.3, 2.2, 3.1, 4.0, 4.9] as const;
const GATHER_TURNS = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8] as const;
const SLOT_TURNS = [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5, 2.1, -2.1, 2.7, -2.7] as const;
/** Searching where a lost player was last seen (ms). */
const SEARCH_MS = [4500, 8000] as const;

/** Where a player out of reach stands over the ground (per target, shared by the bots of a manager). */
interface Base { x: number; z: number; px: number; pz: number; ok: boolean; at: number }

export class BotManager {
  readonly bots: Bot[] = [];
  readonly stats: BotStats = {
    ticks: 0, updateMs: 0, maxUpdateMs: 0, paths: 0, pathMs: 0, snapshots: 0, wires: 0, bytes: 0, swipes: 0, tags: 0, recoveries: 0, relocations: 0,
    pathFails: 0, pathExtends: 0, switches: 0, searches: 0,
  };
  /** This tick's hunters per player (Phase 3.21.2: spreading the horde over the players), and the count of bots in play. */
  private readonly chasers = new Map<BotTarget, number>();
  private inPlay = 0;
  /** The ground beneath each player out of reach (worked out once per player, not once per bot). */
  private readonly bases = new WeakMap<BotTarget, Base>();
  /** Each player's recent movement (m/s, smoothed), once per tick: hunters with a lead aim a little ahead of it. */
  private readonly motions = new WeakMap<BotTarget, { x: number; z: number; at: number; vx: number; vz: number }>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private tick = 0;
  private lastTickAt = 0;
  /** Solo pause (Phase 3.20.1): when the current pause began (performance.now(), 0 = not paused) and the time paused so far. */
  private pausedAt = 0;
  private pausedFor = 0;
  private disposed = false;
  private nextPathBot = 0;
  private readonly next: Int32Array;
  /** The hash cell each bot was put in this tick (cleared again at its end: the grid is shared by every world). */
  private readonly cellOf: Int32Array;
  private readonly host: BotHost;
  private readonly hunt: boolean;
  /** Movement speeds (m/s): BOT_TUNING's times the host's speedFactor, computed once. */
  private readonly wanderSpeed: number;
  private readonly pursueSpeed: number;
  private readonly rng: () => number;
  private readonly dirty: BotWire[] = [];
  /** Survival (Phase 3.19.3): health of every bot brought into play from now on (0: bots without health). */
  health = 0;
  /** Time between a bot's landed swipe and its next one (Survival sets its own). */
  attackCooldownMs: number = T.tagCooldownMs;
  /**
   * Called at the end of every tick with the bots' clock (Phase 3.19.9: the boss's abilities), never while paused or stopped. An
   * error in it stops the bots like any other fault in the tick.
   */
  afterTick: ((now: number) => void) | null = null;

  /**
   * `count` bots, placed away from `avoid`. With `pool`, they are only slots: all Inactive until setPopulation() brings some
   * into play (Survival: waves of different sizes reuse the same slots, so memory stays fixed).
   */
  constructor(host: BotHost, count: number, seed: number, avoid: { x: number; z: number }[], pool = false) {
    this.host = host;
    this.hunt = host.hunt === true;
    const k = host.speedFactor ?? 1;
    this.wanderSpeed = T.wanderSpeed * k;
    this.pursueSpeed = T.pursueSpeed * k;
    this.rng = mulberry32(seed);
    const n = Math.max(0, Math.min(T.maxBots, Math.floor(count)));
    this.next = new Int32Array(n);
    this.cellOf = new Int32Array(n).fill(-1);
    for (let k = 0; k < n; k++) {
      const b = this.spawn(k, avoid, 22);
      if (pool) b.state = BotState.Inactive;
      this.bots.push(b);
    }
  }

  /**
   * Survival: exactly the first `n` slots are in play. Slots that were out of play appear at fresh spots at least `clear` metres
   * from `avoid`; slots beyond `n` leave (pages are told in one message). Returns how many are in play.
   */
  setPopulation(n: number, avoid: { x: number; z: number }[], clear: number): number {
    if (this.disposed) return 0;
    const want = Math.max(0, Math.min(this.bots.length, Math.floor(n)));
    const gone: BotWire[] = [];
    let added = 0;
    for (let k = 0; k < this.bots.length; k++) {
      const b = this.bots[k];
      if (k < want) {
        if (b.state === BotState.Inactive) { this.bots[k] = this.spawn(k, avoid, clear); added++; }
      } else if (b.state !== BotState.Inactive) {
        b.state = BotState.Inactive;
        b.speed = 0;
        b.target = null;
        gone.push(this.wireOf(b).slice() as BotWire);
      }
    }
    if (gone.length) this.host.send({ n: ++this.tick, bots: gone });
    if (added) this.publish(); // the new ones' first position, at once
    return this.active;
  }

  /**
   * Survival (Phase 3.19.3): brings up to `n` slots that are out of play into play, at fresh spots at least `clear` metres from
   * `avoid` (a replacement for a defeated zombie, or a wave's first ones). The `k`th one to come is like `specs[k]` (Phase 3.19.7
   * zombie types; without one, a bot of the manager's own `health`, speeds and cooldown). Returns how many came.
   */
  activate(n: number, avoid: { x: number; z: number }[], clear: number, specs?: readonly BotSpec[], ids?: number[]): number {
    if (this.disposed) return 0;
    let added = 0;
    for (let k = 0; k < this.bots.length && added < n; k++) {
      if (this.bots[k].state !== BotState.Inactive) continue;
      this.bots[k] = this.spawn(k, avoid, clear, specs?.[added]);
      ids?.push(this.bots[k].id);
      added++;
    }
    if (added) this.publish(); // the new ones' first position, at once
    return added;
  }

  /**
   * A boss's Zombie Summon (Phase 3.19.9): up to `n` slots out of play come into play like `specs`, each on roomy walkable ground
   * `rMin`–`rMax` m from (x, z), in a clear line from it, and at least `clear` m from every spot in `avoid`. Only where such a spot
   * is found (so possibly fewer). Their ids go to `ids`. Returns how many came.
   */
  activateNear(n: number, x: number, z: number, rMin: number, rMax: number, avoid: { x: number; z: number }[], clear: number, specs: readonly BotSpec[], ids?: number[]): number {
    if (this.disposed) return 0;
    let added = 0;
    for (let k = 0; k < this.bots.length && added < n; k++) {
      if (this.bots[k].state !== BotState.Inactive) continue;
      let px = NaN, pz = NaN;
      for (let attempt = 0; attempt < 24; attempt++) {
        const a = this.rng() * Math.PI * 2, r = rMin + this.rng() * Math.max(0, rMax - rMin);
        const cx = x + Math.sin(a) * r, cz = z + Math.cos(a) * r;
        if (!walkable(cx, cz) || room(cx, cz) < 2 || !lineClear(x, z, cx, cz)) continue;
        let ok = true;
        for (const p of avoid) if (Math.hypot(p.x - cx, p.z - cz) < clear) { ok = false; break; }
        for (let o = 0; ok && o < this.bots.length; o++) if (this.bots[o].state !== BotState.Inactive && Math.hypot(this.bots[o].x - cx, this.bots[o].z - cz) < 1.2) ok = false;
        if (ok) { px = cx; pz = cz; break; }
      }
      if (px !== px) break; // no room round it now: the rest wait for the next summon
      const b = this.spawn(k, avoid, 0, specs[added] ?? specs[specs.length - 1]);
      b.x = px; b.z = pz;
      b.checkX = px; b.checkZ = pz;
      b.yaw = Math.atan2(px - x, pz - z); // facing away from the boss, as if just risen
      this.bots[k] = b;
      ids?.push(b.id);
      added++;
    }
    if (added) this.publish();
    return added;
  }

  /** The bots' clock now (ms; it stands still while paused): the boss's ability timers run on it (Phase 3.19.9). */
  now(): number {
    return this.clock();
  }

  /** A bot in play: where it is, its health, kind and speed (null: unknown or out of play). */
  info(id: number): { x: number; z: number; hp: number; maxHp: number; kind: number; pursue: number; held: boolean } | null {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive) return null;
    return { x: b.x, z: b.z, hp: b.hp, maxHp: b.maxHp, kind: b.kind, pursue: b.pursue, held: this.clock() < b.holdUntil };
  }

  /**
   * Phase 3.19.9: a bot in play stands still for `ms` (rising, winding up a slam): no movement, no swipe (one being wound up is
   * dropped), facing kept. A longer hold already running is kept. Returns whether the bot is held.
   */
  hold(id: number, ms: number): boolean {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive || !(ms > 0)) return false;
    b.holdUntil = Math.max(b.holdUntil, this.clock() + ms);
    if (b.state === BotState.Tag) b.state = BotState.Pursue;
    b.speed = 0;
    return true;
  }

  /** Phase 3.19.9: a bot's swipe animation plays on the pages (the swing counter goes up), without a swipe. */
  gesture(id: number): void {
    const b = this.bots[id - BOT_ID_BASE];
    if (b && b.state !== BotState.Inactive) b.swing++;
  }

  /** Phase 3.19.9 (Rage Mode): a bot's chase and wander speeds × `factor`, and its swipe cooldown × `cooldown`. */
  boost(id: number, factor: number, cooldown = 1): boolean {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive || !(factor > 0) || !(cooldown > 0)) return false;
    b.pursue *= factor;
    b.wander *= factor;
    if (b.cooldownMs > 0) b.cooldownMs = Math.max(200, b.cooldownMs * cooldown);
    return true;
  }

  /**
   * Survival (Phase 3.19.3): `amount` of a bot's health goes. Null for an unknown bot, one out of play or one without health (so a
   * defeated bot is never hit, or defeated, twice). A bot whose health reaches 0 stays where it is until the caller takes it out
   * (deactivate), so pages hear of the defeat before it leaves. A hit makes the bot falter for a moment.
   */
  damage(id: number, amount: number): { hp: number; max: number; defeated: boolean } | null {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive || b.hp <= 0) return null;
    b.hp = Math.max(0, b.hp - Math.max(0, amount));
    b.speed = 0;
    return { hp: b.hp, max: b.maxHp, defeated: b.hp === 0 };
  }

  /**
   * Energy Pulse knockback (Phase 3.21.7): a bot in play is pushed `dist` metres along the unit direction (dx, dz) over `ms`, eased,
   * on top of whatever it is doing (it is not stunned: it keeps hunting, and every step of the shove is checked against the
   * navigation grid, so it never goes through a wall or a building). Refused (false) while a shove is still running or within
   * `gapMs` after it, so repeated hits never add up. A bot out of play or out of health is never pushed.
   */
  knock(id: number, dx: number, dz: number, dist: number, ms: number, gapMs = 0): boolean {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive || b.hp <= 0 || !(dist > 0) || !(ms > 0)) return false;
    const len = Math.hypot(dx, dz);
    if (!(len > 1e-6)) return false;
    const now = this.clock();
    if (now < b.knockFreeAt || b.knockMs > 0) return false;
    b.knockX = dx / len;
    b.knockZ = dz / len;
    b.knockDist = dist;
    b.knockMs = ms;
    b.knockAt = 0;
    b.knockDone = 0;
    b.knockFreeAt = now + ms + Math.max(0, gapMs);
    return true;
  }

  /**
   * Survival's Frost Touch (Phase 3.19.6): a bot in play moves at `factor` (0–1) of its speed for `ms` (the bots' clock, so a
   * pause holds it). A new slow replaces a weaker or shorter one, never shortens one. Returns whether the bot was slowed.
   * `shock` (Phase 3.21.9): the slow is the Arc Blaster's Paralysis, kept apart from the frost by the same rules; while both last they
   * add up, down to the common limit.
   */
  slow(id: number, factor: number, ms: number, shock = false): boolean {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive || b.hp <= 0 || !(ms > 0)) return false;
    const now = this.clock();
    const f = Math.max(0.05, Math.min(1, factor));
    if (shock) {
      b.shockFactor = now < b.shockUntil ? Math.min(b.shockFactor, f) : f;
      b.shockUntil = Math.max(b.shockUntil, now + ms);
      return true;
    }
    b.slowFactor = now < b.slowUntil ? Math.min(b.slowFactor, f) : f;
    b.slowUntil = Math.max(b.slowUntil, now + ms);
    return true;
  }

  /** Every bot in play (the world's hit checks). */
  forEachActive(visit: (b: BotView) => void): void {
    for (const b of this.bots) if (b.state !== BotState.Inactive && (b.hp > 0 || b.maxHp === 0)) visit(b);
  }

  /** Is this still the same bot, in play (its slot was not given to a new one meanwhile)? For attacks that take time to land (Phase 3.21.8). */
  same(b: BotView): boolean {
    const now = this.bots[b.id - BOT_ID_BASE];
    return now === b && now.state !== BotState.Inactive;
  }

  /** Is the line between two spots free of anything solid, or blocked for at most `slack` metres in a row (Phase 3.21.8)? */
  sightClear(ax: number, az: number, bx: number, bz: number, slack = 0): boolean {
    return blockedStretch(ax, az, bx, bz) <= slack;
  }

  get size(): number {
    return this.bots.length;
  }

  get running(): boolean {
    return this.timer !== undefined;
  }

  /** Starts the simulation (play began). */
  start(): void {
    if (this.disposed || this.timer !== undefined || this.bots.length === 0) return;
    this.lastTickAt = performance.now();
    this.timer = setInterval(() => this.step(), T.tickMs);
  }

  /**
   * The bots' clock (ms): performance.now() less the time spent paused, standing still during a pause. Every bot deadline
   * (swipe impact, attack cooldown, wander and scan times, path ages) is on it, so a pause never lets one expire (Phase 3.20.1).
   */
  private clock(): number {
    return (this.pausedAt || performance.now()) - this.pausedFor;
  }

  get paused(): boolean {
    return this.pausedAt > 0;
  }

  /**
   * Solo Survival pause (Phase 3.20.1): the simulation and the bots' clock stop; every bot keeps its state, target, swipe
   * wind-up and cooldown. Pages are told the bots stand still (speed 0 on the wire; their real speeds return on resume).
   * Only while running; a repeat does nothing.
   */
  pause(): void {
    if (this.disposed || this.timer === undefined || this.pausedAt) return;
    clearInterval(this.timer);
    this.timer = undefined;
    this.pausedAt = performance.now();
    const speeds = this.bots.map((b) => b.speed);
    for (const b of this.bots) b.speed = 0;
    this.publish();
    this.bots.forEach((b, i) => { b.speed = speeds[i]; });
  }

  /** Continues from exactly where pause() stopped (the paused time never counts, so no deadline has passed meanwhile). */
  resume(): void {
    if (!this.pausedAt) return;
    this.pausedFor += performance.now() - this.pausedAt;
    this.pausedAt = 0;
    if (this.disposed || this.bots.length === 0) return;
    this.lastTickAt = performance.now();
    this.timer = setInterval(() => this.step(), T.tickMs);
  }

  /** Stops it (play ended: the countdown, the results). The bots stay where they are. */
  stop(): void {
    if (this.pausedAt) { // play ended during a pause: the clock runs again (the bots already stand still on the pages)
      this.pausedFor += performance.now() - this.pausedAt;
      this.pausedAt = 0;
    }
    if (this.timer === undefined) return;
    clearInterval(this.timer);
    this.timer = undefined;
    // They stand still now: one last snapshot says so (the pages must not keep walking them).
    for (const b of this.bots) b.speed = 0;
    if (!this.disposed) this.publish();
  }

  /** Ends the manager for good: the timer, every bot and every reference go. */
  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
    this.timer = undefined;
    this.afterTick = null;
    this.chasers.clear();
    this.bots.length = 0;
  }

  /** Takes a bot out of play for good (it is told to pages as Inactive); returns false for an unknown or already gone bot. */
  deactivate(id: number): boolean {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive) return false;
    b.state = BotState.Inactive;
    b.speed = 0;
    b.target = null;
    this.host.send({ n: ++this.tick, bots: [this.wireOf(b)] });
    return true;
  }

  /** Every active bot, for world:init and the periodic full snapshot. */
  snapshot(): BotsMessage {
    const bots: BotWire[] = [];
    for (const b of this.bots) if (b.state !== BotState.Inactive) bots.push(this.wireOf(b, true));
    return { n: this.tick, full: 1, bots };
  }

  get active(): number {
    let n = 0;
    for (const b of this.bots) if (b.state !== BotState.Inactive) n++;
    return n;
  }

  /** How many bots are in each state (tests, the benchmark). */
  stateCounts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const b of this.bots) {
      const name = ['idle', 'wander', 'pursue', 'navigate', 'tag', 'recover', 'inactive'][b.state];
      out[name] = (out[name] ?? 0) + 1;
    }
    return out;
  }

  /** How many bots in play are in each behaviour mode (Phase 3.21.2: tests, the benchmark, the development report). */
  modeCounts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const b of this.bots) {
      if (b.state === BotState.Inactive) continue;
      const name = b.state === BotState.Idle && b.mode !== BotMode.Search ? 'idle' : BOT_MODE_NAMES[b.mode];
      out[name] = (out[name] ?? 0) + 1;
    }
    return out;
  }

  /** The bots' positions, states and types (tests). */
  describe(): { id: number; x: number; z: number; yaw: number; speed: number; state: number; swing: number; tags: number; stuck: number; kind: number; hp: number; maxHp: number; pursue: number; wander: number; cooldownMs: number; damage: number; scale: number; reach: number; held: boolean; mode: string; target: number }[] {
    const now = this.clock();
    return this.bots.map((b) => ({
      id: b.id, x: b.x, z: b.z, yaw: b.yaw, speed: b.speed, state: b.state, swing: b.swing, tags: b.tags, stuck: b.stuck,
      kind: b.kind, hp: b.hp, maxHp: b.maxHp, pursue: b.pursue, wander: b.wander, cooldownMs: b.cooldownMs, damage: b.damage, scale: b.scale,
      reach: b.reach || T.tagRange, held: now < b.holdUntil, mode: BOT_MODE_NAMES[b.mode], target: b.target ? b.target.info.id : 0,
    }));
  }

  // --- Spawning ---------------------------------------------------------------------------------------------------

  private spawn(index: number, avoid: { x: number; z: number }[], clear: number, spec?: BotSpec): Bot {
    const seed = Math.floor(this.rng() * 4294967296) + index;
    const rng = mulberry32(seed);
    let x = 0, z = 0, ok = false;
    // A walkable spot with room around it, away from the players' start and from the other bots.
    for (let attempt = 0; attempt < 200 && !ok; attempt++) {
      if (attempt < 120) {
        x = (rng() * 2 - 1) * WANDER_HALF;
        z = (rng() * 2 - 1) * WANDER_HALF;
      } else {
        const r = RESPAWN_POINTS[Math.floor(rng() * RESPAWN_POINTS.length)];
        x = r.x + (rng() - 0.5) * 3;
        z = r.z + (rng() - 0.5) * 3;
      }
      if (!walkable(x, z) || room(x, z) < (spec && spec.scale >= BIG_BODY && attempt < 160 ? 4 : 2)) continue;
      ok = true;
      for (const a of avoid) if (Math.hypot(a.x - x, a.z - z) < clear) { ok = false; break; }
      if (ok) for (let k = 0; k < this.bots.length; k++) if (k !== index && this.bots[k].state !== BotState.Inactive && Math.hypot(this.bots[k].x - x, this.bots[k].z - z) < 3) { ok = false; break; }
    }
    if (!ok) { // a crowded map: any walkable spot will do
      const r = RESPAWN_POINTS[index % RESPAWN_POINTS.length];
      x = r.x; z = r.z;
      if (nearestWalkable(x, z, 6, near)) { x = near.x; z = near.z; }
    }
    const yaw = rng() * Math.PI * 2 - Math.PI;
    const kind = spec ? spec.kind : -1;
    const prof = profileOf(kind);
    // Its traits come from a stream of their own: what it does with its random numbers (wandering, searching) stays independent.
    const trng = mulberry32(seed ^ 0x9e3779b9);
    const between = (lo: number, hi: number): number => lo + trng() * (hi - lo);
    const traits: BotTraits = {
      decideMs: between(450, 850) * prof.decideK, scanK: between(0.8, 1.35) * prof.decideK, persist: between(0.7, 1.4) * prof.persistK,
      space: between(0.95, 1.18), flank: (trng() < 0.5 ? -1 : 1) * between(0.35, 1) * prof.flank, lead: between(prof.lead[0], prof.lead[1]),
      turnK: prof.turnK, legK: between(0.7, 1.3) * prof.energyK, idleK: between(0.8, 1.7) / prof.energyK, lureK: between(0.6, 1.4),
      millMs: between(2800, 7000),
    };
    const hp = spec ? Math.max(1, Math.round(spec.health)) : this.health;
    const pursue = spec ? Math.max(0.1, spec.speed) : this.pursueSpeed;
    const b: Bot = {
      id: BOT_ID_BASE + index, index, x, z, tags: 0, hp, maxHp: hp,
      kind, damage: spec ? spec.damage : 0, scale: spec ? spec.scale : 1,
      pursue, wander: spec ? (T.wanderSpeed * pursue) / T.pursueSpeed : this.wanderSpeed, cooldownMs: spec ? spec.cooldownMs : 0,
      reach: spec?.reach && spec.reach > 0 ? spec.reach : 0, holdUntil: 0,
      state: BotState.Idle, yaw, speed: 0, slowUntil: 0, slowFactor: 1, shockUntil: 0, shockFactor: 1, swing: 0,
      knockX: 0, knockZ: 0, knockDist: 0, knockMs: 0, knockAt: 0, knockDone: 0, knockFreeAt: 0,
      target: null, impactAt: 0, tagReadyAt: 0,
      path: new Float32Array(128), pathLen: 0, pathAt: 0,
      goalX: x, goalZ: z, hasGoal: false, needsPath: false, pathedAt: 0, planFails: 0, pathGoalX: 0, pathGoalZ: 0,
      until: 0, scanAt: 0, checkX: x, checkZ: z, checkAt: 0, stuck: 0, rx: 0, rz: 0,
      gatherFor: null, gatherAt: 0, gatherX: NaN, gatherZ: NaN,
      mode: BotMode.Wander, modeAt: 0, traits, decideAt: 0, switchedAt: 0, slotA: NaN, slotR: 0, slotFor: null, goalSlack: 0.8,
      lastX: x, lastZ: z, searchUntil: 0, failFor: null, failUntil: 0, pathRetryAt: 0, crowded: 0, jams: 0,
      sentX: NaN, sentZ: NaN, sentYaw: NaN, sentSpeed: NaN, sentState: -1, sentSwing: -1,
      wire: spec ? [BOT_ID_BASE + index, x, z, yaw, 0, BotState.Idle, 0, spec.kind] : [BOT_ID_BASE + index, x, z, yaw, 0, BotState.Idle, 0],
      rng,
    };
    b.until = this.clock() + 300 + rng() * 1500; // not all in step
    b.scanAt = this.clock() + rng() * T.scanMs;
    b.decideAt = this.clock() + rng() * traits.decideMs;
    return b;
  }

  // --- The tick ---------------------------------------------------------------------------------------------------

  private step(): void {
    if (this.disposed) return;
    try {
      this.run();
    } catch (err) {
      // A fault in the bots must never take the server (and every other room) down: this world simply goes on without them.
      console.error('[bots] simulation stopped after an error:', err);
      this.unhashBots(); // the hash is shared by every world: leave nothing of this one in it
      clearInterval(this.timer);
      this.timer = undefined;
      this.dispose();
    }
  }

  private run(): void {
    const t0 = performance.now();
    const dt = Math.min(0.25, Math.max(0.02, (t0 - this.lastTickAt) / 1000));
    this.lastTickAt = t0;
    const now = this.clock(); // the bots' own clock: it stands still while paused (Phase 3.20.1)
    const targets = scratchTargets;
    const nt = this.host.targets(targets);
    let pathBudget = T.pathsPerTick;

    // Where everyone is, for keeping apart.
    this.hashBots();

    const bots = this.bots;
    const n = bots.length;
    // Who hunts whom (Phase 3.21.2): a player already hunted by more than a fair share draws fewer new hunters.
    const chasers = this.chasers;
    chasers.clear();
    let inPlay = 0;
    for (let k = 0; k < n; k++) {
      const b = bots[k];
      if (b.state === BotState.Inactive) continue;
      inPlay++;
      if (b.target) chasers.set(b.target, (chasers.get(b.target) ?? 0) + 1);
    }
    this.inPlay = inPlay;
    for (let k = 0; k < nt; k++) this.track(targets[k], now);
    // Path requests are served round-robin from a moving start, so no bot starves when many ask at once.
    for (let k = 0; k < n; k++) {
      const b = bots[(this.nextPathBot + k) % n];
      if (b.state === BotState.Inactive) continue;
      this.think(b, now, targets, nt);
      if (b.needsPath && pathBudget > 0) {
        pathBudget--;
        this.plan(b, now);
      }
    }
    this.nextPathBot = (this.nextPathBot + 1) % Math.max(1, n);
    for (let k = 0; k < n; k++) {
      const b = bots[k];
      if (b.state === BotState.Inactive) continue;
      this.move(b, dt, now);
      if (b.knockMs > 0) this.shove(b, dt);
    }
    this.unhashBots();
    chasers.clear(); // nor does the count of hunters
    targets.fill(undefined as unknown as BotTarget, 0, nt); // the scratch list never keeps a player of a finished world alive
    this.afterTick?.(now); // the boss's abilities (Phase 3.19.9): what they change goes out in this tick's snapshot
    if (this.disposed) return;
    this.publish();

    const ms = performance.now() - t0;
    this.stats.ticks++;
    this.stats.updateMs += ms;
    if (ms > this.stats.maxUpdateMs) this.stats.maxUpdateMs = ms;
  }

  /** Follows a player's movement (smoothed; a jump of more than a sprint, a respawn or a teleport, counts as standing). */
  private track(v: BotTarget, now: number): void {
    const m = this.motions.get(v);
    if (!m) { this.motions.set(v, { x: v.info.x, z: v.info.z, at: now, vx: 0, vz: 0 }); return; }
    const dt = (now - m.at) / 1000;
    if (dt < 0.05) return;
    let vx = (v.info.x - m.x) / dt, vz = (v.info.z - m.z) / dt;
    if (dt > 1 || vx * vx + vz * vz > 64) { vx = 0; vz = 0; }
    m.vx = m.vx * 0.7 + vx * 0.3; m.vz = m.vz * 0.7 + vz * 0.3;
    m.x = v.info.x; m.z = v.info.z; m.at = now;
  }

  /** Decides what a bot does now (state changes, targets, goals); movement is done separately. */
  private think(b: Bot, now: number, targets: BotTarget[], nt: number): void {
    // A bot that finds itself somewhere not walkable (never expected) is put back first.
    if (!walkable(b.x, b.z)) { this.relocate(b); return; }
    if (now < b.holdUntil) return; // held (Phase 3.19.9): it decides nothing until the hold ends

    switch (b.state) {
      case BotState.Idle:
        if (this.scan(b, now, targets, nt)) return;
        if (now >= b.until) {
          if (b.mode === BotMode.Search && now < b.searchUntil) this.lookAround(b, now);
          else this.wanderSomewhere(b, now);
        }
        return;

      case BotState.Recover:
        if (now < b.until) return;
        // Still hunting (Phase 3.21.2): back to the same player along a fresh path, instead of wandering off.
        if (b.mode === BotMode.Unstuck && this.keepTarget(b, targets, nt)) {
          b.state = BotState.Navigate;
          this.setMode(b, BotMode.Pursue, now);
          b.pathLen = 0; b.pathAt = 0; b.pathedAt = -Infinity; b.pathRetryAt = 0; b.hasGoal = true;
          b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
          return;
        }
        this.release(b);
        this.wanderSomewhere(b, now);
        return;

      case BotState.Tag: {
        const v = b.target;
        if (!v) { b.state = BotState.Idle; b.until = now + 300; this.setMode(b, BotMode.Wander, now); return; }
        // Face the target while winding up.
        b.yaw = wrapAngle(Math.atan2(v.info.x - b.x, v.info.z - b.z));
        if (now < b.impactAt) return;
        // The swipe lands: the world decides whether it counts (the target may have moved, been tagged, or got a shield).
        const d = Math.hypot(v.info.x - b.x, v.info.z - b.z);
        let live = false;
        for (let k = 0; k < nt; k++) if (targets[k] === v) { live = true; break; }
        if (live && d <= (b.reach > 0 ? b.reach + T.tagSlack - T.tagRange : T.tagSlack) && v.info.y <= T.tagHeight) {
          b.tags++;
          this.stats.tags++;
          this.host.tag(b, v);
          if ((b.state as BotStateId) === BotState.Inactive) return; // the tag ended the wave (Survival): this bot left play with the rest
        }
        b.tagReadyAt = now + (b.cooldownMs || this.attackCooldownMs);
        if (live) { b.state = BotState.Pursue; this.setMode(b, BotMode.Pursue, now); }
        else this.lose(b, now);
        return;
      }

      case BotState.Wander: {
        if (this.scan(b, now, targets, nt)) return;
        // Arrived, or the way is gone: a pause (or, searching, the next look round).
        const arrived = b.hasGoal && Math.hypot(b.goalX - b.x, b.goalZ - b.z) < 0.8;
        if (arrived || !b.hasGoal) {
          b.hasGoal = false;
          if (b.mode === BotMode.Search && now < b.searchUntil) { this.lookAround(b, now); return; }
          this.setMode(b, BotMode.Wander, now);
          b.state = BotState.Idle;
          b.until = now + (T.idleMs[0] + b.rng() * (T.idleMs[1] - T.idleMs[0])) * b.traits.idleK;
        }
        return;
      }

      default:
        break;
    }

    // Pursue, Navigate: the hunt. Now and then (its own rhythm) it reconsiders whom to go for and where to stand.
    const decided = now >= b.decideAt;
    if (decided) {
      b.decideAt = now + b.traits.decideMs;
      const best = this.choose(b, now, targets, nt);
      if (best && best !== b.target) this.switchTo(b, best, now);
    }
    const v = this.keepTarget(b, targets, nt);
    if (!v) { this.lose(b, now); return; }
    b.lastX = v.info.x; b.lastZ = v.info.z;
    const d = Math.hypot(v.info.x - b.x, v.info.z - b.z);
    if (d <= (b.reach || T.tagRange) && now >= b.tagReadyAt && v.info.y <= T.tagHeight) {
      b.state = BotState.Tag;
      this.setMode(b, BotMode.Attack, now);
      b.swing++;
      b.speed = 0;
      b.impactAt = now + SWING_IMPACT_MS;
      this.stats.swipes++;
      return;
    }
    // Where to go: towards the player, a place round them, or (out of reach: on a roof, behind a wall) the ground beneath.
    if (!this.aim(b, v, now, d, decided)) { this.release(b); b.state = BotState.Idle; b.until = now + 500; b.scanAt = now + 800; return; }
    b.hasGoal = true;
    // Straight at it when the line is clear (cheap check, every tick); else around the obstacles.
    const gd = Math.hypot(b.goalX - b.x, b.goalZ - b.z);
    if (gd < 1.2 || lineClear(b.x, b.z, b.goalX, b.goalZ)) {
      b.state = BotState.Pursue;
      b.needsPath = false;
      b.pathLen = 0;
      return;
    }
    b.state = BotState.Navigate;
    const ready = now - b.pathedAt > T.repathMs && now >= b.pathRetryAt;
    if (b.pathLen > 0 && b.pathAt < b.pathLen) {
      // The goal moved: when it is still in a clear line from the path's last corner the path's end simply moves with it
      // (no search); a big move asks for a new path (at most every repathMs, and later after failures).
      const moved = Math.hypot(b.pathGoalX - b.goalX, b.pathGoalZ - b.goalZ);
      if (moved > 0.5 && !this.extend(b) && moved > Math.max(1.5, gd * 0.15) && ready) b.needsPath = true;
    } else if (ready) b.needsPath = true;
  }

  private setMode(b: Bot, mode: BotModeId, now: number): void {
    if (b.mode !== mode) { b.mode = mode; b.modeAt = now; }
  }

  /** Lets go of its player: the count of hunters, its place round them and its gathering spot go too. */
  private release(b: Bot): void {
    const v = b.target;
    if (v) { const c = this.chasers.get(v); if (c) this.chasers.set(v, c - 1); }
    b.target = null;
    b.slotFor = null; b.slotA = NaN;
    b.gatherFor = null; b.gatherX = NaN;
  }

  /** Hunts `v` from now on (a new player: a fresh start for the way there). */
  private switchTo(b: Bot, v: BotTarget, now: number): void {
    if (b.target) this.stats.switches++;
    this.release(b);
    b.target = v;
    this.chasers.set(v, (this.chasers.get(v) ?? 0) + 1);
    b.switchedAt = now;
    b.pathLen = 0; b.needsPath = false;
  }

  /**
   * Its player vanished from the hunt (eliminated, shielded, gone, or out of range): it goes to where they were last seen and
   * looks round there for a few seconds; anyone else it can hunt is picked up by the scans meanwhile (a short reaction).
   */
  private lose(b: Bot, now: number): void {
    const had = b.target !== null;
    this.release(b);
    b.speed = Math.min(b.speed, b.wander);
    b.scanAt = Math.min(b.scanAt, now + 150 * b.traits.scanK);
    if (!had) { b.state = BotState.Idle; b.until = now + 300; this.setMode(b, BotMode.Wander, now); return; }
    this.stats.searches++;
    this.setMode(b, BotMode.Search, now);
    b.searchUntil = now + SEARCH_MS[0] + b.rng() * (SEARCH_MS[1] - SEARCH_MS[0]);
    if (nearestWalkable(b.lastX, b.lastZ, 4, near) && Math.hypot(near.x - b.x, near.z - b.z) > 1.5) this.walkTo(b, near.x, near.z, now);
    else { b.state = BotState.Idle; b.until = now + 300 + b.rng() * 500; b.hasGoal = false; }
  }

  /** Searching: a short walk to somewhere a few metres round the last known spot (or a pause when there is no room). */
  private lookAround(b: Bot, now: number): void {
    for (let attempt = 0; attempt < 8; attempt++) {
      const a = b.rng() * Math.PI * 2, r = 2.5 + b.rng() * 4.5;
      const gx = b.lastX + Math.sin(a) * r, gz = b.lastZ + Math.cos(a) * r;
      if (!walkable(gx, gz) || room(gx, gz) < 1 || !lineClear(b.x, b.z, gx, gz)) continue;
      this.walkTo(b, gx, gz, now);
      return;
    }
    b.state = BotState.Idle;
    b.until = now + 500 + b.rng() * 700;
  }

  /** Walks (wander state, wander speed) to (x, z): straight, or along a path when the line is blocked. */
  private walkTo(b: Bot, x: number, z: number, now: number): void {
    b.goalX = x; b.goalZ = z; b.hasGoal = true; b.goalSlack = 0.8;
    b.state = BotState.Wander;
    b.pathLen = 0;
    b.needsPath = !lineClear(b.x, b.z, x, z);
    b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
  }

  /** Is `v` somewhere a zombie can stand beside (on the ground, on a walkable spot)? */
  private static reachable(v: BotTarget): boolean {
    return v.info.y <= T.chaseHeight && walkable(v.info.x, v.info.z);
  }

  /** Does a bot without the horde's knowledge notice `v` at distance `d` (always, when hunting)? */
  private notices(b: Bot, v: BotTarget, d: number): boolean {
    return this.hunt || (d <= T.detectRange && (d <= T.hearRange || lineClear(b.x, b.z, v.info.x, v.info.z)));
  }

  /**
   * What going for `v` costs this bot (metres, lower is better): its distance, much more for a player out of reach or one its paths
   * failed to reach lately, more for a player already hunted by more than a fair share of the horde. Its own player (`mine`) is
   * cheaper, by its persistence: switching needs a clearly better choice.
   */
  private cost(b: Bot, v: BotTarget, d: number, fair: number, mine: boolean, now: number): number {
    let c = d;
    if (!BotManager.reachable(v)) c += 30;
    if (b.failFor === v && now < b.failUntil) c += 40;
    const others = (this.chasers.get(v) ?? 0) - (mine ? 1 : 0);
    if (others >= fair) c += (others - fair + 1) * 5;
    if (mine) c = c * 0.8 - 4 * b.traits.persist;
    return c;
  }

  /**
   * The player this hunter goes for (Phase 3.21.2), or null when its own is no longer valid. It keeps its player while close to them
   * and, for a while after choosing (its persistence), unless that player is out of reach; otherwise it moves to a clearly better one.
   */
  private choose(b: Bot, now: number, targets: BotTarget[], nt: number): BotTarget | null {
    const cur = this.keepTarget(b, targets, nt);
    if (!cur || nt < 2) return cur;
    const dc = Math.hypot(cur.info.x - b.x, cur.info.z - b.z);
    const reach = BotManager.reachable(cur);
    if (reach && (dc < ENGAGE + 1.5 || now - b.switchedAt < 2500 * b.traits.persist)) return cur;
    const fair = Math.ceil(this.inPlay / nt);
    const keep = this.cost(b, cur, dc, fair, true, now);
    let best = cur, bestCost = keep - 3; // a margin: no switching back and forth between two equal choices
    for (let k = 0; k < nt; k++) {
      const v = targets[k];
      if (v === cur) continue;
      const d = Math.hypot(v.info.x - b.x, v.info.z - b.z);
      if (!this.notices(b, v, d)) continue;
      const c = this.cost(b, v, d, fair, false, now);
      if (c < bestCost) { best = v; bestCost = c; }
    }
    return best;
  }

  /**
   * Sets the bot's goal for `v` at distance `d`. From afar: the player, a little ahead of where they are heading (its lead) and to its
   * own side (fanning out, fading as it closes in). Close by: its claimed place round the player (Reposition when that means going
   * round, or waiting on the outer ring). Out of reach: its spot on the ground beneath (Gather). Returns false when there is no
   * ground to go to.
   */
  private aim(b: Bot, v: BotTarget, now: number, d: number, decided: boolean): boolean {
    const px = v.info.x, pz = v.info.z;
    if (!BotManager.reachable(v)) return this.gather(b, v, now);
    b.gatherFor = null; b.gatherX = NaN;
    const extra = b.reach > 0 ? Math.max(0, b.reach - T.tagRange) : 0;
    const engaged = b.slotFor === v ? d < ENGAGE + extra + 1.5 : d < ENGAGE + extra; // a margin: no flapping at the edge
    if (!engaged) {
      const wasFar = b.slotFor === null && b.mode === BotMode.Pursue && b.hasGoal;
      b.slotFor = null; b.slotA = NaN;
      this.setMode(b, BotMode.Pursue, now);
      let gx = px, gz = pz;
      const lead = b.traits.lead * Math.min(1, d / 12);
      if (lead > 0.02) {
        const m = this.motions.get(v);
        if (m) { gx += m.vx * lead; gz += m.vz * lead; }
      }
      const off = b.traits.flank * Math.min(2.2, (d - ENGAGE - extra) * 0.18);
      if (d > 0.01 && off !== 0) { const ux = (px - b.x) / d, uz = (pz - b.z) / d; gx += uz * off; gz -= ux * off; }
      if ((gx !== px || gz !== pz) && !(walkable(gx, gz) && lineClear(px, pz, gx, gz))) { gx = px; gz = pz; }
      if (wasFar && d > 6 && Math.hypot(gx - b.goalX, gz - b.goalZ) < 4) { // eased: a stop or a turn of the player does not jerk every head round
        const ex = b.goalX + (gx - b.goalX) * 0.45, ez = b.goalZ + (gz - b.goalZ) * 0.45;
        if (walkable(ex, ez)) { gx = ex; gz = ez; }
      }
      b.goalX = gx; b.goalZ = gz;
      b.goalSlack = b.reach > 0 ? Math.max(0.9, b.reach - 0.45) : 0.9;
      return true;
    }
    if (b.slotFor !== v || b.slotA !== b.slotA || decided) this.pickSlot(b, v, now);
    // Its place is on its own line in: the place follows that line as both move (a smooth approach straight at the player).
    if (b.mode === BotMode.Pursue && d > b.slotR + 0.6) b.slotA = Math.atan2(b.x - px, b.z - pz);
    const gx = px + Math.sin(b.slotA) * b.slotR, gz = pz + Math.cos(b.slotA) * b.slotR;
    if (walkable(gx, gz)) { b.goalX = gx; b.goalZ = gz; b.goalSlack = 0.3; }
    else { b.goalX = px; b.goalZ = pz; b.goalSlack = b.reach > 0 ? Math.max(0.9, b.reach - 0.45) : 0.9; } // the player stepped by a wall
    return true;
  }

  /** Inner ring: just inside its reach. The outer ring is where the rest wait their turn. */
  private ringOf(b: Bot): number {
    return b.reach > 0 ? Math.max(1.0, b.reach - 0.4) : T.tagRange - 0.3;
  }

  /**
   * Claims a place round `v`: on the inner ring, as near its own side as is free (going round the player if need be), else on the
   * outer ring. Its current place is kept while it is still free.
   */
  private pickSlot(b: Bot, v: BotTarget, now: number): void {
    const px = v.info.x, pz = v.info.z;
    const inner = this.ringOf(b);
    const base = Math.atan2(b.x - px, b.z - pz);
    const side = b.traits.flank < 0 ? -1 : 1;
    // How readily its type gives up a place for a slightly better one (Phase 3.21.3): a Tank keeps where it is, a Runner shifts about.
    const rk = profileOf(b.kind).repositionK;
    const had = b.slotFor === v && b.slotA === b.slotA;
    if (had) {
      // Settled in a place that is still good (free, on open ground beside the player): nothing to reconsider.
      const sx = px + Math.sin(b.slotA) * b.slotR, sz = pz + Math.cos(b.slotA) * b.slotR;
      if (Math.hypot(sx - b.x, sz - b.z) < 0.6 && walkable(sx, sz) && !this.claimed(b, v, sx, sz) && lineClear(px, pz, sx, sz)) return;
    }
    let bestA = NaN, bestR = 0, bestCost = Infinity;
    for (let ring = 0; ring < 2 && bestA !== bestA; ring++) {
      const r = ring === 0 ? inner : inner + 1.15 * b.scale;
      for (const t of SLOT_TURNS) {
        const a = base + t * side;
        const gx = px + Math.sin(a) * r, gz = pz + Math.cos(a) * r;
        if (!walkable(gx, gz) || !lineClear(px, pz, gx, gz) || this.claimed(b, v, gx, gz)) continue;
        let cost = Math.abs(t);
        if (had && Math.abs(r - b.slotR) < 0.1 && Math.abs(wrapAngle(a - b.slotA)) < 0.35) cost -= 1.6 / rk; // keep what it has (a Tank, strongly)
        if (cost < bestCost) { bestCost = cost; bestA = a; bestR = r; }
      }
    }
    if (bestA !== bestA) { bestA = base; bestR = inner; } // every place taken: straight in, the crowd sorts itself out
    b.slotA = bestA; b.slotR = bestR; b.slotFor = v;
    // Only a real detour counts as repositioning: a Tank takes a wide turn in its stride and keeps pursuing, a Runner shows it sooner.
    this.setMode(b, bestR > inner + 0.1 || Math.abs(wrapAngle(bestA - base)) > 0.6 / rk ? BotMode.Reposition : BotMode.Pursue, now);
  }

  /** Is (x, z) already another hunter's place round `v`, or its gathering spot beneath `v`? */
  private claimed(b: Bot, v: BotTarget, x: number, z: number): boolean {
    for (const o of this.bots) {
      if (o === b || o.state === BotState.Inactive || o.target !== v) continue;
      const lim = CLAIM * (b.scale + o.scale) * 0.5;
      if (o.slotFor === v && o.slotA === o.slotA) {
        const ox = v.info.x + Math.sin(o.slotA) * o.slotR, oz = v.info.z + Math.cos(o.slotA) * o.slotR;
        if (Math.abs(ox - x) < lim && Math.abs(oz - z) < lim && Math.hypot(ox - x, oz - z) < lim) return true;
      }
      if (o.gatherFor === v && o.gatherX === o.gatherX && Math.hypot(o.gatherX - x, o.gatherZ - z) < lim) return true;
    }
    return false;
  }

  /** The ground beneath a player out of reach (worked out once per player and move, shared by every bot of this manager). */
  private baseOf(v: BotTarget, now: number): Base {
    let s = this.bases.get(v);
    if (!s) { s = { x: 0, z: 0, px: NaN, pz: NaN, ok: false, at: 0 }; this.bases.set(v, s); }
    if (s.px !== s.px || Math.hypot(v.info.x - s.px, v.info.z - s.pz) > 1.2) {
      s.px = v.info.x; s.pz = v.info.z; s.at = now;
      s.ok = nearestWalkable(v.info.x, v.info.z, 14, near);
      if (s.ok) { s.x = near.x; s.z = near.z; }
    }
    return s;
  }

  /**
   * Gathering beneath a player out of reach (Phase 3.21.2): each zombie claims its own spot on rings round the ground beneath, on
   * its own side, in open line of that ground; it walks there once (no repeated paths at the roof), stands facing the player, and
   * now and then shuffles to another spot. The spots are chosen again only when the player moves. Returns false with no ground.
   */
  private gather(b: Bot, v: BotTarget, now: number): boolean {
    const base = this.baseOf(v, now);
    if (!base.ok) return false;
    b.slotFor = null; b.slotA = NaN;
    this.setMode(b, BotMode.Gather, now);
    const there = b.gatherX === b.gatherX && Math.hypot(b.gatherX - b.x, b.gatherZ - b.z) < 0.5;
    if (b.gatherFor !== v || b.gatherX !== b.gatherX || base.at > b.gatherAt || (there && now - b.gatherAt > b.traits.millMs)) {
      // Milling (it stood in its spot a while): a shuffle to a free spot a step or two away, or it stays where it is.
      const mill = there && b.gatherFor === v && base.at <= b.gatherAt;
      const oldX = b.gatherX, oldZ = b.gatherZ;
      b.gatherFor = v;
      b.gatherAt = now;
      b.gatherX = NaN;
      // A player low enough to be swiped (on a bench, a step) is crowded from as close as the ground allows, the rings round the
      // player; one higher up (a roof) is waited for round the ground beneath.
      const low = v.info.y <= T.tagHeight;
      const cx = low ? v.info.x : base.x, cz = low ? v.info.z : base.z;
      const r0 = low ? this.ringOf(b) - GATHER_RINGS[0] : 0;
      const a0 = Math.atan2(b.x - cx, b.z - cz) + (b.rng() - 0.5) * 0.6;
      const side = b.traits.flank < 0 ? -1 : 1;
      for (let i = 0; i < GATHER_RINGS.length && b.gatherX !== b.gatherX; i++) {
        const r = GATHER_RINGS[i] + r0;
        for (const t of GATHER_TURNS) {
          const a = a0 + t * side;
          const gx = cx + Math.sin(a) * r, gz = cz + Math.cos(a) * r;
          if (mill) { const step = Math.hypot(gx - oldX, gz - oldZ); if (step < 0.6 || step > 2.5) continue; }
          if (!walkable(gx, gz) || room(gx, gz) < 1 || this.claimed(b, v, gx, gz) || !lineClear(base.x, base.z, gx, gz)) continue;
          b.gatherX = gx; b.gatherZ = gz;
          break;
        }
      }
      if (b.gatherX !== b.gatherX && mill) { b.gatherX = oldX; b.gatherZ = oldZ; } // nowhere to shuffle to: it stays
      else if (b.gatherX !== b.gatherX) { b.gatherX = base.x; b.gatherZ = base.z; } // every spot taken: as near as it gets
    }
    b.goalX = b.gatherX; b.goalZ = b.gatherZ;
    b.goalSlack = 0.35;
    return true;
  }

  /** The bot's target if it is still a valid one (in the list, within loseRange), else null. */
  private keepTarget(b: Bot, targets: BotTarget[], nt: number): BotTarget | null {
    const v = b.target;
    if (!v) return null;
    for (let k = 0; k < nt; k++) {
      if (targets[k] === v) return this.hunt || Math.hypot(v.info.x - b.x, v.info.z - b.z) <= T.loseRange ? v : null;
    }
    return null;
  }

  /**
   * Looks for an alien it can notice (staggered, at its own pace): the cheapest to go for (near, reachable, not already swamped by
   * the horde: see cost()). Starts the hunt and returns true if there is one.
   */
  private scan(b: Bot, now: number, targets: BotTarget[], nt: number): boolean {
    if (now < b.scanAt) return false;
    b.scanAt = now + T.scanMs * b.traits.scanK * (0.8 + b.rng() * 0.4);
    if (nt === 0) return false;
    const fair = Math.ceil(Math.max(1, this.inPlay) / nt);
    let best: BotTarget | null = null;
    let bestC = Infinity;
    for (let k = 0; k < nt; k++) {
      const v = targets[k];
      const d = Math.hypot(v.info.x - b.x, v.info.z - b.z);
      if (!this.notices(b, v, d)) continue;
      const c = nt > 1 ? this.cost(b, v, d, fair, false, now) : d;
      if (c < bestC) { best = v; bestC = c; }
    }
    if (!best) return false;
    this.switchTo(b, best, now);
    b.state = BotState.Pursue;
    this.setMode(b, BotMode.Pursue, now);
    b.decideAt = now + b.traits.decideMs;
    b.hasGoal = true;
    b.goalX = best.info.x; b.goalZ = best.info.z;
    b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
    return true;
  }

  /** Picks a place to go and starts walking (straight if the line is clear, else a path is requested). */
  private wanderSomewhere(b: Bot, now: number): void {
    const lure = this.host.lure ? this.host.lure(b.rng()) : null;
    this.setMode(b, BotMode.Wander, now);
    for (let attempt = 0; attempt < 14; attempt++) {
      // A horde drifts towards the players (Survival), each zombie as strongly as it does; otherwise any direction.
      const a = lure && attempt < 10 ? Math.atan2(lure.x - b.x, lure.z - b.z) + ((b.rng() - 0.5) * 1.4) / b.traits.lureK : b.rng() * Math.PI * 2;
      const r = (T.wanderLeg[0] + b.rng() * (T.wanderLeg[1] - T.wanderLeg[0])) * b.traits.legK;
      const gx = b.x + Math.sin(a) * r, gz = b.z + Math.cos(a) * r;
      if (Math.abs(gx) > WANDER_HALF || Math.abs(gz) > WANDER_HALF || !walkable(gx, gz) || room(gx, gz) < 1) continue;
      this.walkTo(b, gx, gz, now);
      return;
    }
    b.state = BotState.Idle; // boxed in: wait and try again
    b.until = now + 600;
  }

  /**
   * The path's end follows a goal that moved, without a new search: the end is moved when the goal is in a clear line from the
   * corner before it, or the goal is added when it is in a clear line from the end. Returns whether that worked.
   */
  private extend(b: Bot): boolean {
    const last = b.pathLen - 1;
    const ax = last - 1 >= b.pathAt ? b.path[(last - 1) * 2] : b.x, az = last - 1 >= b.pathAt ? b.path[(last - 1) * 2 + 1] : b.z;
    if (lineClear(ax, az, b.goalX, b.goalZ)) {
      b.path[last * 2] = b.goalX; b.path[last * 2 + 1] = b.goalZ;
    } else if (b.pathLen < b.path.length / 2 && lineClear(b.path[last * 2], b.path[last * 2 + 1], b.goalX, b.goalZ)) {
      b.path[b.pathLen * 2] = b.goalX; b.path[b.pathLen * 2 + 1] = b.goalZ;
      b.pathLen++;
    } else return false;
    b.pathGoalX = b.goalX; b.pathGoalZ = b.goalZ;
    this.stats.pathExtends++;
    return true;
  }

  /**
   * Plans the way to the bot's goal (it asked for a path). A wanderer whose goal has no way picks another. A hunter tries again
   * later and later (it never hammers an impossible goal), meanwhile goes as far as the half-way ground when the goal is far, and
   * after repeated failures lets go of that player for a while (preferring another one, if there is any, for some seconds more).
   */
  private plan(b: Bot, now: number): void {
    b.needsPath = false;
    this.stats.paths++;
    const t0 = performance.now();
    let ok = findPath(b.x, b.z, b.goalX, b.goalZ, T.maxExpand);
    b.pathedAt = now;
    b.pathGoalX = b.goalX; b.pathGoalZ = b.goalZ;
    if (!ok) {
      this.stats.pathFails++;
      b.pathLen = 0;
      if (b.state === BotState.Wander) {
        this.stats.pathMs += performance.now() - t0;
        b.hasGoal = false; b.state = BotState.Idle; b.until = now + 200;
        return;
      }
      b.planFails++;
      b.pathRetryAt = now + Math.min(6000, 700 * 2 ** b.planFails);
      b.failFor = b.target; b.failUntil = now + 8000;
      const dx = b.goalX - b.x, dz = b.goalZ - b.z;
      if (Math.hypot(dx, dz) > 24 && nearestWalkable(b.x + dx * 0.5, b.z + dz * 0.5, 6, near)) {
        this.stats.paths++;
        ok = findPath(b.x, b.z, near.x, near.z, T.maxExpand);
        if (ok) b.pathRetryAt = now + T.repathMs; // on its way: the rest of the way is planned from half-way
        else this.stats.pathFails++;
      }
      if (!ok) {
        this.stats.pathMs += performance.now() - t0;
        if (b.planFails >= 3) { this.release(b); b.state = BotState.Idle; this.setMode(b, BotMode.Wander, now); b.until = now + 1500; b.scanAt = now + 1500; }
        return;
      }
    } else {
      b.planFails = 0;
      b.pathRetryAt = 0;
    }
    this.stats.pathMs += performance.now() - t0;
    const len = Math.min(pathOut.length, b.path.length / 2);
    for (let k = 0; k < len * 2; k++) b.path[k] = pathOut.xz[k];
    b.pathLen = len;
    b.pathAt = 0;
  }

  /** The unit pull away from nearby bots (written to `push`), by the hash of this tick's positions; and this tick's step. */
  private readonly push = { x: 0, z: 0 };
  private readonly stepV = { x: 0, z: 0 };

  /**
   * Keeping apart: the pull away from neighbours inside their shared personal space, written to `push`. And giving way (Phase
   * 3.21.2): the part of the step `st` that heads into a close neighbour is taken off, and some of it turned to the bot's own
   * side, so a crowd flows round instead of walking into one another. A big body that pushes (a Tank, a boss) gives way only to
   * its equals, the others step aside for it.
   */
  private separation(b: Bot, st: { x: number; z: number }): void {
    const p = this.push;
    p.x = 0; p.z = 0;
    const pushes = profileOf(b.kind).push;
    const side = b.traits.flank < 0 ? -1 : 1;
    const ci = Math.floor((b.x - NAV.minX) / CELL_SIZE), cj = Math.floor((b.z - NAV.minZ) / CELL_SIZE);
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= GRID_W || j >= GRID_H) continue;
        for (let o = gridHead[j * GRID_W + i]; o !== -1; o = this.next[o]) {
          if (o === b.index) continue;
          const other = this.bots[o];
          const dx = b.x - other.x, dz = b.z - other.z;
          const d2 = dx * dx + dz * dz;
          // A Tank needs more room, a Runner less (Phase 3.19.7); and each zombie its own bit more or less (Phase 3.21.2).
          const sep = T.separation * (b.scale + other.scale) * 0.5 * (b.traits.space + other.traits.space) * 0.5;
          if (d2 >= sep * sep) continue;
          const d = Math.sqrt(d2);
          if (d < 0.01) { // exactly on top: split by index
            p.x += b.index > o ? 1 : -1;
            continue;
          }
          const w = (sep - d) / sep;
          p.x += (dx / d) * w;
          p.z += (dz / d) * w;
          if (pushes && b.scale > other.scale * 1.15 && other.speed > 0.3) continue; // it ploughs through those that can step aside
          const ux = -dx / d, uz = -dz / d; // towards the other
          const into = st.x * ux + st.z * uz;
          if (into <= 0) continue;
          const k = Math.min(1, w * 2.5) * into;
          st.x += (-ux + uz * side * 0.5) * k;
          st.z += (-uz - ux * side * 0.5) * k;
        }
      }
    }
  }

  /**
   * A big body (the boss, scale 2: Phase 3.19.9) is wider than the grid's 0.45 m: near a wall it is eased towards open ground (the
   * way the room around it grows), so it walks the middle of a street instead of brushing the houses. Added to `push`.
   */
  private wallPush(b: Bot): void {
    const here = room(b.x, b.z);
    if (here >= 3) return;
    const s = 0.75;
    const gx = room(b.x + s, b.z) - room(b.x - s, b.z), gz = room(b.x, b.z + s) - room(b.x, b.z - s);
    const g = Math.hypot(gx, gz);
    if (g < 0.01) return;
    const w = (3 - here) / 3;
    this.push.x += (gx / g) * w;
    this.push.z += (gz / g) * w;
  }

  private hashBots(): void {
    const bots = this.bots;
    for (let k = 0; k < bots.length; k++) {
      const b = bots[k];
      this.cellOf[k] = -1;
      this.next[k] = -1;
      if (b.state === BotState.Inactive) continue;
      const c = Math.floor((b.z - NAV.minZ) / CELL_SIZE) * GRID_W + Math.floor((b.x - NAV.minX) / CELL_SIZE);
      if (c < 0 || c >= gridHead.length) continue;
      this.cellOf[k] = c;
      this.next[k] = gridHead[c];
      gridHead[c] = k;
    }
  }

  private unhashBots(): void {
    for (let k = 0; k < this.cellOf.length; k++) if (this.cellOf[k] >= 0) gridHead[this.cellOf[k]] = -1;
  }

  /** Moves a bot for this tick: turn towards where it is going, speed up or slow down, step if the ground allows. */
  private move(b: Bot, dt: number, now: number): void {
    let want = 0; // the speed it wants (m/s)
    let heading = b.yaw;
    let face = NaN; // set: it faces this way while it steps along `heading` (shuffling into its place, eyes on the player)
    switch (b.state) {
      case BotState.Wander:
      case BotState.Pursue:
      case BotState.Navigate: {
        let tx = b.goalX, tz = b.goalZ;
        if (b.state === BotState.Navigate || (b.state === BotState.Wander && b.pathLen > 0)) {
          if (b.pathAt >= b.pathLen) { want = 0; break; } // waiting for a path
          // Smoothing as it walks (Phase 3.21.2): a later corner already in a clear line is taken directly (now and then,
          // staggered), and a corner is rounded off rather than touched when the next one is in sight.
          // And a bot that drifted off its line (pushed by others, a corner passed wide) and lost sight of its corner plans afresh
          // from where it is: it never walks along a wall it cannot get past.
          if ((this.tick + b.index) % 3 === 0) {
            if (b.pathAt + 1 < b.pathLen && lineClear(b.x, b.z, b.path[b.pathAt * 2 + 2], b.path[b.pathAt * 2 + 3])) b.pathAt++;
            else if (!lineClear(b.x, b.z, b.path[b.pathAt * 2], b.path[b.pathAt * 2 + 1])) {
              b.pathLen = 0; b.pathedAt = -Infinity; b.pathRetryAt = 0;
              if (b.state === BotState.Wander) b.needsPath = true;
              want = 0;
              break;
            }
          }
          tx = b.path[b.pathAt * 2]; tz = b.path[b.pathAt * 2 + 1];
          const dw = Math.hypot(tx - b.x, tz - b.z);
          if (dw < WAYPOINT || (dw < CORNER && b.pathAt + 1 < b.pathLen && lineClear(b.x, b.z, b.path[b.pathAt * 2 + 2], b.path[b.pathAt * 2 + 3]))) {
            b.pathAt++;
            if (b.pathAt >= b.pathLen) { want = 0; break; }
            tx = b.path[b.pathAt * 2]; tz = b.path[b.pathAt * 2 + 1];
          }
        } else if (b.state === BotState.Wander && b.needsPath) { want = 0; break; } // wandering: wait for the path
        heading = Math.atan2(tx - b.x, tz - b.z);
        want = b.state === BotState.Wander ? b.wander : b.pursue;
        if (b.state === BotState.Pursue) {
          const dg = Math.hypot(tx - b.x, tz - b.z);
          if (dg < b.goalSlack) want = 0; // there: wait for the swipe, or its turn
          else if (b.goalSlack < 0.5) {
            want = Math.min(want, 0.6 + dg * 2.2); // coming into its place: slowing, not overshooting
            if (dg < 1.2 && b.target) { face = Math.atan2(b.target.info.x - b.x, b.target.info.z - b.z); want = Math.min(want, 1.2); }
          }
        }
        break;
      }
      case BotState.Recover:
        heading = Math.atan2(b.rx, b.rz);
        want = b.wander;
        break;
      default:
        want = 0; // idle, tagging
        break;
    }
    if (now < b.holdUntil) want = 0; // held (Phase 3.19.9)
    if (want > 0) want *= slowedBy(now < b.slowUntil ? b.slowFactor : 1, now < b.shockUntil ? b.shockFactor : 1); // Frost Touch (Phase 3.19.6), Paralysis (Phase 3.21.9)

    // Turn (the swipe's facing is set in think), slow down for sharp turns, ease the speed.
    // A type turns at its own pace (Phase 3.21.3): a Tank heaves itself round slowly, a Runner snaps round; others as the base.
    const turnRate = T.turnRate * b.traits.turnK;
    if (want > 0 && face === face) {
      const diff = wrapAngle(face - b.yaw);
      const turn = turnRate * dt;
      b.yaw = wrapAngle(b.yaw + Math.max(-turn, Math.min(turn, diff)));
    } else if (want > 0) {
      const diff = wrapAngle(heading - b.yaw);
      const turn = turnRate * dt;
      b.yaw = wrapAngle(b.yaw + Math.max(-turn, Math.min(turn, diff)));
      want *= Math.max(0.25, Math.cos(Math.min(Math.abs(diff), Math.PI / 2)));
    } else if (b.target && b.speed < 0.3 && (b.state === BotState.Pursue || b.state === BotState.Navigate) && now >= b.holdUntil) {
      // Standing in its place (waiting its turn, or beneath a roof): it keeps its eyes on the player (Phase 3.21.2).
      const diff = wrapAngle(Math.atan2(b.target.info.x - b.x, b.target.info.z - b.z) - b.yaw);
      if (Math.abs(diff) > 0.25) { const turn = turnRate * 0.5 * dt; b.yaw = wrapAngle(b.yaw + Math.max(-turn, Math.min(turn, diff))); }
    }
    const dv = T.accel * dt;
    b.speed += Math.max(-dv * 1.6, Math.min(dv, want - b.speed));
    if (b.speed < 0.02) b.speed = 0;

    // Step, giving way to the neighbours and keeping apart from them (and a big body, from the walls: Phase 3.19.9).
    const st = this.stepV;
    const dir = want > 0 && face === face ? heading : b.yaw;
    st.x = Math.sin(dir) * b.speed * dt; st.z = Math.cos(dir) * b.speed * dt;
    const meant = b.speed * dt;
    this.separation(b, st);
    if (meant > 0.001) {
      const left = Math.hypot(st.x, st.z);
      if (left < meant * 0.6) b.crowded++; // others in the way: a jam, not a wall
      if (left < meant * 0.9) b.speed = Math.max(0, Math.min(b.speed, left / dt)); // the pages see the pace it really makes
    }
    if (b.scale >= BIG_BODY && b.speed > 0) this.wallPush(b);
    let mx = st.x, mz = st.z;
    const pushLen = Math.hypot(this.push.x, this.push.z);
    // A held boss stands his ground (Phase 3.19.9); a zombie standing in its place shrugs off a mere brush (Phase 3.21.2).
    if (pushLen > (want === 0 ? 0.12 : 0.001) && b.state !== BotState.Tag && now >= b.holdUntil) {
      const k = Math.min(1, pushLen) * T.separationSpeed * dt / pushLen;
      mx += this.push.x * k;
      mz += this.push.z * k;
    }
    let blocked = false;
    if (mx !== 0 || mz !== 0) {
      const nx = b.x + mx, nz = b.z + mz;
      if (walkable(nx, nz)) { b.x = nx; b.z = nz; }
      else if (walkable(nx, b.z)) b.x = nx; // slide along the wall
      else if (walkable(b.x, nz)) b.z = nz;
      else blocked = true;
      if (blocked) b.speed = 0;
    }

    // Progress: a bot that means to move but isn't getting anywhere recovers; one held up by other zombies waits a little first.
    if (want > 0 && b.state !== BotState.Recover) {
      if (now - b.checkAt >= T.stuckMs) {
        const moved = Math.hypot(b.x - b.checkX, b.z - b.checkZ);
        const jammed = b.crowded >= (T.stuckMs / T.tickMs) * 0.4;
        b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
        b.crowded = 0;
        // Jammed in the crowd round its own player it never backs off: it reconsiders its place instead. Elsewhere (a doorway, a
        // narrow street) it waits for two checks, then backs off like any stuck bot.
        const v = b.target;
        const close = v !== null && Math.hypot(v.info.x - b.x, v.info.z - b.z) < ENGAGE + 2.5;
        const settling = b.goalSlack < 0.5 && Math.hypot(b.goalX - b.x, b.goalZ - b.z) < 1.2; // all but in its place
        if (moved >= T.stuckDist || settling) { b.stuck = 0; b.jams = 0; }
        else if (jammed && (close || b.jams < 2)) { b.jams++; b.decideAt = now; }
        else { b.jams = 0; this.recover(b, now); }
      }
    } else if (want === 0) {
      b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
      b.crowded = 0;
    }
  }

  /** One tick of a bot's knockback (Phase 3.21.7): the next slice of the eased shove, in steps of 0.1 m that each stay on walkable ground. */
  private shove(b: Bot, dt: number): void {
    b.knockAt += dt * 1000;
    const f = knockProgress(b.knockAt, b.knockMs);
    const metres = (f - b.knockDone) * b.knockDist;
    b.knockDone = f;
    if (f >= 1) b.knockMs = 0;
    if (metres <= 0) return;
    const steps = Math.max(1, Math.ceil(metres / 0.1));
    const sx = (b.knockX * metres) / steps, sz = (b.knockZ * metres) / steps;
    for (let i = 0; i < steps; i++) {
      const nx = b.x + sx, nz = b.z + sz;
      if (walkable(nx, nz)) { b.x = nx; b.z = nz; }
      else if (sx !== 0 && walkable(nx, b.z)) b.x = nx; // slid along a wall
      else if (sz !== 0 && walkable(b.x, nz)) b.z = nz;
      else { b.knockMs = 0; return; } // a wall: the rest of the shove is lost
    }
  }

  /**
   * Stuck: back away towards open space for a moment, then wander on; after repeated failures, a fresh spot. A hunter (Phase
   * 3.21.2) keeps its player: it backs away a little further each time, then plans a fresh way to them (Unstuck).
   */
  private recover(b: Bot, now: number): void {
    this.stats.recoveries++;
    b.stuck++;
    if (b.stuck >= T.stuckGiveUp) { this.relocate(b); return; }
    // The direction (of eight, from a random start) with the most room 1.5 m on.
    let bestA = 0, bestRoom = -1;
    const start = b.rng() * Math.PI * 2;
    for (let k = 0; k < 8; k++) {
      const a = start + (k * Math.PI) / 4;
      const x = b.x + Math.sin(a) * 1.5, z = b.z + Math.cos(a) * 1.5;
      if (!walkable(x, z) || !lineClear(b.x, b.z, x, z)) continue;
      const r = room(x, z);
      if (r > bestRoom) { bestRoom = r; bestA = a; }
    }
    b.rx = Math.sin(bestA); b.rz = Math.cos(bestA);
    const hunting = b.target !== null;
    b.state = BotState.Recover;
    this.setMode(b, hunting ? BotMode.Unstuck : BotMode.Recover, now);
    b.until = now + T.recoverMs * (hunting ? 1 + 0.5 * (b.stuck - 1) : 1);
    b.pathLen = 0; b.needsPath = false; b.hasGoal = false;
    b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
  }

  /** Puts a bot on the nearest roomy walkable spot (or a respawn spot), standing still. */
  private relocate(b: Bot): void {
    this.stats.relocations++;
    b.stuck = 0;
    let placed = false;
    for (let r = 2; r <= 12 && !placed; r += 2) {
      for (let k = 0; k < 8 && !placed; k++) {
        const a = b.rng() * Math.PI * 2;
        const x = b.x + Math.sin(a) * r, z = b.z + Math.cos(a) * r;
        if (walkable(x, z) && room(x, z) >= 2) { b.x = x; b.z = z; placed = true; }
      }
    }
    if (!placed) {
      const s = RESPAWN_POINTS[Math.floor(b.rng() * RESPAWN_POINTS.length)];
      if (nearestWalkable(s.x, s.z, 6, near)) { b.x = near.x; b.z = near.z; } else { b.x = centreX(0); b.z = centreZ(0); }
    }
    b.speed = 0;
    b.state = BotState.Idle;
    b.until = this.clock() + 400;
    this.release(b); b.hasGoal = false; b.pathLen = 0; b.needsPath = false;
    this.setMode(b, BotMode.Wander, this.clock());
    b.checkAt = this.clock(); b.checkX = b.x; b.checkZ = b.z;
  }

  // --- Snapshots --------------------------------------------------------------------------------------------------

  private wireOf(b: Bot, health = false): BotWire {
    const w = b.wire;
    w[1] = Math.round(b.x * 100) / 100;
    w[2] = Math.round(b.z * 100) / 100;
    w[3] = Math.round(b.yaw * 100) / 100;
    w[4] = Math.round(b.speed * 10) / 10;
    w[5] = b.state;
    w[6] = b.swing;
    // Full lists only: how hurt a zombie is (percent left), for pages that joined or reconnected after the hits.
    if (health && b.maxHp > 0 && b.hp > 0 && b.hp < b.maxHp) { w[7] = b.kind; w[8] = Math.max(1, Math.min(99, Math.round((100 * b.hp) / b.maxHp))); }
    else if (w.length > 8) w.length = 8;
    return w;
  }

  /** Sends what changed (or every bot, every `fullEvery` ticks). Nothing at all when nothing moved. */
  private publish(): void {
    this.tick++;
    const full = this.tick % T.fullEvery === 0;
    const list = this.dirty;
    list.length = 0;
    for (const b of this.bots) {
      if (b.state === BotState.Inactive) continue;
      const w = this.wireOf(b, full);
      const changed = w[1] !== b.sentX || w[2] !== b.sentZ || w[3] !== b.sentYaw || w[4] !== b.sentSpeed || w[5] !== b.sentState || w[6] !== b.sentSwing;
      if (changed) { b.sentX = w[1]; b.sentZ = w[2]; b.sentYaw = w[3]; b.sentSpeed = w[4]; b.sentState = w[5]; b.sentSwing = w[6]; }
      if (changed || full) list.push(w);
    }
    if (list.length === 0) return;
    const msg: BotsMessage = full ? { n: this.tick, full: 1, bots: list } : { n: this.tick, bots: list };
    this.stats.snapshots++;
    this.stats.wires += list.length;
    this.stats.bytes += 24 + list.length * 38; // an estimate of the JSON size
    this.host.send(msg);
  }
}
