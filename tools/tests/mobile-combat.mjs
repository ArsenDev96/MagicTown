// Phase 3.21.7A: landscape phone combat review. Real taps on an emulated phone held sideways, against real opponents, in Free-for-All,
// Aliens vs. Zombies and Survival. For every scenario it measures
//   - the permanent informational HUD (text, bars, panels) as a share of the screen, the touch controls as a second share, and the two
//     together, from the union of the elements' boxes (overlaps counted once);
//   - how much of the middle of the screen (where you and your foes are) the HUD takes;
//   - whether any informational HUD element could catch a finger (pointer-events) or sits where a camera gesture starts;
//   - the usual: buttons at least 44 px and on screen, no scroll or zoom, HUD pieces on screen and clear of the notch.
// With --shots DIR it saves a full-screen screenshot of each scenario. Look at them: boxes cannot say whether it is readable.
//
//   node tools/tests/mobile-combat.mjs [serverUrl=http://localhost:3380/] [--shots DIR] [--only 667x320,844x340n] [--modes ffa,avz,survival]
//                                      [--bossUrl http://localhost:3381/]
//
// Servers (production build, `npm run build` first): see tools/tests/README.md, "Phase 3.21.7A".
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { measure, MIDDLE } from './hud-coverage.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const only = opt('--only')?.split(',') ?? null;
const modes = opt('--modes')?.split(',') ?? ['ffa', 'avz', 'survival'];
const jsonOut = opt('--json');
const bossUrlArg = opt('--bossUrl');
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3380/').replace(/\/?$/, '/');
const bossBase = bossUrlArg ? bossUrlArg.replace(/\/?$/, '/') : null;
if (shots) mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SIZES = [
  { tag: '667x320', w: 667, h: 320, dpr: 2 },
  { tag: '667x375', w: 667, h: 375, dpr: 2 },
  { tag: '844x340n', w: 844, h: 340, dpr: 3, inset: { l: 47, r: 47, b: 21 } },
  { tag: '844x390n', w: 844, h: 390, dpr: 3, inset: { l: 47, r: 47, b: 21 } },
  { tag: '852x393n', w: 852, h: 393, dpr: 3, inset: { l: 59, r: 59, b: 21 } },
  { tag: '915x360', w: 915, h: 360, dpr: 2.625 },
  { tag: '915x412', w: 915, h: 412, dpr: 2.625 },
  { tag: '932x430n', w: 932, h: 430, dpr: 3, inset: { l: 59, r: 59, b: 21 } },
].filter((s) => !only || only.includes(s.tag));

let failed = 0;
const fails = [];
const report = [];
const check = (name, ok, extra = '') => { if (!ok) { failed++; fails.push(name); } console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra && !ok ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);

// ---- what counts as what -------------------------------------------------------------------------------------------------------
const BUTTONS = () => [...document.querySelectorAll('#touch button')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0).map((e) => { const b = e.getBoundingClientRect(); return { id: e.className.split(' ').slice(0, 2).join('.'), w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y) }; });

// ---- raw opponents ---------------------------------------------------------------------------------------------------------------
const serverOf = (b) => new URL(b).origin;
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = wire({ body: 'golden', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none' });
const ZOMBIE = wire({ body: 'lime', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie' });
const rand = () => Math.random().toString(36).slice(2, 10);
function raw(url, name, look) {
  return new Promise((resolve, reject) => {
    const s = io(serverOf(url), { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'mc' + rand(), look } });
    const c = { s, room: null, init: null, ev: [], seq: 0, sw: 0, name };
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', (m) => { c.init = m; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', reject);
    s.once('room:state', () => resolve(c));
    c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false }));
    c.id = () => c.init?.you.id;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = (reach) => s.emit('player:swing', reach === undefined ? ++c.sw : [++c.sw, reach]);
    c.close = () => s.close();
  });
}

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

async function open(size, label) {
  const context = await browser.newContext({
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: true, hasTouch: true,
    userAgent: size.inset
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  if (size.inset) {
    const { l, r, b } = size.inset;
    await context.addInitScript(([l, r, b]) => {
      addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `:root{--sal:${l}px!important;--sar:${r}px!important;--sab:${b}px!important;--sat:0px!important}`; document.head.append(s); });
    }, [l, r, b]);
  }
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(`${label}: ${e}`));
  return { context, page };
}
const waitL = (p, fn, arg = null, ms = 30000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(40); } };

