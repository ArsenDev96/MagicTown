// Phase 3.21.7: the over-the-shoulder camera and aiming, against real Survival zombies.
//
//   node tools/tests/aim.mjs [serverUrl=http://localhost:3371/] [--shots DIR] [--no-server]
//
// Part 1 (always, no server): the aim solver's geometry (src/combat/aim.ts) — parallax from the camera's side offset, picking the
// foe under the crosshair, ignoring the far, the behind and what the weapon refuses.
// Part 2 (needs a built page served with Survival and slow, tough, harmless zombies):
//   PORT=3371 SOLO_TESTING=1 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"intermissionMs":600000,"playerHealth":1000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":4000,"speed":0.03,"damage":1}},"zombieClearOfPlayers":12,"maxActive":1}' \
//   node server/index.ts
//  - composition: the character sits left of centre and lower, the crosshair is clear of it (and was on it before), the same at
//    two zooms, on a desktop and on a phone held sideways;
//  - a zombie under the crosshair: red when the Energy Pulse can reach it (close and far inside its range), white beyond;
//    white behind a wall; a pulse at a zombie under the crosshair is confirmed by the server (the hit marker), also while
//    retreating or strafing, and not through a wall;
//  - the camera beside a building: the sideways offset gives way and the camera is not inside the wall.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { aimRayFrom, solveAim, AIM_CONVERGENCE } from '../../src/combat/aim.ts';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const noServer = args.includes('--no-server');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3371/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra && !ok ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const head = (t) => console.log(`\n--- ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------------------------------------------------------------------
head('the aim solver');
{
  // The camera is 1.5 m to the right of the character and 6.5 m behind it, looking along +z; the character is at the origin.
  const ray = aimRayFrom(1.5, -6.5, 0, 1, { ox: 0, oz: 0, dx: 0, dz: 1 });
  const nothing = solveAim(ray, 0, 0, null, null);
  check('nothing targeted: faces far down the crosshair line (a few degrees to the camera side), not along the camera yaw', !nothing.picked && nearAngle(nothing.yaw, Math.atan2(1.5, AIM_CONVERGENCE), 1e-9) && nothing.yaw > 0.05 && nothing.yaw < 0.08, String(nothing.yaw));
  const feet = (list) => (visit) => { for (const [x, y, z] of list) visit(x, y, z); };
  const close = solveAim(ray, 0, 0, feet([[1.5, 0, 1.5]]), () => true);
  check('a foe under the crosshair, close: faced squarely (45° off the camera yaw), not missed beside it', close.picked && near(close.yaw, Math.PI / 4, 1e-9), String(close.yaw));
  const far = solveAim(ray, 0, 0, feet([[1.5, 0, 9]]), () => true);
  check('a foe under the crosshair, far: faced, almost along the camera yaw', far.picked && near(far.yaw, Math.atan2(1.5, 9), 1e-9));
  const aside = solveAim(ray, 0, 0, feet([[3.5, 0, 2]]), () => true);
  check('a foe well off the crosshair line is not picked (no aim assist beyond the crosshair)', !aside.picked);
  const refused = solveAim(ray, 0, 0, feet([[1.5, 0, 2]]), () => false);
  check('a foe the weapon refuses (range, rise, a wall) is not picked', !refused.picked);
  const two = solveAim(ray, 0, 0, feet([[2.0, 0, 3], [1.6, 0, 6]]), () => true);
  check('two foes on the line: the one nearer the crosshair wins', two.picked && near(two.yaw, Math.atan2(1.6, 6), 1e-9));
  const behind = solveAim(ray, 0, 0, feet([[1.5, 0, -2]]), () => true);
  check('a foe behind the character is ignored', !behind.picked);
  const centred = solveAim(aimRayFrom(0, -6.5, 0, 1, { ox: 0, oz: 0, dx: 0, dz: 1 }), 0, 0, null, null);
  check('a centred camera (no shoulder offset) aims exactly along its yaw', near(centred.yaw, 0, 1e-12));
  const calls = [];
  solveAim(ray, 0, 0, feet([[1.5, 0, 3], [30, 0, 3], [1.5, 0, -9]]), (x, y, z) => { calls.push([x, z]); return true; });
  check("the weapon's own test runs only for foes near the crosshair line", calls.length === 1 && calls[0][0] === 1.5 && calls[0][1] === 3, JSON.stringify(calls));
}
function nearAngle(a, b, eps) { return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) <= eps; }

