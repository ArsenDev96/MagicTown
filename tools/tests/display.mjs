// Phases 3.16.3–3.16.4: the mobile display. Open the link and play: no install prompts, no
// fullscreen offers or messages; automatic fullscreen inside an existing tap towards play (once,
// silent when refused, never again after the player leaves it); the Settings toggle; the landscape
// viewport (canvas, safe areas, toolbars, rotation); the HUD at the heights a browser with its bars
// leaves; the compact landscape results.
//
//   node tools/tests/display.mjs [baseUrl] [--shots DIR]
//
// baseUrl defaults to http://localhost:5173/ (`npm run dev`; its game server is on :3001). Against a
// production build pass its URL, e.g. http://localhost:3000/ after `npm run build` and
// `SOLO_TESTING=1 npm start`. --shots saves the screenshots (docs/screenshots/phase3/mobile/).
//
// EMULATION, NOT A PHONE: Chrome's device emulation with real touch input through the DevTools
// protocol, and Chrome's safe-area override for a notch. An iPhone is imitated by its user agent
// and a page without the Fullscreen API (as iPhone Safari has none for pages); a Home Screen app by
// forcing navigator.standalone / display-mode. Real Safari, real toolbars and a real notch need a
// physical device (tools/tests/README.md, "Physical-device checklist").
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const base = args[0] ?? 'http://localhost:5173/';
const serverUrl = base.includes(':5173') ? 'http://127.0.0.1:3001' : base;
if (shots) mkdirSync(shots, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const info = (name, extra) => console.log(`INFO  [${section}] ${name}  ${extra}`);
const head = (n) => {
  section = n;
  console.log(`\n--- ${n}`);
};
const errors = [];

const LANDSCAPE = { width: 844, height: 390 }; // iPhone 12–15 class held sideways
const LANDSCAPE_BARS = { width: 844, height: 340 }; // the same with Safari's bars showing
const SMALL_BARS = { width: 667, height: 320 }; // iPhone SE class with the bars
const TINY_BARS = { width: 568, height: 270 }; // the smallest iPhones with the bars
const ANDROID_BARS = { width: 915, height: 360 }; // large Android phone, Chrome's address bar showing
const PORTRAIT = { width: 390, height: 844 };
const PORTRAIT_BARS = { width: 390, height: 664 }; // portrait with Safari's bars
const DESKTOP = { width: 1366, height: 768 };
/** iPhone held sideways: the notch side and the other side are both inset, plus the home indicator. */
const NOTCH_LANDSCAPE = { top: 0, left: 47, right: 47, bottom: 21 };
const NOTCH_PORTRAIT = { top: 47, left: 0, right: 0, bottom: 34 };
const NO_INSETS = { top: 0, left: 0, right: 0, bottom: 0 };
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';

// Page set-ups: a browser without the Fullscreen API (iPhone Safari), one that refuses every request,
// and the Home Screen app (which players can still make on their own).
const NO_FULLSCREEN = () => {
  for (const k of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(Document.prototype, k, { get: () => false, configurable: true });
};
const REFUSING = () => {
  window.__fsCalls = 0;
  Element.prototype.requestFullscreen = function () {
    window.__fsCalls++;
    return Promise.reject(new DOMException('Permissions check failed', 'NotAllowedError'));
  };
};
const IOS_STANDALONE = () => {
  for (const k of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(Document.prototype, k, { get: () => false, configurable: true });
  Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
};
const ANDROID_STANDALONE = () => {
  const mm = window.matchMedia.bind(window);
  window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q)
    ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
    : mm(q));
};

const browsers = [];
async function page(label, { viewport = LANDSCAPE, mobile = true, dpr = 3, ua, init = null } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile, ...(ua ? { userAgent: ua } : {}) });
  const p = await ctx.newPage();
  if (init) await p.addInitScript(init);
  p.label = label;
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`);
  });
  p.cdp = await ctx.newCDPSession(p);
  await load(p);
  return p;
}
async function load(p) {
  await p.goto(base);
  await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await sleep(800); // the loader's fade and the card's opening animation
}
const K = (p, fn, arg) => p.evaluate(fn, arg);
const DS = (p) => p.evaluate(() => window.koreez.display());
const L = (p) => p.evaluate(() => window.koreez.lobby());
const IN = (p) => p.evaluate(() => window.koreez.input());
const waitL = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name), scale: 'css' }); };
const frames = (p, n = 3) => p.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const modesShown = (p) => waitL(p, () => { const l = window.koreez.lobby(); return l.visible && l.screen === 'modes' && l.link === 'connected'; }, null, 15000);

/** Chrome's safe-area override (a notch and a home indicator); false where Chrome lacks it. */
async function setSafeArea(p, insets) {
  try {
    await p.cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    await frames(p, 2);
    return true;
  } catch (e) {
    info('safe-area override unavailable', e.message.slice(0, 80));
    return false;
  }
}
/** The insets the page sees, measured from env() on a probe element. */
const insets = (p) => p.evaluate(() => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.append(d);
  const s = getComputedStyle(d);
  const r = { top: parseFloat(s.paddingTop), right: parseFloat(s.paddingRight), bottom: parseFloat(s.paddingBottom), left: parseFloat(s.paddingLeft) };
  d.remove();
  return r;
});

/**
 * Nothing in the page suggests installing or going fullscreen: no tip, guide, offer, message, or
 * fullscreen button outside Settings; no visible text about the Home Screen or installing.
 */
const suggestions = (p) => p.evaluate(() => {
  const found = [];
  for (const id of ['install-tip', 'install-guide', 'fs-offer', 'display-toast', 'st-install', 'st-standalone', 'lb-fullscreen', 'esc-fullscreen', 'tc-fullscreen']) {
    if (document.getElementById(id)) found.push(`#${id}`);
  }
  const text = document.body.innerText;
  for (const re of [/Home Screen/i, /install/i, /Add to/i, /Play fullscreen/i, /didn.t allow fullscreen/i, /browser bars/i]) {
    if (re.test(text)) found.push(`text ${re}`);
  }
  return found;
});

