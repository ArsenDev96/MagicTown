// Generates shared/powerup-points.ts (Phase 3.5): places where power-ups can appear, spread over the
// town's streets, sidewalks, grass, gravel yards and a selection of elevated surfaces.
//
// Uses the game's own collision world, ground and ceiling heights, and the real player controller,
// so run it against the dev server (it imports source modules through Vite):
//   node tools/powerup-points.mjs [url=http://localhost:5173/] [debugMap.png]
// Requires `playwright-core` (like tools/benchmark.mjs) and a local Chrome.
// Re-run only if the town model, collision or movement tuning changes.
//
// Ground spots: reachable on foot from the original spawn (flood fill, as tools/spawn-points.mjs),
// 0.9 m clear of solids, flat, open sky above (no porch roofs or tree canopies), not inside the
// spawn area, then spread out evenly per ground type.
// Elevated spots: tops of standable props (benches, truck beds, containers, generators, vans) that
// the real PlayerController actually lands on, from the ground or from another reachable top, by
// walking or sprinting and the standard 1.4 m jump. No power-up is needed to reach any spot.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const url = process.argv[2] || 'http://localhost:5173/';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(url + (url.includes('?') ? '&' : '?') + 'quality=low');
await page.waitForFunction(() => window.koreez?.world, null, { timeout: 300000 });

