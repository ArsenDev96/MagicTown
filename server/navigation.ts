/**
 * The bots' shared navigation (Phase 3.18.3A): one walkable grid of the town (shared/nav-grid.ts, generated from the
 * game's collision world), decoded once and used by every room's bots. Nothing here knows about rooms or bots; it
 * answers four questions: is this spot walkable, can a bot go straight from A to B, what is the way from A to B around
 * the buildings, and where is the nearest walkable spot.
 *
 * The grid is conservative: a cell is walkable only if a body of NAV_GRID.radius fits at its centre, so a bot standing
 * in a walkable cell never touches a wall, and a bot moving between two cells whose centres are joined by a clear
 * line stays inside the walkable area. The server therefore needs no collision geometry.
 *
 * Paths are A* over the 8 neighbours (no cutting of corners), with a small extra cost beside walls so bots keep a
 * little room, then shortened by line-of-sight. All scratch memory is allocated once (about 2.5 MB) and shared by
 * every caller; a search is bounded (`maxExpand`) and never allocates.
 */
import { NAV_GRID } from '../shared/nav-grid.ts';

const W = NAV_GRID.width, H = NAV_GRID.height, CELL = NAV_GRID.cell, MIN_X = NAV_GRID.minX, MIN_Z = NAV_GRID.minZ;
const N = W * H;
const SQRT2 = Math.SQRT2;

/** Walkable cells (1 = walkable), decoded from the grid's bits. */
const walk = new Uint8Array(N);
/** How many cells to the nearest blocked cell, capped (for the wall-hugging penalty). */
const clearance = new Uint8Array(N);
const CLEAR_CAP = 4;
{
  const bin = Buffer.from(NAV_GRID.data, 'base64');
  for (let k = 0; k < N; k++) walk[k] = (bin[k >> 3] >> (k & 7)) & 1;
  // Multi-source breadth-first distance from blocked cells (4-neighbour), capped.
  const queue = new Int32Array(N);
  let head = 0, tail = 0;
  for (let k = 0; k < N; k++) {
    if (!walk[k]) { clearance[k] = 0; queue[tail++] = k; } else clearance[k] = 255;
  }
  while (head < tail) {
    const c = queue[head++];
    const d = clearance[c];
    if (d >= CLEAR_CAP) continue;
    const i = c % W, j = (c - i) / W;
    if (i > 0 && clearance[c - 1] === 255) { clearance[c - 1] = d + 1; queue[tail++] = c - 1; }
    if (i < W - 1 && clearance[c + 1] === 255) { clearance[c + 1] = d + 1; queue[tail++] = c + 1; }
    if (j > 0 && clearance[c - W] === 255) { clearance[c - W] = d + 1; queue[tail++] = c - W; }
    if (j < H - 1 && clearance[c + W] === 255) { clearance[c + W] = d + 1; queue[tail++] = c + W; }
  }
  for (let k = 0; k < N; k++) if (clearance[k] === 255) clearance[k] = CLEAR_CAP;
}

export const NAV = {
  width: W,
  height: H,
  cell: CELL,
  minX: MIN_X,
  minZ: MIN_Z,
  maxX: MIN_X + W * CELL,
  maxZ: MIN_Z + H * CELL,
  walkable: (() => { let n = 0; for (let k = 0; k < N; k++) n += walk[k]; return n; })(),
} as const;

export const cellX = (x: number): number => Math.floor((x - MIN_X) / CELL);
export const cellZ = (z: number): number => Math.floor((z - MIN_Z) / CELL);
export const centreX = (i: number): number => MIN_X + (i + 0.5) * CELL;
export const centreZ = (j: number): number => MIN_Z + (j + 0.5) * CELL;

/** Is the spot (x, z) inside a walkable cell? */
export function walkable(x: number, z: number): boolean {
  const i = cellX(x), j = cellZ(z);
  return i >= 0 && j >= 0 && i < W && j < H && walk[j * W + i] === 1;
}

/** How far (in cells, 0–4) the cell under (x, z) is from the nearest wall; 0 where blocked. */
export function room(x: number, z: number): number {
  const i = cellX(x), j = cellZ(z);
  return i >= 0 && j >= 0 && i < W && j < H ? clearance[j * W + i] : 0;
}

/**
 * Is the straight line from (ax, az) to (bx, bz) walkable all the way? Walks the cells the line crosses (every cell it
 * touches, corners included), so a bot can follow the line without catching a corner.
 */
export function lineClear(ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax, dz = bz - az;
  const steps = Math.ceil(Math.hypot(dx, dz) / (CELL * 0.5));
  if (steps === 0) return walkable(ax, az);
  const sx = dx / steps, sz = dz / steps;
  let x = ax, z = az;
  for (let s = 0; s <= steps; s++, x += sx, z += sz) {
    if (!walkable(x, z)) return false;
  }
  return true;
}

