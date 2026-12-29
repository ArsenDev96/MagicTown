// Phase 3.21.10: Survival's wave events in a real Chrome page: the announcement and the small indicator in the wave HUD, on a desktop and on the eight
// landscape phone sizes, for all six events in one match; and the Golden Zombie's look, near and far. The rules and the server: events.mjs.
//
//   node tools/tests/events-ui.mjs [serverUrl=http://localhost:3389/] [--part hud|golden] [--only desktop,667x320,844x340n] [--shots DIR]
//
// Two servers (production build first), one per part; the sizes can be shared between several runs (--only; about 50 s per size).
// `hud`: one weak zombie per wave, an event on every other wave:
//   PORT=3389 MAX_POWERUPS=0 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"intermissionMs":1500,"soloZombies":[1],"waveMix":[[1,0,0]],"endless":{"zombiesPerWave":0},"boss":{"every":99},"healthPickups":0,"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":10,"events":{"firstWave":1,"plan":{"1":"runner-rush","3":"tank-invasion","5":"mystery-horde","7":"supercharged","9":"supply-drop","11":"golden-zombie"}}}' \
//   node server/index.ts
// `golden`: a wave of slow zombies, one of them golden:
//   PORT=3390 MAX_POWERUPS=0 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"intermissionMs":600000,"playerHealth":100000,"soloZombies":[8],"waveMix":[[1,0,0]],"healthPickups":0,"zombieTypes":{"normal":{"speed":0.03,"damage":1}},"events":{"firstWave":1,"plan":{"1":"golden-zombie"}}}' \
//   node server/index.ts                 then: node tools/tests/events-ui.mjs http://localhost:3390/ --part golden
// Look at the screenshots: boxes cannot say whether an announcement is readable.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { measure, MIDDLE } from './hud-coverage.mjs';
import { WAVE_EVENT_DEFS } from '../../shared/events.ts';
import { upgradedCooldownMs, withCooldownFactor } from '../../shared/upgrades.ts';
import { WEAPONS } from '../../shared/weapons.ts';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const only = opt('--only')?.split(',') ?? null;
const part = opt('--part') ?? 'hud';
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3389/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PLAN = { 1: 'runner-rush', 3: 'tank-invasion', 5: 'mystery-horde', 7: 'supercharged', 9: 'supply-drop', 11: 'golden-zombie' };
const SIZES = [
  { tag: 'desktop', w: 1280, h: 720 },
  { tag: '667x320', w: 667, h: 320, dpr: 2 },
  { tag: '667x375', w: 667, h: 375, dpr: 2 },
  { tag: '844x340n', w: 844, h: 340, dpr: 3, inset: { l: 47, r: 47, b: 21 } },
  { tag: '844x390n', w: 844, h: 390, dpr: 3, inset: { l: 47, r: 47, b: 21 } },
  { tag: '852x393n', w: 852, h: 393, dpr: 3, inset: { l: 59, r: 59, b: 21 } },
  { tag: '915x360', w: 915, h: 360, dpr: 2.625 },
  { tag: '915x412', w: 915, h: 412, dpr: 2.625 },
  { tag: '932x430n', w: 932, h: 430, dpr: 3, inset: { l: 59, r: 59, b: 21 } },
].filter((s) => !only || only.includes(s.tag));

let failed = 0, passed = 0;
const check = (name, ok, extra = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== '' && !ok ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const S = (v) => JSON.stringify(v);
const waitL = (p, fn, arg = null, ms = 30000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

async function open(size, query = '') {
  const phone = size.tag !== 'desktop';
  const context = await browser.newContext(phone ? {
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: true, hasTouch: true,
    userAgent: size.inset
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  } : { viewport: { width: size.w, height: size.h } });
  const { l = 0, r = 0, b = 0 } = size.inset ?? {};
  if (size.inset) await context.addInitScript(([l, r, b]) => { addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `:root{--sal:${l}px!important;--sar:${r}px!important;--sab:${b}px!important;--sat:0px!important}`; document.head.append(s); }); }, [l, r, b]);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  const press = (sel) => (phone ? page.locator(sel).first().tap() : page.locator(sel).first().click());
  await page.goto(base + query);
  await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
  await page.fill('#nickname', 'Eventful');
  await press('#play');
  await waitL(page, () => window.koreez?.lobby().link === 'connected');
  await press('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await press('#lb-create-go');
  await waitL(page, () => window.koreez.lobby().screen === 'room');
  await press('#lb-ready');
  await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000);
  await press('#lb-start');
  const started = await waitL(page, () => window.koreez.lobby().playing && window.koreez.round().controller && window.koreez.survival().state?.phase === 'wave', null, 60000);
  await page.evaluate((phone) => {
    window.koreez.snowfall(false);
    if (phone) return;
    // Headless Chrome has no pointer lock: say it is locked, and keep the menu that opens without it out of the way.
    document.getElementById('esc-menu').style.setProperty('display', 'none', 'important');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('app') });
    document.dispatchEvent(new Event('pointerlockchange'));
  }, phone);
  return { context, page, started, phone };
}
const shot = (page, name) => (shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : null);

