// End-to-end test for Phase 3.10 (snow piles and snowball tag).
//   node tools/tests/snowballs.mjs <baseUrl> <socketUrl> [quality]
// Works against the production build (`npm run build`, then `npm start`) or the dev server. The
// server must be started with power-ups limited to shields and Flame Blasters, everywhere, so the
// shield and priority checks can pick one up straight away:
//   $env:PORT=3310; $env:POWERUP_KINDS='shield,flame'; $env:MAX_POWERUPS=46; npm start
//   node tools/tests/snowballs.mjs http://localhost:3310/ http://localhost:3310 medium
// Uses the page's debug hooks (window.koreez), raw Socket.IO clients and the shared snowball
// rules (shared/snowballs.ts, imported directly: Node strips its types).
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');
const { SNOWBALLS, snowballSweep } = await import('../../shared/snowballs.ts');

const [base, socketUrl, quality = 'medium'] = process.argv.slice(2);
if (!base || !socketUrl) {
  console.error('usage: node tools/tests/snowballs.mjs <baseUrl> <socketUrl> [quality]');
  process.exit(2);
}
// One browser per page: on some GPUs (seen on an old Radeon with ANGLE/D3D11) a second page in the
// same browser never finishes compiling its shaders while the first one is rendering.
const browsers = [];
const launch = async () => {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--js-flags=--expose-gc'] });
  browsers.push(b);
  return b;
};
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const sep = base.includes('?') ? '&' : '?';

async function open(label, query) {
  const ctx = await (await launch()).newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(`${label}: ${m.text()}`); console.error('[console]', label, m.text()); } });
  page.sent = [];
  page.on('websocket', (ws) => ws.on('framesent', (f) => {
    const m = typeof f.payload === 'string' ? /^\d+(?:\/[^,]*,)?\d*\["([^"]+)"/.exec(f.payload) : null;
    if (m) page.sent.push({ t: Date.now(), ev: m[1] });
  }));
  await page.goto(base + sep + query + '&quickplay'); // straight into the shared test game (Phase 3.14)
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  return page;
}
async function enter(page, name) {
  await page.fill('#nickname', name);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you && window.koreez.welcome().playing, null, { timeout: 30000 });
  await sleep(400);
}
const sent = (p, ev) => p.sent.filter((s) => s.ev === ev).length;
const sb = (p) => p.evaluate(() => window.koreez.snowballs());
const me = (p) => p.evaluate(() => { const k = window.koreez; const r = k.game().roster.find((x) => x.id === k.net().you.id); return { id: k.net().you.id, ko: r.ko, out: r.out, down: k.game().down }; });
const remote = (p, id) => p.evaluate((id) => window.koreez.net().remotes.find((r) => r.id === id) ?? null, id);
/** Stands at (x, z) facing `yaw` (the camera behind), and lets the position reach the server. */
const stand = (p, x, z, yaw, y) => p.evaluate(([x, z, yaw, y]) => {
  const k = window.koreez;
  k.teleport(x, z, yaw, y ?? undefined);
  const c = k.camera; c.yaw = c.targetYaw = yaw - Math.PI; c.pitch = c.targetPitch = 0.25; c.distance = c.targetDistance = 4; c.snap();
}, [x, z, yaw, y ?? null]).then(() => sleep(350));
async function capture(page) {
  if (!(await page.evaluate(() => !!document.pointerLockElement))) {
    await page.click('#esc-resume');
    const ok = await page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 3000 }).then(() => true, () => false);
    if (!ok) return false;
    await sleep(300);
  }
  return true;
}
const worldHash = () => {
  const { collision, ground, ceiling } = window.koreez.world();
  const h = (a) => { let x = 2166136261; for (let i = 0; i < a.length; i++) { x ^= Math.round((Number.isFinite(a[i]) ? a[i] : -1) * 1000) | 0; x = Math.imul(x, 16777619); } return x >>> 0; };
  return JSON.stringify([collision.colliders.length, h(ground.data), h(Array.from(ceiling.data)), h(collision.colliders.flatMap((c) => (c.kind === 'circle' ? [c.x, c.z, c.r, c.maxY] : [c.cx, c.cz, c.hx, c.hz, c.maxY])))]);
};