/**
 * The longest stretch (m) of the straight line from (ax, az) to (bx, bz) that is not walkable (Phase 3.21.8, the Survival weapons' lines of
 * fire). 0: nothing solid can be on it (the walkable area keeps NAV_GRID.radius from every solid, so even a thin wall is a stretch of
 * more than half a metre). Small props make short stretches, buildings long ones.
 */
export function blockedStretch(ax: number, az: number, bx: number, bz: number): number {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len / (CELL * 0.5)));
  let run = 0, most = 0;
  for (let s = 0; s <= steps; s++) {
    if (walkable(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps)) run = 0;
    else if (++run > most) most = run;
  }
  return (most * len) / steps;
}

/** The centre of the nearest walkable cell within `maxRadius` metres of (x, z), written to `out`; false if there is none. */
export function nearestWalkable(x: number, z: number, maxRadius: number, out: { x: number; z: number }): boolean {
  const i0 = cellX(x), j0 = cellZ(z);
  const R = Math.ceil(maxRadius / CELL);
  let best = Infinity, bi = -1, bj = -1;
  for (let r = 0; r <= R; r++) {
    // Rings of growing size; stop once a ring cannot beat what was found.
    if (best < Infinity && (r - 1) * CELL > Math.sqrt(best)) break;
    for (let dj = -r; dj <= r; dj++) {
      const edge = Math.abs(dj) === r;
      for (let di = -r; di <= r; di += edge ? 1 : 2 * r || 1) {
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= W || j >= H || !walk[j * W + i]) continue;
        const d = (centreX(i) - x) ** 2 + (centreZ(j) - z) ** 2;
        if (d < best) { best = d; bi = i; bj = j; }
      }
    }
  }
  if (bi < 0 || Math.sqrt(best) > maxRadius) return false;
  out.x = centreX(bi);
  out.z = centreZ(bj);
  return true;
}

// --- A* ---------------------------------------------------------------------------------------------------------

const gScore = new Float32Array(N);
const cameFrom = new Int32Array(N);
/** Which search last reached a cell (so nothing is cleared between searches). */
const seen = new Uint32Array(N);
const closed = new Uint32Array(N);
let search = 0;
/** Binary min-heap of cell indices keyed by f (a cell may be in it more than once; stale entries are skipped). */
const HEAP_MAX = 32768;
const heapCell = new Int32Array(HEAP_MAX);
const heapF = new Float32Array(HEAP_MAX);
let heapN = 0;

function push(cell: number, f: number): boolean {
  if (heapN >= HEAP_MAX) return false;
  let k = heapN++;
  while (k > 0) {
    const parent = (k - 1) >> 1;
    if (heapF[parent] <= f) break;
    heapCell[k] = heapCell[parent];
    heapF[k] = heapF[parent];
    k = parent;
  }
  heapCell[k] = cell;
  heapF[k] = f;
  return true;
}

function pop(): number {
  const top = heapCell[0];
  heapN--;
  if (heapN > 0) {
    const cell = heapCell[heapN], f = heapF[heapN];
    let k = 0;
    for (;;) {
      let child = 2 * k + 1;
      if (child >= heapN) break;
      if (child + 1 < heapN && heapF[child + 1] < heapF[child]) child++;
      if (heapF[child] >= f) break;
      heapCell[k] = heapCell[child];
      heapF[k] = heapF[child];
      k = child;
    }
    heapCell[k] = cell;
    heapF[k] = f;
  }
  return top;
}

/** Search statistics, for the tests and the benchmark. */
export const navStats = { searches: 0, found: 0, failed: 0, expanded: 0, ms: 0, maxMs: 0 };

const raw = new Int32Array(4096);
/** What the last `findPath` left behind: the path as waypoint pairs (x0, z0, x1, z1, …) in metres, and how many points. */
export const pathOut = { xz: new Float32Array(512), length: 0 };

/**
 * The way from (ax, az) to (bx, bz): A* over the walkable cells, shortened by line of sight, written to `pathOut`
 * (the start is not part of it; the last point is the goal's cell centre). False when there is no way (the goal is
 * walled off, or the search limit was reached). Both ends are moved to the nearest walkable cell first.
 */
