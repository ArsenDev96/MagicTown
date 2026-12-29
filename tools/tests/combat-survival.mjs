// Phase 3.21.7 regression: Energy Pulse knockback in Survival (zombies). Two parts:
//   1. headless (no server, simulated clock): the zombie manager's shove: distance per type, the eased path, obstacle collision on the
//      navigation grid, no accumulation, no stun, the King immune;
//   2. over the wire: Survival keeps its 100 HP player, and the zombie:hit message carries each type's knockback distance.
//
//   node --disable-warning=ExperimentalWarning tools/tests/combat-survival.mjs [serverUrl=http://127.0.0.1:3104] [--no-server]
//
// Without --no-server it starts its own Survival server (one Normal, one Runner and one Tank per wave, high health, weak swipes)
// on the port of the URL (default 3104).
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import { COMBAT, knockProgress, zombieKnockback } from '../../shared/combat.ts';
import { SURVIVAL, ZOMBIE_KINDS, kindIndex, zombieHealthFor } from '../../shared/survival.ts';
import { BOT_ID_BASE, BOT_TUNING, BotState } from '../../shared/bots.ts';
import { botSpeedFactor } from '../../shared/abilities.ts';
import { walkable } from '../../server/navigation.ts';
import { BotManager } from '../../server/bots.ts';

