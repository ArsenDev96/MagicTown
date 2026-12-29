// Phase 3.21.9: the weapons' own upgrades in a real Chrome page: the cards (tag, icon, text, picking by mouse, key and tap) on a desktop and on the
// eight landscape phone sizes, and what each upgrade shows in play. The rules and the server: weapon-upgrades.mjs.
//
//   node tools/tests/weapon-upgrades-ui.mjs [serverUrl=http://localhost:3387/] [--part cards|effects] [--weapons energy-pulse,arc-blaster] [--only 667x320,844x340n] [--shots DIR]
//
// Two servers (production build first), one per part; each weapon can run by itself (--weapons), so several runs can share the work.
// `cards`: one weak zombie per wave, and every general upgrade already at its maximum, so the three cards are the weapon's own three:
//   PORT=3387 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":12000,"playerHealth":100000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":10,"startUpgrades":{"vitality":3,"quick-pulse":3,"power-surge":3,"long-reach":2,"fast-feet":3,"resistance":3,"regeneration":2,"frost-touch":2,"recovery":2}}' \
//   node server/index.ts
// `effects`: zombies that walk up slowly, do not die and hardly hurt, and every weapon upgrade at its maximum:
//   PORT=3386 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":600000,"playerHealth":100000,"soloZombies":[7,7,7,7,7],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":400000,"speed":1.4,"damage":1}},"zombieClearOfPlayers":12,"maxActive":7,"startUpgrades":{"force-wave":3,"wide-pulse":2,"echo-pulse":1,"piercing-shot":2,"twin-shot":1,"critical-charge":2,"extended-chain":2,"overload":3,"paralysis":2}}' \
//   node server/index.ts                 then: node tools/tests/weapon-upgrades-ui.mjs http://localhost:3386/ --part effects
// Look at the screenshots: boxes cannot say whether a card is readable.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { measure, MIDDLE } from './hud-coverage.mjs';
import { WEAPON_IDS, WEAPONS } from '../../shared/weapons.ts';
import { COMBAT } from '../../shared/combat.ts';
import { HIT_CRIT, HIT_SHOCK } from '../../shared/survival.ts';
import { chainDamage, GENERAL_UPGRADE_IDS, upgradedHalfAngle, upgradeMods, UPGRADES, UPGRADE_DEFS, WEAPON_UPGRADE_IDS } from '../../shared/upgrades.ts';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const only = opt('--only')?.split(',') ?? null;
const part = opt('--part') ?? 'cards';
const weapons = opt('--weapons')?.split(',') ?? WEAPON_IDS;
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3387/').replace(/\/?$/, '/');
if (shots) mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const ov = (a, c) => a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;
const maxed = (id) => Object.fromEntries(WEAPON_UPGRADE_IDS[id].map((u) => [u, UPGRADE_DEFS[u].maxLevel]));

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

