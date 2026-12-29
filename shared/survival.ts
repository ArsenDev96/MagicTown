/**
 * Survival (Phase 3.19.1, reworked in Phase 3.19.3): cooperative zombie combat. Every human is an alien; every zombie is a
 * server-controlled bot (server/bots.ts). The players defeat each wave's zombies with their attacks while the zombies wear
 * their health down. Shared by the server (which decides everything: server/survival.ts, server/world.ts) and the browser
 * (HUD, effects). Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 *   countdown → wave 1 → (every zombie of the wave defeated) → intermission → wave 2 → … endless (Phase 3.19.8)
 *   every player eliminated (health 0) → the match is over.  An eliminated player is out until the next intermission, if a
 *   mate survives. Waves 1–5 are scripted (`waveMix`); every later wave is bigger and its zombies stronger (`endless`).
 *   Every 10th wave (Phase 3.19.9) is a boss wave: the Zombie King and a smaller horde (`boss`); it is cleared when the King and
 *   every other zombie of the wave (those he summoned included) are defeated.
 *   From wave 3 a wave between the bosses may have a random event (Phase 3.21.10: shared/events.ts).
 */

import { COMBAT } from './combat.ts';
import { WAVE_EVENTS, type WaveEventState, type WaveEventTuning } from './events.ts';
import { CRATES, CRATE_TUNING_FIELDS, type BoostTimes, type CrateTuning } from './crates.ts';

/**
 * Zombie types (Phase 3.19.7): Survival's computer-controlled zombies come in three kinds. Player-controlled zombies and the
 * other modes never use them. A kind's index here is its number on the wire (BotWire's 8th entry) and its column in `waveMix`.
 */
export type ZombieKind = 'normal' | 'runner' | 'tank';
export const ZOMBIE_KINDS: readonly ZombieKind[] = ['normal', 'runner', 'tank'];

/**
 * One zombie type. `speed` is its final chase speed (m/s): the zombies' species strength (Phase 3.20, +15%) is already in it and
 * is never applied again (Normal: 3.2 × 1.15 = 3.68); it wanders at the same share of BOT_TUNING's wander speed. `health` is
 * before the multiplayer scaling (`healthPerExtraPlayer`). `scale` sizes the body, and with it the hit area and spacing.
 */
export interface ZombieType {
  health: number;
  speed: number;
  damage: number;
  attackCooldownMs: number;
  scale: number;
}

/** The initial solo wave composition: [normal, runner, tank] for each wave (wave 1 first). Its totals are `soloZombies`. */
const WAVE_MIX: readonly (readonly number[])[] = [
  [6, 0, 0],
  [6, 3, 0],
  [7, 3, 2],
  [7, 5, 3],
  [8, 6, 4],
];

