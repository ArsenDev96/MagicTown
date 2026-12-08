// Generates shared/snowball-points.ts (Phase 3.10): the 12 snowball supply spots.
//
// Uses the game's own collision world, ground and ceiling heights and ground types (like
// tools/powerup-points.mjs), so run it against the dev server (it imports source modules
// through Vite):
//   node tools/snowball-points.mjs [url=http://localhost:5173/] [debugMap.png]
// Requires `playwright-core` (like the tests) and a local Chrome.
// Re-run only if the town model, collision, respawn/power-up spots or decorations change.
//
// A spot must be:
// - reachable on foot from the original spawn (flood fill, as tools/spawn-points.mjs);
// - on a sidewalk, grass or gravel yard, never on a road (supplies don't block traffic), but
//   1.6–5 m from a road, so they sit along streets and gathering points without spilling onto them;
// - flat, 1.3 m clear of solids, under open sky;
// - at least 4 m from respawn spots, 3 m from power-up spots, 8 m from the player spawn, and
//   clear of the Christmas decorations (snowmen, trees, gifts, sleigh) so it never overlaps one;
// then 12 are spread out by farthest-point sampling, one per region of the town in turn, so
// players have to move around the map.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { chromeOptions } from './tests/chrome.mjs';

const url = process.argv[2] || 'http://localhost:5173/';
const COUNT = 12;

