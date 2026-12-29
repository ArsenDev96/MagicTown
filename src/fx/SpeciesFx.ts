import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  Points,
  PointsMaterial,
  type MeshBasicMaterial,
  type Object3D,
  type RingGeometry,
} from 'three';
import { PRIMARIES, STOMP, TELEPORT } from '../../shared/abilities.ts';
import { dotTexture, FX_COLORS, ringGeometries, ringMaterial } from './speciesArt';

/**
 * Species ability effects (Phase 3.16): the Energy Pulse, the Zombie Swipe, the Teleport's vanish and
 * arrival and the Zombie Stomp. Cartoon magic: expanding rings and sparkles, no lights, nothing
 * graphic.
 *
 * Cheap and allocation-free once built: a small pool of ring meshes (three shared geometries, one
 * material each for its fade) and ONE particle system (a single Points draw call, additive, fading
 * by darkening its vertex colours) shared by every effect. When the pools are full the oldest ring
 * or particle is reused.
 */

const RINGS = 14;
const PARTICLES = 320;
const GRAVITY = 5.5;

type RingKind = 'pulse' | 'swipe' | 'ground' | 'column';

interface Ring {
  mesh: Mesh;
  material: MeshBasicMaterial;
  kind: RingKind;
  start: number;
  duration: number;
  /** Start and end radius (m). */
  r0: number;
  r1: number;
  /** Where it starts and its heading (rad, world yaw). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Pulse: how far it travels forward; swipe: its sweep (rad). */
  travel: number;
  color: Color;
  opacity: number;
  active: boolean;
}

/** World direction a heading `yaw` faces (the characters' convention: local +z forward). */
const fx = (yaw: number) => Math.sin(yaw);
const fz = (yaw: number) => Math.cos(yaw);

/** The Energy Pulse travels at this height over the feet (m); a wall in its way is measured here too (Phase 3.20). */
export const PULSE_HEIGHT = 0.62;

export class SpeciesFx {
  private readonly rings: Ring[] = [];
  private nextRing = 0;
  private readonly points: Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly vel = new Float32Array(PARTICLES * 3);
  private readonly base = new Float32Array(PARTICLES * 3);
  private readonly age = new Float32Array(PARTICLES);
  private readonly life = new Float32Array(PARTICLES);
  /** Per particle: gravity scale (sparkles float, stomp blobs fall) and drag. */
  private readonly grav = new Float32Array(PARTICLES);
  private nextParticle = 0;
  private live = 0;
  private time = 0;
  /** The reach (m) the last Energy Pulse was drawn to (tests). */
  lastPulseReach = 0;
  readonly played: Record<'pulse' | 'swipe' | 'teleportOut' | 'teleportIn' | 'stomp' | 'convert' | 'frost' | 'bossRise' | 'bossSlam' | 'bossSummon' | 'bossRage' | 'bossFall' | 'shove' | 'muzzle' | 'plasmaHit' | 'arcHit' | 'echo' | 'crit' | 'shock' | 'crate', number> = {
    pulse: 0, swipe: 0, teleportOut: 0, teleportIn: 0, stomp: 0, convert: 0, frost: 0, bossRise: 0, bossSlam: 0, bossSummon: 0, bossRage: 0, bossFall: 0, shove: 0, muzzle: 0, plasmaHit: 0, arcHit: 0, echo: 0, crit: 0, shock: 0, crate: 0,
  };

