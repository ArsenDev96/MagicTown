// End-to-end test for Phase 3.9.5 (interactive snowmen, improved decorations).
// node tools/tests/snowmen.mjs <baseUrl> <socketUrl> [quality]
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');

const [base, socketUrl, quality = 'medium'] = process.argv.slice(2);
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

async function open(label, query) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(`${label}: ${m.text()}`); console.error('[console]', label, m.text()); } });
  page.sent = [];
  page.on('websocket', (ws) => ws.on('framesent', (f) => {
    const m = typeof f.payload === 'string' ? /^\d+(?:\/[^,]*,)?\d*\["([^"]+)"/.exec(f.payload) : null;
    if (m) page.sent.push({ t: Date.now(), ev: m[1] });
  }));
  await page.goto(base + query + '&quickplay'); // straight into the shared test game (Phase 3.14)
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  return page;
}
async function enter(page, name) {
  await page.fill('#nickname', name);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you && window.koreez.welcome().playing, null, { timeout: 30000 });
  await sleep(400);
}
/** Stands the player next to snowman `id` (2.6 m in front of it) and looks at it. */
async function faceSnowman(page, id, back = 2.6, from = page) {
  const pose = await from.evaluate((id) => { const s = window.koreez.scene.getObjectByName(`snowman-${id}`); return { x: s.position.x, z: s.position.z, yaw: s.rotation.y }; }, id);
  await page.evaluate(([s, back]) => {
    const k = window.koreez;
    const yaw = s.yaw;
    const x = s.x + Math.sin(yaw) * back, z = s.z + Math.cos(yaw) * back;
    k.teleport(x, z, yaw + Math.PI);
    const c = k.camera;
    c.yaw = c.targetYaw = yaw; c.pitch = c.targetPitch = 0.12; c.distance = c.targetDistance = 3.4; c.snap();
    document.exitPointerLock?.();
  }, [pose, back]);
  await sleep(700);
}
/**
 * Clicks the way a player does: while the cursor is free the pause menu covers the middle of the
 * screen, so capture it first ("Back to the game"), wait out the lock grace, then click; a captured
 * press aims at the screen centre. Returns false if the browser refused the pointer lock.
 */
async function capturedClick(page, n = 1) {
  if (!(await page.evaluate(() => !!document.pointerLockElement))) {
    await page.click('#esc-resume');
    const ok = await page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 3000 }).then(() => true, () => false);
    if (!ok) return false;
    await sleep(300);
  }
  for (let i = 0; i < n; i++) { await page.mouse.click(640, 360); await sleep(120); }
  return true;
}
const release = (p) => p.evaluate(() => document.exitPointerLock?.());
const snow = (p) => p.evaluate(() => window.koreez.snowmen());
const activeOf = (s, id) => s.active.find(([i]) => i === id)?.[1] ?? null;
const score = (p) => p.evaluate(() => { const k = window.koreez; const r = k.game().roster.find((x) => x.id === k.net().you.id); return JSON.stringify(r ? { score: r.score, ko: r.ko, out: r.out } : null); });
const resources = (p) => p.evaluate(async () => {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  window.gc?.();
  const r = window.koreez.renderer(), s = window.koreez.scene;
  let objects = 0; s.traverse(() => objects++);
  return { geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs.length, objects, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) };
});
const visible = (p, name) => p.evaluate((n) => { let o = window.koreez.scene.getObjectByName(n); if (!o) return null; for (; o; o = o.parent) if (!o.visible) return false; return true; }, name);
const worldHash = () => {
  const { collision, ground, ceiling } = window.koreez.world();
  const h = (a) => { let x = 2166136261; for (let i = 0; i < a.length; i++) { x ^= Math.round((Number.isFinite(a[i]) ? a[i] : -1) * 1000) | 0; x = Math.imul(x, 16777619); } return x >>> 0; };
  return JSON.stringify([collision.colliders.length, h(ground.data), h(Array.from(ceiling.data)), h(collision.colliders.flatMap((c) => (c.kind === 'circle' ? [c.x, c.z, c.r, c.maxY] : [c.cx, c.cz, c.hx, c.hz, c.maxY])))]);
};

// --- 0. Players: A, B in Winter Mode, C classic ------------------------------------------------
const A = await open('A', `?quality=${quality}&env=christmas&evening=0`);
const B = await open('B', `?quality=${quality}&env=christmas&evening=0`);
const C = await open('C', `?quality=${quality}&env=classic&evening=0`);
await enter(A, 'Frosty'); await enter(B, 'Holly'); await enter(C, 'Plain');
await C.evaluate(() => window.koreez.setEnvironment('classic'));
const s0 = await snow(A);
check('seven snowmen built, all standing', s0.built && s0.snowmen === 7 && s0.active.length === 0, JSON.stringify(s0.trianglesEach));
check('snowmen are not colliders (world identical in both environments)', await A.evaluate(worldHash) === await C.evaluate(worldHash));
const scoreA0 = await score(A);