/** Balancing: every number a playtest might want to change is here (health in points, distances in metres, times in ms). */
export const SURVIVAL = {
  /**
   * What each wave is made of when playing alone: [normal, runner, tank] (Phase 3.19.7). A wave's size is `soloZombies` scaled for
   * the players; its kinds keep these proportions (largest remainders) and come into play in a shuffled order.
   */
  waveMix: WAVE_MIX,
  /** Zombies to defeat in each wave when playing alone (wave 1 first): the totals of `waveMix` (6, 9, 12, 15, 18). A later wave: `endless`. */
  soloZombies: WAVE_MIX.map((m) => m.reduce((a, b) => a + b, 0)) as readonly number[],
  /** Each player beyond the first adds this share of the solo count (0.5: two players face 1.5×, four players 2.5×)... */
  zombiesPerExtraPlayer: 0.5,
  /** ...and this share of a zombie's health (0.1: four players' zombies have 1.3× the health). */
  healthPerExtraPlayer: 0.1,
  /** A wave never asks for more zombies than this, however many players there are (or however late the wave). */
  maxWaveZombies: 80,
  /**
   * Endless Survival (Phase 3.19.8): the waves after `after` grow, each one more than the last (k = wave - after):
   * zombies to defeat (alone) = the last scripted wave's + `zombiesPerWave` × k (then the multiplayer scaling and `maxWaveZombies`);
   * every zombie's health, swipe damage and speed × (1 + perWave × k), never above the `max…Factor`. The kinds keep the last
   * scripted wave's proportions, so a Runner stays the fast one and a Tank the tough one. Waves up to `after` are untouched.
   */
  endless: {
    after: 5,
    zombiesPerWave: 3,
    healthPerWave: 0.05,
    damagePerWave: 0.03,
    speedPerWave: 0.01,
    /** ×3 health (wave 45), ×2 damage (wave 39), ×1.2 speed (+20%, wave 25). */
    maxHealthFactor: 3,
    maxDamageFactor: 2,
    maxSpeedFactor: 1.2,
  },
  /** A milestone banner after every this many waves cleared (5, 10, 15, …). */
  milestoneEvery: 5,
  /**
   * Boss waves (Phase 3.19.9): every `every`th wave (5, 10, 15, …) brings the Zombie King, with `escortShare` of the zombies the
   * wave would otherwise have (at least `minEscorts`; their kinds and endless strength as usual). Waves 1–4 are untouched.
   */
  boss: {
    every: 5,
    escortShare: 0.4,
    minEscorts: 4,
    /**
     * The Zombie King. `health` before any scaling; `speed` his chase speed (m/s, final: no species strength or endless factor on
     * top); `damage` one landed swipe; `reach` his swipe's reach (centre to centre, m; a zombie's is 1.35); `hitRadius` how much
     * farther the players' attacks reach him (his big body, m); `introMs` he rises and stands still this long after appearing.
     */
    king: { health: 600, speed: 3.0, damage: 25, attackCooldownMs: 2200, scale: 2, reach: 2.3, hitRadius: 0.75, introMs: 1800 },
    /**
     * Each later King (the nth: n - 1 steps) is stronger: health, damage (swipe and slam) and speed × (1 + perAppearance × steps),
     * never above the max…Factor. Each player beyond the first adds `healthPerExtraPlayer` of his health, at most ×`maxPlayerFactor`.
     */
    scaling: {
      healthPerAppearance: 0.25,
      maxHealthFactor: 3,
      damagePerAppearance: 0.1,
      maxDamageFactor: 2,
      speedPerAppearance: 0.03,
      maxSpeedFactor: 1.15,
      healthPerExtraPlayer: 0.35,
      maxPlayerFactor: 2,
    },
    /**
     * Ground Slam: when a player in play is within `triggerRange` (m) and the slam is ready, he stops and a ring of `radius` m round
     * him is marked on the ground; `windupMs` later it lands: every player in play inside it, on the ground (feet at most `jumpClear`
     * m up: a jump clears it) and not shielded takes `damage` (less Resistance). He stands for `recoverMs` more, then hunts again.
     * The first slam is ready `firstMs` after he appears, the next `cooldownMs` after the last one landed.
     */
    slam: { firstMs: 6000, cooldownMs: 9000, windupMs: 1800, recoverMs: 700, radius: 6, damage: 25, triggerRange: 7, jumpClear: 0.6 },
    /**
     * Zombie Summon: every `cooldownMs` (the first `firstMs` after he appears) up to `count` Normal zombies of the wave rise
     * `minDistance`–`maxDistance` m from him and at least `clearOfPlayers` m from every player; never more than `maxAlive` of his
     * at once, `maxPerBoss` in all, or more zombies in play than `maxActive`. They belong to the wave: it waits for them too.
     */
    summon: { firstMs: 9000, cooldownMs: 15_000, count: 3, maxAlive: 6, maxPerBoss: 24, minDistance: 2.5, maxDistance: 5.5, clearOfPlayers: 4 },
    /** Rage Mode, once, when his health falls below `threshold` of its maximum: speed × `speedFactor`, ability cooldowns × `cooldownFactor`. */
    rage: { threshold: 0.3, speedFactor: 1.3, cooldownFactor: 0.7 },
    /** Frost Touch on the King: this share of the slow is shrugged off (0.5: half as strong, half as long). */
    frostResist: 0.5,
  },
  /** Random wave events (Phase 3.21.10): when they come. What each one does: shared/events.ts. */
  events: { firstWave: WAVE_EVENTS.firstWave, chance: WAVE_EVENTS.chance } as WaveEventTuning,
  /** Mystery crates (Phase 3.21.11): when they come and how many; everything about them is in shared/crates.ts. */
  crates: Object.fromEntries(CRATE_TUNING_FIELDS.map((f) => [f, CRATES[f]])) as unknown as CrateTuning,
  /** The most zombies in play at once (a bigger wave sends replacements as zombies fall), and how many a page draws at once. */
  maxActive: 24,
  targetVisible: 16,
  /** Pause between waves (survivors recover some health, the eliminated return at its start). */
  intermissionMs: 10_000,
  /** Zombies appear at least this far from every player in play. */
  zombieClearOfPlayers: 24,

  /** Players' health (the alien's, shared/combat.ts: Survival's players are aliens). */
  playerHealth: COMBAT.species.alien.maxHealth,
  /**
   * The zombie types (Phase 3.19.7): health (before the multiplayer scaling), chase speed (m/s, final), what one landed swipe
   * takes, the time between one zombie's landed swipes (ms), and body size. Normal is the zombie of Phases 3.19.3–3.20.
   */
  zombieTypes: {
    normal: { health: 60, speed: 3.68, damage: 15, attackCooldownMs: 1500, scale: 1 },
    runner: { health: 40, speed: 5.5, damage: 10, attackCooldownMs: 1200, scale: 0.9 },
    tank: { health: 160, speed: 2.5, damage: 30, attackCooldownMs: 2500, scale: 1.35 },
  } as Record<ZombieKind, ZombieType>,
  /** After a hit, a player takes no damage for this long. */
  hurtImmunityMs: 800,
  /** What a player's primary attack takes from a zombie (there are no snowballs in Survival, Phase 3.21). */
  primaryDamage: COMBAT.species.alien.primaryDamage,
  /** At each intermission: survivors recover this much (never above the maximum); the eliminated return with `reviveHealth`. */
  intermissionHeal: 30,
  reviveHealth: 50,

  /** Full Health pickups (Survival only): at most this many lie in the town, and a collected one returns after 25–40 s. */
  healthPickups: 2,
  healthRespawnMinMs: 25_000,
  healthRespawnMaxMs: 40_000,

  /** The director's step (replacements, deaths are checked this often). */
  tickMs: 250,
  /** A page that lost the thread (reconnect) is sent the full state at least this often. */
  refreshMs: 5000,
  /** An eliminated player's own respawn timer is parked this long (the director brings them back at the intermission). */
  eliminatedHoldMs: 6 * 3600_000,
};

