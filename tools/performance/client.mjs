// Client rendering benchmark: one measured, rendered Chrome page in a Free-for-All room with N-1 simulated
// (non-rendering) remote players walking nearby. The remote players ARE rendered by the measured page, as
// characters; the simulated part is only their network client.
//
//   node tools/performance/client.mjs [--players 1,4,8,16] [--quality low,medium,high,auto] [--scenario walk]
//        [--warmup 8] [--seconds 20] [--viewport 1280x720] [--dpr 1] [--mobile] [--cpu 1] [--out client.json] [--port 3332]
//
// Scenarios: idle | walk | sprint | evening | classic | minimap-hidden | minimap-compact | minimap-expanded
//            | abilities | infection | celebration
// Output: docs/performance/results/<out> (JSON, one row per run). Warm-up frames are discarded.
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, save, opts, pct, mean, r2 } from './lib.mjs';
import { HD5450_MODEL, installGpuModel, setGpuModel, gpuModelState } from './gpu-model.mjs';

const o = opts({ players: '1,4,8,16', quality: 'low,medium,high,auto', scenario: 'walk', warmup: 8, seconds: 20, viewport: '1280x720', dpr: 1, mobile: false, cpu: 1, out: 'client.json', port: 3332, headed: false, emulate: '' });
// --emulate hd5450: the EMULATED weak-GPU cost model of gpu-model.mjs, on from the welcome screen on (benchmark only).
const EMULATE = o.emulate === 'hd5450' ? HD5450_MODEL : null;
const [VW, VH] = o.viewport.split('x').map(Number);

