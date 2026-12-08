// Phase 3.12 visual review package: real game renders, assembled into five labelled contact sheets.
//   node tools/review-sheets.mjs [baseUrl] [all|capture|ui|turnarounds|custom|game|compose]
//     default http://localhost:5173/ (npm run dev: the multiplayer server is needed)  all
// Frames go to docs/screenshots/phase3/species/review/frames/, the sheets (laid out in
// tools/review-sheets.json) to docs/screenshots/phase3/species/review/. "compose" rebuilds the
// sheets from the frames on disk. ONLY=alien-body-cherry,... retakes just those customization frames.
//
// Nothing in the game changes: the capture pages only get extra styles (the preview stage
// stretched over the page) and a pausable clock (performance.now) for stepping through fast motion.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromeOptions } from './tests/chrome.mjs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const mode = process.argv[3] ?? 'all';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const OUT = 'docs/screenshots/phase3/species/review/';
const FR = OUT + 'frames/';
mkdirSync(FR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VIEW = { width: 1600, height: 900 };
const DPR = 2;
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const errors = [];

async function open(quality = 'high', viewport = VIEW) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: DPR });
  // A pausable clock for this page only (the game times everything with performance.now()):
  // a fast motion such as the 0.42 s throw is stepped through and frozen for each screenshot.
  await ctx.addInitScript(() => {
    const real = performance.now.bind(performance);
    let frozen = null, offset = 0;
    performance.now = () => (frozen ?? real()) - offset;
    window.__clock = {
      freeze() { if (frozen === null) frozen = real(); },
      resume() { if (frozen !== null) { offset += real() - frozen; frozen = null; } },
    };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?quality=${quality}`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await sleep(800);
  return page;
}

/** A look: the species default, a costume preset, then overrides. */
const look = (page, species, preset = null, extra = {}) =>
  page.evaluate(async ([species, preset, extra]) => {
    const c = await import('/shared/cosmetics.ts');
    let l = { ...c.DEFAULT_LOOKS[species] };
    if (preset) l = c.applyPreset(l, c.PRESETS.find((p) => p.id === preset));
    return { ...l, ...extra };
  }, [species, preset, extra]);

// --- UI: welcome, species selection, both customization screens ---------------------------------------
async function captureUI() {
  const P = await open('high');
  await P.fill('#nickname', 'Ani');
  await P.evaluate(() => { window.koreez.cardTurn('alien', 0.35); window.koreez.cardTurn('zombie', -0.35); });
  await sleep(600);
  await P.screenshot({ path: FR + 'ui-welcome.png' });
  await P.evaluate(() => window.koreez.chooseSpecies('zombie', false));
  await P.evaluate(() => { window.koreez.cardTurn('alien', 0.9); window.koreez.cardTurn('zombie', -0.6); });
  await sleep(600);
  await P.hover('.cz-card[data-species=zombie] .cz-choose');
  await sleep(250);
  await P.screenshot({ path: FR + 'ui-species-selection.png' });

  await P.evaluate(() => window.koreez.chooseSpecies('alien'));
  await P.evaluate(async () => {
    const c = await import('/shared/cosmetics.ts');
    window.koreez.selectLook({ ...c.DEFAULT_LOOKS.alien, glasses: 'space-goggles', headphones: 'headphones', back: 'backpack' });
    window.koreez.previewTurn(0.5);
  });
  await sleep(700);
  await P.screenshot({ path: FR + 'ui-customize-alien.png' });
  await P.evaluate(() => window.koreez.chooseSpecies('zombie'));
  await P.evaluate(async () => {
    const c = await import('/shared/cosmetics.ts');
    window.koreez.selectLook({ ...c.DEFAULT_LOOKS.zombie, hair: 'mohawk', jacket: 'varsity-jacket', glasses: 'round-glasses' });
    window.koreez.previewTurn(0.5);
  });
  await P.evaluate(() => (document.querySelector('#cz-sections').scrollTop = 260));
  await sleep(700);
  await P.screenshot({ path: FR + 'ui-customize-zombie.png' });
  await P.close();
}

// --- Character renders: the customization preview, its stage stretched over the whole page -----------
// Same lights, backdrop and camera framing as the game's preview, at a higher resolution.
const BIG_STAGE = `#cz-stage{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;
  max-width:none!important;max-height:none!important;margin:0!important;border:0!important;border-radius:0!important}
  body *{visibility:hidden!important} canvas{visibility:visible!important}`;
async function stagePage(viewport) {
  const page = await open('high', viewport);
  await page.addStyleTag({ content: BIG_STAGE });
  await sleep(600);
  return page;
}
async function frame(page, name, l, yaw, settle = 550) {
  if (l) await page.evaluate((l) => window.koreez.selectLook(l), l);
  await page.evaluate((y) => window.koreez.previewTurn(y), yaw);
  await sleep(settle);
  await page.screenshot({ path: `${FR}${name}.png` });
}

/** Turnarounds and close-up sources: 2400 x 3000 px. */
async function captureTurnarounds() {
  const H = await stagePage({ width: 1200, height: 1500 });
  const views = [['front', 0], ['three-quarter', 0.62], ['side', Math.PI / 2], ['three-quarter-back', Math.PI - 0.62], ['back', Math.PI]];
  for (const species of ['alien', 'zombie']) {
    await H.evaluate((s) => window.koreez.chooseSpecies(s), species);
    await H.evaluate((l) => window.koreez.selectLook(l), await look(H, species));
    await sleep(600);
    for (const [name, yaw] of views) await frame(H, `${species}-${name}`, null, yaw);
    // Extra takes (the idle waves and blinks now and then): the cleanest one is used.
    for (const [name, yaw] of [['front', 0], ['three-quarter', 0.62], ['back', Math.PI]])
      for (let i = 1; i <= 3; i++) { await sleep(700); await frame(H, `${species}-${name}-${i}`, null, yaw, 300); }
  }
  await H.close();
}

/** Customization frames: [species, name, look changes, costume preset, yaw]. Back items and the cape are seen from behind. */
const FRONT34 = 0.45, BACK34 = Math.PI - 0.6;
const CUSTOM = [
  ...['royal', 'ocean', 'emerald', 'cherry', 'golden', 'original', 'snow', 'midnight'].map((b) => ['alien', `body-${b}`, { body: b }]),
  ...['curved', 'curly', 'stubby', 'antennae', 'zigzag'].map((h) => ['alien', `horns-${h}`, { horns: h }]),
  ...['space-goggles', 'mono-shades', 'cyber-visor', 'pixel-monocle'].map((g) => ['alien', `glasses-${g}`, { glasses: g }]),
  ...['headphones', 'dj-headphones', 'earmuffs'].map((h) => ['alien', `headphones-${h}`, { headphones: h }]),
  ...['zombie-green', 'swamp', 'mint', 'lime', 'lilac', 'frost'].map((b) => ['zombie', `body-${b}`, { body: b }]),
  ...['none', 'messy', 'mohawk', 'combover', 'puff', 'sprout'].map((h) => ['zombie', `hair-${h}`, { hair: h }]),
  ...['sunglasses', 'round-glasses', 'pixel-glasses', 'nerd-glasses'].map((g) => ['zombie', `glasses-${g}`, { glasses: g }]),
  ...['none', 'purple-jacket', 'denim-jacket', 'varsity-jacket', 'hoodie', 'leather-jacket'].map((j) => ['zombie', `jacket-${j}`, { jacket: j }]),
  ...['alien', 'zombie'].flatMap((sp) => [
    ...['cap', 'cowboy-hat', 'crown', 'beanie', 'top-hat'].map((h) => [sp, `hat-${h}`, { hat: h }]),
    ...['scarf', 'bandana', 'bow-tie'].map((c) => [sp, `clothing-${c}`, { clothing: c }]),
    [sp, 'clothing-cape', { clothing: 'cape' }, null, BACK34],
    [sp, 'back-backpack', { back: 'backpack' }, null, BACK34],
    [sp, 'back-present', { back: 'present' }, null, BACK34],
    [sp, 'face-moustache', { face: 'moustache' }],
    ...['santa', 'elf', 'reindeer', 'snowman'].map((p) => [sp, `costume-${p}`, {}, p]),
  ]),
];

/** Customization variations: 1200 x 1500 px. */
async function captureCustomization() {
  const V = await stagePage({ width: 600, height: 750 });
  let current = null;
  for (const [species, name, extra, preset = null, yaw = FRONT34] of CUSTOM) {
    if (ONLY && !ONLY.includes(`${species}-${name}`)) continue;
    if (species !== current) { await V.evaluate((s) => window.koreez.chooseSpecies(s), species); current = species; }
    await frame(V, `cv-${species}-${name}`, await look(V, species, preset, extra), yaw);
  }
  await V.close();
}

// --- In town (two clients in one multiplayer session) ------------------------------------------------
async function captureGame() {
  async function enter(page, name, l) {
    await page.evaluate((l) => window.koreez.selectLook(l), l);
    await page.fill('#nickname', name);
    await page.click('#play');
    await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you, null, { timeout: 30000 });
    await sleep(500);
  }
  const place = (page, x, z, yaw) => page.evaluate(([x, z, yaw]) => window.koreez.teleport(x, z, yaw), [x, z, yaw]);
  const camera = (page, yaw, pitch, dist) =>
    page.evaluate(([yaw, pitch, dist]) => {
      const c = window.koreez.camera;
      c.limits.minDistance = Math.min(c.limits.minDistance, dist);
      c.yaw = c.targetYaw = yaw; c.pitch = c.targetPitch = pitch; c.distance = c.targetDistance = dist;
      c.snap();
    }, [yaw, pitch, dist]);
  const HIDE = '#help,#esc-menu,#lock-hint{visibility:hidden!important}';
  const A = await open('high');
  const B = await open('high');
  await enter(A, 'Zorp', await look(A, 'alien'));
  await enter(B, 'Grumbo', await look(B, 'zombie'));
  const camDefaults = await A.evaluate(() => ({ pitch: window.koreez.camera.pitch, distance: window.koreez.camera.distance }));
  const hideA = await A.addStyleTag({ content: HIDE });
  await B.addStyleTag({ content: HIDE });
  for (const p of [A, B]) await p.evaluate(() => { window.koreez.setEnvironment('classic'); window.koreez.setEvening(false); });
  const spawn = await A.evaluate(() => { const s = window.koreez.world().spawn; return { x: s.x, z: s.z }; });

  // Side by side, facing +z: front, three-quarter and back views.
  for (let i = 0; i < 2; i++) {
    await place(A, spawn.x - 0.6, spawn.z, 0);
    await place(B, spawn.x + 0.6, spawn.z, 0);
    await sleep(1500);
  }
  for (const [name, yaw, pitch, dist] of [['front', 0, 0.1, 3.3], ['34', 0.75, 0.16, 3.6], ['back', Math.PI, 0.16, 3.4]]) {
    await camera(A, yaw, pitch, dist);
    await sleep(800);
    await A.screenshot({ path: `${FR}game-side-by-side-${name}.png` });
  }

  // Low and High: the same spot and camera (three takes each: blinks).
  for (const q of ['high', 'low']) {
    await A.evaluate((q) => window.koreez.setQuality(q), q);
    await sleep(2500);
    await camera(A, 0.35, 0.14, 4.2);
    for (let i = 1; i <= 3; i++) { await sleep(600); await A.screenshot({ path: `${FR}game-quality-${q}-${i}.png` }); }
  }
  await A.evaluate(() => window.koreez.setQuality('high'));
  await sleep(2500);

  // Third-person view: the default camera behind the alien, the zombie up the street, HUD on.
  const ARENA = { x: -1.5, z: 24 };
  await place(B, ARENA.x + 0.8, ARENA.z + 4.5, Math.PI);
  await place(A, ARENA.x, ARENA.z, 0);
  await sleep(1500);
  await place(A, ARENA.x, ARENA.z, 0);
  await camera(A, Math.PI, camDefaults.pitch, camDefaults.distance);
  await hideA.evaluate((el) => el.remove());
  const hideMenu = await A.addStyleTag({ content: '#esc-menu,#lock-hint{visibility:hidden!important}' });
  await sleep(900);
  await A.screenshot({ path: FR + 'game-third-person.png' });
  await hideMenu.evaluate((el) => el.remove());
  await A.addStyleTag({ content: HIDE });

  // Running and jumping. Movement is camera-relative: D runs to the right of the screen.
  async function runDir(page, camYaw) {
    await camera(page, camYaw, 0.12, 4.2);
    const p0 = await page.evaluate(() => window.koreez.player().position);
    await page.keyboard.down('KeyD'); await sleep(300); await page.keyboard.up('KeyD');
    const p1 = await page.evaluate(() => window.koreez.player().position);
    return Math.atan2(p1.x - p0.x, p1.z - p0.z);
  }
  async function runAndJump(page, prefix, other) {
    await place(other, ARENA.x + 30, ARENA.z - 30, 0);
    await place(page, ARENA.x, ARENA.z - 2, 0);
    await sleep(400);
    // The camera yaw whose "right" is +z (the open street).
    let cam = -Math.PI / 2;
    const dir = await runDir(page, cam);
    if (Math.abs(Math.atan2(Math.sin(dir), Math.cos(dir))) > Math.PI / 2) cam = Math.PI / 2;
    for (const [kind, jump] of [['run', false], ['jump', true]]) {
      await place(page, ARENA.x, ARENA.z - 3, 0);
      await camera(page, cam, 0.1, 3.0);
      await sleep(500);
      await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyD');
      await sleep(jump ? 380 : 520);
      if (jump) await page.keyboard.press('Space');
      for (let i = 1; i <= 4; i++) {
        await sleep(jump ? 90 : 70);
        // Freeze the game clock, turn the camera to a front-side view of the character, shoot, then put
        // the camera back before time resumes (so the run direction doesn't change).
        await page.evaluate(() => {
          window.__clock.freeze();
          const k = window.koreez, c = k.camera, y = k.player().yaw;
          window.__saved = { yaw: c.yaw, pitch: c.pitch };
          const off = (a) => Math.abs(Math.atan2(Math.sin(a - c.yaw), Math.cos(a - c.yaw)));
          const l = y - Math.PI / 2, r = y - (3 * Math.PI) / 2;
          const side = off(l) < off(r) ? l : r;
          // ~35° round towards the front: a pure profile of these round bodies reads as a back view.
          c.yaw = c.targetYaw = side + 0.6 * Math.sign(Math.atan2(Math.sin(y - side), Math.cos(y - side)));
          c.pitch = c.targetPitch = 0.08;
          c.snap();
        });
        await sleep(150);
        await page.screenshot({ path: `${FR}game-${prefix}-${kind}-${i}.png` });
        await page.evaluate(() => {
          const c = window.koreez.camera, s = window.__saved;
          c.yaw = c.targetYaw = s.yaw; c.pitch = c.targetPitch = s.pitch; c.snap();
          window.__clock.resume();
        });
      }
      await page.keyboard.up('KeyD'); await page.keyboard.up('ShiftLeft');
      await sleep(900);
    }
  }
  await runAndJump(A, 'alien', B);
  await runAndJump(B, 'zombie', A);

  // Snowballs (Winter): refill, then throw up the street; the throw is stepped through in game time.
  for (const p of [A, B]) await p.evaluate(() => window.koreez.setEnvironment('christmas'));
  await sleep(1500);
  for (const [page, prefix, other] of [[A, 'alien', B], [B, 'zombie', A]]) {
    await place(other, ARENA.x + 30, ARENA.z - 30, 0);
    const sp = await page.evaluate(() => window.koreez.supplyPosition(0));
    await place(page, sp.x + 1.4, sp.z, -Math.PI / 2);
    await sleep(600);
    await page.evaluate(() => window.koreez.refill());
    await page.waitForFunction(() => window.koreez.snowballs().count === 5, null, { timeout: 4000 }).catch(() => {});
    await place(page, ARENA.x, ARENA.z, 0);
    await sleep(900);
    await camera(page, -Math.PI / 2 + 0.45, 0.1, 3.0);
    await sleep(700);
    await page.screenshot({ path: `${FR}game-${prefix}-snowball-0.png` });
    await page.evaluate(() => window.koreez.throwSnowball(0));
    let last = 0;
    for (const [i, t] of [0.06, 0.14, 0.22, 0.3, 0.42, 0.6].entries()) {
      await sleep((t - last) * 1000);
      last = t;
      await page.evaluate(() => window.__clock.freeze());
      await sleep(150); // a few rendered frames at the frozen time
      await page.screenshot({ path: `${FR}game-${prefix}-snowball-${i + 1}.png` });
      await page.evaluate(() => window.__clock.resume());
    }
    await sleep(1200);
  }

  // HUD (cursor captured) and the pause menu.
  await place(B, ARENA.x + 1.2, ARENA.z + 5, Math.PI);
  await place(A, ARENA.x, ARENA.z, 0);
  await camera(A, Math.PI, camDefaults.pitch, camDefaults.distance);
  await A.evaluate(() => document.querySelectorAll('style').forEach((s) => { if (s.textContent.includes('#esc-menu')) s.remove(); }));
  await A.click('#esc-resume').catch(() => {});
  const locked = await A.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 2500 }).then(() => true, () => false);
  if (!locked) await A.addStyleTag({ content: '#esc-menu,#lock-hint{visibility:hidden!important}' });
  await sleep(1200);
  await A.screenshot({ path: FR + 'ui-hud.png' });
  await A.evaluate(() => { document.exitPointerLock(); document.querySelectorAll('style').forEach((s) => { if (s.textContent.includes('#esc-menu')) s.remove(); }); });
  await A.waitForFunction(() => window.koreez.escMenu(), null, { timeout: 3000 }).catch(() => {});
  await sleep(700);
  await A.screenshot({ path: FR + 'ui-pause-menu.png' });
  console.log('pointer lock in headless:', locked);
}

// --- Contact sheets ----------------------------------------------------------------------------------
/**
 * A sheet: a title, then sections; each section is a heading and a grid of cells.
 * cell: { file, label, crop?: [x, y, w, h] as fractions of the frame } (the crop covers the cell).
 */
async function sheet(file, title, subtitle, sections) {
  const page = await (await browser.newContext()).newPage();
  const files = new Set(sections.flatMap((s) => s.cells.map((c) => c.file)));
  await page.route('http://review.local/**', (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    if (name === 'index.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    route.fulfill({ contentType: 'image/png', body: readFileSync(FR + name) });
  });
  await page.goto('http://review.local/index.html');
  const url = await page.evaluate(async ([title, subtitle, sections]) => {
    const load = (f) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = '/' + encodeURIComponent(f); });
    const pad = 16, head = 120, secHead = 54;
    const width = Math.max(...sections.map((s) => s.cols * (s.w + pad) + pad));
    let height = head;
    for (const s of sections) height += secHead + Math.ceil(s.cells.length / s.cols) * (s.h + pad);
    height += pad;
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const g = c.getContext('2d');
    g.fillStyle = '#f4f1fa'; g.fillRect(0, 0, width, height);
    g.fillStyle = '#2a2140'; g.font = '800 46px system-ui, sans-serif'; g.fillText(title, pad + 8, 58);
    g.fillStyle = '#5b5175'; g.font = '500 24px system-ui, sans-serif'; g.fillText(subtitle, pad + 8, 96);
    let y = head;
    for (const s of sections) {
      g.fillStyle = '#3d2f66'; g.font = '700 28px system-ui, sans-serif'; g.fillText(s.title, pad + 8, y + 36);
      if (s.note) { const tw = g.measureText(s.title).width; g.fillStyle = '#7a7091'; g.font = '500 20px system-ui, sans-serif'; g.fillText(s.note, pad + 8 + tw + 18, y + 36); }
      y += secHead;
      for (let i = 0; i < s.cells.length; i++) {
        const cell = s.cells[i];
        const im = await load(cell.file);
        const [fx, fy, fw, fh] = cell.crop ?? [0, 0, 1, 1];
        const sx = fx * im.width, sy = fy * im.height, sw = fw * im.width, sh = fh * im.height;
        const x = pad + (i % s.cols) * (s.w + pad), cy = y + Math.floor(i / s.cols) * (s.h + pad);
        g.save();
        g.beginPath(); g.roundRect(x, cy, s.w, s.h, 14); g.clip();
        g.fillStyle = '#ffffff'; g.fillRect(x, cy, s.w, s.h);
        const k = Math.max(s.w / sw, s.h / sh); // cover: fill the cell, centred
        const dw = sw * k, dh = sh * k;
        g.imageSmoothingQuality = 'high';
        g.drawImage(im, sx, sy, sw, sh, x + (s.w - dw) / 2, cy + (s.h - dh) / 2, dw, dh);
        g.restore();
        if (cell.label) {
          g.font = '700 24px system-ui, sans-serif';
          const tw = g.measureText(cell.label).width;
          g.fillStyle = 'rgba(255,255,255,0.92)';
          g.beginPath(); g.roundRect(x + 12, cy + s.h - 50, tw + 24, 38, 12); g.fill();
          g.fillStyle = '#2a2140'; g.fillText(cell.label, x + 24, cy + s.h - 23);
        }
      }
      y += Math.ceil(s.cells.length / s.cols) * (s.h + pad);
    }
    return c.toDataURL('image/png');
  }, [title, subtitle, sections]);
  writeFileSync(OUT + file, Buffer.from(url.split(',')[1], 'base64'));
  await page.context().close();
  console.log('wrote', OUT + file, [...files].length, 'frames');
}

async function compose() {
  const cfg = JSON.parse(readFileSync(process.env.REVIEW_CONFIG ?? new URL('./review-sheets.json', import.meta.url), 'utf8'));
  for (const s of cfg.sheets) await sheet(s.file, s.title, s.subtitle, s.sections);
}

const all = mode === 'all' || mode === 'capture';
if (all || mode === 'ui') await captureUI();
if (all || mode === 'turnarounds') await captureTurnarounds();
if (all || mode === 'custom') await captureCustomization();
if (all || mode === 'game') await captureGame();
if (mode === 'all' || mode === 'compose') await compose();
console.log(errors.length ? 'page errors:\n' + errors.join('\n') : 'no page errors');
await browser.close();
