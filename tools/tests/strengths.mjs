// Phase 3.20: character strengths (aliens strike from far away, zombies move faster) in the team modes; Free-for-All unchanged.
//
//   node --disable-warning=ExperimentalWarning tools/tests/strengths.mjs [serverUrl=http://localhost:3312/]
//
// Part 1 (pure Node): the shared values and the AI zombies' speed and navigation at the new speed. Part 2 (raw Socket.IO
// clients) needs a server with SOLO_TESTING=1 (Free-for-All's 40 s test round):  PORT=3312 SOLO_TESTING=1 node server/index.ts
// The raw clients send the wall distance a page measures with each Energy Pulse, as the page does.
import { io } from 'socket.io-client';
import { PRIMARIES, PULSE_WALL_SLACK, SPECIES_STRENGTHS, botSpeedFactor, moveSpeedFactor, primaryRange } from '../../shared/abilities.ts';
import { BOT_TUNING as T, BOT_ID_BASE, BotState } from '../../shared/bots.ts';
import { RESPAWN_MS, SPAWN_PROTECTION_MS } from '../../shared/protocol.ts';
import { room as roomAt, walkable } from '../../server/navigation.ts';
import { BotManager } from '../../server/bots.ts';

const serverUrl = (process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:3312/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(15); } };

// =============================================================================================
head('1 the shared values (one place, applied once)');
{
  const base = PRIMARIES['energy-pulse'].range;
  check('Energy Pulse base reach is 2.6 m (unchanged since Phase 3.16)', base === 2.6);
  check('alien reach in Aliens vs. Zombies and Survival (team set) is 3x: 7.8 m', near(primaryRange('energy-pulse', 'aliens'), 7.8), `${primaryRange('energy-pulse', 'aliens')}`);
  check('Free-for-All (no team) keeps 2.6 m', primaryRange('energy-pulse', null) === 2.6);
  check('applied to the base, not compounded: asking again gives the same reach, and the base is untouched', primaryRange('energy-pulse', 'aliens') === primaryRange('energy-pulse', 'aliens') && PRIMARIES['energy-pulse'].range === 2.6);
  check('only the aliens get the long pulse (a zombie-team pulse would stay 2.6 m)', primaryRange('energy-pulse', 'zombies') === 2.6);
  check('Zombie Swipe reach unchanged everywhere (2.0 m)', primaryRange('zombie-swipe', 'zombies') === 2.0 && primaryRange('zombie-swipe', null) === 2.0);
  check('zombie movement factor 1.15 in a team mode; aliens and Free-for-All 1', moveSpeedFactor('zombies') === 1.15 && moveSpeedFactor('aliens') === 1 && moveSpeedFactor(null) === 1);
  check('AI zombies: 1.15 in a team mode, 1 otherwise', botSpeedFactor(true) === SPECIES_STRENGTHS.zombieSpeed && botSpeedFactor(false) === 1);
  check('the wall slack is below a player\'s radius (0.36 m): nobody is reached through a wall', PULSE_WALL_SLACK > 0 && PULSE_WALL_SLACK < 0.36);
}

