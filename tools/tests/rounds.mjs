// Phase 3.15 regression: Free-for-All timed rounds (countdown, timer, results, rematch).
//
//   node tools/tests/rounds.mjs [baseUrl] [serverUrl] [--shots DIR]
//
// baseUrl defaults to http://localhost:5173/ (the dev server; its Socket.IO server is then
// http://127.0.0.1:3001). Against a production server (`npm start`) pass its URL once, e.g.
// http://localhost:3000/. --shots saves the round screenshots into DIR.
//
// Needs a server with SOLO_TESTING=1 (on by default with `npm run dev`): the suite starts rooms
// alone and uses the short test round lengths (5, 10, 20 and 40 s) that only such servers accept.
// Production lengths (1–15 min) are checked by their exact timestamps, not by waiting them out.
// ROOM_CLEANUP_MS: give the server and this suite the same value (e.g. 4000) for the closed-room check.
//
// Part 1 drives the protocol with raw Socket.IO clients; part 2 checks timer and resource cleanup
// in-process (the server's own Lobby and Round classes, with fake sockets); part 3 drives the real
// UI in headless Chrome, one browser per page (a second page in the same Chrome stalls on weak GPUs).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { parseRoomSettings, defaultRoomSettings } from '../../shared/rooms.ts';
import { ROUND_COUNTDOWN_MS, ROUND_DURATIONS, ROUND_LOAD_TIMEOUT_MS, ROUND_RETURN_MS, ROUND_TEST_DURATIONS, rankByScore } from '../../shared/rounds.ts';
import { SNOWBALL_POINTS } from '../../shared/snowball-points.ts';
import { SNOWMAN_SPOTS } from '../../shared/snowmen.ts';
import { RESPAWN_MS, SPAWN_PROTECTION_MS } from '../../shared/protocol.ts';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const base = args[0] ?? 'http://localhost:5173/';
const serverUrl = args[1] ?? (base.includes(':5173') ? 'http://127.0.0.1:3001' : base);
const CLEANUP_MS = Number(process.env.ROOM_CLEANUP_MS) > 0 ? Number(process.env.ROOM_CLEANUP_MS) : 60_000;
const quality = shots ? 'medium' : 'low';
if (shots) mkdirSync(shots, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => {
  section = n;
  console.log(`\n--- ${n}`);
};
const errors = [];
const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(15);
  }
};
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = (body = 'golden', extra = {}) => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none', ...extra });
const ZOMBIE = (body = 'lime', extra = {}) => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie', ...extra });
const rand = () => Math.random().toString(36).slice(2, 12);
/** Swings closer together than the server's cooldown are ignored. */
const SWING_GAP = 260;

// --- Raw clients -----------------------------------------------------------------------------

const clients = new Set();
/**
 * A Socket.IO page without the UI. Resolves after its first room state. Like a page, it reports
 * each round's world as loaded when world:init arrives (`load: false`: a page that never finishes).
 */