/** Installed in the page: records frame deltas, long tasks, per-second renderer counters and the render-call cost. */
export const INSTALL = () => {
  const pf = (window.__pf = { on: false, dts: [], last: 0, longTasks: [], samples: [], renderMs: [], gpuMs: [], pending: [], gpu: false });
  const loop = (t) => { if (pf.on && pf.last) pf.dts.push(t - pf.last); pf.last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  try { new PerformanceObserver((l) => { if (pf.on) for (const e of l.getEntries()) pf.longTasks.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch {}
  // Phase 3.18.2A: Auto may recreate the renderer once (antialiasing off); the probe follows it. With the emulated GPU
  // model installed (gpu-model.mjs), that model already times the scene (one timer query at a time): its timings are used.
  const model = window.__gpuModel ?? null;
  if (model) model.listeners.push((ms) => { if (pf.on) pf.gpuMs.push(ms); });
  let r = null, gl = null, ext = null, busy = null;
  const hook = () => {
    r = window.koreez.renderer();
    gl = r.getContext();
    ext = model ? null : gl.getExtension('EXT_disjoint_timer_query_webgl2');
    pf.gpu = model ? true : !!ext;
    pf.pending = []; busy = null;
    pf.renderers = (pf.renderers ?? 0) + 1;
    const orig = r.render.bind(r);
    const own = r;
    r.render = (s, c) => {
      if (s.isScene && !pf.scene) { pf.scene = s; pf.camera = c; }
      if (!pf.on || own !== r) return orig(s, c);
      let q = null;
      if (ext && !busy) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); busy = q; }
      const t0 = performance.now();
      orig(s, c);
      pf.renderMs.push(performance.now() - t0);
      if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pf.pending.push(q); }
    };
  };
  hook();
  setInterval(() => { if (window.koreez.renderer() !== r) hook(); }, 100);
  setInterval(() => { // collect finished GPU queries
    const ext2 = ext; if (!ext2) return;
    if (gl.isContextLost()) { pf.pending = []; busy = null; return; }
    const disjoint = gl.getParameter(ext2.GPU_DISJOINT_EXT);
    while (pf.pending.length) {
      const q = pf.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      pf.pending.shift();
      if (!disjoint) pf.gpuMs.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
      if (busy === q) busy = null;
    }
    if (!pf.pending.length) busy = null;
  }, 100);
  setInterval(() => {
    if (!pf.on) return;
    const p = window.koreez.perf(), c = document.querySelector('canvas'), q = window.koreez.quality();
    const a = window.koreez.autoQuality?.() ?? null; // Phase 3.18.2A diagnostics (absent in older builds)
    const rr = window.koreez.renderer();
    const aa = rr.getContext().getContextAttributes()?.antialias ?? null;
    pf.samples.push({ cpuMs: p.cpuMs, draws: p.drawCalls, tris: p.triangles, geo: p.geometries, tex: p.textures, prog: p.programs, w: c.width, h: c.height, features: q.features, scale: q.renderScale, tier: a?.tier ?? null, aa, shadows: rr.shadowMap.enabled, transitions: a?.transitions ?? null, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null });
  }, 1000);
};

export function summarize(res) {
  const dts = res.dts, s = res.samples;
  const fps = dts.map((d) => 1000 / d);
  const sorted = dts.slice().sort((a, b) => a - b);
  const worst1 = sorted.slice(Math.floor(sorted.length * 0.99));
  const total = dts.reduce((a, b) => a + b, 0);
  const col = (k) => s.map((x) => x[k]);
  return {
    frames: dts.length, seconds: r2(total / 1000),
    fps: { average: r2(dts.length / (total / 1000)), median: r2(1000 / pct(dts, 50)), low1pct: r2(1000 / mean(worst1)) },
    frameMs: { median: r2(pct(dts, 50)), p95: r2(pct(dts, 95)), p99: r2(pct(dts, 99)), longest: r2(Math.max(...dts)) },
    framesOver33ms: dts.filter((d) => d > 33.4).length, framesOver50ms: dts.filter((d) => d > 50).length,
    longTasks: { count: res.longTasks.length, totalMs: res.longTasks.reduce((a, b) => a + b, 0), longest: res.longTasks.length ? Math.max(...res.longTasks) : 0 },
    cpuFrameMs: { mean: r2(mean(col('cpuMs'))), max: r2(Math.max(...col('cpuMs'))) },
    renderCallMs: { median: r2(pct(res.renderMs, 50)), p95: r2(pct(res.renderMs, 95)) },
    gpuMs: res.gpu && res.gpuMs.length ? { median: r2(pct(res.gpuMs, 50)), p95: r2(pct(res.gpuMs, 95)), samples: res.gpuMs.length } : 'unsupported or no valid samples',
    drawCalls: { median: pct(col('draws'), 50), max: Math.max(...col('draws')) },
    triangles: { median: pct(col('tris'), 50), max: Math.max(...col('tris')) },
    geometries: s.at(-1)?.geo, textures: s.at(-1)?.tex, programs: s.at(-1)?.prog,
    canvas: s.length ? `${s.at(-1).w}x${s.at(-1).h}` : null, renderScale: s.at(-1)?.scale, features: s.at(-1)?.features,
    autoTier: s.at(-1)?.tier ?? null, antialias: s.at(-1)?.aa ?? null, shadows: s.at(-1)?.shadows ?? null,
    autoTransitions: s.length && s[0].transitions != null ? s.at(-1).transitions - s[0].transitions : null,
    effectivePixelRatio: s.length ? r2(s.at(-1).w / VW) : null,
    heapMB: { first: r2(s[0]?.heap), last: r2(s.at(-1)?.heap) },
  };
}

export async function runScenario(page, scenario, seconds, warmup, bs, server) {
  const k = (fn, arg) => page.evaluate(fn, arg);
  await k(() => { window.koreez.teleport(-20, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); });
  if (scenario === 'evening') await k(() => window.koreez.setEvening(true));
  if (scenario === 'classic') await k(() => window.koreez.setEnvironment('classic')); // winter (snowfall and decorations) is on by default
  if (scenario === 'minimap-hidden') await k(() => window.koreez.minimapSettings({ shown: false }));
  if (scenario === 'minimap-expanded') await k(() => window.koreez.minimapOpen());
  const keys = scenario === 'sprint' ? ['Shift', 'KeyW'] : ['KeyW'];
  const moving = !['idle', 'minimap-expanded'].includes(scenario);
  let stopped = false;
  const driver = (async () => {
    // a repeatable loop: teleport to the start, walk (or sprint) forward for 5 s, again
    while (!stopped) {
      await k(() => { window.koreez.teleport(-20, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); });
      if (moving) for (const x of keys) await page.keyboard.down(x);
      for (let i = 0; i < 25 && !stopped; i++) {
        await sleep(200);
        if (scenario === 'abilities' && i % 5 === 0) { await k(() => { window.koreez.swing?.(); window.koreez.special?.(); }); }
      }
      if (moving) for (const x of keys.slice().reverse()) await page.keyboard.up(x);
    }
  })();
  await sleep(warmup * 1000);
  await k(() => { const p = window.__pf; p.dts = []; p.longTasks = []; p.samples = []; p.renderMs = []; p.gpuMs = []; p.on = true; });
  await sleep(seconds * 1000);
  const res = await k(() => { const p = window.__pf; p.on = false; return { dts: p.dts, longTasks: p.longTasks, samples: p.samples, renderMs: p.renderMs, gpuMs: p.gpuMs, gpu: p.gpu }; });
  stopped = true; await driver.catch(() => {});
  for (const x of keys) await page.keyboard.up(x).catch(() => {});
  if (scenario === 'minimap-expanded') await k(() => window.koreez.minimapClose());
  return summarize(res);
}

if (process.argv[1].endsWith('client.mjs')) {
  const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
  const browser = await launchChrome({ headed: o.headed });
  const rows = [];
  for (const n of o.players.split(',').map(Number)) for (const quality of o.quality.split(',')) {
    for (const scenario of o.scenario.split(',')) {
      let bs = [], page;
      try {
        bs = n > 1 ? await makeRoom(server.url, 'free-for-all', n - 1, { seconds: 300 }) : [];
        page = await openPage(browser, server.url, { quality, viewport: { width: VW, height: VH }, dpr: o.dpr, mobile: o.mobile });
        if (o.cpu > 1) { const c = await page.context().newCDPSession(page); await c.send('Emulation.setCPUThrottlingRate', { rate: o.cpu }); }
        let calibration = null;
        if (EMULATE) { calibration = await installGpuModel(page); await setGpuModel(page, EMULATE); }
        if (n > 1) {
          await joinRoomUi(page, bs[0].room.code); await pageReady(page);
          await until(() => bs.every((b) => b.room?.members.length === n), 5000);
        } else {
          // 1 player: the page creates its own room and starts it alone (the server runs with SOLO_TESTING)
          await page.fill('#nickname', 'Perf'); await page.click('#play');
          await page.waitForFunction(() => window.koreez.lobby().link === 'connected');
          await page.click('.lb-card[data-mode="free-for-all"] .lb-card-btn');
          await page.click('#lb-create-go');
          await page.waitForFunction(() => window.koreez.lobby().screen === 'room');
          await page.waitForSelector('#lb-solo:not([hidden])', { timeout: 8000 });
          await page.click('#lb-solo');
        }
        if (n > 1) await bs[0].req('room:start', {});
        await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
        const stop = walk(bs, { center: [-30, -20] });
        await page.evaluate(INSTALL);
        const r = await runScenario(page, scenario, o.seconds, o.warmup, bs, server);
        stop();
        const emulated = EMULATE ? { model: EMULATE.name, calibration, lastFrame: await gpuModelState(page) } : null;
        const row = { players: n, quality, scenario, viewport: o.viewport, dpr: o.dpr, mobile: o.mobile, cpuThrottle: o.cpu, emulated, remoteRendered: await page.evaluate(() => window.koreez.net().remotes.length), ...r };
        rows.push(row);
        console.log(`${n}p ${quality} ${scenario}: ${r.fps.average} fps avg, median ${r.fps.median}, 1% low ${r.fps.low1pct}, p95 ${r.frameMs.p95} ms, p99 ${r.frameMs.p99}, longest ${r.frameMs.longest}, draws ${r.drawCalls.median}, tris ${r.triangles.median}, ${r.canvas} (${r.features})`);
      } catch (e) {
        console.error(`FAILED ${n}p ${quality} ${scenario}: ${e.message.split('\n')[0]}`);
        rows.push({ players: n, quality, scenario, error: e.message.split('\n')[0] });
      } finally {
        for (const b of bs) b.close();
        await page?.context().close().catch(() => {});
        await sleep(1500);
      }
    }
  }
  save(o.out, { options: o, rows });
  await browser.close(); server.stop(); process.exit(0);
}
