// Phase 3.20 (release): the two mobile layout fixes, on a real page (Chrome), at four screen sizes.
//   1. The team tag never overlaps the Survival wave panel (on a narrow touch screen the panel takes its place).
//   2. The upgrade toast ("Time's up: … chosen for you") that appears as a wave starts sits below that wave's banner, on screen,
//      for a normal wave and for a boss wave.
// Each size plays its own solo match: wave 1 (one zombie), no card picked, wave 2 (normal), wave 3 (the King), no card picked.
//
//   node tools/tests/release-layout.mjs [serverUrl=http://localhost:3370/] [--shots DIR]
//
// Needs a built page (npm run build) served by:
//   PORT=3370 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":3000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":3,"escortShare":0,"minEscorts":1,"king":{"health":250,"damage":2,"introMs":1500},"slam":{"firstMs":8000,"damage":2},"summon":{"firstMs":60000}}}' \
//   node server/index.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3370/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const overlaps = (a, b) => !!a && !!b && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
const SIZES = [
  { name: 'phone portrait', w: 390, h: 844, touch: true },
  { name: 'phone landscape', w: 844, h: 390, touch: true },
  { name: 'small phone landscape', w: 667, h: 375, touch: true },
  { name: 'desktop', w: 1280, h: 720, touch: false },
];

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

async function run(size) {
  console.log(`\n--- ${size.name} (${size.w}×${size.h}${size.touch ? ', touch' : ''})`);
  const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, ...(size.touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const waitL = (fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const inWave = (w, ms = 40000) => waitL((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, ms);
  const rects = () => page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e || e.hidden || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') return null; const b = e.getBoundingClientRect(); return b.width && b.height ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null; };
    return { toast: r('.up-toast'), banner: r('.sv-banner'), panel: r('.sv-panel'), kit: r('.kit'), boss: r('.sv-boss'), health: r('.sv-health'), round: r('.round-bar'), toastText: document.querySelector('.up-toast')?.textContent ?? '' };
  });
  /** Kills the wave's zombies (teleport next to one and swing) until the wave is over. */
  const clear = async (w) => {
    for (let i = 0; i < 160 && (await page.evaluate((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w)); i++) {
      const z = (await page.evaluate(() => window.koreez.bots())).find((b) => b.kind !== 'king');
      if (z) await page.evaluate(([x, zz]) => { window.koreez.teleport(x + 1.1, zz, -Math.PI / 2); window.koreez.swing(); }, [z.targetX, z.targetZ]);
      await sleep(450);
    }
  };
  /** As wave `w` starts with its banner and the automatic-choice toast: both measured together. */
  const together = async (w, label) => {
    let R = null;
    for (let end = Date.now() + 9000; Date.now() < end;) {
      const r = await rects();
      if (r.toast && r.banner && /Time's up/.test(r.toastText)) {
        await sleep(700); // both pop in (scaled): measured once they have settled
        R = await rects();
        if (!R.toast || !R.banner) R = r;
        break;
      }
      await sleep(60);
    }
    info(`${size.name} ${label}: ${JSON.stringify(R)}`);
    if (shots) await page.screenshot({ path: join(shots, `release-${size.name.replace(/ /g, '-')}-${label}.png`) });
    check(`${label}: the banner and the "Time's up" toast show together`, !!R);
    if (!R) return;
    check(`${label}: the toast is clear of the banner`, !overlaps(R.toast, R.banner), JSON.stringify({ toast: R.toast, banner: R.banner }));
    check(`${label}: the toast is on screen, clear of the wave panel and the health bar`, R.toast.x >= 0 && R.toast.x + R.toast.w <= size.w && R.toast.y >= 0 && R.toast.y + R.toast.h <= size.h && !overlaps(R.toast, R.panel) && !overlaps(R.toast, R.health), JSON.stringify({ toast: R.toast, panel: R.panel, health: R.health }));
    check(`${label}: the team tag is clear of the wave panel${R.kit ? '' : ' (the panel takes its place)'}`, !overlaps(R.kit, R.panel), JSON.stringify({ kit: R.kit, panel: R.panel }));
    if (w === 3) check(`${label}: the boss bar is clear of the team tag and the toast`, !overlaps(R.boss, R.kit) && !overlaps(R.boss, R.toast), JSON.stringify({ boss: R.boss }));
  };

  await page.goto(base);
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', 'Layout');
  await page.click('#play');
  await waitL(() => window.koreez?.lobby().link === 'connected');
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await page.click('#lb-create-go');
  await waitL(() => window.koreez.lobby().screen === 'room');
  await page.click('#lb-ready');
  await waitL(() => window.koreez.lobby().start.enabled, null, 8000);
  await page.click('#lb-start');
  check('the match starts', await waitL(() => window.koreez.lobby().playing, null, 40000) && await inWave(1));
  // Headless desktop Chrome has no pointer lock, so its pause menu is always open: hidden here, with what it hides behind it.
  if (!size.touch) await page.addStyleTag({ content: '#esc-menu { display: none !important; } #app.esc-open .up-picker, #app.esc-open .up-toast, #app.survival.esc-open .sv-banner { visibility: visible !important; } #app.survival.esc-open .sv-boss { visibility: visible; }' });
  await page.evaluate(() => window.koreez.snowfall(false));
  // The team tag beside a plain wave.
  const r1 = await rects();
  check('wave 1: the team tag is clear of the wave panel', !overlaps(r1.kit, r1.panel), JSON.stringify({ kit: r1.kit, panel: r1.panel }));
  await clear(1);
  await inWave(2);
  await together(2, 'wave 2');
  await clear(2);
  await inWave(3);
  await together(3, 'boss wave 3');
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await context.close();
}

for (const s of SIZES) await run(s);
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll layout checks passed');
process.exit(failed ? 1 : 0);
