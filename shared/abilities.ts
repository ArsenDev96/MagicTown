/**
 * Species abilities (Phase 3.16), shared by the browser (input, animation, effects, sound, HUD) and
 * the server (which decides). Keep this file free of non-erasable TypeScript syntax (Node type
 * stripping).
 *
 * Every player has a primary ability (left click) and a special ability (Q). Which ones depends on
 * the player's species (Phase 3.16.5: in every mode):
 *
 *   alien:  Energy Pulse (primary), Teleport (special)
 *   zombie: Zombie Swipe (primary), Zombie Stomp (special)
 *
 * The species is the player's own choice in Free-for-All (the look they play with; the server reads
 * it from the look it was sent) and the team's in Aliens vs. Zombies. The species never decides
 * who an opponent is: in Free-for-All everybody (same species too) can tag everybody; only team
 * modes stop team mates tagging each other. The legacy axe ('axe') is no longer anyone's primary
 * ability; its definition stays for the Flame Blaster's pace and old tests.
 *
 * All of them are the same abstract arcade tag as the axe: a landed hit takes health (Phase 3.21.7, see
 * shared/combat.ts: the damage, the health and the Energy Pulse knockback), and the one that brings the other
 * player to 0 knocks them out for a moment and scores one knockout. Nothing is graphic: magic energy, a cartoon arm swipe and a
 * magical ground ring.
 *
 * Equipment priority (left click), the same in every mode: the Flame Blaster while it lasts, else a
 * snowball while any are carried, else the primary ability. When the blaster runs out or the last
 * snowball is thrown, the click is the primary ability again (Survival has no snowballs, Phase 3.21). The special (Q) never
 * changes.
 *
 * The server checks everything: availability (mode, team, round state, knocked out), cooldowns
 * (server clock), reach and teams. The page only asks and shows. Balance lives here, in one place.
 */

import type { SpeciesId } from './cosmetics.ts';
import type { ModeDefinition, TeamId } from './modes.ts';
import { WEAPONS, type WeaponId } from './weapons.ts';

/** `plasma-blaster` and `arc-blaster` (Phase 3.21.8) are Survival's other weapons (shared/weapons.ts), never a species' own ability. */
export type PrimaryId = 'axe' | 'zombie-swipe' | WeaponId;
export type SpecialId = 'teleport' | 'zombie-stomp';

export interface PrimaryDef {
  id: PrimaryId;
  name: string;
  /** Tag reach (m, centre to centre) and the half-angle of the cone in front of the player (rad). */
  range: number;
  halfAngle: number;
  /** Most height difference between the two players for a tag (m). */
  maxRise: number;
  /** The tag is checked this long after the click (the animation's moment of contact, ms). */
  impactMs: number;
  /** Animation length (ms). */
  durationMs: number;
  /** Minimum time between two uses on the page (ms). */
  cooldownMs: number;
  /** The server drops uses closer together than this (ms): lower than the cooldown, for network jitter. */
  minIntervalMs: number;
}

export interface SpecialDef {
  id: SpecialId;
  name: string;
  /** Time until it can be used again (ms, server clock). */
  cooldownMs: number;
}

/**
 * Primary abilities. The axe's values are the Phase 3.0–3.1 constants (shared/protocol.ts:
 * TAG_RANGE 1.7 m, TAG_HALF_ANGLE 75°, impact at 210 ms, 420 ms swing, 400 ms cooldown), so
 * Free-for-All plays exactly as before.
 */
export const PRIMARIES: Readonly<Record<PrimaryId, PrimaryDef>> = {
  axe: { id: 'axe', name: 'Axe', range: 1.7, halfAngle: (75 * Math.PI) / 180, maxRise: 1.2, impactMs: 210, durationMs: 420, cooldownMs: 400, minIntervalMs: 200 },
  // Longer, narrower and a little slower: a ball of energy pushed out with both hands.
  'energy-pulse': { id: 'energy-pulse', name: 'Energy Pulse', range: 2.6, halfAngle: (38 * Math.PI) / 180, maxRise: 1.3, impactMs: 260, durationMs: 520, cooldownMs: 650, minIntervalMs: 320 },
  // Shorter, very wide and quick: a big cartoon sweep of the arm.
  'zombie-swipe': { id: 'zombie-swipe', name: 'Zombie Swipe', range: 2.0, halfAngle: (100 * Math.PI) / 180, maxRise: 1.2, impactMs: 220, durationMs: 480, cooldownMs: 480, minIntervalMs: 240 },
  'plasma-blaster': weaponPrimary('plasma-blaster'),
  'arc-blaster': weaponPrimary('arc-blaster'),
};

/** A Survival weapon as a primary ability (Phase 3.21.8); a beam's cone is only nominal (its real shape: WeaponDef.shape). */
function weaponPrimary(id: WeaponId): PrimaryDef {
  const { name, shape, range, maxRise, impactMs, durationMs, cooldownMs, minIntervalMs } = WEAPONS[id];
  return { id, name, range, halfAngle: shape.kind === 'cone' ? shape.halfAngle : Math.atan(shape.halfWidth / range), maxRise, impactMs, durationMs, cooldownMs, minIntervalMs };
}

/**
 * Character strengths (Phase 3.20), in the team modes only (Aliens vs. Zombies and Survival; Free-for-All plays the base values):
 * aliens strike from far away, zombies close the distance fast. Each number is a multiplier on a base value that stays where it
 * is (PRIMARIES['energy-pulse'].range; the players' speeds in src/character/PlayerController.ts and the bots' in shared/bots.ts).
 * Only the functions below apply them, always to those base values and never to an already adjusted one, so a multiplier is
 * applied exactly once however it is changed. Page and server both call these functions; neither keeps its own copy.
 */
