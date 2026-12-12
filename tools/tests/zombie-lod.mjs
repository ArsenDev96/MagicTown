// Phase 3.20.1: a zombie looks the same at every distance and graphics preset (real Chrome).
//
//   node tools/tests/zombie-lod.mjs [serverUrl=http://localhost:3361/] [--shots DIR] [--qualities auto,low,medium,high]
//
// Needs a built page (npm run build) served by a server with SOLO_TESTING=1 (quick play). One page per graphics preset: a zombie
// (the crowd's default zombie, drawn by the page's BotCrowd from a snapshot this test feeds it) stands on an open street at
// 8 m (near), 18 m (medium) and 45 m (far) from the camera. For each, the share of its pixels in the purple of its jacket and in
// the white of the T-shirt under it is measured: the jacket must stay on at every distance (before Phase 3.20.1 the far zombie
// lost its hair and jacket and showed the T-shirt). Then the same spot, 28 m away (inside the near/far hysteresis band), is
// drawn once in near detail and once in far detail: the two pictures must match (no visible pop at the switch).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const qualities = (opt('--qualities') ?? 'auto,low,medium,high').split(',');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3361/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOT = 1_000_000;
/** An open street (nav grid: walkable 8 m behind and 52 m ahead, 3 m to each side), looking +x. */
const SPOT = { x: -0.25, z: -49.75, yaw: Math.PI / 2 };

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const results = [];
try {
  for (const q of qualities) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}?quality=${q}&quickplay`);
    await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
    await page.fill('#nickname', 'Viewer');
    await page.click('#play');
    await page.waitForFunction(() => window.koreez.welcome().playing, null, { timeout: 60000 });
    await page.addStyleTag({ content: '#esc-menu, #lock-hint, #pause-shade { display: none !important; }' });
    await page.evaluate((s) => { const k = window.koreez; k.teleport(s.x, s.z, s.yaw); k.camera.placeBehind(s.yaw); k.camera.snap(); k.botsClear(); }, SPOT);
    await sleep(1500);
    let n = 1;
    /** Puts the one zombie `d` m from the camera, ahead and a little to the side, facing the camera; returns its crop on screen. */
    const place = async (d) => {
      const box = await page.evaluate(([d, n, id]) => {
        const k = window.koreez, cam = k.camera.camera;
        cam.updateMatrixWorld();
        const C = cam.position;
        const dir = new C.constructor();
        cam.getWorldDirection(dir);
        const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
        const side = Math.min(2.2, d * 0.12);
        const x = C.x + fx * Math.sqrt(d * d - side * side) - fz * side, z = C.z + fz * Math.sqrt(d * d - side * side) + fx * side;
        const yaw = Math.atan2(C.x - x, C.z - z);
        k.botsApply({ n, full: 1, bots: [[id, x, z, yaw, 0, 0, 0]] });
        const p = (y) => { const v = new C.constructor(x, y, z).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; };
        const feet = p(0), top = p(1.75);
        const h = Math.max(4, feet.y - top.y);
        return { x: Math.round(feet.x - h * 0.42), y: Math.round(top.y - h * 0.05), width: Math.round(h * 0.84), height: Math.round(h * 1.1) };
      }, [d, n++, BOT]);
      await sleep(900); // the crowd glides to the new spot, then idles
      return box;
    };
    /** A screenshot crop's pixels (decoded in the page). */
    const grab = async (box, name) => {
      const png = await page.screenshot({ clip: box });
      if (shots && name) writeFileSync(join(shots, `${q}-${name}.png`), png);
      return page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        return { w: img.width, h: img.height, rgb: Array.from(g.getImageData(0, 0, img.width, img.height).data) };
      }, png.toString('base64'));
    };
    /**
     * The zombie's own pixels: the crop with the zombie against the same crop without it (the crowd emptied), so snow, road and
     * sky never count. Of those pixels: the share in the jacket's purple, the share in the T-shirt's white, and their mean colour.
     */
    const measure = async (box, name) => {
      const withZ = await grab(box, name);
      await page.evaluate(() => window.koreez.botsClear());
      await sleep(250);
      const bg = await grab(box, null);
      const d = withZ.rgb, e = bg.rgb;
      let n = 0, purple = 0, white = 0, sr = 0, sg = 0, sb = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (Math.abs(d[i] - e[i]) + Math.abs(d[i + 1] - e[i + 1]) + Math.abs(d[i + 2] - e[i + 2]) < 40) continue; // background
        n++;
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
        sr += r; sg += g; sb += b;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), s = max ? (max - min) / max : 0;
        let h = 0;
        if (max !== min) h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
        h = (h * 60 + 360) % 360;
        if (h >= 250 && h <= 295 && s > 0.3 && max > 0.2) purple++;
        if (s < 0.12 && max > 0.8) white++;
      }
      const k = Math.max(1, n);
      return { w: withZ.w, h: withZ.h, px: n, purple: purple / k, white: white / k, mean: [sr / k, sg / k, sb / k] };
    };
    const colourGap = (a, b) => Math.hypot(a.mean[0] - b.mean[0], a.mean[1] - b.mean[1], a.mean[2] - b.mean[2]);
    const info = await page.evaluate(() => ({ quality: window.koreez.quality(), bots: window.koreez.bots() }));
    const row = { q, mode: info.quality.mode, tier: info.quality.tier, dist: {} };
    for (const [name, d] of [['near', 8], ['medium', 18], ['far', 45]]) {
      const box = await place(d);
      const b = (await page.evaluate(() => window.koreez.bots()))[0];
      const m = await measure(box, name);
      row.dist[name] = { d, far: b?.far, drawCalls: b?.drawCalls, purple: +m.purple.toFixed(3), white: +m.white.toFixed(3), pixels: m.px, mean: m.mean.map((v) => +v.toFixed(3)) };
    }
    // The hysteresis band: 28 m in near detail (came from 20 m), then in far detail (came from 40 m).
    await place(20);
    const nearBox = await place(28);
    const nearAt28 = (await page.evaluate(() => window.koreez.bots()))[0];
    const A = await measure(nearBox, 'band-near');
    await place(20);
    await place(40);
    const farBox = await place(28);
    const farAt28 = (await page.evaluate(() => window.koreez.bots()))[0];
    const B = await measure(farBox, 'band-far');
    row.band = { nearDetail: nearAt28?.far === false, farDetail: farAt28?.far === true, colourGap: +colourGap(A, B).toFixed(3), purpleNear: +A.purple.toFixed(3), purpleFar: +B.purple.toFixed(3), whiteNear: +A.white.toFixed(3), whiteFar: +B.white.toFixed(3) };
    if (shots) {
      await place(45);
      await page.screenshot({ path: join(shots, `${q}-scene-far.png`) });
      await place(8);
      await page.screenshot({ path: join(shots, `${q}-scene-near.png`) });
    }
    results.push(row);
    console.log(`INFO  ${q} (mode ${row.mode}${row.tier ? ', tier ' + row.tier : ''}): ${JSON.stringify(row.dist)} band ${JSON.stringify(row.band)}`);
    const { near, medium, far } = row.dist;
    check(`${q}: near and medium zombies are in near detail, the far one in far detail`, near.far === false && medium.far === false && far.far === true, JSON.stringify([near.far, medium.far, far.far]));
    check(`${q}: far detail takes fewer draw calls`, far.drawCalls < near.drawCalls, `${near.drawCalls} → ${far.drawCalls}`);
    const ratio = (x) => x.purple / Math.max(0.001, near.purple);
    check(`${q}: the jacket's purple is there at every distance`, near.purple > 0.05 && ratio(medium) > 0.5 && ratio(far) > 0.5, `${near.purple} / ${medium.purple} / ${far.purple}`);
    check(`${q}: the white T-shirt under the jacket never shows at a distance`, far.white <= near.white + 0.05 && medium.white <= near.white + 0.05, `${near.white} / ${medium.white} / ${far.white}`);
    check(`${q}: at the near/far switch the zombie keeps its colours (no pop)`, row.band.nearDetail && row.band.farDetail && row.band.colourGap < 0.06 && Math.abs(row.band.purpleNear - row.band.purpleFar) < 0.1 && Math.abs(row.band.whiteNear - row.band.whiteFar) < 0.05, JSON.stringify(row.band));
    check(`${q}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await page.close();
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
}
await browser.close();
if (shots) writeFileSync(join(shots, 'results.json'), JSON.stringify(results, null, 2));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll zombie LOD checks passed');
process.exit(failed ? 1 : 0);
