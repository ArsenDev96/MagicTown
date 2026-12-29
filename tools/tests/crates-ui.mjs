// Phase 3.21.11: Survival's mystery crates in a real Chrome page: the mini-map marker, the prompt (E on a desktop, the Interact button on a phone), the
// opening, the reward and its chip, on a desktop, on the eight landscape phone sizes and on four upright ones; two players on one crate; and the crate's look on every
// graphics preset, near and far. The rules and the server: crates.mjs.
//
//   node tools/tests/crates-ui.mjs [serverUrl=http://localhost:3391/] [--part play|pair|look] [--only desktop,667x320,844x340n] [--shots DIR]
//
// Production build first. `play` (about 30 s per size; the sizes can be shared between several runs) and `pair`: one slow zombie, quick crates:
//   PORT=3391 MAX_POWERUPS=0 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"soloZombies":[1],"zombiesPerExtraPlayer":0,"waveMix":[[1,0,0]],"healthPickups":0,"zombieTypes":{"normal":{"health":1000000,"damage":30,"speed":0.02}},"zombieClearOfPlayers":10,"events":{"chance":0},"crates":{"firstWave":1,"firstMinMs":4500,"firstMaxMs":4500,"respawnMinMs":900,"respawnMaxMs":900,"max":1,"plan":["damage","speed","rapid","upgrade","health","shield"]}}' \
//   node server/index.ts
// `look` (about 40 s): no crates of the server's, the test shows its own:
//   PORT=3392 MAX_POWERUPS=0 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"soloZombies":[1],"waveMix":[[1,0,0]],"healthPickups":0,"zombieTypes":{"normal":{"health":1000000,"damage":1,"speed":0.02}},"zombieClearOfPlayers":10,"events":{"chance":0},"crates":{"max":0}}' \
//   node server/index.ts                 then: node tools/tests/crates-ui.mjs http://localhost:3392/ --part look
// Look at the screenshots: boxes cannot say whether a crate looks like one.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { measure, MIDDLE } from './hud-coverage.mjs';
import { CRATE_REWARD_DEFS } from '../../shared/crates.ts';
import { POWERUP_POINTS } from '../../shared/powerup-points.ts';
import { HEALTH_SPOTS } from '../../server/survival.ts';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const only = opt('--only')?.split(',') ?? null;
const part = opt('--part') ?? 'play';
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3391/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SIZES = [
  { tag: 'desktop', w: 1280, h: 720 },
  { tag: '667x320', w: 667, h: 320, dpr: 2 },
  { tag: '667x375', w: 667, h: 375, dpr: 2 },
  { tag: '844x340n', w: 844, h: 340, dpr: 3, inset: { l: 47, r: 47, b: 21 } },
  { tag: '844x390n', w: 844, h: 390, dpr: 3, inset: { l: 47, r: 47, b: 21 } },
  { tag: '852x393n', w: 852, h: 393, dpr: 3, inset: { l: 59, r: 59, b: 21 } },
  { tag: '915x360', w: 915, h: 360, dpr: 2.625 },
  { tag: '915x412', w: 915, h: 412, dpr: 2.625 },
  { tag: '932x430n', w: 932, h: 430, dpr: 3, inset: { l: 59, r: 59, b: 21 } },
  // Upright (the game suggests turning the phone, but plays like this too).
  { tag: '320x568', w: 320, h: 568, dpr: 2 },
  { tag: '360x740', w: 360, h: 740, dpr: 3 },
  { tag: '390x844n', w: 390, h: 844, dpr: 3, inset: { l: 0, r: 0, b: 34 } },
  { tag: '412x915', w: 412, h: 915, dpr: 2.625 },
].filter((s) => !only || only.includes(s.tag));

