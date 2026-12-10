// Network efficiency (bandwidth by phase) and behaviour under controlled network conditions.
//   node tools/performance/net.mjs [--part bandwidth|conditions|both] [--seconds 10] [--out net.json]
// Bandwidth: 16 simulated clients in one room, per phase, payload bytes as JSON length of the socket.io events
// (no framing, no WebSocket headers; the real wire is a little larger) and per-second peaks.
// Conditions: a TCP proxy adds one-way delay/jitter or drops connections between a rendered page / bots and the
// server (CDP network emulation does not affect WebSockets, so it is not used here).
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, bot, startRound, walk, netTotals, clearCounts, delayProxy, until, sleep, bots, save, opts, pct, mean, r2 } from './lib.mjs';
import { INSTALL } from './client.mjs';

const o = opts({ cond: -1, part: 'both', seconds: 10, out: 'net.json', port: 3337 });
const out = { options: o };
process.on('uncaughtException', (e) => console.error('[uncaught, ignored]', e.message)); // bots whose connection the proxy dropped on purpose

// -------------------------------------------------------------------------------------- bandwidth
async function bandwidth() {
  const server = await startServer(o.port, { MAX_POWERUPS: '12' });
  const res = {};
  const peak = (cs, from) => { let mx = 0; for (const c of cs) for (const [sec, b] of Object.entries(c.__sec ?? {})) if (+sec >= from) mx = Math.max(mx, b); return r2(mx / 1024); };
  const track = (cs) => cs.forEach((c) => { c.__sec = {}; c.s.onAny((ev, ...m) => { const k = Math.floor(Date.now() / 1000); c.__sec[k] = (c.__sec[k] ?? 0) + JSON.stringify(m).length; }); });
  const phase = async (name, cs, ms, work) => {
    clearCounts(cs); const from = Math.floor(Date.now() / 1000);
    const stop = work?.();
    await sleep(ms);
    stop?.();
    const t = netTotals(cs, ms / 1000);
    const top = (m) => Object.fromEntries(Object.entries(m.byEvent).sort((a, b) => b[1].kbPerClientPerSec - a[1].kbPerClientPerSec).slice(0, 5));
    res[name] = { seconds: ms / 1000, receivedPerClient: { msgsPerSec: t.receivedPerClient.msgsPerSec, kbPerSec: t.receivedPerClient.kbPerSec, peakKbInOneSecond: peak(cs, from), top: top(t.receivedPerClient) }, sentPerClient: { msgsPerSec: t.sentPerClient.msgsPerSec, kbPerSec: t.sentPerClient.kbPerSec }, serverOutKBps: t.serverOutTotalKBps, serverOutMsgsPerSec: t.serverOutMsgsPerSec };
    console.log(name, 'in', t.receivedPerClient.msgsPerSec, 'msg/s', t.receivedPerClient.kbPerSec, 'KB/s per client; peak', res[name].receivedPerClient.peakKbInOneSecond, 'KB in 1 s; out', t.sentPerClient.msgsPerSec, 'msg/s');
  };
  // -- Free-for-All, 16 players
  const cs = [];
  for (let i = 0; i < 16; i++) cs.push(await bot(server.url, 'N' + i));
  await cs[0].req('room:create', { mode: 'free-for-all', roundSeconds: 180, maxPlayers: 16 });
  await until(() => cs[0].room?.code);
  track(cs);
  await phase('lobby: 16 players joining and getting ready', cs, 1, null).catch(() => {});
  // joining/ready burst measured explicitly
  clearCounts(cs); const f0 = Date.now();
  for (const c of cs.slice(1)) { await c.req('room:join', cs[0].room.code); }
  for (const c of cs) await c.req('room:ready', true);
  for (const c of cs) await c.req('room:ready', false);
  for (const c of cs) await c.req('room:ready', true);
  await sleep(500);
  const lt = netTotals(cs, (Date.now() - f0) / 1000);
  res['lobby burst (15 joins + 48 ready toggles)'] = { receivedPerClientTotalKB: r2(Object.values(lt.receivedPerClient.byEvent).reduce((a, e) => a + e.kbPerClientPerSec * lt.seconds, 0)), byEvent: lt.receivedPerClient.byEvent };
  await startRound(cs);
  await phase('idle in the round (nobody moves: clients send nothing)', cs, o.seconds * 1000);
  await phase('everyone walking (15 Hz)', cs, o.seconds * 1000, () => walk(cs));
  await phase('walking + swings (a swing per bot every ~3 s)', cs, o.seconds * 1000, () => { const w = walk(cs); const h = setInterval(() => cs.forEach((c, i) => { if (Math.random() < 0.33) c.swing(); }), 1000); return () => { w(); clearInterval(h); }; });
  // results
  clearCounts(cs); const r0 = Date.now();
  await cs[0].req('round:end', {}); await sleep(1500);
  const rt = netTotals(cs, (Date.now() - r0) / 1000);
  res['round results (end of round)'] = { byEvent: Object.fromEntries(Object.entries(rt.receivedPerClient.byEvent).map(([k, v]) => [k, { count: r2(v.perClientPerSec * rt.seconds), avgBytes: v.avgBytes }])) };
  // reconnection: one client drops and comes back with the same session
  const victim = cs[5]; const sess = victim.session;
  await cs[0].req('round:rematch').catch(() => {});
  victim.s.disconnect();
  await sleep(500);
  const back = await bot(server.url, 'N5', sess);
  await sleep(2500); // (counts include everything since the connection opened)
  res['reconnection (what the returning client receives in 2.5 s)'] = { byEvent: Object.fromEntries([...back.counts].map(([k, v]) => [k, { count: v, bytes: back.bytes.get(k) }])) };
  for (const c of [...bots]) c.close();
  // -- Infection conversions (16 players): bytes caused by 15 conversions
  const ic = await makeRoom(server.url, 'infection', 16, { seconds: 180 });
  await startRound(ic);
  const z = ic.find((c) => c.role() === 'zombies'), aliens = ic.filter((c) => c !== z);
  clearCounts(ic); const c0 = Date.now(); let done = 0;
  for (const a of aliens) {
    z.move(70, 70 + done, 0); a.move(70, 71.3 + done, Math.PI);
    await sleep(250);
    let got = false; const id = a.init.you.id; const h = (m) => { if (m[0] === id) got = true; }; z.s.on('player:converted', h);
    z.swing(); await until(() => got, 2000); z.s.off('player:converted', h); if (got) done++;
    await sleep(500);
    if (done >= 8) break;
  }
  const ct = netTotals(ic, (Date.now() - c0) / 1000);
  res['infection: 8 conversions'] = { converted: done, byEvent: Object.fromEntries(Object.entries(ct.receivedPerClient.byEvent).filter(([k]) => /convert|infection|room:state|world/.test(k)).map(([k, v]) => [k, { count: r2(v.perClientPerSec * ct.seconds), avgBytes: v.avgBytes }])) };
  console.log('infection conversions', JSON.stringify(res['infection: 8 conversions']));
  for (const c of [...bots]) c.close();
  server.stop();
  out.bandwidth = res;
}

