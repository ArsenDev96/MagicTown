// v0.4.0 mobile review: every screen of a solo Survival match on touch phones and a tablet, in landscape and portrait.
// Chrome's device emulation (touch events, coarse pointer, mobile viewport and pixel ratio): layout and input routing, not a
// phone's GPU, Safari or real fingers (see README.md, "Physical-device checklist").
//
// For each size it walks the welcome, the game modes, Create, the room, Settings, then plays: wave 1 (its banner, the HUD, the
// turn-sideways hint in portrait), the pause menu (taps), the upgrade cards (a tap), the boss wave (its banner, the boss bar),
// the results and Play again. At each step it measures what is on screen and checks:
//   - the HUD pieces (touch buttons, the joystick ring, round bar, wave panel, health, minimap, wave banner, boss bar, the
//     turn-sideways hint, the upgrade toast, power-ups, snowballs) do not overlap each other and stay on screen;
//   - every visible button is at least 44 × 44 CSS px (the touch buttons, the menus, the cards, the results);
//   - the page never scrolls or zooms.
//
//   node tools/tests/mobile-review.mjs [serverUrl=http://localhost:3370/] [--shots DIR] [--only 844x390,390x844]
//
// Needs a built page (npm run build) served by (short waves, a boss every third wave, low health so the match ends soon):
//   PORT=3370 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":7000,"playerHealth":60,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":6}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":3,"escortShare":0,"minEscorts":1,"king":{"health":250,"damage":6,"introMs":1500},"slam":{"firstMs":5000,"cooldownMs":6000,"windupMs":1800,"damage":2},"summon":{"firstMs":60000}}}' \
//   node server/index.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const only = opt('--only')?.split(',') ?? null;
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3370/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });

const LANDSCAPE = [[667, 375, 3], [844, 390, 3], [915, 412, 2.625], [932, 430, 3], [1024, 768, 2]];
const SIZES = LANDSCAPE.flatMap(([w, h, dpr]) => [{ w, h, dpr }, { w: h, h: w, dpr }]).filter((s) => !only || only.includes(`${s.w}x${s.h}`));

let failed = 0;
const fails = [];
const check = (name, ok, extra = '') => {
  if (!ok) { failed++; fails.push(name); }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra && !ok ? '  ' + extra : ''}`);
};
const info = (t) => console.log(`INFO  ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Every HUD piece shown during play (one entry per element; the touch buttons each on their own). */
const HUD = {
  pause: '.tc-pause', board: '.tc-board', primary: '.tc-primary', special: '.tc-special', jump: '.tc-jump', sprint: '.tc-sprint', interact: '.tc-interact',
  roundBar: '#round-bar', panel: '.sv-panel', health: '.sv-health', minimap: '#minimap', rotate: '#rotate-hint', banner: '.sv-banner', boss: '.sv-boss',
  toast: '.up-toast', count: '#round-count', kit: '#kit', abilities: '#abilities', snowballs: '#snowballs', out: '.sv-out', notice: '#notice',
};
/** Reported, not failed: the round's GO! (0.9 s as play starts, on desktop too) over whatever is in the middle of the screen. */
const TRANSIENT = new Set(['count']);

/** Runs in the page: the visible HUD rectangles, the joystick ring, every visible button's size, and the scroll state. */
function measure(HUD) {
  const vis = (e) => !!e && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
  const box = (e) => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  /** Inside a panel that scrolls (the button can be scrolled into view). */
  const inScroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return true; } return false; };
  const hud = {};
  for (const [k, s] of Object.entries(HUD)) { const e = document.querySelector(s); if (vis(e)) hud[k] = box(e); }
  const touch = document.getElementById('touch');
  if (vis(touch)) {
    const cs = getComputedStyle(touch, '::before');
    if (cs.content !== 'none' && cs.opacity !== '0') {
      const w = parseFloat(cs.width), h = parseFloat(cs.height), l = parseFloat(cs.left), b = parseFloat(cs.bottom);
      hud.stickRing = { x: Math.round(l), y: Math.round(innerHeight - b - h), w: Math.round(w), h: Math.round(h) };
    }
  }
  const buttons = [...document.querySelectorAll('button, [role="button"], .lb-card-btn, input[type="checkbox"] + span')]
    .filter((e) => e.tagName === 'BUTTON' && vis(e))
    .map((e) => ({ id: e.id || e.className.split(' ').slice(0, 2).join('.') || e.textContent.trim().slice(0, 20), text: e.textContent.trim().slice(0, 24), scrolls: inScroller(e), ...box(e) }));
  const se = document.scrollingElement;
  return { hud, buttons, vw: innerWidth, vh: innerHeight, scroll: { x: scrollX, y: scrollY, sw: se.scrollWidth, sh: se.scrollHeight }, zoom: visualViewport?.scale ?? 1 };
}

