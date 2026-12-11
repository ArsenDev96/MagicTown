// Phase 3.18.2B: startup benchmark. A scripted user opens the page, types a nickname, presses Play, chooses a game
// mode, creates a room (solo, SOLO_TESTING) and starts a round, as fast as the page allows (`--think 0`) or with
// human pauses (`--think 1`). Everything is read in the page (requestAnimationFrame-polled DOM signals, Resource
// Timing, Long Tasks) so the same script measures the Phase 3.18.2A build (before) and the current one (after):
// `PERF_APP_ROOT=<checkout of the commit>` serves another build (see lib.mjs).
//
//   node tools/performance/startup.mjs --label after [--profiles local,broadband,mobile-4g] [--samples 3]
//        [--journey play|customize] [--think 0|1] [--out phase-3.18.2b/after/startup.json] [--port 3350]
//
// Milestones (ms since navigation start, in the page's clock):
//   welcomeVisible        the welcome card is what the user sees at the centre of the screen (not covered by a loader)
//   nicknameInteractive   the nickname field is the topmost element at its own centre, i.e. typing works
//   modeSelectionReady    after Play: the game-mode cards are visible and the first one is clickable
//   roomLobbyReady        the room's waiting lobby is shown after Create
//   customizationReady    (journey customize) the character customization screen is shown with its preview stage
//   townReady             window.koreez.world exists: the town is loaded, built and compiled (both builds)
//   countdownStart       every resource of the round is ready and shown (the server moved the round from loading to its 3 s countdown)
//   firstPlayableFrame    the first animation frame after the round is active (the scripted user is playing; includes that 3 s countdown)
// Not milestones but reported: transferred bytes up to each milestone, long tasks (count, total blocking time over
// 50 ms, longest) up to each milestone, the loading time of the town model, the audio buffers' timeline, and for the
// new build its own `av:*` performance marks.
import { launchChrome, startServer, sleep, save, opts, pct, r2 } from './lib.mjs';

const o = opts({ label: 'run', profiles: 'local,broadband,mobile-4g', samples: 3, 'throttled-samples': 0, journey: 'play', think: 0, out: '', port: 3350, warm: true, cold: true });
const PROFILES = {
  local: null,
  broadband: { offline: false, latency: 20, downloadThroughput: 40e6 / 8, uploadThroughput: 10e6 / 8 },
  'mobile-4g': { offline: false, latency: 170, downloadThroughput: 9e6 / 8, uploadThroughput: 3e6 / 8 },
};

