import {
  Group,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Ray,
} from 'three';
import { SNOWMAN, SNOWMAN_CYCLE_MS, SNOWMAN_SPOTS } from '../../../../shared/snowmen';
import type { QualityLevel } from '../../../core/quality';
import type { Heightfield } from '../../Heightfield';
import { SnowBursts } from './SnowBursts';
import { SnowmanChoreography, type SoundCue } from './snowmanAnim';
import { buildSnowman, disposeSnowmanTemplates, PART_COUNT, type SnowmanStyle } from './snowmanModel';

/**
 * The interactive snowmen of Christmas Town (Phase 3.9.5).
 *
 * Kept apart from the static decoration batches: one mesh (one draw call) per snowman, with its
 * own small rig (ten part matrices, applied in the vertex shader: snowmanRig below) so it can fall
 * apart and rebuild. All snowmen share one shader program and the snow-burst pool.
 *
 * State: when each snowman was knocked over (performance.now() ms), set from the server (or
 * locally while offline). Poses are computed only for snowmen that are down or rebuilding, and
 * only while Christmas Town is shown; a standing snowman costs no CPU at all. The state is kept
 * while Winter Mode is off, so turning it back on shows each snowman where its fall really is.
 */

export interface SnowmanPlacement {
  yaw: number;
  style: SnowmanStyle;
}

interface Item {
  id: number;
  mesh: Mesh;
  full: BufferGeometry;
  low: BufferGeometry;
  choreo: SnowmanChoreography;
  parts: Float32Array;
  material: MeshStandardMaterial;
  depth: MeshDepthMaterial;
  /** Click targets (world space). */
  hit: Sphere[];
  floorY: number;
  /** ms after the click at the last update (-1 = standing). */
  lastT: number;
}

const RIG_COMMON = /* glsl */ `
attribute float aPart;
uniform mat4 uParts[${PART_COUNT}];`;

/** Clone of the snowman material with this snowman's part matrices. */
function rigMaterial(parts: Float32Array): { material: MeshStandardMaterial; depth: MeshDepthMaterial } {
  const uniform = { value: parts };
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, name: 'snowman_rig' });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uParts = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${RIG_COMMON}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nmat4 rigM = uParts[int(aPart + 0.5)];\nobjectNormal = mat3(rigM) * objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (rigM * vec4(transformed, 1.0)).xyz;');
  };
  material.customProgramCacheKey = () => 'koreez-snowman-rig';
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, name: 'snowman_rig_depth' });
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uParts = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${RIG_COMMON}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (uParts[int(aPart + 0.5)] * vec4(transformed, 1.0)).xyz;');
  };
  depth.customProgramCacheKey = () => 'koreez-snowman-rig-depth';
  return { material, depth };
}

export interface SnowmenStats {
  built: boolean;
  snowmen: number;
  /** [id, ms since it fell] for every snowman down or rebuilding. */
  active: [number, number][];
  trianglesEach: { full: number[]; low: number[] };
  bursts: number;
  /** Poses computed since load (for tests: no work while idle). */
  poseUpdates: number;
  /** Sound cues fired since load (Phase 3.11). */
  soundCues: number;
}

export class InteractiveSnowmen {
  readonly object = new Group();
  readonly bursts = new SnowBursts();
  private readonly items: Item[] = [];
  /** performance.now() ms when each snowman fell (absent = standing). Kept even before the build. */
  private readonly fellAt = new Map<number, number>();
  private detail = true;
  private built = false;
  private poseUpdates = 0;
  /** Sound cues of the collapse and rebuild (Phase 3.11): called once each, at the snowman's part. */
  onSound: ((kind: SoundCue['kind'], x: number, y: number, z: number, variant?: number) => void) | null = null;
  private soundCues = 0;
  private readonly v = new Vector3();
  private readonly hitPoint = new Vector3();

  constructor() {
    this.object.name = 'christmas-snowmen';
    this.object.matrixAutoUpdate = false;
    this.object.add(this.bursts.object);
  }

