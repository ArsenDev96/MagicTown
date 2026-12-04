// Focused route benchmark for Koreez Town (not part of the app build).
//
// Requires `playwright-core` (installed separately, not a project dependency) and a local
// Chrome. Usage:
//   node tools/benchmark.mjs <baseUrl> <hw|sw> <quality|-> <label> [screenshot.png]
//     hw = Chrome with --ignore-gpu-blocklist (real GPU)
//     sw = stock Chrome, no flags (may fall back to software rendering)
//     quality = low | medium | high | auto, or "-" for the app default
// Prints one JSON line with load + frame statistics, plus (Phase 2) multiplayer state,
// WebSocket payload traffic during the route, and JS heap / GPU resource counts after GC.
// Phase 3.0: the local player swings the axe every 1.5 s during the route (no-op on older builds).
import { chromium } from 'playwright-core';

const [baseUrl, gpu, quality, label, shot] = process.argv.slice(2);
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = 1280, H = 720;

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [...(gpu === 'hw' ? ['--ignore-gpu-blocklist', '--use-angle=d3d11'] : []), '--js-flags=--expose-gc'],
});
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await context.addInitScript(() => {
  const b = (window.__bench = { frames: [], recording: false, readyAt: null, samples: [] });
  const loop = (t) => { if (b.recording) b.frames.push(t); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  setInterval(() => { if (b.recording) window.koreez?.swing?.(); }, 1500);
  setInterval(() => {
    if (!b.recording || !window.koreez) return;
    const c = document.querySelector('canvas');
    const p = window.koreez.perf();
    b.samples.push({ w: c?.width ?? 0, h: c?.height ?? 0, calls: p.drawCalls, tris: p.triangles });
  }, 1000);
  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('loader');
    new MutationObserver(() => {
      if (b.readyAt === null && el.classList.contains('hidden')) b.readyAt = performance.now();
    }).observe(el, { attributes: true });
  });
});
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
const urls = new Map();
const transfer = new Map();
cdp.on('Network.requestWillBeSent', (e) => urls.set(e.requestId, e.request.url));
cdp.on('Network.loadingFinished', (e) => transfer.set(urls.get(e.requestId) ?? e.requestId, e.encodedDataLength));
// Multiplayer traffic (WebSocket payload bytes), counted only while the route is recorded.
const ws = { on: false, sent: 0, recv: 0, sentFrames: 0, recvFrames: 0 };
cdp.on('Network.webSocketFrameSent', (e) => { if (ws.on) { ws.sent += e.response.payloadData.length; ws.sentFrames++; } });
cdp.on('Network.webSocketFrameReceived', (e) => { if (ws.on) { ws.recv += e.response.payloadData.length; ws.recvFrames++; } });

const q = quality && quality !== '-' ? `${baseUrl.includes('?') ? '&' : '?'}quality=${quality}` : '';
await page.goto(baseUrl + q);
await page.waitForSelector('#loader.hidden', { timeout: 300000, state: 'attached' });
// Phase 3.4+: the game starts on the welcome screen; enter a nickname and press Play.
if (await page.isVisible('#welcome')) {
  await page.fill('#nickname', 'Benchmark');
  await page.click('#play');
}
const readyMs = await page.evaluate(() => window.__bench.readyAt);
const gpuName = await page.evaluate(() => {
  const gl = document.querySelector('canvas').getContext('webgl2');
  const e = gl?.getExtension('WEBGL_debug_renderer_info');
  return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
});

// Warm-up: let shaders/textures settle and adaptive logic converge.
await page.evaluate(() => { window.koreez.teleport(0, 12); window.koreez.camera.placeBehind(Math.PI); });
await page.waitForTimeout(8000);

const hold = async (keys, ms) => {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
};