/** Installed before any page script: records milestones, long tasks, audio buffers and round states in the page's clock. */
const RECORDER = () => {
  const R = (window.__st = { m: {}, lt: [], audio: [], rounds: [], frames: 0 });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) R.lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch {}
  const topmostIs = (el, root) => {
    if (!el || !root || root.hidden) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) return false;
    const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!t && (t === el || el.contains(t));
  };
  const mark = (k) => { if (!(k in R.m)) R.m[k] = performance.now(); };
  let lastAudio = 0;
  const tick = () => {
    R.frames++;
    const d = document;
    const welcome = d.getElementById('welcome');
    const nick = d.getElementById('nickname');
    if (welcome && !welcome.hidden && topmostIs(d.getElementById('cz-entry-step') ?? welcome, welcome)) mark('welcomeVisible');
    if ('welcomeVisible' in R.m && nick && topmostIs(nick, welcome)) mark('nicknameInteractive');
    const card = d.querySelector('.lb-card[data-mode="free-for-all"] .lb-card-btn');
    if (card && topmostIs(card, d.getElementById('lobby'))) mark('modeSelectionReady');
    if (topmostIs(d.getElementById('lb-me') ?? d.getElementById('lb-room'), d.getElementById('lb-room'))) mark('roomLobbyReady');
    if (window.__st.customizeClicked && welcome && !welcome.hidden && topmostIs(d.getElementById('cz-stage'), welcome)) mark('customizationReady');
    const k = window.koreez;
    if (k && k.world) mark('townReady');
    if (k && k.round) {
      const s = k.round().state;
      if (s !== R.rounds.at(-1)?.[1]) R.rounds.push([performance.now(), s]);
      if (s === 'active') mark('roundActive');
      if ('roundActive' in R.m && !('firstPlayableFrame' in R.m)) mark('firstPlayableFrame');
    }
    const now = performance.now();
    if (k && k.audio && now - lastAudio > 100) {
      lastAudio = now;
      try { const e = k.audio().engine; R.audio.push([now, e.buffers, e.renderMs]); } catch {}
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const summarizeTasks = (lt, until) => {
  const t = lt.filter(([s]) => s < until);
  return { count: t.length, totalMs: Math.round(t.reduce((a, [, d]) => a + d, 0)), blockingMs: Math.round(t.reduce((a, [, d]) => a + Math.max(0, d - 50), 0)), longestMs: t.length ? Math.round(Math.max(...t.map(([, d]) => d))) : 0 };
};
const bytesUntil = (res, until) => {
  const done = res.filter((r) => r.end <= until);
  return { bytes: done.reduce((a, r) => a + r.size, 0), requests: done.length };
};

async function journey(browser, server, profile, warm, holder) {
  const ctx = holder?.ctx ?? (await browser.newContext({ viewport: { width: 1280, height: 720 } }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  if (PROFILES[profile]) await cdp.send('Network.emulateNetworkConditions', PROFILES[profile]);
  await page.addInitScript(RECORDER);
  const think = async (ms) => { if (o.think) await sleep(ms); };
  const at = async (fn, timeout = 240000) => (await page.waitForFunction(fn, null, { polling: 'raf', timeout })).jsonValue();
  const wall0 = Date.now();
  await page.goto(server.url + '?quality=low', { waitUntil: 'commit' });
  const nickAt = await at(() => window.__st.m.nicknameInteractive ?? false);
  await think(2500);
  await page.fill('#nickname', 'Perf');
  const playAt = await page.evaluate(() => performance.now());
  await page.click('#play');
  const modeAt = await at(() => window.__st.m.modeSelectionReady ?? false);
  await think(1500);
  await page.click('.lb-card[data-mode="free-for-all"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await think(1000);
  await page.click('#lb-create-go');
  const roomAt = await at(() => window.__st.m.roomLobbyReady ?? false);
  let customizeAt = null;
  if (o.journey === 'customize') {
    await page.evaluate(() => { window.__st.customizeClicked = true; });
    await page.click('#lb-customize');
    customizeAt = await at(() => window.__st.m.customizationReady ?? false);
    await page.evaluate(() => { window.__st.customizeClicked = false; });
    await page.click('#cz-cancel');
    await page.waitForSelector('#lb-room', { state: 'visible' });
  }
  await think(1500);
  await page.waitForSelector('#lb-solo', { state: 'visible' }); // the host alone (SOLO_TESTING) starts without a ready-up
  await think(500);
  await page.click('#lb-solo');
  const playableAt = await at(() => window.__st.m.firstPlayableFrame ?? false);
  // Let the background work (town build, audio) finish and settle, then read everything.
  await page.waitForFunction(() => window.__st.m.townReady != null, null, { timeout: 240000 });
  await sleep(4000);
  const data = await page.evaluate(() => {
    const R = window.__st;
    const res = performance.getEntriesByType('resource').map((r) => ({ name: r.name.replace(location.origin, ''), start: r.startTime, end: r.responseEnd, size: r.transferSize || 0, body: r.encodedBodySize || 0 }));
    const nav = performance.getEntriesByType('navigation')[0];
    res.unshift({ name: '(document)', start: 0, end: nav.responseEnd, size: nav.transferSize || 0, body: nav.encodedBodySize || 0 });
    const marks = Object.fromEntries(performance.getEntriesByType('mark').filter((m) => m.name.startsWith('av:')).map((m) => [m.name, Math.round(m.startTime)]));
    const town = window.koreez?.modelStats?.();
    const a = window.koreez?.audio?.()?.engine;
    return { m: R.m, lt: R.lt, audio: R.audio, rounds: R.rounds, res, marks, town: town ? { loadMs: town.loadMs } : null, audioEnd: a ? { buffers: a.buffers, renderMs: a.renderMs, bufferMB: a.bufferMB } : null, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null };
  });
  await page.close();
  const m = data.m;
  const glb = data.res.find((r) => /\.glb/.test(r.name));
  const ms = (x) => (x == null ? null : Math.round(x));
  const audioFirst = data.audio.find((a) => a[1] > 0);
  const audioFull = data.audioEnd ? data.audio.find((a) => a[1] >= data.audioEnd.buffers) : null;
  const audioMarks = { essential: data.marks['av:audio-essential-ready'] ?? null, all: data.marks['av:audio-all-ready'] ?? null, start: data.marks['av:audio-start'] ?? null };
  const out = {
    wallToPlayableMs: Date.now() - wall0,
    fcpMs: ms(data.fcp),
    welcomeVisibleMs: ms(m.welcomeVisible), nicknameInteractiveMs: ms(m.nicknameInteractive), modeSelectionReadyMs: ms(m.modeSelectionReady), roomLobbyReadyMs: ms(m.roomLobbyReady),
    customizationReadyMs: ms(m.customizationReady), customizationOpenMs: customizeAt != null ? ms(m.customizationReady) - ms(m.roomLobbyReady) : null,
    townReadyMs: ms(m.townReady), roundActiveMs: ms(m.roundActive), firstPlayableFrameMs: ms(m.firstPlayableFrame),
    townModelRequestStartMs: glb ? ms(glb.start) : null, townModelDownloadedMs: glb ? ms(glb.end) : null, townModelTransferBytes: glb ? glb.size : null, townModelBodyBytes: glb ? glb.body : null,
    townModelDownloadMs: glb ? ms(glb.end - glb.start) : null,
    townBuildAfterDownloadMs: glb ? ms(m.townReady - glb.end) : null,
    townLoadMsReportedByPage: data.town?.loadMs ?? null,
    roundLoadingStartMs: (() => { const l = data.rounds.find(([, s]) => s === 'loading'); return l ? ms(l[0]) : null; })(),
    countdownStartMs: (() => { const l = data.rounds.find(([, s]) => s === 'countdown'); return l ? ms(l[0]) : null; })(),
    loadingScreenMs: (() => { const l = data.rounds.find(([, s]) => s === 'loading'); const a = data.rounds.find(([, s]) => s === 'active'); return l && a ? ms(a[0] - l[0]) : null; })(),
    bytesAtWelcomeInteractive: bytesUntil(data.res, m.nicknameInteractive).bytes,
    requestsAtWelcomeInteractive: bytesUntil(data.res, m.nicknameInteractive).requests,
    bytesAtModeSelection: bytesUntil(data.res, m.modeSelectionReady).bytes,
    bytesAtFirstPlayable: bytesUntil(data.res, m.firstPlayableFrame).bytes,
    bytesTotal: bytesUntil(data.res, 1e9).bytes,
    requestsTotal: data.res.length,
    longTasksToWelcome: summarizeTasks(data.lt, m.nicknameInteractive),
    longTasksToModeSelection: summarizeTasks(data.lt, m.modeSelectionReady),
    longTasksToFirstPlayable: summarizeTasks(data.lt, m.firstPlayableFrame),
    longTasksTotal: summarizeTasks(data.lt, 1e9),
    audio: { firstBufferMs: audioFirst ? ms(audioFirst[0]) : null, allBuffersMs: audioFull ? ms(audioFull[0]) : null, buffers: data.audioEnd?.buffers ?? null, renderMs: data.audioEnd ? ms(data.audioEnd.renderMs) : null, marks: audioMarks },
    marks: data.marks,
    requestsBeforeWelcome: data.res.filter((r) => r.end <= m.nicknameInteractive).map((r) => `${r.name} ${r.size}`),
    errors,
  };
  out.rawLongTasks = o.label === 'debug' ? data.lt.map(([a, b]) => [Math.round(a), Math.round(b)]) : undefined;
  return { out, ctx };
}

const stat = (a) => { const v = a.filter((x) => typeof x === 'number'); return v.length ? { median: r2(pct(v, 50)), min: r2(Math.min(...v)), max: r2(Math.max(...v)), n: v.length } : null; };
const collect = (rows) => {
  const out = {};
  for (const k of Object.keys(rows[0])) {
    if (typeof rows[0][k] === 'number' || rows.some((r) => typeof r[k] === 'number')) out[k] = stat(rows.map((r) => r[k]));
    else if (rows[0][k] && typeof rows[0][k] === 'object' && !Array.isArray(rows[0][k])) out[k] = collect(rows.map((r) => r[k] ?? {}));
  }
  return out;
};

const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();
const result = { options: o, label: o.label, journey: o.journey, think: o.think, results: {}, samples: {} };
for (const profile of o.profiles.split(',')) {
  const n = profile === 'local' ? o.samples : o['throttled-samples'] || Math.max(2, Math.ceil(o.samples * 0.67));
  const cold = [], warm = [];
  for (let i = 0; i < n; i++) {
    const c = await journey(browser, server, profile, false);
    cold.push(c.out);
    // Warm: the same browser context (its HTTP cache now holds whatever is cacheable) loads the page again.
    const w = await journey(browser, server, profile, true, c);
    warm.push(w.out);
    await c.ctx.close();
    console.log(`${o.label} ${profile} sample ${i + 1}/${n}: cold nick ${c.out.nicknameInteractiveMs} mode ${c.out.modeSelectionReadyMs} town ${c.out.townReadyMs} playable ${c.out.firstPlayableFrameMs} | warm nick ${w.out.nicknameInteractiveMs} playable ${w.out.firstPlayableFrameMs}`);
  }
  result.results[profile] = { cold: collect(cold), warm: collect(warm) };
  result.samples[profile] = { cold, warm };
}
const dest = o.out || `phase-3.18.2b/${o.label}/startup-${o.journey}${o.think ? '-think' : ''}.json`;
save(dest, result);
await browser.close();
server.stop();
process.exit(0);
