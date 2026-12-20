// v0.4.0 landscape pass: phones held sideways, the way most players play. All three modes by touch, at full-screen sizes, with
// the browser's bars showing (Android Chrome before fullscreen, Safari on an iPhone, which has no fullscreen) and with an iPhone's
// notch and home indicator (the safe-area insets are set on the page, as Safari would report them).
// Chrome's device emulation: layout and input routing, not a phone's GPU, Safari or real fingers.
//
// Free-for-All and Aliens vs. Zombies: the round's HUD, the scoreboard and the pause menu. Survival: wave 1 (banner, then the
// HUD next to a zombie), the upgrade cards, the boss wave (banner, bar, slam warning), being down, the results.
// Every step: buttons at least 44 × 44 and on screen, no scroll or zoom, HUD pieces clear of each other and of the screen edges
// (and of the notch), and, new here, the middle of the screen (where your character and the zombies in front of it are) clear
// of the HUD that stays up during play (wave panel, health, boss bar, round bar, power-ups, snowballs, feed).
//
//   node tools/tests/mobile-landscape.mjs [serverUrl=http://localhost:3370/] [--shots DIR] [--only 667x375,844x340n]
//
// Server: the one in README.md ("v0.4.0 mobile review"), with SOLO_TESTING=1 so a host may start Free-for-All alone.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const only = opt('--only')?.split(',') ?? null;
const modes = opt('--modes')?.split(',') ?? ['free-for-all', 'aliens-vs-zombies', 'survival'];
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3370/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });

/** Landscape phones. `n`: an iPhone's notch (left/right insets) and home indicator (bottom), as Safari reports them sideways. */
const SIZES = [
  { tag: '667x375', w: 667, h: 375, dpr: 2, what: 'iPhone SE size, full screen' },
  { tag: '667x320', w: 667, h: 320, dpr: 2, what: 'iPhone SE in Safari, bars showing' },
  { tag: '740x360', w: 740, h: 360, dpr: 4, what: 'small Android, full screen' },
  { tag: '844x390n', w: 844, h: 390, dpr: 3, inset: { l: 47, r: 47, b: 21 }, what: 'iPhone 14, notch (Home Screen app)' },
  { tag: '844x340n', w: 844, h: 340, dpr: 3, inset: { l: 47, r: 47, b: 21 }, what: 'iPhone 14 in Safari, notch and bars' },
  { tag: '915x360', w: 915, h: 360, dpr: 2.625, what: 'Android Chrome, address bar showing' },
  { tag: '915x412', w: 915, h: 412, dpr: 2.625, what: 'Android, full screen' },
  { tag: '932x430n', w: 932, h: 430, dpr: 3, inset: { l: 59, r: 59, b: 21 }, what: 'iPhone Pro Max, notch' },
].filter((s) => !only || only.includes(s.tag));

let failed = 0;
const fails = [];
const check = (name, ok, extra = '') => {
  if (!ok) { failed++; fails.push(name); }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra && !ok ? '  ' + extra : ''}`);
};
const info = (t) => console.log(`INFO  ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HUD = {
  pause: '.tc-pause', board: '.tc-board', primary: '.tc-primary', special: '.tc-special', jump: '.tc-jump', sprint: '.tc-sprint', interact: '.tc-interact',
  roundBar: '#round-bar', panel: '.sv-panel', health: '.sv-health', minimap: '#minimap', banner: '.sv-banner', boss: '.sv-boss',
  toast: '.up-toast', count: '#round-count', kit: '#kit', abilities: '#abilities', snowballs: '#snowballs', out: '.sv-out', notice: '#notice',
};
/** Reported, not failed: the round's GO! (0.9 s as play starts). */
const TRANSIENT = new Set(['count']);
/** Up all through play (not a banner or a toast): kept out of the middle of the screen. */
const STEADY = ['roundBar', 'panel', 'health', 'boss', 'kit', 'abilities', 'snowballs', 'minimap'];
/** The middle of the screen: your character and the ground just in front of and behind it (fractions of the viewport). */
const MIDDLE = { x0: 0.3, x1: 0.7, y0: 0.36, y1: 0.74 };

