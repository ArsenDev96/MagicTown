// Phase 3.18.3A review: two real browser pages and a raw host in one room with 20 zombie bots.
//
//   node tools/tests/bots-multi.mjs [serverUrl=http://localhost:3350/]
//
// Needs a production server (npm run build; npm start) with the development bot setting:
//   PORT=3350 SOLO_TESTING=1 DEV_BOTS=20 MAX_POWERUPS=0 RESERVATION_MS=2500 ROOM_CLEANUP_MS=4000 node server/index.ts
// (The population is read from the server's own report, so DEV_BOTS=16 or 24 work too.)
//
// One raw Socket.IO client hosts the quick-play room; two pages (one Chrome each: a second page in the same Chrome
// stalls on weak GPUs) enter it. Checked: both pages show the same bots in the same places, they move smoothly on both,
// the server holds one set of bots for three members, a reloaded page and a page that joins late get the same bots
// without duplicating them, and when the host ends the round the bots leave both pages and the server.
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { BOT_ID_BASE, BotState } from '../../shared/bots.ts';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../shared/rooms.ts';

const args = process.argv.slice(2);
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3350/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 5000, step = 100) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(step);
  }
};
const report = async () => (await fetch(`${base}__bots`)).json();
const roomReport = async (code) => (await report()).rooms.find((r) => r.room === code) ?? null;
const code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]).join('');

// --- The raw host ---------------------------------------------------------------------------------------------
const host = await new Promise((resolve, reject) => {
  const s = io(base, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name: 'Hosty', session: 'bm' + Math.random().toString(36).slice(2, 9), quick: code } });
  const c = { s, init: null, snaps: [], room: null };
  s.on('room:state', (r) => { c.room = r; });
  s.on('bots:state', (m) => c.snaps.push(m));
  s.on('connect_error', reject);
  s.once('world:init', (m) => { c.init = m; resolve(c); });
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  /** The newest position of each bot as the stream and world:init gave it. */
  c.bots = () => {
    const map = new Map();
    for (const w of c.init.bots?.bots ?? []) map.set(w[0], w);
    for (const sn of c.snaps) if (sn.n >= (c.init.bots?.n ?? 0)) for (const w of sn.bots) w[5] === BotState.Inactive ? map.delete(w[0]) : map.set(w[0], w);
    return map;
  };
});
const N = host.init.bots?.bots.length ?? 0;

// --- The pages --------------------------------------------------------------------------------------------------
const browsers = [];
const pages = [];
async function openPage(name) {
  const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
  browsers.push(browser);
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 } });
  const page = await ctx.newPage();
  const p = { name, browser, page, errors: [] };
  page.on('pageerror', (e) => p.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') p.errors.push(`console: ${m.text()}`); });
  await page.goto(`${base}?quality=low&quickplay=${code}`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 120000 });
  await page.fill('#nickname', name);
  await page.click('#play');
  pages.push(p);
  return p;
}
const botsOf = (p) => p.page.evaluate(() => window.koreez.bots());
const shownCount = (p) => p.page.evaluate(() => window.koreez.bots().length);

head('1 three members, one set of bots');
check('the host\'s world:init lists the configured bots', N >= 4, `${N} bots`);
const [P1, P2] = [await openPage('Pat'), await openPage('Quin')];
check('page 1 shows every bot', await waitFor(async () => (await shownCount(P1)) === N, 20000), `${await shownCount(P1)}/${N}`);
check('page 2 shows every bot', await waitFor(async () => (await shownCount(P2)) === N, 20000), `${await shownCount(P2)}/${N}`);
let rr = await roomReport(code);
check('the server holds one set of bots for the three members', rr && rr.bots === N && rr.active === N && rr.players === 3, JSON.stringify(rr && { bots: rr.bots, players: rr.players }));
const ids1 = (await botsOf(P1)).map((b) => b.id).sort((a, b) => a - b).join();
const ids2 = (await botsOf(P2)).map((b) => b.id).sort((a, b) => a - b).join();
check('both pages show the same bot ids, all from BOT_ID_BASE up', ids1 === ids2 && ids1.split(',').every((id) => Number(id) >= BOT_ID_BASE));
const remotes = await Promise.all([P1, P2].map((p) => p.page.evaluate(() => window.koreez.net().remotes.length)));
check('bots are not remote players: each page sees only the two other humans', remotes.every((n) => n === 2), remotes.join('/'));

