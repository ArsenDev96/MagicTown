// Phase 3.18.3A: what zombie bots cost, on this machine (client, server, network, memory).
//
//   node tools/performance/bots.mjs [--out phase-3.18.3a/bots.json] [--port 3360] [--pops 0,4,8,16,24,32] [--seconds 40]
//
// Needs the production build (dist/). For each population one fresh server (DEV_BOTS=N) and one fresh Chrome, a single
// page in a Free-for-All quick-play room, 1280×720:
//
//   "real"   the game as it plays: the server's bots wander and hunt the page's player (who is tagged, respawns, and so
//            on), graphics on Auto, 40 s measured after a 10 s settle. Client frame times (requestAnimationFrame),
//            Auto's tier and resolution, draw calls, the page's JS heap, the WebSocket bytes the page receives
//            (the bots' share counted apart), the server's CPU, event loop, memory, bot update time and A* time.
//   "crowd"  the worst case for the client: no server bots, but N zombies made up in front of the camera and kept walking,
//            all in view all the time, graphics fixed on Low (so the cost of a bot is not hidden by Auto lowering the
//            resolution). 25 s measured. This is what a crowd costs the weak GPU at the edge of its capacity.
//
// Run it on the machine whose capacity you want (the audit machine's AMD HD 5450 is the reference). One run at a time.
import { launchChrome, startServer, sleep, save, opts, pct, r2, mean, summarizeProbe } from './lib.mjs';

const o = opts({ out: 'phase-3.18.3a/bots.json', port: 3360, pops: '0,4,8,16,24,32', seconds: 40, crowdSeconds: 25, only: '' });
const pops = o.pops.split(',').map(Number);
const BOT_ID_BASE = 1_000_000;
const CODE = 'BNCH2';

/** In the page: frame times from requestAnimationFrame, per-second state, and the WebSocket bytes received. */
const INSTALL = () => {
  window.__ws = { bytes: 0, msgs: 0, botBytes: 0, botMsgs: 0 };
  const Native = window.WebSocket;
  window.WebSocket = class extends Native {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', (e) => {
        const d = e.data;
        const n = typeof d === 'string' ? d.length : d.byteLength || 0;
        window.__ws.bytes += n; window.__ws.msgs++;
        if (typeof d === 'string' && d.startsWith('42["bots:state"')) { window.__ws.botBytes += n; window.__ws.botMsgs++; }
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
    R.seconds.push({
      fps: R.n, canvas: `${c.width}x${c.height}`, scale: +q.renderScale.toFixed(2), features: q.features, tier: a?.tier ?? null,
      calls: r.info.render.calls, triangles: r.info.render.triangles, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      crowd: window.koreez.botStats?.() ?? null,
    });
    R.n = 0;
  }, 1000);
};
/** A crowd of `n` zombies in front of the camera, walking in circles; the page's own snapshots drive the real BotCrowd. */
const CROWD = ([n, id0]) => {
  const me = window.koreez.player();
  const yaw = window.koreez.camera.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // the camera looks along yaw + π
  const bots = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / 6), col = i % 6;
    const dist = 6 + row * 3.5, side = (col - 2.5) * 3.2;
    bots.push({ id: id0 + i, cx: me.position.x + fx * dist - fz * side, cz: me.position.z + fz * dist + fx * side, phase: i * 0.9, radius: 1.2 });
  }
  let seq = 1, t0 = performance.now();
  window.__crowd = setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    const list = bots.map((b) => {
      const a = b.phase + t * 0.5, x = b.cx + Math.sin(a) * b.radius, z = b.cz + Math.cos(a) * b.radius;
      return [b.id, +x.toFixed(2), +z.toFixed(2), +(a + Math.PI / 2).toFixed(2), 1.5, 1, 0];
    });
    window.koreez.botsApply({ n: seq++, full: 1, bots: list });
  }, 100);
};

async function enter(page) {
  await page.fill('#nickname', 'Bench');
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().you !== null, null, { timeout: 60000 });
}