// --- 1. Click through the real mouse ----------------------------------------------------------
await faceSnowman(A, 0);
const scr = await A.evaluate(() => window.koreez.snowmanOnScreen(0));
check('snowman 0 on screen in front of the player', scr.onScreen, JSON.stringify(scr));
check('pause menu covers the free cursor (click goes through capture)', await A.evaluate(() => window.koreez.escMenu()));
const hitsBefore = A.sent.filter((s) => s.ev === 'snowman:hit').length;
check('cursor captured through the pause menu', await capturedClick(A));
await A.waitForFunction(() => window.koreez.snowmen().active.some(([i]) => i === 0), null, { timeout: 3000 }).catch(() => {});
const tClick = Date.now();
const [sa, sb, sc] = [await snow(A), await snow(B), await snow(C)];
check('mouse click knocks snowman 0 over (one snowman:hit sent)', activeOf(sa, 0) !== null && A.sent.filter((s) => s.ev === 'snowman:hit').length === hitsBefore + 1, JSON.stringify(sa.active));
check('other Winter player sees the same collapse (same clock)', activeOf(sb, 0) !== null && Math.abs(activeOf(sb, 0) - activeOf(sa, 0)) < 250, `A ${activeOf(sa, 0)} B ${activeOf(sb, 0)}`);
check('classic player keeps the state too (hidden)', activeOf(sc, 0) !== null && (await visible(C, 'christmas-snowmen')) !== true);
// Puffs fly from 470 ms (neck breaks) to ≈2.5 s; look 1 s into the fall.
await A.waitForFunction(() => window.koreez.snowmen().active.some(([i, t]) => i === 0 && t >= 1000), null, { timeout: 5000 }).catch(() => {});
check('snow burst puffs alive on the clicker', (await snow(A)).bursts > 0, String((await snow(A)).bursts));

// --- 2. Repeated clicks do not restart --------------------------------------------------------
await sleep(600);
const e1 = activeOf(await snow(A), 0);
const hits1 = A.sent.filter((s) => s.ev === 'snowman:hit').length;
await capturedClick(A, 4); // still captured: four more presses at the falling snowman
await release(A);
await B.evaluate(() => window.koreez.clickSnowman(640, 360));
const e2 = activeOf(await snow(A), 0);
check('repeated clicks: collapse keeps running (not restarted), nothing sent', e2 > e1 && A.sent.filter((s) => s.ev === 'snowman:hit').length === hits1, `${e1} → ${e2} ms`);

// Server-side guard: a raw client spamming hits (not joined, bad ids) changes nothing.
const connectRaw = (auth) => new Promise((resolve) => {
  const s = io(socketUrl, { transports: ['websocket'], reconnection: false, auth });
  const done = (v) => { clearTimeout(t); resolve(v); };
  const t = setTimeout(() => done({ s, err: 'timeout' }), 5000);
  s.on('connect', () => done({ s, err: null }));
  s.on('connect_error', (e) => done({ s, err: e.message }));
});
const anon = await connectRaw(undefined);
anon.s.close();
check('server refuses an unnamed raw client', anon.err === 'bad-name', String(anon.err));
const named = await connectRaw({ name: 'Spammer' });
check('named raw client connects', named.err === null, String(named.err));
for (const bad of [0, 99, -1, 'x', 2.5, null, { id: 1 }]) named.s.emit('snowman:hit', bad);
await sleep(400);
named.s.close();
const sr = await snow(B);
check('server ignores hits from non-players and invalid ids', sr.active.length === 1 && activeOf(sr, 0) !== null, JSON.stringify(sr.active));

// --- 3. Late joiner ---------------------------------------------------------------------------
const D = await open('D', `?quality=${quality}&env=christmas&evening=0`);
await enter(D, 'Latecomer');
const [sd, sa3] = [await snow(D), await snow(A)];
check('late joiner receives the current state (world:init)', activeOf(sd, 0) !== null && Math.abs(activeOf(sd, 0) - activeOf(sa3, 0)) < 400, `A ${activeOf(sa3, 0)} D ${activeOf(sd, 0)}`);

// --- 4. Winter OFF during the animation, then ON ----------------------------------------------
await B.evaluate(() => window.koreez.setEnvironment('classic'));
await sleep(200);
const hidden = await snow(B);
check('Winter OFF: snowmen hidden, puffs dropped, state kept', (await visible(B, 'christmas-snowmen')) === false && hidden.bursts === 0 && activeOf(hidden, 0) !== null);
const pu0 = hidden.poseUpdates;
await sleep(1500);
check('no snowman work while hidden', (await snow(B)).poseUpdates === pu0);
await B.evaluate(() => window.koreez.setEnvironment('christmas'));
await sleep(400);
const [sb4, sa4] = [await snow(B), await snow(A)];
check('Winter ON again: shown at the shared current time', (await visible(B, 'christmas-snowmen')) === true && Math.abs(activeOf(sb4, 0) - activeOf(sa4, 0)) < 300, `A ${activeOf(sa4, 0)} B ${activeOf(sb4, 0)}`);

