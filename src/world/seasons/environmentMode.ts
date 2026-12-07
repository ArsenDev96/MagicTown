/**
 * Local visual preferences (Phase 3.9): the seasonal environment (Winter Mode) and, since
 * Phase 3.9.4, the time of day (Evening Mode). Both are independent of each other and purely
 * visual: they never change the map geometry, collisions or anything sent to the server, so
 * players with different combinations can share one multiplayer town.
 */
export type EnvironmentId = 'classic' | 'christmas';

/** Environment for new players (no saved choice). Change to 'classic' to make Classic Town the default. */
export const DEFAULT_ENVIRONMENT: EnvironmentId = 'christmas';
/** Evening Mode for new players (no saved choice). */
export const DEFAULT_EVENING = false;

const STORAGE_KEY = 'koreez-town.environment.v1';
const EVENING_KEY = 'koreez-town.evening.v1';

export function isEnvironmentId(v: unknown): v is EnvironmentId {
  return v === 'classic' || v === 'christmas';
}

/** `?env=classic|christmas` (not saved) > saved choice > DEFAULT_ENVIRONMENT. */
export function initialEnvironment(): EnvironmentId {
  const fromUrl = new URLSearchParams(location.search).get('env');
  if (isEnvironmentId(fromUrl)) return fromUrl;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isEnvironmentId(saved)) return saved;
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_ENVIRONMENT;
}

export function saveEnvironment(env: EnvironmentId): void {
  try {
    localStorage.setItem(STORAGE_KEY, env);
  } catch {
    /* storage unavailable: just not remembered */
  }
}

/** `?evening=1|0` (not saved) > saved choice > DEFAULT_EVENING. */
export function initialEvening(): boolean {
  const fromUrl = new URLSearchParams(location.search).get('evening');
  if (fromUrl === '1' || fromUrl === '0') return fromUrl === '1';
  try {
    const saved = localStorage.getItem(EVENING_KEY);
    if (saved === 'on' || saved === 'off') return saved === 'on';
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_EVENING;
}

export function saveEvening(on: boolean): void {
  try {
    localStorage.setItem(EVENING_KEY, on ? 'on' : 'off');
  } catch {
    /* storage unavailable: just not remembered */
  }
}
