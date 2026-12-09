// End-to-end Phase 3.9 test: Winter Mode UI + persistence, live switching while playing,
// mixed Classic/Christmas multiplayer, and the review screenshots.
// node tools/tests/winter-mode.mjs <baseUrl> <shotDir>
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { mkdirSync } from 'node:fs';

const [base, shotDir] = process.argv.slice(2);
mkdirSync(shotDir, { recursive: true });
// One Chrome per browser context (Phase 3.14): several WebGL pages in one Chrome stall on weak GPUs.
const launchOptions = {
  ...chromeOptions(),
  headless: true,
  args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'],
};
const browsers = [];
const browser = {
  newContext: async (options) => {
    const b = await chromium.launch(launchOptions);
    browsers.push(b);
    return b.newContext(options);
  },
  close: async () => { for (const b of browsers) await b.close(); },
};
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(ctx, query = '') {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(base + query + (query ? '&' : '?') + 'quickplay'); // straight into the shared test game (Phase 3.14)
  await page.waitForFunction(() => window.koreez?.world && !document.getElementById('welcome').hidden && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await sleep(600);
  return page;
}
const env = (p) => p.evaluate(() => window.koreez.environment());
const btn = (p, id) => p.evaluate((id) => { const b = document.getElementById(id); return { pressed: b.getAttribute('aria-pressed'), text: b.textContent.trim(), visible: !!b.offsetParent }; }, id);
const saved = (p) => p.evaluate(() => localStorage.getItem('koreez-town.environment.v1'));

async function enter(page, name, preset) {
  if (preset) {
    await page.evaluate(async (preset) => {
      const c = await import('/shared/cosmetics.ts');
      window.koreez.selectLook(c.applyPreset(window.koreez.look().selected, c.PRESETS.find((p) => p.id === preset)));
    }, preset);
  }
  await page.fill('#nickname', name);
  await page.click('#play');
  await page.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you, null, { timeout: 30000 });
}
/** Stand at (x, z) facing `yaw`, camera at yaw `camYaw` (0 = south of the player), pitch, distance. */
async function pose(page, x, z, yaw, camYaw, pitch, dist, y) {
  await page.evaluate(([x, z, yaw, camYaw, pitch, dist, y]) => {
    const k = window.koreez;
    k.teleport(x, z, yaw, y ?? undefined);
    const c = k.camera;
    c.limits.maxDistance = Math.max(16, dist);
    c.limits.maxPitch = Math.max(1.25, pitch);
    c.yaw = c.targetYaw = camYaw; c.pitch = c.targetPitch = pitch; c.distance = c.targetDistance = dist;
    c.snap();
  }, [x, z, yaw, camYaw, pitch, dist, y ?? null]);
  await sleep(900);
}
async function shot(page, file) {
  await page.evaluate(() => { document.getElementById('esc-menu').hidden = true; document.getElementById('lock-hint').hidden = true; });
  await page.screenshot({ path: `${shotDir}/${file}` });
}

// --- 1. Fresh player: default ON, welcome toggle, persistence across reloads -------------------
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
let A = await open(ctxA, '?quality=high');
let e = await env(A);
check('new player defaults to Christmas Town', e.id === 'christmas' && e.enabled, `id=${e.id}`);
let b = await btn(A, 'cz-winter');
check('welcome screen shows Winter Mode: On', b.pressed === 'true' && /On$/.test(b.text) && b.visible, b.text);
await shot(A, '00-welcome-winter-toggle.png');
await A.click('#cz-winter');
e = await env(A);
b = await btn(A, 'cz-winter');
check('welcome toggle switches to Classic immediately', e.id === 'classic' && !e.enabled && b.pressed === 'false' && /Off$/.test(b.text), `${e.id} ${b.text}`);
check('choice saved in localStorage', (await saved(A)) === 'classic');
const wAfterBuild = await A.evaluate(() => window.koreez.renderer().info.memory);
await A.reload();
await A.waitForFunction(() => window.koreez?.world && !document.getElementById('welcome').hidden, null, { timeout: 180000 });
e = await env(A);
check('Classic restored after reload (no Christmas layer built)', e.id === 'classic' && !e.built, `built=${e.built}`);
check('welcome toggle shows Off after reload', (await btn(A, 'cz-winter')).pressed === 'false');
await A.click('#cz-winter');
e = await env(A);
check('enabling from Classic builds the layer on demand', e.enabled && e.built, `buildMs=${e.buildMs}`);
await A.reload();
await A.waitForFunction(() => window.koreez?.world && !document.getElementById('welcome').hidden, null, { timeout: 180000 });
check('Christmas restored after reload', (await env(A)).id === 'christmas' && (await saved(A)) === 'christmas');
void wAfterBuild;