export type SurvivalTuning = typeof SURVIVAL;
export type EndlessTuning = SurvivalTuning['endless'];
export type BossTuning = SurvivalTuning['boss'];
/** The groups of the boss tuning (each overridden per field). */
export const BOSS_GROUPS = ['king', 'scaling', 'slam', 'summon', 'rage'] as const;
export type BossGroup = (typeof BOSS_GROUPS)[number];
/** Boss overrides: the plain numbers, and each group per field. */
export type BossOverrides = Partial<Omit<BossTuning, BossGroup>> & { [G in BossGroup]?: Partial<BossTuning[G]> };
/** Overrides of the tuning (development and tests): any key; zombie types per kind and field; `endless` per field; `boss` per group and field; `events` per field. */
export type SurvivalOverrides = Partial<Omit<SurvivalTuning, 'zombieTypes' | 'endless' | 'boss' | 'events' | 'crates'>> & {
  zombieTypes?: Partial<Record<ZombieKind, Partial<ZombieType>>>;
  endless?: Partial<EndlessTuning>;
  boss?: BossOverrides;
  events?: Partial<WaveEventTuning>;
  crates?: Partial<CrateTuning>;
};

/**
 * The bosses (Phase 3.19.9). The Zombie King is the first. On the wire a boss is a zombie bot whose kind (BotWire's 8th entry) is
 * BOSS_WIRE + its index here (3: the King), above the ordinary kinds.
 */