/** Plays the whole menu route by touch and starts a round of `mode` with `friends` (raw clients) in the room. */
async function startRound(page, url, mode, friends, nick = 'Mobile') {
  await page.goto(url);
  await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
  await page.fill('#nickname', nick);
  await page.locator('#play').tap();
  await waitL(page, () => window.koreez?.lobby().link === 'connected');
  await page.locator(`.lb-card[data-mode="${mode}"] .lb-card-btn`).first().tap();
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await page.locator('#lb-create-go').tap();
  await waitL(page, () => window.koreez.lobby().screen === 'room');
  const code = await page.evaluate(() => window.koreez.lobby().room.code);
  for (const f of friends) await f.req('room:join', code);
  await sleep(500);
  for (const f of friends) await f.req('room:ready', true);
  await page.locator('#lb-ready').tap();
  if (mode === 'survival') { await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000); await page.locator('#lb-start').tap(); }
  else if (friends.length) { await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000); await page.locator('#lb-start').tap(); }
  else await page.locator('#lb-solo').tap();
  const ok = await waitL(page, () => window.koreez.lobby().playing && window.koreez.round().controller, null, 60000);
  await waitFor(() => friends.every((f) => f.init?.you), 8000);
  await page.evaluate(() => window.koreez.snowfall(false));
  return ok;
}

// ---- one scenario's audit -------------------------------------------------------------------------------------------------------
function makeAudit(page, size, tagBase, fileBase) {
  return async function audit(step, { shot = true, steady = true } = {}) {
    const tag = `${tagBase} ${step}`;
    if (shots && shot) await page.screenshot({ path: join(shots, `${fileBase}-${step.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`) });
    const m = await page.evaluate(measure, { MIDDLE });
    const btns = await page.evaluate(BUTTONS);
    const { l = 0, r = 0 } = size.inset ?? {};
    const small = btns.filter((b) => b.w < 43.5 || b.h < 43.5);
    check(`${tag}: touch buttons at least 44×44`, small.length === 0, JSON.stringify(small));
    const off = btns.filter((b) => b.x < l - 1 || b.y < -1 || b.x + b.w > m.vw - r + 1 || b.y + b.h > m.vh + 1);
    check(`${tag}: touch buttons on screen${size.inset ? ', clear of the notch' : ''}`, off.length === 0, JSON.stringify(off));
    check(`${tag}: no page scroll or zoom`, m.scroll.x === 0 && m.scroll.y === 0 && m.scroll.sw <= m.vw + 1 && m.scroll.sh <= m.vh + 1 && m.zoom === 1, JSON.stringify(m.scroll));
    const outside = m.pieces.filter((q) => q.x < l - 1 || q.y < -1 || q.x + q.w > m.vw - r + 1 || q.y + q.h > m.vh + 1);
    check(`${tag}: HUD pieces on screen${size.inset ? ', clear of the notch' : ''}`, outside.length === 0, outside.map((q) => `${q.key}@${q.x},${q.y} ${q.w}×${q.h}`).join(' '));
    {
      const ov = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
      const hits = m.pieces.filter((q) => q.key !== '.crosshair' && !q.key.startsWith('.crosshair')).flatMap((q) => m.touch.filter((t) => ov(q, t)).map((t) => `${q.key} × ${t.name}`));
      if (steady) check(`${tag}: no info HUD piece lies over a touch control`, hits.length === 0, hits.join(' | '));
    }
    if (steady) {
      check(`${tag}: permanent info HUD under 15% of the screen`, m.permPct < 15, `${m.permPct.toFixed(1)}%`);
      check(`${tag}: everything up at this moment (events included) under 20% of the screen`, m.infoPct < 20, `${m.infoPct.toFixed(1)}%`);
      check(`${tag}: no info HUD element catches a finger in the gesture area`, m.gesture.caught === 0, JSON.stringify(m.gesture.blockers));
    }
    info(`${tag}: perm ${m.permPct.toFixed(1)}%  now ${m.infoPct.toFixed(1)}%  touch ${m.touchPct.toFixed(1)}%  total ${m.totalPct.toFixed(1)}%  middle: info ${m.midInfoPct.toFixed(1)}% all ${m.midAllPct.toFixed(1)}%  | ${m.pieces.map((q) => `${q.key} ${(100 * q.px / (m.vw * m.vh)).toFixed(1)}%${q.catches ? '!' : ''}`).join(', ')}`);
    report.push({ size: size.tag, step: tag, permPct: +m.permPct.toFixed(2), infoPct: +m.infoPct.toFixed(2), touchPct: +m.touchPct.toFixed(2), totalPct: +m.totalPct.toFixed(2), midInfoPct: +m.midInfoPct.toFixed(2), midAllPct: +m.midAllPct.toFixed(2), caught: m.gesture.caught, pieces: m.pieces.map((q) => `${q.key}:${(100 * q.px / (m.vw * m.vh)).toFixed(1)}`) });
    return m;
  };
}

