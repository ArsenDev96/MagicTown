// Phase 3.21.8: the selectable Survival weapons in a real Chrome page: the lobby's selector, the three weapons played in real rooms with a
// second (raw) player, reconnect, rematch, the reticle and the hit marker, and the eight landscape phone sizes with real taps and HUD coverage.
//
//   node tools/tests/weapons-ui.mjs [serverUrl=http://localhost:3385/] [--parts energy-pulse,plasma-blaster,arc-blaster,memory,phones] (desktop: the first four) [--only 667x320,844x340n] [--shots DIR]
//
// Server (production build first): zombies that walk up slowly, do not die and hardly hurt, so every shot can be set up:
//   PORT=3385 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":600000,"playerHealth":100000,"soloZombies":[6,6,6,6,6],"zombiesPerExtraPlayer":0,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":40000,"speed":1.4,"damage":1}},"zombieClearOfPlayers":12,"maxActive":6}' \
//   node server/index.ts
// Look at the screenshots: boxes cannot say whether a weapon is readable.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { measure, MIDDLE } from './hud-coverage.mjs';
import { WEAPON_IDS, WEAPONS } from '../../shared/weapons.ts';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
const shots = opt('--shots');
const only = opt('--only')?.split(',') ?? null;
const parts = opt('--parts')?.split(',') ?? ['desktop', 'phones'];
const base = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3385/').replace(/\/?$/, '/');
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

let failed = 0, passed = 0;
const fails = [];
const check = (name, ok, extra = '') => { if (ok) passed++; else { failed++; fails.push(name); } console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== '' && !ok ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const waitL = (p, fn, arg = null, ms = 30000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(30); } };

function raw(name) {
  return new Promise((resolve, reject) => {
    const s = io(new URL(base).origin, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'wu' + Math.random().toString(36).slice(2, 12) } });
    const c = { s, room: null, init: null, ev: [], seq: 0, sw: 0 };
    s.onAny((ev, msg) => { if (ev !== 'bots:state' && ev !== 'player:moved') c.ev.push({ ev, msg, t: Date.now() }); });
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', (m) => { c.init = m; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', reject);
    s.once('room:state', () => resolve(c));
    c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false }));
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = (reach, yaw) => s.emit('player:swing', [++c.sw, reach, yaw]);
    c.close = () => s.close();
  });
}

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });

/** A page that keeps every zombie:hit and weapon:shot the server sends it, with the time. */
async function open(options, label) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.errors = [];
  page.hits = [];
  page.shotsSeen = [];
  page.hp = new Map();
  page.on('pageerror', (e) => page.errors.push(`${label}: ${e}`));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    if (typeof payload !== 'string') return;
    if (payload.startsWith('42["zombie:hit"')) { // [8]: the damage, from the zombie's health before
      const m = JSON.parse(payload.slice(2))[1];
      m[8] = (page.hp.get(m[0]) ?? m[2]) - m[1];
      page.hp.set(m[0], m[1]);
      page.hits.push({ t: Date.now(), m });
    }
    if (payload.startsWith('42["weapon:shot"')) page.shotsSeen.push({ t: Date.now(), m: JSON.parse(payload.slice(2))[1] });
  }));
  return { context, page };
}
const lobby = (p) => p.evaluate(() => window.koreez.lobby());
const weapon = (p) => p.evaluate(() => window.koreez.weapon());

/** From the welcome screen to a new Survival room's lobby. */
async function toRoom(page, nick, press) {
  await page.goto(base);
  await page.waitForSelector('#nickname', { state: 'visible', timeout: 90000 });
  await page.fill('#nickname', nick);
  await press('#play');
  await waitL(page, () => window.koreez?.lobby().link === 'connected');
  await press('.lb-card[data-mode="survival"] .lb-card-btn');
  await page.waitForSelector('#lb-create-go', { state: 'visible' });
  await press('#lb-create-go');
  return waitL(page, () => window.koreez.lobby().screen === 'room' && window.koreez.lobby().weapons.shown);
}
async function startMatch(page, press, friends = []) {
  page.hp.clear();
  for (const f of friends) await f.req('room:ready', true);
  if (await page.evaluate(() => !window.koreez.lobby().ready.pressed)) await press('#lb-ready');
  await waitL(page, () => window.koreez.lobby().start.enabled, null, 8000);
  await press('#lb-start');
  const ok = await waitL(page, () => window.koreez.lobby().playing && window.koreez.round().controller && window.koreez.survival().state?.phase === 'wave', null, 60000);
  await page.evaluate(() => {
    window.koreez.snowfall(false);
    if (matchMedia('(pointer: coarse)').matches) return;
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('app') });
    document.dispatchEvent(new Event('pointerlockchange'));
  });
  return ok;
}
const zombies = (page) => page.evaluate(() => window.koreez.bots().length);