// Raw Socket.IO player (a modified client, or a test target that just stands somewhere).
function raw(name) {
  return new Promise((resolve) => {
    const s = io(socketUrl, { transports: ['websocket'], reconnection: false, auth: { name, session: 'raw' + Math.random().toString(36).slice(2, 12), quick: '' } });
    const c = { s, id: -1, seq: 0, ev: [], init: null, snow: 0 };
    s.onAny((ev, msg) => {
      c.ev.push({ ev, msg, t: Date.now() });
      if (ev === 'snowball:count') c.snow = msg;
      if (ev === 'snowball:refilled' && msg[0] === c.id) c.snow = msg[2];
      if (ev === 'snowball:thrown' && msg[1] === c.id) c.snow = msg[8];
      if (ev === 'player:ko' && msg[0] === c.id) c.snow = 0;
    });
    s.on('world:init', (m) => { c.id = m.you.id; c.init = m; c.snow = m.you.snow ?? 0; resolve(c); });
    s.on('connect_error', (e) => resolve({ ...c, err: e.message }));
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.count = (ev) => c.ev.filter((e) => e.ev === ev).length;
  });
}

// --- The arc: a standing player on the same ground is hit at every distance in range -------------
{
  const missed = [];
  for (let d = 0.8; d <= SNOWBALLS.range - 0.1; d += 0.1) {
    for (const side of [0, 0.4, -0.4]) {
      if (snowballSweep(0, 0, 0, 1, SNOWBALLS.handUp, SNOWBALLS.handAhead, SNOWBALLS.range, side, 0, d) < 0) missed.push(`${d.toFixed(1)}/${side}`);
    }
  }
  check('arc stays inside a standing player height at every distance (0.8–11.9 m)', missed.length === 0, missed.slice(0, 8).join(', '));
}

const A = await open('A', `quality=${quality}&env=christmas&evening=0`);
const B = await open('B', `quality=${quality}&env=christmas&evening=0`);
const C = await open('C', `quality=${quality}&env=classic&evening=0`);
await enter(A, 'Snowy'); await enter(B, 'Target'); await enter(C, 'Plain');
const idA = (await me(A)).id, idB = (await me(B)).id;
// An open stretch of the N–S street, well away from the supplies: A at z = 26 throws south, towards +z.
const ARENA = { x: -1.5, z: 24 };

// --- 0. Layout and both looks ------------------------------------------------------------------
const s0 = await sb(A), c0 = await sb(C);
check('12 supply points, Winter page shows snow piles', s0.supplies.count === 12 && s0.supplies.look === 'winter' && s0.supplies.winterVisible && !s0.supplies.classicVisible, JSON.stringify(s0.supplies));
check('Classic page shows supply crates at the same spots', c0.supplies.look === 'classic' && c0.supplies.classicVisible && !c0.supplies.winterVisible
  && JSON.stringify(await C.evaluate(() => [0, 5, 11].map((i) => window.koreez.supplyPosition(i)))) === JSON.stringify(await A.evaluate(() => [0, 5, 11].map((i) => window.koreez.supplyPosition(i)))));
check('supplies are not colliders (world identical in both looks)', (await A.evaluate(worldHash)) === (await C.evaluate(worldHash)));
check('HUD shows 0 / 5 at the start', /0\s*\/\s*5/.test(s0.hud ?? '') && s0.count === 0, JSON.stringify(s0.hud));

