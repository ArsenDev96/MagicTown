// Phase 3.16.6 regression: movement audio (footsteps) in the real game.
//
//   node tools/tests/movement-audio.mjs [baseUrl]
//
// baseUrl defaults to http://localhost:5173/ (dev server) or pass the production server's URL.
// Needs SOLO_TESTING=1 (quick play). The pure timing is tested exactly in footsteps.mjs; this suite
// checks the sounds themselves (levels, spectrum, species, surfaces, variants), how the page uses
// them (species, surface, cadence, local and remote, distance, voice limits, many players, volume
// and mute, frame rates, lag, walls, air, phone) and the soundboard. Whether it sounds *nice* can only be
// judged by listening: open the game with ?soundboard (see tools/tests/README.md).
//
// Reference numbers of the Phase 3.11 footsteps (build 5ee342d, measured with the same analysis,
// src/audio/analysis.ts): 42–70 % of the energy of the asphalt, grass, gravel and snow steps was below
// 120 Hz (not reproduced by phone or laptop speakers), 15–22 % between 200 Hz and 6 kHz, centroid 374–755 Hz;
// level 0.32–0.34 × 0.7 when walking: about -28.5 dBFS RMS at play gain.
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const base = args[0] ?? 'http://localhost:5173/';
const serverUrl = args[1] ?? (base.includes(':5173') ? 'http://127.0.0.1:3001' : base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const info = (name, extra) => console.log(`INFO  [${section}] ${name}  ${extra}`);
const head = (n) => {
  section = n;
  console.log(`\n--- ${n}`);
};
const errors = [];
const browsers = [];
const loaded = (p) => p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
async function open(label, { init = null, viewport = { width: 1280, height: 720 }, mobile = false, query = '' } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage();
  if (init) await p.addInitScript(init);
  p.label = label;
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) { errors.push(`${label}: ${m.text()}`); console.error('[console]', label, m.text()); } });
  const sep = base.includes('?') ? '&' : '?';
  await p.goto(`${base}${sep}quality=low&env=classic&evening=0&quickplay${query}`);
  await loaded(p);
  return p;
}
async function enter(p, name) {
  await p.fill('#nickname', name);
  await p.click('#play');
  await p.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you && window.koreez.welcome().playing, null, { timeout: 30000 });
  await p.waitForFunction(() => { const a = window.koreez.audio(); return a.engine.state === 'running' && a.engine.buffers >= 10; }, null, { timeout: 90000 }).catch(() => {});
  await sleep(400);
}
const au = (p) => p.evaluate(() => window.koreez.audio());
const stand = (p, x, z, yaw = 0, y) => p.evaluate(([x, z, yaw, y]) => {
  const k = window.koreez;
  k.teleport(x, z, yaw, y ?? undefined);
  const c = k.camera; c.yaw = c.targetYaw = yaw - Math.PI; c.pitch = c.targetPitch = 0.25; c.distance = c.targetDistance = 4; c.snap();
}, [x, z, yaw, y ?? null]).then(() => sleep(350));
const capture = async (p) => {
  if (!(await p.evaluate(() => !!document.pointerLockElement))) {
    await p.click('#esc-resume').catch(() => {});
    await p.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 3000 }).catch(() => {});
    await sleep(300);
  }
};
const hold = async (p, keys, ms) => {
  for (const k of keys) await p.keyboard.down(k);
  await sleep(ms);
  for (const k of [...keys].reverse()) await p.keyboard.up(k);
};
const steps = (p) => p.evaluate(() => { const s = window.koreez.audio().steps; return { n: s.asphalt + s.grass + s.gravel + s.snow + s.roof, ...s }; });
const recentSteps = (p, since) => p.evaluate((since) => window.koreez.audio().recent.filter((r) => r.id.startsWith('step-') && r.t >= since), since);
const now = (p) => p.evaluate(() => performance.now());
const median = (l) => [...l].sort((p, q) => p - q)[Math.floor(l.length / 2)];
const ZOMBIE_SAVE = () => localStorage.setItem('koreez-town.look', JSON.stringify({ v: 2, species: 'zombie', looks: {} }));
const SURFACES = ['asphalt', 'grass', 'gravel', 'snow', 'roof'];
const SPECIES = ['alien', 'zombie'];