function measure(HUD) {
  const vis = (e) => !!e && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
  const box = (e) => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const inScroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return true; } return false; };
  const hud = {};
  for (const [k, s] of Object.entries(HUD)) { const e = document.querySelector(s); if (vis(e)) hud[k] = box(e); }
  const feed = [...document.querySelectorAll('#feed > div')].filter(vis);
  if (feed.length) { const r = feed.map((e) => e.getBoundingClientRect()); const x = Math.min(...r.map((b) => b.x)), y = Math.min(...r.map((b) => b.y)); hud.feed = { x: Math.round(x), y: Math.round(y), w: Math.round(Math.max(...r.map((b) => b.right)) - x), h: Math.round(Math.max(...r.map((b) => b.bottom)) - y) }; }
  const touch = document.getElementById('touch');
  if (vis(touch)) {
    const cs = getComputedStyle(touch, '::before');
    if (cs.content !== 'none' && cs.opacity !== '0') {
      const w = parseFloat(cs.width), h = parseFloat(cs.height), l = parseFloat(cs.left), b = parseFloat(cs.bottom);
      hud.stickRing = { x: Math.round(l), y: Math.round(innerHeight - b - h), w: Math.round(w), h: Math.round(h) };
    }
  }
  const buttons = [...document.querySelectorAll('button')].filter(vis)
    .map((e) => ({ id: e.id || e.className.split(' ').slice(0, 2).join('.') || e.textContent.trim().slice(0, 20), text: e.textContent.trim().slice(0, 24), scrolls: inScroller(e), ...box(e) }));
  const se = document.scrollingElement;
  return { hud, buttons, vw: innerWidth, vh: innerHeight, scroll: { x: scrollX, y: scrollY, sw: se.scrollWidth, sh: se.scrollHeight }, zoom: visualViewport?.scale ?? 1 };
}
const overlaps = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

