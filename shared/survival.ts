/**
 * Survival (Phase 3.19.1, reworked in Phase 3.19.3): cooperative zombie combat. Every human is an alien; every zombie is a
 * server-controlled bot (server/bots.ts). The players defeat each wave's zombies with their attacks while the zombies wear
 * their health down. Shared by the server (which decides everything: server/survival.ts, server/world.ts) and the browser
 * (HUD, effects). Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 *   countdown → wave 1 → (every zombie of the wave defeated) → intermission → wave 2 → … endless (Phase 3.19.8)
 *   every player eliminated (health 0) → the match is over.  An eliminated player is out until the next intermission, if a
 *   mate survives. Waves 1–5 are scripted (`waveMix`); every later wave is bigger and its zombies stronger (`endless`).
 */

/**
 * Zombie types (Phase 3.19.7): Survival's computer-controlled zombies come in three kinds. Player-controlled zombies and the
 * other modes never use them. A kind's index here is its number on the wire (BotWire's 8th entry) and its column in `waveMix`.
 */
export type ZombieKind = 'normal' | 'runner' | 'tank';
export const ZOMBIE_KINDS: readonly ZombieKind[] = ['normal', 'runner', 'tank'];

/**
 * One zombie type. `speed` is its final chase speed (m/s): the zombies' species strength (Phase 3.20, +15%) is already in it and
 * is never applied again (Normal: 3.2 × 1.15 = 3.68); it wanders at the same share of BOT_TUNING's wander speed. `health` is
 * before the multiplayer scaling (`healthPerExtraPlayer`). `scale` sizes the body, and with it the snowball hit area and spacing.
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
  /** The most zombies in play at once (a bigger wave sends replacements as zombies fall), and how many a page draws at once. */
  maxActive: 24,
  targetVisible: 16,
  /** Pause between waves (survivors recover some health, the eliminated return at its start). */
  intermissionMs: 10_000,
  /** Zombies appear at least this far from every player in play. */
  zombieClearOfPlayers: 24,

  /** Players' health. */
  playerHealth: 100,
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
  /** What the players' attacks take from a zombie. */
  primaryDamage: 25,
  snowballDamage: 25,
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
/** Overrides of the tuning (development and tests): any key; zombie types per kind and field; `endless` per field. */
export type SurvivalOverrides = Partial<Omit<SurvivalTuning, 'zombieTypes' | 'endless'>> & {
  zombieTypes?: Partial<Record<ZombieKind, Partial<ZombieType>>>;
  endless?: Partial<EndlessTuning>;
};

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
 * flame), our special's cooldown ms left, our spawn protection ms left]: the page sets its own timers from these.
 */
export type PausedMessage = [paused: 0 | 1, abilities: number[], special: number, protect: number];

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
}

/**
 * Why a player's health changed: a zombie's hit, the intermission's recovery, a Full Health pickup, returning to play, or (Phase
 * 3.19.6 upgrades) a quiet top-up from Regeneration or Recovery (`regen`) or a Vitality pick raising the maximum (`upgrade`).
 */
export type HealthCause = 'hit' | 'heal' | 'pickup' | 'revive' | 'regen' | 'upgrade';

/** `player:health` (Survival): [player id, health, maximum, cause, by (the zombie's id for a hit, else 0)]. */
export type HealthMessage = [id: number, hp: number, max: number, cause: HealthCause, by: number];

/**
 * `zombie:hit` (Survival): [zombie id, its health left, its maximum, the player who hit it, their defeats so far, 1 if defeated,
 * 1 if the hit froze it (Frost Touch, Phase 3.19.6; missing from older servers)].
 */
export type ZombieHitMessage = [id: number, hp: number, max: number, by: number, byDefeats: number, defeated: 0 | 1, frost?: 0 | 1];

/**
 * The tuning with overrides (SURVIVAL_TUNING, tests): zombie types merge per kind and per field; a `waveMix` given without
 * `soloZombies` sets the wave sizes too.
 */
export function withTuning(over: SurvivalOverrides = {}): SurvivalTuning {
  const types = {} as Record<ZombieKind, ZombieType>;
  for (const k of ZOMBIE_KINDS) types[k] = { ...SURVIVAL.zombieTypes[k], ...(over.zombieTypes?.[k] ?? {}) };
  const out: SurvivalTuning = { ...SURVIVAL, ...over, zombieTypes: types, endless: { ...SURVIVAL.endless, ...(over.endless ?? {}) } };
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