export const SPECIES_STRENGTHS = {
  /** Alien Energy Pulse reach: 3x the base 2.6 m (7.8 m). It still stops at the first solid in the way. */
  alienPulseRange: 3,
  /** Zombie movement (players walking and sprinting, Survival's zombies): 1.15x the base speeds. */
  zombieSpeed: 1.15,
} as const;

/**
 * Reach (m) of `primary` for a player on `team` (null: Free-for-All, the base reach). `team` is a team-mode marker, as in kitFor:
 * the strengths apply exactly when the mode has teams.
 */
export function primaryRange(primary: PrimaryId, team: TeamId | null): number {
  const base = PRIMARIES[primary].range;
  return team !== null && TEAM_SPECIES[team] === 'alien' && primary === 'energy-pulse' ? base * SPECIES_STRENGTHS.alienPulseRange : base;
}

/** Movement speed factor (1 = base) for a player on `team` (null: Free-for-All). */
export function moveSpeedFactor(team: TeamId | null): number {
  return team !== null && TEAM_SPECIES[team] === 'zombie' ? SPECIES_STRENGTHS.zombieSpeed : 1;
}

/** The server's movement factor for its zombie bots: the zombies' strength in a team mode, else 1. */
export function botSpeedFactor(teamMode: boolean): number {
  return teamMode ? SPECIES_STRENGTHS.zombieSpeed : 1;
}

/**
 * Slack (m) on the wall distance a page measures for its Energy Pulse, for small position differences between the page and the
 * server. Smaller than a player's radius (0.36 m): a player on the far side of even a thin wall has their centre at least that far
 * past it, so they are never reached through it.
 */
export const PULSE_WALL_SLACK = 0.3;

/** Teleport: a short hop forward (where the camera looks), never through walls or out of the town. */
export const TELEPORT = {
  id: 'teleport',
  name: 'Teleport',
  cooldownMs: 6000,
  /** Furthest hop (m); the page stops it before the first wall or solid, like walking would. */
  distance: 7,
  /** Shortest useful hop (m): closer to a wall than this, the page doesn't ask. */
  minDistance: 1.2,
  /** Server slack on the distance (m): positions are ~15 updates a second old. */
  slack: 1.6,
  /** Most height change of a hop (m): onto a step or a bench, off a low roof, never up a building. */
  maxRise: 2.5,
  maxDrop: 6,
  /** The vanish takes this long before the player reappears (ms, the effect only). */
  vanishMs: 160,
} as const;

/** Zombie Stomp: a bounce, then a magical green ring along the ground that tags opponents it reaches. */
export const STOMP = {
  id: 'zombie-stomp',
  name: 'Zombie Stomp',
  cooldownMs: 8000,
  /** The ring's reach (m, centre to centre) and the most height difference for a tag (m). */
  radius: 3.1,
  maxRise: 1.4,
  /** The bounce lands (and the ring starts) this long after Q (ms). */
  impactMs: 420,
} as const;

export const SPECIALS: Readonly<Record<SpecialId, SpecialDef>> = {
  teleport: { id: 'teleport', name: TELEPORT.name, cooldownMs: TELEPORT.cooldownMs },
  'zombie-stomp': { id: 'zombie-stomp', name: STOMP.name, cooldownMs: STOMP.cooldownMs },
};

/** Each species' team abilities. */
export const SPECIES_ABILITIES: Readonly<Record<SpeciesId, { primary: PrimaryId; special: SpecialId }>> = {
  alien: { primary: 'energy-pulse', special: 'teleport' },
  zombie: { primary: 'zombie-swipe', special: 'zombie-stomp' },
};

/** The species a team plays (Aliens vs. Zombies; Survival plays the aliens). */
export const TEAM_SPECIES: Readonly<Record<TeamId, SpeciesId>> = { aliens: 'alien', zombies: 'zombie' };

export const TEAM_IDS: readonly TeamId[] = ['aliens', 'zombies'];

export function isTeamId(value: unknown): value is TeamId {
  return value === 'aliens' || value === 'zombies';
}

/**
 * A player's abilities (Phase 3.16.5): their team's species abilities in a team mode, otherwise
 * those of the species they play. One function for the page and the server, so every mode (and
 * every remote character) agrees.
 */
export function kitFor(team: TeamId | null, species: SpeciesId): { primary: PrimaryId; special: SpecialId } {
  return SPECIES_ABILITIES[team ? TEAM_SPECIES[team] : species];
}

/** A player's abilities in a mode (see kitFor). */
export function abilitiesFor(mode: ModeDefinition, team: TeamId | null, species: SpeciesId): { primary: PrimaryId; special: SpecialId } {
  return kitFor(mode.rules.teams === 'none' ? null : team, species);
}

export function isSpecialId(value: unknown): value is SpecialId {
  return value === 'teleport' || value === 'zombie-stomp';
}

/**
 * Client → server special: [use counter, x, y, z]. The position is the Teleport destination the page
 * measured (the server can't see the map); the Stomp ignores it (it happens where the player is).
 * Returns a sanitised copy, or null if malformed.
 */
export type SpecialPayload = [seq: number, x: number, y: number, z: number];

export function parseSpecial(payload: unknown): SpecialPayload | null {
  if (!Array.isArray(payload) || payload.length !== 4) return null;
  const [seq, x, y, z] = payload as unknown[];
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!finite(seq) || !Number.isInteger(seq) || seq < 0 || seq > 0x7fffffff) return null;
  if (!finite(x) || !finite(y) || !finite(z)) return null;
  if (Math.abs(x) > 150 || Math.abs(z) > 150 || y < -20 || y > 60) return null;
  return [seq, x, y, z];
}
