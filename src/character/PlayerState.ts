import type { PrimaryId, SpecialId } from '../../shared/abilities.ts';

/**
 * Plain, serialisable player state. The controller writes it for the local
 * player; a character view only reads it. For multiplayer later, remote
 * players can be driven by the same view from network snapshots of this
 * shape without touching the controller.
 */
export type PlayerAnim = 'idle' | 'walk';

export interface PlayerState {
  id: string;
  position: { x: number; y: number; z: number };
  /** Horizontal velocity, m/s. */
  velocity: { x: number; z: number };
  /** Facing angle around +Y; 0 faces +Z. */
  yaw: number;
  anim: PlayerAnim;
  /** Monotonic counter incremented on every simulation step. */
  tick: number;
  /**
   * Axe swing (Phase 3.0): seconds since the current/last swing started. Values at or above
   * the swing duration mean "not swinging"; starts large so nothing plays on spawn.
   */
  swingTime: number;
  /** Number of swings started; also the swing's sequence number on the network. */
  swings: number;
  /** Knockout game (Phase 3.1): knocked out and waiting to respawn (hidden, can't move). */
  down: boolean;
  /** Seconds of spawn protection left (the character blinks); 0 = none. */
  protectTime: number;
  /** Jumping (Phase 3.2): vertical velocity (m/s, up = +), in the air, ground height under the player. */
  vy: number;
  airborne: boolean;
  ground: number;
  /** Seconds left of the short crouch before a jump takes off (0 = not crouching). */
  crouch: number;
  /**
   * Flame Blaster (Phase 3.6): seconds of the power-up left (0 = none). While it lasts the gadget
   * replaces the axe, and a swing (`swingTime`) is shown as a flame puff instead of a chop.
   */
  blaster: number;
  /**
   * Snowballs (Phase 3.10): how many are carried (while any are, and no Flame Blaster, one is held
   * in the throwing hand instead of the axe), and seconds since the last throw started (same
   * convention as `swingTime`: NO_SWING = none).
   */
  snowballs: number;
  throwTime: number;
  /**
   * Species abilities (Phase 3.16): the primary ability (what a swing is without equipment: the axe,
   * the Energy Pulse or the Zombie Swipe), the special ability being shown and seconds since it
   * started (NO_SWING = none).
   */
  primary: PrimaryId;
  special: SpecialId | null;
  specialTime: number;
}

/** `swingTime` value meaning "no swing in progress". */
export const NO_SWING = 1e6;

export function createPlayerState(id: string, x: number, y: number, z: number, yaw: number): PlayerState {
  return {
    id,
    position: { x, y, z },
    velocity: { x: 0, z: 0 },
    yaw,
    anim: 'idle',
    tick: 0,
    swingTime: NO_SWING,
    swings: 0,
    down: false,
    protectTime: 0,
    vy: 0,
    airborne: false,
    ground: y,
    crouch: 0,
    blaster: 0,
    snowballs: 0,
    throwTime: NO_SWING,
    primary: 'energy-pulse',
    special: null,
    specialTime: NO_SWING,
  };
}

/** Snapshot suitable for sending over the wire. */
export function serializePlayerState(s: PlayerState): PlayerState {
  return {
    id: s.id,
    position: { ...s.position },
    velocity: { ...s.velocity },
    yaw: s.yaw,
    anim: s.anim,
    tick: s.tick,
    swingTime: s.swingTime,
    swings: s.swings,
    down: s.down,
    protectTime: s.protectTime,
    vy: s.vy,
    airborne: s.airborne,
    ground: s.ground,
    crouch: s.crouch,
    blaster: s.blaster,
    snowballs: s.snowballs,
    throwTime: s.throwTime,
    primary: s.primary,
    special: s.special,
    specialTime: s.specialTime,
  };
}
