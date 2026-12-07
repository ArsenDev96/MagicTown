/**
 * Simplified 2.5D collision: solids are vertical circles (tree trunks, poles)
 * and oriented boxes (buildings, props, vehicles) on the XZ plane with a Y range.
 * A uniform grid limits per-frame tests to nearby colliders.
 *
 * Height-aware (Phase 3.3): a solid only blocks while the character's feet are below its
 * top, so jumps clear low obstacles. Props and vehicles are split into boxes that follow
 * their real top surfaces (a van's hood and roof are separate boxes); boxes marked `surface`
 * can be stood on (`surfaceBelow`).
 */

/** A standable box can be stepped onto from this far below its top (m), like a curb. */
export const STEP_UP = 0.2;

/**
 * Roofs (Phase 3.5.1): the steepest slope that can be walked (rise per metre, 45°; the steepest
 * roof in town is 40°). A roof rising faster than this next to the feet blocks like a wall.
 */
export const ROOF_MAX_SLOPE = 1;
/** Feet stay on a roof's edge this far past it (m), like `surfaceBelow`'s margin. */
const ROOF_EDGE = 0.12;

/**
 * Feet height above a roof surface after one frame (Phase 3.5.1). `offset`: the feet's height
 * above the surface they stood on last frame; `change`: how much the surface under them changed
 * this frame. A change within `slack` (the slope over the distance moved) is the slope itself and
 * is followed exactly; a larger one is a small step between two roofs, eased in (~0.15 s) while
 * the slope under it is still followed.
 */
export function roofStepOffset(offset: number, change: number, slack: number, dt: number): number {
  let e = offset;
  if (Math.abs(change) > slack + 0.02) e -= change;
  e *= Math.exp(-20 * dt);
  return Math.abs(e) < 0.002 || Math.abs(e) > 1 ? 0 : e;
}

/**
 * One upward-facing roof triangle (Phase 3.5.1): its XZ corners and its plane as a height
 * function y = gx·x + gz·z + g0. Roofs are walked on their real, continuous shape.
 */
export interface RoofTriangle {
  name: string;
  ax: number; az: number;
  bx: number; bz: number;
  cx: number; cz: number;
  gx: number; gz: number; g0: number;
  minY: number; maxY: number;
  minX: number; maxX: number;
  minZ: number; maxZ: number;
}

export interface CircleCollider {
  kind: 'circle';
  name: string;
  x: number;
  z: number;
  r: number;
  minY: number;
  maxY: number;
}

export interface BoxCollider {
  kind: 'box';
  name: string;
  /** The top (maxY) is a walkable surface: benches, vehicles, containers (Phase 3.3). */
  surface?: boolean;
  /**
   * A building's walls (Phase 3.5.1): solid wherever no roof surface is within reach of the
   * feet at the contact point. Up on the roof it doesn't block; the roof triangles take over.
   */
  roof?: boolean;
  cx: number;
  cz: number;
  /** Half extents along local x / z. */
  hx: number;
  hz: number;
  /** Local +x axis in world XZ is (cos, sin). */
  cos: number;
  sin: number;
  minY: number;
  maxY: number;
}

export type Collider = CircleCollider | BoxCollider;

export interface Bounds2D {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface Vec2Like {
  x: number;
  z: number;
}

const GRID_CELL = 4;

export class CollisionWorld {
  readonly colliders: Collider[] = [];
  /** Full-height boxes (incl. roof overhangs) used only for camera occlusion. */
  readonly cameraBlockers: BoxCollider[] = [];
  /**
   * Soft camera blockers (tree canopies, Phase 3.3): the camera eases in front of these
   * instead of snapping, and they also hide name labels.
   */
  readonly softBlockers: BoxCollider[] = [];
  /** Roof surfaces (Phase 3.5.1), on their own grid. */
  readonly roofs: RoofTriangle[] = [];
  private grid = new Map<number, number[]>();
  private stamp: Uint32Array = new Uint32Array(0);
  private stampId = 0;
  private readonly queryOut: number[] = [];
  private roofGrid = new Map<number, number[]>();
  private roofStamp: Uint32Array = new Uint32Array(0);
  private roofStampId = 0;
  private readonly roofOut: number[] = [];
  private readonly near = { x: 0, z: 0 };

