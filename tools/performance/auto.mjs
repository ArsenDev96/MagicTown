// Auto graphics evaluation. One rendered page in Auto mode (8 players in the room) goes through phases:
//   A  normal viewport (1280x720)           -> initial selection and settling
//   B  heavy viewport (1920x1080, 2.25x the pixels) -> response to a sustained frame-rate drop
//   C  back to 1280x720                     -> recovery
//   D  CPU throttled 6x at 1280x720         -> shows that CPU throttling does not move a GPU-bound game
// Each second the page's FPS, the Auto controller's render scale and feature tier are recorded; changes are counted.
// NOTE: viewport size is the only GPU-load knob available here; CPU throttling does not reproduce a weak mobile GPU.
//
//   node tools/performance/auto.mjs [--phase 40] [--out auto.json] [--port 3336]
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, save, opts } from './lib.mjs';
import { INSTALL } from './client.mjs';

const o = opts({ phase: 40, players: 8, out: 'auto.json', port: 3336 });
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();
const bs = await makeRoom(server.url, 'free-for-all', o.players - 1, { seconds: 300 });
const page = await openPage(browser, server.url, { quality: 'auto' });
const initial = await page.evaluate(() => window.koreez.quality());
await joinRoomUi(page, bs[0].room.code); await pageReady(page);
await until(() => bs.every((b) => b.room?.members.length === o.players), 5000);
await bs[0].req('room:start', {});
await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
const stopBots = walk(bs, { center: [-30, -20] });
await page.evaluate(INSTALL);
await page.evaluate(() => {
  window.__series = [];
  window.__fr = 0;
  const f = () => { window.__fr++; requestAnimationFrame(f); }; requestAnimationFrame(f);
  setInterval(() => { const q = window.koreez.quality(), c = document.querySelector('canvas'); window.__series.push({ t: Math.round(performance.now() / 1000), fps: window.__fr, scale: q.renderScale, features: q.features, canvas: `${c.width}x${c.height}` }); window.__fr = 0; }, 1000);
});
const cdp = await page.context().newCDPSession(page);
// keep the local player walking the same loop
let stop = false;
(async () => { while (!stop) { await page.evaluate(() => { window.koreez.teleport(-20, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); }); await page.keyboard.down('KeyW'); await sleep(5000); await page.keyboard.up('KeyW'); } })();
const phases = [['A normal 1280x720', async () => page.setViewportSize({ width: 1280, height: 720 })], ['B heavy 1920x1080', async () => page.setViewportSize({ width: 1920, height: 1080 })], ['C recovery 1280x720', async () => page.setViewportSize({ width: 1280, height: 720 })], ['D cpu x6 1280x720', async () => cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })]];
const marks = [];
for (const [name, set] of phases) { await set(); marks.push([name, await page.evaluate(() => Math.round(performance.now() / 1000))]); await sleep(o.phase * 1000); }
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
stop = true;
const series = await page.evaluate(() => window.__series);
const out = { initial, marks, series, summary: [] };
for (let i = 0; i < marks.length; i++) {
  const [name, t0] = marks[i], t1 = marks[i + 1]?.[1] ?? Infinity;
  const s = series.filter((r) => r.t >= t0 && r.t < t1);
  const changes = s.filter((r, k) => k && (r.scale !== s[k - 1].scale || r.features !== s[k - 1].features)).length;
  const last = s.slice(-10);
  out.summary.push({ phase: name, seconds: s.length, changes, scaleStart: s[0]?.scale, scaleEnd: s.at(-1)?.scale, features: [...new Set(s.map((r) => r.features))].join('>'), fpsAvgLast10s: last.length ? +(last.reduce((a, r) => a + r.fps, 0) / last.length).toFixed(1) : null, canvasEnd: s.at(-1)?.canvas, secondsToFirstChange: (() => { const k = s.findIndex((r, j) => j && (r.scale !== s[0].scale || r.features !== s[0].features)); return k < 0 ? null : s[k].t - s[0].t; })() });
}
console.log('initial', JSON.stringify(initial)); console.table(out.summary);
save(o.out, out);
stopBots(); for (const b of bots) b.close();
await browser.close(); server.stop(); process.exit(0);
