/**
 * Survival (Phase 3.19.1; zombie combat since Phase 3.19.3): the director of one round's cooperative match. It belongs to one
 * GameWorld and dies with it: one timer (started when play starts, stopped when it stops and in dispose()), no sockets, nothing
 * shared with other rooms except the read-only town data. The server decides everything here; pages only show the state it sends.
 *
 *   wave N: zombiesForWave(N, players) zombies to defeat, of the kinds waveKinds() gives (Normal, Runner, Tank; Phase 3.19.7) in a
 *           shuffled order; at most `maxActive` in play at once, a replacement appears as one falls
 *   every zombie of the wave defeated: the intermission (survivors recover, the eliminated return), then wave N+1, endlessly
 *           (Phase 3.19.8: after wave 5 every wave is bigger and its zombies stronger, within the bounds of SURVIVAL.endless)
 *   every player eliminated: the match is over (`defeat`).   the host ends the match: `ended` (by the room, not here)
 *   every 10th wave (Phase 3.19.9): the Zombie King first, then fewer ordinary zombies (bossEscorts); his fight (server/boss.ts)
 *           runs his abilities, and the zombies he summons join the wave (its goal grows), so it ends when he and all of them are down
 *
 *   from wave 3 (Phase 3.21.10): a wave between the bosses may have a random event (shared/events.ts), picked here when it begins and
 *           over when it is cleared or lost; the world carries out what concerns the players (faster weapons, extra pickups, the reward)
 *
 * Balancing numbers: shared/survival.ts. Zombie movement and swipes: server/bots.ts. The world (server/world.ts) decides hits
 * and health, tells the director who stands where and who is in play, and reports every zombie it defeats (zombieDefeated).
 */
import {
  BOSS_KINDS, BOSS_WIRE, bossAppearance, bossEscorts, bossStats, isBossWave, kindIndex, NO_POWER, waveKinds, wavePower, withTuning,
  zombieHealthFor, zombiesForWave, zombieTypeAt, ZOMBIE_KINDS,
  type BossKind, type BossRecord, type SurvivalOverrides, type SurvivalPhase, type SurvivalResult, type SurvivalState, type SurvivalTuning,
  type WavePower, type ZombieKind,
} from '../shared/survival.ts';
import { eventMix, rollWaveEvent, type PastEvent, type WaveEventId } from '../shared/events.ts';
import { BossFight } from './boss.ts';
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
  /** A wave event begins with its wave, and ends with it (Phase 3.21.10): cleared, lost or stopped; exactly one end for every start. */
  eventStart?(id: WaveEventId): void;
  eventEnd?(id: WaveEventId): void;
  /** Mystery crates (Phase 3.21.11): the fight of a wave begins, and is over (cleared, lost or stopped; may be told more than once). */
  waveStart?(wave: number): void;
  waveEnd?(): void;
  /** The match is over (every player down); the room ends the round. */
  end(result: SurvivalResult): void;
  /**
   * A boss's Ground Slam lands (Phase 3.19.9): every player in play within `radius` m of (x, z), on the ground and not shielded,
   * takes `damage` (less Resistance). Returns how many were hit. Without it, a slam hurts no one.
   */
  slam?(x: number, z: number, radius: number, damage: number, bossId: number): number;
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

