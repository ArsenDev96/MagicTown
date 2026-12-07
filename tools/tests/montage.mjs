// node tools/tests/montage.mjs out.png a.png b.png ... (2 columns, half size) via headless Chrome canvas
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const [out, ...files] = process.argv.slice(2);
const b = await chromium.launch({ ...chromeOptions(), headless: true });
const p = await b.newPage();
const data = files.map((f) => 'data:image/png;base64,' + readFileSync(f).toString('base64'));
const url = await p.evaluate(async (data) => {
  const imgs = await Promise.all(data.map((d) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = d; })));
  const W = 800, H = 450, c = document.createElement('canvas'); c.width = W * 2; c.height = H * Math.ceil(imgs.length / 2);
  const g = c.getContext('2d'); imgs.forEach((im, i) => g.drawImage(im, (i % 2) * W, Math.floor(i / 2) * H, W, H));
  return c.toDataURL('image/png');
}, data);
writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
await b.close();
