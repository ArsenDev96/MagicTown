// End-to-end test for Phases 3.9.3–3.9.4 (animated environment, Evening Mode) + review screenshots.
// node tools/tests/atmosphere.mjs <baseUrl> <shotDir>
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { mkdirSync } from 'node:fs';

const [base, shotDir] = process.argv.slice(2);
mkdirSync(shotDir, { recursive: true });
// One Chrome per browser context (Phase 3.14): several WebGL pages in one Chrome stall on weak GPUs.
const launchOptions = {
  ...chromeOptions(),
  headless: true,
  args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--js-flags=--expose-gc'],
};
const browsers = [];
const browser = {
  newContext: async (options) => {
    const b = await chromium.launch(launchOptions);
    browsers.push(b);
    return b.newContext(options);
  },
  close: async () => { for (const b of browsers) await b.close(); },
};
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

async function open(ctx, query = '', label = 'A') {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  page.sent = [];
  page.on('websocket', (ws) => ws.on('framesent', (f) => {
    const m = typeof f.payload === 'string' ? /^\d+(?:\/[^,]*,)?\d*\["([^"]+)"/.exec(f.payload) : null;
    page.sent.push({ t: Date.now(), ev: m ? m[1] : typeof f.payload === 'string' ? `raw:${f.payload.slice(0, 2)}` : 'binary' });
  }));
  await page.goto(base + query + (query ? '&' : '?') + 'quickplay'); // straight into the shared test game (Phase 3.14)
  await page.waitForFunction(() => window.koreez?.world && !document.getElementById('welcome').hidden && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await sleep(600);
  return page;
}
const atm = (p) => p.evaluate(() => window.koreez.atmosphere());
const btn = (p, id) => p.evaluate((id) => { const b = document.getElementById(id); return { pressed: b.getAttribute('aria-pressed'), text: b.textContent.replace(/\s+/g, ' ').trim(), visible: !!b.offsetParent }; }, id);
const saved = (p) => p.evaluate(() => ({ env: localStorage.getItem('koreez-town.environment.v1'), evening: localStorage.getItem('koreez-town.evening.v1') }));
const objVis = (p) => p.evaluate(() => {
  const s = window.koreez.scene, v = (n) => { let o = s.getObjectByName(n); if (!o) return null; for (; o; o = o.parent) if (!o.visible) return false; return true; }; // effectively visible (whole parent chain)
  return { snow: v('snowfall'), xmas: v('christmas-town'), eve: v('evening-town'), bulbHalos: v('christmas-halos'), glints: v('christmas-glints'), pools: v('evening-lamp-pools') };
});
const settle = (p) => p.waitForFunction(() => !window.koreez.atmosphere().look.fading, null, { timeout: 5000 }).then(() => sleep(150));

