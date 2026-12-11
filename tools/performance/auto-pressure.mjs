// Phase 3.18.2A: Auto graphics under sustained pressure, recovery, spikes and a frozen tab, on one rendered page.
// Works with the Phase 3.18.1 build (before) and the Phase 3.18.2A build (after): only page-independent signals are
// read (FPS from requestAnimationFrame, the canvas size, the context's antialiasing, shadowMap.enabled,
// koreez.quality()), plus koreez.autoQuality() where the build has it.
//
// Pressure comes from the EMULATED weak-GPU cost model (gpu-model.mjs, the audit's AMD HD 5450 costs), not from a
// weak GPU, and not from CPU throttling. 8 players, Free-for-All, 1280×720.
//
//   Session "capable" (no emulation): welcome 10 s → round, walking 45 s → isolated spikes 30 s (one ~220 ms main-thread
//     block every 1.5 s) → frozen tab 6 s (CDP lifecycle freeze) → 20 s.             Expect: no change at all.
//   Session "weak" (emulation on from the welcome screen, as a real weak GPU would be): welcome 15 s → lobby → round,
//     walking 60 s → the host ends the round: results 12 s → rematch, walking 45 s → emulation OFF (pressure removed):
//     walking 120 s (recovery).
//
//   Session "real" (Phase 3.18.2B): the weak session's flow (welcome → lobby → round → results → rematch) on whatever GPU
//     the machine really has, with NO emulation (the audit machine's AMD HD 5450): `--sessions real`.
//
//   node tools/performance/auto-pressure.mjs [--out phase-3.18.2a/auto-pressure.json] [--port 3338] [--sessions capable,weak]
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, save, opts, pct, r2 } from './lib.mjs';
import { HD5450_MODEL, installGpuModel, setGpuModel, gpuModelState } from './gpu-model.mjs';

const o = opts({ out: 'phase-3.18.2a/auto-pressure.json', port: 3338, players: 8, sessions: 'capable,weak' });
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();

