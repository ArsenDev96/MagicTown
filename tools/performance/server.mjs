// Server capacity benchmark with simulated clients (raw socket.io bots; no rendering). Each workload starts a
// fresh production server with the event-loop probe, builds the rooms, runs a warm-up window and a steady-state
// window, and reports CPU, memory, event-loop delay/utilization and traffic. Everything is on one machine
// (server and bots share the CPU), so the numbers are conservative for the server.
//
//   node tools/performance/server.mjs [--workloads 4x1:free-for-all,16x1:aliens-vs-zombies,...] [--warmup 10] [--seconds 30]
//     workload = <players per room>x<rooms>:<mode>    e.g. 16x2:free-for-all   (default: the whole audit set)
//     [--actions 1]  bots swing about every 2.5 s (gameplay events)   [--out server.json] [--port 3333]
import { startServer, summarizeProbe, makeRoom, startRound, walk, netTotals, clearCounts, bots, sleep, save, opts, r2, until, mean } from './lib.mjs';

const DEFAULT = '4x1:free-for-all,8x1:free-for-all,16x1:free-for-all,16x1:aliens-vs-zombies,16x2:free-for-all,16x4:mixed';
const o = opts({ workloads: DEFAULT, warmup: 10, seconds: 30, actions: 1, out: 'server.json', port: 3333 });
// Survival (bots, waves) has its own benchmark: tools/performance/survival.mjs. Infection was removed in Phase 3.19.2.
const MODES = ['free-for-all', 'aliens-vs-zombies'];
const rows = [];

for (const w of o.workloads.split(',')) {
  const [shape, modeName] = w.split(':');
  const [n, rooms] = shape.split('x').map(Number);
  const server = await startServer(o.port, { MAX_POWERUPS: '12' });
  await sleep(1500);
  const idle = summarizeProbe(server.probe(Date.now() - 1200));
  const t0 = Date.now();
  const roomBots = [], createMs = [];
  try {
    for (let r = 0; r < rooms; r++) {
      const mode = modeName === 'mixed' ? MODES[r % MODES.length] : modeName;
      const t = performance.now();
      const cs = await makeRoom(server.url, mode, n, { seconds: 180 });
      createMs.push(performance.now() - t);
      await startRound(cs);
      roomBots.push(cs);
    }
    const all = roomBots.flat();
    const stops = roomBots.map((cs, i) => walk(cs, { center: [-30 + i * 7, -20 + i * 5] }));
    const acts = o.actions ? setInterval(() => { const b = all[Math.floor(Math.random() * all.length)]; b.swing(); }, Math.max(50, 2500 / all.length)) : null;
    const tWarm = Date.now();
    await sleep(o.warmup * 1000);
    const tSteady = Date.now();
    clearCounts(all);
    await sleep(o.seconds * 1000);
    const tEnd = Date.now();
    const net = netTotals(all, (tEnd - tSteady) / 1000);
    if (acts) clearInterval(acts);
    stops.forEach((s) => s());
    const warm = summarizeProbe(server.probe(tWarm).filter((r) => r.t < tSteady));
    const steady = summarizeProbe(server.probe(tSteady).filter((r) => r.t <= tEnd + 500));
    // room cleanup: everybody leaves, then the rooms are closed after ROOM_CLEANUP_MS (default 60 s; not waited here)
    const before = server.probe(Date.now() - 1200).at(-1);
    for (const c of all) c.close();
    await sleep(3000);
    const after = server.probe(Date.now() - 1200).at(-1);
    const row = { workload: w, playersPerRoom: n, rooms, totalPlayers: n * rooms, mode: modeName, idleServer: idle, warmup: warm, steady, network: net, roomCreateAndJoinMs: { each: createMs.map(r2), mean: r2(mean(createMs)) }, afterEveryoneLeft: { rssMB: r2(after?.rssMB), heapUsedMB: r2(after?.heapUsedMB), duringRssMB: r2(before?.rssMB), duringHeapMB: r2(before?.heapUsedMB) } };
    rows.push(row);
    console.log(`${w}: steady CPU ${steady.cpuPctOfOneCore.mean}% (max ${steady.cpuPctOfOneCore.max}), ELU ${steady.eventLoopUtilization.mean}, loop p99 ${steady.eventLoopDelayMs.p99} ms, RSS ${steady.rssMB.end} MB, heap ${steady.heapUsedMB.end} MB; per client in ${net.receivedPerClient.msgsPerSec} msg/s ${net.receivedPerClient.kbPerSec} KB/s, out ${net.sentPerClient.msgsPerSec} msg/s; total out ${net.serverOutTotalKBps} KB/s`);
  } catch (e) {
    console.error('FAILED', w, e.message);
    rows.push({ workload: w, error: e.message });
  }
  for (const c of [...bots]) c.close();
  server.stop();
  await sleep(1500);
}
save(o.out, { options: o, note: 'Server and simulated clients share one machine. Bytes are JSON payload lengths of the socket.io events (framing and WebSocket headers excluded).', rows });
process.exit(0);
