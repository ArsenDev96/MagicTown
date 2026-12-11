// Release smoke test: the public deployment's server, over the wire, with no development aids.
//
//   node tools/tests/release-smoke.mjs <serverUrl> [allowedOrigin]
//
// Run it against a server started like production: NODE_ENV=production, ALLOWED_ORIGINS=<allowedOrigin>, no SOLO_TESTING.
// Checks: /health, the origin rule, room creation and joining, movement reaching the other player, a started round, an
// ended round with results, Play Again, a dropped page coming back (same place, same name), a page leaving, and that the
// development endpoints are absent. Raw Socket.IO clients; the page itself is covered by tools/tests/lobby.mjs.
import { io } from 'socket.io-client';

const server = (process.argv[2] ?? 'http://127.0.0.1:3400').replace(/\/+$/, '');
const allowed = process.argv[3] ?? null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => Math.random().toString(36).slice(2, 10);
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};
const waitFor = async (fn, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(25);
  }
};
const open = (name, { session = 'rs' + rand(), origin } = {}) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session }, extraHeaders: origin ? { Origin: origin } : undefined });
  const c = { s, name, session, room: null, init: null, inits: 0, moved: [] };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => { c.init = m; c.inits++; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
  s.on('player:moved', (m) => c.moved.push(m));
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.state = (st, ms = 8000) => waitFor(() => c.room?.round?.state === st, ms);
});

// 1 health and development endpoints
const health = await fetch(`${server}/health`).then((r) => r.json()).catch(() => null);
check('GET /health answers {ok:true}', health?.ok === true);
const bots = await fetch(`${server}/__bots`).then((r) => r.status).catch(() => 0);
check('the development bot endpoint is not served', bots !== 200, `HTTP ${bots}`);

// 2 origin rule
if (allowed) {
  const bad = await open('Eve', { origin: 'https://not-allowed.example' }).then(() => 'connected', (e) => e.message);
  check('a page from another origin is refused', bad !== 'connected', String(bad));
  const good = await open('Gus', { origin: allowed }).then((c) => (c.s.disconnect(), 'ok'), (e) => e.message);
  check('a page from the allowed origin connects', good === 'ok', String(good));
}

// 3 a game: create, join, start, move, finish, rematch
const A = await open('Ann', { origin: allowed ?? undefined });
const B = await open('Bob', { origin: allowed ?? undefined });
const made = await A.req('room:create', {});
await waitFor(() => A.room?.code);
check('a room is created with a code', made.ok && /^[A-Z0-9]{4,8}$/.test(A.room?.code ?? ''), A.room?.code);
const joined = await B.req('room:join', A.room.code);
check('a second player joins by the code', joined.ok && (await waitFor(() => A.room.members.length === 2)));
const refused = await (await open('Zed', { origin: allowed ?? undefined })).req('room:start', {});
check('a player outside any room cannot start a game', !refused.ok, refused.code);
await A.req('room:ready', true); await B.req('room:ready', true);
const started = await A.req('room:start', {});
check('the host starts the game', started.ok, started.code);
check('both pages enter the world', await waitFor(() => A.inits >= 1 && B.inits >= 1));
check('the round counts down and becomes active', (await A.state('active', 9000)) && (await B.state('active', 3000)));
const id = A.init.you.id;
A.s.emit('player:move', [1, 5, 0.1, 5, 0, 0, 0, 0]);
await sleep(80);
A.s.emit('player:move', [2, 6, 0.1, 6, 0, 0, 0, 0]);
check('movement reaches the other player', await waitFor(() => B.moved.some((m) => JSON.stringify(m).includes(String(id)))));
const notHost = await B.req('round:end');
check('only the host can end the round', !notHost.ok, notHost.code);
const ended = await A.req('round:end');
check('the host ends the round: results for everyone', ended.ok && (await A.state('results')) && (await B.state('results')));
check('the results rank both players', (A.room.round.standings?.length ?? 0) === 2);
const again = await A.req('round:rematch');
check('Play Again starts a new round', again.ok && (await waitFor(() => A.room.round?.id === 2 && B.room.round?.id === 2)));
check('the rematch reaches the active state', await A.state('active', 9000));

// 4 a dropped page comes back
const name = B.room.members.find((m) => m.id === B.room.you)?.name;
const sess = B.session;
B.s.disconnect();
check('the room notices the dropped page and keeps its place', await waitFor(() => A.room.members.length === 2, 1500));
const B2 = await open('Bob', { session: sess, origin: allowed ?? undefined });
check('the same page returns to its room and round', await waitFor(() => B2.room?.code === A.room.code && B2.room?.round?.id === 2, 5000));
check('it keeps its name', B2.room.members.find((m) => m.id === B2.room.you)?.name === name);

// 5 leaving
const left = await B2.req('room:leave');
check('a player can leave the room', left.ok && (await waitFor(() => A.room.members.length === 1)));
for (const c of [A, B, B2]) c.s.disconnect();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll release checks passed');
process.exit(failed ? 1 : 0);