// =============================================================================================
head('1 the rendered footsteps: level, spectrum, species, surfaces, variants');
const A = await open('Alien');
const B = await open('Zombie', { init: ZOMBIE_SAVE });
await enter(A, 'Anna');
await enter(B, 'Zed');
{
  const an = {};
  for (const sp of SPECIES) for (const su of SURFACES) an[`${sp}-${su}`] = await A.evaluate((id) => window.koreez.analyzeSound(id), `step-${sp}-${su}`);
  const levels = await A.evaluate(() => window.koreez.audioLevels());
  const all = Object.entries(an);
  check('all ten step sounds exist (2 species × 5 surfaces), four variants each', all.length === 10 && all.every(([, v]) => v.variants === 4));
  check('no energy to speak of under 120 Hz (≤ 2 %; the Phase 3.11 steps had 42–70 %)', all.every(([, v]) => v.bands.below120 <= 0.02), JSON.stringify(all.map(([k, v]) => [k, +v.bands.below120.toFixed(3)])));
  check('at least 70 % of the energy is between 200 Hz and 6 kHz, where phone and laptop speakers play (was 15–22 %)', all.every(([, v]) => v.bands.from200to6k >= 0.7), JSON.stringify(all.map(([k, v]) => [k, +v.bands.from200to6k.toFixed(2)])));
  check('the audible length is short and natural: 90–350 ms to -30 dB', all.every(([, v]) => v.decay30Ms >= 90 && v.decay30Ms <= 350), JSON.stringify(all.map(([k, v]) => [k, v.decay30Ms])));
  check('no harsh clicks: little energy above 6 kHz (≤ 3 %)', all.every(([, v]) => v.bands.above6k <= 0.03));
  check('walking level: -23 to -18 dBFS RMS at play gain (Phase 3.11: -28.5), peak below -8 dBFS', SPECIES.every((sp) => SURFACES.every((su) => { const l = levels[`step-${sp}-${su}`]; return l.rmsDb >= -23 && l.rmsDb <= -18 && l.peakDb <= -8; })), JSON.stringify(Object.fromEntries(Object.entries(levels).filter(([k]) => k.startsWith('step-')).map(([k, v]) => [k, [v.peakDb, v.rmsDb]]))));
  check('the strongest sprint step (×1.14, +10 % random volume, light pitch-up) peaks below -6 dBFS: no clipping or limiter pumping', Math.max(...Object.entries(levels).filter(([k]) => k.startsWith('step-')).map(([, v]) => v.peakDb)) + 20 * Math.log10(1.14 * 1.1) < -6);
  check('alien and zombie are clearly different: the zombie is lower (centroid ≥ 20 % lower) and heavier (decay ≥ 30 % longer) on every surface', SURFACES.every((su) => an[`zombie-${su}`].centroidHz <= an[`alien-${su}`].centroidHz * 0.8 && an[`zombie-${su}`].decay30Ms >= an[`alien-${su}`].decay30Ms * 1.3), JSON.stringify(SURFACES.map((su) => [su, an[`alien-${su}`].centroidHz, an[`zombie-${su}`].centroidHz, an[`alien-${su}`].decay30Ms, an[`zombie-${su}`].decay30Ms])));
  check('the zombie still sounds like a footstep: its energy is mostly 200 Hz and up (≥ 70 %), not a boom', SURFACES.every((su) => an[`zombie-${su}`].bands.from200to6k >= 0.7));
  for (const sp of SPECIES) {
    const cs = SURFACES.map((su) => an[`${sp}-${su}`].centroidHz);
    let apart = 0, pairs = 0;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) { pairs++; if (Math.abs(cs[i] - cs[j]) / Math.max(cs[i], cs[j]) >= 0.04 || Math.abs(an[`${sp}-${SURFACES[i]}`].decay30Ms - an[`${sp}-${SURFACES[j]}`].decay30Ms) >= 10) apart++; }
    check(`${sp}: the five surfaces differ in brightness or length (≥ 9 of 10 pairs)`, apart >= 9, `${apart}/${pairs} · ${JSON.stringify(cs)}`);
  }
  check('the four variants of every step are different waveforms (largest correlation between two ≤ 0.85) and differ in level', all.every(([, v]) => v.maxVariantCorrelation <= 0.85 && v.variantSpreadDb >= 0.1), JSON.stringify(all.map(([k, v]) => [k, v.maxVariantCorrelation, v.variantSpreadDb])));
}

