// Phase 3.21.7: the centred third-person camera (lifted a little, so the character sits below the aiming area) and the aim, against
// real Survival zombies.
//
//   node tools/tests/aim.mjs [serverUrl=http://localhost:3371/] [--surround http://localhost:3372/] [--shots DIR] [--no-server]
//
// Part 1 (always, no server): the aim geometry (src/combat/aim.ts).
// Part 2 (needs a built page and two servers with Survival and tough, harmless zombies):
//   PORT=3371 SOLO_TESTING=1 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":600000,"playerHealth":1000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":4000,"speed":0.03,"damage":1}},"zombieClearOfPlayers":12,"maxActive":1}' \
//   node server/index.ts
//   PORT=3372 (same, but) SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":600000,"playerHealth":100000,"soloZombies":[4,4,4,4,4],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":40000,"speed":1.3,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4}'
//  - composition, on a desktop and on a phone held sideways, at the default, the minimum and the maximum zoom: the character is
//    horizontally centred and below the middle, the crosshair is clear of its head (and was on it with no lift);
//  - the camera turns freely while the character stands still, and the attack goes exactly where the crosshair points (no snapping);
//  - a zombie straight ahead: red inside the pulse's reach (close and far), white beyond it and behind a wall; the pulse is confirmed
//    by the server (the hit marker), also while retreating and strafing, and not through a wall;
//  - surrounded by four zombies: turning the camera toward each lights the crosshair and the pulse hits it;
//  - the camera beside a building is not inside it.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { aimRayFrom, solveAim, AIM_CONVERGENCE } from '../../src/combat/aim.ts';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const noServer = args.includes('--no-server');
const surroundUrl = (opt('--surround') ?? 'http://localhost:3372/').replace(/\/?$/, '/');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3371/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra && !ok ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const head = (t) => console.log(`\n--- ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------------------------------------------------------------------
head('the aim geometry');
{
  const centred = aimRayFrom(0, -6.5, 0, 1, { ox: 0, oz: 0, dx: 0, dz: 1 });
  check('a camera centred behind the character aims exactly along its heading', near(solveAim(centred, 0, 0), 0, 1e-12));
  const turned = aimRayFrom(3, 4, -3, -4, { ox: 0, oz: 0, dx: 0, dz: 1 }); // looking down-left toward the origin, from (3, 4)
  check('…whatever the heading', nearAngle(solveAim(turned, 3 - 0.6 * 6.5 * 0, 4), Math.atan2(-0.6, -0.8), 1e-9));
  const offset = aimRayFrom(1.5, -6.5, 0, 1, { ox: 0, oz: 0, dx: 0, dz: 1 });
  const yaw = solveAim(offset, 0, 0);
  check('a ray off to one side (a future framing) converges on its line far ahead, a few degrees to that side', near(yaw, Math.atan2(1.5, AIM_CONVERGENCE), 1e-9) && yaw > 0.05 && yaw < 0.08, String(yaw));
  check('a zero look vector gives a defined ray', Number.isFinite(aimRayFrom(0, 0, 0, 0, { ox: 0, oz: 0, dx: 0, dz: 0 }).dz));
}
function nearAngle(a, b, eps) { return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) <= eps; }

if (noServer) {
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll aim solver checks passed');
  process.exit(failed ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

/** A Survival room with one player, wave 1 running (its one zombie is slow and tough: it stays about where it spawned). */
async function enter(page, name, url = base) {
  const waitL = (fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  await page.goto(url);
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
  for (const y of [0, 1.35]) for (const w of [-0.55, 0.55]) pts.push(pt(P.x + Rx * w, P.y + y, P.z + Rz * w));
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
  await page.evaluate(() => { const k = window.koreez; k.teleport(-0.25, -49.75, Math.PI / 2); });
  await sleep(1500);
  const looks = {};
  for (const [name, wheel] of [['default', null], ['min', -3000], ['max', 3000]]) {
    if (wheel !== null) await page.evaluate((w) => window.koreez.camera.zoom(w), wheel);
    if (name === 'default') await page.evaluate(() => { window.koreez.camera.zoom(-3000); window.koreez.camera.zoom(903); }); // the 6.5 m default
    await sleep(2200);
    looks[name] = await page.evaluate(`(${COMPOSE})()`);
    const c = looks[name], d = await page.evaluate(() => window.koreez.camera.distance);
    info(`${tag}: ${name} zoom (${d.toFixed(1)} m): character at ${(c.bodyX * 100).toFixed(1)}% / ${(c.bodyY * 100).toFixed(1)}%, crosshair ${c.crosshairInside ? 'ON' : 'clear of'} the character`);
    check(`${tag}: ${name} zoom: the character is horizontally centred (49–51%)`, c.bodyX >= 0.49 && c.bodyX <= 0.51, c.bodyX.toFixed(3));
    check(`${tag}: ${name} zoom: and below the middle`, c.bodyY > 0.54, c.bodyY.toFixed(3));
    check(`${tag}: ${name} zoom: the crosshair is clear of the character`, !c.crosshairInside);
    await shot(page, `after-${tag}-zoom-${name}`);
  }
  // Back to the default, then the old framing (no lift) for comparison.
  await page.evaluate(() => { window.koreez.camera.zoom(-3000); window.koreez.camera.zoom(903); });
  await sleep(2000);
  await page.evaluate(() => { window.koreez.camera.framing.lift = 0; window.koreez.camera.framing.liftPerMetre = 0; });
  await sleep(2200);
  const c0 = await page.evaluate(`(${COMPOSE})()`);
  check(`${tag}: with no lift (the old framing) the crosshair sat on the character`, c0.crosshairInside);
  await shot(page, `before-${tag}-composition`);
  await page.evaluate(() => { window.koreez.camera.framing.lift = 0.5; window.koreez.camera.framing.liftPerMetre = 0.04; });
  await sleep(2200);
  // The camera turns freely while the character stands still; it is not dragged round.
  const r0 = await page.evaluate(() => ({ cam: window.koreez.camera.yaw, me: window.koreez.player().yaw, pos: window.koreez.player().position }));
  await page.evaluate(() => window.koreez.camera.rotate(300, 0));
  await sleep(1800);
  const r1 = await page.evaluate(() => ({ cam: window.koreez.camera.yaw, me: window.koreez.player().yaw, pos: window.koreez.player().position }));
  check(`${tag}: camera rotation while standing: the camera turns (${(r0.cam - r1.cam).toFixed(2)} rad), the character stays put`, Math.abs(r1.cam - r0.cam) > 0.5 && near(r1.me, r0.me, 0.02) && Math.hypot(r1.pos.x - r0.pos.x, r1.pos.z - r0.pos.z) < 0.05);
  const a = await page.evaluate(() => window.koreez.aim());
  check(`${tag}: the attack direction is exactly where the crosshair points (no snapping)`, nearAngle(a.yaw, a.cameraYaw, 1e-6), JSON.stringify([a.yaw, a.cameraYaw]));
  check(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  return { ctx, page };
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
  check(`${tag}: the camera is never inside a building (nothing the camera avoids between the character and it)`, res.every((r) => r.clearTo >= r.dh - 0.06), JSON.stringify(res.map((r) => [+r.clearTo.toFixed(2), +r.dh.toFixed(2)])));
  await shot(page, `after-${tag}-by-the-wall`);
}

/** Four zombies close in on the player: turn the camera toward each in turn; the crosshair lights and the pulse hits it. */
async function surrounded(tag, ctxOpts) {
  head(`surrounded by zombies: ${tag}`);
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  check(`${tag}: a Survival room with four zombies`, await enter(page, 'Circled', surroundUrl) && (await page.evaluate(() => window.koreez.bots().length)) >= 1);
  if (!ctxOpts.hasTouch) await lockPointer(page);
  await page.evaluate(() => window.koreez.teleport(-0.25, -49.75, Math.PI / 2));
  const closeIn = await page.waitForFunction(() => { const p = window.koreez.player().position; return window.koreez.bots().filter((b) => Math.hypot(b.x - p.x, b.z - p.z) < 3.2).length >= 3; }, null, { timeout: 150000 }).then(() => true, () => false);
  check(`${tag}: at least three zombies have closed in`, closeIn);
  if (!closeIn) { await ctx.close(); return; }
  await shot(page, `after-${tag}-surrounded`);
  let lit = 0, hits = 0, tried = 0;
  for (let round = 0; round < 3; round++) {
    const ids = await page.evaluate(() => { const p = window.koreez.player().position; return window.koreez.bots().filter((b) => Math.hypot(b.x - p.x, b.z - p.z) < 3.4).map((b) => b.id); });
    for (const id of ids) {
      // Turn toward that zombie (the camera behind a character that faces it); it keeps coming, so read it again when settled.
      await page.evaluate((id) => { const k = window.koreez, p = k.player().position, b = k.bots().find((z) => z.id === id); if (b) k.camera.placeBehind(Math.atan2(b.x - p.x, b.z - p.z)); }, id);
      await sleep(900);
      const st = await page.evaluate((id) => {
        const k = window.koreez, p = k.player().position, b = k.bots().find((z) => z.id === id), a = k.aim();
        if (!b) return null;
        const d = Math.hypot(b.x - p.x, b.z - p.z), bearing = Math.atan2(b.x - p.x, b.z - p.z);
        const off = Math.abs(Math.atan2(Math.sin(bearing - a.yaw), Math.cos(bearing - a.yaw)));
        return { d, off, red: document.querySelector('.crosshair').classList.contains('xh-target') };
      }, id);
      if (!st || st.d > 3.4 || st.off > 0.35) continue; // it moved off the line while the camera turned: not a fair test of the aim
      tried++;
      if (st.red) lit++;
      await page.evaluate(() => document.querySelector('.crosshair').classList.remove('xh-hitting'));
      await sleep(700);
      await page.evaluate(() => window.koreez.swing());
      let hit = false;
      for (let i = 0; i < 14 && !hit; i++) { await sleep(80); hit = await page.evaluate(() => document.querySelector('.crosshair').classList.contains('xh-hitting')); }
      if (hit) hits++;
      if (tried === 2) await shot(page, `after-${tag}-surrounded-fight`);
    }
  }
  info(`${tag}: surrounded: ${tried} zombies faced, crosshair red ${lit}×, pulse confirmed ${hits}×`);
  check(`${tag}: surrounded: faced at least three zombies in turn`, tried >= 3, String(tried));
  check(`${tag}: the crosshair lit for every zombie in front of the character`, tried >= 3 && lit === tried, `${lit}/${tried}`);
  check(`${tag}: the pulse hit every zombie it was aimed at`, tried >= 3 && hits === tried, `${hits}/${tried}`);
  await ctx.close();
}

try {
  const desk = await composition('desktop 1280×720', { viewport: { width: 1280, height: 720 } }, 'desktop');
  await combat(desk.page, 'desktop', true);
  await nearWall(desk.page, 'desktop');
  await desk.ctx.close();

  const phone = await composition('phone held sideways 844×390', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'phone');
  await combat(phone.page, 'phone', false);
  await phone.ctx.close();
  await surrounded('desktop', { viewport: { width: 1280, height: 720 } });
  await surrounded('phone', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  // Where the zombie spawns decides whether any wall is near it: if no room so far had one, look in new rooms (a few tries).
  if (!wallSeen) {
    head('a zombie behind a wall (new rooms until one has a wall near its zombie)');
    for (let i = 0; i < 14 && !wallSeen; i++) {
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