// --- 1–3. Refill with the E key; the maximum is enforced -----------------------------------------
const sp0 = await A.evaluate(() => window.koreez.supplyPosition(0));
await stand(A, sp0.x + 1.4, sp0.z, -Math.PI / 2);
const near = await sb(A);
check('near a supply: prompt and ring shown', near.near === 0 && near.prompt && near.supplies.ring, JSON.stringify({ near: near.near, prompt: near.prompt }));
await capture(A);
const refills0 = sent(A, 'snowball:refill');
await A.keyboard.press('KeyE');
await A.waitForFunction(() => window.koreez.snowballs().count === 5, null, { timeout: 3000 }).catch(() => {});
const r1 = await sb(A);
check('E refills to 5 (one snowball:refill sent)', r1.count === 5 && sent(A, 'snowball:refill') === refills0 + 1 && /5\s*\/\s*5/.test(r1.hud), r1.hud);
await sleep(300);
const rb = await remote(B, idA);
check('others see the new count (held snowball on the remote character)', rb?.snow === 5, JSON.stringify(rb && { snow: rb.snow, accessory: rb.accessory }));
await A.waitForFunction(() => window.koreez.snowballs().held === 'snowball', null, { timeout: 2000, polling: 50 }).catch(() => {});
check('the local character holds a snowball', (await sb(A)).held === 'snowball', (await sb(A)).held);
await A.keyboard.press('KeyE'); await sleep(200); await A.keyboard.press('KeyE'); await sleep(300);
check('full: E sends nothing more, count stays 5', (await sb(A)).count === 5 && sent(A, 'snowball:refill') === refills0 + 1);
await A.evaluate(() => document.exitPointerLock());

// Away from every supply: nothing to refill.
await stand(A, ARENA.x, ARENA.z, 0);
check('away from supplies: no prompt, E does nothing', !(await sb(A)).prompt && (await A.evaluate(() => window.koreez.refill())) === false);

// --- 4. A throw (real mouse click) consumes exactly one --------------------------------------------
await capture(A);
const throws0 = sent(A, 'snowball:throw'), swings0 = sent(A, 'player:swing');
await A.mouse.click(640, 360);
await A.waitForFunction(() => window.koreez.snowballs().flights.flying.length > 0 || window.koreez.snowballs().flights.stats.thrown > 0, null, { timeout: 2000 }).catch(() => {});
await sleep(150);
const t1 = await sb(A);
check('click throws one snowball (5 → 4; snowball:throw, no axe swing)', t1.count === 4 && sent(A, 'snowball:throw') === throws0 + 1 && sent(A, 'player:swing') === swings0, `count ${t1.count}`);
check('the snowball flies (drawn, with a server id) and others see it', t1.flights.stats.thrown >= 1 && (await B.evaluate(() => window.koreez.snowballs().flights.stats.thrown)) >= 1);
await sleep(900);
check('a miss ends on its own with a snow puff', (await sb(A)).flights.stats.impacts >= 1 && (await sb(A)).flights.flying.length === 0);
await A.evaluate(() => document.exitPointerLock());