export function findPath(ax: number, az: number, bx: number, bz: number, maxExpand: number): boolean {
  const t0 = performance.now();
  navStats.searches++;
  pathOut.length = 0;
  const near = { x: 0, z: 0 };
  let si = cellX(ax), sj = cellZ(az);
  if (si < 0 || sj < 0 || si >= W || sj >= H || !walk[sj * W + si]) {
    if (!nearestWalkable(ax, az, 3, near)) return fail(t0);
    si = cellX(near.x); sj = cellZ(near.z);
  }
  let gi = cellX(bx), gj = cellZ(bz);
  if (gi < 0 || gj < 0 || gi >= W || gj >= H || !walk[gj * W + gi]) {
    if (!nearestWalkable(bx, bz, 3, near)) return fail(t0);
    gi = cellX(near.x); gj = cellZ(near.z);
  }
  const start = sj * W + si, goal = gj * W + gi;
  if (start === goal) {
    pathOut.xz[0] = centreX(gi); pathOut.xz[1] = centreZ(gj); pathOut.length = 1;
    return succeed(t0, 0);
  }
  const id = ++search;
  heapN = 0;
  gScore[start] = 0;
  cameFrom[start] = -1;
  seen[start] = id;
  push(start, heuristic(si, sj, gi, gj));
  let expanded = 0;
  let reached = false;
  while (heapN > 0) {
    const c = pop();
    if (closed[c] === id) continue; // a stale heap entry
    closed[c] = id;
    if (c === goal) { reached = true; break; }
    if (++expanded > maxExpand) break;
    const ci = c % W, cj = (c - ci) / W;
    const g = gScore[c];
    for (let d = 0; d < 8; d++) {
      const di = DI[d], dj = DJ[d];
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const n = nj * W + ni;
      if (!walk[n] || closed[n] === id) continue;
      const diagonal = di !== 0 && dj !== 0;
      // Never cut a corner: a diagonal step needs both of its side cells walkable.
      if (diagonal && (!walk[cj * W + ni] || !walk[nj * W + ci])) continue;
      const ng = g + (diagonal ? SQRT2 : 1) + (CLEAR_CAP - clearance[n]) * 0.25;
      if (seen[n] === id && ng >= gScore[n]) continue;
      seen[n] = id;
      gScore[n] = ng;
      cameFrom[n] = c;
      if (!push(n, ng + heuristic(ni, nj, gi, gj))) { expanded = maxExpand + 1; break; }
    }
  }
  navStats.expanded += expanded;
  if (!reached) return fail(t0);

  // Cells from the goal back to the start, then the corners that matter.
  let count = 0;
  for (let c = goal; c !== -1 && count < raw.length; c = cameFrom[c]) raw[count++] = c;
  // raw[count - 1] is the start, raw[0] the goal. Shorten: from each anchor, the farthest cell still in line of sight.
  let out = 0;
  let anchor = count - 1;
  // The line of sight starts from the real start when it is on walkable ground (else from the start cell's centre).
  let ax2 = walkable(ax, az) ? ax : centreX(si), az2 = walkable(ax, az) ? az : centreZ(sj);
  while (anchor > 0 && out < pathOut.xz.length / 2) {
    let far = anchor - 1;
    for (let k = Math.max(0, anchor - 60); k < anchor; k++) {
      // Look from the farthest cell (within ~30 m of path) backwards: the first one in sight wins.
      const cell = raw[k];
      const ci = cell % W, cj = (cell - ci) / W;
      if (lineClear(ax2, az2, centreX(ci), centreZ(cj))) { far = k; break; }
    }
    const cell = raw[far];
    const ci = cell % W, cj = (cell - ci) / W;
    ax2 = centreX(ci); az2 = centreZ(cj);
    pathOut.xz[out * 2] = ax2;
    pathOut.xz[out * 2 + 1] = az2;
    out++;
    anchor = far;
  }
  pathOut.length = out;
  return succeed(t0, out);
}

const DI = [1, -1, 0, 0, 1, 1, -1, -1];
const DJ = [0, 0, 1, -1, 1, -1, 1, -1];

/** Weighted A*: 1 = the shortest path; a little more finds a nearly-as-short one with far fewer cells expanded. */
const HEURISTIC_WEIGHT = 1.3;

function heuristic(i: number, j: number, gi: number, gj: number): number {
  const dx = Math.abs(i - gi), dz = Math.abs(j - gj);
  return HEURISTIC_WEIGHT * (dx + dz + (SQRT2 - 2) * Math.min(dx, dz)); // octile distance, a little greedy (bots do not need the perfect path)
}

function fail(t0: number): boolean {
  navStats.failed++;
  record(t0);
  return false;
}

function succeed(t0: number, _points: number): boolean {
  navStats.found++;
  record(t0);
  return true;
}

function record(t0: number): void {
  const ms = performance.now() - t0;
  navStats.ms += ms;
  if (ms > navStats.maxMs) navStats.maxMs = ms;
}
