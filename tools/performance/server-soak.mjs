// Server memory soak: many short-lived rooms (create, join, play, abandon), heap and RSS sampled after a forced GC
// (the server is started with --expose-gc and PERF_PROBE_GC=1 for this test only). Growth is judged from the slope.
//   node tools/performance/server-soak.mjs [--rooms 60] [--players 8] [--out server-soak.json] [--port 3340]
import { startServer, makeRoom, startRound, walk, bots, sleep, save, opts, r2 } from './lib.mjs';
const o = opts({ rooms: 60, players: 8, out: 'server-soak.json', port: 3340 });
// Survival has its own benchmark (tools/performance/survival.mjs); Infection was removed in Phase 3.19.2.
const MODES = ['free-for-all', 'aliens-vs-zombies'];
const server = await startServer(o.port, { MAX_POWERUPS: '12', PERF_PROBE_GC: '1', ROOM_CLEANUP_MS: '2000', RESERVATION_MS: '1500' });
await sleep(2500);
const rows = [];
const T0 = Date.now();
const sample = (i) => { const s = server.probe(Date.now() - 1500).at(-1); if (s) { rows.push({ rooms: i, t: Math.round((Date.now() - T0) / 1000), heapMB: r2(s.heapUsedMB), rssMB: r2(s.rssMB), externalMB: r2(s.externalMB) }); console.log(i, 'rooms:', 'heap', r2(s.heapUsedMB), 'rss', r2(s.rssMB)); } };
sample(0);
for (let i = 1; i <= o.rooms; i++) {
  try {
    const cs = await makeRoom(server.url, MODES[i % MODES.length], o.players, { seconds: 180 });
    await startRound(cs);
    const stop = walk(cs); cs[0].swing(); await sleep(2500); stop();
    if (i % 4 === 0) await cs[0].req('round:end', {});
    cs.forEach((c) => c.close());
  } catch (e) { console.error('room', i, e.message); for (const b of [...bots]) b.close(); }
  await sleep(2600); // room cleanup
  if (i % 10 === 0) { await sleep(1500); sample(i); }
}
const pts = rows.map((r) => [r.rooms, r.heapMB]), n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
const slope = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
const rss = rows.map((r) => [r.rooms, r.rssMB]), my2 = rss.reduce((a, p) => a + p[1], 0) / n;
const slope2 = rss.reduce((a, p) => a + (p[0] - mx) * (p[1] - my2), 0) / rss.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
const analysis = { rooms: o.rooms, playersPerRoom: o.players, heapSlopeKBPerRoom: r2(slope * 1024), rssSlopeKBPerRoom: r2(slope2 * 1024), first: rows[0], last: rows.at(-1) };
console.log(JSON.stringify(analysis));
save(o.out, { options: o, rows, analysis });
for (const b of [...bots]) b.close(); server.stop(); process.exit(0);