function client(name, { session = 'rt' + rand(), look, load = true } = {}) {
  return new Promise((resolve, reject) => {
    const auth = { name, session };
    if (look) auth.look = look;
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
    const c = { s, name, session, room: undefined, states: [], log: [], ev: [], errors: [], init: null, inits: 0, seq: 0, swings: 0, throws: 0, load };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => {
      c.room = r;
      c.states.push(r);
      if (r?.round) c.log.push({ t: Date.now(), r: r.round });
    });
    s.on('room:error', (e) => c.errors.push(e));
    s.on('world:init', (m) => {
      c.init = m;
      c.inits++;
      if (c.load && c.room?.round) s.emit('round:loaded', c.room.round.id);
    });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    c.req = async (ev, ...a) => {
      const n = c.states.length;
      const r = await s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
      if (r.ok) await waitFor(() => c.states.length > n, 600);
      return r;
    };
    c.count = (ev, since = 0) => c.ev.filter((e) => e.ev === ev && e.t >= since).length;
    c.round = () => c.room?.round ?? null;
    c.me = () => c.room?.members.find((m) => m.id === c.room.you) ?? null;
    c.state = (st, ms = 8000) => waitFor(() => c.room?.round?.state === st, ms);
    /** Local time the first state `st` of round `id` arrived. */
    c.arrived = (id, st) => c.log.find((e) => e.r.id === id && e.r.state === st)?.t ?? null;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = () => s.emit('player:swing', ++c.swings);
    c.throw = (yaw, stop) => s.emit('snowball:throw', [++c.throws, yaw, stop]);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
/** A room of raw clients, everyone ready; the first one hosts. Returns [host, ...guests]. */
async function room(names, settings = {}) {
  const cs = await Promise.all(names.map((n, i) => client(n, { look: i % 2 ? ZOMBIE() : ALIEN() })));
  const [h, ...g] = cs;
  await h.req('room:create', settings);
  for (const x of g) await x.req('room:join', h.room.code);
  for (const x of cs) await x.req('room:ready', true);
  return cs;
}
/** Starts `h`'s room (solo if alone) and waits for the round to be active for everyone in `all`. */
async function play(h, all = [h]) {
  const r = await h.req('room:start', all.length === 1 ? { solo: true } : {});
  const ok = r.ok && (await waitFor(() => all.every((c) => c.room?.round?.state === 'active'), 6000 + 1500));
  return ok ? h.round() : null;
}
/** Puts `a` 1 m behind `v`, both facing +z, so a swing from `a` tags `v`. */
async function lineUp(a, v, x, z) {
  a.move(x, 0, z, 0);
  v.move(x, 0, z + 1, 0);
  await sleep(150);
}
/** `a` tags `v` (they must be lined up); resolves with the player:ko seen by `a`, or null. */
async function tag(a, v) {
  const t0 = Date.now();
  a.swing();
  const ok = await waitFor(() => a.ev.some((e) => e.ev === 'player:ko' && e.t >= t0 && e.msg[0] === v.init.you.id), 1500);
  return ok ? a.ev.find((e) => e.ev === 'player:ko' && e.t >= t0).msg : null;
}
const until = (serverTime) => sleep(Math.max(0, serverTime - Date.now())); // the test runs on the server's machine

// =============================================================================================
// Part 1: protocol
// =============================================================================================

head('0 server');
{
  const probe = await client('Probe');
  await probe.req('room:create', {});
  const solo = probe.room.soloTesting;
  check('the server runs with SOLO_TESTING (needed by this suite)', solo === true);
  probe.close();
  if (!solo) {
    console.log('\nStart the server with SOLO_TESTING=1 (npm run dev turns it on).');
    process.exit(1);
  }
}

head('1 round durations');
{
  check('the host can choose 1, 3, 5, 10, 15 minutes or unlimited', JSON.stringify(ROUND_DURATIONS) === JSON.stringify([60, 180, 300, 600, 900, 0]));
  check('5 minutes by default', defaultRoomSettings().roundSeconds === 300);
  const prodRefusesTest = ROUND_TEST_DURATIONS.every((s) => !parseRoomSettings({ roundSeconds: s }, defaultRoomSettings(), 0, false).ok);
  const prodRefusesOther = [240, 7, 45, -60, 1e9, '300', null].every((s) => !parseRoomSettings({ roundSeconds: s }, defaultRoomSettings(), 0, false).ok);
  check('a production server refuses the test lengths and anything off the list', prodRefusesTest && prodRefusesOther);
  // Every production length, played for real at the same time in six rooms: the timer is exactly its length.
  const rooms = await Promise.all(ROUND_DURATIONS.map(async (d) => {
    const c = await client(`Len ${d || 'inf'}`);
    const r = await c.req('room:create', { roundSeconds: d });
    return { d, c, created: r.ok && c.room.roundSeconds === d };
  }));
  check('each length accepted and shown in the room', rooms.every((x) => x.created), rooms.map((x) => `${x.d}:${x.created}`).join(' '));
  const started = await Promise.all(rooms.map((x) => play(x.c)));
  const exact = rooms.map((x, i) => {
    const r = started[i];
    return r && r.seconds === x.d && (x.d === 0 ? r.endsAt === 0 : r.endsAt - r.goAt === x.d * 1000);
  });
  check('every length runs with server timestamps exactly that long (unlimited: no end)', exact.every(Boolean), rooms.map((x, i) => `${x.d}:${started[i] ? started[i].endsAt - started[i].goAt : 'none'}`).join(' '));
  for (const x of rooms) await x.c.req('room:end');
  check('and back to the lobby', await waitFor(() => rooms.every((x) => x.c.room.phase === 'waiting'), 3000));
  for (const x of rooms) x.c.close();
  const t = await client('Tester');
  let r = await t.req('room:create', { roundSeconds: 240 });
  check('4 minutes (not on the list) refused', !r.ok && r.code === 'bad-settings', r.message);
  r = await t.req('room:create', { roundSeconds: 20 });
  check('test server: 20 s accepted', r.ok && t.room.roundSeconds === 20);
  r = await t.req('room:settings', { roundSeconds: 7 });
  check('7 s refused even here', !r.ok && r.code === 'bad-settings');
  t.close();
}

head('2 host-only settings');
let H, G;
{
  [H, G] = await room(['Hosty', 'Gina']);
  let r = await G.req('room:settings', { roundSeconds: 60 });
  check('a guest cannot change the round length', !r.ok && r.code === 'not-host' && H.room.roundSeconds === 300);
  r = await H.req('room:settings', { roundSeconds: 10 });
  check('the host can; everyone sees it', r.ok && (await waitFor(() => G.room.roundSeconds === 10)));
  r = await H.req('room:settings', { roundSeconds: 0 });
  check('unlimited too', r.ok && (await waitFor(() => G.room.roundSeconds === 0)));
  await H.req('room:settings', { roundSeconds: 10 });
  r = await G.req('round:end');
  check('a guest cannot end a round', !r.ok && r.code === 'not-host');
  r = await G.req('round:rematch');
  check('a guest cannot start a rematch', !r.ok && r.code === 'not-host');
  r = await H.req('round:end');
  check('no round to end in the lobby', !r.ok && r.code === 'wrong-phase');
}

head('3 synchronized countdown');
let R1;
{
  const r = await H.req('room:start', {});
  check('start accepted', r.ok);
  check('loading, then the countdown: the same round for both', (await H.state('countdown', 4000)) && (await G.state('countdown', 1000)));
  const h = H.round(), g = G.round();
  R1 = h;
  check('round 1, 10 s, the same start time for both pages', h.id === 1 && g.id === 1 && h.seconds === 10 && h.goAt === g.goAt && h.goAt > 0, JSON.stringify({ h: h.goAt, g: g.goAt }));
  check(`the countdown lasts ${ROUND_COUNTDOWN_MS} ms (server time)`, Math.abs(h.goAt - h.serverNow - ROUND_COUNTDOWN_MS) <= 50, `${h.goAt - h.serverNow} ms`);
  check('the loading state waited for both pages', H.log.some((e) => e.r.state === 'loading' && e.r.waitingFor === 2));
  check('everyone frozen at the spawn points: nothing ends before GO', H.round().endsAt === 0);
  R1.inits = [H.init.you, G.init.you];
}

head('4 no scoring before the round begins');
{
  // During the countdown: moves, swings, pickups, snowballs and snowmen are all ignored.
  const t0 = Date.now();
  const sp = H.init.you;
  H.move(sp.x, 0, sp.z, 0);
  G.move(sp.x, 0, sp.z + 1, 0);
  await sleep(120);
  H.swing();
  const pu = H.init.powerups[0];
  H.s.emit('powerup:collect', pu[0]);
  H.throw(0, 10);
  G.s.emit('snowman:hit', 0);
  await sleep(450);
  check('still the countdown', H.round().state === 'countdown');
  check('moves not relayed', G.count('player:moved', t0) === 0 && H.count('player:moved', t0) === 0);
  check('no swing, knockout, pickup, throw or snowman', ['player:swung', 'player:ko', 'powerup:taken', 'snowball:thrown', 'snowman:state'].every((e) => H.count(e, t0) === 0 && G.count(e, t0) === 0));
  check('GO at the planned moment for both', (await H.state('active', 4000)) && (await G.state('active', 500)));
  const a = H.arrived(1, 'active'), b = G.arrived(1, 'active');
  check('both learn of GO within 100 ms of the planned start', Math.abs(a - R1.goAt) < 100 && Math.abs(b - R1.goAt) < 100, `${a - R1.goAt} / ${b - R1.goAt} ms`);
}

head('5 accurate server-controlled timer');
{
  const r = H.round();
  check('active: ends exactly 10 s after GO', r.state === 'active' && r.endsAt - r.goAt === 10_000 && r.goAt === R1.goAt);
}

head('7a outstanding actions cancelled at the end');
let swingSentAt = 0;
{
  // Hosty stands behind Gina for a swing that is sent just before the end and would land just after it.
  await lineUp(H, G, 30, 30);
  const r = H.round();
  const n0 = H.states.length;
  await until(r.endsAt - 110);
  swingSentAt = Date.now();
  H.swing();
  check('the round ends by itself (no host action)', await H.state('results', 2000));
  check('no further room states during the round: only the transition', H.states.slice(n0).every((s) => s.round.state === 'results'), `${H.states.length - n0} states`);
}

head('6 automatic completion');
{
  const r = H.round();
  check('outcome: completed', r.outcome === 'completed');
  check('ended on time (within 100 ms of the planned end, never early)', r.endedAt >= r.endsAt && r.endedAt - r.endsAt < 100, `${r.endedAt - r.endsAt} ms`);
  check('both pages see the results', (await G.state('results', 500)) && G.round().outcome === 'completed');
  check('results arrived 10 s after GO (local clock)', Math.abs(H.arrived(1, 'results') - H.arrived(1, 'active') - 10_000) < 300, `${H.arrived(1, 'results') - H.arrived(1, 'active')} ms`);
}

head('7 no scoring after completion');
{
  await sleep(400);
  check('the swing sent 110 ms before the end did not score after it', H.count('player:ko', swingSentAt) === 0);
  const t0 = Date.now();
  H.move(30, 0, 30, 0);
  G.move(30, 0, 31, 0);
  await sleep(120);
  H.swing();
  H.s.emit('powerup:collect', H.init.powerups[1][0]);
  await sleep(450);
  check('after the end: no moves, swings, knockouts or pickups', ['player:moved', 'player:swung', 'player:ko', 'powerup:taken'].every((e) => H.count(e, t0) === 0 && G.count(e, t0) === 0));
  check('final scores frozen', H.round().standings.every((s) => s.score === 0));
}

head('8 final rankings');
{
  // Four players: Cat tags Dan; Ari tags Bea, then Cat. Ari 2, Cat 1, Bea 0, Dan 0.
  const [A, B, C, D] = await room(['Ari', 'Bea', 'Cat', 'Dan'], { roundSeconds: 20 });
  await play(A, [A, B, C, D]);
  await lineUp(C, D, -30, -30);
  const k1 = await tag(C, D);
  await lineUp(A, B, 30, -30);
  const k2 = await tag(A, B);
  await sleep(SWING_GAP);
  A.move(-30, 0, -32, 0);
  C.move(-30, 0, -31, 0);
  await sleep(150);
  const k3 = await tag(A, C);
  check('three knockouts scored while active', !!(k1 && k2 && k3), JSON.stringify([k1, k2, k3]));
  const r = await A.req('round:end');
  check('host ends the round: results', r.ok && (await A.state('results', 1000)));
  const st = A.round().standings;
  const rows = st.map((s) => `${s.name}:${s.score}:${s.rank}`).join(' ');
  check('ranked by knockouts: Ari 1st, Cat 2nd, Bea and Dan share 3rd', rows === 'Ari:2:1 Cat:1:2 Bea:0:3 Dan:0:3', rows);
  check('the same ranking as the shared rule', JSON.stringify(rankByScore(st.map((s) => ({ name: s.name, score: s.score }))).map((s) => s.rank)) === JSON.stringify(st.map((s) => s.rank)));
  for (const c of [B, C, D]) await c.state('results', 1500); // the host's page is told first; the others a moment later
  check('every page gets the same standings', [B, C, D].every((c) => JSON.stringify(c.round().standings.map((s) => [s.name, s.score, s.rank])) === JSON.stringify(st.map((s) => [s.name, s.score, s.rank]))));
  for (const c of [A, B, C, D]) c.close();
}
head('9/10/11 shared first place, unlimited, early host ending');
{
  const [A, B, C] = await room(['Ivy', 'Jo', 'Kit'], { roundSeconds: 0 });
  const r0 = await play(A, [A, B, C]);
  check('unlimited round: active with no end time', r0 && r0.seconds === 0 && r0.endsAt === 0);
  // Ivy tags Jo; Jo respawns, then tags Ivy back: 1 each. Kit scores nothing.
  await lineUp(A, B, 40, 40);
  const k1 = await tag(A, B);
  await sleep(RESPAWN_MS + 200);
  B.move(40, 0, 38, 0);
  A.move(40, 0, 39, 0);
  await sleep(150);
  const k2 = await tag(B, A);
  check('one knockout each', !!(k1 && k2), JSON.stringify([k1, k2]));
  await sleep(1500);
  check('an unlimited round keeps going', A.round().state === 'active');
  let r = await B.req('round:end');
  check('only the host can end it', !r.ok && r.code === 'not-host');
  r = await A.req('round:end');
  check('the host ends it: results', r.ok && (await A.state('results', 1000)));
  const rr = A.round();
  check('marked as ended by the host', rr.outcome === 'host-ended');
  const rows = rr.standings.map((s) => `${s.name}:${s.score}:${s.rank}`).join(' ');
  check('Ivy and Jo share first place, Kit 3rd', rows === 'Ivy:1:1 Jo:1:1 Kit:0:3', rows);
  for (const c of [B, C]) await c.state('results', 1500); // the host saw the results first; the others get them 0-1 ms later
  check('everyone sees the same', [B, C].every((c) => c.round()?.state === 'results' && c.round().standings.map((s) => s.rank).join() === '1,1,3'));
  for (const c of [A, B, C]) c.close();
  // A timed round ended early: also host-ended, with time still on the clock.
  const [E] = await room(['Eve'], { roundSeconds: 60 });
  const re = await play(E);
  await sleep(500);
  await E.req('round:end');
  check('a timed round ended early: host-ended before its end time', E.round().state === 'results' && E.round().outcome === 'host-ended' && E.round().endedAt < re.endsAt);
  E.close();
}

head('12 rematch');
let R2;
{
  // H and G are on round 1's results. Round 1 had a snowman knocked over and a power-up taken? Do both now in a fresh round.
  let r = await G.req('round:rematch');
  check('a guest cannot start a rematch', !r.ok && r.code === 'not-host');
  const looks = H.room.members.map((m) => m.look.join());
  const settings = JSON.stringify([H.room.name, H.room.maxPlayers, H.room.roundSeconds, H.room.mode]);
  r = await H.req('round:rematch');
  check('the host starts a rematch', r.ok);
  check('round 2: a new id, a new countdown', (await H.state('countdown', 4000)) && H.round().id === 2 && G.round().id === 2);
  check('same members, settings and looks', H.room.members.length === 2 && JSON.stringify([H.room.name, H.room.maxPlayers, H.room.roundSeconds, H.room.mode]) === settings && H.room.members.map((m) => m.look.join()).join('|') === looks.join('|'));
  check('a fresh world for everyone (a new world:init)', H.inits === 2 && G.inits === 2);
  check('scores, snowballs and abilities reset', [H.init.you, ...H.init.players].every((p) => p.ko === 0 && p.out === 0 && (p.snow ?? 0) === 0 && p.abilities.every((a) => a === 0)));
  check('results cleared', H.round().standings === null && H.round().outcome === null);
  await H.state('active', 4000);
  R2 = H.round();
  // Round 2: a power-up taken, a snowman knocked over, a knockout; then a rematch resets them all.
  const pu = H.init.powerups[0];
  const fullSet = H.init.powerups.length;
  H.move(pu[2], pu[3], pu[4]);
  await sleep(150);
  H.s.emit('powerup:collect', pu[0]);
  const sm = SNOWMAN_SPOTS[0];
  G.move(sm.x + 2, 0, sm.z, 0);
  await sleep(150);
  G.s.emit('snowman:hit', 0);
  await lineUp(H, G, -40, 40);
  const k = await tag(H, G);
  check('round 2 changed the world (pickup, snowman, knockout)', (await waitFor(() => H.count('powerup:taken') > 0 && H.count('snowman:state') > 0, 1500)) && !!k);
  r = await H.req('round:end');
  await H.state('results', 1000);
  check('round 2 results: Hosty 1', H.round().standings.map((s) => `${s.name}:${s.score}`).join() === 'Hosty:1,Gina:0');
  r = await H.req('round:rematch');
  await H.state('countdown', 4000);
  check('round 3 resets them: every power-up back, snowmen standing, scores 0', H.round().id === 3 && H.init.powerups.length === fullSet && (H.init.snowmen ?? []).length === 0 && [H.init.you, ...H.init.players].every((p) => p.ko === 0 && p.out === 0));
}

head('19 no stale events in a new round');
{
  // Gina was knocked out in round 2 (respawn due 3 s later) right before its end and the rematch:
  // that respawn belonged to round 2's world and must never arrive now.
  const t0 = Date.now();
  await sleep(RESPAWN_MS + 300);
  check('no respawn or knockout from the old round arrives in the new one', H.count('player:respawn', t0) === 0 && G.count('player:respawn', t0) === 0 && H.count('player:ko', t0) === 0);
  // A loaded report for an old round is ignored; round 2's end timer never touches round 3.
  await H.state('active', 4000);
  const r3 = H.round();
  check('round 3 runs its own clock', r3.id === 3 && r3.endsAt - r3.goAt === 10_000);
  await H.req('round:end');
  // Round 4 with a page that never loads: an old id doesn't count as loaded.
  G.load = false;
  await H.req('round:rematch');
  await waitFor(() => H.round()?.id === 4 && G.inits === 4, 3000);
  G.s.emit('round:loaded', 3);
  await sleep(400);
  check('a loaded report for an old round is ignored (still waiting for Gina)', H.round().state === 'loading' && H.round().waitingFor === 1, JSON.stringify({ st: H.round().state, w: H.round().waitingFor }));
  G.s.emit('round:loaded', 4);
  check('the right one starts the countdown', await H.state('countdown', 1000));
  G.load = true;
  await H.state('active', 4000);
}

head('17 host transfer during an active round');
{
  const before = H.round();
  const sess = H.session;
  H.close();
  check('Gina becomes host; the round goes on', await waitFor(() => G.room.hostId === G.room.you, 2000) && G.round().state === 'active');
  check('the timer is not reset by the transfer', G.round().goAt === before.goAt && G.round().endsAt === before.endsAt && G.round().id === before.id);
  // Hosty comes back (a player now).
  H = await client('Hosty', { session: sess });
  check('Hosty is back in the same round, as a player', (await waitFor(() => H.inits === 1, 3000)) && H.round()?.id === before.id && H.room.hostId !== H.room.you);
  let r = await H.req('round:end');
  check('the old host has no host actions any more', !r.ok && r.code === 'not-host');
  r = await G.req('round:end');
  check('the new host can end the round', r.ok && (await G.state('results', 1000)));
  r = await G.req('room:end');
}

head('13 return to lobby');
{
  check('returning first: everyone sees it', (await H.state('returning', 1000)) && (await G.state('returning', 500)));
  check(`then the waiting lobby (~${ROUND_RETURN_MS} ms later)`, await waitFor(() => H.room.phase === 'waiting' && G.room.phase === 'waiting' && H.room.round === null, 2000));
  check('members kept, ready states cleared', H.room.members.length === 2 && H.room.members.every((m) => !m.ready));
  const t0 = Date.now();
  H.move(0, 0, 0);
  await sleep(250);
  check('no game messages in the lobby', G.count('player:moved', t0) === 0);
}

head('14 reconnect during the countdown');
{
  await H.req('room:ready', true);
  await G.req('room:ready', true);
  await G.req('room:start', {});
  await H.state('countdown', 4000);
  const r = H.round();
  const sess = H.session;
  H.close();
  await sleep(300);
  H = await client('Hosty', { session: sess });
  check('back in the same countdown (same round, same start time)', H.round()?.state === 'countdown' && H.round().id === r.id && H.round().goAt === r.goAt);
  check('and in its world', await waitFor(() => H.inits === 1, 2000));
  check('GO arrives at the original moment', (await H.state('active', 4000)) && Math.abs(H.arrived(r.id, 'active') - r.goAt) < 150 && G.round().goAt === r.goAt);
}

head('15 reconnect during an active round');
{
  await lineUp(G, H, 50, -50);
  const k = await tag(G, H);
  check('Gina scores', !!k && k[2] === 1);
  const r = G.round();
  const sess = G.session;
  G.close();
  await sleep(300);
  G = await client('Gina', { session: sess });
  check('back in the same active round', G.round()?.state === 'active' && G.round().id === r.id && G.round().endsAt === r.endsAt);
  check('with her score', (await waitFor(() => G.inits === 1, 2000)) && G.init.you.ko === 1, `ko ${G.init?.you.ko}`);
}

head('16 reconnect during the results');
{
  check('the round ends on time', await H.state('results', 12_000));
  const st = H.round().standings.map((s) => `${s.name}:${s.score}:${s.rank}`).join();
  const sess = H.session;
  H.close();
  await sleep(300);
  H = await client('Hosty', { session: sess });
  check('back in the results with the same standings', H.round()?.state === 'results' && H.round().standings.map((s) => `${s.name}:${s.score}:${s.rank}`).join() === st, st);
  check('his own line carries his new id', H.round().standings.some((s) => s.id === H.room.you && s.name === 'Hosty'));
  check('and the world is frozen for him too', await waitFor(() => H.inits === 1, 2000));
}

head('18 independent timers in several rooms');
{
  const [X] = await room(['Xena'], { roundSeconds: 5 });
  const [Y] = await room(['Yuri'], { roundSeconds: 10 });
  await Promise.all([play(X), play(Y)]);
  check('two rooms, each with its own round', X.round().state === 'active' && Y.round().state === 'active' && X.room.code !== Y.room.code);
  check('their own lengths', X.round().endsAt - X.round().goAt === 5000 && Y.round().endsAt - Y.round().goAt === 10_000);
  check('the 5 s room finishes while the 10 s one plays on', (await X.state('results', 6000)) && Y.round().state === 'active');
  await X.req('round:rematch');
  await X.state('countdown', 3000);
  check('a rematch in one room leaves the other alone', Y.round().id === 1 && Y.round().state === 'active');
  check('the second room finishes on its own time', await Y.state('results', 7000));
  check('results stay in their room', Y.states.every((s) => !s || s.code === Y.room.code) && X.states.every((s) => !s || s.code === X.room.code) && Y.round().standings.every((s) => s.name === 'Yuri'));
  X.close();
  Y.close();
}

head('3b slow-loading pages');
{
  const [S, T] = await room(['Sam', 'Tia'], { roundSeconds: 10 });
  T.load = false;
  const t0 = Date.now();
  await S.req('room:start', {});
  await waitFor(() => S.round()?.state === 'loading', 3000);
  await sleep(1000);
  check('the countdown waits for a page that is still loading', S.round().state === 'loading' && S.round().waitingFor === 1);
  check(`but not forever: it begins after ${ROUND_LOAD_TIMEOUT_MS / 1000} s`, (await S.state('countdown', ROUND_LOAD_TIMEOUT_MS + 3000)) && Date.now() - t0 >= ROUND_LOAD_TIMEOUT_MS, `${Date.now() - t0} ms`);
  await T.state('countdown', 1500); // the host and the slow page are sent the same state a moment apart
  check('the slow page is in the same round when it catches up', T.round()?.state === 'countdown' && T.inits === 1);
  await S.req('room:end');
  S.close();
  T.close();
}

head('20 cleanup: closed rooms keep no round');
let cleanupCheck = null;
{
  // A room whose players all leave mid-round closes after the cleanup period: its code stops
  // working and nobody hears from its round again.
  const [W] = await room(['Wes'], { roundSeconds: 20 });
  await play(W);
  const code = W.room.code;
  const left = Date.now();
  W.close();
  cleanupCheck = async () => {
    await sleep(Math.max(0, left + CLEANUP_MS + 1500 - Date.now()));
    const Z = await client('Zed');
    const r = await Z.req('room:join', code);
    check(`a room left mid-round is gone after ${CLEANUP_MS} ms`, !r.ok && r.code === 'not-found', r.code);
    Z.close();
  };
}

// =============================================================================================
// Part 2: timer and resource cleanup, in-process (the server's own classes, fake sockets)
// =============================================================================================

head('20 cleanup: timers (in-process)');
{
  const { Lobby } = await import('../../server/rooms.ts');
  const { Round } = await import('../../server/round.ts');
  const quiet = console.log;
  console.log = () => {};
  try {
    const emitter = () => ({ emit() {} });
    const fakeIo = { to: emitter };
    const sock = (id) => ({ id, emit() {}, join() {}, leave() {}, to: emitter, disconnect() {} });
    const conn = (name) => ({ socket: sock(name), session: 's' + rand(), requested: name, look: null, resume: null, member: null, tokens: 12, tokensAt: Date.now() });
    let id = 1;
    const lob = new Lobby(fakeIo, {
      maxRooms: 8, cleanupMs: 80, reservationMs: 60, soloTesting: true, world: { maxPowerups: 4, onlyKinds: [], flameRange: 6 },
      nextPlayerId: () => id++, roundTiming: { countdownMs: 40, loadTimeoutMs: 50, returnMs: 30 },
    });
    const a = conn('Anna'), b = conn('Boris');
    const ack = () => {};
    lob.create(a, { roundSeconds: 5 }, ack);
    const code = a.member.room.code;
    lob.join(b, code, ack);
    lob.ready(a, true, ack);
    lob.ready(b, true, ack);
    lob.start(a, {}, ack);
    await sleep(1600); // starting, loading timeout, countdown
    const roomObj = lob.rooms.get(code);
    const round = roomObj.round;
    const during = lob.stats();
    const st1 = round?.state;
    // Everyone drops mid-round: reservations expire, the room empties and closes.
    lob.detach(a, 'test');
    lob.detach(b, 'test');
    await sleep(60 + 80 + 200);
    const after = lob.stats();
    console.log = quiet;
    check('a round was running with its timer', st1 === 'active' && during.rounds === 1 && during.timers >= 1, JSON.stringify(during));
    check('closed: no rooms, rounds or timers left', after.rooms === 0 && after.rounds === 0 && after.timers === 0, JSON.stringify(after));
    check("the closed room's round timer is cleared", round && !round.pending && roomObj.phase === 'closed' && roomObj.world === null);
    // Back to the lobby and a rematch dispose the old round.
    console.log = () => {};
    const c = conn('Clara');
    lob.create(c, { roundSeconds: 5 }, ack);
    lob.start(c, { solo: true }, ack);
    await sleep(1600);
    const r1 = c.member.room.round;
    lob.endRound(c, ack);
    lob.rematch(c, ack);
    const r2 = c.member.room.round;
    lob.end(c, ack); // cancel round 2
    await sleep(100);
    const s2 = lob.stats();
    lob.leave(c, ack);
    await sleep(200);
    const s3 = lob.stats();
    console.log = quiet;
    check('rematch: the old round is disposed (no timer)', r1 !== r2 && !r1.pending && r2.id === 2);
    check('the room in its lobby has no round and no world', s2.rounds === 0 && s2.playing === 0, JSON.stringify(s2));
    check('and nothing at all once closed', s3.rooms === 0 && s3.timers === 0, JSON.stringify(s3));
    // The controller on its own: dispose stops everything.
    let changes = 0;
    const rd = new Round(1, 5, { onChange: () => changes++, onFinish() {}, onReturn() {} }, { countdownMs: 30, loadTimeoutMs: 30 });
    rd.load([{}]);
    await sleep(45); // countdown started (load timeout)
    const n = changes;
    rd.dispose();
    await sleep(80);
    check('a disposed round never changes again', rd.state === 'countdown' && changes === n && !rd.pending);
  } finally {
    console.log = quiet;
  }
}

// =============================================================================================
// Part 3: the UI in Chrome
// =============================================================================================

const browsers = [];
async function page(label, { size = { width: 1366, height: 768 } } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport: size, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.label = label;
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  await p.goto(`${base}?quality=${quality}`);
  await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  return p;
}
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name) }); };
const waitL = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const RD = (p) => p.evaluate(() => window.koreez.round());
/** In-game screenshots: headless Chrome never locks the mouse, so the pause menu would cover the view. */
const hideMenu = (p) => p.addStyleTag({ content: '#esc-menu{display:none!important}#lock-hint{display:none!important}' });
const showMenu = (p) => p.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent.includes('#esc-menu{display:none') && s.remove()));
/** A spot `d` m in front of a player (and `side` m to the right), facing back at them: [x, y, z, yaw]. */
const ahead = (p, d, side = 0) => [p.x + Math.sin(p.yaw) * d - Math.cos(p.yaw) * side, p.y, p.z + Math.cos(p.yaw) * d + Math.sin(p.yaw) * side, p.yaw + Math.PI];
const you = (p) => p.evaluate(() => window.koreez.net().you && { ...window.koreez.player().position, yaw: window.koreez.player().yaw, id: window.koreez.net().you.id });

