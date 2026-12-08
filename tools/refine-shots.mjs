// Phase 3.12.1 character refinement: before / after comparison renders and contact sheets.
//   node tools/refine-shots.mjs [baseUrl] [before|after|compose]
//     default http://localhost:5173/ (npm run dev: the multiplayer server is needed for "together")
// "before" and "after" take the same frames (same camera, framing height, lights, pose and clock)
// into docs/screenshots/phase3/species/refinement/frames/{before,after}/; "compose" lays out the
// sheets in docs/screenshots/phase3/species/refinement/. ONLY=name,... retakes just those frames.
//
// The capture pages get extra styles (the preview stage stretched over the page) and a pausable
// clock (performance.now). Each frame is taken in a held, neutral pose: no blink, the gaze ahead,
// no idle antics, the idle cycle at the same moment.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromeOptions } from './tests/chrome.mjs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const mode = process.argv[3] ?? 'after';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const OUT = 'docs/screenshots/phase3/species/refinement/';
const take = (name) => !ONLY || ONLY.includes(name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DPR = 2;
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const errors = [];

/** Framing heights (m above the feet), the same before and after. */
const TURN_TOP = 1.5;
const CUSTOM_TOP = 1.85;

async function open(quality = 'high', viewport = { width: 1600, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: DPR });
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

const look = (page, species, preset = null, extra = {}) =>
  page.evaluate(async ([species, preset, extra]) => {
    const c = await import('/shared/cosmetics.ts');
    let l = { ...c.DEFAULT_LOOKS[species] };
    if (preset) l = c.applyPreset(l, c.PRESETS.find((p) => p.id === preset));
    return { ...l, ...extra };
  }, [species, preset, extra]);

const BIG_STAGE = `#cz-stage{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;
  max-width:none!important;max-height:none!important;margin:0!important;border:0!important;border-radius:0!important}
  body *{visibility:hidden!important} canvas{visibility:visible!important}`;

async function stagePage(viewport, top) {
  const page = await open('high', viewport);
  await page.evaluate((top) => { window.koreez.chooseSpecies('alien'); window.koreez.previewFraming(top); }, top);
  await page.addStyleTag({ content: BIG_STAGE });
  await sleep(600);
  return page;
}

/** Neutral pose: eyes open and ahead, no antics; then the idle cycle frozen at t = 0. */
async function shoot(page, file, yaw) {
  await page.evaluate((y) => window.koreez.previewTurn(y), yaw);
  const calm = () => page.evaluate(() => {
    const ch = window.koreez.previewCharacter();
    Object.assign(ch, { nextBlink: 1e9, blinkAge: 1e3, nextGaze: 1e9, gazeTargetX: 0, gazeTargetY: 0, nextAntic: 1e9, antic: 0, idleTime: 0 });
  });
  await calm();
  await sleep(700);
  await page.evaluate(() => window.__clock.freeze());
  await calm();
  await page.evaluate(() => { window.koreez.previewCharacter().time = 0; });
  await sleep(250);
  await page.screenshot({ path: file });
  await page.evaluate(() => window.__clock.resume());
}

const VIEWS = [['front', 0], ['three-quarter', 0.62], ['side', Math.PI / 2], ['back', Math.PI]];

async function turnarounds(dir) {
  const H = await stagePage({ width: 1200, height: 1500 }, TURN_TOP);
  for (const species of ['alien', 'zombie']) {
    await H.evaluate((s) => window.koreez.chooseSpecies(s), species);
    await H.evaluate(([s, l]) => window.koreez.selectLook(l), [species, await look(H, species)]);
    for (const [view, yaw] of VIEWS) {
      const name = `${species}-${view}`;
      if (take(name)) await shoot(H, `${dir}${name}.png`, yaw);
    }
  }
  await H.context().close();
}

const FRONT34 = 0.45, BACK34 = Math.PI - 0.6;
/** [species, name, preset, look changes, yaw] */
const CUSTOM = [
  ['alien', 'space-goggles', null, { glasses: 'space-goggles' }],
  ['alien', 'mono-shades', null, { glasses: 'mono-shades' }],
  ['alien', 'cyber-visor', null, { glasses: 'cyber-visor' }],
  ['alien', 'pixel-monocle', null, { glasses: 'pixel-monocle' }],
  ['alien', 'headphones', null, { headphones: 'headphones' }],
  ['alien', 'dj-headphones', null, { headphones: 'dj-headphones' }],
  ['alien', 'cap', null, { hat: 'cap' }],
  ['alien', 'beanie', null, { hat: 'beanie' }],
  ['alien', 'crown', null, { hat: 'crown' }],
  ['alien', 'top-hat', null, { hat: 'top-hat' }],
  ['alien', 'horns-curly', null, { horns: 'curly' }],
  ['alien', 'horns-stubby', null, { horns: 'stubby' }],
  ['alien', 'horns-antennae', null, { horns: 'antennae' }],
  ['alien', 'horns-zigzag', null, { horns: 'zigzag' }],
  ['alien', 'scarf', null, { clothing: 'scarf' }],
  ['alien', 'santa-beard', null, { face: 'santa-beard' }],
  ['alien', 'bow-tie', null, { clothing: 'bow-tie' }],
  ['alien', 'backpack', null, { back: 'backpack' }, BACK34],
  ['alien', 'santa', 'santa', {}],
  ['alien', 'elf', 'elf', {}],
  ['alien', 'reindeer', 'reindeer', {}],
  ['alien', 'snowman', 'snowman', {}],
  ['zombie', 'hair-none', null, { hair: 'none' }],
  ['zombie', 'hair-messy', null, { hair: 'messy' }],
  ['zombie', 'hair-mohawk', null, { hair: 'mohawk' }],
  ['zombie', 'hair-combover', null, { hair: 'combover' }],
  ['zombie', 'hair-puff', null, { hair: 'puff' }],
  ['zombie', 'hair-sprout', null, { hair: 'sprout' }],
  ['zombie', 'jacket-none', null, { jacket: 'none' }],
  ['zombie', 'jacket-denim', null, { jacket: 'denim-jacket' }],
  ['zombie', 'jacket-varsity', null, { jacket: 'varsity-jacket' }],
  ['zombie', 'jacket-hoodie', null, { jacket: 'hoodie' }],
  ['zombie', 'jacket-leather', null, { jacket: 'leather-jacket' }],
  ['zombie', 'round-glasses', null, { glasses: 'round-glasses' }],
  ['zombie', 'sunglasses', null, { glasses: 'sunglasses' }],
  ['zombie', 'cap', null, { hat: 'cap' }],
  ['zombie', 'scarf', null, { clothing: 'scarf' }],
  ['zombie', 'santa-beard', null, { face: 'santa-beard' }],
  ['zombie', 'backpack', null, { back: 'backpack' }, BACK34],
  ['zombie', 'santa', 'santa', {}],
  ['zombie', 'elf', 'elf', {}],
  ['zombie', 'reindeer', 'reindeer', {}],
  ['zombie', 'snowman', 'snowman', {}],
];

async function customization(dir) {
  const P = await stagePage({ width: 600, height: 750 }, CUSTOM_TOP);
  let current = '';
  for (const [species, name, preset, extra, yaw = FRONT34] of CUSTOM) {
    const file = `cv-${species}-${name}`;
    if (!take(file)) continue;
    if (species !== current) {
      await P.evaluate((s) => window.koreez.chooseSpecies(s), species);
      current = species;
    }
    const l = await look(P, species, preset, extra);
    await P.evaluate((l) => window.koreez.selectLook(l), l);
    await shoot(P, `${dir}${file}.png`, yaw);
  }
  await P.context().close();
}

/** Both species side by side in town (two connected players, High), seen from the front. */
async function together(dir) {
  if (!take('together-front') && !take('together-three-quarter')) return;
  const A = await open('high');
  const B = await open('high');
  const enter = async (page, name, l) => {
    await page.evaluate((l) => window.koreez.selectLook(l), l);
    await page.fill('#nickname', name);
    await page.click('#play');
    await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you, null, { timeout: 30000 });
  };
  await enter(A, 'Zorp', await look(A, 'alien'));
  await enter(B, 'Grumbo', await look(B, 'zombie'));
  const spawn = await A.evaluate(() => { const s = window.koreez.world().spawn; return { x: s.x, z: s.z }; });
  const place = (p, dx) => p.evaluate(([x, z]) => window.koreez.teleport(x, z, 0), [spawn.x + dx, spawn.z]);
  for (let i = 0; i < 2; i++) {
    await place(A, -0.62);
    await place(B, 0.62);
    await sleep(1500);
  }
  await A.evaluate(() => { document.getElementById('help').hidden = true; });
  for (const [name, yaw] of [['together-front', 0], ['together-three-quarter', 0.5]]) {
    await A.evaluate((yaw) => {
      const c = window.koreez.camera;
      c.limits.minDistance = Math.min(c.limits.minDistance, 3.2);
      c.yaw = c.targetYaw = yaw; c.pitch = c.targetPitch = 0.1; c.distance = c.targetDistance = 3.2;
      c.snap();
    }, yaw);
    // Everyone in a neutral pose: eyes open and ahead, no antics.
    await A.evaluate(() => {
      const k = window.koreez;
      const chars = [k.localCharacter, ...[...k.remotePlayers.players.values()].map((p) => p.character)];
      for (const ch of chars) Object.assign(ch, { nextBlink: 1e9, blinkAge: 1e3, nextGaze: 1e9, gazeTargetX: 0, gazeTargetY: 0, nextAntic: 1e9, antic: 0, idleTime: 0 });
    });
    await sleep(900);
    await A.screenshot({ path: `${dir}${name}.png` });
  }
  await A.context().close();
  await B.context().close();
}