const browser = await chromium.launch({ ...chromeOptions(), headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(url + (url.includes('?') ? '&' : '?') + 'quality=low');
await page.waitForFunction(() => window.koreez?.world, null, { timeout: 300000 });

const result = await page.evaluate(async (COUNT) => {
  const THREE = await import('/node_modules/three/build/three.module.js');
  const { DEFAULT_TUNING } = await import('/src/character/PlayerController.ts');
  const { SPAWN_POINTS } = await import('/shared/protocol.ts');
  const { RESPAWN_POINTS } = await import('/shared/respawn-points.ts');
  const { POWERUP_POINTS } = await import('/shared/powerup-points.ts');
  const { SNOWMAN_SPOTS } = await import('/shared/snowmen.ts');
  const { BIG_TREE, SLEIGH, SMALL_TREES, GIFT_PILES } = await import('/src/world/seasons/placements.ts');
  const { collision, ground, ceiling, spawn } = window.koreez.world();
  const b = collision.bounds;
  const CELL = 0.5;
  const nx = Math.floor((b.maxX - b.minX) / CELL), nz = Math.floor((b.maxZ - b.minZ) / CELL);
  const idx = (i, j) => j * nx + i;
  const pos = (i, j) => [b.minX + (i + 0.5) * CELL, b.minZ + (j + 0.5) * CELL];
  const p = { x: 0, z: 0 };
  const free = (x, z, r, y = ground.sample(x, z)) => { p.x = x; p.z = z; return !collision.resolveCircle(p, r, y); };

  // 1. Flood fill from the spawn: cells a player can stand in and walk to.
  const reach = new Uint8Array(nx * nz);
  const si = Math.floor((spawn.x - b.minX) / CELL), sj = Math.floor((spawn.z - b.minZ) / CELL);
  const queue = [idx(si, sj)];
  reach[idx(si, sj)] = 1;
  while (queue.length) {
    const c = queue.pop();
    const i = c % nx, j = (c - i) / nx;
    const [x, z] = pos(i, j);
    const y = ground.sample(x, z);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, bb = j + dj;
      if (a < 0 || bb < 0 || a >= nx || bb >= nz || reach[idx(a, bb)]) continue;
      const [x2, z2] = pos(a, bb);
      if (Math.abs(ground.sample(x2, z2) - y) > 0.4 || !free(x2, z2, DEFAULT_TUNING.radius)) continue;
      reach[idx(a, bb)] = 1;
      queue.push(idx(a, bb));
    }
  }

  // 2. Ground type under a point: the walkable mesh hit first from above.
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();
  const gname = (o) => o.userData?.name ?? o.name;
  const topGroup = (o) => { for (let q = o; q; q = q.parent) if (q.parent && gname(q.parent) === 'SmallTown') return gname(q); return ''; };
  const walkables = [];
  window.koreez.scene.traverse((o) => { if (o.isMesh && ['Roads', 'RoadMarkings', 'Sidewalks', 'YardGravel'].includes(topGroup(o))) walkables.push(o); });
  const groundType = (x, z) => {
    ray.set(origin.set(x, 30, z), down);
    const h = ray.intersectObjects(walkables, false)[0];
    if (!h) return null;
    const g = topGroup(h.object);
    const m = (Array.isArray(h.object.material) ? h.object.material[0] : h.object.material).name;
    if (g === 'Roads' || g === 'RoadMarkings') return 'street';
    if (g === 'YardGravel') return 'yard';
    if (g === 'Sidewalks') return m === 'grass' ? 'grass' : 'sidewalk';
    return null;
  };

  // Road cells (for "near a street" and the debug map).
  const roadCells = [];
  for (let j = 0; j < nz; j += 2) for (let i = 0; i < nx; i += 2) {
    if (!reach[idx(i, j)]) continue;
    const [x, z] = pos(i, j);
    if (groundType(x, z) === 'street') roadCells.push([x, z]);
  }
  const nearRoad = (x, z, r) => roadCells.some(([rx, rz]) => (rx - x) ** 2 + (rz - z) ** 2 < r * r);

  // 3. Things a supply must keep clear of (m).
  const keepOut = [
    ...RESPAWN_POINTS.map((s) => [s.x, s.z, 4]),
    ...SPAWN_POINTS.map((s) => [s.x, s.z, 8]),
    ...POWERUP_POINTS.map((s) => [s.x, s.z, 3]),
    ...SNOWMAN_SPOTS.map((s) => [s.x, s.z, 3.5]),
    [BIG_TREE.x, BIG_TREE.z, 7], [SLEIGH.x, SLEIGH.z, 4.5],
    ...SMALL_TREES.map((s) => [s.x, s.z, 3]),
    ...GIFT_PILES.map((s) => [s.x, s.z, 2.5]),
  ];
  const clearOfAll = (x, z) => keepOut.every(([kx, kz, r]) => Math.hypot(kx - x, kz - z) >= r);

  const cands = [];
  for (let j = 3; j < nz - 3; j++) for (let i = 3; i < nx - 3; i++) {
    if (!reach[idx(i, j)]) continue;
    const [x, z] = pos(i, j);
    if (Math.abs(x) > 92 || Math.abs(z) > 92) continue;
    const y = ground.sample(x, z);
    if (y < 0.02 || y > 0.35) continue; // the empty field around the town is at 0
    let flat = true;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.abs(ground.sample(x + dx, z + dz) - y) > 0.12) flat = false;
    if (!flat || !free(x, z, 1.3) || ceiling.nearest(x, z) < y + 3) continue;
    let ok = true;
    for (let dj = -3; dj <= 3 && ok; dj++) for (let di = -3; di <= 3; di++) if (!reach[idx(i + di, j + dj)]) { ok = false; break; }
    if (!ok || !clearOfAll(x, z)) continue;
    const type = groundType(x, z);
    if (!type || type === 'street') continue;
    if (!nearRoad(x, z, 5) || nearRoad(x, z, 1.6)) continue; // beside a street, but not spilling onto it
    cands.push({ x, y, z, on: type });
  }

  // 4. Spread: farthest-point sampling, the four town blocks (quadrants around the crossing) in
  // turn, COUNT / 4 each, so every part of the town has its supplies.
  const region = (c) => (c.x < 0 ? 0 : 1) + (c.z < 0 ? 0 : 2);
  const perRegion = Math.ceil(COUNT / 4);
  const picked = [];
  const gap = (c) => picked.reduce((m, q) => Math.min(m, Math.hypot(q.x - c.x, q.z - c.z)), Infinity);
  const MIN_GAP = 16;
  const byRegion = new Map();
  for (const c of cands) { const r = region(c); if (!byRegion.has(r)) byRegion.set(r, []); byRegion.get(r).push(c); }
  // Start from the town centre (closest candidate to the crossing), then spread out.
  const centre = cands.reduce((best, c) => (!best || Math.hypot(c.x, c.z) < Math.hypot(best.x, best.z) ? c : best), null);
  if (centre) picked.push(centre);
  let progress = true;
  while (progress && picked.length < COUNT) {
    progress = false;
    for (const [r, list] of byRegion) {
      if (picked.length >= COUNT) break;
      if (picked.filter((c) => region(c) === r).length >= perRegion) continue;
      let best = null, bestGap = MIN_GAP;
      for (const c of list) { const g = gap(c); if (g > bestGap) { bestGap = g; best = c; } }
      if (best) { picked.push(best); progress = true; }
    }
  }

  const cv = document.createElement('canvas');
  cv.width = nx; cv.height = nz;
  const g = cv.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, nx, nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (reach[idx(i, j)]) { g.fillStyle = '#666'; g.fillRect(i, j, 1, 1); }
  g.fillStyle = '#888';
  for (const [x, z] of roadCells) g.fillRect((x - b.minX) / CELL, (z - b.minZ) / CELL, 2, 2);
  g.fillStyle = '#3a3';
  for (const c of cands) g.fillRect((c.x - b.minX) / CELL, (c.z - b.minZ) / CELL, 1, 1);
  g.fillStyle = '#fc3';
  for (const s of RESPAWN_POINTS) g.fillRect((s.x - b.minX) / CELL - 2, (s.z - b.minZ) / CELL - 2, 4, 4);
  g.fillStyle = '#c3f';
  for (const s of POWERUP_POINTS) g.fillRect((s.x - b.minX) / CELL - 2, (s.z - b.minZ) / CELL - 2, 4, 4);
  g.fillStyle = '#4cf';
  for (const c of picked) g.fillRect((c.x - b.minX) / CELL - 4, (c.z - b.minZ) / CELL - 4, 9, 9);
  const nearest = (c, list) => list.reduce((m, q) => Math.min(m, Math.hypot(q.x - c.x, q.z - c.z)), Infinity);
  return {
    picked: picked.map(({ x, y, z, on }) => ({ x, y, z, on })),
    stats: {
      candidates: cands.length,
      minGap: Math.min(...picked.map((c) => picked.filter((q) => q !== c).reduce((m, q) => Math.min(m, Math.hypot(q.x - c.x, q.z - c.z)), Infinity))),
      nearestRespawn: Math.min(...picked.map((c) => nearest(c, RESPAWN_POINTS))),
      nearestPowerup: Math.min(...picked.map((c) => nearest(c, POWERUP_POINTS))),
    },
    map: cv.toDataURL(),
  };
}, COUNT);
await browser.close();

