// Shared helpers for the performance tools (not part of the app build; no dependencies beyond the project's
// dev dependencies socket.io-client and playwright-core).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { io } from 'socket.io-client';
import { chromium } from 'playwright-core';
import { chromeOptions } from '../tests/chrome.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Phase 3.18.2B: the app (server/ and dist/) a benchmark serves: `PERF_APP_ROOT` (e.g. a checkout of an older commit, for before/after runs), else this repository. */
export const APP_ROOT = process.env.PERF_APP_ROOT ? resolve(process.env.PERF_APP_ROOT) : ROOT;
export const RESULTS = resolve(ROOT, 'docs', 'performance', 'results');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const rand = () => Math.random().toString(36).slice(2, 8);

/** `--name value` / `--flag` command-line options. */
export function opts(defaults) {
  const out = { ...defaults };
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2);
    const d = defaults[k];
    if (typeof d === 'boolean') out[k] = true;
    else { const v = a[++i]; out[k] = typeof d === 'number' ? Number(v) : v; }
  }
  return out;
}

export function pct(arr, p) {
  if (!arr.length) return null;
  const s = arr.slice().sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

export function save(name, data) {
  // `name` may include a sub-folder (e.g. phase-3.18.2a/before/client.json).
  const f = resolve(RESULTS, name);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(data, null, 2));
  console.log('saved', f);
}

/**
 * Starts a production server (serves dist/) on `port` with the event-loop probe. Returns {url, pid, stop, probe()}.
 * `env` adds environment variables (MAX_POWERUPS, MAX_PLAYERS, ...).
 */
export async function startServer(port, env = {}) {
  const probeFile = resolve(ROOT, 'docs', 'performance', 'results', `.probe-${port}.jsonl`);
  mkdirSync(dirname(probeFile), { recursive: true });
  const child = spawn(process.execPath, [...(env.PERF_PROBE_GC === '1' ? ['--expose-gc'] : []), '--disable-warning=ExperimentalWarning', '--import', pathToFileURL(resolve(ROOT, 'tools/performance/server-probe.mjs')).href, 'server/index.ts'], {
    cwd: APP_ROOT, env: { ...process.env, PORT: String(port), PERF_PROBE_FILE: probeFile, RESERVATION_MS: '2500', ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {}); child.stderr.on('data', (d) => process.stderr.write(d));
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) { try { const r = await fetch(url); if (r.ok) break; } catch {} await sleep(150); }
  const probe = (sinceMs = 0) => readFileSync(probeFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.t >= sinceMs);
  const stop = () => { try { child.kill(); } catch {} };
  process.on('exit', stop);
  return { url, pid: child.pid, stop, probe };
}

/** Summarizes probe samples (event-loop delay percentiles are over the per-second p99/p95/p50 samples). */
export function summarizeProbe(rows) {
  if (!rows.length) return null;
  const k = (f) => rows.map((r) => r[f]);
  return {
    seconds: rows.length,
    cpuPctOfOneCore: { mean: r2(mean(k('cpuPct'))), p95: r2(pct(k('cpuPct'), 95)), max: r2(Math.max(...k('cpuPct'))) },
    eventLoopUtilization: { mean: r2(mean(k('elu'))), max: r2(Math.max(...k('elu'))) },
    eventLoopDelayMs: { p50: r2(pct(k('loopP50'), 50)), p95: r2(pct(k('loopP95'), 95)), p99: r2(pct(k('loopP99'), 99)), worstSampleP99: r2(Math.max(...k('loopP99'))), max: r2(Math.max(...k('loopMax'))) },
    rssMB: { start: r2(rows[0].rssMB), end: r2(rows.at(-1).rssMB), max: r2(Math.max(...k('rssMB'))) },
    heapUsedMB: { start: r2(rows[0].heapUsedMB), end: r2(rows.at(-1).heapUsedMB), max: r2(Math.max(...k('heapUsedMB'))) },
  };
}

const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = (body = 'golden') => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none' });
const ZOMBIE = (body = 'lime') => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie' });

/** A lightweight simulated network client (no rendering). Counts what it receives, by event, as JSON length. */
export const bots = new Set();
export function bot(base, name, session = 'pf' + rand()) {
  return new Promise((resolveBot, reject) => {
    const look = ALIEN('golden');
    const s = io(base, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session, look, looks: [look, ZOMBIE('lime')] } });
    const c = { s, name, session, room: null, init: null, seq: 0, swings: 0, counts: new Map(), bytes: new Map(), sent: new Map(), sentBytes: new Map(), id: null };
    bots.add(c);
    s.onAny((ev, ...msg) => { c.counts.set(ev, (c.counts.get(ev) ?? 0) + 1); c.bytes.set(ev, (c.bytes.get(ev) ?? 0) + JSON.stringify(msg).length); });
    s.on('room:state', (r) => (c.room = r));
    s.on('world:init', (m) => { c.init = m; c.id = m.you?.id ?? c.id; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', reject);
    s.once('room:state', () => resolveBot(c));
    c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false }));
    const emit = s.emit.bind(s);
    c.send = (ev, ...a) => { c.sent.set(ev, (c.sent.get(ev) ?? 0) + 1); c.sentBytes.set(ev, (c.sentBytes.get(ev) ?? 0) + JSON.stringify(a).length); emit(ev, ...a); };
    c.role = () => c.room?.members.find((m) => m.id === c.room.you)?.team ?? null;
    c.move = (x, z, yaw, y = 0) => c.send('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = () => c.send('player:swing', ++c.swings);
    c.close = () => { c.s.disconnect(); bots.delete(c); };
  });
}
export const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(40); } return false; };

