/**
 * Survival (Phase 3.19.1): the director of one round's cooperative match. It belongs to one GameWorld and dies with it:
 * one timer (started when play starts, stopped when it stops and in dispose()), no sockets, nothing shared with other rooms
 * except the read-only town data. The server decides everything here; pages only show the state it sends.
 *
 *   wave N: zombies appear (zombiesForWave), cells lie on the ground (cellsForWave); every cell taken by any player counts for all
 *   cells done: the zombies vanish, the eliminated return, the intermission counts down, then wave N+1
 *   wave 5 done: victory.   every player eliminated: defeat.   the host ends the match: `ended` (by the room, not here)
 *
 * Balancing numbers: shared/survival.ts. Zombie movement and tagging: server/bots.ts. The world (server/world.ts) tells the
 * director who stands where and who is in play, and does the eliminating and reviving.
 */
import { cellsForWave, SURVIVAL, zombiesForWave, type CellWire, type SurvivalPhase, type SurvivalResult, type SurvivalState } from '../shared/survival.ts';
import { POWERUP_POINTS } from '../shared/powerup-points.ts';
import { RESPAWN_POINTS } from '../shared/respawn-points.ts';
import type { BotManager } from './bots.ts';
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
  /** `id` took a cell (their score goes up). */
  award(id: number): void;
  /** An intermission began: every eliminated player returns. */
  revive(): void;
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
  pickups: number;
}

/** Spots a cell may lie on: reachable ground only (benches, vehicle tops and the like are left out). */
const CANDIDATES: readonly { x: number; z: number }[] = [...POWERUP_POINTS.filter((p) => p.y <= 0.5), ...RESPAWN_POINTS]
  .map((p) => ({ x: p.x, z: p.z }))
  .filter((p) => walkable(p.x, p.z) && room(p.x, p.z) >= 2);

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

export class SurvivalDirector {
  phase: SurvivalPhase = 'wave';
  wave = 0;
  need = 0;
  got = 0;
  pressure = 0;
  readonly stats: SurvivalStats = { ticks: 0, tickMs: 0, maxTickMs: 0, sent: 0, bytes: 0, waves: 0, pickups: 0 };
  private readonly cells = new Map<number, { x: number; z: number }>();
  private nextCell = 1;
  private n = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private started = false;
  private finished = false;
  private disposed = false;
  private intermissionEnds = 0;
  private lastProgressAt = 0;
  private lastPressureAt = 0;
  private lastSignature = '';
  private lastSentAt = 0;
  private alive = 0;
  private total = 0;
  private readonly rng: () => number;
  private readonly tuning: typeof SURVIVAL;

  private readonly host: SurvivalHost;
  private readonly bots: BotManager;

  constructor(host: SurvivalHost, bots: BotManager, seed: number, tuning: Partial<typeof SURVIVAL> = {}) {
    this.host = host;
    this.bots = bots;
    this.rng = mulberry32(seed ^ 0x5eed);
    this.tuning = { ...SURVIVAL, ...tuning };
  }

  get running(): boolean {
    return this.timer !== undefined;
  }

  /** The match as pages should show it now (world:init, and every change). */
  state(took?: [number, number]): SurvivalState {
    const left = this.phase === 'intermission' ? Math.max(0, this.intermissionEnds - Date.now()) : 0;
    const cells: CellWire[] = [];
    for (const [id, c] of this.cells) cells.push([id, c.x, c.z]);
    const s: SurvivalState = {
      n: this.n, phase: this.phase, wave: this.wave, waves: this.tuning.waves, need: this.need, got: this.got, cells,
      zombies: this.bots.active, alive: this.alive, total: this.total, leftMs: left, pressure: this.pressure,
    };
    if (took) s.took = took;
    return s;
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
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.cells.clear();
  }

  /** The world's players changed (someone left, was eliminated or returned): checked at once. */
  changed(): void {
    if (this.disposed || !this.started || this.finished) return;
    this.count();
    this.checkDefeat();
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
    this.wave = wave;
    this.phase = 'wave';
    this.need = cellsForWave(wave);
    this.got = 0;
    this.pressure = 0;
    this.stats.waves++;
    const now = Date.now();
    this.lastProgressAt = now;
    this.lastPressureAt = now;
    this.placeCells(this.need);
    this.bots.setPopulation(zombiesForWave(wave), this.positions(false), this.tuning.zombieClearOfPlayers);
    this.send();
  }