const overlaps = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

async function run(size) {
  const tag = `${size.w}x${size.h}`;
  const portrait = size.h > size.w;
  console.log(`\n--- ${tag} @${size.dpr}x ${portrait ? 'portrait' : 'landscape'}`);
  const context = await browser.newContext({
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const waitL = (fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `${tag}-${name}.png`) }); };
  const M = () => page.evaluate(measure, HUD);
  const tap = async (sel) => { await page.locator(sel).first().tap({ timeout: 8000 }); };

  /** The checks every step shares: buttons ≥ 44 px and on screen, no scroll or zoom; the HUD's overlaps (during play). */
  const audit = async (step, { hud = false, buttonsWithin = null, ignore = [] } = {}) => {
    const m = await M();
    const scope = buttonsWithin ? await page.evaluate((s) => [...document.querySelectorAll(`${s} button`)].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0).map((e) => e.id || e.className), buttonsWithin) : null;
    const btns = scope ? m.buttons.filter((b) => scope.includes(b.id) || scope.includes(b.id.replace(/\./g, ' '))) : m.buttons;
    const small = btns.filter((b) => b.w < 44 - 0.5 || b.h < 44 - 0.5).filter((b) => !ignore.includes(b.id));
    check(`${tag} ${step}: buttons at least 44×44`, small.length === 0, JSON.stringify(small.map((b) => `${b.id}"${b.text}" ${b.w}×${b.h}`)));
    const off = btns.filter((b) => !b.scrolls).filter((b) => b.x < -1 || b.y < -1 || b.x + b.w > m.vw + 1 || b.y + b.h > m.vh + 1).filter((b) => !ignore.includes(b.id));
    check(`${tag} ${step}: buttons on screen`, off.length === 0, JSON.stringify(off.map((b) => `${b.id} ${b.x},${b.y} ${b.w}×${b.h}`)));
    check(`${tag} ${step}: no page scroll or zoom`, m.scroll.x === 0 && m.scroll.y === 0 && m.scroll.sw <= m.vw + 1 && m.scroll.sh <= m.vh + 1 && m.zoom === 1, JSON.stringify({ ...m.scroll, zoom: m.zoom }));
    if (hud) {
      const keys = Object.keys(m.hud);
      const bad = [];
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
        const a = keys[i], b = keys[j];
        if (!overlaps(m.hud[a], m.hud[b])) continue;
        if (TRANSIENT.has(a) || TRANSIENT.has(b)) { info(`${tag} ${step}: GO! over ${TRANSIENT.has(a) ? b : a} (0.9 s)`); continue; }
        bad.push(`${a}${JSON.stringify(m.hud[a])} × ${b}${JSON.stringify(m.hud[b])}`);
      }
      check(`${tag} ${step}: HUD pieces clear of each other [${keys.join(' ')}]`, bad.length === 0, bad.join(' | '));
      const outside = keys.filter((k) => { const r = m.hud[k]; return r.x < -1 || r.y < -1 || r.x + r.w > m.vw + 1 || r.y + r.h > m.vh + 1; });
      check(`${tag} ${step}: HUD pieces on screen`, outside.length === 0, outside.map((k) => `${k}${JSON.stringify(m.hud[k])}`).join(' '));
    }
    return m;
  };

  const sv = () => page.evaluate(() => window.koreez.survival());
  const inWave = (w, ms = 40000) => waitL((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, ms);
  /** Defeats the wave's zombies (teleports next to one and swings) until the wave is over. */
  const clear = async (w) => {
    for (let i = 0; i < 160 && (await page.evaluate((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w)); i++) {
      const z = (await page.evaluate(() => window.koreez.bots())).find((b) => b.kind !== 'king');
      if (z) await page.evaluate(([x, zz]) => { window.koreez.teleport(x + 1.1, zz, -Math.PI / 2); window.koreez.swing(); }, [z.targetX, z.targetZ]);
      await sleep(450);
    }
  };

  try {
    // Entry.
    await page.goto(base);
    await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
    await sleep(400);
    await shot('01-welcome');
    await audit('welcome', { buttonsWithin: '#cz-entry-step' });
    await tap('#welcome-settings');
    await waitL(() => window.koreez.input().settings, null, 5000);
    await sleep(300);
    await shot('02-settings');
    await audit('settings', { buttonsWithin: '.settings-sheet' });
    await page.keyboard.press('Escape');
    const closed = await waitL(() => !window.koreez.input().settings, null, 3000);
    if (!closed) { await tap('.settings-sheet .st-close, .settings-sheet [data-close], #st-close'); await waitL(() => !window.koreez.input().settings, null, 3000); }
    await page.fill('#nickname', 'Mobile');
    await tap('#play');
    await waitL(() => window.koreez?.lobby().link === 'connected');
    await sleep(500);
    await shot('03-modes');
    await audit('game modes', { buttonsWithin: '#lb-modes' });
    await tap('.lb-card[data-mode="survival"] .lb-card-btn');
    await page.waitForSelector('#lb-create-go', { state: 'visible' });
    await sleep(300);
    await shot('04-create');
    await audit('create room', { buttonsWithin: '#lb-create-form' });
    await tap('#lb-create-go');
    await waitL(() => window.koreez.lobby().screen === 'room');
    await sleep(800);
    await shot('05-room');
    await audit('room lobby', { buttonsWithin: '#lb-room' });
    // Customization from the room, and back.
    await tap('#lb-customize');
    await waitL(() => window.koreez.welcome().editing, null, 8000);
    await sleep(700);
    await shot('06-customize');
    await audit('customize', { buttonsWithin: '.welcome' });
    await page.evaluate(() => document.getElementById('play').click());
    await waitL(() => !window.koreez.welcome().editing && window.koreez.lobby().screen === 'room', null, 8000);
    await tap('#lb-ready');
    await waitL(() => window.koreez.lobby().start.enabled, null, 8000);
    await tap('#lb-start');
    check(`${tag} the match starts`, await waitL(() => window.koreez.lobby().playing, null, 60000) && await inWave(1));
    await page.evaluate(() => window.koreez.snowfall(false)); // steadier screenshots; the falling snow is measured elsewhere

    // Wave 1: the banner (and in portrait the turn-sideways hint) over the HUD.
    await waitL(() => { const b = document.querySelector('.sv-banner'); return b && !b.hidden; }, null, 5000);
    await sleep(600);
    const w1 = await audit('wave 1 banner', { hud: true, buttonsWithin: '#touch' });
    await shot('07-wave1-banner');
    if (portrait) check(`${tag} portrait: the turn-sideways hint ${size.w <= 600 ? 'shows (a phone)' : 'stays hidden (a tablet)'}`, !!w1.hud.rotate === size.w <= 600);
    await waitL(() => document.querySelector('.sv-banner').hidden, null, 6000);
    await audit('wave 1 HUD', { hud: true, buttonsWithin: '#touch' });
    await shot('08-wave1-hud');

    // Pause (solo: the match freezes), by tapping the pause button; resume by tapping Resume.
    await tap('.tc-pause');
    const paused = await waitL(() => window.koreez.round().menu && window.koreez.round().paused, null, 6000);
    check(`${tag} the pause button pauses the solo match`, paused);
    await sleep(300);
    await shot('09-pause');
    await audit('pause menu', { buttonsWithin: '#esc-menu' });
    await tap('#esc-resume');
    check(`${tag} Resume resumes`, await waitL(() => !window.koreez.round().menu && !window.koreez.round().paused, null, 6000));
    // An interruption (a call, the app switcher): the page is hidden; the solo match pauses and the menu waits on return.
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    const held = await waitL(() => window.koreez.round().paused, null, 4000);
    await page.evaluate(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
    check(`${tag} a hidden page (an interruption) pauses the solo match; the menu is open on return`, held && await waitL(() => window.koreez.round().menu && window.koreez.round().paused, null, 3000));
    await tap('#esc-resume');
    check(`${tag} ... and Resume resumes it`, await waitL(() => !window.koreez.round().menu && !window.koreez.round().paused, null, 6000));

    // The upgrade cards between waves 1 and 2, picked by a tap.
    await clear(1);
    const picker = await waitL(() => window.koreez.upgrades().shown, null, 12000);
    check(`${tag} the upgrade cards show`, picker);
    await sleep(600);
    await shot('10-upgrades');
    await audit('upgrade cards', { hud: false, buttonsWithin: '.up-picker' });
    const fit = await page.evaluate(() => { const r = document.querySelector('.up-picker').getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight }; });
    check(`${tag} the upgrade cards fit the screen`, fit.x >= 0 && fit.y >= 0 && fit.r <= fit.vw && fit.b <= fit.vh, JSON.stringify(fit));
    await tap('.up-card');
    check(`${tag} a tap picks a card`, await waitL(() => !!window.koreez.upgrades().state?.offer?.picked, null, 4000));

    // Wave 2, then the boss wave 3 (no card picked between them: the "chosen for you" note joins the banner).
    check(`${tag} wave 2 starts`, await inWave(2));
    await audit('wave 2 banner', { hud: true, buttonsWithin: '#touch' });
    await clear(2);
    check(`${tag} boss wave 3 starts`, await inWave(3));
    await waitL(() => { const b = document.querySelector('.sv-banner'); return b && !b.hidden && b.classList.contains('boss'); }, null, 6000);
    await sleep(700);
    await audit('boss wave banner', { hud: true, buttonsWithin: '#touch' });
    await shot('11-boss-banner');
    await waitL(() => document.querySelector('.sv-banner').hidden, null, 8000);
    await waitL(() => window.koreez.boss().hud?.shown !== false, null, 3000);
    await sleep(300);
    await audit('boss fight HUD', { hud: true, buttonsWithin: '#touch' });
    await shot('12-boss-hud');
    // The slam warning on the boss bar, when it comes (its chip; the bar shows no chips on short screens).
    for (let end = Date.now() + 12000; Date.now() < end && !(await page.evaluate(() => window.koreez.boss().fx.warning));) {
      const k = (await page.evaluate(() => window.koreez.bots())).find((b) => b.kind === 'king');
      if (k) await page.evaluate(([x, zz]) => window.koreez.teleport(x + 4, zz, -Math.PI / 2), [k.targetX, k.targetZ]);
      await sleep(300);
    }
    check(`${tag} the slam warning shows`, await page.evaluate(() => window.koreez.boss().fx.warning));
    await audit('boss slam warning', { hud: true, buttonsWithin: '#touch' });
    await shot('13-boss-slam');

    // Down: stand on the zombies until the match ends; the results, then Play again.
    for (let end = Date.now() + 120000; Date.now() < end && !(await page.evaluate(() => window.koreez.round().results));) {
      const z = (await page.evaluate(() => window.koreez.bots()))[0];
      if (z) await page.evaluate(([x, zz]) => window.koreez.teleport(x + 0.6, zz, 0), [z.targetX, z.targetZ]);
      await sleep(250);
    }
    const results = await waitL(() => !!window.koreez.round().results, null, 5000);
    check(`${tag} the results show`, results);
    await sleep(1500);
    await page.evaluate(() => document.getElementById('rs-skip')?.checkVisibility() && document.getElementById('rs-skip').click());
    await sleep(800);
    await shot('14-results');
    await audit('results', { buttonsWithin: '#results' });
    const card = await page.evaluate(() => { const c = document.querySelector('.rs-card'); return { sw: c.scrollWidth, cw: c.clientWidth }; });
    check(`${tag} the results fit (no sideways scrolling)`, card.sw <= card.cw + 1, JSON.stringify(card));
    await tap('#rs-again');
    check(`${tag} Play again starts a new match`, await waitL(() => !window.koreez.round().results && window.koreez.survival().state?.wave === 1, null, 40000));
    check(`${tag} no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${tag} the walk-through completes`, false, String(e).split('\n')[0]);
    await shot('99-error').catch(() => {});
  }
  await context.close();
}

for (const s of SIZES) await run(s);
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED:\n  ${fails.join('\n  ')}` : '\nAll mobile review checks passed');
process.exit(failed ? 1 : 0);
