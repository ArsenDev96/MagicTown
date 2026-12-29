// Phase 3.19.1: what Survival costs, on this machine (client, server, network, memory, cleanup). Phase 3.19.3 (zombie combat):
// the horde scenario fills the zombie limit with one big wave instead of the old pressure, and repeat fights its waves.
//
//   node tools/performance/survival.mjs [--out phase-3.19.1/survival.json] [--port 3370] [--seconds 40] [--only wave1|horde|repeat]
//
// Needs the production build (dist/). One fresh server and Chrome per scenario; one at a time.
//   wave1   a real page plays wave 1 as a lone player on Auto graphics (6 zombies hunting it): frame times, canvas and tier, draw
//           calls, heap, WebSocket bytes (zombie traffic apart), server CPU and event loop, the director's and the bots' tick times.
//   horde   the worst case: a second (raw) client hovers high over an open spot, the page's player stands near it and is
//           eliminated, a wave of 24 (the server's limit, SURVIVAL_TUNING) hunts them and gathers beneath the hovering player,
//           in front of the page's camera.
//   repeat  eight complete solo matches in a row on one server with raw clients that fight the zombies (tuned: short waves,
//           one-hit zombies): memory before and after, timers and rooms left behind (cleanup after repeated matches).
import { io } from 'socket.io-client';
import { launchChrome, startServer, sleep, save, opts, pct, r2, mean, summarizeProbe } from './lib.mjs';
import { SURVIVAL } from '../../shared/survival.ts';

const o = opts({ out: 'phase-3.19.1/survival.json', port: 3370, seconds: 40, only: '' });
const TUNING = JSON.stringify({ events: { chance: 0 }, intermissionMs: 1200, soloZombies: [24, 24, 24, 24, 24], zombiesPerExtraPlayer: 0 });

const INSTALL = () => {
  window.__ws = { bytes: 0, msgs: 0, botBytes: 0, survBytes: 0 };
  const Native = window.WebSocket;
  window.WebSocket = class extends Native {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', (e) => {
        const d = e.data;
        const n = typeof d === 'string' ? d.length : d.byteLength || 0;
        window.__ws.bytes += n; window.__ws.msgs++;
        if (typeof d === 'string' && d.startsWith('42["bots:state"')) window.__ws.botBytes += n;
        if (typeof d === 'string' && d.startsWith('42["survival:state"')) window.__ws.survBytes += n;
      });
    }
  };
};
const RECORDER = () => {
  const R = (window.__rec = { on: false, frames: [], seconds: [], last: 0, n: 0 });
  const loop = (t) => { if (R.on && R.last) R.frames.push(+(t - R.last).toFixed(2)); R.last = t; R.n++; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  setInterval(() => {
    if (!R.on) { R.n = 0; return; }
    const r = window.koreez.renderer(), c = r.domElement, q = window.koreez.quality(), a = window.koreez.autoQuality?.() ?? null;
    R.seconds.push({ fps: R.n, canvas: `${c.width}x${c.height}`, features: q.features, tier: a?.tier ?? null, calls: r.info.render.calls, triangles: r.info.render.triangles, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null, drawn: window.koreez.survival().zombiesDrawn, total: window.koreez.survival().zombiesTotal });
    R.n = 0;
  }, 1000);
};

/** A raw client: one place in a Survival room. */
function raw(url, name) {
  return new Promise((resolve, reject) => {
    const s = io(url, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'pf' + Math.random().toString(36).slice(2, 9) } });
    const c = { s, room: null, st: null, seq: 1, swingN: 1, pos: { x: 0, z: 0 }, bots: new Map(), bytes: { bots: 0, survival: 0, all: 0 } };
    s.onAny((ev, ...m) => { const n = JSON.stringify(m).length; c.bytes.all += n; if (ev === 'bots:state') c.bytes.bots += n; if (ev === 'survival:state') c.bytes.survival += n; });
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', (m) => { c.st = m.survival ?? c.st; c.bots.clear(); for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w); if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('bots:state', (m) => { if (m.full) c.bots.clear(); for (const w of m.bots) { if (w[5] === 6) c.bots.delete(w[0]); else c.bots.set(w[0], w); } });
    s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; });
    s.on('connect_error', (e) => reject(new Error(e.message)));
    s.once('room:state', () => resolve(c));
    c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false }));
    c.at = (x, y, z, yaw = 0) => { c.pos = { x, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
    /** Steps up to the nearest zombie (1.1 m, facing it) and attacks once. */
    c.attack = () => {
      let best = null, bestD = Infinity;
      for (const w of c.bots.values()) { const d = Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z); if (d < bestD) { best = w; bestD = d; } }
      if (!best) return;
      const ax = c.pos.x - best[1], az = c.pos.z - best[2], al = Math.hypot(ax, az) || 1;
      const x = best[1] + (ax / al) * 1.1, z = best[2] + (az / al) * 1.1;
      c.at(x, 0.12, z, Math.atan2(best[1] - x, best[2] - z));
      s.emit('player:swing', c.swingN++);
    };
    c.until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(40); } return false; };
  });
}