// --- 2. In game: pause menu + settings toggles; no reconnect, no reset ------------------------
await enter(A, 'Santa Anna', 'santa');
const before = await A.evaluate(() => { const k = window.koreez; return { id: k.net().you.id, connects: k.net().stats.connects, look: JSON.stringify(k.look().applied) }; });
await pose(A, 3, 18, Math.PI, 0, 0.32, 6.5);
const p0 = await A.evaluate(() => window.koreez.player().position);
const menuShown = await A.evaluate(() => window.koreez.escMenu());
if (!menuShown) await A.evaluate(() => { document.exitPointerLock?.(); });
await A.waitForFunction(() => window.koreez.escMenu(), null, { timeout: 5000 }).catch(() => {});
let esc = await btn(A, 'esc-winter');
check('pause menu shows Winter Mode toggle', esc.visible && esc.pressed === 'true', esc.text);
await A.evaluate(() => { document.getElementById('esc-menu').hidden = false; });
await A.click('#esc-winter');
e = await env(A);
esc = await btn(A, 'esc-winter');
check('pause menu toggle → Classic', e.id === 'classic' && esc.pressed === 'false' && (await saved(A)) === 'classic');
await A.click('#esc-winter');
check('pause menu toggle → Christmas', (await env(A)).id === 'christmas');
// Settings checkbox (top right).
await A.evaluate(() => { document.getElementById('esc-menu').hidden = true; });
await A.click('#winter-toggle');
check('settings checkbox → Classic', (await env(A)).id === 'classic' && !(await A.isChecked('#winter-toggle')));
await A.click('#winter-toggle');
check('settings checkbox → Christmas', (await env(A)).id === 'christmas' && (await A.isChecked('#winter-toggle')));
// Rapid switching while connected.
await A.evaluate(async () => { for (let i = 0; i < 40; i++) { window.koreez.setEnvironment(i % 2 ? 'christmas' : 'classic'); await new Promise(requestAnimationFrame); } });
const after = await A.evaluate(() => { const k = window.koreez; return { id: k.net().you.id, connects: k.net().stats.connects, status: k.net().status, look: JSON.stringify(k.look().applied), pos: k.player().position, env: k.environment().id }; });
check('no reconnect while switching', after.id === before.id && after.connects === before.connects && after.status === 'connected', `connects ${before.connects}→${after.connects}`);
check('position unchanged by switching', Math.hypot(after.pos.x - p0.x, after.pos.z - p0.z) < 1e-6 && Math.abs(after.pos.y - p0.y) < 1e-6);
check('character customization unchanged', after.look === before.look);

// --- 3. Second and third players: one in Classic Town ------------------------------------------
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const B = await open(ctxB, '?quality=high');
await B.click('#cz-winter'); // B prefers Classic Town
await enter(B, 'Bob', 'reindeer');
const ctxC = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const C = await open(ctxC, '?quality=medium');
await enter(C, 'Elfie', 'elf');
check('B uses Classic, A uses Christmas', (await env(B)).id === 'classic' && (await env(A)).id === 'christmas');
const worldHash = () => {
  const { collision, ground, ceiling } = window.koreez.world();
  const h = (a) => { let x = 2166136261; for (let i = 0; i < a.length; i++) { x ^= Math.round((Number.isFinite(a[i]) ? a[i] : -1) * 1000) | 0; x = Math.imul(x, 16777619); } return x >>> 0; };
  return JSON.stringify([collision.colliders.length, h(ground.data), h(Array.from(ceiling.data)), h(collision.colliders.flatMap((c) => (c.kind === 'circle' ? [c.x, c.z, c.r, c.maxY] : [c.cx, c.cz, c.hx, c.hz, c.maxY])))]);
};
const hA = await A.evaluate(worldHash), hB = await B.evaluate(worldHash);
check('identical collision + ground data for Classic and Christmas players', hA === hB, hA);
// A walks into a building wall in both modes: same stop position.
const wallTest = async (p) => p.evaluate(async () => {
  const k = window.koreez; k.teleport(17, 7, Math.PI); // south of house03_1's wall, walking north... use controller directly
  const { collision, ground } = k.world();
  const q = { x: 22.4, z: 7.5 }; collision.resolveCircle(q, 0.36, ground.sample(22.4, 7.5));
  return q;
});
const wA = await wallTest(A), wB = await wallTest(B);
check('same collision response in both modes', Math.abs(wA.x - wB.x) < 1e-9 && Math.abs(wA.z - wB.z) < 1e-9, JSON.stringify(wA));
// Sync: put A and B near the Christmas tree and compare what each sees of the other.
await pose(A, -3, -50.5, 0, 0, 0.3, 7);
await pose(B, 1, -49.5, -0.5, 0.6, 0.35, 8);
await pose(C, -6.8, -51, 0.3, 0, 0.3, 7);
await sleep(1500);
const seenByB = await B.evaluate(() => window.koreez.net().remotes.find((r) => r.name.includes('Santa Anna')));
const aPos = await A.evaluate(() => window.koreez.player().position);
check('Classic player sees the Christmas player at the same position', seenByB && Math.hypot(seenByB.x - aPos.x, seenByB.z - aPos.z) < 0.2, seenByB ? `${seenByB.x.toFixed(2)},${seenByB.z.toFixed(2)} vs ${aPos.x.toFixed(2)},${aPos.z.toFixed(2)}` : 'not seen');
const seenByA = await A.evaluate(() => window.koreez.net().remotes.map((r) => r.name));
check('Christmas player sees both others', seenByA.length >= 2, seenByA.join(', '));

