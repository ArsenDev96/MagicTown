/**
 * Audio initialization benchmark (Phase 3.18.2B). Wraps OfflineAudioContext (the engine renders every procedural sound
 * with it) to measure, per page load, how much of the synthesis runs on the main thread (graph building, up to
 * `startRendering`) versus on the audio thread (the render itself, which does not block the page), when the sounds
 * become ready, and which long tasks (> 50 ms) happen while synthesis is running.
 *
 *   node tools/performance/audio-init.mjs --label after --samples 3 --out phase-3.18.2b/after/audio-init.json
 *   PERF_APP_ROOT=<checkout of an older commit> node tools/performance/audio-init.mjs --label before ...
 *
 * Works on any build: it does not rely on the engine's own counters.
 */
import { launchChrome, startServer, sleep, opts, save, pct, r2 } from './lib.mjs';

const o = opts({ label: 'after', samples: 3, port: 3390, out: '' });
const server = await startServer(Number(o.port), { SOLO_TESTING: '1' });
const browser = await launchChrome();
const runs = [];
for (let i = 0; i < Number(o.samples); i++) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const O = window.OfflineAudioContext;
    const A = (window.__oa = { starts: [], done: [], build: [], render: [], lt: [], welcome: null });
    window.OfflineAudioContext = class extends O {
      constructor(...a) { super(...a); this.__t0 = performance.now(); }
      startRendering() {
        const tb = performance.now();
        A.build.push(tb - this.__t0);
        A.starts.push(tb);
        return super.startRendering().then((b) => { const now = performance.now(); A.render.push(now - tb); A.done.push(now); return b; });
      }
    };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) A.lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
    const poll = setInterval(() => {
      const n = document.getElementById('nickname');
      if (n && !A.welcome) { const r = n.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if (top === n) A.welcome = performance.now(); }
    }, 10);
    A.stopPoll = () => clearInterval(poll);
  });
  await page.goto(server.url + '?quality=low');
  await sleep(14000); // long enough for the whole synthesis, with no input (the soundboard and music need a gesture)
  const d = await page.evaluate(() => {
    const A = window.__oa; A.stopPoll();
    const marks = Object.fromEntries(performance.getEntriesByType('mark').filter((m) => m.name.startsWith('av:')).map((m) => [m.name, Math.round(m.startTime)]));
    return { ...A, marks };
  });
  const first = d.done[0], last = d.done[d.done.length - 1];
  const win = (a, b) => d.lt.filter(([s, dur]) => s + dur > a && s < b);
  const lts = win(d.starts[0] - 5, last);
  const block = (l) => l.reduce((n, [, dur]) => n + Math.max(0, dur - 50), 0);
  const sorted = [...d.build].sort((a, b) => b - a);
  const row = {
    renders: d.done.length,
    welcomeInteractiveMs: r2(d.welcome),
    firstSoundReadyMs: r2(first), lastSoundReadyMs: r2(last),
    ready50pctMs: r2(d.done[Math.floor(d.done.length / 2)]), ready90pctMs: r2(d.done[Math.floor(d.done.length * 0.9)]),
    mainThreadBuildMsTotal: r2(d.build.reduce((a, b) => a + b, 0)), longestSingleBuildMs: r2(sorted[0]), buildsOver16ms: d.build.filter((x) => x > 16).length,
    audioThreadRenderMsTotal: r2(d.render.reduce((a, b) => a + b, 0)),
    longTasksDuringSynthesis: { count: lts.length, totalMs: Math.round(lts.reduce((n, [, x]) => n + x, 0)), blockingMs: Math.round(block(lts)), longestMs: Math.round(Math.max(0, ...lts.map(([, x]) => x))) },
    longTasksBeforeWelcomeInteractive: (() => { const l = win(0, d.welcome ?? 1e9); return { count: l.length, blockingMs: Math.round(block(l)), longestMs: Math.round(Math.max(0, ...l.map(([, x]) => x))) }; })(),
    marks: d.marks,
  };
  runs.push(row);
  console.log(`${o.label} #${i + 1}: ${row.renders} renders; first ${row.firstSoundReadyMs} ms, last ${row.lastSoundReadyMs} ms | main-thread build ${row.mainThreadBuildMsTotal} ms (longest ${row.longestSingleBuildMs}, ${row.buildsOver16ms} > 16 ms) | long tasks during synthesis ${row.longTasksDuringSynthesis.count} (blocking ${row.longTasksDuringSynthesis.blockingMs} ms, longest ${row.longTasksDuringSynthesis.longestMs}) | welcome interactive ${row.welcomeInteractiveMs}; essential ${row.marks['av:audio-essential-ready'] ?? '-'} all ${row.marks['av:audio-all-ready'] ?? '-'}`);
  await ctx.close();
}
await browser.close();
server.stop();
const med = (k) => r2(pct(runs.map((r) => r[k]).filter((x) => x != null), 50));
const summary = { renders: med('renders'), firstSoundReadyMs: med('firstSoundReadyMs'), lastSoundReadyMs: med('lastSoundReadyMs'), mainThreadBuildMsTotal: med('mainThreadBuildMsTotal'), longestSingleBuildMs: med('longestSingleBuildMs'), audioThreadRenderMsTotal: med('audioThreadRenderMsTotal') };
console.log('median', JSON.stringify(summary));
if (o.out) save(o.out, { label: o.label, options: o, summary, runs });
process.exit(0);
