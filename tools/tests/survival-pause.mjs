// Phase 3.20.1 regression: the solo Survival pause over the wire (raw Socket.IO clients, no browser).
//
//   node tools/tests/survival-pause.mjs [serverUrl=http://localhost:3361/]
//
// Start the server first with this tuning (short intermissions, zombies that appear 10 m away so they reach us quickly, quick
// Full Health respawns); damage, health, immunity and cooldowns stay as shared/survival.ts says:
//   PORT=3361 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 SOLO_TESTING=1 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":4000,"soloZombies":[2,2,2,2,2],"waveMix":[[1,0,0]],"zombieClearOfPlayers":10,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
//   node server/index.ts
//
// Covers: pausing and resuming a solo match (the server's answer, world:paused, the paused survival state); zombies standing
// still and dealing no damage while paused; no sudden damage right after resuming (and damage again later: the match goes on);
// health and the match state preserved; ability, cooldown, intermission and Full Health respawn timers frozen; repeated and
// malformed requests; refusals outside active play, in a room with two players (the other page and the match keep running) and
// in Free-for-All; a dropped page and the end of the round both end a pause.
import { io } from 'socket.io-client';
import { SURVIVAL, withTuning } from '../../shared/survival.ts';
import { ABILITY_KINDS } from '../../shared/powerups.ts';

const args = process.argv.slice(2);
const server = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3361/').replace(/\/?$/, '/');
const TUNING = { events: { chance: 0 }, intermissionMs: 4000, soloZombies: [2, 2, 2, 2, 2], waveMix: [[1, 0, 0]], zombieClearOfPlayers: 10, healthRespawnMinMs: 1500, healthRespawnMaxMs: 2000 };
const T = withTuning(TUNING); // all Normal zombies here: zombie-types.mjs covers the other kinds (Phase 3.19.7)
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

const open = (name, session = 'sp' + rand()) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session } });
  const c = {
    s, name, session, room: null, init: null, st: null, states: [], bots: new Map(), botMsgs: [], health: [], zhits: [], paused: [],
    powerups: new Map(), spawned: [], taken: [], hp: null, pos: { x: 0, y: 0.12, z: 0 }, seq: 1, swingN: 1, specialN: 1,
  };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => {
    c.init = m; c.st = m.survival ?? null; c.bots.clear(); c.powerups.clear();
    c.hp = typeof m.you.hp === 'number' ? m.you.hp : null;
    for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w);
    for (const p of m.powerups ?? []) c.powerups.set(p[0], p);
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; c.states.push({ m, at: Date.now() }); });
  s.on('bots:state', (m) => {
    c.botMsgs.push({ m, at: Date.now() });
    if (m.full) c.bots.clear();
    for (const w of m.bots) { if (w[5] === 6) c.bots.delete(w[0]); else c.bots.set(w[0], [...w]); }
  });
  s.on('player:health', (m) => { c.health.push({ m, at: Date.now() }); if (m[0] === c.init?.you.id) c.hp = m[1]; });
  s.on('zombie:hit', (m) => c.zhits.push({ m, at: Date.now() }));
  s.on('world:paused', (m) => c.paused.push({ m, at: Date.now() }));
  s.on('powerup:spawned', (p) => { c.powerups.set(p[0], p); c.spawned.push({ p, at: Date.now() }); });
  s.on('powerup:taken', (m) => { c.powerups.delete(m[0]); c.taken.push({ m, at: Date.now() }); });
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.pause = (on) => c.req('game:pause', on);
  c.state = (st, ms = 9000) => waitFor(() => c.room?.round?.state === st, ms);
  c.at = (x, y, z, yaw = 0) => { c.pos = { x, y, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
  c.id = () => c.init?.you.id;
  c.hits = (since = 0) => c.health.filter(({ m, at }) => m[0] === c.id() && m[3] === 'hit' && at >= since);
});
const all = [];
const mk = async (name, session) => { const c = await open(name, session); all.push(c); return c; };

async function startMatch(host, others = [], mode = 'survival') {
  const made = await host.req('room:create', { mode, maxPlayers: 8 });
  await waitFor(() => host.room?.code);
  for (const o of others) await o.req('room:join', host.room.code);
  for (const c of [host, ...others]) await c.req('room:ready', true);
  const started = await host.req('room:start', { solo: others.length === 0 });
  return { made, started };
}
const active = (cs) => Promise.all(cs.map((c) => c.state('active', 15000))).then((r) => r.every(Boolean));

