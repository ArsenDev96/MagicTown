/**
 * Snowballs (Phase 3.10): every gameplay parameter in one place, shared by the browser and the
 * server. Keep this file free of runtime imports and non-erasable TypeScript syntax (the server
 * runs it with Node's type stripping). Visuals live in the client.
 *
 * Supply points (shared/snowball-points.ts, stable ids = index) refill a player's snowballs to
 * SNOWBALLS.capacity. A throw flies along a fixed, gentle arc in the horizontal direction the
 * player aims, starting SNOWBALLS.releaseMs after the click (the arm's wind-up). The path is a
 * pure function of the distance travelled (`snowballHeight`), so the server, the thrower and
 * everyone else draw and judge the same flight.
 *
 * Who decides what:
 * - the server keeps every player's count, accepts refills and throws, flies each snowball on its
 *   own clock and decides hits (latest reported positions, like the axe and the flame);
 * - the server doesn't know the map, so the thrower adds how far the snowball gets before a wall,
 *   a large prop or the ground (`stop`, metres along the path); the server never lets it fly
 *   further than SNOWBALLS.range. Same trust model as the Flame Blaster's wall reach.
 */

export const SNOWBALLS = {
  /** Most snowballs a player can carry; a refill fills up to this. */
  capacity: 5,
  /** Horizontal speed (m/s). Constant along the flight. */
  speed: 17,
  /** Longest flight (m, horizontal, from the thrower's centre). */
  range: 12,
  /** Gravity for the arc (m/s²); lighter than real so the throw reads as a lob, not a drop. */
  gravity: 9,
  /**
   * Upward launch speed (m/s): rises ~0.18 m (peak ~1.23 m above the feet, under `hitTop`, so a
   * standing player can be hit at every distance), then drops to ~0.16 m above the feet at full range.
   */
  lift: 1.8,
  /**
   * Where the snowball leaves the hand, from the thrower's feet (m): along its +x (negative: the
   * right hand side), up, and ahead. The flight starts here.
   */
  handSide: -0.18,
  handUp: 1.05,
  handAhead: 0.3,
  /** The snowball leaves the hand this long after the click (ms): the arm's wind-up. */
  releaseMs: 110,
  /** Throws closer together than this are ignored by the client (ms)... */
  throwCooldownMs: 520,
  /** ...and the server drops throws closer than this (lower: network jitter bunches messages). */
  throwMinIntervalMs: 300,
  /** Snowball radius (m), for drawing and hit tests. */
  radius: 0.09,
  /**
   * Hit test: a target is hit when the snowball passes within this horizontal distance of its
   * centre (body radius 0.36 m + snowball + a little slack)...
   */
  hitRadius: 0.55,
  /** ...at a height between its feet minus this and its feet plus `hitTop` (m). */
  hitBelow: 0.15,
  hitTop: 1.35,
  /** Server flight check interval (ms). Hits are swept along the path, so this only sets latency. */
  tickMs: 25,
  /** A refill works within this distance of a supply's centre (m, horizontal)... */
  supplyReach: 2.2,
  /** ...with the feet at most this far above or below its ground (m): not from a roof above it. */
  supplyRise: 1.2,
  /** The server accepts a refill from up to this much further away (m: a moving player is ahead of its last report). */
  supplySlack: 1.3,
  /** One refill per player at most this often (ms; the client waits a little longer, the server a little less). */
  refillCooldownMs: 1500,
  refillMinIntervalMs: 900,
} as const;

/** Snowball flight time to `distance` metres along the path (s), from the release. */
export function snowballTime(distance: number): number {
  return Math.max(0, distance - SNOWBALLS.handAhead) / SNOWBALLS.speed;
}

/**
 * Height of the snowball above the hand (m) after `distance` metres along the path (measured,
 * like `stop`, from the thrower's centre; the hand is at SNOWBALLS.handAhead).
 */
export function snowballHeight(distance: number): number {
  const t = snowballTime(distance);
  return SNOWBALLS.lift * t - 0.5 * SNOWBALLS.gravity * t * t;
}

/** Longest flight time (s): a snowball never lives longer than this after its release. */
export const SNOWBALL_MAX_FLIGHT_S = snowballTime(SNOWBALLS.range);

/**
 * Swept hit test (used by the server, and by pages to predict where to draw a hit): the first
 * distance in [s0, s1] along a snowball's path at which it touches a target standing at (px, py, pz),
 * or -1. The path starts at (bx, bz) (the thrower's centre moved sideways to the throwing hand),
 * runs along the unit direction (dx, dz), with the hand at height `handY`. Touching: the target's
 * centre within hitRadius horizontally, and the snowball between its feet - hitBelow and feet + hitTop. `size` scales the
 * target's radius and height (Survival's Runner and Tank zombies, Phase 3.19.7; 1 for everyone else).
 */
export function snowballSweep(
  bx: number, bz: number, dx: number, dz: number, handY: number, s0: number, s1: number,
  px: number, py: number, pz: number, size = 1,
): number {
  const r = SNOWBALLS.hitRadius * size;
  const rx = px - bx, rz = pz - bz;
  const along = rx * dx + rz * dz;
  const side = rx * dz - rz * dx;
  if (Math.abs(side) > r) return -1;
  // Where the path first comes within r of the target's centre, kept inside this step.
  const s = Math.max(s0, Math.min(s1, along - Math.sqrt(r * r - side * side)));
  if ((s - along) ** 2 + side * side > r * r + 1e-6) return -1; // the step ends before it, or it's behind
  const y = handY + snowballHeight(s);
  return y < py - SNOWBALLS.hitBelow || y > py + SNOWBALLS.hitTop * size ? -1 : s;
}

/**
 * Validates a `snowball:throw` payload: [throw counter, yaw (rad), stop (m)], or null.
 * The stop distance is clamped to [0, range]; the yaw only has to be a sane finite angle.
 */
export function parseThrow(payload: unknown): [seq: number, yaw: number, stop: number] | null {
  if (!Array.isArray(payload) || payload.length !== 3) return null;
  const [seq, yaw, stop] = payload as unknown[];
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0 || seq > 0x7fffffff) return null;
  if (typeof yaw !== 'number' || !Number.isFinite(yaw) || Math.abs(yaw) > 1000) return null;
  if (typeof stop !== 'number' || !Number.isFinite(stop)) return null;
  return [seq, yaw, Math.min(SNOWBALLS.range, Math.max(0, stop))];
}

/** Validates a `snowball:refill` payload (a supply id below `count`), or returns null. */
export function parseSupplyId(payload: unknown, count: number): number | null {
  return typeof payload === 'number' && Number.isInteger(payload) && payload >= 0 && payload < count ? payload : null;
}
