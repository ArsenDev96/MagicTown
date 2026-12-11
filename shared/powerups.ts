/**
 * Power-ups (Phase 3.5): every gameplay parameter in one place, shared by the browser and the
 * server. Keep this file free of runtime imports and non-erasable TypeScript syntax (Node type
 * stripping). Visuals (colours, icons, labels) live in the client.
 *
 * The server owns everything that matters: which collectibles exist and where, who picked one up,
 * what a Mystery Box gives, and when each ability ends. Clients only animate and ask to collect.
 */

/** Abilities a player can have; different kinds can be active at the same time. */
export type AbilityKind = 'speed' | 'jump' | 'shield' | 'flame';
/**
 * What can lie in the town: an ability, a Mystery Box that gives a random one, or (Survival only, Phase 3.19.3) a Full Health
 * pickup that restores the taker's health. Full Health is never one of a mode's random power-ups: Survival places its own
 * (shared/survival.ts: healthPickups), so the other modes never see one.
 */
export type CollectibleKind = AbilityKind | 'mystery' | 'health';

export const ABILITY_KINDS: readonly AbilityKind[] = ['speed', 'jump', 'shield', 'flame'];
/** The random power-ups ('all' in a mode's settings). */
export const COLLECTIBLE_KINDS: readonly CollectibleKind[] = ['speed', 'jump', 'shield', 'flame', 'mystery'];
/** Every kind that can be drawn (the random ones and Full Health). */
export const DRAWN_KINDS: readonly CollectibleKind[] = [...COLLECTIBLE_KINDS, 'health'];

export const POWERUPS = {
  speed: {
    /** How long the ability lasts (ms). Picking it up again restarts this; it never stacks. */
    durationMs: 10_000,
    /** Walking and sprinting speed are multiplied by this. */
    speedMultiplier: 1.35,
    /** How fast (1/s) the speed eases into and out of the boost (about 0.6 s to settle). */
    speedRamp: 5,
  },
  jump: {
    durationMs: 15_000,
    /** Peak jump height (m) while active (normally 1.4 m): enough to land on the flat roofs
     * (houses, barns, barracks; the highest roof edge is 4.9 m). Gravity stays the same. */
    jumpHeight: 5.5,
  },
  shield: {
    /** Can't be tagged for this long. Separate from spawn protection, and swinging keeps it. */
    durationMs: 8_000,
  },
  flame: {
    /**
     * Flame Blaster (Phase 3.6): a toy fire gadget replaces the axe for this long. The primary
     * action (click) puffs a magical flame instead of swinging, and the flame tags (Phase 3.6.1).
     */
    durationMs: 15_000,
    /**
     * Tagging reach (m, the player's centre to the target's centre along the flame; the axe
     * reaches 1.7 m). The visible flame is sized to match. Balancing: change it here, or start
     * the server with FLAME_RANGE=<m> (clients learn it from world:init).
     */
    range: 3.6,
    /** Half-width of the tagging area (m, target centre from the flame's axis): this much at the player, widening by `widen` per metre. */
    halfWidth: 0.4,
    widen: 0.2,
    /** Feet height difference allowed between the player and the target (m), like the axe. */
    maxRise: 1.2,
    /**
     * Where the flame's axis starts, from the player's feet (m), as measured on the aiming
     * character: along its +x (negative: the right hand side), up, and ahead.
     */
    nozzleSide: -0.32,
    nozzleUp: 0.7,
    nozzleAhead: 0.42,
    /** A click keeps the flame on this long (ms); clicking again keeps it going. */
    puffMs: 600,
    /** A new flame grows to full length over this long (ms), exactly like the visible one... */
    growMs: 420,
    /** ...slowing down as it goes (1/s: the flame particles' drag). */
    growDrag: 2.6,
    /** The server checks the flame for tags this often (ms) while it is on; one tag per click at most. */
    tickMs: 100,
  },
} as const;

/** Upper limit for the FLAME_RANGE override (m). */
export const FLAME_RANGE_MAX = 8;

/**
 * How far the flame reaches `ms` after it started (m from the player's centre, at most `range`):
 * it grows from the nozzle and slows down as it goes, the way the visible flame does.
 */
export function flameFront(ms: number, range: number): number {
  const f = POWERUPS.flame;
  const k = f.growDrag / 1000;
  const grown = ms >= f.growMs ? 1 : (1 - Math.exp(-k * Math.max(0, ms))) / (1 - Math.exp(-k * f.growMs));
  return f.nozzleAhead + (range - f.nozzleAhead) * grown;
}

export const COLLECTIBLES = {
  /** Collectibles lying in the town at once (the server's MAX_POWERUPS env var can change it). */
  activeCount: 6,
  /** A collected one is replaced after a random delay in this range (ms). */
  respawnMinMs: 10_000,
  respawnMaxMs: 20_000,
  /** Relative chance of each kind when one appears. */
  weights: { speed: 1, jump: 1, shield: 1, flame: 1, mystery: 1, health: 0 } as Record<CollectibleKind, number>,
  /** New collectibles keep at least this far (m) from other collectibles when possible... */
  minSpacing: 15,
  /** ...and from players in play, so nobody gets one dropped on their head. */
  playerClearance: 4,
  /**
   * Pickup: the client asks when its character overlaps the collectible, horizontally within
   * this distance (m, character centre to collectible centre)...
   */
  pickupRadius: 0.75,
  /** ...with the feet between this far below and above the spot it rests on (m). */
  pickupBelow: 0.85,
  pickupAbove: 1.0,
  /**
   * The server accepts a pickup if the player's last reported position is within these limits
   * (generous: positions are rounded and a moving player is a little ahead of its last report).
   */
  serverReach: 1.5,
  serverBelow: 1.2,
  serverAbove: 1.5,
} as const;

/** Remaining time of each ability in ms (0 = not active), in ABILITY_KINDS order: speed, jump, shield, flame. */
export type AbilityTimes = [speed: number, jump: number, shield: number, flame: number];

/** Index of each ability in AbilityTimes. */
export const ABILITY_INDEX: Readonly<Record<AbilityKind, number>> = { speed: 0, jump: 1, shield: 2, flame: 3 };

export function isAbilityKind(v: unknown): v is AbilityKind {
  return v === 'speed' || v === 'jump' || v === 'shield' || v === 'flame';
}

/** One of the random power-ups (Full Health is not: it is Survival's own). */
export function isCollectibleKind(v: unknown): v is CollectibleKind {
  return isAbilityKind(v) || v === 'mystery';
}

/** Validates a `powerup:collect` payload (a collectible id). */
export function parseCollect(payload: unknown): number | null {
  return typeof payload === 'number' && Number.isInteger(payload) && payload > 0 && payload <= 0x7fffffff ? payload : null;
}
