// Graphics subsystem isolation. With a fixed camera in a Free-for-All room (8 players, N-1 rendered remotes),
// parts of the scene are hidden one at a time (benchmark-only, from the page; nothing in the game is changed)
// and the GPU time per frame (EXT_disjoint_timer_query), draw calls and triangles are compared with the
// untouched baseline. Also compares presets at equal resolution to separate resolution from features.
//
//   node tools/performance/isolate.mjs [--players 8] [--quality medium] [--seconds 4] [--out isolate.json] [--port 3335]
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, save, opts, pct, r2 } from './lib.mjs';
import { INSTALL } from './client.mjs';

const o = opts({ players: 8, quality: 'medium', seconds: 4, out: 'isolate.json', port: 3335, viewport: '1280x720' });
const [VW, VH] = o.viewport.split('x').map(Number);
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();

async function session(quality, vw, vh, fn) {
  const bs = await makeRoom(server.url, 'free-for-all', o.players - 1, { seconds: 300 });
  const page = await openPage(browser, server.url, { quality, viewport: { width: vw, height: vh } });
  await joinRoomUi(page, bs[0].room.code); await pageReady(page);
  await until(() => bs.every((b) => b.room?.members.length === o.players), 5000);
  await bs[0].req('room:start', {});
  await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
  const stop = walk(bs, { center: [-30, -20] });
  await page.evaluate(INSTALL);
  await page.evaluate(() => { window.koreez.teleport(-22, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); });
  await sleep(4000);
  try { return await fn(page); } finally { stop(); for (const b of bs) b.close(); await page.context().close(); }
}

/** Median GPU ms, frame ms, draws and triangles over `ms` of rendering. */
const measure = (page, ms) => page.evaluate(async (ms) => {
  const p = window.__pf;
  p.dts = []; p.gpuMs = []; p.renderMs = []; p.samples = []; p.on = true;
  await new Promise((r) => setTimeout(r, ms));
  p.on = false;
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const i = window.koreez.renderer().info;
  return { gpuMs: med(p.gpuMs), frameMs: med(p.dts), renderCallMs: med(p.renderMs), draws: i.render.calls, tris: i.render.triangles };
}, ms);

const rows = { subsystems: [], presets: [] };
await session(o.quality, VW, VH, async (page) => {
  const base = await measure(page, o.seconds * 1000);
  rows.baseline = base;
  console.log('baseline', JSON.stringify(base));
  const kids = await page.evaluate(() => window.__pf.scene.children.map((c, i) => ({ i, type: c.type, name: c.name || c.constructor.name, kids: c.children.length, visible: c.visible })));
  for (const k of kids) {
    if (!k.visible) continue;
    await page.evaluate((i) => { window.__pf.scene.children[i].visible = false; }, k.i);
    await sleep(800);
    const m = await measure(page, o.seconds * 1000);
    await page.evaluate((i) => { window.__pf.scene.children[i].visible = true; }, k.i);
    const row = { index: k.i, type: k.type, name: k.name, children: k.kids, gpuMsSaved: r2((base.gpuMs ?? 0) - (m.gpuMs ?? 0)), drawsSaved: base.draws - m.draws, trisSaved: base.tris - m.tris, frameMsAfter: r2(m.frameMs), gpuMsAfter: r2(m.gpuMs) };
    rows.subsystems.push(row);
    console.log('hide', k.type, k.name, `(${k.kids})`, 'gpu saved', row.gpuMsSaved, 'draws', row.drawsSaved, 'tris', row.trisSaved);
  }
  // shadows
  const sh = await page.evaluate(() => window.koreez.renderer().shadowMap.enabled);
  if (sh) {
    await page.evaluate(() => { const r = window.koreez.renderer(); r.shadowMap.enabled = false; window.__pf.scene.traverse((o) => { if (o.material) { for (const m of [].concat(o.material)) m.needsUpdate = true; } }); });
    await sleep(2500);
    const m = await measure(page, o.seconds * 1000);
    rows.subsystems.push({ name: 'shadows off (shadow pass and shadow sampling)', gpuMsSaved: r2(base.gpuMs - m.gpuMs), drawsSaved: base.draws - m.draws, trisSaved: base.tris - m.tris, gpuMsAfter: r2(m.gpuMs) });
    console.log('shadows off: gpu saved', r2(base.gpuMs - m.gpuMs), 'draws', base.draws - m.draws);
    await page.evaluate(() => { window.koreez.renderer().shadowMap.enabled = true; window.__pf.scene.traverse((o) => { if (o.material) { for (const m of [].concat(o.material)) m.needsUpdate = true; } }); });
  }
  // hide remote characters only (via the game's own handle)
  const nChars = await page.evaluate(() => window.koreez.remotePlayers && true);
  void nChars;
});

// Presets at the SAME resolution: separates resolution from the preset's features.
for (const [quality, w, h] of [['low', 960, 540], ['medium', 960, 540], ['medium', 1280, 720], ['high', 1280, 720], ['low', 1280, 720]]) {
  await session(quality, w, h, async (page) => {
    const m = await measure(page, o.seconds * 1000);
    const c = await page.evaluate(() => { const c = document.querySelector('canvas'); return [c.width, c.height]; });
    rows.presets.push({ quality, viewport: `${w}x${h}`, canvas: c.join('x'), ...m });
    console.log('preset', quality, `${w}x${h}`, 'canvas', c.join('x'), 'gpu', r2(m.gpuMs), 'draws', m.draws, 'tris', m.tris);
  });
}
save(o.out, { options: o, rows });
for (const b of bots) b.close();
await browser.close(); server.stop(); process.exit(0);
