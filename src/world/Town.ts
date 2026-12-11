import {
  Box3,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { CollisionWorld, type BoxCollider } from './CollisionWorld';
import { Heightfield } from './Heightfield';
import { SurfaceMap } from './SurfaceMap';
import { sliceBudget, yieldToMain } from '../core/slice';

export { yieldToMain };

export interface ModelStats {
  fileBytes: number;
  meshes: number;
  /** Triangles of all mesh instances (what the GPU draws without culling). */
  triangles: number;
  vertices: number;
  materials: number;
  textures: { name: string; width: number; height: number }[];
  colliders: number;
  loadMs: number;
}

export interface Town {
  root: Object3D;
  heightfield: Heightfield;
  /** Lowest roof/overhang/canopy above head height per node (Infinity = open sky); for jumps. */
  ceiling: Heightfield;
  collision: CollisionWorld;
  spawn: Vector3;
  /** Facing direction (yaw, radians) at spawn. */
  spawnYaw: number;
  stats: ModelStats;
  textures: Texture[];
  /** What the walkable ground is made of (Phase 3.11, footstep sounds). */
  surfaces: SurfaceMap;
}

export interface LoadProgress {
  loaded: number;
  total: number;
  /** Phase 3.18.2B: what is going on. Only `download` has a measured fraction (loaded / total); the rest are steps. */
  stage?: 'download' | 'parse' | 'build';
}

export class MissingAssetError extends Error {}

export interface LoadOptions {
  /** Decode KTX2 textures to uncompressed RGBA (for software renderers). */
  uncompressedTextures?: boolean;
}

/** Top-level groups in town.glb that form the walkable surface. */
const WALKABLE_GROUPS = new Set(['Ground', 'Roads', 'Sidewalks', 'RoadMarkings', 'YardGravel']);
/** Top-level groups whose meshes become box colliders, one per mesh node. */
const SOLID_GROUPS = new Set(['Buildings', 'Props', 'Vehicles']);
/** Merged meshes whose solid parts are clustered into circle colliders. */
const CLUSTER_MATERIALS = new Set(['trunk', 'lamp_metal']);

/** Character-height band used to derive collision footprints (metres above ground). */
const FOOTPRINT_MAX_Y = 1.8;
/** Objects lower than this are treated as walkable surfaces (porches, plates). */
const STEP_HEIGHT = 0.45;
/** Surfaces higher than this above the ground count as ceilings for jumps (the characters are ~1.25 m tall). */
const CEILING_CLEARANCE = 1.3;

// --- Elevated surfaces (Phase 3.3) --------------------------------------------------
/** Groups whose meshes are split into boxes that follow their real top surface. */
const SURFACE_GROUPS = new Set(['Props', 'Vehicles']);
/**
 * Objects whose flat tops can be stood on (measured in the map: bench seats 0.6–0.7 m, truck
 * beds 0.7–1.0 m, small containers 1.1 m, generators 1.2–1.4 m, van hoods 1.0–1.2 m and roofs
 * 1.8 m, large containers 2.1 m, trailers 2.3–2.6 m). Fences, signs, boards, cable reels
 * (round), utility boxes (≈0.5 m wide) and water tanks are deliberately not standable.
 */
const STANDABLE = /^(bench|container|truck|generator|van_body|trailer)/;
/** These still count as overhead ceilings for jumps (signs and boards hang above head height). */
const OVERHEAD_PROPS = /^(sign|board|pylon|watertank)/;
/** Building meshes (and annexes) whose roofs can be walked on (Phase 3.5 Super Jump); not AC units. */
const BUILDING = /^(house|barn|barrack)\d+(_add)?(_\d+)?$/;
/** Porch roofs: walkable underneath, standable on top. */
const PORCH_ROOF = /^house\d+_roof(_\d+)?$/;
/**
 * Roof faces (Phase 3.5.1): upward faces flatter than 60° (normal·up ≥ 0.5) above head height.
 * The town's roofs are 0–40°; walls, gables and trim are steeper.
 */
const ROOF_UP = 0.5;
/** Top-surface grid resolution (m) and the height band (m) used to merge cells into boxes. */
const SURFACE_CELL = 0.2;
const SURFACE_BAND = 0.1;
/** Faces flatter than this (normal·up) are tops you can stand on; steeper ones (windshields) are not. */
const SURFACE_FLAT = 0.85;
/** Canopy boxes are shrunk horizontally by this factor for the camera (cones are narrower at the top). */
const CANOPY_SHRINK = 0.8;

export const PLAYER_SPAWN = { x: 0, z: 12, yaw: Math.PI };

/**
 * Tries each map URL in order (e.g. optimized KTX2 map, then the original) and
 * returns the first that loads. Throws the last error if none does.
 */
export async function loadTownWithFallback(
  urls: string[],
  onProgress: (p: LoadProgress) => void,
  renderer: WebGLRenderer,
  opts: LoadOptions = {},
): Promise<{ town: Town; url: string }> {
  const { buffer, url } = await fetchTownWithFallback(urls, onProgress);
  return { town: await buildTown(buffer, onProgress, renderer, opts), url };
}

/**
 * Phase 3.18.2B: the download alone, which needs no WebGL context and costs the main thread almost nothing, so the page
 * starts it as soon as its script runs; building the town (below) waits until the welcome screen is usable.
 */
export async function fetchTownWithFallback(
  urls: string[],
  onProgress: (p: LoadProgress) => void,
): Promise<{ buffer: ArrayBuffer; url: string }> {
  let lastError: unknown;
  for (const url of urls) {
    try {
      return { buffer: await fetchTownFile(url, onProgress), url };
    } catch (err) {
      console.warn(`[Aliens vs. Zombies] could not load ${url}, trying next`, err);
      lastError = err;
    }
  }
  throw lastError;
}

export async function loadTown(
  url: string,
  onProgress: (p: LoadProgress) => void,
  renderer: WebGLRenderer,
  opts: LoadOptions = {},
): Promise<Town> {
  const t0 = performance.now();
  return buildTown(await fetchTownFile(url, onProgress), onProgress, renderer, opts, t0);
}

/** Downloads a town file (reporting the bytes as they arrive) and checks it is a GLB. */
export async function fetchTownFile(url: string, onProgress: (p: LoadProgress) => void): Promise<ArrayBuffer> {
  // Fetch manually so a missing file is detected even when the dev server
  // answers 404s with an HTML fallback page.
  const res = await fetch(url);
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok) {
    throw new MissingAssetError(`Town model not found at "${url}" (HTTP ${res.status}).`);
  }
  if (type.includes('text/html')) {
    // Dev/preview servers answer unknown paths with index.html.
    throw new MissingAssetError(`Town model not found at "${url}" (the server returned a web page instead).`);
  }
  const total = Number(res.headers.get('content-length')) || 0;
  const buffer = await readWithProgress(res, total, onProgress);
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 4));
  if (magic !== 'glTF') throw new MissingAssetError(`"${url}" is not a binary glTF (GLB) file.`);
  return buffer;
}