head('UI 1 round settings');
const [A, B] = await Promise.all([page('A'), page('B')]);
let code = '';
const C = await client('Cosmo', { look: ALIEN('golden', { hat: 'cap', headphones: 'headphones' }) });
const D = await client('Mabel', { look: ZOMBIE('lilac', { hat: 'cowboy-hat' }) });
{
  await A.fill('#nickname', 'Anna');
  await A.click('#play');
  await waitL(A, () => window.koreez.lobby().link === 'connected');
  await A.click('.lb-card[data-mode="free-for-all"] .lb-card-btn');
  const opts = await A.evaluate(() => [...document.querySelectorAll('#lb-create-duration option')].map((o) => o.textContent));
  check('create form: 1, 3, 5, 10, 15 minutes and Unlimited (no test lengths)', opts.join('|') === '1 minute|3 minutes|5 minutes|10 minutes|15 minutes|Unlimited', opts.join('|'));
  check('5 minutes chosen by default', (await A.inputValue('#lb-create-duration')) === '300');
  await A.fill('#lb-create-name', 'Snow Brawl');
  await A.press('#lb-create-name', 'Tab');
  await A.click('#lb-create-go');
  await waitL(A, () => window.koreez.lobby().screen === 'room');
  code = (await A.evaluate(() => window.koreez.lobby().room.code));
  await B.evaluate(() => window.koreez.chooseSpecies('zombie', false));
  await B.fill('#nickname', 'Zed');
  await B.click('#play');
  await waitL(B, () => window.koreez.lobby().link === 'connected');
  await B.click('#lb-to-join');
  await B.fill('#lb-code', code);
  await B.click('#lb-join-go');
  await waitL(B, () => window.koreez.lobby().screen === 'room');
  await C.req('room:join', code);
  await D.req('room:join', code);
  await waitL(A, () => window.koreez.lobby().room.members.length === 4);
  check('the waiting lobby shows the round length', /5 min/.test(await A.evaluate(() => document.getElementById('lb-room-time').textContent)) && /5 min/.test(await B.evaluate(() => document.getElementById('lb-room-time').textContent)));
  check('a guest cannot change it', await B.evaluate(() => document.getElementById('lb-room-duration').disabled));
  await A.waitForFunction(() => [...document.querySelectorAll('.lb-member-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 15000 }).catch(() => {});
  await shot(A, '01-round-settings.png');
  // A test server also offers short rounds (for this suite): 40 s, so both warnings happen.
  await A.selectOption('#lb-room-duration', '40');
  check('the host changes it; everyone sees it', await waitL(B, () => window.koreez.lobby().room.roundSeconds === 40 && /40 s/.test(document.getElementById('lb-room-time').textContent)));
}

head('UI 2 countdown');
{
  await B.click('#lb-ready');
  await C.req('room:ready', true);
  await D.req('room:ready', true);
  await A.click('#lb-ready');
  await waitL(A, () => window.koreez.lobby().start.enabled);
  await A.click('#lb-start');
  check('both pages enter the round', await waitL(A, () => window.koreez.lobby().playing, null, 10000) && (await waitL(B, () => window.koreez.lobby().playing, null, 10000)));
  check('3 → 2 → 1 on screen', await waitL(A, () => /^[123]/.test(window.koreez.round().count), null, 6000));
  const rd = await RD(A);
  check('frozen during the countdown (no movement or actions; the camera still turns)', rd.frozen && !rd.controller, JSON.stringify({ frozen: rd.frozen, c: rd.controller }));
  const p0 = await A.evaluate(() => window.koreez.player().position);
  await A.keyboard.down('KeyW');
  await sleep(400);
  await A.keyboard.up('KeyW');
  const p1 = await A.evaluate(() => window.koreez.player().position);
  check('W does not move the character before GO', Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.01);
  await A.evaluate(() => window.koreez.camera.rotate(40, 0));
  await hideMenu(A);
  await waitL(A, () => window.koreez.round().count.startsWith('2'), null, 3000);
  await shot(A, '02-countdown.png');
  check('GO! shown, then play', await waitL(A, () => /GO/.test(window.koreez.round().count), null, 4000) && (await waitL(A, () => window.koreez.round().controller, null, 2000)));
  check('the bar: Free-for-All, the room code, the time, score, place and players', await waitL(A, (c) => { const b = window.koreez.round().bar; return b && b.mode === 'Free-for-All' && b.code === c && /^0:[34]\d$/.test(b.time) && b.score === '0' && /of 4/.test(b.rank) && b.players === '4'; }, code, 3000), JSON.stringify((await RD(A)).bar));
  const cues = (await RD(A)).cues;
  check('countdown cues: three ticks and GO', ['1:tick', '1:go'].every((c) => cues.includes(c)) && cues.filter((c) => c === '1:tick').length === 3, cues.join());
  await showMenu(A);
}

head('UI 3 active round');
{
  await C.state('active', 3000);
  // Cosmo tags Zed; Anna tags Cosmo, then Mabel: Anna 2, Cosmo 1.
  const z = await you(B);
  C.move(...ahead(z, 1.0));
  await sleep(250);
  const kc = await tag(C, { init: { you: { id: z.id } } });
  const a = await you(A);
  C.move(...ahead(a, 1.1));
  await sleep(300);
  await A.evaluate(() => window.koreez.swing());
  const k1 = await waitFor(() => C.ev.some((e) => e.ev === 'player:ko' && e.msg[0] === C.init.you.id), 1500);
  await sleep(500);
  D.move(...ahead(a, 1.1, 0.2));
  await sleep(300);
  await A.evaluate(() => window.koreez.swing());
  const k2 = await waitFor(() => D.ev.some((e) => e.ev === 'player:ko' && e.msg[0] === D.init.you.id), 1500);
  check('knockouts count while the round is active', !!kc && k1 && k2);
  check('HUD: score 2, 1st of 4', await waitL(A, () => { const b = window.koreez.round().bar; return b.score === '2' && b.rank === '1st of 4'; }, null, 2000), JSON.stringify((await RD(A)).bar));
  check('Zed: 0, =3rd of 4 (tied with Mabel)', await waitL(B, () => window.koreez.round().bar.rank === '=3rd of 4', null, 2000), (await RD(B)).bar?.rank);
  await hideMenu(A);
  C.move(...ahead(a, 4.2, -1.4));
  D.move(...ahead(a, 5, 1.6));
  await sleep(600);
  await shot(A, '03-active-hud.png');
  await showMenu(A);
}

head('UI 4 final-time warnings');
{
  check('30 seconds left: notice and amber timer', await waitL(A, () => { const r = window.koreez.round(); return /30 seconds/.test(r.alert) && /warn/.test(r.bar.timeClass); }, null, 15000));
  check('10 seconds left: notice and red timer', await waitL(A, () => { const r = window.koreez.round(); return /10 seconds/.test(r.alert) && /urgent/.test(r.bar.timeClass); }, null, 22000));
  await hideMenu(A);
  await sleep(500);
  await shot(A, '04-final-warning.png');
  await showMenu(A);
  const cues = (await RD(A)).cues;
  check('warning cues once each', cues.filter((c) => c === '1:warning-30').length === 1 && cues.filter((c) => c === '1:warning-10').length === 1, cues.join());
}

head('UI 5 winner and leaderboard');
{
  check('results when the time runs out', await waitL(A, () => !!window.koreez.round().results, null, 12000) && (await waitL(B, () => !!window.koreez.round().results, null, 2000)));
  const ra = (await RD(A)).results, rb = (await RD(B)).results;
  check('"Time’s up!" and the winner', /time/i.test(ra.kicker) && ra.title === 'You win!' && rb.title === 'Anna wins!', `${ra.kicker} | ${ra.title} | ${rb.title}`);
  check('the leaderboard: Anna 2, Cosmo 1, Zed and Mabel share 3rd', ra.rows.map((r) => `${r.name}:${r.score}:${r.rank}`).join(' ') === 'Anna:2:1 Cosmo:1:2 Mabel:0:3 Zed:0:3', ra.rows.map((r) => `${r.name}:${r.score}:${r.rank}`).join(' '));
  check('top three highlighted, own row marked', ra.rows.every((r) => r.top === r.rank <= 3) && ra.rows.find((r) => r.me)?.name === 'Anna' && rb.rows.find((r) => r.me)?.name === 'Zed');
  check('personal place', /first/i.test(ra.you) && /3rd of 4/.test(rb.you), `${ra.you} | ${rb.you}`);
  check('round length and time played', /40 s round · played 0:40/.test(ra.meta), ra.meta);
  check('host: Play Again and Return to Lobby; guest: waits for the host', ra.again && ra.lobby && !rb.again && !rb.lobby && /Waiting for Anna/.test(rb.wait), rb.wait);
  check('the cursor is free: no pause menu over the results', !(await RD(A)).menu);
  const cues = (await RD(A)).cues, cb = (await RD(B)).cues;
  check('end and victory cues for the winner, only the end for the others', cues.includes('1:end') && cues.includes('1:victory') && cb.includes('1:end') && !cb.includes('1:victory') && !cb.includes('1:shared'), `${cues.slice(-3)} | ${cb.slice(-3)}`);
  check('winner picture and confetti', await waitL(A, () => { const r = window.koreez.round().results; return r.art && r.confetti > 0; }, null, 8000));
  check('avatars in the leaderboard', await waitL(A, () => [...document.querySelectorAll('.rs-av')].every((i) => i.src.startsWith('data:image')), null, 10000));
  const rs = await A.evaluate(() => window.koreez.audio().engine);
  check('round sounds rendered with the others (volume and mute apply to them as sound effects)', await A.evaluate(() => ['round-tick', 'round-go', 'round-warning', 'round-end', 'round-victory', 'round-shared'].every((k) => k in window.koreez.audioLevels())), JSON.stringify(rs?.state));
  await shot(A, '05-winner.png');
  await shot(B, '06-leaderboard.png');
}

head('UI 6 rematch');
{
  await A.click('#rs-again');
  check('Play Again: a new round for both, results gone', await waitL(A, () => { const r = window.koreez.round(); return r.id === 2 && !r.results; }, null, 5000) && (await waitL(B, () => { const r = window.koreez.round(); return r.id === 2 && !r.results; }, null, 3000)));
  check('scores reset; the same four players', await waitL(A, () => { const b = window.koreez.round().bar; return b && b.score === '0' && b.players === '4'; }, null, 5000));
  check('no reload, same room', await A.evaluate((c) => window.koreez.lobby().room.code === c && window.koreez.lobby().playing, code));
  await hideMenu(B);
  await waitL(B, () => /^[123]/.test(window.koreez.round().count), null, 5000);
  await shot(B, '08-rematch.png');
  await showMenu(B);
  check('a new countdown', await waitL(A, () => window.koreez.round().state === 'active', null, 6000));
}

head('UI 7 shared first place');
{
  await C.state('active', 2000);
  // Anna tags Cosmo, Zed tags Mabel: 1 each.
  const a = await you(A);
  C.move(...ahead(a, 1.1));
  await sleep(300);
  await A.evaluate(() => window.koreez.swing());
  const k1 = await waitFor(() => C.ev.filter((e) => e.ev === 'player:ko' && e.msg[0] === C.init.you.id).length >= 1 && C.inits >= 2 && C.ev.some((e) => e.ev === 'player:ko' && e.t > C.log.find((l) => l.r.id === 2)?.t), 1500);
  const z = await you(B);
  D.move(...ahead(z, 1.1));
  await sleep(300);
  await B.evaluate(() => window.koreez.swing());
  const k2 = await waitFor(() => D.ev.some((e) => e.ev === 'player:ko' && e.msg[0] === D.init.you.id && e.t > D.log.find((l) => l.r.id === 2)?.t), 1500);
  check('one knockout each for Anna and Zed', k1 && k2);
  // The host ends the round early from the pause menu.
  check('the host\'s pause menu offers End round', await A.evaluate(() => !document.getElementById('esc-end-round').hidden) && (await B.evaluate(() => document.getElementById('esc-end-round').hidden)));
  await A.click('#esc-end-round');
  check('results: shared first place, ended by the host', await waitL(A, () => { const r = window.koreez.round().results; return r && r.title === 'Shared first place!' && /early/i.test(r.kicker); }, null, 3000), JSON.stringify((await RD(A)).results?.title));
  const ra = (await RD(A)).results, rb = (await RD(B)).results;
  check('both share 1st; the others 3rd', ra.rows.map((r) => r.rank).join() === '1,1,3,3' && ra.rows.slice(0, 2).map((r) => r.name).sort().join() === 'Anna,Zed');
  check('each winner reads "You share first place!"', /share first/i.test(ra.you) && /share first/i.test(rb.you));
  // Phase 3.18: a round the host ended early is not celebrated (the standings stay accurate): only the end sound plays.
  { const ca = (await RD(A)).cues, cb = (await RD(B)).cues;
    check('ended by the host: no shared-win fanfare, only the end sound', ['2:shared', '2:victory'].every((c) => !ca.includes(c) && !cb.includes(c)) && ca.includes('2:end') && cb.includes('2:end'), JSON.stringify([ca, cb])); }
  await waitL(A, () => window.koreez.round().results.art, null, 8000);
  await sleep(600);
  await shot(A, '07-shared-first.png');
}

head('UI 8 return to lobby, unlimited, leave');
{
  await A.click('#rs-lobby');
  check('Return to Lobby: both pages in the room lobby, no reload', await waitL(A, () => { const l = window.koreez.lobby(); return l.visible && l.screen === 'room' && !l.playing && l.room.phase === 'waiting'; }, null, 4000) && (await waitL(B, () => { const l = window.koreez.lobby(); return l.visible && !l.playing; }, null, 3000)));
  check('the round HUD is gone', await A.evaluate(() => { const r = window.koreez.round(); return r.bar === null && r.results === null && r.state === null && r.count === '' && document.getElementById('round-bar').hidden; }));
  await A.selectOption('#lb-room-duration', '0');
  await waitL(B, () => window.koreez.lobby().room.roundSeconds === 0);
  check('Unlimited shown in the lobby', /Unlimited/.test(await B.evaluate(() => document.getElementById('lb-room-time').textContent)));
  await B.click('#lb-ready');
  await C.req('room:ready', true);
  await D.req('room:ready', true);
  await A.click('#lb-ready');
  await waitL(A, () => window.koreez.lobby().start.enabled);
  await A.click('#lb-start');
  check('unlimited round: the bar shows ∞', await waitL(A, () => { const r = window.koreez.round(); return r.state === 'active' && r.bar?.time === '∞'; }, null, 12000));
  await sleep(1200);
  await hideMenu(A);
  const a = await you(A);
  C.move(...ahead(a, 4.2, -1.4));
  D.move(...ahead(a, 5, 1.6));
  await sleep(600);
  await shot(A, '09-unlimited.png');
  await showMenu(A);
  // Zed leaves mid-round: his page cleans up everything round-related.
  await B.click('#esc-leave');
  check('Leave: no round HUD, results, countdown or notices left', await waitL(B, () => { const r = window.koreez.round(); const l = window.koreez.lobby(); return l.screen === 'modes' && !l.playing && r.state === null && r.bar === null && r.results === null && r.count === '' && r.alert === ''; }, null, 4000));
  await A.click('#esc-end-round');
  check('the host ends the unlimited round: results', await waitL(A, () => { const r = window.koreez.round().results; return r && /round over/i.test(r.kicker); }, null, 3000));
  await A.click('#rs-leave');
  check('Leave from the results: back on the game modes', await waitL(A, () => { const l = window.koreez.lobby(); return l.screen === 'modes' && window.koreez.round().results === null; }, null, 4000));
}

head('20 cleanup (wait)');
await cleanupCheck();

for (const c of [...clients]) c.close();
for (const b of browsers) await b.close();
check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
