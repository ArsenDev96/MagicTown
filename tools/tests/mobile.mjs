// Phases 3.16.1–3.16.2: the mode-first entry flow, the room's character panel, and mobile play
// (touch controls, responsive menus, orientation, the compact HUD) next to desktop play.
//
//   node tools/tests/mobile.mjs [baseUrl] [--shots DIR]
//
// baseUrl defaults to http://localhost:5173/ (`npm run dev`). Against a production build pass its
// URL, e.g. http://localhost:3000/ after `npm run build` and `SOLO_TESTING=1 npm start`: the suite
// starts rounds alone ("Start solo"), so the server must allow it (the dev server does).
// --shots saves the screenshots (docs/screenshots/phase3/mobile/ in the repository).
//
// EMULATION, NOT A PHONE: Chrome's device emulation (touch events, a coarse pointer, mobile
// viewports and device pixel ratios) drives everything here, with real multi-touch sequences sent
// through the DevTools protocol (Input.dispatchTouchEvent). It checks layout, input routing and
// protocol behaviour; it cannot check a real GPU's frame rate, Safari's own behaviour, notches and
// safe areas, the on-screen keyboard or real fingers. Those need a physical device (see
// tools/tests/README.md, "Physical-device checklist").
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const base = args[0] ?? 'http://localhost:5173/';
if (shots) mkdirSync(shots, { recursive: true });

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
const perfRows = [];
let gpuName = '';

// --- Devices ---------------------------------------------------------------------------------
// Representative viewports (CSS pixels) and pixel ratios.
const PHONE_LANDSCAPE = { width: 844, height: 390 }; // iPhone 12–14 class, landscape
const PHONE_PORTRAIT = { width: 390, height: 844 };
const ANDROID_LANDSCAPE = { width: 915, height: 412 }; // large Android phone, landscape
const SMALL_LANDSCAPE = { width: 667, height: 375 }; // iPhone SE class, landscape
const TABLET = { width: 1180, height: 820 }; // iPad Air class, landscape
const DESKTOP = { width: 1366, height: 768 };

const browsers = [];
async function page(label, { viewport = DESKTOP, mobile = false, touch = mobile, dpr = 1, query = '', init = null } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: touch });
  const p = await ctx.newPage();
  if (init) await p.addInitScript(init);
  p.label = label;
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`);
    if (!gpuName && /GPU:/.test(m.text())) gpuName = m.text().replace(/^.*GPU:\s*/, '');
  });
  await load(p, query);
  return p;
}
async function load(p, query = '') {
  await p.goto(`${base}${query}`);
  await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await p.evaluate(() => { window.__noReload = 1; });
}
const K = (p, fn, arg) => p.evaluate(fn, arg);
const L = (p) => p.evaluate(() => window.koreez.lobby());
const IN = (p) => p.evaluate(() => window.koreez.input());
const waitL = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const shot = async (p, name, opts = {}) => { if (shots) await p.screenshot({ path: join(shots, name), scale: 'css', ...opts }); };
const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const overlap = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const hspeed = (v) => Math.hypot(v.x, v.z);

/**
 * Real multi-touch through the DevTools protocol. Every call sends the full set of fingers down;
 * Chrome turns the difference from the previous set into touchstart/move/end for each finger, and
 * those into pointer events (pointerType "touch"), as on a phone.
 */
async function fingers(p) {
  const s = await p.context().newCDPSession(p);
  const pts = new Map();
  const send = (type) => s.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts].map(([id, q]) => ({ x: q.x, y: q.y, id, radiusX: 6, radiusY: 6, force: 1 })) });
  return {
    async down(id, x, y) { pts.set(id, { x, y }); await send('touchStart'); },
    async move(id, x, y, steps = 5) {
      const a = { ...pts.get(id) };
      for (let i = 1; i <= steps; i++) {
        pts.set(id, { x: a.x + ((x - a.x) * i) / steps, y: a.y + ((y - a.y) * i) / steps });
        await send('touchMove');
        await sleep(16);
      }
    },
    async up(id) {
      pts.delete(id);
      if (pts.size) await send('touchMove');
      else await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async cancel() { pts.clear(); await s.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); },
    async tap(x, y) { await this.down(99, x, y); await sleep(40); await this.up(99); },
    cdp: s,
  };
}
/** Taps a touch button by its on-screen rectangle (a real finger, not the test hook). */
async function tapButton(p, f, action) {
  const b = (await IN(p)).buttons[action];
  if (!b?.rect) return false;
  const c = center(b.rect);
  await f.tap(c.x, c.y);
  await sleep(80);
  return true;
}

/** Everything a screen shows must fit: no sideways scrolling, the listed actions inside the view. */
async function fits(p, sels) {
  return p.evaluate((sels) => {
    const vw = innerWidth, vh = innerHeight;
    const bad = [];
    if (document.documentElement.scrollWidth > vw + 1) bad.push(`page ${document.documentElement.scrollWidth}>${vw}`);
    for (const s of sels) {
      const e = document.querySelector(s);
      if (!e || e.hidden || !e.offsetParent) { bad.push(`${s} hidden`); continue; }
      const r = e.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1 || r.width < 1) bad.push(`${s} @${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    // Panels never overflow sideways.
    for (const e of document.querySelectorAll('.lb-panel, .lb-bar, .lb-head, .cz-panel, .st-card, .rs-card, .esc-menu, .cz-entry')) {
      if (e.offsetParent && e.scrollWidth > e.clientWidth + 2) bad.push(`${e.className.split(' ')[0]} overflows ${e.scrollWidth}>${e.clientWidth}`);
    }
    return bad;
  }, sels);
}
/** The smallest visible button height among the selectors (touch targets). */
const minTarget = (p, sel) => p.evaluate((sel) => Math.min(...[...document.querySelectorAll(sel)].filter((e) => e.offsetParent && !e.hidden).map((e) => e.getBoundingClientRect().height)), sel);

// =============================================================================================
head('device detection');
const M = await page('phone', { viewport: PHONE_PORTRAIT, mobile: true, dpr: 3 });
const D = await page('desktop', { viewport: DESKTOP });
{
  const m = await IN(M), d = await IN(D);
  check('phone: touch, coarse pointer, handheld; touch controls are the way of playing', m.device.touch && m.device.coarse && m.device.handheld && m.touchUi, JSON.stringify(m.device));
  check('desktop: no touch UI, mouse and keyboard', !d.device.handheld && !d.touchUi && d.device.fine, JSON.stringify(d.device));
  check('the phone gets the handheld class (capability, not user agent)', await K(M, () => document.documentElement.classList.contains('handheld')));
  const ua = await K(M, () => navigator.userAgent);
  info('phone user agent (not used for detection)', ua.slice(0, 80));
  const q = await K(M, () => window.koreez.quality());
  check('phone: Auto graphics starting on Low features', q.mode === 'auto' && q.features === 'low', JSON.stringify(q));
  check('phone: render scale capped well under the device pixel ratio (3)', q.renderScale <= 1.25, `renderScale ${q.renderScale}`);
  const dq = await K(D, () => window.koreez.quality());
  info('desktop graphics', JSON.stringify(dq));
}