/** Puts the page's player `d` metres from a zombie with a clear line (or behind a solid: `blocked`), facing it; the zombie's id, or null. */
const lineUp = (page, d, { blocked = false, crowd = false, alone = false } = {}) => page.evaluate(([d, blocked, crowd, alone]) => {
  const k = window.koreez, w = k.world(), list = k.bots();
  const near = (z) => list.filter((o) => Math.hypot(o.targetX - z.targetX, o.targetZ - z.targetZ) < 3.5).length;
  for (const z of crowd ? [...list].sort((a, b) => near(b) - near(a)) : list) {
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, x = z.targetX + Math.sin(a) * d, zz = z.targetZ + Math.cos(a) * d, y = w.ground.sample(x, zz);
      if (Math.abs(y - z.y) > 0.5) continue;
      const ray = (dx, dz, m) => w.collision.raycastSolid(x, y + 0.62, zz, dx, dz, m);
      if ([0, 1, 2, 3, 4, 5, 6, 7].some((q) => ray(Math.sin(q * Math.PI / 4), Math.cos(q * Math.PI / 4), 0.6) < 0.6)) continue; // room to stand
      if (alone && list.some((o) => o.id !== z.id && Math.hypot(o.targetX - x, o.targetZ - zz) < d + 0.5)) continue; // nobody else in reach
      const free = ray(-Math.sin(a), -Math.cos(a), d);
      if (blocked ? free > d - 2 : free < d) continue;
      if (!blocked && !crowd && list.some((o) => { // nobody else in the way
        if (o.id === z.id) return false;
        const rx = o.targetX - x, rz = o.targetZ - zz, f = -(rx * Math.sin(a) + rz * Math.cos(a));
        return f > 0 && f < d + 1 && Math.abs(-rx * Math.cos(a) + rz * Math.sin(a)) < 1.8;
      })) continue;
      k.teleport(x, zz, a + Math.PI);
      return { id: z.id, x, z: zz };
    }
  }
  return null;
}, [d, blocked, crowd, alone]);

