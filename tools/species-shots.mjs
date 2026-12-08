// Phase 3.12 screenshots: species selection, customization, turnarounds, Christmas costumes, a mixed
// game and Low graphics. Needs the dev server (npm run dev) or a production server.
// node tools/species-shots.mjs [baseUrl] [outDir]
//   default http://localhost:5173/  docs/screenshots/phase3/species
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { chromeOptions } from './tests/chrome.mjs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const out = (process.argv[3] ?? 'docs/screenshots/phase3/species').replace(/\/?$/, '/');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const errors = [];

async function open(quality = 'high', viewport = { width: 1280, height: 720 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?quality=${quality}`);
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await sleep(600);
  return page;
}

/** A look: species default + a costume preset + overrides. */
const look = (page, species, preset, extra = {}) =>
  page.evaluate(async ([species, preset, extra]) => {
    const c = await import('/shared/cosmetics.ts');
    let l = { ...c.DEFAULT_LOOKS[species] };
    if (preset) l = c.applyPreset(l, c.PRESETS.find((p) => p.id === preset));
    return { ...l, ...extra };
  }, [species, preset, extra]);

const stageClip = (page, sel = '#cz-stage') =>
  page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);

/** Draws PNG buffers into one image (cols × rows, each cell w × h) with a light background. */
async function composite(page, file, buffers, cols, w, h, labels = []) {
  const data = buffers.map((b) => 'data:image/png;base64,' + b.toString('base64'));
  const url = await page.evaluate(async ([data, cols, w, h, labels]) => {
    const imgs = await Promise.all(data.map((d) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = d; })));
    const rows = Math.ceil(imgs.length / cols), pad = 10;
    const c = document.createElement('canvas');
    c.width = cols * (w + pad) + pad;
    c.height = rows * (h + pad) + pad;
    const g = c.getContext('2d');
    g.fillStyle = '#efeaf7';
    g.fillRect(0, 0, c.width, c.height);
    imgs.forEach((im, i) => {
      const x = pad + (i % cols) * (w + pad), y = pad + Math.floor(i / cols) * (h + pad);
      const s = Math.min(w / im.width, h / im.height);
      g.drawImage(im, x + (w - im.width * s) / 2, y + (h - im.height * s) / 2, im.width * s, im.height * s);
      if (labels[i]) {
        g.font = '700 18px system-ui, sans-serif';
        const tw = g.measureText(labels[i]).width;
        g.fillStyle = 'rgba(255,255,255,0.88)';
        g.beginPath(); g.roundRect(x + 10, y + h - 40, tw + 20, 30, 12); g.fill();
        g.fillStyle = '#2a2140';
        g.fillText(labels[i], x + 20, y + h - 19);
      }
    });
    return c.toDataURL('image/png');
  }, [data, cols, w, h, labels]);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(out + file, Buffer.from(url.split(',')[1], 'base64'));
}

// --- Welcome screen and species selection -------------------------------------------------
const W = await open('high');
await W.fill('#nickname', 'Ani');
await W.evaluate(() => { window.koreez.cardTurn('alien', 0.35); window.koreez.cardTurn('zombie', -0.35); });
await sleep(500);
await W.screenshot({ path: out + 'welcome.png' });
await W.evaluate(() => window.koreez.chooseSpecies('zombie', false));
await W.evaluate(() => { window.koreez.cardTurn('alien', 0.9); window.koreez.cardTurn('zombie', -0.6); });
await sleep(500);
await W.hover('.cz-card[data-species=zombie] .cz-choose');
await sleep(200);
await W.screenshot({ path: out + 'species-selection.png' });

// --- Customization options (both species) -------------------------------------------------
await W.evaluate(() => window.koreez.chooseSpecies('alien'));
await W.evaluate(async () => {
  const c = await import('/shared/cosmetics.ts');
  window.koreez.selectLook({ ...c.DEFAULT_LOOKS.alien, glasses: 'space-goggles', headphones: 'headphones', back: 'backpack' });
  window.koreez.previewTurn(0.5);
});
await sleep(600);
await W.screenshot({ path: out + 'customize-alien.png' });
await W.evaluate(() => window.koreez.chooseSpecies('zombie'));
await W.evaluate(async () => {
  const c = await import('/shared/cosmetics.ts');
  window.koreez.selectLook({ ...c.DEFAULT_LOOKS.zombie, hair: 'mohawk', jacket: 'varsity-jacket', glasses: 'round-glasses' });
  window.koreez.previewTurn(0.5);
});
await W.evaluate(() => document.querySelector('#cz-sections').scrollTop = 260);
await sleep(600);
await W.screenshot({ path: out + 'customize-zombie.png' });

// --- Turnarounds (front, side, back) and Christmas costumes, from the customization preview ----
const views = [['front', 0], ['side', Math.PI / 2], ['back', Math.PI]];
const turn = {};
for (const species of ['alien', 'zombie']) {
  await W.evaluate((s) => window.koreez.chooseSpecies(s), species);
  await W.evaluate(async (s) => {
    const c = await import('/shared/cosmetics.ts');
    window.koreez.selectLook({ ...c.DEFAULT_LOOKS[s] });
  }, species);
  const clip = await stageClip(W);
  turn[species] = [];
  for (const [name, yaw] of views) {
    await W.evaluate((y) => window.koreez.previewTurn(y), yaw);
    await sleep(450);
    const buf = await W.screenshot({ clip });
    await W.screenshot({ path: `${out}${species}-${name}.png`, clip });
    turn[species].push(buf);
  }
}
await composite(W, 'alien-turnaround.png', turn.alien, 3, 420, 500, ['Front', 'Side', 'Back']);
await composite(W, 'zombie-turnaround.png', turn.zombie, 3, 420, 500, ['Front', 'Side', 'Back']);
await composite(W, 'side-by-side-preview.png', [turn.alien[0], turn.zombie[0]], 2, 420, 500, ['Alien', 'Zombie']);

const costumes = [];
const costumeLabels = [];
for (const species of ['alien', 'zombie']) {
  await W.evaluate((s) => window.koreez.chooseSpecies(s), species);
  const clip = await stageClip(W);
  for (const preset of ['santa', 'elf', 'reindeer', 'snowman']) {
    const l = await look(W, species, preset);
    await W.evaluate((l) => { window.koreez.selectLook(l); window.koreez.previewTurn(0.35); }, l);
    await sleep(500);
    costumes.push(await W.screenshot({ clip }));
    costumeLabels.push(`${species === 'alien' ? 'Alien' : 'Zombie'} · ${preset[0].toUpperCase() + preset.slice(1)}`);
  }
}
await composite(W, 'christmas-costumes.png', costumes, 4, 340, 420, costumeLabels);
await W.close();

// --- In town: both species side by side, a mixed game, Low graphics -------------------------
async function enter(page, name, l) {
  await page.evaluate((l) => window.koreez.selectLook(l), l);
  await page.fill('#nickname', name);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you, null, { timeout: 30000 });
}
function place(page, x, z, yaw) {
  return page.evaluate(([x, z, yaw]) => window.koreez.teleport(x, z, yaw), [x, z, yaw]);
}
function camera(page, yaw, pitch, dist) {
  return page.evaluate(([yaw, pitch, dist]) => {
    const c = window.koreez.camera;
    c.limits.minDistance = Math.min(c.limits.minDistance, dist);
    c.yaw = c.targetYaw = yaw; c.pitch = c.targetPitch = pitch; c.distance = c.targetDistance = dist;
    c.snap();
  }, [yaw, pitch, dist]);
}
const A = await open('high');
const B = await open('medium');
const C = await open('medium');
const D = await open('medium');
const E = await open('low');
await enter(A, 'Zorp', await look(A, 'alien', null));
await enter(B, 'Grumbo', await look(B, 'zombie', null));
await enter(C, 'Mint', await look(C, 'zombie', 'santa', { body: 'mint' }));
await enter(D, 'Sunny', await look(D, 'alien', 'reindeer', { body: 'golden', horns: 'antennae' }));
await enter(E, 'Lowfi', await look(E, 'zombie', 'cool', { body: 'lilac', hair: 'puff' }));
const spawn = await A.evaluate(() => { const s = window.koreez.world().spawn; return { x: s.x, z: s.z }; });
const facing = 0;
// Side by side along x (facing +z), the camera in front of them.
const row = [[A, -0.65], [B, 0.65], [C, -2.0], [D, 2.0], [E, 3.35]];
for (const [p, dx] of row) await place(p, spawn.x + dx, spawn.z, facing);
await sleep(1500);
for (const [p, dx] of row) await place(p, spawn.x + dx, spawn.z, facing);
await sleep(2500);
await camera(A, facing, 0.12, 3.4);
await sleep(700);
await A.evaluate(() => { document.getElementById('help').hidden = true; });
await A.screenshot({ path: out + 'town-side-by-side.png' });
await camera(A, facing + 0.35, 0.28, 7.5);
await sleep(700);
await A.screenshot({ path: out + 'mixed-multiplayer.png' });
await camera(E, facing - 0.3, 0.25, 7);
await sleep(900);
await E.screenshot({ path: out + 'low-graphics.png' });

console.log(errors.length ? 'page errors:\n' + errors.join('\n') : 'no page errors');
await browser.close();
