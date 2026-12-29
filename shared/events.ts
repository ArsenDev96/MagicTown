/**
 * Survival's random wave events (Phase 3.21.10): now and then a wave has a twist, so no two matches play alike. The one place where the
 * events are defined: when one may come, what each does, its name, icon and line of text. The server decides (server/survival.ts picks the
 * event when a wave begins, server/world.ts carries out what concerns the players); pages only show SurvivalState.event. Keep this file
 * free of runtime imports and non-erasable TypeScript syntax (Node type stripping).
 *
 *   Runner Rush, Tank Invasion, Mystery Horde   another mix of the ordinary zombie types; the wave's size and strength stay as they are
 *   Supercharged                                shorter weapon cooldowns while the wave lasts (shared/upgrades.ts: `withCooldownFactor`)
 *   Supply Drop                                 extra pickups on the ground while the wave lasts
 *   Golden Zombie                               one Normal zombie of the wave is golden; whoever defeats it is back at full health
 */

export type WaveEventId = 'runner-rush' | 'tank-invasion' | 'mystery-horde' | 'supercharged' | 'supply-drop' | 'golden-zombie';

export const WAVE_EVENT_IDS: readonly WaveEventId[] = ['runner-rush', 'tank-invasion', 'mystery-horde', 'supercharged', 'supply-drop', 'golden-zombie'];

/** Balancing: every number a playtest might want to change. Kind weights are [normal, runner, tank]. */
export const WAVE_EVENTS = {
  /** Events may come from this wave on, with this chance per eligible wave (never on a boss wave or right after another event wave). */
  firstWave: 3,
  chance: 0.3,
  runnerRush: { mix: [25, 75, 0] as readonly number[] },
  tankInvasion: { mix: [40, 0, 60] as readonly number[] },
  /** Runners and Tanks each get a random share of the wave within these bounds; the rest (10–80%) are Normal. */
  mysteryHorde: { runner: [0.1, 0.5] as readonly number[], tank: [0.1, 0.4] as readonly number[] },
  /** This much off every weapon's cooldown, on top of Quick Pulse; UPGRADES.limits still holds for the two together. */
  supercharged: { cooldownCut: 0.25 },
  /** `count` pickups: one of each of `kinds`, the others random among them; within `nearPlayers` m of a player when there is room. */
  supplyDrop: { count: 3, kinds: ['health', 'shield'] as readonly ('health' | 'shield')[], nearPlayers: 45 },
};

/** When events come: what a server under test may change (SURVIVAL_TUNING `events`, never in production). */
export interface WaveEventTuning {
  firstWave: number;
  chance: number;
  /** Tests: this wave's event instead of the dice (null: none). Every other rule still holds. */
  plan?: Readonly<Record<number, WaveEventId | null>>;
}

export interface WaveEventDef {
  id: WaveEventId;
  name: string;
  icon: string;
  /** The announcement's one line. */
  blurb: string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const WAVE_EVENT_DEFS: Readonly<Record<WaveEventId, WaveEventDef>> = {
  'runner-rush': { id: 'runner-rush', name: 'Runner Rush', icon: '🏃', blurb: 'Mostly fast Runners. Keep moving!' },
  'tank-invasion': { id: 'tank-invasion', name: 'Tank Invasion', icon: '💪', blurb: 'Mostly tough Tanks. Keep your distance!' },
  'mystery-horde': { id: 'mystery-horde', name: 'Mystery Horde', icon: '🎲', blurb: 'A random mix of zombies. Expect anything!' },
  supercharged: { id: 'supercharged', name: 'Supercharged', icon: '⚡', blurb: `Weapon cooldowns are ${pct(WAVE_EVENTS.supercharged.cooldownCut)} shorter this wave` },
  'supply-drop': { id: 'supply-drop', name: 'Supply Drop', icon: '📦', blurb: 'Extra health and shields nearby, this wave only' },
  'golden-zombie': { id: 'golden-zombie', name: 'Golden Zombie', icon: '🌟', blurb: 'Defeat the golden zombie for full health' },
};

export function isWaveEventId(v: unknown): v is WaveEventId {
  return typeof v === 'string' && (WAVE_EVENT_IDS as readonly string[]).includes(v);
}

/** The event of the running wave, as pages hear of it (SurvivalState.event; missing: an ordinary wave). */
export interface WaveEventState {
  id: WaveEventId;
  /** Golden Zombie: its bot id while it is in play. */
  golden?: number;
}

/** The match's last event so far. */
export interface PastEvent {
  wave: number;
  id: WaveEventId;
}

/** May `wave` have an event at all? From `firstWave` on, never a boss wave, never the wave right after an event wave. */
export function eventAllowed(wave: number, bossWave: boolean, last: PastEvent | null, t: WaveEventTuning = WAVE_EVENTS): boolean {
  return !bossWave && wave >= t.firstWave && !(last && wave - last.wave <= 1);
}

/** The event of a wave that begins now, or null. Never the same one twice in a row (`rng`: a function like Math.random). */
export function rollWaveEvent(wave: number, bossWave: boolean, last: PastEvent | null, rng: () => number, t: WaveEventTuning = WAVE_EVENTS): WaveEventId | null {
  if (!eventAllowed(wave, bossWave, last, t)) return null;
  if (t.plan) {
    const id = t.plan[wave] ?? null;
    return id && id !== last?.id ? id : null;
  }
  if (rng() >= t.chance) return null;
  const pool = WAVE_EVENT_IDS.filter((id) => id !== last?.id);
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

/** The [normal, runner, tank] weights an event gives its wave, or null: the wave's usual ones. */
export function eventMix(id: WaveEventId | null, rng: () => number): readonly number[] | null {
  if (id === 'runner-rush') return WAVE_EVENTS.runnerRush.mix;
  if (id === 'tank-invasion') return WAVE_EVENTS.tankInvasion.mix;
  if (id !== 'mystery-horde') return null;
  const within = ([lo, hi]: readonly number[]) => lo + rng() * (hi - lo);
  const runner = within(WAVE_EVENTS.mysteryHorde.runner), tank = within(WAVE_EVENTS.mysteryHorde.tank);
  return [Math.max(0, 1 - runner - tank), runner, tank];
}

/** What an event does to every weapon's cooldown (×; 1: nothing). Server and page alike. */
export function eventCooldownFactor(id: WaveEventId | null | undefined): number {
  return id === 'supercharged' ? 1 - WAVE_EVENTS.supercharged.cooldownCut : 1;
}

/** A Supply Drop's pickups: one of each kind, the others random. */
export function supplyKinds(rng: () => number): ('health' | 'shield')[] {
  const { count, kinds } = WAVE_EVENTS.supplyDrop;
  return Array.from({ length: count }, (_, i) => kinds[i] ?? kinds[Math.min(kinds.length - 1, Math.floor(rng() * kinds.length))]);
}