async function measure(kind, n, seconds) {
  const env = { SOLO_TESTING: '1', MAX_POWERUPS: '0', ROOM_CLEANUP_MS: '4000' };
  if (kind === 'real') env.DEV_BOTS = String(n);
  else env.DEV_BOTS = '0';
  const server = await startServer(o.port, env);
  const browser = await launchChrome({ args: ['--enable-precise-memory-info'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(INSTALL);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('[pageerror]', e.message));
    await page.goto(`${server.url}?quality=${kind === 'real' ? 'auto' : 'low'}&quickplay=${CODE}`);
    await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 240000 });
    await enter(page);
    await page.evaluate(RECORDER);
    if (kind === 'crowd' && n > 0) await page.evaluate(CROWD, [n, BOT_ID_BASE + 500]);
    await sleep((kind === 'real' ? 10 : 6) * 1000); // settle (Auto adapts, bots find the player)
    const rep0 = kind === 'real' && n > 0 ? await (await fetch(`${server.url}__bots`)).json() : null;
    const tProbe = Date.now();
    await page.evaluate(() => { window.__rec.on = true; window.__rec.frames.length = 0; window.__rec.seconds.length = 0; window.__ws.bytes = window.__ws.msgs = window.__ws.botBytes = window.__ws.botMsgs = 0; });
    const heap0 = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null));
    await sleep(seconds * 1000);
    const rec = await page.evaluate(() => ({ frames: window.__rec.frames, seconds: window.__rec.seconds, ws: { ...window.__ws }, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null }));
    const rep1 = kind === 'real' && n > 0 ? await (await fetch(`${server.url}__bots`)).json() : null;
    const probe = summarizeProbe(server.probe(tProbe));
    const f = rec.frames, secs = rec.seconds;
    const fps = (arr) => r2(mean(arr));
    const last = secs.at(-1) ?? {};
    // Server bot figures over the measured window (counters are cumulative: subtract the start).
    let serverBots = null;
    if (rep0 && rep1) {
      const a = rep0.rooms[0]?.stats, b = rep1.rooms[0]?.stats, na = rep0.nav, nb = rep1.nav;
      if (a && b) {
        const ticks = b.ticks - a.ticks;
        serverBots = {
          ticks, updateMsMean: r2((b.updateMs - a.updateMs) / Math.max(1, ticks)), updateMsMaxEver: r2(b.maxUpdateMs),
          pathsPerSecond: r2((b.paths - a.paths) / seconds), pathMsMean: r2((b.pathMs - a.pathMs) / Math.max(1, b.paths - a.paths)), navMaxMsEver: r2(nb.maxMs),
          snapshotsPerSecond: r2((b.snapshots - a.snapshots) / seconds), wiresPerSnapshot: r2((b.wires - a.wires) / Math.max(1, b.snapshots - a.snapshots)),
          swipes: b.swipes - a.swipes, tags: b.tags - a.tags, recoveries: b.recoveries - a.recoveries, relocations: b.relocations - a.relocations,
          states: rep1.rooms[0]?.states,
          serverCpuShareOfBotUpdate: probe ? r2(((b.updateMs - a.updateMs) / 1000 / seconds) * 100) : null, // % of one core spent in the bot tick
        };
      }
    }
    const out = {
      kind, bots: n, seconds,
      client: {
        fpsMean: fps(secs.map((s) => s.fps)), fpsMin: Math.min(...secs.map((s) => s.fps)),
        frameMs: { p50: r2(pct(f, 50)), p95: r2(pct(f, 95)), p99: r2(pct(f, 99)), max: r2(Math.max(...f)), over33: f.filter((x) => x > 33.4).length, over50: f.filter((x) => x > 50).length, frames: f.length },
        canvas: last.canvas, scale: last.scale, features: last.features, tier: last.tier,
        drawCalls: { mean: r2(mean(secs.map((s) => s.calls))), max: Math.max(...secs.map((s) => s.calls)) },
        triangles: { mean: Math.round(mean(secs.map((s) => s.triangles))) },
        jsHeapMB: { start: heap0 == null ? null : r2(heap0), end: rec.heap == null ? null : r2(rec.heap) },
        crowd: last.crowd,
        tiersSeen: [...new Set(secs.map((s) => `${s.canvas} ${s.features} ${s.tier ?? ''}`))],
      },
      network: {
        bytesPerSecond: Math.round(rec.ws.bytes / seconds), messagesPerSecond: r2(rec.ws.msgs / seconds),
        botBytesPerSecond: Math.round(rec.ws.botBytes / seconds), botMessagesPerSecond: r2(rec.ws.botMsgs / seconds),
        botBytesPerMessage: rec.ws.botMsgs ? Math.round(rec.ws.botBytes / rec.ws.botMsgs) : 0,
      },
      server: { process: probe, bots: serverBots },
    };
    console.log(`${kind.padEnd(5)} ${String(n).padStart(2)} bots  ${out.client.fpsMean} fps  p95 ${out.client.frameMs.p95} ms  p99 ${out.client.frameMs.p99} ms  ${out.client.canvas} ${out.client.features}/${out.client.tier ?? '-'}  calls ${out.client.drawCalls.mean}  heap ${out.client.jsHeapMB.end} MB  net ${out.network.botBytesPerSecond} B/s bots (${out.network.bytesPerSecond} total)  server ${probe?.cpuPctOfOneCore.mean}% cpu, bot tick ${serverBots?.updateMsMean ?? '-'} ms, A* ${serverBots?.pathMsMean ?? '-'} ms`);
    await ctx.close();
    return out;
  } finally {
    await browser.close();
    server.stop();
    await sleep(1500);
  }
}

const result = { when: new Date().toISOString(), note: 'Phase 3.18.3A. real = the server\'s bots vs a playing page (Auto graphics); crowd = N zombies in view, Low graphics.', real: [], crowd: [] };
for (const kind of ['real', 'crowd']) {
  if (o.only && o.only !== kind) continue;
  for (const n of pops) result[kind].push(await measure(kind, n, kind === 'real' ? o.seconds : o.crowdSeconds));
}
save(o.out, result);
