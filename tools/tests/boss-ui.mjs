// Phase 3.19.9: the Zombie King on a real page (Chrome).
//  1. His look, fed to the page's own crowd as zombie-types-ui.mjs does (kind 3 on the wire), for each graphics preset: crown,
//     cape and dark purple armour with green light at 10, 22 and 50 m (the far one in far detail), no change at the near/far
//     switch, about twice a Normal zombie's height, always drawn.
//  2. A real boss fight on a server whose second wave is a boss wave: the banner, the big bar with his name, the ability chips,
//     the Ground Slam's red ring on the ground before it lands, his rage (bar, tag, glow), his fall, the bar gone once the wave is
//     over, "Zombie King II" two waves later, the phone layouts (portrait and a short landscape screen), and the results tile.
//
//   node tools/tests/boss-ui.mjs [serverUrl=http://localhost:3369/] [--shots DIR] [--qualities auto,low,medium,high] [--skip-looks]
//
// Needs a built page (npm run build) served by a server with quick play (the looks) and a quick boss (the fight):
//   PORT=3369 SOLO_TESTING=1 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":4000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":2}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":2,"escortShare":0,"minEscorts":1,"king":{"health":250,"damage":4,"introMs":1500},"slam":{"firstMs":3000,"cooldownMs":5000,"windupMs":1800,"damage":4},"summon":{"firstMs":4000,"cooldownMs":6000,"count":1,"maxAlive":2,"maxPerBoss":3}}}' \
//   node server/index.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { BOSS_WIRE, SURVIVAL } from '../../shared/survival.ts';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const qualities = (opt('--qualities') ?? 'auto,low,medium,high').split(',');
const skipLooks = args.includes('--skip-looks');
const only = args.includes('--phone-only') ? 'phone' : args.includes('--looks-only') ? 'looks' : null;
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3369/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const head = (t) => console.log(`\n--- ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOT = 1_000_000;
const KING = SURVIVAL.boss.king;
/** An open street (as in zombie-types-ui.mjs), looking +x. */
const SPOT = { x: -0.25, z: -49.75, yaw: Math.PI / 2 };
/** Colour classes: his armour's dark purple, his green light (seams, trim, cape edge, jewels), the crown's gold. */
const COLOURS = {
  purple: { hue: [250, 290], s: 0.35, v: [0.12, 0.7] },
  green: { hue: [80, 135], s: 0.45, v: [0.45, 1] },
  gold: { hue: [30, 52], s: 0.55, v: [0.4, 0.95] },
};

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

/** 1. His look at every distance and preset. */
async function looks(q) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?quality=${q}&quickplay`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await page.fill('#nickname', 'Viewer');
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.welcome().playing, null, { timeout: 60000 });
  await page.addStyleTag({ content: '#esc-menu, #lock-hint, #pause-shade { display: none !important; }' });
  await page.evaluate((s) => { const k = window.koreez; k.snowfall(false); k.teleport(s.x, s.z, s.yaw); k.camera.placeBehind(s.yaw); k.camera.snap(); k.botsClear(); }, SPOT);
  await sleep(1500);
  let n = 1;
  /** One character of wire kind `kind` `d` m ahead, a little to the side, facing the camera; returns its crop. */
  const place = async (d, kind, scale) => {
    const box = await page.evaluate(([d, n, id, kind, scale]) => {
      const k = window.koreez, cam = k.camera.camera;
      cam.updateMatrixWorld();
      const C = cam.position;
      const dir = new C.constructor();
      cam.getWorldDirection(dir);
      const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
      const off = d < 12 ? 2.8 : Math.min(2.4, d * 0.12);
      const ahead = Math.sqrt(Math.max(0, d * d - off * off));
      const x = C.x + fx * ahead - fz * off, z = C.z + fz * ahead + fx * off;
      k.botsApply({ n, full: 1, bots: [[id, x, z, Math.atan2(C.x - x, C.z - z), 0, 0, 0, kind]] });
      const p = (y) => { const v = new C.constructor(x, y, z).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; };
      const feet = p(0), top = p(2.45 * scale); // room above the head for the crown
      const h = Math.max(4, feet.y - top.y);
      return { x: Math.round(feet.x - h * 0.42), y: Math.round(top.y - h * 0.03), width: Math.round(h * 0.84), height: Math.round(h * 1.08) };
    }, [d, n++, BOT, kind, scale]);
    await sleep(900);
    return box;
  };
  const grab = async (box, name) => {
    const clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, 1280 - Math.max(0, box.x)), height: Math.min(box.height, 720 - Math.max(0, box.y)) };
    const png = await page.screenshot({ clip });
    if (shots && name) writeFileSync(join(shots, `${q}-${name}.png`), png);
    return page.evaluate(async (b64) => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return { w: img.width, h: img.height, rgb: Array.from(g.getImageData(0, 0, img.width, img.height).data) };
    }, png.toString('base64'));
  };
  /** His own pixels (against the same crop without him): the share of each colour class, his mean colour, his height in rows. */
  const measure = async (box, name) => {
    const withZ = await grab(box, name);
    await page.evaluate(() => window.koreez.botsClear());
    await sleep(250);
    const bg = await grab(box, null);
    const d = withZ.rgb, e = bg.rgb;
    const share = { purple: 0, green: 0, gold: 0 };
    let px = 0, sr = 0, sg = 0, sb = 0, top = Infinity, bottom = -1;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - e[i]) + Math.abs(d[i + 1] - e[i + 1]) + Math.abs(d[i + 2] - e[i + 2]) < 40) continue;
      px++;
      const row = Math.floor(i / 4 / withZ.w);
      top = Math.min(top, row); bottom = Math.max(bottom, row);
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
      sr += r; sg += g; sb += b;
      const max = Math.max(r, g, b), min = Math.min(r, g, b), s = max ? (max - min) / max : 0;
      let h = 0;
      if (max !== min) h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
      h = (h * 60 + 360) % 360;
      for (const [c, C] of Object.entries(COLOURS)) if (h >= C.hue[0] && h <= C.hue[1] && s > C.s && max >= C.v[0] && max <= C.v[1]) share[c]++;
    }
    const k = Math.max(1, px);
    return { px, purple: +(share.purple / k).toFixed(3), green: +(share.green / k).toFixed(3), gold: +(share.gold / k).toFixed(3), mean: [sr / k, sg / k, sb / k], height: bottom >= top ? bottom - top + 1 : 0 };
  };
  const gap = (a, b) => +Math.hypot(a.mean[0] - b.mean[0], a.mean[1] - b.mean[1], a.mean[2] - b.mean[2]).toFixed(3);
  const describe = () => page.evaluate(() => window.koreez.bots()[0]);
  const r = { dist: {} };
  for (const [name, d] of [['near', 10], ['medium', 22], ['far', 50]]) {
    const box = await place(d, BOSS_WIRE, KING.scale);
    const b = await describe();
    const m = await measure(box, `king-${name}`);
    r.dist[name] = { d, kind: b?.kind, far: b?.far, drawCalls: b?.drawCalls, jacket: b?.jacket, hat: b?.hat, clothing: b?.clothing, hair: b?.hair, scale: b?.scale, purple: m.purple, green: m.green, gold: m.gold, height: m.height, pixels: m.px };
  }
  // A Normal zombie at 22 m, for his size (at 22 m both stand well inside the view; nearer, his 4 m fill the frame unevenly).
  const nbox = await place(22, 0, 1);
  const normal = await measure(nbox, null);
  await place(20, BOSS_WIRE, KING.scale);
  const nb = await place(28, BOSS_WIRE, KING.scale);
  const nearAt28 = await describe();
  const A = await measure(nb, 'king-band-near');
  await place(20, BOSS_WIRE, KING.scale);
  await place(44, BOSS_WIRE, KING.scale);
  const fb = await place(28, BOSS_WIRE, KING.scale);
  const farAt28 = await describe();
  const B = await measure(fb, 'king-band-far');
  r.band = { nearDetail: nearAt28?.far === false, farDetail: farAt28?.far === true, colourGap: gap(A, B), purpleNear: A.purple, purpleFar: B.purple, greenNear: A.green, greenFar: B.green };
  r.size = +(r.dist.medium.height / Math.max(1, normal.height)).toFixed(2);
  info(`${q}: ${JSON.stringify(r.dist)} band ${JSON.stringify(r.band)} size ×${r.size} (normal ${normal.height} px)`);
  const { near, medium, far } = r.dist;
  check(`${q}: drawn as the King at every distance (crown, cape, armour, bald, ×${KING.scale})`, [near, medium, far].every((x) => x.kind === 'king' && x.hat === 'king-crown' && x.clothing === 'king-cape' && x.jacket === 'king-armor' && x.hair === 'none' && x.scale === KING.scale), JSON.stringify(near));
  check(`${q}: near and medium in near detail, far in far detail with fewer draw calls`, near.far === false && medium.far === false && far.far === true && far.drawCalls < near.drawCalls, `${near.drawCalls} → ${far.drawCalls}`);
  check(`${q}: his dark purple armour shows at every distance`, near.purple > 0.12 && medium.purple > near.purple * 0.5 && far.purple > near.purple * 0.5, `${near.purple} / ${medium.purple} / ${far.purple}`);
  check(`${q}: his green light and gold crown show near and far`, near.green > 0.008 && far.green > 0.004 && near.gold > 0.004 && far.gold > 0.002, `green ${near.green} / ${far.green}, gold ${near.gold} / ${far.gold}`);
  check(`${q}: no change of look at the near/far switch (28 m)`, r.band.nearDetail && r.band.farDetail && r.band.colourGap < 0.06 && Math.abs(r.band.purpleNear - r.band.purpleFar) < 0.1, JSON.stringify(r.band));
  check(`${q}: about twice a Normal zombie's height on screen at 22 m (his crown against its hair)`, r.size > 1.8 && r.size < 2.6, `×${r.size}`);
  if (shots && q === qualities[0]) {
    // For the report: the King among the three types at 9 m, then near and far.
    await page.evaluate(([n, id]) => {
      const k = window.koreez, cam = k.camera.camera, C = cam.position;
      const dir = new C.constructor();
      cam.getWorldDirection(dir);
      const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
      const at = (d, side, kind, i) => { const x = C.x + fx * d - fz * side, z = C.z + fz * d + fx * side; return [id + i, x, z, Math.atan2(C.x - x, C.z - z), 0, 0, 0, kind]; };
      k.botsApply({ n, full: 1, bots: [at(10, -3.2, 1, 0), at(10, -1.4, 0, 1), at(10.5, 1.0, 3, 2), at(10, 3.4, 2, 3)] });
    }, [n++, BOT]);
    await sleep(1300);
    await page.screenshot({ path: join(shots, `${q}-king-lineup.png`) });
    await page.evaluate(([n, id]) => {
      const k = window.koreez, cam = k.camera.camera, C = cam.position;
      const dir = new C.constructor();
      cam.getWorldDirection(dir);
      const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
      const at = (d, side, i) => { const x = C.x + fx * d - fz * side, z = C.z + fz * d + fx * side; return [id + i, x, z, Math.atan2(C.x - x, C.z - z), 0, 0, 0, 3]; };
      k.botsApply({ n, full: 1, bots: [at(12, -2.5, 0), at(48, 3.5, 1)] });
    }, [n++, BOT]);
    await sleep(1300);
    await page.screenshot({ path: join(shots, `${q}-king-near-and-far.png`) });
  }
  check(`${q}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.close();
  return r;
}

/** Layout helpers (page side). */
const rectOf = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; }, sel);
const overlaps = (a, b) => !!a && !!b && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

/** 3. A phone (touch, 390×844, then turned to 844×390): wave 2's King with the touch layout (minimap, buttons, stick). */
async function phone() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const waitL = (fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const inWave = (w, ms = 40000) => waitL((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, ms);
  await page.goto(base);
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', 'Pocket');
  await page.click('#play');
  check('phone: the lobby connects', await waitL(() => window.koreez?.lobby().link === 'connected'));
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await page.click('#lb-create-go');
  await waitL(() => window.koreez.lobby().screen === 'room');
  await page.click('#lb-ready');
  await waitL(() => window.koreez.lobby().start.enabled, null, 8000);
  await page.click('#lb-start');
  check('phone: the match starts, with the touch layout', await waitL(() => window.koreez.lobby().playing, null, 40000) && await inWave(1) && await page.evaluate(() => document.getElementById('app').classList.contains('touch-ui')));
  await page.evaluate(() => window.koreez.snowfall(false));
  // Wave 1's zombie: stand on it and swing.
  for (let i = 0; i < 120 && !(await page.evaluate(() => window.koreez.survival().state?.wave >= 2)); i++) {
    const z = (await page.evaluate(() => window.koreez.bots()))[0];
    if (z) await page.evaluate(([x, zz]) => { window.koreez.teleport(x + 1.1, zz, -Math.PI / 2); window.koreez.swing(); }, [z.targetX, z.targetZ]);
    await sleep(500);
  }
  check('phone: wave 2, the King', await inWave(2) && await waitL(() => window.koreez.boss().hud.shown, null, 5000));
  const parts = ['.sv-boss', '.sv-panel', '.minimap', '.sv-health', '.sv-banner', '.round-bar', '.kit', '.abilities', '.tc-top', '.tc-stick'];
  for (const [w, h, name] of [[390, 844, 'portrait'], [844, 390, 'landscape']]) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(800);
    const R = {};
    for (const s of parts) R[s] = await rectOf(page, s);
    // Each action button on its own (their box has empty corners).
    const btns = await page.evaluate(() => [...document.querySelectorAll('.tc-actions .tc-btn')].filter((b) => !b.hidden && getComputedStyle(b).display !== 'none').map((b) => { const r = b.getBoundingClientRect(); return { cls: b.className.split(' ')[1], x: r.x, y: r.y, w: r.width, h: r.height }; }));
    for (const b of btns) R['.' + b.cls] = b;
    const bar = R['.sv-boss'];
    const clash = Object.entries(R).filter(([s, r]) => s !== '.sv-boss' && overlaps(bar, r)).map(([s]) => s);
    info(`phone ${name}: ${JSON.stringify(R)}`);
    if (shots) await page.screenshot({ path: join(shots, `boss-touch-${name}.png`) });
    check(`phone ${name} (touch, ${w}×${h}): the boss bar is on screen and clear of the panel, minimap, health and controls`, (!!bar || (h < 520 && !!R['.sv-banner'])) && (!bar || (bar.x >= 0 && bar.x + bar.w <= w && clash.length === 0)), clash.join(', ') || JSON.stringify(bar));
    if (h < 520 && !bar) {
      // A banner is up on a short screen: the bar steps aside until it goes.
      await waitL(() => document.querySelector('.sv-banner').hidden, null, 8000);
      await sleep(300);
      const b2 = await rectOf(page, '.sv-boss');
      const clash2 = Object.entries(R).filter(([s, r]) => s !== '.sv-boss' && s !== '.sv-banner' && overlaps(b2, r)).map(([s]) => s);
      if (shots) await page.screenshot({ path: join(shots, `boss-touch-${name}-after-banner.png`) });
      check(`phone ${name}: once the banner goes, the bar is back, clear of everything`, !!b2 && b2.x >= 0 && b2.x + b2.w <= w && clash2.length === 0, clash2.join(', ') || JSON.stringify(b2));
    }
  }
  check('phone: no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await context.close();
}

/** 2. A real boss fight. */
async function fight() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, name + '.png') }); };
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const waitL = (fn, arg = null, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const SV = () => page.evaluate(() => window.koreez.survival());
  const BS = () => page.evaluate(() => window.koreez.boss());
  const inWave = (w, ms = 40000) => waitL((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'wave', w, ms);
  const inBreak = (w, ms = 40000) => waitL((n) => window.koreez.survival().state?.wave === n && window.koreez.survival().state.phase === 'intermission', w, ms);
  const banner = () => page.evaluate(() => { const b = document.querySelector('.sv-banner'); return { shown: !b.hidden && getComputedStyle(b).visibility !== 'hidden', cls: b.className, title: b.querySelector('.sv-banner-title').textContent, sub: b.querySelector('.sv-banner-sub')?.textContent ?? '', note: b.querySelector('.sv-banner-note').hidden ? '' : b.querySelector('.sv-banner-note').textContent }; });
  const rect = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; }, sel);
  const overlap = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  /** Steps up to the target (the King, or the nearest zombie) and attacks, until `done()` (page-side) or the time runs out. */
  async function attack(target, done, ms = 60000, standOff = null) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await page.evaluate(done)) return true;
      const me = await page.evaluate(() => window.koreez.player().position);
      const list = await page.evaluate(() => window.koreez.bots());
      const px = me?.x ?? 0, pz = me?.z ?? 0;
      const pool = target === 'king' ? list.filter((b) => b.kind === 'king') : list.filter((b) => b.kind !== 'king');
      const pick = (pool.length ? pool : list).sort((a, b) => Math.hypot(a.targetX - px, a.targetZ - pz) - Math.hypot(b.targetX - px, b.targetZ - pz))[0];
      if (!pick) { await sleep(150); continue; }
      const dist = standOff ?? (pick.kind === 'king' ? 1.7 : 1.1);
      const ax = px - pick.targetX, az = pz - pick.targetZ, al = Math.hypot(ax, az) || 1;
      const x = pick.targetX + (ax / al) * dist, z = pick.targetZ + (az / al) * dist;
      await page.evaluate(([x, z, yaw, hit]) => { window.koreez.teleport(x, z, yaw); if (hit) window.koreez.swing(); }, [x, z, Math.atan2(pick.targetX - x, pick.targetZ - z), standOff === null]);
      await sleep(standOff === null ? 600 : 200);
    }
    return page.evaluate(done);
  }

  await page.goto(base);
  await page.evaluate(() => localStorage.removeItem('koreez-town.survival-best.v1'));
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.fill('#nickname', 'Regicide');
  await page.click('#play');
  check('the lobby connects', await waitL(() => window.koreez?.lobby().link === 'connected'));
  await page.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await page.click('#lb-create-go');
  await waitL(() => window.koreez.lobby().screen === 'room');
  await page.click('#lb-ready');
  await waitL(() => window.koreez.lobby().start.enabled, null, 8000);
  await page.click('#lb-start');
  check('the match starts', await waitL(() => window.koreez.lobby().playing, null, 40000) && await inWave(1));
  // Headless Chrome has no pointer lock, so the pause menu is always open on desktop: hidden here, with what it hides behind it.
  await page.addStyleTag({ content: '#esc-menu { display: none !important; } #app.esc-open .up-picker, #app.survival.esc-open .sv-banner { visibility: visible !important; } #app.survival.esc-open .sv-boss { visibility: visible; }' });
  await page.evaluate(() => window.koreez.snowfall(false));

  head('wave 1: no boss');
  check('wave 1 has no boss bar', !(await BS()).hud.shown && !(await BS()).state);
  await attack('nearest', () => window.koreez.survival().state?.phase === 'intermission');
  check('wave 1 cleared', await inBreak(1));

  head('wave 2: the Zombie King');
  check('wave 2 begins', await inWave(2));
  await sleep(250);
  const bn = await banner();
  check('the boss wave banner: "👑 Boss wave 2", "The Zombie King rises!", how to avoid his slam', bn.shown && /boss/.test(bn.cls) && /Boss wave 2/.test(bn.title) && /Zombie King rises/.test(bn.sub + bn.title) && /Ground Slam/.test(bn.note), JSON.stringify(bn));
  await shot('boss-intro-banner');
  const b0 = await BS();
  info(`at the start: ${JSON.stringify(b0.hud)} fx ${JSON.stringify(b0.fx)}`);
  check('the big bar: "Zombie King", full health (250 / 250), and no permanent ability chips (Phase 3.21.7)', b0.hud.shown && b0.hud.name === 'Zombie King' && /250\s*\/\s*250/.test(b0.hud.hp) && b0.hud.pct === 100 && b0.hud.slam === '' && b0.hud.rage === '' && b0.hud.tag === '' && (await page.evaluate(() => !document.querySelector('.sv-ab, .sv-boss-abilities'))), JSON.stringify(b0.hud));
  check('his rise is played (and his aura is on)', await waitL(() => window.koreez.boss().bursts.bossRise >= 1 && window.koreez.boss().fx.aura, null, 4000), JSON.stringify((await BS()).bursts));
  const kingBot = (await page.evaluate(() => window.koreez.bots())).find((b) => b.kind === 'king');
  check('the King is on the page, crowned and caped, ×2', !!kingBot && kingBot.hat === 'king-crown' && kingBot.clothing === 'king-cape' && kingBot.scale === KING.scale, JSON.stringify(kingBot && { hat: kingBot.hat, c: kingBot.clothing, s: kingBot.scale }));
  const bar = await rect('.sv-boss'), panel = await rect('.sv-panel');
  check('desktop: the bar sits clear of the Survival panel, within the screen', !!bar && bar.x >= 0 && bar.x + bar.w <= 1280 && !overlap(bar, panel), JSON.stringify({ bar, panel }));
  const bnr = await rect('.sv-banner');
  check('desktop: the boss wave banner shows below the bar, clear of it', !!bnr && !overlap(bar, bnr), JSON.stringify({ bar, banner: bnr }));
  await sleep(1400);
  await shot('boss-bar-desktop');

  // His Ground Slam: stand 4 m from him (within reach of the slam's trigger) until the red ring shows.
  const seenSlam = await attack('king', () => window.koreez.boss().fx.warning, 15000, 4);
  const bw = await BS();
  check('Ground Slam: a red ring on the ground before it lands, the warning says "Incoming!" (only now)', seenSlam && bw.fx.warning && bw.fx.warningRadius > 1 && /Incoming/i.test(bw.hud.slam), JSON.stringify({ fx: bw.fx, slam: bw.hud.slam }));
  info(`slam marked: ${JSON.stringify(bw.state?.slam)} ring ${bw.fx.warningRadius}`);
  await shot('boss-slam-warning');
  // Out of the ring before it lands.
  const sl = bw.state?.slam;
  if (sl) await page.evaluate(([x, z, r]) => { const k = window.koreez, p = k.player().position; const ax = p.x - x, az = p.z - z, l = Math.hypot(ax, az) || 1; k.teleport(x + (ax / l) * (r + 3), z + (az / l) * (r + 3)); }, sl);
  check('…it lands (the ring goes, the slam burst plays)', await waitL(() => !window.koreez.boss().fx.warning && window.koreez.boss().bursts.bossSlam >= 1, null, 5000), JSON.stringify((await BS()).bursts));

  // Fight him down to his rage.
  const enraged = await attack('king', () => window.koreez.boss().state?.rage === 1, 60000);
  await sleep(400);
  const br = await BS();
  check('below 30%: he rages: the bar turns red and says "Enraged!" (for a moment), his rage glow is on', enraged && /rage/.test(br.hud.classes) && /Enraged/.test(br.hud.tag) && /ON/i.test(br.hud.rage) && br.fx.rage, JSON.stringify({ hud: br.hud, fx: br.fx }));
  check('…with the rage burst and banner', br.bursts.bossRage >= 1 && /rage/i.test((await banner()).cls + (await banner()).title), JSON.stringify(await banner()));
  await shot('boss-rage');
  const summoned = (await BS()).state?.summons ?? 0;
  info(`summons so far: ${summoned}`);
  const down = await attack('king', () => window.koreez.boss().state?.down === 1, 60000);
  await sleep(500);
  const bd = await BS();
  check('he falls: "Defeated!", the bar empty, the fall burst played, his aura gone', down && /Defeated/.test(bd.hud.tag) && /down/.test(bd.hud.classes) && bd.bursts.bossFall >= 1 && !bd.fx.aura && !bd.fx.rage, JSON.stringify({ hud: bd.hud, fx: bd.fx, bursts: bd.bursts }));
  await shot('boss-defeated');
  await attack('nearest', () => window.koreez.survival().state?.phase === 'intermission', 60000);
  check('the rest of his wave falls; the intermission: no bar any more', await inBreak(2) && !(await BS()).hud.shown);

  head('wave 3, then the 2nd King');
  check('wave 3 has no boss', await inWave(3) && !(await BS()).hud.shown);
  await attack('nearest', () => window.koreez.survival().state?.phase === 'intermission');
  check('wave 4: "Zombie King II"', await inWave(4) && await waitL(() => window.koreez.boss().hud.name === 'Zombie King II', null, 4000), (await BS()).hud.name);
  await sleep(1600);

  head('phone layouts');
  // A short landscape screen first, while wave 4's banner is still up: no room under the bar, so the bar steps aside meanwhile.
  await page.setViewportSize({ width: 844, height: 390 });
  await sleep(400);
  const lb = await rect('.sv-banner'), lbar = await rect('.sv-boss');
  check('phone landscape (844×390), a banner up: the banner in its usual place, the bar out of its way until it goes', !!lb && !lbar, JSON.stringify({ banner: lb, bar: lbar }));
  await shot('boss-phone-landscape-banner');
  await waitL(() => document.querySelector('.sv-banner').hidden, null, 8000);
  await sleep(400);
  for (const [w, h, name] of [[844, 390, 'landscape'], [390, 844, 'portrait']]) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(700);
    const b = await rect('.sv-boss'), p = await rect('.sv-panel'), ab = await rect('.sv-boss-abilities'), rb = await rect('.round-bar');
    const hl = await rect('.sv-health');
    check(`phone ${name} (${w}×${h}): the bar fits the screen, clear of the panel and the health`, !!b && b.x >= 0 && b.x + b.w <= w && b.y >= 0 && b.y + b.h <= h * 0.65 && !overlap(b, p) && !overlap(b, hl), JSON.stringify({ b, p, hl }));
    check(`phone ${name}: no ability chips and no round bar in Survival (one compact row + a thin boss strip)`, !ab && !rb);
    await shot(`boss-phone-${name}`);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await sleep(500);

  head('the results');
  await page.evaluate(() => document.getElementById('esc-end-round').click());
  check('the round ends', await waitL(() => !!window.koreez.round().results, null, 15000));
  await sleep(1200);
  const tile = await page.evaluate(() => document.querySelector('.rs-sv-stat.boss')?.textContent?.replace(/\s+/g, ' ').trim() ?? '');
  check('the results: "Kings defeated 1/2" with his time', /Kings? defeated/i.test(tile) && /1\s*\/\s*2/.test(tile) && /\d+(\.\d)?\s*s|\d+:\d\d/.test(tile), tile);
  const bests = await page.evaluate(() => document.getElementById('rs-sv-best')?.textContent?.replace(/\s+/g, ' ') ?? '');
  info(`bests line: ${bests}`);
  await shot('boss-results');
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(700);
  const t = await rect('.rs-sv-stat.boss');
  check('the results on a phone: the Kings tile fits', !!t && t.x >= 0 && t.x + t.w <= 390, JSON.stringify(t));
  await shot('boss-results-phone');
  check('no page errors in the fight', errors.length === 0, errors.slice(0, 3).join(' | '));
  await context.close();
}

const results = {};
try {
  if (!skipLooks && only !== 'phone') for (const q of qualities) { head(`his look: ${q}`); results[q] = await looks(q); }
  if (!only) { head('a real boss fight'); await fight(); }
  if (only !== 'looks') { head('a phone'); await phone(); }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
}
await browser.close();
if (shots) writeFileSync(join(shots, 'boss-looks.json'), JSON.stringify(results, null, 2));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll boss page checks passed');
process.exit(failed ? 1 : 0);
