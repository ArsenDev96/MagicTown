// Phases 3.13–3.14 regression: game modes, rooms and the multiplayer lobby.
//
//   node tools/tests/lobby.mjs [baseUrl] [serverUrl] [--shots DIR]
//
// baseUrl defaults to http://localhost:5173/ (the dev server; its Socket.IO server is then
// http://127.0.0.1:3001). Against a production server (`npm start`) pass its URL once, e.g.
// http://localhost:3000/. --shots saves screenshots of every lobby screen into DIR.
//
// Empty-room cleanup is checked against the server's ROOM_CLEANUP_MS: run both with the same value
// (e.g. ROOM_CLEANUP_MS=4000 for both) or the test waits the default 60 s.
// Works with SOLO_TESTING on or off: the solo checks follow what the server reports.
//
// Part 1 drives the protocol with raw Socket.IO clients (validation, permissions, host transfer,
// cleanup, reconnects, isolation of simultaneous rooms). Part 2 drives the real UI in headless
// Chrome, one browser per page (a second page in the same Chrome stalls on weak GPUs).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { MODES, MODE_IDS } from '../../shared/modes.ts';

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
    await sleep(25);
  }
};
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/;
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = (body = 'golden', extra = {}) => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none', ...extra });
const ZOMBIE = (body = 'lime', extra = {}) => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie', ...extra });
const rand = () => Math.random().toString(36).slice(2, 12);