/** Reads the downloaded model, builds the scene and derives the collisions (in short slices, see sliceBudget). */
export async function buildTown(
  buffer: ArrayBuffer,
  onProgress: (p: LoadProgress) => void,
  renderer: WebGLRenderer,
  opts: LoadOptions = {},
  t0 = performance.now(),
): Promise<Town> {
  onProgress({ loaded: buffer.byteLength, total: buffer.byteLength, stage: 'parse' });
  await yieldToMain(); // let the "Preparing the town…" text paint before the parse takes the thread

  // KTX2 (Basis Universal) textures are transcoded in workers to a GPU format the
  // device supports. The version-matched transcoder (basis_transcoder.js/.wasm) is
  // bundled by Vite from three/examples and served from this app's own origin; it is
  // only fetched when the file actually contains KTX2 textures.
  const ktx2 = new KTX2Loader().detectSupport(renderer);
  if (opts.uncompressedTextures && ktx2.workerConfig) {
    // Software rasterisers (SwiftShader) advertise ASTC/ETC2/BC but decode them per
    // sample on the CPU: measured 2x slower than plain RGBA. Transcode to RGBA32 once.
    for (const k of Object.keys(ktx2.workerConfig) as (keyof typeof ktx2.workerConfig)[]) {
      ktx2.workerConfig[k] = false;
    }
  }
  let gltf;
  try {
    gltf = await new GLTFLoader().setKTX2Loader(ktx2).parseAsync(buffer, '');
  } finally {
    ktx2.dispose();
  }
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const sceneBox = new Box3().setFromObject(root);
  const heightfield = new Heightfield(
    Math.floor(sceneBox.min.x), Math.floor(sceneBox.min.z),
    Math.ceil(sceneBox.max.x), Math.ceil(sceneBox.max.z),
    0.5,
  );
  const surfaces = new SurfaceMap(heightfield.minX, heightfield.minZ, heightfield.maxX, heightfield.maxZ, heightfield.cell);
  // Keep a margin from the outer edge of the ground plane.
  const collision = new CollisionWorld({
    minX: sceneBox.min.x + 2, minZ: sceneBox.min.z + 2,
    maxX: sceneBox.max.x - 2, maxZ: sceneBox.max.z - 2,
  });

  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  let meshes = 0, triangles = 0, vertices = 0;
  /** Everything that isn't walkable ground: candidates for ceilings over walkable areas. */
  const overhead: Mesh[] = [];

  // The top-level groups (Ground, Roads, Buildings, ...) are children of the "SmallTown" node.
  // GLTFLoader de-duplicates `.name` (the scene is also called "SmallTown", meshes share
  // node names), so match on the original glTF node name kept in userData.
  const gltfName = (o: Object3D): string => (o.userData.name as string | undefined) ?? o.name;
  const topGroupOf = (o: Object3D): string => {
    for (let p: Object3D | null = o; p; p = p.parent) {
      if (p.parent && gltfName(p.parent) === 'SmallTown') return gltfName(p);
    }
    return '';
  };

  const tmp = new Vector3();
  const meshList: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshList.push(o as Mesh);
  });
  onProgress({ loaded: buffer.byteLength, total: buffer.byteLength, stage: 'build' });
  const slice = sliceBudget();
  const processMesh = (mesh: Mesh): void => {
    meshes++;
    const geo = mesh.geometry;
    vertices += geo.attributes.position.count;
    triangles += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      materials.add(m);
      const sm = m as MeshStandardMaterial;
      for (const t of [sm.map, sm.normalMap, sm.roughnessMap, sm.metalnessMap, sm.aoMap, sm.emissiveMap]) {
        if (t) textures.add(t);
      }
    }

    const group = topGroupOf(mesh);
    const matName = (mats[0] as Material).name;
    mesh.receiveShadow = true;

    if (WALKABLE_GROUPS.has(group)) {
      mesh.castShadow = false;
      heightfield.rasterize(mesh);
      surfaces.rasterize(mesh, SurfaceMap.kindOf(matName));
      return;
    }

    mesh.castShadow = true;
    const surfaceSplit = SURFACE_GROUPS.has(group) && !OVERHEAD_PROPS.test(gltfName(mesh));
    if (!surfaceSplit) overhead.push(mesh);

    // Tree canopies: soft camera blockers (the camera eases in front of them).
    if (group === 'Trees' && matName.startsWith('leaf')) {
      // Low-poly leaves have vertices ~1 m apart: join generously, then merge overlapping pieces.
      for (const c of mergeOverlapping(clusterVertices(mesh, Infinity, 1.2))) {
        if (c.maxX - c.minX < 0.5 && c.maxZ - c.minZ < 0.5) continue; // stray vertices, not a canopy
        collision.softBlockers.push({
          kind: 'box', name: `canopy:${matName}`,
          cx: (c.minX + c.maxX) / 2, cz: (c.minZ + c.maxZ) / 2,
          hx: ((c.maxX - c.minX) / 2) * CANOPY_SHRINK, hz: ((c.maxZ - c.minZ) / 2) * CANOPY_SHRINK,
          cos: 1, sin: 0, minY: c.minY, maxY: c.maxY,
        });
      }
    }

    if (CLUSTER_MATERIALS.has(matName)) {
      for (const c of clusterLowVertices(mesh, FOOTPRINT_MAX_Y, 1.0)) {
        collision.add({ kind: 'circle', name: `${group}:${matName}`, ...c });
      }
      return;
    }

    if (SOLID_GROUPS.has(group)) {
      const box = new Box3().setFromObject(mesh);
      if (box.max.y - box.min.y < STEP_HEIGHT && box.min.y < 0.5) {
        heightfield.rasterize(mesh);
        surfaces.rasterize(mesh, 'hard'); // porch floors, plates
        mesh.castShadow = false;
        return;
      }
      const footprint = orientedFootprint(mesh, FOOTPRINT_MAX_Y, tmp);
      if (footprint && surfaceSplit) {
        // Props and vehicles: boxes that follow the real top surface (hood, roof, seat, rails).
        const standable = STANDABLE.test(gltfName(mesh));
        for (const b of topSurfaceBoxes(mesh, footprint, standable)) collision.add({ ...b, name: gltfName(mesh) });
      } else if (footprint && BUILDING.test(mesh.name)) {
        // Houses, barns and barracks (Phase 3.5.1): the walls are one box that is solid below the
        // roof, and the roof is walked on its real, continuous triangles (reached with Super Jump).
        collision.add({ ...footprint, roof: true, name: mesh.name });
        addRoofTriangles(mesh, collision, tmp);
      } else if (footprint && PORCH_ROOF.test(mesh.name)) {
        // Porch posts: solid up to the roof's underside only, so they don't stick up through the
        // roof as a low wall when walking on it (Phase 3.5.1).
        collision.add({ ...footprint, maxY: lowestVertexAbove(mesh, FOOTPRINT_MAX_Y, tmp), name: mesh.name });
      } else if (footprint) {
        collision.add({ ...footprint, name: mesh.name });
      }
      const full = orientedFootprint(mesh, Infinity, tmp);
      // Porch roofs: standable on their top faces; the porch below stays walkable (the ceiling
      // grid still stops jumps from underneath).
      if (footprint && PORCH_ROOF.test(mesh.name)) addRoofTriangles(mesh, collision, tmp);
      if (full && box.max.y - box.min.y > 1.5) collision.cameraBlockers.push({ ...full, name: mesh.name });
    }
  };
  for (const mesh of meshList) {
    processMesh(mesh);
    await slice.tick();
  }

  heightfield.finalize(0);
  surfaces.finalize();
  await slice.tick();
  collision.build();
  await slice.tick();

  // Ceiling grid for jumping (Phase 3.2): the lowest roof, overhang or canopy surface more
  // than CEILING_CLEARANCE above the ground, per 0.5 m node. Built once; jumps query one node.
  const ceiling = new Heightfield(heightfield.minX, heightfield.minZ, heightfield.maxX, heightfield.maxZ, 0.5, Infinity);
  for (const m of overhead) {
    ceiling.rasterizeCeiling(m, heightfield, CEILING_CLEARANCE);
    await slice.tick();
  }

  // Static scenery: freeze local matrices so the renderer skips recomposing them.
  // (Also skipping the world-matrix traversal saved < 0.1 ms and was reverted
  // after inconclusive frame-pacing A/B tests.)
  root.traverse((o) => {
    o.matrixAutoUpdate = false;
  });

  const spawn = new Vector3(PLAYER_SPAWN.x, 0, PLAYER_SPAWN.z);
  spawn.y = heightfield.sample(spawn.x, spawn.z);

  const texList = [...textures];
  return {
    root,
    heightfield,
    ceiling,
    collision,
    spawn,
    spawnYaw: PLAYER_SPAWN.yaw,
    textures: texList,
    surfaces,
    stats: {
      fileBytes: buffer.byteLength,
      meshes,
      triangles,
      vertices,
      materials: materials.size,
      textures: texList.map((t) => {
        const img = t.image as { width?: number; height?: number } | undefined;
        return { name: t.name || '(unnamed)', width: img?.width ?? 0, height: img?.height ?? 0 };
      }),
      colliders: collision.colliders.length,
      loadMs: performance.now() - t0,
    },
  };
}

