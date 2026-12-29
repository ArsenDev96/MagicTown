// Phase 3.19.6: Survival's between-wave upgrade cards in a real Chrome page (desktop with the mouse, and an emulated phone with
// real taps, the keys 1–3 and the touch pause button).
//
//   node tools/tests/upgrades-ui.mjs [serverUrl=http://localhost:3363/] [--shots DIR]
//
// Needs a built page (npm run build) served by a server with the real three random cards and short waves, as in
// tools/tests/upgrades.mjs's second set-up:
//   PORT=3363 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":5000,"soloZombies":[2,2,2,2,2],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"zombieClearOfPlayers":12}' \
//   node server/index.ts
// Each page plays a solo match: it steps up to the nearest zombie (the debug teleport) and attacks (the debug swing).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { PRIMARIES, primaryRange } from '../../shared/abilities.ts';
import { UPGRADE_DEFS, upgradeMods, upgradedCooldownMs, upgradedMaxHealth, upgradedRange } from '../../shared/upgrades.ts';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const url = args.find((a) => a.startsWith('http')) ?? 'http://localhost:3363/';
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
let label = '';
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${label}] ${name}${extra ? '  ' + extra : ''}`); };
const waitL = (page, fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const browsers = [];
const errors = [];

async function open(name, ctxOptions) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
  browsers.push(b);
  const ctx = await b.newContext(ctxOptions);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.shot = async (n) => { if (shots) await page.screenshot({ path: join(shots, n + '.png') }); };
  page.UP = () => page.evaluate(() => window.koreez.upgrades());
  page.SV = () => page.evaluate(() => window.koreez.survival());
  return page;
}

/** Enters a solo Survival match from the welcome screen. */
async function enter(page, nick) {
  await page.goto(url);
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', nick);
  await page.waitForTimeout(1200);
  await page.click('#play');
  await waitL(page, () => window.koreez?.lobby().link === 'connected');
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await page.click('#lb-create-go');
  await waitL(page, () => window.koreez.lobby().screen === 'room');
  await page.click('#lb-ready');
  await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000);
  await page.click('#lb-start');
  return waitL(page, () => window.koreez.lobby().playing && window.koreez.survival().state?.wave === 1, null, 60000);
}

/** Steps up to the nearest zombie and attacks until wave `w` is over. */
async function fightWave(page, w, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await page.SV();
    if (s.state?.wave !== w || s.state.phase !== 'wave') break;
    if (s.eliminated) { await page.waitForTimeout(200); continue; }
    const me = await page.evaluate(() => window.koreez.player().position);
    const list = await page.evaluate(() => window.koreez.bots());
    if (!list.length) { await page.waitForTimeout(150); continue; }
    const px = me?.x ?? 0, pz = me?.z ?? 0;
    list.sort((a, b) => Math.hypot(a.targetX - px, a.targetZ - pz) - Math.hypot(b.targetX - px, b.targetZ - pz));
    const z = list[0];
    const ax = px - z.targetX, az = pz - z.targetZ, al = Math.hypot(ax, az) || 1;
    const x = z.targetX + (ax / al) * 1.1, zz = z.targetZ + (az / al) * 1.1;
    await page.evaluate(([x, z, yaw]) => { window.koreez.teleport(x, z, yaw); window.koreez.swing(); }, [x, zz, Math.atan2(z.targetX - x, z.targetZ - zz)]);
    await page.waitForTimeout(720);
  }
}

/** What the cards show (DOM). */
const cardsDom = (page) => page.evaluate(() => [...document.querySelectorAll('.up-card')].map((c) => ({
  id: c.dataset.id, key: c.querySelector('.up-key')?.textContent, svg: !!c.querySelector('.up-icon svg path, .up-icon svg circle'),
  name: c.querySelector('.up-name')?.textContent, desc: c.querySelector('.up-desc')?.textContent, lv: c.querySelector('.up-lv')?.textContent,
  pips: c.querySelectorAll('.up-pips i').length, picked: c.classList.contains('picked'), dim: c.classList.contains('dim'),
  descShown: (() => { const d = c.querySelector('.up-desc'); const r = d?.getBoundingClientRect(); const b = c.getBoundingClientRect(); return !!d && getComputedStyle(d).display !== 'none' && r.height > 8 && r.bottom <= b.bottom + 0.5; })(),
  box: (({ x, y, width, height }) => ({ x, y, width, height }))(c.getBoundingClientRect()),
})));

/** Checks that the modifiers the page uses are those of the server's levels, applied to the base values once. */
async function modifiersApplied(page, before) {
  const u = await page.UP();
  const mods = upgradeMods(u.state.levels);
  const ok = Math.abs(u.swingCooldown - upgradedCooldownMs(PRIMARIES['energy-pulse'].cooldownMs, mods) / 1000) < 1e-6
    && Math.abs(u.walkSpeed - before.walkSpeed * mods.speedFactor) < 1e-6
    && Math.abs(u.sprintSpeed - before.sprintSpeed * mods.speedFactor) < 1e-6
    && Math.abs(u.pulseRange - upgradedRange(primaryRange('energy-pulse', 'aliens'), mods)) < 1e-6
    && u.maxHp === upgradedMaxHealth(100, mods)
    && JSON.stringify(u.mods) === JSON.stringify(mods);
  return { ok, detail: JSON.stringify({ levels: u.state.levels, cd: u.swingCooldown, walk: u.walkSpeed, range: u.pulseRange, max: u.maxHp }) };
}

try {
  // ===== Desktop: the cards, a mouse click, the automatic pick =====
  label = 'desktop';
  const D = await open('desktop', { viewport: { width: 1280, height: 720 } });
  check('a solo Survival match starts', await enter(D, 'Builder'));
  // Headless Chrome has no pointer lock, so the pause menu is always open on desktop; it is hidden here to reach the cards.
  await D.addStyleTag({ content: '#esc-menu { display: none !important; } #app.esc-open .up-picker { visibility: visible !important; }' });
  const base = await D.UP();
  check('no cards during a wave; neutral modifiers', !base.shown && base.state && Object.keys(base.state.levels).length === 0 && base.swingCooldown === PRIMARIES['energy-pulse'].cooldownMs / 1000, JSON.stringify(base));
  await fightWave(D, 1);
  check('at the intermission the cards appear', await waitL(D, () => window.koreez.upgrades().shown, null, 10000));
  const c1 = await cardsDom(D);
  check('three different cards, keys 1–3, each with an icon, a name, a description and its levels', c1.length === 3 && new Set(c1.map((c) => c.id)).size === 3
    && c1.every((c, i) => c.key === String(i + 1) && c.svg && c.name === UPGRADE_DEFS[c.id].name && c.desc === UPGRADE_DEFS[c.id].blurb && /^New · Lv 1/.test(c.lv) && c.pips === UPGRADE_DEFS[c.id].maxLevel), JSON.stringify(c1));
  const head = await D.evaluate(() => ({ title: document.querySelector('.up-title')?.textContent, foot: document.querySelector('.up-foot')?.textContent, banner: getComputedStyle(document.querySelector('.sv-banner')).visibility }));
  check('the title names the cleared wave; the footer says how to choose; the wave banner steps aside', head.title === 'Wave 1 cleared! Choose an upgrade' && /press 1–3/.test(head.foot) && head.banner === 'hidden', JSON.stringify(head));
  const t1 = (await D.UP()).timer;
  await D.waitForTimeout(1300);
  const t2 = (await D.UP()).timer;
  check('the remaining time is shown and counts down', /^\d s$/.test(t1) && parseInt(t2) < parseInt(t1) && parseInt(t1) <= 5, `${t1} → ${t2}`);
  await D.shot('upgrades-cards-desktop');
  await D.hover('.up-card:nth-child(2)');
  await D.click('.up-card:nth-child(2)'); // a real mouse click
  const chosen = c1[1].id;
  check('a mouse click picks the card; the server confirms', await waitL(D, (id) => window.koreez.upgrades().picked === id && window.koreez.upgrades().state.levels[id] === 1, chosen, 4000), chosen);
  const after = await cardsDom(D);
  const foot = await D.evaluate(() => document.querySelector('.up-foot')?.textContent);
  check('clear feedback: the chosen card is marked, the others dimmed, the footer confirms', after[1].picked && after[0].dim && after[2].dim && foot === `✓ ${UPGRADE_DEFS[chosen].name} Lv 1`, JSON.stringify({ after: after.map((c) => [c.picked, c.dim]), foot }));
  await D.shot('upgrades-chosen-desktop');
  const m1 = await modifiersApplied(D, base);
  check('the page applies the modifiers of the server\'s levels (cooldown, speed, reach, health), once', m1.ok, m1.detail);
  check('the cards step aside after the choice', await waitL(D, () => !window.koreez.upgrades().shown, null, 4000));
  check('wave 2 begins', await waitL(D, () => window.koreez.survival().state?.wave === 2 && window.koreez.survival().state.phase === 'wave', null, 12000));
  await fightWave(D, 2);
  check('wave 2 cleared: new cards', await waitL(D, () => window.koreez.upgrades().shown && window.koreez.upgrades().state.offer?.wave === 2, null, 10000));
  // Let the time run out: the server picks for us and the page says so.
  check('when the time runs out, a card is chosen for us and the page says so', await waitL(D, () => /chosen for you/.test(window.koreez.upgrades().toast ?? ''), null, 12000), (await D.UP()).toast);
  const overlap = await D.evaluate(() => {
    const a = document.querySelector('.up-toast').getBoundingClientRect(), b = document.querySelector('.sv-banner').getBoundingClientRect();
    return !document.querySelector('.sv-banner').hidden && a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;
  });
  check('the note does not cover the new wave\'s banner', !overlap);
  await D.shot('upgrades-auto-desktop');
  const u2 = await D.UP();
  check('two levels in all now, and the cards are closed for wave 3', Object.values(u2.state.levels).reduce((a, b) => a + b, 0) === 2 && !u2.shown, JSON.stringify(u2.state));
  const m2 = await modifiersApplied(D, base);
  check('the modifiers follow the new levels', m2.ok, m2.detail);

  // ===== Phone: taps, the pause button freezing the timer, the keys =====
  label = 'phone';
  const P = await open('phone', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  check('a solo Survival match starts on a phone', await enter(P, 'Thumbs'));
  const pBase = await P.UP();
  await fightWave(P, 1);
  check('the cards appear', await waitL(P, () => window.koreez.upgrades().shown, null, 10000));
  await P.waitForTimeout(450); // the entrance animation
  const pc = await cardsDom(P);
  check('all three cards fit on the landscape phone screen, each with its description', pc.length === 3 && pc.every((c) => c.descShown && c.box.x >= 0 && c.box.y >= 0 && c.box.x + c.box.width <= 844 && c.box.y + c.box.height <= 390 && c.box.width >= 90), JSON.stringify(pc.map((c) => [c.box, c.descShown])));
  await P.shot('upgrades-cards-phone');
  // The touch pause button pauses the solo match: the timer stops and the cards wait behind the menu.
  await P.tap('.tc-pause');
  check('the pause button pauses the solo match', await waitL(P, () => window.koreez.round().paused, null, 4000));
  const f1 = await P.evaluate(() => ({ timer: window.koreez.upgrades().timer, left: window.koreez.survival().state.leftMs, vis: getComputedStyle(document.querySelector('.up-picker')).visibility }));
  await P.waitForTimeout(1600);
  const f2 = await P.evaluate(() => ({ timer: window.koreez.upgrades().timer, left: window.koreez.survival().state.leftMs, phase: window.koreez.survival().state.phase }));
  check('paused: the selection timer is frozen and the cards are behind the menu', f1.timer === f2.timer && f1.left === f2.left && f2.phase === 'intermission' && f1.vis === 'hidden', JSON.stringify([f1, f2]));
  await P.tap('#esc-resume');
  check('resuming shows the cards again', await waitL(P, () => !window.koreez.round().paused && getComputedStyle(document.querySelector('.up-picker')).visibility === 'visible', null, 4000));
  const tapId = pc[0].id;
  await P.tap('.up-card:nth-child(1)');
  check('a tap picks the card', await waitL(P, (id) => window.koreez.upgrades().state.levels[id] === 1 && window.koreez.upgrades().picked === id, tapId, 4000), tapId);
  const pm = await modifiersApplied(P, pBase);
  check('the modifiers apply on the phone too', pm.ok, pm.detail);
  check('wave 2 begins', await waitL(P, () => window.koreez.survival().state?.wave === 2 && window.koreez.survival().state.phase === 'wave', null, 12000));
  await fightWave(P, 2);
  check('new cards', await waitL(P, () => window.koreez.upgrades().open && window.koreez.upgrades().state.offer?.wave === 2, null, 10000));
  const kc = (await P.UP()).cards;
  await P.keyboard.press('3');
  check('the key 3 picks the third card', await waitL(P, (id) => window.koreez.upgrades().picked === id, kc[2], 4000), kc[2]);
  check('no page or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
}
for (const b of browsers) await b.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll upgrade page checks passed');
process.exit(failed ? 1 : 0);
