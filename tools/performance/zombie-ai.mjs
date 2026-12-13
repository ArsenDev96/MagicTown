// Phase 3.21.2: the zombies' behaviour and cost, measured headlessly on a simulated clock (no server, no browser), so two
// versions of server/bots.ts can be compared on exactly the same scenarios.
//
//   node --expose-gc --disable-warning=ExperimentalWarning tools/performance/zombie-ai.mjs [--root=<checkout>] [--json=<file>] [--quick]
//
// `--root` points at another checkout of the project (for example a `git worktree` of an earlier commit) whose
// server/bots.ts and server/navigation.ts are measured instead of this one's. The scenarios, the players' routes and the
// seeds are the same for every root.
//
// Scenarios: one player walking the streets with 6, 12 and 24 zombies; three players (distribution of the horde); a player
// standing still behind the buildings far from the horde (narrow passages, long detours); a player on a roof (gathering),
// who then steps down; a player on a spot the zombies cannot reach (a bench: blocked route); a solo pause in the middle of
// a chase; a boss-sized body among the horde.
//
// Measured per scenario: the AI update's duration (wall clock around each tick: mean, p99, worst), process CPU, path
// searches and failed searches, stuck episodes (recoveries) and relocations, bytes sent to the pages (JSON length),
// target switches between players and targets dropped, wire-state changes, heading reversals (visible jitter), crowding
// (pairs closer than 0.6 m, closest pair), time to the first swipe that lands, and the heap.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const root = path.resolve(args.find((a) => a.startsWith('--root='))?.slice(7) ?? path.join(import.meta.dirname, '../..'));
const jsonOut = args.find((a) => a.startsWith('--json='))?.slice(7);
const quick = args.includes('--quick');
const mod = (p) => import(pathToFileURL(path.join(root, p)).href);
const { BotManager } = await mod('server/bots.ts');
const nav = await mod('server/navigation.ts');
const { BOT_TUNING: T, BotState } = await mod('shared/bots.ts');
const { SURVIVAL, kindIndex, zombieHealthFor } = await mod('shared/survival.ts');
const { SPAWN_POINTS } = await mod('shared/protocol.ts');
const { walkable, room, findPath, pathOut, navStats, lineClear } = nav;

// --- A simulated clock --------------------------------------------------------------------------------------------------
const realNow = performance.now.bind(performance);
let clock = 1_000_000;
performance.now = () => clock;

let seed = 9001;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const spot = (minRoom = 2, half = 70) => { for (;;) { const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half; if (walkable(x, z) && room(x, z) >= minRoom) return { x, z }; } };
const Z = SURVIVAL.zombieTypes;
const spec = (kind, players = 1) => ({ kind: kindIndex(kind), health: zombieHealthFor(players, SURVIVAL, kind), speed: Z[kind].speed, damage: Z[kind].damage, cooldownMs: Z[kind].attackCooldownMs, scale: Z[kind].scale });
const KING = { kind: 100, health: 1000, speed: 3.0, damage: 35, cooldownMs: 2200, scale: 2, reach: 2.3 };
/** A wave's mix like the real ones: mostly Normal, some Runners and Tanks. */
const mix = (n) => Array.from({ length: n }, (_, k) => spec(k % 6 === 5 ? 'tank' : k % 3 === 2 ? 'runner' : 'normal'));

/** A walking route through the town: waypoints from one walkable spot to the next, `legs` times. */
function route(start, legs) {
  const pts = [start.x, start.z];
  let at = start;
  for (let k = 0; k < legs; k++) {
    for (let tries = 0; tries < 40; tries++) {
      const to = spot(2, 60);
      const d = Math.hypot(to.x - at.x, to.z - at.z);
      if (d < 15 || d > 45 || !findPath(at.x, at.z, to.x, to.z, 20000)) continue;
      for (let i = 0; i < pathOut.length; i++) pts.push(pathOut.xz[i * 2], pathOut.xz[i * 2 + 1]);
      at = to;
      break;
    }
  }
  return pts;
}

/** A player who follows `pts` at `speed` m/s (stopping now and then), or stands still. */
function walker(id, pts, speed = 4.2) {
  const p = { info: { id, x: pts[0], y: 0.1, z: pts[1] }, at: 2, speed, pauseUntil: 0 };
  p.step = (dt) => {
    if (clock < p.pauseUntil || p.at >= pts.length) return;
    let left = speed * dt;
    while (left > 0 && p.at < pts.length) {
      const tx = pts[p.at], tz = pts[p.at + 1];
      const d = Math.hypot(tx - p.info.x, tz - p.info.z);
      if (d <= left) { p.info.x = tx; p.info.z = tz; left -= d; p.at += 2; if (rnd() < 0.15) { p.pauseUntil = clock + 800 + rnd() * 1500; break; } }
      else { p.info.x += ((tx - p.info.x) / d) * left; p.info.z += ((tz - p.info.z) / d) * left; left = 0; }
    }
  };
  return p;
}