const place = async (p, x, z, yaw) => { await p.evaluate(([x, z, yaw]) => { window.koreez.teleport(x, z, yaw); }, [x, z, yaw]); await sleep(350); };

// ---- scenarios ------------------------------------------------------------------------------------------------------------------
/** Free-for-All and Aliens vs. Zombies: three foes in front, health bars, low health, power-ups, scoreboard, pause. */
async function pvp(size, key, mode) {
  const tag = `${size.tag} ${key.toUpperCase()}`, file = `${size.tag}-${key}`;
  const { context, page } = await open(size, tag);
  const foes = [];
  try {
    const foeLook = mode === 'aliens-vs-zombies' ? ZOMBIE : ZOMBIE;
    for (const n of ['Otto', 'Ula', 'Vic']) foes.push(await raw(base, n, foeLook));
    const ok = await startRound(page, base, mode, foes);
    check(`${tag} the round starts`, ok);
    if (!ok) throw new Error('no round');
    // Zombies in Aliens vs. Zombies must be on the other team: the lobby assigns teams; if the page was auto-assigned a zombie, so be it.
    const audit = makeAudit(page, size, tag, file);
    await sleep(1500);
    await audit('start of round');
    // Three foes spread in front of the page, close.
    await place(page, 11.5, 3, 0);
    foes[0].move(10.4, 0, 5.4, Math.PI); foes[1].move(11.5, 0, 5.0, Math.PI); foes[2].move(12.6, 0, 5.4, Math.PI);
    await sleep(900);
    await audit('three foes ahead, targeted');
    await page.evaluate(() => window.koreez.swing());
    await sleep(700);
    await audit('after a hit');
    // Being hit: the damage flash (the screen edge and the health bar's shake) just after a foe's swing lands.
    await place(page, 11.5, 3, 0);
    foes.forEach((f, j) => f.move(10.9 + j * 0.6, 0, j === 1 ? 4.2 : 9, Math.PI));
    await sleep(350);
    foes[1].swing();
    await waitL(page, () => document.querySelector('.sv-hurt.on') || document.querySelector('.sv-health.hit'), null, 2500);
    await sleep(60);
    await audit('damage flash');
    await sleep(700);
    // Two more hits: the low-health state.
    for (let i = 0; i < 2; i++) {
      await place(page, 11.5, 3, 0);
      const k = i === 0 ? 0 : 2;
      foes.forEach((f, j) => f.move(10.9 + j * 0.6, 0, j === k ? 4.2 : 9, Math.PI));
      await sleep(350);
      foes[k].swing();
      await sleep(700);
    }
    const hp = await page.evaluate(() => ({ hp: window.koreez.combat().hp, max: window.koreez.combat().maxHp }));
    info(`${tag} health after the foes' swings: ${hp.hp}/${hp.max}`);
    if (process.env.DEBUGFOES) for (const f of foes) info(`${f.name}: ${JSON.stringify(f.ev.filter((e) => !['player:moved', 'world:snapshot', 'bots:state'].includes(e.ev)).slice(-12).map((e) => e.ev + JSON.stringify(e.msg).slice(0, 60)))}`);
    await audit('low health');
    // Power-ups: stand on whatever the world offers (health and abilities) and see the strip.
    const list = await page.evaluate(() => window.koreez.powerups().list.map((c) => ({ kind: c.kind, x: c.x, z: c.z })));
    const abil = list.filter((c) => c.kind !== 'health').slice(0, 3);
    for (const c of abil) { await place(page, c.x, c.z, 0); await sleep(500); }
    const act = await page.evaluate(() => window.koreez.powerups().hud);
    info(`${tag} power-ups active: ${JSON.stringify(act)} (of ${list.length} offered)`);
    foes[0].move(11.5, 0, 6, Math.PI);
    const p2 = await page.evaluate(() => window.koreez.player().position);
    foes.forEach((f, i) => f.move(p2.x - 1 + i, 0, p2.z + 2.2, Math.PI));
    await sleep(700);
    await audit('power-ups and foes');
    await page.locator('.tc-board').tap();
    await sleep(500);
    await audit('scoreboard', { steady: false });
    await page.locator('.tc-board').tap();
    await page.locator('.tc-pause').tap();
    await waitL(page, () => window.koreez.round().menu, null, 5000);
    await sleep(400);
    const m = await audit('pause menu', { steady: false });
    const menu = await page.evaluate(() => { const r = document.getElementById('esc-menu').getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight }; });
    check(`${tag} the pause menu fits the screen`, menu.x >= 0 && menu.y >= 0 && menu.r <= menu.vw && menu.b <= menu.vh, JSON.stringify(menu));
    await page.locator('#esc-resume').tap();
    check(`${tag} no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${tag} the walk-through completes`, false, String(e).split('\n')[0]);
    if (shots) await page.screenshot({ path: join(shots, `${file}-99-error.png`) }).catch(() => {});
  }
  foes.forEach((f) => f.close());
  await context.close();
}

