/**
 * Survival personal bests (Phase 3.19.8), kept on this device only (localStorage): no account, no server, no leaderboard. Each
 * field is its own best over every match this browser saw: the highest wave reached, the most waves completed, the most zombies
 * this player defeated in one match, the longest time in play, and (Phase 3.19.9) the most bosses defeated in one match. Recording a match only ever raises them, and a match is
 * counted once (its key is kept: a page reloaded into the same results records nothing new).
 */

export interface SurvivalRun {
  /** Highest wave reached. */
  wave: number;
  /** Waves completed. */
  cleared: number;
  /** Zombies this player defeated. */
  defeats: number;
  /** Time in play (ms, a solo pause left out). */
  activeMs: number;
  /** Bosses defeated (Phase 3.19.9; missing from older records: 0). */
  bosses?: number;
}

export interface SurvivalBest extends SurvivalRun {
  /** Matches recorded. */
  matches: number;
  /** The last match recorded (room, round and end time), so it is never counted twice. */
  last?: string;
}

export type RecordField = keyof SurvivalRun;
export const RECORD_FIELDS: readonly RecordField[] = ['wave', 'cleared', 'defeats', 'activeMs', 'bosses'];

export interface RecordUpdate {
  /** The bests after this match. */
  best: SurvivalBest;
  /** The fields this match raised (empty when it set no record; every field it reached for a first match). */
  improved: RecordField[];
  /** Whether there was a best before (false: this was the first match recorded). */
  hadBest: boolean;
}

export const RECORDS_KEY = 'koreez-town.survival-best.v1';

/** The most a stored number may be (anything bigger, negative or not a number is read as 0): about 11 days in ms. */
const MAX = 1e9;
const clean = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(MAX, Math.floor(v)) : 0);

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // blocked storage (privacy settings): bests are simply not kept
  }
}

/** The bests on this device, or null if none were kept (or what was kept is unreadable). */
export function loadBest(store: Storage | null = storage()): SurvivalBest | null {
  try {
    const raw = store?.getItem(RECORDS_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || typeof o !== 'object') return null;
    const best: SurvivalBest = { wave: clean(o.wave), cleared: clean(o.cleared), defeats: clean(o.defeats), activeMs: clean(o.activeMs), bosses: clean(o.bosses), matches: clean(o.matches) };
    if (typeof o.last === 'string' && o.last.length <= 80) best.last = o.last;
    return best.matches > 0 || best.wave > 0 ? best : null;
  } catch {
    return null;
  }
}

/** Records a finished match: raises each best it beat and saves them. Works (without saving) when storage is unavailable. */
export function recordRun(run: SurvivalRun, key: string, store: Storage | null = storage()): RecordUpdate {
  const before = loadBest(store);
  if (before && key && before.last === key) return { best: before, improved: [], hadBest: true }; // already counted
  const r: Required<SurvivalRun> = { wave: clean(run.wave), cleared: clean(run.cleared), defeats: clean(run.defeats), activeMs: clean(run.activeMs), bosses: clean(run.bosses) };
  const best: SurvivalBest = { ...(before ?? { wave: 0, cleared: 0, defeats: 0, activeMs: 0 }), matches: Math.min(MAX, (before?.matches ?? 0) + 1), last: key.slice(0, 80) };
  best.bosses = clean(best.bosses);
  const improved: RecordField[] = [];
  for (const f of RECORD_FIELDS) {
    if (r[f] > (best[f] ?? 0)) {
      best[f] = r[f];
      if (r[f] > 0) improved.push(f);
    }
  }
  try {
    store?.setItem(RECORDS_KEY, JSON.stringify(best));
  } catch {
    // full or blocked storage: the results still show this match's bests
  }
  return { best, improved, hadBest: !!before };
}
