// Sustained-session stability: one rendered page cycles through Free-for-All rounds (with celebration, Play Again,
// mini-map open/close), Infection rounds (the page is converted, species change), reconnection and leaving /
// re-joining rooms, while memory is sampled at a regular interval: client JS heap (after a forced GC), WebGL
// resources, audio resources; server heap, RSS and rooms are read from the probe. Growth is judged from a
// least-squares slope over the cycle-end samples, not from one before/after pair.
//
//   node tools/performance/lifecycle.mjs [--minutes 12] [--sample 15] [--quality low] [--out lifecycle.json] [--port 3338]
import { launchChrome, openPage, startServer, makeRoom, bot, walk, until, sleep, bots, save, opts, r2, summarizeProbe } from './lib.mjs';

const o = opts({ minutes: 12, sample: 15, quality: 'low', out: 'lifecycle.json', port: 3338 });
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12', RESERVATION_MS: '30000' });
const browser = await launchChrome();
const page = await openPage(browser, server.url, { quality: o.quality });
await page.fill('#nickname', 'Soak'); await page.click('#play');
await page.waitForFunction(() => window.koreez.lobby().link === 'connected');

const snap = async (label) => {
  const c = await page.evaluate(async () => {
    window.gc?.(); await new Promise((r) => setTimeout(r, 50)); window.gc?.();
    const k = window.koreez, p = k.perf(), a = k.audio(), e = a.engine ?? {};
    return { heapMB: performance.memory.usedJSHeapSize / 1048576, geo: p.geometries, tex: p.textures, prog: p.programs, voices: e.voices ?? null, loops: e.loops ?? null, bufferMB: e.bufferMB ?? null, remotes: k.net().remotes.length, screen: k.lobby().screen, round: k.round().state };
  });
  const sv = server.probe(Date.now() - 1500).at(-1);
  const row = { t: Math.round((Date.now() - T0) / 1000), label, client: c, server: sv ? { rssMB: r2(sv.rssMB), heapMB: r2(sv.heapUsedMB), cpuPct: r2(sv.cpuPct) } : null };
  samples.push(row);
  console.log(`${row.t}s ${label}: heap ${r2(c.heapMB)} MB geo ${c.geo} tex ${c.tex} prog ${c.prog} voices ${c.voices} loops ${c.loops} buf ${c.bufferMB} | server rss ${row.server?.rssMB} heap ${row.server?.heapMB}`);
};
const samples = [], events = [];
const T0 = Date.now();
const ev = (m) => { events.push([Math.round((Date.now() - T0) / 1000), m]); };
const joinByCode = async (code) => {
  await page.waitForSelector('#lb-to-join', { state: 'visible', timeout: 15000 });
  await page.click('#lb-to-join');
  await page.fill('#lb-code', code); await page.click('#lb-join-go');
  await page.waitForFunction(() => window.koreez.lobby().screen === 'room', null, { timeout: 10000 });
  await page.evaluate(() => { const b = document.getElementById('lb-ready'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
};
const waitRound = (s, ms = 30000) => page.waitForFunction((s) => window.koreez.round().state === s, s, { timeout: ms }).then(() => true, () => false);
const leave = async () => { await page.click('#rs-leave').catch(() => {}); await sleep(800); await page.waitForFunction(() => window.koreez.lobby().screen !== 'room' || !window.koreez.round().state, null, { timeout: 8000 }).catch(() => {}); };
const timer = setInterval(() => snap('timer').catch(() => {}), o.sample * 1000);
let cycle = 0;
await snap('start');
while (Date.now() - T0 < o.minutes * 60000) {
  cycle++;
  // ---- Free-for-All: round, celebration, Play Again, round, results
  try {
    const bs = await makeRoom(server.url, 'free-for-all', 5, { seconds: 20 });
    await joinByCode(bs[0].room.code);
    for (const b of bs) await b.req('room:ready', true);
    await bs[0].req('room:start', {});
    for (let r = 1; r <= 2; r++) {
      if (!(await waitRound('active', 30000))) throw new Error('round did not start');
      ev(`cycle ${cycle}: FFA round ${r} active`);
      const stop = walk(bs, { center: [-30, -20] });
      await page.evaluate(() => { window.koreez.teleport(-20, -18, Math.PI); });
      await page.keyboard.down('KeyW');
      await sleep(3000);
      await page.evaluate(() => window.koreez.minimapOpen()); await sleep(800); await page.evaluate(() => window.koreez.minimapClose());
      await page.evaluate(() => { window.koreez.swing(); window.koreez.special?.(); });
      await page.keyboard.up('KeyW');
      if (!(await waitRound('results', 40000))) throw new Error('no results');
      stop();
      await sleep(1500); // the celebration is playing
      ev(`cycle ${cycle}: FFA round ${r} results, celebration=${JSON.stringify(await page.evaluate(() => { const c = window.koreez.celebration(); return { active: c.active, figures: c.stage?.figures, particles: c.stage?.particles }; }))}`);
      await sleep(2500);
      if (r === 1) { const rm = await bs[0].req('round:rematch'); if (!rm.ok) ev(`rematch refused ${JSON.stringify(rm)}`); }
    }
    await leave();
    bs.forEach((b) => b.close());
  } catch (e) { ev(`cycle ${cycle}: FFA step failed: ${e.message}`); for (const b of [...bots]) b.close(); await page.reload(); await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 120000 }); await page.fill('#nickname', 'Soak'); await page.click('#play'); await page.waitForFunction(() => window.koreez.lobby().link === 'connected'); }
  await snap(`cycle ${cycle} after FFA`);
  // ---- Infection: the zombie bot converts the page (species change), results, leave
  try {
    const bs = await makeRoom(server.url, 'infection', 4, { seconds: 20 });
    await joinByCode(bs[0].room.code);
    for (const b of bs) await b.req('room:ready', true);
    await bs[0].req('room:start', {});
    if (!(await waitRound('active', 30000))) throw new Error('infection round did not start');
    const z = bs.find((b) => b.role() === 'zombies');
    const me = await page.evaluate(() => window.koreez.teams().team);
    if (z && me === 'aliens') {
      const p = await page.evaluate(() => window.koreez.player());
      z.move(p.x ?? p.position?.x ?? 0, (p.z ?? p.position?.z ?? 0) + 1.3, Math.PI);
      await sleep(400); z.swing(); await sleep(1500);
    }
    ev(`cycle ${cycle}: infection page team after tag = ${await page.evaluate(() => window.koreez.teams().team)}`);
    await waitRound('results', 40000);
    await sleep(3500);
    await leave();
    bs.forEach((b) => b.close());
  } catch (e) { ev(`cycle ${cycle}: infection step failed: ${e.message}`); for (const b of [...bots]) b.close(); await page.reload(); await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 120000 }); await page.fill('#nickname', 'Soak'); await page.click('#play'); await page.waitForFunction(() => window.koreez.lobby().link === 'connected'); }
  await snap(`cycle ${cycle} after Infection`);
  // ---- reconnection inside a round
  try {
    const bs = await makeRoom(server.url, 'free-for-all', 3, { seconds: 20 });
    await joinByCode(bs[0].room.code);
    for (const b of bs) await b.req('room:ready', true);
    await bs[0].req('room:start', {});
    await waitRound('active', 30000);
    await page.evaluate(() => window.koreez.netDrop());
    await page.waitForFunction(() => window.koreez.net().status === 'connected', null, { timeout: 30000 });
    ev(`cycle ${cycle}: reconnected, round ${await page.evaluate(() => window.koreez.round().state)}`);
    await waitRound('results', 40000); await sleep(2500);
    await leave();
    bs.forEach((b) => b.close());
  } catch (e) { ev(`cycle ${cycle}: reconnect step failed: ${e.message}`); for (const b of [...bots]) b.close(); }
  await snap(`cycle ${cycle} end`);
}
clearInterval(timer);
// slope of the cycle-end samples (least squares, per cycle)
const slope = (pts) => { const n = pts.length; if (n < 3) return null; const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n; const num = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0), den = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0); return den ? r2(num / den) : null; };
const ends = samples.filter((s) => /end$/.test(s.label));
const k = (f) => ends.map((s, i) => [i, f(s)]).filter((p) => p[1] != null);
const analysis = {
  cycles: cycle, cycleEndSamples: ends.length,
  slopePerCycle: { clientHeapMB: slope(k((s) => s.client.heapMB)), geometries: slope(k((s) => s.client.geo)), textures: slope(k((s) => s.client.tex)), programs: slope(k((s) => s.client.prog)), audioVoices: slope(k((s) => s.client.voices)), audioLoops: slope(k((s) => s.client.loops)), audioBufferMB: slope(k((s) => s.client.bufferMB)), serverRssMB: slope(k((s) => s.server?.rssMB)), serverHeapMB: slope(k((s) => s.server?.heapMB)) },
  first: ends[0], last: ends.at(-1),
  serverProbe: summarizeProbe(server.probe(T0)),
};
console.log(JSON.stringify(analysis.slopePerCycle));
save(o.out, { options: o, minutes: o.minutes, samples, events, analysis });
for (const b of [...bots]) b.close();
await browser.close(); server.stop(); process.exit(0);
