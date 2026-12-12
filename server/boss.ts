/**
 * Boss waves (Phase 3.19.9): one boss fight inside a Survival wave. The SurvivalDirector (server/survival.ts) creates it when the
 * boss has come into play and drops it when the wave ends; nothing here outlives the wave, owns a timer or touches a socket.
 *
 * The boss is an ordinary bot of the world's BotManager (navigation, chasing, swipes, snapshots, pause: all as for every zombie),
 * with a bigger body and his own numbers (BotSpec). This class adds his three abilities, run once per bot tick on the bots' clock
 * (BotManager.afterTick), so a solo pause freezes every one of them exactly where it was:
 *
 *   Ground Slam   ready and a player near: he stops, a ring is marked round him, and after the wind-up it lands on everyone in it
 *                 who is on the ground (the world decides the damage); he stands a moment more, then hunts again.
 *   Zombie Summon now and then, a few Normal zombies of the wave rise round him (within the limits; the director adds them).
 *   Rage Mode     once, below 30% health: faster, and his abilities come round sooner.
 *
 * Balancing: shared/survival.ts (SURVIVAL.boss).
 */
import { BOSS_WIRE, type BossKind, type BossState, type BossTuning } from '../shared/survival.ts';
import type { BotManager } from './bots.ts';

/** What a boss fight needs from the director. */
export interface BossArena {
  /** The players in play (not eliminated), where they stand. */
  players(): { x: number; z: number }[];
  /** The slam lands: the world hurts the players in the ring; returns how many it hit. */
  slam(x: number, z: number, radius: number, damage: number, bossId: number): number;
  /** Brings up to `n` summoned Normal zombies into play round (x, z); returns their ids (the director counts them in the wave). */
  summon(n: number, x: number, z: number): number[];
  /** Something a page shows changed (the director sends its state). */
  changed(): void;
}

export interface BossStatsOut {
  slams: number;
  slamHits: number;
  summons: number;
  summoned: number;
}

export class BossFight {
  readonly id: number;
  readonly kind: BossKind;
  readonly appearance: number;
  readonly max: number;
  private readonly t: BossTuning;
  private readonly bots: BotManager;
  private readonly arena: BossArena;
  private readonly slamDamage: number;
  /** When he appeared, and (once down) how long he lasted (the bots' clock, ms). */
  private readonly bornAt: number;
  private lastedMs = 0;
  private rage = false;
  private downFlag = false;
  /** A slam on its way: where, and when it lands; then until when he stands after it. */
  private slamAt = 0;
  private slamX = 0;
  private slamZ = 0;
  private nextSlamAt: number;
  private nextSummonAt: number;
  private readonly minions = new Set<number>();
  private summonedTotal = 0;
  readonly stats: BossStatsOut = { slams: 0, slamHits: 0, summons: 0, summoned: 0 };

  constructor(id: number, kind: BossKind, appearance: number, slamDamage: number, t: BossTuning, bots: BotManager, arena: BossArena) {
    this.id = id;
    this.kind = kind;
    this.appearance = appearance;
    this.t = t;
    this.bots = bots;
    this.arena = arena;
    this.slamDamage = slamDamage;
    const now = bots.now();
    this.bornAt = now;
    this.max = bots.info(id)?.maxHp ?? 1;
    this.nextSlamAt = now + Math.max(0, t.slam.firstMs);
    this.nextSummonAt = now + Math.max(0, t.summon.firstMs);
    bots.hold(id, Math.max(0, t.king.introMs)); // he rises where he appeared, then hunts
  }

  get down(): boolean {
    return this.downFlag;
  }

  get enraged(): boolean {
    return this.rage;
  }

  /** How long he lasted (ms, the bots' clock: a pause left out); 0 while he stands. */
  get lasted(): number {
    return this.lastedMs;
  }

  /** A zombie of the wave was defeated (the boss himself, or one he summoned). */
  defeated(id: number): void {
    if (id === this.id && !this.downFlag) {
      this.downFlag = true;
      this.lastedMs = Math.max(0, Math.round(this.bots.now() - this.bornAt));
      this.slamAt = 0; // a slam still winding up never lands
      this.arena.changed();
    } else this.minions.delete(id);
  }