  /** Builds every snowman (once, with the rest of Christmas Town). */
  build(ground: Heightfield, placements: readonly SnowmanPlacement[]): void {
    if (this.built) return;
    this.built = true;
    SNOWMAN_SPOTS.forEach((spot, id) => {
      const pl = placements[id];
      const scale = pl.style.scale ?? 1;
      const y = ground.sample(spot.x, spot.z);
      const full = buildSnowman(pl.style, id + 1, true);
      const low = buildSnowman(pl.style, id + 1, false);
      const parts = new Float32Array(PART_COUNT * 16);
      const { material, depth } = rigMaterial(parts);
      const mesh = new Mesh(this.detail ? full.geometry : low.geometry, material);
      mesh.name = `snowman-${id}`;
      mesh.customDepthMaterial = depth;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.set(spot.x, y, spot.z);
      mesh.rotation.y = pl.yaw;
      mesh.scale.setScalar(scale);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrixWorld(true);
      // Room for every part lying on the ground around it.
      for (const g of [full.geometry, low.geometry]) g.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 3.4);
      // Ground under each landing spot, relative to the base (snowman space).
      const toWorld = new Matrix4().copy(mesh.matrixWorld);
      const groundLocal = (lx: number, lz: number) => {
        const w = this.v.set(lx, 0, lz).applyMatrix4(toWorld);
        return (ground.sample(w.x, w.z) - y) / scale;
      };
      const choreo = new SnowmanChoreography(full.parts, id, groundLocal);
      const hit = full.hit.map(([x, hy, z, r]) => new Sphere(new Vector3(x, hy, z).applyMatrix4(mesh.matrixWorld), r * scale));
      const item: Item = { id, mesh, full: full.geometry, low: low.geometry, choreo, parts, material, depth, hit, floorY: y, lastT: -1 };
      choreo.pose(-1, parts); // standing
      this.items.push(item);
      this.object.add(mesh);
    });
  }

  /** Medium/High: the full model; Low: the simpler one, and a smaller snow-burst pool. */
  setQuality(level: QualityLevel): void {
    this.detail = level !== 'low';
    for (const it of this.items) it.mesh.geometry = this.detail ? it.full : it.low;
    this.bursts.setLevel(level);
  }

  /** Is snowman `id` standing (clickable) at `now` (performance.now() ms)? */
  isStanding(id: number, now = performance.now()): boolean {
    const at = this.fellAt.get(id);
    return at === undefined || now - at >= SNOWMAN_CYCLE_MS;
  }

  /** Snowman `id` was knocked over `elapsedMs` ago (server, or local while offline). Repeats are ignored. */
  knock(id: number, elapsedMs: number, now = performance.now()): boolean {
    if (id < 0 || id >= SNOWMAN_SPOTS.length || !this.isStanding(id, now)) return false;
    this.fellAt.set(id, now - Math.max(0, elapsedMs));
    return true;
  }

  /** Replaces the whole state (world:init): exactly these snowmen are down. */
  reset(list: readonly (readonly [number, number])[], now = performance.now()): void {
    this.fellAt.clear();
    for (const [id, elapsed] of list) if (id >= 0 && id < SNOWMAN_SPOTS.length && elapsed >= 0 && elapsed < SNOWMAN_CYCLE_MS) this.fellAt.set(id, now - elapsed);
    // Re-pose from scratch: standing ones stand, the others are posed at their time on the next update.
    for (const it of this.items) {
      if (!this.fellAt.has(it.id) && it.lastT >= 0) it.choreo.pose(-1, it.parts);
      it.lastT = -1;
    }
  }

  /**
   * Per frame while Christmas Town is shown. Poses only the snowmen that are down or rebuilding
   * and fires their snow puffs. Returns true when something moved (cached shadows need a redraw).
   */
  update(now: number, dt: number): boolean {
    let moved = false;
    for (const [id, at] of this.fellAt) {
      const it = this.items[id];
      if (!it) continue;
      const t = now - at;
      if (t >= SNOWMAN_CYCLE_MS) {
        // Rebuilt: back to the rest pose once, then idle.
        this.fellAt.delete(id);
        it.choreo.pose(-1, it.parts);
        it.lastT = -1;
        moved = true;
        continue;
      }
      const prev = it.lastT;
      const changed = SnowmanChoreography.moving(t) || SnowmanChoreography.moving(prev) || prev < 0;
      if (changed) {
        it.choreo.pose(t, it.parts);
        this.poseUpdates++;
        moved = true;
      }
      // Snow puffs due since the last frame (skipped if we only just caught up, e.g. Winter Mode turned back on).
      for (const e of it.choreo.events) {
        if (e.t > prev && e.t <= t && t - e.t < 250) {
          const w = this.v.copy(e.at).applyMatrix4(it.mesh.matrixWorld);
          this.bursts.burst(w, e.count, e.speed, it.floorY, e.sparkle);
        }
      }
      // Sound cues (Phase 3.11), with the same rule: each plays once, and not if long past.
      if (this.onSound) {
        for (const s of it.choreo.sounds) {
          if (s.t > prev && s.t <= t && t - s.t < 250) {
            const w = this.v.copy(s.at).applyMatrix4(it.mesh.matrixWorld);
            this.onSound(s.kind, w.x, w.y, w.z, s.variant);
            this.soundCues++;
          }
        }
      }
      it.lastT = t;
    }
    this.bursts.update(Math.min(dt, 0.05));
    return moved;
  }

  /** Called when the layer is hidden: puffs in the air are dropped (the snowmen's state is kept). */
  onHidden(): void {
    this.bursts.clear();
  }

  /**
   * The standing snowman this ray points at (nearest), within `reach` m of `from` (the player),
   * or -1.
   */
  pick(ray: Ray, from: { x: number; z: number }, reach = SNOWMAN.reach, now = performance.now()): number {
    let best = -1, bestD = Infinity;
    for (const it of this.items) {
      if (!this.isStanding(it.id, now)) continue;
      const base = it.mesh.position;
      if (Math.hypot(base.x - from.x, base.z - from.z) > reach) continue;
      for (const s of it.hit) {
        const p = ray.intersectSphere(s, this.hitPoint);
        if (!p) continue;
        const d = p.distanceTo(ray.origin);
        if (d < bestD) { bestD = d; best = it.id; }
      }
    }
    return best;
  }

  /**
   * The nearest standing snowman within `reach` m of `from` (horizontal), or -1 (Phase 3.16.2: the
   * touch controls' contextual button offers to knock it over).
   */
  nearestStanding(from: { x: number; z: number }, reach: number, now = performance.now()): number {
    let best = -1, bestD = reach;
    for (const it of this.items) {
      const d = Math.hypot(it.mesh.position.x - from.x, it.mesh.position.z - from.z);
      if (d > bestD || !this.isStanding(it.id, now)) continue;
      best = it.id;
      bestD = d;
    }
    return best;
  }

  /** World position of snowman `id` (tests, debug). */
  position(id: number): Vector3 | null {
    return this.items[id]?.mesh.position.clone() ?? null;
  }

  describe(now = performance.now()): SnowmenStats {
    const tris = (g: BufferGeometry) => g.attributes.position.count / 3;
    return {
      built: this.built,
      snowmen: this.items.length,
      active: [...this.fellAt].filter(([, at]) => now - at < SNOWMAN_CYCLE_MS).map(([id, at]) => [id, Math.round(now - at)]),
      trianglesEach: { full: this.items.map((i) => tris(i.full)), low: this.items.map((i) => tris(i.low)) },
      bursts: this.bursts.active,
      poseUpdates: this.poseUpdates,
      soundCues: this.soundCues,
    };
  }

  dispose(): void {
    for (const it of this.items) {
      it.full.dispose();
      it.low.dispose();
      it.material.dispose();
      it.depth.dispose();
    }
    this.items.length = 0;
    this.bursts.dispose();
    this.object.clear();
    this.built = false;
    disposeSnowmanTemplates();
  }
}