/** Creates a room with `n` bots (first is the host), everybody joined and ready. Does not start it. */
export async function makeRoom(base, mode, n, { seconds = 180, names = 'P' } = {}) {
  const cs = [];
  for (let i = 0; i < n; i++) cs.push(await bot(base, `${names}${i}${rand().slice(0, 2)}`));
  const r = await cs[0].req('room:create', { mode, roundSeconds: seconds, maxPlayers: 16 });
  if (!r.ok) throw new Error('room:create ' + JSON.stringify(r));
  await until(() => cs[0].room?.code);
  for (const c of cs.slice(1)) { const j = await c.req('room:join', cs[0].room.code); if (!j.ok) throw new Error('room:join ' + JSON.stringify(j)); await until(() => c.room?.code, 3000); }
  for (const c of cs) await c.req('room:ready', true);
  return cs;
}
export async function startRound(cs, ms = 15000) {
  const r = await cs[0].req('room:start', {});
  if (!r.ok) throw new Error('room:start ' + JSON.stringify(r));
  if (!(await until(() => cs.every((c) => c.room?.round?.state === 'active' && c.init?.you), ms))) throw new Error('round did not become active');
}
/** Bots walk in circles at ~15 Hz (about what the client sends); some sprint-paced. Returns stop(). */
export function walk(cs, { center = [-30, -20], skip = new Set(), speedScale = 1 } = {}) {
  const t0 = Date.now();
  const h = setInterval(() => {
    const t = (Date.now() - t0) / 1000;
    cs.forEach((c, i) => {
      if (skip.has(c)) return;
      const R = 10 + (i % 5) * 6, w = (5 * speedScale) / R; // 5 m/s along the circle
      const a = t * w + i * 0.7;
      c.move(Math.cos(a) * R + center[0], Math.sin(a) * R + center[1], a);
    });
  }, 66);
  return () => clearInterval(h);
}
export function netTotals(cs, seconds) {
  const recv = new Map(), recvB = new Map(), sent = new Map(), sentB = new Map();
  for (const c of cs) {
    for (const [k, v] of c.counts) recv.set(k, (recv.get(k) ?? 0) + v);
    for (const [k, v] of c.bytes) recvB.set(k, (recvB.get(k) ?? 0) + v);
    for (const [k, v] of c.sent) sent.set(k, (sent.get(k) ?? 0) + v);
    for (const [k, v] of c.sentBytes) sentB.set(k, (sentB.get(k) ?? 0) + v);
  }
  const per = (m, mb) => Object.fromEntries([...m].map(([k, v]) => [k, { perClientPerSec: r2(v / cs.length / seconds), kbPerClientPerSec: r2((mb.get(k) ?? 0) / cs.length / seconds / 1024), avgBytes: r2((mb.get(k) ?? 0) / v) }]));
  const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  return {
    clients: cs.length, seconds,
    receivedPerClient: { msgsPerSec: r2(sum(recv) / cs.length / seconds), kbPerSec: r2(sum(recvB) / cs.length / seconds / 1024), byEvent: per(recv, recvB) },
    sentPerClient: { msgsPerSec: r2(sum(sent) / cs.length / seconds), kbPerSec: r2(sum(sentB) / cs.length / seconds / 1024), byEvent: per(sent, sentB) },
    serverOutTotalKBps: r2(sum(recvB) / seconds / 1024), serverInTotalKBps: r2(sum(sentB) / seconds / 1024), serverOutMsgsPerSec: r2(sum(recv) / seconds),
  };
}
export const clearCounts = (cs) => { for (const c of cs) { c.counts.clear(); c.bytes.clear(); c.sent.clear(); c.sentBytes.clear(); } };