async function pageIn(page, url, code = null) {
  await page.goto(`${url}?quality=auto`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 240000 });
  await page.fill('#nickname', 'Bench');
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.lobby().link === 'connected', null, { timeout: 60000 });
  if (!code) {
    await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
    await page.click('#lb-create-go');
  } else {
    await page.click('#lb-to-join');
    await page.fill('#lb-code', code);
    await page.click('#lb-join-go');
  }
  await page.waitForFunction(() => window.koreez.lobby().screen === 'room', null, { timeout: 30000 });
  return page.evaluate(() => window.koreez.lobby().room.code);
}

function summarize(kind, page, rec, probe, extra) {
  const f = rec.frames, secs = rec.seconds, last = secs.at(-1) ?? {};
  return {
    kind,
    client: {
      fpsMean: r2(mean(secs.map((s) => s.fps))), fpsMin: Math.min(...secs.map((s) => s.fps)),
      frameMs: { p50: r2(pct(f, 50)), p95: r2(pct(f, 95)), p99: r2(pct(f, 99)), max: r2(Math.max(...f)), over33: f.filter((x) => x > 33.4).length, frames: f.length },
      canvas: last.canvas, features: last.features, tier: last.tier, tiersSeen: [...new Set(secs.map((s) => `${s.canvas} ${s.features} ${s.tier ?? ''}`))],
      drawCalls: { mean: r2(mean(secs.map((s) => s.calls))), max: Math.max(...secs.map((s) => s.calls)) },
      zombies: { drawnMean: r2(mean(secs.map((s) => s.drawn))), drawnMax: Math.max(...secs.map((s) => s.drawn)), total: last.total },
      jsHeapMB: { start: secs[0]?.heapMB ?? null, end: rec.heap == null ? null : r2(rec.heap) },
    },
    network: { bytesPerSecond: Math.round(rec.ws.bytes / o.seconds), messagesPerSecond: r2(rec.ws.msgs / o.seconds), zombieBytesPerSecond: Math.round(rec.ws.botBytes / o.seconds), stateBytesPerSecond: Math.round(rec.ws.survBytes / o.seconds) },
    server: { process: summarizeProbe(probe), ...extra },
  };
}

async function directorStats(url) {
  // The development report is not served in production; these scenarios run a development server, which exposes it.
  try { return await (await fetch(`${url}__survival`)).json(); } catch { return null; }
}

