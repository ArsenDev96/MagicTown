// Release check in a real browser: the page comes from one origin, the multiplayer server is another (the Vercel + Node setup).
//
//   node tools/tests/release-browser.mjs <pageUrl> <serverUrl>
//
// Loads the page, enters a nickname, opens the game modes, checks the page's Socket.IO connection goes to the server's
// address (not the page's), and creates a Free-for-All room through the real interface. No console or page errors allowed.
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const pageUrl = process.argv[2] ?? 'http://127.0.0.1:3401/';
const serverUrl = (process.argv[3] ?? 'http://127.0.0.1:3400').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const waitL = (page, fn, ms = 90000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true, () => false);

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage();
const errors = [];
const sockets = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('websocket', (ws) => sockets.push(ws.url()));
await page.goto(pageUrl);
await page.waitForSelector('#nickname', { timeout: 60000 });
await page.fill('#nickname', 'Release');
await page.waitForTimeout(1200);
await page.click('#play');
check('the lobby opens and connects to the server', await waitL(page, () => { const l = window.koreez?.lobby(); return l && l.visible && l.link === 'connected' && l.screen === 'modes'; }));
const wsHost = new URL(serverUrl).host;
check('the connection goes to the server\'s address', sockets.some((u) => new URL(u).host === wsHost), sockets.join(' '));
check('and not to the page\'s own address', !sockets.some((u) => new URL(u).host === new URL(pageUrl).host));
const cards = await page.evaluate(() => window.koreez?.lobby().cards.map((c) => `${c.id}:${c.available && c.enabled}`).join());
check('the three modes can be created (Survival replaced Infection)', cards === 'free-for-all:true,aliens-vs-zombies:true,survival:true', cards);
await page.click('.lb-card >> nth=0 >> button');
await page.waitForSelector('#lb-create-go', { state: 'visible', timeout: 10000 });
await page.click('#lb-create-go');
const inRoom = await waitL(page, () => { const l = window.koreez?.lobby(); return l.room && l.room.code; }, 20000);
const code = await page.evaluate(() => window.koreez?.lobby().room?.code ?? null);
check('a room is created through the interface', inRoom && !!code, String(code));
check('no page or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll browser release checks passed');
process.exit(failed ? 1 : 0);