// Classic player can't click a hidden snowman.
// C never built Christmas Town (classic from the start): stand where A sees snowman 2.
check('classic player never builds the snowmen', await C.evaluate(() => !window.koreez.scene.getObjectByName('snowman-2')));
await faceSnowman(C, 2, 2.6, A);
const cHits = C.sent.filter((s) => s.ev === 'snowman:hit').length;
await capturedClick(C);
await release(C);
await sleep(400);
check('classic player cannot knock snowmen over', C.sent.filter((s) => s.ev === 'snowman:hit').length === cHits && activeOf(await snow(A), 2) === null);

// Out of reach: from 15 m away nothing happens.
await faceSnowman(B, 3, 15);
const farHit = await B.evaluate(() => { const s = window.koreez.snowmanOnScreen(3); return window.koreez.clickSnowman(s.x, s.y); });
await sleep(300);
check('out of reach (15 m): no knock', activeOf(await snow(A), 3) === null, String(farHit));

// --- 5. Full cycle: rebuilt after 10 s, standing at ≈11.8 s ------------------------------------
await sleep(Math.max(0, 9700 - (Date.now() - tClick)));
check('still down before 10 s', activeOf(await snow(A), 0) !== null);
await sleep(Math.max(0, 12300 - (Date.now() - tClick)));
const [sa5, sb5, sd5] = [await snow(A), await snow(B), await snow(D)];
check('rebuilt and standing again after the cycle (all clients)', [sa5, sb5, sd5].every((s) => s.active.length === 0), JSON.stringify([sa5.active, sb5.active, sd5.active]));
const pu1 = sa5.poseUpdates;
await sleep(1200);
check('standing snowmen cost nothing (no pose updates while idle)', (await snow(A)).poseUpdates === pu1);
check('no gameplay points from snowmen', (await score(A)) === scoreA0, `${scoreA0} → ${await score(A)}`);

// --- 6. Quality presets -----------------------------------------------------------------------
const q = {};
for (const level of ['low', 'medium', 'high']) {
  q[level] = await A.evaluate(async (level) => {
    const k = window.koreez; k.setQuality(level);
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    const m = k.scene.getObjectByName('snowman-0');
    const b = k.scene.getObjectByName('snowman-bursts');
    return { tris: m.geometry.attributes.position.count / 3, pool: b.geometry.drawRange.count, castShadow: m.castShadow };
  }, level);
}
const te = sa5.trianglesEach;
check('quality presets: low model on Low, full on Medium/High; burst pool 64/160/240', q.low.tris === te.low[0] && q.medium.tris === te.full[0] && q.high.tris === te.full[0] && q.low.pool === 64 && q.medium.pool === 160 && q.high.pool === 240, JSON.stringify(q));
await A.evaluate((l) => window.koreez.setQuality(l), quality);

// --- 7. Resource stability: knock every snowman, switch Winter while they fall -----------------
await faceSnowman(A, 1);
await A.evaluate(() => { const s = window.koreez.snowmanOnScreen(1); window.koreez.clickSnowman(s.x, s.y); });
await sleep(12500); // one full cycle: every program/geometry used at least once
// Same quality round trip as below first, so both snapshots count the same uploads.
for (const lvl of ['low', 'high', quality]) { await A.evaluate((l) => window.koreez.setQuality(l), lvl); await sleep(300); }
await faceSnowman(A, 6);
const r0 = await resources(A);
for (let id = 0; id < 7; id++) {
  await faceSnowman(A, id);
  await A.evaluate((id) => { const s = window.koreez.snowmanOnScreen(id); window.koreez.clickSnowman(s.x, s.y); }, id);
  await sleep(150);
}
const all = await snow(A);
check('every snowman can be knocked over', all.active.length === 7, JSON.stringify(all.active.map(([i]) => i)));
for (let i = 0; i < 30; i++) {
  await A.evaluate((on) => window.koreez.setEnvironment(on ? 'christmas' : 'classic'), i % 2 === 1);
  await sleep(90);
}
await A.evaluate(() => window.koreez.setEnvironment('christmas'));
for (const lvl of ['low', 'high', quality]) { await A.evaluate((l) => window.koreez.setQuality(l), lvl); await sleep(300); }
await sleep(13000);
await faceSnowman(A, 6);
const r1 = await resources(A);
const end = await snow(A);
check('all rebuilt after switching during the animation', end.active.length === 0 && end.bursts === 0, JSON.stringify(end.active));
check('no geometry/texture/program/object growth', r1.geometries <= r0.geometries && r1.textures <= r0.textures && r1.programs <= r0.programs && r1.objects === r0.objects, `${JSON.stringify(r0)} → ${JSON.stringify(r1)}`);
check('heap stable (< 8 MB growth)', r1.heapMB - r0.heapMB < 8, `${r0.heapMB} → ${r1.heapMB} MB`);

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