/** Lines up, waits until the page agrees (or not) that something is in reach, shoots once and returns the server's hits. */
async function shoot(page, d, how = {}, wait = 900, tries = 6) {
  await sleep(await page.evaluate(() => window.koreez.weapon().cooldown * 1000 + 60));
  const at = await lineUp(page, d, how);
  if (!at) return { at };
  await waitL(page, () => { const a = window.koreez.aim(); return Math.abs(Math.sin(a.yaw - a.cameraYaw)) < 0.012; }, null, 1500); // the camera catches up with the teleport
  await page.evaluate(([id, d]) => { // the zombie walked on meanwhile: the same distance again, facing it
    const k = window.koreez, z = k.bots().find((b) => b.id === id), p = k.player().position;
    if (!z) return;
    const dx = z.targetX - p.x, dz = z.targetZ - p.z, f = 1 - d / (Math.hypot(dx, dz) || 1);
    k.teleport(p.x + dx * f, p.z + dz * f, Math.atan2(dx, dz));
  }, [at.id, d]);
  if (how.hold) await page.keyboard.down(how.hold);
  await sleep(how.hold ? 160 : 90);
  const before = await page.evaluate(([id, d]) => {
    const k = window.koreez, p = k.player().position, z = k.bots().find((b) => b.id === id);
    return { aim: k.aim(), w: k.weapon(), d: z ? Math.hypot(z.targetX - p.x, z.targetZ - p.z) : -1, free: z ? k.world().collision.raycastSolid(p.x, p.y + 0.62, p.z, (z.targetX - p.x) / Math.hypot(z.targetX - p.x, z.targetZ - p.z), (z.targetZ - p.z) / Math.hypot(z.targetX - p.x, z.targetZ - p.z), d) : -1 }; // how far it is now, and the first solid on the way
  }, [at.id, d]);
  // The zombies walk on, and the town is full of corners: if this is no longer the shot that was asked for, line up again.
  if (!how.hold && tries > 1 && (Math.abs(before.d - d) > 0.45 || (how.blocked ? before.free > before.d - 1.5 : before.free < d - 0.1))) return shoot(page, d, how, wait, tries - 1);
  page.hits.length = 0; page.shotsSeen.length = 0;
  await page.evaluate(() => {
    window.__mark = false;
    const seen = new MutationObserver(() => { if (document.querySelector('.crosshair').classList.contains('xh-hitting')) window.__mark = true; });
    seen.observe(document.querySelector('.crosshair'), { attributes: true, subtree: true });
    setTimeout(() => seen.disconnect(), 1500);
    window.koreez.swing();
  });
  if (how.shotAt) { await sleep(how.shotAt); if (how.file && shots) await page.screenshot({ path: join(shots, how.file) }); }
  let speed = 0;
  if (how.hold) { speed = await page.evaluate(() => { const v = window.koreez.player().velocity; return Math.hypot(v.x, v.z); }); await sleep(180); await page.keyboard.up(how.hold); }
  await sleep(wait);
  const w = await weapon(page);
  const mark = await page.evaluate(() => window.__mark);
  return { at, speed, before, w, mark, hits: page.hits.map((h) => h.m), shot: page.shotsSeen[0]?.m ?? null };
}
const TEXT = { 'energy-pulse': ['25', '7.8'], 'plasma-blaster': ['40', '18'], 'arc-blaster': ['30·20·10', '10'] };
const HELD = { 'energy-pulse': 'orb', 'plasma-blaster': 'plasma', 'arc-blaster': 'arc' };

