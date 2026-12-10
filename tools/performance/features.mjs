// Phase 3.18.2A: GPU cost of each rendering feature Auto can change, measured on THIS machine's GPU.
// One rendered page in a Free-for-All room (N-1 simulated remote players walking nearby, rendered as characters)
// with a fixed camera. Each feature is switched from the page for a few seconds (benchmark only; the game's own
// settings are restored after each), and the median GPU time per frame (EXT_disjoint_timer_query_webgl2) is compared
// with the untouched baseline measured right before it. Antialiasing is fixed when the WebGL context is created, so it
// is measured as a second session whose context is forced to antialias:false (an init script), same everything else.
//
//   node tools/performance/features.mjs [--quality medium] [--viewport 1920x1080] [--players 8] [--seconds 4]
//        [--out phase-3.18.2a/features.json] [--port 3337]
//
// The numbers are this GPU's costs. A weak GPU's costs differ in size and in proportion (see the audit's isolate.json
// for the AMD HD 5450); use them to rank features, not to predict another device's frame rate.
import { launchChrome, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, save, opts, r2 } from './lib.mjs';
import { INSTALL } from './client.mjs';

const o = opts({ quality: 'medium', viewport: '1920x1080', players: 8, seconds: 4, out: 'phase-3.18.2a/features.json', port: 3337 });
const [VW, VH] = o.viewport.split('x').map(Number);
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();

const NO_AA = () => {
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (type === 'webgl2' || type === 'webgl') attrs = { ...(attrs ?? {}), antialias: false };
    return orig.call(this, type, attrs);
  };
};

async function session(noAA, fn) {
  const bs = await makeRoom(server.url, 'free-for-all', o.players - 1, { seconds: 300 });
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
  if (noAA) await ctx.addInitScript(NO_AA);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(`${server.url}?quality=${o.quality}`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 240000 });
  await joinRoomUi(page, bs[0].room.code); await pageReady(page);
  await until(() => bs.every((b) => b.room?.members.length === o.players), 5000);
  await bs[0].req('room:start', {});
  await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
  const stop = walk(bs, { center: [-30, -20] });
  await page.evaluate(INSTALL);
  await page.evaluate(() => { window.koreez.teleport(-22, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); });
  await sleep(4000);
  try { return await fn(page); } finally { stop(); for (const b of bs) b.close(); await ctx.close(); }
}

const measure = (page, ms) => page.evaluate(async (ms) => {
  const p = window.__pf;
  p.dts = []; p.gpuMs = []; p.renderMs = []; p.samples = []; p.on = true;
  await new Promise((r) => setTimeout(r, ms));
  p.on = false;
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const r = window.koreez.renderer(), i = r.info, c = r.domElement;
  return { gpuMs: med(p.gpuMs), frameMs: med(p.dts), draws: i.render.calls, tris: i.render.triangles, canvas: `${c.width}x${c.height}`, aa: r.getContext().getContextAttributes().antialias };
}, ms);

// Page-side helpers: find scene parts and switch a feature on/off. Each toggle returns an "undo" via window.__undo.
const PAGE_HELPERS = () => {
  const s = window.__pf.scene, r = window.koreez.renderer(), cam = window.__pf.camera;
  const find = (pred) => { let f = null; s.traverse((o) => { if (!f && pred(o)) f = o; }); return f; };
  const recompile = () => s.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  const sun = find((o) => o.isDirectionalLight);
  const byName = (n) => s.children.find((c) => c.name === n);
  const setMap = (size) => { const sh = sun.shadow; const old = sh.mapSize.x; sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; r.shadowMap.needsUpdate = true; return () => { sh.mapSize.set(old, old); sh.map?.dispose(); sh.map = null; r.shadowMap.needsUpdate = true; }; };
  const setScale = (k) => { const old = r.getPixelRatio(); const w = r.domElement.clientWidth, h = r.domElement.clientHeight; r.setPixelRatio(k); r.setSize(w, h, false); return () => { r.setPixelRatio(old); r.setSize(w, h, false); }; };
  const hide = (o) => { if (!o) return null; const v = o.visible; o.visible = false; return () => { o.visible = v; }; };
  window.__toggles = {
    'shadows off (pass and sampling)': () => { if (!r.shadowMap.enabled) return null; r.shadowMap.enabled = false; recompile(); return () => { r.shadowMap.enabled = true; recompile(); r.shadowMap.needsUpdate = true; }; },
    'shadow map 512 (from 1024)': () => (sun && r.shadowMap.enabled ? setMap(512) : null),
    'shadow map 2048 (from 1024)': () => (sun && r.shadowMap.enabled ? setMap(2048) : null),
    'shadow map re-rendered every frame (dynamic)': () => { if (!r.shadowMap.enabled || r.shadowMap.autoUpdate) return null; r.shadowMap.autoUpdate = true; return () => { r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; }; },
    'render scale 0.85': () => setScale(0.85),
    'render scale 0.75': () => setScale(0.75),
    'render scale 0.5': () => setScale(0.5),
    'far plane 170 (Low) from 300': () => { const f = cam.far, fog = s.fog, fn = fog.near, ff = fog.far; cam.far = 170; cam.updateProjectionMatrix(); fog.far = 170 * 0.98; fog.near = Math.min(fn, 170 * 0.33); return () => { cam.far = f; cam.updateProjectionMatrix(); fog.near = fn; fog.far = ff; }; },
    'texture anisotropy 1': () => { const ms = []; s.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) for (const k of ['map', 'normalMap', 'emissiveMap']) { const t = m[k]; if (t && t.anisotropy > 1) { ms.push([t, t.anisotropy]); t.anisotropy = 1; t.needsUpdate = true; } } }); return ms.length ? () => { for (const [t, a] of ms) { t.anisotropy = a; t.needsUpdate = true; } } : null; },
    'Christmas decorations hidden (upper bound of decoration detail)': () => hide(byName('christmas-town')),
    'snowfall hidden': () => hide(byName('snowfall')),
    'sky dome hidden': () => hide(byName('sky')),
    'remote characters hidden (upper bound of characters incl. accessories)': () => { const list = []; window.koreez.remotePlayers.forEachCharacter?.((c) => { const o = c.character?.object ?? c.object; if (o) list.push(o); }); if (!list.length) return null; for (const x of list) x.visible = false; return () => { for (const x of list) x.visible = true; }; },
  };
};