if (result.picked.length < COUNT) {
  console.error(`only ${result.picked.length} spots found`, result.stats);
  process.exit(1);
}
const r2 = (v) => Math.round(v * 100) / 100;
const lines = result.picked.map(({ x, y, z, on }) => `  { x: ${r2(x)}, y: ${r2(y)}, z: ${r2(z)}, on: '${on}' },`);
const out = `/**
 * Snowball supply spots (Phase 3.10): stable ids = index. Generated by tools/snowball-points.mjs
 * from the game's collision world, ground and ground types: on sidewalks, grass and gravel yards
 * next to a street (never on the road), reachable on foot, flat, 1.3 m clear of solids, under open
 * sky, away from respawn spots, power-up spots, the spawn and the Christmas decorations, and spread
 * over the whole town. \`y\` is the ground height. Do not edit by hand; re-run the tool instead.
 */
export const SNOWBALL_POINTS: readonly { x: number; y: number; z: number; on: string }[] = [
${lines.join('\n')}
];
`;
writeFileSync(new URL('../shared/snowball-points.ts', import.meta.url), out);
if (process.argv[3]) writeFileSync(process.argv[3], Buffer.from(result.map.split(',')[1], 'base64'));
console.log(JSON.stringify(result.stats, null, 1));
console.log(`${result.picked.length} spots → shared/snowball-points.ts`);
