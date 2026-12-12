/**
 * Survival (Phase 3.19.1; zombie combat since Phase 3.19.3): the director of one round's cooperative match. It belongs to one
 * GameWorld and dies with it: one timer (started when play starts, stopped when it stops and in dispose()), no sockets, nothing
 * shared with other rooms except the read-only town data. The server decides everything here; pages only show the state it sends.
 *
 *   wave N: zombiesForWave(N, players) zombies to defeat, of the kinds waveKinds() gives (Normal, Runner, Tank; Phase 3.19.7) in a
 *           shuffled order; at most `maxActive` in play at once, a replacement appears as one falls
 *   every zombie of the wave defeated: the intermission (survivors recover, the eliminated return), then wave N+1
 *   wave 5 done: victory.   every player eliminated: defeat.   the host ends the match: `ended` (by the room, not here)
 *
 * Balancing numbers: shared/survival.ts. Zombie movement and swipes: server/bots.ts. The world (server/world.ts) decides hits
 * and health, tells the director who stands where and who is in play, and reports every zombie it defeats (zombieDefeated).
 */
import {
  kindIndex, waveKinds, withTuning, zombieHealthFor, zombiesForWave, ZOMBIE_KINDS,
  type SurvivalOverrides, type SurvivalPhase, type SurvivalResult, type SurvivalState, type SurvivalTuning, type ZombieKind,
} from '../shared/survival.ts';
import { POWERUP_POINTS } from '../shared/powerup-points.ts';
import type { BotManager, BotSpec } from './bots.ts';
import { room, walkable } from './navigation.ts';

/** A player as the director sees them. */
export interface SurvivalPlayer {
  id: number;
  x: number;
  y: number;
  z: number;
  /** In play: not eliminated and able to act. */
  alive: boolean;
}

/** What the director needs from its world. */
export interface SurvivalHost {
  eachPlayer(fn: (p: SurvivalPlayer) => void): void;
  /** A wave was cleared: survivors recover some health and every eliminated player returns (and upgrade cards are offered). */
  intermission(): void;
  /** The intermission is over, the next wave starts now: upgrade picks still open are made for the players (Phase 3.19.6). */
  intermissionEnd?(): void;
  /** Every director step while the match runs (never while paused or over): health regeneration (Phase 3.19.6). */
  tick?(): void;
  send(state: SurvivalState): void;
  /** The match is over (victory or defeat); the room ends the round. */
  end(result: SurvivalResult): void;
}

export interface SurvivalStats {
  ticks: number;
  tickMs: number;
  maxTickMs: number;
  sent: number;
  bytes: number;
  waves: number;
  /** Zombies brought into play, and zombies defeated, over the match. */
  spawned: number;
  defeated: number;
}

/**
 * Power-up spots a Full Health pickup may lie on (indices into POWERUP_POINTS): reachable ground only (benches, vehicle tops,
 * roofs and the like are left out), with room around it on the navigation grid.
 */
export const HEALTH_SPOTS: readonly number[] = POWERUP_POINTS
  .map((p, i) => ({ p, i }))
  .filter(({ p }) => p.y <= 0.5 && walkable(p.x, p.z) && room(p.x, p.z) >= 2)
  .map(({ i }) => i);

export class SurvivalDirector {
  /** The Full Health pickups' spots (the world reads them through the class it was given). */
  static readonly healthSpots = HEALTH_SPOTS;

  phase: SurvivalPhase = 'wave';
  wave = 0;
  /** This wave: zombies to defeat, defeated so far, brought into play so far. */
  goal = 0;
  defeated = 0;
  spawned = 0;
  readonly stats: SurvivalStats = { ticks: 0, tickMs: 0, maxTickMs: 0, sent: 0, bytes: 0, waves: 0, spawned: 0, defeated: 0 };
  private n = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private started = false;
  private finished = false;
  private disposed = false;
  private intermissionEnds = 0;
  /** Solo pause (Phase 3.20.1): paused, and the intermission's time left when it was (ms). */
  private paused = false;
  private pausedLeft = 0;
  private lastSignature = '';
  /** This wave's kinds (Phase 3.19.7): how many of each, and the order they come into play (the first `spawned` have come). */
  private mix: number[] = [0, 0, 0];
  private queue: ZombieKind[] = [];
  /** Players the current wave was sized for (its zombies' health scaling). */
  private players = 1;
  private readonly rng: () => number;
  private lastSentAt = 0;
  private alive = 0;
  private total = 0;
  readonly tuning: SurvivalTuning;