/** Per-frame and per-second recording in the page, with a phase label. */
const RECORDER = () => {
  const R = (window.__rec = { phase: 'start', frames: [], seconds: [], last: 0, n: 0 });
  const loop = (t) => { if (R.last) R.frames.push([R.phase, +(t - R.last).toFixed(2)]); R.last = t; R.n++; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  setInterval(() => {
    const r = window.koreez.renderer(), c = r.domElement, q = window.koreez.quality(), a = window.koreez.autoQuality?.() ?? null;
    R.seconds.push({
      t: Math.round(performance.now() / 100) / 10, phase: R.phase, fps: R.n, canvas: `${c.width}x${c.height}`, scale: q.renderScale, features: q.features,
      antialias: !!r.getContext().getContextAttributes()?.antialias, shadows: r.shadowMap.enabled, tier: a?.tier ?? null, transitions: a?.transitions ?? null,
      round: window.koreez.round?.().state ?? null, emulatedMs: window.__gpuModel?.model ? +window.__gpuModel.lastMs.toFixed(1) : 0, gpuMs: window.__gpuModel ? +window.__gpuModel.lastGpuMs.toFixed(1) : null,
    });
    R.n = 0;
  }, 1000);
};
const setPhase = (page, p) => page.evaluate((p) => { window.__rec.phase = p; }, p);

function summarize(rec, auto) {
  const phases = [...new Set(rec.seconds.map((s) => s.phase))];
  const key = (s) => `${s.scale}|${s.features}|${s.antialias}|${s.shadows}`;
  const out = [];
  for (const ph of phases) {
    const s = rec.seconds.filter((x) => x.phase === ph);
    const d = rec.frames.filter(([p]) => p === ph).map(([, v]) => v);
    const tail = s.slice(-10);
    const changes = s.filter((x, k) => k && key(x) !== key(s[k - 1])).length;
    const firstChange = s.findIndex((x, k) => k && key(x) !== key(s[k - 1]));
    const total = d.reduce((a, b) => a + b, 0);
    out.push({
      phase: ph, seconds: s.length, frames: d.length,
      fps: d.length ? r2(d.length / (total / 1000)) : null, fpsLast10s: tail.length ? r2(tail.reduce((a, x) => a + x.fps, 0) / tail.length) : null,
      frameMs: d.length ? { median: r2(pct(d, 50)), p95: r2(pct(d, 95)), p99: r2(pct(d, 99)), longest: r2(Math.max(...d)) } : null,
      changes, secondsToFirstChange: firstChange < 0 ? null : firstChange,
      start: s[0] && { canvas: s[0].canvas, scale: s[0].scale, features: s[0].features, tier: s[0].tier, antialias: s[0].antialias, shadows: s[0].shadows },
      end: s.at(-1) && { canvas: s.at(-1).canvas, scale: s.at(-1).scale, features: s.at(-1).features, tier: s.at(-1).tier, antialias: s.at(-1).antialias, shadows: s.at(-1).shadows },
      emulatedMsEnd: s.at(-1)?.emulatedMs ?? null, gpuMsEnd: s.at(-1)?.gpuMs ?? null,
    });
  }
  return { phases: out, autoDiagnostics: auto };
}

async function walker(page) {
  let stop = false;
  const run = (async () => {
    while (!stop) {
      await page.evaluate(() => { window.koreez.teleport(-20, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); }).catch(() => {});
      await page.keyboard.down('KeyW').catch(() => {});
      for (let i = 0; i < 25 && !stop; i++) await sleep(200);
      await page.keyboard.up('KeyW').catch(() => {});
    }
  })();
  return async () => { stop = true; await run; };
}

async function session(name, emulate, real = false) {
  const bs = await makeRoom(server.url, 'free-for-all', o.players - 1, { seconds: 600 });
  const page = await openPage(browser, server.url, { quality: 'auto' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluate(RECORDER);
  const cdp = await page.context().newCDPSession(page);
  if (emulate) { await installGpuModel(page); await setGpuModel(page, HD5450_MODEL); }
  else await installGpuModel(page); // timing only (model off), so GPU ms are recorded the same way
  await setPhase(page, 'welcome');
  await sleep((emulate || real ? 15 : 10) * 1000);
  await setPhase(page, 'lobby');
  await joinRoomUi(page, bs[0].room.code); await pageReady(page);
  await until(() => bs.every((b) => b.room?.members.length === o.players), 5000);
  await bs[0].req('room:start', {});
  await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
  const stopBots = walk(bs, { center: [-30, -20] });
  let stopWalk = await walker(page);
  if (!emulate && !real) {
    await setPhase(page, 'play'); await sleep(45000);
    await setPhase(page, 'spikes');
    for (let i = 0; i < 20; i++) { await page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 220); }); await sleep(1500); }
    await setPhase(page, 'frozen-tab');
    // Freeze the page (as Chrome does with background tabs); if refused, hide it behind another tab instead.
    let how = 'frozen';
    try { await cdp.send('Page.setWebLifecycleState', { state: 'frozen' }); await sleep(6000); await cdp.send('Page.setWebLifecycleState', { state: 'active' }); }
    catch { how = 'hidden behind another tab'; const other = await page.context().newPage(); await other.bringToFront(); await sleep(6000); await page.bringToFront(); await other.close(); }
    console.log('tab', how, 'hidden in page:', await page.evaluate(() => window.__rec.seconds.filter((x) => x.phase === 'frozen-tab').length), 'samples while away');
    await setPhase(page, 'after-freeze'); await sleep(20000);
  } else {
    await setPhase(page, 'pressure'); await sleep(60000);
    await setPhase(page, 'results-break');
    await stopWalk();
    await bs[0].req('round:end');
    await page.waitForFunction(() => window.koreez.round().state === 'results', null, { timeout: 15000 }).catch(() => {});
    await sleep(12000);
    await bs[0].req('round:rematch');
    await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
    stopWalk = await walker(page);
    await setPhase(page, 'pressure-2'); await sleep(45000);
    if (emulate) { await setGpuModel(page, null); await setPhase(page, 'relief'); await sleep(120000); }
  }
  await stopWalk(); stopBots();
  const rec = await page.evaluate(() => ({ frames: window.__rec.frames, seconds: window.__rec.seconds }));
  const auto = await page.evaluate(() => window.koreez.autoQuality?.() ?? null);
  const model = await gpuModelState(page);
  for (const b of bs) b.close();
  await page.context().close();
  const sum = summarize(rec, auto);
  console.log(`\n== ${name}${emulate ? ' (emulated HD 5450 cost model)' : ''}`);
  console.table(sum.phases.map((p) => ({ phase: p.phase, s: p.seconds, fps: p.fps, last10: p.fpsLast10s, p95: p.frameMs?.p95, p99: p.frameMs?.p99, changes: p.changes, end: `${p.end?.canvas} ${p.end?.tier ?? p.end?.features} aa:${p.end?.antialias} sh:${p.end?.shadows}` })));
  if (auto) for (const c of auto.changes) console.log(`  [${c.at}s] ${c.kind} ${c.from} -> ${c.to} @${c.fps} fps: ${c.reason}`);
  return { session: name, emulated: emulate ? HD5450_MODEL.name : null, model, errors, ...sum, series: rec.seconds };
}

const out = { options: o, note: 'Pressure is the EMULATED weak-GPU cost model (closed loop on this GPU), not a weak GPU and not CPU throttling.', sessions: [] };
for (const s of o.sessions.split(',')) out.sessions.push(await session(s, s === 'weak', s === 'real'));
save(o.out, out);
for (const b of bots) b.close();
await browser.close(); server.stop(); process.exit(0);
