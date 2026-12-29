// Phase 3.19.8: Endless Survival in a real Chrome page: "Wave X" (no "of 5"), the zombies left counting those still queued, the
// milestone after wave 5 (upgrade cards and banner), a short offer (two cards, one card) laid out to fit, the stronger-horde note
// from wave 6, the results (highest wave, waves completed, zombies, ours, time in play, our upgrades) and the personal bests kept
// on the device (first match, then a weaker one, then a reload), on a desktop and a phone-sized screen.
//
//   node tools/tests/endless-ui.mjs [serverUrl=http://localhost:3367/] [--shots DIR]
//
// Needs a built page (npm run build) served by a server with long intermissions (time to look at the cards) and one-hit zombies:
//   PORT=3367 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"boss":{"every":99},"intermissionMs":6000,"soloZombies":[2,1,1,1,2],"waveMix":[[1,0,0]],"maxActive":2,"zombieTypes":{"normal":{"health":25}},"zombieClearOfPlayers":12,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
//   node server/index.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { UPGRADE_DEFS, UPGRADE_IDS } from '../../shared/upgrades.ts';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const url = args.find((a) => a.startsWith('http')) ?? 'http://localhost:3367/';
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const waitL = (page, fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, name + '.png') }); };
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const SV = () => page.evaluate(() => window.koreez.survival());
const UP = () => page.evaluate(() => window.koreez.upgrades());
const RS = () => page.evaluate(() => window.koreez.round().results);
const hudOf = async (cls) => (await SV()).hud.find((h) => h.cls === cls);
const banner = () => page.evaluate(() => { const b = document.querySelector('.sv-banner'); return { shown: !b.hidden && getComputedStyle(b).visibility !== 'hidden', milestone: b.classList.contains('milestone'), title: b.querySelector('.sv-banner-title').textContent, note: b.querySelector('.sv-banner-note').hidden ? '' : b.querySelector('.sv-banner-note').textContent }; });
const inWave = (w, ms = 30000) => waitL(page, (n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, ms);
const inBreak = (w, ms = 30000) => waitL(page, (n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'intermission', w, ms);

/** Steps up to the nearest zombie and attacks until the wave changes. */
async function fightWave(w, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await SV();
    if (s.state?.wave !== w || s.state.phase !== 'wave') break;
    const me = await page.evaluate(() => window.koreez.player().position);
    const list = await page.evaluate(() => window.koreez.bots());
    if (!list.length) { await page.waitForTimeout(150); continue; }
    const px = me?.x ?? 0, pz = me?.z ?? 0;
    list.sort((a, b) => Math.hypot(a.targetX - px, a.targetZ - pz) - Math.hypot(b.targetX - px, b.targetZ - pz));
    const z = list[0];
    const ax = px - z.targetX, az = pz - z.targetZ, al = Math.hypot(ax, az) || 1;
    const x = z.targetX + (ax / al) * 1.1, zz = z.targetZ + (az / al) * 1.1;
    await page.evaluate(([x, z, yaw]) => { window.koreez.teleport(x, z, yaw); window.koreez.swing(); }, [x, zz, Math.atan2(z.targetX - x, z.targetZ - zz)]);
    await page.waitForTimeout(650);
  }
}
/** Stands on the zombies until the match is over (the results show). */
async function goDown(ms = 90000) {
  const until = Date.now() + ms;
  while (Date.now() < until && !(await RS())) {
    const z = (await page.evaluate(() => window.koreez.bots()))[0];
    if (z) await page.evaluate(([x, zz]) => window.koreez.teleport(x + 0.6, zz, 0), [z.targetX, z.targetZ]);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(900);
  return !!(await RS());
}
/** Picks the first card on screen (a real click) during the intermission of wave `w`. */
async function pickFirst(w) {
  if (!(await waitL(page, (n) => { const u = window.koreez.upgrades(); return u.shown && u.state?.offer?.wave === n; }, w, 8000))) return false;
  await page.click('.up-card >> nth=0');
  return waitL(page, (n) => window.koreez.upgrades().state?.offer?.wave === n && !!window.koreez.upgrades().state.offer.picked, w, 4000);
}

try {
  await page.goto(url);
  await page.evaluate(() => localStorage.removeItem('koreez-town.survival-best.v1')); // a device with no bests yet
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', 'Endless');
  await page.click('#play');
  check('the lobby connects', await waitL(page, () => window.koreez?.lobby().link === 'connected'));
  const chip = await page.evaluate(() => document.querySelector('.lb-card[data-mode="survival"]')?.textContent ?? '');
  check('the Survival card says endless waves (not "5 waves")', /Endless waves/.test(chip) && !/5 waves/.test(chip), chip.replace(/\s+/g, ' ').slice(0, 160));
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await page.click('#lb-create-go');
  await waitL(page, () => window.koreez.lobby().screen === 'room');
  await page.click('#lb-ready');
  await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000);
  await page.click('#lb-start');
  check('the match starts', await waitL(page, () => window.koreez.lobby().playing, null, 40000) && await inWave(1, 40000));
  // Headless Chrome has no pointer lock, so the pause menu is always open on desktop: hidden here, with what it hides behind it.
  await page.addStyleTag({ content: '#esc-menu { display: none !important; } #app.esc-open .up-picker, #app.survival.esc-open .sv-banner { visibility: visible !important; }' });
  await page.waitForTimeout(500);
  const p1 = await hudOf('sv-panel');
  check('the panel says "Wave 1" (no "of 5")', /^Wave 1$/m.test(p1?.text ?? '') && !/\/\s*5/.test(p1?.text ?? ''), JSON.stringify(p1?.text));

  // Waves 1–5, a card each time; a short offer drawn in wave 2's intermission; the milestone after wave 5.
  for (let w = 1; w <= 5; w++) {
    check(`wave ${w}`, await inWave(w));
    await fightWave(w);
    check(`wave ${w} cleared: the intermission, "Wave ${w} · next in …"`, await inBreak(w) && /Wave \d+ · next in \d+s/.test((await hudOf('sv-panel'))?.text ?? ''));
    if (w === 5) {
      await waitL(page, () => window.koreez.upgrades().shown, null, 5000);
      const u = await UP();
      check('wave 5 cleared is a milestone: the cards say "🏆 5 waves survived!" in gold', u.shown && u.milestone && /🏆 5 waves survived!/.test(u.title), JSON.stringify({ t: u.title, m: u.milestone }));
      await shot('endless-milestone-cards');
    }
    check(`wave ${w}: a card picked with a click`, await pickFirst(w));
    if (w === 2) {
      // Late in a long match fewer upgrades are left: the server sends two cards, then one (shown here as it would arrive).
      const maxed = Object.fromEntries(UPGRADE_IDS.map((id) => [id, UPGRADE_DEFS[id].maxLevel]));
      const real = (await UP()).state;
      await page.evaluate((s) => window.koreez.upgradesShow(s), { n: 9999, levels: { ...maxed, vitality: 2, recovery: 1 }, offer: { wave: 2, cards: ['vitality', 'recovery'], picked: null } });
      await page.waitForTimeout(450);
      const two = await UP();
      check('two cards left: two cards, the grid narrowed to two columns, "press 1–2"', two.shown && two.cards.length === 2 && two.columns.split(' ').length === 2 && /1–2/.test(two.foot), JSON.stringify({ c: two.cards, col: two.columns, f: two.foot }));
      await shot('endless-two-cards');
      await page.evaluate((s) => window.koreez.upgradesShow(s), { n: 9999, levels: { ...maxed, vitality: 2 }, offer: { wave: 2, cards: ['vitality'], picked: null } });
      await page.waitForTimeout(450);
      const one = await UP();
      check('one card left: one centred card, "press 1"', one.shown && one.cards.length === 1 && one.columns.split(' ').length === 1 && /press 1$/.test(one.foot), JSON.stringify({ c: one.cards, col: one.columns, f: one.foot }));
      await shot('endless-one-card');
      await page.evaluate((s) => window.koreez.upgradesShow(s), real);
    }
    if (w === 5) {
      await waitL(page, () => !window.koreez.upgrades().shown, null, 4000);
      await page.waitForTimeout(300);
      const b = await banner();
      check('…and once the cards step aside, the golden milestone banner', b.shown && b.milestone && /5 waves survived/.test(b.title) && /Milestone/.test(b.note), JSON.stringify(b));
      await shot('endless-milestone-banner');
    }
  }

  // Wave 6: endless.
  check('wave 6 begins: no victory', await inWave(6));
  await page.waitForTimeout(400);
  const b6 = await banner();
  check('the wave 6 banner names the stronger horde: "+5% health · +3% damage · +1% speed"', b6.shown && /Wave 6/.test(b6.title) && b6.note === 'Stronger horde: +5% health · +3% damage · +1% speed', JSON.stringify(b6));
  await shot('endless-wave6');
  const s6 = await SV();
  const p6 = await hudOf('sv-panel');
  const tip = await page.evaluate(() => document.querySelector('.sv-panel .sv-stat')?.title ?? '');
  check(`zombies left counts those still to come: ${s6.state.goal} left with ${s6.state.zombies} in play`, s6.state.goal === 5 && s6.state.zombies <= 2 && new RegExp(`🧟\\s*${s6.state.goal}`).test(p6.text) && /still to come/.test(tip), JSON.stringify({ g: s6.state.goal, z: s6.state.zombies, tip }));
  check('the panel says "Wave 6"', /^Wave 6$/m.test(p6.text));
  check('the match ends when we are down', await goDown());

  // Results of the first match.
  const r1 = await RS();
  info(JSON.stringify(r1.survival));
  const stat = (r, k) => r.survival?.stats.find((s) => s.k === k);
  check('results: "Wave 6 reached", 5 waves survived, the zombies defeated', r1.title === 'Wave 6 reached' && /5 waves survived/.test(r1.sub) && /7 zombies defeated/.test(r1.sub), JSON.stringify([r1.title, r1.sub]));
  check('…the match in tiles: highest wave 6, waves completed 5, zombies 7, ours 7, time in play m:ss', stat(r1, 'Highest wave')?.v === '6' && stat(r1, 'Waves completed')?.v === '5' && stat(r1, 'Zombies defeated')?.v === '7' && stat(r1, 'Your zombies')?.v === '7' && /^\d+:\d\d$/.test(stat(r1, 'Time in play')?.v ?? ''), JSON.stringify(r1.survival?.stats));
  check('…our five upgrades (each named with its level)', /5 picks/.test(r1.survival.upgradesHead) && r1.survival.upgrades.length >= 1 && r1.survival.upgrades.every((u) => UPGRADE_DEFS[u.id] && /Lv \d/.test(u.text)), JSON.stringify(r1.survival.upgrades));
  check('…and, a first match on this device, its bests to beat (no "New best!" against nothing)', /first Survival match on this device/.test(r1.survival.best) && r1.survival.stats.every((s) => !s.record), r1.survival.best);
  check('the kicker says "Game over" (no clock ran out), and our zombies are not listed twice', r1.kicker === 'Game over' && !(r1.personal?.stats ?? []).some((s) => /Zombies defeated|Times down/.test(s.k)), JSON.stringify([r1.kicker, r1.personal?.stats?.map((s) => s.k)]));
  check('the meta line: wave reached and time in play', /wave 6 reached/.test(r1.meta) && /in play/.test(r1.meta), r1.meta);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('koreez-town.survival-best.v1') ?? 'null'));
  check('the bests are saved on the device (localStorage)', saved?.wave === 6 && saved.cleared === 5 && saved.defeats === 7 && saved.matches === 1 && saved.activeMs > 10000, JSON.stringify(saved));
  await shot('endless-results');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const fits = await page.evaluate(() => { const c = document.querySelector('.rs-card') ?? document.getElementById('results'); return { sw: c.scrollWidth, cw: c.clientWidth }; });
  check('the results fit a phone screen (no sideways scrolling)', fits.sw <= fits.cw + 1, JSON.stringify(fits));
  await shot('endless-results-phone');
  await page.setViewportSize({ width: 1280, height: 720 });

  // A rematch: everything starts again; a weaker match keeps the bests.
  const again = await page.evaluate(() => { const b = document.getElementById('rs-again'); return { disabled: b.disabled, visible: b.checkVisibility() }; });
  info(`Play again button: ${JSON.stringify(again)}`);
  await page.click('#rs-again');
  const back = await waitL(page, () => window.koreez.survival().state?.wave === 1 && window.koreez.survival().state.phase === 'wave' && !window.koreez.round().results, null, 40000);
  const sv2 = await SV(), up2 = await UP();
  check('Play again: wave 1, our defeats 0, no upgrades, full health', back && sv2.defeats === 0 && Object.keys(up2.state?.levels ?? {}).length === 0 && sv2.maxHp === 100,
    JSON.stringify({ back, st: sv2.state, d: sv2.defeats, lv: up2.state?.levels, max: sv2.maxHp, round: (await page.evaluate(() => window.koreez.round())).state }));
  // The pause menu is up after Play again (no pointer lock yet), so this solo match waits paused (Phase 3.20.1) until a click
  // on the game takes the mouse, as a player's would.
  if ((await page.evaluate(() => window.koreez.round().paused))) await page.mouse.click(640, 360);
  check('a click on the game resumes it', await waitL(page, () => !window.koreez.round().paused, null, 8000));
  check('…the second match ends when we are down', await goDown());
  const r2 = await RS();
  check('a weaker match: no new bests, the device\'s bests shown (2 matches)', r2.survival.stats.every((s) => !s.record) && /Personal best: Wave 6/.test(r2.survival.best) && /2 matches/.test(r2.survival.best), r2.survival.best);
  await page.reload();
  await page.waitForSelector('#nickname', { timeout: 60000 });
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('koreez-town.survival-best.v1') ?? 'null'));
  check('the bests survive a reload', kept?.wave === 6 && kept.matches === 2, JSON.stringify(kept));
  check('no page or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll Endless Survival page checks passed');
process.exit(failed ? 1 : 0);
