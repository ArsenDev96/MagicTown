/**
 * Selectable Survival weapons (Phase 3.21.8): the one place where each weapon's attack is defined. Shared by the server (which
 * validates the choice and every attack, and decides every hit: server/rooms.ts, server/world.ts) and the browser (the lobby's selector,
 * aiming, crosshair, animation, effects, sounds). Keep this file free of non-erasable TypeScript syntax (Node type stripping); its only
 * runtime import is the combat tuning.
 *
 *   Energy Pulse   the default, unchanged: a wide cone up close, 25 HP to the nearest zombie, pushes it back.
 *   Plasma Blaster a straight bolt for one zombie far away: 40 HP at up to 18 m, no push.
 *   Arc Blaster    lightning that jumps: 30 HP to the first zombie (up to 10 m), 20 and 10 to two more, each within 4 m of the last.
 *
 * A weapon is an alien player's primary ability while they play Survival; it takes the Energy Pulse's place in the ordinary pipeline
 * (shared/abilities.ts: PRIMARIES has an entry of the same id). Free-for-All and Aliens vs. Zombies never use the new ones.
 */
import { COMBAT } from './combat.ts';

export type WeaponId = 'energy-pulse' | 'plasma-blaster' | 'arc-blaster';

export const WEAPON_IDS: readonly WeaponId[] = ['energy-pulse', 'plasma-blaster', 'arc-blaster'];

/** What everybody has who has not chosen (older pages included). */
export const DEFAULT_WEAPON: WeaponId = 'energy-pulse';

/** Where an attack reaches: a cone in front of the player, or a straight corridor of `halfWidth` m to each side of the aim line. */
export type AttackShape = { kind: 'cone'; halfAngle: number } | { kind: 'beam'; halfWidth: number };

export interface WeaponDef {
  id: WeaponId;
  name: string;
  /** The lobby's cards: one short line on how it plays. */
  blurb: string;
  /** Attack geometry, and the most height the player may stand above the zombies' ground (m). */
  shape: AttackShape;
  maxRise: number;
  /** Base reach (m), and the longest reach Long Reach may give it (m). */
  range: number;
  maxRange: number;
  /** Base damage (HP) to the first, second, third… zombie of one attack; its length is the most zombies one attack hits. */
  damage: readonly number[];
  /** Targeting: how far the attack may jump from one zombie to the next (m; 0: it does not). */
  chainRange: number;
  /** The Energy Pulse pushes zombies back (shared/combat.ts: by type); the others do not. */
  knockback: boolean;
  /** From the click to the attack leaving the weapon, the animation's length, and the base cooldown (ms). */
  impactMs: number;
  durationMs: number;
  cooldownMs: number;
  /** The server refuses two attacks closer together than this (ms): network jitter may bunch them a little (see `cadenceDue`). */
  minIntervalMs: number;
  /** How fast the projectile flies (m/s; 0: the attack lands at once). */
  projectileSpeed: number;
  /** Effect and icon colours (hex). */
  color: number;
}

const deg = (d: number): number => (d * Math.PI) / 180;

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  // Exactly the Energy Pulse of Phases 3.16–3.21.7 (its reach: PRIMARIES' 2.6 m × SPECIES_STRENGTHS.alienPulseRange).
  'energy-pulse': {
    id: 'energy-pulse', name: 'Energy Pulse', blurb: 'Wide blast that pushes zombies back',
    shape: { kind: 'cone', halfAngle: deg(38) }, maxRise: 1.3, range: 7.8, maxRange: 10.5,
    damage: [COMBAT.species.alien.primaryDamage], chainRange: 0, knockback: true,
    impactMs: 260, durationMs: 520, cooldownMs: 650, minIntervalMs: 320, projectileSpeed: 0, color: 0x55f0d8,
  },
  'plasma-blaster': {
    id: 'plasma-blaster', name: 'Plasma Blaster', blurb: 'Precise long shot at one zombie',
    shape: { kind: 'beam', halfWidth: 0.8 }, maxRise: 1.3, range: 18, maxRange: 23.4,
    damage: [40], chainRange: 0, knockback: false,
    impactMs: 120, durationMs: 380, cooldownMs: 900, minIntervalMs: 680, projectileSpeed: 60, color: 0x3f8cff,
  },
  'arc-blaster': {
    id: 'arc-blaster', name: 'Arc Blaster', blurb: 'Lightning jumps between grouped zombies',
    shape: { kind: 'cone', halfAngle: deg(20) }, maxRise: 1.3, range: 10, maxRange: 13,
    damage: [30, 20, 10], chainRange: 4, knockback: false,
    impactMs: 160, durationMs: 460, cooldownMs: 1400, minIntervalMs: 1100, projectileSpeed: 0, color: 0xb58cff,
  },
};

