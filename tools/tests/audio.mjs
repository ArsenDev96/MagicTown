// Audio regression test for Phase 3.11 (sound effects, spatial audio, ambience, music, settings).
//   node tools/tests/audio.mjs <baseUrl> [quality]
// Runs against the production build (`npm run build`, then `npm start`) with every power-up spot
// filled, so each kind of power-up can be picked up at once:
//   $env:PORT=3310; $env:MAX_POWERUPS=46; npm start
//   node tools/tests/audio.mjs http://localhost:3310/ low
// Uses the page's debug hooks (window.koreez). Checks what the game *does* with sound: what
// starts, where it is heard, how loud, how often, and that nothing accumulates. Whether the
// sounds are pleasant can only be judged by listening (open the game with ?soundboard).
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const [base, quality = 'low'] = process.argv.slice(2);
if (!base) {
  console.error('usage: node tools/tests/audio.mjs <baseUrl> [quality]');
  process.exit(2);
}
// One browser per page: on some GPUs (seen on an old Radeon with ANGLE/D3D11) a second page in the
// same browser never finishes compiling its shaders while the first one is rendering.
const browsers = [];
const launch = async () => {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--js-flags=--expose-gc'] });
  browsers.push(b);
  return b;
};
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const sep = base.includes('?') ? '&' : '?';

