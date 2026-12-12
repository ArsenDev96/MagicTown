// Phase 3.20 (v0.4.0 release): the game server under the release's workloads, on THIS machine. Server only (raw Socket.IO
// clients, no browser). Each scenario starts a fresh server with tools/performance/server-probe.mjs (PERF_PROBE_TICKS=1), lets
// it settle, then measures a window: CPU (share of one core), event loop, memory, the bots' 100 ms step and the Survival
// director's 250 ms step (each callback timed), path searches, bytes written to the sockets, and live timers.
//
//   node --disable-warning=ExperimentalWarning tools/performance/release-load.mjs [--only one,rooms,horde,boss,mixed,repeat]
//        [--seconds 45] [--port 3420] [--out phase-3.20/release-load.json]
//
// Survival players hover out of the zombies' reach (12 m up) and fly to another open spot of the town every 3 s, so the
// zombies keep chasing and re-planning their paths and nobody is eliminated during the measurement. PvP players walk circles.
//   one     production settings (NODE_ENV=production): one solo Survival room, wave 1.
//   rooms   production settings: six Survival rooms of two players each, wave 1.
//   horde   development server with SURVIVAL_TUNING (the only way to reach it at once): four players, a wave of 40, so the
//           server's limit of 24 zombies is in play and the rest queue; default zombie types and numbers otherwise.
//   boss    development server, SURVIVAL_TUNING: wave 2 is a boss wave sized like the real wave 10 (four players: the King at
//           his real strength for four, 32 escorts, so 24 in play with his summons); the players clear wave 1 first.
//   mixed   production settings: three Survival rooms (two players each) + two Free-for-All rooms (eight) + one Aliens vs.
//           Zombies room (eight) at once.
//   repeat  production settings, three solo Survival rooms side by side: each player stands still until the horde wins,
//           Play Again, four times (five matches per room), then leaves; memory after a forced GC and timers left behind.
import { POWERUP_POINTS } from '../../shared/powerup-points.ts';
import { walkable } from '../../server/navigation.ts';
import { makeRoom, mean, opts, pct, r2, save, sleep, startRound, startServer, summarizeProbe, until, walk } from './lib.mjs';

const o = opts({ only: '', seconds: 45, port: 3420, out: 'phase-3.20/release-load.json' });
const only = o.only ? String(o.only).split(',') : ['one', 'rooms', 'horde', 'boss', 'mixed', 'repeat'];
const SECONDS = Number(o.seconds);
const SPOTS = POWERUP_POINTS.filter((p) => p.y < 0.8 && walkable(p.x, p.z));
const PROD = { NODE_ENV: 'production' };

/** Survival listeners on a lib bot: state, zombies on the wire, health. */
function track(c) {
  c.st = null; c.zombies = new Map(); c.hp = null;
  c.s.on('world:init', (m) => { c.st = m.survival ?? c.st; c.hp = m.you?.hp ?? c.hp; c.zombies.clear(); for (const w of m.bots?.bots ?? []) if (w[5] !== 6) c.zombies.set(w[0], w); });
  c.s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; });
  c.s.on('bots:state', (m) => { if (m.full) c.zombies.clear(); for (const w of m.bots) { if (w[5] === 6) c.zombies.delete(w[0]); else c.zombies.set(w[0], w); } });
  c.s.on('player:health', (m) => { if (m[0] === c.id) c.hp = m[1]; });
  return c;
}
async function survivalRoom(base, n, names) {
  const cs = await makeRoom(base, 'survival', n, { names });
  cs.forEach(track);
  await startRound(cs);
  await until(() => cs.every((c) => c.st?.phase === 'wave'), 15000);
  return cs;
}
/** Hover 12 m up and fly to another open spot every 3 s (positions refreshed at 5 Hz). Returns stop(). */
function roam(cs, offset = 0) {
  let k = offset;
  const at = new Map();
  const pick = () => cs.forEach((c, i) => at.set(c, SPOTS[(k * 7 + i * 13 + offset * 5) % SPOTS.length]));
  pick();
  const fly = setInterval(() => { k++; pick(); }, 3000);
  const keep = setInterval(() => { for (const c of cs) { const p = at.get(c); c.move(p.x, p.z, 0, 12); } }, 200);
  return () => { clearInterval(fly); clearInterval(keep); };
}
/** Fights at ground level (next to the nearest zombie, a swing) until `done()`. */
async function clearWave(cs, done, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end && !done()) {
    for (const c of cs) {
      const best = [...c.zombies.values()][0];
      if (best) { c.move(best[1] + 1.1, best[2], -Math.PI / 2, 0.12); c.swing(); }
    }
    await sleep(350);
  }
  return done();
}

