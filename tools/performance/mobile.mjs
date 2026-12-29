// v0.4.0 mobile review: what a Survival match costs on an emulated phone, beside a desktop page, on this machine.
// Chrome's device emulation on a desktop GPU: the draw calls, triangles, GPU memory objects, canvas size, Auto's choices and the
// main-thread (CPU) time per frame are those a phone's browser would get; the frame rates are not a phone's (a desktop GPU, and
// headless Chrome caps at 60 FPS). The 4× CPU throttle approximates a mid-range phone's main thread, not its GPU.
//
//   node tools/performance/mobile.mjs [serverUrl=http://localhost:3380/] [--out docs/performance/results/v0.4.0-mobile/mobile.json]
//
// Needs the production build served by (24 zombies per wave, one-hit zombies so a wave clears fast, a King on every second wave):
//   PORT=3380 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"playerHealth":100000,"soloZombies":[24,24,24,24,24],"zombiesPerExtraPlayer":0,"maxActive":24,"waveMix":[[0.6,0.25,0.15]],"zombieTypes":{"normal":{"health":10,"damage":1},"runner":{"health":10,"damage":1},"tank":{"health":10,"damage":1}},"boss":{"every":2,"escortShare":0.5,"minEscorts":12,"king":{"health":100000,"damage":1,"introMs":1000},"slam":{"firstMs":4000,"cooldownMs":6000,"damage":1},"summon":{"firstMs":5000,"cooldownMs":8000,"count":3,"maxAlive":6,"maxPerBoss":24}}}' \
//   node server/index.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from '../tests/chrome.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const out = opt('--out') ?? 'docs/performance/results/v0.4.0-mobile/mobile.json';
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3380/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const r1 = (x) => Math.round(x * 10) / 10;

const PAGES = [
  { name: 'phone 844×390 @3x (touch, Auto)', viewport: { width: 844, height: 390 }, dpr: 3, mobile: true },
  { name: 'desktop 1280×720 @1x (Auto)', viewport: { width: 1280, height: 720 }, dpr: 1, mobile: false },
];

async function sample(page, cdp, label, seconds) {
  const rows = [];
  for (const cpu of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await sleep(2500);
    const s = [];
    for (let end = Date.now() + seconds * 1000; Date.now() < end;) {
      s.push(await page.evaluate(() => {
        const p = window.koreez.perf(), q = window.koreez.quality(), b = window.koreez.bots(), info = window.koreez.renderer().info;
        return {
          ...p, tier: q.tier, renderScale: q.renderScale, antialias: q.antialias, shadows: q.shadows,
          canvas: [window.koreez.renderer().domElement.width, window.koreez.renderer().domElement.height],
          zombies: b.length, drawn: b.filter((z) => z.shown).length, far: b.filter((z) => z.shown && z.far).length, king: b.some((z) => z.kind === 'king'),
          memGeo: info.memory.geometries, memTex: info.memory.textures, heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
          snow: window.koreez.atmosphere().snow,
        };
      }));
      await sleep(500);
    }
    const last = s.at(-1);
    const row = {
      scenario: label, cpuThrottle: cpu, samples: s.length,
      fps: r1(mean(s.map((x) => x.fps))), frameMs: r1(mean(s.map((x) => x.frameMs))), cpuMs: r1(mean(s.map((x) => x.cpuMs))), worstFrameMs: r1(Math.max(...s.map((x) => x.maxFrameMs))),
      drawCalls: Math.round(mean(s.map((x) => x.drawCalls))), triangles: Math.round(mean(s.map((x) => x.triangles))),
      zombies: last.zombies, drawn: Math.round(mean(s.map((x) => x.drawn))), farDetail: Math.round(mean(s.map((x) => x.far))), king: last.king,
      tier: last.tier, renderScale: r1(last.renderScale * 100) / 100, canvas: last.canvas.join('×'), antialias: last.antialias, shadows: last.shadows,
      geometries: last.memGeo, textures: last.memTex, programs: last.programs, heapMB: last.heapMB && r1(last.heapMB), snow: last.snow,
    };
    console.log(`  ${label.padEnd(10)} cpu×${cpu}  ${row.fps} fps  frame ${row.frameMs} ms (worst ${row.worstFrameMs})  CPU ${row.cpuMs} ms  draws ${row.drawCalls}  tris ${row.triangles}  zombies ${row.zombies} (drawn ${row.drawn}, far ${row.farDetail})${row.king ? ' +King' : ''}  ${row.tier} ×${row.renderScale} ${row.canvas}  geo ${row.geometries} tex ${row.textures} prog ${row.programs}  heap ${row.heapMB} MB`);
    rows.push(row);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return rows;
}

const result = { when: new Date().toISOString(), note: 'Chrome device emulation on a desktop GPU: not phone frame rates. Draw calls, triangles, memory objects, canvas size, Auto tier and CPU time are comparable.', pages: [] };
for (const P of PAGES) {
  console.log(`\n--- ${P.name}`);
  const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-precise-memory-info'] });
  const context = await browser.newContext({ viewport: P.viewport, deviceScaleFactor: P.dpr, isMobile: P.mobile, hasTouch: P.mobile });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const waitL = (fn, arg = null, ms = 90000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const t0 = Date.now();
  await page.goto(base);
  await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
  const nicknameMs = Date.now() - t0;
  await page.fill('#nickname', 'Perf');
  await page.click('#play');
  await waitL(() => window.koreez?.lobby().link === 'connected');
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.click('#lb-create-go');
  await waitL(() => window.koreez.lobby().screen === 'room');
  await page.click('#lb-ready');
  await waitL(() => window.koreez.lobby().start.enabled, null, 8000);
  const tStart = Date.now();
  await page.click('#lb-start');
  await waitL(() => window.koreez.survival().state?.phase === 'wave');
  const startToPlayMs = Date.now() - tStart;
  const loadMs = Date.now() - t0;
  console.log(`  nickname ready ${nicknameMs} ms; Start → wave 1 in play ${startToPlayMs} ms (localhost, warm server)`);
  // Let Auto settle, then let the 24 zombies close in on the player (they hunt it), and measure.
  await sleep(12000);
  const rows = await sample(page, cdp, '24 zombies', 8);
  // Clear the wave (one hit each) to reach the King's wave (12 escorts, his summons).
  for (let i = 0; i < 400 && (await page.evaluate(() => window.koreez.survival().state?.wave === 1)); i++) {
    const z = (await page.evaluate(() => window.koreez.bots()))[0];
    if (z) await page.evaluate(([x, zz]) => { window.koreez.teleport(x + 1.1, zz, -Math.PI / 2); window.koreez.swing(); }, [z.targetX, z.targetZ]);
    await sleep(260);
  }
  await waitL(() => window.koreez.survival().state?.wave === 2 && window.koreez.survival().state.phase === 'wave', null, 30000);
  await sleep(9000);
  rows.push(...(await sample(page, cdp, 'King wave', 8)));
  result.pages.push({ page: P.name, nicknameMs, startToPlayMs, loadMs, rows });
  await browser.close();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(result, null, 2));
console.log(`\nsaved ${out}`);