async function enter(page, name, preset) {
  if (preset) {
    await page.evaluate(async (preset) => {
      const c = await import('/shared/cosmetics.ts');
      window.koreez.selectLook(c.applyPreset(window.koreez.look().selected, c.PRESETS.find((p) => p.id === preset)));
    }, preset);
  }
  await page.fill('#nickname', name);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you, null, { timeout: 30000 });
}
async function pose(page, x, z, yaw, camYaw, pitch, dist, y) {
  await page.evaluate(([x, z, yaw, camYaw, pitch, dist, y]) => {
    const k = window.koreez;
    k.teleport(x, z, yaw, y ?? undefined);
    const c = k.camera;
    c.limits.maxDistance = Math.max(16, dist);
    c.limits.maxPitch = Math.max(1.25, pitch);
    c.yaw = c.targetYaw = camYaw; c.pitch = c.targetPitch = pitch; c.distance = c.targetDistance = dist;
    c.snap();
  }, [x, z, yaw, camYaw, pitch, dist, y ?? null]);
  await sleep(900);
}
async function shot(page, file, { help = false, menu = false } = {}) {
  await page.evaluate(([help, menu]) => {
    document.getElementById('esc-menu').hidden = !menu;
    document.getElementById('lock-hint').hidden = true;
    document.getElementById('help').style.visibility = help ? '' : 'hidden';
  }, [help, menu]);
  await page.screenshot({ path: `${shotDir}/${file}` });
  await page.evaluate(() => { document.getElementById('help').style.visibility = ''; });
}
/** Everything a look switch may touch: town meshes' materials (+ their versions), lights, fog, sky, tone mapping. */
const snapshot = (p) => p.evaluate(() => {
  const k = window.koreez, s = k.scene;
  let root = null;
  s.traverse((o) => { if (!root && (o.userData.name ?? o.name) === 'SmallTown') root = o; });
  const out = [];
  const matSig = (m) => `${m.uuid}/${m.version}/${m.emissiveIntensity ?? ''}/${m.emissive?.getHexString() ?? ''}/${m.color?.getHexString() ?? ''}`;
  root.traverse((o) => { if (o.isMesh) out.push(`${o.uuid}:${o.visible}:${Array.isArray(o.material) ? o.material.map(matSig).join(',') : matSig(o.material)}`); });
  const lights = [];
  s.traverse((o) => { if (o.isLight) lights.push(`${o.type}:${o.color.getHexString()}:${o.intensity.toFixed(5)}:${o.groundColor?.getHexString() ?? ''}:${o.castShadow}`); });
  const sky = s.getObjectByName('sky');
  const f = s.fog;
  return {
    meshes: out.length, mats: out.join('|'), lights: lights.join('|'),
    fog: f ? [f.color.getHexString(), +f.near.toFixed(3), +f.far.toFixed(3)].join(',') : 'none',
    sky: sky ? JSON.stringify(sky.material.uniforms.uSky.value.map((c) => c.getHexString?.() ?? c)) + JSON.stringify(sky.material.uniforms.uSkyAt.value) : 'none',
    exposure: k.renderer().toneMappingExposure, bg: String(s.background),
  };
});
const diff = (a, b) => Object.keys(a).filter((key) => a[key] !== b[key]);
const resources = (p) => p.evaluate(async () => {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  window.gc?.();
  const r = window.koreez.renderer(), s = window.koreez.scene;
  let objects = 0; s.traverse(() => objects++);
  return { geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs.length, objects, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) };
});

// --- 1. Welcome screen: defaults, independence, persistence ------------------------------------
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
let A = await open(ctxA, '?quality=high');
let a = await atm(A);
check('defaults: Winter ON, Evening OFF', a.winter && !a.evening && a.look.season === 'christmas' && !a.look.evening, JSON.stringify(a.look));
let bw = await btn(A, 'cz-winter'), be = await btn(A, 'cz-evening');
check('welcome screen shows both toggles (Winter On, Evening Off)', bw.visible && be.visible && bw.pressed === 'true' && be.pressed === 'false' && /Off$/.test(be.text), `${bw.text} | ${be.text}`);
check('evening layer pre-built at load (shader warm-up) but inactive', !a.eveningLayer.active && a.eveningLayer.amount === 0);
await A.click('#cz-evening');
a = await atm(A);
check('welcome Evening toggle → Christmas Evening; Winter unchanged', a.evening && a.winter && a.look.evening && (await btn(A, 'cz-evening')).pressed === 'true');
check('Evening saved in localStorage', (await saved(A)).evening === 'on');
await settle(A);
await A.evaluate(() => { document.getElementById('nickname').value = 'Santa Anna'; });
await A.screenshot({ path: `${shotDir}/12-environment-settings-welcome.png` });
await A.click('#cz-winter');
a = await atm(A);
check('Winter OFF keeps Evening ON (Classic Evening)', !a.winter && a.evening && a.look.season === 'classic' && a.look.evening);
await A.reload();
await A.waitForFunction(() => window.koreez?.world && !document.getElementById('welcome').hidden, null, { timeout: 180000 });
a = await atm(A);
check('both choices restored after reload (Classic Evening)', !a.winter && a.evening && a.look.amount === 1 && !a.look.fading, JSON.stringify(a.look));
check('welcome toggles reflect restored state', (await btn(A, 'cz-winter')).pressed === 'false' && (await btn(A, 'cz-evening')).pressed === 'true');
await A.goto(base + '?quality=high&evening=0&quickplay');
await A.waitForFunction(() => window.koreez?.world && !document.getElementById('welcome').hidden, null, { timeout: 180000 });
a = await atm(A);
check('?evening=0 overrides for this visit without saving', !a.evening && (await saved(A)).evening === 'on');
await A.goto(base + '?quality=high&quickplay');
await A.waitForFunction(() => window.koreez?.world && !document.getElementById('welcome').hidden, null, { timeout: 180000 });
await A.click('#cz-winter');
await A.click('#cz-evening');
a = await atm(A);
check('back to Christmas Day from the welcome screen', a.winter && !a.evening);
check('saved: christmas + evening off', JSON.stringify(await saved(A)) === JSON.stringify({ env: 'christmas', evening: 'off' }), JSON.stringify(await saved(A)));