function world(players, extra = {}) {
  const w = { players, tags: [], bytes: 0, messages: 0 };
  w.host = {
    targets: (out) => { let n = 0; for (const p of w.players) if (!p.gone) out[n++] = p; return n; },
    tag: (bot, victim) => w.tags.push({ at: clock, bot: bot.id, victim: victim.info.id }),
    send: (msg) => { w.messages++; w.bytes += JSON.stringify(msg).length; },
    lure: (r) => { const live = w.players.filter((p) => !p.gone); return live.length ? live[Math.floor(r * live.length)].info : null; },
    hunt: true,
    speedFactor: 1,
    ...extra,
  };
  return w;
}

/** Places the bots in play on roomy ground `rMin`–`rMax` m from (x, z). */
function placeAround(m, x, z, rMin, rMax) {
  for (const b of m.bots) {
    if (b.state === BotState.Inactive) continue;
    for (let k = 0; k < 200; k++) {
      const a = rnd() * Math.PI * 2, r = rMin + rnd() * (rMax - rMin);
      const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      if (walkable(px, pz) && room(px, pz) >= 2) { b.x = px; b.z = pz; b.checkX = px; b.checkZ = pz; break; }
    }
  }
}

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/**
 * Runs `m` for `seconds` of simulated time, moving the players, and measures. `onTick(t)` runs before each tick.
 */
function measure(name, m, w, seconds, onTick) {
  const live = () => m.bots.filter((b) => b.state !== BotState.Inactive);
  const prev = new Map();
  const r = {
    name, bots: live().length, seconds,
    tickMs: [], paths0: m.stats.paths, failed0: navStats.failed, rec0: m.stats.recoveries, rel0: m.stats.relocations, swipes0: m.stats.swipes, perPlayer: new Map(), revBy: {},
    switches: 0, drops: 0, stateChanges: 0, reversals: 0, movingBotTicks: 0, crowdPairs: 0, closest: Infinity, firstTag: null,
    targetShare: 0, shareSamples: 0, cpu0: process.cpuUsage(),
  };
  const bytes0 = w.bytes, tags0 = w.tags.length;
  const t0 = clock;
  for (let t = 0; t < seconds * 10; t++) {
    onTick?.(t);
    for (const p of w.players) p.step?.(T.tickMs / 1000);
    clock += T.tickMs;
    const h0 = process.hrtime.bigint();
    m.run();
    r.tickMs.push(Number(process.hrtime.bigint() - h0) / 1e6);
    if (r.firstTag === null && w.tags.length > tags0) r.firstTag = (clock - t0) / 1000;
    const L = live();
    const counts = new Map();
    for (const b of L) {
      const p = prev.get(b.id);
      const tgt = b.target ? b.target.info.id : 0;
      if (tgt) counts.set(tgt, (counts.get(tgt) ?? 0) + 1);
      if (p) {
        if (p.tgt && tgt && p.tgt !== tgt) r.switches++;
        if (p.tgt && !tgt && w.players.some((q) => !q.gone && q.info.id === p.tgt)) r.drops++;
        if (p.state !== b.state) r.stateChanges++;
        if (b.speed > 0.3 && p.speed > 0.3) {
          r.movingBotTicks++;
          const dy = wrap(b.yaw - p.yaw);
          if (Math.abs(dy) > 0.06 && Math.abs(p.dy) > 0.06 && Math.sign(dy) !== Math.sign(p.dy)) { r.reversals++; const k = b.mode ?? "-"; r.revBy[k] = (r.revBy[k] ?? 0) + 1; }
          prev.set(b.id, { tgt, state: b.state, speed: b.speed, yaw: b.yaw, dy });
          continue;
        }
      }
      prev.set(b.id, { tgt, state: b.state, speed: b.speed, yaw: b.yaw, dy: 0 });
    }
    if (w.players.length > 1 && L.length) {
      let max = 0; for (const c of counts.values()) max = Math.max(max, c);
      r.targetShare += max / L.length; r.shareSamples++;
      for (const p of w.players) r.perPlayer.set(p.info.id, (r.perPlayer.get(p.info.id) ?? 0) + (counts.get(p.info.id) ?? 0));
    }
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const d = Math.hypot(L[i].x - L[j].x, L[i].z - L[j].z);
      if (d < 0.6) r.crowdPairs++;
      if (d < r.closest) r.closest = d;
    }
  }
  const cpu = process.cpuUsage(r.cpu0);
  const ms = r.tickMs.slice().sort((a, b) => a - b);
  const botMin = (r.bots * seconds) / 60;
  return {
    name, bots: r.bots, seconds,
    tickMeanMs: +(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(4),
    tickP99Ms: +ms[Math.floor(ms.length * 0.99)].toFixed(3),
    tickMaxMs: +ms[ms.length - 1].toFixed(3),
    cpuPctOfCore: +(((cpu.user + cpu.system) / 1000) / (seconds * 1000) * 100).toFixed(3), // CPU per second of game time
    paths: m.stats.paths - r.paths0,
    pathsPerBotMin: +((m.stats.paths - r.paths0) / botMin).toFixed(2),
    failedPaths: navStats.failed - r.failed0,
    stuck: m.stats.recoveries - r.rec0,
    relocations: m.stats.relocations - r.rel0,
    bytesPerSec: Math.round((w.bytes - bytes0) / seconds),
    tags: w.tags.length - tags0,
    swipes: m.stats.swipes - r.swipes0,
    firstTagS: r.firstTag,
    targetSwitchesPerBotMin: +(r.switches / botMin).toFixed(2),
    targetDropsPerBotMin: +(r.drops / botMin).toFixed(2),
    stateChangesPerBotMin: +(r.stateChanges / botMin).toFixed(2),
    reversalsPer100MovingTicks: +(r.movingBotTicks ? (r.reversals / r.movingBotTicks) * 100 : 0).toFixed(2),
    crowdPairsPerTick: +(r.crowdPairs / (seconds * 10)).toFixed(2),
    closestPairM: +r.closest.toFixed(2),
    reversalsByMode: r.revBy,
    modes: m.modeCounts ? m.modeCounts() : undefined,
    largestShareOfHorde: r.shareSamples ? +(r.targetShare / r.shareSamples).toFixed(2) : null,
    huntersPerPlayer: r.shareSamples ? [...r.perPlayer.values()].map((v) => +(v / r.shareSamples).toFixed(1)) : null,
  };
}

