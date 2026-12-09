// Movement regression: the same wall stop, roof walk and bench landing with Winter Mode on and off.
// node tools/tests/movement.mjs [baseUrl]   (default http://localhost:5173/, the dev server)
// The bench step holds keys for wall-clock time, so its landing point varies by a few cm per run.
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const base = process.argv[2] ?? 'http://localhost:5173/';
await page.goto(base + '?quality=medium&quickplay');
await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
await page.fill('#nickname', 'Mover'); await page.click('#play');
await page.waitForFunction(() => window.koreez.welcome().playing);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = async (env) => {
  await page.evaluate((e) => window.koreez.setEnvironment(e), env);
  const out = {};
  // 1. Sprint north into house01_1's south wall... (start on the sidewalk, walk +z towards the house at z≈12.8)
  await page.evaluate(() => { const k = window.koreez; k.teleport(11.5, 6.5, 0); k.camera.placeBehind(0); k.camera.snap(); });
  await sleep(300);
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); await sleep(1800); await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
  await sleep(400);
  out.wall = await page.evaluate(() => window.koreez.player().position);
  // 2. Rooftop: stand on house02_1's roof and walk along it.
  await page.evaluate(() => { const k = window.koreez; k.teleport(29.8, 30.5, Math.PI / 2, 6.0); k.camera.placeBehind(Math.PI / 2); k.camera.snap(); });
  await sleep(600);
  const r0 = await page.evaluate(() => window.koreez.player().position);
  await page.keyboard.down('KeyW'); await sleep(900); await page.keyboard.up('KeyW'); await sleep(500);
  out.roof = { start: r0, end: await page.evaluate(() => window.koreez.player()) };
  // 3. Jump onto the bench at (20, 7.4) from the sidewalk.
  await page.evaluate(() => { const k = window.koreez; k.teleport(20, 5.8, 0); k.camera.placeBehind(0); k.camera.snap(); });
  await sleep(300);
  await page.keyboard.down('KeyW'); await sleep(120); await page.keyboard.press('Space'); await sleep(380); await page.keyboard.up('KeyW'); await sleep(900);
  out.bench = await page.evaluate(() => window.koreez.player());
  return out;
};
const a = await run('christmas'), b = await run('classic');
const f = (p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`;
console.log('wall   christmas', f(a.wall), '| classic', f(b.wall));
console.log('roof   christmas', f(a.roof.start), '->', f(a.roof.end.position), 'airborne', a.roof.end.airborne, '| classic', f(b.roof.start), '->', f(b.roof.end.position), 'airborne', b.roof.end.airborne);
console.log('bench  christmas', f(a.bench.position), 'ground', a.bench.ground.toFixed(2), '| classic', f(b.bench.position), 'ground', b.bench.ground.toFixed(2));
await browser.close();