/** A page with the weapon chosen, in a solo match of its own. It keeps every zombie:hit and weapon:shot it gets. */
async function open(size, id) {
  const phone = size.tag !== 'desktop';
  const context = await browser.newContext(phone ? {
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: true, hasTouch: true,
    userAgent: size.inset
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  } : { viewport: { width: size.w, height: size.h } });
  await context.addInitScript((w) => localStorage.setItem('avz.weapon.v1', w), id);
  const { l = 0, r = 0, b = 0 } = size.inset ?? {};
  if (size.inset) await context.addInitScript(([l, r, b]) => { addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `:root{--sal:${l}px!important;--sar:${r}px!important;--sab:${b}px!important;--sat:0px!important}`; document.head.append(s); }); }, [l, r, b]);
  const page = await context.newPage();
  Object.assign(page, { errors: [], hits: [], shotsSeen: [], hp: new Map() });
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    if (typeof payload !== 'string') return;
    if (payload.startsWith('42["zombie:hit"')) { // `dmg`: from the zombie's health before
      const m = JSON.parse(payload.slice(2))[1];
      page.hits.push({ t: Date.now(), id: m[0], dmg: (page.hp.get(m[0]) ?? m[2]) - m[1], effects: m[6] ?? 0, knock: m[7] ?? 0 });
      page.hp.set(m[0], m[1]);
    }
    if (payload.startsWith('42["weapon:shot"')) page.shotsSeen.push({ t: Date.now(), m: JSON.parse(payload.slice(2))[1] });
  }));
  const press = (sel) => (phone ? page.locator(sel).first().tap() : page.locator(sel).first().click());
  await page.goto(base);
  await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
  await page.fill('#nickname', 'Upgrader');
  await press('#play');
  await waitL(page, () => window.koreez?.lobby().link === 'connected');
  await press('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await press('#lb-create-go');
  await waitL(page, () => window.koreez.lobby().screen === 'room');
  await press('#lb-ready');
  await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000);
  await press('#lb-start');
  const started = await waitL(page, (id) => window.koreez.lobby().playing && window.koreez.round().controller && window.koreez.survival().state?.phase === 'wave' && window.koreez.weapon().primary === id, id, 60000);
  await page.evaluate((phone) => {
    window.koreez.snowfall(false);
    if (phone) return;
    // Headless Chrome has no pointer lock: say it is locked, and keep the menu that opens without it out of the way.
    document.getElementById('esc-menu').style.setProperty('display', 'none', 'important');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('app') });
    document.dispatchEvent(new Event('pointerlockchange'));
  }, phone);
  return { context, page, press, started, phone };
}
const shot = (page, name) => (shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : null);

/** Fights until wave `w` is over. */
async function clearWave(page, w, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const over = await page.evaluate((w) => {
      const k = window.koreez, s = k.survival().state, p = k.player().position;
      if (s?.wave !== w || s.phase !== 'wave') return true;
      const z = k.bots().sort((a, b) => Math.hypot(a.targetX - p.x, a.targetZ - p.z) - Math.hypot(b.targetX - p.x, b.targetZ - p.z))[0];
      if (!z) return false;
      const ax = p.x - z.targetX, az = p.z - z.targetZ, l = Math.hypot(ax, az) || 1;
      k.teleport(z.targetX + (ax / l) * 1.4, z.targetZ + (az / l) * 1.4, Math.atan2(-ax, -az));
      k.swing();
      return false;
    }, w);
    if (over) return true;
    await sleep(300);
  }
  return false;
}

