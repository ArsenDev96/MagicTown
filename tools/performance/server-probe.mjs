// Preloaded into the game server (`node --import tools/performance/server-probe.mjs server/index.ts`) by the
// benchmarks. Records, once a second, the process's event-loop delay, event-loop utilization, memory and CPU
// time to the JSON-lines file in PERF_PROBE_FILE. It changes nothing in the server; it only observes.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { appendFileSync, writeFileSync } from 'node:fs';
import v8 from 'node:v8';

const file = process.env.PERF_PROBE_FILE;
if (file) {
  writeFileSync(file, '');
  const h = monitorEventLoopDelay({ resolution: 5 });
  h.enable();
  let elu = performance.eventLoopUtilization();
  let cpu = process.cpuUsage();
  let t = performance.now();
  setInterval(() => {
    const now = performance.now();
    const e = performance.eventLoopUtilization(elu);
    const c = process.cpuUsage(cpu);
    if (process.env.PERF_PROBE_GC === '1' && globalThis.gc) globalThis.gc(); // (soak test only: heap after a full collection)
    const m = process.memoryUsage();
    const hs = v8.getHeapStatistics();
    appendFileSync(file, JSON.stringify({
      t: Date.now(),
      loopP50: h.percentile(50) / 1e6, loopP95: h.percentile(95) / 1e6, loopP99: h.percentile(99) / 1e6, loopMax: h.max / 1e6,
      elu: e.utilization,
      cpuPct: ((c.user + c.system) / 1000 / (now - t)) * 100,
      rssMB: m.rss / 1048576, heapUsedMB: m.heapUsed / 1048576, heapTotalMB: m.heapTotal / 1048576, externalMB: m.external / 1048576,
      heapLimitMB: hs.heap_size_limit / 1048576,
    }) + '\n');
    h.reset();
    elu = performance.eventLoopUtilization();
    cpu = process.cpuUsage();
    t = now;
  }, 1000).unref();
}