/** Launches Chrome (headless unless --headed) with hardware acceleration flags like the regression tests. */
export async function launchChrome({ headed = false, args = [] } = {}) {
  return chromium.launch({ ...chromeOptions(), headless: !headed, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required', '--js-flags=--expose-gc', ...args] });
}
export async function openPage(browser, base, { quality = 'low', viewport = { width: 1280, height: 720 }, dpr = 1, mobile = false, query = '' } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: mobile, isMobile: mobile });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(`${base}?quality=${quality}${query}`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 240000 });
  return page;
}
/** Joins the room with `code` through the lobby UI and presses ready. */
export async function joinRoomUi(page, code, nick = 'Perf') {
  await page.fill('#nickname', nick);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.lobby().link === 'connected');
  await page.click('#lb-to-join');
  await page.fill('#lb-code', code);
  await page.click('#lb-join-go');
  await page.waitForFunction(() => window.koreez.lobby().screen === 'room');
}
export async function pageReady(page) {
  await page.evaluate(() => { const b = document.getElementById('lb-ready'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
}

/** A TCP proxy that delays every chunk by `delay` ms (+/- `jitter`) in each direction, keeping order. blackout(ms) drops all connections and refuses new ones for a while. */
import net from 'node:net';
export function delayProxy(targetPort, listenPort, { delay = 0, jitter = 0 } = {}) {
  const sockets = new Set();
  let blocked = false;
  // Only connections that carry Socket.IO (decided from the first request) are delayed; page and model downloads pass straight through.
  const srv = net.createServer((c) => {
    if (blocked) return c.destroy();
    const up = net.connect(targetPort, '127.0.0.1');
    sockets.add(c); sockets.add(up);
    c.on('close', () => sockets.delete(c)); up.on('close', () => sockets.delete(up));
    c.setNoDelay(true); up.setNoDelay(true);
    let slow = null; const last = { c: 0, up: 0 };
    const send = (dir, dst, buf) => {
      if (!slow) { dst.write(buf); return; }
      const now = Date.now();
      const at = Math.max(last[dir], now + Math.max(0, delay + (Math.random() * 2 - 1) * jitter));
      last[dir] = at;
      setTimeout(() => { if (!dst.destroyed) dst.write(buf); }, at - now);
    };
    c.on('data', (buf) => { if (slow === null) slow = delay > 0 && buf.includes('/socket.io/'); send('c', up, buf); });
    up.on('data', (buf) => send('up', c, buf));
    c.on('close', () => up.destroy()); up.on('close', () => c.destroy());
    c.on('error', () => up.destroy()); up.on('error', () => c.destroy());
  });
  srv.listen(listenPort, '127.0.0.1');
  return {
    url: `http://127.0.0.1:${listenPort}/`,
    blackout: async (ms) => { blocked = true; for (const s of sockets) s.destroy(); await sleep(ms); blocked = false; },
    close: () => { for (const s of sockets) s.destroy(); srv.close(); },
  };
}