// --- 2. In game: switching, transition, independence, layers, exact restoration ----------------
await enter(A, 'Santa Anna', 'santa');
await pose(A, 1.5, 16, Math.PI, 0.05, 0.12, 6.5);
await settle(A);
const before = await A.evaluate(() => { const k = window.koreez; return { id: k.net().you.id, connects: k.net().stats.connects, look: JSON.stringify(k.look().applied), score: JSON.stringify(k.game().roster.find((r) => r.id === k.net().you.id) ?? null), pos: k.player().position }; });
const sXmasDay = await snapshot(A);
await A.evaluate(() => window.koreez.setEnvironment('classic'));
await settle(A);
const sClassicDay = await snapshot(A);
check('Christmas Day and Classic Day differ (sanity)', diff(sXmasDay, sClassicDay).length > 0, diff(sXmasDay, sClassicDay).join(','));

// Transition timing via the top-bar checkbox.
const t0 = Date.now();
await A.evaluate(() => document.exitPointerLock?.());
await A.waitForFunction(() => !document.pointerLockElement, null, { timeout: 5000 });
await A.evaluate(() => { document.getElementById('esc-menu').hidden = true; });
await A.click('#evening-toggle');
const samples = await A.evaluate(async () => {
  const out = [], start = performance.now();
  while (performance.now() - start < 1300) { const l = window.koreez.atmosphere().look; out.push([+(performance.now() - start).toFixed(0), l.amount, l.fading]); await new Promise(requestAnimationFrame); }
  return out;
});
const done = samples.find((s) => !s[2]);
const mid = samples.filter((s) => s[1] > 0.05 && s[1] < 0.95).length;
check('Evening switch is a smooth fade of ~0.8 s', done && done[0] > 600 && done[0] < 1100 && mid > 20, `fade ended at ${done?.[0]} ms, ${mid} intermediate frames`);
void t0;
check('top bar checkbox reflects Evening ON', await A.isChecked('#evening-toggle') && (await btn(A, 'cz-evening')).pressed === 'true' && (await btn(A, 'esc-evening')).pressed === 'true');

// All four combinations.
const combos = [[false, false], [false, true], [true, false], [true, true]];
for (const [w, e] of combos) {
  await A.evaluate(([w, e]) => { window.koreez.setEnvironment(w ? 'christmas' : 'classic'); window.koreez.setEvening(e); }, [w, e]);
  await settle(A);
  const s = await atm(A), v = await objVis(A);
  const name = `${w ? 'Christmas' : 'Classic'} ${e ? 'Evening' : 'Day'}`;
  const ok = s.winter === w && s.evening === e && s.look.season === (w ? 'christmas' : 'classic') && s.look.evening === e && s.look.amount === (e ? 1 : 0)
    && v.snow === w && v.xmas === w && (v.eve ?? false) === e && (v.bulbHalos ?? false) === (w && e) && (v.pools ?? false) === e && (v.glints ?? false) === w && s.eveningLayer.active === e && s.fx.evening === (e ? 1 : 0)
    && s.snow.enabled === w;
  check(`combination ${name}: look, snow, decorations, evening layer`, ok, JSON.stringify({ look: s.look, v, eveAct: s.eveningLayer.active, fx: s.fx.evening }));
}
// Pause menu toggle.
await A.evaluate(() => { document.getElementById('esc-menu').hidden = false; });
let esc = await btn(A, 'esc-evening');
check('pause menu shows Evening toggle (On)', esc.visible && esc.pressed === 'true', esc.text);
await A.click('#esc-evening');
a = await atm(A);
check('pause menu Evening toggle → Off; Winter unchanged; synced UI', !a.evening && a.winter && !(await A.isChecked('#evening-toggle')) && (await btn(A, 'esc-evening')).pressed === 'false' && (await saved(A)).evening === 'off');
await A.click('#esc-evening');
check('pause menu Evening toggle → On', (await atm(A)).evening);
await A.evaluate(() => { document.getElementById('esc-menu').hidden = true; });