head('2 level against the music (default settings)');
{
  // Level the player hears: sound RMS at play gain × sfx channel (0.75² = 0.5625); the music loop's RMS × its channel (0.3² = 0.09).
  await A.waitForFunction(() => window.koreez.audio().music.playing && window.koreez.musicLevel().rmsDb > -90, null, { timeout: 60000 }).catch(() => {});
  const m = await A.evaluate(() => window.koreez.musicLevel());
  const levels = await A.evaluate(() => window.koreez.audioLevels());
  const ch = (await au(A)).engine.channels;
  const stepRms = levels['step-alien-asphalt'].rmsDb + 20 * Math.log10(ch.sfx * ch.master / ch.master);
  const musicRms = m.rmsDb + 20 * Math.log10(ch.music);
  info('levels at the default settings', `step ${stepRms.toFixed(1)} dBFS RMS · music ${musicRms.toFixed(1)} dBFS RMS · channels ${JSON.stringify(ch)}`);
  check('a walking step is at least 12 dB above the music\'s average level (Phase 3.11: about 4 dB)', stepRms - musicRms >= 12, `${(stepRms - musicRms).toFixed(1)} dB`);
}

head('3 footsteps in the game: species, surface, local and remote');
await stand(B, -60, -40, 0);
await stand(A, 0, 12, 0);
await capture(A);
{
  const t0 = await now(A);
  await hold(A, ['KeyW'], 2200);
  const list = await recentSteps(A, t0);
  const local = list.filter((r) => r.local);
  check('Anna walks: steps are played, every one an ALIEN step, non-positional (the local player\'s own, centred)', local.length >= 5 && local.every((r) => r.id.startsWith('step-alien-') && !r.positional && r.pan === 0), JSON.stringify(local.map((r) => r.id)));
  const s = (await au(A)).steps;
  check('the counters agree: alien steps counted, none as zombie', s.alien >= local.length && s.zombie === 0 && s.lastSpecies === 'alien');
}
{
  // Zed (a zombie) walks near Anna; Anna hears zombie steps from where he is, Zed hears his own.
  await stand(A, 0, 12, 0);
  await stand(B, 4, 6, 0);
  await capture(B);
  const ta = await now(A), tb = await now(B);
  await hold(B, ['KeyW'], 2200);
  const own = (await recentSteps(B, tb)).filter((r) => r.local);
  const heard = (await recentSteps(A, ta)).filter((r) => !r.local);
  check('Zed walks: his own steps are ZOMBIE steps, centred', own.length >= 5 && own.every((r) => r.id.startsWith('step-zombie-') && !r.positional), JSON.stringify(own.map((r) => r.id)));
  check('Anna hears them as zombie steps, positional, from his side, attenuated by distance', heard.length >= 4 && heard.every((r) => r.id.startsWith('step-zombie-') && r.positional && r.dist > 0 && r.gain > 0), JSON.stringify(heard.map((r) => [r.id, r.dist, r.pan, r.gain])));
  check('remote steps are panned (he is to her right at first)', heard.some((r) => Math.abs(r.pan) > 0.15), JSON.stringify(heard.map((r) => r.pan)));
  const sA = (await au(A)).steps;
  check('remote steps are counted separately from the local ones', sA.remote >= heard.length && sA.zombie === 0, JSON.stringify({ remote: sA.remote, zombie: sA.zombie }));
  const mixA = await A.evaluate(() => window.koreez.stepMix('alien', false)), mixZ = await A.evaluate(() => window.koreez.stepMix('zombie', false));
  check('a zombie steps a little lower than an alien (pitch), deterministic', mixZ.rate < mixA.rate, JSON.stringify({ alien: mixA, zombie: mixZ }));
}

head('4 distance: quieter with distance, silent beyond the range, darker (low-pass) when far');
{
  await stand(B, -60, -40, 0);
  await stand(A, 0, 12, 0);
  await sleep(300);
  const out = await A.evaluate(async () => {
    const k = window.koreez;
    const res = [];
    for (const d of [1, 3, 6, 10, 15, 20, 25, 30]) {
      const t = performance.now();
      const ok = k.playSound('step-zombie-asphalt', { x: d, y: 0, z: 12 });
      await new Promise((r) => setTimeout(r, 60));
      const r = k.audio().recent.filter((e) => e.id === 'step-zombie-asphalt' && e.t >= t).pop();
      res.push({ d, ok, gain: r?.gain ?? 0, dist: r?.dist ?? d });
    }
    return res;
  });
  const played = out.filter((o) => o.ok);
  check('each step is quieter than the one nearer to it (jitter aside), up to the range', played.every((o, i) => i === 0 || o.gain < played[i - 1].gain * 1.25) && played[0].gain > played.at(-1).gain * 4, JSON.stringify(out.map((o) => [o.d, o.gain])));
  check('beyond the 26 m range a step is not played at all (culled)', out.filter((o) => o.d >= 27).every((o) => !o.ok) && out.filter((o) => o.d <= 25).every((o) => o.ok), JSON.stringify(out.map((o) => [o.d, o.ok])));
  check('close (within 3 m) it is full volume', out[0].gain > 0.12, JSON.stringify(out[0]));
}