/** The measurement window's numbers from the probe rows. */
function measure(rows, extra = {}) {
  const proc = summarizeProbe(rows);
  const byPeriod = (p) => {
    const l = rows.map((r) => r.ticks?.[p]).filter(Boolean);
    if (!l.length) return null;
    return { perSec: r2(mean(l.map((x) => x.n))), p50Ms: r2(pct(l.map((x) => x.p50), 50)), p95Ms: r2(pct(l.map((x) => x.p95), 95)), maxMs: r2(Math.max(...l.map((x) => x.max))), msPerSec: r2(mean(l.map((x) => x.sum))) };
  };
  const n0 = rows.find((r) => r.nav)?.nav, n1 = [...rows].reverse().find((r) => r.nav)?.nav;
  const secs = rows.length || 1;
  const nav = n0 && n1 ? { searchesPerSec: r2((n1.searches - n0.searches) / secs), failedPerSec: r2((n1.failed - n0.failed) / secs), cellsExpandedPerSec: Math.round((n1.expanded - n0.expanded) / secs), msPerSec: r2((n1.ms - n0.ms) / secs), worstSearchMs: r2(n1.maxMs) } : null;
  return {
    ...proc,
    botsStep100ms: byPeriod(100), directorStep250ms: byPeriod(250), navigation: nav,
    egressKBps: { mean: r2(mean(rows.map((r) => r.egressKB ?? 0))), max: r2(Math.max(...rows.map((r) => r.egressKB ?? 0))) },
    liveIntervals: { start: rows[0]?.intervals, end: rows.at(-1)?.intervals },
    ...extra,
  };
}
const line = (name, m) => console.log(`${name.padEnd(7)} cpu ${m.cpuPctOfOneCore.mean}% (p95 ${m.cpuPctOfOneCore.p95}, max ${m.cpuPctOfOneCore.max})  loop p99 ${m.eventLoopDelayMs.p99} ms  rss max ${m.rssMB.max} MB heap max ${m.heapUsedMB.max} MB  bots step p50/p95/max ${m.botsStep100ms?.p50Ms}/${m.botsStep100ms?.p95Ms}/${m.botsStep100ms?.maxMs} ms (${m.botsStep100ms?.msPerSec} ms/s)  director ${m.directorStep250ms?.p95Ms} ms p95  paths ${m.navigation?.searchesPerSec}/s (${m.navigation?.msPerSec} ms/s, worst ${m.navigation?.worstSearchMs})  out ${m.egressKBps.mean} KB/s`);

async function scenario(name, env, setup) {
  const server = await startServer(o.port, { PERF_PROBE_TICKS: '1', ...env });
  const all = [];
  const stops = [];
  try {
    const info = await setup(server.url, all, stops);
    await sleep(5000); // settle
    const t0 = Date.now();
    const peaks = { zombiesInPlay: 0 };
    const watch = setInterval(() => { for (const c of all) if (c.zombies) peaks.zombiesInPlay = Math.max(peaks.zombiesInPlay, c.zombies.size); }, 250);
    await sleep(SECONDS * 1000);
    clearInterval(watch);
    const rows = server.probe(t0);
    const m = measure(rows, { players: all.length, ...peaks, ...(typeof info === 'function' ? info() : info ?? {}) });
    line(name, m);
    return m;
  } finally {
    for (const s of stops) s();
    for (const c of all) c.close();
    server.stop();
    await sleep(1200);
  }
}

const results = { when: new Date().toISOString(), machine: 'this machine (see the report); NOT Render', seconds: SECONDS };