const results = [];
const out = (res, more = {}) => { const o = { ...res, ...more }; results.push(o); console.log(JSON.stringify(o)); };
const S = quick ? 0.5 : 1;

// 1. One player walking the streets, 6 / 12 / 24 zombies.
for (const n of [6, 12, 24]) {
  seed = 1000 + n;
  const start = spot(3, 40);
  const p = walker(1, route(start, 8));
  const w = world([p]);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 77 + n, [], true);
  m.activate(n, [p.info], 18, mix(n));
  out(measure(`street chase, ${n} zombies`, m, w, 90 * S));
  m.dispose();
}

// 2. Three players apart from each other, 24 zombies.
{
  seed = 2024;
  const ps = [1, 2, 3].map((id) => walker(id, route(spot(3, 50), 8)));
  const w = world(ps);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 31, [], true);
  m.activate(24, ps.map((p) => p.info), 18, mix(24));
  const r = measure('three players, 24 zombies', m, w, 90 * S, (t) => {
    if (t === 450) ps[1].gone = true; // the second player is eliminated half-way
  });
  out(r);
  m.dispose();
}

// 2b. Two players close together (8–12 m), the horde coming from one side: how it shares itself out.
{
  seed = 2525;
  const a = spot(3, 40);
  let b;
  for (;;) { const s = spot(3, 40); const d = Math.hypot(s.x - a.x, s.z - a.z); if (d > 8 && d < 12 && lineClear(a.x, a.z, s.x, s.z)) { b = s; break; } }
  const ps = [{ info: { id: 1, x: a.x, y: 0.1, z: a.z } }, { info: { id: 2, x: b.x, y: 0.1, z: b.z } }];
  const w = world(ps);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 25, [], true);
  m.activate(16, [], 0, mix(16));
  // Every zombie starts nearer the first player (behind them, seen from the second).
  const ux = (a.x - b.x) / Math.hypot(a.x - b.x, a.z - b.z), uz = (a.z - b.z) / Math.hypot(a.x - b.x, a.z - b.z);
  placeAround(m, a.x + ux * 22, a.z + uz * 22, 0, 9);
  out(measure('two players together, 16 zombies', m, w, 40 * S));
  m.dispose();
}