let failed = 0, passed = 0;
const check = (name, ok, extra = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== '' && !ok ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const S = (v) => JSON.stringify(v);
const waitL = (p, fn, arg = null, ms = 30000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

async function open(size, query = '', { name = 'Opener', join: code = null, before = null } = {}) {
  const phone = size.tag !== 'desktop';
  const context = await browser.newContext(phone ? {
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: true, hasTouch: true,
    userAgent: size.inset
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  } : { viewport: { width: size.w, height: size.h } });
  const { l = 0, r = 0, b = 0 } = size.inset ?? {};
  if (size.inset) await context.addInitScript(([l, r, b]) => { addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `:root{--sal:${l}px!important;--sar:${r}px!important;--sab:${b}px!important;--sat:0px!important}`; document.head.append(s); }); }, [l, r, b]);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  const press = (sel) => (phone ? page.locator(sel).first().tap() : page.locator(sel).first().click());
  await page.goto(base + query);
  await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
  await page.fill('#nickname', name);
  await press('#play');
  await waitL(page, () => window.koreez?.lobby().link === 'connected');
  if (code) {
    await press('#lb-to-join');
    await page.fill('#lb-code', code);
    await press('#lb-join-go');
  } else {
    await press('.lb-card[data-mode="survival"] .lb-card-btn');
    await page.waitForSelector('#lb-create-go', { state: 'visible' });
    await press('#lb-create-go');
  }
  await waitL(page, () => window.koreez.lobby().screen === 'room');
  await press('#lb-ready');
  if (before) await before(page);
  if (!code) {
    await waitL(page, () => window.koreez.lobby().start.enabled, null, 20000);
    await press('#lb-start');
  }
  const started = await waitL(page, () => window.koreez.lobby().playing && window.koreez.round().controller && window.koreez.survival().state?.phase === 'wave', null, 60000);
  await page.evaluate((phone) => {
    window.koreez.snowfall(false);
    if (phone) return;
    // Headless Chrome has no pointer lock: say it is locked, and keep the menu that opens without it out of the way.
    document.getElementById('esc-menu').style.setProperty('display', 'none', 'important');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('app') });
    document.dispatchEvent(new Event('pointerlockchange'));
  }, phone);
  return { context, page, started, phone };
}
const shot = (page, name) => (shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : null);


const crates = (page) => page.evaluate(() => window.koreez.crates());
/** Stands `d` m from crate `c`, facing it, the camera behind. */
const stand = (page, c, d) => page.evaluate(([c, d]) => {
  const k = window.koreez, p = k.player().position;
  let ax = p.x - c.x, az = p.z - c.z; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
  const yaw = Math.atan2(-ax, -az);
  k.teleport(c.x + ax * d, c.z + az * d, yaw); k.camera.placeBehind(yaw); k.camera.snap();
}, [c, d]);

/** What a crate has to do with on screen: the prompt and every control and panel. */
const layout = (page) => page.evaluate(() => {
  const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const vis = (e) => !!e && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
  const boxes = {};
  for (const [n, s] of Object.entries({ health: '.sv-health', minimap: '#minimap', panel: '.sv-panel', prompt: '#refill-prompt', chips: '#abilities', feed: '#feed > *', kit: '.kit', crosshair: '.crosshair', hint: '#rotate-hint' })) { const e = document.querySelector(s); if (vis(e)) boxes[n] = R(e); }
  for (const b of document.querySelectorAll('#touch button')) if (vis(b)) boxes['touch ' + (b.className.match(/tc-(?!btn)\w+/)?.[0] ?? b.className)] = R(b);
  const i = document.querySelector('.tc-interact');
  return { boxes, interact: vis(i) ? { text: i.querySelector('.tc-label').textContent, disabled: i.classList.contains('disabled'), cut: i.querySelector('.tc-label').scrollWidth > i.querySelector('.tc-label').clientWidth + 1 } : null };
});
const ov = (a, c) => a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;