// =============================================================================================
head('audio after the first touch');
{
  const before = await K(M, () => window.koreez.audio().engine.contextState);
  await M.tap('#nickname');
  const ok = await waitL(M, () => window.koreez.audio().engine.contextState === 'running', null, 4000);
  check('no sound before a gesture, running after the first tap', before !== 'running' && ok, `${before} → ${await K(M, () => window.koreez.audio().engine.contextState)}`);
}

// =============================================================================================
head('1 entry: nickname, Play, Settings');
{
  const w = await K(M, () => ({ step: window.koreez.welcome().step, play: document.getElementById('play').textContent, settings: !!document.getElementById('welcome-settings')?.offsetParent, species: !document.getElementById('cz-species-step').hidden }));
  check('the welcome is just the entry step (no species choice)', w.step === 'entry' && !w.species, JSON.stringify(w));
  check('Play leads to the game modes; Settings is there', /game mode/i.test(w.play) && w.settings, w.play);
  check('portrait phone: entry fits', (await fits(M, ['#nickname', '#play', '#welcome-settings'])).length === 0, (await fits(M, ['#nickname', '#play', '#welcome-settings'])).join());
  check('touch targets ≥ 44 px', (await minTarget(M, '#play, #welcome-settings')) >= 44);
  check('text inputs are 16 px on touch (no zoom on focus)', (await K(M, () => parseFloat(getComputedStyle(document.getElementById('nickname')).fontSize))) >= 16);
  await M.fill('#nickname', 'Pocket');
  await shot(M, '01-welcome.png');
  await M.tap('#welcome-settings');
  check('Settings opens from the welcome', await waitL(M, () => window.koreez.input().settings));
  const f = await fits(M, ['#st-close', '#st-quality']);
  check('settings fit a portrait phone', f.length === 0, f.join());
  await shot(M, '09-settings-portrait.png');
  await M.tap('#st-close');
  check('and close again', await waitL(M, () => !window.koreez.input().settings));
  await M.tap('#play');
  check('Play: the game modes, no species step', await waitL(M, () => { const l = window.koreez.lobby(); return l.visible && l.screen === 'modes' && l.link === 'connected'; }, null, 10000));
  await waitL(M, () => window.koreez.lobby().cards.every((c) => c.art), null, 20000);
  const l = await L(M);
  // Phase 3.19.2: Survival replaced Infection (third card); still three modes.
  check('three modes, all available (Survival replaced Infection in Phase 3.19.2)', l.cards.map((c) => `${c.id}:${c.available}`).join() === 'free-for-all:true,aliens-vs-zombies:true,survival:true');
  check('portrait: modes fit', (await fits(M, ['#lb-to-join', '.lb-card[data-mode="free-for-all"] .lb-card-btn'])).length === 0);
  await shot(M, '02-modes-portrait.png');
}