export type BossKind = 'king';
export const BOSS_KINDS: readonly BossKind[] = ['king'];
export const BOSS_WIRE = 3;
export const BOSS_NAMES: Record<BossKind, string> = { king: 'Zombie King' };
/** A bot kind number that is a boss's, and which. */
export const bossAt = (n: unknown): BossKind | null => (typeof n === 'number' && n >= BOSS_WIRE ? BOSS_KINDS[n - BOSS_WIRE] ?? null : null);

/**
 * A boss in the match (SurvivalState.boss). Times are what was left when the state was sent (a page counts down from its arrival;
 * frozen while the match is paused). His health also arrives with every hit (zombie:hit, his id).
 */
export interface BossState {
  /** His bot id, which boss, and which appearance this is (1: the first King, at wave 10). */
  id: number;
  kind: BossKind;
  appearance: number;
  hp: number;
  max: number;
  /** Rage Mode is on (from below 30% health to the end). */
  rage?: 1;
  /** A Ground Slam on its way: where it lands, its radius (m), and ms until it lands (the marked ring fills up meanwhile). */
  slam?: [x: number, z: number, radius: number, leftMs: number];
  /** ms until his next Ground Slam / Zombie Summon may come (0: ready, waiting for a moment). */
  slamIn: number;
  summonIn: number;
  /** His summoned zombies in play now, and the most at once. */
  minions: number;
  maxMinions: number;
  /** Ground Slams landed and summons made so far (a page plays an effect when one goes up). */
  slams: number;
  summons: number;
  /** He is down (the wave goes on until the rest of it is defeated); `ms`: how long he lasted, from appearing to falling. */
  down?: 1;
  ms?: number;
}

/** Survival is endless (Phase 3.19.8): there is no victory; the match ends in `defeat` when every player is down. */
export type SurvivalPhase = 'wave' | 'intermission' | 'defeat';

/**
 * The whole authoritative state of the match, sent when it changes (a wave begins, a zombie is defeated, a player is eliminated
 * or returns) and in world:init. `n` counts up; pages ignore an older one. `leftMs` is the intermission's remaining time when the
 * message was sent (a page counts down from its arrival, so clocks never need to agree).
 */
export interface SurvivalState {
  n: number;
  phase: SurvivalPhase;
  wave: number;
  /** Zombies to defeat in this wave, and how many are defeated so far (remaining = goal - defeated, those still to come included). */
  goal: number;
  defeated: number;
  /** Zombies in play now. */
  zombies: number;
  /** This wave's zombies by kind, [normal, runner, tank] (Phase 3.19.7; they add up to `goal`). */
  mix?: number[];
  /** Endless waves (Phase 3.19.8): this wave's zombies' [health, damage, speed] factors; missing while they are all 1. */
  power?: number[];
  /** Players in play / players in the match. */
  alive: number;
  total: number;
  leftMs: number;
  /** Solo pause (Phase 3.20.1): the match is paused; `leftMs` is frozen (a page shows it without counting down). */
  paused?: boolean;
  /** A boss wave's boss (Phase 3.19.9), from his appearance to the end of the wave. */
  boss?: BossState;
  /** The running wave's random event (Phase 3.21.10); missing: none, and always between waves. */
  event?: WaveEventState;
}

/**
 * Solo pause (Phase 3.20.1). A lone Survival player's pause menu pauses the whole match on the server: zombies, their attacks,
 * the wave and intermission timers, pickup respawns and ability timers all stop, and continue from the same state on resume.
 * In every other case (more than one member in the room, another mode, outside active play, the match over) the request is
 * refused and nothing changes: Escape only opens the local menu.
 *
 * `game:pause` (page → server): true to pause, false to resume; answered with a PauseReply. Repeats are harmless.
 */
export type PauseReply = { ok: true; paused: boolean } | { ok: false; code: PauseRefusal };
export type PauseRefusal = 'not-in-game' | 'not-survival' | 'not-solo' | 'not-playing' | 'over' | 'bad-request';

/**
 * `world:paused` (server → the paused player's page): [1 paused / 0 resumed, our power-ups' ms left (speed, jump, shield,
 * flame), our special's cooldown ms left, our spawn protection ms left, the crates' boosts' ms left (Phase 3.21.11: damage, speed,
 * rapid fire)]: the page sets its own timers from these.
 */