async function play(size) {
  const T = size.tag;
  const { context, page, started, phone } = await open(size);
  const { l = 0, r = 0, b = 0 } = size.inset ?? {};
  const press = () => (phone ? page.locator('.tc-interact').tap() : page.keyboard.press('KeyE'));
  const clashes = (d) => { const e = Object.entries(d.boxes); return e.flatMap(([n, p], i) => e.slice(i + 1).filter(([m, q]) => ov(p, q)).map(([m]) => `${n} × ${m}`)); };
  const inside = (d) => Object.entries(d.boxes).filter(([n, p]) => !(p.x >= l - 0.5 && p.y >= -0.5 && p.x + p.w <= size.w - r + 0.5 && p.y + p.h <= size.h - b + 0.5)).map(([n]) => n);
  try {
    check(`${T}: the match starts`, started);
    const usual = await crates(page);
    const PLAN = ['damage', 'speed', 'rapid', 'upgrade', 'health', 'shield'];
    for (const [i, reward] of PLAN.entries()) {
      const def = CRATE_REWARD_DEFS[reward], n = `${T} ${def.name}`;
      check(`${n}: a crate appears`, await waitL(page, () => window.koreez.crates().list.length === 1, null, 12000));
      const c = (await crates(page)).list[0];
      if (i === 0) {
        await sleep(400);
        const d = await layout(page), m = await page.evaluate(() => window.koreez.minimap());
        const mark = m.markers.find((x) => x.what === 'crate');
        const far = await page.evaluate((c) => { const p = window.koreez.player().position; return Math.hypot(p.x - c.x, p.z - c.z); }, c);
        check(`${n}: its marker is on the mini-map${far > m.radius ? ', on the rim' : ''}`, !!mark && Math.abs(mark.x - c.x) < 0.01 && mark.edge === far > m.radius * 0.93 || !!mark && Math.abs(far - m.radius) < 6, S([mark, far, m.radius]));
        check(`${n}: nothing else on the screen for it (no prompt, no panel, no message)`, !d.boxes.prompt && !d.interact && !(await crates(page)).feed.length, S(d));
        await stand(page, c, 7); await sleep(700);
        await shot(page, `${T}-1-waiting`);
      }
      if (reward === 'health') { // a zombie's swipe first
        for (let k = 0; k < 60 && (await page.evaluate(() => window.koreez.combat().hp >= window.koreez.combat().maxHp)); k++) {
          await page.evaluate(() => { const k = window.koreez, z = k.bots()[0]; k.teleport(z.targetX + 1, z.targetZ, -Math.PI / 2); });
          await sleep(200);
        }
      }
      await stand(page, c, 1.3); await sleep(250);
      const d = await layout(page), near = await crates(page);
      if (phone) check(`${n}: Interact says “Open crate”`, d.interact?.text === 'Open crate' && !d.interact.disabled && !d.interact.cut && !d.boxes.prompt, S(d.interact));
      else check(`${n}: the prompt says “E Open crate”`, near.promptText === 'Open crate' && !!d.boxes.prompt, S(near.promptText));
      if (i === 0) {
        check(`${n}: by the crate: every control and panel clear of the others, on screen`, clashes(d).length === 0 && inside(d).length === 0, S([clashes(d), inside(d)]));
        await shot(page, `${T}-2-prompt`);
        // let go: out of reach
        // (the page itself walks away as soon as it opens: from out here a busy computer can need longer than the 0.8 s it takes)
        // Which way: 5 m off must be open ground (inside a building the page puts us on the nearest free spot, perhaps still in reach).
        const free = await page.evaluate(async (c) => {
          const k = window.koreez, p = k.player().position, a0 = Math.atan2(p.x - c.x, p.z - c.z);
          for (let i = 0; i < 12; i++) {
            const a = a0 + i * (Math.PI / 6);
            k.teleport(c.x + Math.sin(a) * 5, c.z + Math.cos(a) * 5, a + Math.PI);
            await new Promise((r) => setTimeout(r, 120));
            const q = k.player().position;
            if (Math.hypot(q.x - c.x, q.z - c.z) > 4) return true;
          }
          return false;
        }, c);
        check(`${n}: there is room to walk off`, free);
        await stand(page, c, 1.3); await sleep(250);
        const started = page.evaluate(([c, d]) => new Promise((done) => {
          const k = window.koreez, end = performance.now() + 5000, look = () => {
            const s = k.crates();
            if (s.list[0]?.opener > 0 && s.prompt === 'opening') {
              const p = k.player().position, l = Math.hypot(p.x - c.x, p.z - c.z) || 1, yaw = Math.atan2(c.x - p.x, c.z - p.z);
              k.teleport(c.x + ((p.x - c.x) / l) * d, c.z + ((p.z - c.z) / l) * d, yaw);
              done(true);
            } else if (performance.now() > end) done(false);
            else requestAnimationFrame(look);
          };
          look();
        }), [c, 5]);
        await press();
        check(`${n}: it starts to open`, await started);
        await sleep(1100);
        const x = await crates(page);
        check(`${n}: walking off: closed again, nothing given`, x.list.length === 1 && x.list[0].opener === 0 && x.list[0].progress === 0 && x.played.cancelled === 1 && x.played.opened === 0 && x.prompt === null, S([x.list, x.played, await page.evaluate((c) => { const p = window.koreez.player().position; return ['m away', +Math.hypot(p.x - c.x, p.z - c.z).toFixed(2), 'crate', c.x, c.z]; }, c)]));
        await stand(page, c, 1.3); await sleep(250);
      }
      await press();
      await waitL(page, () => window.koreez.crates().list[0]?.progress > 0.55, null, 2000);
      const o = await layout(page);
      if (i < 2) check(`${n}: while it opens the ${phone ? 'button' : 'prompt'} says so`, phone ? o.interact?.text === 'Opening…' && o.interact.disabled : (await crates(page)).promptText === 'Opening…', S(o.interact));
      if (i === 0) await shot(page, `${T}-3-opening`);
      check(`${n}: it opens`, await waitL(page, (i) => window.koreez.crates().played.opened === i + 1, i, 2500));
      await sleep(620);
      const [g, z, marks] = await Promise.all([crates(page), layout(page), page.evaluate(() => window.koreez.minimap().markers.filter((m) => m.what === 'crate').length)]); // before the next one comes
      await shot(page, `${T}-4-${reward}`);
      check(`${n}: revealed, with its burst and sound, and one line in the feed`, g.ending[0]?.reward === reward && g.bursts === i + 1 && g.sounds['crate-open'] === i + 1 && g.sounds['crate-rattle'] >= i + 1 && g.feed[0]?.startsWith(def.name + '!'), S([g.ending, g.bursts, g.sounds, g.feed]));
      check(`${n}: the marker and the prompt are gone`, g.prompt === null && !z.interact && !z.boxes.prompt && marks === 0, S([g.prompt, z.interact, marks]));
      const chip = g.chips.find((x) => x.cls.includes(reward === 'shield' ? 'ab-shield' : `ab-crate-${reward}`));
      if (reward === 'health') check(`${n}: health is full`, await page.evaluate(() => { const c = window.koreez.combat(); return c.hp === c.maxHp; }));
      else if (reward === 'upgrade') { const u = await page.evaluate(() => window.koreez.upgrades().state.levels); check(`${n}: one level more`, Object.values(u).reduce((a, b) => a + b, 0) === 1 && /Lv 1$/.test(g.feed[0]), S([u, g.feed])); }
      else check(`${n}: its chip runs`, !!chip && /\d+ s/.test(chip.text), S(g.chips));
      if (reward === 'speed') check(`${n}: 25% faster`, g.speed === 1.25, g.speed);
      if (reward === 'rapid') check(`${n}: 30% shorter cooldown`, Math.abs(g.cooldown - usual.cooldown * 0.7) < 0.001, S([usual.cooldown, g.cooldown]));
      if (reward === 'shield') check(`${n}: the shield is up`, g.shield > 6, g.shield);
      const m = await page.evaluate(measure, { MIDDLE });
      if (phone) {
        const cl = clashes(z).filter((x) => !/feed × touch|crosshair/.test(x));
        check(`${n}: permanent HUD ${m.permPct.toFixed(1)}% (under 15%), no drag caught, nothing on top of anything`, m.permPct < 15 && Object.keys(m.gesture.blockers ?? {}).every((k) => /^#rotate-(hint|dismiss)/.test(k)) && cl.length === 0 && inside(z).length === 0, S([m.permPct, m.gesture, cl, inside(z)]));
        if (reward === 'rapid') info(`${T}: perm ${m.permPct.toFixed(1)}%  with everything up ${m.infoPct?.toFixed(1)}%  middle ${m.midInfoPct.toFixed(1)}%`);
      }
      check(`${n}: the middle of the screen stays free (${m.midInfoPct.toFixed(1)}%)`, m.midInfoPct < (size.h < 600 && size.w < 400 ? 15 : 3), m.midInfoPct); // the smallest upright phone: the feed and the health strip reach into it
    }
    if (phone) { // the wave panel at its fullest: a late wave with an event, many zombies, a full room, a high score
      await page.evaluate(() => {
        const p = document.querySelector('.sv-panel'), st = p.querySelectorAll('.sv-stat b');
        p.querySelector('.sv-wave').textContent = 'Wave 38'; p.querySelector('.sv-event').hidden = false; p.querySelector('.sv-event-ico').textContent = '🏃';
        ['80', '16/16', '512'].forEach((t, i) => { st[i].textContent = t; });
      });
      const f = await layout(page), cut = await page.evaluate(() => { const p = document.querySelector('.sv-panel'); return p.scrollWidth - p.clientWidth; });
      check(`${T}: the fullest wave panel: nothing cut off, clear of the buttons and the map`, cut <= 1 && !clashes(f).some((x) => /panel/.test(x)) && inside(f).length === 0, S([cut, clashes(f), inside(f), f.boxes.panel]));
      await shot(page, `${T}-5-full-panel`);
      const g = await page.evaluate(() => { const p = document.querySelector('.sv-panel'), had = p.classList.contains('done'); p.classList.add('done'); p.querySelector('.sv-wave').textContent = 'Wave 38 · next in 10s'; p.querySelector('.sv-event').hidden = true; const r = p.scrollWidth - p.clientWidth; return [r, had]; });
      const h = await layout(page);
      check(`${T}: …and between two waves (“next in 10s”)`, g[0] <= 1 && !clashes(h).some((x) => /panel/.test(x)) && inside(h).length === 0, S([g, clashes(h), h.boxes.panel]));
      await shot(page, `${T}-6-next-in`);
    }
    check(`${T}: a crate that appears within earshot is heard`, ((await crates(page)).sounds['crate-appear'] ?? 0) >= 3, S((await crates(page)).sounds));
    if (!phone) { // a solo pause: the boosts stand still
      const before = await crates(page);
      await page.evaluate(() => { Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => null }); document.dispatchEvent(new Event('pointerlockchange')); });
      check(`${T}: the match pauses`, await waitL(page, () => window.koreez.round().paused, null, 5000));
      const p0 = await crates(page); await sleep(1500); const p1 = await crates(page);
      check(`${T}: paused: the chips stand still`, S(p0.boosts) === S(p1.boosts) && p0.shield === p1.shield && S(p0.chips.map((c) => c.text)) === S(p1.chips.map((c) => c.text)) && p0.shield > 0, S([before.shield, p0.shield, p1.shield, p0.boosts, p1.boosts]));
      await page.evaluate(() => { Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('app') }); document.dispatchEvent(new Event('pointerlockchange')); });
      await waitL(page, () => !window.koreez.round().paused, null, 5000); await sleep(400);
      const p2 = await crates(page);
      check(`${T}: resumed: they run on from there`, p2.shield < p1.shield && p2.shield > p1.shield - 1.5, S([p1.shield, p2.shield]));
    }
    check(`${T}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T}: the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
    await shot(page, `${T}-error`)?.catch(() => {});
  }
  await context.close();
}

/** Two players in one room: the same crate, one opens it, both see it; a dropped connection gets it back. */
async function pair() {
  const size = { tag: 'desktop', w: 960, h: 600 };
  let second = null;
  const first = await open(size, '', { name: 'Ada', before: async (page) => {
    const code = await page.evaluate(() => window.koreez.lobby().room?.code ?? document.querySelector('#lb-room-code')?.textContent?.trim());
    second = open(size, '', { name: 'Bo', join: code });
    await waitL(page, () => (window.koreez.lobby().room?.members?.length ?? 0) === 2, null, 30000);
    await sleep(600);
  } });
  const a = first.page, b = (await second).page;
  try {
    check('two players in one match', first.started && (await second).started);
    for (const p of [a, b]) await waitL(p, () => window.koreez.crates().list.length === 1, null, 12000);
    const [x, y] = [await crates(a), await crates(b)];
    const c = x.list[0];
    check('both see the same crate at the same place', S(x.list.map((q) => [q.id, q.x, q.y, q.z])) === S(y.list.map((q) => [q.id, q.x, q.y, q.z])), S([x.list, y.list]));
    await stand(a, c, 1.2); await stand(b, c, 1.6); await sleep(400);
    await a.keyboard.press('KeyE');
    await waitL(b, () => window.koreez.crates().list[0]?.progress > 0.3, null, 2000);
    const seen = await crates(b);
    check('one opens it: the other sees it rattle, and “Being opened”', seen.list[0]?.opener > 0 && seen.prompt === 'busy' && seen.promptText === 'Being opened', S(seen.list));
    await b.keyboard.press('KeyE');
    await shot(b, 'pair-opening');
    for (const p of [a, b]) await waitL(p, () => window.koreez.crates().played.opened === 1, null, 3000);
    await sleep(500);
    const [p, q] = [await crates(a), await crates(b)];
    await shot(b, 'pair-opened');
    check('opened once: the same reward on both pages, the boost only for the one who opened it', p.ending[0]?.reward === 'damage' && q.ending[0]?.reward === 'damage' && p.boosts.damage > 10 && q.boosts.damage === 0 && p.chips.length === 1 && q.chips.length === 0, S([p.boosts, q.boosts]));
    check('the feeds say who got what', p.feed[0] === 'Double Damage! ×2 damage for 12 s' && /Ada.* opened a crate: Double Damage$/.test(q.feed[0]), S([p.feed, q.feed]));
    await waitL(a, () => window.koreez.crates().list.length === 1, null, 5000);
    const id = (await crates(a)).list[0]?.id, left = p.boosts.damage;
    await a.evaluate(() => window.koreez.netDrop());
    await sleep(300);
    check('a dropped connection comes back to the same crate and the boost still running', await waitL(a, (id) => window.koreez.net().status === 'connected' && window.koreez.crates().list[0]?.id === id && window.koreez.crates().boosts.damage > 0, id, 12000) && (await crates(a)).boosts.damage < left, S(await crates(a)));
    check('no page errors', a.errors.length + b.errors.length === 0, S([a.errors, b.errors]));
  } catch (e) { check('the walk-through completes', false, String(e.stack).split('\n').slice(0, 3).join(' ')); }
  await first.context.close(); await (await second).context.close();
}

/** The crate on one graphics preset: near, across a street, far; day, evening and winter; the opening and every reward card. */
async function places(page) {
  // Every place a crate can come, against the town as the page knows it: nothing in the way of the box, of the player beside it, or overhead.
  const spots = HEALTH_SPOTS.map((i) => [i, POWERUP_POINTS[i].x, POWERUP_POINTS[i].y, POWERUP_POINTS[i].z]);
  const bad = await page.evaluate((spots) => {
    const { collision, ground } = window.koreez.world(), out = [];
    for (const [i, x, y, z] of spots) {
      const why = [];
      if (Math.abs(ground.sample(x, z) - y) > 0.12) why.push(`ground ${ground.sample(x, z).toFixed(2)} not ${y}`);
      for (let k = 0; k < 16; k++) { // nothing within the box, seen from its middle
        const a = (k / 16) * Math.PI * 2, r = 0.5;
        if (collision.sightBlocked(x, y + 0.3, z, x + Math.sin(a) * r, y + 0.3, z + Math.cos(a) * r, 0)) why.push(`side ${k}`);
      }
      if (collision.sightBlocked(x, y + 0.3, z, x, y + 2.2, z, 0)) why.push('overhead');
      if (![...Array(16)].some((_, k) => { const a = (k / 16) * Math.PI * 2; return !collision.sightBlocked(x, y + 0.7, z, x + Math.sin(a) * 3, y + 0.7, z + Math.cos(a) * 3, 0); })) why.push('closed in');
      if (why.length) out.push([i, x, z, why.join(', ')]);
    }
    return out;
  }, spots);
  check(`all ${spots.length} places a crate can come are clear in the page's own town: on its ground, nothing in the box, open to walk up to`, bad.length === 0, S(bad));
}