// Exact restoration.
await A.evaluate(() => { window.koreez.setEnvironment('classic'); window.koreez.setEvening(false); });
await settle(A);
let back = await snapshot(A);
check('Classic Day restored exactly after evening/winter (materials, lights, fog, sky)', diff(back, sClassicDay).length === 0, diff(back, sClassicDay).join(',') || `${back.meshes} meshes`);
await A.evaluate(() => window.koreez.setEnvironment('christmas'));
await settle(A);
back = await snapshot(A);
check('Christmas Day restored exactly', diff(back, sXmasDay).length === 0, diff(back, sXmasDay).join(','));

// No per-frame work while hidden: the snow box doesn't follow the camera when Winter is off.
const origin = () => A.evaluate(() => window.koreez.scene.getObjectByName('snowfall').material.uniforms.uOrigin.value.toArray().map((v) => +v.toFixed(3)).join(','));
await A.evaluate(() => window.koreez.setEnvironment('classic'));
const o1 = await origin();
await pose(A, 10, -20, 0, 0, 0.2, 6);
const o2 = await origin();
check('Winter OFF: snowfall not updated (no per-frame work)', o1 === o2);
const lampBefore = await A.evaluate(() => { let v = null; window.koreez.scene.traverse((o) => { if (o.material?.name === 'lamp_light_evening') v = o.material.emissiveIntensity; }); return v; });
const fx0 = await A.evaluate(() => window.koreez.atmosphere().fx.evening);
check('Evening OFF: evening uniforms idle at 0, evening layer hidden', fx0 === 0 && !(await objVis(A)).eve && lampBefore === null, `fx=${fx0}`);
await A.evaluate(() => window.koreez.setEnvironment('christmas'));
await pose(A, 1.5, 16, Math.PI, 0.05, 0.12, 6.5);

// --- 3. Snow while moving and jumping ----------------------------------------------------------
const jumpTrace = await A.evaluate(async () => {
  const k = window.koreez, u = k.scene.getObjectByName('snowfall').material.uniforms;
  const out = [];
  k.jump();
  const start = performance.now();
  while (performance.now() - start < 1100) {
    await new Promise(requestAnimationFrame);
    out.push([k.player().position.y, u.uOrigin.value.y]);
  }
  return out;
});
const ys = jumpTrace.map((t) => t[0]), oys = jumpTrace.map((t) => t[1]);
const rise = Math.max(...ys) - Math.min(...ys), orise = Math.max(...oys) - Math.min(...oys);
check('jumping: the snow box follows the camera up and down', rise > 0.5 && orise > 0.3, `player Δy ${rise.toFixed(2)} m, snow origin Δy ${orise.toFixed(2)} m`);
await A.bringToFront();
await A.focus('canvas').catch(() => {});
const p1 = await A.evaluate(() => window.koreez.player().position);
const oA = await origin();
await A.keyboard.down('KeyW');
await sleep(1500);
await A.keyboard.up('KeyW');
await sleep(300);
const p2 = await A.evaluate(() => window.koreez.player().position);
const oB = await origin();
const moved = Math.hypot(p2.x - p1.x, p2.z - p1.z);
check('walking: the snow box follows the player', moved > 2 && oA !== oB, `walked ${moved.toFixed(1)} m`);