  constructor(private readonly scene: Object3D) {
    const geos = ringGeometries();
    for (let i = 0; i < RINGS; i++) {
      const material = ringMaterial();
      const mesh = new Mesh(geos.full, material);
      mesh.name = 'AbilityRing';
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.rotation.order = 'YXZ';
      scene.add(mesh);
      this.rings.push({ mesh, material, kind: 'ground', start: 0, duration: 1, r0: 0, r1: 1, x: 0, y: 0, z: 0, yaw: 0, travel: 0, color: new Color(), opacity: 1, active: false });
    }
    this.pos = new Float32Array(PARTICLES * 3);
    this.col = new Float32Array(PARTICLES * 3);
    for (let i = 0; i < PARTICLES; i++) this.pos[i * 3 + 1] = -1e4;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.pos, 3));
    geometry.setAttribute('color', new BufferAttribute(this.col, 3));
    const material = new PointsMaterial({ size: 0.17, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, fog: false });
    this.points = new Points(geometry, material);
    this.points.name = 'AbilitySparkles';
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.visible = false;
    scene.add(this.points);
  }

  // --- Effects -----------------------------------------------------------------------------

  /**
   * Energy Pulse from a player at (x, y, z) facing `yaw`: rings and sparkles rush forward to `reach` (m; the base range unless
   * given: Phase 3.20's longer alien pulse, cut at the first wall). The sparkles fly as far, so the effect shows the real reach.
   * Phase 3.21.9: `wide`: Wide Pulse's factor on the spread; `echo`: the fainter second pulse of Echo Pulse.
   */
  pulse(x: number, y: number, z: number, yaw: number, reach: number = PRIMARIES['energy-pulse'].range, wide = 1, echo = false): void {
    this.played[echo ? 'echo' : 'pulse']++;
    this.lastPulseReach = reach;
    const far = Math.max(0.4, reach / PRIMARIES['energy-pulse'].range);
    const cy = y + PULSE_HEIGHT;
    if (echo) this.ring('pulse', x, cy, z, yaw, 0.06, 0.5 * wide, 0.36, FX_COLORS.pulseEdge, 0.65, reach);
    else {
      this.ring('pulse', x, cy, z, yaw, 0.12, 0.75 * wide, 0.34, FX_COLORS.pulse, 0.95, reach);
      this.ring('pulse', x, cy, z, yaw, 0.08, 0.5 * wide, 0.3, FX_COLORS.pulseEdge, 1, reach * 0.8);
      this.ring('pulse', x, cy, z, yaw, 0.05, 0.3 * wide, 0.24, FX_COLORS.teleport, 1, reach * 0.55);
    }
    for (let i = 0; i < (echo ? 10 : 26); i++) {
      const spread = (Math.random() - 0.5) * 0.9 * wide;
      const speed = (3 + Math.random() * 4.5) * far;
      const a = yaw + spread * 0.6;
      const c = i % 3 === 0 ? FX_COLORS.pulseEdge : i % 3 === 1 ? FX_COLORS.pulse : WHITE;
      this.particle(x + fx(yaw) * 0.35, cy + (Math.random() - 0.5) * 0.25, z + fz(yaw) * 0.35, fx(a) * speed, (Math.random() - 0.3) * 1.4, fz(a) * speed, 0.35 + Math.random() * 0.25, c, 0);
    }
  }

  /** Zombie Swipe: a green arc sweeps across the front, flinging little green sparkles. */
  swipe(x: number, y: number, z: number, yaw: number): void {
    this.played.swipe++;
    const reach = PRIMARIES['zombie-swipe'].range;
    this.ring('swipe', x, y + 0.72, z, yaw, reach * 0.55, reach * 0.95, 0.3, FX_COLORS.swipe, 0.9, 1.7);
    this.ring('swipe', x, y + 0.6, z, yaw, reach * 0.4, reach * 0.75, 0.26, FX_COLORS.stompEdge, 0.6, 1.5);
    for (let i = 0; i < 18; i++) {
      const h = -0.9 + (i / 17) * 1.8 + (Math.random() - 0.5) * 0.2;
      const a = yaw + h;
      const r = reach * (0.6 + Math.random() * 0.3);
      const speed = 1.2 + Math.random() * 2;
      const c = i % 2 ? FX_COLORS.swipe : FX_COLORS.stompEdge;
      this.particle(x + fx(a) * r, y + 0.55 + Math.random() * 0.4, z + fz(a) * r, fx(a) * speed, 1 + Math.random() * 1.6, fz(a) * speed, 0.45 + Math.random() * 0.3, c, 0.7);
    }
  }

  /** Teleport vanish at the start: a column of sparkles spirals up and a ring snaps shut. */
  teleportOut(x: number, y: number, z: number): void {
    this.played.teleportOut++;
    this.ring('ground', x, y + 0.05, z, 0, 0.9, 0.1, TELEPORT.vanishMs / 1000 + 0.2, FX_COLORS.teleport, 1, 0);
    this.ring('column', x, y + 0.5, z, 0, 0.5, 0.05, 0.3, FX_COLORS.teleportEdge, 0.9, 0);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 * 2;
      const r = 0.25 + Math.random() * 0.2;
      const c = i % 3 === 0 ? WHITE : i % 3 === 1 ? FX_COLORS.teleport : FX_COLORS.teleportEdge;
      this.particle(x + Math.cos(a) * r, y + 0.1 + (i / 30) * 1.1, z + Math.sin(a) * r, -Math.sin(a) * 1.4, 1.6 + Math.random() * 1.6, Math.cos(a) * 1.4, 0.45 + Math.random() * 0.25, c, -0.2);
    }
  }

  /** Teleport arrival: a bright pop, a ring bursting outward and sparkles raining down. */
  teleportIn(x: number, y: number, z: number): void {
    this.played.teleportIn++;
    this.ring('ground', x, y + 0.05, z, 0, 0.15, 1.3, 0.42, FX_COLORS.teleport, 1, 0);
    this.ring('column', x, y + 0.55, z, 0, 0.1, 0.85, 0.3, FX_COLORS.teleportEdge, 1, 0);
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 2.2;
      const c = i % 3 === 0 ? WHITE : i % 3 === 1 ? FX_COLORS.teleport : FX_COLORS.teleportEdge;
      this.particle(x, y + 0.5 + Math.random() * 0.4, z, Math.cos(a) * speed, 0.8 + Math.random() * 2, Math.sin(a) * speed, 0.5 + Math.random() * 0.3, c, 0.5);
    }
  }

  /** Zombie Stomp landing: two green rings race outward along the ground; green blobs bounce up. */
  stomp(x: number, y: number, z: number): void {
    this.played.stomp++;
    this.ring('ground', x, y + 0.06, z, 0, 0.3, STOMP.radius, 0.5, FX_COLORS.stomp, 1, 0);
    this.ring('ground', x, y + 0.08, z, 0, 0.2, STOMP.radius * 0.75, 0.42, FX_COLORS.stompEdge, 0.8, 0);
    this.ring('column', x, y + 0.25, z, 0, 0.4, 1.4, 0.3, FX_COLORS.swipe, 0.7, 0);
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2 + Math.random() * 0.2;
      const speed = 2.2 + Math.random() * 2.6;
      const c = i % 2 ? FX_COLORS.stomp : FX_COLORS.stompEdge;
      this.particle(x + Math.cos(a) * 0.4, y + 0.1, z + Math.sin(a) * 0.4, Math.cos(a) * speed, 2 + Math.random() * 2.5, Math.sin(a) * speed, 0.55 + Math.random() * 0.3, c, 1);
    }
  }

  /** Survival's Frost Touch (Phase 3.19.6): a zombie at (x, y, z) was slowed. A small icy ring at its feet and drifting frost. */
  frost(x: number, y: number, z: number): void {
    this.played.frost++;
    this.ring('ground', x, y + 0.06, z, 0, 0.25, 1.1, 0.5, FX_COLORS.frost, 0.9, 0);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 0.4 + Math.random() * 0.8;
      const c = i % 2 ? FX_COLORS.frost : FX_COLORS.frostEdge;
      this.particle(x + Math.cos(a) * 0.35, y + 0.3 + Math.random() * 1.1, z + Math.sin(a) * 0.35, Math.cos(a) * speed, 0.3 + Math.random() * 0.6, Math.sin(a) * speed, 0.6 + Math.random() * 0.3, c, 0.2);
    }
  }

  /**
   * An Energy Pulse pushes someone back (Phase 3.21.7): a small soft ring at their feet and a few violet sparkles trailing behind them,
   * opposite to the push (the unit direction (dx, dz) is the way they go). Subtle: no flash, nothing that hides the character.
   */
  shove(x: number, y: number, z: number, dx: number, dz: number): void {
    this.played.shove++;
    this.ring('ground', x, y + 0.06, z, 0, 0.18, 0.9, 0.28, FX_COLORS.pulseEdge, 0.7, 0);
    for (let i = 0; i < 7; i++) {
      const back = 0.6 + Math.random() * 1.2;
      this.particle(x - dx * 0.2 + (Math.random() - 0.5) * 0.4, y + 0.15 + Math.random() * 0.5, z - dz * 0.2 + (Math.random() - 0.5) * 0.4, -dx * back, 0.4 + Math.random() * 0.6, -dz * back, 0.25 + Math.random() * 0.15, i % 2 ? FX_COLORS.pulse : FX_COLORS.pulseEdge, 0.2);
    }
  }

  // --- Survival's Plasma and Arc Blasters (Phase 3.21.8; the bolts and the lightning themselves: WeaponFx) ---

  /** A shot leaves the muzzle at (x, y, z) towards (dx, dz): a small ring and a few sparks. */
  muzzle(x: number, y: number, z: number, dx: number, dz: number, color: Color, edge: Color): void {
    this.played.muzzle++;
    this.ring('pulse', x - dx * 0.35, y, z - dz * 0.35, Math.atan2(dx, dz), 0.05, 0.28, 0.16, edge, 0.95, 0.2);
    for (let i = 0; i < 6; i++) this.particle(x, y, z, dx * (2 + Math.random() * 2) + (Math.random() - 0.5) * 1.6, (Math.random() - 0.4) * 1.6, dz * (2 + Math.random() * 2) + (Math.random() - 0.5) * 1.6, 0.18 + Math.random() * 0.12, i % 2 ? color : edge, 0);
  }

  /** One spark left behind by a bolt. */
  trail(x: number, y: number, z: number, color: Color): void {
    this.particle(x, y, z, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, 0.22 + Math.random() * 0.12, color, 0);
  }

  /** A plasma bolt hits a zombie or a wall: a blue splash. */
  plasmaHit(x: number, y: number, z: number): void {
    this.played.plasmaHit++;
    this.ring('column', x, y - 0.3, z, 0, 0.08, 0.62, 0.26, FX_COLORS.plasma, 1, 0);
    this.ring('column', x, y - 0.15, z, 0, 0.05, 0.36, 0.2, FX_COLORS.plasmaEdge, 1, 0);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, speed = 1.6 + Math.random() * 2.2;
      this.particle(x, y, z, Math.cos(a) * speed, (Math.random() - 0.2) * 2.6, Math.sin(a) * speed, 0.28 + Math.random() * 0.2, i % 3 === 0 ? WHITE : i % 3 === 1 ? FX_COLORS.plasma : FX_COLORS.plasmaEdge, 0.5);
    }
  }

  /** Lightning strikes a zombie: a quick crackle round its body (`power` 1: the first and strongest). */
  arcHit(x: number, y: number, z: number, power: number): void {
    this.played.arcHit++;
    this.ring('ground', x, y - 0.6, z, 0, 0.15, 0.4 + 0.5 * power, 0.24, FX_COLORS.arc, 0.9, 0);
    const n = Math.round(6 + 8 * power);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.2 + Math.random() * 0.25;
      this.particle(x + Math.cos(a) * r, y + (Math.random() - 0.5) * 0.9, z + Math.sin(a) * r, Math.cos(a) * 1.4, (Math.random() - 0.3) * 2.2, Math.sin(a) * 1.4, 0.2 + Math.random() * 0.22, i % 2 ? FX_COLORS.arc : FX_COLORS.arcEdge, 0);
    }
  }

  /** Critical Charge (Phase 3.21.9): a critical hit at a zombie's body: a gold flash over the blue splash. */
  crit(x: number, y: number, z: number): void {
    this.played.crit++;
    this.ring('column', x, y - 0.25, z, 0, 0.12, 0.95, 0.34, FX_COLORS.gold, 1, 0);
    this.ring('column', x, y + 0.15, z, 0, 0.08, 0.6, 0.26, FX_COLORS.rageEdge, 1, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, speed = 2.4 + Math.random() * 1.4;
      this.particle(x, y + 0.1, z, Math.cos(a) * speed, 1 + Math.random() * 2, Math.sin(a) * speed, 0.35 + Math.random() * 0.2, i % 3 ? FX_COLORS.gold : WHITE, 0.6);
    }
  }

  /** A mystery crate springs open (Phase 3.21.11): a burst of its reward's colour and gold out of the box. */
  crateOpen(x: number, y: number, z: number, color: Color): void {
    this.played.crate++;
    this.ring('ground', x, y + 0.07, z, 0, 0.4, 1.7, 0.5, color, 0.95, 0);
    this.ring('column', x, y + 0.5, z, 0, 0.3, 0.8, 0.45, FX_COLORS.gold, 0.9, 0);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.3, speed = 0.7 + Math.random() * 1.5;
      this.particle(x + Math.cos(a) * 0.2, y + 0.6, z + Math.sin(a) * 0.2, Math.cos(a) * speed, 2 + Math.random() * 2.2, Math.sin(a) * speed, 0.5 + Math.random() * 0.35, i % 3 === 0 ? WHITE : i % 3 === 1 ? FX_COLORS.gold : color, 0.7);
    }
  }

  /** Paralysis (Phase 3.21.9): a zombie at (x, y, z) was slowed by the lightning: a yellow ring closes round its feet, sparks cling to its legs. */
  shock(x: number, y: number, z: number): void {
    this.played.shock++;
    this.ring('ground', x, y + 0.07, z, 0, 1, 0.35, 0.55, FX_COLORS.arcEdge, 0.95, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.particle(x + Math.cos(a) * 0.4, y + 0.1 + Math.random() * 0.5, z + Math.sin(a) * 0.4, -Math.sin(a) * 0.9, 0.2 + Math.random() * 0.4, Math.cos(a) * 0.9, 0.45 + Math.random() * 0.25, i % 2 ? FX_COLORS.arcEdge : FX_COLORS.arc, 0);
    }
  }

  /** A player became a zombie (made for Phase 3.17's Infection; no current mode plays it, kept for reuse). A short green burst: a ring, a column and sparkles rising and falling. Playful, nothing graphic. */
  convert(x: number, y: number, z: number): void {
    this.played.convert++;
    this.ring('ground', x, y + 0.06, z, 0, 0.2, 1.7, 0.45, FX_COLORS.stomp, 0.95, 0);
    this.ring('column', x, y + 0.5, z, 0, 0.25, 0.8, 0.4, FX_COLORS.swipe, 0.8, 0);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 0.8 + Math.random() * 1.6;
      const c = i % 3 === 0 ? WHITE : i % 3 === 1 ? FX_COLORS.stomp : FX_COLORS.stompEdge;
      this.particle(x + Math.cos(a) * 0.3, y + 0.2 + Math.random() * 0.5, z + Math.sin(a) * 0.3, Math.cos(a) * speed, 1.6 + Math.random() * 1.8, Math.sin(a) * speed, 0.5 + Math.random() * 0.3, c, 0.6);
    }
  }

  // --- Survival's boss (Phase 3.19.9): the same rings and sparkles, bigger ----------------------

  /** The Zombie King rises at (x, y, z): green rings spread from where he climbs out, columns of light climb, sparks float up. */
  bossRise(x: number, y: number, z: number): void {
    this.played.bossRise++;
    this.ring('ground', x, y + 0.06, z, 0, 0.5, 4.2, 1.1, FX_COLORS.king, 1, 0);
    this.ring('ground', x, y + 0.08, z, 0, 0.3, 2.6, 0.9, FX_COLORS.kingPurple, 0.9, 0);
    for (let k = 0; k < 3; k++) this.ring('column', x, y + 0.4 + k * 1.1, z, 0, 0.6, 1.6 - k * 0.3, 0.9 + k * 0.15, k % 2 ? FX_COLORS.kingPurple : FX_COLORS.king, 0.75, 0);
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.4 + Math.random() * 1.6;
      const c = i % 3 === 0 ? FX_COLORS.kingEdge : i % 3 === 1 ? FX_COLORS.king : FX_COLORS.kingPurple;
      this.particle(x + Math.cos(a) * r, y + 0.1 + Math.random() * 0.6, z + Math.sin(a) * r, Math.cos(a) * 0.4, 2 + Math.random() * 3, Math.sin(a) * 0.4, 1 + Math.random() * 0.6, c, -0.05);
    }
  }

  /** His Ground Slam lands at (x, y, z) with `radius` m: shock rings race out to the edge, clods of light bounce up and fall. */
  bossSlam(x: number, y: number, z: number, radius: number): void {
    this.played.bossSlam++;
    this.ring('ground', x, y + 0.06, z, 0, 0.6, radius, 0.55, FX_COLORS.rageEdge, 1, 0);
    this.ring('ground', x, y + 0.09, z, 0, 0.4, radius * 0.8, 0.5, FX_COLORS.king, 0.9, 0);
    this.ring('ground', x, y + 0.12, z, 0, 0.3, radius * 1.05, 0.75, FX_COLORS.kingEdge, 0.55, 0);
    this.ring('column', x, y + 0.3, z, 0, 0.8, 2.4, 0.35, FX_COLORS.rageEdge, 0.7, 0);
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2 + Math.random() * 0.15;
      const speed = 4 + Math.random() * 5;
      const c = i % 3 === 0 ? FX_COLORS.rageEdge : i % 3 === 1 ? FX_COLORS.king : FX_COLORS.kingEdge;
      this.particle(x + Math.cos(a) * 0.8, y + 0.15, z + Math.sin(a) * 0.8, Math.cos(a) * speed, 2.5 + Math.random() * 3.5, Math.sin(a) * speed, 0.6 + Math.random() * 0.35, c, 1);
    }
  }

  /** He summons: a purple and green ring round him and sparks swirling up (the risen zombies appear within it). */
  bossSummon(x: number, y: number, z: number, radius: number): void {
    this.played.bossSummon++;
    this.ring('ground', x, y + 0.06, z, 0, radius * 0.4, radius, 0.9, FX_COLORS.kingPurple, 0.95, 0);
    this.ring('ground', x, y + 0.08, z, 0, radius * 0.3, radius * 0.8, 0.8, FX_COLORS.king, 0.8, 0);
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, r = radius * (0.45 + Math.random() * 0.55);
      const c = i % 2 ? FX_COLORS.kingPurple : FX_COLORS.king;
      this.particle(x + Math.cos(a) * r, y + 0.1, z + Math.sin(a) * r, -Math.sin(a) * 1.2, 1.5 + Math.random() * 2, Math.cos(a) * 1.2, 0.8 + Math.random() * 0.4, c, 0.1);
    }
  }

  /** He flies into a rage: red and amber rings burst from him, embers rise. */
  bossRage(x: number, y: number, z: number): void {
    this.played.bossRage++;
    this.ring('ground', x, y + 0.06, z, 0, 0.6, 3.6, 0.7, FX_COLORS.rage, 1, 0);
    this.ring('column', x, y + 1.2, z, 0, 0.6, 1.8, 0.6, FX_COLORS.rageEdge, 0.8, 0);
    this.ring('column', x, y + 2.6, z, 0, 0.4, 1.4, 0.7, FX_COLORS.rage, 0.7, 0);
    for (let i = 0; i < 50; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.3 + Math.random() * 1.2;
      const c = i % 2 ? FX_COLORS.rage : FX_COLORS.rageEdge;
      this.particle(x + Math.cos(a) * r, y + 0.5 + Math.random() * 2.5, z + Math.sin(a) * r, Math.cos(a) * 1.5, 1 + Math.random() * 2.5, Math.sin(a) * 1.5, 0.7 + Math.random() * 0.4, c, -0.1);
    }
  }

  /** He falls: a wide gold and green ring, columns of light and a shower of gold sparks (playful, nothing graphic). */
  bossFall(x: number, y: number, z: number): void {
    this.played.bossFall++;
    this.ring('ground', x, y + 0.06, z, 0, 0.5, 6, 1.2, FX_COLORS.gold, 1, 0);
    this.ring('ground', x, y + 0.09, z, 0, 0.4, 4, 1, FX_COLORS.king, 0.9, 0);
    for (let k = 0; k < 4; k++) this.ring('column', x, y + 0.4 + k * 1.2, z, 0, 0.5, 1.8 - k * 0.25, 1 + k * 0.2, k % 2 ? FX_COLORS.gold : FX_COLORS.kingEdge, 0.8, 0);
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 3.5;
      const c = i % 3 === 0 ? WHITE : i % 3 === 1 ? FX_COLORS.gold : FX_COLORS.king;
      this.particle(x + Math.cos(a) * 0.5, y + 0.8 + Math.random() * 2, z + Math.sin(a) * 0.5, Math.cos(a) * speed, 3 + Math.random() * 4, Math.sin(a) * speed, 0.9 + Math.random() * 0.6, c, 0.7);
    }
  }

  // --- Pools -------------------------------------------------------------------------------

  private ring(kind: RingKind, x: number, y: number, z: number, yaw: number, r0: number, r1: number, duration: number, color: Color, opacity: number, travel: number): void {
    // Prefer a free ring; else reuse the oldest one.
    let ring = this.rings.find((r) => !r.active);
    if (!ring) {
      ring = this.rings[this.nextRing];
      this.nextRing = (this.nextRing + 1) % RINGS;
    }
    const geos = ringGeometries();
    const geometry: RingGeometry = kind === 'swipe' ? geos.arc : kind === 'pulse' ? geos.thin : geos.full;
    ring.mesh.geometry = geometry;
    Object.assign(ring, { kind, x, y, z, yaw, r0, r1, duration, opacity, travel, start: this.time, active: true });
    ring.color.copy(color);
    ring.material.color.copy(color);
    ring.mesh.visible = true;
    this.updateRing(ring);
  }

  private particle(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: Color, gravity: number): void {
    const i = this.nextParticle;
    this.nextParticle = (this.nextParticle + 1) % PARTICLES;
    if (this.life[i] <= 0 || this.age[i] >= this.life[i]) this.live++;
    const k = i * 3;
    this.pos[k] = x;
    this.pos[k + 1] = y;
    this.pos[k + 2] = z;
    this.vel[k] = vx;
    this.vel[k + 1] = vy;
    this.vel[k + 2] = vz;
    this.base[k] = color.r;
    this.base[k + 1] = color.g;
    this.base[k + 2] = color.b;
    this.age[i] = 0;
    this.life[i] = life;
    this.grav[i] = gravity;
    this.points.visible = true;
  }

  private updateRing(r: Ring): void {
    const u = Math.min(1, (this.time - r.start) / r.duration);
    const ease = 1 - (1 - u) * (1 - u) * (1 - u);
    const radius = r.r0 + (r.r1 - r.r0) * ease;
    const m = r.mesh;
    if (r.kind === 'pulse') {
      // Upright ring facing forward, rushing ahead.
      const d = r.travel * ease;
      m.position.set(r.x + fx(r.yaw) * (0.35 + d), r.y, r.z + fz(r.yaw) * (0.35 + d));
      m.rotation.set(0, r.yaw, 0);
      m.scale.set(radius, radius, 1);
    } else if (r.kind === 'swipe') {
      // Flat arc in front, sweeping from the right side across to the left.
      const h = -r.travel / 2 + r.travel * ease;
      m.position.set(r.x, r.y, r.z);
      m.rotation.set(-Math.PI / 2, r.yaw + h * 0.6 - Math.PI / 2, 0);
      m.scale.set(radius, radius, 1);
    } else if (r.kind === 'column') {
      m.position.set(r.x, r.y + 0.4 * ease, r.z);
      m.rotation.set(-Math.PI / 2, 0, 0);
      m.scale.set(radius, radius, 1);
    } else {
      m.position.set(r.x, r.y, r.z);
      m.rotation.set(-Math.PI / 2, 0, 0);
      m.scale.set(radius, radius, 1);
    }
    const fade = u < 0.15 ? u / 0.15 : 1 - smoothstep((u - 0.15) / 0.85);
    r.material.opacity = r.opacity * fade;
  }

  /** Animates everything (`dt` seconds). */
  update(dt: number): void {
    this.time += dt;
    for (const r of this.rings) {
      if (!r.active) continue;
      if (this.time - r.start >= r.duration) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      this.updateRing(r);
    }
    if (this.live <= 0) {
      this.points.visible = false;
      return;
    }
    let live = 0;
    const drag = Math.exp(-2.2 * dt);
    for (let i = 0; i < PARTICLES; i++) {
      if (this.life[i] <= 0) continue;
      const k = i * 3;
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      if (t >= 1) {
        this.life[i] = 0;
        this.col[k] = this.col[k + 1] = this.col[k + 2] = 0;
        this.pos[k + 1] = -1e4;
        continue;
      }
      live++;
      this.vel[k] *= drag;
      this.vel[k + 2] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - GRAVITY * this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      // Twinkle, then fade out.
      const f = (1 - t * t) * (0.75 + 0.25 * Math.sin(this.age[i] * 40 + i));
      this.col[k] = this.base[k] * f;
      this.col[k + 1] = this.base[k + 1] * f;
      this.col[k + 2] = this.base[k + 2] * f;
    }
    this.live = live;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  /** Forgets the counts (after the start-up warm-up, which plays each effect once out of sight). */
  resetCounts(): void {
    for (const k of Object.keys(this.played) as (keyof SpeciesFx['played'])[]) this.played[k] = 0;
  }

  /** Tests and debugging. */
  describe(): { rings: number; particles: number; played: Record<string, number> } {
    return { rings: this.rings.filter((r) => r.active).length, particles: this.live, played: { ...this.played } };
  }

  dispose(): void {
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.material.dispose();
    }
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    (this.points.material as PointsMaterial).dispose();
  }
}

const WHITE = new Color('#ffffff');

function smoothstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}