async function look(quality) {
  const T = `quality ${quality}`;
  const { context, page, started } = await open({ tag: 'desktop', w: 1280, h: 720 }, `?quality=${quality}`);
  try {
    check(`${T}: the match starts`, started);
    await waitL(page, () => document.querySelector('.sv-banner')?.hidden, null, 12000);
    await page.addStyleTag({ content: '.hud, .sv-health, .crosshair, .minimap, #labels { visibility: hidden !important; }' });
    await page.evaluate((s) => { const k = window.koreez; k.teleport(s.x, s.z, s.yaw); k.camera.placeBehind(s.yaw); k.camera.snap(); }, { x: -0.25, z: -49.75, yaw: Math.PI / 2 }); // a straight, open street
    await sleep(700);
    /** A crate `d` m in front of the camera, a little to the right of the player; its box on screen. */
    const place = (d, id) => page.evaluate(([d, id]) => {
      const k = window.koreez, cam = k.camera.camera; cam.updateMatrixWorld();
      const C = cam.position, dir = new C.constructor(); cam.getWorldDirection(dir);
      const l = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / l, fz = dir.z / l, s = Math.max(1.1, d * 0.09);
      const x = C.x + fx * d - fz * s, z = C.z + fz * d + fx * s, y = k.world().ground.sample(x, z);
      k.crateShow(x, y, z, id);
      const p = (h) => { const v = new C.constructor(x, y + h, z).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; };
      const a = p(0), b = p(1.5), h = Math.max(8, a.y - b.y);
      return { x: Math.round(a.x - h * 0.45), y: Math.round(b.y - h * 0.1), width: Math.round(h * 0.9), height: Math.round(h * 1.2) };
    }, [d, id]);
    /** Shares of a picture that are the crate's purple, and the question mark's white and gold. */
    const colours = async (clip, name) => {
      const png = await page.screenshot({ clip });
      if (shots && name) writeFileSync(join(shots, `look-${quality}-${name}.png`), png);
      return page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d'); g.drawImage(img, 0, 0);
        const p = g.getImageData(0, 0, img.width, img.height).data; let purple = 0, mark = 0;
        for (let i = 0; i < p.length; i += 4) {
          const [r, gr, b] = [p[i], p[i + 1], p[i + 2]], max = Math.max(r, gr, b), min = Math.min(r, gr, b);
          if (b === max && r > gr + 12 && b > gr + 45) purple++;
          if (r > 225 && gr > 185 && b > 80 && r >= b) mark++;
        }
        return { purple: purple / (p.length / 4), mark: mark / (p.length / 4) };
      }, png.toString('base64'));
    };
    if (quality === 'high') await places(page);
    const rows = [];
    let id = 9100;
    for (const [name, d] of [['near', 6], ['medium', 16], ['far', 40], ['very-far', 80]]) {
      const box = await place(d, ++id); await sleep(900);
      const c = await colours(box, name); rows.push([name, c]);
      if (name !== 'very-far') await shot(page, `look-${quality}-scene-${name}`);
      check(`${T}, ${name} (${d} m): purple ${(100 * c.purple).toFixed(0)}% of its box, the question mark ${(100 * c.mark).toFixed(0)}%`, c.purple > (d > 60 ? 0.12 : 0.15) && c.mark > 0.015, S(c)); // at 80 m the whole crate is some 15 pixels, its metal and purple run together
      await page.evaluate((id) => window.koreez.crateOpenShown(id, 'shield'), id); await sleep(2000);
    }
    if (quality === 'high') {
      for (const [k, reward] of Object.keys(CRATE_REWARD_DEFS).entries()) {
        const box = await place(6, ++id); await sleep(500);
        if (k === 0) { await page.evaluate((id) => window.koreez.crateOpeningShown(id, 1), id); await sleep(600); await colours({ ...box, y: box.y - 40, height: box.height + 50 }, 'opening'); }
        await page.evaluate(([id, r]) => window.koreez.crateOpenShown(id, r), [id, reward]); await sleep(800);
        const wide = { x: box.x - 90, y: box.y - 90, width: box.width + 180, height: box.height + 110 };
        if (shots) writeFileSync(join(shots, `reward-${reward}.png`), await page.screenshot({ clip: wide }));
        const e = (await crates(page)).ending; check(`${T}: ${reward}: its card is up`, e.length === 1 && e[0].reward === reward, S(e));
        await sleep(1700);
      }
      check(`${T}: opened ones go, and are used again`, (await crates(page)).ending.length === 0 && (await crates(page)).pooled <= 2, S(await crates(page)));
    }
    for (const [name, env, evening] of [['evening', 'classic', true], ['winter-evening', 'christmas', true], ['winter', 'christmas', false], ['classic', 'classic', false]]) {
      await page.evaluate(([e, v]) => { window.koreez.setEnvironment(e); window.koreez.setEvening(v); window.koreez.snowfall(false); }, [env, evening]);
      await sleep(1600);
      const box = await place(8, ++id); await sleep(700);
      const c = await colours(box, name);
      if (name === 'evening') await shot(page, `look-${quality}-scene-evening`);
      check(`${T}, ${name}: still a purple crate (${(100 * c.purple).toFixed(0)}%) with a glowing question mark (${(100 * c.mark).toFixed(0)}%)`, c.purple > 0.15 && c.mark > 0.015, S(c));
      await page.evaluate((id) => window.koreez.crateOpenShown(id, 'shield'), id); await sleep(300);
    }
    check(`${T}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) { check(`${T}: the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' ')); }
  await context.close();
}

if (part === 'look') await Promise.all(['low', 'medium', 'high'].filter((q) => !only || only.includes(q)).map(look));
else if (part === 'pair') await pair();
else for (const size of SIZES) await play(size);
await browser.close();
console.log(failed ? `\n${passed} passed, ${failed} check(s) FAILED` : `\nAll ${passed} checks passed`);
process.exit(failed ? 1 : 0);
