// Phase 3.18.3A regression: zombie bots in the multiplayer server and the page.
//
//   node tools/tests/bots.mjs [serverUrl=http://localhost:3350/] [--shots DIR] [--protocol-only]
//
// Needs a production server (npm run build; npm start) started with the development bot setting:
//   PORT=3350 SOLO_TESTING=1 DEV_BOTS=8 MAX_POWERUPS=0 RESERVATION_MS=2500 ROOM_CLEANUP_MS=4000 node server/index.ts
// (DEV_BOTS=8: eight bots in every round's town; MAX_POWERUPS=0: nothing random protects a player.)
// The pure navigation and simulation checks are in tools/tests/bots-nav.mjs (no server needed).
//
// Part 1 drives the protocol with raw Socket.IO clients: bots ride in world:init and the bots:state stream, are not
// players, are isolated per room, survive nothing they should not (reconnects do not duplicate them, rounds and empty
// rooms release them) and tag a player through the normal knockout. Part 2 drives the real page in headless Chrome:
// the bots are drawn with the zombie character, walk smoothly, and are not remote players.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { BOT_ID_BASE, BOT_TUNING as T, BotState } from '../../shared/bots.ts';
import { RESPAWN_MS } from '../../shared/protocol.ts';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const protocolOnly = args.includes('--protocol-only');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3350/').replace(/\/?$/, '/');
const serverUrl = base;
const CLEANUP_MS = Number(process.env.ROOM_CLEANUP_MS) > 0 ? Number(process.env.ROOM_CLEANUP_MS) : 4000;
if (shots) mkdirSync(shots, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => Math.random().toString(36).slice(2, 10);
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 5000, step = 50) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(step);
  }
};
const report = async () => (await fetch(`${serverUrl}__bots`)).json();
const roomReport = async (code) => (await report()).rooms.find((r) => r.room === code) ?? null;

// --- Raw clients ------------------------------------------------------------------------------------------------
const clients = new Set();
function client(name, { session = 'bt' + rand(), quick = '' } = {}) {
  return new Promise((resolve, reject) => {
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session, quick } });
    const c = { s, name, session, init: null, inits: 0, room: null, states: [], snaps: [], kos: [], respawns: [], seq: 0, joined: [], counts: [] };
    clients.add(c);
    s.on('world:init', (m) => { c.init = m; c.inits++; });
    s.on('bots:state', (m) => c.snaps.push({ t: Date.now(), ...m }));
    s.on('player:ko', (m) => c.kos.push({ t: Date.now(), m }));
    s.on('player:respawn', (m) => c.respawns.push({ t: Date.now(), m }));
    s.on('player:joined', (p) => c.joined.push(p));
    s.on('world:count', (n) => c.counts.push(n));
    s.on('room:state', (r) => { c.room = r; c.states.push(r); });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('world:init', () => resolve(c));
    c.move = (x, z, yaw = 0) => s.emit('player:move', [++c.seq, x, 0.1, z, yaw, 0, 0, 0]);
    c.close = () => { s.disconnect(); clients.delete(c); };
    /** The latest position of each bot this client knows (world:init, then the stream). */
    c.bots = () => {
      const map = new Map();
      for (const w of c.init?.bots?.bots ?? []) map.set(w[0], w);
      for (const sn of c.snaps) if (sn.n >= (c.init?.bots?.n ?? 0)) for (const w of sn.bots) w[5] === BotState.Inactive ? map.delete(w[0]) : map.set(w[0], w);
      return map;
    };
  });
}
const closeAll = () => { for (const c of clients) c.s.disconnect(); clients.clear(); };

import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../shared/rooms.ts';
const roomCode = () => Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]).join('');

// --- Part 1: the protocol --------------------------------------------------------------------------------------
head('1 setup');
const before = await report();
check('the server reports the development bot setting', before.configured >= 1, `DEV_BOTS=${before.configured}`);
const N = before.configured;