async function clearWave(page, w, ms = 25000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const over = await page.evaluate((w) => {
      const k = window.koreez, s = k.survival().state, p = k.player().position;
      if (s?.wave !== w || s.phase !== 'wave') return true;
      const z = k.bots()[0];
      if (!z) return false;
      const ax = p.x - z.targetX, az = p.z - z.targetZ, l = Math.hypot(ax, az) || 1;
      k.teleport(z.targetX + (ax / l) * 1.4, z.targetZ + (az / l) * 1.4, Math.atan2(-ax, -az));
      k.swing();
      return false;
    }, w);
    if (over) return true;
    await sleep(250);
  }
  return false;
}

/** The announcement, the panel and everything they must keep clear of, as laid out now. */
const layout = (page) => page.evaluate(() => {
  const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const text = (e) => { const r = document.createRange(); r.selectNodeContents(e); return R(r); };
  const vis = (e) => !!e && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
  const q = (s) => document.querySelector(s);
  const banner = q('.sv-banner'), chip = q('.sv-event'), panel = q('.sv-panel');
  const others = {};
  for (const [n, s] of Object.entries({ health: '.sv-health', minimap: '#minimap', kit: '.kit', feed: '.feed > *', toolbar: '.toolbar', alert: '.round-alert' })) { const e = q(s); if (vis(e)) others[n] = R(e); }
  for (const [i, b] of [...document.querySelectorAll('#touch button')].entries()) if (vis(b)) others['touch ' + (b.className.split(' ')[1] ?? i)] = R(b);
  return {
    banner: vis(banner) ? { title: q('.sv-banner-title').textContent, sub: q('.sv-banner-sub').textContent, note: q('.sv-banner-note').textContent, cls: banner.className, boxes: ['title', 'sub', 'note'].map((s) => text(q('.sv-banner-' + s))) } : null,
    chip: vis(chip) ? { icon: q('.sv-event-ico').textContent, name: vis(q('.sv-event-name')) ? q('.sv-event-name').textContent : null, aria: chip.getAttribute('aria-label'), box: R(chip) } : null,
    panel: R(panel), panelText: panel.innerText.replace(/\s+/g, ' '), parts: ['.sv-wave', '.sv-event', '.sv-stats'].map(q).filter(vis).map(R), cut: panel.scrollWidth > panel.clientWidth + 1, others,
  };
});
const ov = (a, c) => a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;

/** How far (ms) the page's cooldown is from the Energy Pulse's with our Quick Pulse (an upgrade the intermission may have given us) × `factor`. */
const paceGap = async (page, factor) => { const [s, m] = await page.evaluate(() => [window.koreez.weapon().cooldown, window.koreez.upgrades().mods]); return Math.abs(s * 1000 - upgradedCooldownMs(WEAPONS['energy-pulse'].cooldownMs, withCooldownFactor(m, factor))); };