head('5 voice limits: many steps at once, many players nearby');
{
  const before = await au(B);
  const peak = await B.evaluate(async () => {
    const k = window.koreez;
    let max = 0, total = 0;
    for (let i = 0; i < 60; i++) {
      const sp = i % 2 ? 'alien' : 'zombie';
      k.playSound(`step-${sp}-snow`, { x: -60 + (i % 5), y: 0, z: -40 + ((i * 7) % 5) });
      total++;
    }
    for (let i = 0; i < 10; i++) {
      const v = k.voicesBy();
      max = Math.max(max, Object.values(v).reduce((s, n) => s + n, 0));
      await new Promise((r) => setTimeout(r, 20));
    }
    return { max, total };
  });
  const after = await au(B);
  check('60 footsteps in one frame: at most 8 are alive at once (the group limit), the rest limited or replaced', peak.max <= 8 && after.engine.limited + after.engine.stolen > before.engine.limited + before.engine.stolen, JSON.stringify({ peak, limited: after.engine.limited - before.engine.limited, stolen: after.engine.stolen - before.engine.stolen }));
  await sleep(900);
  const idle = await au(B);
  check('afterwards every voice is released (none left, started = finished)', idle.engine.voices === 0 && idle.engine.started === idle.engine.finished, JSON.stringify({ v: idle.engine.voices, s: idle.engine.started, f: idle.engine.finished }));
}
// Eight raw clients (four of each species) running in circles around Anna.
{
  await stand(A, 0, 12, 0);
  const sockets = [];
  const looks = (sp) => (sp === 'alien'
    ? ['golden', 'none', 'none', 'none', 'none', 'none', 'alien', 'antennae', 'none', 'none', 'none']
    : ['lime', 'none', 'none', 'none', 'none', 'none', 'zombie', 'curved', 'none', 'mohawk', 'hoodie']);
  for (let i = 0; i < 8; i++) {
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name: `Bot${i}`, session: `bot${Date.now()}${i}`, look: looks(i % 2 ? 'zombie' : 'alien'), quick: '' } });
    const bot = { s, seq: 0, t: 0, i, id: null };
    s.on('world:init', (m) => { bot.id = m.you.id; });
    sockets.push(bot);
  }
  await sleep(1800);
  const a0 = await au(A), t0 = await now(A);
  let maxStepVoices = 0, maxVoices = 0;
  const stop = Date.now() + 4000;
  const ticker = setInterval(() => {
    for (const b of sockets) {
      b.t += 1 / 15;
      const r = 3 + (b.i % 4) * 1.5, w = 4.2 / r, a = b.t * w + b.i;
      b.s.emit('player:move', [++b.seq, Math.cos(a) * r, 0, 12 + Math.sin(a) * r, -a, -Math.sin(a) * 4.2, Math.cos(a) * 4.2, 0]);
    }
  }, 1000 / 15);
  const poll = setInterval(async () => {
    const v = await A.evaluate(() => { const by = window.koreez.voicesBy(); return [Object.entries(by).filter(([k]) => k.startsWith('step-')).reduce((s, [, n]) => s + n, 0), Object.values(by).reduce((s, n) => s + n, 0)]; }).catch(() => [0, 0]);
    maxStepVoices = Math.max(maxStepVoices, v[0]);
    maxVoices = Math.max(maxVoices, v[1]);
  }, 60);
  while (Date.now() < stop) await sleep(100);
  clearInterval(ticker);
  clearInterval(poll);
  const a1 = await au(A);
  const heard = (await recentSteps(A, t0)).filter((r) => !r.local);
  check('eight players running around her: remote steps are heard (a mix of both species)', a1.steps.remote - a0.steps.remote >= 8 && heard.some((r) => r.id.includes('alien')) && heard.some((r) => r.id.includes('zombie')), JSON.stringify({ remote: a1.steps.remote - a0.steps.remote }));
  check('…but never more than 8 step voices at once, and the engine\'s own limit of 24 holds', maxStepVoices <= 8 && a1.engine.peakVoices <= 24, JSON.stringify({ maxStepVoices, maxVoices, peak: a1.engine.peakVoices }));
  // Her own steps stay clear: they win the voice limit (local priority).
  await capture(A);
  const own0 = (await au(A)).steps.alien;
  const ticker2 = setInterval(() => {
    for (const b of sockets) {
      b.t += 1 / 15;
      const r = 3 + (b.i % 4) * 1.5, w = 4.2 / r, a = b.t * w + b.i;
      b.s.emit('player:move', [++b.seq, Math.cos(a) * r, 0, 12 + Math.sin(a) * r, -a, -Math.sin(a) * 4.2, Math.cos(a) * 4.2, 0]);
    }
  }, 1000 / 15);
  await hold(A, ['KeyW'], 2400);
  clearInterval(ticker2);
  // (The counter, not `recent`: eight runners push her steps out of the 60-entry history.)
  const mine = (await au(A)).steps.alien - own0;
  check('with all of them around, her own steps still play every stride (local steps keep priority)', mine >= 5, `${mine} own steps in 2.4 s`);
  for (const b of sockets) b.s.disconnect();
  await sleep(500);
}

