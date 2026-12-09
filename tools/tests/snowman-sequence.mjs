// node tools/tests/snowman-sequence.mjs <url> <outDir> <id> <pose json> <times ms csv> [quality]
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { mkdirSync } from 'node:fs';
const [url, outDir, idArg, poseArg, timesArg, quality = 'high'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('[page]', m.text()); });
await page.goto(url + `?quality=${quality}&env=christmas&evening=0&quickplay`);
await page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
await page.fill('#nickname', 'Snowfan'); await page.click('#play');
await page.waitForFunction(() => window.koreez.net().status === 'connected', null, { timeout: 30000 });
const id = +idArg, [x, z, camYaw, pitch, dist] = JSON.parse(poseArg);
await page.evaluate(([x, z, camYaw, pitch, dist]) => {
  const k = window.koreez; k.teleport(x, z, 0);
  const c = k.camera; c.limits.maxDistance = Math.max(16, dist); c.yaw = c.targetYaw = camYaw; c.pitch = c.targetPitch = pitch; c.distance = c.targetDistance = dist; c.snap();
  k.localCharacter.object.traverse((o) => o.layers.set(1));
  document.getElementById('help').style.visibility = 'hidden';
  document.exitPointerLock?.();
}, [x, z, camYaw, pitch, dist]);
await new Promise((r) => setTimeout(r, 1500));
await page.evaluate(() => { document.getElementById('esc-menu').hidden = true; document.getElementById('lock-hint').hidden = true; });
await page.screenshot({ path: `${outDir}/0-standing.png` });
const scr = await page.evaluate((id) => window.koreez.snowmanOnScreen(id), id);
const hit = await page.evaluate(([sx, sy]) => window.koreez.clickSnowman(sx, sy), [scr.x, scr.y]);
const t0 = Date.now();
console.log('clicked', JSON.stringify(scr), 'hit', hit);
for (const t of timesArg.split(',').map(Number)) {
  const wait = t - (Date.now() - t0);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  await page.evaluate(() => { document.getElementById('esc-menu').hidden = true; document.getElementById('lock-hint').hidden = true; });
  await page.screenshot({ path: `${outDir}/${String(t).padStart(5, '0')}.png` });
}
console.log(JSON.stringify(await page.evaluate(() => window.koreez.snowmen())));
await browser.close();