async function hud(size) {
  const T = size.tag;
  const { context, page, started, phone } = await open(size);
  try {
    check(`${T}: the match starts`, started);
    const { l = 0, r = 0, b = 0 } = size.inset ?? {};
    for (let w = 1; w <= 12; w++) {
      if (!(await waitL(page, (w) => { const s = window.koreez.survival().state; return s?.wave === w && s.phase === 'wave'; }, w, 15000))) { check(`${T}: wave ${w} begins`, false); break; }
      const id = PLAN[w], def = WAVE_EVENT_DEFS[id];
      if (!def) { // the ordinary wave in between
        const d = await layout(page);
        if (w === 2 || w === 8 || w === 10) check(`${T}: wave ${w}: an ordinary wave: no indicator, the usual announcement`, d.chip === null && (d.banner === null || d.banner.title === `Wave ${w}`), S(d));
        if (w === 8) check(`${T}: the weapon’s ordinary pace is back`, (await paceGap(page, 1)) < 1);
        if (w === 12) { check(`${T}: after six events the match goes on`, true); break; }
        await clearWave(page, w);
        continue;
      }
      const n = `${T} ${def.name}`;
      await sleep(w === 1 && phone ? 1700 : 650); // the banner's entrance (at the start of a round, after "Go!")
      const d = await layout(page);
      check(`${n}: announced with its icon, name and one line, and the wave below`, d.banner?.title === `${def.icon} ${def.name}` && d.banner.sub === def.blurb && d.banner.note.startsWith(`Wave ${w} · 1 zombie`) && d.banner.cls.includes('event'), S(d.banner));
      check(`${n}: the indicator sits in the wave panel (${phone ? 'its icon' : 'icon and name'})`, d.chip?.icon === def.icon && d.chip.name === (phone ? null : def.name) && d.chip.aria.startsWith(def.name) && d.panelText.startsWith(`Wave ${w}`) && !d.cut && d.parts.every((p, i) => p.x >= d.panel.x && p.x + p.w <= d.panel.x + d.panel.w && d.parts.slice(i + 1).every((q) => !ov(p, q))), S([d.chip, d.panel, d.parts]));
      const boxes = [...(d.banner?.boxes ?? []), d.panel];
      const clash = boxes.flatMap((p, i) => Object.entries(d.others).filter(([, o]) => ov(p, o)).map(([k]) => `${['title', 'line', 'note', 'panel'][i]} × ${k}`)).concat(d.banner?.boxes.some((p) => ov(p, d.panel)) ? ['banner × panel'] : []);
      check(`${n}: on screen, clear of the notch, on top of nothing`, clash.length === 0 && boxes.every((p) => p.x >= l && p.y >= 0 && p.x + p.w <= size.w - r && p.y + p.h <= size.h - b), clash.join(' | ') || S(boxes));
      const m = await page.evaluate(measure, { MIDDLE });
      if (phone) {
        check(`${n}: permanent HUD ${m.permPct.toFixed(1)}% (under 15%); no camera drag is caught by it`, m.permPct < 15 && m.gesture.caught === 0, S([m.permPct, m.gesture]));
        if (w === 1) info(`${T}: perm ${m.permPct.toFixed(1)}%  touch ${m.touchPct.toFixed(1)}%  middle with the announcement ${m.midInfoPct.toFixed(1)}%`);
      }
      await shot(page, `${T}-${id}`);
      if (id === 'supercharged') check(`${n}: the weapon recharges 25% faster`, (await paceGap(page, 0.75)) < 1);
      if (id === 'supply-drop') check(`${n}: three pickups lie in the town`, (await page.evaluate(() => window.koreez.powerups().list.length)) === 3);
      if (id === 'golden-zombie') {
        const z = () => page.evaluate(() => { const k = window.koreez, s = k.survival().state; return k.bots().find((x) => x.id === s.event?.golden) ?? null; });
        const a = await z();
        check(`${n}: the golden zombie is golden`, a?.kind === 'golden' && a.jacket === 'golden-jacket' && a.scale === 1, S(a));
        await waitL(page, () => document.querySelector('.sv-banner')?.hidden, null, 8000);
        const quiet = await page.evaluate(measure, { MIDDLE });
        check(`${n}: the announcement goes; the middle of the screen is clear`, quiet.midInfoPct < 1, `${quiet.midInfoPct.toFixed(1)}%`);
        await shot(page, `${T}-playing`);
        if (!phone) { // a dropped connection in the middle of the event
          await page.evaluate(() => window.koreez.netDrop());
          await waitL(page, () => window.koreez.net().status !== 'connected', null, 3000);
          await waitL(page, () => window.koreez.net().status === 'connected' && window.koreez.survival().state?.wave === 11 && window.koreez.bots().length === 1, null, 15000);
          await sleep(300);
          check(`${n}: reconnected: the same event, still golden`, (await layout(page)).chip?.name === def.name && (await z())?.kind === 'golden');
        }
      }
      check(`${n}: the wave can be cleared`, await clearWave(page, w));
      await waitL(page, () => window.koreez.survival().state.phase === 'intermission', null, 3000);
      await sleep(80);
      check(`${n}: over with the wave: no indicator${id === 'supply-drop' ? ', no extra pickups' : ''}`, (await layout(page)).chip === null && (id !== 'supply-drop' || (await page.evaluate(() => window.koreez.powerups().list.length)) === 0));
      if (id === 'golden-zombie') check(`${n}: the feed says who got the health`, (await page.evaluate(() => document.querySelector('.feed')?.innerText ?? '')).includes('Golden Zombie defeated: full health!'));
    }
    check(`${T}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T}: the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
    await shot(page, `${T}-error`)?.catch(() => {});
  }
  await context.close();
}

/** The golden zombie beside a Normal one, near and far, at a graphics preset: what they wear, and how much of each is gold on screen. */
async function golden(quality) {
  const T = `quality ${quality}`;
  const { context, page, started } = await open({ tag: 'desktop', w: 1280, h: 720 }, `?quality=${quality}`);
  try {
    check(`${T}: the match starts with a golden zombie`, started && await waitL(page, () => window.koreez.bots().some((b) => b.kind === 'golden'), null, 10000));
    await waitL(page, () => document.querySelector('.sv-banner')?.hidden, null, 12000);
    await page.addStyleTag({ content: '.hud, .sv-health, .crosshair, .minimap, #labels { visibility: hidden !important; }' });
    const id = await page.evaluate(() => window.koreez.survival().state.event.golden);
    await page.evaluate((s) => { const k = window.koreez; k.teleport(s.x, s.z, s.yaw); k.camera.placeBehind(s.yaw); k.camera.snap(); }, { x: -0.25, z: -49.75, yaw: Math.PI / 2 }); // a straight, open street
    await sleep(800);
    let n = 1e6; // our own snapshots from here on: the server's have lower numbers
    /** The two side by side, `d` m from the camera; their boxes on screen. */
    const place = async (d) => {
      const r = await page.evaluate(([d, n, id]) => {
        const k = window.koreez, cam = k.camera.camera;
        cam.updateMatrixWorld();
        const C = cam.position, dir = new C.constructor();
        cam.getWorldDirection(dir);
        const l = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / l, fz = dir.z / l;
        const other = id === 1000000 ? 1000001 : 1000000, off = Math.max(1, d * 0.09);
        const spot = (s) => [C.x + fx * d - fz * s, C.z + fz * d + fx * s];
        const box = ([x, z]) => { const p = (y) => { const v = new C.constructor(x, y, z).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; }; const a = p(k.world().ground.sample(x, z)), b = p(1.75), h = Math.max(4, a.y - b.y); return { x: Math.round(a.x - h * 0.42), y: Math.round(b.y - h * 0.05), width: Math.round(h * 0.84), height: Math.round(h * 1.1) }; };
        const A = spot(off), B = spot(off * 2.3);
        const yaw = Math.atan2(-fx, -fz);
        k.botsApply({ n, full: 1, bots: [[id, ...A, yaw, 0, 0, 0, 0], [other, ...B, yaw, 0, 0, 0, 0]] });
        return { golden: box(A), normal: box(B) };
      }, [d, n++, id]);
      await sleep(900);
      return r;
    };
    const share = async (clip, name) => {
      const png = await page.screenshot({ clip });
      if (shots && name) writeFileSync(join(shots, `golden-${quality}-${name}.png`), png);
      return page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
        g.drawImage(img, 0, 0);
        const p = g.getImageData(0, 0, img.width, img.height).data;
        let gold = 0;
        for (let i = 0; i < p.length; i += 4) {
          const [r, gr, b] = [p[i], p[i + 1], p[i + 2]], max = Math.max(r, gr, b), min = Math.min(r, gr, b);
          if (max < 120 || (max - min) / max < 0.45 || max !== r) continue;
          const h = (60 * (gr - b)) / (max - min);
          if (h > 28 && h < 60) gold++;
        }
        return gold / (p.length / 4);
      }, png.toString('base64'));
    };
    for (const [name, d, far] of [['near', 7, false], ['medium', 18, false], ['far', 40, true], ['very far', 80, true]]) {
      const box = await place(d);
      const both = await page.evaluate((id) => { const l = window.koreez.bots(); return [l.find((b) => b.id === id), l.find((b) => b.id !== id)]; }, id);
      const g = await share(box.golden, name.replace(' ', '-')), o = await share(box.normal, null);
      if (name === 'near' || name === 'far') await shot(page, `golden-${quality}-scene-${name}`);
      check(`${T}, ${name} (${d} m, ${far ? 'far' : 'near'} detail): gold on ${(100 * g).toFixed(0)}% of its box, ${(100 * o).toFixed(0)}% of the Normal zombie's; no more draw calls (${both[0]?.drawCalls})`, both[0]?.shown && both[1]?.shown && both[0].far === far && both[0].kind === 'golden' && both[1].kind === 'normal' && both[0].drawCalls <= both[1].drawCalls && g > 0.12 && g > o * 4, S([g, o, both]));
    }
    check(`${T}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T}: the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
  }
  await context.close();
}

if (part === 'golden') for (const q of ['low', 'high']) await golden(q);
else for (const size of SIZES) await hud(size);
await browser.close();
console.log(failed ? `\n${passed} passed, ${failed} check(s) FAILED` : `\nAll ${passed} checks passed`);
process.exit(failed ? 1 : 0);