head('6 volume and mute');
await stand(A, 0, 12, 0);
await capture(A);
{
  // Chrome only updates an idle gain node's readable value once audio flows through it (the automation
  // itself is applied on time either way), so each reading below keeps a step playing while it waits.
  const settle = async (channel, want, ms = 2500) => {
    const end = Date.now() + ms;
    let v = -1;
    while (Date.now() < end) {
      await A.evaluate(() => window.koreez.playSound('step-alien-asphalt'));
      await sleep(120);
      v = (await au(A)).engine.channels[channel];
      if (Math.abs(v - want) < 0.01) return v;
    }
    return v;
  };
  const c0 = (await au(A)).engine.channels;
  await A.evaluate(() => window.koreez.setAudio({ sfx: 0.5 }));
  const v1 = await settle('sfx', 0.25);
  check('the effects slider scales the footsteps\' channel (0.5 → 0.25) and leaves the music alone', Math.abs(v1 - 0.25) < 0.01 && (await au(A)).engine.channels.music === c0.music, `sfx ${v1}`);
  await A.evaluate(() => window.koreez.setAudio({ sfx: 0 }));
  const v2 = await settle('sfx', 0);
  check('effects at 0: the channel is silent', v2 < 0.01, `sfx ${v2}`);
  await A.evaluate(() => window.koreez.setAudio({ defaults: true }));
  check('restore defaults: back to 0.5625', Math.abs((await settle('sfx', 0.5625)) - 0.5625) < 0.01);
  await A.evaluate(() => window.koreez.setAudio({ muted: true }));
  check('muted: the master is 0', (await settle('master', 0)) < 0.01);
  const s0 = await steps(A);
  await hold(A, ['KeyW'], 1200);
  const s1 = await steps(A);
  await A.evaluate(() => window.koreez.setAudio({ muted: false }));
  const m = await settle('master', 0.64);
  check('unmuted: the master and the effects are back at their saved values', Math.abs(m - 0.64) < 0.01 && Math.abs((await au(A)).engine.channels.sfx - 0.5625) < 0.01, JSON.stringify((await au(A)).engine.channels));
  check('footsteps keep being counted while muted (the game goes on, silently)', s1.n - s0.n >= 2, `${s1.n - s0.n} steps`);
}