// --- Raw clients -----------------------------------------------------------------------------
const clients = new Set();
/** A Socket.IO page without the UI. Resolves after its first room state (null: in no room). */
function client(name, { session = 'lt' + rand(), look, quick } = {}) {
  return new Promise((resolve, reject) => {
    const auth = { name, session };
    if (look) auth.look = look;
    if (quick !== undefined) auth.quick = quick;
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
    const c = { s, name, session, room: undefined, states: [], ev: [], hosts: [], errors: [], init: null, inits: 0, seq: 0 };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; c.states.push(r); });
    s.on('room:host', (h) => c.hosts.push(h));
    s.on('room:error', (e) => c.errors.push(e));
    // Like a page (Phase 3.15): report this round's world as loaded, so its countdown can begin.
    s.on('world:init', (m) => { c.init = m; c.inits++; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    // The server answers a request, then sends the room state it produced: wait for that state too
    // (a request that changes nothing sends none, hence the short limit).
    c.req = async (ev, ...a) => {
      const n = c.states.length;
      const r = await s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
      if (r.ok) await waitFor(() => c.states.length > n, 600);
      return r;
    };
    c.count = (ev, since = 0) => c.ev.filter((e) => e.ev === ev && e.t >= since).length;
    c.me = () => c.room?.members.find((m) => m.id === c.room.you) ?? null;
    c.member = (n) => c.room?.members.find((m) => m.name === n) ?? null;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    // Rounds (Phase 3.15): play begins after the countdown (moves and actions before GO are ignored).
    c.active = (ms = 8000) => waitFor(() => c.room?.round?.state === 'active', ms);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
const hosts = (room) => room?.members.filter((m) => m.host).map((m) => m.name) ?? [];

// =============================================================================================
// Part 1: protocol
// =============================================================================================

head('1 modes');
// Phase 3.19.2: Survival replaced Infection (it is not a fourth mode); it takes Infection's place, third.
check('exactly three modes in order: Free-for-All, Aliens vs. Zombies, Survival (Phase 3.19.2)', JSON.stringify(MODE_IDS) === JSON.stringify(['free-for-all', 'aliens-vs-zombies', 'survival']));
check('Infection is no longer a mode (Phase 3.19.2)', !('infection' in MODES) && !MODE_IDS.includes('infection'));
{
  const f = MODES['free-for-all'], a = MODES['aliens-vs-zombies'], s = MODES.survival;
  check('Free-for-All: playable, 2–16 players, 5 min, individual scoring', f.available && f.players.min === 2 && f.players.max === 16 && f.roundSeconds === 300 && f.rules.scoring === 'individual' && f.rules.teams === 'none');
  // Phase 3.16: Aliens vs. Zombies became playable (it was "coming soon" until Phase 3.15).
  check('Aliens vs. Zombies: playable, two teams, 2–16, 5 min, no friendly tagging', a.available && a.rules.teams === 'two-teams' && a.teams.length === 2 && a.players.min === 2 && a.players.max === 16 && a.roundSeconds === 300 && !a.rules.friendlyTagging);
  // Phase 3.19.1: Survival (its own rules are in survival.mjs).
  check('Survival: playable, 1–16 players, played in waves, every player an alien', s.available && s.players.min === 1 && s.players.max === 16 && s.rules.teams === 'survival' && s.rules.victory === 'waves');
  check('every mode defines players, round, power-ups, rules and results', MODE_IDS.every((id) => { const m = MODES[id]; return m.players.default >= m.players.min && m.players.default <= m.players.max && (m.roundSeconds > 0 || m.rules.victory === 'waves') && m.powerups && m.rules.victory && m.rules.results && m.rules.spawns; }));
}

head('lobby first');
let H = await client('Hosty', { look: ALIEN('ocean') });
check('a page without quick play starts in no room (no game world)', H.room === null && H.init === null);
H.move(0, 0, 0);
await sleep(150);
check('gameplay messages outside a room are ignored', H.count('player:moved') === 0 && H.errors.length === 0);
const soloTesting = await (async () => {
  const r = await H.req('room:create', {});
  const solo = H.room?.soloTesting === true;
  await H.req('room:leave');
  H.states.length = 0;
  return solo;
})();
console.log(`      (server: solo testing ${soloTesting ? 'on' : 'off'}, cleanup ${CLEANUP_MS} ms)`);
{
  const quick = await client('Quick', { quick: 'qp-tst' });
  if (soloTesting) {
    check('quick play (tests, development): straight into a running Free-for-All room', (await waitFor(() => quick.inits === 1, 4000)) && quick.room?.code === 'QPTST' && quick.room.phase === 'playing' && quick.room.mode === 'free-for-all');
  } else {
    check('quick play is refused when solo testing is off', quick.room === null && quick.inits === 0 && quick.errors.some((e) => e.code === 'solo-disabled'), JSON.stringify(quick.errors));
  }
  quick.close();
}

head('2 creation');
{
  // Phase 3.16: Aliens vs. Zombies rooms can be created (tools/tests/team-mode.mjs covers them).
  // A separate client, so Hosty's room states stay those of ROOM1 only (checked in section 17).
  const avz = await client('Avery', { look: ALIEN('ocean') });
  let r = await avz.req('room:create', { mode: 'aliens-vs-zombies' });
  check('Aliens vs. Zombies can be created (Phase 3.16)', r.ok && avz.room?.mode === 'aliens-vs-zombies', JSON.stringify(r));
  r = await avz.req('room:leave');
  check('and left again', r.ok && avz.room === null, JSON.stringify(r));
  avz.close();
  // Phase 3.19.2: Survival replaced Infection. Survival rooms can be created; its rules are in survival.mjs.
  const sv = await client('Sylvie');
  r = await sv.req('room:create', { mode: 'survival' });
  check('Survival can be created (Phase 3.19.1)', r.ok && sv.room?.mode === 'survival' && sv.room.members.every((m) => m.team === 'aliens'), JSON.stringify(r));
  // Survival ends with its waves, never on a clock: a round length sent for it is ignored (it plays untimed).
  check('Survival rooms are untimed', sv.room?.roundSeconds === 0, JSON.stringify(sv.room?.roundSeconds));
  r = await sv.req('room:settings', { roundSeconds: 180 });
  await sleep(150);
  check('…a round length sent to a Survival room is ignored (it stays untimed)', r.ok && sv.room?.roundSeconds === 0, JSON.stringify([r, sv.room?.roundSeconds]));
  r = await sv.req('room:leave');
  check('and left again', r.ok && sv.room === null);
  sv.close();
  const sv2 = await client('Sven');
  r = await sv2.req('room:create', { mode: 'survival', roundSeconds: 180 });
  check('…and so is one sent when the Survival room is created', r.ok && sv2.room?.mode === 'survival' && sv2.room.roundSeconds === 0, JSON.stringify(r));
  await sv2.req('room:leave');
  sv2.close();
  // An obsolete client asking for an Infection room is refused by the server, not just hidden by the UI.
  const old = await client('Oldie');
  const roomsBefore = old.states.length;
  r = await old.req('room:create', { mode: 'infection' });
  check('an Infection room can no longer be created: refused as an unknown mode (Phase 3.19.2)', !r.ok && r.code === 'bad-settings' && /unknown game mode/i.test(r.message), JSON.stringify(r));
  await sleep(200);
  check('…and no room was made for it (the client is still in no room)', old.room === null && old.states.length === roomsBefore, JSON.stringify(old.room));
  r = await old.req('room:create', { mode: 'infection', maxPlayers: 8, roundSeconds: 180 });
  check('…also with Infection’s old settings', !r.ok && r.code === 'bad-settings', JSON.stringify(r));
  r = await old.req('room:create', {});
  check('the same connection can still create a normal room afterwards', r.ok && old.room?.mode === 'free-for-all', JSON.stringify(r));
  r = await old.req('room:settings', { mode: 'infection' });
  check('a host cannot switch a room to Infection (Phase 3.19.2)', !r.ok && r.code === 'bad-settings' && old.room?.mode === 'free-for-all', JSON.stringify(r));
  r = await old.req('room:settings', { mode: 'survival' });
  check('…but can switch it to Survival, which keeps working', r.ok && (await waitFor(() => old.room?.mode === 'survival')), JSON.stringify(r));
  r = await old.req('room:leave');
  check('and left again', r.ok && old.room === null);
  check('the server never sent an Infection event (player:converted, infection:count)', old.count('player:converted') === 0 && old.count('infection:count') === 0);
  old.close();
  r = await H.req('room:create', { mode: 'deathmatch' });
  check('unknown mode refused', !r.ok && r.code === 'bad-settings', r.code);
  for (const max of [1, 17, 2.5, '8']) {
    r = await H.req('room:create', { maxPlayers: max });
    check(`maxPlayers ${JSON.stringify(max)} refused`, !r.ok && r.code === 'bad-settings' && /player|whole/i.test(r.message), r.message);
  }
  r = await H.req('room:create', { roundSeconds: 7 });
  check('round length outside the list refused', !r.ok && r.code === 'bad-settings', r.message);
  r = await H.req('room:create', { name: 'x'.repeat(25) });
  check('room name over 24 characters refused with a message', !r.ok && r.code === 'bad-settings' && /24/.test(r.message), r.message);
  r = await H.req('room:create', { name: '<script>' });
  check('room name with markup characters refused', !r.ok && r.code === 'bad-settings', r.message);
  check('nothing was created by refused requests', H.room === null);
  await sleep(1200); // the rate limit (12 burst) is per connection
  r = await H.req('room:create', {});
  const v = H.room;
  check('create with defaults', r.ok && v && v.phase === 'waiting' && v.mode === 'free-for-all' && v.maxPlayers === 8 && v.roundSeconds === 300, JSON.stringify(r));
  check('default name is "<nickname>\'s room"', v?.name === "Hosty's room", v?.name);
  check('creator is the only member and the host', v?.members.length === 1 && v.hostId === v.you && v.members[0].host && v.members[0].name === 'Hosty' && !v.members[0].ready);
  check('member view carries species and look', v?.members[0].species === 'alien' && v.members[0].body === 'ocean' && Array.isArray(v.members[0].look));
  check('room code: 5 characters, no ambiguous ones (0 O 1 I L)', CODE_RE.test(v?.code ?? ''), v?.code);
  r = await H.req('room:create', {});
  check('a page in a room cannot create another', !r.ok && r.code === 'in-room', r.code);
  r = await H.req('room:join', v.code);
  check('nor join one', !r.ok && r.code === 'in-room', r.code);
}
const ROOM1 = H.room.code;

head('3 unique codes');
const makers = await Promise.all(Array.from({ length: 12 }, (_, i) => client(`Maker${i}`)));
const made = await Promise.all(makers.map((c, i) => c.req('room:create', { maxPlayers: 2 + i, name: `Room ${i}` })));
const codes = makers.map((c) => c.room?.code);
check('12 rooms created at once', made.every((r) => r.ok), JSON.stringify(made.find((r) => !r.ok)));
check('12 distinct codes, all valid', new Set([...codes, ROOM1]).size === 13 && codes.every((c) => CODE_RE.test(c ?? '')), codes.join(' '));
check('each room keeps its own settings', makers.every((c, i) => c.room.maxPlayers === 2 + i && c.room.name === `Room ${i}`));
for (const c of makers) c.close();

head('4 joining');
const G = await client('Gina', { look: ZOMBIE('mint') });
const lower = ROOM1.toLowerCase();
let r = await G.req('room:join', ` ${lower.slice(0, 2)}-${lower.slice(2)} `);
check('join with a lowercase, dashed code', r.ok && G.room?.code === ROOM1, JSON.stringify(r));
await waitFor(() => H.room.members.length === 2);
check('both see both, in join order', JSON.stringify(H.room.members.map((m) => m.name)) === '["Hosty","Gina"]' && JSON.stringify(G.room.members.map((m) => m.name)) === '["Hosty","Gina"]');
check('the joiner is not host; each view names its own player', G.room.hostId === H.room.you && G.room.you !== H.room.you && G.me()?.name === 'Gina' && !G.me().host);
check('species of the joiner shown to the host', H.member('Gina')?.species === 'zombie' && H.member('Gina')?.body === 'mint');
const H2 = await client('hosty');
r = await H2.req('room:join', ROOM1);
check('nickname taken in this room: a numbered one', r.ok && H2.me()?.name === 'hosty 2', H2.me()?.name);
const Elsewhere = await client('Hosty');
await Elsewhere.req('room:create', {});
check('the same nickname in another room is not changed (unique per room)', Elsewhere.me()?.name === 'Hosty');
Elsewhere.close();
await H2.req('room:leave');
check('leaving answers with no room', H2.room === null);
H2.close();

head('5 invalid rooms');
{
  const X = await client('Xavier');
  for (const [code, want] of [['', 'bad-code'], ['ABC', 'bad-code'], ['ABCDEF', 'bad-code'], ['O0I1L', 'bad-code'], [12345, 'bad-code']]) {
    r = await X.req('room:join', code);
    check(`code ${JSON.stringify(code)} → ${want}`, !r.ok && r.code === want && r.message.length > 0, `${r.code}: ${r.message}`);
  }
  let missing = 'ZZZZZ';
  if (missing === ROOM1 || codes.includes(missing)) missing = 'YYYYY';
  r = await X.req('room:join', missing);
  check('unknown code → not-found with a message', !r.ok && r.code === 'not-found' && /no room|not found|check/i.test(r.message), r.message);
  for (const ev of ['room:ready', 'room:start', 'room:end', 'room:settings']) {
    r = ev === 'room:ready' ? await X.req(ev, true) : ev === 'room:end' ? await X.req(ev) : await X.req(ev, {});
    check(`${ev} outside a room → not-in-room`, !r.ok && r.code === 'not-in-room', r.code);
  }
  await sleep(1500);
  const bad = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { session: 'lt' + rand(), name: '' } });
  const err = await new Promise((res) => { bad.on('connect_error', (e) => res(e.message)); bad.on('connect', () => res('connected')); });
  bad.close();
  check('a page without a valid nickname cannot connect (so cannot join)', err === 'bad-name', err);
  X.close();
}

head('6 capacity');
{
  const A = await client('Cap A'), B = await client('Cap B'), C = await client('Cap C');
  await A.req('room:create', { maxPlayers: 2 });
  r = await B.req('room:join', A.room.code);
  check('second player fits', r.ok);
  r = await C.req('room:join', A.room.code);
  check('third player refused: full', !r.ok && r.code === 'full' && /full/i.test(r.message), r.message);
  r = await A.req('room:settings', { maxPlayers: 3 });
  check('host raises the capacity', r.ok && (await waitFor(() => B.room.maxPlayers === 3)));
  r = await C.req('room:join', A.room.code);
  check('now the third fits', r.ok && (await waitFor(() => A.room.members.length === 3)));
  r = await A.req('room:settings', { maxPlayers: 2 });
  check('capacity cannot drop below the players present', !r.ok && r.code === 'bad-settings' && /already 3/.test(r.message), r.message);
  for (const c of [A, B, C]) c.close();
}

head('7 ready');
{
  r = await G.req('room:ready', true);
  check('ready acknowledged', r.ok);
  check('the host sees it', await waitFor(() => H.member('Gina')?.ready === true));
  r = await G.req('room:ready', false);
  check('not ready again: synced', r.ok && (await waitFor(() => H.member('Gina')?.ready === false)));
  await G.req('room:ready', 'yes');
  await sleep(100);
  check('anything but true counts as not ready', H.member('Gina')?.ready === false);
}

head('8 host only');
{
  r = await G.req('room:settings', { name: 'Mine now' });
  check('a guest cannot change settings', !r.ok && r.code === 'not-host', r.code);
  r = await G.req('room:start', {});
  check('a guest cannot start', !r.ok && r.code === 'not-host', r.code);
  r = await G.req('room:end');
  check('a guest cannot end the game', !r.ok && r.code === 'not-host', r.code);
  // Phase 3.15: round lengths are 1, 3, 5, 10, 15 minutes or unlimited (4 minutes was used here before).
  r = await H.req('room:settings', { name: 'Snow Fort', maxPlayers: 10, roundSeconds: 180 });
  check('the host changes name, capacity and round length; everyone sees them', r.ok && (await waitFor(() => G.room.name === 'Snow Fort' && G.room.maxPlayers === 10 && G.room.roundSeconds === 180)));
  r = await H.req('room:settings', { mode: 'deathmatch' });
  check('switching to an unknown mode is refused', !r.ok && r.code === 'bad-settings' && H.room.mode === 'free-for-all', r.code);
  r = await H.req('room:settings', { hostId: G.room.you, phase: 'playing' });
  await sleep(100);
  check('client claims (host, phase) are ignored', r.ok && H.room.hostId === H.room.you && H.room.phase === 'waiting');
}

head('9 minimum players');
{
  const S = await client('Solo');
  await S.req('room:create', {});
  r = await S.req('room:start', {});
  check('one player cannot start a normal game', !r.ok && r.code === 'not-enough-players' && /2/.test(r.message), r.message);
  r = await S.req('room:start', { solo: true });
  if (soloTesting) {
    check('solo testing: a lone host may start alone', r.ok && (await waitFor(() => S.room.phase === 'playing' && S.inits === 1, 4000)), JSON.stringify(r));
  } else {
    check('solo start refused when solo testing is off', !r.ok && r.code === 'solo-disabled', r.code);
  }
  S.close();
  r = await H.req('room:start', {});
  check('two players, the guest not ready: refused', !r.ok && r.code === 'not-ready', r.code);
  await G.req('room:ready', true);
  r = await H.req('room:start', {});
  check('the host must be ready too', !r.ok && r.code === 'not-ready', r.code);
  r = await H.req('room:start', { solo: true });
  check('solo start with others in the room refused', !r.ok && r.code === (soloTesting ? 'solo-only-alone' : 'solo-disabled'), r.code);
}

head('10 start Free-for-All');
{
  await H.req('room:ready', true);
  await waitFor(() => G.room.members.every((m) => m.ready));
  r = await H.req('room:start', {});
  check('everyone ready: start accepted', r.ok, JSON.stringify(r));
  check('phase starting for everyone', await waitFor(() => G.room.phase === 'starting' && H.room.phase === 'starting', 1000));
  r = await H.req('room:start', {});
  check('a second start is refused', !r.ok && r.code === 'wrong-phase', r.code);
  check('then playing, and both enter the game', await waitFor(() => H.room.phase === 'playing' && G.room.phase === 'playing' && H.inits === 1 && G.inits === 1, 5000));
  check('the game is the Free-for-All world: power-ups and each other only',
    H.init?.powerups.length > 0 && H.init.players.map((p) => p.name).join() === '' && G.init?.players.map((p) => p.name).join() === 'Hosty', `${H.init?.players.map((p) => p.name)} | ${G.init?.players.map((p) => p.name)}`);
  check('the room keeps its players in the lobby view (in game)', H.room.members.length === 2);
  await H.active(); // Phase 3.15: the countdown
}

head('16 simultaneous rooms');
const P = await client('Pia', { look: ALIEN('cherry') });
const Q = await client('Quin', { look: ZOMBIE('swamp') });
await P.req('room:create', {});
const ROOM2 = P.room.code;
await Q.req('room:join', ROOM2);
await P.req('room:ready', true);
await Q.req('room:ready', true);
r = await P.req('room:start', {});
check('a second room starts while the first is playing', r.ok && (await waitFor(() => P.inits === 1 && Q.inits === 1, 5000)) && ROOM2 !== ROOM1);
check('the first room is still playing', H.room.phase === 'playing' && G.room.phase === 'playing');
await P.active();

head('17 no cross-room visibility');
{
  check('world snapshot of room 2 lists only its own players', P.init.players.length === 0 && Q.init.players.map((p) => p.name).join() === 'Pia');
  const t0 = Date.now();
  const sp = H.init.you;
  for (let i = 0; i < 5; i++) { H.move(sp.x, sp.y, sp.z + i * 0.1); await sleep(60); }
  const sq = P.init.you;
  for (let i = 0; i < 5; i++) { P.move(sq.x, sq.y, sq.z + i * 0.1); await sleep(60); }
  await sleep(250);
  check('moves in room 1 reach room 1 only', G.count('player:moved', t0) >= 3 && P.count('player:moved', t0) === 0 && Q.count('player:moved', t0) >= 3);
  const idsOf = (c) => new Set([...c.states.filter(Boolean).flatMap((s) => s.members.map((m) => m.name))]);
  check('room states never mention the other room', [...idsOf(P)].every((n) => n === 'Pia' || n === 'Quin') && [...idsOf(G)].every((n) => n === 'Hosty' || n === 'Gina' || n === 'hosty 2'));
  check('every room state a page gets is its own room', [H, G].every((c) => c.states.filter(Boolean).every((s) => s.code === ROOM1)) && [P, Q].every((c) => c.states.filter(Boolean).every((s) => s.code === ROOM2)));
  check('player counts are per room', H.ev.filter((e) => e.ev === 'world:count').every((e) => e.msg <= 2) && P.ev.filter((e) => e.ev === 'world:count').every((e) => e.msg <= 2));
}

head('18 no score or state leakage');
let tagger = null;
{
  // Room 1: Hosty tags Gina (standing right in front of him).
  const t0 = Date.now();
  const sp = H.init.you;
  H.move(sp.x, sp.y, sp.z, 0);
  G.move(sp.x, sp.y, sp.z + 1, Math.PI);
  await sleep(250);
  H.s.emit('player:swing', 1);
  const ko = await waitFor(() => H.count('player:ko', t0) > 0, 3000);
  const msg = H.ev.find((e) => e.ev === 'player:ko' && e.t >= t0)?.msg;
  check('a knockout in room 1', ko && msg[0] === G.init.you.id && msg[1] === H.init.you.id && msg[2] === 1, JSON.stringify(msg));
  // Room 1: a power-up taken next to it.
  const pu = H.init.powerups[0];
  const t1 = Date.now();
  H.move(pu[2], pu[3], pu[4]);
  await sleep(120);
  H.s.emit('powerup:collect', pu[0]);
  check('a power-up taken in room 1', await waitFor(() => G.count('powerup:taken', t1) > 0, 2000));
  await sleep(300);
  check('room 2 heard of neither', P.count('player:ko') === 0 && Q.count('player:ko') === 0 && P.count('powerup:taken') === 0 && Q.count('powerup:taken') === 0 && P.count('player:swung') === 0);
  check('room 2 still has all its power-ups', P.init.powerups.length === H.init.powerups.length);
  // Scores in room 2 stay zero: a fresh page joining room 2 sees 0 / 0 for both.
  const R = await client('Rudi');
  await R.req('room:join', ROOM2);
  await waitFor(() => R.inits === 1, 4000);
  check('room 2 scores untouched', R.init?.players.length === 2 && R.init.players.every((p) => p.ko === 0 && p.out === 0), JSON.stringify(R.init?.players.map((p) => [p.name, p.ko, p.out])));
  check('a player joining a running Free-for-All goes straight into the game (drop-in)', R.room.phase === 'playing' && R.inits === 1);
  await R.req('room:leave');
  R.close();
  tagger = { ko: 1 };
}

head('15 reconnection');
{
  // In a running game: Hosty drops and comes back with the same session; his place, name and score are kept.
  const sess = H.session;
  const idBefore = H.room.you;
  H.close();
  check('the other player sees the drop; the host role moves to Gina', await waitFor(() => G.member('Hosty')?.connected === false && G.room.hostId === G.room.you, 2000));
  check('room:host names the previous host', G.hosts.at(-1)?.name === 'Gina' && G.hosts.at(-1)?.previous === 'Hosty', JSON.stringify(G.hosts.at(-1)));
  const H3 = await client('Hosty', { session: sess });
  check('back in the same room at once', H3.room?.code === ROOM1 && H3.me()?.name === 'Hosty' && H3.room.members.length === 2, JSON.stringify(H3.room?.members.map((m) => m.name)));
  check('and back in the game with his score', (await waitFor(() => H3.inits === 1, 3000)) && H3.init.you.ko === tagger.ko, `ko ${H3.init?.you.ko}`);
  check('one host only: Gina keeps it, Hosty is a player now', hosts(H3.room).join() === 'Gina' && H3.room.you !== idBefore);
  H = H3; // the live connection from here on
}

head('11 leaving');
{
  const t0 = Date.now();
  r = await Q.req('room:leave');
  check('leave acknowledged; the page is in no room', r.ok && Q.room === null);
  check('the others see one fewer player and the game drops them', await waitFor(() => P.room.members.length === 1 && P.count('player:left', t0) === 1, 2000));
  const n = Q.ev.length;
  P.move(P.init.you.x, P.init.you.y, P.init.you.z + 0.5);
  await sleep(200);
  check('a page that left gets nothing more from the game', Q.ev.slice(n).every((e) => !e.ev.startsWith('player:') && !e.ev.startsWith('powerup')));
  r = await Q.req('room:join', ROOM2);
  check('and may join again', r.ok && (await waitFor(() => Q.inits === 2, 3000)));
}

head('12 back to the lobby');
{
  const H4 = H; // now a guest; Gina is host
  r = await H4.req('room:end');
  check('only the host can end the game', !r.ok && r.code === 'not-host');
  const t0 = Date.now();
  r = await G.req('room:end');
  check('host ends the game: everyone is back in the waiting lobby', r.ok && (await waitFor(() => H4.room.phase === 'waiting' && G.room.phase === 'waiting', 2000)));
  check('ready states cleared, members kept', H4.room.members.length === 2 && H4.room.members.every((m) => !m.ready));
  H4.move(0, 0, 0);
  await sleep(200);
  check('no more game messages in the lobby', G.count('player:moved', t0 + 50) === 0);
  await G.req('room:ready', true);
  await H4.req('room:ready', true);
  await sleep(100);
  r = await G.req('room:start', {});
  check('and can start again: a fresh game (scores reset)', r.ok && (await waitFor(() => H4.inits === 2 && G.inits === 2, 4000)) && H4.init.you.ko === 0 && G.init.players.every((p) => p.ko === 0 && p.out === 0));
  check('room 2 was not affected', P.room.phase === 'playing' && P.room.code === ROOM2);
}

head('13 host transfer');
{
  const A = await client('Ann'), B = await client('Ben'), C = await client('Cat');
  await A.req('room:create', {});
  const code = A.room.code;
  await B.req('room:join', code);
  await C.req('room:join', code);
  await waitFor(() => A.room.members.length === 3);
  r = await A.req('room:leave');
  check('host leaves: the earliest joiner (Ben) becomes host', r.ok && (await waitFor(() => B.room.hostId === B.room.you && C.room.hostId === B.room.you, 2000)));
  check('exactly one host, and everyone heard', hosts(B.room).join() === 'Ben' && hosts(C.room).join() === 'Ben' && C.hosts.at(-1)?.previous === 'Ann');
  r = await B.req('room:settings', { name: 'Ben rules' });
  check('the new host has the host actions', r.ok);
  r = await C.req('room:settings', { name: 'Cat rules' });
  check('the others still do not', !r.ok && r.code === 'not-host');
  const bSession = B.session;
  B.close();
  check('host drops: Cat takes over', await waitFor(() => C.room.hostId === C.room.you && hosts(C.room).join() === 'Cat', 2000));
  const B2 = await client('Ben', { session: bSession });
  check('Ben comes back as a player, never a second host', hosts(B2.room).join() === 'Cat' && hosts(C.room).join() === 'Cat' && !B2.me().host);
  // Host-transfer and cleanup race: both leave, the room empties.
  await C.req('room:leave');
  check('last member is host by default', await waitFor(() => B2.room.hostId === B2.room.you, 1000));
  B2.close();
  A.close();
  C.close();
}

head('14 empty-room cleanup');
let cleanupChecks = null;
{
  // Room L: everyone leaves. Room D: everyone just disconnects (their places are reserved).
  const L = await client('Lee');
  await L.req('room:create', {});
  const lCode = L.room.code;
  await L.req('room:leave');
  const Lb = await client('Lou');
  r = await Lb.req('room:join', lCode);
  check('an empty room is still there for a while', r.ok && Lb.room.members.length === 1 && Lb.room.hostId === Lb.room.you);
  await Lb.req('room:leave');
  const Dc = await client('Dee');
  await Dc.req('room:create', {});
  const dCode = Dc.room.code;
  const dSession = Dc.session;
  Dc.close();
  const emptiedAt = Date.now();
  cleanupChecks = async () => {
    await sleep(Math.max(0, emptiedAt + CLEANUP_MS + 1500 - Date.now()));
    const Z = await client('Zoe');
    let r = await Z.req('room:join', lCode);
    check(`room emptied by leaving is gone after ${CLEANUP_MS} ms`, !r.ok && r.code === 'not-found', r.code);
    await sleep(300);
    r = await Z.req('room:join', dCode);
    check('room emptied by disconnects is gone too', !r.ok && r.code === 'not-found', r.code);
    Z.close();
    const back = await client('Dee', { session: dSession });
    check('a page coming back after cleanup is in no room', back.room === null);
    back.close();
    Lb.close();
  };
}

// =============================================================================================
// Part 2: the UI in Chrome
// =============================================================================================

const browsers = [];
async function page(label, { size = { width: 1366, height: 768 } } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport: size, deviceScaleFactor: 1 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin }).catch(() => {});
  const p = await ctx.newPage();
  p.label = label;
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  await load(p);
  return p;
}
async function load(p) {
  await p.goto(`${base}?quality=${quality}`);
  await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
}
const L = (p) => p.evaluate(() => window.koreez.lobby());
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name) }); };
const waitL = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const text = (p, sel) => p.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? null, sel);
/** A spot `d` m in front of a player (and `side` m to the right), facing back at them: [x, y, z, yaw]. */
const ahead = (p, d, side) => [p.x + Math.sin(p.yaw) * d - Math.cos(p.yaw) * side, p.y, p.z + Math.cos(p.yaw) * d + Math.sin(p.yaw) * side, p.yaw + Math.PI];
/** In-game screenshots: headless Chrome never locks the mouse, so the pause menu would cover the view. */
const hideMenu = (p) => p.addStyleTag({ content: '#esc-menu{display:none!important}' });
const showMenu = (p) => p.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent.includes('#esc-menu{display:none') && s.remove()));