// -------------------------------------------------------------------------------------- conditions
async function conditions() {
  const server = await startServer(o.port + 1, { SOLO_TESTING: '1', MAX_POWERUPS: '0', RESERVATION_MS: '30000' }) // the default 30 s reconnect window;
  const browser = await launchChrome();
  const rows = [];
  const CONDS = [['local (no delay)', 0, 0], ['moderate: 60 ms one-way (120 ms RTT)', 60, 8], ['high: 150 ms one-way (300 ms RTT)', 150, 15], ['jitter: 60 ms +/- 50 ms', 60, 50]];
  let port = o.port + 10;
  for (const [ci, [name, delay, jitter]] of CONDS.entries()) {
    if (o.cond >= 0 && ci !== o.cond) continue;
    const proxy = delayProxy(o.port + 1, port++, { delay, jitter });
    const direct = await bot(server.url, 'Runner');
    // the runner joins through the proxy (so its messages are delayed like the page's)
    direct.close();
    const runner = await bot(proxy.url, 'Runner');
    const zed = await bot(proxy.url, 'Zed');
    const r = await runner.req('room:create', { mode: 'free-for-all', roundSeconds: 180, maxPlayers: 8 });
    await until(() => runner.room?.code);
    await zed.req('room:join', runner.room.code);
    const page = await openPage(browser, proxy.url, { quality: 'low' });
    await joinRoomUi(page, runner.room.code, 'Perf'); await pageReady(page);
    await runner.req('room:ready', true); await zed.req('room:ready', true);
    await until(() => runner.room?.members.length === 3, 5000);
    // RTT as an event acknowledgement (room:ready toggle round trip through the proxy)
    const rtt = [];
    for (let i = 0; i < 10; i++) { const t = performance.now(); await runner.req('room:ready', i % 2 === 0 ? false : true); rtt.push(performance.now() - t); await sleep(600); } // spaced: the server rate-limits lobby requests
    await runner.req('room:ready', true); await sleep(1500);
    const st = await runner.req('room:start', {});
    if (!st.ok) console.log('start refused', JSON.stringify(st), JSON.stringify(runner.room?.members.map((m) => [m.name, m.ready])));
    await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
    await until(() => runner.init?.you && zed.init?.you, 8000);
    await page.evaluate(INSTALL);
    // -- remote smoothness: the runner walks a straight line at 5 m/s sending 15 Hz; the page records where it draws him
    await page.evaluate(() => { window.koreez.teleport(-50, -18, Math.PI); window.__rs = []; window.__rec = false; const f = () => { if (window.__rec) { const r = window.koreez.net().remotes.find((x) => x.name.startsWith('Runner')); if (r) window.__rs.push([Date.now(), r.x, r.z]); } requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const x0 = -30, z0 = -30, speed = 5; let t0 = 0;
    const sendPath = (ms) => new Promise((res) => { const s = Date.now(); t0 = s; const h = setInterval(() => { const t = (Date.now() - s) / 1000; if (Date.now() - s > ms) { clearInterval(h); res(); return; } runner.send('player:move', [++runner.seq, +(x0 + speed * t).toFixed(2), 0, z0, 1.57, speed, 0, 0]); }, 66); });
    await page.evaluate(() => { window.__rec = true; });
    await sendPath(8000);
    await page.evaluate(() => { window.__rec = false; });
    const rs = await page.evaluate(() => window.__rs);
    const steps = [], lags = [];
    let stalls = 0;
    for (let i = 1; i < rs.length; i++) { const dt = rs[i][0] - rs[i - 1][0]; const d = Math.hypot(rs[i][1] - rs[i - 1][1], rs[i][2] - rs[i - 1][2]); steps.push(d); if (rs[i][0] - t0 > 1500 && d < 0.001 && dt > 0) stalls++; const trueT = (rs[i][1] - x0) / speed; lags.push((rs[i][0] - t0) / 1000 - trueT); }
    const lagsSteady = lags.slice(Math.floor(lags.length * 0.25));
    const stepSteady = steps.slice(Math.floor(steps.length * 0.25));
    const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
    // -- ability feedback: the page swings next to Zed; local animation vs the server's relay
    await runner.send('player:move', [++runner.seq, -80, 0, -80, 0, 0, 0, 0]);
    zed.move(-40, -18, 0); await sleep(600 + delay * 2);
    await page.evaluate(() => { window.koreez.teleport(-40, -19.3, 0); });
    await sleep(800 + delay * 2);
    const swung = []; const hh = () => swung.push(performance.now()); zed.s.on('player:swung', hh);
    const tClick = performance.now();
    const click = await page.evaluate(() => new Promise((res) => { const t = performance.now(); window.koreez.swing(); const f = () => { if (window.koreez.teams().state.swingTime > 0) res(performance.now() - t); else requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => res(null), 1500); }));
    await sleep(1500 + delay * 2); zed.s.off('player:swung', hh);
    const relay = swung.length ? swung[0] - tClick : null;
    // -- brief disconnection (2 s blackout)
    const st0 = await page.evaluate(() => ({ round: window.koreez.round().state, remotes: window.koreez.net().remotes.length }));
    const tB = Date.now();
    await page.evaluate(() => { window.__status = []; let last = ''; setInterval(() => { const s = window.koreez.net().status; if (s !== last) { window.__status.push([s, Date.now()]); last = s; } }, 20); });
    await proxy.blackout(2000);
    const recovered = await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.__status.some((x) => x[0] !== 'connected'), null, { timeout: 40000 }).then(() => true, () => false);
    const tRec = Date.now();
    const status = await page.evaluate(() => window.__status);
    const st1 = await page.evaluate(() => ({ round: window.koreez.round().state, remotes: window.koreez.net().remotes.length }));
    rows.push({
      condition: name, oneWayDelayMs: delay, jitterMs: jitter,
      eventAckMs: { median: r2(pct(rtt, 50)), p95: r2(pct(rtt, 95)), n: rtt.length },
      remoteMovement: { renderedFrames: rs.length, stepMeanM: r2(mean(stepSteady)), stepStdM: r2(sd(stepSteady)), stallFramesWhileMoving: stalls, renderLagSecondsMedian: r2(pct(lagsSteady, 50)), renderLagSecondsP95: r2(pct(lagsSteady, 95)), note: 'lag = how far behind the true path the remote is drawn (includes the game\'s own interpolation delay)' },
      abilityFeedback: { localSwingStartedMs: r2(click), serverRelayToOtherPlayerMs: r2(relay) },
      brief2sDisconnect: { recovered, secondsToConnectedAgain: recovered ? r2((tRec - tB) / 1000) : null, statuses: status.map((x) => x[0]).join('>'), roundBefore: st0.round, roundAfter: st1.round, remotesBefore: st0.remotes, remotesAfter: st1.remotes },
    });
    console.log(name, JSON.stringify(rows.at(-1)).slice(0, 700));
    save(o.out.replace('.json', `-${ci}.json`), rows.at(-1));
    runner.close(); zed.close();
    await page.context().close(); proxy.close();
    await sleep(500);
  }
  out.conditions = rows;
  await browser.close(); server.stop();
}

if (o.part !== 'conditions') await bandwidth();
if (o.part !== 'bandwidth') await conditions();
save(o.out, out);
process.exit(0);