async function open(label, query, init) {
  const ctx = await (await launch()).newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  if (init) await page.addInitScript(init);
  page.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(`${label}: ${m.text()}`); console.error('[console]', label, m.text()); } });
  await page.goto(base + sep + query + '&quickplay'); // straight into the shared test game (Phase 3.14)
  await loaded(page);
  return page;
}
const loaded = (page) => page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
async function enter(page, name) {
  await page.fill('#nickname', name);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you && window.koreez.welcome().playing, null, { timeout: 30000 });
  await sleep(400);
}
const au = (p) => p.evaluate(() => window.koreez.audio());
const eng = (p) => p.evaluate(() => window.koreez.audio().engine);
const played = (p) => p.evaluate(() => window.koreez.audio().played);
const diff = (a, b) => {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((b[k] ?? 0) !== (a[k] ?? 0)) out[k] = (b[k] ?? 0) - (a[k] ?? 0);
  return out;
};
const recent = (p, id, since) => p.evaluate(([id, since]) => window.koreez.audio().recent.filter((r) => r.id === id && r.t >= since), [id, since]);
const now = (p) => p.evaluate(() => performance.now());
/** Stands at (x, z) facing `yaw` with the camera behind (it looks along `yaw`). */
const stand = (p, x, z, yaw, y) => p.evaluate(([x, z, yaw, y]) => {
  const k = window.koreez;
  k.teleport(x, z, yaw, y ?? undefined);
  const c = k.camera; c.yaw = c.targetYaw = yaw - Math.PI; c.pitch = c.targetPitch = 0.25; c.distance = c.targetDistance = 4; c.snap();
}, [x, z, yaw, y ?? null]).then(() => sleep(350));
async function capture(page) {
  if (!(await page.evaluate(() => !!document.pointerLockElement))) {
    await page.click('#esc-resume');
    const ok = await page.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 3000 }).then(() => true, () => false);
    if (!ok) return false;
    await sleep(300);
  }
  return true;
}
const hold = async (p, keys, ms) => {
  for (const k of keys) await p.keyboard.down(k);
  await sleep(ms);
  for (const k of [...keys].reverse()) await p.keyboard.up(k);
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;
/** Somewhere with `kind` ground for 6 m north (+z), nothing solid in the way, away from the spawn crowd. */
const findGround = (p, kind) => p.evaluate((kind) => {
  const k = window.koreez, { collision, ground } = k.world();
  for (let r = 6; r < 70; r += 3) {
    for (let a = 0; a < 24; a++) {
      const x = Math.round(Math.cos(a / 24 * Math.PI * 2) * r), z = Math.round(Math.sin(a / 24 * Math.PI * 2) * r);
      let ok = true;
      for (let s = 0; s <= 6 && ok; s += 0.5) ok = k.surfaceAt(x, z + s) === kind && Math.abs(ground.sample(x, z + s) - ground.sample(x, z)) < 0.3;
      if (ok && collision.raycastSolid(x, ground.sample(x, z) + 0.6, z, 0, 1, 7) >= 7) return { x, z };
    }
  }
  return null;
}, kind);

// --- 0. Audio failure never stops the game --------------------------------------------------------
{
  const F = await open('F', `quality=${quality}&env=classic&evening=0`, () => { delete window.AudioContext; delete window.webkitAudioContext; });
  await enter(F, 'NoSound');
  const e = await eng(F);
  await F.keyboard.press('KeyM');
  const st = await F.evaluate(() => ({ playing: window.koreez.welcome().playing, frames: window.koreez.perf().fps }));
  check('without Web Audio the game loads and plays silently (state "failed", no errors)', e.state === 'failed' && st.playing && !errors.some((x) => x.startsWith('F:')), JSON.stringify({ state: e.state, ...st }));
  await F.context().browser().close();
  browsers.splice(browsers.indexOf(F.context().browser()), 1);
}

// --- 1. Autoplay rules: nothing before a gesture; the first click starts audio ---------------------
const A = await open('A', `quality=${quality}&env=classic&evening=0`);
const B = await open('B', `quality=${quality}&env=classic&evening=0`);
const e0 = await eng(A);
check('before any user gesture: no AudioContext, nothing plays', e0.state === 'locked' && e0.contextState === 'none' && e0.started === 0, JSON.stringify({ state: e0.state, ctx: e0.contextState }));
check('effects are generated in the background before the gesture (no context needed)', e0.buffers > 0, `${e0.buffers} buffers`);
await A.click('#nickname');
await A.waitForFunction(() => window.koreez.audio().engine.state === 'running', null, { timeout: 5000 }).catch(() => {});
const e1 = await eng(A);
check('first click starts the AudioContext', e1.state === 'running' && e1.contextState === 'running', JSON.stringify({ state: e1.state, ctx: e1.contextState, rate: e1.sampleRate }));
await B.click('#nickname');
await A.waitForFunction(() => { const a = window.koreez.audio(); return a.engine.buffers === a.sounds; }, null, { timeout: 60000 }).catch(() => {});
const a1 = await au(A);
check('every sound effect rendered and cached', a1.engine.buffers === a1.sounds, `${a1.engine.buffers}/${a1.sounds} sounds, ${a1.engine.bufferMB} MB decoded, ${Math.round(a1.engine.renderMs)} ms rendering`);

// --- 2. Settings: defaults, sliders, mute, restore -------------------------------------------------
const s0 = await A.evaluate(() => window.koreez.audioSettings());
check('defaults: master 80 %, effects 75 %, music 30 %, ambience 40 %, not muted', s0.master === 0.8 && s0.sfx === 0.75 && s0.music === 0.3 && s0.ambience === 0.4 && !s0.muted, JSON.stringify(s0));
const ch0 = a1.engine.channels;
check('channel gains follow the settings (slider² curve)', near(ch0.master, 0.64, 0.01) && near(ch0.sfx, 0.5625, 0.01) && near(ch0.music, 0.09, 0.01) && near(ch0.ambience, 0.16, 0.01), JSON.stringify(ch0));
await A.click('#cz-audio');
const panelShown = await A.evaluate(() => !document.getElementById('cz-audio-panel').hidden && document.querySelectorAll('#cz-audio-panel input[type=range]').length === 4);
check('welcome screen: Audio button opens the settings (4 sliders, mute, restore defaults)', panelShown && await A.evaluate(() => !!document.querySelector('#cz-audio-panel [data-role=mute]') && !!document.querySelector('#cz-audio-panel [data-role=defaults]')));
const slide = (p, panel, channel, pct) => p.evaluate(([panel, channel, pct]) => {
  const i = document.querySelector(`#${panel} input[data-channel=${channel}]`);
  i.value = String(pct);
  i.dispatchEvent(new Event('input', { bubbles: true }));
}, [panel, channel, pct]);
await slide(A, 'cz-audio-panel', 'sfx', 50);
await sleep(400);
const ch1 = (await eng(A)).channels;
const saved1 = await A.evaluate(() => JSON.parse(localStorage.getItem('koreez-town.audio')));
check('moving a slider applies at once and is saved', near(ch1.sfx, 0.25, 0.01) && saved1.sfx === 0.5, JSON.stringify({ sfx: ch1.sfx, saved: saved1 }));
check('the other panel (pause menu) shows the same value', await A.evaluate(() => document.querySelector('#esc-audio-panel input[data-channel=sfx]').value === '50'));
await A.click('#cz-audio-panel [data-role=mute]');
await sleep(400);
const ch2 = (await eng(A)).channels;
check('Mute all silences the master (channel volumes kept)', ch2.master < 0.005 && near(ch2.sfx, 0.25, 0.01) && (await A.evaluate(() => document.getElementById('mute-btn').textContent)) === '🔇', JSON.stringify(ch2));
await A.click('#cz-audio-panel [data-role=mute]');
await sleep(400);
check('unmute restores the master volume', near((await eng(A)).channels.master, 0.64, 0.01));
await A.click('#cz-audio-panel [data-role=defaults]');
await sleep(400);
const s2 = await A.evaluate(() => window.koreez.audioSettings());
check('Restore defaults', s2.master === 0.8 && s2.sfx === 0.75 && s2.music === 0.3 && s2.ambience === 0.4 && !s2.muted && near((await eng(A)).channels.sfx, 0.5625, 0.01), JSON.stringify(s2));
await A.click('#cz-audio');

// --- 3. Ambience and music for the look; seamless loops ---------------------------------------------
await A.waitForFunction(() => { const a = window.koreez.audio(); return a.music.playing === 'classic-day' && a.ambience.playing === 'classic-day'; }, null, { timeout: 60000 }).catch(() => {});
const a3 = await au(A);
check('Classic Day: day ambience (wind bed) and "Sunny Steps" play', a3.music.playing === 'classic-day' && a3.ambience.playing === 'classic-day' && a3.ambience.beds === 1, `music render ${a3.music.renderMs['classic-day']} ms, ${JSON.stringify(a3.ambience.renderMs)}`);
check('exactly one music loop and one ambience bed running', a3.engine.loops === 2, `loops ${a3.engine.loops}`);
const seams = await A.evaluate(() => window.koreez.audioSeams());
check('music and ambience loops are seamless (no jump at the loop point)', seams.length === 2 && seams.every((s) => s.jump <= Math.max(4 * s.typical, 0.5 * s.maxStep)), JSON.stringify(seams));

// --- 4. Movement sounds ----------------------------------------------------------------------------
await enter(A, 'Listener');
await enter(B, 'Talker');
const idA = await A.evaluate(() => window.koreez.net().you.id), idB = await B.evaluate(() => window.koreez.net().you.id);
const asphalt = await findGround(A, 'asphalt');
const grass = await findGround(A, 'grass');
check('surface map: asphalt and grass found for the walk tests', !!asphalt && !!grass, JSON.stringify({ asphalt, grass, counts: await A.evaluate(() => window.koreez.surfaceCounts()) }));
// B far away, so A's own steps are the only ones.
await stand(B, -60, -40, 0);
await stand(A, asphalt.x, asphalt.z, 0);
await capture(A);
let st0 = (await au(A)).steps;
await hold(A, ['KeyW'], 1600);
await sleep(150);
let st1 = (await au(A)).steps;
await sleep(1200);
let st2 = (await au(A)).steps;
// Phase 3.16.6: footsteps follow the distance travelled (about every 1.25 m walking: ~3.4 a second), not the
// animation's 7.6 foot plants a second. 1.6 s of walking (minus the first 0.15 s) is 4–6 steps.
check('walking on asphalt: asphalt footsteps, about 3.4 a second', st1.asphalt - st0.asphalt >= 3 && st1.asphalt - st0.asphalt <= 8 && st1.last === 'asphalt', JSON.stringify({ steps: st1.asphalt - st0.asphalt }));
check('the steps are the player\'s species on that surface (alien, asphalt)', st1.lastSpecies === 'alien' && st1.alien - st0.alien === st1.asphalt - st0.asphalt, JSON.stringify({ species: st1.lastSpecies }));
check('footsteps stop when the player stops', st2.asphalt === st1.asphalt, JSON.stringify({ after: st2.asphalt - st1.asphalt }));
// Sprint: faster and a little louder.
await stand(A, asphalt.x, asphalt.z, 0);
// Sprint vs. walk. The Phase 3.11 check compared two one-second windows that included the sprint's
// ramp-up and the jitter in the ±10 % random volume of each play, so it failed now and then. The
// cadence itself is verified exactly in footsteps.mjs; here the page's use of it is checked over
// steady runs (the first 0.8 s of each are skipped) with intervals, flags and the mix function,
// none of which depends on random volume.
const stepRun = async (keys, ms) => {
  await stand(A, asphalt.x, asphalt.z - 2, 0);
  const sp0 = (await au(A)).steps.sprint;
  const t0 = await now(A);
  await hold(A, keys, ms);
  // Every local step of the run, whatever it was on (a sprint leaves the 6 m asphalt strip).
  const list = (await A.evaluate((since) => window.koreez.audio().recent.filter((r) => r.id.startsWith('step-') && r.local && r.t >= since), t0 + 800));
  const sprintSteps = (await au(A)).steps.sprint - sp0;
  const iv = list.slice(1).map((r, i) => (r.t - list[i].t) / 1000).sort((p, q) => p - q);
  return { n: list.length, median: iv[Math.floor(iv.length / 2)], sprintSteps };
};
const walkRun = await stepRun(['KeyW'], 2400);
await sleep(300);
const sprintRun = await stepRun(['ShiftLeft', 'KeyW'], 2400);
check('sprinting: a faster cadence than walking (median step interval at least 10 % shorter)', walkRun.n >= 3 && sprintRun.n >= 3 && sprintRun.median < walkRun.median * 0.9, JSON.stringify({ walk: walkRun, sprint: sprintRun }));
check('sprint steps are flagged sprint (and walking ones are not)', sprintRun.sprintSteps >= sprintRun.n && walkRun.sprintSteps === 0, JSON.stringify({ walk: walkRun.sprintSteps, sprint: sprintRun.sprintSteps }));
const mixW = await A.evaluate(() => window.koreez.stepMix('alien', false)), mixS = await A.evaluate(() => window.koreez.stepMix('alien', true));
check('sprinting is louder and higher than walking in the mix (deterministic)', mixS.gain > mixW.gain * 1.1 && mixS.rate > mixW.rate, JSON.stringify({ walk: mixW, sprint: mixS }));
// Jump in place: no footsteps in the air; one jump, one landing.
await sleep(500);
const pj0 = await played(A);
st0 = (await au(A)).steps;
await A.keyboard.press('Space');
await A.waitForFunction(() => window.koreez.player().airborne, null, { timeout: 2000 }).catch(() => {});
await A.waitForFunction(() => !window.koreez.player().airborne, null, { timeout: 3000 }).catch(() => {});
await sleep(300);
const dj = diff(pj0, await played(A));
st1 = (await au(A)).steps;
check('jump: one jump and one landing sound, no footsteps while airborne', dj.jump === 1 && dj.land === 1 && st1.asphalt === st0.asphalt, JSON.stringify(dj));
// Grass, roof.
await stand(A, grass.x, grass.z, 0);
st0 = (await au(A)).steps;
await hold(A, ['KeyW'], 1700); // Phase 3.16.6: ~3.4 steps a second (was 7.6): longer walks
st1 = (await au(A)).steps;
check('walking on grass: grass footsteps', st1.grass - st0.grass >= 4 && st1.last === 'grass', JSON.stringify({ grass: st1.grass - st0.grass, last: st1.last }));
await stand(A, 29.8, 30.5, Math.PI / 2, 6.0);
st0 = (await au(A)).steps;
await hold(A, ['KeyW'], 1100);
st1 = (await au(A)).steps;
check('walking on a roof: roof footsteps', st1.roof - st0.roof >= 2 && st1.last === 'roof', JSON.stringify({ roof: st1.roof - st0.roof, last: st1.last, y: (await A.evaluate(() => window.koreez.player().position.y)).toFixed(2) }));
// Winter Mode: snow on grass, sidewalks and roofs; the road stays asphalt.
await A.evaluate(() => window.koreez.setEnvironment('christmas'));
const win = await A.evaluate(([g, s]) => ({ grass: window.koreez.surfaceAt(g.x, g.z), road: window.koreez.surfaceAt(s.x, s.z), roof: window.koreez.surfaceAt(29.8, 30.5, 6.0) }), [grass, asphalt]);
await stand(A, grass.x, grass.z, 0);
st0 = (await au(A)).steps;
await hold(A, ['KeyW'], 1700);
st1 = (await au(A)).steps;
check('Winter Mode: snow footsteps on snowy ground and roofs, asphalt on the cleared road', win.grass === 'snow' && win.roof === 'snow' && win.road === 'asphalt' && st1.snow - st0.snow >= 4 && st1.last === 'snow', JSON.stringify({ ...win, snowSteps: st1.snow - st0.snow }));
await A.evaluate(() => window.koreez.setEnvironment('classic'));

// --- 5. Snowball sounds ----------------------------------------------------------------------------
const sp0 = await A.evaluate(() => window.koreez.supplyPosition(0));
await stand(A, sp0.x + 1.4, sp0.z, -Math.PI / 2);
await stand(B, sp0.x + 1.4, sp0.z + 6, Math.PI);
let p0 = await played(A), pb0 = await played(B);
await A.keyboard.press('KeyE');
await A.waitForFunction(() => window.koreez.snowballs().count === 5, null, { timeout: 3000 }).catch(() => {});
await sleep(1200);
let d = diff(p0, await played(A)), db = diff(pb0, await played(B));
check('refill: one scoop and one "refilled" chime (the server\'s confirmation adds nothing)', d['snow-scoop'] === 1 && d.refilled === 1, JSON.stringify(d));
check('a nearby player hears the scoop (positional)', db['snow-scoop'] === 1 && (await recent(B, 'snow-scoop', 0)).at(-1)?.positional === true, JSON.stringify(db));
p0 = await played(A);
await A.keyboard.press('KeyE');
await sleep(500);
check('refill while full: one soft "full" notice', diff(p0, await played(A))['snow-full'] === 1);
// Throw towards open street (east): the toss once, a puff where it lands.
await stand(A, 3, 12, Math.PI / 2);
await stand(B, 3, 18, Math.PI); // B 6 m from A
await capture(A);
p0 = await played(A); pb0 = await played(B);
await A.mouse.click(640, 360);
await sleep(1500);
d = diff(p0, await played(A)); db = diff(pb0, await played(B));
check('throw: one toss (not repeated when the server confirms it) and one puff where it lands', d.toss === 1 && ((d['snow-puff'] ?? 0) + (d['snow-hit'] ?? 0)) === 1, JSON.stringify(d));
check('the other player hears the toss and the puff', db.toss === 1 && ((db['snow-puff'] ?? 0) + (db['snow-hit'] ?? 0)) === 1, JSON.stringify(db));
p0 = await played(A);
for (let i = 0; i < 4; i++) { await A.mouse.click(640, 360); await sleep(700); } // > throwCooldownMs (520)
await sleep(800);
d = diff(p0, await played(A));
check('throwing the last snowball: one "out of snowballs" notice', d.toss === 4 && d['snow-empty'] === 1 && (await A.evaluate(() => window.koreez.snowballs().count)) === 0, JSON.stringify(d));

// --- 6. Remote players: positional, attenuated, panned, culled ---------------------------------------
// B faces north (+z) with the camera behind; A stands 4 m to B's right (−x when looking along +z).
await stand(B, 0, 12, 0);
await stand(A, -4, 12, 0);
pb0 = await played(B);
let tb = await now(B);
await A.evaluate(() => window.koreez.swing());
await sleep(700);
// Phase 3.16.5: A plays an alien in Free-for-All now, so the swing is the Energy Pulse, not the axe's whoosh.
const sw = await recent(B, 'pulse', tb);
check('a remote swing is heard once, attenuated and on the right', sw.length === 1 && sw[0].positional && sw[0].pan > 0.2 && sw[0].dist > 3 && sw[0].dist < 5, JSON.stringify(sw));
await stand(A, 4, 12, 0);
tb = await now(B);
await A.evaluate(() => window.koreez.swing());
await sleep(700);
const sw2 = await recent(B, 'pulse', tb);
check('… and on the left when the player is on the left', sw2.length === 1 && sw2[0].pan < -0.2, JSON.stringify(sw2));
// Footsteps of a nearby remote player.
const sr0 = (await au(B)).steps.remote;
await capture(A);
await hold(A, ['KeyW'], 2000);
await sleep(300);
check('a nearby remote player\'s footsteps are heard', (await au(B)).steps.remote - sr0 >= 4, `${(await au(B)).steps.remote - sr0} steps`);
// Far away: not played at all.
await stand(A, 0, 12 + 45, 0);
await sleep(400);
const eb0 = await eng(B);
pb0 = await played(B);
await A.evaluate(() => window.koreez.swing());
await sleep(700);
const eb1 = await eng(B);
check('a swing 45 m away is not played (culled)', !diff(pb0, await played(B)).swing && eb1.culled > eb0.culled, JSON.stringify({ culled: eb1.culled - eb0.culled }));
const curve = await B.evaluate(() => [1, 3, 6, 12, 20, 26, 30].map((dd) => +window.koreez.audioSpatial('swing', 0, 0, 12 + dd).gain.toFixed(3)));
// Full volume up to the reference distance (3 m for the swing), then falling, silent past the range.
check('distance attenuation: full up close, falling with distance, silent beyond the range (28 m)', curve[0] === 1 && curve[1] === 1 && curve.every((g, i) => i < 2 || g < curve[i - 1] || g === 0) && curve.at(-1) === 0, JSON.stringify(curve));

// --- 7. Power-ups ------------------------------------------------------------------------------------
const kinds = await A.evaluate(() => [...new Set(window.koreez.powerups().list.map((c) => c.kind))]);
const pick = async (kind) => {
  const c = await A.evaluate((k) => window.koreez.powerups().list.find((x) => x.kind === k) ?? null, kind);
  if (!c) return null;
  await stand(B, c.x + 5, c.z, -Math.PI / 2);
  const before = [await played(A), await played(B)];
  await stand(A, c.x, c.z, 0, c.y);
  await sleep(1000);
  return [diff(before[0], await played(A)), diff(before[1], await played(B))];
};
const cues = { shield: 'pickup-shield', speed: 'pickup-speed', jump: 'pickup-jump', flame: 'flame-get', mystery: 'pickup-mystery' };
for (const kind of ['shield', 'speed', 'mystery', 'flame']) {
  const r = await pick(kind);
  if (!r) { check(`power-up "${kind}" available to pick up (start the server with MAX_POWERUPS=46)`, false, JSON.stringify(kinds)); continue; }
  const [da, dbb] = r;
  const mine = Object.keys(da).filter((k) => k.startsWith('pickup') || k === 'flame-get');
  check(`${kind}: its own cue (${cues[kind]}) once for the player, and positional for a player nearby`, mine.length === 1 && (kind === 'mystery' ? da['pickup-mystery'] === 1 : da[cues[kind]] === 1)
    && Object.keys(dbb).filter((k) => k.startsWith('pickup') || k === 'flame-get').length === 1, JSON.stringify({ A: da, B: dbb }));
}
// Flame Blaster puff instead of the axe swing.
p0 = await played(A); pb0 = await played(B);
await A.evaluate(() => window.koreez.swing());
await sleep(600);
d = diff(p0, await played(A)); db = diff(pb0, await played(B));
check('with the Flame Blaster a click puffs a magic flame (no axe whoosh), for both players', d['flame-puff'] === 1 && !d.swing && db['flame-puff'] === 1, JSON.stringify({ A: d, B: db }));
// The shield (8 s) runs out: one soft cue.
await A.waitForFunction(() => window.koreez.powerups().abilities.shield === 0, null, { timeout: 12000 }).catch(() => {});
await sleep(300);
check('a power-up running out plays the end cue', ((await played(A))['powerup-end'] ?? 0) >= 1, JSON.stringify(await A.evaluate(() => window.koreez.powerups().abilities)));

// --- 8. Knockout and respawn --------------------------------------------------------------------------
// A (with the flame) hits B until B is out (health rules, Phase 3.21.7: a flame takes 10 of 100, the Energy Pulse 25 once the
// flame is over): one bonk for both, a score chime for A, B's respawn shimmer.
await A.waitForFunction(() => window.koreez.powerups().abilities.flame > 2, null, { timeout: 1000 }).catch(() => {});
await stand(B, 0, 14, Math.PI);
await stand(A, 0, 12, 0);
p0 = await played(A); pb0 = await played(B);
for (let i = 0; i < 20 && !(await B.evaluate(() => window.koreez.game().down)); i++) {
  await A.evaluate(() => window.koreez.swing());
  await sleep(700);
}
await B.waitForFunction(() => !window.koreez.game().down, null, { timeout: 8000 }).catch(() => {});
await sleep(500);
d = diff(p0, await played(A)); db = diff(pb0, await played(B));
check('knockout: one cartoon bonk for each player, one score chime for the tagger', d['ko-bonk'] === 1 && d['ko-score'] === 1 && db['ko-bonk'] === 1 && !db['ko-score'], JSON.stringify({ A: d, B: db }));
check('respawn: one shimmer for the respawned player', db.respawn === 1, JSON.stringify(db));

// --- 9. Snowmen ---------------------------------------------------------------------------------------
for (const p of [A, B]) await p.evaluate(() => window.koreez.setEnvironment('christmas'));
const sm = await A.evaluate(() => { const s = window.koreez.scene.getObjectByName('snowman-0'); return { x: s.position.x, z: s.position.z, yaw: s.rotation.y }; });
await A.evaluate((s) => {
  const k = window.koreez, x = s.x + Math.sin(s.yaw) * 2.6, z = s.z + Math.cos(s.yaw) * 2.6;
  k.teleport(x, z, s.yaw + Math.PI);
  const c = k.camera; c.yaw = c.targetYaw = s.yaw; c.pitch = c.targetPitch = 0.12; c.distance = c.targetDistance = 3.4; c.snap();
}, sm);
await stand(B, sm.x + 7, sm.z, -Math.PI / 2);
await sleep(600);
p0 = await played(A); pb0 = await played(B);
const scr = await A.evaluate(() => window.koreez.snowmanOnScreen(0));
const hit = await A.evaluate(([x, y]) => window.koreez.clickSnowman(x, y), [scr.x, scr.y]);
await sleep(2800);
d = diff(p0, await played(A)); db = diff(pb0, await played(B));
const fallOk = (x) => x['snowman-wobble'] === 1 && x['snowman-crack'] === 1 && x['snowman-land'] === 2 && x['snowman-slump'] === 1;
check('snowman collapse: wobble, crack, two balls landing, slump (each once)', hit === 0 && fallOk(d), JSON.stringify(d));
check('another player nearby hears the same collapse once (no duplicates from the server\'s state)', fallOk(db), JSON.stringify(db));
await A.waitForFunction(() => !window.koreez.snowmen().active.some(([i]) => i === 0), null, { timeout: 12000 }).catch(() => {});
await sleep(300);
d = diff(p0, await played(A));
check('snowman rebuild: the swirl and the final sparkle (each once)', d['snowman-rebuild'] === 1 && d['snowman-rebuilt'] === 1, JSON.stringify(d));

// --- 10. Environment switching --------------------------------------------------------------------------
await A.evaluate(() => window.koreez.setEvening(true));
await A.waitForFunction(() => { const a = window.koreez.audio(); return a.music.playing === 'christmas-evening' && a.ambience.playing === 'christmas-evening'; }, null, { timeout: 30000 }).catch(() => {});
await sleep(5000);
let a10 = await au(A);
check('Christmas Evening: winter wind + bells preset and the calm "Lantern Waltz" arrangement', a10.music.playing === 'christmas-evening' && a10.ambience.playing === 'christmas-evening', JSON.stringify({ music: a10.music.playing, amb: a10.ambience.playing, renderMs: a10.music.renderMs }));
check('after the crossfade: one music loop and one bed again', a10.engine.loops === 2 && a10.music.fading === 0 && a10.ambience.fading === 0, JSON.stringify({ loops: a10.engine.loops, fading: [a10.music.fading, a10.ambience.fading] }));
const rendersBefore = (await au(A)).music.renders.length;
await A.evaluate(async () => {
  const k = window.koreez;
  for (let i = 0; i < 12; i++) { k.setEnvironment(i % 2 ? 'christmas' : 'classic'); k.setEvening(i % 3 === 0); await new Promise((r) => setTimeout(r, 150)); }
  k.setEnvironment('classic'); k.setEvening(true);
});
await A.waitForFunction(() => { const a = window.koreez.audio(); return a.music.playing === 'classic-evening' && a.ambience.playing === 'classic-evening'; }, null, { timeout: 40000 }).catch(() => {});
await sleep(6000);
a10 = await au(A);
check('rapid switching (24 changes in 2 s) settles on the right preset with no doubled loops', a10.music.playing === 'classic-evening' && a10.ambience.playing === 'classic-evening' && a10.engine.loops === 3 && a10.ambience.beds === 2 && a10.music.fading === 0 && a10.ambience.fading === 0,
  JSON.stringify({ loops: a10.engine.loops, beds: a10.ambience.beds, music: a10.music.playing, amb: a10.ambience.playing, renders: a10.music.renders, cached: a10.music.cached }));
check('music keeps at most two rendered tracks cached', a10.music.cached.length <= 2, JSON.stringify(a10.music.cached));
const rapid = a10.music.renders.slice(rendersBefore);
check('renders queued for looks that were already left are skipped, not run (no track rendered twice)', a10.music.skipped > 0 && new Set(rapid).size === rapid.length, JSON.stringify({ skipped: a10.music.skipped, rendered: rapid }));
// Music volume 0: the loop is released; back up: it plays again.
await A.evaluate(() => window.koreez.setAudio({ music: 0 }));
await sleep(5500);
const m0 = await au(A);
await A.evaluate(() => window.koreez.setAudio({ music: 0.3 }));
await A.waitForFunction(() => window.koreez.audio().music.playing === 'classic-evening', null, { timeout: 20000 }).catch(() => {});
const m1 = await au(A);
check('music at 0 % stops and releases the loop; turned up it plays again', m0.music.playing === null && m0.engine.loops === 2 && m1.music.playing === 'classic-evening', JSON.stringify({ off: [m0.music.playing, m0.engine.loops], on: m1.music.playing }));

// --- 11. Pause menu and hidden tab -----------------------------------------------------------------------
await capture(A);
await A.evaluate(() => document.exitPointerLock());
await A.waitForFunction(() => window.koreez.escMenu(), null, { timeout: 3000 }).catch(() => {});
await sleep(500);
const ep = await eng(A);
check('pause menu: music and ambience ducked (effects unchanged)', ep.paused && near(ep.channels.music, 0.09 * 0.45, 0.01) && near(ep.channels.ambience, 0.16 * 0.45, 0.01) && near(ep.channels.sfx, 0.5625, 0.01), JSON.stringify(ep.channels));
check('pause menu has the audio settings too', await A.evaluate(() => { document.getElementById('esc-audio').click(); return !document.getElementById('esc-audio-panel').hidden; }));
await capture(A);
await sleep(500);
check('back in the game: full volume again', !(await eng(A)).paused && near((await eng(A)).channels.music, 0.09, 0.01));
const setHidden = (p, h) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, h);
await setHidden(A, true);
await sleep(600);
const eh = await eng(A);
const hiddenPlay = await A.evaluate(() => [window.koreez.playSound('swing'), window.koreez.playSound('toss'), window.koreez.playSound('jump')]);
const eh2 = await eng(A);
check('hidden tab: the context is suspended and new sounds are dropped (nothing queued for later)', eh.contextState === 'suspended' && hiddenPlay.every((x) => x === false) && eh2.dropped - eh.dropped === 3, JSON.stringify({ ctx: eh.contextState, dropped: eh2.dropped - eh.dropped }));
await setHidden(A, false);
await A.waitForFunction(() => window.koreez.audio().engine.contextState === 'running', null, { timeout: 5000 }).catch(() => {});
const ev = await eng(A);
// A sound that was playing when the tab was hidden may finish; nothing new starts.
check('visible again: resumed with no burst of old sounds', ev.contextState === 'running' && ev.voices <= eh.voices && ev.started === eh2.started, JSON.stringify({ ctx: ev.contextState, voices: ev.voices, started: ev.started - eh2.started }));

