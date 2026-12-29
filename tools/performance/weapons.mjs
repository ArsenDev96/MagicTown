// Phase 3.21.8: what the three Survival weapons cost with 24 active zombies (the limit), on this machine. A real page stands in the middle of
// the horde (nobody can die) and attacks as fast as the weapon allows, turning towards the nearest zombie, while frame times, draw calls and
// the server's CPU are measured; first without attacking (the reference), then with each weapon, each in a room of its own.
//
//   node tools/performance/weapons.mjs [--port 3372] [--seconds 12] [--out phase-3.21.8/weapons.json] [--upgrades]
//
// --upgrades (Phase 3.21.9): every upgrade at its maximum, the weapon's own ones included: more shots, more hits per shot, more effects.
//
// Needs the production build (dist/). Run it with nothing else on the machine.
import { UPGRADE_DEFS, UPGRADE_IDS } from '../../shared/upgrades.ts';
import { launchChrome, startServer, sleep, save, opts, pct, r2, mean, summarizeProbe } from './lib.mjs';

const o = opts({ out: 'phase-3.21.8/weapons.json', port: 3372, seconds: 12, upgrades: false });
const { upgrades } = o;
const TUNING = JSON.stringify({ intermissionMs: 600000, playerHealth: 1000000, soloZombies: [24, 24, 24, 24, 24], maxActive: 24, ...(upgrades && { startUpgrades: Object.fromEntries(UPGRADE_IDS.map((id) => [id, UPGRADE_DEFS[id].maxLevel])) }), zombieTypes: { normal: { health: 1000000 }, runner: { health: 1000000 }, tank: { health: 1000000 } } });
const server = await startServer(o.port, { MAX_POWERUPS: '0', ROOM_CLEANUP_MS: '2000', SURVIVAL_TUNING: TUNING });
const browser = await launchChrome({ args: ['--enable-precise-memory-info'] });
const results = [];
try {
  for (const [weapon, attack] of [['energy-pulse', false], ['energy-pulse', true], ['plasma-blaster', true], ['arc-blaster', true]]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await ctx.addInitScript((w) => localStorage.setItem('avz.weapon.v1', w), weapon);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('[pageerror]', e.message));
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
    await sleep(9000); // they gather round
    const t0 = Date.now();
    const m = await page.evaluate(([seconds, attack]) => new Promise((resolve) => {
      const k = window.koreez, frames = [], calls = [];
      let last = 0, end = performance.now() + seconds * 1000;
      const s0 = k.player().swings;
      const hit = setInterval(() => {
        if (!attack) return;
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
        else { clearInterval(hit); resolve({ frames, calls, swings: k.player().swings - s0, zombies: k.bots().length, fx: k.weapon().fx.played, sparks: k.weapon().sparks, heap: performance.memory?.usedJSHeapSize / 1048576, quality: k.quality().features }); }
      };
      requestAnimationFrame(loop);
    }), [Number(o.seconds), attack]);
    const cpu = summarizeProbe(server.probe(t0));
    const r = {
      weapon, attack, upgrades, zombies: m.zombies, swings: m.swings, shots: m.fx, effects: upgrades ? { echo: m.sparks.echo, crit: m.sparks.crit, shock: m.sparks.shock, frost: m.sparks.frost } : undefined, quality: m.quality, fps: r2(1000 / mean(m.frames)),
      frameMs: { p50: r2(pct(m.frames, 50)), p95: r2(pct(m.frames, 95)), p99: r2(pct(m.frames, 99)), max: r2(Math.max(...m.frames)) },
      drawCalls: { mean: r2(mean(m.calls)), max: Math.max(...m.calls) }, heapMB: r2(m.heap), server: cpu,
    };
    results.push(r);
    console.log(`${attack ? weapon : 'no attacks'}: ${r.fps} fps  p95 ${r.frameMs.p95} ms  p99 ${r.frameMs.p99} ms  max ${r.frameMs.max} ms  draw calls ${r.drawCalls.mean}/${r.drawCalls.max}  swings ${r.swings}  zombies ${r.zombies}  server ${cpu?.cpuPctOfOneCore?.mean}% of a core`);
    await ctx.close();
  }
} finally { await browser.close(); server.stop(); }
save(o.out, results);
process.exit(0);