async function wave1() {
  const server = await startServer(o.port, { MAX_POWERUPS: '0', ROOM_CLEANUP_MS: '4000' });
  const browser = await launchChrome({ args: ['--enable-precise-memory-info'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(INSTALL);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('[pageerror]', e.message));
    await pageIn(page, server.url);
    await page.click('#lb-ready');
    await page.waitForFunction(() => window.koreez.lobby().start.enabled, null, { timeout: 10000 });
    await page.click('#lb-start');
    await page.waitForFunction(() => window.koreez.survival().state?.wave === 1 && window.koreez.survival().zombiesTotal === 6, null, { timeout: 60000 });
    await page.evaluate(RECORDER);
    await sleep(10000); // Auto settles; the zombies find the player
    const t0 = Date.now();
    await page.evaluate(() => { window.__rec.on = true; window.__rec.frames.length = 0; window.__rec.seconds.length = 0; window.__ws.bytes = window.__ws.msgs = window.__ws.botBytes = window.__ws.survBytes = 0; });
    await sleep(o.seconds * 1000);
    const rec = await page.evaluate(() => ({ frames: window.__rec.frames, seconds: window.__rec.seconds, ws: { ...window.__ws }, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null }));
    const out = summarize('wave1', page, rec, server.probe(t0), { note: 'a lone player on Auto graphics; the horde hunts it (it may be eliminated: that ends the match)' });
    console.log(`wave1  ${out.client.fpsMean} fps  p95 ${out.client.frameMs.p95} ms  ${out.client.canvas} ${out.client.features}/${out.client.tier ?? '-'}  zombies drawn ${out.client.zombies.drawnMean}/${out.client.zombies.total}  heap ${out.client.jsHeapMB.end} MB  net ${out.network.bytesPerSecond} B/s (zombies ${out.network.zombieBytesPerSecond}, state ${out.network.stateBytesPerSecond})  server ${out.server.process?.cpuPctOfOneCore.mean}% cpu`);
    await ctx.close();
    return out;
  } finally { await browser.close(); server.stop(); await sleep(1500); }
}

async function horde() {
  const server = await startServer(o.port, { MAX_POWERUPS: '0', ROOM_CLEANUP_MS: '4000', SURVIVAL_TUNING: TUNING });
  const browser = await launchChrome({ args: ['--enable-precise-memory-info'] });
  let B;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(INSTALL);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('[pageerror]', e.message));
    const code = await pageIn(page, server.url);
    B = await raw(server.url, 'Hover');
    await B.req('room:join', code);
    await B.req('room:ready', true);
    await page.click('#lb-ready');
    await page.waitForFunction(() => window.koreez.lobby().start.enabled, null, { timeout: 10000 });
    await page.click('#lb-start');
    await page.waitForFunction(() => window.koreez.survival().state?.wave === 1, null, { timeout: 60000 });
    await page.evaluate(RECORDER);
    // B hovers high over an open spot; the page's player stands beside it.
    const spot = [-30, -20];
    const hover = setInterval(() => B.at(spot[0], 12, spot[1]), 200);
    await page.evaluate(([x, z]) => window.koreez.teleport(x + 4, z, 0), spot);
    const full = await page.waitForFunction((n) => window.koreez.survival().state?.zombies >= n, SURVIVAL.maxActive, { timeout: 60000 }).then(() => true, () => false);
    await sleep(8000); // the horde arrives and gathers
    const t0 = Date.now();
    await page.evaluate(() => { window.__rec.on = true; window.__rec.frames.length = 0; window.__rec.seconds.length = 0; window.__ws.bytes = window.__ws.msgs = window.__ws.botBytes = window.__ws.survBytes = 0; });
    B.bytes.all = B.bytes.bots = B.bytes.survival = 0;
    await sleep(o.seconds * 1000);
    const rec = await page.evaluate(() => ({ frames: window.__rec.frames, seconds: window.__rec.seconds, ws: { ...window.__ws }, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null }));
    const near = await page.evaluate((s) => window.koreez.bots().filter((b) => Math.hypot(b.x - s[0], b.z - s[1]) < 12).length, spot);
    clearInterval(hover);
    const alive = B.st?.alive;
    const out = summarize('horde', page, rec, server.probe(t0), { reachedLimit: full, zombiesNearHover: near, aliveAtEnd: alive, rawClientBytesPerSecond: { all: Math.round(B.bytes.all / o.seconds), zombies: Math.round(B.bytes.bots / o.seconds), state: Math.round(B.bytes.survival / o.seconds) } });
    console.log(`horde  ${out.client.fpsMean} fps  p95 ${out.client.frameMs.p95} ms  ${out.client.canvas} ${out.client.features}/${out.client.tier ?? '-'}  zombies drawn ${out.client.zombies.drawnMean}/${out.client.zombies.total} (${near} within 12 m)  heap ${out.client.jsHeapMB.end} MB  net ${out.network.bytesPerSecond} B/s (zombies ${out.network.zombieBytesPerSecond})  server ${out.server.process?.cpuPctOfOneCore.mean}% cpu`);
    await ctx.close();
    return out;
  } finally { B?.s.disconnect(); await browser.close(); server.stop(); await sleep(1500); }
}

