// Phase 3.19.1: Survival in a real Chrome page (the mode card, the room, the HUD, the cells, the results).
//
//   node tools/tests/survival-ui.mjs [serverUrl=http://localhost:3360/] [--shots DIR]
//
// Needs a built page (npm run build) served by a server started like in tools/tests/survival.mjs (tuned pauses). One real page
// plays a short solo match: it walks onto every cell (the debug teleport) and the check is what the page shows at each step.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const url = args.find((a) => a.startsWith('http')) ?? 'http://localhost:3360/';
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const waitL = (page, fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, name + '.png') }); };

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const SV = () => page.evaluate(() => window.koreez.survival());
try {
  await page.goto(url);
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', 'Survivor');
  await page.waitForTimeout(1200);
  await page.click('#play');
  check('the lobby connects', await waitL(page, () => window.koreez?.lobby().link === 'connected'));
  const cards = await page.evaluate(() => window.koreez.lobby().cards.map((c) => `${c.id}:${c.available && c.enabled}`).join());
  check('Survival is a selectable mode card', cards.includes('survival:true'), cards);
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  const form = await page.evaluate(() => ({ duration: [...document.querySelectorAll('[id$="-duration-label"]')].map((e) => e.hidden || e.offsetParent === null), desc: document.querySelector('#lb-create-mode .lb-card-desc')?.textContent ?? '' }));
  check('the create form shows the Survival description and no round-length choice', form.desc.includes('energy cells') && form.duration.every(Boolean), JSON.stringify(form));
  await page.click('#lb-create-go');
  check('a Survival room opens', await waitL(page, () => window.koreez.lobby().screen === 'room' && window.koreez.lobby().room.mode === 'survival'));
  await shot(page, 'survival-room');
  await page.click('#lb-ready');
  await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000);
  check('a lone host can start (no development settings)', await page.evaluate(() => window.koreez.lobby().start.enabled));
  await page.click('#lb-start');
  check('the page enters the round', await waitL(page, () => window.koreez.lobby().playing, null, 40000));
  check('the match shows wave 1 with its zombies and cells', await waitL(page, () => { const s = window.koreez.survival(); return s.state?.wave === 1 && s.cells === 3 && s.zombiesTotal === 6; }, null, 40000), JSON.stringify(await SV().then((s) => ({ w: s.state?.wave, c: s.cells, z: s.zombiesTotal }))));
  await page.waitForTimeout(600);
  const hud = (await SV()).hud;
  const panel = hud.find((h) => h.cls === 'sv-panel');
  check('the HUD panel shows wave, zombies, cells and survivors', !!panel && !panel.hidden && /Wave 1 \/ 5/.test(panel.text) && /0\/3/.test(panel.text) && /1\/1/.test(panel.text), JSON.stringify(panel));
  check('the wave banner announced the objective', hud.some((h) => h.cls === 'sv-banner' && !h.hidden && /Wave 1/.test(h.text)));
  const arrow = hud.find((h) => h.cls === 'sv-arrow');
  check('an arrow points to the nearest cell with its distance', !!arrow && !arrow.hidden && /\d+ m/.test(arrow.text), arrow?.text);
  check('no more than 16 zombies are ever drawn', (await SV()).zombiesDrawn <= 16);
  await page.addStyleTag({ content: '#esc-menu { display: none !important; }' }); // headless has no pointer lock, so the pause menu would cover the screenshots
  await shot(page, 'survival-wave1');
  // A zombie close in front of the player.
  const z0 = (await page.evaluate(() => window.koreez.bots()))[0];
  if (z0) {
    const len = Math.hypot(z0.x, z0.z) || 1;
    const px = z0.x - (z0.x / len) * 7, pz = z0.z - (z0.z / len) * 7; // 7 m from it, towards the middle of the town, facing it
    await page.evaluate(([x, z, yaw]) => window.koreez.teleport(x, z, yaw), [px, pz, Math.atan2(z0.x - px, z0.z - pz)]);
    await page.waitForTimeout(450);
    await shot(page, 'survival-zombies');
  }
  const c0 = (await SV()).state.cells[0];
  const clen = Math.hypot(c0[1], c0[2]) || 1;
  const cx = c0[1] - (c0[1] / clen) * 9, cz = c0[2] - (c0[2] / clen) * 9;
  await page.evaluate(([x, z, yaw]) => window.koreez.teleport(x, z, yaw), [cx, cz, Math.atan2(c0[1] - cx, c0[2] - cz)]);
  await page.waitForTimeout(600);
  await shot(page, 'survival-cell-beam');
  // Walk onto the cells.
  for (let w = 1; w <= 5; w++) {
    check(`wave ${w}: the server says wave ${w}`, await waitL(page, (n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, 30000));
    const need = (await SV()).state.need;
    check(`wave ${w}: ${need} cells are drawn`, (await SV()).cells === need, String((await SV()).cells));
    for (let k = 0; k < need + 3; k++) {
      const s = await SV();
      if (s.state.phase !== 'wave' || s.state.wave !== w) break;
      const c = s.state.cells[0];
      if (!c) { await page.waitForTimeout(150); continue; }
      await page.evaluate(([x, z]) => window.koreez.teleport(x, z), [c[1], c[2]]);
      await page.waitForTimeout(500);

    }
    if (w < 5) {
      check(`wave ${w}: the intermission is shown`, await waitL(page, (n) => { const s = window.koreez.survival(); return s.state?.phase === 'intermission' || s.state?.wave > n; }, w, 8000));
      if (w === 1) await shot(page, 'survival-intermission');
    }
  }
  check('the match ends in victory', await waitL(page, () => document.getElementById('rs-title')?.textContent === 'Victory!', null, 20000));
  await page.waitForTimeout(800);
  const res = await page.evaluate(() => ({ title: document.getElementById('rs-title')?.textContent, sub: document.getElementById('rs-sub')?.textContent, meta: document.getElementById('rs-meta')?.textContent, shown: !document.getElementById('results')?.hidden }));
  check('the results say Victory with the wave count', res.title === 'Victory!' && /5 waves/.test(res.sub ?? '') && /wave 5 of 5/.test(res.meta ?? ''), JSON.stringify(res));
  await shot(page, 'survival-victory');
  check('no page or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll Survival page checks passed');
process.exit(failed ? 1 : 0);