// --- 4. 50 switches: no resource growth -------------------------------------------------------
await A.evaluate(async () => {
  // Warm every combination (all layers built, all programs compiled), then settle.
  for (const [w, e] of [[1, 1], [0, 1], [0, 0], [1, 0]]) { window.koreez.setEnvironment(w ? 'christmas' : 'classic'); window.koreez.setEvening(!!e); for (let i = 0; i < 70; i++) await new Promise(requestAnimationFrame); }
});
await settle(A);
const res0 = await resources(A);
await A.evaluate(async () => {
  const k = window.koreez;
  for (let i = 0; i < 50; i++) {
    k.setEvening(i % 2 === 0);
    if (i % 3 === 0) k.setEnvironment(k.atmosphere().winter ? 'classic' : 'christmas');
    // Mostly mid-fade switches, every 5th one fades out completely.
    const frames = i % 5 === 4 ? 60 : 3;
    for (let f = 0; f < frames; f++) await new Promise(requestAnimationFrame);
  }
  for (let i = 0; i < 50; i++) { k.setEnvironment(i % 2 ? 'christmas' : 'classic'); await new Promise(requestAnimationFrame); }
  k.setEnvironment('christmas'); k.setEvening(false);
});
await settle(A);
const res1 = await resources(A);
check('150 switches: no geometry/texture/program/object growth', res1.geometries === res0.geometries && res1.textures === res0.textures && res1.programs === res0.programs && res1.objects === res0.objects, `${JSON.stringify(res0)} → ${JSON.stringify(res1)}`);
check('150 switches: JS heap stable (< 2 MB growth)', res1.heapMB - res0.heapMB < 2, `${res0.heapMB} → ${res1.heapMB} MB`);
back = await snapshot(A);
check('Christmas Day still exact after 150 switches', diff(back, sXmasDay).length === 0, diff(back, sXmasDay).join(','));
const after = await A.evaluate(() => { const k = window.koreez; return { id: k.net().you.id, connects: k.net().stats.connects, status: k.net().status, look: JSON.stringify(k.look().applied), score: JSON.stringify(k.game().roster.find((r) => r.id === k.net().you.id) ?? null) }; });
check('no reconnect; appearance and score unchanged by switching', after.id === before.id && after.connects === before.connects && after.status === 'connected' && after.look === before.look && after.score === before.score, `connects ${before.connects}→${after.connects}`);

// --- 5. Quality levels ------------------------------------------------------------------------
const budgets = { low: 260, medium: 650, high: 1200 };
await A.evaluate(() => window.koreez.setEvening(true));
for (const q of ['low', 'medium', 'high']) {
  await A.evaluate((q) => window.koreez.setQuality(q), q);
  await sleep(400);
  const s = await atm(A), env = await A.evaluate(() => window.koreez.environment()), perf = await A.evaluate(() => window.koreez.perf());
  check(`${q}: snow ${budgets[q]} flakes, decoration detail ${q !== 'low'}`, s.snow.flakes === budgets[q] && s.snow.level === q && env.detail === (q !== 'low'), `calls ${perf.drawCalls}, tris ${perf.triangles}`);
}
await A.evaluate(() => window.koreez.setQuality('auto'));
await sleep(2500);
const qa = await A.evaluate(() => ({ q: window.koreez.quality(), snow: window.koreez.atmosphere().snow }));
check('Auto: snow follows the effective quality', qa.snow.level === qa.q.features, `features=${qa.q.features}, snow=${qa.snow.level}`);
await A.evaluate(() => window.koreez.setQuality('high'));