async function repeat() {
  const server = await startServer(o.port, { MAX_POWERUPS: '0', ROOM_CLEANUP_MS: '1500', SURVIVAL_TUNING: JSON.stringify({ events: { chance: 0 }, intermissionMs: 400, soloZombies: [2, 2, 2, 2, 2], zombieTypes: { normal: { health: 25 }, runner: { health: 25 }, tank: { health: 25 } } }) });
  const t0 = Date.now();
  const matches = [];
  try {
    for (let m = 1; m <= 8; m++) {
      const A = await raw(server.url, 'Rep' + m);
      await A.req('room:create', { mode: 'survival', maxPlayers: 4 });
      await A.until(() => A.room?.code);
      await A.req('room:ready', true);
      await A.req('room:start', {});
      await A.until(() => A.room?.round?.state === 'active', 15000);
      const started = Date.now();
      for (let w = 1; w <= 5; w++) { // Survival is endless (Phase 3.19.8): five waves, then the host ends the match
        await A.until(() => A.st?.wave === w && A.st.phase === 'wave', 15000);
        const end = Date.now() + 10000;
        while (Date.now() < end && A.st.wave === w && A.st.phase === 'wave') {
          A.attack();
          await sleep(400);
        }
      }
      await A.req('round:end');
      await A.until(() => A.room?.round?.survival, 8000);
      matches.push({ match: m, result: A.room?.round?.survival?.result ?? null, seconds: r2((Date.now() - started) / 1000) });
      A.s.disconnect();
      await sleep(2200); // the room's cleanup period
    }
    await sleep(1500);
    const rows = server.probe(t0);
    const s = summarizeProbe(rows);
    const third = Math.max(1, Math.floor(rows.length / 4));
    const out = {
      kind: 'repeat', matches, server: { process: s, heapFirstQuarterMB: r2(mean(rows.slice(0, third).map((r) => r.heapUsedMB))), heapLastQuarterMB: r2(mean(rows.slice(-third).map((r) => r.heapUsedMB))), rssFirstQuarterMB: r2(mean(rows.slice(0, third).map((r) => r.rssMB))), rssLastQuarterMB: r2(mean(rows.slice(-third).map((r) => r.rssMB))) },
    };
    console.log(`repeat ${matches.length} matches (${matches.map((x) => x.result).join(',')})  rss ${out.server.rssFirstQuarterMB} → ${out.server.rssLastQuarterMB} MB  heap ${out.server.heapFirstQuarterMB} → ${out.server.heapLastQuarterMB} MB  cpu ${s?.cpuPctOfOneCore.mean}%`);
    return out;
  } finally { server.stop(); await sleep(1000); }
}

const result = { when: new Date().toISOString(), note: 'Phase 3.19.1. wave1 = a real page plays wave 1 (Auto graphics); horde = 24 zombies gathered in front of the page; repeat = eight matches in a row (server memory and cleanup).', wave1: null, horde: null, repeat: null };
if (!o.only || o.only === 'wave1') result.wave1 = await wave1();
if (!o.only || o.only === 'horde') result.horde = await horde();
if (!o.only || o.only === 'repeat') result.repeat = await repeat();
save(o.out, result);