/** The cards as laid out: boxes, texts, whether anything is cut off. */
const layout = (page) => page.evaluate(() => {
  const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const text = (e) => { const r = document.createRange(); r.selectNodeContents(e); return R(r); };
  const shown = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
  return {
    head: R(document.querySelector('.up-head')), title: text(document.querySelector('.up-title')), foot: shown(document.querySelector('.up-foot')) ? text(document.querySelector('.up-foot')) : null, pageW: document.documentElement.scrollWidth,
    cards: [...document.querySelectorAll('.up-card')].map((c) => {
      const tag = c.querySelector('.up-weapon');
      return {
        id: c.dataset.id, own: c.classList.contains('own'), box: R(c), tag: tag ? tag.textContent : null, tagBox: tag ? R(tag) : null, tagIcon: !!tag?.querySelector('svg, img'),
        icon: !!c.querySelector('.up-icon svg'), name: c.querySelector('.up-name').textContent, desc: c.querySelector('.up-desc').textContent, aria: c.getAttribute('aria-label'),
        parts: ['.up-key', '.up-icon', '.up-name', '.up-desc', '.up-pips', '.up-lv', '.up-total'].map((s) => c.querySelector(s)).filter(shown).map((e) => ({ cls: e.className, ...R(e) })),
        cut: [...c.querySelectorAll('.up-name, .up-desc, .up-lv, .up-total')].filter(shown).filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2).map((e) => e.className),
      };
    }),
  };
});
/** The same checks for every offer: on screen, clear of the notch, nothing cut off or on top of anything else. */
function fits(T, size, d, withGeneral) {
  const { l = 0, r = 0, b = 0 } = size.inset ?? {};
  const inside = (q, o) => q.x >= o.x - 0.5 && q.y >= o.y - 0.5 && q.x + q.w <= o.x + o.w + 0.5 && q.y + q.h <= o.y + o.h + 0.5;
  const screen = { x: l, y: 0, w: size.w - l - r, h: size.h - b };
  check(`${T}: the cards, their tags, the title and the hint are on screen, clear of the notch and the home bar`, d.cards.every((c) => inside(c.box, screen) && (!c.tagBox || inside(c.tagBox, screen))) && inside(d.title, screen) && (!d.foot || inside(d.foot, screen)) && d.pageW <= size.w, S({ screen, d }));
  check(`${T}: every text lies inside its card, nothing is cut off`, d.cards.every((c) => c.cut.length === 0 && c.parts.every((q) => inside(q, c.box))), S(d.cards.map((c) => [c.id, c.cut, c.box, c.parts.filter((q) => !inside(q, c.box))])));
  const clash = d.cards.flatMap((c) => c.parts.flatMap((a, i) => c.parts.slice(i + 1).filter((q) => ov(a, q)).map((q) => `${c.id}: ${a.cls} × ${q.cls}`)).concat(c.tagBox ? c.parts.filter((q) => ov(q, c.tagBox)).map((q) => `${c.id}: tag × ${q.cls}`) : [], c.tagBox && ov(c.tagBox, d.title) ? [`${c.id}: tag × title`] : [], c.tagBox && ov(c.tagBox, d.head) ? [`${c.id}: tag × head`] : []));
  check(`${T}: nothing on a card overlaps, the tags stay clear of the title and the timer`, clash.length === 0, clash.join(' | '));
  check(`${T}: big enough to tap, no two cards touch`, d.cards.every((c, i) => c.box.w >= 90 && c.box.h >= 44 && d.cards.slice(i + 1).every((q) => !ov(c.box, q.box))), S(d.cards.map((c) => c.box)));
  if (withGeneral) check(`${T}: only the weapon's own card carries the tag and the rim`, d.cards.map((c) => c.own).join() === 'false,true,false' && d.cards.every((c) => c.own === (c.tag !== null)), S(d.cards.map((c) => [c.id, c.own, c.tag])));
}

