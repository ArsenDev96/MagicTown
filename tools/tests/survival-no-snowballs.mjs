// Phase 3.21: Survival has no snowballs; Free-for-All and Aliens vs. Zombies keep them.
//
//   node --disable-warning=ExperimentalWarning tools/tests/survival-no-snowballs.mjs [serverUrl=http://localhost:3360/] [--shots DIR]
//
// Needs a built page (npm run build) served by a server started with survival-ui.mjs's tuning (short waves, 50 HP zombies):
//   PORT=3360 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"soloZombies":[3,2,2,2,3],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
//   node server/index.ts
// 1 the protocol (raw clients): in a Survival room every refill and throw is refused (snowball:count 0, nothing refilled or
//   thrown, no flights in world:init); in Free-for-All and Aliens vs. Zombies the same requests still refill and throw.
// 2 the page, desktop (1280×720) and a phone held sideways (844×390, touch): no snowball count, no supply points, no refill
//   prompt or button, no throw on a click, no snowball line in the help; the Energy Pulse still defeats zombies; the health
//   bar takes the snowball count's place at the bottom centre, clear of the touch controls.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { SNOWBALL_POINTS } from '../../shared/snowball-points.ts';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const url = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3360/').replace(/\/?$/, '/');
const server = url.replace(/\/$/, '');
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(25); } };
const SPOT = SNOWBALL_POINTS[0];

// --- 1 the protocol --------------------------------------------------------------------------------------------------------
const open = (name) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'ns' + Math.random().toString(36).slice(2) } });
  const c = { s, room: null, init: null, ev: [] };
  for (const e of ['snowball:count', 'snowball:refilled', 'snowball:thrown']) s.on(e, (m) => c.ev.push([e, m]));
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => { c.init = m; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
});
const count = (c, e) => c.ev.filter((x) => x[0] === e).length;
/** A room of `mode` with `n` players, started and active; every player stands at the first supply point. */
async function game(mode, n) {
  const cs = [];
  for (let i = 0; i < n; i++) cs.push(await open(`${mode.slice(0, 3)}${i}`));
  await cs[0].req('room:create', { mode });
  await waitFor(() => cs[0].room?.code);
  for (const c of cs.slice(1)) await c.req('room:join', cs[0].room.code);
  await waitFor(() => cs.every((c) => c.room?.members.length === n));
  for (const c of cs) await c.req('room:ready', true);
  const st = await cs[0].req('room:start', {});
  const active = await waitFor(() => cs.every((c) => c.init && c.room?.round?.state === 'active'), 20000);
  cs.forEach((c, i) => c.s.emit('player:move', [1, SPOT.x + i * 0.3, SPOT.y, SPOT.z, 0, 0, 0, 0]));
  await sleep(300);
  return { cs, ok: st.ok && active };
}

const sv = await game('survival', 1);
const [S] = sv.cs;
check('a solo Survival match starts', sv.ok);
check('world:init: no snowballs carried, none in flight', (S.init?.you.snow ?? 0) === 0 && (S.init?.snowballs ?? []).length === 0, JSON.stringify({ snow: S.init?.you.snow, flights: S.init?.snowballs?.length }));
S.s.emit('snowball:refill', 0);
await sleep(600);
check('Survival: a refill at a supply point is refused (count 0, nothing refilled)', count(S, 'snowball:refilled') === 0 && S.ev.some((e) => e[0] === 'snowball:count' && e[1] === 0), JSON.stringify(S.ev));
S.s.emit('snowball:throw', [1, 0, 10]);
await sleep(600);
check('Survival: a throw is refused (count 0, nothing thrown)', count(S, 'snowball:thrown') === 0 && S.ev.filter((e) => e[0] === 'snowball:count').length === 2, JSON.stringify(S.ev));
S.s.disconnect();

for (const mode of ['free-for-all', 'aliens-vs-zombies']) {
  const g = await game(mode, 2);
  const [A] = g.cs;
  A.s.emit('snowball:refill', 0);
  const refilled = await waitFor(() => A.ev.some((e) => e[0] === 'snowball:refilled' && e[1][2] === 5), 2000);
  A.s.emit('snowball:throw', [1, Math.PI / 2, 8]);
  const thrown = await waitFor(() => A.ev.some((e) => e[0] === 'snowball:thrown' && e[1][8] === 4), 2000);
  check(`${mode}: snowballs unchanged (refill to 5, a throw leaves 4)`, g.ok && refilled && thrown, JSON.stringify(A.ev.map((e) => e[0])));
  for (const c of g.cs) c.s.disconnect();
}

