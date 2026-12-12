// Preloaded into the game server (`node --import tools/performance/server-probe.mjs server/index.ts`) by the
// benchmarks. Records, once a second, the process's event-loop delay, event-loop utilization, memory and CPU
// time to the JSON-lines file in PERF_PROBE_FILE. It changes nothing in the server; it only observes.
// PERF_PROBE_TICKS=1 (Phase 3.20, tools/performance/release-load.mjs) also times every repeating timer's callback by its period
// (the bots' 100 ms step with their navigation, the Survival director's 250 ms step), counts the live timers, the bytes the
// process writes to its sockets (WebSocket frames and HTTP), and, once Survival's code is loaded, the path searches.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { appendFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import v8 from 'node:v8';

const ticks = new Map(); // period ms -> durations (ms) this second
let egress = 0;
let live = 0;
let nav = null;
if (process.env.PERF_PROBE_FILE && process.env.PERF_PROBE_TICKS === '1') {
  const set = globalThis.setInterval, clear = globalThis.clearInterval;
  const mine = new Set();
  globalThis.setInterval = (fn, ms, ...a) => {
    const period = Math.round(Number(ms) || 0);
    const h = set(function (...b) {
      const t0 = performance.now();
      try { return fn.apply(this, b); } finally {
        let l = ticks.get(period);
        if (!l) ticks.set(period, (l = []));
        l.push(performance.now() - t0);
        if (period === 100 && !nav) nav = import('../../server/navigation.ts').then((m) => m.navStats, () => null);
      }
    }, ms, ...a);
    mine.add(h); live = mine.size;
    return h;
  };
  globalThis.clearInterval = (h) => { mine.delete(h); live = mine.size; return clear(h); };
  const write = net.Socket.prototype.write;
  net.Socket.prototype.write = function (chunk, ...a) {
    if (chunk) egress += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length ?? 0;
    return write.call(this, chunk, ...a);
  };
}
const pct = (l, p) => { if (!l.length) return 0; const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
let navLast = null;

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
      ...(process.env.PERF_PROBE_TICKS === '1' ? extra() : {}),
    }) + '\n');
    h.reset();
    elu = performance.eventLoopUtilization();
    cpu = process.cpuUsage();
    t = now;
  }, 1000).unref();
}

/** This second's timer callbacks by period, live intervals, bytes written and path searches (PERF_PROBE_TICKS=1). */
function extra() {
  const out = { ticks: {}, intervals: live, egressKB: egress / 1024, timeouts: process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length };
  for (const [period, l] of ticks) if (l.length) out.ticks[period] = { n: l.length, p50: pct(l, 0.5), p95: pct(l, 0.95), max: Math.max(...l), sum: l.reduce((a, b) => a + b, 0) };
  ticks.clear();
  egress = 0;
  nav?.then((n) => { if (n) navLast = n; });
  if (navLast) out.nav = { ...navLast };
  return out;
}
