import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  SRGBColorSpace,
} from 'three';
import type { TeamId } from '../../shared/modes.ts';

/**
 * Shared art for the species abilities and teams (Phase 3.16): colours, the alien's energy orb, ring
 * geometries and a soft dot texture. Everything here is built once and shared by every character
 * and effect (no per-player geometry or textures).
 */

/** Team colours: purple for the aliens, green for the zombies (always shown with an icon or text too). */
export const TEAM_COLORS: Record<TeamId, string> = { aliens: '#8a4fe0', zombies: '#4f9e2a' };
/** Lighter versions for text on dark backgrounds and glows. */
export const TEAM_LIGHT: Record<TeamId, string> = { aliens: '#c9a8ff', zombies: '#a6ec7c' };

/** Effect colours. */
export const FX_COLORS = {
  pulse: new Color('#a774ff'),
  pulseEdge: new Color('#5fc4ff'),
  teleport: new Color('#b98bff'),
  teleportEdge: new Color('#6fd0ff'),
  swipe: new Color('#7be04a'),
  stomp: new Color('#8eea5a'),
  stompEdge: new Color('#d8ff7a'),
  /** Survival's Frost Touch upgrade (Phase 3.19.6): icy blue. */
  frost: new Color('#8fd8ff'),
  frostEdge: new Color('#e6f7ff'),
  /** Survival's Zombie King (Phase 3.19.9): his glowing green, his purple, his rage, and the gold of his fall. */
  king: new Color('#7dff4a'),
  kingEdge: new Color('#d4ffb0'),
  kingPurple: new Color('#9a5cff'),
  rage: new Color('#ff4a2e'),
  rageEdge: new Color('#ffb43a'),
  gold: new Color('#ffd65a'),
  /** Survival's Plasma Blaster (deep blue) and Arc Blaster (electric lilac and yellow) (Phase 3.21.8). */
  plasma: new Color('#3f8cff'),
  plasmaEdge: new Color('#a8e2ff'),
  arc: new Color('#6f45ff'),
  arcCore: new Color('#f3edff'),
  arcEdge: new Color('#fff2a0'),
} as const;

let orbParts: { core: SphereGeometry; halo: SphereGeometry; coreMat: MeshBasicMaterial; haloMat: MeshBasicMaterial } | null = null;

/** The alien's energy orb, held in the hand while the Energy Pulse is the primary ability (body-local units). */
export function createEnergyOrb(): Group {
  orbParts ??= {
    core: new SphereGeometry(0.055, 12, 8),
    halo: new SphereGeometry(0.09, 12, 8),
    coreMat: new MeshBasicMaterial({ color: '#e9dcff', toneMapped: false }),
    haloMat: new MeshBasicMaterial({ color: '#8f5cff', transparent: true, opacity: 0.45, depthWrite: false, blending: AdditiveBlending, toneMapped: false }),
  };
  const g = new Group();
  g.name = 'EnergyOrb';
  const core = new Mesh(orbParts.core, orbParts.coreMat);
  const halo = new Mesh(orbParts.halo, orbParts.haloMat);
  core.castShadow = halo.castShadow = false;
  halo.renderOrder = 2;
  g.add(core, halo);
  return g;
}

/** The orb's halo material (one for everyone): main.ts makes it pulse gently. */
export function energyOrbHalo(): MeshBasicMaterial | null {
  return orbParts?.haloMat ?? null;
}

let rings: { full: RingGeometry; arc: RingGeometry; thin: RingGeometry } | null = null;

/** A full ring (radius 1), a 140° arc (the swipe's trail) and a thin full ring, all in the XY plane. */
export function ringGeometries(): { full: RingGeometry; arc: RingGeometry; thin: RingGeometry } {
  rings ??= {
    full: new RingGeometry(0.72, 1, 40, 1),
    arc: new RingGeometry(0.62, 1, 24, 1, -1.22, 2.44),
    thin: new RingGeometry(0.9, 1, 40, 1),
  };
  return rings;
}

/** A see-through, additive material for one effect ring (its opacity animates, so each ring has its own). */
export function ringMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false, fog: false });
}

let dot: CanvasTexture | null = null;

/** Soft round dot with a bright centre (sparkles and magic particles). */
export function dotTexture(): CanvasTexture {
  if (dot) return dot;
  const size = 32;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.25)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  dot = new CanvasTexture(c);
  dot.colorSpace = SRGBColorSpace;
  return dot;
}

let markers: { geometry: RingGeometry; materials: Record<TeamId, MeshBasicMaterial> } | null = null;

/**
 * Team marker (Phase 3.16): a flat ring on the ground around a character, in the team's colour, so
 * team mates and opponents are told apart at a glance. One geometry and two materials for everyone.
 */
export function createTeamMarker(): Mesh {
  markers ??= {
    geometry: new RingGeometry(0.42, 0.5, 32, 1),
    materials: {
      aliens: new MeshBasicMaterial({ color: TEAM_COLORS.aliens, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }),
      zombies: new MeshBasicMaterial({ color: TEAM_COLORS.zombies, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }),
    },
  };
  const m = new Mesh(markers.geometry, markers.materials.aliens);
  m.name = 'TeamMarker';
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.02;
  m.renderOrder = 1;
  m.castShadow = m.receiveShadow = false;
  m.visible = false;
  return m;
}

/** Shows a team marker in the team's colour, or hides it (no team). */
export function setTeamMarker(marker: Mesh, team: TeamId | null): void {
  marker.visible = !!team && !!markers;
  if (team && markers) marker.material = markers.materials[team];
}