// --- Sheets ------------------------------------------------------------------------------

async function sheet(file, title, subtitle, sections) {
  const page = await (await browser.newContext()).newPage();
  await page.route('http://sheet.local/**', (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    if (name === 'index.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    route.fulfill({ contentType: 'image/png', body: readFileSync(OUT + 'frames/' + name) });
  });
  await page.goto('http://sheet.local/index.html');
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
        const k = Math.max(s.w / sw, s.h / sh);
        const dw = sw * k, dh = sh * k;
        g.imageSmoothingQuality = 'high';
        g.drawImage(im, sx, sy, sw, sh, x + (s.w - dw) / 2, cy + (s.h - dh) / 2, dw, dh);
        g.restore();
        if (cell.label) {
          g.font = '700 24px system-ui, sans-serif';
          const tw = g.measureText(cell.label).width;
          const after = cell.label.startsWith('After');
          g.fillStyle = after ? 'rgba(46,160,96,0.95)' : 'rgba(255,255,255,0.92)';
          g.beginPath(); g.roundRect(x + 12, cy + s.h - 50, tw + 24, 38, 12); g.fill();
          g.fillStyle = after ? '#ffffff' : '#2a2140'; g.fillText(cell.label, x + 24, cy + s.h - 23);
        }
      }
      y += Math.ceil(s.cells.length / s.cols) * (s.h + pad);
    }
    return c.toDataURL('image/png');
  }, [title, subtitle, sections]);
  writeFileSync(OUT + file, Buffer.from(url.split(',')[1], 'base64'));
  await page.context().close();
  console.log('wrote', OUT + file);
}

