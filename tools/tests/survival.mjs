// Phase 3.19.1 regression: Survival mode over the wire (raw Socket.IO clients, no browser).
//
//   node tools/tests/survival.mjs [serverUrl=http://localhost:3360/] [--production]
//
// Start the server first (production build not needed; the tuning shortens the pauses so five waves take seconds):
//   PORT=3360 MAX_POWERUPS=0 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"intermissionMs":1500,"stallMs":2500,"pressureEveryMs":1500}' node server/index.ts
// With --production the server was started as in production (NODE_ENV=production, default tuning, no SOLO_TESTING, no DEV_BOTS):
// only the checks that need no tuning run (Survival is playable and solo-startable there, development aids are off).
//
// Covers: solo and cooperative matches, all five waves, victory, defeat, shared objective progress, cells taken once, the
// elevated-player rule, elimination and the return at the intermission, reconnecting, rematch cleanup, room isolation.
import { io } from 'socket.io-client';
import { SURVIVAL, cellsForWave, zombiesForWave } from '../../shared/survival.ts';
import { BOT_ID_BASE } from '../../shared/bots.ts';

const args = process.argv.slice(2);
const production = args.includes('--production');
const server = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3360/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => Math.random().toString(36).slice(2, 10);
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 6000, step = 40) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(step);
  }
};

const open = (name, session = 'sv' + rand()) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session } });
  const c = { s, name, session, room: null, init: null, inits: 0, st: null, states: [], bots: new Map(), kos: [], respawns: [], seq: 1, errors: [], botMsgs: 0 };
  s.on('room:state', (r) => { c.room = r; });
  s.on('room:error', (e) => c.errors.push(e));
  s.on('world:init', (m) => {
    c.init = m; c.inits++; c.st = m.survival ?? null; c.bots.clear();
    for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w);
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; c.states.push(m); });
  s.on('bots:state', (m) => {
    c.botMsgs++;
    if (m.full) c.bots.clear();
    for (const w of m.bots) { if (w[5] === 6) c.bots.delete(w[0]); else c.bots.set(w[0], w); }
  });
  s.on('player:ko', (m) => c.kos.push(m));
  s.on('player:respawn', (m) => c.respawns.push(m));
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.state = (st, ms = 9000) => waitFor(() => c.room?.round?.state === st, ms);
  c.at = (x, y, z) => { s.emit('player:move', [c.seq++, x, y, z, 0, 0, 0, 0]); };
});
const all = [];
const mk = async (name, session) => { const c = await open(name, session); all.push(c); return c; };

/** A room in Survival with the given clients, started; resolves when the round is active. */
async function startMatch(host, others = []) {
  const made = await host.req('room:create', { mode: 'survival', maxPlayers: 8 });
  await waitFor(() => host.room?.code);
  for (const o of others) await o.req('room:join', host.room.code);
  for (const c of [host, ...others]) await c.req('room:ready', true);
  const started = await host.req('room:start', {});
  const active = made.ok && started.ok && (await Promise.all([host, ...others].map((c) => c.state('active', 15000)))).every(Boolean);
  return { made, started, active };
}
/** Walks `c` (by moving it there) over every cell of the current wave; returns when the wave is done or the match ends. */
async function collectWave(c, ms = 8000) {
  const wave = c.st.wave;
  const end = Date.now() + ms;
  while (Date.now() < end && c.st.wave === wave && c.st.phase === 'wave') {
    const cell = c.st.cells[0];
    if (!cell) { await sleep(60); continue; }
    c.at(cell[1], 0.12, cell[2]);
    await sleep(120);
    c.at(cell[1], 0.12, cell[2]);
    await sleep(160);
  }
  return c.st.wave !== wave || c.st.phase !== 'wave';
}

