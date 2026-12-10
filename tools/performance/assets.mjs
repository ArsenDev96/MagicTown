// Build and transfer analysis: node tools/performance/assets.mjs [--port 3331]
//  1. dist/ file sizes (raw, gzip level 6 as the server sends, brotli q11 for comparison), grouped by kind.
//  2. What the browser actually transfers (CDP encodedDataLength) in each phase of a session, cold cache.
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { resolve, relative, extname } from 'node:path';
import { launchChrome, startServer, makeRoom, startRound, walk, openPage, joinRoomUi, pageReady, until, sleep, bots, save, ROOT, opts, r2 } from './lib.mjs';

const o = opts({ port: 3331 });
const dist = resolve(ROOT, 'dist');
const files = [];
(function walkDir(d) { for (const f of readdirSync(d, { withFileTypes: true })) { const p = resolve(d, f.name); if (f.isDirectory()) walkDir(p); else files.push(p); } })(dist);
const kind = (f) => ({ '.js': 'javascript', '.css': 'css', '.html': 'html', '.wasm': 'wasm', '.glb': 'model', '.png': 'image', '.json': 'json', '.md': 'doc' }[extname(f)] ?? 'other');
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.wasm']);
const rows = files.map((f) => {
  const b = readFileSync(f), ext = extname(f);
  const comp = COMPRESSIBLE.has(ext);
  return { file: relative(dist, f).replace(/\\/g, '/'), kind: kind(f), bytes: b.length, gzip: comp ? gzipSync(b, { level: 6 }).length : b.length, brotli: comp ? brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length : b.length };
}).sort((a, b) => b.bytes - a.bytes);
const sum = (rs, k) => rs.reduce((a, r) => a + r[k], 0);
const byKind = {};
for (const r of rows) { const k = (byKind[r.kind] ??= { files: 0, bytes: 0, gzip: 0, brotli: 0 }); k.files++; k.bytes += r.bytes; k.gzip += r.gzip; k.brotli += r.brotli; }
console.log('dist total', (sum(rows, 'bytes') / 1048576).toFixed(2), 'MB;', JSON.stringify(byKind));

// ---- what is transferred, by phase (cold cache)
const server = await startServer(o.port, { MAX_POWERUPS: '0' });
const browser = await launchChrome();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
let phase = 'welcome';
const reqs = new Map(), done = [];
cdp.on('Network.requestWillBeSent', (e) => reqs.set(e.requestId, { url: e.request.url, phase }));
cdp.on('Network.responseReceived', (e) => { const r = reqs.get(e.requestId); if (r) { r.status = e.response.status; r.enc = e.response.headers['content-encoding'] ?? e.response.headers['Content-Encoding'] ?? null; } });
cdp.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) { r.transfer = e.encodedDataLength; done.push(r); } });
const marks = {};
const t0 = Date.now();
await page.goto(server.url + '?quality=low');
await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 240000 });
marks.welcomeInteractiveMs = Date.now() - t0;
await sleep(500);
phase = 'lobby (play, mode menu)';
await page.fill('#nickname', 'Perf'); await page.click('#play');
await page.waitForFunction(() => window.koreez.lobby().link === 'connected');
await sleep(800);
phase = 'customization';
await page.evaluate(() => document.getElementById('customize')?.click?.() ?? document.querySelector('[data-action="customize"]')?.click?.());
await sleep(1500);
await page.keyboard.press('Escape');
phase = 'joining a room';
const cs = await makeRoom(server.url, 'free-for-all', 3, { seconds: 180 });
await page.click('#lb-to-join').catch(() => {});
await page.fill('#lb-code', cs[0].room.code); await page.click('#lb-join-go');
await page.waitForFunction(() => window.koreez.lobby().screen === 'room');
await pageReady(page); await sleep(500);
phase = 'round loading';
const tr = Date.now();
await cs[0].req('room:start', {});
await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
marks.roundLoadMs = Date.now() - tr;
phase = 'active gameplay';
const stop = walk(cs); await sleep(8000); stop();
phase = 'results';
await cs[0].req('round:end', {}); await sleep(3000);
const byPhase = {};
for (const r of done) { const k = (byPhase[r.phase] ??= { requests: 0, transferBytes: 0, items: [] }); k.requests++; k.transferBytes += r.transfer; k.items.push({ url: r.url.replace(server.url, '/'), transfer: r.transfer, encoding: r.enc }); }
for (const k of Object.values(byPhase)) k.items.sort((a, b) => b.transfer - a.transfer), (k.items = k.items.slice(0, 8));
const loadedGlb = done.filter((r) => /\.glb/.test(r.url)).map((r) => ({ url: r.url.replace(server.url, '/'), transfer: r.transfer }));
const out = { dist: { totalBytes: sum(rows, 'bytes'), totalGzip: sum(rows, 'gzip'), totalBrotli: sum(rows, 'brotli'), byKind, largest: rows.slice(0, 12), files: rows }, transferByPhase: byPhase, loadedModels: loadedGlb, marks, note: 'Transfer is CDP encodedDataLength with the cache disabled on loopback (the server sends gzip only; brotli sizes are what a brotli-capable host would send).' };
console.log(JSON.stringify({ byPhase: Object.fromEntries(Object.entries(byPhase).map(([k, v]) => [k, `${v.requests} req, ${(v.transferBytes / 1048576).toFixed(2)} MB`])), loadedGlb, marks }, null, 1));
save('assets.json', out);
for (const c of bots) c.s.disconnect();
await browser.close(); server.stop(); process.exit(0);