// =============================================================================================
head('2 AI zombies at the new speed (pure Node)');
{
  let seed = 4242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const spot = () => { for (;;) { const x = -50 + rnd() * 100, z = -40 + rnd() * 80; if (walkable(x, z) && roomAt(x, z) >= 3) return { x, z }; } };
  const run = async (factor) => {
    const p = spot();
    const w = { tags: 0, player: { info: { id: 1, x: p.x, y: 0.1, z: p.z } } };
    const host = { targets: (out) => { out[0] = w.player; return 1; }, tag: () => { w.tags++; }, send: () => {}, hunt: true, speedFactor: factor };
    const m = new BotManager(host, 8, 11, [], true);
    m.setPopulation(8, [{ x: p.x, z: p.z }], 18);
    let maxSpeed = 0, travelled = 0, samples = 0, offGrid = 0;
    const last = new Map();
    m.start();
    const t0 = Date.now();
    let firstTag = null;
    while (Date.now() - t0 < 12_000) {
      await sleep(100);
      for (const b of m.bots) {
        if (b.state === BotState.Inactive) continue;
        if (!walkable(b.x, b.z)) offGrid++;
        if (b.state === BotState.Pursue || b.state === BotState.Navigate) maxSpeed = Math.max(maxSpeed, b.speed);
        const q = last.get(b.id);
        if (q) { travelled = Math.max(travelled, Math.hypot(b.x - q.x, b.z - q.z) / 0.1); samples++; }
        last.set(b.id, { x: b.x, z: b.z });
      }
      if (firstTag === null && w.tags > 0) firstTag = Date.now() - t0;
    }
    m.dispose();
    return { maxSpeed, travelled, offGrid, tags: w.tags, firstTag };
  };
  const slow = await run(1);
  const fast = await run(SPECIES_STRENGTHS.zombieSpeed);
  check(`base chase speed ${T.pursueSpeed} m/s`, near(slow.maxSpeed, T.pursueSpeed, 0.02), slow.maxSpeed.toFixed(3));
  check(`team-mode chase speed ${(T.pursueSpeed * 1.15).toFixed(2)} m/s (+15%)`, near(fast.maxSpeed, T.pursueSpeed * 1.15, 0.02), fast.maxSpeed.toFixed(3));
  check('measured ground speed never exceeds the chase speed (+ separation push)', fast.travelled <= T.pursueSpeed * 1.15 + T.separationSpeed + 0.05, `${fast.travelled.toFixed(2)} m/s peak`);
  check('the faster zombies stay on walkable ground', fast.offGrid === 0 && slow.offGrid === 0, `${fast.offGrid}/${slow.offGrid} off-grid samples`);
  check('they still find the player across the town and land swipes', fast.tags > 0, `first swipe after ${fast.firstTag} ms (base: ${slow.firstTag} ms)`);
}