  constructor(readonly bounds: Bounds2D) {}

  add(c: Collider): void {
    this.colliders.push(c);
  }

  /** Adds an upward-facing roof triangle (world-space corners). Ignored if (nearly) vertical. */
  addRoof(name: string, a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>): void {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    if (Math.abs(ny) < 1e-9) return;
    const gx = -nx / ny, gz = -nz / ny;
    this.roofs.push({
      name,
      ax: a[0], az: a[2], bx: b[0], bz: b[2], cx: c[0], cz: c[2],
      gx, gz, g0: a[1] - gx * a[0] - gz * a[2],
      minY: Math.min(a[1], b[1], c[1]), maxY: Math.max(a[1], b[1], c[1]),
      minX: Math.min(a[0], b[0], c[0]), maxX: Math.max(a[0], b[0], c[0]),
      minZ: Math.min(a[2], b[2], c[2]), maxZ: Math.max(a[2], b[2], c[2]),
    });
  }

  /** Build the broad-phase grid. Call once after all colliders are added. */
  build(): void {
    this.grid.clear();
    this.stamp = new Uint32Array(this.colliders.length);
    this.colliders.forEach((c, i) => {
      let minX: number, maxX: number, minZ: number, maxZ: number;
      if (c.kind === 'circle') {
        minX = c.x - c.r; maxX = c.x + c.r; minZ = c.z - c.r; maxZ = c.z + c.r;
      } else {
        const ex = Math.abs(c.cos) * c.hx + Math.abs(c.sin) * c.hz;
        const ez = Math.abs(c.sin) * c.hx + Math.abs(c.cos) * c.hz;
        minX = c.cx - ex; maxX = c.cx + ex; minZ = c.cz - ez; maxZ = c.cz + ez;
      }
      for (let gz = Math.floor(minZ / GRID_CELL); gz <= Math.floor(maxZ / GRID_CELL); gz++) {
        for (let gx = Math.floor(minX / GRID_CELL); gx <= Math.floor(maxX / GRID_CELL); gx++) {
          const key = this.key(gx, gz);
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(i);
        }
      }
    });
    this.roofGrid.clear();
    this.roofStamp = new Uint32Array(this.roofs.length);
    this.roofs.forEach((t, i) => {
      for (let gz = Math.floor(t.minZ / GRID_CELL); gz <= Math.floor(t.maxZ / GRID_CELL); gz++) {
        for (let gx = Math.floor(t.minX / GRID_CELL); gx <= Math.floor(t.maxX / GRID_CELL); gx++) {
          const key = this.key(gx, gz);
          let list = this.roofGrid.get(key);
          if (!list) this.roofGrid.set(key, (list = []));
          list.push(i);
        }
      }
    });
  }

  private queryRoofs(x: number, z: number, r: number): number[] {
    const out = this.roofOut;
    out.length = 0;
    this.roofStampId = (this.roofStampId + 1) >>> 0;
    if (this.roofStampId === 0) { this.roofStamp.fill(0); this.roofStampId = 1; }
    for (let gz = Math.floor((z - r) / GRID_CELL); gz <= Math.floor((z + r) / GRID_CELL); gz++) {
      for (let gx = Math.floor((x - r) / GRID_CELL); gx <= Math.floor((x + r) / GRID_CELL); gx++) {
        const list = this.roofGrid.get(this.key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (this.roofStamp[i] === this.roofStampId) continue;
          this.roofStamp[i] = this.roofStampId;
          const t = this.roofs[i];
          if (x + r < t.minX || x - r > t.maxX || z + r < t.minZ || z - r > t.maxZ) continue;
          out.push(i);
        }
      }
    }
    return out;
  }