// --- 12. No accumulation -------------------------------------------------------------------------------
const heap = (p) => p.evaluate(async () => { window.gc?.(); await new Promise((r) => setTimeout(r, 100)); window.gc?.(); return +(performance.memory.usedJSHeapSize / 1048576).toFixed(2); });
const ids = await A.evaluate(() => Object.keys(window.koreez.audioLevels()).filter((k) => !['town-bell', 'owl', 'jingle', 'bird-chirp'].includes(k)));
const burst = (n) => A.evaluate(([ids, n]) => { for (let i = 0; i < n; i++) window.koreez.playSound(ids[i % ids.length], i % 2 ? { x: 2 + (i % 7), y: 0, z: 12 } : undefined); }, [ids, n]);
// Warm-up (first-use allocations, and whatever the page was still doing after the hidden-tab check).
await burst(60);
await sleep(3000);
const h0 = await heap(A);
const ea = await eng(A);
const renders0 = await A.evaluate(() => { const a = window.koreez.audio(); return a.music.renders.length + ':' + a.ambience.switches; });
for (let round = 0; round < 4; round++) { await burst(60); await sleep(200); }
const eb = await eng(A);
for (let round = 0; round < 16; round++) { await burst(60); await sleep(200); }
await sleep(3000);
const ec = await eng(A);
const h1 = await heap(A);
check('240 sounds fired at once: never more than 24 voices, extras cut or skipped', eb.peakVoices <= 24 && eb.stolen + eb.limited > ea.stolen + ea.limited, JSON.stringify({ peak: eb.peakVoices, stolen: eb.stolen - ea.stolen, limited: eb.limited - ea.limited }));
check('every finished voice is released (voices back to 0, started = finished)', ec.voices === 0 && ec.started === ec.finished && ec.loops === ea.loops, JSON.stringify({ voices: ec.voices, started: ec.started, finished: ec.finished, loops: ec.loops }));
const renders1 = await A.evaluate(() => { const a = window.koreez.audio(); return a.music.renders.length + ':' + a.ambience.switches; });
await sleep(5000);
const h2 = await heap(A);
check('no memory growth from repeated sounds (1200 more after a warm-up)', h1 - h0 < 3, `${h0} → ${h1} → ${h2} MB (5 s later)`);
check('no music or ambience renders left running in the background once the look settled', renders0 === renders1, `${renders0} → ${renders1} (music renders:ambience switches)`);