/** Survival on the crowd server: six zombies around the page, then the upgrade cards. */
async function survivalCrowd(size) {
  const tag = `${size.tag} SURVIVAL`, file = `${size.tag}-survival`;
  const { context, page } = await open(size, tag);
  try {
    const ok = await startRound(page, base, 'survival', []);
    check(`${tag} the round starts`, ok);
    if (!ok) throw new Error('no round');
    const audit = makeAudit(page, size, tag, file);
    await waitL(page, () => window.koreez.survival().state?.phase === 'wave', null, 40000);
    await waitL(page, () => { const b = document.querySelector('.sv-banner'); return b && b.hidden; }, null, 12000);
    await sleep(800);
    await audit('crowded fight (banner gone)');
    // Walk a zombie into view.
    const z = await page.evaluate(() => window.koreez.bots());
    if (z.length) await place(page, z[0].targetX, z[0].targetZ + 4, Math.PI);
    await sleep(900);
    await audit('zombies ahead');
    await page.locator('.tc-primary').tap();
    await sleep(500);
    await audit('after a hit');
    // The contextual Interact button at its longest ("Knock over snowman"): it must keep clear of the minimap and the other buttons.
    await page.evaluate(() => { const b = document.querySelector('.tc-interact'); b.hidden = false; b.querySelector('.tc-label').textContent = 'Knock over snowman'; });
    await sleep(200);
    await audit('interact button shown');
    check(`${tag} no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${tag} the walk-through completes`, false, String(e).split('\n')[0]);
    if (shots) await page.screenshot({ path: join(shots, `${file}-99-error.png`) }).catch(() => {});
  }
  await context.close();
}

/** Real multi-touch through the DevTools protocol (the full set of fingers down on every call, as tools/tests/mobile.mjs does). */
async function fingers(p) {
  const cdp = await p.context().newCDPSession(p);
  const pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts].map(([id, q]) => ({ x: q.x, y: q.y, id, radiusX: 6, radiusY: 6, force: 1 })) });
  return {
    async down(id, x, y) { pts.set(id, { x, y }); await send('touchStart'); },
    async move(id, x, y, steps = 6) {
      const a = { ...pts.get(id) };
      for (let i = 1; i <= steps; i++) { pts.set(id, { x: a.x + ((x - a.x) * i) / steps, y: a.y + ((y - a.y) * i) / steps }); await send('touchMove'); await sleep(16); }
    },
    async up(id) { pts.delete(id); if (pts.size) await send('touchMove'); else await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); },
    async tap(id, x, y, hold = 50) { await this.down(id, x, y); await sleep(hold); await this.up(id); },
  };
}