head('welcome');
const [A, B] = await Promise.all([page('A'), page('B')]);
{
  const w = await A.evaluate(() => ({ welcome: !document.getElementById('welcome').hidden, play: document.getElementById('play').textContent, lobby: window.koreez.lobby().visible }));
  check('the welcome screen comes first; its button leads to the game modes', w.welcome && !w.lobby && /game mode/i.test(w.play), w.play);
  await A.fill('#nickname', 'Anna');
  await sleep(1200); // the loading screen fades out
  await shot(A, '01-welcome.png');
  await A.click('#play');
}

head('1 mode selection (UI)');
{
  check('the lobby opens and connects', await waitL(A, () => { const l = window.koreez.lobby(); return l.visible && l.link === 'connected' && l.screen === 'modes'; }));
  check('the art of all three cards is rendered', await waitL(A, () => window.koreez.lobby().cards.every((c) => c.art), null, 20000));
  const l = await L(A);
  check('not in a game yet', !l.playing && l.room === null && (await A.evaluate(() => window.koreez.net().status)) !== 'connected');
  // Phase 3.19.2: Survival replaced Infection, in its place (third); there is no fourth card.
  check('exactly three cards in order: Free-for-All, Aliens vs. Zombies, Survival (Phase 3.19.2)', l.cards.map((c) => c.id).join() === 'free-for-all,aliens-vs-zombies,survival');
  check('no Infection card or text on the mode screen', await A.evaluate(() => !document.querySelector('[data-mode="infection"]') && !/infect/i.test(document.getElementById('lobby').textContent)));
  check('Free-for-All can be created', l.cards[0].available && l.cards[0].enabled && /create/i.test(l.cards[0].button));
  // Phase 3.16: Aliens vs. Zombies too; Phase 3.19.1: Survival.
  check('Aliens vs. Zombies can be created (Phase 3.16)', l.cards[1].available && l.cards[1].enabled && /create/i.test(l.cards[1].button));
  check('Survival can be created (Phase 3.19.1)', [l.cards[2]].every((c) => c.available && c.enabled && /create/i.test(c.button)));
  const cardText = await A.evaluate(() => [...document.querySelectorAll('.lb-card')].map((c) => c.textContent.replace(/\s+/g, ' ')));
  check('cards show name, description, players and duration', /Free-for-All.*2–16 players.*5 min/.test(cardText[0]) && /Aliens vs\. Zombies.*Two teams.*2–16 players.*5 min/.test(cardText[1]) && /Survival.*1–16 players.*waves/.test(cardText[2]), cardText.map((t) => t.slice(0, 60)).join(' | '));
  check('availability badges: all three are Available, none says Coming soon', cardText.every((t) => /available/i.test(t) && !/coming soon/i.test(t)));
  check('the Survival card says what it is (team up against computer-controlled zombies)', /Team up against the horde/.test(cardText[2]) && /computer-controlled/.test(cardText[2]));
  check('profile bar shows the nickname and species', (await text(A, '#lb-name')) === 'Anna' && /alien/i.test(await text(A, '#lb-species')));
  await shot(A, '02-modes.png');
  await A.click('.lb-card[data-mode="survival"] .lb-card-btn');
  const svForm = () => { const max = document.getElementById('lb-create-max'); return { screen: window.koreez.lobby().screen, mode: document.getElementById('lb-create-mode').dataset.mode, min: max.min, max: max.max }; };
  check('choosing the Survival card opens its room creation (1–16 players)', await waitL(A, () => { const max = document.getElementById('lb-create-max'); return window.koreez.lobby().screen === 'create' && document.getElementById('lb-create-mode').dataset.mode === 'survival' && max.min === '1' && max.max === '16'; }), JSON.stringify(await A.evaluate(svForm)));
  check('the Survival form hides the whole Round length field, dropdown included', await waitL(A, () => !document.getElementById('lb-create-duration').checkVisibility() && !document.getElementById('lb-create-duration-label').checkVisibility()));
  await A.click('#lb-create-back');
  check('and Back returns to the modes', await waitL(A, () => window.koreez.lobby().screen === 'modes'));
}