/**
 * The canvas covers the whole viewport (safe areas included), its drawing buffer matches it at the
 * render scale and the camera's aspect matches it (nothing stretched); the page doesn't scroll.
 */
async function filled(p) {
  const d = await DS(p);
  const { css, buffer, aspect, scale } = d.render;
  const bad = [];
  if (Math.abs(css.w - d.viewport.w) > 1 || Math.abs(css.h - d.viewport.h) > 1) bad.push(`canvas ${css.w}×${css.h} vs viewport ${d.viewport.w}×${d.viewport.h}`);
  if (Math.abs(buffer.w - css.w * scale) > 2 || Math.abs(buffer.h - css.h * scale) > 2) bad.push(`buffer ${buffer.w}×${buffer.h} vs ${css.w}×${css.h} at ${scale}`);
  if (Math.abs(aspect - css.w / css.h) > 0.01) bad.push(`aspect ${aspect.toFixed(3)} vs ${(css.w / css.h).toFixed(3)}`);
  if (Math.abs(buffer.w / buffer.h - css.w / css.h) > 0.01) bad.push('buffer proportions differ from the canvas');
  const s = d.scroll;
  if (s.x || s.y) bad.push(`scrolled ${s.x},${s.y}`);
  if (s.w > s.cw + 1 || s.h > s.ch + 1) bad.push(`page overflows ${s.w}×${s.h} > ${s.cw}×${s.ch}`);
  return { ok: bad.length === 0, bad: bad.join('; '), d };
}

/**
 * Visible interactive elements under `sel` that reach into the safe-area insets or off screen.
 * sides: 'x' checks only left and right (content of a scrolling panel may lie below the fold).
 */
const outsideSafe = (p, sel, inset, sides = 'all') => p.evaluate(({ sel, inset, sides }) => {
  const W = innerWidth, H = innerHeight, bad = [];
  for (const e of document.querySelectorAll(sel)) {
    if (e.hidden || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') continue;
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.left < inset.left - 1 || r.right > W - inset.right + 1 || (sides === 'all' && (r.top < inset.top - 1 || r.bottom > H - inset.bottom + 1))) {
      bad.push(`${e.id || e.className.split(' ')[0]} @${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`);
    }
  }
  return bad;
}, { sel, inset, sides });

/**
 * The game's HUD at the current size: every touch button and HUD panel on screen, and no touch
 * button under a panel (the context button Interact is shown for the measurement, as near a
 * snowman). Returns the problems.
 */
const hudClash = (p) => p.evaluate(() => {
  const vis = (e) => e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none' && +getComputedStyle(e).opacity > 0;
  const interact = document.querySelector('.tc-interact');
  const wasHidden = interact.hidden;
  const label = interact.querySelector('.tc-label');
  const wasLabel = label.textContent;
  interact.hidden = false;
  label.textContent = 'Pat the snowman';
  const W = innerWidth, H = innerHeight, bad = [];
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const name = (e) => e.id || e.className.split(' ').slice(0, 2).join('.');
  const buttons = [...document.querySelectorAll('#touch button')].filter(vis);
  const panels = ['#round-bar', '#kit', '#abilities', '#snowballs', '#scoreboard'].map((s) => document.querySelector(s)).filter(vis);
  for (const e of [...buttons, ...panels]) {
    const r = box(e);
    if (r.l < -1 || r.t < -1 || r.r > W + 1 || r.b > H + 1) bad.push(`${name(e)} off screen`);
  }
  for (const b of buttons) for (const q of panels) {
    const a = box(b), c = box(q);
    if (a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1) bad.push(`${name(b)} under ${name(q)}`);
  }
  for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
    const a = box(buttons[i]), c = box(buttons[j]);
    if (a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1) bad.push(`${name(buttons[i])} on ${name(buttons[j])}`);
  }
  // Layout size (a pressed button's short squeeze animation doesn't count).
  const small = buttons.filter((b) => Math.min(b.offsetWidth, b.offsetHeight) < 44).map(name);
  if (small.length) bad.push(`under 44 px: ${small.join(',')}`);
  interact.hidden = wasHidden;
  label.textContent = wasLabel;
  return bad;
});