// --- 6. Multiplayer with different local environments -----------------------------------------
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const B = await open(ctxB, '?quality=high', 'B');
await B.click('#cz-winter'); // Classic
await B.click('#cz-evening'); // Evening
await enter(B, 'Bob', 'reindeer');
const ctxC = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const C = await open(ctxC, '?quality=medium', 'C');
await enter(C, 'Elfie', 'elf'); // Christmas Day (defaults)
const [aA, aB, aC] = [await atm(A), await atm(B), await atm(C)];
check('three players, three local environments', aA.winter && aA.evening && !aB.winter && aB.evening && aC.winter && !aC.evening);
const worldHash = () => {
  const { collision, ground, ceiling } = window.koreez.world();
  const h = (a) => { let x = 2166136261; for (let i = 0; i < a.length; i++) { x ^= Math.round((Number.isFinite(a[i]) ? a[i] : -1) * 1000) | 0; x = Math.imul(x, 16777619); } return x >>> 0; };
  return JSON.stringify([collision.colliders.length, h(ground.data), h(Array.from(ceiling.data)), h(collision.colliders.flatMap((c) => (c.kind === 'circle' ? [c.x, c.z, c.r, c.maxY] : [c.cx, c.cz, c.hx, c.hz, c.maxY])))]);
};
const hs = [await A.evaluate(worldHash), await B.evaluate(worldHash), await C.evaluate(worldHash)];
check('identical collision/ground data in every environment', hs[0] === hs[1] && hs[1] === hs[2], hs[0]);
await pose(A, -3, -50, 0, 0.35, 0.22, 7.5);
await pose(B, 1, -49.5, -0.5, 0.6, 0.35, 8);
await pose(C, -6.8, -51, 0.3, 0, 0.3, 7);
await sleep(1500);
const seenByB = await B.evaluate(() => window.koreez.net().remotes.find((r) => r.name.includes('Santa Anna')));
const seenByC = await C.evaluate(() => window.koreez.net().remotes.find((r) => r.name.includes('Bob')));
const aPos = await A.evaluate(() => window.koreez.player().position), bPos = await B.evaluate(() => window.koreez.player().position);
check('players see each other at the same positions', seenByB && seenByC && Math.hypot(seenByB.x - aPos.x, seenByB.z - aPos.z) < 0.2 && Math.hypot(seenByC.x - bPos.x, seenByC.z - bPos.z) < 0.2);
// Network: switching sends nothing new.
const idleFrom = Date.now();
await sleep(2500);
const idleEvents = new Set(A.sent.filter((f) => f.t >= idleFrom).map((f) => f.ev));
const switchFrom = Date.now();
await A.evaluate(async () => { for (let i = 0; i < 20; i++) { window.koreez.setEvening(i % 2 === 1); if (i % 4 === 0) window.koreez.setEnvironment(i % 8 ? 'classic' : 'christmas'); for (let f = 0; f < 8; f++) await new Promise(requestAnimationFrame); } window.koreez.setEnvironment('christmas'); window.koreez.setEvening(true); });
await sleep(600);
const switchSent = A.sent.filter((f) => f.t >= switchFrom);
// Engine.IO heartbeats (2 = ping, 3 = pong) are not game messages.
const newEvents = [...new Set(switchSent.filter((f) => f.ev !== 'raw:2' && f.ev !== 'raw:3').map((f) => f.ev))].filter((e) => !idleEvents.has(e));
check('environment switches send no new network messages', newEvents.length === 0, `idle: [${[...idleEvents].join(', ')}], while switching: ${switchSent.length} frames, new: [${newEvents.join(', ')}]`);
check('others unaffected by A switching', !(await atm(B)).winter && (await atm(B)).evening && (await atm(C)).winter && !(await atm(C)).evening);
await settle(A);

// --- 7. Screenshots ---------------------------------------------------------------------------
// 10. Players together in Christmas Evening (A's view), and the same moment from B (Classic Evening).
await pose(A, -3, -50, 0, 0.35, 0.1, 10.5);
await sleep(600);
await shot(A, '10-players-christmas-evening.png');
await shot(B, '10b-same-moment-classic-evening-player.png');
await pose(B, 30, -46, 0, 0, 0.3, 6);
await pose(C, 35, -46, 0, 0, 0.3, 6);
// 1–4: same street view in the four combinations.
await pose(A, 1.5, 16, Math.PI, 0.05, 0.12, 6.5);
for (const [file, w, e] of [['01-classic-day.png', false, false], ['02-classic-evening.png', false, true], ['03-christmas-day-snowfall.png', true, false], ['04-christmas-evening-snowfall.png', true, true]]) {
  await A.evaluate(([w, e]) => { window.koreez.setEnvironment(w ? 'christmas' : 'classic'); window.koreez.setEvening(e); }, [w, e]);
  await settle(A);
  await sleep(300);
  await shot(A, file);
}
await pose(A, -5, -40, Math.PI, 0.25, 0.06, 5.5);
await shot(A, '05-main-tree-evening.png');
await pose(A, 16.8, 6.4, 0.4, 2.59, 0.2, 7.5);
await shot(A, '06-houses-lit-windows.png');
await pose(A, 4.6, -25, 1.2, -0.8, 0.2, 6.5);
await shot(A, '07-christmas-lights-street-decorations.png');
await pose(A, 1.5, -14, Math.PI, 0.05, 0.05, 5);
await shot(A, '08-street-level-evening.png');
await pose(A, 29.8, 32.3, 0, 2.4, 0.45, 12, 6.04);
await shot(A, '09-rooftop-evening.png');
await A.evaluate(() => window.koreez.setQuality('low'));
await pose(A, 1.5, -36, Math.PI, 0.1, 0.2, 9);
await sleep(600);
await shot(A, '11-christmas-evening-low.png');
await A.evaluate(() => window.koreez.setQuality('high'));
await pose(A, 1.5, -14, Math.PI, 0.05, 0.05, 5);
await shot(A, '12b-environment-settings-pause-menu.png', { help: true, menu: true });

check('no page errors', errors.length === 0, errors.join(' | '));
console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).map((r) => r.name) }));
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