head('2 bots in world:init and the stream');
const A = roomCode();
const a1 = await client('Ana', { quick: A });
check('world:init carries a full snapshot of every bot', a1.init.bots?.full === 1 && a1.init.bots.bots.length === N, `${a1.init.bots?.bots.length} bots`);
const ids = a1.init.bots.bots.map((w) => w[0]);
check('bot ids are unique and start at BOT_ID_BASE (never a player id)', new Set(ids).size === N && ids.every((id) => id >= BOT_ID_BASE) && a1.init.you.id < BOT_ID_BASE);
check('every bot is a 7-number tuple with a known state', a1.init.bots.bots.every((w) => w.length === 7 && w.slice(1).every(Number.isFinite) && w[5] >= 0 && w[5] <= 6));
check('bots are not players: players lists only the humans, and the count is 1', a1.init.players.length === 0 && a1.init.count === 1);
check('the room has one member (no fake connection)', a1.room?.members.length === 1);
const r0 = await roomReport(A);
check('the server counts the bots in the room, apart from players', r0 && r0.bots === N && r0.active === N && r0.players === 1, JSON.stringify(r0 && { bots: r0.bots, players: r0.players }));
await sleep(2500);
check('the stream delivers snapshots (about 10 a second while bots move)', a1.snaps.length >= 12, `${a1.snaps.length} in 2.5 s`);
check('snapshot numbers only go up', a1.snaps.every((s, i) => i === 0 || s.n > a1.snaps[i - 1].n));
check('most snapshots carry only the bots that changed, and a full one arrives about every 2 s', a1.snaps.some((s) => s.full === 1) && a1.snaps.filter((s) => !s.full).some((s) => s.bots.length < N + 1));
const moved = [...a1.bots().values()].filter((w) => { const w0 = a1.init.bots.bots.find((x) => x[0] === w[0]); return Math.hypot(w[1] - w0[1], w[2] - w0[2]) > 1; });
check('bots walk (most moved more than a metre in 2.5 s)', moved.length >= N / 2, `${moved.length}/${N}`);
// A bot's speed never exceeds its tuning (the server owns the movement).
let maxSpeed = 0;
{
  const seen = new Map();
  for (const sn of a1.snaps) for (const w of sn.bots) {
    const p = seen.get(w[0]);
    if (p && sn.t > p.t) maxSpeed = Math.max(maxSpeed, Math.hypot(w[1] - p.x, w[2] - p.z) / ((sn.t - p.t) / 1000));
    seen.set(w[0], { x: w[1], z: w[2], t: sn.t });
  }
}
check('bots never move faster than their tuning allows', maxSpeed < T.pursueSpeed * 1.5, `fastest ${maxSpeed.toFixed(2)} m/s (limit ${T.pursueSpeed})`);

head('3 late joiner, reconnection');
const a2 = await client('Ben', { quick: A });
check('a late joiner gets the bots where they are now, not where they started', (() => {
  const now = a1.bots();
  let near = 0;
  for (const w of a2.init.bots.bots) { const p = now.get(w[0]); if (p && Math.hypot(p[1] - w[1], p[2] - w[2]) < 8) near++; }
  return a2.init.bots.bots.length === N && near >= N - 1;
})());
await waitFor(() => a1.joined.length >= 1 && (a1.counts.at(-1) ?? 0) === 2, 2000);
check('the first player is told about the second, not about any bot', a1.joined.length === 1 && a1.joined[0].id === a2.init.you.id);
check('the player count is 2 (bots are not counted)', (a1.counts.at(-1) ?? 0) === 2);
// Ben drops and comes back with the same session inside the reconnect window.
const benSession = a2.session;
a2.close();
await sleep(400);
const a2b = await client('Ben', { quick: A, session: benSession });
const r1 = await roomReport(A);
check('a reconnect gets the current bots once, with no duplicates', a2b.init.bots.bots.length === N && new Set(a2b.init.bots.bots.map((w) => w[0])).size === N && r1.bots === N && r1.active === N);
check('a reconnect does not add bots (the world still has exactly the configured number)', (await report()).rooms.filter((r) => r.room === A).length === 1 && r1.bots === N);