/** Touch gameplay in Survival's crowd: simultaneous fingers, and drags that start on HUD pieces. */
async function touchPlay(size) {
  const tag = `${size.tag} TOUCH`;
  const { context, page } = await open(size, tag);
  try {
    const ok = await startRound(page, base, 'survival', []);
    check(`${tag} the round starts`, ok);
    if (!ok) throw new Error('no round');
    await waitL(page, () => window.koreez.survival().state?.phase === 'wave', null, 40000);
    await waitL(page, () => { const b = document.querySelector('.sv-banner'); return b && b.hidden; }, null, 12000);
    const f = await fingers(page);
    const IN = () => page.evaluate(() => { const i = window.koreez.input(); const p = window.koreez.player(); return { intent: Math.hypot(...Object.values(i.intent).filter((v) => typeof v === 'number')), yaw: i.camera.yaw, presses: i.presses, buttons: i.buttons, x: p.position.x, z: p.position.z, sprint: i.sprint }; });
    const centre = (b) => ({ x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 });
    const W = size.w, H = size.h;
    const stickAt = { x: W * 0.14, y: H * 0.68 };
    const lookAt = { x: W * 0.55, y: H * 0.3 };
    const dyaw = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    await place(page, 11.5, 3, 0);
    let a = await IN();
    // 1 movement and camera rotation at once
    await f.down(1, stickAt.x, stickAt.y); await f.move(1, stickAt.x + 40, stickAt.y - 40, 4);
    await f.down(2, lookAt.x, lookAt.y); await f.move(2, lookAt.x + 150, lookAt.y, 8);
    await sleep(150);
    let b = await IN();
    check(`${tag} movement and camera rotation together`, b.intent > 0.4 && dyaw(a.yaw, b.yaw) > 0.15, JSON.stringify({ intent: b.intent, dyaw: dyaw(a.yaw, b.yaw) }));
    // 2 movement and attacking: the stick stays held while the primary is tapped
    const prim = centre(b.buttons.primary);
    a = b; await f.tap(3, prim.x, prim.y);
    await sleep(100); b = await IN();
    check(`${tag} movement and attacking together`, b.presses.primary > a.presses.primary && b.intent > 0.4, JSON.stringify({ p: [a.presses.primary, b.presses.primary], intent: b.intent }));
    // 3 retreating (the stick pulled back) and attacking
    await f.move(1, stickAt.x, stickAt.y + 50, 4);
    await sleep(1300); a = await IN(); await f.tap(13, prim.x, prim.y); await sleep(100); b = await IN();
    check(`${tag} retreating and attacking together`, b.presses.primary > a.presses.primary && b.intent > 0.4, JSON.stringify({ intent: b.intent, p: [a.presses.primary, b.presses.primary], prim, btn: b.buttons.primary }));
    // 4 jumping while aiming (a camera drag in progress)
    await f.move(2, lookAt.x + 50, lookAt.y + 10, 3);
    a = await IN(); const jump = centre(b.buttons.jump);
    await f.tap(4, jump.x, jump.y); await f.move(2, lookAt.x - 60, lookAt.y, 6); await sleep(80); b = await IN();
    check(`${tag} jumping while aiming`, b.presses.jump > a.presses.jump && dyaw(a.yaw, b.yaw) > 0.05, JSON.stringify({ j: [a.presses.jump, b.presses.jump], dyaw: dyaw(a.yaw, b.yaw) }));
    // 5 the special ability in the middle of it all
    a = b; const sp = b.buttons.special.shown ? centre(b.buttons.special) : null;
    if (sp) { await f.tap(5, sp.x, sp.y); await sleep(100); b = await IN(); check(`${tag} the special ability while moving and aiming`, b.presses.special > a.presses.special && b.intent > 0.2, JSON.stringify({ s: [a.presses.special, b.presses.special], intent: b.intent })); }
    await f.up(2); await f.up(1); await sleep(100);
    // 6 aiming from the attack button (a drag on it turns the camera, a tap fires)
    a = await IN();
    await f.down(6, prim.x, prim.y); await f.move(6, prim.x - 90, prim.y - 30, 8); await f.up(6); await sleep(80); b = await IN();
    check(`${tag} dragging from the attack button aims`, dyaw(a.yaw, b.yaw) > 0.1, JSON.stringify({ dyaw: dyaw(a.yaw, b.yaw) }));
    // 7 a drag that starts on each piece of the HUD still turns the camera (or moves the character): nothing eats it
    const m = await page.evaluate(measure, { MIDDLE });
    const pieces = m.pieces.filter((q) => q.w * q.h > 100);
    for (const q of pieces) {
      const x = q.x + q.w / 2, y = q.y + q.h / 2;
      const a2 = await IN();
      await f.down(7, x, y); await f.move(7, Math.min(W - 6, x + 70), Math.min(H - 6, y + 40), 6); await sleep(60);
      const mid = await IN();
      await f.up(7); await sleep(60);
      const moved = dyaw(a2.yaw, mid.yaw) > 0.05 || mid.intent > 0.2;
      check(`${tag} a drag starting on ${q.key} (${Math.round(x)},${Math.round(y)}) is not swallowed`, moved, JSON.stringify({ dyaw: dyaw(a2.yaw, mid.yaw), intent: mid.intent }));
    }
    check(`${tag} no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${tag} the walk-through completes`, false, String(e).split('\n')[0]);
  }
  await context.close();
}

for (const s of SIZES) {
  console.log(`\n--- ${s.tag}: ${s.w}×${s.h} @${s.dpr}x`);
  if (modes.includes('ffa')) await pvp(s, 'ffa', 'free-for-all');
  if (modes.includes('avz')) await pvp(s, 'avz', 'aliens-vs-zombies');
  if (modes.includes('survival')) await survivalCrowd(s);
  if (modes.includes('touch')) await touchPlay(s);
}
await browser.close();
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 1));
console.log(failed ? `\n${failed} check(s) FAILED:\n  ${fails.join('\n  ')}` : '\nAll mobile combat checks passed');
process.exit(failed ? 1 : 0);