head('7 stopping, air, walls, lag');
await stand(A, 0, 12, 0);
await capture(A);
{
  // Standing still.
  await sleep(400);
  const s0 = await steps(A);
  await sleep(1500);
  const s1 = await steps(A);
  check('standing still: no steps', s1.n === s0.n);
  // A jump while holding W: no steps in the air.
  await stand(A, 0, 12, 0);
  await A.keyboard.down('KeyW');
  await sleep(1000);
  const samples = [];
  await A.keyboard.press('Space');
  for (let i = 0; i < 60; i++) {
    samples.push(await A.evaluate(() => ({ air: window.koreez.player().airborne, n: (() => { const s = window.koreez.audio().steps; return s.asphalt + s.grass + s.gravel + s.snow + s.roof; })() })));
    await sleep(20);
  }
  await A.keyboard.up('KeyW');
  let airSteps = 0, airTime = 0;
  for (let i = 2; i < samples.length; i++) if (samples[i].air && samples[i - 1].air && samples[i - 2].air) { airTime++; airSteps += samples[i].n - samples[i - 1].n; }
  check('jumping while running: no steps while airborne (a hop of about 0.9 s)', airTime >= 10 && airSteps === 0, JSON.stringify({ airSamples: airTime, airSteps }));
  await sleep(300);
}
{
  // Pushing against a wall.
  const spot = await A.evaluate(() => {
    const k = window.koreez, { collision, ground } = k.world();
    for (let r = 4; r < 60; r += 2) for (let a = 0; a < 36; a++) {
      const x = Math.round(Math.cos((a / 36) * Math.PI * 2) * r), z = Math.round(Math.sin((a / 36) * Math.PI * 2) * r);
      const y = ground.sample(x, z);
      const d = collision.raycastSolid(x, y + 0.6, z, 0, 1, 6);
      if (d > 2 && d < 5.5 && Math.abs(ground.sample(x, z + d - 0.5) - y) < 0.15) return { x, z: z + d - 0.55 };
    }
    return null;
  });
  if (!spot) check('a wall to push against was found', false);
  else {
    await stand(A, spot.x, spot.z, 0);
    await sleep(500);
    const p0 = await A.evaluate(() => window.koreez.player().position);
    const s0 = await steps(A);
    await hold(A, ['KeyW'], 2200);
    const s1 = await steps(A);
    const p1 = await A.evaluate(() => window.koreez.player().position);
    const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    check('pushing against a wall (held W, position unchanged): at most one step, however long', moved < 0.6 && s1.n - s0.n <= 1, JSON.stringify({ moved: +moved.toFixed(2), steps: s1.n - s0.n }));
  }
}
{
  // A lag spike: the main thread blocked for 2 s while W is held; no catch-up burst afterwards.
  await stand(A, 0, 12, 0);
  await A.keyboard.down('KeyW');
  await sleep(900);
  await A.evaluate(() => { const t = performance.now(); while (performance.now() - t < 2000); });
  const s0 = await steps(A);
  const t0 = await now(A);
  await sleep(250);
  const s1 = await steps(A);
  await A.keyboard.up('KeyW');
  const burst = (await recentSteps(A, t0 - 100)).filter((r) => r.local);
  check('after a 2 s freeze at most one step per 150 ms follows (no catch-up burst)', s1.n - s0.n <= 2 && burst.length <= 3, JSON.stringify({ steps: s1.n - s0.n, burst: burst.length }));
}
{
  // Frame rate: the same walk with the CPU throttled 4× (about 4× fewer frames): steps per metre unchanged.
  const walk = async () => {
    await stand(A, 0, 12, 0);
    await capture(A);
    const p0 = await A.evaluate(() => window.koreez.player().position);
    const s0 = await steps(A);
    await hold(A, ['KeyW'], 2600);
    await sleep(200);
    const p1 = await A.evaluate(() => window.koreez.player().position);
    const s1 = await steps(A);
    return { dist: Math.hypot(p1.x - p0.x, p1.z - p0.z), n: s1.n - s0.n };
  };
  const fast = await walk();
  const cdp = await A.context().newCDPSession(A);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 5 });
  await sleep(500);
  const fps = await A.evaluate(() => window.koreez.perf().fps);
  const slow = await walk();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const perFast = fast.n / fast.dist, perSlow = slow.n / slow.dist;
  check('frame-rate independent: steps per metre walked are the same at full speed and with the CPU throttled 5× (±25 %)', fast.n >= 4 && slow.n >= 3 && Math.abs(perSlow - perFast) / perFast <= 0.25, JSON.stringify({ fast, slow, perFast: +perFast.toFixed(3), perSlow: +perSlow.toFixed(3), fpsThrottled: fps }));
  info('stride', `${(1 / perFast).toFixed(2)} m per step at full speed (the walking stride is 1.25 m)`);
}

