// Phase 3.21.11: what Survival's mystery crates cost with 24 active zombies (the limit). Two parts:
//   server   CPU, memory and network traffic of a room of four light clients that walk and attack (no page): without crates, and with crates that
//            come every second or two and are opened at once (some 25 times as often as in a match); one server per case, side by side
//   client   a real page (1280x720, high quality) in the middle of the horde, attacking: without crates, with two waiting in view, and with two
//            in view that are opened one after the other without a break; one after another
//
//   node tools/performance/crates.mjs [--part server|client] [--port 3392] [--seconds 20] [--only none,opening] [--out phase-3.21.11/crates-server.json]
//
// Needs the production build (dist/). Run the client part with nothing else on the machine (about 20 s per case); the server part takes about 30 s.
import { CRATE_REWARD_IDS } from '../../shared/crates.ts';
import { launchChrome, startServer, sleep, save, opts, pct, r2, mean, summarizeProbe, makeRoom, startRound, walk, clearCounts, netTotals, until } from './lib.mjs';

const o = opts({ part: 'server', port: 3392, seconds: 0, only: '', out: '' });
const seconds = o.seconds || (o.part === 'server' ? 20 : 8);
const cases = (o.part === 'server' ? ['none', 'opening'] : ['none', 'waiting', 'opening']).filter((c) => !o.only || o.only.split(',').includes(c));
/** Nobody can die and no zombie falls, so the 24 stay 24. The ordinary wave has a late wave's usual mix. */
const tuning = (id) => JSON.stringify({
  intermissionMs: 600000, playerHealth: 1000000, soloZombies: [24], zombiesPerExtraPlayer: 0, maxActive: 24, waveMix: [[50, 30, 20]], healthPickups: 0,
  zombieTypes: { normal: { health: 1000000 }, runner: { health: 1000000 }, tank: { health: 1000000 } },
  events: { chance: 0 },
  crates: o.part === 'server' && id !== 'none' ? { firstWave: 1, firstMinMs: 200, firstMaxMs: 200, respawnMinMs: 500, respawnMaxMs: 900 } : { max: 0 }, // the page shows its own
});
const start = (id, port) => startServer(port, { MAX_POWERUPS: '0', ROOM_CLEANUP_MS: '2000', SURVIVAL_TUNING: tuning(id) });

async function serverCase(id, port) {
  const server = await start(id, port);
  try {
    const cs = await makeRoom(server.url, 'survival', 4);
    let state = null;
    cs[0].s.on('survival:state', (s) => (state = s));
    // Whoever's turn it is jumps to the new crate and opens it; the others go on walking.
    let turn = 0, opened = 0;
    const skip = new Set();
    cs[0].s.on('crate:spawned', ([id, x, , z]) => { const c = cs[turn++ % cs.length]; skip.add(c); c.move(x + 0.6, z, 0); setTimeout(() => c.s.emit('crate:open', id, () => {}), 60); setTimeout(() => skip.delete(c), 1000); });
    cs[0].s.on('crate:opened', () => opened++);
    await startRound(cs);
    const stop = walk(cs, { skip });
    const swing = setInterval(() => cs.forEach((c) => c.swing()), 350);
    await until(() => state?.zombies === 24, 8000);
    await sleep(6000);
    clearCounts(cs); opened = 0;
    const t0 = Date.now();
    await sleep(seconds * 1000);
    const net = netTotals(cs, (Date.now() - t0) / 1000);
    const cpu = summarizeProbe(server.probe(t0));
    clearInterval(swing); stop();
    for (const c of cs) c.close();
    return { case: id, opened, zombies: state?.zombies, server: cpu, net };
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
    const m = await page.evaluate(([seconds, id, rewards]) => new Promise((resolve) => {
      const k = window.koreez, frames = [], calls = [];
      let shown = 0, opened = 0;
      // Two crates in view, a few metres in front of the camera; "opening": one of them rattles, opens and is replaced, without a break.
      const put = (side) => { const cam = k.camera.camera, d = new cam.position.constructor(); cam.getWorldDirection(d); const l = Math.hypot(d.x, d.z) || 1, x = cam.position.x + (d.x / l) * 9 - (d.z / l) * side, z = cam.position.z + (d.z / l) * 9 + (d.x / l) * side; return k.crateShow(x, k.world().ground.sample(x, z), z, 9100 + shown++); };
      const turn = (side) => { const c = put(side); k.crateOpeningShown(c, 1); setTimeout(() => { k.crateOpenShown(c, rewards[opened++ % rewards.length]); if (performance.now() < end) turn(side); }, 820); };
      let last = 0;
      const end = performance.now() + seconds * 1000, s0 = k.player().swings;
      if (id === 'waiting') { put(-2); put(2); } else if (id === 'opening') { turn(-2); setTimeout(() => turn(2), 400); }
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
        else { clearInterval(hit); resolve({ frames, calls, swings: k.player().swings - s0, kinds: k.bots().map((b) => b.kind), opened, inView: k.crates().list.length + k.crates().ending.length, pooled: k.crates().pooled, heap: performance.memory?.usedJSHeapSize / 1048576 }); }
      };
      requestAnimationFrame(loop);
    }), [seconds, id, CRATE_REWARD_IDS]);
    const r = {
      case: id, opened: m.opened, inView: m.inView, zombies: m.kinds.length, kinds: Object.fromEntries([...new Set(m.kinds)].sort().map((k) => [k, m.kinds.filter((x) => x === k).length])), swings: m.swings, fps: r2(1000 / mean(m.frames)),
      frameMs: { p50: r2(pct(m.frames, 50)), p95: r2(pct(m.frames, 95)), p99: r2(pct(m.frames, 99)), max: r2(Math.max(...m.frames)) },
      drawCalls: { mean: r2(mean(m.calls)), max: Math.max(...m.calls) }, heapMB: r2(m.heap), errors,
    };
    return r;
  } finally { await ctx.close(); server.stop(); }
}

let results;
if (o.part === 'server') {
  results = await Promise.all(cases.map((id, i) => serverCase(id, o.port + i)));
  for (const r of results) console.log(`${r.case.padEnd(9)} CPU ${r.server.cpuPctOfOneCore.mean}% of a core (max ${r.server.cpuPctOfOneCore.max})  loop p99 ${r.server.eventLoopDelayMs.p99} ms  RSS ${r.server.rssMB.max} MB  heap ${r.server.heapUsedMB.max} MB  out ${r.net.receivedPerClient.kbPerSec} KB/s, ${r.net.receivedPerClient.msgsPerSec} msg/s per client  ${r.zombies} zombies  opened ${r.opened}`);
} else {
  const browser = await launchChrome({ args: ['--enable-precise-memory-info'] });
  results = [];
  for (const [i, id] of cases.entries()) {
    const r = await clientCase(id, o.port + i, browser);
    results.push(r);
    console.log(`${id.padEnd(9)} ${r.fps} fps  p95 ${r.frameMs.p95} ms  p99 ${r.frameMs.p99} ms  max ${r.frameMs.max} ms  draw calls ${r.drawCalls.mean}/${r.drawCalls.max}  heap ${r.heapMB} MB  swings ${r.swings}  ${r.zombies} zombies ${JSON.stringify(r.kinds)}  crates shown ${r.inView}, opened ${r.opened}  errors ${r.errors.length}`);
  }
  await browser.close();
}
save(o.out || `phase-3.21.11/crates-${o.part}.json`, results);
process.exit(0);