if (only.includes('one')) results.one = await scenario('one', PROD, async (url, all, stops) => {
  const cs = await survivalRoom(url, 1, 'One'); all.push(...cs); stops.push(roam(cs));
  return () => ({ wave: cs[0].st?.wave, goal: cs[0].st?.goal });
});
if (only.includes('rooms')) results.rooms = await scenario('rooms', PROD, async (url, all, stops) => {
  for (let r = 0; r < 6; r++) { const cs = await survivalRoom(url, 2, 'R' + r); all.push(...cs); stops.push(roam(cs, r * 3)); }
  return { rooms: 6 };
});
if (only.includes('horde')) results.horde = await scenario('horde', { SOLO_TESTING: '0', SURVIVAL_TUNING: JSON.stringify({ soloZombies: [40, 40, 40, 40, 40], waveMix: [[8, 6, 4]] }) }, async (url, all, stops) => {
  const cs = await survivalRoom(url, 4, 'H'); all.push(...cs); stops.push(roam(cs));
  await until(() => cs[0].zombies.size >= 24, 20000);
  return () => ({ goal: cs[0].st?.goal, queuedPlusAlive: cs[0].st?.alive });
});
if (only.includes('boss')) results.boss = await scenario('boss', { SOLO_TESTING: '0', SURVIVAL_TUNING: JSON.stringify({ soloZombies: [1, 33, 33, 33, 33], waveMix: [[1, 0, 0], [7, 5, 3]], boss: { every: 2 } }) }, async (url, all, stops) => {
  const cs = await survivalRoom(url, 4, 'B'); all.push(...cs);
  await clearWave(cs, () => cs[0].st?.wave === 2);
  await until(() => cs[0].st?.wave === 2 && cs[0].st.phase === 'wave' && !!cs[0].st.boss, 20000);
  stops.push(roam(cs));
  return () => ({ wave: cs[0].st?.wave, boss: cs[0].st?.boss && { hp: cs[0].st.boss.hp, max: cs[0].st.boss.max, slams: cs[0].st.boss.slams, minions: cs[0].st.boss.minions }, goal: cs[0].st?.goal });
});
if (only.includes('mixed')) results.mixed = await scenario('mixed', PROD, async (url, all, stops) => {
  for (let r = 0; r < 3; r++) { const cs = await survivalRoom(url, 2, 'M' + r); all.push(...cs); stops.push(roam(cs, r * 4)); }
  for (const [mode, n] of [['free-for-all', 8], ['free-for-all', 8], ['aliens-vs-zombies', 8]]) {
    const cs = await makeRoom(url, mode, n, { names: mode[0] }); await startRound(cs); all.push(...cs); stops.push(walk(cs, { center: [-30 + all.length, -20] }));
  }
  return { survivalRooms: 3, ffaRooms: 2, avzRooms: 1 };
});
if (only.includes('repeat')) {
  const server = await startServer(o.port, { ...PROD, PERF_PROBE_TICKS: '1', PERF_PROBE_GC: '1', ROOM_CLEANUP_MS: '1500' });
  const t0 = Date.now();
  try {
    await sleep(3000);
    const base = server.probe(t0).at(-1);
    const rooms = [];
    for (let r = 0; r < 3; r++) rooms.push((async () => {
      const cs = await survivalRoom(server.url, 1, 'Rep' + r);
      const c = cs[0];
      const matches = [];
      for (let m = 1; m <= 5; m++) {
        c.move(SPOTS[r].x, SPOTS[r].z, 0, 0.12);
        const t = Date.now();
        const over = await until(() => c.room?.round?.state === 'results', 150000);
        matches.push({ over, seconds: r2((Date.now() - t) / 1000), wave: c.st?.wave });
        if (m < 5) { await c.req('round:rematch'); await until(() => c.room?.round?.state === 'active' && c.st?.wave === 1 && c.st.phase === 'wave', 15000); }
      }
      await c.req('room:leave');
      c.close();
      return matches;
    })());
    const matches = await Promise.all(rooms);
    await sleep(4000); // rooms close after 1.5 s
    const rows = server.probe(t0);
    const firstMatch = rows.find((r) => r.t > t0 + 15000);
    const end = rows.at(-1);
    results.repeat = {
      matches, process: summarizeProbe(rows),
      afterGcMB: { beforeAnyRoom: { heap: r2(base.heapUsedMB), rss: r2(base.rssMB) }, duringFirstMatches: { heap: r2(firstMatch?.heapUsedMB), rss: r2(firstMatch?.rssMB) }, afterAllRoomsClosed: { heap: r2(end.heapUsedMB), rss: r2(end.rssMB) } },
      liveIntervals: { beforeAnyRoom: base.intervals, peak: Math.max(...rows.map((r) => r.intervals ?? 0)), afterAllRoomsClosed: end.intervals },
      pendingTimeouts: { beforeAnyRoom: base.timeouts, afterAllRoomsClosed: end.timeouts },
    };
    const R = results.repeat;
    console.log(`repeat  ${matches.flat().length} matches (${matches.map((m) => m.map((x) => (x.over ? x.seconds + 's' : 'no')).join(' ')).join(' | ')})  heap after GC ${R.afterGcMB.beforeAnyRoom.heap} → ${R.afterGcMB.duringFirstMatches.heap} → ${R.afterGcMB.afterAllRoomsClosed.heap} MB, rss ${R.afterGcMB.beforeAnyRoom.rss} → ${R.afterGcMB.afterAllRoomsClosed.rss} MB, intervals ${R.liveIntervals.beforeAnyRoom} → ${R.liveIntervals.peak} → ${R.liveIntervals.afterAllRoomsClosed}, timeouts ${R.pendingTimeouts.beforeAnyRoom} → ${R.pendingTimeouts.afterAllRoomsClosed}`);
  } finally { server.stop(); await sleep(1000); }
}
save(o.out, results);