const args = process.argv.slice(2);
const serverUrl = (args.find((a) => a.startsWith('http')) ?? 'http://127.0.0.1:3104').replace(/\/?$/, '');
const own = !args.includes('--no-server');
const Z = SURVIVAL.zombieTypes;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`); };
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(25); } };
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// --- 1. headless ---------------------------------------------------------------------------------------------------------
const realNow = performance.now.bind(performance);
let clock = 1_000_000;
performance.now = () => clock;
function sim(m, seconds, each) {
  for (let t = 0; t < seconds * 10; t++) { clock += BOT_TUNING.tickMs; m.run(); each?.(t); }
}
let seed = 777;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const spec = (kind) => ({ kind: kindIndex(kind), health: zombieHealthFor(1, SURVIVAL, kind), speed: Z[kind].speed, damage: Z[kind].damage, cooldownMs: Z[kind].attackCooldownMs, scale: Z[kind].scale });
const host = (player) => ({ targets: (out) => { if (!player) return 0; out[0] = player; return 1; }, tag() {}, send() {}, hunt: true, speedFactor: botSpeedFactor(true) });
const open = () => { for (;;) { const x = (rnd() * 2 - 1) * 70, z = (rnd() * 2 - 1) * 70; if ([[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1.4, 1.4], [-1.4, -1.4]].every(([a, b]) => walkable(x + a, z + b))) return { x, z }; } };
const { knock: K } = COMBAT;
const dur = K.durationMs;

head('1 distances by type');
{
  check('the knockback numbers: Runner 1.0, Normal 0.8, Tank 0.3, King 0', zombieKnockback(COMBAT, 1) === 1 && zombieKnockback(COMBAT, 0) === 0.8 && zombieKnockback(COMBAT, 2) === 0.3 && zombieKnockback(COMBAT, 3) === 0 && zombieKnockback(COMBAT, 9) === 0);
  const result = {};
  for (const kind of ZOMBIE_KINDS) {
    const p = open();
    const m = new BotManager(host(null), 1, 5, [], true);
    m.activate(1, [], 0, [spec(kind)]);
    const bot = m.bots[0];
    bot.x = p.x; bot.z = p.z;
    m.hold(bot.id, 60_000);
    sim(m, 0.3); // a warm-up: the manager's first tick after a long pause takes one big step
    const dist = zombieKnockback(COMBAT, kindIndex(kind));
    check(`${kind}: the shove is accepted`, m.knock(bot.id, 1, 0, dist, dur, K.gapMs));
    const path = [];
    sim(m, 0.6, () => path.push(bot.x - p.x));
    const moved = bot.x - p.x;
    result[kind] = +moved.toFixed(3);
    check(`${kind}: travels ${dist} m (±2 cm), along the direction, no sideways drift`, near(moved, dist, 0.02) && near(bot.z, p.z, 0.001), `moved ${moved.toFixed(3)}`);
    check(`${kind}: the path is monotone and eased (quick first, settling after)`, path.every((v, i) => i === 0 || v >= path[i - 1] - 1e-9) && path[1] - path[0] > path[3] - path[2] + 1e-9 || dist === 0, path.slice(0, 5).map((v) => v.toFixed(2)).join(' '));
    m.dispose();
  }
  const kingM = new BotManager(host(null), 1, 5, [], true);
  const king = open();
  kingM.activate(1, [], 0, [{ ...spec('tank'), kind: 3 }]);
  kingM.bots[0].x = king.x; kingM.bots[0].z = king.z;
  check('the King gets no push from the world (distance 0 for kind 3)', zombieKnockback(COMBAT, kingM.bots[0].kind) === 0);
  kingM.dispose();
}

head('2 obstacle collision');
{
  let blocked = 0, trials = 0, bad = 0, over = 0;
  for (let i = 0; i < 400; i++) {
    const p = open();
    const ang = rnd() * Math.PI * 2, dx = Math.sin(ang), dz = Math.cos(ang);
    // a start close to something solid in the push direction: the wall is within the push distance
    let near1 = false;
    for (let s = 0.1; s <= 1.2; s += 0.1) if (!walkable(p.x + dx * s, p.z + dz * s)) near1 = true;
    if (i % 3 !== 0 && !near1) { i--; if (trials++ > 200000) break; continue; }
    const m = new BotManager(host(null), 1, 5, [], true);
    m.activate(1, [], 0, [spec('runner')]);
    const bot = m.bots[0];
    bot.x = p.x; bot.z = p.z;
    m.hold(bot.id, 60_000);
    sim(m, 0.2);
    m.knock(bot.id, dx, dz, 1.0, dur, K.gapMs);
    let crossed = false;
    sim(m, 0.5, () => { if (!walkable(bot.x, bot.z)) crossed = true; });
    const moved = Math.hypot(bot.x - p.x, bot.z - p.z);
    if (crossed || !walkable(bot.x, bot.z)) bad++;
    if (moved > 1.0 + 1e-6) over++;
    if (near1) blocked++;
    m.dispose();
  }
  check('400 pushes from random places and directions: the zombie never stands inside a wall or building', bad === 0, `bad=${bad}`);
  check('…and is never pushed further than the distance', over === 0, `over=${over}`);
  check('…of which a good share started with a solid within the push distance (the walls were exercised)', blocked >= 60, `blocked=${blocked}`);
}

head('3 no accumulation, no stun');
{
  const p = open();
  const m = new BotManager(host(null), 1, 5, [], true);
  m.activate(1, [], 0, [spec('normal')]);
  const bot = m.bots[0];
  bot.x = p.x; bot.z = p.z;
  m.hold(bot.id, 60_000);
  sim(m, 0.3);
  check('first shove accepted', m.knock(bot.id, 1, 0, 0.8, dur, K.gapMs));
  sim(m, 0.1);
  check('a second one while the first runs is refused', !m.knock(bot.id, 1, 0, 0.8, dur, K.gapMs));
  sim(m, 0.15); // 250 ms: the shove (220) is over, the gap (120) not
  check('…and within the gap after it', !m.knock(bot.id, 1, 0, 0.8, dur, K.gapMs));
  sim(m, 0.2);
  check('…but accepted afterwards', m.knock(bot.id, 1, 0, 0.8, dur, K.gapMs));
  sim(m, 0.6);
  check('hitting it again and again can never move it further than one distance per shove', near(bot.x - p.x, 1.6, 0.03), (bot.x - p.x).toFixed(3));
  m.dispose();
  // Not stunned: a hunting zombie keeps chasing, and keeps its state, through the shove.
  const q = open();
  const player = { info: { id: 1, x: q.x + 9, y: 0.1, z: q.z } };
  const m2 = new BotManager(host(player), 1, 5, [], true);
  m2.activate(1, [], 0, [spec('normal')]);
  const b2 = m2.bots[0];
  b2.x = q.x; b2.z = q.z;
  sim(m2, 0.8);
  const speedBefore = b2.speed, stateBefore = b2.state;
  m2.knock(b2.id, -1, 0, 0.8, dur, K.gapMs);
  let minSpeed = Infinity, states = new Set();
  sim(m2, 0.4, () => { minSpeed = Math.min(minSpeed, b2.speed); states.add(b2.state); });
  check('a hunting zombie is not stunned: it keeps its state and its chase speed through the shove', speedBefore > 1 && minSpeed > 1 && states.size === 1 && states.has(stateBefore) && stateBefore !== BotState.Inactive, `before ${speedBefore.toFixed(2)} min ${minSpeed.toFixed(2)} states ${[...states]}`);
  m2.dispose();
}
performance.now = realNow;

// --- 2. over the wire ------------------------------------------------------------------------------------------------------
head('4 the wire: 100 HP player, zombie:hit knock field');
let proc;
if (own) {
  const port = new URL(serverUrl).port;
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts', '--dev'], {
    env: { ...process.env, SOLO_TESTING: '1', MP_PORT: port, SURVIVAL_TUNING: JSON.stringify({ events: { chance: 0 }, intermissionMs: 1500, soloZombies: [3, 3, 3, 3, 3], waveMix: [[1, 1, 1]], zombieClearOfPlayers: 14, zombieTypes: { normal: { health: 900, damage: 1 }, runner: { health: 900, damage: 1 }, tank: { health: 900, damage: 1 } } }) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(serverUrl + '/socket.io/?EIO=4&transport=polling')).ok) break; } catch {} await sleep(150); }
}
{
  const look = ['golden', 'none', 'none', 'none', 'none', 'none', 'alien', 'antennae', 'none', 'none', 'none'];
  const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name: 'Sol', session: 'cs' + Math.random().toString(36).slice(2), look } });
  const c = { init: null, room: null, bots: new Map(), hits: [], health: [], knocks: 0, seq: 0, sw: 0 };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => { c.init = m; for (const b of m.bots?.bots ?? []) c.bots.set(b[0], b); if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
  s.on('bots:state', (m) => { for (const b of m.bots) c.bots.set(b[0], b); });
  s.on('zombie:hit', (m) => c.hits.push(m));
  s.on('player:health', (m) => c.health.push(m));
  s.on('player:knock', () => c.knocks++);
  await new Promise((r) => s.once('room:state', r));
  const ask = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a);
  await ask('room:create', { mode: 'survival' });
  await ask('room:ready', true);
  await ask('room:start', { solo: true });
  check('the match starts', await waitFor(() => c.init?.you && c.room?.round?.state === 'active', 8000));
  check('Survival player: 100/100 HP on arrival (the same 100 as the alien)', c.init.you.hp === 100 && c.init.maxHp === 100, JSON.stringify([c.init.you.hp, c.init.maxHp]));
  const move = (x, z, yaw) => s.emit('player:move', [++c.seq, x, 0.1, z, yaw, 0, 0, 0]);
  const want = new Set([0, 1, 2]);
  const got = {};
  const t0 = Date.now();
  while (want.size && Date.now() - t0 < 60_000) {
    const live = [...c.bots.values()].filter((b) => b[5] !== BotState.Inactive && want.has(b[7] ?? 0));
    const b = live[0];
    if (!b) { await sleep(150); continue; }
    // stand 1.6 m from it, facing it
    const fx = b[1] - 1.6, fz = b[2];
    move(fx, fz, Math.PI / 2);
    await sleep(160);
    const n = c.hits.length;
    s.emit('player:swing', ++c.sw);
    await sleep(520);
    for (const h of c.hits.slice(n)) {
      const k = c.bots.get(h[0])?.[7] ?? 0;
      if (h[7] !== undefined && want.has(k)) { got[k] = h[7]; want.delete(k); }
    }
    await sleep(700);
  }
  check('Normal zombie hit: the message says 0.8 m', got[0] === 0.8, JSON.stringify(got));
  check('Runner zombie hit: 1.0 m', got[1] === 1, JSON.stringify(got));
  check('Tank zombie hit: 0.3 m', got[2] === 0.3, JSON.stringify(got));
  check('no player:knock message was sent in Survival (zombies are moved by the server)', c.knocks === 0);
  s.disconnect();
}
if (proc) proc.kill();
console.log(`\n${failed ? failed + ' FAILED' : 'all passed'}`);
process.exit(failed ? 1 : 0);