// =============================================================================================
head('2 create (FFA) and join by code');
let ffaCode = '';
{
  await M.setViewportSize(PHONE_LANDSCAPE);
  await sleep(300);
  check('landscape phone: modes fit, all three cards side by side', (await fits(M, ['#lb-to-join', '.lb-card[data-mode="survival"] .lb-card-btn'])).length === 0
    && (await K(M, () => new Set([...document.querySelectorAll('.lb-card')].map((c) => Math.round(c.getBoundingClientRect().top))).size === 1)));
  await shot(M, '02-modes-landscape.png');
  await M.tap('.lb-card[data-mode="free-for-all"] .lb-card-btn');
  check('Create room screen', (await L(M)).screen === 'create');
  const f = await fits(M, ['#lb-create-go', '#lb-create-back', '#lb-create-join']);
  check('landscape: the Create button stays in view (fields scroll)', f.length === 0, f.join());
  await shot(M, '03-create-landscape.png');
  await M.tap('#lb-create-go');
  check('room created', await waitL(M, () => window.koreez.lobby().screen === 'room'));
  ffaCode = (await L(M)).room.code;
  // The desktop player joins with the code from the AvZ create screen: the room's mode wins.
  await D.fill('#nickname', 'Desk');
  await D.click('#play');
  await waitL(D, () => window.koreez.lobby().link === 'connected');
  await D.click('.lb-card[data-mode="aliens-vs-zombies"] .lb-card-btn');
  await D.click('#lb-create-join');
  check('"Join with a code" from the create screen', (await L(D)).screen === 'join');
  check('the join screen says the room decides the mode', /room’s own game mode|room's own game mode/.test(await K(D, () => document.querySelector('.lb-join-mode')?.textContent ?? '')));
  await D.fill('#lb-code', ffaCode);
  await D.click('#lb-join-go');
  check('joined: the room is Free-for-All even though AvZ was picked first', await waitL(D, () => { const l = window.koreez.lobby(); return l.screen === 'room' && l.room.mode === 'free-for-all'; }));
  check('a toast names the room and its mode', await waitL(D, () => /Free-for-All/.test(window.koreez.lobby().messages.toast), null, 3000), (await L(D)).messages.toast);
}

// =============================================================================================
head('3 FFA: choose a species, customize, ready');
{
  const me = (await L(M)).me;
  check('FFA: the player chooses (policy "choose"), both species buttons', me.policy === 'choose' && me.speciesButtons.length === 2 && me.speciesButtons.every((b) => b.enabled), JSON.stringify(me));
  check('the 3D preview is shown in the room', me.preview);
  const f = await fits(M, ['#lb-ready', '#lb-leave', '#lb-customize']);
  check('landscape: Ready, Leave and Customize in view', f.length === 0, f.join());
  check('species buttons are touch-sized', (await minTarget(M, '.lb-sp-btn')) >= 44);
  await M.tap('.lb-sp-btn[data-species="zombie"]');
  check('tap Zombie: the panel and the server switch', await waitL(M, () => window.koreez.lobby().me.species === 'zombie') && (await waitL(D, () => window.koreez.lobby().room.members.find((m) => m.name === 'Pocket')?.species === 'zombie')));
  // Ready, then Customize: customizing un-readies (the host cannot start on a half-made choice).
  await M.tap('#lb-ready');
  check('ready', await waitL(M, () => window.koreez.lobby().ready.pressed));
  await M.tap('#lb-customize');
  check('Customize: the editor, species free in FFA', await waitL(M, () => { const w = window.koreez.species(); return !document.getElementById('welcome').hidden && w.speciesEdit === 'free'; }));
  check('customizing un-readies the player', await waitL(D, () => !window.koreez.lobby().room.members.find((m) => m.name === 'Pocket').ready));
  const cf = await fits(M, ['#play', '#cz-cancel', '#cz-random']);
  check('landscape customization: Apply and Cancel in view', cf.length === 0, cf.join());
  const czMin = await minTarget(M, '.cz-preset, .cz-swatch, .cz-tab, .cz-chip');
  check('customization targets ≥ 40 px', czMin >= 40, `smallest ${czMin} px`);
  // Drag to rotate the preview by touch.
  const f2 = await fingers(M);
  const st = await K(M, () => { const r = document.getElementById('cz-stage').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const yaw0 = await K(M, () => window.koreez.look().preview?.yaw ?? window.koreez.previewCharacter()?.rotation?.y ?? null);
  await f2.down(1, st.x, st.y);
  await f2.move(1, st.x + 90, st.y);
  await f2.up(1);
  await sleep(200);
  const yaw1 = await K(M, () => window.koreez.look().preview?.yaw ?? window.koreez.previewCharacter()?.rotation?.y ?? null);
  check('drag on the preview turns the character', yaw0 !== null && yaw1 !== null && Math.abs(yaw1 - yaw0) > 0.2, `${yaw0} → ${yaw1}`);
  await shot(M, '04-customize-landscape.png');
  await M.tap('#cz-random');
  const zombieLook = await K(M, () => window.koreez.look().selected);
  await M.tap('#play'); // Apply
  check('Apply: back in the room, the same room', await waitL(M, (c) => { const l = window.koreez.lobby(); return l.visible && l.screen === 'room' && l.room.code === c; }, ffaCode));
  check('the others see the new look', await waitL(D, (body) => window.koreez.lobby().room.members.find((m) => m.name === 'Pocket')?.look?.[0] === body, zombieLook.body), JSON.stringify(zombieLook.body));
  // The alien look is kept separately.
  await M.tap('.lb-sp-btn[data-species="alien"]');
  await waitL(M, () => window.koreez.lobby().me.species === 'alien');
  await M.tap('#lb-customize');
  await waitL(M, () => !document.getElementById('welcome').hidden);
  await M.tap('#cz-random');
  const alienLook = await K(M, () => window.koreez.look().selected);
  await M.tap('#play');
  await waitL(M, () => window.koreez.lobby().screen === 'room' && window.koreez.lobby().visible);
  const saved = await K(M, () => JSON.parse(localStorage.getItem('koreez-town.look') ?? 'null'));
  check('both species looks saved, independently', saved?.looks?.alien?.body === alienLook.body && saved?.looks?.zombie?.body === zombieLook.body, JSON.stringify({ a: saved?.looks?.alien?.body, z: saved?.looks?.zombie?.body }));
  globalThis.looks = { alien: alienLook, zombie: zombieLook };
  await M.tap('#lb-leave');
  await waitL(M, () => window.koreez.lobby().screen === 'modes');
  await D.click('#lb-leave');
  await waitL(D, () => window.koreez.lobby().screen === 'modes');
}

// =============================================================================================
head('4 AvZ: teams decide the species; looks follow the team');
let avzCode = '';
{
  check('Survival: the team (always the aliens) decides the species, like Aliens vs. Zombies', (await K(M, () => window.koreez.characterPolicy('survival'))) === 'team');
  await M.tap('.lb-card[data-mode="aliens-vs-zombies"] .lb-card-btn');
  await M.evaluate(() => { const s = document.getElementById('lb-create-duration'); s.value = '180'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await M.tap('#lb-create-fields .lb-step[aria-label="More players"]');
  await M.tap('#lb-create-fields .lb-step[aria-label="More players"]');
  await M.tap('#lb-create-go');
  check('AvZ room created', await waitL(M, () => window.koreez.lobby().screen === 'room' && window.koreez.lobby().room.mode === 'aliens-vs-zombies'));
  avzCode = (await L(M)).room.code;
  let me = (await L(M)).me;
  check('policy "team": no species buttons, the label names the team', me.policy === 'team' && me.speciesButtons.length === 0 && /Team/.test(me.label), JSON.stringify(me));
  const team = await K(M, () => window.koreez.lobby().room.members.find((m) => m.you || m.name === 'Pocket')?.team);
  const sp = team === 'aliens' ? 'alien' : 'zombie';
  check('auto-assigned a team; the species follows it', me.species === sp, `${team} / ${me.species}`);
  const other = team === 'aliens' ? 'zombies' : 'aliens';
  const otherSp = other === 'aliens' ? 'alien' : 'zombie';
  await M.tap(`.lb-team-join[data-team="${other}"]`);
  check('switching team switches species', await waitL(M, (s) => window.koreez.lobby().me.species === s, otherSp));
  // The room keeps one look per species (the lobby preview and the other players show it).
  const myBody = () => K(M, () => window.koreez.lobby().room.members.find((m) => m.name === 'Pocket')?.look?.[0]);
  check('and loads that species’ saved look (room and preview)', await waitL(M, (body) => window.koreez.lobby().room.members.find((m) => m.name === 'Pocket')?.look?.[0] === body && window.koreez.lobby().me.preview, globalThis.looks[otherSp].body), `${await myBody()} vs ${globalThis.looks[otherSp].body}`);
  await M.tap(`.lb-team-join[data-team="${team}"]`);
  check('and back: the first species and its own look', await waitL(M, ([s, body]) => window.koreez.lobby().me.species === s && window.koreez.lobby().room.members.find((m) => m.name === 'Pocket')?.look?.[0] === body, [sp, globalThis.looks[sp].body]), `${await myBody()}`);
  await M.tap('#lb-customize');
  check('team customization: the species is locked (no "Change species")', await waitL(M, () => window.koreez.species().speciesEdit === 'locked' && !document.getElementById('cz-change-species').offsetParent));
  await M.tap('#cz-cancel');
  await waitL(M, () => window.koreez.lobby().screen === 'room' && window.koreez.lobby().visible);
  // Portrait team lobby.
  await M.setViewportSize(PHONE_PORTRAIT);
  await sleep(400);
  const f = await fits(M, ['#lb-ready', '#lb-leave', '.lb-room-code, #lb-room-code']);
  check('portrait team lobby: Ready and Leave pinned in view', f.length === 0, f.join());
  await K(M, () => document.getElementById('lb-room').scrollTo(0, 0));
  await shot(M, '05-team-lobby-portrait.png');
  await M.setViewportSize(PHONE_LANDSCAPE);
  await sleep(300);
  await K(M, () => document.getElementById('lb-room').scrollTo(0, 0));
  await shot(M, '05-team-lobby-landscape.png');
  me = (await L(M)).me;
  check('the room preview survives the rotation', me.preview);
}

// =============================================================================================
head('5 cross-platform room: desktop joins the phone’s AvZ room');
{
  await D.click('#lb-to-join');
  await D.fill('#lb-code', avzCode);
  await D.click('#lb-join-go');
  check('desktop joined the same room', await waitL(D, (c) => window.koreez.lobby().room?.code === c, avzCode));
  const [mm, dm] = [(await L(M)).room.members, (await L(D)).room.members];
  check('both see two players with the same fields (one protocol, no platform flag)', mm.length === 2 && dm.length === 2 && JSON.stringify(Object.keys(mm[0]).sort()) === JSON.stringify(Object.keys(dm[0]).sort()));
  check('teams balanced automatically (one each)', new Set(dm.map((m) => m.team)).size === 2, dm.map((m) => m.team).join());
  // The host cannot start until everyone is ready.
  await D.click('#lb-ready');
  check('host: Start disabled until the host is ready too', !(await L(M)).start.enabled);
  await M.tap('#lb-ready');
  check('both ready: Start enabled', await waitL(M, () => window.koreez.lobby().start.enabled));
  await M.tap('#lb-start');
  check('both enter the round', await waitL(M, () => window.koreez.lobby().playing, null, 15000) && (await waitL(D, () => window.koreez.lobby().playing, null, 15000)));
  check('GO: both can move', await waitL(M, () => window.koreez.round().controller, null, 10000) && (await waitL(D, () => window.koreez.round().controller, null, 10000)));
  check('they see each other', await waitL(M, () => window.koreez.net().remotes.length === 1, null, 5000) && (await waitL(D, () => window.koreez.net().remotes.length === 1, null, 5000)));
  check('the desktop page shows no touch controls; the phone does', !(await IN(D)).shown && (await IN(M)).shown);
}

// =============================================================================================
head('6 touch controls: layout and HUD');
const F = await fingers(M);
{
  const t = await IN(M);
  const b = t.buttons;
  check('no pointer lock and no "Click to play" on the phone', !(await K(M, () => !!document.pointerLockElement)) && !t.lockHint);
  check('primary, special, jump, sprint, pause, scoreboard shown; interact hidden away from anything', ['primary', 'special', 'jump', 'sprint', 'pause', 'scoreboard'].every((a) => b[a].shown) && !b.interact.shown, JSON.stringify(Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.shown]))));
  const rects = Object.entries(b).filter(([, v]) => v.rect).map(([k, v]) => [k, v.rect]);
  check('every touch button ≥ 44 px and inside the screen', rects.every(([, r]) => r.w >= 44 && r.h >= 44 && r.x >= 0 && r.y >= 0 && r.x + r.w <= PHONE_LANDSCAPE.width && r.y + r.h <= PHONE_LANDSCAPE.height), rects.map(([k, r]) => `${k}:${Math.round(r.w)}`).join(' '));
  check('no two buttons overlap', rects.every(([a, ra], i) => rects.every(([c, rc], j) => j <= i || !overlap(ra, rc))));
  const hud = await K(M, () => ['round-bar', 'snowballs', 'kit', 'abilities', 'notice', 'feed'].map((id) => { const e = document.getElementById(id) ?? document.querySelector('.' + id); if (!e || e.hidden || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return { id, x: r.x, y: r.y, w: r.width, h: r.height }; }).filter(Boolean));
  const stickZone = { x: 0, y: PHONE_LANDSCAPE.height - 150, w: 160, h: 150 };
  const hits = hud.filter((h) => rects.some(([, r]) => overlap(h, r)) || overlap(h, stickZone));
  check('the HUD overlaps no touch button and not the joystick corner', hits.length === 0, hits.map((h) => h.id).join() + ' | ' + hud.map((h) => `${h.id}@${Math.round(h.x)},${Math.round(h.y)}`).join(' '));
  const font = await K(M, () => ({ time: parseFloat(getComputedStyle(document.getElementById('rb-time')).fontSize), bar: parseFloat(getComputedStyle(document.getElementById('round-bar')).fontSize) }));
  check('HUD readable: the timer ≥ 16 px, the bar ≥ 12 px', font.time >= 16 && font.bar >= 12, JSON.stringify(font));
  const r = await K(M, () => window.koreez.round().bar);
  check('round time, personal score and team scores in the bar', r && /\d:\d\d/.test(r.time) && r.score !== null && r.teams?.length === 2 && r.teams.some((x) => x.mine), JSON.stringify(r));
  check('special button shows the ability name', b.special.label.length > 0, b.special.label);
  check('primary shows the attack (no snowballs yet)', !/Throw/.test(b.primary.label), b.primary.label);
  await shot(M, '07-avz-landscape.png');
}

// =============================================================================================
head('7 joystick: dead zone, speed, diagonals, camera-relative');
{
  const start = await K(M, () => window.koreez.player());
  const camYaw = await K(M, () => window.koreez.camera.yaw);
  const home = async () => {
    await K(M, ([s, cy]) => { const k = window.koreez; k.teleport(s.position.x, s.position.z, s.yaw); const c = k.camera; c.yaw = c.targetYaw = cy; c.snap?.(); }, [start, camYaw]);
    await sleep(250);
  };
  const SX = 120, SY = PHONE_LANDSCAPE.height - 110;
  // Dead zone: a tiny drag does nothing.
  await F.down(1, SX, SY);
  await F.move(1, SX + 4, SY - 3, 2);
  await sleep(60);
  let t = await IN(M);
  check('the stick appears under the thumb; a 5 px nudge stays in the dead zone', t.touches.includes('stick') && t.stick.x === 0 && t.stick.y === 0, JSON.stringify(t.stick));
  // Full forward.
  await F.move(1, SX, SY - 80, 4);
  await sleep(700);
  t = await IN(M);
  const pf = await K(M, () => window.koreez.player());
  check('full forward: intent length 1', Math.abs(Math.hypot(t.intent.x, t.intent.y) - 1) < 0.02, JSON.stringify(t.intent));
  const vF = pf.velocity, sF = hspeed(vF);
  check('the player runs', sF > 2, `speed ${sF.toFixed(2)} m/s`);
  await F.up(1);
  await sleep(500);
  const stop = await K(M, () => ({ p: window.koreez.player(), i: window.koreez.input() }));
  check('release: the stick centres, no stuck movement', stop.i.stick.x === 0 && stop.i.stick.y === 0 && stop.i.touches.length === 0 && hspeed(stop.p.velocity) < 0.3, `${hspeed(stop.p.velocity).toFixed(2)} m/s`);
  // Diagonal: same speed, 45° off.
  await home();
  await F.down(1, SX, SY);
  await F.move(1, SX + 57, SY - 57, 4);
  await sleep(700);
  t = await IN(M);
  const pd = await K(M, () => window.koreez.player());
  const sD = hspeed(pd.velocity);
  check('diagonal: intent length 1 (no faster diagonals)', Math.abs(Math.hypot(t.intent.x, t.intent.y) - 1) < 0.02, JSON.stringify(t.intent));
  check('diagonal speed equals straight speed (±5%)', Math.abs(sD / sF - 1) < 0.05, `${sD.toFixed(2)} vs ${sF.toFixed(2)}`);
  const ang = Math.abs(wrap(Math.atan2(pd.velocity.x, pd.velocity.z) - Math.atan2(vF.x, vF.z)));
  check('diagonal heads 45° from forward (camera-relative)', Math.abs(ang - Math.PI / 4) < 0.12, `${(ang * 180 / Math.PI).toFixed(1)}°`);
  await F.up(1);
  // Sprint toggle: on while moving, faster, ends with the stick.
  await home();
  await F.down(1, SX, SY);
  await F.move(1, SX, SY - 80, 3);
  await tapButton(M, F, 'sprint');
  await sleep(700);
  t = await IN(M);
  const sS = hspeed((await K(M, () => window.koreez.player())).velocity);
  check('sprint: toggled on while the stick is held (two fingers), faster', t.sprint && t.intent.sprint && sS > sF * 1.15, `${sS.toFixed(2)} vs ${sF.toFixed(2)}`);
  await F.up(1);
  await sleep(100);
  check('sprint ends with the stick', !(await IN(M)).sprint);
}

// =============================================================================================
head('8 camera drag, simultaneous touches, buttons');
{
  const W = PHONE_LANDSCAPE.width, H = PHONE_LANDSCAPE.height;
  const yaw = () => K(M, () => window.koreez.camera.targetYaw ?? window.koreez.camera.yaw);
  // Right side drag turns the camera.
  let y0 = await yaw();
  await F.down(2, W * 0.62, H * 0.35);
  await F.move(2, W * 0.62 + 100, H * 0.35, 5);
  await F.up(2);
  await sleep(120);
  const d1 = wrap((await yaw()) - y0);
  check('a right-side drag turns the camera', Math.abs(d1) > 0.15, `Δyaw ${d1.toFixed(3)}`);
  // Sensitivity setting.
  await K(M, () => window.koreez.setTouchSettings({ lookSensitivity: 2 }));
  y0 = await yaw();
  await F.down(2, W * 0.62, H * 0.35);
  await F.move(2, W * 0.62 + 100, H * 0.35, 5);
  await F.up(2);
  await sleep(120);
  const d2 = wrap((await yaw()) - y0);
  check('sensitivity 2× turns about twice as far', Math.abs(d2 / d1 - 2) < 0.35, `${d2.toFixed(3)} vs ${d1.toFixed(3)}`);
  await K(M, () => window.koreez.setTouchSettings({ lookSensitivity: 1 }));
  // A drag that starts on a button does not turn the camera.
  const jb = center((await IN(M)).buttons.jump.rect);
  y0 = await yaw();
  await F.down(3, jb.x, jb.y);
  await F.move(3, jb.x - 120, jb.y - 40, 5);
  await F.up(3);
  await sleep(120);
  check('a drag starting on a button does not turn the camera', Math.abs(wrap((await yaw()) - y0)) < 0.01);
  // That drag pressed Jump: land first, or the jump below cannot start (a jump in the air does nothing; the check then saw the
  // landing, y 0.75 → 0.05, as "no jump").
  await waitL(M, () => !window.koreez.player().airborne, null, 3000);
  await sleep(150);
  // Three fingers at once: move + look + jump.
  const SX = 120, SY = H - 110;
  const jumps0 = (await IN(M)).presses.jump;
  await F.down(1, SX, SY);
  await F.move(1, SX, SY - 80, 3);
  y0 = await yaw();
  await F.down(2, W * 0.6, H * 0.3);
  await F.move(2, W * 0.6 + 80, H * 0.3, 4);
  const yBefore = (await K(M, () => window.koreez.player())).position.y;
  await F.down(3, jb.x, jb.y);
  await sleep(160);
  const mid = await K(M, () => ({ i: window.koreez.input(), p: window.koreez.player() }));
  check('three fingers: stick, look and the jump button together', mid.i.touches.includes('stick') && mid.i.touches.includes('look') && mid.i.presses.jump === jumps0 + 1, JSON.stringify(mid.i.touches));
  check('moving, turning and jumping at once', Math.hypot(mid.i.intent.x, mid.i.intent.y) > 0.9 && Math.abs(wrap((await yaw()) - y0)) > 0.1 && (mid.p.position.y > yBefore + 0.05 || mid.p.vy > 0.5), `y ${yBefore.toFixed(2)}→${mid.p.position.y.toFixed(2)} vy ${mid.p.vy.toFixed(2)}`);
  await F.up(3);
  await F.up(2);
  // Cancellation: the system takes the touches (a call, a gesture): nothing stays pressed.
  await F.cancel();
  await sleep(150);
  let t = await IN(M);
  check('touchcancel: stick centred, no touches left', t.stick.x === 0 && t.stick.y === 0 && t.touches.length === 0 && t.intent.x === 0 && t.intent.y === 0);
  await F.down(1, SX, SY);
  await F.move(1, SX + 60, SY - 40, 3);
  await K(M, () => window.dispatchEvent(new Event('blur')));
  await sleep(80);
  t = await IN(M);
  check('the window losing focus ends every touch', t.touches.length === 0 && t.stick.x === 0 && t.stick.y === 0);
  await F.cancel();
  // Primary: the species attack.
  const sw0 = (await K(M, () => window.koreez.player())).swings;
  await tapButton(M, F, 'primary');
  check('primary button: the attack (same handler as a click)', await waitL(M, (s) => window.koreez.player().swings > s, sw0, 2000), `${sw0} → ${(await K(M, () => window.koreez.player())).swings}`);
  // Special: cooldown shown on the button.
  await tapButton(M, F, 'special');
  check('special button: used, cooldown shown with seconds', await waitL(M, () => { const s = window.koreez.input().buttons.special; return /cooling/.test(s.extra) && /\d/.test(s.extra); }, null, 3000), (await IN(M)).buttons.special.extra);
  check('the server agrees (cooldown running)', (await K(M, () => window.koreez.teams().specialLeft)) > 0);
  // Scoreboard and pause.
  await tapButton(M, F, 'scoreboard');
  check('scoreboard button shows the scoreboard', await waitL(M, () => window.koreez.input().scoreboard, null, 1500));
  await shot(M, '08-scoreboard-landscape.png');
  await tapButton(M, F, 'scoreboard');
  check('and hides it', await waitL(M, () => !window.koreez.input().scoreboard, null, 1500));
  check('no page scroll, no zoom after all that', await K(M, () => scrollX === 0 && scrollY === 0 && (visualViewport?.scale ?? 1) === 1 && document.scrollingElement.scrollTop === 0));
}

// =============================================================================================
head('9 contextual interact: refill and snowmen');
{
  const sp = await K(M, () => window.koreez.supplyPosition(0));
  await K(M, (s) => window.koreez.teleport(s.x + 1.4, s.z, -Math.PI / 2), sp);
  check('near a snow pile: the interact button offers a refill', await waitL(M, () => /Refill/.test(window.koreez.input().buttons.interact.label) && window.koreez.input().buttons.interact.shown, null, 3000), JSON.stringify((await IN(M)).buttons.interact));
  const n0 = (await K(M, () => window.koreez.snowballs())).count;
  await tapButton(M, F, 'interact');
  check('tap: snowballs refilled', await waitL(M, (n) => window.koreez.snowballs().count > n, n0, 3000));
  check('then "Snowballs full", disabled', await waitL(M, () => /full/i.test(window.koreez.input().buttons.interact.label), null, 3000));
  const t = await IN(M);
  check('primary becomes Throw with the count on it', /Throw/.test(t.buttons.primary.label) && Number(t.buttons.primary.extra) === (await K(M, () => window.koreez.snowballs().count)), `${t.buttons.primary.label} ${t.buttons.primary.extra}`);
  await shot(M, '08-controls-hud-landscape.png');
  const c0 = (await K(M, () => window.koreez.snowballs())).count;
  await tapButton(M, F, 'primary');
  check('primary throws a snowball', await waitL(M, (c) => window.koreez.snowballs().count === c - 1, c0, 3000));
  // A standing snowman nearby.
  const pose = await K(M, () => { const s = window.koreez.scene.getObjectByName('snowman-0'); return s && { x: s.position.x, z: s.position.z, yaw: s.rotation.y }; });
  if (pose) {
    await K(M, (s) => window.koreez.teleport(s.x + Math.sin(s.yaw) * 2.4, s.z + Math.cos(s.yaw) * 2.4, s.yaw + Math.PI), pose);
    check('near a snowman: "Knock over snowman"', await waitL(M, () => /snowman/i.test(window.koreez.input().buttons.interact.label) && window.koreez.input().buttons.interact.shown, null, 3000), (await IN(M)).buttons.interact.label);
    const a0 = (await K(M, () => window.koreez.snowmen())).active.length;
    await tapButton(M, F, 'interact');
    check('tap: it falls', await waitL(M, (a) => window.koreez.snowmen().active.length > a, a0, 3000));
    check('the button goes away once nothing is in reach', await waitL(M, () => !window.koreez.input().buttons.interact.shown || !/snowman/i.test(window.koreez.input().buttons.interact.label), null, 3000));
  } else check('a snowman to test with', false, 'no snowman-0 in the scene');
}

// =============================================================================================
head('10 desktop controls unchanged');
{
  await D.bringToFront();
  await D.keyboard.down('KeyW');
  await sleep(500);
  const i = await IN(D);
  const v = hspeed((await K(D, () => window.koreez.player())).velocity);
  await D.keyboard.up('KeyW');
  check('W: forward intent, the player runs', i.intent.y === 1 && v > 2, `${JSON.stringify(i.intent)} ${v.toFixed(2)}`);
  await D.keyboard.down('KeyW');
  await D.keyboard.down('KeyD');
  await sleep(400);
  const di = (await IN(D)).intent;
  await D.keyboard.up('KeyW');
  await D.keyboard.up('KeyD');
  check('W+D: diagonal intent of length 1', Math.abs(Math.hypot(di.x, di.y) - 1) < 0.01, JSON.stringify(di));
  const y0 = (await K(D, () => window.koreez.player())).position.y;
  await D.keyboard.press('Space');
  check('Space jumps', await waitL(D, (y) => window.koreez.player().position.y > y + 0.05, y0, 1500));
  await D.keyboard.press('KeyQ');
  check('Q uses the special ability', await waitL(D, () => window.koreez.teams().specialLeft > 0, null, 2000));
  // E near a snowman does not knock it over on desktop (E is the refill key only).
  const pose = await K(D, () => { const s = window.koreez.scene.getObjectByName('snowman-1'); return s && { x: s.position.x, z: s.position.z, yaw: s.rotation.y }; });
  if (pose) {
    await K(D, (s) => window.koreez.teleport(s.x + Math.sin(s.yaw) * 2.4, s.z + Math.cos(s.yaw) * 2.4, s.yaw + Math.PI), pose);
    await sleep(300);
    const a0 = (await K(D, () => window.koreez.snowmen())).active.length;
    await D.keyboard.press('KeyE');
    await sleep(500);
    check('E does not knock over a snowman (refill key only, as before)', (await K(D, () => window.koreez.snowmen())).active.length === a0);
  }
  check('no touch controls on the desktop page through all of it', !(await IN(D)).shown);
  await M.bringToFront();
}

// =============================================================================================
head('11 pause, settings, orientation, reconnect');
{
  await tapButton(M, F, 'pause');
  check('pause button opens the menu; the touch controls step aside', await waitL(M, () => window.koreez.lobby().menu && !window.koreez.input().shown, null, 2000));
  const f = await fits(M, ['#esc-resume', '#esc-settings', '#esc-leave']);
  check('landscape: the pause menu fits', f.length === 0, f.join());
  check('pause menu buttons ≥ 44 px', (await minTarget(M, '#esc-menu .cz-btn')) >= 44);
  await shot(M, '06-pause-landscape.png');
  await M.tap('#esc-settings');
  check('All settings from the pause menu', await waitL(M, () => window.koreez.input().settings));
  const sf = await fits(M, ['#st-close']);
  check('settings fit landscape', sf.length === 0, sf.join());
  await shot(M, '09-settings-landscape.png');
  await M.tap('#st-close');
  await waitL(M, () => !window.koreez.input().settings);
  if (await K(M, () => window.koreez.lobby().menu)) await M.tap('#esc-resume');
  check('resume: the controls are back', await waitL(M, () => !window.koreez.lobby().menu && window.koreez.input().shown, null, 3000));
  // Orientation: portrait suggests turning; nothing reloads or resets.
  const before = await K(M, () => ({ code: window.koreez.lobby().room.code, look: JSON.stringify(window.koreez.look().applied), you: window.koreez.net().you?.id }));
  await F.down(1, 120, 280);
  await F.move(1, 120, 200, 3);
  await M.setViewportSize(PHONE_PORTRAIT);
  await K(M, () => window.dispatchEvent(new Event('orientationchange')));
  await sleep(500);
  let t = await IN(M);
  check('portrait: a rotate suggestion (not a block), the game still runs', t.rotateHint && t.shown && (await K(M, () => window.koreez.lobby().playing)));
  check('rotation ended the touch: no stuck movement', t.stick.x === 0 && t.stick.y === 0 && t.touches.length === 0);
  await F.cancel();
  const pf = await K(M, () => { const out = []; const r = (id) => { const e = document.getElementById(id); return e && !e.hidden && e.offsetParent ? e.getBoundingClientRect() : null; }; const bar = r('round-bar'), hint = r('rotate-hint'); if (bar && (bar.right > innerWidth + 1 || bar.left < -1)) out.push('round bar off screen'); if (hint && (hint.right > innerWidth + 1)) out.push('hint off screen'); if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page overflow'); return out; });
  check('portrait HUD fits', pf.length === 0, pf.join());
  await shot(M, '07-avz-portrait.png');
  await M.tap('#rotate-dismiss');
  check('the suggestion can be dismissed', await waitL(M, () => !window.koreez.input().rotateHint, null, 1500));
  await M.setViewportSize(PHONE_LANDSCAPE);
  await K(M, () => window.dispatchEvent(new Event('orientationchange')));
  await sleep(400);
  const after = await K(M, () => ({ code: window.koreez.lobby().room.code, look: JSON.stringify(window.koreez.look().applied), you: window.koreez.net().you?.id, reload: window.__noReload }));
  check('after two rotations: same room, same character, same player, no reload', after.code === before.code && after.look === before.look && after.you === before.you && after.reload === 1);
  // A dropped connection (a phone switching networks).
  await K(M, () => window.koreez.netDrop());
  check('connection dropped and restored: back in the same room, still playing', await waitL(M, (c) => window.koreez.net().status === 'connected' && window.koreez.lobby().room?.code === c && window.koreez.lobby().playing, before.code, 15000));
  check('the desktop player still sees the phone player', await waitL(D, () => window.koreez.net().remotes.length === 1, null, 8000));
}

// =============================================================================================
head('12 other phone sizes');
{
  for (const [name, vp] of [['Android 915×412', ANDROID_LANDSCAPE], ['small 667×375', SMALL_LANDSCAPE]]) {
    await M.setViewportSize(vp);
    await sleep(400);
    const t = await IN(M);
    const rects = Object.values(t.buttons).filter((b) => b.rect).map((b) => b.rect);
    const ok = rects.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= vp.width && r.y + r.h <= vp.height) && rects.every((a, i) => rects.every((b, j) => j <= i || !overlap(a, b)));
    const bar = await K(M, () => { const r = document.getElementById('round-bar').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    check(`${name}: buttons on screen, apart, clear of the round bar`, ok && rects.every((r) => !overlap(r, bar)));
    if (vp === SMALL_LANDSCAPE) {
      await tapButton(M, F, 'pause');
      await waitL(M, () => window.koreez.lobby().menu);
      const f = await fits(M, ['#esc-resume']);
      check(`${name}: pause menu fits`, f.length === 0, f.join());
      await M.tap('#esc-resume');
      await waitL(M, () => !window.koreez.lobby().menu);
    }
  }
  await M.setViewportSize(PHONE_LANDSCAPE);
  await sleep(300);
}

// =============================================================================================
head('13 performance (emulated; headless Chrome on this machine)');
{
  // DOM writes per second with nobody touching anything (HUD updates are change-only).
  const muts = async (p) => p.evaluate(async () => {
    let n = 0;
    const app = document.getElementById('app');
    const mo = new MutationObserver((list) => { for (const m of list) if (!m.target.closest?.('.labels') && !(m.target.parentElement?.closest?.('.labels'))) n++; });
    mo.observe(app, { subtree: true, childList: true, attributes: true, characterData: true });
    await new Promise((r) => setTimeout(r, 3000));
    mo.disconnect();
    return n / 3;
  });
  const mPerSec = await muts(M);
  check('phone: few DOM writes per second while idle (no per-frame DOM updates)', mPerSec < 25, `${mPerSec.toFixed(1)}/s`);
  // Both measured from the same spot and camera (the town spawn, looking down the main street), so
  // the draw calls and triangles compare like for like.
  const spot = await K(M, () => { const s = window.koreez.world().spawn; return { x: s.x, z: s.z }; });
  for (const [label, p] of [['phone 844×390 @3x', M], ['desktop 1366×768', D]]) {
    await p.bringToFront();
    await K(p, (s) => { const k = window.koreez; k.teleport(s.x, s.z, 0); const c = k.camera; c.yaw = c.targetYaw = Math.PI; c.pitch = c.targetPitch = 0.25; c.snap?.(); }, spot);
    await K(p, () => window.koreez.resetPerf());
    await sleep(5000);
    const s = await K(p, () => ({ perf: window.koreez.perf(), q: window.koreez.quality(), hist: window.koreez.fpsHistory() }));
    const row = { label, fps: Math.round(s.perf.fps), frameMs: +s.perf.frameMs.toFixed(1), cpuMs: +s.perf.cpuMs.toFixed(2), maxFrameMs: +s.perf.maxFrameMs.toFixed(1), calls: s.perf.drawCalls, tris: s.perf.triangles, renderScale: s.q.renderScale, features: s.q.features, mode: s.q.mode };
    perfRows.push(row);
    info('perf', JSON.stringify(row));
  }
  await M.bringToFront();
  // Frame-rate independence: the same run at a quarter of the CPU covers the same ground per second.
  const run = async () => {
    const p0 = await K(M, () => window.koreez.player().position);
    const t0 = Date.now();
    await F.down(1, 120, 280);
    await F.move(1, 120, 200, 2);
    await sleep(1200);
    const p1 = await K(M, () => window.koreez.player().position);
    const dt = (Date.now() - t0) / 1000;
    await F.up(1);
    await sleep(500);
    return Math.hypot(p1.x - p0.x, p1.z - p0.z) / dt;
  };
  const start = await K(M, () => window.koreez.player());
  const home = () => K(M, (s) => window.koreez.teleport(s.position.x, s.position.z, s.yaw), start);
  const normal = await run();
  await home();
  await sleep(300);
  await F.cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const slowFps = await K(M, async () => { window.koreez.resetPerf(); await new Promise((r) => setTimeout(r, 1500)); return window.koreez.perf().fps; });
  const slow = await run();
  await F.cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await home();
  check('game speed does not depend on the frame rate (4× CPU throttling: same metres per second ±15%)', Math.abs(slow / normal - 1) < 0.15, `${normal.toFixed(2)} vs ${slow.toFixed(2)} m/s at ${slowFps} fps`);
  // A hidden page: the audio pauses and every touch ends (the browser stops drawing by itself).
  await K(M, () => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(200);
  const hid = await K(M, () => window.koreez.audio().engine);
  check('hidden page: audio paused', hid.hidden === true, JSON.stringify({ hidden: hid.hidden, paused: hid.paused, ctx: hid.contextState }));
  await K(M, () => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(200);
  check('visible again: audio back', (await K(M, () => window.koreez.audio().engine.hidden)) === false);
}

// =============================================================================================
head('14 round results on the phone');
{
  if (shots) {
    // Desktop vs mobile, side by side, in the same round (headless Chrome never locks the mouse,
    // so the desktop page's pause menu is hidden for its picture).
    await D.addStyleTag({ content: '#esc-menu{display:none!important}' });
    await sleep(300);
    const [d, m] = await Promise.all([D.screenshot({ type: 'jpeg', quality: 85 }), M.screenshot({ type: 'jpeg', quality: 85, scale: 'css' })]);
    await D.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent.includes('#esc-menu{display:none') && s.remove()));
    const ctx = await browsers[0].newContext({ viewport: { width: 1366, height: 404 } });
    const sheet = await ctx.newPage();
    const img = (buf, label, w) => `<figure style="flex:${w}"><img src="data:image/jpeg;base64,${buf.toString('base64')}"><figcaption>${label}</figcaption></figure>`;
    await sheet.setContent(`<style>body{margin:0;min-height:100vh;box-sizing:border-box;background:#211a33;display:flex;align-items:flex-start;gap:12px;padding:12px 12px 18px;font:700 15px system-ui;color:#fff}figure{margin:0}img{width:100%;border-radius:10px;display:block}figcaption{margin-top:6px;text-align:center}</style>${img(d, 'Desktop 1366×768: keyboard and mouse', 1366 / 768)}${img(m, 'Phone 844×390 (emulated): touch controls', 844 / 390)}`);
    await sheet.screenshot({ path: join(shots, '11-desktop-vs-mobile.png'), type: 'png' });
    await ctx.close();
  }
  // Whoever is host ends the round (after the reconnect the host may have moved to the desktop).
  const mHost = await K(M, () => !document.getElementById('esc-end-round').hidden);
  const host = mHost ? M : D;
  info('host after the reconnect', mHost ? 'phone' : 'desktop');
  if (mHost) {
    await tapButton(M, F, 'pause');
    await waitL(M, () => window.koreez.lobby().menu);
    await M.tap('#esc-end-round');
  } else await D.click('#esc-end-round');
  check('the round ends: results shown, touch controls hidden', await waitL(M, () => window.koreez.round().results && !window.koreez.input().shown, null, 8000));
  await sleep(1200);
  const f = await fits(M, ['#rs-again', '#rs-lobby']);
  check('landscape results: both buttons in view', f.length === 0, f.join());
  check('results buttons ≥ 44 px', (await minTarget(M, '.rs-actions button')) >= 44);
  await shot(M, '10-results-landscape.png');
  await M.setViewportSize(PHONE_PORTRAIT);
  await sleep(400);
  const fp = await fits(M, ['#rs-again', '#rs-lobby']);
  check('portrait results fit too', fp.length === 0, fp.join());
  await shot(M, '10-results-portrait.png');
  await M.setViewportSize(PHONE_LANDSCAPE);
  await sleep(300);
  if (host === M) await M.tap('#rs-lobby');
  else await D.click('#rs-lobby');
  check('back to the room lobby, same room', await waitL(M, (c) => window.koreez.lobby().screen === 'room' && window.koreez.lobby().room.code === c, avzCode, 8000));
}

// =============================================================================================
head('15 FFA gameplay in landscape, and the returning player');
{
  // Host switches the room to Free-for-All; play alone with the solo test start.
  await D.click('#lb-leave');
  await waitL(D, () => window.koreez.lobby().screen === 'modes');
  await M.tap('#lb-settings .lb-seg-btn[data-mode="free-for-all"]');
  check('room switched to FFA: the species buttons appear', await waitL(M, () => window.koreez.lobby().me.policy === 'choose' && window.koreez.lobby().me.speciesButtons.length === 2));
  const solo = await K(M, () => !document.getElementById('lb-solo').hidden);
  if (solo) {
    await M.tap('#lb-solo');
    check('solo FFA round on the phone', await waitL(M, () => window.koreez.round().controller, null, 15000));
    const t = await IN(M);
    check('FFA: the species kit on the touch buttons (special shown, primary is the species attack)', t.buttons.special.shown && t.buttons.primary.shown && /Energy Pulse|Swipe/i.test(t.buttons.primary.label || ''), JSON.stringify({ s: t.buttons.special.shown, p: t.buttons.primary.label }));
    await sleep(600);
    await F.down(1, 120, 290);
    await F.move(1, 150, 240, 3);
    await sleep(250);
    await shot(M, '06-ffa-landscape.png');
    await F.up(1);
    await tapButton(M, F, 'pause');
    await waitL(M, () => window.koreez.lobby().menu);
    await M.tap('#esc-end');
    await waitL(M, () => window.koreez.lobby().screen === 'room' && !window.koreez.lobby().playing, null, 8000);
  } else info('solo start', 'not offered by this server (SOLO_TESTING off): FFA gameplay screenshot skipped');
  await M.tap('#lb-leave');
  await waitL(M, () => window.koreez.lobby().screen === 'modes');
  // Returning: reload; nickname, looks and the last mode's settings come back.
  await load(M);
  const w = await K(M, () => ({ nick: document.getElementById('nickname').value, step: window.koreez.welcome().step }));
  check('after a reload: the entry step with the nickname filled in', w.nick === 'Pocket' && w.step === 'entry', JSON.stringify(w));
  await M.tap('#play');
  await waitL(M, () => window.koreez.lobby().screen === 'modes' && window.koreez.lobby().link === 'connected');
  const last = await K(M, () => [...document.querySelectorAll('.lb-card.last')].map((c) => c.dataset.mode));
  check('the last played mode is marked', last.length === 1, last.join());
  await M.tap('.lb-card[data-mode="aliens-vs-zombies"] .lb-card-btn');
  const prefs = { max: await M.inputValue('#lb-create-max'), dur: await M.inputValue('#lb-create-duration') };
  check('AvZ create form restores the last AvZ settings (10 players, 3 min)', prefs.max === '10' && prefs.dur === '180', JSON.stringify(prefs));
  const saved = await K(M, () => window.koreez.look().applied);
  check('the saved look is back without customizing again', saved.body === globalThis.looks[saved.species]?.body, `${saved.species} ${saved.body}`);
}

// =============================================================================================
head('16 tablet and hybrid devices');
{
  const T = await page('tablet', { viewport: TABLET, mobile: true, dpr: 2 });
  const t = await IN(T);
  check('tablet: touch controls (coarse, no fine pointer)', t.device.handheld && t.touchUi, JSON.stringify(t.device));
  await T.fill('#nickname', 'Tab');
  await T.tap('#play');
  await waitL(T, () => window.koreez.lobby().screen === 'modes' && window.koreez.lobby().link === 'connected');
  await waitL(T, () => window.koreez.lobby().cards.every((c) => c.art), null, 20000);
  check('tablet: modes fit', (await fits(T, ['#lb-to-join', '.lb-card[data-mode="free-for-all"] .lb-card-btn'])).length === 0);
  await shot(T, '02-modes-tablet.png');
  await browsers.at(-1).close();
  browsers.pop();
  // A touchscreen laptop: mouse first, a touch switches to touch controls, the mouse switches back.
  // Chrome's touch emulation also makes every pointer coarse; a touchscreen laptop reports a fine
  // primary pointer (its trackpad) as well as touch, so the media queries say so here.
  const laptop = () => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/any-pointer:\s*fine|pointer:\s*fine/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : /pointer:\s*coarse/.test(q) ? { matches: false, media: q, addEventListener() {}, removeEventListener() {} } : mm(q)); };
  const Hy = await page('hybrid', { viewport: DESKTOP, mobile: false, touch: true, init: laptop });
  let h = await IN(Hy);
  info('hybrid device detection', JSON.stringify(h.device));
  check('hybrid (touch + fine pointer): not handheld; starts with mouse and keyboard', h.device.touch && h.device.fine && !h.device.handheld && !h.touchUi, JSON.stringify({ touchUi: h.touchUi, fine: h.device.fine }));
  const hf = await fingers(Hy);
  await hf.tap(600, 300);
  check('a touch switches to the touch controls', await waitL(Hy, () => window.koreez.input().touchUi, null, 2000));
  await Hy.mouse.move(400, 300);
  await Hy.mouse.move(450, 320, { steps: 4 });
  check('moving the mouse switches back', await waitL(Hy, () => !window.koreez.input().touchUi, null, 2000));
  await K(Hy, () => window.koreez.setTouchSettings({ mode: 'on' }));
  check('Settings → Touch controls: Always on wins', await waitL(Hy, () => window.koreez.input().touchUi, null, 1000));
  await Hy.mouse.move(500, 300, { steps: 3 });
  check('even after mouse movement', (await IN(Hy)).touchUi);
  await K(Hy, () => window.koreez.setTouchSettings({ mode: 'off' }));
  check('Off hides them, even after a touch', await waitL(Hy, () => !window.koreez.input().touchUi, null, 1000) && (await (async () => { await hf.tap(600, 300); await sleep(150); return !(await IN(Hy)).touchUi; })()));
  await browsers.at(-1).close();
  browsers.pop();
}

for (const b of browsers) await b.close();
check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
if (perfRows.length) {
  console.log(`\nPerformance (emulated, this machine; GPU: ${gpuName || 'unknown'}):`);
  for (const r of perfRows) console.log(`  ${r.label.padEnd(22)} ${String(r.fps).padStart(3)} fps  frame ${r.frameMs} ms (worst ${r.maxFrameMs})  CPU ${r.cpuMs} ms  ${r.mode}/${r.features}  render scale ${r.renderScale}  draw calls ${r.calls}  triangles ${r.tris}`);
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
