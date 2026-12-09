// Phase 3.12 regression: species selection and persistence (incl. the Phase 3.8 save), per-species
// customization, the rigs, and multiplayer sync (late joiner, species change without duplicates,
// reconnect, invalid species from a raw client).
// node tools/tests/species.mjs [baseUrl]   (default http://localhost:5173/, the dev server)
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const serverUrl = process.argv[3] ?? (base.includes(':5173') ? 'http://127.0.0.1:3001' : base);
// One Chrome per browser context (Phase 3.14): several WebGL pages in one Chrome stall on weak GPUs.
const launchOptions = { ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] };
const browsers = [];
const browser = {
  newContext: async (options) => {
    const b = await chromium.launch(launchOptions);
    browsers.push(b);
    return b.newContext(options);
  },
  close: async () => { for (const b of browsers) await b.close(); },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};
const errors = [];

async function open(context, quality = 'low') {
  const page = await (context ?? (await browser.newContext({ viewport: { width: 1280, height: 720 } }))).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?quality=${quality}&quickplay`); // straight into the shared test game (Phase 3.14)
  await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  return page;
}
const ui = (p) => p.evaluate(() => {
  const vis = (el) => !!el && !el.hidden && !!el.offsetParent;
  const sec = (title) => [...document.querySelectorAll('.cz-section')].find((s) => s.querySelector('h3').textContent === title);
  return {
    sp: window.koreez.species(),
    title: document.title,
    speciesStep: vis(document.getElementById('cz-species-step')),
    customizeStep: !document.getElementById('cz-customize-step').hidden,
    nickname: vis(document.getElementById('nickname')),
    play: vis(document.getElementById('play')),
    sections: [...document.querySelectorAll('.cz-section')].filter((s) => !s.hidden).map((s) => s.querySelector('h3').textContent),
    swatches: [...document.querySelectorAll('.cz-swatch')].filter((b) => !b.hidden).map((b) => b.title),
    hornChips: sec('Horns') ? [...sec('Horns').querySelectorAll('button')].filter((b) => !b.hidden).length : 0,
  };
});
async function enter(page, name) {
  await page.fill('#nickname', name);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you, null, { timeout: 30000 });
}
const remoteOf = (page, name) => page.evaluate((n) => window.koreez.net().remotes.filter((r) => r.name === n).map((r) => ({ species: r.look.species, body: r.look.body, hair: r.look.hair, horns: r.look.horns })), name);
/** Character objects in the scene (the local one, remotes, previews are in their own scenes). */
const characterCount = (page) => page.evaluate(() => {
  let n = 0;
  window.koreez.scene.traverse((o) => { if (o.name === 'Character') n++; });
  return n;
});

// --- 1. Welcome: species step first -----------------------------------------------------
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const A = await open(ctxA);
let u = await ui(A);
check('branding: title is Aliens vs. Zombies', u.title === 'Aliens vs. Zombies', u.title);
check('welcome opens on the species step with two live previews', u.sp.step === 'species' && u.speciesStep && u.sp.cards.length === 2 && u.sp.cards.every((c) => c.open && c.rect.w > 100));
check('card previews show an alien and a zombie', u.sp.cards[0].look.species === 'alien' && u.sp.cards[1].look.species === 'zombie');
check('nickname and Enter Town usable on the species step', u.nickname && u.play);
check('default species is the alien (purple, curved horns)', u.sp.species === 'alien' && u.sp.cards[0].look.body === 'royal');

// Rotating a card preview by dragging it.
const card = await A.evaluate(() => window.koreez.species().cards[1].rect);
const yaw0 = await A.evaluate(() => window.koreez.species().cards[1].yaw);
await A.mouse.move(card.x + card.w / 2, card.y + card.h / 2);
await A.mouse.down();
await A.mouse.move(card.x + card.w / 2 + 120, card.y + card.h / 2, { steps: 6 });
await A.mouse.up();
const yaw1 = await A.evaluate(() => window.koreez.species().cards[1].yaw);
check('dragging a card preview rotates it', Math.abs(yaw1 - yaw0) > 0.5, `${yaw0.toFixed(2)} → ${yaw1.toFixed(2)}`);

// --- 2. Choose the zombie: its customization ---------------------------------------------
await A.click('.cz-card[data-species=zombie] .cz-choose');
await sleep(200);
u = await ui(A);
check('choosing Zombie opens its customization', u.sp.step === 'customize' && u.customizeStep && u.sp.species === 'zombie');
check('zombie options: skin colours, hairstyles, jackets; no horns or headphones',
  u.sections.includes('Skin color') && u.sections.includes('Hairstyle') && u.sections.includes('Jacket') && !u.sections.includes('Horns') && !u.sections.includes('Headphones') && u.sections.includes('Glasses'),
  u.sections.join(', '));
check('6 zombie skin colours', u.swatches.length === 6, u.swatches.join(', '));
await A.click('.cz-section:has(h3:text-is("Hairstyle")) button:has-text("Mohawk")');
await A.click('.cz-section:has(h3:text-is("Jacket")) button:has-text("Denim Jacket")');
await A.click('.cz-swatch[title="Swamp Olive"]').catch(() => A.click('.cz-swatch >> nth=1'));
let look = await A.evaluate(() => window.koreez.look());
check('zombie customization applies to the preview', look.selected.hair === 'mohawk' && look.selected.jacket === 'denim-jacket' && look.preview.look.hair === 'mohawk', JSON.stringify(look.selected));
const zombieBody = look.selected.body;

// Change species and back: each species keeps its own look.
await A.click('#cz-change-species');
check('Change species returns to the cards', (await ui(A)).sp.step === 'species');
await A.click('.cz-card[data-species=alien] .cz-choose');
u = await ui(A);
check('alien options: 8 body colours, horns, goggles, headphones; no hair or jacket',
  u.swatches.length === 8 && u.sections.includes('Horns') && u.sections.includes('Goggles') && u.sections.includes('Headphones') && !u.sections.includes('Hairstyle') && !u.sections.includes('Jacket') && u.hornChips === 5,
  `${u.swatches.length} colours; ${u.sections.join(', ')}`);
await A.click('.cz-section:has(h3:text-is("Horns")) button:has-text("Bobble Antennae")');
await A.click('.cz-section:has(h3:text-is("Headphones")) button:has-text("DJ Headphones")');
look = await A.evaluate(() => window.koreez.look());
check('alien customization applies', look.selected.species === 'alien' && look.selected.horns === 'antennae' && look.selected.headphones === 'dj-headphones');
await A.click('#cz-change-species');
await A.click('.cz-card[data-species=zombie] .cz-choose');
look = await A.evaluate(() => window.koreez.look());
check('switching back keeps the zombie look', look.selected.species === 'zombie' && look.selected.hair === 'mohawk' && look.selected.jacket === 'denim-jacket');

// Christmas costume on the zombie (keeps the hair under the hat, suit over the jacket).
await A.click('.cz-preset:has-text("Santa Claus")');
look = await A.evaluate(() => window.koreez.look());
check('Santa on a zombie keeps species and skin', look.selected.species === 'zombie' && look.selected.hat === 'santa-hat' && look.selected.body === zombieBody);
await A.click('.cz-preset:has-text("Classic")');
look = await A.evaluate(() => window.koreez.look());
check('Classic resets to the zombie default', look.selected.species === 'zombie' && look.selected.hair === 'messy' && look.selected.jacket === 'purple-jacket');
await A.click('.cz-section:has(h3:text-is("Hairstyle")) button:has-text("Mohawk")');

// --- 3. Enter as a zombie; persistence ----------------------------------------------------
await enter(A, 'Zed');
look = await A.evaluate(() => window.koreez.look());
check('entered the town as a zombie', look.applied.species === 'zombie' && look.applied.hair === 'mohawk');
const saved = await A.evaluate(() => JSON.parse(localStorage.getItem('koreez-town.look')));
check('saved locally: v2, species zombie, both looks', saved.v === 2 && saved.species === 'zombie' && saved.looks.alien.horns === 'antennae' && saved.looks.zombie.hair === 'mohawk');

const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const B = await open(ctxB);
await B.evaluate(() => window.koreez.chooseSpecies('alien'));
await enter(B, 'Zorp');
await sleep(800);
let r = await remoteOf(B, 'Zed');
check('B sees A as a zombie', r.length === 1 && r[0].species === 'zombie' && r[0].hair === 'mohawk', JSON.stringify(r));
r = await remoteOf(A, 'Zorp');
check('A sees B as an alien', r.length === 1 && r[0].species === 'alien', JSON.stringify(r));

// Reload A: the zombie comes back, the alien look is still saved.
await A.reload();
await A.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
u = await ui(A);
check('after reload: zombie selected, alien look kept', u.sp.species === 'zombie' && u.sp.cards[0].look.horns === 'antennae' && u.sp.cards[1].look.hair === 'mohawk');
await enter(A, 'Zed');
await sleep(800);

// --- 4. Species change in game: no duplicate characters -----------------------------------
const before = await characterCount(B);
await A.evaluate(() => window.koreez.customize());
await A.waitForFunction(() => window.koreez.welcome().editing);
check('in-game customization opens at the customization step', (await ui(A)).sp.step === 'customize');
await A.click('#cz-change-species');
await A.click('.cz-card[data-species=alien] .cz-choose');
await A.click('#play'); // Apply
await sleep(1000);
r = await remoteOf(B, 'Zed');
check('B sees A change to an alien (its saved alien look)', r.length === 1 && r[0].species === 'alien' && r[0].horns === 'antennae', JSON.stringify(r));
check('no duplicate character after the species change', (await characterCount(B)) === before, `${before} → ${await characterCount(B)}`);

// Late joiner sees both species.
const C = await open(null);
await C.evaluate(() => window.koreez.chooseSpecies('zombie'));
await enter(C, 'Late');
await sleep(1000);
const rc = await C.evaluate(() => window.koreez.net().remotes.map((r) => [r.name, r.look.species]));
check('late joiner sees everyone with the right species', rc.some(([n, s]) => n === 'Zed' && s === 'alien') && rc.some(([n, s]) => n === 'Zorp' && s === 'alien'), JSON.stringify(rc));
r = await remoteOf(B, 'Late');
check('others see the late joiner as a zombie', r.length === 1 && r[0].species === 'zombie');

// Reconnect keeps the species.
await C.evaluate(() => window.koreez.netDrop());
await C.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().stats.connects >= 2, null, { timeout: 30000 });
await sleep(1000);
r = await remoteOf(B, 'Late');
check('after reconnect: still one zombie', r.length === 1 && r[0].species === 'zombie', JSON.stringify(r));

// --- 5. Raw client with an invalid species --------------------------------------------------
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const bad = io(serverUrl, {
  path: '/socket.io',
  auth: { session: 'raw' + Date.now(), name: 'Martian', quick: '', look: wire({ body: 'royal', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'martian', horns: 'curved', headphones: 'none', hair: 'none', jacket: 'none' }) },
  transports: ['websocket'],
});
await new Promise((res) => bad.on('world:init', res));
await sleep(800);
r = await remoteOf(B, 'Martian');
check('invalid species falls back to the alien', r.length === 1 && r[0].species === 'alien', JSON.stringify(r));
// A zombie wearing alien-only items: they fall back to the zombie's own.
bad.emit('player:look', wire({ body: 'royal', hat: 'none', glasses: 'space-goggles', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curly', headphones: 'dj-headphones', hair: 'puff', jacket: 'hoodie' }));
await sleep(900);
r = await B.evaluate(() => window.koreez.net().remotes.filter((r) => r.name === 'Martian').map((r) => r.look));
check('zombie with alien items: species zombie, alien-only items dropped', r.length === 1 && r[0].species === 'zombie' && r[0].headphones === 'none' && r[0].hair === 'puff' && r[0].body === 'zombie-green' && r[0].glasses === 'none', JSON.stringify(r[0]));
// Legacy 6-field look: an alien.
await sleep(1100);
bad.emit('player:look', ['ocean', 'cowboy-hat', 'none', 'none', 'none', 'none']);
await sleep(900);
r = await remoteOf(B, 'Martian');
check('legacy 6-field look is an alien', r.length === 1 && r[0].species === 'alien' && r[0].body === 'ocean', JSON.stringify(r));
check('B shows one character per player', (await characterCount(B)) === (await B.evaluate(() => window.koreez.net().remotes.length)) + 1);
bad.close();

// --- 6. Phase 3.8 save migrates to an alien ------------------------------------------------
const ctxD = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctxD.addInitScript(() => {
  if (!sessionStorage.getItem('seeded')) {
    localStorage.setItem('koreez-town.look', JSON.stringify({ v: 1, look: { body: 'original', hat: 'cowboy-hat', glasses: 'sunglasses', face: 'none', clothing: 'scarf', back: 'none' } }));
    localStorage.setItem('koreez-town.nickname', 'OldTimer');
    sessionStorage.setItem('seeded', '1');
  }
});
const D = await open(ctxD);
u = await ui(D);
const dl = u.sp.cards[0].look;
check('Phase 3.8 save → alien with the same items', u.sp.species === 'alien' && dl.body === 'royal' && dl.hat === 'cowboy-hat' && dl.glasses === 'mono-shades' && dl.clothing === 'scarf', JSON.stringify(dl));
check('saved nickname kept', (await D.inputValue('#nickname')) === 'OldTimer');

// --- 7. Rigs and detail levels ----------------------------------------------------------------
const rig = await D.evaluate(() => window.koreez.rig());
console.log('rig triangles:', JSON.stringify(rig.triangles));
const t = rig.triangles;
check('rig triangles: low < medium < high for both species', ['alien', 'zombie'].every((s) => t[s].low < t[s].medium && t[s].medium < t[s].high));

console.log(errors.length ? `page errors:\n${errors.join('\n')}` : 'no page errors');
if (errors.length) failed++;
await browser.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