async function readWithProgress(
  res: Response,
  total: number,
  onProgress: (p: LoadProgress) => void,
): Promise<ArrayBuffer> {
  if (!res.body) {
    const buf = await res.arrayBuffer();
    onProgress({ loaded: buf.byteLength, total: buf.byteLength, stage: 'download' });
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress({ loaded, total, stage: 'download' });
  }
  const out = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out.buffer;
}

/**
 * Oriented XZ rectangle around the mesh's vertices below `maxY`, aligned to
 * the mesh's own yaw. Returns null if no vertex is in range.
 */
function orientedFootprint(mesh: Mesh, maxY: number, v: Vector3): Omit<BoxCollider, 'name'> | null {
  const e = mesh.matrixWorld.elements;
  // World direction of the mesh's local X axis, projected to XZ.
  let ax = e[0], az = e[2];
  const len = Math.hypot(ax, az);
  if (len < 1e-6) { ax = 1; az = 0; } else { ax /= len; az /= len; }
  const cos = ax, sin = az;

  const pos = mesh.geometry.attributes.position;
  let minLx = Infinity, maxLx = -Infinity, minLz = Infinity, maxLz = -Infinity;
  let minY = Infinity, maxY2 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    minY = Math.min(minY, v.y);
    maxY2 = Math.max(maxY2, v.y);
    if (v.y > maxY) continue;
    const lx = v.x * cos + v.z * sin;
    const lz = -v.x * sin + v.z * cos;
    minLx = Math.min(minLx, lx); maxLx = Math.max(maxLx, lx);
    minLz = Math.min(minLz, lz); maxLz = Math.max(maxLz, lz);
  }
  if (!Number.isFinite(minLx)) return null;
  const clx = (minLx + maxLx) / 2, clz = (minLz + maxLz) / 2;
  return {
    kind: 'box',
    cx: clx * cos - clz * sin,
    cz: clx * sin + clz * cos,
    hx: Math.max(0.05, (maxLx - minLx) / 2),
    hz: Math.max(0.05, (maxLz - minLz) / 2),
    cos, sin,
    minY, maxY: maxY2,
  };
}

