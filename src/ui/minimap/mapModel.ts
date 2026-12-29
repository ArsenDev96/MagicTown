/**
 * Mini-map model (Phase 3.16.7): the pure parts, with no DOM and no canvas, so the tests can check
 * the coordinate conversion and the visibility rules directly.
 *
 * Orientation: north-up. North is -z (the way the spawn faces), east is +x; on the map north is up.
 * A facing yaw points along (sin yaw, cos yaw) in the world, which is (sin yaw, cos yaw) on screen
 * (screen y grows towards +z, i.e. south).
 *
 * Visibility policy (the same on the compact and the full map):
 * - the local player is always shown;
 * - teammates are always shown while they are in the game (a knocked-out one is shown faded);
 * - an opponent is never shown for walking, sprinting, jumping, collecting or Teleporting. The only
 *   thing that puts an opponent on the map is a radar ping from the server (an accepted offensive
 *   action), shown at the place of that action for RADAR_SHOW_S seconds and not following them.
 * A teammate is a player on my team; with no team (Free-for-All) everybody else is an opponent, so a
 * player's species never decides it. Teams are read live on every update, so a team that changes
 * during a game (no current mode does this) is followed without any special case.
 */
import type { TeamId } from '../../../shared/modes.ts';
import { RADAR_REVEAL_MS } from '../../../shared/protocol.ts';

/** Half-width of the compact map's view of the town (m). */
export const COMPACT_RADIUS_M = 42;
/** How long a revealed opponent stays on the map (s): the server's reveal time. */
export const RADAR_SHOW_S = RADAR_REVEAL_MS / 1000;
/** The pulse ring expands for this long (s) after a ping; the marker holds full strength for HOLD_S, then fades out. */
export const RADAR_PULSE_S = 1;
export const RADAR_HOLD_S = 1.2;
/** Markers outside the view are pinned to the rim at this fraction of the radius. */
export const RIM_FRACTION = 0.9;
/** Dynamic markers are redrawn at this rate (Hz). */
export const MAP_RATE_HZ = 12;

export type Relation = 'ally' | 'foe';

/** Is `theirs` a teammate of `mine`? No team on either side (Free-for-All, or no team yet) means an opponent. */
export function relationOf(mine: TeamId | null, theirs: TeamId | null): Relation {
  return mine !== null && theirs !== null && mine === theirs ? 'ally' : 'foe';
}

/** Strength (0–1) of a ping `ageS` seconds after the action: full, then a gradual fade to nothing at RADAR_SHOW_S. */
export function foeAlpha(ageS: number): number {
  if (!(ageS >= 0) || ageS >= RADAR_SHOW_S) return 0;
  if (ageS <= RADAR_HOLD_S) return 1;
  const k = (ageS - RADAR_HOLD_S) / (RADAR_SHOW_S - RADAR_HOLD_S);
  return 1 - k * k * (3 - 2 * k);
}

/** Progress (0–1) of the expanding pulse ring, or -1 once it is over. */
export function pulseProgress(ageS: number): number {
  return ageS >= 0 && ageS < RADAR_PULSE_S ? ageS / RADAR_PULSE_S : -1;
}

/** A rectangle of the world shown on a map of `w` × `h` pixels, with north up. */
export interface MapView {
  /** World point at the centre of the map. */
  cx: number;
  cz: number;
  /** Pixels per metre. */
  scale: number;
  w: number;
  h: number;
}

export interface Point2 { x: number; y: number }

/** World (x, z) → map pixels. */
export function worldToMap(v: MapView, x: number, z: number, out: Point2): Point2 {
  out.x = v.w / 2 + (x - v.cx) * v.scale;
  out.y = v.h / 2 + (z - v.cz) * v.scale;
  return out;
}

/** Map pixels → world (x, z); the inverse of worldToMap. */
export function mapToWorld(v: MapView, px: number, py: number, out: Point2): Point2 {
  out.x = v.cx + (px - v.w / 2) / v.scale;
  out.y = v.cz + (py - v.h / 2) / v.scale;
  return out;
}

/** The compact map: centred on a world point, `radiusM` from the centre to the rim, `size` pixels across. */
export function compactView(cx: number, cz: number, size: number, radiusM = COMPACT_RADIUS_M, out: MapView = { cx: 0, cz: 0, scale: 1, w: 0, h: 0 }): MapView {
  out.cx = cx; out.cz = cz; out.w = out.h = size; out.scale = size / (2 * radiusM);
  return out;
}

/** The full map: the whole town (`bounds`) fitted into w × h pixels with a margin (m). */
export function fullView(bounds: { minX: number; minZ: number; maxX: number; maxZ: number }, w: number, h: number, marginM = 4, out: MapView = { cx: 0, cz: 0, scale: 1, w: 0, h: 0 }): MapView {
  const bw = bounds.maxX - bounds.minX + marginM * 2, bh = bounds.maxZ - bounds.minZ + marginM * 2;
  out.cx = (bounds.minX + bounds.maxX) / 2; out.cz = (bounds.minZ + bounds.maxZ) / 2;
  out.w = w; out.h = h; out.scale = Math.min(w / bw, h / bh);
  return out;
}