export type PausedMessage = [paused: 0 | 1, abilities: number[], special: number, protect: number, boosts?: BoostTimes];

/** How a Survival match ended (`defeat`: every player down; `ended`: the host stopped it). Part of the round's results. */
export interface SurvivalResult {
  result: 'defeat' | 'ended';
  /** The highest wave reached (the one being played, or the last cleared if it ended in an intermission). */
  wave: number;
  /** Waves completed (every zombie of the wave defeated). */
  cleared: number;
  /** Zombies defeated over the whole match. */
  defeated: number;
  /** Time the match was in play (ms): from wave 1 to the end, a solo pause left out. */
  activeMs: number;
  /** Bosses (Phase 3.19.9): how many appeared and were defeated, and the quickest defeat (ms from appearing; 0: none yet). */
  bosses?: BossRecord;
}

export interface BossRecord {
  met: number;
  defeated: number;
  fastestMs: number;
}

/**
 * Why a player's health changed: a hit (a zombie's, or in the player-versus-player modes another player's), the intermission's recovery, a Full Health pickup, returning to play, or (Phase
 * 3.19.6 upgrades) a quiet top-up from Regeneration or Recovery (`regen`) or a Vitality pick raising the maximum (`upgrade`).
 */
export type HealthCause = 'hit' | 'heal' | 'pickup' | 'revive' | 'regen' | 'upgrade';

/**
 * `player:health` (every mode since Phase 3.21.7): [player id, health, maximum, cause, by (for a hit: the attacker's id, a player's or a
 * zombie's; else 0)]. A hit that leaves health above zero is the only message about it; at zero `player:ko` follows.
 */
export type HealthMessage = [id: number, hp: number, max: number, cause: HealthCause, by: number];

/**
 * `zombie:hit` (Survival): [zombie id, its health left, its maximum, the player who hit it, their defeats so far, 1 if defeated,
 * what else the hit did (the HIT_ flags below; missing: nothing), how far the Energy Pulse pushed it back in metres
 * (Phase 3.21.7; 0 or missing: not at all; the zombie's own position travels with the bots' snapshots, this is only for the effect)].
 */
export type ZombieHitMessage = [id: number, hp: number, max: number, by: number, byDefeats: number, defeated: 0 | 1, effects?: number, knock?: number];

/** Frost Touch slowed it (Phase 3.19.6); Paralysis slowed it, a critical hit (Phase 3.21.9). */
export const HIT_FROST = 1;
export const HIT_SHOCK = 2;
export const HIT_CRIT = 4;
/** It was the Golden Zombie, defeated (Phase 3.21.10): the player who hit it is back at full health. */
export const HIT_GOLD = 8;

/**
 * The tuning with overrides (SURVIVAL_TUNING, tests): zombie types merge per kind and per field; a `waveMix` given without
 * `soloZombies` sets the wave sizes too.
 */
export function withTuning(over: SurvivalOverrides = {}): SurvivalTuning {
  const types = {} as Record<ZombieKind, ZombieType>;
  for (const k of ZOMBIE_KINDS) types[k] = { ...SURVIVAL.zombieTypes[k], ...(over.zombieTypes?.[k] ?? {}) };
  const ob = over.boss ?? {};
  const boss = { ...SURVIVAL.boss, ...ob } as BossTuning;
  for (const g of BOSS_GROUPS) (boss as Record<BossGroup, unknown>)[g] = { ...SURVIVAL.boss[g], ...(ob[g] ?? {}) };
  const out: SurvivalTuning = { ...SURVIVAL, ...over, zombieTypes: types, endless: { ...SURVIVAL.endless, ...(over.endless ?? {}) }, boss, events: { ...SURVIVAL.events, ...(over.events ?? {}) }, crates: { ...SURVIVAL.crates, ...(over.crates ?? {}) } };
  if (over.waveMix && !over.soloZombies) out.soloZombies = over.waveMix.map((m) => m.reduce((a, b) => a + b, 0));
  return out;
}