async function runToggles(page, label) {
  await page.evaluate(PAGE_HELPERS);
  const names = await page.evaluate(() => Object.keys(window.__toggles));
  const rows = [];
  for (const name of names) {
    const base = await measure(page, o.seconds * 1000);
    const ok = await page.evaluate((n) => { const u = window.__toggles[n](); window.__undo = u; return !!u; }, name);
    if (!ok) { rows.push({ session: label, feature: name, skipped: 'not active in this preset' }); continue; }
    await sleep(1500); // recompiles and buffer reallocation settle
    const m = await measure(page, o.seconds * 1000);
    await page.evaluate(() => { window.__undo?.(); window.__undo = null; });
    await sleep(1200);
    const row = { session: label, feature: name, baselineGpuMs: r2(base.gpuMs), gpuMs: r2(m.gpuMs), gpuMsSaved: r2(base.gpuMs - m.gpuMs), savedPct: r2((100 * (base.gpuMs - m.gpuMs)) / base.gpuMs), baselineDraws: base.draws, draws: m.draws, baselineTris: base.tris, tris: m.tris, canvas: m.canvas };
    rows.push(row);
    console.log(`${label}: ${name}: ${row.baselineGpuMs} -> ${row.gpuMs} ms (${row.savedPct}% saved), draws ${base.draws} -> ${m.draws}`);
  }
  return rows;
}

const out = { options: o, sessions: [], toggles: [], evening: [] };
for (const noAA of [false, true]) {
  const label = noAA ? `${o.quality} antialias off` : `${o.quality} antialias as preset`;
  await session(noAA, async (page) => {
    const base = await measure(page, o.seconds * 1000 * 2);
    out.sessions.push({ session: label, ...base, gpuMs: r2(base.gpuMs), frameMs: r2(base.frameMs) });
    console.log(label, 'baseline', JSON.stringify(base));
    if (!noAA) {
      out.toggles.push(...await runToggles(page, label));
      // Evening lighting is a player preference (never changed by Auto); its cost is measured for the record.
      const day = await measure(page, o.seconds * 1000);
      await page.evaluate(() => window.koreez.setEvening(true));
      await sleep(2500);
      const eve = await measure(page, o.seconds * 1000);
      await page.evaluate(() => window.koreez.setEvening(false));
      out.evening.push({ session: label, dayGpuMs: r2(day.gpuMs), eveningGpuMs: r2(eve.gpuMs), addedPct: r2((100 * (eve.gpuMs - day.gpuMs)) / day.gpuMs), drawsDay: day.draws, drawsEvening: eve.draws });
      console.log('evening', JSON.stringify(out.evening.at(-1)));
    }
  });
}
const [withAA, noAA] = out.sessions;
out.antialias = { gpuMsWith: withAA.gpuMs, gpuMsWithout: noAA.gpuMs, savedPct: r2((100 * (withAA.gpuMs - noAA.gpuMs)) / withAA.gpuMs), note: 'separate sessions (context attributes are fixed at creation); same room setup and camera' };
console.log('antialias', JSON.stringify(out.antialias));
save(o.out, out);
for (const b of bots) b.close();
await browser.close(); server.stop(); process.exit(0);
