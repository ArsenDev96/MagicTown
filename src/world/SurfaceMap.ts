import { Vector3, type Mesh } from 'three';

/**
 * What the ground is made of (Phase 3.11, for footstep sounds), on the same 0.5 m grid as the
 * height field: the material of the topmost walkable triangle at each node. Built once at load
 * time from the town's walkable meshes; a footstep looks up one byte.
 *
 * Roofs and the tops of props are not in here: they are found from the collision world when the
 * character stands above the ground (see GameAudio).
 */
export type GroundKind = 'asphalt' | 'grass' | 'gravel' | 'hard';

const KINDS: readonly GroundKind[] = ['asphalt', 'grass', 'gravel', 'hard'];

/** The town's walkable materials (by name) and what they sound like. Unknown ones are 'hard'. */
const MATERIAL_KIND: Record<string, GroundKind> = {
  asphalt: 'asphalt',
  line_white: 'asphalt', // road markings
  sidewalk: 'hard',
  grass: 'grass',
  ground_outer: 'grass',
  gravel: 'gravel',
};

export class SurfaceMap {
  readonly cols: number;
  readonly rows: number;
  /** Index into KINDS + 1 per node (0 = nothing rasterised: open ground, treated as grass). */
  private readonly kind: Uint8Array;
  /** Height of the topmost surface per node, only while building. */
  private top: Float32Array | null;
  /** Nodes written, per kind (for tests and the debug view). */
  readonly counts: Record<GroundKind, number> = { asphalt: 0, grass: 0, gravel: 0, hard: 0 };

  constructor(
    readonly minX: number,
    readonly minZ: number,
    readonly maxX: number,
    readonly maxZ: number,
    readonly cell: number,
  ) {
    this.cols = Math.ceil((maxX - minX) / cell) + 1;
    this.rows = Math.ceil((maxZ - minZ) / cell) + 1;
    this.kind = new Uint8Array(this.cols * this.rows);
    this.top = new Float32Array(this.cols * this.rows).fill(-Infinity);
  }

  /** Kind for a walkable mesh's material name. */
  static kindOf(materialName: string): GroundKind {
    return MATERIAL_KIND[materialName] ?? 'hard';
  }

  /** Marks every node under `mesh`'s (non-vertical) triangles with `kind`, where it is the topmost surface. */
  rasterize(mesh: Mesh, kind: GroundKind): void {
    const top = this.top;
    if (!top) return;
    const code = KINDS.indexOf(kind) + 1;
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const index = geo.index;
    const triCount = index ? index.count / 3 : pos.count / 3;
    mesh.updateWorldMatrix(true, false);
    const m = mesh.matrixWorld;
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    const { cell, minX, minZ, cols, rows } = this;
    for (let t = 0; t < triCount; t++) {
      a.fromBufferAttribute(pos, index ? index.getX(t * 3) : t * 3).applyMatrix4(m);
      b.fromBufferAttribute(pos, index ? index.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(m);
      c.fromBufferAttribute(pos, index ? index.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(m);
      const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(det) < 1e-6) continue;
      const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - minX) / cell));
      const x1 = Math.min(cols - 1, Math.ceil((Math.max(a.x, b.x, c.x) - minX) / cell));
      const z0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - minZ) / cell));
      const z1 = Math.min(rows - 1, Math.ceil((Math.max(a.z, b.z, c.z) - minZ) / cell));
      for (let gz = z0; gz <= z1; gz++) {
        const pz = minZ + gz * cell;
        for (let gx = x0; gx <= x1; gx++) {
          const px = minX + gx * cell;
          const w0 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / det;
          const w1 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / det;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
          const h = w0 * a.y + w1 * b.y + w2 * c.y;
          const k = gz * cols + gx;
          // Topmost wins; road markings sit a hair above the asphalt.
          if (h >= top[k] - 0.005) {
            top[k] = Math.max(h, top[k]);
            this.kind[k] = code;
          }
        }
      }
    }
  }

  /** Counts the nodes of each kind (call once after rasterising everything). */
  finalize(): void {
    for (const k of KINDS) this.counts[k] = 0;
    for (let i = 0; i < this.kind.length; i++) if (this.kind[i] > 0) this.counts[KINDS[this.kind[i] - 1]]++;
    // The heights were only needed while building.
    this.top = null;
  }

  /** Ground kind at world (x, z): the nearest node. Outside the map or unrasterised: grass. */
  at(x: number, z: number): GroundKind {
    const gx = Math.round((x - this.minX) / this.cell), gz = Math.round((z - this.minZ) / this.cell);
    if (gx < 0 || gz < 0 || gx >= this.cols || gz >= this.rows) return 'grass';
    const code = this.kind[gz * this.cols + gx];
    return code > 0 ? KINDS[code - 1] : 'grass';
  }
}
