// Loading performance: cold and warm page loads under three network profiles, and the in-game transitions
// (create / join a room, round start, rematch, return to the lobby). Median and p95 over --samples runs.
//
//   node tools/performance/loading.mjs [--samples 5] [--throttled-samples 3] [--out loading.json] [--port 3334]
// Profiles (Chrome DevTools network emulation, loopback otherwise): local, broadband (40 Mbit/s, 20 ms RTT),
// mobile 4G (9 Mbit/s down, 170 ms RTT). CPU throttling is not applied here.
import { launchChrome, startServer, makeRoom, bot, until, sleep, bots, save, opts, pct, r2 } from './lib.mjs';

const o = opts({ 'transitions-only': false, merge: false, samples: 5, 'throttled-samples': 3, out: 'loading.json', port: 3334 });
const PROFILES = {
  local: null,
  broadband: { offline: false, latency: 20, downloadThroughput: (40e6 / 8), uploadThroughput: (10e6 / 8) },
  'mobile-4g': { offline: false, latency: 170, downloadThroughput: (9e6 / 8), uploadThroughput: (3e6 / 8) },
};
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();
const stat = (a) => ({ median: r2(pct(a, 50)), p95: r2(pct(a, 95)), min: r2(Math.min(...a)), max: r2(Math.max(...a)), n: a.length });
const collect = (rows) => { const out = {}; for (const k of Object.keys(rows[0])) { const v = rows.map((r) => r[k]).filter((x) => typeof x === 'number'); if (v.length) out[k] = stat(v); } return out; };

/** One page load. cache: 'cold' (fresh context) or 'warm' (second load in the same context, HTTP cache on). */
async function load(profile, warm, ctxHolder) {
  let ctx = ctxHolder?.ctx;
  if (!ctx) ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: !warm });
  if (PROFILES[profile]) await cdp.send('Network.emulateNetworkConditions', PROFILES[profile]);
  await page.addInitScript(() => {
    window.__lt = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch {}
  });
  const t0 = Date.now();
  await page.goto(server.url + '?quality=low', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 300000 });
  const wallMs = Date.now() - t0;
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const glb = res.find((r) => /\.glb/.test(r.name));
    const js = res.filter((r) => /index-.*\.js/.test(r.name))[0];
    const wasm = res.find((r) => /\.wasm/.test(r.name));
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const town = window.koreez.modelStats();
    const lt = window.__lt;
    return {
      domContentLoadedMs: nav.domContentLoadedEventEnd, fcpMs: fcp?.startTime ?? null,
      scriptDownloadedMs: js?.responseEnd ?? null,
      townRequestStartMs: glb?.startTime ?? null, townDownloadedMs: glb?.responseEnd ?? null, townLoadMs: town.loadMs,
      wasmDownloadedMs: wasm?.responseEnd ?? null,
      longTaskCount: lt.length, longTaskTotalMs: lt.reduce((a, b) => a + b[1], 0), longestTaskMs: lt.length ? Math.max(...lt.map((x) => x[1])) : 0,
      mainThreadBlockedBefore: lt.filter((x) => x[0] < performance.now()).length,
    };
  });
  const out = { firstPlayableMs: wallMs, ...m, townParseAndProcessMs: m.townLoadMs - (m.townDownloadedMs - m.townRequestStartMs), afterTownToReadyMs: wallMs - m.townDownloadedMs };
  await page.close();
  return { out, ctx };
}

const results = {};
for (const profile of o['transitions-only'] ? [] : Object.keys(PROFILES)) {
  const n = profile === 'local' ? o.samples : o['throttled-samples'];
  const cold = [], warm = [];
  for (let i = 0; i < n; i++) {
    const c = await load(profile, false);
    cold.push(c.out);
    const w = await load(profile, true, c);
    warm.push(w.out);
    await c.ctx.close();
  }
  results[profile] = { cold: collect(cold), warm: collect(warm) };
  console.log(profile, 'cold first playable', JSON.stringify(results[profile].cold.firstPlayableMs), 'warm', JSON.stringify(results[profile].warm.firstPlayableMs));
}