  /**
   * Squared XZ distance from (x, z) to the triangle (0 inside); the nearest point goes to `near`.
   */
  private roofDist2(t: RoofTriangle, x: number, z: number): number {
    const d1 = (t.bx - t.ax) * (z - t.az) - (t.bz - t.az) * (x - t.ax);
    const d2 = (t.cx - t.bx) * (z - t.bz) - (t.cz - t.bz) * (x - t.bx);
    const d3 = (t.ax - t.cx) * (z - t.cz) - (t.az - t.cz) * (x - t.cx);
    const near = this.near;
    if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) {
      near.x = x; near.z = z;
      return 0;
    }
    let best = Infinity;
    const seg = (px: number, pz: number, qx: number, qz: number) => {
      const ex = qx - px, ez = qz - pz;
      const l2 = ex * ex + ez * ez;
      const s = l2 > 1e-12 ? Math.max(0, Math.min(1, ((x - px) * ex + (z - pz) * ez) / l2)) : 0;
      const nx = px + ex * s, nz = pz + ez * s;
      const d = (x - nx) * (x - nx) + (z - nz) * (z - nz);
      if (d < best) { best = d; near.x = nx; near.z = nz; }
    };
    seg(t.ax, t.az, t.bx, t.bz);
    seg(t.bx, t.bz, t.cx, t.cz);
    seg(t.cx, t.cz, t.ax, t.az);
    return best;
  }

  /**
   * Highest roof surface at (x, z) at most `maxTop`, or -Infinity (Phase 3.5.1). Exact plane
   * heights, so slopes are continuous and a ridge is a clean peak. Only where no roof is below
   * at all, the feet still stand on one within `margin` past its edge, at the edge height or
   * lower (a slope runs on a little past an eave).
   */
  roofBelow(x: number, z: number, maxTop: number, margin = ROOF_EDGE): number {
    let best = -Infinity, edge = -Infinity;
    for (const i of this.queryRoofs(x, z, margin)) {
      const t = this.roofs[i];
      if (t.minY > maxTop) continue;
      const d2 = this.roofDist2(t, x, z);
      if (d2 > margin * margin) continue;
      let h = t.gx * x + t.gz * z + t.g0;
      if (d2 > 0) {
        h = Math.min(h, t.gx * this.near.x + t.gz * this.near.z + t.g0);
        if (h <= maxTop && h > edge) edge = h;
      } else if (h <= maxTop && h > best) {
        best = h;
      }
    }
    return best > -Infinity ? best : edge;
  }

  private key(gx: number, gz: number): number {
    return (gx + 1024) * 4096 + (gz + 1024);
  }

