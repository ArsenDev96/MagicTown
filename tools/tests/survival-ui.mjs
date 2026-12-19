// Phase 3.19.3: Survival's zombie combat in a real Chrome page (the mode card, the room, the HUD and health bar, the Full Health
// pickups, fighting the zombies, the results).
//
//   node tools/tests/survival-ui.mjs [serverUrl=http://localhost:3360/] [--shots DIR]
//
// Needs a built page (npm run build) served by a server started like in tools/tests/survival.mjs (its test tuning: short waves,
// at most two zombies in play, 50 HP zombies) plus "boss":{"every":99}: since v0.4.1 wave 5 is a Zombie King wave, which this test (it plays
// to wave 6 against plain zombies) does not fight. One real page plays a short solo match: it steps up to the nearest zombie (the debug
// teleport) and attacks it (the debug swing, the same path as a click); the check is what the page shows at each step.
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
const hudOf = async (cls) => (await SV()).hud.find((h) => h.cls === cls);

/** Steps up to the nearest zombie (1.1 m, facing it) and attacks, until the wave changes. Returns the attacks made. */
async function fightWave(w, ms = 60000) {
  const end = Date.now() + ms;
  let swings = 0;
  while (Date.now() < end) {
    const s = await SV();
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
    swings++;
    await page.waitForTimeout(720);
  }
  return swings;
}

try {
  await page.goto(url);
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', 'Survivor');
  await page.waitForTimeout(1200);
  await page.click('#play');
  check('the lobby connects', await waitL(page, () => window.koreez?.lobby().link === 'connected'));
  const cards = await page.evaluate(() => window.koreez.lobby().cards.map((c) => `${c.id}:${c.available && c.enabled}`).join());
  check('three modes; Survival is selectable', cards === 'free-for-all:true,aliens-vs-zombies:true,survival:true', cards);
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  const form = await page.evaluate(() => ({ duration: document.getElementById('lb-create-duration')?.checkVisibility(), desc: document.querySelector('#lb-create-mode .lb-card-desc')?.textContent ?? '' }));
  check('the create form describes the endless horde and offers no round length', /endless horde/.test(form.desc) && !/energy cell/i.test(form.desc) && form.duration === false, JSON.stringify(form));
  await page.click('#lb-create-go');
  check('a Survival room opens', await waitL(page, () => window.koreez.lobby().screen === 'room' && window.koreez.lobby().room.mode === 'survival'));
  await page.click('#lb-ready');
  await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000);
  await page.click('#lb-start');
  check('the page enters the round', await waitL(page, () => window.koreez.lobby().playing, null, 40000));
  // Headless Chrome has no pointer lock, so the pause menu stays open, and since 763963e the HUD's banner steps behind it:
  // shown here as a playing player sees it.
  await page.addStyleTag({ content: '#app.survival.esc-open .sv-banner { visibility: visible !important; }' });
  check('wave 1: three zombies to defeat, two in play (the test cap)', await waitL(page, () => { const s = window.koreez.survival(); return s.state?.wave === 1 && s.state.goal === 3 && s.zombiesTotal === 2; }, null, 40000), JSON.stringify(await SV().then((s) => ({ w: s.state?.wave, g: s.state?.goal, z: s.zombiesTotal }))));
  await page.waitForTimeout(600);
  const panel = await hudOf('sv-panel');
  check('the panel shows the wave, zombies left, players standing and our score (zombies defeated)', !!panel && !panel.hidden && /Wave 1\b/.test(panel.text) && !/\//.test(panel.text.split('\n')[0]) && /🧟\s*3/.test(panel.text) && /1\/1/.test(panel.text) && /★\s*0/.test(panel.text), JSON.stringify(panel));
  const health = await hudOf('sv-health');
  check('the health bar shows full health', !!health && !health.hidden && /100 \/ 100/.test(health.text), JSON.stringify(health));
  check('the wave banner names the goal', (await SV()).hud.some((h) => h.cls === 'sv-banner' && !h.hidden && /Wave 1/.test(h.text) && /Defeat 3 zombies/.test(h.text)));
  check('no energy-cell HUD is left', (await page.evaluate(() => document.querySelectorAll('.sv-arrow').length)) === 0 && !/cell/i.test(panel?.text ?? ''));
  check('two Full Health pickups are drawn', (await SV()).healthPickups === 2);
  check('the scoreboard counts zombies defeated', await page.evaluate(() => [...document.querySelectorAll('#scoreboard thead th')].map((t) => t.textContent).join('|').includes('Zombies defeated')));
  await page.addStyleTag({ content: '#esc-menu { display: none !important; }' }); // headless has no pointer lock, so the pause menu would cover the screenshots
  // A look at a Full Health pickup (the green cross).
  const cross = (await page.evaluate(() => window.koreez.powerups().list)).find((c) => c.kind === 'health');
  if (cross) {
    await page.evaluate(([x, z]) => window.koreez.teleport(x - 3, z - 3, Math.atan2(3, 3)), [cross.x, cross.z]);
    await page.waitForTimeout(500);
    await shot(page, 'survival-full-health');
  }
  await shot(page, 'survival-wave1');
  // Fight.
  let swings = 0;
  for (let w = 1; w <= 5; w++) {
    check(`wave ${w}: the server says wave ${w}`, await waitL(page, (n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, 30000));
    swings += await fightWave(w);
    if (w === 1) {
      const s = await SV();
      check('our defeats count up on the panel', s.defeats >= 3 && /★\s*[3-9]/.test((await hudOf('sv-panel')).text), String(s.defeats));
    }
    if (w < 5) {
      check(`wave ${w}: the intermission is shown with its countdown`, await waitL(page, (n) => { const s = window.koreez.survival(); return (s.state?.phase === 'intermission' && s.hud.some((h) => h.cls === 'sv-panel' && /next in/.test(h.text))) || s.state?.wave > n; }, w, 8000));
      if (w === 1) await shot(page, 'survival-intermission');
    }
  }
  console.log(`INFO  ${swings} attacks over the match; health ${(await SV()).hp}`);
  // Endless (Phase 3.19.8): wave 6 follows; standing among its zombies ends the match.
  check('no victory: wave 6 begins (endless)', await waitL(page, () => window.koreez.survival().state?.wave === 6 && window.koreez.survival().state.phase === 'wave', null, 20000));
  const until = Date.now() + 60000;
  while (Date.now() < until && !(await page.evaluate(() => window.koreez.round().results))) {
    const z = (await page.evaluate(() => window.koreez.bots()))[0];
    if (z) await page.evaluate(([x, zz]) => window.koreez.teleport(x + 0.6, zz, 0), [z.targetX, z.targetZ]);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(800);
  const res = await page.evaluate(() => ({ title: document.getElementById('rs-title')?.textContent, sub: document.getElementById('rs-sub')?.textContent, you: document.getElementById('rs-you')?.textContent, meta: document.getElementById('rs-meta')?.textContent }));
  check('the results: wave 6 reached, 5 waves survived, the zombies defeated', res.title === 'Wave 6 reached' && /5 waves survived/.test(res.sub ?? '') && /12 zombies defeated/.test(res.sub ?? '') && /wave 6 reached/.test(res.meta ?? '') && /You defeated 12 zombies/.test(res.you ?? ''), JSON.stringify(res));
  await shot(page, 'survival-results');
  check('no page or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll Survival page checks passed');
process.exit(failed ? 1 : 0);