head('2 creation (UI)');
let code = '';
{
  await A.click('.lb-card[data-mode="free-for-all"] .lb-card-btn');
  check('Create room screen', (await L(A)).screen === 'create');
  const seg = await A.evaluate(() => [...document.querySelectorAll('#lb-create-fields .lb-seg-btn')].map((b) => ({ m: b.dataset.mode, d: b.disabled, c: b.getAttribute('aria-checked') })));
  check('mode selector: exactly three modes, Free-for-All chosen, the other two selectable (Phase 3.19.2)', seg.length === 3 && seg.map((s) => s.m).join() === 'free-for-all,aliens-vs-zombies,survival' && seg[0].c === 'true' && seg.every((s) => !s.d), JSON.stringify(seg));
  check('defaults: 8 players, 5 minutes', (await A.inputValue('#lb-create-max')) === '8' && (await A.inputValue('#lb-create-duration')) === '300');
  // The Round length field (caption and dropdown) shows for Free-for-All and Aliens vs. Zombies, and hides for Survival.
  const durVisible = () => A.evaluate(() => ['lb-create-duration', 'lb-create-duration-label'].map((id) => document.getElementById(id).checkVisibility()));
  check('Free-for-All shows the Round length field', (await durVisible()).every(Boolean), JSON.stringify(await durVisible()));
  for (const [m, shown] of [['survival', false], ['aliens-vs-zombies', true], ['survival', false], ['free-for-all', true]]) {
    await A.click(`#lb-create-fields .lb-seg-btn[data-mode="${m}"]`);
    await waitL(A, (mm) => document.querySelector(`#lb-create-fields .lb-seg-btn[data-mode="${mm}"]`).getAttribute('aria-checked') === 'true', m);
    const v = await durVisible();
    check(`switching to ${m}: Round length field ${shown ? 'shown' : 'hidden (caption and dropdown)'}`, v.every((x) => x === shown), JSON.stringify(v));
  }
  check('back on Free-for-All: 5 minutes again', (await A.inputValue('#lb-create-duration')) === '300');
  await A.fill('#lb-create-name', 'A name that is far too long for it');
  await A.press('#lb-create-name', 'Tab');
  await A.click('#lb-create-go');
  check('a too-long name shows a validation message', await waitL(A, () => /24/.test(window.koreez.lobby().messages.create)), (await L(A)).messages.create);
  check('and no room was made', (await L(A)).screen === 'create' && (await L(A)).room === null);
  await A.fill('#lb-create-name', 'Snowball Alley');
  await A.press('#lb-create-name', 'Tab');
  await A.click('#lb-create-fields .lb-step[aria-label="More players"]');
  await A.click('#lb-create-fields .lb-step[aria-label="More players"]');
  await A.selectOption('#lb-create-duration', '180');
  check('stepper raises the capacity', (await A.inputValue('#lb-create-max')) === '10');
  await shot(A, '03-create.png');
  await A.click('#lb-create-go');
  check('room created: the waiting lobby', await waitL(A, () => window.koreez.lobby().screen === 'room'));
  const l = await L(A);
  code = l.room?.code ?? '';
  check('room has the chosen settings', l.room?.name === 'Snowball Alley' && l.room.maxPlayers === 10 && l.room.roundSeconds === 180 && l.room.mode === 'free-for-all', JSON.stringify(l.room && { n: l.room.name, m: l.room.maxPlayers, r: l.room.roundSeconds }));
  check('the code is shown', CODE_RE.test(code) && (await text(A, '#lb-room-code')) === code);
  check('count and mode shown', (await text(A, '#lb-count')) === '1 / 10' && /Free-for-All/.test(await text(A, '#lb-room-mode')));
  check('host: Start shown but disabled alone; solo button follows the server', l.start.shown && !l.start.enabled && l.solo === soloTesting);
  await A.click('#lb-copy');
  await sleep(150);
  const copied = await A.evaluate(async () => { try { return await navigator.clipboard.readText(); } catch { return null; } });
  const toast = (await L(A)).messages.toast;
  check('Copy puts the code on the clipboard', copied === code || (copied === null && toast.includes(code)), `${copied} / ${toast}`);
}