  /** Cells on reachable ground, spread over the town and away from where the players are. */
  private placeCells(count: number): void {
    this.cells.clear();
    const players = this.positions(false);
    const chosen: { x: number; z: number }[] = [];
    let spacing = this.tuning.cellSpacing;
    let clear = this.tuning.cellClearOfPlayers;
    for (let round = 0; round < 6 && chosen.length < count; round++) {
      const pool = CANDIDATES.filter((c) => !chosen.includes(c));
      // Shuffle (Fisher-Yates on the copy).
      for (let k = pool.length - 1; k > 0; k--) {
        const j = Math.floor(this.rng() * (k + 1));
        [pool[k], pool[j]] = [pool[j], pool[k]];
      }
      for (const c of pool) {
        if (chosen.length >= count) break;
        if (players.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < clear)) continue;
        if (chosen.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < spacing)) continue;
        chosen.push(c);
      }
      spacing *= 0.7; // too few spots far apart: allow closer ones rather than fewer cells
      clear *= 0.7;
    }
    for (const c of chosen) this.cells.set(this.nextCell++, { x: c.x, z: c.z });

    // If the town offered fewer spots than the wave needs, the wave needs only what exists.
    if (this.cells.size < this.need) this.need = this.cells.size;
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
    if (this.phase === 'intermission') {
      if (now >= this.intermissionEnds) this.beginWave(this.wave + 1);
      else this.maybeSend(now);
      return;
    }
    if (this.phase !== 'wave') return;
    if (this.checkDefeat()) return;

    // Cells: any player in play within reach of one takes it (once: it leaves the map in this same step).
    if (this.cells.size > 0) {
      const R = this.tuning.pickupRadius, H = this.tuning.pickupHeight;
      let took: [number, number] | undefined;
      this.host.eachPlayer((p) => {
        if (!p.alive || this.cells.size === 0 || p.y > H) return;
        for (const [id, c] of this.cells) {
          if (Math.hypot(p.x - c.x, p.z - c.z) <= R) {
            this.cells.delete(id);
            this.got++;
            this.stats.pickups++;
            this.lastProgressAt = now;
            this.host.award(p.id);
            took = [id, p.id];
            break; // one cell per player per step
          }
        }
      });
      if (took) {
        if (this.got >= this.need) return this.waveDone(took);
        return this.send(took);
      }
    }

    // Pressure: no progress for a while, and the horde grows (up to the server's limit).
    if (now - this.lastProgressAt > this.tuning.stallMs && now - this.lastPressureAt > this.tuning.pressureEveryMs) {
      const base = zombiesForWave(this.wave);
      if (base + this.pressure < this.tuning.maxActive) {
        this.pressure++;
        this.lastPressureAt = now;
        this.bots.setPopulation(base + this.pressure, this.positions(true), this.tuning.zombieClearOfPlayers);
        this.send();
        return;
      }
    }
    this.maybeSend(now);
  }

  private waveDone(took: [number, number]): void {
    this.cells.clear();
    this.bots.setPopulation(0, [], 0);
    if (this.wave >= this.tuning.waves) {
      this.phase = 'victory';
      this.finished = true;
      this.send(took);
      this.stop();
      this.host.end({ result: 'victory', wave: this.wave, waves: this.tuning.waves, cells: this.stats.pickups });
      return;
    }
    this.phase = 'intermission';
    this.intermissionEnds = Date.now() + this.tuning.intermissionMs;
    this.host.revive(); // the eliminated return now (there is at least one mate alive, or the match would be lost)
    this.count();
    this.send(took);
  }

  /** Every player eliminated: the match is lost. */
  private checkDefeat(): boolean {
    if (this.finished || this.phase !== 'wave' || this.total === 0 || this.alive > 0) return false;
    this.phase = 'defeat';
    this.finished = true;
    this.bots.setPopulation(0, [], 0);
    this.send();
    this.stop();
    this.host.end({ result: 'defeat', wave: this.wave, waves: this.tuning.waves, cells: this.stats.pickups });
    return true;
  }

  // --- Sending ----------------------------------------------------------------------------------------------------

  /** Sends the state if anything a page shows has changed (or every `refreshMs`, for a page that lost the thread). */
  private maybeSend(now: number): void {
    const sig = `${this.phase}|${this.wave}|${this.got}|${this.need}|${this.bots.active}|${this.alive}|${this.total}|${this.pressure}|${this.cells.size}`;
    if (sig !== this.lastSignature || now - this.lastSentAt >= this.tuning.refreshMs) this.send();
  }

  private send(took?: [number, number]): void {
    if (this.disposed) return;
    this.n++;
    this.lastSignature = `${this.phase}|${this.wave}|${this.got}|${this.need}|${this.bots.active}|${this.alive}|${this.total}|${this.pressure}|${this.cells.size}`;
    this.lastSentAt = Date.now();
    const s = this.state(took);
    this.stats.sent++;
    this.stats.bytes += 120 + s.cells.length * 22;
    this.host.send(s);
  }
}