head('8 resources: voices, nodes, buffers, render time');
{
  const a = await au(A);
  check('no leaked voices or runaway counts: voices ≤ 24 ever, none left idle', a.engine.peakVoices <= 24);
  await sleep(800);
  const idle = await au(A);
  check('quiet again: every started voice finished', idle.engine.voices === 0 && idle.engine.started === idle.engine.finished, JSON.stringify({ v: idle.engine.voices, s: idle.engine.started, f: idle.engine.finished }));
  // Audio nodes: at most 4 per step voice (source, gain, low-pass, panner) × 8 step voices = 32.
  info('audio node budget', 'footsteps: ≤ 8 voices × 4 nodes (source, gain, low-pass for remote, panner) = 32 at most; local steps use 2');
  info('step buffers and render time', `${idle.engine.bufferMB} MB all sounds · renderMs total ${Math.round(idle.engine.renderMs)} ms`);
  const jsHeap = await A.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1));
  info('JS heap', `${jsHeap} MB`);
}

head('9 soundboard (?soundboard)');
{
  const S = await open('Board', { query: '&soundboard' });
  await enter(S, 'Boardy');
  await S.keyboard.press('Shift'); // a trusted gesture unlocks audio
  await S.waitForFunction(() => window.koreez.audio().engine.state === 'running', null, { timeout: 5000 }).catch(() => {});
  await S.waitForFunction(() => window.koreez.audio().engine.buffers >= 10, null, { timeout: 90000 }).catch(() => {});
  const labels = await S.evaluate(() => [...document.querySelectorAll('.soundboard .sb-grid button')].map((b) => b.textContent).filter((t) => /(walk|sprint) ·/.test(t)));
  check('the Movement section has a button per species, gait and surface (2 × 2 × 5 = 20)', labels.length === 20 && labels.includes('alien walk · asphalt') && labels.includes('zombie sprint · snow'), `${labels.length}`);
  const timesOf = async (label) => {
    const t0 = await now(S);
    await S.evaluate((l) => [...document.querySelectorAll('.soundboard .sb-grid button')].find((b) => b.textContent === l).click(), label);
    await sleep(3000);
    return (await recentSteps(S, t0)).filter((r) => r.local);
  };
  const walk = await timesOf('zombie walk · snow');
  const sprint = await timesOf('zombie sprint · snow');
  check('"zombie walk · snow" plays eight zombie snow steps; so does the sprint button', walk.length === 8 && sprint.length === 8 && [...walk, ...sprint].every((r) => r.id === 'step-zombie-snow'), JSON.stringify([walk.length, sprint.length]));
  const span = (l) => (l.at(-1).t - l[0].t) / 7;
  check('the sprint button plays at the faster cadence (about 0.24 s a step against 0.30 s walking)', span(sprint) < span(walk) * 0.9, JSON.stringify({ walk: Math.round(span(walk)), sprint: Math.round(span(sprint)) }));
}

head('10 phone: footsteps from the touch joystick');
{
  const P = await open('Phone', { viewport: { width: 844, height: 390 }, mobile: true });
  await enter(P, 'Pia');
  await P.touchscreen.tap(400, 200).catch(() => {});
  await P.waitForFunction(() => window.koreez.audio().engine.state === 'running', null, { timeout: 5000 }).catch(() => {});
  const cdp = await P.context().newCDPSession(P);
  const i = await P.evaluate(() => window.koreez.input());
  const pos = { x: 84, y: 300 };
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: pos.x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 }] });
  const s0 = await steps(P);
  const t0 = await now(P);
  await touch('touchStart', pos.y);
  for (let k = 1; k <= 8; k++) { await touch('touchMove', pos.y - k * 9); await sleep(30); }
  await sleep(2200);
  const mid = await P.evaluate(() => ({ stick: window.koreez.input().stick, speed: Math.hypot(window.koreez.player().velocity.x, window.koreez.player().velocity.z) }));
  await touch('touchEnd');
  await sleep(300);
  const s1 = await steps(P);
  const list = (await recentSteps(P, t0)).filter((r) => r.local);
  check('the phone plays footsteps when the stick walks the character (audio running after the first tap)', i.touchUi && (await au(P)).engine.state === 'running' && list.length >= 4 && s1.n - s0.n >= 4, JSON.stringify({ steps: s1.n - s0.n, stick: mid.stick, speed: +mid.speed.toFixed(2) }));
  const s2 = await steps(P);
  await sleep(1200);
  check('and they stop when the finger lifts', (await steps(P)).n === s2.n);
}

for (const b of browsers) await b.close().catch(() => {});
head('summary');
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${failed ? failed + ' FAILED' : 'all passed'}`);
process.exit(failed ? 1 : 0);
