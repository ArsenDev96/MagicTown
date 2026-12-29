// Phase 3.21.10: what Survival's wave events cost with 24 active zombies (the limit): an ordinary wave against a wave of each event. Two parts:
//   server   CPU, memory and network traffic of a room of four light clients that walk and attack (no page): one server per case, side by side
//   client   a real page (1280x720, high quality) in the middle of the horde, attacking: frame rate, frame times, draw calls, heap; one after another
//
//   node tools/performance/events.mjs [--part server|client] [--port 3392] [--seconds 20] [--only none,runner-rush] [--out phase-3.21.10/events-server.json]
//
// Needs the production build (dist/). Run the client part with nothing else on the machine (about 20 s per case); the server part takes about 40 s.
import { WAVE_EVENT_IDS } from '../../shared/events.ts';
import { launchChrome, startServer, sleep, save, opts, pct, r2, mean, summarizeProbe, makeRoom, startRound, walk, clearCounts, netTotals, until } from './lib.mjs';

const o = opts({ part: 'server', port: 3392, seconds: 0, only: '', out: '' });
const seconds = o.seconds || (o.part === 'server' ? 20 : 8);
const cases = ['none', ...WAVE_EVENT_IDS].filter((c) => !o.only || o.only.split(',').includes(c));
/** Nobody can die and no zombie falls, so the 24 stay 24. The ordinary wave has a late wave's usual mix. */
const tuning = (id) => JSON.stringify({
  intermissionMs: 600000, playerHealth: 1000000, soloZombies: [24], zombiesPerExtraPlayer: 0, maxActive: 24, waveMix: [[50, 30, 20]], healthPickups: 0,
  zombieTypes: { normal: { health: 1000000 }, runner: { health: 1000000 }, tank: { health: 1000000 } },
  events: id === 'none' ? { chance: 0 } : { firstWave: 1, plan: { 1: id } },
});
const start = (id, port) => startServer(port, { MAX_POWERUPS: '0', ROOM_CLEANUP_MS: '2000', SURVIVAL_TUNING: tuning(id) });

async function serverCase(id, port) {
  const server = await start(id, port);
  try {
    const cs = await makeRoom(server.url, 'survival', 4);
    let state = null;
    cs[0].s.on('survival:state', (s) => (state = s));
    await startRound(cs);
    const stop = walk(cs);
    const swing = setInterval(() => cs.forEach((c) => c.swing()), 350);
    await until(() => state?.zombies === 24, 8000);
    await sleep(6000);
    clearCounts(cs);
    const t0 = Date.now();
    await sleep(seconds * 1000);
    const net = netTotals(cs, (Date.now() - t0) / 1000);
    const cpu = summarizeProbe(server.probe(t0));
    clearInterval(swing); stop();
    for (const c of cs) c.close();
    return { event: id, state: state?.event ?? null, survival: state, server: cpu, net };
  } finally { server.stop(); }
}

async function clientCase(id, port, browser) {
  const server = await start(id, port);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.url}?quality=high`);
    await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 120000 });
    await page.fill('#nickname', 'Bench');
    await page.click('#play');
    await page.waitForFunction(() => window.koreez.lobby().link === 'connected', null, { timeout: 60000 });
    await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
    await page.click('#lb-create-go');
    await page.waitForFunction(() => window.koreez.lobby().screen === 'room');
    await page.click('#lb-ready');
    await page.waitForFunction(() => window.koreez.lobby().start.enabled, null, { timeout: 10000 });
    await page.click('#lb-start');
    await page.waitForFunction(() => window.koreez.survival().state?.wave === 1 && window.koreez.bots().length === 24, null, { timeout: 60000 });
    await page.evaluate(() => { document.getElementById('esc-menu').style.setProperty('display', 'none', 'important'); window.koreez.teleport(11.5, 3, 0); });
    await sleep(8000); // they gather round
    const m = await page.evaluate((seconds) => new Promise((resolve) => {
      const k = window.koreez, frames = [], calls = [];
      let last = 0;
      const end = performance.now() + seconds * 1000, s0 = k.player().swings;
      const hit = setInterval(() => {
        const p = k.player().position;
        const z = k.bots().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
        if (z && Math.random() < 0.2) k.teleport(p.x, p.z, Math.atan2(z.x - p.x, z.z - p.z));
        k.swing();
      }, 50);
      const loop = (t) => {
        if (last) frames.push(t - last);
        last = t;
        calls.push(k.renderer().info.render.calls);
        if (t < end) requestAnimationFrame(loop);
        else { clearInterval(hit); resolve({ frames, calls, swings: k.player().swings - s0, kinds: k.bots().map((b) => b.kind), event: k.survival().state.event ?? null, heap: performance.memory?.usedJSHeapSize / 1048576 }); }
      };
      requestAnimationFrame(loop);
    }), seconds);
    const r = {
      event: id, state: m.event, zombies: m.kinds.length, kinds: Object.fromEntries([...new Set(m.kinds)].sort().map((k) => [k, m.kinds.filter((x) => x === k).length])), swings: m.swings, fps: r2(1000 / mean(m.frames)),
      frameMs: { p50: r2(pct(m.frames, 50)), p95: r2(pct(m.frames, 95)), p99: r2(pct(m.frames, 99)), max: r2(Math.max(...m.frames)) },
      drawCalls: { mean: r2(mean(m.calls)), max: Math.max(...m.calls) }, heapMB: r2(m.heap), errors,
    };
    return r;
  } finally { await ctx.close(); server.stop(); }
}

let results;
if (o.part === 'server') {
  results = await Promise.all(cases.map((id, i) => serverCase(id, o.port + i)));
  for (const r of results) console.log(`${r.event.padEnd(14)} CPU ${r.server.cpuPctOfOneCore.mean}% of a core (max ${r.server.cpuPctOfOneCore.max})  loop p99 ${r.server.eventLoopDelayMs.p99} ms  RSS ${r.server.rssMB.max} MB  heap ${r.server.heapUsedMB.max} MB  out ${r.net.receivedPerClient.kbPerSec} KB/s, ${r.net.receivedPerClient.msgsPerSec} msg/s per client  event ${JSON.stringify(r.state)}`);
} else {
  const browser = await launchChrome({ args: ['--enable-precise-memory-info'] });
  results = [];
  for (const [i, id] of cases.entries()) {
    const r = await clientCase(id, o.port + i, browser);
    results.push(r);
    console.log(`${id.padEnd(14)} ${r.fps} fps  p95 ${r.frameMs.p95} ms  p99 ${r.frameMs.p99} ms  max ${r.frameMs.max} ms  draw calls ${r.drawCalls.mean}/${r.drawCalls.max}  heap ${r.heapMB} MB  swings ${r.swings}  ${r.zombies} zombies ${JSON.stringify(r.kinds)}  event ${JSON.stringify(r.state)}  errors ${r.errors.length}`);
  }
  await browser.close();
}
save(o.out || `phase-3.21.10/events-${o.part}.json`, results);
process.exit(0);
