// Phase 3.17 performance measurements for Infection (not a pass/fail suite; it prints numbers).
//
//   node tools/tests/infection-perf.mjs <production url> <server pid> [--bots 15]
//
// Needs a production server started with SOLO_TESTING=1 (short rounds) and MAX_POWERUPS=0 (quiet town).
// `<server pid>` is the process id of that server; its CPU time is read from the OS.
//
// Part 1 (server): N raw bots walk in circles for 20 s in a Free-for-All room and then in an Infection room,
//   reporting server CPU (% of one core), messages and bytes received per bot per second, by event.
// Part 2 (conversion): the zombie infects every alien one after the other; reports the time from the swing
//   to the `player:converted` message.
// Part 3 (client): one rendered page is the last player of an Infection room full of walking bots. Reports
//   frame time, draw calls, geometries/textures, audio voices, mini-map redraws and heap, and repeats rounds
//   (infect everybody, Play Again) to show that nothing accumulates between rounds.
import { execFileSync } from 'node:child_process';
import { io } from 'socket.io-client';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const bots = Number(args.includes('--bots') ? args.splice(args.indexOf('--bots'), 2)[1] : 15);
const base = args[0] ?? 'http://localhost:3311/';
const pid = Number(args[1]);
if (!pid) throw new Error('usage: infection-perf.mjs <url> <server pid> [--bots n]');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => Math.random().toString(36).slice(2, 8);
const cpuSeconds = () => Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).TotalProcessorTime.TotalSeconds`]).toString().trim());
const ALIEN = (color) => ({ species: 'alien', color, hat: 'none', hair: 'none', glasses: 'none', beard: 'none', mustache: 'none', outfit: 'tshirt', shoes: 'sneakers', accessory: 'none', gloves: 'none', pants: 'jeans' });

const all = new Set();
function bot(name) {
  return new Promise((resolve, reject) => {
    const look = ALIEN('golden');
    const s = io(base, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'pf' + rand(), look, looks: [look, { ...look, species: 'zombie' }] } });
    const c = { s, name, room: null, init: null, seq: 0, swings: 0, counts: new Map(), bytes: new Map(), t: 0 };
    all.add(c);
    s.onAny((ev, msg) => {
      c.counts.set(ev, (c.counts.get(ev) ?? 0) + 1);
      c.bytes.set(ev, (c.bytes.get(ev) ?? 0) + JSON.stringify(msg ?? '').length);
    });
    s.on('room:state', (r) => (c.room = r));
    s.on('world:init', (m) => { c.init = m; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', reject);
    s.once('room:state', () => resolve(c));
    c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false }));
    c.role = () => c.room?.members.find((m) => m.id === c.room.you)?.team ?? null;
    c.move = (x, z, yaw) => s.emit('player:move', [++c.seq, x, 0, z, yaw, 0, 0, 0]);
    c.swing = () => s.emit('player:swing', ++c.swings);
  });
}
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(50); } return false; };

async function makeRoom(mode, n, extraNames = []) {
  const cs = [];
  for (let i = 0; i < n; i++) cs.push(await bot(`P${i}${rand().slice(0, 2)}`));
  const r = await cs[0].req('room:create', { mode, roundSeconds: 180, maxPlayers: 16 });
  if (!r.ok) throw new Error('create ' + JSON.stringify(r));
  await until(() => cs[0].room?.code);
  return cs;
}
async function joinAll(cs, ready = true) {
  for (const c of cs.slice(1)) { await c.req('room:join', cs[0].room.code); await until(() => c.room?.code, 3000); }
  if (ready) for (const c of cs) await c.req('room:ready', true);
}
async function start(cs) {
  const r = await cs[0].req('room:start', {});
  if (!r.ok) throw new Error('start ' + JSON.stringify(r));
  if (!(await until(() => cs.every((c) => c.room?.round?.state === 'active' && c.init?.you), 12000))) throw new Error('round did not start');
}
/** Bots walk in circles at ~15 Hz (about what the client sends). */
function walk(cs, skip = new Set()) {
  const t0 = Date.now();
  const h = setInterval(() => {
    const t = (Date.now() - t0) / 1000;
    cs.forEach((c, i) => {
      if (skip.has(c)) return;
      const a = t * 0.5 + i * 0.7, R = 10 + (i % 5) * 6;
      c.move(Math.cos(a) * R - 30, Math.sin(a) * R - 20, a);
    });
  }, 66);
  return () => clearInterval(h);
}
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function serverLoad(mode, n) {
  const cs = await makeRoom(mode, n);
  await joinAll(cs);
  await start(cs);
  const stop = walk(cs);
  await sleep(2000);
  for (const c of cs) { c.counts.clear(); c.bytes.clear(); }
  const c0 = cpuSeconds(), t0 = Date.now();
  await sleep(20000);
  const cpu = ((cpuSeconds() - c0) / ((Date.now() - t0) / 1000)) * 100;
  const dt = (Date.now() - t0) / 1000;
  const b = cs[cs.length - 1];
  const rate = [...b.counts].map(([ev, k]) => `${ev} ${(k / dt).toFixed(1)}/s ${((b.bytes.get(ev) ?? 0) / dt / 1024).toFixed(1)} KB/s`).sort();
  stop();
  console.log(`\n[server] ${mode} with ${n} walking players: server CPU ${cpu.toFixed(1)} % of one core`);
  console.log('  one bot receives: ' + rate.join('; '));
  for (const c of cs) c.s.disconnect();
  all.clear();
  await sleep(500);
  return cs;
}

async function conversions(n) {
  const cs = await makeRoom('infection', n);
  await joinAll(cs);
  await start(cs);
  const z = cs.find((c) => c.role() === 'zombies');
  const aliens = cs.filter((c) => c !== z);
  const times = [];
  const ids = new Map(cs.map((c) => [c, c.init.you.id]));
  const c0 = cpuSeconds();
  for (const a of aliens) {
    z.move(60, 60, 0);
    a.move(60, 61.3, Math.PI);
    await sleep(160);
    const t0 = performance.now();
    let got = null;
    const h = (m) => { if (m[0] === ids.get(a)) got = performance.now(); };
    z.s.on('player:converted', h);
    z.swing();
    await until(() => got, 2500);
    z.s.off('player:converted', h);
    if (got) times.push(got - t0);
    await sleep(750);
  }
  const used = cpuSeconds() - c0;
  console.log(`\n[conversion] ${times.length}/${aliens.length} conversions; swing to player:converted (ping included): median ${median(times).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms; server CPU over the run ${used.toFixed(2)} s`);
  const end = cs[0].room?.round?.state;
  console.log(`  round state afterwards: ${end}`);
  for (const c of cs) c.s.disconnect();
  all.clear();
}

async function client(n) {
  const bs = await makeRoom('infection', n - 1);
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  p.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await p.goto(`${base}?quality=low`);
  await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await p.fill('#nickname', 'Perf');
  await p.click('#play');
  await p.waitForFunction(() => window.koreez.lobby().link === 'connected');
  await p.click('#lb-to-join');
  await p.fill('#lb-code', bs[0].room.code);
  await p.click('#lb-join-go');
  await p.waitForFunction(() => window.koreez.lobby().screen === 'room');
  for (const c of bs.slice(1)) await c.req('room:join', bs[0].room.code);
  await p.evaluate(() => { const b = document.getElementById('lb-ready'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
  for (const c of bs) await c.req('room:ready', true);
  await sleep(300);
  const snap = () => p.evaluate(async () => {
    const k = window.koreez;
    const pf = k.perf();
    const au = k.audio();
    const mm = k.minimap();
    const heap = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null;
    return { frameMs: pf.frameMs, cpuMs: pf.cpuMs, maxFrameMs: pf.maxFrameMs, draws: pf.drawCalls, tris: pf.triangles, geo: pf.geometries, tex: pf.textures, prog: pf.programs, voices: au.engine.voices, loops: au.engine.loops, started: au.engine.started ?? null, buffers: au.engine.bufferMB, heap, redraws: mm.draws, remotes: k.net().remotes.length };
  });
  const rounds = [];
  for (let round = 1; round <= 4; round++) {
    // Start (the page presses ready through the lobby button when it is there; the host starts).
    await p.evaluate(() => { const b = document.getElementById('lb-ready'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
    const r = await bs[0].req('room:start', {});
    if (!r.ok) { console.log('start refused', JSON.stringify(r)); break; }
    await p.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 20000 }).catch(() => {});
    const skip = new Set();
    const stop = walk(bs, skip);
    await sleep(6000);
    const before = await snap();
    const zb = bs.find((c) => c.role() === 'zombies');
    skip.add(zb);
    let done = 0;
    const t0 = Date.now();
    for (const a of bs.filter((c) => c !== zb)) {
      skip.add(a);
      zb.move(70, 70, 0);
      a.move(70, 71.3, Math.PI);
      await sleep(250);
      const id = a.init.you.id;
      let got = false;
      const h = (m) => { if (m[0] === id) got = true; };
      zb.s.on('player:converted', h);
      zb.swing();
      await until(() => got, 2000);
      zb.s.off('player:converted', h);
      if (got) done++;
      await sleep(700);
      if (done >= 6) break;
    }
    stop();
    await sleep(2500);
    const after = await snap();
    rounds.push({ round, done, before, after, ms: Date.now() - t0 });
    console.log(`\n[client] round ${round}: ${done} conversions in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    console.log('  before:', JSON.stringify(before));
    console.log('  after: ', JSON.stringify(after));
    // End the round (host) and return to the lobby, then start again.
    await bs[0].req('round:end', {});
    await sleep(800);
    await bs[0].req('room:end', {});
    await sleep(2500);
    for (const c of bs) await c.req('room:ready', true);
  }
  await b.close();
  for (const c of bs) c.s.disconnect();
  all.clear();
  console.log('\n[client] growth between round 1 and the last round (after): ' + (rounds.length > 1 ? JSON.stringify(Object.fromEntries(['geo', 'tex', 'prog', 'voices', 'loops', 'buffers', 'heap'].map((k) => [k, +(rounds.at(-1).after[k] - rounds[0].after[k]).toFixed(2)]))) : 'n/a'));
}

if (!process.env.CLIENT_ONLY) await serverLoad('free-for-all', bots + 1);
if (!process.env.CLIENT_ONLY) await serverLoad('infection', bots + 1);
if (!process.env.CLIENT_ONLY) await conversions(bots + 1);
await client(bots + 1);
for (const c of all) c.s.disconnect();
process.exit(0);