/** Lowest world-space vertex height above `minY` (e.g. the underside of a porch roof). */
function lowestVertexAbove(mesh: Mesh, minY: number, v: Vector3): number {
  const pos = mesh.geometry.attributes.position;
  let low = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    if (v.y > minY && v.y < low) low = v.y;
  }
  return Number.isFinite(low) ? low : minY;
}

/** Adds a building's roof faces (upward, reaching above head height) as walkable roof triangles. */
function addRoofTriangles(mesh: Mesh, collision: CollisionWorld, v: Vector3): void {
  const pos = mesh.geometry.attributes.position;
  const index = mesh.geometry.index;
  const tris = index ? index.count / 3 : pos.count / 3;
  const p = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      v.fromBufferAttribute(pos, index ? index.getX(t * 3 + k) : t * 3 + k).applyMatrix4(mesh.matrixWorld);
      p[k][0] = v.x; p[k][1] = v.y; p[k][2] = v.z;
    }
    if (Math.max(p[0][1], p[1][1], p[2][1]) <= FOOTPRINT_MAX_Y) continue;
    const e1x = p[1][0] - p[0][0], e1y = p[1][1] - p[0][1], e1z = p[1][2] - p[0][2];
    const e2x = p[2][0] - p[0][0], e2y = p[2][1] - p[0][1], e2z = p[2][2] - p[0][2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9 || ny / len < ROOF_UP) continue;
    collision.addRoof(mesh.name, p[0], p[1], p[2]);
  }
}