// 3. A player standing still far away behind the buildings (long detours, narrow passages).
{
  seed = 3003;
  let p0, a0;
  for (;;) { p0 = spot(2, 60); a0 = spot(3, 60); const d = Math.hypot(p0.x - a0.x, p0.z - a0.z); if (d > 45 && d < 70 && !lineClear(p0.x, p0.z, a0.x, a0.z)) break; }
  const p = { info: { id: 1, x: p0.x, y: 0.1, z: p0.z } };
  const w = world([p]);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 5, [], true);
  m.activate(12, [p.info], 0, mix(12));
  placeAround(m, a0.x, a0.z, 0, 8);
  let arrived = null;
  const tStart = clock;
  const r = measure('far player behind buildings, 12 zombies', m, w, 60 * S, () => {
    if (arrived === null && m.bots.filter((b) => b.state !== BotState.Inactive && Math.hypot(b.x - p0.x, b.z - p0.z) < 4).length >= 6) arrived = clock - tStart;
  });
  out(r, { halfArrivedS: arrived === null ? null : +((arrived) / 1000).toFixed(1) });
  m.dispose();
}

// 4. A player on a roof (out of reach), then down on the ground.
{
  seed = 4004;
  // A blocked spot (a building) right beside walkable ground: the roof.
  let roof;
  for (;;) { const s = spot(2, 50); for (let k = 0; k < 8; k++) { const x = s.x + Math.sin(k) * 3, z = s.z + Math.cos(k) * 3; if (!walkable(x, z) && !walkable(x + 1, z) && !walkable(x - 1, z)) { roof = { x, z }; break; } } if (roof) break; }
  const p = { info: { id: 1, x: roof.x, y: 6, z: roof.z } };
  const w = world([p]);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 8, [], true);
  m.activate(16, [p.info], 0, mix(16));
  placeAround(m, roof.x, roof.z, 12, 35);
  const r = measure('player on a roof, 16 zombies', m, w, 40 * S);
  const L = m.bots.filter((b) => b.state !== BotState.Inactive);
  const d = L.map((b) => Math.hypot(b.x - roof.x, b.z - roof.z)).sort((a, b) => a - b);
  const moving = L.filter((b) => b.speed > 0.3).length;
  out(r, { within10m: d.filter((x) => x < 10).length, medianDistM: +d[Math.floor(d.length / 2)].toFixed(1), movingAtEnd: moving });
  // Down on the ground beside the building.
  const g = { x: 0, z: 0 };
  nav.nearestWalkable(roof.x, roof.z, 8, g);
  p.info.x = g.x; p.info.z = g.z; p.info.y = 0.1;
  out(measure('roof player steps down', m, w, 10 * S));
  m.dispose();
}

// 5. A player on a spot nobody can reach on foot (a bench top 0.5 m up, inside blocked cells): the blocked route.
{
  seed = 5005;
  let b0;
  for (;;) { const s = spot(2, 50); const x = s.x + 1.5, z = s.z; if (!walkable(x, z) && room(s.x, s.z) >= 1) { b0 = { x, z }; break; } }
  const p = { info: { id: 1, x: b0.x, y: 0.5, z: b0.z } };
  const w = world([p]);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 12, [], true);
  m.activate(12, [p.info], 0, mix(12));
  placeAround(m, b0.x, b0.z, 10, 30);
  out(measure('blocked spot (a bench), 12 zombies', m, w, 30 * S));
  m.dispose();
}

// 6. A solo pause in the middle of a chase: nothing moves, nothing is searched, and it carries on.
{
  seed = 6006;
  const p = walker(1, route(spot(3, 40), 6));
  const w = world([p]);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 66, [], true);
  m.activate(24, [p.info], 18, mix(24));
  const first = measure('pause: before', m, w, 20 * S);
  m.pause();
  const before = m.bots.map((b) => [b.x, b.z]);
  const paths0 = m.stats.paths;
  clock += 30_000; // 30 s paused: no ticks run (the timer is stopped; run() is not called)
  const still = m.bots.every((b, i) => b.x === before[i][0] && b.z === before[i][1]);
  m.resume();
  const after = measure('pause: after', m, w, 20 * S);
  out(first); out(after, { stoodStill: still, pathsWhilePaused: m.stats.paths - paths0 - after.paths });
  m.dispose();
}

// 7. The boss's big body among 12 zombies, chasing a walking player.
{
  seed = 7007;
  const p = walker(1, route(spot(3, 40), 6));
  const w = world([p]);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 70, [], true);
  m.activate(13, [p.info], 18, [KING, ...mix(12)]);
  out(measure('boss and 12 zombies', m, w, 60 * S));
  m.dispose();
}

performance.now = realNow;
globalThis.gc?.();
const heap = process.memoryUsage();
console.log(JSON.stringify({ heapUsedMB: +(heap.heapUsed / 1048576).toFixed(1), rssMB: +(heap.rss / 1048576).toFixed(1) }));
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ root, results, heapUsedMB: +(heap.heapUsed / 1048576).toFixed(1) }, null, 2));