/** Stands 1.1 m from the nearest zombie, facing it, and attacks until `done()` (or the time runs out). */
async function fight(c, done, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end && !done()) {
    if (c.st?.phase !== 'wave') { await sleep(80); continue; }
    let best = null, bestD = Infinity;
    for (const w of c.bots.values()) {
      const d = Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z);
      if (d < bestD) { best = w; bestD = d; }
    }
    if (!best) { await sleep(60); continue; }
    const ax = c.pos.x - best[1], az = c.pos.z - best[2];
    const al = Math.hypot(ax, az) || 1;
    const x = best[1] + (ax / al) * 1.1, z = best[2] + (az / al) * 1.1;
    c.at(x, 0.12, z, Math.atan2(best[1] - x, best[2] - z));
    c.s.emit('player:swing', c.swingN++);
    await sleep(400);
  }
  return done();
}
/** The zombies' positions now, as a string (to compare). */
const where = (c) => [...c.bots.values()].map((w) => `${w[0]}:${w[1].toFixed(2)},${w[2].toFixed(2)}`).sort().join(' ');
const nearest = (c) => Math.min(...[...c.bots.values()].map((w) => Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z)));

try {
  // --- Solo match --------------------------------------------------------------------------------------------------
  head('solo: requests outside active play');
  const S = await mk('Solo');
  const early = await S.pause(true);
  check('refused outside a room (not in a game)', !early.ok && early.code === 'not-in-game', JSON.stringify(early));
  const m1 = await startMatch(S);
  check('a solo Survival match starts', m1.made.ok && m1.started.ok, JSON.stringify(m1));
  await waitFor(() => S.room?.round?.state === 'countdown' || S.room?.round?.state === 'active', 10000);
  if (S.room?.round?.state === 'countdown') {
    const r = await S.pause(true);
    check('refused during the countdown (not in active play)', !r.ok && r.code === 'not-playing', JSON.stringify(r));
  }
  check('the round becomes active', await active([S]));
  check('wave 1 with zombies', await waitFor(() => S.st?.phase === 'wave' && S.bots.size > 0, 5000), JSON.stringify(S.st));
  const bad = await S.pause('yes');
  check('a malformed request is refused', !bad.ok && bad.code === 'bad-request', JSON.stringify(bad));

  head('solo: zombie movement and damage stop while paused');
  // Stand still on the ground where the zombies come to us; wait until one is close and swiping.
  S.at(S.init.you.x, 0.12, S.init.you.z);
  check('the zombies come for us and land a hit', await waitFor(() => S.hits().length > 0, 30000, 100), `nearest ${nearest(S).toFixed(1)} m`);
  await sleep(200);
  const hpBefore = S.hp;
  const stBefore = { ...S.st };
  const p1 = await S.pause(true);
  const pausedAt = Date.now();
  check('pausing a solo match is accepted', p1.ok && p1.paused === true, JSON.stringify(p1));
  check('our page is told (world:paused, paused)', await waitFor(() => S.paused.length === 1 && S.paused[0].m[0] === 1, 2000), JSON.stringify(S.paused.map((p) => p.m)));
  check('the match state says paused', await waitFor(() => S.st?.paused === true, 2000), JSON.stringify(S.st));
  check('the zombies are shown standing still (speed 0)', await waitFor(() => [...S.bots.values()].every((w) => w[4] === 0), 2000), JSON.stringify([...S.bots.values()].map((w) => w[4])));
  const again = await S.pause(true);
  check('a repeated pause is answered the same, and changes nothing', again.ok && again.paused === true);
  await sleep(150);
  const frozenAt = where(S);
  const botMsgsAt = S.botMsgs.length;
  // Try to act during the pause: an attack next to a zombie, a move.
  const z0 = [...S.bots.values()][0];
  if (z0) {
    S.at(z0[1] + 1.0, 0.12, z0[2], Math.atan2(-1, 0));
    S.s.emit('player:swing', S.swingN++);
  }
  await sleep(T.zombieTypes.normal.attackCooldownMs + T.hurtImmunityMs + 1200); // long enough for several swipes, were the zombies running
  check('no zombie moved during the pause', where(S) === frozenAt && S.botMsgs.length === botMsgsAt, `${S.botMsgs.length - botMsgsAt} bot messages`);
  check('no damage during the pause', S.hits(pausedAt + 50).length === 0 && S.hp === hpBefore, `hp ${hpBefore} → ${S.hp}`);
  check('no attack lands during the pause', !S.zhits.some(({ at }) => at > pausedAt + 50));
  check('the match state did not change (wave, goal, defeated, zombies)', ['phase', 'wave', 'goal', 'defeated', 'zombies', 'alive'].every((k) => S.st[k] === stBefore[k]), JSON.stringify(S.st));

  head('solo: resume');
  // Back where we stood when we paused (the attempted move above was not taken).
  const resumeSent = Date.now();
  const r1 = await S.pause(false);
  const resumedAt = Date.now();
  check('resuming is accepted', r1.ok && r1.paused === false, JSON.stringify(r1));
  check('our page is told (world:paused, resumed)', await waitFor(() => S.paused.length === 2 && S.paused[1].m[0] === 0, 2000));
  check('the match state is no longer paused', await waitFor(() => S.st && !S.st.paused, 2000), JSON.stringify(S.st));
  check('health preserved across the pause', S.hp === hpBefore, `${hpBefore} → ${S.hp}`);
  await sleep(T.hurtImmunityMs - 150);
  check('no sudden damage right after resuming', S.hits(resumeSent).length === 0, JSON.stringify(S.hits(resumeSent).map((h) => h.at - resumedAt)));
  check('the zombies move again', await waitFor(() => where(S) !== frozenAt, 3000));
  check('the zombies attack again later (the match goes on)', await waitFor(() => S.hits(resumeSent).length > 0, 20000, 100));
  const r2 = await S.pause(false);
  check('a repeated resume is harmless', r2.ok && r2.paused === false && S.paused.length === 2);

  head('solo: ability and cooldown timers freeze');
  // A power-up (speed, jump or shield) lying in the town: stand on it and take it, then use the Teleport (the aliens' special).
  const pu = [...S.powerups.values()].find((p) => p[1] !== 'health');
  if (!pu) check('a power-up lies in the town', false);
  else {
    S.at(pu[2], pu[3] + 0.12, pu[4]);
    await sleep(200);
    S.s.emit('powerup:collect', pu[0]);
    check('we take a power-up', await waitFor(() => S.taken.some(({ m }) => m[0] === pu[0] && m[1] === S.id()), 3000));
    const ability = S.taken.find(({ m }) => m[0] === pu[0]).m[2];
    const ai = ABILITY_KINDS.indexOf(ability);
    S.s.emit('ability:special', [S.specialN++, pu[2] + 3, pu[3] + 0.12, pu[4]]);
    await sleep(300);
    await S.pause(true);
    await waitFor(() => S.paused.length === 3);
    await sleep(2500);
    await S.pause(false);
    await waitFor(() => S.paused.length === 4);
    const [, abP, spP] = S.paused[2].m;
    const [, abR, spR] = S.paused[3].m;
    check(`${ability}: time left unchanged by a 2.5 s pause`, abP[ai] > 0 && Math.abs(abP[ai] - abR[ai]) < 150, `${abP[ai]} → ${abR[ai]} ms`);
    check('special cooldown: unchanged by the pause', spP > 0 && Math.abs(spP - spR) < 150, `${spP} → ${spR} ms`);
  }

  head('solo: Full Health respawn timer freezes');
  const hid = [...S.powerups.values()].find((p) => p[1] === 'health');
  if (!hid || S.hp >= T.playerHealth) check('a Full Health pickup and missing health', false, `hp ${S.hp}`);
  else {
    S.at(hid[2], hid[3] + 0.12, hid[4]);
    await sleep(150);
    S.s.emit('powerup:collect', hid[0]);
    check('we take Full Health', await waitFor(() => S.taken.some(({ m }) => m[0] === hid[0]), 3000) && await waitFor(() => S.hp === T.playerHealth, 2000));
    const takenAt = S.taken.find(({ m }) => m[0] === hid[0]).at;
    const before = S.spawned.length;
    await S.pause(true);
    const pauseLen = 3000;
    await sleep(pauseLen); // longer than the 1.5–2 s respawn: it must wait
    const duringPause = S.spawned.slice(before).filter(({ p }) => p[1] === 'health').length;
    await S.pause(false);
    check('no Full Health appears during the pause', duringPause === 0);
    check('it appears after the resume', await waitFor(() => S.spawned.slice(before).some(({ p }) => p[1] === 'health'), 4000));
    const back = S.spawned.slice(before).find(({ p }) => p[1] === 'health');
    const waited = back ? back.at - takenAt : 0;
    check('its delay counts only unpaused time', back && waited >= T.healthRespawnMinMs + pauseLen - 100, `${waited} ms after the pickup`);
  }

  head('solo: intermission timer freezes');
  const w = S.st.wave;
  check('the wave is cleared', await fight(S, () => S.st.wave !== w || S.st.phase !== 'wave', 40000), JSON.stringify(S.st));
  check('intermission', S.st.phase === 'intermission', JSON.stringify(S.st));
  await sleep(1000);
  await S.pause(true);
  check('the paused state keeps the time left (frozen)', await waitFor(() => S.st?.paused === true, 2000) && S.st.leftMs > 2000 && S.st.leftMs <= T.intermissionMs - 900, `${S.st.leftMs} ms`);
  const leftAtPause = S.st.leftMs;
  await sleep(T.intermissionMs + 500); // the intermission would have ended long ago
  check('the next wave does not start during the pause', S.st.phase === 'intermission' && S.st.wave === w);
  const resumeAt = Date.now();
  await S.pause(false);
  check('after the resume the same time is left', await waitFor(() => !S.st.paused, 2000) && Math.abs(S.st.leftMs - leftAtPause) < 300, `${leftAtPause} → ${S.st.leftMs} ms`);
  check('the next wave begins when that time has run', await waitFor(() => S.st.phase === 'wave' && S.st.wave === w + 1, leftAtPause + 3000));
  const began = S.states.find(({ m }) => m.phase === 'wave' && m.wave === w + 1)?.at ?? 0;
  check('...not before', began - resumeAt >= leftAtPause - 300, `${began - resumeAt} ms after the resume (${leftAtPause} ms were left)`);

  head('solo: a dropped page ends the pause');
  await S.pause(true);
  await waitFor(() => S.st?.paused === true, 2000);
  S.s.disconnect();
  await sleep(400);
  const S2 = await mk('Solo', S.session);
  check('the page returns to its match', await waitFor(() => S2.init && S2.st, 6000));
  check('...running, not paused', S2.st && !S2.st.paused, JSON.stringify(S2.st));
  const atReturn = where(S2);
  check('...the zombies moving', await waitFor(() => where(S2) !== atReturn, 4000));

  head('solo: the end of the round ends a pause');
  await waitFor(() => S2.st?.phase === 'wave', 8000);
  const p3 = await S2.pause(true);
  check('paused again', p3.ok && p3.paused);
  const ended = await S2.req('round:end');
  check('the host ends the round from the pause menu', ended.ok && await S2.state('results', 6000), JSON.stringify(ended));
  const late = await S2.pause(true);
  check('no pause on the results', !late.ok, JSON.stringify(late));

  // --- Multiplayer isolation --------------------------------------------------------------------------------------
  head('multiplayer Survival: Escape stays a local menu');
  const A = await mk('Ann'), B = await mk('Bob');
  const m2 = await startMatch(A, [B]);
  check('a two-player Survival match starts', m2.made.ok && m2.started.ok && await active([A, B]));
  await waitFor(() => A.st?.phase === 'wave' && A.bots.size > 0 && B.bots.size > 0, 5000);
  A.at(A.init.you.x, 0.12, A.init.you.z);
  B.at(B.init.you.x, 0.12, B.init.you.z);
  const ra = await A.pause(true), rb = await B.pause(true);
  check('pausing is refused for either player (not solo)', !ra.ok && ra.code === 'not-solo' && !rb.ok && rb.code === 'not-solo', JSON.stringify([ra, rb]));
  const bWhere = where(B);
  const bMsgs = B.botMsgs.length;
  await sleep(1500);
  check('the other player\'s zombies keep moving', B.botMsgs.length > bMsgs + 5 && where(B) !== bWhere, `${B.botMsgs.length - bMsgs} messages`);
  check('nobody is told of a pause; the match is never paused', A.paused.length === 0 && B.paused.length === 0 && !A.states.some(({ m }) => m.paused) && !B.states.some(({ m }) => m.paused));

  head('Free-for-All: no pause');
  const F1 = await mk('Fia'), F2 = await mk('Fox');
  const m3 = await startMatch(F1, [F2], 'free-for-all');
  check('a Free-for-All match starts', m3.made.ok && m3.started.ok && await active([F1, F2]), JSON.stringify(m3));
  const rf = await F1.pause(true);
  check('pausing is refused (not Survival)', !rf.ok && rf.code === 'not-survival', JSON.stringify(rf));
  check('nothing was paused', F1.paused.length === 0 && F2.paused.length === 0);
} catch (err) {
  failed++;
  console.error('FAIL  [crash]', err);
} finally {
  for (const c of all) c.s.disconnect();
}

console.log(`\n${failed ? `${failed} FAILED` : 'All passed'}`);
process.exit(failed ? 1 : 0);