head('4/5/6 joining (UI)');
{
  await B.evaluate(() => window.koreez.chooseSpecies('zombie', false));
  await B.fill('#nickname', 'Zed');
  await B.click('#play');
  await waitL(B, () => window.koreez.lobby().link === 'connected');
  await B.click('#lb-to-join');
  check('Join screen', (await L(B)).screen === 'join');
  await B.fill('#lb-code', 'AB1');
  await B.click('#lb-join-go');
  check('a malformed code: message', await waitL(B, () => window.koreez.lobby().messages.join.length > 0), (await L(B)).messages.join);
  let missing = 'ZZZZZ';
  if (missing === code) missing = 'YYYYY';
  await B.fill('#lb-code', missing);
  await B.click('#lb-join-go');
  check('an unknown code: "no room" message, still on the join screen', await waitL(B, (m) => /no room|not found|check/i.test(window.koreez.lobby().messages.join) && window.koreez.lobby().screen === 'join', missing), (await L(B)).messages.join);
  // A full room, made by two raw players.
  const F1 = await client('Full 1'), F2 = await client('Full 2');
  await F1.req('room:create', { maxPlayers: 2 });
  await F2.req('room:join', F1.room.code);
  await B.fill('#lb-code', F1.room.code);
  await B.click('#lb-join-go');
  check('a full room: "full" message', await waitL(B, () => /full/i.test(window.koreez.lobby().messages.join)), (await L(B)).messages.join);
  F1.close();
  F2.close();
  await B.fill('#lb-code', `${code.slice(0, 2).toLowerCase()}-${code.slice(2).toLowerCase()}`);
  await shot(B, '04-join.png');
  await B.click('#lb-join-go');
  check('joined with the lowercase code', await waitL(B, (c) => window.koreez.lobby().room?.code === c && window.koreez.lobby().screen === 'room', code));
  check('the host sees Zed the zombie', await waitL(A, () => window.koreez.lobby().room.members.some((m) => m.name === 'Zed' && m.species === 'zombie')));
  const g = await L(B);
  const disabled = await B.evaluate(() => ['lb-room-name', 'lb-room-max', 'lb-room-duration'].every((id) => document.getElementById(id).disabled) && [...document.querySelectorAll('#lb-settings .lb-seg-btn, #lb-settings .lb-step')].every((b) => b.disabled));
  check('a guest sees the settings read-only and no Start button', disabled && !g.start.shown && !g.solo);
}

