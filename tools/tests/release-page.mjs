// Phase 3.20 (release): the built page served by a production server, opened as the public would and as a developer would.
//   - Public host name (mapped to this machine, treated as a secure origin like https on Render): the page loads without errors,
//     connects to its own origin, window.koreez offers only the read-only diagnostics (no teleport, tuning, scene objects or
//     injected messages; frozen), and a Survival match started from the lobby brings the server's zombies.
//   - localhost: the full debugging surface stays (the tests rely on it).
//
//   node tools/tests/release-page.mjs [port=3400]
//
// Server: NODE_ENV=production PORT=3400 npm start   (after npm run build)
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';

const port = Number(process.argv[2] ?? 3400);
const PUBLIC = `http://magictown.test:${port}/`;
const LOCAL = `http://127.0.0.1:${port}/`;
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const PRIVILEGED = ['teleport', 'tuning', 'camera', 'world', 'renderer', 'scene', 'localCharacter', 'botsApply', 'botsClear', 'netDrop', 'upgradesShow', 'autoFeed', 'snowfall', 'setQuality', 'setEnvironment', 'swing', 'special'];

const browser = await chromium.launch({
  ...chromeOptions(), headless: true,
  args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', `--host-resolver-rules=MAP magictown.test 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=http://magictown.test:${port}`],
});

async function visit(url, label) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [];
  const sockets = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('websocket', (ws) => sockets.push(ws.url()));
  await page.goto(url);
  await page.waitForSelector('#nickname', { timeout: 60000 });
  await page.waitForFunction(() => !!window.koreez, null, { timeout: 60000 }); // set once the town has loaded
  const keys = await page.evaluate(() => ({ keys: Object.keys(window.koreez ?? {}), frozen: Object.isFrozen(window.koreez), same: window.koreez === window.avz }));
  return { context, page, errors, sockets, keys };
}

// The public site.
{
  const v = await visit(PUBLIC, 'public');
  const exposed = PRIVILEGED.filter((k) => v.keys.keys.includes(k));
  check('public host: window.koreez offers no privileged helpers', exposed.length === 0, exposed.join(', ') || `${v.keys.keys.length} read-only: ${v.keys.keys.join(' ')}`);
  check('public host: …only read-only diagnostics, frozen, the same object as window.avz', v.keys.keys.includes('survival') && v.keys.keys.includes('perf') && v.keys.frozen && v.keys.same);
  const p = v.page;
  await p.fill('#nickname', 'Public');
  await p.click('#play');
  check('public host: the lobby connects', await p.waitForFunction(() => window.koreez.lobby().link === 'connected', null, { timeout: 30000 }).then(() => true, () => false));
  check('public host: over a WebSocket to its own origin', v.sockets.some((u) => u.startsWith(`ws://magictown.test:${port}/socket.io/`)), v.sockets.join(' '));
  await p.click('.lb-card[data-mode="survival"] .lb-card-btn');
  await p.waitForSelector('#lb-create-go', { state: 'visible' });
  await p.click('#lb-create-go');
  await p.waitForFunction(() => window.koreez.lobby().screen === 'room');
  check('public host: no solo-start button (a production server)', await p.evaluate(() => document.getElementById('lb-solo').hidden));
  await p.click('#lb-ready');
  await p.waitForFunction(() => window.koreez.lobby().start.enabled, null, { timeout: 8000 }).catch(() => {});
  await p.click('#lb-start');
  check('public host: Survival starts from the lobby, alone', await p.waitForFunction(() => window.koreez.survival().state?.wave === 1, null, { timeout: 40000 }).then(() => true, () => false));
  check('public host: the server\'s zombies arrive in the town', await p.waitForFunction(() => window.koreez.survival().zombiesTotal > 0, null, { timeout: 15000 }).then(() => true, () => false));
  check('public host: no page errors', v.errors.length === 0, v.errors.slice(0, 3).join(' | '));
  await v.context.close();
}
// This machine.
{
  const v = await visit(LOCAL, 'local');
  check('localhost: the full debugging surface stays for development and tests', PRIVILEGED.every((k) => v.keys.keys.includes(k)) && !v.keys.frozen);
  await v.context.close();
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll page checks passed');
process.exit(failed ? 1 : 0);
