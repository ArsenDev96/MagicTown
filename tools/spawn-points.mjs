// Generates shared/respawn-points.ts: respawn spots spread across the town, all on walkable
// ground that can be reached on foot from the original spawn (not inside buildings, fenced
// yards or props, and away from the map edge).
//
// Uses the game's own collision world and ground heights, so run it against a running app:
//   node tools/spawn-points.mjs [url=http://localhost:5173/] [count=24]
// Requires `playwright-core` (installed separately, like tools/benchmark.mjs) and a local Chrome.
// Re-run only if the town model changes.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const url = process.argv[2] || 'http://localhost:5173/';
const count = Number(process.argv[3] || 24);
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.goto(url + (url.includes('?') ? '&' : '?') + 'quality=low');
await page.waitForFunction(() => window.koreez?.world, null, { timeout: 300000 });

const result = await page.evaluate((count) => {
  const { collision, ground, spawn } = window.koreez.world();
  const b = collision.bounds;
  const CELL = 0.5;
  const PLAYER_R = 0.36;
  const nx = Math.floor((b.maxX - b.minX) / CELL), nz = Math.floor((b.maxZ - b.minZ) / CELL);
  const idx = (i, j) => j * nx + i;
  const pos = (i, j) => [b.minX + (i + 0.5) * CELL, b.minZ + (j + 0.5) * CELL];
  const p = { x: 0, z: 0 };
  const free = (x, z, r) => { p.x = x; p.z = z; return !collision.resolveCircle(p, r, ground.sample(x, z)); };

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

  // 2. Candidates: reachable, open space around (1.3 m clear), flat, low ground (no porches),
  //    and inside the built-up town: on the road/sidewalk/yard meshes (raised a few cm), not
  //    on the empty field around it (ground height 0).
  const cand = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!reach[idx(i, j)]) continue;
    const [x, z] = pos(i, j);
    if (Math.abs(x) > 95 || Math.abs(z) > 95) continue;
    const y = ground.sample(x, z);
    if (y < 0.02 || y > 0.35) continue;
    let flat = true;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.abs(ground.sample(x + dx, z + dz) - y) > 0.2) flat = false;
    if (!flat || !free(x, z, 1.3)) continue;
    // All 8 neighbours within 1 m must also be reachable (not a pocket at the edge of a yard).
    let ok = true;
    for (let dj = -2; dj <= 2 && ok; dj++) for (let di = -2; di <= 2; di++) if (!reach[idx(i + di, j + dj)]) { ok = false; break; }
    if (ok) cand.push([x, z, y]);
  }

  // 3. Farthest-point sampling for an even spread, starting next to the original spawn.
  const picked = [];
  let best = cand.reduce((m, c) => (Math.hypot(c[0] - spawn.x, c[1] - spawn.z) < Math.hypot(m[0] - spawn.x, m[1] - spawn.z) ? c : m));
  const dist = cand.map(() => Infinity);
  while (picked.length < count && best) {
    picked.push(best);
    let far = -1, fi = -1;
    cand.forEach((c, k) => {
      dist[k] = Math.min(dist[k], Math.hypot(c[0] - best[0], c[1] - best[1]));
      if (dist[k] > far) { far = dist[k]; fi = k; }
    });
    best = far > 4 ? cand[fi] : null;
  }
  const reachable = reach.reduce((s, v) => s + v, 0);
  // Debug map (optional 4th CLI arg): reachable = grey, candidates = green, picked = red.
  const cv = document.createElement('canvas');
  cv.width = nx; cv.height = nz;
  const g = cv.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, nx, nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (reach[idx(i, j)]) { g.fillStyle = '#777'; g.fillRect(i, j, 1, 1); }
  g.fillStyle = '#3a3';
  for (const [x, z] of cand) g.fillRect((x - b.minX) / CELL, (z - b.minZ) / CELL, 1, 1);
  g.fillStyle = '#f22';
  for (const [x, z] of picked) g.fillRect((x - b.minX) / CELL - 3, (z - b.minZ) / CELL - 3, 7, 7);
  return { picked, candidates: cand.length, reachableM2: reachable * CELL * CELL, map: cv.toDataURL() };
}, count);
await browser.close();

const r2 = (v) => Math.round(v * 100) / 100;
const lines = result.picked.map(([x, z, y]) => {
  const yaw = Math.atan2(-x, -z); // face the town centre
  return `  { x: ${r2(x)}, y: ${r2(y)}, z: ${r2(z)}, yaw: ${r2(yaw)} },`;
});
const out = `/**
 * Respawn spots for the knockout game (Phase 3.1), spread across the town.
 * Generated by tools/spawn-points.mjs from the game's collision world: every spot is on
 * flat, open, walkable ground (1.3 m clear of solids) that is reachable on foot from the
 * original spawn, so no one respawns inside a building, a fenced yard or outside the map.
 * Do not edit by hand; re-run the tool if the town model changes.
 */
export const RESPAWN_POINTS: readonly { x: number; y: number; z: number; yaw: number }[] = [
${lines.join('\n')}
];
`;
writeFileSync(new URL('../shared/respawn-points.ts', import.meta.url), out);
if (process.argv[4]) writeFileSync(process.argv[4], Buffer.from(result.map.split(',')[1], 'base64'));
console.log(`${result.picked.length} spots from ${result.candidates} candidates (reachable area ${Math.round(result.reachableM2)} m²) → shared/respawn-points.ts`);
