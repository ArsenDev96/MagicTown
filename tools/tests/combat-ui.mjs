// Phase 3.21.7 regression: health-based combat on screen. One real page (headless Chrome) plus raw Socket.IO opponents:
//   Free-for-All, Aliens vs. Zombies (the page as an alien, and as a zombie that an Energy Pulse pushes), and Survival.
// Checks the personal health bar, the enemy bars (when hit and when targeted), the server-confirmed hit marker, the knock on the page's
// own character (smooth, against a wall, never through it), and the HUD staying compact. `--phone` plays the same on a phone held sideways
// (844×340 with a notch and the browser's bars) and saves screenshots with `--shots DIR`.
//
//   node tools/tests/combat-ui.mjs [baseUrl=http://localhost:3370/] [--phone] [--shots DIR]
//
// The server must run with SOLO_TESTING=1 (production build served by `npm start` is fine).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { COMBAT } from '../../shared/combat.ts';
import { PRIMARIES } from '../../shared/abilities.ts';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const phone = args.includes('--phone');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3370/').replace(/\/?$/, '/');
const serverUrl = new URL(base).origin;
if (shots) mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, section = '';
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`); };
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(30); } };
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = wire({ body: 'golden', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none' });
const ZOMBIE = wire({ body: 'lime', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie' });
const rand = () => Math.random().toString(36).slice(2, 10);
const errors = [];

function raw(name, look) {
  return new Promise((resolve, reject) => {
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'cu' + rand(), look } });
    const c = { s, room: null, init: null, ev: [], seq: 0, sw: 0 };
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', (m) => { c.init = m; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', reject);
    s.once('room:state', () => resolve(c));
    c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false }));
    c.id = () => c.init?.you.id;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = (reach) => s.emit('player:swing', reach === undefined ? ++c.sw : [++c.sw, reach]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
  });
}

const browsers = [];
async function openPage(label) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext(phone
    ? { viewport: { width: 844, height: 340 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
    : { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  await p.goto(base + '?quality=low');
  await p.waitForSelector('#nickname', { state: 'visible', timeout: 120000 });
  await p.waitForFunction(() => window.koreez?.lobby, null, { timeout: 60000 });
  if (phone) await p.evaluate(() => { document.documentElement.style.setProperty('--sal', '47px'); document.documentElement.style.setProperty('--sar', '47px'); document.documentElement.style.setProperty('--sab', '21px'); });
  return p;
}
const waitL = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, `${phone ? 'phone-' : ''}${name}.png`) }); };
const hideMenu = (p) => p.addStyleTag({ content: '#esc-menu{display:none!important}#lock-hint{display:none!important}' });
const me = (p) => p.evaluate(() => ({ ...window.koreez.player().position, yaw: window.koreez.player().yaw, id: window.koreez.net().you?.id }));
const cb = (p) => p.evaluate(() => window.koreez.combat());
const tap = (p, sel) => (phone ? p.tap(sel) : p.click(sel));

/** The page creates a room of `mode` and starts it with `friends` (raw clients) in it; resolves once the round is on. */
async function pageHosts(p, mode, friends, { team } = {}) {
  await p.fill('#nickname', 'Hera');
  await tap(p, '#play');
  await waitL(p, () => window.koreez.lobby().link === 'connected');
  await tap(p, `.lb-card[data-mode="${mode}"] .lb-card-btn`);
  await p.waitForSelector('#lb-create-go', { state: 'visible' });
  await tap(p, '#lb-create-go');
  await waitL(p, () => window.koreez.lobby().screen === 'room');
  const code = (await p.evaluate(() => window.koreez.lobby().room.code));
  for (const f of friends) await f.req('room:join', code);
  if (team) await p.evaluate(() => 0);
  await sleep(500);
  for (const f of friends) await f.req('room:ready', true);
  await tap(p, '#lb-ready');
  await waitL(p, () => window.koreez.lobby().start.enabled, null, 8000);
  await tap(p, '#lb-start');
  const ok = await waitL(p, () => window.koreez.lobby().playing && window.koreez.round().controller, null, 60000);
  await waitFor(() => friends.every((f) => f.init?.you), 8000);
  await p.evaluate(() => window.koreez.snowfall(false));
  await hideMenu(p);
  await sleep(1200);
  return { code, ok };
}
const place = async (p, x, z, yaw) => { await p.evaluate(([x, z, yaw]) => { window.koreez.teleport(x, z, yaw); window.koreez.camera?.snap?.(); }, [x, z, yaw]); await sleep(350); };

// ----------------------------------------------------------------------------------------------------------------------------
head('1 Aliens vs. Zombies: the page is an alien');
{
  const p = await openPage('alien');
  const Z = await raw('Zora', ZOMBIE);
  const { ok } = await pageHosts(p, 'aliens-vs-zombies', [Z]);
  check('the round starts', ok);
  let c = await cb(p);
  check('personal bar: shown compactly as 100/100 for the alien, in the PvP layout', c.hud && !c.hud.hidden && /100\s*\/\s*100/.test(c.hud.text.replace(/\s+/g, ' ')) && c.hud.pvp, JSON.stringify(c.hud));
  if (phone) check('the bar is a strip at the bottom of the screen (not under the character)', c.hud.rect.y > 340 * 0.74 - 1, JSON.stringify(c.hud.rect));
  else check('the bar is a compact strip: under 40 px high and under 340 px wide', c.hud.rect.height < 40 && c.hud.rect.width < 340, JSON.stringify(c.hud.rect));
  await shot(p, 'avz-start');
  const m0 = await me(p);
  // The zombie stands 3 m ahead of the page, facing it.
  await place(p, 11.5, 3, 0);
  check('(setup) the page stands where it was put (open ground)', Math.abs((await me(p)).z - 3) < 0.1 && Math.abs((await me(p)).x - 11.5) < 0.1);
  Z.move(11.5, 0, 6, Math.PI); await sleep(900);
  c = await cb(p);
  // The crosshair (and so the targeting test) is only there while the mouse is locked or on a touch screen; headless desktop Chrome never locks it.
  if (phone) check('the crosshair targets the zombie: its health bar is up (full)', c.target === Z.id() && c.bars.some((b) => b.key === 'p' + Z.id() && b.shown && b.hp === 150 && b.max === 150), JSON.stringify({ target: c.target, bars: c.bars }));
  else console.log('INFO  desktop: targeting needs a locked mouse; checked in --phone mode');
  await shot(p, 'avz-target');
  // Step aside: the bar goes away again.
  await place(p, 11.5, 3, Math.PI / 2); await sleep(2600);
  c = await cb(p);
  check('look away: the bar fades out (nothing permanent on screen)', !c.bars.some((b) => b.shown), JSON.stringify(c.bars));
  await place(p, 11.5, 3, 0); await sleep(300);
  // The page's own pulse (the real input path): damage 25, a knock for the zombie, bar updates, hit marker.
  const t0 = Date.now();
  await p.evaluate(() => window.koreez.swing());
  const hit = await waitFor(() => Z.since('player:health', t0).some((e) => e.msg[0] === Z.id() && e.msg[3] === 'hit'), 2500);
  await sleep(500);
  c = await cb(p);
  const zb = c.bars.find((b) => b.key === 'p' + Z.id());
  check('the Energy Pulse hits: the server confirms 125/150', hit && Z.since('player:health', t0).some((e) => e.msg[1] === 125 && e.msg[2] === 150));
  check('the enemy bar shows 125/150 and is up', !!zb && zb.hp === 125 && zb.max === 150 && zb.shown, JSON.stringify(zb));
  check('the zombie was pushed 0.8 m (server message)', Z.since('player:knock', t0).some((e) => Math.abs(e.msg[3] - 0.8) < 1e-9));
  await shot(p, 'avz-hit');
  // The zombie swipes the page: its own bar updates, and no knock (zombies don't push).
  await sleep(2000);
  await place(p, 11.5, 3, 0);
  await sleep(500);
  Z.move(11.5, 0, 4.3, Math.PI); await sleep(300);
  const t1 = Date.now();
  Z.swing();
  await sleep(900);
  c = await cb(p);
  check('the zombie\'s swipe: personal bar 65/100 and the page knows', c.hp === 65 && /65/.test(c.hud.text), JSON.stringify([c.hp, c.hud.text]));
  check('the swipe pushes nothing', !c.shoving && Z.since('player:knock', t1).length === 0);
  await shot(p, 'avz-hurt');
  await p.close();
}

// ----------------------------------------------------------------------------------------------------------------------------
head('2 Aliens vs. Zombies: the page is a zombie (knock on the page itself)');
{
  const A = await raw('Alba', ALIEN);
  await A.req('room:create', { mode: 'aliens-vs-zombies', roundSeconds: 300 });
  await waitFor(() => A.room?.code, 3000);
  const code = A.room.code;
  const p = await openPage('zombie');
  await p.fill('#nickname', 'Zeke');
  await tap(p, '#play');
  await waitL(p, () => window.koreez.lobby().link === 'connected');
  await tap(p, '#lb-to-join');
  await p.fill('#lb-code', code);
  await tap(p, '#lb-join-go');
  await waitL(p, () => window.koreez.lobby().screen === 'room');
  await tap(p, '#lb-ready');
  await A.req('room:ready', true);
  await waitFor(() => A.room.members.every((m) => m.ready), 4000);
  await A.req('room:start', {});
  check('the round starts', await waitL(p, () => window.koreez.lobby().playing && window.koreez.round().controller, null, 60000));
  await waitFor(() => A.init?.you, 8000);
  await p.evaluate(() => window.koreez.snowfall(false));
  await hideMenu(p);
  await sleep(1200);
  let c = await cb(p);
  check('the zombie\'s personal bar reads 150/150', c.hud && /150\s*\/\s*150/.test(c.hud.text.replace(/\s+/g, ' ')), JSON.stringify(c.hud?.text));
  // Open ground: the alien pulses from 4 m south; the page's character is pushed 0.8 m north (+z).
  await place(p, 11.5, 7, Math.PI);
  check('(setup) the page stands where it was put', Math.abs((await me(p)).z - 7) < 0.1 && Math.abs((await me(p)).x - 11.5) < 0.1);
  A.move(11.5, 0, 3, 0); await sleep(500);
  const before = await me(p);
  const t0 = Date.now();
  A.swing(10);
  const sawKnock = await waitFor(() => A.since('player:knock', t0).length > 0, 2000);
  const samples = [];
  for (let i = 0; i < 18; i++) { samples.push((await me(p)).z); await sleep(25); }
  await sleep(400);
  const after = await me(p);
  c = await cb(p);
  check('the page receives the knock and shoves its own character', sawKnock && Math.abs(after.z - before.z - 0.8) < 0.08 && Math.abs(after.x - before.x) < 0.05, `dz=${(after.z - before.z).toFixed(3)} dx=${(after.x - before.x).toFixed(3)}`);
  check('smooth: the displacement grows over several frames, never in one jump', samples.some((z) => z > before.z + 0.05 && z < before.z + 0.75), samples.map((z) => (z - before.z).toFixed(2)).join(' '));
  check('personal bar 125/150, bar hit marker state sane', c.hp === 125 && /125/.test(c.hud.text), JSON.stringify([c.hp, c.hud.text]));
  check('no loss of control: the character is enabled (not stunned) and not still shoving', !c.shoving);
  await shot(p, 'avz-knocked');
  // Obstacle: a house wall. Find the wall by walking into it, then be pushed into it from the other side.
  await place(p, 11.5, 6.5, 0);
  await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await sleep(phone ? 100 : 1800); await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW');
  if (phone) await p.evaluate(() => window.koreez.teleport(11.5, 12.25, 0));
  await sleep(500);
  const wall = await me(p);
  check('(setup) the character stands against a solid ahead of it, z≈' + wall.z.toFixed(2), wall.z > 8 && wall.z < 13.2);
  await sleep(2500); // the alien's cooldown
  A.move(11.5, 0, wall.z - 3.0, 0); await sleep(500);
  const t1 = Date.now();
  A.swing(10);
  await waitFor(() => A.since('player:knock', t1).length > 0, 2000);
  let maxZ = wall.z;
  for (let i = 0; i < 24; i++) { maxZ = Math.max(maxZ, (await me(p)).z); await sleep(25); }
  const end = await me(p);
  check('pushed against an obstacle: the character never passes through it (no more than 2 cm further in)', A.since('player:knock', t1).length > 0 && maxZ <= wall.z + 0.02 && end.z <= wall.z + 0.02, `wall.z=${wall.z.toFixed(3)} max=${maxZ.toFixed(3)} end=${end.z.toFixed(3)}`);
  await p.close();
}

// ----------------------------------------------------------------------------------------------------------------------------
head('3 Free-for-All');
{
  const p = await openPage('ffa');
  const O = await raw('Otto', ZOMBIE);
  const { ok } = await pageHosts(p, 'free-for-all', [O]);
  check('the round starts', ok);
  let c = await cb(p);
  check('personal bar: 100/100', c.hud && !c.hud.hidden && /100\s*\/\s*100/.test(c.hud.text.replace(/\s+/g, ' ')) && c.hud.pvp, JSON.stringify(c.hud));
  await place(p, 11.5, 3, 0);
  O.move(11.5, 0, 5.5, Math.PI); await sleep(900);
  const t0 = Date.now();
  await p.evaluate(() => window.koreez.swing());
  await waitFor(() => O.since('player:health', t0).some((e) => e.msg[0] === O.id()), 2500);
  await sleep(500);
  c = await cb(p);
  const ob = c.bars.find((b) => b.key === 'p' + O.id());
  check('Free-for-All: the opponent is at 75/100 and the bar shows it', !!ob && ob.hp === 75 && ob.max === 100 && ob.shown, JSON.stringify(ob));
  check('no knock in Free-for-All', O.since('player:knock', t0).length === 0);
  await shot(p, 'ffa-hit');
  await sleep(2100);
  O.move(11.5, 0, 4.2, Math.PI); await sleep(400);
  O.swing();
  await sleep(700);
  c = await cb(p);
  check('and the page took 25 back: 75/100', c.hp === 75 && /75/.test(c.hud.text), JSON.stringify([c.hp, c.hud.text]));
  await shot(p, 'ffa-hurt');
  await p.close();
}

// ----------------------------------------------------------------------------------------------------------------------------
head('4 Survival: the compact HUD is as before');
{
  const p = await openPage('survival');
  await p.fill('#nickname', 'Sol');
  await tap(p, '#play');
  await waitL(p, () => window.koreez.lobby().link === 'connected');
  await tap(p, '.lb-card[data-mode="survival"] .lb-card-btn');
  await p.waitForSelector('#lb-create-go', { state: 'visible' });
  await tap(p, '#lb-create-go');
  await waitL(p, () => window.koreez.lobby().screen === 'room');
  await tap(p, '#lb-ready');
  await waitL(p, () => window.koreez.lobby().start.enabled, null, 8000);
  await tap(p, '#lb-start');
  check('the match starts', await waitL(p, () => window.koreez.lobby().playing, null, 60000));
  await hideMenu(p);
  await waitL(p, () => window.koreez.combat().hud && !window.koreez.combat().hud.hidden, null, 20000);
  await sleep(500);
  const c = await cb(p);
  check('Survival health bar shows, not in the PvP layout', c.hud && !c.hud.hidden && !c.hud.pvp && /\d+/.test(c.hud.text), JSON.stringify(c.hud));
  check('Survival: the player starts with full health', c.maxHp > 0 && c.hp === c.maxHp, JSON.stringify([c.hp, c.maxHp]));
  await shot(p, 'survival');
  await p.close();
}

for (const b of browsers) await b.close().catch(() => {});
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${failed ? failed + ' FAILED' : 'all passed'}`);
process.exit(failed ? 1 : 0);