export type MarkerKind = 'self' | 'ally' | 'foe' | 'power';

/** One thing to draw. Instances are pooled by the map and rewritten every update. */
export interface Marker {
  kind: MarkerKind;
  /** Player id (self: -1) or collectible id. */
  id: number;
  /** Power-up kind (power markers only). */
  what: string;
  /** World position and facing. */
  x: number;
  z: number;
  yaw: number;
  /** Map pixels (clamped to the rim when `edge`). */
  mx: number;
  my: number;
  /** Outside the view: pinned to the rim and drawn smaller and fainter. */
  edge: boolean;
  /** Opacity 0–1 (foe: the fade; ally: lower while knocked out). */
  alpha: number;
  /** Foe: seconds since the action; ally: 1 while knocked out. */
  age: number;
  down: boolean;
}

export function newMarker(): Marker {
  return { kind: 'self', id: 0, what: '', x: 0, z: 0, yaw: 0, mx: 0, my: 0, edge: false, alpha: 1, age: 0, down: false };
}

/** What the map reads from the game on each update. */
export interface MapSources {
  /** The local player (null: nothing is shown). */
  self: { x: number; z: number; yaw: number } | null;
  myTeam: TeamId | null;
  /** Every other player in the game with their displayed position (a callback, so nothing is allocated). */
  forEachPlayer(visit: (id: number, x: number, z: number, yaw: number, team: TeamId | null, down: boolean) => void): void;
  /** The server's radar pings: opponent id → where, and when (local s). */
  radar: ReadonlyMap<number, { x: number; z: number; at: number }>;
  /** Power-ups lying in the town, and Survival's mystery crates (Phase 3.21.11; negative ids, kind 'crate'). */
  powerups: ReadonlyMap<number, { kind: string; x: number; z: number }>;
  /** Local time (s). */
  now: number;
}

/**
 * Fills `out` (reused, in draw order: power-ups, teammates, opponents' pings, then the local player
 * on top) and returns how many markers there are. `rimR` is the rim's radius in pixels (circular map),
 * or 0 for a rectangular map where nothing is pinned (everything is inside the town).
 */
export function planMarkers(src: MapSources, view: MapView, rimR: number, out: Marker[]): number {
  let n = 0;
  const p = { x: 0, y: 0 };
  const take = (): Marker => (out[n] ??= newMarker());
  const place = (m: Marker, x: number, z: number, pin: boolean): void => {
    m.x = x; m.z = z;
    worldToMap(view, x, z, p);
    m.edge = false;
    if (pin && rimR > 0) {
      const dx = p.x - view.w / 2, dy = p.y - view.h / 2;
      const d = Math.hypot(dx, dy);
      if (d > rimR * RIM_FRACTION) {
        const k = (rimR * RIM_FRACTION) / d;
        p.x = view.w / 2 + dx * k;
        p.y = view.h / 2 + dy * k;
        m.edge = true;
      }
    }
    m.mx = p.x; m.my = p.y;
  };
  // Power-ups: only those inside the view (a rim of icons would only be clutter). Mystery crates (at most two) stay on the rim when farther away:
  // they are worth a walk.
  for (const [id, c] of src.powerups) {
    worldToMap(view, c.x, c.z, p);
    const inside = rimR > 0 ? Math.hypot(p.x - view.w / 2, p.y - view.h / 2) <= rimR - 4 : p.x >= 0 && p.y >= 0 && p.x <= view.w && p.y <= view.h;
    const crate = c.kind === 'crate';
    if (!inside && !crate) continue;
    const m = take();
    m.kind = 'power'; m.id = id; m.what = c.kind; m.yaw = 0; m.alpha = 1; m.age = 0; m.down = false;
    place(m, c.x, c.z, crate);
    n++;
  }
  // Teammates: always, wherever they are; opponents are never read from here.
  src.forEachPlayer((id, x, z, yaw, team, down) => {
    if (relationOf(src.myTeam, team) !== 'ally') return;
    const m = take();
    m.kind = 'ally'; m.id = id; m.what = ''; m.yaw = yaw; m.down = down; m.alpha = down ? 0.4 : 1; m.age = down ? 1 : 0;
    place(m, x, z, true);
    n++;
  });
  // Opponents: only a ping that has not run out, at the place of the action.
  for (const [id, r] of src.radar) {
    const age = src.now - r.at;
    const a = foeAlpha(age);
    if (a <= 0) continue;
    const m = take();
    m.kind = 'foe'; m.id = id; m.what = ''; m.yaw = 0; m.down = false; m.alpha = a; m.age = age;
    place(m, r.x, r.z, true);
    n++;
  }
  if (src.self) {
    const m = take();
    m.kind = 'self'; m.id = -1; m.what = ''; m.yaw = src.self.yaw; m.alpha = 1; m.age = 0; m.down = false;
    place(m, src.self.x, src.self.z, true);
    n++;
  }
  return n;
}