/** mulberry32: a small seeded random number generator. */
function dice(seed: number): () => number {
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
  /**
   * This wave's kinds (Phase 3.19.7): how many of each, and the order they come into play (the first `queued` have come). A boss
   * wave's boss is first (Phase 3.19.9); zombies he summons come outside the queue.
   */
  private mix: number[] = [0, 0, 0];
  private queue: (ZombieKind | BossKind)[] = [];
  private queued = 0;
  /** The boss fight of this wave (Phase 3.19.9): null outside a boss wave and until he is in play. */
  private fight: BossFight | null = null;
  /** Bosses over the match: met, defeated, the quickest defeat (ms). */
  private readonly bossRecord: BossRecord = { met: 0, defeated: 0, fastestMs: 0 };
  /** Players the current wave was sized for (its zombies' health scaling). */
  private players = 1;
  /** Endless waves (Phase 3.19.8): the current wave's zombie strength (all 1 up to `endless.after`). */
  private power: WavePower = { ...NO_POWER };
  /** Waves completed this match. */
  private clearedWaves = 0;
  /** Time in play (ms): what is banked, and since when it has been running (0: not running; a pause banks it). */
  private activeBank = 0;
  private activeSince = 0;
  private readonly rng: () => number;
  /** Wave events (Phase 3.21.10): this wave's, the match's last one, and their own dice (so the waves' shuffles are what they always were). */
  private current: WaveEventId | null = null;
  private lastEvent: PastEvent | null = null;
  private readonly eventRng: () => number;
  /** Golden Zombie: its place in the queue (-1: none to come) and its bot id while it is in play (0: not). */
  private goldenAt = -1;
  private golden = 0;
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
    this.rng = dice(seed ^ 0x5bd1e995); // the waves' shuffles, reproducible per room and round
    this.eventRng = dice(seed ^ 0x2c1b3c6d);
  }

  /** What a zombie of `kind` is like in this match, for the current wave's players (Phase 3.19.7; a boss: Phase 3.19.9). */
  spec(kind: ZombieKind | BossKind): BotSpec {
    if (kind === 'king') {
      const k = this.tuning.boss.king;
      const b = bossStats(bossAppearance(this.wave, this.tuning) || 1, this.players, this.tuning);
      return { kind: BOSS_WIRE + BOSS_KINDS.indexOf(kind), health: b.health, speed: b.speed, damage: b.damage, cooldownMs: k.attackCooldownMs, scale: k.scale, reach: k.reach };
    }
    const t = zombieTypeAt(kind, this.wave, this.tuning); // a later endless wave's damage and speed (Phase 3.19.8)
    return {
      kind: kindIndex(kind), health: zombieHealthFor(this.players, this.tuning, kind, this.power.health), speed: t.speed, damage: t.damage,
      cooldownMs: t.attackCooldownMs, scale: t.scale,
    };
  }

  /** Waves completed this match (Phase 3.19.8). */
  get cleared(): number {
    return this.clearedWaves;
  }

  /** Time the match has been in play (ms), a solo pause left out (Phase 3.19.8). */
  get activeMs(): number {
    return this.activeBank + (this.activeSince > 0 ? Math.max(0, Date.now() - this.activeSince) : 0);
  }

  /** The match's result as it stands (`ended`: the host stopped it; the room asks for this one). */
  result(kind: SurvivalResult['result']): SurvivalResult {
    const out: SurvivalResult = { result: kind, wave: this.wave, cleared: this.clearedWaves, defeated: this.stats.defeated, activeMs: Math.round(this.activeMs) };
    if (this.bossRecord.met > 0) out.bosses = { ...this.bossRecord };
    return out;
  }

  /** The boss fight in progress (Phase 3.19.9; tests), or null. */
  get boss(): BossFight | null {
    return this.fight;
  }

  /** Bosses met and defeated so far (Phase 3.19.9). */
  get bosses(): Readonly<BossRecord> {
    return this.bossRecord;
  }

  /** The running wave's event (Phase 3.21.10), or null: an ordinary wave, or none is running. */
  get event(): WaveEventId | null {
    return this.current;
  }

  /** Zombie `id` was defeated: was it the golden one? True once only, so its reward can never be given twice. */
  takeGolden(id: number): boolean {
    if (this.golden === 0 || id !== this.golden) return false;
    this.golden = 0;
    return true;
  }

  /** The clock of time in play: runs while the director runs. */
  private clockOn(): void {
    if (this.activeSince === 0) this.activeSince = Date.now();
  }

  private clockOff(): void {
    if (this.activeSince > 0) this.activeBank += Math.max(0, Date.now() - this.activeSince);
    this.activeSince = 0;
  }

  /** The current wave's zombies in the order they come into play (tests; a boss wave's boss first). */
  get order(): readonly (ZombieKind | BossKind)[] {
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
    const p = this.power;
    return {
      n: this.n, phase: this.phase, wave: this.wave, goal: this.goal, defeated: this.defeated,
      zombies: this.bots.active, mix: this.mix.slice(), alive: this.alive, total: this.total, leftMs: left,
      ...(p.health !== 1 || p.damage !== 1 || p.speed !== 1 ? { power: [p.health, p.damage, p.speed] } : {}),
      ...(this.paused ? { paused: true } : {}),
      ...(this.fight && this.phase === 'wave' ? { boss: this.fight.state(this.bots.now()) } : {}),
      ...(this.current ? { event: { id: this.current, ...(this.golden ? { golden: this.golden } : {}) } } : {}),
    };
  }

  /** Play began: wave 1, and the director's clock. Once only. */
  start(): void {
    if (this.disposed || this.started) return;
    this.started = true;
    this.clockOn();
    this.count();
    this.beginWave(1);
    this.timer = setInterval(() => this.step(), this.tuning.tickMs);
  }

  /** Play stopped (the round ended): nothing more happens. */
  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.paused = false;
    this.clockOff();
    this.endEvent();
    this.host.waveEnd?.();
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
    this.clockOff(); // a solo pause is not time in play (Phase 3.19.8)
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
    this.clockOn();
    this.timer = setInterval(() => this.step(), this.tuning.tickMs);
    this.count();
    this.send();
  }

  dispose(): void {
    this.disposed = true;
    this.endFight();
    this.stop();
  }

  /** The world's players changed (someone left, was eliminated or returned): checked at once. */
  changed(): void {
    if (this.disposed || !this.started || this.finished) return;
    this.count();
    this.checkDefeat();
    this.send();
  }

  /** The world defeated one of this wave's zombies, `id` (once per zombie: the world takes it out of play first). */
  zombieDefeated(id = 0): void {
    if (this.disposed || this.finished || this.phase !== 'wave') return;
    this.takeGolden(id); // its id may come back as an ordinary zombie at once
    this.defeated++;
    this.stats.defeated++;
    const f = this.fight;
    if (f) {
      const wasDown = f.down;
      f.defeated(id);
      if (f.down && !wasDown) { // the boss fell (Phase 3.19.9)
        this.bossRecord.defeated++;
        if (this.bossRecord.fastestMs === 0 || f.lasted < this.bossRecord.fastestMs) this.bossRecord.fastestMs = f.lasted;
      }
    }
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
    const boss = isBossWave(wave, this.tuning); // Phase 3.19.9: the King and a smaller horde
    this.endFight();
    this.endEvent();
    this.host.waveEnd?.();
    this.wave = wave;
    this.phase = 'wave';
    this.goal = boss ? bossEscorts(wave, players, this.tuning) + 1 : zombiesForWave(wave, players, this.tuning);
    this.defeated = 0;
    this.spawned = 0;
    this.queued = 0;
    this.stats.waves++;
    this.players = players;
    this.power = wavePower(wave, this.tuning);
    this.bots.health = zombieHealthFor(players, this.tuning, 'normal', this.power.health);
    // The wave's kinds, shuffled (Fisher–Yates), so Runners and Tanks turn up throughout the wave rather than in a block.
    // An event (Phase 3.21.10) may bring its own proportions; the number of zombies and their strength stay the wave's.
    const event = rollWaveEvent(wave, boss, this.lastEvent, this.eventRng, this.tuning.events);
    const mix = eventMix(event, this.eventRng);
    this.mix = waveKinds(wave, boss ? this.goal - 1 : this.goal, mix ? { waveMix: [mix] } : this.tuning);
    const queue: (ZombieKind | BossKind)[] = [];
    ZOMBIE_KINDS.forEach((k, i) => { for (let n = 0; n < this.mix[i]; n++) queue.push(k); });
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    if (boss) queue.unshift('king'); // he comes first, while every slot is free
    this.queue = queue;
    if (event) this.startEvent(event);
    this.bots.setPopulation(0, [], 0);
    this.topUp();
    this.send();
    this.host.waveStart?.(wave);
  }

  // --- Wave events (Phase 3.21.10) --------------------------------------------------------------------------------

  private startEvent(id: WaveEventId): void {
    this.current = id;
    this.lastEvent = { wave: this.wave, id };
    if (id === 'golden-zombie') {
      // One of the wave's first zombies: a Normal one, or (a wave without any) another in whose place a Normal one comes.
      const first = this.queue.slice(0, Math.max(1, this.tuning.maxActive));
      const normal = first.flatMap((k, i) => (k === 'normal' ? [i] : []));
      const from = normal.length ? normal : first.map((_, i) => i);
      this.goldenAt = from[Math.min(from.length - 1, Math.floor(this.eventRng() * from.length))];
      if (!normal.length) {
        this.mix[kindIndex(this.queue[this.goldenAt] as ZombieKind)]--;
        this.mix[0]++;
        this.queue[this.goldenAt] = 'normal';
      }
    }
    this.host.eventStart?.(id);
  }

  /** The wave is over, however it ended: so is its event. */
  private endEvent(): void {
    const id = this.current;
    this.current = null;
    this.goldenAt = -1;
    this.golden = 0;
    if (id) this.host.eventEnd?.(id);
  }

  /** Brings zombies into play until the wave's are all out or `maxActive` are in play (replacements appear away from the players). */
  private topUp(): void {
    const room = Math.min(this.queue.length - this.queued, this.tuning.maxActive - this.bots.active);
    if (room <= 0) return;
    const kinds = this.queue.slice(this.queued, this.queued + room);
    const ids: number[] = [];
    const added = this.bots.activate(room, this.positions(false), this.tuning.zombieClearOfPlayers, kinds.map((k) => this.spec(k)), ids);
    const g = this.goldenAt - this.queued;
    if (this.goldenAt >= 0 && g >= 0 && g < added) this.golden = ids[g];
    this.queued += added;
    this.spawned += added;
    this.stats.spawned += added;
    // The boss came into play (Phase 3.19.9): his fight begins.
    const at = kinds.indexOf('king');
    if (at >= 0 && at < added && !this.fight) this.startFight(ids[at], 'king');
  }

  // --- Boss waves (Phase 3.19.9) ----------------------------------------------------------------------------------

  private startFight(id: number, kind: BossKind): void {
    const appearance = bossAppearance(this.wave, this.tuning) || 1;
    const b = bossStats(appearance, this.players, this.tuning);
    this.bossRecord.met++;
    this.fight = new BossFight(id, kind, appearance, b.slamDamage, this.tuning.boss, this.bots, {
      players: () => this.positions(true),
      slam: (x, z, r, damage, bossId) => this.host.slam?.(x, z, r, damage, bossId) ?? 0,
      summon: (n, x, z) => this.summon(n, x, z),
      changed: () => { if (!this.disposed && !this.finished) { this.count(); this.send(); } },
    });
    this.bots.afterTick = (now) => {
      if (this.disposed || this.finished || this.phase !== 'wave') return;
      this.fight?.update(now);
    };
  }

  private endFight(): void {
    this.fight = null;
    this.bots.afterTick = null;
  }

  /**
   * The boss summons up to `n` Normal zombies of this wave round (x, z) (within `maxActive` in play). They join the wave: its goal
   * grows by as many, so it is cleared only when they are down too. Returns their ids.
   */
  private summon(n: number, x: number, z: number): number[] {
    const s = this.tuning.boss.summon;
    const room = Math.min(Math.max(0, Math.floor(n)), this.tuning.maxActive - this.bots.active);
    if (room <= 0 || this.phase !== 'wave') return [];
    const spec = this.spec('normal');
    const ids: number[] = [];
    const added = this.bots.activateNear(room, x, z, s.minDistance, s.maxDistance, this.positions(true), s.clearOfPlayers, [spec], ids);
    this.goal += added;
    this.spawned += added;
    this.stats.spawned += added;
    if (added) this.mix[0] += added;
    return ids;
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

  /** Every zombie of the wave defeated: an intermission, then the next wave (Survival is endless: Phase 3.19.8). */
  private waveDone(): void {
    this.endFight();
    this.endEvent();
    this.host.waveEnd?.();
    this.bots.setPopulation(0, [], 0);
    this.clearedWaves++;
    this.phase = 'intermission';
    this.intermissionEnds = Date.now() + this.tuning.intermissionMs;
    this.host.intermission(); // survivors recover; the eliminated return (there is a mate alive, or the match would be lost)
    this.count();
    this.send();
  }

  /** Every player eliminated: the match is over. */
  private checkDefeat(): boolean {
    if (this.finished || this.phase !== 'wave' || this.total === 0 || this.alive > 0) return false;
    this.phase = 'defeat';
    this.finished = true;
    this.endFight();
    this.endEvent();
    this.bots.setPopulation(0, [], 0);
    this.send();
    this.stop();
    this.host.end(this.result('defeat'));
    return true;
  }

  // --- Sending ----------------------------------------------------------------------------------------------------

  private signature(): string {
    return `${this.paused ? 'paused:' : ''}${this.phase}|${this.wave}|${this.goal}|${this.defeated}|${this.bots.active}|${this.alive}|${this.total}|${this.fight?.signature() ?? ''}|${this.current ?? ''}|${this.golden}`;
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
