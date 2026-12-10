// Special scenarios on the rendered page (16 players, one measured page):
//   J  Infection with repeated conversions near the page (frame cost while characters change species)
//   K  the victory celebration (6 animated characters + confetti) at the end of a round
//   node tools/performance/special.mjs [--quality low,medium] [--out special.json] [--port 3341]
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, save, opts } from './lib.mjs';
import { INSTALL, summarize } from './client.mjs';
import { HD5450_MODEL, installGpuModel, setGpuModel } from './gpu-model.mjs';

// Phase 3.18.2A: --emulate hd5450 runs it under the EMULATED weak-GPU cost model (gpu-model.mjs), on from page load.
const o = opts({ quality: 'low,medium', out: 'special.json', port: 3341, players: 16, emulate: '' });
const EMULATE = o.emulate === 'hd5450' ? HD5450_MODEL : null;
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();
const rec = (page, ms) => page.evaluate(async (ms) => { const p = window.__pf; p.dts = []; p.longTasks = []; p.samples = []; p.renderMs = []; p.gpuMs = []; p.on = true; await new Promise((r) => setTimeout(r, ms)); p.on = false; return { dts: p.dts, longTasks: p.longTasks, samples: p.samples, renderMs: p.renderMs, gpuMs: p.gpuMs, gpu: p.gpu }; }, ms);
const open = async (quality) => { const p = await openPage(browser, server.url, { quality }); if (EMULATE) { await installGpuModel(p); await setGpuModel(p, EMULATE); } return p; };
const out = { rows: [], emulated: EMULATE?.name ?? null };
for (const quality of o.quality.split(',')) {
  // ---------------- J: Infection conversions
  {
    const bs = await makeRoom(server.url, 'infection', o.players - 1, { seconds: 180 });
    const page = await open(quality);
    await joinRoomUi(page, bs[0].room.code); await pageReady(page);
    await until(() => bs.every((b) => b.room?.members.length === o.players), 5000);
    await bs[0].req('room:start', {});
    await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
    await page.evaluate(INSTALL);
    const z = bs.find((b) => b.role() === 'zombies');
    const stop = walk(bs.filter((b) => b !== z), { center: [-30, -20] });
    await page.evaluate(() => { window.koreez.teleport(-26, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); });
    await sleep(6000);
    // control: the same Infection room, nobody converting
    { const r0 = summarize(await rec(page, 10000)); out.rows.push({ scenario: 'J0 infection, no conversions (control)', quality, players: o.players, ...r0 }); console.log('J0', quality, r0.fps, 'gpu', JSON.stringify(r0.gpuMs)); }
    // the zombie bot converts one alien every ~1.2 s right next to the page's character for 24 s
    let conv = 0; const convDone = [];
    const aliens = bs.filter((b) => b !== z);
    const t0 = Date.now(); let stopped = false;
    (async () => { let k = 0; while (!stopped && k < aliens.length) { const a = aliens[k++]; if (a.role() === 'zombies') continue; z.move(-26, 0, -19); a.move(-26, 0, -20.3, Math.PI); await sleep(250); z.swing(); await sleep(900); conv++; } })();
    const res = await rec(page, 14000);
    stopped = true; stop();
    const r = summarize(res);
    out.rows.push({ scenario: 'J infection conversions (page watches them)', quality, players: o.players, conversionsAttempted: conv, remotesRendered: await page.evaluate(() => window.koreez.net().remotes.length), ...r });
    console.log('J', quality, r.fps, r.frameMs, 'gpu', JSON.stringify(r.gpuMs), 'longest', r.frameMs.longest);
    for (const b of bs) b.close();
    await page.context().close(); await sleep(1500);
  }
  // ---------------- K: victory celebration
  {
    const bs = await makeRoom(server.url, 'free-for-all', o.players - 1, { seconds: 20 });
    const page = await open(quality);
    await joinRoomUi(page, bs[0].room.code); await pageReady(page);
    await until(() => bs.every((b) => b.room?.members.length === o.players), 5000);
    await bs[0].req('room:start', {});
    await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
    await page.evaluate(INSTALL);
    const stop = walk(bs.filter((b, i) => i > 2 || i === 0), { center: [-30, -20] });
    // scores, so that a podium exists: bot 1 knocks out bot 2 (and again), then the round runs out
    await sleep(1500);
    for (const b of [bs[1], bs[2]]) b.move(b.init.you.x, 0, b.init.you.z, 0);
    await sleep(200);
    for (let k = 0; k < 2; k++) { bs[2].move(70, 0, 70, 0); bs[1].move(70, 0, 71.5, 0); await sleep(300); bs[1].swing(); await sleep(3500); }
    await page.waitForFunction(() => window.koreez.round().state === 'results', null, { timeout: 40000 });
    stop();
    await sleep(600);
    const res = await rec(page, 5000);
    const ce = await page.evaluate(() => window.koreez.celebration());
    const r = summarize(res);
    out.rows.push({ scenario: 'K victory celebration (stage open, confetti)', quality, players: o.players, stage: { figures: ce.stage?.figures, particles: ce.stage?.particles, capacity: ce.stage?.capacity, open: ce.stage?.open, kind: ce.kind }, ...r });
    console.log('K', quality, JSON.stringify(ce.stage), r.fps, r.frameMs, 'gpu', JSON.stringify(r.gpuMs));
    for (const b of bs) b.close();
    await page.context().close(); await sleep(1500);
  }
}
save(o.out, out);
for (const b of [...bots]) b.close(); await browser.close(); server.stop(); process.exit(0);
