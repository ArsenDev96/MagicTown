// Release smoke test: the public deployment's server, over the wire, with no development aids.
//
//   node tools/tests/release-smoke.mjs <serverUrl> [allowedOrigin]
//
// Run it against a server started like production: NODE_ENV=production, ALLOWED_ORIGINS=<allowedOrigin>, no SOLO_TESTING.
// Checks: /health, the origin rule, room creation and joining, movement reaching the other player, a started round, an
// ended round with results, Play Again, a dropped page coming back (same place, same name), a page leaving, and that the
// development endpoints are absent. Raw Socket.IO clients; the page itself is covered by tools/tests/lobby.mjs.
// v0.4.0 (Phase 3.20) adds: quick play and solo starts refused, an Aliens vs. Zombies round (one player per team), and a solo
// Survival match with the server's own zombies and no development bots (the standard first wave, so a SURVIVAL_TUNING left in the
// environment is ignored; the solo pause and its refusal for two players; elimination, results and a clean rematch).
import { io } from 'socket.io-client';
import { zombiesForWave } from '../../shared/survival.ts';
import { BotState } from '../../shared/bots.ts';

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
const open = (name, { session = 'rs' + rand(), origin, quick } = {}) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session, ...(quick !== undefined ? { quick } : {}) }, extraHeaders: origin ? { Origin: origin } : undefined });
  const c = { s, name, session, room: null, init: null, inits: 0, moved: [], errors: [], st: null, bots: new Map(), hp: null, hits: [], drop: null, healths: [], kos: [], respawns: [], taken: [], zhits: [], seq: 0, sw: 0 };
  c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
  c.swing = () => s.emit('player:swing', ++c.sw);
  s.on('room:error', (e) => c.errors.push(e));
  s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; });
  s.on('bots:state', (m) => { if (m.full) c.bots.clear(); for (const w of m.bots) { if (w[5] === BotState.Inactive) c.bots.delete(w[0]); else c.bots.set(w[0], [...w]); } });
  s.on('player:health', (m) => { c.healths.push({ m, t: Date.now() }); });
  s.on('player:ko', (m) => c.kos.push(m));
  s.on('player:respawn', (m) => c.respawns.push(m));
  s.on('powerup:taken', (m) => c.taken.push(m));
  s.on('zombie:hit', (m) => c.zhits.push(m));
  s.on('player:health', (m) => { if (m[0] === c.init?.you.id) { c.hp = m[1]; if (m[3] === 'hit') c.hits.push(Date.now()); } });
  s.on('disconnect', (reason) => { if (reason !== 'io client disconnect') c.drop = { reason, at: Date.now() }; });
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => { c.init = m; c.inits++; c.st = m.survival ?? null; c.hp = m.you.hp ?? null; c.bots.clear(); for (const w of m.bots?.bots ?? []) if (w[5] !== BotState.Inactive) c.bots.set(w[0], [...w]); if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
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

// 6 development aids are refused
const Q = await open('Quinn', { origin: allowed ?? undefined, quick: '' });
check('quick play is refused (no game, the solo-disabled reason)', await waitFor(() => Q.errors.some((e) => e.code === 'solo-disabled'), 3000) && !Q.room, JSON.stringify(Q.errors));
await Q.req('room:create', {});
await waitFor(() => Q.room?.code);
const solo = await Q.req('room:start', { solo: true });
check('a solo start of a two-player mode is refused', !solo.ok && solo.code === 'solo-disabled', solo.code);
Q.s.disconnect();

// 7 Aliens vs. Zombies: one player per team
const T1 = await open('Tara', { origin: allowed ?? undefined });
const T2 = await open('Theo', { origin: allowed ?? undefined });
const tm = await T1.req('room:create', { mode: 'aliens-vs-zombies' });
await waitFor(() => T1.room?.code);
await T2.req('room:join', T1.room.code);
await waitFor(() => T1.room?.members.length === 2);
const teams = T1.room.members.map((m) => m.team).sort().join();
check('an Aliens vs. Zombies room balances its two players onto the two teams', tm.ok && teams === 'aliens,zombies', teams);
await T1.req('room:ready', true); await T2.req('room:ready', true);
const ts = await T1.req('room:start', {});
check('the team round starts and becomes active on both pages', ts.ok && (await T1.state('active', 9000)) && (await T2.state('active', 3000)));
const te = await T1.req('round:end');
check('…and ends with results', te.ok && (await T1.state('results')));
for (const c of [T1, T2]) c.s.disconnect();

// 7b health-based Free-for-All (v0.4.2): damage, healing, elimination and respawn, over the wire with the production rules
{
  const P1 = await open('Pia', { origin: allowed ?? undefined });
  const P2 = await open('Pax', { origin: allowed ?? undefined });
  await P1.req('room:create', { mode: 'free-for-all', roundSeconds: 300 });
  await waitFor(() => P1.room?.code);
  await P2.req('room:join', P1.room.code);
  await waitFor(() => P1.room?.members.length === 2);
  await P1.req('room:ready', true); await P2.req('room:ready', true);
  await P1.req('room:start', {});
  check('a Free-for-All round starts and is active', (await P1.state('active', 9000)) && (await P2.state('active', 3000)) && !!P1.init?.you && !!P2.init?.you);
  const maxHp = P1.init.you.hp;
  check('players start with 100 health', maxHp === 100 && P2.init.you.hp === 100, String(maxHp));
  const pk = P1.init.powerups.find((q) => q[1] === 'health');
  check('Full Health pickups lie in the town', !!pk, JSON.stringify(P1.init.powerups.map((q) => q[1])));
  const [, , px, py, pz] = pk ?? [0, '', 0, 0, 0];
  await sleep(2500); // past the spawn protection
  // P2 stands 1.4 m from P1, facing it
  const atk = P2, vic = P1, vid = P1.init.you.id, aid = P2.init.you.id;
  vic.move(px, py, pz, 0); atk.move(px, py, pz + 1.4, Math.PI); await sleep(400);
  const hpOf = (c, id, from) => c.healths.filter((h) => h.t >= from && h.m[0] === id).map((h) => h.m);
  let t0 = Date.now();
  atk.swing();
  await waitFor(() => hpOf(vic, vid, t0).some((m) => m[3] === 'hit'), 2500);
  const hit = hpOf(vic, vid, t0).find((m) => m[3] === 'hit');
  check('a hit takes 25 (not a knockout): 75/100, credited to the attacker', hit?.[1] === 75 && hit?.[2] === 100 && hit?.[4] === aid, JSON.stringify(hit));
  check('the attacker is told too', hpOf(atk, vid, t0).some((m) => m[1] === 75));
  check('nobody was knocked out by one hit', vic.kos.length === 0);
  t0 = Date.now();
  vic.s.emit('powerup:collect', pk[0]);
  await waitFor(() => hpOf(vic, vid, t0).some((m) => m[3] === 'pickup'), 2500);
  const heal = hpOf(vic, vid, t0).find((m) => m[3] === 'pickup');
  check('a Full Health pickup heals to 100/100', heal?.[1] === 100 && heal?.[2] === 100, JSON.stringify(heal));
  check('the pickup is used up for everyone', await waitFor(() => atk.taken.some((m) => m[0] === pk[0]), 1500));
  // Four hits in a row take the player out; it comes back with full health
  t0 = Date.now();
  for (let i = 0; i < 4 && !vic.kos.length; i++) { atk.swing(); await sleep(2100); }
  check('four hits eliminate the player (health 0 and a knockout)', await waitFor(() => vic.kos.length > 0, 3000) && hpOf(vic, vid, t0).some((m) => m[1] === 0), JSON.stringify(hpOf(vic, vid, t0)));
  check('the hits were 75, 50, 25, 0', JSON.stringify(hpOf(vic, vid, t0).filter((m) => m[3] === 'hit').map((m) => m[1]).slice(0, 4)) === '[75,50,25,0]', JSON.stringify(hpOf(vic, vid, t0).map((m) => m[1])));
  check('the knocked-out player respawns in a few seconds', await waitFor(() => vic.respawns.length > 0, 8000));
  check('…with full health again (revive 100/100)', await waitFor(() => hpOf(vic, vid, t0).some((m) => m[3] === 'revive' && m[1] === 100), 3000));
  P1.s.disconnect(); P2.s.disconnect();
}

// 8 Survival, solo, with the server's own zombies
const S = await open('Sol', { origin: allowed ?? undefined });
const sm = await S.req('room:create', { mode: 'survival' });
await waitFor(() => S.room?.code);
await S.req('room:ready', true);
const ss = await S.req('room:start', {});
check('one player starts Survival (its minimum is 1; no testing option needed)', sm.ok && ss.ok, ss.code);
check('wave 1 begins with the standard horde (any SURVIVAL_TUNING is ignored)', await waitFor(() => S.st?.wave === 1 && S.st.phase === 'wave', 15000) && S.st.goal === zombiesForWave(1, 1), JSON.stringify(S.st && { wave: S.st.wave, goal: S.st.goal }));
S.s.emit('player:move', [1, 0, 0.1, 0, 0, 0, 0, 0]);
check('the server\'s zombies appear and are on the wire', await waitFor(() => S.bots.size > 0, 8000), `${S.bots.size} zombies`);
const p0 = new Map([...S.bots].map(([id, w]) => [id, [w[1], w[2]]]));
await sleep(2500);
const moved = [...S.bots].filter(([id, w]) => p0.has(id) && Math.hypot(w[1] - p0.get(id)[0], w[2] - p0.get(id)[1]) > 1).length;
check('they move (navigation runs on the server)', moved > 0, `${moved} moved`);
const pz = await S.req('game:pause', true);
const pzAt = { ...Object.fromEntries([...S.bots].map(([id, w]) => [id, [w[1], w[2]]])) };
await sleep(1200);
const still = [...S.bots].every(([id, w]) => !pzAt[id] || Math.hypot(w[1] - pzAt[id][0], w[2] - pzAt[id][1]) < 0.05);
check('the solo pause is granted and holds the zombies', pz.ok && pz.paused === true && still, JSON.stringify(pz));
const un = await S.req('game:pause', false);
check('…and resumes', un.ok && un.paused === false);
// Standing still among them until they win: the match ends with results, and a rematch starts clean.
// Measured on the Render deployment (v0.4.0, 10 runs): eliminated 17-31 s after the resume, the first hit 4-15 s after it. The limit
// is several times that, for a slow or cold remote server. A dropped connection ends the wait at once and is reported as such (the
// raw client does not reconnect, so its health would stay frozen): a server restart or redeploy during the test, not a gameplay result.
const resumedAt = Date.now();
const secs = (t) => ((t - resumedAt) / 1000).toFixed(1) + ' s';
const down = await waitFor(() => S.room?.round?.state === 'results' || S.drop, 120000) && !S.drop;
const upAfter = S.drop ? await fetch(`${server}/health`).then((r) => r.json()).then((h) => h.uptime, () => null) : null;
check('standing still, the player is eventually overwhelmed: the match ends with results', down,
  S.drop ? `connection dropped ${secs(S.drop.at)} after the resume (${S.drop.reason}); ${upAfter == null ? 'the server does not answer /health' : `the server's uptime is now ${upAfter} s`}: a server restart or redeploy, not a gameplay result; hp ${S.hp}`
    : down ? `eliminated ${secs(Date.now())} after the resume, first hit after ${S.hits.length ? secs(S.hits[0]) : '-'}, ${S.hits.length} hits`
      : JSON.stringify({ hp: S.hp, hits: S.hits.length, lastHit: S.hits.length ? secs(S.hits.at(-1)) : null, zombies: S.bots.size, st: S.st && { wave: S.st.wave, phase: S.st.phase } }));
if (down) {
  const rm = await S.req('round:rematch');
  check('Play Again starts a fresh match at wave 1, full health', rm.ok && (await waitFor(() => S.st?.wave === 1 && S.st.phase === 'wave' && S.room?.round?.state === 'active', 15000)) && S.hp === S.init.you.hp, JSON.stringify({ hp: S.hp, st: S.st && { wave: S.st.wave, phase: S.st.phase, defeated: S.st.defeated } }));
} else check('Play Again starts a fresh match at wave 1, full health', false, 'not run: it needs the results of the check above');
const S2 = await open('Sal', { origin: allowed ?? undefined });
const S3 = await open('Sue', { origin: allowed ?? undefined });
await S2.req('room:create', { mode: 'survival' });
await waitFor(() => S2.room?.code);
await S3.req('room:join', S2.room.code);
for (const c of [S2, S3]) await c.req('room:ready', true);
await S2.req('room:start', {});
await waitFor(() => S2.st?.wave === 1 && S3.st?.wave === 1, 15000);
const np = await S2.req('game:pause', true);
check('two players: the pause is refused (only a solo match pauses), both on wave 1', !np.ok && np.code === 'not-solo' && S3.st?.wave === 1, JSON.stringify(np));
// v0.4.2: a page that reconnects mid-wave learns how hurt each zombie is (the 9th entry of the full list)
{
  await waitFor(() => S2.bots.size > 0, 8000);
  let hurtId = null;
  for (let tries = 0; tries < 6 && hurtId === null; tries++) {
    const z = [...S2.bots.values()].find((w) => !S2.zhits.some((h) => h[0] === w[0]));
    if (!z) break;
    S2.move(z[1], 0.1, z[2] - 1.0, 0); await sleep(500);
    const cur = S2.bots.get(z[0]); if (cur) { S2.move(cur[1], 0.1, cur[2] - 1.0, 0); await sleep(250); }
    S2.swing();
    await waitFor(() => S2.zhits.some((h) => h[0] === z[0]), 2500);
    const h = S2.zhits.find((q) => q[0] === z[0]);
    if (h && h[5] !== 1 && h[1] > 0 && h[1] < h[2]) hurtId = z[0];
    await sleep(2300);
  }
  check('a zombie was hurt but not defeated (setup)', hurtId !== null);
  const sess3 = S3.session;
  S3.s.disconnect();
  await sleep(300);
  const S3b = await open('Sue', { session: sess3, origin: allowed ?? undefined });
  await waitFor(() => S3b.init && S3b.init.bots, 8000);
  const w = S3b.init?.bots?.bots.find((q) => q[0] === hurtId);
  const hz = S2.zhits.find((q) => q[0] === hurtId);
  const expect = hz ? Math.round((100 * hz[1]) / hz[2]) : -1;
  check('the returning page is told how hurt that zombie is (percent left)', !!w && typeof w[8] === 'number' && Math.abs(w[8] - expect) <= 25 && w[8] < 100, JSON.stringify({ w, expect }));
  check('an unhurt zombie carries no health entry', S3b.init.bots.bots.some((q) => q[8] === undefined));
  S3b.s.disconnect();
}
for (const c of [S, S2, S3]) c.s.disconnect();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll release checks passed');
process.exit(failed ? 1 : 0);