  private readonly host: SurvivalHost;
  private readonly bots: BotManager;

  constructor(host: SurvivalHost, bots: BotManager, seed: number, tuning: SurvivalOverrides = {}) {
    this.host = host;
    this.bots = bots;
    this.tuning = withTuning(tuning);
    let a = (seed ^ 0x5bd1e995) >>> 0; // mulberry32: the waves' shuffles, reproducible per room and round
    this.rng = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** What a zombie of `kind` is like in this match, for the current wave's players (Phase 3.19.7). */
  spec(kind: ZombieKind): BotSpec {
    const t = this.tuning.zombieTypes[kind];
    return {
      kind: kindIndex(kind), health: zombieHealthFor(this.players, this.tuning, kind), speed: t.speed, damage: t.damage,
      cooldownMs: t.attackCooldownMs, scale: t.scale,
    };
  }

  /** The current wave's zombies in the order they come into play (tests). */
  get order(): readonly ZombieKind[] {
    return this.queue;
  }

  get running(): boolean {
    return this.timer !== undefined;
  }

  /** Victory or defeat: nothing more happens in this match. */
  get over(): boolean {
    return this.finished;
  }

  /** Between two waves (upgrade cards may be picked). */
  get inIntermission(): boolean {
    return this.phase === 'intermission' && !this.finished && !this.disposed;
  }

  /** The match as pages should show it now (world:init, and every change). */
  state(): SurvivalState {
    const left = this.phase !== 'intermission' ? 0 : this.paused ? this.pausedLeft : Math.max(0, this.intermissionEnds - Date.now());
    return {
      n: this.n, phase: this.phase, wave: this.wave, waves: this.tuning.waves, goal: this.goal, defeated: this.defeated,
      zombies: this.bots.active, mix: this.mix.slice(), alive: this.alive, total: this.total, leftMs: left,
      ...(this.paused ? { paused: true } : {}),
    };
  }

  /** Play began: wave 1, and the director's clock. Once only. */
  start(): void {
    if (this.disposed || this.started) return;
    this.started = true;
    this.count();
    this.beginWave(1);
    this.timer = setInterval(() => this.step(), this.tuning.tickMs);
  }

  /** Play stopped (the round ended): nothing more happens. */
  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.paused = false;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /**
   * Solo pause (Phase 3.20.1): the clock stops and the intermission's time left is kept; pages are told (the HUD freezes).
   * Only while running and not over; a repeat does nothing. Returns whether the director is now paused.
   */
  pause(): boolean {
    if (this.paused) return true;
    if (this.disposed || this.finished || this.timer === undefined) return false;
    clearInterval(this.timer);
    this.timer = undefined;
    this.paused = true;
    this.pausedLeft = Math.max(0, this.intermissionEnds - Date.now());
    this.send();
    return true;
  }

  /** Resumes exactly where pause() stopped: the intermission ends as much later as the pause lasted. A repeat does nothing. */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.disposed || this.finished) return;
    this.intermissionEnds = Date.now() + this.pausedLeft;
    this.timer = setInterval(() => this.step(), this.tuning.tickMs);
    this.count();
    this.send();
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }

  /** The world's players changed (someone left, was eliminated or returned): checked at once. */
  changed(): void {
    if (this.disposed || !this.started || this.finished) return;
    this.count();
    this.checkDefeat();
    this.send();
  }

  /** The world defeated one of this wave's zombies (once per zombie: the world takes it out of play first). */
  zombieDefeated(): void {
    if (this.disposed || this.finished || this.phase !== 'wave') return;
    this.defeated++;
    this.stats.defeated++;
    if (this.defeated >= this.goal) return this.waveDone();
    this.topUp();
    this.send();
  }

  // --- The match ------------------------------------------------------------------------------------------------

  private count(): void {
    let alive = 0, total = 0;
    this.host.eachPlayer((p) => { total++; if (p.alive) alive++; });
    this.alive = alive;
    this.total = total;
  }

  private positions(onlyAlive: boolean): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    this.host.eachPlayer((p) => { if (!onlyAlive || p.alive) out.push({ x: p.x, z: p.z }); });
    return out;
  }

  private beginWave(wave: number): void {
    const players = Math.max(1, this.total);
    this.wave = wave;
    this.phase = 'wave';
    this.goal = zombiesForWave(wave, players, this.tuning);
    this.defeated = 0;
    this.spawned = 0;
    this.stats.waves++;
    this.players = players;
    this.bots.health = zombieHealthFor(players, this.tuning);
    // The wave's kinds, shuffled (Fisher–Yates), so Runners and Tanks turn up throughout the wave rather than in a block.
    this.mix = waveKinds(wave, this.goal, this.tuning);
    const queue: ZombieKind[] = [];
    ZOMBIE_KINDS.forEach((k, i) => { for (let n = 0; n < this.mix[i]; n++) queue.push(k); });
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    this.queue = queue;
    this.bots.setPopulation(0, [], 0);
    this.topUp();
    this.send();
  }

  /** Brings zombies into play until the wave's are all out or `maxActive` are in play (replacements appear away from the players). */
  private topUp(): void {
    const room = Math.min(this.goal - this.spawned, this.tuning.maxActive - this.bots.active);
    if (room <= 0) return;
    const specs = this.queue.slice(this.spawned, this.spawned + room).map((k) => this.spec(k));
    const added = this.bots.activate(room, this.positions(false), this.tuning.zombieClearOfPlayers, specs);
    this.spawned += added;
    this.stats.spawned += added;
  }

  private step(): void {
    if (this.disposed || this.finished) return;
    const t0 = performance.now();
    try {
      this.run();
    } catch (err) {
      console.error('[survival] director stopped after an error:', err);
      this.stop();
    }
    const ms = performance.now() - t0;
    this.stats.ticks++;
    this.stats.tickMs += ms;
    if (ms > this.stats.maxTickMs) this.stats.maxTickMs = ms;
  }

  private run(): void {
    const now = Date.now();
    this.count();
    this.host.tick?.();
    if (this.phase === 'intermission') {
      if (now >= this.intermissionEnds) {
        this.host.intermissionEnd?.(); // the cards still open are chosen for the players, then the next wave
        this.beginWave(this.wave + 1);
      } else this.maybeSend(now);
      return;
    }
    if (this.phase !== 'wave') return;
    if (this.checkDefeat()) return;
    this.topUp(); // a replacement that could not appear at once (never expected) comes now
    this.maybeSend(now);
  }

  private waveDone(): void {
    this.bots.setPopulation(0, [], 0);
    if (this.wave >= this.tuning.waves) {
      this.phase = 'victory';
      this.finished = true;
      this.send();
      this.stop();
      this.host.end({ result: 'victory', wave: this.wave, waves: this.tuning.waves, defeated: this.stats.defeated });
      return;
    }
    this.phase = 'intermission';
    this.intermissionEnds = Date.now() + this.tuning.intermissionMs;
    this.host.intermission(); // survivors recover; the eliminated return (there is a mate alive, or the match would be lost)
    this.count();
    this.send();
  }

  /** Every player eliminated: the match is lost. */
  private checkDefeat(): boolean {
    if (this.finished || this.phase !== 'wave' || this.total === 0 || this.alive > 0) return false;
    this.phase = 'defeat';
    this.finished = true;
    this.bots.setPopulation(0, [], 0);
    this.send();
    this.stop();
    this.host.end({ result: 'defeat', wave: this.wave, waves: this.tuning.waves, defeated: this.stats.defeated });
    return true;
  }

  // --- Sending ----------------------------------------------------------------------------------------------------

  private signature(): string {
    return `${this.paused ? 'paused:' : ''}${this.phase}|${this.wave}|${this.goal}|${this.defeated}|${this.bots.active}|${this.alive}|${this.total}`;
  }

  /** Sends the state if anything a page shows has changed (or every `refreshMs`, for a page that lost the thread). */
  private maybeSend(now: number): void {
    if (this.signature() !== this.lastSignature || now - this.lastSentAt >= this.tuning.refreshMs) this.send();
  }

  private send(): void {
    if (this.disposed) return;
    this.n++;
    this.lastSignature = this.signature();
    this.lastSentAt = Date.now();
    const s = this.state();
    this.stats.sent++;
    this.stats.bytes += 130;
    this.host.send(s);
  }
}