head('7 ready and lobby sync (UI)');
const C = await client('Cosmo', { look: ALIEN('golden', { hat: 'cap', headphones: 'headphones' }) });
const D = await client('Mabel', { look: ZOMBIE('lilac', { hat: 'cowboy-hat' }) });
await C.req('room:join', code);
await D.req('room:join', code);
{
  check('four players listed with species', await waitL(A, () => window.koreez.lobby().room.members.length === 4));
  check('count 4 / 10, six open slots', (await text(A, '#lb-count')) === '4 / 10' && (await A.locator('.lb-member.open').count()) === 6);
  await B.click('#lb-ready');
  check('Zed ready: shown on the host page', await waitL(A, () => window.koreez.lobby().room.members.find((m) => m.name === 'Zed')?.ready === true));
  check("Zed's button is pressed", await waitL(B, () => window.koreez.lobby().ready.pressed));
  await C.req('room:ready', true);
  await D.req('room:ready', true);
  await waitL(A, () => window.koreez.lobby().room.members.filter((m) => m.ready).length === 3);
  const hostRow = await A.evaluate(() => [...document.querySelectorAll('.lb-member')].filter((li) => li.querySelector('.lb-host')).map((li) => li.querySelector('.lb-member-name').textContent));
  check('host badge on Anna only', hostRow.join() === 'Anna');
  const pills = await A.evaluate(() => [...document.querySelectorAll('.lb-member:not(.open)')].map((li) => [li.querySelector('.lb-member-name').textContent, li.querySelector('.lb-pill').textContent]));
  check('ready pills', JSON.stringify(pills) === JSON.stringify([['Anna', 'Not ready'], ['Zed', '✓ Ready'], ['Cosmo', '✓ Ready'], ['Mabel', '✓ Ready']]), JSON.stringify(pills));
  const l = await L(A);
  check('Start disabled while the host is not ready; status says why', !l.start.enabled && /ready/i.test(l.status), l.status);
  check('avatars rendered for every player', await waitL(A, () => [...document.querySelectorAll('.lb-member-av')].every((i) => i.src.startsWith('data:image')), null, 15000));
  // The host changes the room's name and capacity: guests see it.
  await A.fill('#lb-room-name', 'Snowball Alley 2');
  await A.press('#lb-room-name', 'Tab');
  await A.click('#lb-settings .lb-step[aria-label="More players"]');
  check('settings changes reach the guests', await waitL(B, () => document.getElementById('lb-room-name-title').textContent === 'Snowball Alley 2' && document.getElementById('lb-count').textContent === '4 / 11'));
  await shot(A, '05-room-host.png');
  await shot(B, '06-room-guest.png');
}