/**
 * Splits a merged mesh (e.g. all tree trunks) into separate circles by
 * greedily clustering its low vertices in XZ.
 */
function clusterLowVertices(mesh: Mesh, maxY: number, joinDist: number) {
  return clusterVertices(mesh, maxY, joinDist).map((c) => ({
    x: (c.minX + c.maxX) / 2,
    z: (c.minZ + c.maxZ) / 2,
    r: Math.max(0.12, Math.max(c.maxX - c.minX, c.maxZ - c.minZ) / 2),
    minY: c.minY,
    // Trunks/poles continue upward; treat them as tall solids.
    maxY: c.minY + 3,
  }));
}

/**
 * Splits a prop/vehicle into oriented boxes that follow its real top surface (Phase 3.3).
 * The footprint is rasterised into a SURFACE_CELL grid in the object's own frame: each cell
 * holds the highest flat, upward-facing surface above it (cells under steep faces such as a
 * windshield take their highest neighbour). Cells in the same SURFACE_BAND are merged into
 * rectangles, each one box from the object's bottom up to its top.
 */
function topSurfaceBoxes(mesh: Mesh, fp: Omit<BoxCollider, 'name'>, standable: boolean): Omit<BoxCollider, 'name'>[] {
  const nx = Math.max(1, Math.round((fp.hx * 2) / SURFACE_CELL));
  const nz = Math.max(1, Math.round((fp.hz * 2) / SURFACE_CELL));
  const cw = (fp.hx * 2) / nx, cd = (fp.hz * 2) / nz;
  const top = new Float32Array(nx * nz).fill(-Infinity);
  const { cos, sin } = fp;
  const local = (x: number, z: number, out: number[]) => {
    const dx = x - fp.cx, dz = z - fp.cz;
    out[0] = (dx * cos + dz * sin + fp.hx) / cw; // cell coordinates
    out[1] = (-dx * sin + dz * cos + fp.hz) / cd;
  };
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  const index = geo.index;
  const tris = index ? index.count / 3 : pos.count / 3;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), e1 = new Vector3();
  const la = [0, 0], lb = [0, 0], lc = [0, 0];
  const splat = (l: number[], y: number) => {
    const i = Math.floor(l[0]), j = Math.floor(l[1]);
    if (i >= 0 && j >= 0 && i < nx && j < nz && y > top[j * nx + i]) top[j * nx + i] = y;
  };
  for (let t = 0; t < tris; t++) {
    a.fromBufferAttribute(pos, index ? index.getX(t * 3) : t * 3).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, index ? index.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, index ? index.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(mesh.matrixWorld);
    n.subVectors(b, a).cross(e1.subVectors(c, a));
    const len = n.length();
    if (len < 1e-9 || n.y / len < SURFACE_FLAT) continue; // only flat, upward-facing tops
    local(a.x, a.z, la); local(b.x, b.z, lb); local(c.x, c.z, lc);
    // Vertices (catches faces smaller than a cell), then cell centres inside the triangle.
    splat(la, a.y); splat(lb, b.y); splat(lc, c.y);
    const det = (lb[1] - lc[1]) * (la[0] - lc[0]) + (lc[0] - lb[0]) * (la[1] - lc[1]);
    if (Math.abs(det) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor(Math.min(la[0], lb[0], lc[0]))), i1 = Math.min(nx - 1, Math.floor(Math.max(la[0], lb[0], lc[0])));
    const j0 = Math.max(0, Math.floor(Math.min(la[1], lb[1], lc[1]))), j1 = Math.min(nz - 1, Math.floor(Math.max(la[1], lb[1], lc[1])));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const px = i + 0.5, pz = j + 0.5;
        const w0 = ((lb[1] - lc[1]) * (px - lc[0]) + (lc[0] - lb[0]) * (pz - lc[1])) / det;
        const w1 = ((lc[1] - la[1]) * (px - lc[0]) + (la[0] - lc[0]) * (pz - lc[1])) / det;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const h = w0 * a.y + w1 * b.y + w2 * c.y;
        if (h > top[j * nx + i]) top[j * nx + i] = h;
      }
    }
  }
  // Cells without a flat top (under steep faces, sides): take the highest neighbour.
  for (let pass = 0; pass < nx + nz; pass++) {
    let missing = 0;
    const prev = top.slice();
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        if (Number.isFinite(prev[j * nx + i])) continue;
        let best = -Infinity;
        if (i > 0) best = Math.max(best, prev[j * nx + i - 1]);
        if (i < nx - 1) best = Math.max(best, prev[j * nx + i + 1]);
        if (j > 0) best = Math.max(best, prev[(j - 1) * nx + i]);
        if (j < nz - 1) best = Math.max(best, prev[(j + 1) * nx + i]);
        if (Number.isFinite(best)) top[j * nx + i] = best;
        else missing++;
      }
    }
    if (!missing) break;
  }
  for (let k = 0; k < top.length; k++) if (!Number.isFinite(top[k])) top[k] = fp.maxY;

  // A cell is standable when some 2×2-cell block containing it (≈0.4 × 0.4 m) is level within two
  // height bands (≈ STEP_UP): roofs, seats and a van's short sloping hood ledge qualify; single-cell
  // features such as rails, rims, lips and mirrors don't. Standing next to a drop or a wall is fine.
  const band = (k: number) => Math.round(top[k] / SURFACE_BAND);
  const flat = new Uint8Array(nx * nz);
  if (standable) {
    for (let j = 0; j < Math.max(1, nz - 1); j++) {
      for (let i = 0; i < Math.max(1, nx - 1); i++) {
        const cells = [j * nx + i, j * nx + Math.min(nx - 1, i + 1), Math.min(nz - 1, j + 1) * nx + i, Math.min(nz - 1, j + 1) * nx + Math.min(nx - 1, i + 1)];
        let lo = Infinity, hi = -Infinity;
        for (const k of cells) { const b = band(k); lo = Math.min(lo, b); hi = Math.max(hi, b); }
        if (hi - lo <= 2) for (const k of cells) flat[k] = 1;
      }
    }
  }
  // Merge cells with the same height band and standability into rectangles (widest run, then rows).
  const key = (k: number) => band(k) * 2 + flat[k];
  const used = new Uint8Array(nx * nz);
  const out: Omit<BoxCollider, 'name'>[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (used[j * nx + i]) continue;
      const bnd = key(j * nx + i);
      let w = 1;
      while (i + w < nx && !used[j * nx + i + w] && key(j * nx + i + w) === bnd) w++;
      let h = 1;
      grow: while (j + h < nz) {
        for (let k = 0; k < w; k++) if (used[(j + h) * nx + i + k] || key((j + h) * nx + i + k) !== bnd) break grow;
        h++;
      }
      let maxTop = -Infinity;
      for (let jj = j; jj < j + h; jj++) for (let ii = i; ii < i + w; ii++) { used[jj * nx + ii] = 1; maxTop = Math.max(maxTop, top[jj * nx + ii]); }
      const lcx = -fp.hx + (i + w / 2) * cw, lcz = -fp.hz + (j + h / 2) * cd;
      out.push({
        kind: 'box',
        cx: fp.cx + lcx * cos - lcz * sin,
        cz: fp.cz + lcx * sin + lcz * cos,
        hx: (w * cw) / 2, hz: (h * cd) / 2,
        cos, sin,
        minY: fp.minY, maxY: maxTop,
        surface: flat[j * nx + i] === 1,
      });
    }
  }
  return out;
}