  private query(x: number, z: number, r: number): number[] {
    const out = this.queryOut;
    out.length = 0;
    this.stampId = (this.stampId + 1) >>> 0;
    if (this.stampId === 0) { this.stamp.fill(0); this.stampId = 1; }
    for (let gz = Math.floor((z - r) / GRID_CELL); gz <= Math.floor((z + r) / GRID_CELL); gz++) {
      for (let gx = Math.floor((x - r) / GRID_CELL); gx <= Math.floor((x + r) / GRID_CELL); gx++) {
        const list = this.grid.get(this.key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] === this.stampId) continue;
          this.stamp[i] = this.stampId;
          out.push(i);
        }
      }
    }
    return out;
  }

  /**
   * Pushes a circle (character footprint) out of all solids and keeps it inside
   * the map bounds. Pushes are along contact normals, which yields wall sliding.
   * `normalOut` receives the accumulated push direction (zero if no contact).
   * `standY`: height of the roof surface under the feet while walking on a roof (it can be a
   * little above `footY` mid-frame on an uphill slope); roofs are judged from there.
   * Returns true on contact.
   */
  resolveCircle(p: Vec2Like, radius: number, footY: number, normalOut?: Vec2Like, standY = footY): boolean {
    let hit = false;
    let nx = 0, nz = 0;
    const base = Math.max(footY, standY);
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const i of this.query(p.x, p.z, radius)) {
        const c = this.colliders[i];
        // Ignore solids entirely above head height (e.g. overhead cables) or below the feet:
        // jumps clear obstacles once the feet are above their top. Standable boxes can be
        // stepped onto from STEP_UP below (curb-like); other solids must be fully cleared.
        if (c.minY > footY + 1.1 || c.maxY <= (c.kind === 'box' && c.roof ? base : footY) + (c.kind === 'box' && c.surface ? STEP_UP : 0.02)) continue;
        let px = 0, pz = 0;
        if (c.kind === 'circle') {
          const dx = p.x - c.x, dz = p.z - c.z;
          const d2 = dx * dx + dz * dz;
          const rr = radius + c.r;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2);
          if (d > 1e-6) { px = (dx / d) * (rr - d); pz = (dz / d) * (rr - d); }
          else { px = rr; }
        } else {
          const dx = p.x - c.cx, dz = p.z - c.cz;
          const lx = dx * c.cos + dz * c.sin;
          const lz = -dx * c.sin + dz * c.cos;
          const qx = Math.max(-c.hx, Math.min(c.hx, lx));
          const qz = Math.max(-c.hz, Math.min(c.hz, lz));
          let ox = lx - qx, oz = lz - qz;
          const d2 = ox * ox + oz * oz;
          if (d2 >= radius * radius) continue;
          // Building walls: no wall where a roof surface is within reach of the feet there.
          if (c.roof && this.roofBelow(
            c.cx + qx * c.cos - qz * c.sin, c.cz + qx * c.sin + qz * c.cos,
            base + STEP_UP + ROOF_MAX_SLOPE * Math.sqrt(d2), 0.05,
          ) > -Infinity) continue;
          let push: number;
          if (d2 > 1e-10) {
            const d = Math.sqrt(d2);
            ox /= d; oz /= d;
            push = radius - d;
          } else {
            // Centre inside the box: exit through the nearest face.
            const ex = c.hx - Math.abs(lx), ez = c.hz - Math.abs(lz);
            if (ex < ez) { ox = Math.sign(lx) || 1; oz = 0; push = ex + radius; }
            else { ox = 0; oz = Math.sign(lz) || 1; push = ez + radius; }
          }
          // Back to world space.
          px = (ox * c.cos - oz * c.sin) * push;
          pz = (ox * c.sin + oz * c.cos) * push;
        }
        p.x += px; p.z += pz;
        nx += px; nz += pz;
        hit = moved = true;
      }
      // Roofs: a roof rising more than STEP_UP plus ROOF_MAX_SLOPE × distance above the feet
      // blocks (a step up to a higher roof, a roof edge met in mid-air); continuous slopes never do.
      for (const i of this.queryRoofs(p.x, p.z, radius)) {
        const t = this.roofs[i];
        if (t.minY > footY + 1.1 || t.maxY <= base + STEP_UP) continue;
        const d2 = this.roofDist2(t, p.x, p.z);
        if (d2 >= radius * radius || d2 < 1e-10) continue;
        const d = Math.sqrt(d2);
        const qx = this.near.x, qz = this.near.z;
        const rise = t.gx * qx + t.gz * qz + t.g0 - base - STEP_UP;
        if (rise <= ROOF_MAX_SLOPE * d) continue;
        // Out to where the slope rule is met (at most a full radius).
        const push = Math.min(radius, rise / ROOF_MAX_SLOPE) - d;
        const px = ((p.x - qx) / d) * push, pz = ((p.z - qz) / d) * push;
        p.x += px; p.z += pz;
        nx += px; nz += pz;
        hit = moved = true;
      }
      if (!moved) break;
    }

    const b = this.bounds;
    if (p.x < b.minX + radius) { nx += 1; p.x = b.minX + radius; hit = true; }
    if (p.x > b.maxX - radius) { nx -= 1; p.x = b.maxX - radius; hit = true; }
    if (p.z < b.minZ + radius) { nz += 1; p.z = b.minZ + radius; hit = true; }
    if (p.z > b.maxZ - radius) { nz -= 1; p.z = b.maxZ - radius; hit = true; }

    if (normalOut) {
      const l = Math.hypot(nx, nz);
      normalOut.x = l > 1e-9 ? nx / l : 0;
      normalOut.z = l > 1e-9 ? nz / l : 0;
    }
    return hit;
  }

  /**
   * Highest standable surface at (x, z) whose top is at most `maxTop`, or -Infinity.
   * `margin` lets the feet stay on an edge a little past the box (the body overhangs).
   */
  surfaceBelow(x: number, z: number, maxTop: number, margin = 0.12): number {
    let best = -Infinity;
    for (const i of this.query(x, z, margin)) {
      const c = this.colliders[i];
      if (c.kind !== 'box' || !c.surface || c.maxY > maxTop || c.maxY <= best) continue;
      const dx = x - c.cx, dz = z - c.cz;
      const lx = dx * c.cos + dz * c.sin;
      const lz = -dx * c.sin + dz * c.cos;
      if (Math.abs(lx) <= c.hx + margin && Math.abs(lz) <= c.hz + margin) best = c.maxY;
    }
    return best;
  }

  /**
   * Flame Blaster (Phase 3.6.1): distance along a horizontal ray at height `oy` to the first solid
   * (building walls, trunks, poles, fences...), or `maxDist`. Solids above or below the ray don't
   * count, and neither does a building's wall where its roof is under the ray (up on the roof).
   */
  raycastSolid(ox: number, oy: number, oz: number, dx: number, dz: number, maxDist: number): number {
    let best = maxDist;
    const half = maxDist / 2;
    for (const i of this.query(ox + dx * half, oz + dz * half, half + 0.01)) {
      const c = this.colliders[i];
      if (oy < c.minY || oy > c.maxY) continue;
      let t: number;
      if (c.kind === 'circle') {
        const rx = ox - c.x, rz = oz - c.z;
        const b = rx * dx + rz * dz;
        const cc = rx * rx + rz * rz - c.r * c.r;
        if (cc <= 0) t = 0; // starts inside
        else {
          const disc = b * b - cc;
          if (disc < 0 || b > 0) continue;
          t = -b - Math.sqrt(disc);
        }
      } else {
        // Slab test in the box's local frame.
        const rx = ox - c.cx, rz = oz - c.cz;
        const lox = rx * c.cos + rz * c.sin, loz = -rx * c.sin + rz * c.cos;
        const ldx = dx * c.cos + dz * c.sin, ldz = -dx * c.sin + dz * c.cos;
        let tmin = 0, tmax = best;
        if (Math.abs(ldx) < 1e-9) { if (lox < -c.hx || lox > c.hx) continue; }
        else {
          let t1 = (-c.hx - lox) / ldx, t2 = (c.hx - lox) / ldx;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          if (tmin > tmax) continue;
        }
        if (Math.abs(ldz) < 1e-9) { if (loz < -c.hz || loz > c.hz) continue; }
        else {
          let t1 = (-c.hz - loz) / ldz, t2 = (c.hz - loz) / ldz;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          if (tmin > tmax) continue;
        }
        t = tmin;
        if (c.roof && this.roofBelow(ox + dx * t, oz + dz * t, oy, 0.05) > -Infinity) continue;
      }
      if (t < best) best = t;
    }
    return best;
  }

  /**
   * Nearest hit distance of a ray against camera-blocking boxes, or `maxDist`.
   * Slab test in each box's local frame. `soft` tests the tree canopies instead.
   */
  raycastCamera(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    maxDist: number,
    soft = false,
  ): number {
    let best = maxDist;
    for (const c of soft ? this.softBlockers : this.cameraBlockers) {
      const t = rayBox(c, ox, oy, oz, dx, dy, dz, best);
      if (t < best) best = t;
    }
    return best;
  }

  /**
   * Whether buildings or tree canopies block the view from (ox, oy, oz) to (tx, ty, tz), ignoring
   * the last `endMargin` metres (name labels, Phase 3.7). A building box counts as solid, except
   * when either end is up on that building's roof (a player walking on it, or the camera following
   * one there): the box then reaches above that end, so its real roof triangles are tested instead.
   * No allocations.
   */
  sightBlocked(ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, endMargin: number): boolean {
    const dx = tx - ox, dy = ty - oy, dz = tz - oz;
    const dist = Math.hypot(dx, dy, dz);
    const reach = dist - endMargin;
    if (reach <= 0) return false;
    const ux = dx / dist, uy = dy / dist, uz = dz / dist;
    if (this.raycastCamera(ox, oy, oz, ux, uy, uz, reach, true) < reach) return true; // tree canopies
    for (const c of this.cameraBlockers) {
      if (this.onRoofOf(c, ox, oy, oz) || this.onRoofOf(c, tx, ty, tz)) {
        if (this.raycastRoofs(c, ox, oy, oz, ux, uy, uz, reach) < reach) return true;
      } else if (rayBox(c, ox, oy, oz, ux, uy, uz, reach) < reach) {
        return true;
      }
    }
    return false;
  }

  /** (x, y, z) is inside the box and above a roof surface there, i.e. up on that building's roof. */
  private onRoofOf(c: BoxCollider, x: number, y: number, z: number): boolean {
    if (y < c.minY || y > c.maxY) return false;
    const rx = x - c.cx, rz = z - c.cz;
    if (Math.abs(rx * c.cos + rz * c.sin) > c.hx || Math.abs(-rx * c.sin + rz * c.cos) > c.hz) return false;
    return this.roofBelow(x, z, y) > -Infinity;
  }

  /** Nearest hit of a ray with the roof triangles within box `c`'s footprint, or `maxDist`. */
  private raycastRoofs(c: BoxCollider, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): number {
    let best = maxDist;
    for (const i of this.queryRoofs(c.cx, c.cz, Math.hypot(c.hx, c.hz))) {
      const t = this.roofs[i];
      // Ray against the triangle's plane y = gx·x + gz·z + g0 (either side), then inside it in XZ.
      const den = dy - t.gx * dx - t.gz * dz;
      if (Math.abs(den) < 1e-9) continue;
      const s = (t.gx * ox + t.gz * oz + t.g0 - oy) / den;
      if (s <= 0 || s >= best) continue;
      const x = ox + dx * s, z = oz + dz * s;
      const d1 = (t.bx - t.ax) * (z - t.az) - (t.bz - t.az) * (x - t.ax);
      const d2 = (t.cx - t.bx) * (z - t.bz) - (t.cz - t.bz) * (x - t.bx);
      const d3 = (t.ax - t.cx) * (z - t.cz) - (t.az - t.cz) * (x - t.cx);
      if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) best = s;
    }
    return best;
  }
}

