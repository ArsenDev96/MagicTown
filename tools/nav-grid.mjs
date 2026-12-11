// Generates shared/nav-grid.ts: the zombie bots' walkable map of the town (Phase 3.18.3A).
//
// The server does not load the town model. It plays the bots on this grid: one bit per 0.5 m cell, set where a
// zombie (radius BOT_RADIUS, a little wider than a player) can stand on the ground and reach on foot from the
// original spawn. Built from the game's own collision world and ground heights, like tools/spawn-points.mjs.
//
// A cell is walkable when: the circle at its centre touches no solid (buildings, walls, fences, trees, props);
// the ground is not covered by a low surface a bot could not be drawn on (benches, crates, vehicle roofs, roof
// triangles: bots stay on the ground and follow its height); the cell is joined to the spawn by cells whose ground
// steps are at most MAX_STEP. Cells not joined to the spawn (pockets, yards behind fences) stay blocked, so a bot
// can never be placed or led where it cannot leave again.
//
//   node tools/nav-grid.mjs [url=http://localhost:3000/] [debug.png]
// Run against a running production server (npm run build && npm start) or the dev server. Requires playwright-core
// and a local Chrome. Re-run only if the town model changes.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { chromeOptions } from './tests/chrome.mjs';

const url = process.argv[2] || 'http://localhost:3000/';
const BOT_RADIUS = 0.45;
const CELL = 0.5;
const MAX_STEP = 0.25;

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage();
await page.goto(url + (url.includes('?') ? '&' : '?') + 'quality=low');
await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 300000 });

const result = await page.evaluate(({ BOT_RADIUS, CELL, MAX_STEP }) => {
  const { collision, ground, spawn } = window.koreez.world();
  const b = collision.bounds;
  const minX = Math.floor(b.minX), minZ = Math.floor(b.minZ);
  const w = Math.ceil(b.maxX - minX) / CELL, h = Math.ceil(b.maxZ - minZ) / CELL;
  const idx = (i, j) => j * w + i;
  const cx = (i) => minX + (i + 0.5) * CELL, cz = (j) => minZ + (j + 0.5) * CELL;
  const p = { x: 0, z: 0 };
  const stand = (x, z) => {
    const y = ground.sample(x, z);
    p.x = x; p.z = z;
    if (collision.resolveCircle(p, BOT_RADIUS, y)) return false; // touches a solid
    // A bot is drawn on the ground: no bench, crate, car roof or roof surface may lift the feet.
    if (collision.surfaceBelow(x, z, y + 0.3, 0.1) > y + 0.04) return false;
    if (collision.roofBelow(x, z, y + 0.3) > y + 0.04) return false;
    return true;
  };
  const open = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) open[idx(i, j)] = stand(cx(i), cz(j)) ? 1 : 0;

  // Reachable on foot from the spawn (4-neighbour fill; ground steps of at most MAX_STEP).
  const reach = new Uint8Array(w * h);
  let si = Math.floor((spawn.x - minX) / CELL), sj = Math.floor((spawn.z - minZ) / CELL);
  if (!open[idx(si, sj)]) { // the spawn spot itself may touch something: take the nearest open cell
    let best = 1e9;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (open[idx(i, j)]) {
      const d = Math.hypot(cx(i) - spawn.x, cz(j) - spawn.z);
      if (d < best) { best = d; si = i; sj = j; }
    }
  }
  const queue = [idx(si, sj)];
  reach[idx(si, sj)] = 1;
  while (queue.length) {
    const c = queue.pop();
    const i = c % w, j = (c - i) / w;
    const y = ground.sample(cx(i), cz(j));
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, bb = j + dj;
      if (a < 0 || bb < 0 || a >= w || bb >= h) continue;
      const n = idx(a, bb);
      if (reach[n] || !open[n]) continue;
      if (Math.abs(ground.sample(cx(a), cz(bb)) - y) > MAX_STEP) continue;
      reach[n] = 1;
      queue.push(n);
    }
  }
  // Bits, row by row, least significant bit first, as base64.
  const bytes = new Uint8Array(Math.ceil((w * h) / 8));
  let count = 0;
  for (let k = 0; k < w * h; k++) if (reach[k]) { bytes[k >> 3] |= 1 << (k & 7); count++; }
  let bin = '';
  for (const v of bytes) bin += String.fromCharCode(v);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (reach[idx(i, j)]) { g.fillStyle = '#8c8'; g.fillRect(i, j, 1, 1); } else if (open[idx(i, j)]) { g.fillStyle = '#a63'; g.fillRect(i, j, 1, 1); }
  }
  return { minX, minZ, w, h, count, data: btoa(bin), open: open.reduce((s, v) => s + v, 0), map: cv.toDataURL() };
}, { BOT_RADIUS, CELL, MAX_STEP });
await browser.close();

const out = `/**
 * The zombie bots' walkable map of the town (Phase 3.18.3A), one bit per ${CELL} m cell: set where a bot (radius ${BOT_RADIUS} m)
 * can stand on the ground and reach on foot from the original spawn. Generated by tools/nav-grid.mjs from the game's
 * collision world, so the server can move bots without loading the town model. The server (server/navigation.ts)
 * decodes it once and shares it between all rooms. Do not edit by hand; re-run the tool if the town model changes.
 * Bits run row by row (x fastest), least significant bit first; cell (i, j) is the square starting at
 * (minX + i × cell, minZ + j × cell).
 */
export const NAV_GRID = {
  minX: ${result.minX},
  minZ: ${result.minZ},
  cell: ${CELL},
  width: ${result.w},
  height: ${result.h},
  radius: ${BOT_RADIUS},
  cells: ${result.count},
  data: '${result.data}',
} as const;
`;
writeFileSync(new URL('../shared/nav-grid.ts', import.meta.url), out);
if (process.argv[3]) writeFileSync(process.argv[3], Buffer.from(result.map.split(',')[1], 'base64'));
console.log(`${result.w}×${result.h} cells, ${result.count} walkable (${Math.round(result.count * CELL * CELL)} m², ${result.open - result.count} open cells not reachable), ${Math.round(result.data.length / 1024)} KB → shared/nav-grid.ts`);