const result = await page.evaluate(async () => {
  const THREE = await import('/node_modules/three/build/three.module.js');
  const { PlayerController, DEFAULT_TUNING } = await import('/src/character/PlayerController.ts');
  const { createPlayerState } = await import('/src/character/PlayerState.ts');
  const { SPAWN_POINTS } = await import('/shared/protocol.ts');
  const { collision, ground, ceiling, spawn } = window.koreez.world();
  const b = collision.bounds;
  const CELL = 0.5;
  const PLAYER_R = DEFAULT_TUNING.radius;
  const nx = Math.floor((b.maxX - b.minX) / CELL), nz = Math.floor((b.maxZ - b.minZ) / CELL);
  const idx = (i, j) => j * nx + i;
  const cellOf = (x, z) => idx(Math.floor((x - b.minX) / CELL), Math.floor((z - b.minZ) / CELL));
  const pos = (i, j) => [b.minX + (i + 0.5) * CELL, b.minZ + (j + 0.5) * CELL];
  const p = { x: 0, z: 0 };
  const free = (x, z, r, y = ground.sample(x, z)) => { p.x = x; p.z = z; return !collision.resolveCircle(p, r, y); };
  const openSky = (x, z, y, clear) => ceiling.nearest(x, z) > y + clear;
  const nearSpawn = (x, z) => SPAWN_POINTS.some((s) => Math.hypot(s.x - x, s.z - z) < 7);

  // 1. Flood fill: cells a player can stand in and walk to from the original spawn.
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
      if (Math.abs(ground.sample(x2, z2) - y) > 0.4 || !free(x2, z2, PLAYER_R)) continue;
      reach[idx(a, bb)] = 1;
      queue.push(idx(a, bb));
    }
  }
  const reachable = (x, z) => x > b.minX && z > b.minZ && x < b.maxX && z < b.maxZ && reach[cellOf(x, z)] === 1;

  // Ground type under a point: the walkable mesh hit first from above.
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

  // 2. Ground candidates.
  const ground_ = [];
  for (let j = 2; j < nz - 2; j++) for (let i = 2; i < nx - 2; i++) {
    if (!reach[idx(i, j)]) continue;
    const [x, z] = pos(i, j);
    if (Math.abs(x) > 95 || Math.abs(z) > 95 || nearSpawn(x, z)) continue;
    const y = ground.sample(x, z);
    if (y < 0.02 || y > 0.35) continue; // the empty field around the town is at 0
    let flat = true;
    for (const [dx, dz] of [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) if (Math.abs(ground.sample(x + dx, z + dz) - y) > 0.15) flat = false;
    if (!flat || !free(x, z, 0.9) || !openSky(x, z, y, 2.5)) continue;
    let ok = true;
    for (let dj = -2; dj <= 2 && ok; dj++) for (let di = -2; di <= 2; di++) if (!reach[idx(i + di, j + dj)]) { ok = false; break; }
    if (!ok) continue;
    const type = groundType(x, z);
    if (type) ground_.push({ x, y, z, on: type });
  }

  // 3. Elevated candidates: standable tops at least 0.5 x 0.5 m, raised, with room to stand.
  const label = (name, h) =>
    /^bench/.test(name) ? 'bench' : /^van/.test(name) ? (h > 1.6 ? 'van roof' : 'van hood') : /^truck/.test(name) ? 'truck bed'
      : /^container/.test(name) ? 'container' : /^generator/.test(name) ? 'generator' : /^trailer/.test(name) ? 'trailer' : name;
  const boxes = collision.colliders.filter((c) => c.kind === 'box' && c.surface && c.hx >= 0.25 && c.hz >= 0.25);
  const inside = (c, x, z, m) => {
    const dx = x - c.cx, dz = z - c.cz;
    return Math.abs(dx * c.cos + dz * c.sin) <= c.hx + m && Math.abs(-dx * c.sin + dz * c.cos) <= c.hz + m;
  };
  const elevated = [];
  for (const c of boxes) {
    const gy = ground.sample(c.cx, c.cz);
    const h = c.maxY - gy;
    if (h < 0.45 || Math.abs(c.cx) > 95 || Math.abs(c.cz) > 95 || nearSpawn(c.cx, c.cz)) continue;
    if (collision.surfaceBelow(c.cx, c.cz, Infinity, 0) > c.maxY + 0.01) continue; // a higher top above it
    if (!free(c.cx, c.cz, 0.3, c.maxY) || !openSky(c.cx, c.cz, c.maxY, 2.2)) continue;
    elevated.push({ c, x: c.cx, y: c.maxY, z: c.cz, h, on: label(c.name, h) });
  }

  // Distance from the box centre to its edge along a direction (ray-box in the box's frame).
  const extent = (c, dx, dz) => {
    const lx = dx * c.cos + dz * c.sin, lz = -dx * c.sin + dz * c.cos;
    return Math.min(Math.abs(lx) > 1e-6 ? c.hx / Math.abs(lx) : Infinity, Math.abs(lz) > 1e-6 ? c.hz / Math.abs(lz) : Infinity);
  };
  // Runs at the spot from `start` (on the ground or on another top), jumps `jumpAt` m before it and
  // keeps running; landing on something raised on the way (a van's hood), it jumps again at once,
  // as a player would (at most 3 jumps). True if the player stands on the target box within 4 s.
  const DT = 1 / 60;
  const attempt = (e, sx, sy, sz, sprint, jumpAt) => {
    const s = createPlayerState('sim', sx, sy, sz, 0);
    s.ground = sy;
    const ctrl = new PlayerController(s, collision, ground, ceiling);
    let jumps = 0;
    for (let i = 0; i < 240; i++) {
      const dx = e.x - s.position.x, dz = e.z - s.position.z;
      const d = Math.hypot(dx, dz);
      const standing = !s.airborne && s.crouch <= 0;
      if (standing && Math.abs(s.position.y - e.y) < 0.03 && inside(e.c, s.position.x, s.position.z, 0)) return true;
      if (standing && jumps < 3 && (jumps === 0 ? d <= jumpAt : s.position.y > ground.sample(s.position.x, s.position.z) + 0.3)) {
        ctrl.requestJump();
        jumps++;
      }
      ctrl.update(DT, d > 0.2 ? { x: 0, y: 1, sprint } : { x: 0, y: 0 }, Math.atan2(-dx, -dz));
    }
    return false;
  };
  const DIRS = 12;
  const tryReach = (e, starts) => {
    let wins = 0;
    for (const st of starts) {
      const dx = e.x - st.x, dz = e.z - st.z, d = Math.hypot(dx, dz);
      const ex = extent(e.c, dx / d, dz / d);
      for (const sprint of [false, true]) for (const extra of [0.3, 0.6, 0.9, 1.2, 1.5]) {
        if (ex + extra >= d) continue;
        if (attempt(e, st.x, st.y, st.z, sprint, ex + extra) && ++wins >= 3) return wins;
      }
    }
    return wins;
  };
  // From the ground: 12 directions, starting 2 m outside the box.
  for (const e of elevated) {
    const starts = [];
    for (let k = 0; k < DIRS; k++) {
      const a = (k / DIRS) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
      const r = extent(e.c, dx, dz) + 2;
      const x = e.x + dx * r, z = e.z + dz * r;
      if (reachable(x, z) && free(x, z, PLAYER_R)) starts.push({ x, y: ground.sample(x, z), z });
    }
    e.wins = tryReach(e, starts);
    e.from = 'ground';
  }
  // From another reachable top nearby (a van's roof from its hood), twice for longer chains.
  for (let pass = 0; pass < 2; pass++) {
    for (const e of elevated) {
      if (e.wins >= 3) continue;
      const starts = elevated.filter((o) => o !== e && o.wins >= 3 && o.y < e.y && Math.hypot(o.x - e.x, o.z - e.z) < 4).map((o) => ({ x: o.x, y: o.y, z: o.z }));
      if (!starts.length) continue;
      const w = tryReach(e, starts);
      if (w >= 3) { e.wins = w; e.from = 'top'; }
    }
  }
  const reachableTops = elevated.filter((e) => e.wins >= 3);

  // 4. Even spread: farthest-point sampling, taking ground types in turn (each keeps going while
  // its best candidate is at least MIN_GAP from every spot picked so far). One spot per object.
  const picked = [];
  const MIN_GAP = 9;
  const gap = (c) => picked.reduce((m, q) => Math.min(m, Math.hypot(q.x - c.x, q.z - c.z)), Infinity);
  const pools = { street: [], sidewalk: [], grass: [], yard: [] };
  for (const c of ground_) pools[c.on].push(c);
  const quota = { street: 12, sidewalk: 9, grass: 10, yard: 5 };
  let progress = true;
  while (progress) {
    progress = false;
    for (const type of Object.keys(pools)) {
      if (quota[type] <= 0) continue;
      let best = null, bestGap = MIN_GAP;
      for (const c of pools[type]) { const g = gap(c); if (g > bestGap) { bestGap = g; best = c; } }
      if (best) { picked.push(best); quota[type]--; progress = true; }
    }
  }
  // Elevated: up to 12, different kinds in turn, at least 6 m from everything else.
  const tops = {};
  for (const e of reachableTops) (tops[e.on] ??= []).push(e);
  let topCount = 0;
  progress = true;
  while (progress && topCount < 12) {
    progress = false;
    for (const kind of Object.keys(tops)) {
      if (topCount >= 12) break;
      let best = null, bestGap = 6;
      for (const e of tops[kind]) { const g = gap(e); if (g > bestGap) { bestGap = g; best = e; } }
      if (best) { picked.push(best); topCount++; progress = true; }
    }
  }

  // Debug map: reachable = grey, ground candidates = green, reachable tops = blue, picked = red.
  const cv = document.createElement('canvas');
  cv.width = nx; cv.height = nz;
  const g = cv.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, nx, nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (reach[idx(i, j)]) { g.fillStyle = '#777'; g.fillRect(i, j, 1, 1); }
  g.fillStyle = '#3a3';
  for (const c of ground_) g.fillRect((c.x - b.minX) / CELL, (c.z - b.minZ) / CELL, 1, 1);
  g.fillStyle = '#39f';
  for (const c of reachableTops) g.fillRect((c.x - b.minX) / CELL - 1, (c.z - b.minZ) / CELL - 1, 3, 3);
  g.fillStyle = '#f22';
  for (const c of picked) g.fillRect((c.x - b.minX) / CELL - 3, (c.z - b.minZ) / CELL - 3, 7, 7);
  const count = (list) => list.reduce((m, c) => ((m[c.on] = (m[c.on] || 0) + 1), m), {});
  return {
    picked: picked.map(({ x, y, z, on }) => ({ x, y, z, on })),
    stats: {
      groundCandidates: count(ground_),
      elevatedCandidates: elevated.length,
      reachableTops: count(reachableTops),
      unreachableTops: count(elevated.filter((e) => e.wins < 3)),
      picked: count(picked),
    },
    map: cv.toDataURL(),
  };
});
await browser.close();

const r2 = (v) => Math.round(v * 100) / 100;
const lines = result.picked.map(({ x, y, z, on }) => `  { x: ${r2(x)}, y: ${r2(y)}, z: ${r2(z)}, on: '${on}' },`);
const out = `/**
 * Power-up spots (Phase 3.5), spread across the town. Generated by tools/powerup-points.mjs from
 * the game's collision world and the real player controller: ground spots are on streets,
 * sidewalks, grass and gravel yards reachable on foot, clear of solids and under open sky; raised
 * spots are tops of benches, vehicles, containers and generators that a player reaches by
 * walking or sprinting and the standard 1.4 m jump. \`y\` is the height of what the power-up
 * rests on. Do not edit by hand; re-run the tool if the town model or movement changes.
 */
export const POWERUP_POINTS: readonly { x: number; y: number; z: number; on: string }[] = [
${lines.join('\n')}
];
`;
writeFileSync(new URL('../shared/powerup-points.ts', import.meta.url), out);
if (process.argv[3]) writeFileSync(process.argv[3], Buffer.from(result.map.split(',')[1], 'base64'));
console.log(JSON.stringify(result.stats, null, 1));
console.log(`${result.picked.length} spots → shared/powerup-points.ts`);