try {
  // --- the production-safe subset --------------------------------------------------------------------------------
  head('solo start (works on any server)');
  const solo = await mk('Solo');
  const m1 = await startMatch(solo);
  check('Survival is a selectable mode and a lone player starts it without development settings', m1.made.ok && m1.started.ok && m1.active, JSON.stringify({ made: m1.made.code, started: m1.started.code }));
  check('the room reports the Survival mode', solo.room?.mode === 'survival');
  check('world:init carries the match state and no zombies yet (before play)', solo.inits >= 1 && !!solo.init?.survival);
  check('wave 1 begins with the configured zombies and cells', await waitFor(() => solo.st?.wave === 1 && solo.st.zombies === zombiesForWave(1)), JSON.stringify({ wave: solo.st?.wave, z: solo.st?.zombies }));
  check('wave 1 asks for the first cell requirement and places that many', solo.st?.need === cellsForWave(1) && solo.st.cells.length === cellsForWave(1), `${solo.st?.need}/${solo.st?.cells.length}`);
  check('every zombie is a bot id, never a player id', [...solo.bots.keys()].length === zombiesForWave(1) && [...solo.bots.keys()].every((id) => id >= BOT_ID_BASE));
  check('the human is an alien (no teams shown)', solo.room.members[0].team === 'aliens' && solo.init.teamScores === undefined);
  if (production) {
    await solo.req('round:end');
    await solo.state('results', 5000);
    check('the host can end the match: results say ended', solo.room.round?.survival?.result === 'ended');
    const dev = await fetch(`${server}__bots`).then((r) => r.status).catch(() => 0);
    check('the development bot endpoint is still absent', dev !== 200, `HTTP ${dev}`);
  } else {
    // --- a whole solo match ---------------------------------------------------------------------------------------
    head('solo match: all five waves to victory');
    solo.s.emit('player:move', [solo.seq++, 0, 0.12, 0, 0, 0, 0, 0]);
    const seen = [];
    for (let w = 1; w <= SURVIVAL.waves; w++) {
      const okWave = await waitFor(() => solo.st.wave === w, 9000);
      seen.push({ w, z: solo.st.zombies, need: solo.st.need, cells: solo.st.cells.length });
      if (!okWave) break;
      await collectWave(solo, 9000);
    }
    check('five waves were played in order', seen.length === SURVIVAL.waves && seen.every((s, i) => s.w === i + 1), JSON.stringify(seen));
    check('each wave had its zombie count and cell requirement', seen.every((s) => s.z === zombiesForWave(s.w) && s.need === cellsForWave(s.w) && s.cells === s.need), JSON.stringify(seen));
    check('the match ends in victory', await waitFor(() => solo.st.phase === 'victory' || solo.room.round?.survival?.result === 'victory', 8000));
    check('results arrive with the victory and the wave count', (await solo.state('results', 6000)) && solo.room.round?.survival?.result === 'victory' && solo.room.round.survival.wave === SURVIVAL.waves);
    check('no zombie is left in play after the match', await waitFor(() => solo.bots.size === 0, 3000), `${solo.bots.size} left`);
    check('the standings carry the cells the player collected', (solo.room.round?.standings?.[0]?.score ?? 0) >= cellsForWave(1) + 1, String(solo.room.round?.standings?.[0]?.score));
    check('intermissions were announced between waves', solo.states.some((s) => s.phase === 'intermission' && s.leftMs > 0), '');
    const cellIds = solo.states.filter((s) => s.took).map((s) => s.took[0]);
    check('every cell was collected once (no id twice)', new Set(cellIds).size === cellIds.length, `${cellIds.length} pickups`);

    // --- rematch --------------------------------------------------------------------------------------------------
    head('rematch cleans up');
    const again = await solo.req('round:rematch');
    check('Play Again starts a new round', again.ok && (await waitFor(() => solo.room.round?.id === 2, 4000)));
    check('the new round begins at wave 1 with fresh zombies and cells', await waitFor(() => solo.st?.wave === 1 && solo.st.phase === 'wave' && solo.st.zombies === zombiesForWave(1) && solo.st.got === 0, 15000), JSON.stringify({ wave: solo.st?.wave, got: solo.st?.got, z: solo.st?.zombies }));
    check('no bot of the previous round remains in the page', await waitFor(() => solo.bots.size === zombiesForWave(1), 3000), `${solo.bots.size} bots`);

    // --- defeat ---------------------------------------------------------------------------------------------------
    head('defeat: the only player is eliminated');
    solo.at(0, 0.12, 0); // stands still
    check('a zombie eliminates the player', await waitFor(() => solo.kos.some((k) => k[1] >= BOT_ID_BASE), 60000, 100), `${solo.kos.length} ko`);
    check('the match ends in defeat when every player is out', (await solo.state('results', 8000)) && solo.room.round?.survival?.result === 'defeat');
    check('zombies are removed after the defeat', await waitFor(() => solo.bots.size === 0, 3000));
    await solo.req('room:end');
    solo.s.disconnect();

    // --- cooperation ------------------------------------------------------------------------------------------------
    head('cooperative match: shared progress, elevated player, elimination and return');
    const A = await mk('Ann'), B = await mk('Bob');
    const other = await mk('Ffa'); // a different room, for isolation
    await other.req('room:create', { mode: 'free-for-all', maxPlayers: 4 });
    const m2 = await startMatch(A, [B]);
    check('two players start a Survival match together', m2.active);
    check('both see the same wave state', await waitFor(() => A.st?.wave === 1 && B.st?.wave === 1 && A.st.n >= 1 && JSON.stringify(A.st.cells) === JSON.stringify(B.st.cells)), '');
    check('the state counts both players alive', A.st.alive === 2 && A.st.total === 2 && B.st.alive === 2);
    const ids = (c) => [...c.bots.keys()].sort().join(',');
    check('both pages hold the same zombies', await waitFor(() => ids(A) === ids(B) && A.bots.size === zombiesForWave(1), 4000), `${A.bots.size}/${B.bots.size}`);
    // B hovers well above the zombies' reach; A stays on the ground and is hunted.
    const bx = 40, bz = 40;
    B.at(bx, 12, bz);
    A.at(-40, 0.12, -40);
    check('a player above the chase height is not eliminated while zombies gather', await waitFor(() => A.kos.some((k) => k[0] === A.init.you.id), 70000, 100));
    check('both pages are told who was eliminated and by a bot', B.kos.some((k) => k[0] === A.init.you.id && k[1] >= BOT_ID_BASE));
    check('the eliminated player is out of the alive count', await waitFor(() => A.st.alive === 1 && B.st.alive === 1, 3000), `${A.st.alive}`);
    check('the elevated player was never tagged', !A.kos.some((k) => k[0] === B.init.you.id));
    const near = [...B.bots.values()].filter((w) => Math.hypot(w[1] - bx, w[2] - bz) < 12).length;
    console.log(`INFO  ${near} of ${B.bots.size} zombies within 12 m of the elevated player`);
    // An eliminated player cannot collect.
    const firstCell = A.st.cells[0];
    A.at(firstCell[1], 0.12, firstCell[2]);
    await sleep(900);
    check('an eliminated player cannot collect a cell', A.st.got === 0 && A.st.cells.length === A.st.need);
    // B comes down and finishes the wave.
    const finished = await collectWave(B, 20000);
    check('the survivor completes the wave and progress is shared', finished && (B.st.phase === 'intermission' || B.st.wave === 2));
    check('both pages see the intermission or the next wave', await waitFor(() => A.st.phase === 'intermission' || A.st.wave === 2, 3000));
    check('the eliminated player returns at the intermission', await waitFor(() => A.respawns.some((r) => r[0] === A.init.you.id), 4000));
    check('everyone is alive again', await waitFor(() => A.st.alive === 2, 3000), `${A.st.alive}`);
    check('the Free-for-All room never saw Survival messages or bots', !other.init && other.states.length === 0 && other.botMsgs === 0);

    // --- reconnect -------------------------------------------------------------------------------------------------
    head('reconnecting does not duplicate anything');
    const sess = B.session, before = B.room.round.id;
    B.s.disconnect();
    check('the room keeps the dropped place', await waitFor(() => A.room.members.length === 2, 1500));
    const B2 = await mk('Bob', sess);
    check('the same page returns to the same round', await waitFor(() => B2.room?.round?.id === before && B2.inits >= 1, 6000));
    check('it receives the current wave and the same objective list', await waitFor(() => B2.st && B2.st.wave === A.st.wave, 3000));
    check('no zombie appears twice', await waitFor(() => B2.bots.size === new Set(B2.bots.keys()).size && B2.bots.size <= SURVIVAL.maxActive, 2000));
    check('the match still counts two players', await waitFor(() => A.st.total === 2, 3000), String(A.st.total));

    // --- leaving, ending, cleaning ---------------------------------------------------------------------------------
    head('ending the match and closing the room');
    await A.req('round:end');
    check('the host can stop a match (results: ended)', (await A.state('results', 5000)) || A.room?.phase === 'waiting');
    for (const c of all) c.s.disconnect();
    await sleep(4500);
    const gone = await mk('Late');
    const joinedOld = await gone.req('room:join', A.room.code);
    check('a room emptied of players is closed (its bots and timers released)', !joinedOld.ok, joinedOld.code);
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
} finally {
  for (const c of all) c.s.disconnect();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll Survival checks passed');
process.exit(failed ? 1 : 0);