/**
 * Where a ray first enters box `c`, if before `maxDist` (slab test in the box's local frame);
 * otherwise Infinity. A ray starting inside the box doesn't hit it.
 */
function rayBox(c: BoxCollider, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): number {
  // Cheap bounding-circle reject in XZ.
  const rx = c.cx - ox, rz = c.cz - oz;
  const reach = maxDist + c.hx + c.hz;
  if (rx * rx + rz * rz > reach * reach) return Infinity;

  const lox = -rx * c.cos + -rz * c.sin;
  const loz = rx * c.sin + -rz * c.cos;
  const ldx = dx * c.cos + dz * c.sin;
  const ldz = -dx * c.sin + dz * c.cos;
  let tmin = 0, tmax = maxDist;
  // x slab
  if (Math.abs(ldx) < 1e-9) { if (lox < -c.hx || lox > c.hx) return Infinity; }
  else {
    let t1 = (-c.hx - lox) / ldx, t2 = (c.hx - lox) / ldx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  // z slab
  if (Math.abs(ldz) < 1e-9) { if (loz < -c.hz || loz > c.hz) return Infinity; }
  else {
    let t1 = (-c.hz - loz) / ldz, t2 = (c.hz - loz) / ldz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  // y slab
  if (Math.abs(dy) < 1e-9) { if (oy < c.minY || oy > c.maxY) return Infinity; }
  else {
    let t1 = (c.minY - oy) / dy, t2 = (c.maxY - oy) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmin > 0 ? tmin : Infinity;
}