type Cluster = { minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number };

/** Merges clusters whose XZ extents overlap (the greedy pass can split one canopy into pieces). */
function mergeOverlapping(list: Cluster[]): Cluster[] {
  const out = list.map((c) => ({ ...c }));
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = out.length - 1; j > i; j--) {
        const a = out[i], b = out[j];
        if (a.maxX < b.minX || b.maxX < a.minX || a.maxZ < b.minZ || b.maxZ < a.minZ) continue;
        a.minX = Math.min(a.minX, b.minX); a.maxX = Math.max(a.maxX, b.maxX);
        a.minZ = Math.min(a.minZ, b.minZ); a.maxZ = Math.max(a.maxZ, b.maxZ);
        a.minY = Math.min(a.minY, b.minY); a.maxY = Math.max(a.maxY, b.maxY);
        out.splice(j, 1);
        changed = true;
      }
    }
  }
  return out;
}

/** Greedy XZ clustering of a merged mesh's vertices below `maxY` (one cluster per tree, pole, ...). */
function clusterVertices(mesh: Mesh, maxY: number, joinDist: number) {
  const pos = mesh.geometry.attributes.position;
  const v = new Vector3();
  type Cl = { minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number };
  const clusters: Cl[] = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    if (v.y > maxY) continue;
    let found: Cl | undefined;
    for (const c of clusters) {
      if (v.x > c.minX - joinDist && v.x < c.maxX + joinDist && v.z > c.minZ - joinDist && v.z < c.maxZ + joinDist) {
        found = c;
        break;
      }
    }
    if (!found) {
      found = { minX: v.x, maxX: v.x, minZ: v.z, maxZ: v.z, minY: v.y, maxY: v.y };
      clusters.push(found);
    }
    found.minX = Math.min(found.minX, v.x); found.maxX = Math.max(found.maxX, v.x);
    found.minZ = Math.min(found.minZ, v.z); found.maxZ = Math.max(found.maxZ, v.z);
    found.minY = Math.min(found.minY, v.y); found.maxY = Math.max(found.maxY, v.y);
  }
  return clusters;
}

/** Applies anisotropic filtering to the town textures (re-uploads them). */
export function setTextureAnisotropy(textures: Texture[], value: number): void {
  for (const t of textures) {
    if (t.anisotropy !== value) {
      t.anisotropy = value;
      t.needsUpdate = true;
    }
  }
}