/** A kind's number on the wire (0 normal, 1 runner, 2 tank) and back (anything unknown is Normal). */
export const kindIndex = (k: ZombieKind): number => ZOMBIE_KINDS.indexOf(k);
export const kindAt = (n: unknown): ZombieKind => (typeof n === 'number' && ZOMBIE_KINDS[n]) || 'normal';

/**
 * Splits a wave of `total` zombies into kinds in the proportions of the wave's `waveMix` entry (the last entry serves any later
 * wave): [normal, runner, tank], adding up to `total`. Largest remainders, ties to the earlier kind; an empty mix is all Normal.
 */
export function waveKinds(wave: number, total: number, t: { waveMix: readonly (readonly number[])[] } = SURVIVAL): number[] {
  const list = t.waveMix;
  const mix = list.length ? list[Math.min(list.length, Math.max(1, Math.floor(wave))) - 1] : [];
  const w = ZOMBIE_KINDS.map((_, i) => Math.max(0, Number(mix[i]) || 0));
  const sum = w.reduce((a, b) => a + b, 0);
  const n = Math.max(0, Math.floor(total));
  if (sum <= 0) return [n, 0, 0];
  const exact = w.map((x) => (x * n) / sum);
  const out = exact.map(Math.floor);
  let left = n - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k].i]++;
  return out;
}

/** The part of the tuning the population rules read. */
type PopulationTuning = { soloZombies: readonly number[]; zombiesPerExtraPlayer: number; maxWaveZombies: number; endless?: EndlessTuning };

/** A finite number, or `fallback` (tuning read from outside). */
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Waves past the scripted ones (Phase 3.19.8): 0 up to `endless.after`, then 1, 2, 3, … (any wave number is safe). */
export function endlessStep(wave: number, t: { endless?: EndlessTuning } = SURVIVAL): number {
  if (!t.endless) return 0;
  const w = Math.floor(num(wave, 1));
  return Math.max(0, Math.min(1e6, w - Math.max(0, Math.floor(num(t.endless.after, 0)))));
}

/** Zombies to defeat in a wave for `players` players (at least 1, at most `maxWaveZombies`). */
export function zombiesForWave(wave: number, players = 1, t: PopulationTuning = SURVIVAL): number {
  const list = t.soloZombies;
  const w = Math.max(1, Math.floor(num(wave, 1)));
  const scripted = num(list[Math.min(list.length, w) - 1], 1);
  const base = scripted + Math.max(0, num(t.endless?.zombiesPerWave, 0)) * endlessStep(w, t);
  const n = Math.round(base * (1 + t.zombiesPerExtraPlayer * Math.max(0, Math.min(64, players - 1))));
  return Math.max(1, Math.min(Math.max(1, t.maxWaveZombies), n));
}

/** How much stronger a wave's zombies are (Phase 3.19.8): factors on health, damage and speed, all exactly 1 up to `endless.after`. */
export interface WavePower {
  health: number;
  damage: number;
  speed: number;
}

export const NO_POWER: Readonly<WavePower> = { health: 1, damage: 1, speed: 1 };

/** A wave's `WavePower`: 1 + perWave × k, between 1 and the factor's maximum. */
export function wavePower(wave: number, t: { endless?: EndlessTuning } = SURVIVAL): WavePower {
  const k = endlessStep(wave, t);
  const e = t.endless;
  if (k <= 0 || !e) return { ...NO_POWER };
  const f = (per: number, max: number) => Math.max(1, Math.min(Math.max(1, num(max, 1)), 1 + Math.max(0, num(per, 0)) * k));
  return { health: f(e.healthPerWave, e.maxHealthFactor), damage: f(e.damagePerWave, e.maxDamageFactor), speed: f(e.speedPerWave, e.maxSpeedFactor) };
}

/** A zombie's health for `players` players (a Normal one unless `kind` says otherwise), times the wave's health factor. */
export function zombieHealthFor(
  players = 1,
  t: { zombieTypes: Record<ZombieKind, ZombieType>; healthPerExtraPlayer: number } = SURVIVAL,
  kind: ZombieKind = 'normal',
  power: number = 1,
): number {
  return Math.max(1, Math.round(t.zombieTypes[kind].health * (1 + t.healthPerExtraPlayer * Math.max(0, players - 1)) * power));
}