/** A match with only the weapon's own upgrades left: the three cards, one picked, the next wave's screen; then a mixed offer. */
async function cards(size, id) {
  const T = `${size.tag} ${WEAPONS[id].name}`, own = WEAPON_UPGRADE_IDS[id];
  const { context, page, press, started, phone } = await open(size, id);
  try {
    check(`${T}: the match starts`, started);
    check(`${T}: wave 1 cleared, the cards appear`, await clearWave(page, 1) && await waitL(page, () => window.koreez.upgrades().open, null, 10000));
    await sleep(600); // the entrance
    const d = await layout(page);
    check(`${T}: the weapon's own three, each with its icon, name, description, and a tag with the weapon's picture and name`, d.cards.map((c) => c.id).sort().join() === [...own].sort().join()
      && d.cards.every((c) => c.own && c.icon && c.tagIcon && c.tag === WEAPONS[id].name && c.name === UPGRADE_DEFS[c.id].name && c.desc === UPGRADE_DEFS[c.id].blurb && c.aria.includes(`(${WEAPONS[id].name} only)`)), S(d.cards));
    fits(T, size, d, false);
    await shot(page, `${size.tag}-cards-${id}`);
    const pick = d.cards[size.w % 3].id;
    await press(`.up-card[data-id="${pick}"]`);
    check(`${T}: a ${phone ? 'tap' : 'click'} picks it; the server confirms`, await waitL(page, (p) => window.koreez.upgrades().picked === p && window.koreez.upgrades().state.levels[p] === 1, pick, 4000), S(await page.evaluate(() => window.koreez.upgrades().state)));
    check(`${T}: the cards step aside`, await waitL(page, () => !window.koreez.upgrades().shown, null, 4000));
    // One weapon card among general ones, as most offers are (shown by the page's test hook; the server's offer is settled).
    const real = await page.evaluate((mixed) => {
      const real = window.koreez.upgrades().state;
      window.koreez.upgradesShow({ levels: {}, offer: { wave: real.offer?.wave ?? 1, cards: mixed, picked: null } });
      return real;
    }, [GENERAL_UPGRADE_IDS[size.w % 9], own[size.h % 3], GENERAL_UPGRADE_IDS[(size.w + 4) % 9]]);
    if (await waitL(page, () => window.koreez.upgrades().shown, null, 1500)) {
      await sleep(600);
      fits(`${T}, mixed offer`, size, await layout(page), true);
      await shot(page, `${size.tag}-mixed-${id}`);
    } else check(`${T}: the mixed offer shows`, false);
    await page.evaluate((real) => window.koreez.upgradesShow(real), real);
    check(`${T}: wave 2 begins with the upgrade in the player's build`, await waitL(page, (p) => window.koreez.survival().state?.wave === 2 && window.koreez.survival().state.phase === 'wave' && window.koreez.upgrades().state.levels[p] === 1 && !window.koreez.upgrades().shown, pick, 20000));
    if (phone) {
      await waitL(page, () => document.querySelector('.sv-banner')?.hidden && window.koreez.bots().length > 0, null, 12000);
      const m = await page.evaluate(measure, { MIDDLE });
      check(`${T}: no new permanent panel: info HUD under 15% (${m.permPct.toFixed(1)}%)`, m.permPct < 15);
      info(`${T}: perm ${m.permPct.toFixed(1)}%  touch ${m.touchPct.toFixed(1)}%  middle ${m.midInfoPct.toFixed(1)}%`);
    } else {
      check(`${T}: the next offer: the number key picks too`, await clearWave(page, 2) && await waitL(page, () => window.koreez.upgrades().open, null, 10000));
      const next = (await page.evaluate(() => window.koreez.upgrades().cards))[1];
      await page.keyboard.press('2');
      check(`${T}: key 2 took the second card`, await waitL(page, (p) => window.koreez.upgrades().picked === p, next, 4000), next);
    }
    check(`${T}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T}: the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
    await shot(page, `${size.tag}-error-${id}`)?.catch(() => {});
  }
  await context.close();
}

/**
 * Stands `d` m from a zombie on clear ground, facing it (or `off` radians beside it). `alone`: nobody else within reach. `along`: at least so many zombies
 * within the plasma bolt's width. `crowd`: the one with most others around it. Returns its id, or null if there is no such spot now.
 */
const place = (page, d, { off = 0, alone = false, along = 1, crowd = false } = {}) => page.evaluate(([d, off, alone, along, crowd]) => {
  const k = window.koreez, w = k.world(), list = k.bots();
  const near = (z) => list.filter((o) => Math.hypot(o.targetX - z.targetX, o.targetZ - z.targetZ) < 4).length;
  for (const z of crowd ? [...list].sort((a, b) => near(b) - near(a)) : list) {
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, x = z.targetX + Math.sin(a) * d, zz = z.targetZ + Math.cos(a) * d, y = w.ground.sample(x, zz);
      if (Math.abs(y - z.y) > 0.5) continue;
      const ray = (dx, dz, m) => w.collision.raycastSolid(x, y + 0.62, zz, dx, dz, m);
      if ([0, 1, 2, 3, 4, 5, 6, 7].some((q) => ray(Math.sin(q * Math.PI / 4), Math.cos(q * Math.PI / 4), 0.9) < 0.9)) continue;
      const yaw = a + Math.PI + off;
      if (ray(-Math.sin(a), -Math.cos(a), d + 4) < d + (along > 1 ? 4 : 0) || (off && ray(Math.sin(yaw), Math.cos(yaw), d) < d)) continue;
      if (alone && list.some((o) => o.id !== z.id && Math.hypot(o.targetX - x, o.targetZ - zz) < 9)) continue;
      const inLine = list.filter((o) => { const dx = o.targetX - x, dz = o.targetZ - zz, f = dx * Math.sin(yaw) + dz * Math.cos(yaw); return f > 1 && f < d + 4 && Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < 0.6; }).length;
      if (inLine < along && !off) continue;
      k.teleport(x, zz, yaw);
      return z.id;
    }
  }
  return null;
}, [d, off, alone, along, crowd]);
/** Places the player and shoots once; what the server sent and what the page drew. A few tries: the zombies walk about. */
async function shoot(page, d, how, good, { tries = 12, wait = 900, file = null, at = 200 } = {}) {
  let r = { none: true };
  for (let i = 0; i < tries; i++) {
    await sleep(await page.evaluate(() => window.koreez.weapon().cooldown * 1000 + 60));
    const id = await place(page, d, how);
    if (id === null) { await sleep(600); continue; }
    await waitL(page, () => { const a = window.koreez.aim(); return Math.abs(Math.sin(a.yaw - a.cameraYaw)) < 0.012; }, null, 1500);
    await sleep(80);
    const before = await page.evaluate(() => ({ w: window.koreez.weapon(), target: window.koreez.aim().target }));
    page.hits.length = 0; page.shotsSeen.length = 0;
    await page.evaluate(() => {
      window.__crit = false;
      const x = document.querySelector('.crosshair');
      const o = new MutationObserver(() => { if (x.classList.contains('xh-crit')) window.__crit = true; });
      o.observe(x, { attributes: true, subtree: true });
      setTimeout(() => o.disconnect(), 1500);
      window.koreez.swing();
    });
    if (file) { await sleep(at); await shot(page, file); }
    await sleep(wait);
    const after = await page.evaluate(() => ({ w: window.koreez.weapon(), critMark: window.__crit }));
    const n = (k) => after.w.sparks[k] - before.w.sparks[k];
    r = { id, target: before.target, hits: page.hits.map((h) => ({ ...h })), shots: page.shotsSeen.map((s) => s.m), at: page.shotsSeen.map((s) => s.t), critMark: after.critMark, bolts: after.w.fx.played.bolts - before.w.fx.played.bolts, arcs: after.w.fx.played.arcs - before.w.fx.played.arcs, lastBolt: after.w.fx.played.lastBolt, echo: n('echo'), pulse: n('pulse'), crit: n('crit'), shock: n('shock') };
    if (good(r)) return r;
  }
  return r;
}

async function effects(id) {
  const w = WEAPONS[id], T = w.name, mods = upgradeMods(maxed(id));
  const { context, page, started } = await open({ tag: 'desktop', w: 1280, h: 720 }, id);
  try {
    check(`${T}: the match starts, with every upgrade of its own`, started && await waitL(page, (want) => JSON.stringify(Object.entries(window.koreez.upgrades().state.levels).sort()) === want, S(Object.entries(maxed(id)).sort()), 5000), S(await page.evaluate(() => window.koreez.upgrades().state)));
    await waitL(page, () => window.koreez.bots().length >= 7, null, 20000);
    await waitL(page, () => document.querySelector('.sv-banner')?.hidden, null, 12000);
    if (id === 'energy-pulse') {
      const wide = upgradedHalfAngle(w.shape.halfAngle, mods), side = (w.shape.halfAngle + wide) / 2;
      const a = await shoot(page, 5, { alone: true }, (r) => r.hits.length === 2, { file: 'effect-echo-pulse', at: 480 });
      check(`${T}: Echo Pulse: a second, weaker pulse (${w.damage[0]} then ${w.damage[0] * mods.echoShare}), drawn once`, a.hits?.map((h) => h.dmg).join() === `${w.damage[0]},${w.damage[0] * mods.echoShare}` && a.pulse === 1 && a.echo === 1 && a.shots.length === 1, S(a));
      check(`${T}: Force Wave: the pulse pushes ${COMBAT.survivalKnockback.normal} m × ${mods.knockFactor}, the echo does not push`, Math.abs(a.hits?.[0].knock - COMBAT.survivalKnockback.normal * mods.knockFactor) < 0.02 && !a.hits[1].knock, S(a.hits));
      const b = await shoot(page, 5, { alone: true, off: side }, (r) => r.target && r.hits.length > 0);
      check(`${T}: Wide Pulse: a zombie ${Math.round(side * 180 / Math.PI)}° beside the aim: reticle on target, hit`, b.target && b.hits?.[0]?.id === b.id, S(b));
      const c = await shoot(page, 5, { alone: true, off: wide + 0.12 }, (r) => !r.target && r.hits?.length === 0);
      check(`${T}: …and beyond the wide cone (${Math.round(wide * 180 / Math.PI)}°): no target, no hit`, c.target === false && c.hits.length === 0, S(c));
    }
    if (id === 'plasma-blaster') {
      const a = await shoot(page, 9, { along: 2 }, (r) => r.shots?.[0]?.[4].length >= 2 && r.shots.length === 2, { file: 'effect-piercing-twin', at: 215, tries: 40 });
      check(`${T}: Piercing Shot: one bolt goes through ${a.shots?.[0]?.[4].length} zombies, each hit once for ${w.damage[0]} (or ${w.damage[0] * 2}, a critical hit)`, a.shots?.[0]?.[4].length >= 2 && a.shots[0][4].every((z) => { const own = a.hits.filter((h) => h.id === z); return own.length >= 1 && own.length <= 2 && [w.damage[0], w.damage[0] * 2].includes(own[0].dmg); }), S(a));
      check(`${T}: Twin Shot: a second bolt, half the damage, drawn from the same shot`, a.bolts === 2 && a.shots?.length === 2 && a.hits.some((h) => h.dmg === w.damage[0] * mods.twinShare || h.dmg === w.damage[0] * mods.twinShare * 2), S(a));
      const b = await shoot(page, 6, {}, (r) => r.hits?.some((h) => h.effects & HIT_CRIT), { tries: 30 });
      check(`${T}: Critical Charge: double damage, a burst on the zombie and the golden hit marker`, b.hits?.some((h) => (h.effects & HIT_CRIT) && [w.damage[0] * 2, w.damage[0]].includes(h.dmg)) && b.crit >= 1 && b.critMark, S(b));
      const c = await shoot(page, 6, {}, (r) => r.hits?.length > 0 && !r.hits.some((h) => h.effects & HIT_CRIT), { tries: 20 });
      check(`${T}: an ordinary hit has the ordinary marker`, c.hits?.length > 0 && c.crit === 0 && !c.critMark, S(c));
    }
    if (id === 'arc-blaster') {
      // Let them gather round us, then step back and shoot the crowd.
      const want = chainDamage(w.damage, mods), n = want.length;
      await page.evaluate(() => { const p = window.koreez.player().position; window.koreez.teleport(p.x, p.z); });
      await waitL(page, () => { const l = window.koreez.bots(), p = window.koreez.player().position; return l.filter((o) => Math.hypot(o.targetX - p.x, o.targetZ - p.z) < 3.5).length >= 6; }, null, 40000);
      const a = await shoot(page, 7, { crowd: true }, (r) => r.shots?.[0]?.[4].length === n, { file: 'effect-extended-chain', at: 260, tries: 20 });
      check(`${T}: Extended Chain and Overload: ${n} different zombies for ${want.map(Math.round).join(', ')}`, a.shots?.[0]?.[4].length === n && new Set(a.hits.map((h) => h.id)).size === n && a.hits.every((h, i) => Math.abs(h.dmg - want[i]) <= 0.51), S(a));
      check(`${T}: the lightning is drawn to every one of them, once (the first stroke forks)`, a.arcs === n + 1 && a.shots?.length === 1, S(a));
      check(`${T}: Paralysis: every zombie hit is marked, with sparks on it`, a.hits?.every((h) => h.effects & HIT_SHOCK) && a.shock === n, S(a));
    }
    check(`${T}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T}: the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
  }
  await context.close();
}

for (const id of weapons) {
  if (part === 'effects') await effects(id);
  else for (const size of SIZES) await cards(size, id);
}
await browser.close();
console.log(failed ? `\n${passed} passed, ${failed} check(s) FAILED` : `\nAll ${passed} checks passed`);
process.exit(failed ? 1 : 0);