// --- 13. Disconnect and reconnect ----------------------------------------------------------------------
await stand(B, -2, 12, 0);
await stand(A, 2, 12, 0);
const ar0 = await au(A);
await A.evaluate(() => window.koreez.netDrop());
await A.waitForFunction(() => window.koreez.net().status !== 'connected', null, { timeout: 5000 }).catch(() => {});
await A.waitForFunction(() => window.koreez.net().status === 'connected', null, { timeout: 20000 }).catch(() => {});
await sleep(1500);
const ar1 = await au(A);
check('reconnect: music and ambience untouched (same loops, no restart, no duplicate)', ar1.engine.loops === ar0.engine.loops && ar1.music.switches === ar0.music.switches && ar1.ambience.switches === ar0.ambience.switches && ar1.music.playing === ar0.music.playing,
  JSON.stringify({ loops: [ar0.engine.loops, ar1.engine.loops], switches: [ar0.music.switches, ar1.music.switches, ar0.ambience.switches, ar1.ambience.switches] }));
const srA = ar1.steps.remote;
await capture(B);
await hold(B, ['KeyW'], 2000);
await sleep(300);
check('after reconnecting, remote players are heard again', (await au(A)).steps.remote - srA >= 3, `${(await au(A)).steps.remote - srA} steps`);
check('reconnect plays no stray sounds (no respawn, knockout or pickup cues)', !Object.keys(diff(ar0.played, ar1.played)).some((k) => /respawn|ko-|pickup|flame-get|snowman|scoop/.test(k)), JSON.stringify(diff(ar0.played, ar1.played)));