const FULL = [0.06, 0.07, 0.88, 0.9];
const ba = (name, label, crop = FULL, after = crop) => [
  { file: `before/${name}.png`, label: `Before · ${label}`, crop },
  { file: `after/${name}.png`, label: `After · ${label}`, crop: after },
];
/** The same crop window (size and scale) moved down by dy: for faces that sit lower after the redesign. */
const lower = (c, dy) => [c[0], c[1] + dy, c[2], c[3]];

async function compose() {
  const same = 'Same camera, framing height, lights and pose before and after (High quality, game character preview, held item hidden).';
  for (const species of ['alien', 'zombie']) {
    const S = species === 'alien' ? 'Alien' : 'Zombie';
    await sheet(`${S.toUpperCase()}-BEFORE-AFTER.png`, `Aliens vs. Zombies · Phase 3.12.1 · ${S}: before and after`, same, [
      { title: 'Front', cols: 2, w: 900, h: 1100, cells: ba(`${species}-front`, 'Front') },
      { title: 'Three-quarter', cols: 2, w: 900, h: 1100, cells: ba(`${species}-three-quarter`, 'Three-quarter') },
      { title: 'Side', cols: 2, w: 900, h: 1100, cells: ba(`${species}-side`, 'Side') },
      { title: 'Back', cols: 2, w: 900, h: 1100, cells: ba(`${species}-back`, 'Back') },
    ]);
  }
  // Faces: crops of the same frames (2400 × 3000 px), not upscaled.
  // Crop windows have the cells' aspect (w·2400 / h·3000 = 1.25). The redesigned alien is
  // shorter, so its face sits lower in the same camera: its window is the same size, moved down.
  const AD = 0.115;
  const AF = [0.08, 0.145, 0.84, 0.54], AQ = [0.12, 0.145, 0.84, 0.54], AS = [0.1, 0.145, 0.84, 0.54];
  const ZF = [0.125, 0.13, 0.75, 0.48], ZQ = [0.16, 0.13, 0.75, 0.48], ZS = [0.12, 0.13, 0.75, 0.48];
  await sheet('FACES-BEFORE-AFTER.png', 'Aliens vs. Zombies · Phase 3.12.1 · facial close-ups', 'Crops of the 2400 × 3000 px turnaround frames (not upscaled), at the same scale before and after (the redesigned alien is shorter, so its window sits lower). ' + same, [
    { title: 'Alien face', cols: 4, w: 800, h: 640, cells: [...ba('alien-front', 'Front', AF, lower(AF, AD)), ...ba('alien-three-quarter', 'Three-quarter', AQ, lower(AQ, AD))] },
    { title: 'Alien profile', cols: 2, w: 800, h: 640, cells: ba('alien-side', 'Side', AS, lower(AS, AD)) },
    { title: 'Zombie face', cols: 4, w: 800, h: 640, cells: [...ba('zombie-front', 'Front', ZF), ...ba('zombie-three-quarter', 'Three-quarter', ZQ)] },
    { title: 'Zombie profile', cols: 2, w: 800, h: 640, cells: ba('zombie-side', 'Side', ZS) },
  ]);
  const custom = (species) => CUSTOM.filter((c) => c[0] === species).map(([s, name]) => `cv-${s}-${name}`);
  const label = (n) => n.replace(/^cv-(alien|zombie)-/, '').replace(/-/g, ' ');
  const CC = [0.04, 0.03, 0.92, 0.95];
  const pairs = (names) => names.flatMap((n) => [
    { file: `before/${n}.png`, label: `Before · ${label(n)}`, crop: CC },
    { file: `after/${n}.png`, label: `After · ${label(n)}`, crop: CC },
  ]);
  const xmas = ['santa', 'elf', 'reindeer', 'snowman'];
  await sheet('CUSTOMIZATION-BEFORE-AFTER.png', 'Aliens vs. Zombies · Phase 3.12.1 · customization and Christmas costumes', 'Each pair: before, then after. ' + same, [
    { title: 'Alien: goggles, headphones, hats, horns, clothing', cols: 8, w: 380, h: 470, cells: pairs(custom('alien').filter((n) => !xmas.some((x) => n.endsWith('-' + x)))) },
    { title: 'Zombie: hairstyles, jackets, glasses, hats, clothing', cols: 8, w: 380, h: 470, cells: pairs(custom('zombie').filter((n) => !xmas.some((x) => n.endsWith('-' + x)))) },
    { title: 'Christmas costumes', cols: 8, w: 380, h: 470, cells: pairs(['alien', 'zombie'].flatMap((s) => xmas.map((x) => `cv-${s}-${x}`))) },
  ]);
  const T = [0.355, 0.36, 0.44, 0.52];
  await sheet('TOGETHER.png', 'Aliens vs. Zombies · Phase 3.12.1 · both species together', 'In town, two connected players on High, the same spot and camera before and after.', [
    { title: 'Front', cols: 2, w: 1100, h: 860, cells: ba('together-front', 'Front', T) },
    { title: 'Three-quarter', cols: 2, w: 1100, h: 860, cells: ba('together-three-quarter', 'Three-quarter', T) },
    { title: 'Redesigned, full frame', cols: 1, w: 1600, h: 900, cells: [{ file: 'after/together-front.png', label: 'After · in game' }] },
  ]);
}

if (mode === 'before' || mode === 'after') {
  const dir = `${OUT}frames/${mode}/`;
  mkdirSync(dir, { recursive: true });
  await turnarounds(dir);
  await customization(dir);
  await together(dir);
}
if (mode === 'compose') {
  if (!existsSync(OUT + 'frames/after')) throw new Error('no "after" frames yet');
  await compose();
}
console.log(errors.length ? 'page errors:\n' + errors.join('\n') : 'no page errors');
await browser.close();