/** A zombie type as it plays in `wave` (Phase 3.19.8): damage (whole HP) and speed times the wave's factors; the rest as defined. */
export function zombieTypeAt(kind: ZombieKind, wave: number, t: { zombieTypes: Record<ZombieKind, ZombieType>; endless: EndlessTuning } = SURVIVAL): ZombieType {
  const z = t.zombieTypes[kind];
  const p = wavePower(wave, t);
  return { ...z, damage: Math.max(1, Math.round(z.damage * p.damage)), speed: z.speed * p.speed };
}

/** Is clearing `wave` a milestone (every `milestoneEvery` waves)? */
export function isMilestone(wave: number, t: { milestoneEvery: number } = SURVIVAL): boolean {
  const every = Math.floor(num(t.milestoneEvery, 0));
  return every > 0 && wave > 0 && wave % every === 0;
}

// --- Boss waves (Phase 3.19.9) ------------------------------------------------------------------------------------------

/** Is `wave` a boss wave (every `boss.every`th)? */
export function isBossWave(wave: number, t: { boss?: BossTuning } = SURVIVAL): boolean {
  const every = Math.floor(num(t.boss?.every, 0));
  const w = Math.floor(num(wave, 0));
  return every > 0 && w > 0 && w % every === 0;
}

/** Which appearance of the boss a boss wave brings (1 at the first boss wave, 2 at the second, …; 0 for any other wave). */
export function bossAppearance(wave: number, t: { boss?: BossTuning } = SURVIVAL): number {
  if (!isBossWave(wave, t)) return 0;
  return Math.min(1e6, Math.floor(num(wave, 0) / Math.floor(num(t.boss!.every, 1))));
}

/** The ordinary zombies of a boss wave: `escortShare` of the wave's usual size, at least `minEscorts`, room left for the boss. */
export function bossEscorts(wave: number, players = 1, t: PopulationTuning & { boss: BossTuning } = SURVIVAL as PopulationTuning & { boss: BossTuning }): number {
  const full = zombiesForWave(wave, players, t);
  const share = Math.max(0, Math.min(1, num(t.boss.escortShare, 0)));
  const n = Math.max(Math.floor(Math.max(0, num(t.boss.minEscorts, 0))), Math.round(full * share));
  return Math.max(0, Math.min(Math.max(1, t.maxWaveZombies) - 1, n));
}

/** A boss as he plays: his health (scaled for the appearance and the players), swipe and slam damage, and chase speed. */
export interface BossStats {
  health: number;
  damage: number;
  slamDamage: number;
  speed: number;
}

/** The King of the `appearance`th boss wave, for `players` players (every factor bounded; any input gives sane numbers). */
export function bossStats(appearance: number, players = 1, t: { boss: BossTuning } = SURVIVAL): BossStats {
  const b = t.boss, s = b.scaling;
  const steps = Math.max(0, Math.min(1e6, Math.floor(num(appearance, 1)) - 1));
  const f = (per: number, max: number) => Math.max(1, Math.min(Math.max(1, num(max, 1)), 1 + Math.max(0, num(per, 0)) * steps));
  const extra = Math.max(0, Math.min(64, Math.floor(num(players, 1)) - 1));
  const crowd = Math.max(1, Math.min(Math.max(1, num(s.maxPlayerFactor, 1)), 1 + Math.max(0, num(s.healthPerExtraPlayer, 0)) * extra));
  const dmg = f(s.damagePerAppearance, s.maxDamageFactor);
  return {
    health: Math.max(1, Math.round(Math.max(1, num(b.king.health, 1)) * f(s.healthPerAppearance, s.maxHealthFactor) * crowd)),
    damage: Math.max(1, Math.round(Math.max(0, num(b.king.damage, 1)) * dmg)),
    slamDamage: Math.max(1, Math.round(Math.max(0, num(b.slam.damage, 1)) * dmg)),
    speed: Math.max(0.5, num(b.king.speed, 3) * f(s.speedPerAppearance, s.maxSpeedFactor)),
  };
}
