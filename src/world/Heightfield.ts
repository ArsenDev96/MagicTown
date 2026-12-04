import { Mesh, Vector3 } from 'three';

/**
 * Regular grid of walkable surface heights, rasterised once from the walkable
 * meshes at load time. Per-frame ground queries are a bilinear lookup instead
 * of a mesh raycast.
 *
 * Phase 3.2 also uses it as a *ceiling* grid (`fill = Infinity`, `rasterizeCeiling`):
 * the lowest surface above head height per node (porch roofs, overhangs, canopies),
 * so a jump stops there instead of passing through.
 */
export class Heightfield {
  readonly cols: number;
  readonly rows: number;
  private readonly data: Float32Array;

  constructor(
    readonly minX: number,
    readonly minZ: number,
    readonly maxX: number,
    readonly maxZ: number,
    readonly cell: number,
    fill = -Infinity,
  ) {
    this.cols = Math.ceil((maxX - minX) / cell) + 1;
    this.rows = Math.ceil((maxZ - minZ) / cell) + 1;
    this.data = new Float32Array(this.cols * this.rows).fill(fill);
  }

  /** Writes the max surface height of each (non-vertical) triangle into grid nodes it covers. */
  rasterize(mesh: Mesh): void {
    this.raster(mesh, null, 0);
  }

  /**
   * Ceiling grid: keeps the lowest surface that is more than `clearance` above the ground
   * (`floor`) at each node. Surfaces below that are walls, props or the floor itself.
   */
  rasterizeCeiling(mesh: Mesh, floor: Heightfield, clearance: number): void {
    this.raster(mesh, floor, clearance);
  }

  private raster(mesh: Mesh, floor: Heightfield | null, clearance: number): void {
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const index = geo.index;
    const triCount = index ? index.count / 3 : pos.count / 3;
    mesh.updateWorldMatrix(true, false);
    const m = mesh.matrixWorld;
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    const { cell, minX, minZ, cols, rows, data } = this;

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(m);
      b.fromBufferAttribute(pos, i1).applyMatrix4(m);
      c.fromBufferAttribute(pos, i2).applyMatrix4(m);

      // Signed area in XZ; skip vertical faces (curbs, walls).
      const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(det) < 1e-6) continue;

      const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - minX) / cell));
      const x1 = Math.min(cols - 1, Math.ceil((Math.max(a.x, b.x, c.x) - minX) / cell));
      const z0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - minZ) / cell));
      const z1 = Math.min(rows - 1, Math.ceil((Math.max(a.z, b.z, c.z) - minZ) / cell));
      const eps = -1e-4;

      for (let gz = z0; gz <= z1; gz++) {
        const pz = minZ + gz * cell;
        for (let gx = x0; gx <= x1; gx++) {
          const px = minX + gx * cell;
          const w0 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / det;
          const w1 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / det;
          const w2 = 1 - w0 - w1;
          if (w0 < eps || w1 < eps || w2 < eps) continue;
          const h = w0 * a.y + w1 * b.y + w2 * c.y;
          const k = gz * cols + gx;
          if (!floor) {
            if (h > data[k]) data[k] = h;
          } else if (h < data[k] && h > floor.sample(px, pz) + clearance) {
            data[k] = h;
          }
        }
      }
    }
  }

  /** Replaces unfilled nodes with a fallback height. */
  finalize(fallback = 0): void {
    for (let i = 0; i < this.data.length; i++) {
      if (!Number.isFinite(this.data[i])) this.data[i] = fallback;
    }
  }

  private at(gx: number, gz: number): number {
    gx = Math.min(this.cols - 1, Math.max(0, gx));
    gz = Math.min(this.rows - 1, Math.max(0, gz));
    return this.data[gz * this.cols + gx];
  }

  /** Value of the nearest grid node (no interpolation; used for the ceiling grid). */
  nearest(x: number, z: number): number {
    return this.at(Math.round((x - this.minX) / this.cell), Math.round((z - this.minZ) / this.cell));
  }

  /** Bilinear height at world (x, z). */
  sample(x: number, z: number): number {
    const fx = (x - this.minX) / this.cell;
    const fz = (z - this.minZ) / this.cell;
    const gx = Math.floor(fx);
    const gz = Math.floor(fz);
    const tx = fx - gx;
    const tz = fz - gz;
    const h00 = this.at(gx, gz);
    const h10 = this.at(gx + 1, gz);
    const h01 = this.at(gx, gz + 1);
    const h11 = this.at(gx + 1, gz + 1);
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }
}