// --- 2 the page ------------------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const LAYOUTS = [
  { tag: 'desktop 1280x720', ctx: { viewport: { width: 1280, height: 720 } } },
  { tag: 'phone 844x390', ctx: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36' } },
];
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || !e.checkVisibility()) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: innerHeight - r.bottom }; }, sel);
const hit = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const L of LAYOUTS) {
  const ctx = await browser.newContext(L.ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const touch = !!L.ctx.hasTouch;
  const tap = (sel) => (touch ? page.tap(sel) : page.click(sel));
  const SB = () => page.evaluate(() => window.koreez.snowballs());
  try {
    await page.goto(url);
    await page.waitForSelector('#nickname', { timeout: 60000 });
    await page.fill('#nickname', 'Frost');
    await page.waitForTimeout(1200);
    await tap('#play');
    await page.waitForFunction(() => window.koreez?.lobby().link === 'connected', null, { timeout: 60000 });
    await tap('.lb-card[data-mode="survival"] .lb-card-btn');
    await page.waitForSelector('#lb-create-go', { state: 'visible' });
    await tap('#lb-create-go');
    await page.waitForFunction(() => window.koreez.lobby().screen === 'room', null, { timeout: 20000 });
    await tap('#lb-ready');
    await page.waitForFunction(() => window.koreez.lobby().start.enabled, null, { timeout: 8000 });
    await tap('#lb-start');
    await page.waitForFunction(() => { const s = window.koreez.survival(); return window.koreez.lobby().playing && s.state?.phase === 'wave'; }, null, { timeout: 40000 });
    await page.addStyleTag({ content: '#esc-menu { display: none !important; }' }); // headless has no pointer lock: the pause menu stays open
    await page.waitForTimeout(2500); // past the wave banner
    const s0 = await SB();
    const help = await page.evaluate(() => ({ snow: document.getElementById('help-snow').hidden, primary: document.getElementById('help-primary').textContent }));
    check(`${L.tag}: no snowball count, no supply points, nothing carried`, !s0.enabled && !s0.suppliesShown && s0.hud === null && s0.count === 0, JSON.stringify({ enabled: s0.enabled, shown: s0.suppliesShown, hud: s0.hud, count: s0.count }));
    check(`${L.tag}: the help has no snowball line`, help.snow && !/snowball/i.test(help.primary), JSON.stringify(help));
    // At a supply point: no ring, no prompt, no refill; a click is the Energy Pulse, never a throw.
    await page.evaluate(([x, z]) => window.koreez.teleport(x, z, 0), [SPOT.x, SPOT.z]);
    await page.waitForTimeout(400);
    const s1 = await SB();
    const refilled = await page.evaluate(() => window.koreez.refill());
    const thrown = await page.evaluate(() => window.koreez.throwSnowball());
    const interact = touch ? await page.evaluate(() => { const b = document.querySelector('.tc-interact'); return b && b.checkVisibility() ? b.textContent : null; }) : null;
    check(`${L.tag}: at a supply point: nothing in reach, no prompt, refill and throw do nothing`, s1.near === -1 && !s1.prompt && refilled === false && thrown === null && !/snowball/i.test(interact ?? ''), JSON.stringify({ near: s1.near, prompt: s1.prompt, refilled, thrown, interact }));
    if (touch) {
      const primary = await page.evaluate(() => document.querySelector('.tc-primary')?.getAttribute('aria-label') ?? document.querySelector('.tc-primary')?.textContent ?? '');
      check(`${L.tag}: the attack button is the Energy Pulse, no snowball badge`, /pulse/i.test(primary) && !/throw/i.test(primary) && !(await page.evaluate(() => !!document.querySelector('.tc-primary .snowball-icon'))), primary);
    }
    // The Energy Pulse still defeats zombies.
    const d0 = (await page.evaluate(() => window.koreez.survival())).state?.defeated ?? 0;
    const end = Date.now() + 30000;
    while (Date.now() < end && ((await page.evaluate(() => window.koreez.survival())).state?.defeated ?? 0) <= d0) {
      const me = await page.evaluate(() => window.koreez.player().position);
      const list = await page.evaluate(() => window.koreez.bots());
      if (!list.length) { await page.waitForTimeout(150); continue; }
      list.sort((a, b) => Math.hypot(a.targetX - me.x, a.targetZ - me.z) - Math.hypot(b.targetX - me.x, b.targetZ - me.z));
      const z = list[0];
      const ax = me.x - z.targetX, az = me.z - z.targetZ, al = Math.hypot(ax, az) || 1;
      const x = z.targetX + (ax / al) * 1.1, zz = z.targetZ + (az / al) * 1.1;
      await page.evaluate(([x, z, yaw]) => { window.koreez.teleport(x, z, yaw); window.koreez.swing(); }, [x, zz, Math.atan2(z.targetX - x, z.targetZ - zz)]);
      await page.waitForTimeout(720);
    }
    const sAfter = await page.evaluate(() => window.koreez.survival());
    check(`${L.tag}: the Energy Pulse defeats a zombie`, (sAfter.state?.defeated ?? 0) > d0, `defeated ${d0} → ${sAfter.state?.defeated}`);
    // The health bar: bottom centre, where the snowball count is in the other modes, clear of everything else.
    const health = await rect(page, '.sv-health');
    const others = touch ? { joystick: await rect(page, '.tc-stick'), actions: await rect(page, '.tc-actions'), toast: await rect(page, '.snow-toast') } : { hint: await rect(page, '.lock-hint'), kit: await rect(page, '#kit'), abilities: await rect(page, '#abilities') };
    const clash = Object.entries(others).filter(([, r]) => hit(health, r)).map(([k]) => k);
    const centred = health && Math.abs(health.x + health.w / 2 - L.ctx.viewport.width / 2) < 2;
    check(`${L.tag}: the health bar sits at the bottom centre (${touch ? '10' : '52'} px up), overlapping nothing`, !!health && centred && Math.abs(health.b - (touch ? 10 : 52)) < 3 && clash.length === 0, JSON.stringify({ health, clash }));
    if (shots) await page.screenshot({ path: join(shots, `survival-${touch ? 'phone-844x390' : 'desktop-1280x720'}.png`) });
    check(`${L.tag}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${L.tag}: the walk-through finished`, false, String(e).split('\n')[0]);
  }
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
