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
 */
import { BOT_ID_BASE, BOT_TUNING as T, BotState, type BotStateId, type BotsMessage, type BotWire } from '../shared/bots.ts';
import { SWING_IMPACT_MS, wrapAngle } from '../shared/protocol.ts';
import { RESPAWN_POINTS } from '../shared/respawn-points.ts';
import { NAV, centreX, centreZ, findPath, lineClear, nearestWalkable, pathOut, room, walkable } from './navigation.ts';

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
  /** Gathering beneath an out-of-reach player: the target it was worked out for, when, and the spot (NaN = none). */
  gatherFor: BotTarget | null;
  gatherAt: number;
  gatherX: number;
  gatherZ: number;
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

export class BotManager {
  readonly bots: Bot[] = [];
  readonly stats: BotStats = { ticks: 0, updateMs: 0, maxUpdateMs: 0, paths: 0, pathMs: 0, snapshots: 0, wires: 0, bytes: 0, swipes: 0, tags: 0, recoveries: 0, relocations: 0 };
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
   * Survival's Frost Touch (Phase 3.19.6): a bot in play moves at `factor` (0–1) of its speed for `ms` (the bots' clock, so a
   * pause holds it). A new slow replaces a weaker or shorter one, never shortens one. Returns whether the bot was slowed.
   */
  slow(id: number, factor: number, ms: number): boolean {
    const b = this.bots[id - BOT_ID_BASE];
    if (!b || b.state === BotState.Inactive || b.hp <= 0 || !(ms > 0)) return false;
    const now = this.clock();
    const f = Math.max(0.05, Math.min(1, factor));
    b.slowFactor = now < b.slowUntil ? Math.min(b.slowFactor, f) : f;
    b.slowUntil = Math.max(b.slowUntil, now + ms);
    return true;
  }

  /** Every bot in play (the world's hit checks). */
  forEachActive(visit: (b: BotView) => void): void {
    for (const b of this.bots) if (b.state !== BotState.Inactive && (b.hp > 0 || b.maxHp === 0)) visit(b);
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
    for (const b of this.bots) if (b.state !== BotState.Inactive) bots.push(this.wireOf(b));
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

  /** The bots' positions, states and types (tests). */
  describe(): { id: number; x: number; z: number; yaw: number; speed: number; state: number; swing: number; tags: number; stuck: number; kind: number; hp: number; maxHp: number; pursue: number; wander: number; cooldownMs: number; damage: number; scale: number; reach: number; held: boolean }[] {
    const now = this.clock();
    return this.bots.map((b) => ({
      id: b.id, x: b.x, z: b.z, yaw: b.yaw, speed: b.speed, state: b.state, swing: b.swing, tags: b.tags, stuck: b.stuck,
      kind: b.kind, hp: b.hp, maxHp: b.maxHp, pursue: b.pursue, wander: b.wander, cooldownMs: b.cooldownMs, damage: b.damage, scale: b.scale,
      reach: b.reach || T.tagRange, held: now < b.holdUntil,
    }));
  }

  // --- Spawning ---------------------------------------------------------------------------------------------------

  private spawn(index: number, avoid: { x: number; z: number }[], clear: number, spec?: BotSpec): Bot {
    const rng = mulberry32(Math.floor(this.rng() * 4294967296) + index);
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
    const hp = spec ? Math.max(1, Math.round(spec.health)) : this.health;
    const pursue = spec ? Math.max(0.1, spec.speed) : this.pursueSpeed;
    const b: Bot = {
      id: BOT_ID_BASE + index, index, x, z, tags: 0, hp, maxHp: hp,
      kind: spec ? spec.kind : -1, damage: spec ? spec.damage : 0, scale: spec ? spec.scale : 1,
      pursue, wander: spec ? (T.wanderSpeed * pursue) / T.pursueSpeed : this.wanderSpeed, cooldownMs: spec ? spec.cooldownMs : 0,
      reach: spec?.reach && spec.reach > 0 ? spec.reach : 0, holdUntil: 0,
      state: BotState.Idle, yaw, speed: 0, slowUntil: 0, slowFactor: 1, swing: 0,
      target: null, impactAt: 0, tagReadyAt: 0,
      path: new Float32Array(128), pathLen: 0, pathAt: 0,
      goalX: x, goalZ: z, hasGoal: false, needsPath: false, pathedAt: 0, planFails: 0, pathGoalX: 0, pathGoalZ: 0,
      until: 0, scanAt: 0, checkX: x, checkZ: z, checkAt: 0, stuck: 0, rx: 0, rz: 0,
      gatherFor: null, gatherAt: 0, gatherX: NaN, gatherZ: NaN,
      sentX: NaN, sentZ: NaN, sentYaw: NaN, sentSpeed: NaN, sentState: -1, sentSwing: -1,
      wire: spec ? [BOT_ID_BASE + index, x, z, yaw, 0, BotState.Idle, 0, spec.kind] : [BOT_ID_BASE + index, x, z, yaw, 0, BotState.Idle, 0],
      rng,
    };
    b.until = this.clock() + 300 + rng() * 1500; // not all in step
    b.scanAt = this.clock() + rng() * T.scanMs;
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
      if (b.state !== BotState.Inactive) this.move(b, dt, now);
    }
    this.unhashBots();
    targets.fill(undefined as unknown as BotTarget, 0, nt); // the scratch list never keeps a player of a finished world alive
    this.afterTick?.(now); // the boss's abilities (Phase 3.19.9): what they change goes out in this tick's snapshot
    if (this.disposed) return;
    this.publish();

    const ms = performance.now() - t0;
    this.stats.ticks++;
    this.stats.updateMs += ms;
    if (ms > this.stats.maxUpdateMs) this.stats.maxUpdateMs = ms;
  }

  /** Decides what a bot does now (state changes, targets, goals); movement is done separately. */
  private think(b: Bot, now: number, targets: BotTarget[], nt: number): void {
    // A bot that finds itself somewhere not walkable (never expected) is put back first.
    if (!walkable(b.x, b.z)) { this.relocate(b); return; }
    if (now < b.holdUntil) return; // held (Phase 3.19.9): it decides nothing until the hold ends

    switch (b.state) {
      case BotState.Idle:
        if (this.scan(b, now, targets, nt)) return;
        if (now >= b.until) this.wanderSomewhere(b, now);
        return;

      case BotState.Recover:
        if (now >= b.until) { b.target = null; this.wanderSomewhere(b, now); }
        return;

      case BotState.Tag: {
        const v = b.target;
        if (!v) { b.state = BotState.Idle; b.until = now + 300; return; }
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
        b.state = live ? BotState.Pursue : BotState.Idle;
        if (!live) { b.target = null; b.until = now + 400; }
        return;
      }

      default:
        break;
    }

    // Wander, Pursue, Navigate: look for a target now and then; hunting takes over from wandering.
    if (b.state === BotState.Wander) {
      if (this.scan(b, now, targets, nt)) return;
    }
    if (b.state === BotState.Pursue || b.state === BotState.Navigate) {
      // Gathering beneath someone out of reach: a player they can reach, in sight, is hunted instead (Phase 3.19.3).
      const held = b.target;
      if (held && held.info.y > T.chaseHeight && this.scan(b, now, targets, nt, true)) return;
      const v = this.keepTarget(b, targets, nt);
      if (!v) { b.target = null; b.state = BotState.Idle; b.until = now + 300; b.speed = Math.min(b.speed, b.wander); return; }
      const d = Math.hypot(v.info.x - b.x, v.info.z - b.z);
      if (d <= (b.reach || T.tagRange) && now >= b.tagReadyAt && v.info.y <= T.tagHeight) {
        b.state = BotState.Tag;
        b.swing++;
        b.speed = 0;
        b.impactAt = now + SWING_IMPACT_MS;
        this.stats.swipes++;
        return;
      }
      // Where to go: at the player, or (out of reach: on a roof, behind a wall) to the ground beneath, spread around it.
      if (!this.aim(b, v, now)) { b.target = null; b.state = BotState.Idle; b.until = now + 500; b.scanAt = now + 800; return; }
      b.hasGoal = true;
      // Straight at it when the line is clear (cheap check, every tick); else around the obstacles.
      if (Math.hypot(b.goalX - b.x, b.goalZ - b.z) < 1.2 || lineClear(b.x, b.z, b.goalX, b.goalZ)) {
        b.state = BotState.Pursue;
        b.needsPath = false;
        b.pathLen = 0;
      } else {
        b.state = BotState.Navigate;
        const moved = Math.hypot(b.pathGoalX - b.goalX, b.pathGoalZ - b.goalZ);
        if ((b.pathLen === 0 || b.pathAt >= b.pathLen || moved > 1.5) && now - b.pathedAt > T.repathMs) b.needsPath = true;
      }
      return;
    }

    // Wander: arrived, or the way is gone.
    if (b.state === BotState.Wander) {
      const arrived = b.hasGoal && Math.hypot(b.goalX - b.x, b.goalZ - b.z) < 0.8;
      if (arrived || !b.hasGoal) {
        b.hasGoal = false;
        b.state = BotState.Idle;
        b.until = now + T.idleMs[0] + b.rng() * (T.idleMs[1] - T.idleMs[0]);
      }
    }
  }

  /**
   * Sets the bot's goal for `v`: the player's own spot when it is reachable ground, otherwise the nearest walkable ground
   * beneath or beside it, on a ring (each bot its own place on it, so a crowd spreads out instead of piling up).
   * A player above `chaseHeight` is out of reach whatever is below. Returns false when there is no ground to go to.
   */
  private aim(b: Bot, v: BotTarget, now: number): boolean {
    const px = v.info.x, pz = v.info.z;
    if (v.info.y <= T.chaseHeight && walkable(px, pz)) { b.goalX = px; b.goalZ = pz; return true; }
    if (b.gatherFor !== v || now - b.gatherAt > 500) {
      b.gatherFor = v;
      b.gatherAt = now;
      b.gatherX = NaN;
      if (nearestWalkable(px, pz, 14, near)) {
        const a = b.index * 2.399963; // the golden angle: neighbours land far apart
        const r = 1.0 + (b.index % 4) * 0.8;
        const gx = near.x + Math.sin(a) * r, gz = near.z + Math.cos(a) * r;
        if (walkable(gx, gz) && room(gx, gz) >= 1 && lineClear(near.x, near.z, gx, gz)) { b.gatherX = gx; b.gatherZ = gz; }
        else { b.gatherX = near.x; b.gatherZ = near.z; }
      }
    }
    if (b.gatherX !== b.gatherX) return false; // NaN: nowhere to stand
    b.goalX = b.gatherX; b.goalZ = b.gatherZ;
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

  /** Looks for the nearest alien it can notice (staggered; `reachable`: only one on the ground); starts the hunt and returns true if there is one. */
  private scan(b: Bot, now: number, targets: BotTarget[], nt: number, reachable = false): boolean {
    if (now < b.scanAt) return false;
    b.scanAt = now + T.scanMs * (0.8 + b.rng() * 0.4);
    let best: BotTarget | null = null;
    let bestD = Infinity;
    for (let k = 0; k < nt; k++) {
      const v = targets[k];
      if (reachable && v.info.y > T.chaseHeight) continue;
      const d = Math.hypot(v.info.x - b.x, v.info.z - b.z);
      if (d >= bestD || (!this.hunt && d > T.detectRange)) continue;
      if (!this.hunt && d > T.hearRange && !lineClear(b.x, b.z, v.info.x, v.info.z)) continue; // seen only along a clear line
      best = v;
      bestD = d;
    }
    if (!best) return false;
    b.target = best;
    b.state = BotState.Pursue;
    b.hasGoal = true;
    b.goalX = best.info.x; b.goalZ = best.info.z;
    b.pathLen = 0;
    b.needsPath = false;
    b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
    return true;
  }

  /** Picks a place to go and starts walking (straight if the line is clear, else a path is requested). */
  private wanderSomewhere(b: Bot, now: number): void {
    const lure = this.host.lure ? this.host.lure(b.rng()) : null;
    for (let attempt = 0; attempt < 14; attempt++) {
      // A horde drifts towards the players (Survival); otherwise any direction.
      const a = lure && attempt < 10 ? Math.atan2(lure.x - b.x, lure.z - b.z) + (b.rng() - 0.5) * 1.4 : b.rng() * Math.PI * 2;
      const r = T.wanderLeg[0] + b.rng() * (T.wanderLeg[1] - T.wanderLeg[0]);
      const gx = b.x + Math.sin(a) * r, gz = b.z + Math.cos(a) * r;
      if (Math.abs(gx) > WANDER_HALF || Math.abs(gz) > WANDER_HALF || !walkable(gx, gz) || room(gx, gz) < 1) continue;
      b.goalX = gx; b.goalZ = gz; b.hasGoal = true;
      b.state = BotState.Wander;
      b.pathLen = 0;
      b.needsPath = !lineClear(b.x, b.z, gx, gz);
      b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
      return;
    }
    b.state = BotState.Idle; // boxed in: wait and try again
    b.until = now + 600;
  }

  /** Plans the way to the bot's goal (it asked for a path); a goal with no way is given up. */
  private plan(b: Bot, now: number): void {
    b.needsPath = false;
    this.stats.paths++;
    const t0 = performance.now();
    const ok = findPath(b.x, b.z, b.goalX, b.goalZ, T.maxExpand);
    this.stats.pathMs += performance.now() - t0;
    b.pathedAt = now;
    b.pathGoalX = b.goalX; b.pathGoalZ = b.goalZ;
    if (!ok) {
      // Walled off (or too far to search): a wanderer chooses another goal; a hunter tries once more, then lets go of this target for a while.
      b.pathLen = 0;
      if (b.state === BotState.Wander) { b.hasGoal = false; b.state = BotState.Idle; b.until = now + 200; }
      else if (++b.planFails >= 2) { b.planFails = 0; b.target = null; b.state = BotState.Idle; b.until = now + 1500; b.scanAt = now + 1500; }
      return;
    }
    b.planFails = 0;
    const len = Math.min(pathOut.length, b.path.length / 2);
    for (let k = 0; k < len * 2; k++) b.path[k] = pathOut.xz[k];
    b.pathLen = len;
    b.pathAt = 0;
  }

  /** The unit pull away from nearby bots (written to `push`), by the hash of this tick's positions. */
  private readonly push = { x: 0, z: 0 };

  private separation(b: Bot): void {
    const p = this.push;
    p.x = 0; p.z = 0;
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
          const sep = T.separation * (b.scale + other.scale) * 0.5; // a Tank needs more room, a Runner less (Phase 3.19.7)
          if (d2 >= sep * sep) continue;
          const d = Math.sqrt(d2);
          if (d < 0.01) { // exactly on top: split by index
            p.x += b.index > o ? 1 : -1;
            continue;
          }
          const w = (sep - d) / sep;
          p.x += (dx / d) * w;
          p.z += (dz / d) * w;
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
    switch (b.state) {
      case BotState.Wander:
      case BotState.Pursue:
      case BotState.Navigate: {
        let tx = b.goalX, tz = b.goalZ;
        if (b.state === BotState.Navigate || (b.state === BotState.Wander && b.pathLen > 0)) {
          if (b.pathAt >= b.pathLen) { want = 0; break; } // waiting for a path
          tx = b.path[b.pathAt * 2]; tz = b.path[b.pathAt * 2 + 1];
          if (Math.hypot(tx - b.x, tz - b.z) < WAYPOINT) {
            b.pathAt++;
            if (b.pathAt >= b.pathLen) { want = 0; break; }
            tx = b.path[b.pathAt * 2]; tz = b.path[b.pathAt * 2 + 1];
          }
        } else if (b.state === BotState.Wander && b.needsPath) { want = 0; break; } // wandering: wait for the path
        heading = Math.atan2(tx - b.x, tz - b.z);
        want = b.state === BotState.Wander ? b.wander : b.pursue;
        if (b.state === BotState.Pursue && Math.hypot(tx - b.x, tz - b.z) < (b.reach > 0 ? Math.max(0.9, b.reach - 0.45) : 0.9)) want = 0; // close enough: wait for the swipe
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
    if (want > 0 && now < b.slowUntil) want *= b.slowFactor; // Frost Touch (Phase 3.19.6)

    // Turn (the swipe's facing is set in think), slow down for sharp turns, ease the speed.
    if (want > 0) {
      const diff = wrapAngle(heading - b.yaw);
      const turn = T.turnRate * dt;
      b.yaw = wrapAngle(b.yaw + Math.max(-turn, Math.min(turn, diff)));
      want *= Math.max(0.25, Math.cos(Math.min(Math.abs(diff), Math.PI / 2)));
    }
    const dv = T.accel * dt;
    b.speed += Math.max(-dv * 1.6, Math.min(dv, want - b.speed));
    if (b.speed < 0.02) b.speed = 0;

    // Step, then keep apart from the neighbours (and a big body, from the walls: Phase 3.19.9).
    this.separation(b);
    if (b.scale >= BIG_BODY && b.speed > 0) this.wallPush(b);
    let mx = Math.sin(b.yaw) * b.speed * dt, mz = Math.cos(b.yaw) * b.speed * dt;
    const pushLen = Math.hypot(this.push.x, this.push.z);
    if (pushLen > 0.001 && b.state !== BotState.Tag && now >= b.holdUntil) { // a held boss stands his ground (Phase 3.19.9)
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

    // Progress: a bot that means to move but isn't getting anywhere recovers.
    if (want > 0 && b.state !== BotState.Recover) {
      if (now - b.checkAt >= T.stuckMs) {
        const moved = Math.hypot(b.x - b.checkX, b.z - b.checkZ);
        b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
        if (moved < T.stuckDist) this.recover(b, now);
        else b.stuck = 0;
      }
    } else if (want === 0) {
      b.checkAt = now; b.checkX = b.x; b.checkZ = b.z;
    }
  }

  /** Stuck: back away towards open space for a moment, then wander on; after repeated failures, a fresh spot. */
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
    b.state = BotState.Recover;
    b.until = now + T.recoverMs;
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
    b.target = null; b.hasGoal = false; b.pathLen = 0; b.needsPath = false;
    b.checkAt = this.clock(); b.checkX = b.x; b.checkZ = b.z;
  }

  // --- Snapshots --------------------------------------------------------------------------------------------------

  private wireOf(b: Bot): BotWire {
    const w = b.wire;
    w[1] = Math.round(b.x * 100) / 100;
    w[2] = Math.round(b.z * 100) / 100;
    w[3] = Math.round(b.yaw * 100) / 100;
    w[4] = Math.round(b.speed * 10) / 10;
    w[5] = b.state;
    w[6] = b.swing;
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
      const w = this.wireOf(b);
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