// ---- in-game transitions (local network)
const T = { createRoom: [], joinRoom: [], loadingToActive: [], countdown: [], rematchToActive: [], returnToLobby: [] };
for (let i = 0; i < o.samples; i++) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await page.goto(server.url + '?quality=low');
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 300000 });
  await page.fill('#nickname', 'Perf'); await page.click('#play');
  await page.waitForFunction(() => window.koreez.lobby().link === 'connected');
  // the page creates a room (and is its host)
  let t = Date.now();
  await page.click('.lb-card[data-mode="free-for-all"] .lb-card-btn'); await page.click('#lb-create-go');
  await page.waitForFunction(() => window.koreez.lobby().screen === 'room');
  T.createRoom.push(Date.now() - t);
  const code = await page.evaluate(() => window.koreez.lobby().room?.code ?? document.getElementById('lb-room-code')?.textContent);
  // six bots join it
  const bs = [];
  for (let k = 0; k < 6; k++)  // 7 players in a default Free-for-All room (max 8) leaves one seat for the timed join below
    { const b = await bot(server.url, 'B' + k); await b.req('room:join', code); bs.push(b); }
  for (const b of bs) await b.req('room:ready', true);
  await page.evaluate(() => { const b = document.getElementById('lb-ready'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
  await page.waitForFunction(() => window.koreez.lobby().start.enabled, null, { timeout: 8000 });
  // timeline of round states, sampled in the page
  await page.evaluate(() => { window.__st = []; let last = ''; setInterval(() => { const s = window.koreez.round().state; if (s !== last) { window.__st.push([s, performance.now()]); last = s; } }, 10); });
  await page.click('#lb-start');
  await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
  const st = await page.evaluate(() => window.__st);
  const at = (s) => st.find((x) => x[0] === s)?.[1];
  if (at('loading') != null && at('countdown') != null) T.loadingToActive.push(at('countdown') - at('loading'));
  if (at('countdown') != null && at('active') != null) T.countdown.push(at('active') - at('countdown'));
  // end -> rematch (the page is host: the Play Again button on the results card)
  await page.evaluate(() => window.koreez.escMenu?.());
  await page.click('#esc-end-round').catch(async () => { await page.keyboard.press('Escape'); await page.click('#esc-end-round'); });
  await page.waitForFunction(() => window.koreez.round().state === 'results', null, { timeout: 15000 });
  for (const b of bs) await b.req('round:rematch');
  t = Date.now();
  await page.click('#rs-again').catch(() => {});
  await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 }).catch(() => {});
  T.rematchToActive.push(Date.now() - t);
  await page.keyboard.press('Escape'); await page.click('#esc-end-round').catch(() => {});
  await page.waitForFunction(() => window.koreez.round().state === 'results', null, { timeout: 15000 }).catch(() => {});
  t = Date.now();
  await page.click('#rs-lobby').catch(() => {});
  await page.waitForFunction(() => window.koreez.lobby().screen === 'room' && !window.koreez.round().state, null, { timeout: 15000 }).catch(() => {});
  T.returnToLobby.push(Date.now() - t);
  // joining an existing room as a second page (timed)
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p2 = await ctx2.newPage();
  await p2.goto(server.url + '?quality=low');
  await p2.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 300000 });
  await p2.fill('#nickname', 'Joiner'); await p2.click('#play');
  await p2.waitForFunction(() => window.koreez.lobby().link === 'connected');
  await p2.click('#lb-to-join'); await p2.fill('#lb-code', code);
  t = Date.now(); await p2.click('#lb-join-go');
  await p2.waitForFunction(() => window.koreez.lobby().screen === 'room', null, { timeout: 8000 }).catch(() => {});
  T.joinRoom.push(Date.now() - t);
  for (const b of bs) b.close();
  await ctx2.close(); await ctx.close();
  await sleep(500);
}
results.transitionsMs = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v.length ? stat(v) : 'not measured']));
console.log('transitions', JSON.stringify(results.transitionsMs));
if (o['transitions-only']) { const { readFileSync } = await import('node:fs'); const { RESULTS } = await import('./lib.mjs'); try { const prev = JSON.parse(readFileSync(RESULTS + '/' + o.out, 'utf8')); Object.assign(results, Object.fromEntries(Object.entries(prev.results).filter(([k]) => k !== 'transitionsMs'))); } catch {} }
save(o.out, { options: o, profiles: PROFILES, results, note: 'countdown is the game\'s own 3 s start countdown, not a loading cost.' });
for (const b of bots) b.close();
await browser.close(); server.stop(); process.exit(0);