head('10 start (UI)');
{
  await A.click('#lb-ready');
  check('everyone ready: Start enabled', await waitL(A, () => window.koreez.lobby().start.enabled));
  await A.evaluate(() => { window.__noReload = 1; });
  await B.evaluate(() => { window.__noReload = 1; });
  await A.click('#lb-start');
  check('"Starting…" shown', await waitL(A, () => !document.getElementById('lb-starting').hidden, null, 1500));
  check('both pages enter the game', await waitL(A, () => window.koreez.lobby().playing && window.koreez.net().status === 'connected', null, 10000) && (await waitL(B, () => window.koreez.lobby().playing && window.koreez.net().status === 'connected', null, 10000)));
  await sleep(800);
  const l = await L(A);
  check('lobby hidden in game; HUD shows the room', !l.visible && l.hudRoom === `Room ${code}`, l.hudRoom);
  const names = await A.evaluate(() => window.koreez.net().remotes.map((r) => r.name).sort().join());
  check('the game has exactly this room\'s players', names === 'Cosmo,Mabel,Zed', names);
  check('raw players are in the game too', (await waitFor(() => C.inits === 1 && D.inits === 1, 3000)));
  await C.active(); // Phase 3.15: the countdown
  check('the Free-for-All is the existing game: power-ups in town, scoreboard roster', await waitL(A, () => window.koreez.powerups().list.length > 0 && window.koreez.game().roster.length === 4, null, 4000));
  // B walks up to A for the picture.
  const me = await A.evaluate(() => window.koreez.net().you);
  if (me) {
    C.move(...ahead(me, 4.2, -1.4));
    D.move(...ahead(me, 5, 1.6));
  }
  await sleep(600);
  await hideMenu(A);
  await shot(A, '07-game.png');
  await showMenu(A);
  check('the pause menu names the room and offers End and Leave to the host', await A.evaluate(() => !document.getElementById('esc-end').hidden && !document.getElementById('esc-leave').hidden && /Room/.test(document.getElementById('esc-room').textContent)));
  check('a guest\'s pause menu has Leave but not End', await B.evaluate(() => document.getElementById('esc-end').hidden && !document.getElementById('esc-leave').hidden));
  await shot(A, '08-game-menu.png');
}