async function session(size, mode) {
  const tag = `${size.tag} ${mode === 'free-for-all' ? 'FFA' : mode === 'aliens-vs-zombies' ? 'AvZ' : 'Survival'}`;
  const file = (n) => `${size.tag}-${mode === 'free-for-all' ? 'ffa' : mode === 'aliens-vs-zombies' ? 'avz' : 'sv'}-${n}`;
  const context = await browser.newContext({
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: true, hasTouch: true,
    userAgent: size.inset
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  if (size.inset) {
    const { l, r, b } = size.inset;
    await context.addInitScript(([l, r, b]) => {
      addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `:root{--sal:${l}px!important;--sar:${r}px!important;--sab:${b}px!important;--sat:0px!important}`; document.head.append(s); });
    }, [l, r, b]);
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const waitL = (fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `${file(name)}.png`) }); };
  const tap = async (sel) => { await page.locator(sel).first().tap({ timeout: 8000 }); };

  const audit = async (step, { hud = false, buttonsWithin = null, middle = hud } = {}) => {
    const m = await page.evaluate(measure, HUD);
    const scope = buttonsWithin ? await page.evaluate((s) => [...document.querySelectorAll(`${s} button`)].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0).map((e) => e.id || e.className), buttonsWithin) : null;
    const btns = scope ? m.buttons.filter((b) => scope.includes(b.id) || scope.includes(b.id.replace(/\./g, ' '))) : m.buttons;
    const small = btns.filter((b) => b.w < 43.5 || b.h < 43.5);
    check(`${tag} ${step}: buttons at least 44×44`, small.length === 0, JSON.stringify(small.map((b) => `${b.id}"${b.text}" ${b.w}×${b.h}`)));
    const { l = 0, r = 0, b: bi = 0 } = size.inset ?? {};
    const off = btns.filter((b) => !b.scrolls).filter((b) => b.x < l - 1 || b.y < -1 || b.x + b.w > m.vw - r + 1 || b.y + b.h > m.vh + 1);
    check(`${tag} ${step}: buttons on screen${size.inset ? ', clear of the notch' : ''}`, off.length === 0, JSON.stringify(off.map((b) => `${b.id} ${b.x},${b.y} ${b.w}×${b.h}`)));
    check(`${tag} ${step}: no page scroll or zoom`, m.scroll.x === 0 && m.scroll.y === 0 && m.scroll.sw <= m.vw + 1 && m.scroll.sh <= m.vh + 1 && m.zoom === 1, JSON.stringify({ ...m.scroll, zoom: m.zoom }));
    if (hud) {
      const keys = Object.keys(m.hud);
      const bad = [];
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
        const a = keys[i], c = keys[j];
        if (!overlaps(m.hud[a], m.hud[c])) continue;
        if (TRANSIENT.has(a) || TRANSIENT.has(c)) { info(`${tag} ${step}: GO! over ${TRANSIENT.has(a) ? c : a}`); continue; }
        bad.push(`${a}${JSON.stringify(m.hud[a])} × ${c}${JSON.stringify(m.hud[c])}`);
      }
      check(`${tag} ${step}: HUD pieces clear of each other [${keys.join(' ')}]`, bad.length === 0, bad.join(' | '));
      const outside = keys.filter((k) => k !== 'stickRing').filter((k) => { const q = m.hud[k]; return q.x < l - 1 || q.y < -1 || q.x + q.w > m.vw - r + 1 || q.y + q.h > m.vh + 1; });
      check(`${tag} ${step}: HUD pieces on screen${size.inset ? ', clear of the notch' : ''}`, outside.length === 0, outside.map((k) => `${k}${JSON.stringify(m.hud[k])}`).join(' '));
    }
    if (middle) {
      const mid = { x: m.vw * MIDDLE.x0, y: m.vh * MIDDLE.y0, w: m.vw * (MIDDLE.x1 - MIDDLE.x0), h: m.vh * (MIDDLE.y1 - MIDDLE.y0) };
      const inMid = STEADY.filter((k) => m.hud[k] && overlaps(m.hud[k], mid));
      check(`${tag} ${step}: the middle of the screen is clear of the steady HUD`, inMid.length === 0, inMid.map((k) => `${k}${JSON.stringify(m.hud[k])}`).join(' ') + ` middle y ${Math.round(mid.y)}–${Math.round(mid.y + mid.h)}`);
      const area = STEADY.filter((k) => m.hud[k] && k !== 'minimap').reduce((s, k) => s + m.hud[k].w * m.hud[k].h, 0);
      info(`${tag} ${step}: steady HUD (minimap aside) covers ${(100 * area / (m.vw * m.vh)).toFixed(1)}% of the screen`);
    }
    return m;
  };

  try {
    await page.goto(base);
    await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
    await sleep(300);
    if (mode === 'free-for-all') { await shot('01-welcome'); await audit('welcome', { buttonsWithin: '#cz-entry-step' }); }
    await page.fill('#nickname', 'Mobile');
    await tap('#play');
    await waitL(() => window.koreez?.lobby().link === 'connected');
    await sleep(400);
    if (mode === 'free-for-all') { await shot('02-modes'); await audit('game modes', { buttonsWithin: '#lb-modes' }); }
    await tap(`.lb-card[data-mode="${mode}"] .lb-card-btn`);
    await page.waitForSelector('#lb-create-go', { state: 'visible' });
    await sleep(250);
    if (mode === 'free-for-all') { await shot('03-create'); await audit('create room', { buttonsWithin: '#lb-create-form' }); }
    await tap('#lb-create-go');
    await waitL(() => window.koreez.lobby().screen === 'room');
    await sleep(700);
    await shot('04-room');
    await audit('room', { buttonsWithin: '#lb-room' });
    await tap('#lb-ready');
    // Free-for-All and Aliens vs. Zombies need two players: the test server's "Start solo (testing)" starts them alone.
    if (mode === 'survival') { await waitL(() => window.koreez.lobby().start.enabled, null, 8000); await tap('#lb-start'); }
    else await tap('#lb-solo');
    check(`${tag} the round starts`, await waitL(() => window.koreez.lobby().playing, null, 60000));
    await page.evaluate(() => window.koreez.snowfall(false));

    if (mode !== 'survival') {
      await waitL(() => window.koreez.round().controller, null, 15000);
      await sleep(1200);
      await shot('05-hud');
      await audit('round HUD', { hud: true, buttonsWithin: '#touch' });
      await tap('.tc-board');
      await sleep(400);
      await shot('06-scoreboard');
      await audit('scoreboard', { buttonsWithin: '#touch' });
      await tap('.tc-board');
      await tap('.tc-pause');
      await waitL(() => window.koreez.round().menu, null, 5000);
      await sleep(300);
      await shot('07-pause');
      await audit('pause menu', { buttonsWithin: '#esc-menu' });
      await tap('#esc-resume');
      check(`${tag} resume`, await waitL(() => !window.koreez.round().menu, null, 5000));
    } else {
      const inWave = (w, ms = 40000) => waitL((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, ms);
      const clear = async (w) => {
        for (let i = 0; i < 160 && (await page.evaluate((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w)); i++) {
          const z = (await page.evaluate(() => window.koreez.bots())).find((b) => b.kind !== 'king');
          if (z) await page.evaluate(([x, zz]) => { window.koreez.teleport(x + 1.1, zz, -Math.PI / 2); window.koreez.swing(); }, [z.targetX, z.targetZ]);
          await sleep(450);
        }
      };
      check(`${tag} wave 1`, await inWave(1));
      await waitL(() => { const b = document.querySelector('.sv-banner'); return b && !b.hidden; }, null, 5000);
      await sleep(500);
      await shot('05-wave1-banner');
      await audit('wave 1 banner', { hud: true, buttonsWithin: '#touch' });
      await waitL(() => document.querySelector('.sv-banner').hidden, null, 6000);
      // Face a zombie from a few metres: the view the fight is played in.
      const z = (await page.evaluate(() => window.koreez.bots()))[0];
      if (z) await page.evaluate(([x, zz]) => window.koreez.teleport(x, zz + 4, Math.PI), [z.targetX, z.targetZ]);
      await sleep(700);
      await shot('06-wave1-fight');
      await audit('wave 1 fight', { hud: true, buttonsWithin: '#touch' });
      await clear(1);
      check(`${tag} the upgrade cards show`, await waitL(() => window.koreez.upgrades().shown, null, 12000));
      await sleep(600);
      await shot('07-upgrades');
      await audit('upgrade cards', { buttonsWithin: '.up-picker' });
      const fit = await page.evaluate(() => { const r = document.querySelector('.up-picker').getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight }; });
      check(`${tag} the upgrade cards fit the screen`, fit.x >= 0 && fit.y >= 0 && fit.r <= fit.vw && fit.b <= fit.vh, JSON.stringify(fit));
      await tap('.up-card');
      check(`${tag} wave 2`, await inWave(2));
      await clear(2);
      check(`${tag} boss wave 3`, await inWave(3));
      await waitL(() => { const b = document.querySelector('.sv-banner'); return b && !b.hidden && b.classList.contains('boss'); }, null, 6000);
      await sleep(700);
      await shot('08-boss-banner');
      await audit('boss banner', { hud: true, buttonsWithin: '#touch' });
      await waitL(() => document.querySelector('.sv-banner').hidden, null, 8000);
      await sleep(300);
      for (let end = Date.now() + 12000; Date.now() < end && !(await page.evaluate(() => window.koreez.boss().fx.warning));) {
        const k = (await page.evaluate(() => window.koreez.bots())).find((b) => b.kind === 'king');
        if (k) await page.evaluate(([x, zz]) => window.koreez.teleport(x, zz + 6, Math.PI), [k.targetX, k.targetZ]);
        await sleep(300);
      }
      await shot('09-boss-fight');
      await audit('boss fight', { hud: true, buttonsWithin: '#touch' });
      // Elimination by standing among the zombies. The suite's server tuning hits for 1 (the King 2), and the upgrade card tapped
      // above may be Max Health, so this takes from about 100 s to a little over 2 minutes: wait up to 4.
      let lowShot = false;
      for (let end = Date.now() + 240000; Date.now() < end && !(await page.evaluate(() => window.koreez.round().results));) {
        const zz = (await page.evaluate(() => window.koreez.bots()))[0];
        if (!lowShot && (await page.evaluate(() => { const v = window.koreez.survival(); return v.maxHp > 0 && v.hp > 0 && v.hp / v.maxHp <= 0.35; }))) { lowShot = true; await shot('09b-low-health'); await audit('low health', { hud: true, buttonsWithin: '#touch' }); }
        if (zz) await page.evaluate(([x, q]) => window.koreez.teleport(x + 0.6, q, 0), [zz.targetX, zz.targetZ]);
        await sleep(250);
      }
      check(`${tag} the results show`, await waitL(() => !!window.koreez.round().results, null, 5000));
      await sleep(1500);
      await page.evaluate(() => document.getElementById('rs-skip')?.checkVisibility() && document.getElementById('rs-skip').click());
      await sleep(800);
      await shot('10-results');
      await audit('results', { buttonsWithin: '#results' });
    }
    check(`${tag} no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${tag} the walk-through completes`, false, String(e).split('\n')[0]);
    await shot('99-error').catch(() => {});
  }
  await context.close();
}

for (const s of SIZES) {
  console.log(`\n--- ${s.tag}: ${s.w}×${s.h} @${s.dpr}x, ${s.what}`);
  for (const m of modes) await session(s, m);
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED:\n  ${fails.join('\n  ')}` : '\nAll landscape checks passed');
process.exit(failed ? 1 : 0);