// --- 4. Screenshots (High quality unless noted) ------------------------------------------------
// 9. Players together at the tree (A's Christmas view) and the same moment from B (Classic).
await pose(A, -3, -50, 0, 0.35, 0.22, 7.5);
await sleep(800);
await shot(A, '09-players-together.png');
await shot(B, '09b-same-moment-classic-player.png');
// 8. Santa Koreez at the tree (players B and C moved away).
await pose(B, 30, -46, 0, 0, 0.3, 6);
await pose(C, 35, -46, 0, 0, 0.3, 6);
await pose(A, -5, -51.8, 0, 0.12, 0.16, 5.2);
await shot(A, '08-santa-koreez-christmas-tree.png');
// 4. Main tree with presents.
await pose(A, -6, -50.5, Math.PI, 0, 0.16, 6.5);
await A.evaluate(() => window.koreez.localCharacter.object.traverse((o) => o.layers.set(1))); // hide the player for this shot
await sleep(300);
await shot(A, '04-christmas-tree-presents.png');
await A.evaluate(() => window.koreez.localCharacter.object.traverse((o) => o.layers.set(0)));
// 7. Sleigh: Santa Koreez beside it, camera on the sleigh's side.
await pose(A, -17.4, -53.4, -0.3, -0.45, 0.26, 4.8);
await shot(A, '07-santa-sleigh.png');
// 2. Street level, from the spawn looking north along the N–S street.
await pose(A, 1.5, 16, Math.PI, 0.05, 0.12, 6.5);
await shot(A, '02-street-level.png');
// 5. Decorated houses (house01_1 / house03_1 porches on the main street side).
await pose(A, 16.8, 6.4, 0.4, Math.PI - 0.55, 0.2, 7.5);
await shot(A, '05-decorated-houses.png');
// 6. Snowman and street decorations (lamp garland) beside the N–S street.
await pose(A, 4.6, -25, 1.2, -0.8, 0.2, 6.5);
await shot(A, '06-snowmen-street-decorations.png');
// 3. Rooftops: standing on house02's roof ridge with the camera high.
await pose(A, 29.8, 32.3, 0, 2.4, 0.55, 14, 6.04);
await shot(A, '03-snowy-rooftops.png');
// 1. Wide overview (debug camera distance, same running game).
await pose(A, 0, -10, 0, 0.5, 0.75, 85);
await shot(A, '01-overview.png');
// 10. Low quality.
await A.evaluate(() => window.koreez.setQuality('low'));
await pose(A, 1.5, -36, Math.PI, 0.1, 0.2, 9);
await sleep(800);
e = await env(A);
check('Low quality hides the detail layer only', e.enabled && !e.detail);
await shot(A, '10-low-quality.png');
// 11. Same view in Classic Town (Winter Mode off) for comparison.
await A.evaluate(() => window.koreez.setEnvironment('classic'));
await sleep(500);
await shot(A, '11-classic-town-same-view.png');
await A.evaluate(() => window.koreez.setEnvironment('christmas'));
await A.evaluate(() => window.koreez.setQuality('high'));

console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).map((r) => r.name) }));
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