// --- Route (wall-clock driven; movement is frame-rate independent) ---
await page.evaluate(() => { window.koreez.teleport(0, 12); window.koreez.camera.placeBehind(Math.PI); });
await page.waitForTimeout(300);
await page.evaluate(() => { window.__bench.recording = true; });
ws.on = true;
await hold(['KeyW'], 4000);                       // north-south street toward the crossing
await page.keyboard.down('KeyW');                  // keep walking while turning the camera
await page.mouse.move(640, 400);
await page.mouse.down();
for (let i = 1; i <= 30; i++) { await page.mouse.move(640 + i * 10, 400); await page.waitForTimeout(50); }
await page.mouse.up();
await page.keyboard.press('Escape');               // Phase 3.1: release the captured mouse so later moves don't turn the camera
await page.waitForTimeout(2500);
await page.keyboard.up('KeyW');
await page.evaluate(() => { window.koreez.teleport(-2, -6); window.koreez.camera.placeBehind(-Math.PI / 2); });
await hold(['KeyW'], 5000);                       // west along the main street
await page.mouse.move(640, 400);
await page.mouse.wheel(0, 1200);                   // zoom out
await hold(['KeyD'], 3000);
await hold(['KeyS'], 2000);
await page.evaluate(() => { window.__bench.recording = false; });
ws.on = false;
const netInfo = await page.evaluate(() => window.koreez.net ? (({ status, count, remotes }) => ({ status, count, remotes: remotes.length }))(window.koreez.net()) : null);
const memory = await page.evaluate(() => {
  window.gc?.();
  const m = window.koreez.renderer().info.memory;
  return { jsHeapMiB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), geometries: m.geometries, textures: m.textures };
});

const { frames, samples } = await page.evaluate(() => window.__bench);
const dts = frames.slice(1).map((t, i) => t - frames[i]).filter((d) => d > 0);
const sorted = [...dts].sort((a, b) => a - b);
const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const worst1 = sorted.slice(Math.floor(sorted.length * 0.99));
const durationMs = frames[frames.length - 1] - frames[0];
const avg = (arr, f) => arr.reduce((s, x) => s + f(x), 0) / Math.max(1, arr.length);

let totalBytes = 0, mapBytes = 0, jsBytes = 0, wasmBytes = 0;
for (const [url, bytes] of transfer) {
  totalBytes += bytes;
  if (/\.glb(\?|$)/.test(url)) mapBytes += bytes;
  else if (/\.wasm(\?|$)/.test(url)) wasmBytes += bytes;
  else if (/\.js(\?|$)/.test(url)) jsBytes += bytes;
}

if (shot) await page.screenshot({ path: shot, timeout: 60000 }).catch(() => {}); // CPU-rendered pages can be too slow to capture
const res = {
  label, gpu, quality: quality || '-', gpuName,
  viewport: `${W}x${H}`,
  readyMs: Math.round(readyMs),
  transferKiB: { total: Math.round(totalBytes / 1024), map: Math.round(mapBytes / 1024), js: Math.round(jsBytes / 1024), wasm: Math.round(wasmBytes / 1024) },
  frames: dts.length,
  avgFps: +((dts.length / durationMs) * 1000).toFixed(1),
  low1Fps: +(1000 / avg(worst1, (x) => x)).toFixed(1),
  frameMs: { p50: +pct(0.5).toFixed(1), p95: +pct(0.95).toFixed(1), p99: +pct(0.99).toFixed(1), max: +sorted[sorted.length - 1].toFixed(1) },
  drawCalls: Math.round(avg(samples, (s) => s.calls)),
  triangles: Math.round(avg(samples, (s) => s.tris)),
  renderRes: samples.length ? `${samples[0].w}x${samples[0].h} -> ${samples[samples.length - 1].w}x${samples[samples.length - 1].h}` : '?',
  avgRenderPixels: Math.round(avg(samples, (s) => s.w * s.h)),
  // Frames > 1.5x the median, with their time offset (s) into the route.
  net: netInfo,
  memory,
  wsPayload: { sentBytesPerS: Math.round(ws.sent / (durationMs / 1000)), recvBytesPerS: Math.round(ws.recv / (durationMs / 1000)), sentMsgsPerS: +(ws.sentFrames / (durationMs / 1000)).toFixed(1), recvMsgsPerS: +(ws.recvFrames / (durationMs / 1000)).toFixed(1) },
  slowFrames: dts.filter((d) => d > pct(0.5) * 1.5).length,
  slowAt: dts.map((d, i) => [d, (frames[i + 1] - frames[0]) / 1000]).filter(([d]) => d > pct(0.5) * 1.5).slice(0, 12).map(([d, t]) => `${t.toFixed(1)}s:${d.toFixed(0)}ms`),
};
console.log(JSON.stringify(res));
await browser.close();
