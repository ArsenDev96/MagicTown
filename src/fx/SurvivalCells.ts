import { AdditiveBlending, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, TorusGeometry, type Scene } from 'three';
import type { CellWire } from '../../shared/survival.ts';

/**
 * Survival's energy cells (Phase 3.19.1): a glowing green core with a spinning ring and a tall soft beam that can be seen across
 * the town. Simple shared geometry and materials (no textures, no lights), drawn only where the server says a cell lies.
 * A cell the server removes pops (the ring flares and fades) instead of vanishing.
 */
const CORE = 0x7dffb2;
const BEAM = 0x66ffcc;
const BEAM_HEIGHT = 16;
const HOVER = 1.1;
/** Seconds the pop lasts. */
const POP = 0.5;

interface Cell {
  id: number;
  x: number;
  z: number;
  group: Group;
  ring: Mesh;
  /** Seconds since the pop began (< 0: still there). */
  pop: number;
}

export class SurvivalCells {
  private readonly scene: Scene;
  private readonly cells = new Map<number, Cell>();
  private readonly dying: Cell[] = [];
  private readonly core = new IcosahedronGeometry(0.34, 1);
  private readonly ringGeo = new TorusGeometry(0.62, 0.05, 6, 28);
  private readonly beamGeo = new CylinderGeometry(0.28, 0.5, BEAM_HEIGHT, 12, 1, true);
  private readonly coreMat = new MeshBasicMaterial({ color: CORE });
  private readonly ringMat = new MeshBasicMaterial({ color: CORE });
  private readonly beamMat = new MeshBasicMaterial({ color: BEAM, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  private ground: { sample(x: number, z: number): number } = { sample: () => 0 };

  constructor(scene: Scene) {
    this.scene = scene;
  }

  setGround(ground: { sample(x: number, z: number): number }): void {
    this.ground = ground;
    for (const c of this.cells.values()) c.group.position.y = ground.sample(c.x, c.z);
  }

  get size(): number {
    return this.cells.size;
  }

  /** The cells that lie there now: new ones appear, the ones missing pop (`popped`) or just go (a new wave, the end). */
  set(list: readonly CellWire[], popped = true): void {
    const keep = new Set<number>();
    for (const [id, x, z] of list) {
      keep.add(id);
      if (!this.cells.has(id)) this.cells.set(id, this.make(id, x, z));
    }
    for (const [id, c] of [...this.cells]) {
      if (keep.has(id)) continue;
      this.cells.delete(id);
      if (popped) { c.pop = 0; this.dying.push(c); } else this.discard(c);
    }
  }

  clear(): void {
    this.set([], false);
    for (const c of this.dying.splice(0)) this.discard(c);
  }

  private make(id: number, x: number, z: number): Cell {
    const group = new Group();
    group.position.set(x, this.ground.sample(x, z), z);
    const core = new Mesh(this.core, this.coreMat);
    core.position.y = HOVER;
    const ring = new Mesh(this.ringGeo, this.ringMat);
    ring.position.y = HOVER;
    ring.rotation.x = Math.PI / 2.6;
    const beam = new Mesh(this.beamGeo, this.beamMat);
    beam.position.y = BEAM_HEIGHT / 2;
    beam.renderOrder = 3;
    group.add(core, ring, beam);
    this.scene.add(group);
    return { id, x, z, group, ring, pop: -1 };
  }

  private discard(c: Cell): void {
    this.scene.remove(c.group);
  }

  update(dt: number, t: number): void {
    for (const c of this.cells.values()) {
      c.group.children[0].position.y = HOVER + Math.sin(t * 2.2 + c.id) * 0.12; // the core bobs
      c.group.children[0].rotation.y += dt * 1.6;
      c.ring.rotation.z += dt * 1.9;
    }
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const c = this.dying[i];
      c.pop += dt;
      const k = c.pop / POP;
      if (k >= 1) { this.discard(c); this.dying.splice(i, 1); continue; }
      c.group.scale.setScalar(1 + k * 1.4);
      c.group.position.y += dt * 1.2;
      c.group.children[0].scale.setScalar(1 - k); // the core shrinks as the ring flares
    }
  }

  /** The nearest cell to (x, z) with its distance, or null. */
  nearest(x: number, z: number): { id: number; x: number; z: number; d: number } | null {
    let best: { id: number; x: number; z: number; d: number } | null = null;
    for (const c of this.cells.values()) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (!best || d < best.d) best = { id: c.id, x: c.x, z: c.z, d };
    }
    return best;
  }

  forEach(fn: (id: number, x: number, z: number) => void): void {
    for (const c of this.cells.values()) fn(c.id, c.x, c.z);
  }
}