head('16/17 two rooms (UI)');
{
  const E = await page('E');
  await E.evaluate(() => window.koreez.chooseSpecies('zombie', false));
  await E.fill('#nickname', 'Echo');
  await E.click('#play');
  await waitL(E, () => window.koreez.lobby().link === 'connected');
  await E.click('.lb-card[data-mode="free-for-all"] .lb-card-btn');
  await E.click('#lb-create-go');
  await waitL(E, () => window.koreez.lobby().screen === 'room');
  const code2 = (await L(E)).room.code;
  const F = await client('Fern', { look: ALIEN('emerald') });
  await F.req('room:join', code2);
  await F.req('room:ready', true);
  await waitL(E, () => window.koreez.lobby().room.members.length === 2);
  await E.click('#lb-ready');
  await waitL(E, () => window.koreez.lobby().start.enabled);
  await E.click('#lb-start');
  check('second room in the game', await waitL(E, () => window.koreez.lobby().playing && window.koreez.net().status === 'connected', null, 10000) && code2 !== code);
  await sleep(800);
  const eNames = await E.evaluate(() => window.koreez.net().remotes.map((r) => r.name).sort().join());
  const aNames = await A.evaluate(() => window.koreez.net().remotes.map((r) => r.name).sort().join());
  check('room 2 sees only Fern; room 1 still sees its own three', eNames === 'Fern' && aNames === 'Cosmo,Mabel,Zed', `${eNames} | ${aNames}`);
  check('HUD counts are per room', /2 players/.test(await text(E, '#net-text')) && /4 players/.test(await text(A, '#net-text')), `${await text(E, '#net-text')} | ${await text(A, '#net-text')}`);
  const meE = await E.evaluate(() => window.koreez.net().you);
  if (meE) F.move(...ahead(meE, 4.5, 0.9));
  await sleep(600);
  if (shots) {
    await hideMenu(A);
    await hideMenu(E);
    const [a, e] = await Promise.all([A.screenshot({ type: 'jpeg', quality: 85 }), E.screenshot({ type: 'jpeg', quality: 85 })]);
    await showMenu(A);
    // Two 668 px wide shots (1366 × 768 scaled) with captions: 376 + 26 + 28 px of padding.
    const ctx = await browsers[0].newContext({ viewport: { width: 1366, height: 436 } });
    const sheet = await ctx.newPage();
    const img = (buf, label) => `<figure><img src="data:image/jpeg;base64,${buf.toString('base64')}"><figcaption>${label}</figcaption></figure>`;
    await sheet.setContent(`<style>body{margin:0;min-height:100vh;box-sizing:border-box;background:#211a33;display:flex;align-items:flex-start;gap:10px;padding:10px 10px 18px;font:700 15px system-ui;color:#fff}figure{margin:0;flex:1}img{width:100%;border-radius:10px;display:block}figcaption{margin-top:6px;text-align:center}</style>${img(a, `Room ${code}: Anna, Zed, Cosmo, Mabel`)}${img(e, `Room ${code2}: Echo, Fern`)}`);
    await sheet.screenshot({ path: join(shots, '09-two-rooms.png') });
    await ctx.close();
  }
  F.close();
  await browsers.at(-1).close();
  browsers.pop();
}

head('12 end and leave (UI)');
{
  await A.click('#esc-end');
  check('host ends the game: both pages back in the room lobby, no reload', await waitL(A, () => { const l = window.koreez.lobby(); return l.visible && l.screen === 'room' && !l.playing && l.room.phase === 'waiting' && window.__noReload === 1; }) && (await waitL(B, () => { const l = window.koreez.lobby(); return l.visible && l.screen === 'room' && !l.playing && window.__noReload === 1; })));
  check('not in a game world any more', (await A.evaluate(() => window.koreez.net().status)) !== 'connected' && (await A.evaluate(() => window.koreez.net().remotes.length)) === 0);
  check('ready states cleared', (await L(A)).room.members.every((m) => !m.ready) && !(await L(B)).ready.pressed);
  check('the raw players are back in the lobby too', await waitFor(() => C.room.phase === 'waiting' && D.room.phase === 'waiting', 2000));
  await B.click('#lb-leave');
  check('Leave: Zed is back on the game modes', await waitL(B, () => { const l = window.koreez.lobby(); return l.screen === 'modes' && l.room === null && window.__noReload === 1; }));
  check('the host sees three players', await waitL(A, () => window.koreez.lobby().room.members.length === 3));
}

head('19 customization persistence');
{
  // Customize from the room's lobby: back in the same room, everyone sees the new look.
  await A.click('#lb-customize');
  check('Customize opens the character editor over the lobby', await waitL(A, () => !document.getElementById('welcome').hidden && !window.koreez.lobby().visible));
  // The Santa Claus costume, from the editor's own button (it may sit on the Christmas tab).
  await A.evaluate(() => [...document.querySelectorAll('.cz-preset')].find((b) => b.textContent.includes('Santa Claus')).click());
  await A.click('#play'); // Apply
  check('Apply returns to the same room', await waitL(A, (c) => { const l = window.koreez.lobby(); return l.visible && l.screen === 'room' && l.room.code === c; }, code));
  check('the others see the new look in the lobby', await waitFor(() => C.member('Anna')?.look[1] === 'santa-hat', 3000), JSON.stringify(C.member('Anna')?.look));
  // Zed reloads: nickname, species and look are remembered; Play goes straight to the lobby.
  const before = await B.evaluate(() => window.koreez.look().applied);
  await load(B);
  const w = await B.evaluate(() => ({ nick: document.getElementById('nickname').value, species: window.koreez.species().species, look: window.koreez.look().selected }));
  check('after a reload: nickname and species remembered', w.nick === 'Zed' && w.species === 'zombie', JSON.stringify({ nick: w.nick, species: w.species }));
  check('and the whole look', JSON.stringify(w.look) === JSON.stringify(before));
  await B.click('#play');
  check('Play goes straight to the game modes, no customization needed', await waitL(B, () => { const l = window.koreez.lobby(); return l.visible && l.screen === 'modes' && l.link === 'connected'; }));
  check('profile bar shows Zed the zombie', (await text(B, '#lb-name')) === 'Zed' && /zombie/i.test(await text(B, '#lb-species')));
  // Edit character from the lobby: the welcome screen with everything kept, then back.
  await B.click('#lb-edit');
  check('Edit character: welcome screen with the nickname kept', await waitL(B, () => !document.getElementById('welcome').hidden && document.getElementById('nickname').value === 'Zed' && !window.koreez.lobby().visible));
  await B.click('#play');
  check('and back to the lobby', await waitL(B, () => { const l = window.koreez.lobby(); return l.visible && l.link === 'connected'; }));
  r = await (async () => { await B.click('#lb-to-join'); await B.fill('#lb-code', code); await B.click('#lb-join-go'); return waitL(B, () => window.koreez.lobby().screen === 'room'); })();
  check('rejoining the room with the same look', r && (await waitL(A, () => window.koreez.lobby().room.members.find((m) => m.name === 'Zed')?.species === 'zombie')));
}

head('14 cleanup (wait)');
await cleanupChecks();

for (const c of [...clients]) c.close();
for (const b of browsers) await b.close();
check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
