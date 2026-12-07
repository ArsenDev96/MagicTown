/**
 * Interactive snowmen (Phase 3.9.5), shared by the browser and the server.
 * Keep this file free of runtime imports and non-erasable TypeScript syntax (the server runs it
 * with Node's type stripping).
 *
 * Every snowman has a stable id: its index in SNOWMAN_SPOTS. Clicking one asks the server to
 * knock it over; the server accepts it only while that snowman is standing and the player is near
 * it, then tells everyone (including the sender) "snowman `id` fell `elapsed` ms ago". The whole
 * collapse → snow pile → rebuild sequence is a pure function of that elapsed time, so every
 * player sees the same thing, late joiners included (the active ones travel in world:init).
 * Decoration only: no score, no collision, no effect on gameplay.
 */

/** Where the snowmen stand (m, same coordinates as the town; ground height comes from the map). */
export const SNOWMAN_SPOTS: readonly { x: number; z: number }[] = [
  { x: 4.5, z: -55 },
  { x: -21.5, z: -60.5 },
  { x: -72, z: 8 },
  { x: 70, z: -8.5 },
  { x: 7.8, z: -27 },
  { x: -18, z: 57 },
  { x: 68, z: 54 },
];

export const SNOWMAN = {
  /** Wobble, then the balls, hat, scarf, carrot and arms tumble down (ms). */
  collapseMs: 2000,
  /** It starts rebuilding this long after the click (ms). */
  rebuildAtMs: 10_000,
  /** Rebuilding takes this long (ms); the snowman is standing (clickable) again after it. */
  rebuildMs: 1800,
  /** A click reaches snowmen this close to the player (m, horizontal, to the snowman's centre). */
  reach: 9,
} as const;

/** Length of a whole collapse-and-rebuild cycle (ms). */
export const SNOWMAN_CYCLE_MS = SNOWMAN.rebuildAtMs + SNOWMAN.rebuildMs;

/** Validates a `snowman:hit` payload (a snowman id), or returns null. */
export function parseSnowmanId(payload: unknown): number | null {
  return typeof payload === 'number' && Number.isInteger(payload) && payload >= 0 && payload < SNOWMAN_SPOTS.length ? payload : null;
}