async function desktop(ids) {
  const T = 'desktop';
  const { context, page } = await open({ viewport: { width: 1280, height: 720 } }, T);
  const press = (sel) => page.locator(sel).first().click();
  const mate = await raw('Mira');
  try {
    check(`${T} the Survival lobby shows the weapon selector`, await toRoom(page, 'Zap', press));
    let l = await lobby(page);
    check(`${T} three weapons with their names, damage and range`, l.weapons.buttons.length === 3 && l.weapons.buttons.every((b) => b.text.includes(WEAPONS[b.id].name) && TEXT[b.id].every((t) => b.text.includes(t))), JSON.stringify(l.weapons.buttons));
    check(`${T} Energy Pulse is chosen at first`, l.weapons.buttons.map((b) => b.checked).join() === 'true,false,false' && l.weapons.note === WEAPONS['energy-pulse'].blurb, JSON.stringify(l.weapons));
    await mate.req('room:join', l.room.code);
    await mate.req('room:weapon', 'arc-blaster');
    check(`${T} the other player's weapon shows in the list, ours is untouched`, await waitL(page, () => window.koreez.lobby().weapons.members.join() === 'energy-pulse,arc-blaster', null, 4000), JSON.stringify((await lobby(page)).weapons.members));
    // Headless Chrome has no pointer lock: say it is locked (the reticle shows then), and hide the menu that opens without it.
    await page.evaluate(() => { document.getElementById('esc-menu').style.setProperty('display', 'none', 'important'); });

    for (const id of ids) {
      const w = WEAPONS[id], t = `${T} ${w.name}:`;
      await press(`.lb-wp-btn[data-weapon="${id}"]`);
      check(`${t} one click chooses it (tick, line of text, the character holds it, the other player sees it)`, await waitL(page, ([id, blurb, held]) => {
        const s = window.koreez.lobby().weapons;
        return s.buttons.filter((b) => b.checked).map((b) => b.id).join() === id && s.note === blurb && s.held === held;
      }, [id, w.blurb, HELD[id]], 5000) && await waitFor(() => mate.room.members.find((m) => m.name === 'Zap')?.weapon === id), JSON.stringify((await lobby(page)).weapons));
      await sleep(700);
      if (shots) await page.screenshot({ path: join(shots, `desktop-lobby-${id}.png`) });
      check(`${t} the match starts`, await startMatch(page, press, [mate]));
      check(`${t} the player holds it in the match, its cooldown and range are its own`, await waitL(page, ([id, held, cd, r]) => { const w = window.koreez.weapon(); return w.primary === id && w.held === held && Math.abs(w.cooldown - cd) < 1e-6 && Math.abs(w.range - r) < 1e-6; }, [id, HELD[id], w.cooldownMs / 1000, w.range], 8000), JSON.stringify(await weapon(page)));
      const refused = await page.evaluate(() => new Promise((r) => { const b = document.querySelector('.lb-wp-btn:not([aria-checked="true"])'); r(b.disabled); }));
      check(`${t} no change during the match`, refused && (await mate.req('room:weapon', 'energy-pulse')).ok === false);
      const other = await weapon(page);
      check(`${t} the other player's Arc Blaster is in their hand`, other.others[0]?.primary === 'arc-blaster' && other.others[0]?.held === 'arc', JSON.stringify(other.others));
      await waitFor(async () => (await zombies(page)) >= 6, 15000);
      await waitL(page, () => document.querySelector('.sv-banner')?.hidden, null, 12000); // a clear view for the screenshots

      const reach = w.range;
      const far = await shoot(page, reach - 0.6, { shotAt: id === 'plasma-blaster' ? 260 : id === 'arc-blaster' ? 230 : 330, file: `desktop-${id}-far.png` });
      check(`${t} hits at ${(reach - 0.6).toFixed(1)} m for ${w.damage[0]}: reticle on target, server hit, hit marker`, far.at && far.before.aim.target && far.hits.length >= 1 && far.hits[0][0] === far.at.id && far.hits[0][8] === w.damage[0] && far.mark, JSON.stringify(far));
      const near = await shoot(page, 2.2);
      check(`${t} hits close up`, near.at && near.hits[0]?.[8] === w.damage[0], JSON.stringify(near));
      const out = await shoot(page, reach + 1.2, { alone: true });
      check(`${t} out of range: no target, no hit, no marker`, out.at && !out.before.aim.target && !out.hits.some((h) => h[0] === out.at.id) && (out.hits.length > 0 || !out.mark), JSON.stringify(out));
      const wall = await shoot(page, Math.min(reach - 0.5, 7), { blocked: true });
      if (wall.at) check(`${t} a solid in between: no target, no hit`, !wall.hits.some((h) => h[0] === wall.at.id), JSON.stringify(wall));
      else info(`${t} no zombie behind a solid to try this time`);

      if (id === 'plasma-blaster') {
        check(`${t} one bolt per shot, one zombie per bolt, no knockback, a plasma splash`, far.hits.length === 1 && !far.hits[0][7] && far.w.fx.played.bolts > far.before.w.fx.played.bolts && far.shot?.[1] === 1, JSON.stringify({ hits: far.hits, fx: far.w.fx }));
        check(`${t} the reticle is the tight one`, far.w.crosshair.includes('xh-line'));
      }
      if (id === 'arc-blaster') {
        // Let them gather round us, then step back and shoot the crowd.
        const p = await page.evaluate(() => { const p = window.koreez.player().position; return { x: p.x, z: p.z }; });
        await page.evaluate((p) => window.koreez.teleport(p.x, p.z), p);
        await waitFor(async () => page.evaluate(() => { const l = window.koreez.bots(); return l.some((z) => l.filter((o) => Math.hypot(o.targetX - z.targetX, o.targetZ - z.targetZ) < 3.5).length >= 4); }), 45000);
        // They go for either player, so the third may stand too far off: a few tries until three are close enough together.
        let chain;
        for (let i = 0; i < 5; i++) { chain = await shoot(page, 6.5, { crowd: true, shotAt: 230, file: 'desktop-arc-blaster-chain.png' }, 500); if (chain.shot?.[4].length === 3) break; }
        check(`${t} three different zombies for 30, 20 and 10, with lightning between them`, chain.at && chain.hits.map((h) => h[8]).join() === '30,20,10' && new Set(chain.hits.map((h) => h[0])).size === 3 && chain.w.fx.played.arcs >= chain.before.w.fx.played.arcs + 3 && chain.shot?.[4].length === 3, JSON.stringify(chain));
        check(`${t} no knockback; the reticle is the turned one`, chain.hits?.every((h) => !h[7]) && chain.w.crosshair.includes('xh-chain'), JSON.stringify(chain.hits));
      }
      if (id === 'energy-pulse') check(`${t} knocks back, and none of the new effects play`, near.hits.some((h) => h[7] > 0) && near.w.fx.played.bolts === 0 && near.shot === null, JSON.stringify(near));

      // On the move: backwards, sideways and forwards, the shot goes where the reticle points.
      for (const [key, how] of [['KeyS', 'retreating'], ['KeyA', 'strafing'], ['KeyW', 'advancing']]) {
        let m;
        for (let i = 0; i < 3; i++) { // strafing can carry the aim past the zombie: a few tries
          m = await shoot(page, 4.5, { hold: key }, 500);
          if (m.hits?.length) break;
        }
        check(`${t} hits while ${how}`, m.at && m.speed > 1 && m.hits[0]?.[8] === w.damage[0], JSON.stringify(m));
      }

      // The cooldown: hammer the attack for five seconds and count what the server lets through.
      await sleep(1500);
      const T0 = Date.now(), swings0 = await page.evaluate(() => window.koreez.player().swings);
      while (Date.now() - T0 < 5000) { await page.evaluate(() => window.koreez.swing()); await sleep(40); }
      const n = await page.evaluate(() => window.koreez.player().swings) - swings0, most = Math.floor(5000 / w.cooldownMs) + 1;
      check(`${t} hammering for 5 s gives one attack per ${w.cooldownMs} ms`, n <= most + 1 && n >= most - 2, `${n} of ${most}`);

      if (id !== 'energy-pulse') {
        // The other player shoots: everyone sees the bolt or the lightning (theirs is the Arc Blaster).
        const at = await lineUp(page, 5);
        const f0 = await weapon(page);
        if (at) {
          mate.move(at.x + 0.6, await page.evaluate(() => window.koreez.player().position.y), at.z, 0);
          await sleep(400);
          mate.swing(10, await page.evaluate(() => window.koreez.aim().yaw));
          check(`${t} the other player's lightning is drawn`, await waitFor(async () => (await weapon(page)).fx.played.arcs > f0.fx.played.arcs, 2500), JSON.stringify((await weapon(page)).fx));
        }
        // A dropped connection mid-match: the weapon stays.
        await page.evaluate(() => window.koreez.netDrop());
        await sleep(400);
        check(`${t} still in hand after the connection dropped`, await waitL(page, (id) => window.koreez.net().status === 'connected' && window.koreez.net().you?.weapon === id && window.koreez.weapon().primary === id, id, 15000), JSON.stringify(await page.evaluate(() => window.koreez.net().you)));
        const again = await shoot(page, 5);
        check(`${t} and it still shoots`, again.at && again.hits[0]?.[8] === w.damage[0], JSON.stringify(again));
      }
      // The match ends; back in the lobby the weapon is still chosen, can be changed, and the next match is played with the new one.
      await page.evaluate(() => { delete document.pointerLockElement; document.dispatchEvent(new Event('pointerlockchange')); });
      const host = mate.room.hostId === mate.room.you; // the host's place went to the other player while we were away
      if (host) await mate.req('room:end'); else await page.evaluate(() => document.getElementById('esc-end').click());
      check(`${t} back in the lobby after the match, the weapon still chosen`, await waitL(page, (id) => window.koreez.lobby().visible && window.koreez.lobby().room.phase === 'waiting' && window.koreez.lobby().weapons.buttons.find((b) => b.checked)?.id === id, id, 15000));
      const next = WEAPON_IDS[(WEAPON_IDS.indexOf(id) + 1) % 3];
      await press(`.lb-wp-btn[data-weapon="${next}"]`);
      check(`${t} the choice is open again`, await waitL(page, (id) => window.koreez.lobby().weapons.buttons.find((b) => b.checked)?.id === id, next, 5000));
      page.hp.clear();
      await mate.req('room:ready', true);
      await press('#lb-ready');
      await sleep(300);
      if (host) await mate.req('room:start'); else await press('#lb-start');
      check(`${t} the rematch is played with ${WEAPONS[next].name}`, await waitL(page, ([id, held]) => window.koreez.lobby().playing && window.koreez.weapon().primary === id && window.koreez.weapon().held === held && window.koreez.survival().state?.phase === 'wave', [next, HELD[next]], 40000));
      check(`${t} the choice is remembered in this browser`, await page.evaluate(() => localStorage.getItem('avz.weapon.v1')) === next);
    }
    check(`${T} no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T} the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
    if (shots) await page.screenshot({ path: join(shots, 'desktop-error.png') }).catch(() => {});
  }
  mate.close();
  await context.close();
}

/** A later visit of the same browser; the keyboard; a mode without weapons. */
async function memory() {
  const T = 'desktop';
  const { context, page: p2 } = await open({ viewport: { width: 1280, height: 720 } }, T);
  try {
    await context.addInitScript(() => { if (!sessionStorage.getItem('set')) { localStorage.setItem('avz.weapon.v1', 'arc-blaster'); sessionStorage.setItem('set', '1'); } });
    await toRoom(p2, 'Zap2', (sel) => p2.locator(sel).first().click());
    check(`${T} a new visit's room starts with it`, await waitL(p2, () => window.koreez.lobby().weapons.buttons[2].checked, null, 5000));
    await p2.evaluate(() => document.querySelector('.lb-wp-btn[aria-checked="true"]').focus());
    await p2.keyboard.press('ArrowRight');
    check(`${T} the arrow keys choose too`, await waitL(p2, () => window.koreez.lobby().weapons.buttons[0].checked, null, 5000));
    await p2.evaluate(() => document.getElementById('lb-leave').click());
    await waitL(p2, () => window.koreez.lobby().screen === 'modes');
    await p2.click('.lb-card[data-mode="free-for-all"] .lb-card-btn');
    await p2.waitForSelector('#lb-create-go', { state: 'visible' });
    await p2.click('#lb-create-go');
    await waitL(p2, () => window.koreez.lobby().screen === 'room');
    const ffa = await lobby(p2);
    check(`${T} Free-for-All has no weapon selector`, !ffa.weapons.shown && ffa.weapons.members.length === 0 && ffa.me.note !== '', JSON.stringify(ffa.weapons));
    check(`${T} no page errors`, p2.errors.length === 0, p2.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T} the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
  }
  await context.close();
}

async function phone(size, id) {
  const w = WEAPONS[id], T = `${size.tag} ${w.name}`;
  const { context, page } = await open({
    viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr, isMobile: true, hasTouch: true,
    userAgent: size.inset
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  }, T);
  const { l = 0, r = 0, b = 0 } = size.inset ?? {};
  if (size.inset) await context.addInitScript(([l, r, b]) => { addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `:root{--sal:${l}px!important;--sar:${r}px!important;--sab:${b}px!important;--sat:0px!important}`; document.head.append(s); }); }, [l, r, b]);
  const press = (sel) => page.locator(sel).first().tap();
  try {
    check(`${T}: the lobby shows the selector`, await toRoom(page, 'Mobile', press));
    await sleep(600);
    const box = () => page.evaluate(() => {
      const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const room = document.getElementById('lb-room');
      return {
        top: room.scrollTop, scrollH: room.scrollHeight, clientH: room.clientHeight, foot: R(document.querySelector('.lb-room-foot')), me: R(document.getElementById('lb-me')),
        buttons: [...document.querySelectorAll('.lb-wp-btn')].map((e) => ({ ...R(e), over: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 })),
        customize: R(document.getElementById('lb-customize')), note: R(document.getElementById('lb-weapon-note')), pageW: document.documentElement.scrollWidth,
      };
    });
    const before = await box();
    check(`${T}: the weapon buttons are at least 44×44 and their text fits`, before.buttons.every((q) => q.w >= 44 && q.h >= 44 && !q.over), JSON.stringify(before.buttons));
    check(`${T}: all three are on screen above the footer without scrolling, clear of the notch`, before.buttons.every((q) => q.x >= l && q.x + q.w <= size.w - r && q.y >= 0 && q.y + q.h <= before.foot.y + 0.5), JSON.stringify({ b: before.buttons, foot: before.foot }));
    const ov = (a, c) => a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5;
    const all = [...before.buttons, before.customize, before.note];
    check(`${T}: nothing in the panel overlaps, no sideways scroll`, !all.some((a, i) => all.some((c, j) => j > i && ov(a, c))) && before.pageW <= size.w, JSON.stringify(all));
    await press(`.lb-wp-btn[data-weapon="${id}"]`);
    check(`${T}: a tap chooses it`, await waitL(page, (id) => window.koreez.lobby().weapons.buttons.find((b) => b.checked)?.id === id, id, 5000));
    await sleep(700);
    if (shots) await page.screenshot({ path: join(shots, `${size.tag}-lobby-${id}.png`) });
    check(`${T}: the match starts`, await startMatch(page, press));
    await waitFor(async () => (await zombies(page)) >= 6, 15000);
    await waitL(page, () => document.querySelector('.sv-banner')?.hidden, null, 12000);
    // A real tap on the attack button with zombies ahead.
    await sleep(400);
    let at = null;
    for (let i = 0; i < 6 && !at; i++) { at = await lineUp(page, Math.min(6, w.range - 0.8), { crowd: id === 'arc-blaster' }); if (!at) await sleep(700); }
    await sleep(160);
    page.hits.length = 0;
    const tap = page.locator('.tc-primary').tap();
    await sleep(id === 'energy-pulse' ? 330 : 215);
    if (shots) await page.screenshot({ path: join(shots, `${size.tag}-combat-${id}.png`) });
    await tap;
    check(`${T}: a tap on the attack button hits (server) for ${w.damage[0]}`, await waitFor(() => page.hits.some((h) => h.m[8] === w.damage[0]), 2500), JSON.stringify({ at, hits: page.hits }));
    await sleep(500);
    const m = await page.evaluate(measure, { MIDDLE });
    check(`${T}: permanent info HUD under 15% (${m.permPct.toFixed(1)}%)`, m.permPct < 15);
    check(`${T}: the reticle has the weapon's shape`, (await weapon(page)).crosshair.includes({ 'plasma-blaster': 'xh-line', 'arc-blaster': 'xh-chain', 'energy-pulse': 'crosshair' }[id]) );
    const hits = m.pieces.filter((q) => !q.key.includes('crosshair')).flatMap((q) => m.touch.filter((t) => ov(q, t)).map((t) => `${q.key} × ${t.name}`));
    check(`${T}: no info HUD piece over a touch control`, hits.length === 0, hits.join(' | '));
    check(`${T}: the attack button names the weapon`, (await page.evaluate(() => document.querySelector('.tc-primary').getAttribute('aria-label') + ' ' + document.querySelector('.tc-primary').textContent)).includes(w.name));
    info(`${T}: perm ${m.permPct.toFixed(1)}%  touch ${m.touchPct.toFixed(1)}%  middle ${m.midInfoPct.toFixed(1)}%  lobby scroll ${before.scrollH - before.clientH}px`);
    check(`${T}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  } catch (e) {
    check(`${T}: the walk-through completes`, false, String(e.stack).split('\n').slice(0, 3).join(' '));
    if (shots) await page.screenshot({ path: join(shots, `${size.tag}-error-${id}.png`) }).catch(() => {});
  }
  await context.close();
}

for (const id of WEAPON_IDS) if (parts.includes('desktop') || parts.includes(id)) await desktop([id]);
if (parts.includes('desktop') || parts.includes('memory')) await memory();
// Each size plays one weapon, in turn; --all plays all three on each.
if (parts.includes('phones')) for (const [i, s] of SIZES.entries()) for (const id of args.includes('--all') ? WEAPON_IDS : [WEAPON_IDS[(i + 1) % 3]]) await phone(s, id);
await browser.close();
console.log(failed ? `\n${passed} passed, ${failed} check(s) FAILED:\n  ${fails.join('\n  ')}` : `\nAll ${passed} weapon UI checks passed`);
process.exit(failed ? 1 : 0);