// --- 6. A hit knocks the other player out and scores -----------------------------------------------
const before = { a: await me(A), b: await me(B) };
await stand(B, ARENA.x, ARENA.z + 7, Math.PI);
await stand(A, ARENA.x, ARENA.z, 0);
const stopOpen = await A.evaluate(([x, z]) => window.koreez.snowballStop(x, window.koreez.player().position.y, z, 0), [ARENA.x, ARENA.z]);
check('open street: nothing in the way for 7 m', stopOpen > 7.5, String(stopOpen));
const kosBefore = await B.evaluate(() => window.koreez.game().roster.reduce((n, r) => n + r.ko, 0));
await A.evaluate(() => window.koreez.throwSnowball(0));
await B.waitForFunction(() => window.koreez.game().down, null, { timeout: 3000 }).catch(() => {});
await sleep(300);
const after = { a: await me(A), b: await me(B) };
check('snowball hit knocks the target out', after.b.down, JSON.stringify(after.b));
check('scores like a tag (+1 KO for the thrower, +1 out for the target, nothing else)', after.a.ko === before.a.ko + 1 && after.b.out === before.b.out + 1
  && (await B.evaluate(() => window.koreez.game().roster.reduce((n, r) => n + r.ko, 0))) === kosBefore + 1, `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
const ah = await sb(A);
check('hit drawn once on the thrower (puff at the target)', ah.flights.stats.hitsDrawn === 1, JSON.stringify(ah.flights.stats));
check('knocked-out target loses its snowballs (count 0 everywhere)', (await sb(B)).count === 0 && (await remote(A, idB))?.snow === 0);

// --- 7. Spawn protection blocks snowballs ----------------------------------------------------------
await B.waitForFunction(() => !window.koreez.game().down, null, { timeout: 6000 });
await stand(B, ARENA.x, ARENA.z + 6, Math.PI);
const prot = await B.evaluate(() => window.koreez.player().protectTime);
await A.evaluate(() => window.koreez.throwSnowball(0));
await sleep(900);
check('spawn-protected target is not knocked out', prot > 0.5 && !(await me(B)).down && (await me(A)).ko === after.a.ko, `protection ${prot.toFixed(2)} s`);
await B.waitForFunction(() => window.koreez.player().protectTime === 0, null, { timeout: 4000 });

// --- 8. Protection Shield blocks snowballs ---------------------------------------------------------
const shield = await B.evaluate(() => window.koreez.powerups().list.find((c) => c.kind === 'shield') ?? null);
if (!shield) check('a shield power-up to pick up (start the server with POWERUP_KINDS=shield,flame MAX_POWERUPS=46)', false);
else {
  await stand(B, shield.x, shield.z, 0, shield.y);
  await B.waitForFunction(() => window.koreez.powerups().abilities.shield > 0, null, { timeout: 4000 }).catch(() => {});
  await stand(B, ARENA.x, ARENA.z + 6, Math.PI);
  await stand(A, ARENA.x, ARENA.z, 0);
  const shieldLeft = await B.evaluate(() => window.koreez.powerups().abilities.shield);
  await A.evaluate(() => window.koreez.throwSnowball(0));
  await sleep(900);
  check('shielded target is not knocked out', shieldLeft > 1 && !(await me(B)).down, `shield ${shieldLeft.toFixed(1)} s`);
}

// --- 9. Walls block snowballs ------------------------------------------------------------------------
// A building with open ground on both sides: A 2.5 m in front of one wall, B 1.2 m behind the opposite one.
const wall = await A.evaluate(() => {
  const k = window.koreez, { collision, ground } = k.world();
  const p = { x: 0, z: 0 };
  const free = (x, z) => { p.x = x; p.z = z; return !collision.resolveCircle(p, 0.5, ground.sample(x, z)) && Math.abs(ground.sample(x, z) - 0.15) < 0.2; };
  for (const c of collision.colliders) {
    if (c.kind !== 'box' || !c.roof || c.maxY - c.minY < 2.5) continue;
    for (const [ax, az, ext] of [[c.cos, c.sin, c.hx], [-c.sin, c.cos, c.hz]]) {
      for (const sgn of [1, -1]) {
        const nx = ax * sgn, nz = az * sgn;
        if (2.5 + 2 * ext + 1.2 > 10.5) continue;
        const a = { x: c.cx + nx * (ext + 2.5), z: c.cz + nz * (ext + 2.5) };
        const b = { x: c.cx - nx * (ext + 1.2), z: c.cz - nz * (ext + 1.2) };
        if (!free(a.x, a.z) || !free(b.x, b.z)) continue;
        const yaw = Math.atan2(-nx, -nz);
        return { a, b, yaw, dist: Math.hypot(a.x - b.x, a.z - b.z), stop: k.snowballStop(a.x, ground.sample(a.x, a.z), a.z, yaw), name: c.name };
      }
    }
  }
  return null;
});
if (!wall) check('found a building to test walls with', false);
else {
  // Stops at the wall or at something in front of it (a porch, a fence), never past it.
  check('thrower measures the wall (stop ≤ 2.5 m, target is behind it)', wall.stop > 0.3 && wall.stop < 3.2 && wall.dist > wall.stop + 2, JSON.stringify({ stop: wall.stop, dist: wall.dist, name: wall.name }));
  await stand(B, wall.b.x, wall.b.z, wall.yaw);
  await stand(A, wall.a.x, wall.a.z, wall.yaw);
  const ko0 = (await me(A)).ko, imp0 = (await sb(A)).flights.stats.impacts;
  await A.evaluate((y) => window.koreez.throwSnowball(y), wall.yaw);
  await sleep(900);
  check('snowball stops at the wall: no knockout through it, puff at the wall', !(await me(B)).down && (await me(A)).ko === ko0 && (await sb(A)).flights.stats.impacts === imp0 + 1);
}
await stand(B, ARENA.x + 6, ARENA.z + 20, 0); // out of the way

// --- 5, 10, 11. Server guards (raw clients) ----------------------------------------------------------
const R = await raw('Raw Thrower');
const T = await raw('Raw Target');
const O = await raw('Raw Observer');
check('raw clients connect', R.id > 0 && T.id > 0 && O.id > 0);
// Zero snowballs: a throw is refused (answered with the real count), nothing flies.
R.move(-20, 0.16, 60, 0); await sleep(150);
R.s.emit('snowball:throw', [1, 0, 12]); await sleep(300);
check('throw with 0 snowballs is ignored (count 0 back, nothing thrown)', O.count('snowball:thrown') === 0 && R.ev.some((e) => e.ev === 'snowball:count' && e.msg === 0));
// Invalid payloads.
const bad = [-1, 12, 99, 'x', 2.5, null, { id: 1 }, [0]];
for (const b of bad) R.s.emit('snowball:refill', b);
for (const b of ['x', 5, [1], [2, 'a', 3], [-1, 0, 5], [3, 0], [4, null, 5], { 0: 5 }, [5, 1e9, 3]]) R.s.emit('snowball:throw', b);
await sleep(400);
check('invalid refill and throw messages are ignored', O.count('snowball:refilled') === 0 && O.count('snowball:thrown') === 0 && R.snow === 0);
// Out of reach of a supply.
const s5 = await A.evaluate(() => window.koreez.supplyPosition(5));
R.move(s5.x + 4, s5.y, s5.z); await sleep(150);
R.s.emit('snowball:refill', 5); await sleep(300);
check('refill from 4 m away is refused', O.count('snowball:refilled') === 0 && R.snow === 0);
R.move(s5.x + 1.5, s5.y, s5.z); await sleep(150);
R.s.emit('snowball:refill', 5); await sleep(300);
check('refill in reach works (5)', O.count('snowball:refilled') === 1 && R.snow === 5);
// Spam: throw one, then 20 refills in a burst: at most one more refill per 0.9 s.
R.s.emit('snowball:throw', [2, 0, 12]); await sleep(200);
const refilled0 = O.count('snowball:refilled');
for (let i = 0; i < 20; i++) R.s.emit('snowball:refill', 5);
await sleep(400);
const burst = O.count('snowball:refilled') - refilled0;
check('refill spam: at most one refill accepted, the rest answered with the count', burst <= 1 && R.snow === (burst ? 5 : 4), `${burst} accepted, count ${R.snow}`);
// Throw spam: 10 throws at once → only the first passes the 0.3 s limit.
await sleep(1000);
const thrown0 = O.count('snowball:thrown');
for (let i = 0; i < 10; i++) R.s.emit('snowball:throw', [10 + i, 0, 12]);
await sleep(300);
check('throw spam: one throw accepted per 0.3 s', O.count('snowball:thrown') - thrown0 === 1, String(O.count('snowball:thrown') - thrown0));
// Duplicate counter: ignored.
await sleep(400);
const thrown1 = O.count('snowball:thrown');
R.s.emit('snowball:throw', [10, 0, 12]); await sleep(300);
check('repeated throw counter is ignored', O.count('snowball:thrown') === thrown1);

// The server respects the thrower's stop distance and the range.
R.s.emit('snowball:refill', 5); await sleep(1000); R.s.emit('snowball:refill', 5); await sleep(300);
const field = { x: -40, z: 62 }; // open field outside the town (no walls; the server doesn't know them anyway)
R.move(field.x, 0, field.z, 0); T.move(field.x, 0, field.z + 5, Math.PI); await sleep(300);
R.s.emit('snowball:throw', [30, 0, 3]); await sleep(900);
check('server ends the snowball at the sent stop (3 m: target at 5 m untouched)', T.count('player:ko') === 0);
T.move(field.x, 0, field.z + 11.5, Math.PI); await sleep(200);
R.s.emit('snowball:throw', [31, 0, 1e6]); await sleep(1100);
const koT = T.ev.filter((e) => e.ev === 'player:ko' && e.msg[0] === T.id).length;
check('stop is capped at the range, a target at 11.5 m is still hit', koT === 1, String(koT));
const hitMsgs = O.ev.filter((e) => e.ev === 'snowball:hit');
check('snowball:hit precedes exactly one player:ko for it', hitMsgs.length === 1 && hitMsgs[0].msg[1] === T.id && O.ev.filter((e) => e.ev === 'player:ko' && e.msg[0] === T.id).length === 1);
// A knocked-out target is not hit again; the snowball flies on.
await sleep(400);
R.s.emit('snowball:throw', [32, 0, 12]); await sleep(900);
check('knocked-out players are not hit', T.ev.filter((e) => e.ev === 'player:ko' && e.msg[0] === T.id).length === 1);

// --- 14. Late joiners see counts and snowballs in flight ---------------------------------------------
R.move(field.x, 0, field.z, Math.PI);
await sleep(150);
R.s.emit('snowball:throw', [40, Math.PI, 12]);
await sleep(60);
const L = await raw('Raw Late');
const lr = L.init.players.find((p) => p.id === R.id);
check('late joiner: world:init has the snowball in flight', (L.init.snowballs ?? []).some((m) => m[1] === R.id && m[2] === 40 && m[9] >= 0 && m[9] < 700), JSON.stringify(L.init.snowballs));
check('late joiner: world:init has every player\'s count', lr?.snow === R.snow && L.init.players.find((p) => p.id === idA)?.snow === (await sb(A)).count, JSON.stringify({ raw: lr?.snow, rawLocal: R.snow }));
const D = await open('D', `quality=${quality}&env=christmas&evening=0`);
await enter(D, 'Latecomer');
const da = await remote(D, idA);
check('late browser sees the remote count and the held snowball', da?.snow === (await sb(A)).count && (da.snow === 0 || da.accessory === 'snowball' || da.accessory === 'swapping'), JSON.stringify(da && { snow: da.snow, accessory: da.accessory }));

// --- 12–13. Winter Mode toggles only the look -------------------------------------------------------
// A has thrown all five by now: refill first.
await stand(A, sp0.x + 1.4, sp0.z, -Math.PI / 2);
await A.evaluate(() => window.koreez.refill());
await A.waitForFunction(() => window.koreez.snowballs().count === 5, null, { timeout: 3000 }).catch(() => {});
await stand(A, ARENA.x, ARENA.z, 0);
const beforeToggle = await sb(A);
await A.evaluate(() => window.koreez.throwSnowball(0));
await sleep(150);
await A.evaluate(() => window.koreez.setEnvironment('classic'));
await sleep(100);
const mid = await sb(A);
check('Winter OFF: crates shown, snowball keeps flying, count kept', mid.supplies.look === 'classic' && mid.supplies.classicVisible && !mid.supplies.winterVisible && mid.flights.flying.length === 1 && mid.count === beforeToggle.count - 1, JSON.stringify(mid.flights.flying));
await A.evaluate(() => window.koreez.setEnvironment('christmas'));
await sleep(100);
const back = await sb(A);
check('Winter ON again: piles shown, same count', back.supplies.look === 'winter' && back.supplies.winterVisible && back.count === mid.count);
// Classic player refills and throws exactly like a Winter player.
const sp3 = await C.evaluate(() => window.koreez.supplyPosition(3));
await stand(C, sp3.x + 1.2, sp3.z, 0);
await C.evaluate(() => window.koreez.refill());
await C.waitForFunction(() => window.koreez.snowballs().count === 5, null, { timeout: 3000 }).catch(() => {});
await C.evaluate(() => window.koreez.throwSnowball(0));
await sleep(500);
check('Winter OFF player: refill and throw work the same', (await sb(C)).count === 4 && (await remote(A, (await me(C)).id))?.snow === 4);

// --- 15. Reconnect keeps the count ------------------------------------------------------------------
const cBefore = (await sb(A)).count;
await A.evaluate(() => window.koreez.netDrop());
await A.waitForFunction(() => window.koreez.net().status !== 'connected', null, { timeout: 5000 }).catch(() => {});
await A.waitForFunction(() => window.koreez.net().status === 'connected', null, { timeout: 15000 });
await sleep(300);
check('reconnect within the window keeps the snowball count', cBefore > 0 && (await sb(A)).count === cBefore, `${cBefore} → ${(await sb(A)).count}`);

// --- 17. Power-ups: the Flame Blaster wins the click, snowballs come back after it ------------------
const flame = await A.evaluate(() => window.koreez.powerups().list.find((c) => c.kind === 'flame') ?? null);
if (!flame) check('a Flame Blaster to pick up (POWERUP_KINDS=shield,flame)', false);
else {
  await A.evaluate(() => document.exitPointerLock());
  await stand(A, flame.x, flame.z, 0, flame.y);
  await A.waitForFunction(() => window.koreez.powerups().abilities.flame > 0, null, { timeout: 4000 }).catch(() => {});
  await stand(A, ARENA.x, ARENA.z, 0);
  await sleep(500);
  const f0 = await sb(A);
  await capture(A);
  const th0 = sent(A, 'snowball:throw'), sw0 = sent(A, 'player:swing');
  await A.mouse.click(640, 360);
  await sleep(300);
  check('Flame Blaster active: blaster in hand, click puffs flame, snowballs untouched', f0.held === 'blaster' && sent(A, 'player:swing') === sw0 + 1 && sent(A, 'snowball:throw') === th0 && (await sb(A)).count === f0.count, `held ${f0.held}`);
  await A.evaluate(() => document.exitPointerLock());
  await A.waitForFunction(() => window.koreez.powerups().abilities.flame === 0, null, { timeout: 17000 });
  await sleep(700);
  // Phase 3.16.5: the default axe is gone; Anna is an alien, so what returns is the Energy Pulse's orb.
  check('after the Flame Blaster: back to the snowball (or, with none left, the alien\'s orb)', (await sb(A)).held === (f0.count > 0 ? 'snowball' : 'orb'), (await sb(A)).held);
}
// Empty: the click uses the species' primary ability again (Phase 3.16.5: the alien's Energy Pulse, not the axe).
await stand(A, ARENA.x, ARENA.z, 0);
for (let n = (await sb(A)).count; n > 0; n--) { await A.evaluate(() => window.koreez.throwSnowball(0)); await sleep(600); }
await sleep(800);
const e0 = await sb(A);
await capture(A);
const th1 = sent(A, 'snowball:throw'), sw1 = sent(A, 'player:swing');
await A.mouse.click(640, 360);
await sleep(300);
check('0 snowballs: the orb in hand, click fires the Energy Pulse, nothing thrown', e0.count === 0 && e0.held === 'orb' && sent(A, 'player:swing') === sw1 + 1 && sent(A, 'snowball:throw') === th1, `held ${e0.held}`);
await A.evaluate(() => document.exitPointerLock());

// --- Resource stability: 20 throws, Winter switches -------------------------------------------------
const res = (p) => p.evaluate(async () => {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  window.gc?.();
  const r = window.koreez.renderer(), s = window.koreez.scene;
  let objects = 0; s.traverse(() => objects++);
  return { geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs.length, objects, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) };
});
const sp0b = await B.evaluate(() => window.koreez.supplyPosition(0));
const cycle = async () => {
  await stand(B, sp0b.x + 1.2, sp0b.z, 0);
  for (let k = 0; k < 2; k++) {
    await B.evaluate(() => window.koreez.refill());
    await sleep(1600);
    for (let i = 0; i < 5; i++) { await B.evaluate((i) => window.koreez.throwSnowball(i * 1.2), i); await sleep(560); }
    await B.evaluate((on) => window.koreez.setEnvironment(on ? 'christmas' : 'classic'), k % 2 === 1);
  }
  await sleep(1500);
};
await cycle();
const q0 = await res(B);
await cycle();
const q1 = await res(B);
check('no geometry/texture/program/object growth over 20 throws', q1.geometries <= q0.geometries && q1.textures <= q0.textures && q1.programs <= q0.programs && q1.objects === q0.objects, `${JSON.stringify(q0)} → ${JSON.stringify(q1)}`);
check('heap stable (< 4 MB growth)', q1.heapMB - q0.heapMB < 4, `${q0.heapMB} → ${q1.heapMB} MB`);

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
for (const c of [R, T, O, L]) c.s.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
for (const b of browsers) await b.close();
process.exit(failed.length ? 1 : 0);
