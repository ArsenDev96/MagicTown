// Audio performance: voice counts, culling/limiting, synthesis cost and CPU effect of audio in a 16-player room,
// a worst-case burst of simultaneous sounds, and a comparison of frame CPU time with audio muted and unmuted.
// Web Audio node counts cannot be read from the page; the engine's own voice/loop counters and buffer sizes are
// reported (an upper bound on live nodes: a voice is a small fixed graph).
//
//   node tools/performance/audio-perf.mjs [--players 16] [--seconds 20] [--out audio.json] [--port 3339]
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, save, opts, r2 } from './lib.mjs';
import { INSTALL } from './client.mjs';

const o = opts({ players: 16, seconds: 20, out: 'audio.json', port: 3339 });
const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();
const bs = await makeRoom(server.url, 'free-for-all', o.players - 1, { seconds: 300 });
const page = await openPage(browser, server.url, { quality: 'low' });
await joinRoomUi(page, bs[0].room.code); await pageReady(page);
await until(() => bs.every((b) => b.room?.members.length === o.players), 5000);
await bs[0].req('room:start', {});
await page.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
await page.mouse.click(600, 400).catch(() => {});
await page.evaluate(INSTALL);
const stop = walk(bs, { center: [-24, -18], speedScale: 1.4 });
await page.evaluate(() => window.koreez.teleport(-22, -18, Math.PI));
const A = () => page.evaluate(() => { const a = window.koreez.audio(), e = a.engine; const { state, voices, loops, started, finished, culled, limited, stolen, dropped, notReady, peakVoices, renderMs, bufferMB, buffers, contextState } = e; return { state, contextState, voices, loops, started, finished, culled, limited, stolen, dropped, notReady, peakVoices, renderMs, bufferMB, buffers, steps: a.steps, remotesTracked: a.remotesTracked }; });
const res = { engineAtStart: await A() };
await sleep(3000);

// 1. sixteen nearby walking players, the local player walking too
const b0 = await A();
await page.keyboard.down('KeyW');
const fr = []; const t = setInterval(async () => { fr.push((await A()).voices); }, 500);
await sleep(o.seconds * 1000);
clearInterval(t); await page.keyboard.up('KeyW');
const b1 = await A();
res.nearbyWalking = { seconds: o.seconds, playersNearby: o.players, startedPerSec: r2((b1.started - b0.started) / o.seconds), culledPerSec: r2((b1.culled - b0.culled) / o.seconds), limitedPerSec: r2((b1.limited - b0.limited) / o.seconds), stolen: b1.stolen - b0.stolen, peakVoices: b1.peakVoices, voicesSampled: { max: Math.max(...fr), median: fr.sort((a, b) => a - b)[Math.floor(fr.length / 2)] }, synthesisMsPerSec: r2((b1.renderMs - b0.renderMs) / o.seconds), steps: b1.steps, remotesTracked: b1.remotesTracked, note: 'peakVoices is the engine\'s high-water mark since the page started; the engine caps effects at 24 voices' };

// 2. worst case: every effect at once, three times, plus the victory sounds
const names = ['jump', 'land', 'swing', 'flame-puff', 'ko-bonk', 'ko-score', 'pickup-speed', 'pickup-shield', 'powerup-end', 'toss', 'snow-hit', 'pulse', 'swipe', 'teleport-out', 'teleport-in', 'stomp', 'special-ready', 'convert', 'round-victory', 'win-alien', 'win-zombie', 'win-draw', 'award-reveal', 'round-end'];
const c0 = await A();
const burst = await page.evaluate(async (names) => { let ok = 0, n = 0; const t0 = performance.now(); for (let rep = 0; rep < 3; rep++) for (const id of names) { n++; if (window.koreez.playSound(id)) ok++; } return { requested: n, started: ok, ms: performance.now() - t0 }; }, names);
await sleep(300);
const c1 = await A();
res.burst = { ...burst, peakVoices: c1.peakVoices, voicesRightAfter: c1.voices, culled: c1.culled - c0.culled, limited: c1.limited - c0.limited, stolen: c1.stolen - c0.stolen, synthesisMs: r2(c1.renderMs - c0.renderMs), callMs: r2(burst.ms), cap: 24 };
await sleep(4000);
res.afterBurst = { voices: (await A()).voices, loops: (await A()).loops, bufferMB: (await A()).bufferMB };

// 3. frame CPU cost with audio muted vs unmuted (same activity)
const cpu = async (ms) => page.evaluate(async (ms) => { const s = []; const end = performance.now() + ms; while (performance.now() < end) { s.push(window.koreez.perf().cpuMs); await new Promise((r) => setTimeout(r, 250)); } return s.reduce((a, b) => a + b, 0) / s.length; }, ms);
await page.keyboard.down('KeyW');
await page.evaluate(() => window.koreez.setAudio({ muted: false })); const on = await cpu(10000);
await page.evaluate(() => window.koreez.setAudio({ muted: true })); const off = await cpu(10000);
await page.evaluate(() => window.koreez.setAudio({ muted: false }));
await page.keyboard.up('KeyW');
res.frameCpuMs = { audioOn: r2(on), audioMuted: r2(off), difference: r2(on - off), note: 'main-thread time per frame (simulation + render submission); muting stops sound scheduling but the engine still tracks voices' };
res.persistent = (await A());
console.log(JSON.stringify(res, null, 1));
save(o.out, { options: o, ...res });
stop(); for (const b of bots) b.close();
await browser.close(); server.stop(); process.exit(0);