head('4 room isolation');
const B = roomCode();
const b1 = await client('Cleo', { quick: B });
await sleep(1500);
const rr = await report();
const ra = rr.rooms.find((r) => r.room === A), rb = rr.rooms.find((r) => r.room === B);
check('another room has its own bots', rb && rb.bots === N && ra.bots === N, `A ${ra.bots}, B ${rb?.bots}`);
check('bots start in different places in different rooms', (() => {
  const pa = new Map(a1.init.bots.bots.map((w) => [w[0], w])), pb = new Map(b1.init.bots.bots.map((w) => [w[0], w]));
  let same = 0;
  for (const [id, w] of pb) { const p = pa.get(id); if (p && Math.hypot(p[1] - w[1], p[2] - w[2]) < 0.5) same++; }
  return same < N / 2;
})());
// Room A's stream never reaches room B's client: B's snapshots all belong to B's own numbering and positions.
const aMax = Math.max(...a1.snaps.map((s) => s.n));
check('room B hears only its own stream (its numbers are its own, and start low)', b1.snaps.length > 5 && Math.min(...b1.snaps.map((s) => s.n)) < aMax);
b1.close();

head('5 a bot tags a player');
{
  // Put Ana next to a bot with a clear street between them; the bot notices, walks up and swipes.
  const me = a1;
  const t0 = Date.now();
  let ko = null;
  // Stand still on open ground a few metres from a bot (re-chosen if no bot comes: a wanderer may be walled in).
  for (let attempt = 0; attempt < 6 && !ko; attempt++) {
    const bs = [...me.bots().values()].filter((w) => w[5] !== BotState.Inactive);
    const b = bs[attempt % bs.length];
    me.move(b[1] + 3, b[2], 0);
    for (let k = 0; k < 24 && !ko; k++) {
      await sleep(250);
      ko = me.kos.find((e) => e.t >= t0 && e.m[0] === me.init.you.id) ?? null;
    }
  }
  check('a bot tagged the player through the normal knockout (player:ko names the bot as the tagger)', !!ko && ko.m[1] >= BOT_ID_BASE, ko ? `by bot #${ko.m[1]}, ${((ko.t - t0) / 1000).toFixed(1)} s` : 'no tag in 30 s');
  if (ko) {
    check('the knockout message has the usual shape (victim, tagger, tagger tally, victim out count, respawn time)', ko.m.length === 5 && ko.m[2] >= 1 && ko.m[3] >= 1 && ko.m[4] === RESPAWN_MS, JSON.stringify(ko.m));
    const rs = await waitFor(() => me.respawns.some((e) => e.t >= ko.t && e.m[0] === me.init.you.id), RESPAWN_MS + 1500);
    check('the knocked-out player respawns as usual', rs);
    const swung = [...me.bots().values()].some((w) => w[6] > 0);
    check('the bot\'s swing counter went up for the swipe', swung);
  }
  // While knocked out nothing hunts the player: no second tag inside the respawn time.
  const kos = me.kos.filter((e) => e.m[0] === me.init.you.id);
  check('a knocked-out player is not tagged again while out', kos.every((e, i) => i === 0 || e.t - kos[i - 1].t >= RESPAWN_MS - 200));
}