  /** One bot tick (`now`: the bots' clock). */
  update(now: number): void {
    if (this.downFlag) return;
    const me = this.bots.info(this.id);
    if (!me || me.kind < BOSS_WIRE) return; // out of play (the wave ended): the director drops this fight
    // Rage Mode: once, below the threshold.
    if (!this.rage && me.hp > 0 && me.hp < me.maxHp * this.t.rage.threshold) {
      this.rage = true;
      this.bots.boost(this.id, Math.max(1, this.t.rage.speedFactor), Math.min(1, Math.max(0.1, this.t.rage.cooldownFactor)));
      const k = this.cooldownFactor();
      // What is left of the abilities' cooldowns shrinks too.
      if (this.nextSlamAt > now) this.nextSlamAt = now + (this.nextSlamAt - now) * k;
      if (this.nextSummonAt > now) this.nextSummonAt = now + (this.nextSummonAt - now) * k;
      this.arena.changed();
    }
    // A slam on its way lands.
    if (this.slamAt > 0) {
      if (now < this.slamAt) return;
      this.slamAt = 0;
      this.stats.slams++;
      this.stats.slamHits += this.arena.slam(this.slamX, this.slamZ, this.t.slam.radius, this.slamDamage, this.id);
      this.bots.gesture(this.id); // the pages play his swipe as the ground shakes
      this.nextSlamAt = now + Math.max(500, this.t.slam.cooldownMs * this.cooldownFactor());
      this.arena.changed();
      return;
    }
    if (me.held) return; // rising, or standing after a slam
    // A new slam: ready, and someone close enough.
    if (now >= this.nextSlamAt) {
      const range = this.t.slam.triggerRange;
      if (this.arena.players().some((p) => Math.hypot(p.x - me.x, p.z - me.z) <= range)) {
        const wind = Math.max(200, this.t.slam.windupMs);
        this.slamX = me.x;
        this.slamZ = me.z;
        this.slamAt = now + wind;
        this.bots.hold(this.id, wind + Math.max(0, this.t.slam.recoverMs));
        this.arena.changed();
        return;
      }
    }
    // A summon: ready, room for his minions.
    if (now >= this.nextSummonAt) {
      const s = this.t.summon;
      const want = Math.min(Math.max(0, Math.floor(s.count)), Math.max(0, Math.floor(s.maxAlive)) - this.minions.size, Math.max(0, Math.floor(s.maxPerBoss)) - this.summonedTotal);
      this.nextSummonAt = now + Math.max(1000, s.cooldownMs * this.cooldownFactor());
      if (want <= 0) return; // his minions are all up (or his summons are used up): he tries again later
      const ids = this.arena.summon(want, me.x, me.z);
      if (!ids.length) { this.nextSummonAt = now + 1500; return; } // no room just now: soon again
      for (const id of ids) this.minions.add(id);
      this.summonedTotal += ids.length;
      this.stats.summons++;
      this.stats.summoned += ids.length;
      this.bots.gesture(this.id);
      this.arena.changed();
    }
  }

  private cooldownFactor(): number {
    return this.rage ? Math.min(1, Math.max(0.1, this.t.rage.cooldownFactor)) : 1;
  }

  /** What pages are shown (SurvivalState.boss); `now`: the bots' clock. */
  state(now: number): BossState {
    const me = this.bots.info(this.id);
    const hp = this.downFlag ? 0 : me ? me.hp : 0;
    const out: BossState = {
      id: this.id, kind: this.kind, appearance: this.appearance, hp, max: this.max,
      slamIn: Math.max(0, Math.round(this.nextSlamAt - now)), summonIn: Math.max(0, Math.round(this.nextSummonAt - now)),
      minions: this.minions.size, maxMinions: Math.max(0, Math.floor(this.t.summon.maxAlive)),
      slams: this.stats.slams, summons: this.stats.summons,
    };
    if (this.rage) out.rage = 1;
    if (this.slamAt > 0 && !this.downFlag) out.slam = [Math.round(this.slamX * 100) / 100, Math.round(this.slamZ * 100) / 100, this.t.slam.radius, Math.max(0, Math.round(this.slamAt - now))];
    if (this.downFlag) { out.down = 1; out.ms = this.lastedMs; out.slamIn = 0; out.summonIn = 0; }
    return out;
  }

  /** What changes the pages' view (the director's send signature): not his health or the timers, which a page follows itself. */
  signature(): string {
    return `${this.id}|${this.rage ? 1 : 0}|${this.slamAt > 0 ? 1 : 0}|${this.stats.slams}|${this.stats.summons}|${this.minions.size}|${this.downFlag ? 1 : 0}`;
  }
}