// --- 14. Persistence across a refresh ------------------------------------------------------------------
await B.evaluate(() => window.koreez.setAudio({ master: 0.6, music: 0.55, ambience: 0.2, sfx: 0.9, muted: true }));
await B.reload();
await loaded(B);
const sB = await B.evaluate(() => window.koreez.audioSettings());
const ui = await B.evaluate(() => ({ music: document.querySelector('#esc-audio-panel input[data-channel=music]').value, mute: document.querySelector('#cz-audio-panel [data-role=mute]').checked, btn: document.getElementById('mute-btn').textContent }));
check('settings restored after a refresh (values, sliders, mute button)', sB.master === 0.6 && sB.music === 0.55 && sB.ambience === 0.2 && sB.sfx === 0.9 && sB.muted && ui.music === '55' && ui.mute && ui.btn === '🔇', JSON.stringify({ sB, ui }));
await B.click('#nickname');
await B.waitForFunction(() => window.koreez.audio().engine.state === 'running', null, { timeout: 5000 }).catch(() => {});
await sleep(300);
const cB = (await eng(B)).channels;
check('… and applied when audio starts (muted master, saved channel volumes)', cB.master < 0.005 && near(cB.music, 0.3025, 0.01) && near(cB.sfx, 0.81, 0.01), JSON.stringify(cB));
await enter(B, 'Talker');
await B.keyboard.press('KeyM');
await sleep(300);
check('M key toggles mute in the game', !(await B.evaluate(() => window.koreez.audioSettings().muted)) && near((await eng(B)).channels.master, 0.36, 0.01));
await B.evaluate(() => window.koreez.setAudio({ defaults: true }));

// --- 15. Optional audio files: fetched and decoded once ----------------------------------------------------
const file = await A.evaluate(async () => {
  // A 0.25 s 440 Hz WAV made here, served from a blob URL.
  const rate = 22050, n = Math.round(rate * 0.25), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((i / rate) * 2 * Math.PI * 440) * 8000, true);
  const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  const before = window.koreez.audio().engine.fileFetches;
  const d1 = await window.koreez.loadAudioFile(url), d2 = await window.koreez.loadAudioFile(url);
  return { d1, d2, fetches: window.koreez.audio().engine.fileFetches - before };
});
check('audio files are decoded once and cached', near(file.d1, 0.25, 0.01) && file.d2 === file.d1 && file.fetches === 1, JSON.stringify(file));

// --- Done ----------------------------------------------------------------------------------------------------
check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
const final = await au(A);
console.log('\nengine', JSON.stringify(final.engine));
console.log('music', JSON.stringify(final.music));
console.log('ambience', JSON.stringify(final.ambience));
for (const b of browsers) await b.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