if (noServer) {
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll aim solver checks passed');
  process.exit(failed ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

/** A Survival room with one player, wave 1 running (its one zombie is slow and tough: it stays about where it spawned). */
async function enter(page, name) {
  const waitL = (fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  await page.goto(base);
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', name);
  await page.click('#play');
  await waitL(() => window.koreez?.lobby().link === 'connected');
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await page.click('#lb-create-go');
  await waitL(() => window.koreez.lobby().screen === 'room');
  await page.click('#lb-ready');
  await waitL(() => window.koreez.lobby().start.enabled, null, 8000);
  await page.click('#lb-start');
  const ok = await waitL(() => window.koreez.lobby().playing && window.koreez.survival().state?.wave === 1 && window.koreez.survival().state.phase === 'wave' && window.koreez.bots().length >= 1, null, 60000);
  await page.addStyleTag({ content: '#esc-menu, #lock-hint, #pause-shade { display: none !important; } #app.survival.esc-open .sv-banner, #app.survival.esc-open .sv-boss { visibility: visible !important; }' });
  await page.evaluate(() => window.koreez.snowfall(false));
  return ok;
}
/** A desktop page has no pointer lock in headless Chrome: say it is locked, as a player's would be. */
const lockPointer = (page) => page.evaluate(() => {
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('app') });
  document.dispatchEvent(new Event('pointerlockchange'));
});

/** Page side: stand so that zombie (zx, zz) is under the crosshair `f` m ahead of the character (camera yaw `theta`), then report. */
const STAGE = `async ([theta, f]) => {
  const k = window.koreez, cam = k.camera.camera;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // A headless page draws only a few frames a second and the camera's easing advances per frame: wait until it has stopped moving.
  const settled = async () => {
    let last = null, still = 0;
    for (let i = 0; i < 100 && still < 5; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      await sleep(40);
      const c = cam.position;
      if (last && Math.hypot(c.x - last[0], c.y - last[1], c.z - last[2]) < 0.003) still++; else still = 0;
      last = [c.x, c.y, c.z];
    }
  };
  const Fx = -Math.sin(theta), Fz = -Math.cos(theta), Rx = Math.cos(theta), Rz = -Math.sin(theta);
  const zomb = () => k.bots()[0]; // read live: the zombie creeps
  let s = 1.5;
  for (let pass = 0; pass < 3; pass++) {
    const { x: zx, z: zz } = zomb();
    k.teleport(zx - Fx * f - Rx * s, zz - Fz * f - Rz * s, theta - Math.PI);
    await settled();
    const p = k.player().position;
    s = (cam.position.x - p.x) * Rx + (cam.position.z - p.z) * Rz;
  }
  { const { x: zx, z: zz } = zomb(); k.teleport(zx - Fx * f - Rx * s, zz - Fz * f - Rz * s, theta - Math.PI); }
  await settled();
  for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); // the crosshair looks again each frame (about 20 Hz)
  await sleep(250);
  const p = k.player().position;
  const { x: zx, z: zz, y: zy } = zomb();
  const along = (zx - p.x) * Fx + (zz - p.z) * Fz;
  const perp = (zx - cam.position.x) * Rx + (zz - cam.position.z) * Rz;
  const d = Math.hypot(zx - p.x, zz - p.z);
  const col = k.world().collision;
  const blocked = d > 0.3 && col.raycastSolid(p.x, p.y + 0.62, p.z, (zx - p.x) / d, (zz - p.z) / d, d) < d - 0.3;
  const range = k.teams().strengths.pulseRange;
  const xh = document.querySelector('.crosshair');
  return { side: s, along, perp, d, dy: zy - p.y, blocked, range, onRay: Math.abs(perp) < 0.45 && Math.abs(along - f) < 0.35, red: xh.classList.contains('xh-target'), grey: xh.classList.contains('xh-cooldown'), hidden: xh.hidden };
}`;
let wallSeen = false;
const stage = (page, _z, theta, f) => page.evaluate(`(${STAGE})(${JSON.stringify([theta, f])})`);
const zombieNow = async (page) => { const z = (await page.evaluate(() => window.koreez.bots()))[0]; return z ? { x: z.x, z: z.z, y: z.y } : null; };
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, name + '.png') }); };