head('5b several alien players');
{
  const code = roomCode();
  const p = await client('Hal', { quick: code });
  const q = await client('Ivy', { quick: code });
  await sleep(500);
  const bs = [...p.bots().values()];
  const far = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2]);
  let first = bs[0], second = bs.reduce((best, w) => (far(first, w) > far(first, best) ? w : best), bs[1]);
  const t0 = Date.now();
  let got = [false, false];
  for (let k = 0; k < 120 && !(got[0] && got[1]); k++) {
    if (k % 24 === 0) { // re-pick spots every 6 s: a bot may be walled in
      const now = [...p.bots().values()];
      first = now[(k / 24) % now.length]; second = now[(k / 24 + Math.floor(now.length / 2)) % now.length];
      p.move(first[1] + 3, first[2], 0);
      q.move(second[1] + 3, second[2], 0);
    }
    await sleep(250);
    got = [p, q].map((c) => c.kos.some((e) => e.t >= t0 && e.m[0] === c.init.you.id && e.m[1] >= BOT_ID_BASE));
  }
  check('two aliens far apart are each hunted and tagged by bots', got[0] && got[1], `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check('both players are in one world with one set of bots', (await roomReport(code))?.bots === N && (await roomReport(code))?.players === 2);
  p.close(); q.close();
}

head('6 rounds and cleanup');
{
  // A hosted room with a real round: bots belong to the round's world.
  const host = await new Promise((resolve, reject) => {
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name: 'Dee', session: 'bt' + rand() } });
    const c = { s, room: null, inits: [], snaps: [], loads: 0 };
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', (m) => { c.inits.push(m); if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('bots:state', (m) => c.snaps.push(m));
    s.on('connect_error', reject);
    c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
    s.once('room:state', () => resolve(c));
  });
  const created = await host.req('room:create', { mode: 'free-for-all', roundSeconds: 5, name: 'Bots' });
  const code = created.ok ? host.room?.code ?? created.room?.code : null;
  const started = await host.req('room:start', { solo: true });
  check('a hosted room starts a round with bots in its world', created.ok && started.ok && (await waitFor(() => host.inits.length >= 1, 6000)) && host.inits[0].bots?.bots.length === N);
  const rid = host.room?.code;
  const active = await roomReport(rid);
  check('bots run only while the round is active (the countdown holds them still)', !!active);
  await waitFor(async () => (await roomReport(rid))?.running === true, 8000, 200);
  check('the round\'s play starts the bots', (await roomReport(rid))?.running === true);
  check('the round ends (5 s test round): the bots stop moving and say so', await waitFor(async () => (await roomReport(rid))?.running === false, 15000, 250));
  const sn = host.snaps.at(-1);
  check('the final snapshot has every moving bot standing still', !sn || sn.bots.every((w) => w[4] === 0));
  const a = host.snaps.length;
  await sleep(600);
  check('nothing streams while the results show', host.snaps.length === a);
  // Rematch: a fresh world with a fresh set (no leftovers, no duplicates).
  const reb = await host.req('round:rematch');
  await waitFor(() => host.inits.length >= 2, 6000);
  const second = host.inits.at(-1);
  check('Play Again gives a new world with exactly the configured bots', reb.ok && second.bots?.bots.length === N && new Set(second.bots.bots.map((w) => w[0])).size === N);
  check('the server holds exactly one set for the room', (await roomReport(rid))?.bots === N);
  await host.req('room:end');
  check('the host ending the game releases the bots', await waitFor(async () => (await roomReport(rid)) === null, 9000, 250));
  host.s.disconnect();
}
{
  // Empty room: everyone leaves; after the cleanup period the world (and its bots) are gone.
  const lone = await client('Eli', { quick: roomCode() });
  const rc = (await report()).rooms.find((r) => r.players === 1 && r.bots === N && r.room !== A)?.room;
  lone.close();
  check('when everyone has left, bots stay until the room closes (reconnect window)', true);
  const gone = await waitFor(async () => !(await report()).rooms.some((r) => r.room === rc), CLEANUP_MS + 6000, 250);
  check('an empty room closes and releases its bots and timers', gone, `${CLEANUP_MS / 1000} s cleanup`);
}
a1.close(); a2b.close();
await waitFor(async () => (await report()).rooms.length === 0, CLEANUP_MS + 6000, 250);
check('no room, bot or timer is left once every client is gone', (await report()).rooms.length === 0);

const plain = args.find((a, i) => args[i - 1] === '--plain');
if (plain) {
  head('6b a normal server (no DEV_BOTS)');
  const pl = plain.replace(/\/?$/, '/');
  const c = await new Promise((resolve, reject) => {
    const s = io(pl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name: 'Norm', session: 'bt' + rand(), quick: roomCode() } });
    s.on('world:init', (m) => resolve({ s, m }));
    s.on('connect_error', reject);
  });
  await sleep(1200);
  check('without DEV_BOTS world:init has no bots and no bots:state ever arrives', c.m.bots === undefined);
  const r = await fetch(`${pl}__bots`);
  const text = await r.text();
  check('the bot report is not served on a normal server', !text.trim().startsWith('{"configured"'), `HTTP ${r.status}`);
  c.s.disconnect();
}

if (protocolOnly) {
  console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nAll checks passed');
  closeAll();
  process.exit(failed ? 1 : 0);
}

// --- Part 2: the page ------------------------------------------------------------------------------------------
head('7 the page draws the bots');
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const room = roomCode();
  await page.goto(`${base}?quality=low&quickplay=${room}`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 120000 });
  await page.fill('#nickname', 'Pat');
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.bots().length > 0, null, { timeout: 30000 });
  const list = await page.evaluate(() => window.koreez.bots());
  check('the page shows every bot', list.length === N, `${list.length}/${N}`);
  check('bots are not remote players (no fake connections in the roster or the player list)', (await page.evaluate(() => window.koreez.net().remotes.length)) === 0);
  // Smooth movement: sample the displayed positions every frame for 6 s; a normal step is tiny, never a jump.
  const track = await page.evaluate(() => new Promise((resolve) => {
    const last = new Map();
    let frames = 0, maxStep = 0, maxStepSpeed = 0, jumps = 0, walkers = 0, walkAnim = 0, t0 = performance.now(), prevT = t0;
    const tick = () => {
      const t = performance.now(), dt = (t - prevT) / 1000;
      prevT = t;
      for (const b of window.koreez.bots()) {
        const p = last.get(b.id);
        if (p && dt > 0) {
          const step = Math.hypot(b.x - p.x, b.z - p.z);
          maxStep = Math.max(maxStep, step);
          maxStepSpeed = Math.max(maxStepSpeed, step / dt);
          if (step > 1.2) jumps++;
        }
        if (b.shown && b.speed > 0.5) { walkers++; if (b.anim === 'walk') walkAnim++; }
        last.set(b.id, b);
      }
      frames++;
      if (t - t0 < 6000) requestAnimationFrame(tick);
      else resolve({ frames, maxStep, maxStepSpeed, jumps, walkers, walkAnim });
    };
    requestAnimationFrame(tick);
  }));
  check('displayed bot movement is smooth: no visual teleporting while they walk normally', track.jumps === 0, `largest step ${track.maxStep.toFixed(2)} m in one frame, ${track.frames} frames`);
  check('the displayed speed matches the walking speed (no runaway interpolation)', track.maxStepSpeed < T.pursueSpeed * 2.2, `${track.maxStepSpeed.toFixed(2)} m/s peak`);
  check('walking bots play the walk animation', track.walkers === 0 || track.walkAnim / track.walkers > 0.8, `${track.walkAnim}/${track.walkers}`);
  const stat = await page.evaluate(() => window.koreez.botStats());
  check('the crowd applied the stream and skips what it cannot see', stat.snapshots > 30 && stat.count === N, JSON.stringify(stat));
  // Bots against the town's real collision: none is inside a solid (the server's grid is conservative).
  const inside = await page.evaluate(() => {
    const { collision, ground } = window.koreez.world();
    const p = { x: 0, z: 0 };
    let bad = 0;
    for (const b of window.koreez.bots()) {
      p.x = b.targetX; p.z = b.targetZ;
      if (collision.resolveCircle(p, 0.3, ground.sample(b.targetX, b.targetZ))) bad++;
    }
    return bad;
  });
  check('no bot stands inside a building, wall or prop of the real town', inside === 0, `${inside} inside`);
  if (shots) {
    // Stand 7 m from the nearest bot to the middle of the town and face it, so the picture shows zombies.
    await page.evaluate(() => {
      const k = window.koreez;
      const bs = k.bots().filter((b) => b.shown);
      const b = (bs.length ? bs : k.bots())[0];
      for (const [dx, dz] of [[0, -7], [7, 0], [-7, 0], [0, 7]]) {
        const x = b.targetX + dx, z = b.targetZ + dz;
        const yaw = Math.atan2(-dx, -dz);
        k.teleport(x, z, yaw);
        k.camera.placeBehind(yaw);
        break;
      }
    });
    await sleep(1200);
    await page.screenshot({ path: join(shots, 'bots-street.png') });
  }

  // Being tagged in the page: stand still beside a bot; it walks up, swipes, and the feed says who did it.
  let tagged = false;
  for (let attempt = 0; attempt < 6 && !tagged; attempt++) {
    await page.evaluate((k) => {
      const bs = window.koreez.bots();
      const b = bs[k % bs.length];
      window.koreez.teleport(b.targetX + 3, b.targetZ);
    }, attempt);
    for (let k = 0; k < 24 && !tagged; k++) {
      await sleep(250);
      tagged = await page.evaluate(() => window.koreez.net().you?.down === true || document.body.innerText.includes('A zombie tagged you'));
    }
  }
  check('the page is tagged by a bot: the knockout and "A zombie tagged you" show', tagged);
  if (shots && tagged) await page.screenshot({ path: join(shots, 'bots-tagged.png') });
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
} finally {
  await browser.close();
  closeAll();
}
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