// =============================================================================================
// Raw clients
const rand = () => Math.random().toString(36).slice(2, 12);
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const LOOK = (species) => wire({ body: species === 'alien' ? 'golden' : 'lime', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species, horns: species === 'alien' ? 'antennae' : 'curved', headphones: 'none', hair: 'none', jacket: 'none' });
const clients = new Set();
function client(name, look) {
  return new Promise((resolve, reject) => {
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'st' + rand(), look } });
    const c = { s, name, room: undefined, states: [], ev: [], init: null, seq: 0, swings: 0, bots: new Map() };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; c.states.push(r); });
    s.on('world:init', (m) => { c.init = m; for (const b of m.bots?.bots ?? []) c.bots.set(b[0], b); if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('bots:state', (m) => { for (const b of m.bots) c.bots.set(b[0], b); });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    c.req = async (ev, ...a) => {
      const n = c.states.length;
      const r = await s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
      if (r.ok) await waitFor(() => c.states.length > n, 600);
      return r;
    };
    c.id = () => c.init?.you.id;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    /** A primary attack; `reach` is the wall distance the page measured (omitted: an old page's plain counter). */
    c.swing = (reach) => s.emit('player:swing', reach === undefined ? ++c.swings : [++c.swings, reach]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
async function makeRoom(specs, settings) {
  const cs = [];
  for (const [n, sp] of specs) cs.push(await client(n, LOOK(sp)));
  const [h, ...g] = cs;
  const r = await h.req('room:create', settings);
  if (!r.ok) throw new Error('room:create ' + JSON.stringify(r));
  for (const x of g) await x.req('room:join', h.room.code);
  for (const x of cs) await x.req('room:ready', true);
  const st = await h.req('room:start', cs.length === 1 ? { solo: true } : {});
  const ok = st.ok && (await waitFor(() => cs.every((c) => c.room?.round?.state === 'active' && c.init?.you), 10_000));
  if (!ok) throw new Error('round did not start ' + JSON.stringify(st));
  return cs;
}
/** `a` attacks (optionally with a measured reach); resolves whether `victim` was knocked out within 1.2 s. */
async function tags(a, victim, reach) {
  const t0 = Date.now();
  a.swing(reach);
  const ok = await waitFor(() => a.since('player:ko', t0).some((e) => e.msg[0] === victim.id()), 1200);
  await sleep(250); // past the server's minimum interval before the next swing
  return ok;
}
const AGAIN_MS = RESPAWN_MS + SPAWN_PROTECTION_MS + 400;
const FULL = primaryRange('energy-pulse', 'aliens');

head('3 Aliens vs. Zombies: the alien Energy Pulse (server)');
{
  const [A, Z] = await makeRoom([['Astra', 'alien'], ['Zed', 'zombie']], { mode: 'aliens-vs-zombies' });
  check('teams: Astra aliens, Zed zombies', A.init.you.team === 'aliens' && Z.init.you.team === 'zombies');
  const place = async (d) => { A.move(10, 0, 10, 0); Z.move(10, 0, 10 + d, Math.PI); await sleep(150); };
  await place(5);
  check('5 m ahead, sent without a measured reach (an old page): base 2.6 m only, no tag', !(await tags(A, Z)));
  check('5 m ahead with a wall measured at 2 m: the pulse stops at the wall, no tag', !(await tags(A, Z, 2)));
  check('5 m ahead, just behind a thin wall at 4.6 m (body against it, centre 0.4 m past): no tag', !(await tags(A, Z, 4.6)));
  check('5 m ahead, standing against a wall behind them (wall at 5.36 m): tagged', await tags(A, Z, 5.36));
  await sleep(AGAIN_MS);
  await place(7.6);
  check(`7.6 m ahead, clear path (${FULL.toFixed(1)} m measured): tagged`, await tags(A, Z, FULL));
  await sleep(AGAIN_MS);
  await place(8.3);
  check('8.3 m ahead: beyond 7.8 m, no tag even if a page claims a longer reach', !(await tags(A, Z, 50)));

  // Zombie Swipe unchanged (2.0 m, wide): Zed swings at Astra.
  A.move(10, 0, 10, 0); Z.move(10, 0, 12.3, Math.PI); await sleep(150);
  check('Zombie Swipe at 2.3 m: no tag (reach unchanged, 2.0 m)', !(await tags(Z, A)));
  Z.move(10, 0, 11.8, Math.PI); await sleep(150);
  check('Zombie Swipe at 1.8 m: tagged', await tags(Z, A));
  for (const c of [A, Z]) c.close();
}

head('4 Free-for-All unchanged');
{
  const [F, G] = await makeRoom([['Finn', 'alien'], ['Flo', 'zombie']], { mode: 'free-for-all', roundSeconds: 40 });
  F.move(5, 0, 5, 0); G.move(5, 0, 10, 0); await sleep(150);
  check('alien pulse 5 m ahead with a clear 7.8 m measured: no tag (2.6 m in Free-for-All)', !(await tags(F, G, FULL)));
  G.move(5, 0, 7.3, 0); await sleep(150);
  check('alien pulse 2.3 m ahead: tagged as before', await tags(F, G));
  for (const c of [F, G]) c.close();
}

head('5 Survival: the alien pulse reaches the zombies; zombies move at +15%');
{
  const [S] = await makeRoom([['Sol', 'alien']], { mode: 'survival' });
  check('Survival: the player is an alien', S.init.you.team === 'aliens');
  S.move(S.init.you.x, 0, S.init.you.z, 0);
  const activeBot = () => [...S.bots.values()].find((b) => b[5] !== BotState.Inactive && b[0] >= BOT_ID_BASE);
  check('zombies are in play', await waitFor(() => !!activeBot(), 8000));
  // Step to 6 m from a zombie, facing it, and attack.
  const attackFrom = async (dist, reach) => {
    const b = activeBot();
    const a = Math.random() * Math.PI * 2;
    let x = b[1] + Math.sin(a) * dist, z = b[2] + Math.cos(a) * dist;
    for (let k = 0; k < 24 && !walkable(x, z); k++) { const a2 = a + k * 0.26; x = b[1] + Math.sin(a2) * dist; z = b[2] + Math.cos(a2) * dist; }
    S.move(x, 0, z, Math.atan2(b[1] - x, b[2] - z));
    await sleep(60);
    const t0 = Date.now();
    S.swing(reach);
    const hit = await waitFor(() => S.since('zombie:hit', t0).some((e) => e.msg[0] === b[0]), 900);
    await sleep(400);
    return hit;
  };
  check('a zombie 6 m away, no measured reach: not hit (base 2.6 m)', !(await attackFrom(6)));
  check(`a zombie 6 m away, clear ${FULL.toFixed(1)} m: hit`, await attackFrom(6, FULL));
  check('a zombie 6 m away behind a wall at 3 m: not hit', !(await attackFrom(6, 3)));
  // Wire speeds of chasing zombies.
  let max = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) { for (const b of S.bots.values()) if (b[5] === BotState.Pursue || b[5] === BotState.Navigate) max = Math.max(max, b[4]); await sleep(100); }
  check(`chasing zombies report ${(T.pursueSpeed * 1.15).toFixed(2)} m/s on the wire`, near(max, T.pursueSpeed * 1.15, 0.03), max.toFixed(2));
  S.close();
}

for (const c of clients) c.close();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