/** Where the character and the crosshair are on screen (px): the character's projected body box, and the screen centre. */
const COMPOSE = `() => {
  const k = window.koreez, cam = k.camera.camera, P = k.player().position;
  cam.updateMatrixWorld();
  const V = cam.position.constructor;
  const pt = (x, y, z) => { const v = new V(x, y, z).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; };
  const Rx = Math.cos(k.camera.yaw), Rz = -Math.sin(k.camera.yaw);
  const pts = [];
  for (const y of [0, 1.7]) for (const w of [-0.55, 0.55]) pts.push(pt(P.x + Rx * w, P.y + y, P.z + Rz * w));
  const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  const cx = innerWidth / 2, cy = innerHeight / 2;
  const body = pt(P.x, P.y + 0.7, P.z);
  return { w: innerWidth, h: innerHeight, box: { x0, x1, y0, y1 }, bodyX: body.x / innerWidth, bodyY: body.y / innerHeight, crosshairInside: cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1 };
}`;

async function composition(label, ctxOpts, tag) {
  head(`composition: ${label}`);
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  check(`${tag}: a Survival room with zombies`, await enter(page, 'Framer'));
  if (!ctxOpts.hasTouch) await lockPointer(page);
  const z = await zombieNow(page);
  const settle = async () => { await sleep(1200); };
  await page.evaluate(() => { const k = window.koreez; k.teleport(-0.25, -49.75, Math.PI / 2); });
  await settle();
  const c1 = await page.evaluate(`(${COMPOSE})()`);
  info(`${tag}: after — character at ${(c1.bodyX * 100).toFixed(1)}% of the width, ${(c1.bodyY * 100).toFixed(1)}% of the height`);
  check(`${tag}: the character sits left of centre, at 35–42% of the screen width`, c1.bodyX >= 0.35 && c1.bodyX <= 0.42, c1.bodyX.toFixed(3));
  check(`${tag}: and a little lower than the middle`, c1.bodyY > 0.52, c1.bodyY.toFixed(3));
  check(`${tag}: the crosshair is clear of the character`, !c1.crosshairInside);
  await shot(page, `after-${tag}-composition`);
  // The zoom keeps the composition (the offset scales with the orbit distance).
  await page.evaluate(() => { for (let i = 0; i < 6; i++) window.koreez.camera.zoom(-250); });
  await sleep(1400);
  const cNear = await page.evaluate(`(${COMPOSE})()`);
  await page.evaluate(() => { for (let i = 0; i < 12; i++) window.koreez.camera.zoom(300); });
  await sleep(1600);
  const cFar = await page.evaluate(`(${COMPOSE})()`);
  check(`${tag}: zoomed in and out, the character stays at about the same place (±4% of the width)`, near(cNear.bodyX, c1.bodyX, 0.04) && near(cFar.bodyX, c1.bodyX, 0.04), `${cNear.bodyX.toFixed(3)} / ${c1.bodyX.toFixed(3)} / ${cFar.bodyX.toFixed(3)}`);
  await page.evaluate(() => { const k = window.koreez; k.camera.zoom(-3000); k.camera.zoom(903); }); // back to the default 6.5 m orbit
  await sleep(1500);
  // Before: the same scene, centred orbit (the composition of commit dd2c2eb: both offsets zero).
  await page.evaluate(() => { const k = window.koreez; k.camera.shoulder.side = 0; k.camera.shoulder.lift = 0; });
  await sleep(2200);
  const c0 = await page.evaluate(`(${COMPOSE})()`);
  info(`${tag}: before — character at ${(c0.bodyX * 100).toFixed(1)}% / ${(c0.bodyY * 100).toFixed(1)}%`);
  check(`${tag}: before, the crosshair sat on the character (the reported problem)`, c0.crosshairInside);
  await shot(page, `before-${tag}-composition`);
  await page.evaluate(() => { const k = window.koreez; k.camera.shoulder.side = 0.23; k.camera.shoulder.lift = 0.07; });
  await sleep(2200);
  check(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  return { ctx, page, z };
}

/**
 * Behind a wall: a direction in which a wall stands between the character and the zombie 5 m ahead on the crosshair (inside the
 * pulse's reach). Asserted at once where it is found (the zombie creeps, so the pose is not kept). False if no direction had one.
 */
async function wallCase(page, tag, thetas) {
  for (const theta of thetas) {
    const r = await stage(page, null, theta, 5);
    if (!(r.onRay && r.blocked && Math.abs(r.dy) <= 1 && r.d <= r.range)) continue;
    check(`${tag}: white for a zombie under the crosshair behind a wall, though inside the pulse's range`, !r.red && !r.hidden, JSON.stringify(r));
    await shot(page, `after-${tag}-white-behind-wall`);
    await sleep(900);
    await page.evaluate(() => document.querySelector('.crosshair').classList.remove('xh-hitting'));
    let hit = false;
    await page.evaluate(() => window.koreez.swing());
    for (let i = 0; i < 12 && !hit; i++) { await sleep(80); hit = await page.evaluate(() => document.querySelector('.crosshair').classList.contains('xh-hitting')); }
    check(`${tag}: …and a pulse at it through the wall hits nothing (the server clips it at the wall)`, !hit);
    return true;
  }
  return false;
}
const THETAS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/** The crosshair states and the hits, against the zombies of the room. */
async function combat(page, tag, withKeys) {
  head(`crosshair and hits: ${tag}`);
  const z = await zombieNow(page);
  check(`${tag}: a zombie to aim at`, !!z);
  if (!z) return;
  // A direction in which the zombie can be staged under the crosshair at 1.5, 4 and 7 m on level, open ground: every case is then
  // decided by the camera and the aim alone.
  const good = (r) => r.onRay && !r.blocked && Math.abs(r.dy) <= 1 && r.d <= r.range;
  let clear = null;
  const thetas = THETAS;
  for (const theta of thetas) {
    if (good(await stage(page, z, theta, 1.5)) && good(await stage(page, z, theta, 4)) && good(await stage(page, z, theta, 7.0))) { clear = theta; break; }
  }
  check(`${tag}: found open ground around a zombie`, clear !== null);
  if (clear === null) return;
  const cases = [['close (1.5 m ahead)', 1.5], ['mid (4 m)', 4], ['far, still inside the pulse (7 m)', 7.0]];
  for (const [what, f] of cases) {
    const r = await stage(page, z, clear, f);
    check(`${tag}: red for a zombie under the crosshair, ${what}`, r.onRay && r.red && !r.hidden && r.d <= r.range, JSON.stringify(r));
    if (f === 1.5) await shot(page, `after-${tag}-red-close`);
    if (f === 7.0) await shot(page, `after-${tag}-red-far`);
  }
  for (const [what, f] of [['out of range (11 m)', 11], ['far away (16 m)', 16]]) {
    const r = await stage(page, z, clear, f);
    if (!r.onRay) { info(`${tag}: ${what}: could not stand there (something in the way): skipped`); continue; }
    check(`${tag}: white for a zombie under the crosshair, ${what}`, !r.red && !r.hidden && r.d > r.range, JSON.stringify(r));
    if (f === 11) await shot(page, `after-${tag}-white-out-of-range`);
  }
  if (await wallCase(page, tag, thetas)) wallSeen = true;

  // Hits: the server confirms a pulse at the zombie under the crosshair (the hit marker), close and mid-range.
  const hitAfter = async (act) => {
    await sleep(900); // the cooldown of an earlier pulse
    await page.evaluate(() => document.querySelector('.crosshair').classList.remove('xh-hitting'));
    await act();
    for (let i = 0; i < 14; i++) { await sleep(80); if (await page.evaluate(() => document.querySelector('.crosshair').classList.contains('xh-hitting'))) return true; }
    return false;
  };
  for (const [what, f] of [['close', 1.5], ['mid-range', 4]]) {
    await stage(page, z, clear, f);
    const hit = await hitAfter(() => page.evaluate(() => window.koreez.swing()));
    check(`${tag}: a pulse at a ${what} zombie under the crosshair is a server-confirmed hit (the character turned to it despite the camera offset)`, hit);
  }
  if (withKeys) {
    for (const [what, key] of [['retreating', 'KeyS'], ['strafing right', 'KeyD'], ['strafing left', 'KeyA']]) {
      await stage(page, z, clear, 3);
      const hit = await hitAfter(async () => {
        await page.keyboard.down(key);
        await sleep(160);
        await page.evaluate(() => window.koreez.swing());
        await sleep(160);
        await page.keyboard.up(key);
      });
      check(`${tag}: attacking while ${what}: the pulse still hits the zombie under the crosshair`, hit);
    }
  }
}

/** The camera right beside a building: the offset gives way; the camera stays out of the wall. */
async function nearWall(page, tag) {
  head(`camera beside a building: ${tag}`);
  // House 01_1's south wall (z ≈ 12.8): stand against it, with the camera's right side toward it, then away from it.
  const res = [];
  for (const theta of [Math.PI / 2, -Math.PI / 2, 0, Math.PI]) {
    await page.evaluate((t) => { const k = window.koreez; k.teleport(11.5, 12.2, t - Math.PI); }, theta);
    await sleep(3500);
    res.push(await page.evaluate((t) => {
      const k = window.koreez, cam = k.camera.camera, p = k.player().position, col = k.world().collision;
      const Rx = Math.cos(k.camera.yaw), Rz = -Math.sin(k.camera.yaw);
      const side = (cam.position.x - p.x) * Rx + (cam.position.z - p.z) * Rz;
      const dx = cam.position.x - p.x, dy = cam.position.y - (p.y + 1.2), dz = cam.position.z - p.z;
      const dh = Math.hypot(dx, dy, dz);
      // The camera's own blockers (buildings; poles, trunks and fences never block it): is the camera inside or behind one?
      const clear = dh < 0.05 ? dh : col.raycastCamera(p.x, p.y + 1.2, p.z, dx / dh, dy / dh, dz / dh, dh);
      const toWall = col.raycastCamera(p.x, p.y + 1.2, p.z, Rx, 0, Rz, 4);
      return { theta: t, side, dh, clearTo: clear, toWallRight: toWall };
    }, theta));
  }
  info(`${tag}: ${JSON.stringify(res.map((r) => ({ yaw: +r.theta.toFixed(2), side: +r.side.toFixed(2), toWall: +r.toWallRight.toFixed(2), clear: +r.clearTo.toFixed(2), cam: +r.dh.toFixed(2) })))}`);
  const walled = res.filter((r) => r.toWallRight < 1.6);
  const open = res.filter((r) => r.toWallRight >= 3.9);
  check(`${tag}: the camera is never inside a building (nothing the camera avoids between the character and it)`, res.every((r) => r.clearTo >= r.dh - 0.06), JSON.stringify(res.map((r) => [+r.clearTo.toFixed(2), +r.dh.toFixed(2)])));
  check(`${tag}: with a wall close on its right the sideways offset gives way (less than half the open-ground offset)`, walled.length > 0 && open.length > 0 && walled.every((w) => w.side < 0.5 * Math.min(...open.map((o) => o.side))), JSON.stringify({ walled: walled.map((w) => +w.side.toFixed(2)), open: open.map((o) => +o.side.toFixed(2)) }));
  await shot(page, `after-${tag}-by-the-wall`);
}

try {
  const desk = await composition('desktop 1280×720', { viewport: { width: 1280, height: 720 } }, 'desktop');
  await combat(desk.page, 'desktop', true);
  await nearWall(desk.page, 'desktop');
  await desk.ctx.close();

  const phone = await composition('phone held sideways 844×390', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'phone');
  await combat(phone.page, 'phone', false);
  await phone.ctx.close();

  // Where the zombie spawns decides whether any wall is near it: if no room so far had one, look in new rooms (a few tries).
  if (!wallSeen) {
    head('a zombie behind a wall (new rooms until one has a wall near its zombie)');
    for (let i = 0; i < 6 && !wallSeen; i++) {
      const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      if (await enter(page, 'Walled')) wallSeen = await wallCase(page, 'phone', THETAS);
      await ctx.close();
    }
    check('a zombie behind a wall was found in some room, so the wall case really ran', wallSeen);
  }
} catch (e) {
  failed++;
  console.log('FAIL  test crashed:', e);
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll aim checks passed');
process.exit(failed ? 1 : 0);