head('2 both pages see the same bots in the same places');
{
  // Compare the newest server position each page holds, sampled together; the pages and the host's raw stream must agree to within a tick or two of walking.
  const worst = [];
  const mean = [];
  for (let k = 0; k < 10; k++) {
    await sleep(500);
    const [b1, b2] = await Promise.all([botsOf(P1), botsOf(P2)]);
    const h = host.bots();
    const m2 = new Map(b2.map((b) => [b.id, b]));
    let w = 0, sum = 0, n = 0, stateDiff = 0;
    for (const a of b1) {
      const b = m2.get(a.id);
      if (!b) { w = 99; continue; }
      const d = Math.hypot(a.targetX - b.targetX, a.targetZ - b.targetZ);
      w = Math.max(w, d); sum += d; n++;
      if (a.state !== b.state) stateDiff++;
      const hw = h.get(a.id);
      if (hw) w = Math.max(w, Math.hypot(a.targetX - hw[1], a.targetZ - hw[2]) > 1.5 ? 98 : 0);
    }
    worst.push(w); mean.push(n ? sum / n : 99);
  }
  const maxWorst = Math.max(...worst), avg = mean.reduce((a, b) => a + b, 0) / mean.length;
  check('no bot is more than 1.2 m apart between the two pages (and 1.5 m from the host\'s stream)', maxWorst < 1.2, `worst ${maxWorst.toFixed(2)} m, mean ${avg.toFixed(2)} m over 10 samples`);
  check('on average they agree to within a few decimetres', avg < 0.4, `${avg.toFixed(2)} m`);
}

head('3 smooth movement on both pages');
{
  const track = (p) => p.page.evaluate(() => new Promise((resolve) => {
    const last = new Map();
    let maxStep = 0, frames = 0, jumps = 0, peak = 0, travel = 0;
    const t0 = performance.now();
    let prev = t0;
    const tick = (t) => {
      const dt = (t - prev) / 1000; prev = t;
      for (const b of window.koreez.bots()) {
        const o = last.get(b.id);
        if (o && dt > 0 && dt < 0.2) {
          const step = Math.hypot(b.x - o.x, b.z - o.z);
          maxStep = Math.max(maxStep, step);
          travel += step;
          peak = Math.max(peak, step / dt);
          if (step > 0.5) jumps++;
        }
        last.set(b.id, b);
      }
      frames++;
      if (t - t0 < 6000) requestAnimationFrame(tick); else resolve({ frames, maxStep, jumps, peak, travel });
    };
    requestAnimationFrame(tick);
  }));
  const [t1, t2] = await Promise.all([track(P1), track(P2)]);
  for (const [p, t] of [[P1, t1], [P2, t2]]) {
    check(`${p.name}: the bots really walked during the window (the checks above are not vacuous)`, t.travel > 10, `${t.travel.toFixed(1)} m walked in total by ${N} bots`);
    check(`${p.name}: no bot jumps while walking`, t.jumps === 0, `largest step ${t.maxStep.toFixed(2)} m in one frame, ${t.frames} frames`);
  }
}

head('4 a reloaded page and a late page');
{
  await P2.page.reload();
  await P2.page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 120000 });
  await P2.page.fill('#nickname', 'Quin');
  await P2.page.click('#play');
  check('the reloaded page shows exactly the configured bots again', await waitFor(async () => (await shownCount(P2)) === N, 20000), `${await shownCount(P2)}/${N}`);
  await sleep(1200);
  rr = await roomReport(code);
  check('the server still holds one set (a reconnect does not add bots)', rr && rr.bots === N && rr.active === N, JSON.stringify(rr && { bots: rr.bots, active: rr.active, players: rr.players }));
  const P3 = await openPage('Rae');
  check('a page that joins late gets every bot at once', await waitFor(async () => (await shownCount(P3)) === N, 20000), `${await shownCount(P3)}/${N}`);
  const [b1, b3] = await Promise.all([botsOf(P1), botsOf(P3)]);
  const m3 = new Map(b3.map((b) => [b.id, b]));
  const worst = Math.max(...b1.map((a) => { const b = m3.get(a.id); return b ? Math.hypot(a.targetX - b.targetX, a.targetZ - b.targetZ) : 99; }));
  check('and they match the first page\'s', worst < 1.5, `worst ${worst.toFixed(2)} m`);
  rr = await roomReport(code);
  check('still one set on the server with the late page in', rr && rr.bots === N, JSON.stringify(rr && { bots: rr.bots, players: rr.players }));
}

head('5 the round ends: the bots go from the pages and the server');
{
  const ended = await host.req('room:end');
  check('the host can end the room\'s game', ended.ok, JSON.stringify(ended));
  const gone = await waitFor(async () => (await roomReport(code)) === null, 15000, 250);
  check('the server released the room\'s bots', gone);
  const counts = await Promise.all(pages.map((p) => shownCount(p)));
  check('no page still shows a bot', counts.every((n) => n === 0), counts.join('/'));
}

head('6 pages');
for (const p of pages) check(`${p.name}: no page errors`, p.errors.length === 0, p.errors.slice(0, 3).join(' | '));

host.s.disconnect();
for (const b of browsers) await b.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