export function isWeaponId(v: unknown): v is WeaponId {
  return typeof v === 'string' && (WEAPON_IDS as readonly string[]).includes(v);
}

/** The weapon behind a primary ability (null: the axe, the Zombie Swipe). */
export function weaponOf(primary: string): WeaponDef | null {
  return isWeaponId(primary) ? WEAPONS[primary] : null;
}

/**
 * Does an attack from the origin towards the unit vector (fx, fz) reach a body at (dx, dz)? Returns how far away it counts as being
 * (m, for "the nearest one"), or -1 if the attack misses it. `pad`: how much farther a big body reaches out (the Zombie King). The server
 * and the page's crosshair ask the same question here.
 */
export function attackDistance(shape: AttackShape, range: number, dx: number, dz: number, fx: number, fz: number, pad = 0): number {
  const centre = Math.hypot(dx, dz);
  const d = pad > 0 ? Math.max(0, centre - pad) : centre;
  if (d > range) return -1;
  const along = dx * fx + dz * fz;
  if (shape.kind === 'cone') return centre > 0.3 && d > 0.3 && along / centre < Math.cos(shape.halfAngle) ? -1 : d; // behind or beside
  return d > 0.3 && (along <= 0 || Math.abs(dx * fz - dz * fx) > shape.halfWidth + pad) ? -1 : d;
}

/** A zombie as the chain sees it. */
export interface ChainBody {
  id: number;
  x: number;
  z: number;
  pad: number;
}

/**
 * The zombies one attack hits, in order: `first`, then each time the nearest one not yet hit within `chainRange` of the last (body to
 * body for the King) with nothing solid between them (`clear`), at most `max` in all. Never the same one twice.
 */
export function chainTargets<T extends ChainBody>(first: T, all: readonly T[], chainRange: number, max: number, clear: (a: T, b: T) => boolean): T[] {
  const out = [first];
  while (out.length < max && chainRange > 0) {
    const last = out[out.length - 1];
    let best: T | null = null;
    let bestD = chainRange;
    for (const b of all) {
      const d = Math.max(0, Math.hypot(b.x - last.x, b.z - last.z) - b.pad - last.pad);
      if (d > bestD || (best && d === bestD) || out.some((o) => o.id === b.id) || !clear(last, b)) continue;
      best = b;
      bestD = d;
    }
    if (!best) break;
    out.push(best);
  }
  return out;
}

/**
 * The server's pace check for the slower weapons. `due` is when the next attack is due by the cooldown (0: none yet). An attack may come up
 * to `cooldownMs - minIntervalMs` early (a jittery network delivers two attacks closer together than they were made), but the time gained is
 * owed: over several attacks nobody shoots faster than the cooldown. Returns the new `due`, or -1 if the attack comes too soon.
 */
export function cadenceDue(now: number, due: number, cooldownMs: number, minIntervalMs: number): number {
  return now < due - Math.max(0, cooldownMs - minIntervalMs) ? -1 : Math.max(now, due) + cooldownMs;
}

/**
 * `weapon:shot` (server → everyone in the room, Survival): what an attack of a Plasma or Arc Blaster did, for the effects only (damage
 * travels in zombie:hit). [the player, the weapon's index in WEAPON_IDS, the aim (yaw), how far it got (m: the wall, or the full reach),
 * the zombies hit in order (none: a miss), and SHOT_ flags (Phase 3.21.9; missing: none)]. The Energy Pulse sends it only for its echo.
 */
export type ShotMessage = [by: number, weapon: number, yaw: number, reach: number, targets: number[], flags?: number];

/** The attack an upgrade added (Echo Pulse, Twin Shot): the shooter's own page draws it from this message too. */
export const SHOT_EXTRA = 1;
/** Piercing Shot: the bolt flew on past the last zombie it hit, as far as `reach`. */
export const SHOT_THROUGH = 2;