/** The listed elements are visible inside the viewport; no panel overflows sideways. */
const fits = (p, sels) => p.evaluate((sels) => {
  const vw = innerWidth, vh = innerHeight, bad = [];
  if (document.documentElement.scrollWidth > vw + 1) bad.push(`page ${document.documentElement.scrollWidth}>${vw}`);
  for (const s of sels) {
    const e = document.querySelector(s);
    if (!e || e.hidden || !e.getClientRects().length) { bad.push(`${s} hidden`); continue; }
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1 || r.width < 1) bad.push(`${s} @${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  for (const e of document.querySelectorAll('.rs-card, .st-card, .cz-entry, .lb-bar')) {
    if (e.getClientRects().length && e.scrollWidth > e.clientWidth + 2) bad.push(`${e.className.split(' ')[0]} overflows ${e.scrollWidth}>${e.clientWidth}`);
  }
  return bad;
}, sels);
const minTarget = (p, sel) => p.evaluate((sel) => Math.min(...[...document.querySelectorAll(sel)].filter((e) => !e.hidden && e.getClientRects().length).map((e) => e.getBoundingClientRect().height)), sel);

/** Real touches through the DevTools protocol (as in mobile.mjs). */
function fingers(p) {
  const pts = new Map();
  const send = (type) => p.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts].map(([id, q]) => ({ x: q.x, y: q.y, id, radiusX: 6, radiusY: 6, force: 1 })) });
  return {
    async down(id, x, y) { pts.set(id, { x, y }); await send('touchStart'); },
    async move(id, x, y, steps = 5) {
      const a = { ...pts.get(id) };
      for (let i = 1; i <= steps; i++) {
        pts.set(id, { x: a.x + ((x - a.x) * i) / steps, y: a.y + ((y - a.y) * i) / steps });
        await send('touchMove');
        await sleep(16);
      }
    },
    async up(id) {
      pts.delete(id);
      if (pts.size) await send('touchMove');
      else await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
}
/** The joystick (a thumb low on the left) moves the player. */
async function joystickMoves(p, id, x = 150, y = null) {
  const F = fingers(p);
  const h = await K(p, () => innerHeight);
  const y0 = y ?? h - 100;
  const p0 = await K(p, () => window.koreez.player().position);
  await F.down(id, x, y0);
  await F.move(id, x, y0 - 60);
  await sleep(450);
  const p1 = await K(p, () => window.koreez.player().position);
  await F.up(id);
  return Math.hypot(p1.x - p0.x, p1.z - p0.z);
}

/** A lobby client without a browser (joins by code, readies up, reports its world as loaded). */
const bots = [];
function bot(name) {
  return new Promise((resolve, reject) => {
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'dt' + Math.random().toString(36).slice(2, 12) } });
    const c = { s, room: null, req: (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false })) };
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', () => { if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    bots.push(c);
  });
}

// =============================================================================================
head('1 optional browser metadata: manifest, icons, iOS tags (kept, never advertised)');
const P = await page('android', { ua: ANDROID_UA });
{
  const m = await K(P, () => {
    const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.getAttribute('content') ?? null;
    return {
      viewport: meta('viewport'),
      theme: meta('theme-color'),
      appleCapable: meta('apple-mobile-web-app-capable'),
      appleTitle: meta('apple-mobile-web-app-title'),
      statusBar: meta('apple-mobile-web-app-status-bar-style'),
      manifest: document.querySelector('link[rel="manifest"]')?.href ?? null,
      touchIcon: document.querySelector('link[rel="apple-touch-icon"]')?.href ?? null,
    };
  });
  check('viewport: device width, viewport-fit=cover', /width=device-width/.test(m.viewport) && /viewport-fit=cover/.test(m.viewport), m.viewport);
  check('theme colour and iOS web-app tags', m.theme === '#2a2140' && m.appleCapable === 'yes' && !!m.appleTitle && m.statusBar === 'black-translucent', JSON.stringify(m));
  const man = await K(P, async (url) => {
    const r = await fetch(url);
    return { status: r.status, type: r.headers.get('content-type'), json: await r.json() };
  }, m.manifest);
  const j = man.json;
  check('manifest served as JSON', man.status === 200 && /json/.test(man.type ?? ''), `${man.status} ${man.type}`);
  check('manifest: name, short name (≤ 12), standalone, start URL and scope', j.name === 'Aliens vs. Zombies' && j.short_name && j.short_name.length <= 12 && j.display === 'standalone' && !!j.start_url && !!j.scope, JSON.stringify({ name: j.name, short: j.short_name, display: j.display }));
  check('manifest: theme and background colours', /^#[0-9a-f]{6}$/i.test(j.theme_color) && /^#[0-9a-f]{6}$/i.test(j.background_color));
  const icons = await K(P, async ({ url, list, touch }) => {
    const size = async (src) => {
      const r = await fetch(src);
      const bmp = await createImageBitmap(await r.blob());
      return { src: src.replace(/^.*\//, ''), status: r.status, type: r.headers.get('content-type'), w: bmp.width, h: bmp.height };
    };
    const out = [];
    for (const i of list) out.push({ ...(await size(new URL(i.src, url).href)), sizes: i.sizes, purpose: i.purpose });
    return { icons: out, touch: await size(touch) };
  }, { url: m.manifest, list: j.icons, touch: m.touchIcon });
  const has = (px, purpose) => icons.icons.some((i) => i.status === 200 && i.type === 'image/png' && i.w === px && i.h === px && i.sizes === `${px}x${px}` && i.purpose === purpose);
  check('192 px and 512 px icons (PNG, real sizes)', has(192, 'any') && has(512, 'any'), JSON.stringify(icons.icons.map((i) => `${i.src}:${i.w}×${i.h}:${i.purpose}`)));
  check('a maskable 512 px icon', has(512, 'maskable'));
  check('Apple touch icon: 180×180 PNG', icons.touch.status === 200 && icons.touch.w === 180 && icons.touch.h === 180 && icons.touch.type === 'image/png', JSON.stringify(icons.touch));
  check('no service worker registered (none needed)', await K(P, async () => !navigator.serviceWorker || (await navigator.serviceWorker.getRegistrations()).length === 0));
  // Chrome's own install banner (mini-infobar) would advertise installation: the page cancels it.
  const banner = await K(P, () => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    window.dispatchEvent(e);
    return { prevented: e.defaultPrevented, counted: window.koreez.display().installBannersSuppressed };
  });
  check('the browser’s install banner is suppressed (its menu still has Install)', banner.prevented && banner.counted === 1, JSON.stringify(banner));
}

// =============================================================================================
head('2 open and play: nothing to install, nothing to confirm');
{
  const d = await DS(P);
  check('phone with the Fullscreen API, in a browser tab', d.fullscreenSupported && !d.standalone, JSON.stringify({ fs: d.fullscreenSupported, sa: d.standalone }));
  check('automatic fullscreen ready, but nothing happens on its own', d.auto === 'ready' && !d.fullscreen && d.autoResults.length === 0, JSON.stringify({ auto: d.auto, fs: d.fullscreen, r: d.autoResults }));
  const s = await suggestions(P);
  check('entry card: no install tip, guide, offer or message', s.length === 0, s.join());
  check('the entry card is just the nickname, Play and Settings', (await fits(P, ['#nickname', '#play', '#welcome-settings'])).length === 0, (await fits(P, ['#nickname', '#play', '#welcome-settings'])).join());
  await K(P, () => window.koreez.openSettings());
  await waitL(P, () => window.koreez.input().settings);
  const st = await K(P, () => ({ fs: !!document.getElementById('st-fullscreen')?.getClientRects().length, label: document.getElementById('st-fullscreen')?.textContent.trim() }));
  check('Settings keeps an optional Fullscreen toggle', st.fs && /Fullscreen/.test(st.label), JSON.stringify(st));
  check('Settings: no Add to Home Screen, no install text', (await suggestions(P)).length === 0, (await suggestions(P)).join());
  await P.tap('#st-close');
  await waitL(P, () => !window.koreez.input().settings);
  check('opening and closing Settings asked for nothing', (await DS(P)).autoResults.length === 0 && !(await DS(P)).fullscreen);
  // An invalid nickname: Play doesn't start, so no fullscreen either.
  await P.fill('#nickname', ' ');
  await P.tap('#play');
  await sleep(400);
  const bad = await DS(P);
  check('Play with an invalid nickname: no fullscreen, still ready for a real start', !bad.fullscreen && bad.auto === 'ready' && bad.autoResults.length === 0, JSON.stringify({ auto: bad.auto, r: bad.autoResults }));
  await P.fill('#nickname', 'Pocket');
  await sleep(200);
  await shot(P, '12-entry-landscape.png');
}

// =============================================================================================
head('3 the viewport: the canvas fills it, nothing scrolls');
{
  const f = await filled(P);
  check('landscape phone: canvas = viewport, buffer and camera match', f.ok, f.bad || `${f.d.render.css.w}×${f.d.render.css.h} buffer ${f.d.render.buffer.w}×${f.d.render.buffer.h}`);
  const bg = await K(P, () => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor]);
  check('the page behind the game is dark, not light blue', bg.every((c) => c === 'rgb(31, 25, 52)'), bg.join());
  check('the canvas is sized by CSS (no fixed inline size)', await K(P, () => { const c = document.querySelector('.scene-canvas'); return !c.style.width && !c.style.height && getComputedStyle(c).position === 'absolute'; }));
  check('page height follows the dynamic viewport (dvh)', await K(P, () => CSS.supports('height: 100dvh') && Math.abs(document.body.getBoundingClientRect().height - innerHeight) <= 1));
  check('no scroll tricks: the page never scrolls to hide the bars', await K(P, () => scrollY === 0 && getComputedStyle(document.documentElement).overflow !== 'scroll'));
}

// =============================================================================================
head('4 safe areas (emulated notch, landscape) and Play → automatic fullscreen');
let notch = false;
{
  notch = await setSafeArea(P, NOTCH_LANDSCAPE);
  const s = await insets(P);
  info('insets the page sees', JSON.stringify(s));
  notch = notch && s.left === 47 && s.right === 47 && s.bottom === 21;
  check('the notch insets reach the page (env())', notch, JSON.stringify(s));
  const f = await filled(P);
  check('the game still fills the whole screen, behind the notch and the home bar', f.ok, f.bad);
  const bad = await outsideSafe(P, '#cz-entry-step button, #cz-entry-step input', s);
  check('entry: every control clear of the notch and the home bar', bad.length === 0, bad.join());
  await P.fill('#nickname', 'Pocket');
  const before = await K(P, () => window.koreez.lobby().visible);
  await P.tap('#play');
  check('the same Play tap goes fullscreen', await waitL(P, () => window.koreez.display().fullscreen, null, 4000), JSON.stringify((await DS(P)).autoResults));
  check('…and straight on to the game modes (no extra screen or button)', !before && (await modesShown(P)));
  await waitL(P, () => window.koreez.display().buttons.every((b) => b.pressed === 'true'), null, 2000); // fullscreenchange comes a frame later
  const d = await DS(P);
  check('one automatic request, entered; buttons say Exit fullscreen', d.autoResults.join() === 'entered' && d.auto === 'tried' && d.buttons.every((b) => b.pressed === 'true'), JSON.stringify({ r: d.autoResults, auto: d.auto, b: d.buttons }));
  const ff = await filled(P);
  check('fullscreen: the canvas fills the screen, buffer and camera match', ff.ok, ff.bad);
  const lb = await outsideSafe(P, '.lb-bar button, .lb-card-btn, #lb-to-join', s);
  check('modes: controls clear of the safe areas', lb.length === 0, lb.join());
  check('lobby bar: no fullscreen button (Settings has it)', await K(P, () => !document.getElementById('lb-fullscreen')));
  await P.tap('.lb-card[data-mode="aliens-vs-zombies"] .lb-card-btn');
  await P.tap('#lb-create-go');
  check('AvZ room created', await waitL(P, () => window.koreez.lobby().screen === 'room'));
  check('Create room asked for nothing more (already fullscreen)', (await DS(P)).autoResults.length === 1);
  await shot(P, '13-room-notch-landscape.png');
  const rb = [...await outsideSafe(P, '#lb-room button', s, 'x'), ...await outsideSafe(P, '.lb-room-foot button, .lb-bar button', s)];
  check('room: controls clear of the notch sides; Ready and Leave above the home bar', rb.length === 0, rb.join());
}

// =============================================================================================
head('5 the player leaves fullscreen: never asked again');
let code = '';
{
  // Android's back gesture / Esc.
  await K(P, () => document.exitFullscreen());
  check('leaving fullscreen is noticed', await waitL(P, () => !window.koreez.display().fullscreen, null, 4000));
  check('automatic fullscreen is off for this tab', await waitL(P, () => window.koreez.display().auto === 'off', null, 2000) && (await K(P, () => sessionStorage.getItem('avz.autoFullscreen.v1'))) === 'off');
  code = (await L(P)).room.code;
  // Seven more players (lobby clients, a full room of 8) so the scoreboard and the results are full.
  for (let i = 1; i <= 7; i++) {
    const c = await bot(`Bot ${i}`);
    const r = await c.req('room:join', code);
    if (r.ok) await c.req('room:ready', true);
  }
  check('seven more players joined and are ready', await waitL(P, () => window.koreez.lobby().room.members.length === 8 && window.koreez.lobby().room.members.filter((m) => !m.host).every((m) => m.ready), null, 8000));
  await P.tap('#lb-ready');
  await waitL(P, () => !document.getElementById('lb-start').hidden && !document.getElementById('lb-start').disabled);
  await P.tap('#lb-start');
  check('the round starts on the phone', await waitL(P, () => window.koreez.round().controller && window.koreez.input().shown, null, 20000));
  const d = await DS(P);
  check('Ready and Start (taps towards play) did not ask again', !d.fullscreen && d.autoResults.length === 1, JSON.stringify(d.autoResults));
  const sg = await suggestions(P);
  check('in the game: no offer, no message, no fullscreen button', sg.length === 0, sg.join());
  const s = await insets(P);
  const bad = await outsideSafe(P, '#touch button, #round-bar', s);
  check('touch controls and the round bar are clear of the safe areas', bad.length === 0, bad.join());
  const clash = await hudClash(P);
  check('HUD: no button under a panel, all on screen, all ≥ 44 px', clash.length === 0, clash.join());
  await shot(P, '14-game-landscape.png');
}

// =============================================================================================
head('6 Settings: fullscreen by hand, the game carries on');
{
  await K(P, () => { window.__noReload = 1; });
  const state = () => K(P, () => ({ code: window.koreez.lobby().room?.code, you: window.koreez.net().you?.id, status: window.koreez.net().status, playing: window.koreez.lobby().playing }));
  const before = await state();
  await K(P, () => window.koreez.openSettings());
  await waitL(P, () => window.koreez.input().settings);
  await P.tap('#st-fullscreen');
  check('Settings → Fullscreen enters it', await waitL(P, () => window.koreez.display().fullscreen, null, 4000), JSON.stringify((await DS(P)).results));
  check('the toggle says Exit fullscreen', await K(P, () => document.getElementById('st-fullscreen').getAttribute('aria-pressed') === 'true' && /Exit/.test(document.getElementById('st-fullscreen').textContent)));
  await P.tap('#st-close');
  await waitL(P, () => !window.koreez.input().settings);
  const after = await state();
  check('same room, same player, still connected and playing (no reload)', JSON.stringify(before) === JSON.stringify(after) && after.playing && (await K(P, () => window.__noReload === 1)), JSON.stringify(after));
  const f = await filled(P);
  check('the canvas fills the screen, buffer and camera match', f.ok, f.bad);
  const moved = await joystickMoves(P, 1);
  check('the joystick drives the player in fullscreen', moved > 0.5, `${moved.toFixed(2)} m`);
  // Leaving another way (Esc, Android's back) with a finger down ends the touch.
  const F = fingers(P);
  await F.down(2, 150, 260);
  await F.move(2, 150, 210);
  await K(P, () => document.exitFullscreen());
  check('leaving fullscreen is noticed', await waitL(P, () => !window.koreez.display().fullscreen, null, 4000));
  await waitL(P, () => window.koreez.input().touches.length === 0, null, 1500); // fullscreenchange comes a frame later
  const t = await IN(P);
  check('…and ends every touch: no stuck joystick', t.touches.length === 0 && t.stick.x === 0 && t.stick.y === 0, JSON.stringify({ touches: t.touches, stick: t.stick }));
  await F.up(2);
  const y0 = await K(P, () => window.koreez.input().camera.yaw);
  await F.down(3, 560, 200);
  await F.move(3, 680, 200);
  await F.up(3);
  await sleep(150);
  check('camera drag works after the change', Math.abs((await K(P, () => window.koreez.input().camera.yaw)) - y0) > 0.05);
  check('no automatic request in all this', (await DS(P)).autoResults.length === 1 && (await DS(P)).auto === 'off');
  // A refusal (a policy, the browser said no) is silent and changes nothing.
  await K(P, () => {
    window.__rf = Element.prototype.requestFullscreen;
    Element.prototype.requestFullscreen = () => Promise.reject(new DOMException('Permissions check failed', 'NotAllowedError'));
  });
  await K(P, () => window.koreez.openSettings());
  await waitL(P, () => window.koreez.input().settings);
  await P.tap('#st-fullscreen');
  await waitL(P, () => window.koreez.display().results.at(-1) === 'denied', null, 3000);
  const d = await DS(P);
  check('refused: recorded, not fullscreen, the toggle unchanged', d.results.at(-1) === 'denied' && !d.fullscreen && d.buttons.every((b) => b.pressed === 'false'), JSON.stringify(d.results));
  check('…and nothing is said about it', (await suggestions(P)).length === 0, (await suggestions(P)).join());
  await K(P, () => { Element.prototype.requestFullscreen = window.__rf; });
  await P.tap('#st-close');
  await waitL(P, () => !window.koreez.input().settings);
  check('the game carries on (same room, controls up)', await waitL(P, (c) => window.koreez.lobby().room?.code === c && window.koreez.round().controller && window.koreez.input().shown, code, 3000));
}

// =============================================================================================
head('7 the HUD with the browser’s bars: every height');
{
  const sizes = [
    ['portrait', PORTRAIT, NOTCH_PORTRAIT],
    ['portrait, bars shown', PORTRAIT_BARS, NOTCH_PORTRAIT],
    ['landscape', LANDSCAPE, NOTCH_LANDSCAPE],
    ['landscape, bars shown', LANDSCAPE_BARS, NOTCH_LANDSCAPE],
    ['Android landscape, address bar', ANDROID_BARS, NO_INSETS],
    ['small landscape with bars', SMALL_BARS, NO_INSETS],
    ['tiny landscape with bars', TINY_BARS, NO_INSETS],
    ['landscape again', LANDSCAPE, NOTCH_LANDSCAPE],
  ];
  for (const [name, vp, inset] of sizes) {
    const r0 = (await DS(P)).render.resizes;
    if (notch) await setSafeArea(P, inset);
    await P.setViewportSize(vp);
    await frames(P, 2);
    const f = await filled(P);
    check(`${name} ${vp.width}×${vp.height}: canvas fills it, buffer and aspect follow`, f.ok && f.d.render.resizes > r0, f.bad || `aspect ${f.d.render.aspect.toFixed(3)}`);
    const s = notch ? inset : NO_INSETS;
    const bad = await outsideSafe(P, '#touch button, #round-bar', s);
    const clash = await hudClash(P);
    check(`${name}: controls inside the safe area, nothing under a panel, all ≥ 44 px`, bad.length === 0 && clash.length === 0, [...bad, ...clash].join());
    // The scoreboard, open, with eight players.
    await P.tap('#touch .tc-board');
    await waitL(P, () => !document.getElementById('scoreboard').hidden, null, 2000);
    const sb = await K(P, () => {
      const e = document.getElementById('scoreboard');
      const r = e.getBoundingClientRect();
      const h = document.getElementById('rotate-hint');
      const hint = !h || h.hidden || !h.getClientRects().length || getComputedStyle(h).visibility === 'hidden';
      return { l: r.left, t: r.top, r: r.right, b: r.bottom, sh: e.scrollHeight, ch: e.clientHeight, pe: getComputedStyle(e).pointerEvents, hint, vw: innerWidth, vh: innerHeight };
    });
    const sbClash = await hudClash(P);
    const inView = sb.l >= -1 && sb.t >= -1 && sb.r <= sb.vw + 1 && sb.b <= sb.vh + 1;
    if (vp === TINY_BARS) {
      // Under 300 px the room of 8 can't fit whole; the top rows show (no supported iPhone is this short).
      check(`${name}: scoreboard on screen and over no button`, inView && sbClash.length === 0 && sb.pe === 'none', JSON.stringify({ ...sb, clash: sbClash }));
      info('tiny: scoreboard rows clipped', `${sb.sh - sb.ch} px`);
    } else {
      check(`${name}: scoreboard of 8 on screen, all rows without scrolling, over no button and no hint`, inView && sb.sh <= sb.ch + 1 && sbClash.length === 0 && sb.pe === 'none' && sb.hint, JSON.stringify({ ...sb, clash: sbClash }));
    }
    if (shots && name === 'small landscape with bars') await shot(P, '15-scoreboard-small-bars.png');
    if (shots && name === 'portrait, bars shown') await shot(P, '15-game-portrait-bars.png');
    await P.tap('#touch .tc-board');
    await waitL(P, () => document.getElementById('scoreboard').hidden, null, 2000);
  }
  if (shots) {
    await P.setViewportSize(SMALL_BARS);
    await frames(P, 2);
    await sleep(200);
    await shot(P, '14-game-small-bars.png');
    await P.setViewportSize(LANDSCAPE);
    await frames(P, 2);
  }
  await sleep(300);
  const moved = await joystickMoves(P, 4);
  check('after all that the joystick still drives the player', moved > 0.4, `${moved.toFixed(2)} m`);
  check('same room and game throughout', await K(P, (c) => window.koreez.lobby().room?.code === c && window.koreez.round().controller, code));
  const strips = await K(P, () => { const c = document.querySelector('.scene-canvas').getBoundingClientRect(); return c.left === 0 && c.top === 0 && Math.abs(c.right - innerWidth) <= 1 && Math.abs(c.bottom - innerHeight) <= 1; });
  check('no empty strip beside the canvas', strips);
}

// =============================================================================================
head('8 compact landscape results');
{
  await P.setViewportSize(LANDSCAPE_BARS);
  if (notch) await setSafeArea(P, NOTCH_LANDSCAPE);
  await frames(P, 2);
  await P.tap('#touch .tc-pause');
  await waitL(P, () => window.koreez.lobby().menu);
  check('pause menu: no fullscreen button (Settings has it)', await K(P, () => !document.getElementById('esc-fullscreen')));
  await P.tap('#esc-end-round');
  check('the round ends: results', await waitL(P, () => window.koreez.round().results && !window.koreez.input().shown, null, 8000));
  await sleep(1200);
  const layout = async () => K(P, () => {
    const q = (s) => document.querySelector(s);
    const r = (s) => { const e = q(s); if (!e || e.hidden || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, h: b.height }; };
    const board = q('#rs-board');
    const rows = [...board.querySelectorAll('.rs-row')];
    return {
      vw: innerWidth, vh: innerHeight,
      title: r('#rs-title'), teams: r('#rs-teams'), you: r('#rs-you'), head: r('.rs-head'), board: r('#rs-board'),
      actions: ['#rs-leave', '#rs-lobby', '#rs-again'].map(r),
      rows: rows.length,
      rowHeights: rows.map((x) => Math.round(x.getBoundingClientRect().height)),
      boardScroll: { sh: board.scrollHeight, ch: board.clientHeight, overflow: getComputedStyle(board).overflowY },
      cardScroll: { sh: q('.rs-card').scrollHeight, ch: q('.rs-card').clientHeight },
      headScroll: { sh: q('.rs-head').scrollHeight, ch: q('.rs-head').clientHeight },
    };
  });
  const inView = (x, l) => x && x.t >= -1 && x.l >= -1 && x.b <= l.vh + 1 && x.r <= l.vw + 1;
  let l = await layout();
  check('eight players on the leaderboard', l.rows === 8, String(l.rows));
  check('title, team scores and your line visible', inView(l.title, l) && inView(l.teams, l) && inView(l.you, l), JSON.stringify({ t: l.title, teams: l.teams, you: l.you }));
  check('Leave Room, Return to Lobby and Play Again in view', l.actions.every((a) => inView(a, l)), JSON.stringify(l.actions));
  check('buttons ≥ 44 px', (await minTarget(P, '.rs-actions button')) >= 44);
  check('header and leaderboard side by side', l.head && l.board && l.board.l >= l.head.r - 1, JSON.stringify({ head: l.head, board: l.board }));
  check('the leaderboard scrolls on its own (the card doesn’t)', l.boardScroll.overflow === 'auto' && l.boardScroll.sh > l.boardScroll.ch && l.cardScroll.sh <= l.cardScroll.ch + 1, JSON.stringify({ board: l.boardScroll, card: l.cardScroll }));
  check('rows are never squashed', l.rowHeights.every((h) => h >= 34), l.rowHeights.join());
  check('the left column fits without scrolling', l.headScroll.sh <= l.headScroll.ch + 1, JSON.stringify(l.headScroll));
  check('at least three rows visible at once', l.board.h >= 3 * 36, `${Math.round(l.board.h)} px`);
  const reach = await K(P, async () => {
    const b = document.getElementById('rs-board');
    b.scrollTop = b.scrollHeight;
    await new Promise((r) => setTimeout(r, 250));
    const last = [...b.querySelectorAll('.rs-row')].at(-1).getBoundingClientRect(), box = b.getBoundingClientRect();
    const res = { last: last.bottom, box: box.bottom, top: last.top, boxTop: box.top };
    b.scrollTop = 0;
    return res;
  });
  check('scrolled to the end, the last row shows whole', reach.last <= reach.box + 1 && reach.top >= reach.boxTop - 1, JSON.stringify(reach));
  const s = notch ? NOTCH_LANDSCAPE : NO_INSETS;
  const bad = await outsideSafe(P, '.rs-actions button', s);
  check('results buttons clear of the notch and the home bar', bad.length === 0, bad.join());
  await shot(P, '16-results-compact-landscape.png');
  for (const [name, vp] of [['small landscape with bars', SMALL_BARS], ['tiny landscape with bars', TINY_BARS], ['landscape', LANDSCAPE], ['Android landscape, address bar', ANDROID_BARS]]) {
    if (notch) await setSafeArea(P, NO_INSETS);
    await P.setViewportSize(vp);
    await frames(P, 2);
    l = await layout();
    const ok = inView(l.title, l) && inView(l.teams, l) && inView(l.you, l) && l.actions.every((a) => inView(a, l)) && l.rowHeights.every((h) => h >= 34) && l.cardScroll.sh <= l.cardScroll.ch + 1 && l.headScroll.sh <= l.headScroll.ch + 1;
    check(`${name} ${vp.width}×${vp.height}: title, teams, your line and buttons in view, nothing clipped`, ok, JSON.stringify({ title: l.title, actions: l.actions.map((a) => a && Math.round(a.b)), card: l.cardScroll, head: l.headScroll }));
  }
  if (shots) {
    await P.setViewportSize(SMALL_BARS);
    await frames(P, 2);
    await shot(P, '16-results-compact-small.png');
  }
  if (notch) await setSafeArea(P, NOTCH_PORTRAIT);
  await P.setViewportSize(PORTRAIT_BARS);
  await frames(P, 2);
  l = await layout();
  check('portrait with bars: the single-column results still fit', inView(l.title, l) && l.actions.every((a) => inView(a, l)) && (await K(P, () => getComputedStyle(document.querySelector('.rs-main')).display)) === 'contents', JSON.stringify(l.actions));
  if (notch) await setSafeArea(P, NOTCH_LANDSCAPE);
  await P.setViewportSize(LANDSCAPE);
  await frames(P, 2);
  const again = await K(P, () => ({ disabled: document.getElementById('rs-again').disabled, host: window.koreez.lobby().room?.you?.host ?? null }));
  await P.tap('#rs-again');
  const started = await waitL(P, () => window.koreez.round().controller && window.koreez.input().shown && !window.koreez.round().results, null, 20000);
  const dd = await DS(P);
  check('Play Again (a tap towards play) starts a rematch without asking for fullscreen again', started && dd.autoResults.length === 1 && !dd.fullscreen, JSON.stringify({ again, started, r: dd.autoResults, fs: dd.fullscreen, menu: await K(P, () => window.koreez.lobby().menu) }));
  check('the pause menu used to end round 1 doesn’t come back over the rematch', !(await K(P, () => window.koreez.lobby().menu)));
  check('same room', await K(P, (c) => window.koreez.lobby().room?.code === c, code));
}

// =============================================================================================
head('9 the browser refuses: silent, once');
{
  const R = await page('refusing', { ua: ANDROID_UA, init: REFUSING });
  check('a phone with the API, automatic fullscreen ready', (await DS(R)).auto === 'ready');
  await R.fill('#nickname', 'Refused');
  await R.tap('#play');
  check('Play still leads straight to the game modes', await modesShown(R));
  await waitL(R, () => window.koreez.display().autoResults.length === 1, null, 3000);
  let d = await DS(R);
  check('one request, refused: not fullscreen, automatic fullscreen off', (await K(R, () => window.__fsCalls)) === 1 && d.autoResults.join() === 'denied' && !d.fullscreen && d.auto === 'off', JSON.stringify({ calls: await K(R, () => window.__fsCalls), r: d.autoResults, auto: d.auto }));
  check('nothing is said about it', (await suggestions(R)).length === 0, (await suggestions(R)).join());
  await R.tap('.lb-card[data-mode="free-for-all"] .lb-card-btn');
  await R.tap('#lb-create-go');
  await waitL(R, () => window.koreez.lobby().screen === 'room');
  await R.tap('#lb-ready');
  await sleep(300);
  check('later taps towards play (Create room, Ready) don’t ask again', (await K(R, () => window.__fsCalls)) === 1);
  await load(R);
  d = await DS(R);
  check('after a reload in the same tab: still off', d.auto === 'off', d.auto);
  await R.fill('#nickname', 'Refused');
  await R.tap('#play');
  await modesShown(R);
  check('…and Play asks for nothing', (await K(R, () => window.__fsCalls)) === 0 && (await DS(R)).autoResults.length === 0);
}

// =============================================================================================
head('10 iPhone-like browser (no Fullscreen API): the bars stay, the game fits');
{
  const I = await page('iphone', { ua: IPHONE_UA, init: NO_FULLSCREEN, viewport: LANDSCAPE_BARS });
  let d = await DS(I);
  check('no fullscreen here: automatic fullscreen never, no toggle anywhere', !d.fullscreenSupported && d.auto === 'never' && d.buttons.every((b) => !b.shown) && (await K(I, () => !document.getElementById('st-fullscreen'))), JSON.stringify({ fs: d.fullscreenSupported, auto: d.auto }));
  check('nothing to install, no explanation', (await suggestions(I)).length === 0, (await suggestions(I)).join());
  await K(I, () => window.koreez.openSettings());
  await waitL(I, () => window.koreez.input().settings);
  check('Settings: nothing about fullscreen or the Home Screen', (await suggestions(I)).length === 0 && (await K(I, () => !/fullscreen/i.test(document.getElementById('settings').innerText))));
  await I.tap('#st-close');
  await I.fill('#nickname', 'Safari');
  await I.tap('#play');
  check('Play leads straight to the game modes', await modesShown(I));
  d = await DS(I);
  check('no fullscreen attempt', d.autoResults.length === 0 && !d.fullscreen);
  const f = await filled(I);
  check('the canvas fills the viewport left by the bars', f.ok, f.bad);
  await I.tap('.lb-card[data-mode="free-for-all"] .lb-card-btn');
  await I.tap('#lb-create-go');
  await waitL(I, () => window.koreez.lobby().screen === 'room');
  await waitL(I, () => !document.getElementById('lb-solo').hidden, null, 3000);
  if (await K(I, () => !document.getElementById('lb-solo').hidden)) {
    await I.tap('#lb-solo');
    check('a solo game starts with the bars showing', await waitL(I, () => window.koreez.round().controller && window.koreez.input().shown, null, 20000));
    const clash = await hudClash(I);
    check('HUD at 844×340: nothing under a panel, all ≥ 44 px', clash.length === 0, clash.join());
    // The toolbar collapses (Safari's bars slide away on scroll elsewhere) and expands again.
    for (const vp of [LANDSCAPE, LANDSCAPE_BARS]) {
      await I.setViewportSize(vp);
      await frames(I, 2);
      const g = await filled(I);
      check(`toolbar ${vp.height === LANDSCAPE.height ? 'collapsed' : 'expanded'} (${vp.width}×${vp.height}): canvas, buffer and camera follow`, g.ok, g.bad);
    }
    const moved = await joystickMoves(I, 1);
    check('the joystick drives the player', moved > 0.4, `${moved.toFixed(2)} m`);
    await shot(I, '17-game-iphone-bars.png');
  } else {
    info('solo start unavailable (SOLO_TESTING off)', 'game checks skipped on this page');
  }
}

// =============================================================================================
head('11 running as a Home Screen app (a player can still make one)');
{
  const S = await page('ios-standalone', { ua: IPHONE_UA, init: IOS_STANDALONE });
  let d = await DS(S);
  check('iOS Home Screen app detected (navigator.standalone)', d.standalone && (await K(S, () => document.documentElement.classList.contains('standalone'))));
  check('no suggestions, no automatic fullscreen', (await suggestions(S)).length === 0 && d.auto === 'never');
  const A = await page('android-standalone', { ua: ANDROID_UA, init: ANDROID_STANDALONE });
  d = await DS(A);
  check('installed Android app detected (display-mode: standalone)', d.standalone && d.auto === 'never');
  await A.fill('#nickname', 'Installed');
  await A.tap('#play');
  await modesShown(A);
  check('Play: no automatic fullscreen in the installed app', (await DS(A)).autoResults.length === 0 && !(await DS(A)).fullscreen);
  await K(A, () => window.koreez.openSettings());
  await waitL(A, () => window.koreez.input().settings);
  check('…the Settings toggle is still there (it hides the system bars)', await K(A, () => !!document.getElementById('st-fullscreen')?.getClientRects().length));
}

// =============================================================================================
head('12 desktop is unchanged');
{
  const W = await page('desktop', { viewport: DESKTOP, mobile: false, dpr: 1 });
  let d = await DS(W);
  check('desktop: not standalone, no automatic fullscreen', !d.standalone && d.auto === 'never');
  check('desktop: no suggestions', (await suggestions(W)).length === 0, (await suggestions(W)).join());
  const f = await filled(W);
  check('desktop: canvas fills the window, buffer and camera match', f.ok, f.bad);
  await W.fill('#nickname', 'Desk');
  await W.click('#play');
  await modesShown(W);
  d = await DS(W);
  check('desktop: Play goes on without fullscreen', d.autoResults.length === 0 && !d.fullscreen);
  check('desktop results keep the single column (wrappers are display: contents)', await K(W, () => getComputedStyle(document.querySelector('.rs-main')).display === 'contents' && getComputedStyle(document.querySelector('.rs-head')).display === 'contents'));
  await W.setViewportSize({ width: 1024, height: 640 });
  await frames(W, 2);
  const f2 = await filled(W);
  check('desktop window resize: canvas and camera follow', f2.ok, f2.bad);
}

// =============================================================================================
head('errors');
check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));

for (const c of bots) c.s.disconnect();
for (const b of browsers) await b.close().catch(() => {});
console.log(`\n${failed ? `${failed} FAILED` : 'ALL PASSED'}`);
process.exit(failed ? 1 : 0);
