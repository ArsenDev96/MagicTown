// Phase 3.19.7: Survival's zombie types on a real page (Chrome): each type is recognisable (its clothes' colour, its size, its
// gait) and looks the same at every distance and graphics preset, with no change of clothes or hair at the near/far switch.
//
//   node tools/tests/zombie-types-ui.mjs [serverUrl=http://localhost:3365/] [--shots DIR] [--qualities auto,low,medium,high]
//
// Needs a built page (npm run build) served by a server with SOLO_TESTING=1 (quick play), e.g.
//   PORT=3365 SOLO_TESTING=1 node server/index.ts
// The zombies are the page's own crowd (BotCrowd), fed snapshots in the server's format with the kind on the wire, as in
// zombie-lod.mjs. For each preset and type: the zombie at 8, 18 and 45 m (the far one in far detail) and at 28 m in near and in
// far detail; the share of its own pixels in its jacket's colour (purple, orange, dark red) and in the T-shirt's white, and its
// height on screen against the Normal one's. Then the gait: each type walked at its own speed, its steps counted.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { SURVIVAL } from '../../shared/survival.ts';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const qualities = (opt('--qualities') ?? 'auto,low,medium,high').split(',');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3365/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOT = 1_000_000;
const KINDS = ['normal', 'runner', 'tank'];
const Z = SURVIVAL.zombieTypes;
/** An open street (nav grid: walkable 8 m behind and 52 m ahead, 3 m to each side), looking +x. */
const SPOT = { x: -0.25, z: -49.75, yaw: Math.PI / 2 };
/** Each type's jacket colour, as hue (degrees) and saturation / brightness ranges. */
const JACKET = {
  normal: { name: 'purple', hue: [250, 295], s: 0.3, v: [0.2, 1] },
  runner: { name: 'orange', hue: [14, 42], s: 0.55, v: [0.45, 1] },
  tank: { name: 'dark red', hue: [340, 372], s: 0.45, v: [0.16, 0.66] },
};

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
    // No falling snow while measuring: flakes differ between two screenshots and would count as the zombie's pixels.
    await page.evaluate((s) => { const k = window.koreez; k.snowfall(false); k.teleport(s.x, s.z, s.yaw); k.camera.placeBehind(s.yaw); k.camera.snap(); k.botsClear(); }, SPOT);
    await sleep(1500);
    let n = 1;
    /** Puts one zombie of `kind` `d` m from the camera, ahead and a little to the side, facing the camera; returns its crop. */
    const place = async (d, kind, side = null) => {
      const box = await page.evaluate(([d, n, id, kind, side, scale]) => {
        const k = window.koreez, cam = k.camera.camera;
        cam.updateMatrixWorld();
        const C = cam.position;
        const dir = new C.constructor();
        cam.getWorldDirection(dir);
        const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
        const off = side ?? (d < 12 ? 2.6 : Math.min(2.2, d * 0.12)); // near: well clear of our own character in the foreground
        const ahead = Math.sqrt(Math.max(0, d * d - off * off));
        const x = C.x + fx * ahead - fz * off, z = C.z + fz * ahead + fx * off;
        const yaw = Math.atan2(C.x - x, C.z - z);
        k.botsApply({ n, full: 1, bots: [[id, x, z, yaw, 0, 0, 0, kind]] });
        const p = (y) => { const v = new C.constructor(x, y, z).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; };
        const feet = p(0), top = p(2.2 * scale); // room above the head for any hairstyle
        const h = Math.max(4, feet.y - top.y);
        return { x: Math.round(feet.x - h * 0.36), y: Math.round(top.y - h * 0.04), width: Math.round(h * 0.72), height: Math.round(h * 1.1) };
      }, [d, n++, BOT, KINDS.indexOf(kind), side, Z[kind].scale]);
      await sleep(900); // the crowd glides to the new spot, then idles
      return box;
    };
    const grab = async (box, name) => {
      const clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, 1280 - Math.max(0, box.x)), height: Math.min(box.height, 720 - Math.max(0, box.y)) };
      const png = await page.screenshot({ clip });
      if (shots && name) writeFileSync(join(shots, `${q}-${name}.png`), png);
      return page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        return { w: img.width, h: img.height, rgb: Array.from(g.getImageData(0, 0, img.width, img.height).data) };
      }, png.toString('base64'));
    };
    /** The zombie's own pixels (against the same crop without it): jacket-colour share, white share, mean colour, height in rows. */
    const measure = async (box, kind, name) => {
      const withZ = await grab(box, name);
      await page.evaluate(() => window.koreez.botsClear());
      await sleep(250);
      const bg = await grab(box, null);
      const d = withZ.rgb, e = bg.rgb, J = JACKET[kind];
      const rows = new Array(withZ.h).fill(0);
      let n = 0, jacket = 0, white = 0, sr = 0, sg = 0, sb = 0, top = Infinity, bottom = -1, hem = -1;
      for (let i = 0; i < d.length; i += 4) {
        if (Math.abs(d[i] - e[i]) + Math.abs(d[i + 1] - e[i + 1]) + Math.abs(d[i + 2] - e[i + 2]) < 40) continue;
        n++;
        const row = Math.floor(i / 4 / withZ.w);
        rows[row]++;
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
        sr += r; sg += g; sb += b;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), s = max ? (max - min) / max : 0;
        let h = 0;
        if (max !== min) h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
        h = (h * 60 + 360) % 360;
        const hh = h < J.hue[0] && J.hue[1] > 360 ? h + 360 : h;
        if (hh >= J.hue[0] && hh <= J.hue[1] && s > J.s && max >= J.v[0] && max <= J.v[1]) { jacket++; hem = Math.max(hem, row); }
        if (s < 0.12 && max > 0.8) white++;
      }
      // Rows with a pixel or two are something drifting past behind it (a snowflake, a bird), not the zombie.
      for (let row = 0; row < withZ.h; row++) if (rows[row] >= 3) { top = Math.min(top, row); bottom = row; }
      const k = Math.max(1, n);
      // `legs`: from the jacket's hem down to the feet (rows), a length every type shares at its own scale (hair and hoods differ).
      return { px: n, jacket: jacket / k, white: white / k, mean: [sr / k, sg / k, sb / k], height: bottom >= top ? bottom - top + 1 : 0, legs: hem >= 0 ? bottom - hem : 0 };
    };
    const gap = (a, b) => Math.hypot(a.mean[0] - b.mean[0], a.mean[1] - b.mean[1], a.mean[2] - b.mean[2]);
    const describe = () => page.evaluate(() => window.koreez.bots()[0]);
    const info = await page.evaluate(() => window.koreez.quality());
    const row = { q, mode: info.mode, tier: info.tier, kinds: {} };
    for (const kind of KINDS) {
      const r = { dist: {} };
      for (const [name, d] of [['near', 8], ['medium', 18], ['far', 45]]) {
        const box = await place(d, kind);
        const b = await describe();
        const m = await measure(box, kind, `${kind}-${name}`);
        r.dist[name] = { d, far: b?.far, drawCalls: b?.drawCalls, kind: b?.kind, jacketItem: b?.jacket, hair: b?.hair, scale: b?.scale, jacket: +m.jacket.toFixed(3), white: +m.white.toFixed(3), height: m.height, legs: m.legs, pixels: m.px };
      }
      await place(20, kind);
      const nb = await place(28, kind);
      const nearAt28 = await describe();
      const A = await measure(nb, kind, `${kind}-band-near`);
      await place(20, kind);
      await place(40, kind);
      const fb = await place(28, kind);
      const farAt28 = await describe();
      const B = await measure(fb, kind, `${kind}-band-far`);
      r.band = { nearDetail: nearAt28?.far === false, farDetail: farAt28?.far === true, colourGap: +gap(A, B).toFixed(3), jacketNear: +A.jacket.toFixed(3), jacketFar: +B.jacket.toFixed(3), whiteNear: +A.white.toFixed(3), whiteFar: +B.white.toFixed(3) };
      row.kinds[kind] = r;
      console.log(`INFO  ${q} ${kind}: ${JSON.stringify(r.dist)} band ${JSON.stringify(r.band)}`);
      const { near, medium, far } = r.dist;
      const J = JACKET[kind].name;
      check(`${q} ${kind}: drawn as a ${kind} (${near.jacketItem}, ${near.hair} hair, ×${near.scale})`, near.kind === kind && medium.kind === kind && far.kind === kind && near.scale === Z[kind].scale && far.jacketItem === near.jacketItem && far.hair === near.hair);
      check(`${q} ${kind}: near and medium in near detail, far in far detail with fewer draw calls`, near.far === false && medium.far === false && far.far === true && far.drawCalls < near.drawCalls, `${near.drawCalls} → ${far.drawCalls}`);
      const ratio = (x) => x.jacket / Math.max(0.001, near.jacket);
      check(`${q} ${kind}: its ${J} jacket shows at every distance`, near.jacket > 0.05 && ratio(medium) > 0.5 && ratio(far) > 0.5, `${near.jacket} / ${medium.jacket} / ${far.jacket}`);
      check(`${q} ${kind}: the white T-shirt never shows through at a distance`, far.white <= near.white + 0.05 && medium.white <= near.white + 0.05, `${near.white} / ${medium.white} / ${far.white}`);
      check(`${q} ${kind}: no change of clothes at the near/far switch`, r.band.nearDetail && r.band.farDetail && r.band.colourGap < 0.06 && Math.abs(r.band.jacketNear - r.band.jacketFar) < 0.1 && Math.abs(r.band.whiteNear - r.band.whiteFar) < 0.05, JSON.stringify(r.band));
    }
    // Silhouette: heights on screen at 8 m and 18 m against the Normal one. Hairstyles differ (messy tufts, a mohawk, bald), so
    // around the body's ×0.9 and ×1.35 (the exact scale is checked above): the Runner clearly smaller, the Tank clearly bigger.
    for (const at of ['near', 'medium']) {
      const h = Object.fromEntries(KINDS.map((k) => [k, row.kinds[k].dist[at].height]));
      const r = { runner: h.runner / h.normal, tank: h.tank / h.normal };
      check(`${q}: sizes on screen (${row.kinds.normal.dist[at].d} m): the Runner ~0.9×, the Tank ~1.35× the Normal zombie`, r.runner > 0.78 && r.runner < 0.99 && r.tank > 1.18 && r.tank < 1.5,
        `${h.normal} px: runner ×${r.runner.toFixed(2)}, tank ×${r.tank.toFixed(2)}`);
    }
    // Each type's jacket colour is its own: the others' colour hardly appears on it.
    const cross = KINDS.map((k) => row.kinds[k].dist.near.jacket);
    check(`${q}: the three are told apart by their clothes (each type's own colour dominates its jacket)`, cross.every((v) => v > 0.05));

    if (q === qualities[0]) {
      // The gait: each type walked across the view at its own speed for 3 s; steps per second (two per stride).
      const cadence = {};
      for (const kind of KINDS) {
        await page.evaluate(() => window.koreez.botsClear());
        const v = Z[kind].speed;
        const start = await page.evaluate(([n, id, kind]) => {
          const k = window.koreez, cam = k.camera.camera, C = cam.position;
          const dir = new C.constructor();
          cam.getWorldDirection(dir);
          const fl = Math.hypot(dir.x, dir.z) || 1;
          const fx = dir.x / fl, fz = dir.z / fl;
          const x = C.x + fx * 12, z = C.z + fz * 12;
          k.botsApply({ n, full: 1, bots: [[id, x, z, Math.atan2(fx, fz), 0, 2, 0, kind]] });
          return { x, z, fx, fz };
        }, [n++, BOT, KINDS.indexOf(kind)]);
        await sleep(400);
        const s0 = (await describe())?.steps ?? 0;
        const t0 = Date.now();
        for (let i = 0; i < 30; i++) {
          const t = (Date.now() - t0) / 1000;
          await page.evaluate(([n, id, kind, x, z, yaw, v]) => window.koreez.botsApply({ n, bots: [[id, x, z, yaw, v, 2, 0, kind]] }), [n++, BOT, KINDS.indexOf(kind), start.x + start.fx * v * t, start.z + start.fz * v * t, Math.atan2(start.fx, start.fz), v]);
          await sleep(100);
        }
        const dt = (Date.now() - t0) / 1000;
        const b = await describe();
        cadence[kind] = +(((b?.steps ?? 0) - s0) / dt).toFixed(2);
        if (shots) await page.screenshot({ path: join(shots, `${q}-gait-${kind}.png`) });
      }
      console.log(`INFO  steps per second at each type's chase speed: ${JSON.stringify(cadence)}`);
      check('gaits: the Runner\'s quick steps, the Normal shuffle, the Tank\'s slow heavy strides (steps/s: Runner > Normal > Tank)', cadence.runner > cadence.normal * 1.15 && cadence.normal > cadence.tank * 1.4 && cadence.tank > 1.5, JSON.stringify(cadence));
      row.cadence = cadence;
      if (shots) {
        // A line-up for the report: the three side by side at 7 m.
        await page.evaluate(([n, id]) => {
          const k = window.koreez, cam = k.camera.camera, C = cam.position;
          const dir = new C.constructor();
          cam.getWorldDirection(dir);
          const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
          const at = (side, kind, i) => { const x = C.x + fx * 7 - fz * side, z = C.z + fz * 7 + fx * side; return [id + i, x, z, Math.atan2(C.x - x, C.z - z), 0, 0, 0, kind]; };
          k.botsApply({ n, full: 1, bots: [at(-1.9, 1, 0), at(0, 0, 1), at(2.1, 2, 2)] });
        }, [n++, BOT]);
        await sleep(1200);
        await page.screenshot({ path: join(shots, `${q}-lineup.png`) });
        await page.evaluate(([n, id]) => {
          const k = window.koreez, cam = k.camera.camera, C = cam.position;
          const dir = new C.constructor();
          cam.getWorldDirection(dir);
          const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
          const at = (d, side, kind, i) => { const x = C.x + fx * d - fz * side, z = C.z + fz * d + fx * side; return [id + i, x, z, Math.atan2(C.x - x, C.z - z), 0, 0, 0, kind]; };
          k.botsApply({ n, full: 1, bots: [at(10, -2, 1, 0), at(10, 0, 0, 1), at(10, 2.2, 2, 2), at(42, -3, 1, 3), at(42, 0, 0, 4), at(42, 3.2, 2, 5)] });
        }, [n++, BOT]);
        await sleep(1200);
        await page.screenshot({ path: join(shots, `${q}-near-and-far.png`) });
      }
    }
    check(`${q}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
    results.push(row);
    await page.close();
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
}
await browser.close();
if (shots) writeFileSync(join(shots, 'zombie-types.json'), JSON.stringify(results, null, 2));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll zombie type page checks passed');
process.exit(failed ? 1 : 0);
