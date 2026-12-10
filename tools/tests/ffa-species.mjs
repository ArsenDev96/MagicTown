// Phase 3.16.5 regression: species abilities in Free-for-All (no default axe).
//
//   node tools/tests/ffa-species.mjs [baseUrl] [serverUrl]
//
// baseUrl defaults to http://localhost:5173/ (the dev server; its Socket.IO server is then
// http://127.0.0.1:3001). Against a production server (`npm start`) pass its URL once. The server
// needs SOLO_TESTING=1 (the suite uses the short test round lengths and the quick-play test game).
//
// Part 1 (protocol, raw Socket.IO clients): the server decides abilities from the species the
// player was sent with; same-species players are opponents; cooldowns; a species change mid-game;
// scoring, respawn, rematch and reconnect; team mode unchanged.
// Part 2 (UI, headless Chrome, one browser per page): the species' abilities on the character, the
// ability bar, no axe anywhere, remote players, effects and sounds, equipment priority and
// restoration, and the touch controls on an emulated phone.
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { PRIMARIES, SPECIALS, STOMP, TELEPORT, abilitiesFor, kitFor } from '../../shared/abilities.ts';
import { MODES } from '../../shared/modes.ts';
import { RESPAWN_MS, SPAWN_PROTECTION_MS } from '../../shared/protocol.ts';

const args = process.argv.slice(2);
const base = args[0] ?? 'http://localhost:5173/';
const serverUrl = args[1] ?? (base.includes(':5173') ? 'http://127.0.0.1:3001' : base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => {
  section = n;
  console.log(`\n--- ${n}`);
};
const errors = [];
const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(15);
  }
};
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = (body = 'golden') => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none' });
const ZOMBIE = (body = 'lime') => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie' });
const rand = () => Math.random().toString(36).slice(2, 12);
const FFA = 'free-for-all';
const AVZ = 'aliens-vs-zombies';
const AGAIN_MS = RESPAWN_MS + SPAWN_PROTECTION_MS + 300;

// --- Raw clients -------------------------------------------------------------------------------
const clients = new Set();
function client(name, { session = 'ffa' + rand(), look } = {}) {
  return new Promise((resolve, reject) => {
    const auth = { name, session };
    if (look) auth.look = look;
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
    const c = { s, name, session, room: undefined, states: [], ev: [], init: null, inits: 0, seq: 0, swings: 0, specials: 0 };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; c.states.push(r); });
    s.on('world:init', (m) => { c.init = m; c.inits++; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    c.req = async (ev, ...a) => {
      const n = c.states.length;
      const r = await s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
      if (r.ok) await waitFor(() => c.states.length > n, 600);
      return r;
    };
    c.id = () => c.init?.you.id;
    c.me = () => c.room?.members.find((m) => m.id === c.room.you) ?? null;
    c.round = () => c.room?.round ?? null;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = () => s.emit('player:swing', ++c.swings);
    c.special = (x = 0, y = 0, z = 0) => s.emit('ability:special', [++c.specials, x, y, z]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
/** A room of raw clients with the given looks, everyone ready; the first one hosts. */
async function roomOf(specs, settings = { mode: FFA, roundSeconds: 40 }) {
  const cs = [];
  for (const [n, look] of specs) cs.push(await client(n, { look }));
  const [h, ...g] = cs;
  await h.req('room:create', settings);
  for (const x of g) await x.req('room:join', h.room.code);
  for (const x of cs) await x.req('room:ready', true);
  return cs;
}
async function play(h, all) {
  const r = await h.req('room:start', all.length === 1 ? { solo: true } : {});
  const ok = r.ok && (await waitFor(() => all.every((c) => c.room?.round?.state === 'active' && c.init?.you), 8000));
  if (!ok) return null;
  for (const c of all) c.move(c.init.you.x, 0, c.init.you.z, 0);
  await sleep(120);
  return h.round();
}
/** `a` swings; resolves with the player:ko it sees for `victim` (or null) within `ms`. */
async function swingAt(a, victim, ms = 1000) {
  const t0 = Date.now();
  a.swing();
  const ok = await waitFor(() => a.since('player:ko', t0).some((e) => e.msg[0] === victim.id()), ms);
  return ok ? a.since('player:ko', t0).find((e) => e.msg[0] === victim.id()).msg : null;
}

// =============================================================================================
// Part 1: protocol
// =============================================================================================
head('0 server');
{
  const probe = await client('Probe');
  await probe.req('room:create', {});
  const solo = probe.room.soloTesting;
  check('the server runs with SOLO_TESTING (needed by this suite)', solo === true);
  probe.close();
  if (!solo) {
    console.log('\nStart the server with SOLO_TESTING=1.');
    process.exit(1);
  }
}

head('1 the shared definitions');
{
  const ffa = MODES[FFA], avz = MODES[AVZ];
  check('Free-for-All, alien: Energy Pulse + Teleport', kitFor(null, 'alien').primary === 'energy-pulse' && kitFor(null, 'alien').special === 'teleport');
  check('Free-for-All, zombie: Zombie Swipe + Zombie Stomp', kitFor(null, 'zombie').primary === 'zombie-swipe' && kitFor(null, 'zombie').special === 'zombie-stomp');
  check('Free-for-All: nobody has the axe', !['alien', 'zombie'].some((s) => abilitiesFor(ffa, null, s).primary === 'axe'));
  check('Aliens vs. Zombies: the team decides, whatever the look', abilitiesFor(avz, 'aliens', 'zombie').primary === 'energy-pulse' && abilitiesFor(avz, 'zombies', 'alien').special === 'zombie-stomp');
  check('configurations kept (Energy Pulse 2.6 m / 650 ms, Swipe 2.0 m / 480 ms, Teleport 6 s, Stomp 8 s)', PRIMARIES['energy-pulse'].range === 2.6 && PRIMARIES['energy-pulse'].cooldownMs === 650 && PRIMARIES['zombie-swipe'].range === 2.0 && PRIMARIES['zombie-swipe'].cooldownMs === 480 && SPECIALS.teleport.cooldownMs === 6000 && SPECIALS['zombie-stomp'].cooldownMs === 8000);
}

head('2 Free-for-All abilities on the server');
let Al1, Al2, Zo1, Zo2;
{
  [Al1, Al2, Zo1, Zo2] = await roomOf([['Ada', ALIEN('golden')], ['Abel', ALIEN('cherry')], ['Zoe', ZOMBIE('lime')], ['Zack', ZOMBIE('lilac')]], { mode: FFA, roundSeconds: 60 });
  const r = await play(Al1, [Al1, Al2, Zo1, Zo2]);
  const all = [Al1, Al2, Zo1, Zo2];
  check('a Free-for-All round with two aliens and two zombies starts', !!r);
  check('world:init: no team, and a special (cooldown 0) for everyone', all.every((c) => c.init.you.team == null && c.init.you.special === 0 && c.init.teamScores === undefined));
  check('nobody is on a team in the room either', all.every((c) => c.me()?.team === null));

  // --- Energy Pulse (an alien): 2.6 m, a narrow cone; it tags another alien (same species = opponents).
  Al1.move(40, 0, 40, 0);
  Al2.move(40, 0, 42.3, 0); // 2.3 m ahead: out of the old axe's reach (1.7 m)
  await sleep(150);
  const k1 = await swingAt(Al1, Al2);
  check('an alien\'s Energy Pulse tags another ALIEN 2.3 m ahead (same species are opponents; the axe could not reach)', !!k1 && k1[1] === Al1.id() && k1.length === 5, JSON.stringify(k1));
  check('the knockout scored for the tagger, individually (player:ko has no team totals)', Al1.ev.filter((e) => e.ev === 'player:ko').pop()?.msg[2] === 1);
  Al2.move(40, 0, 43.2, 0);
  Zo1.move(41.2, 0, 41, 0); // 50° off the axis at 1.5 m: the Pulse's cone (38°) misses it, the axe's (75°) would not
  await sleep(150);
  let t0 = Date.now();
  Al1.swing();
  await sleep(700);
  const kos = Al1.since('player:ko', t0).map((e) => e.msg[0]);
  check('Energy Pulse: not beyond its reach (3.2 m), not outside its narrow cone', !kos.includes(Al2.id()) && !kos.includes(Zo1.id()), JSON.stringify(kos));

  // --- Zombie Swipe: 2.0 m, a very wide sweep; tags another zombie.
  Zo1.move(60, 0, 60, 0);
  Zo2.move(61.5, 0, 60.3, 0); // 1.5 m to the side (80° off the axis): only the Swipe's very wide cone reaches it
  await sleep(150);
  const k2 = await swingAt(Zo1, Zo2);
  check('a zombie\'s Swipe tags another ZOMBIE beside it (wide sweep)', !!k2 && k2[1] === Zo1.id(), JSON.stringify(k2));
  await sleep(AGAIN_MS);
  Zo1.move(60, 0, 60, 0);
  Zo2.move(60, 0, 62.4, 0);
  await sleep(150);
  t0 = Date.now();
  Zo1.swing();
  await sleep(700);
  check('Swipe: not 2.4 m ahead (reach 2.0 m)', !Zo1.since('player:ko', t0).some((e) => e.msg[0] === Zo2.id()));
}

head('3 Free-for-All specials on the server');
{
  // Teleport (an alien).
  let t0 = Date.now();
  Al2.move(80, 0, 80, 0);
  await sleep(100);
  Al2.special(80, 0.4, 91); // too far (11 m)
  check('Teleport too far: refused', await waitFor(() => Al2.since('ability:ready', t0).length === 1, 1000) && Zo1.since('ability:used', t0).length === 0);
  t0 = Date.now();
  Al2.special(80, 0.4, 85);
  const used = await waitFor(() => [Al1, Al2, Zo1, Zo2].every((c) => c.since('ability:used', t0).length === 1), 1500);
  const u = Al2.since('ability:used', t0)[0]?.msg;
  check('an alien\'s Teleport works in Free-for-All; everyone sees it (6 s cooldown)', used && u[0] === Al2.id() && u[1] === 'teleport' && u[5] === TELEPORT.cooldownMs, JSON.stringify(u));
  t0 = Date.now();
  Al2.special(80, 0.4, 88);
  const left = await waitFor(() => Al2.since('ability:ready', t0).length === 1, 1000) ? Al2.since('ability:ready', t0)[0].msg : -1;
  check('…and cools down on the server clock', left > 5000 && left <= TELEPORT.cooldownMs, String(left));

  // Stomp (a zombie): tags everyone in the ring, other zombies too, but not beyond it.
  await sleep(AGAIN_MS);
  Zo1.move(100, 0, 100, 0);
  Zo2.move(102.4, 0, 100, 0); // another zombie, inside the ring (3.1 m)
  Al1.move(100, 0, 103, 0); // an alien, inside
  Al2.move(100, 0, 106, 0); // an alien, outside
  await sleep(150);
  t0 = Date.now();
  Zo1.special(0, 0, 0);
  const su = await waitFor(() => [Al1, Al2, Zo1, Zo2].every((c) => c.since('ability:used', t0).length === 1), 1500);
  const sm = Zo1.since('ability:used', t0)[0]?.msg;
  check('a zombie\'s Stomp works in Free-for-All (8 s cooldown)', su && sm[1] === 'zombie-stomp' && sm[5] === STOMP.cooldownMs, JSON.stringify(sm));
  await sleep(STOMP.impactMs + 300);
  const sk = Zo1.since('player:ko', t0).map((e) => e.msg[0]);
  check('the ring tags opponents inside it, another zombie included, and not the one outside', sk.includes(Zo2.id()) && sk.includes(Al1.id()) && !sk.includes(Al2.id()), JSON.stringify(sk));
  // An alien cannot stomp, a zombie cannot teleport: the kit comes from the species.
  t0 = Date.now();
  Zo2.special(100, 0, 105); // knocked out just now: refused anyway; use a living zombie for the real check below
  await sleep(200);
}

head('4 the kit follows the species (a change mid-game)');
{
  // Abel (alien) turns into a zombie: his special becomes the Stomp, his primary the Swipe.
  await sleep(AGAIN_MS);
  Al2.s.emit('player:look', ZOMBIE('mint'));
  await sleep(1500); // the server relays an appearance change at most once a second
  Al2.move(120, 0, 120, 0);
  await sleep(150);
  let t0 = Date.now();
  Al2.special(120, 0, 124);
  const got = await waitFor(() => Al1.since('ability:used', t0).length === 1, 1500);
  check('after changing species to zombie, Abel\'s Q is the Stomp (not a Teleport)', got && Al1.since('ability:used', t0)[0].msg[1] === 'zombie-stomp', JSON.stringify(Al1.since('ability:used', t0)[0]?.msg));
  check('…and the others were told his new look', Al1.since('player:look', t0 - 3000).some((e) => e.msg[0] === Al2.id() && e.msg[1][6] === 'zombie'));
  Al2.s.emit('player:look', ALIEN('cherry'));
  await sleep(1500);
}

head('5 scoring, respawn, rematch and reconnect');
{
  const all = [Al1, Al2, Zo1, Zo2];
  await Al1.req('round:end');
  await waitFor(() => Al1.round()?.state === 'results', 3000);
  const res = Al1.round();
  check('results: individual standings, no teams', !!res && res.teams == null && Array.isArray(res.standings) && res.standings.length === 4, JSON.stringify(res?.standings?.map((x) => [x.name, x.score])));
  check('Ada is first with her 1 knockout (shared ranking rules unchanged)', res?.standings?.find((x) => x.name === 'Ada')?.score >= 1 && res.standings[0].score >= 1);
  const r = await Al1.req('round:rematch');
  check('Play Again: a new round, same room', r.ok && (await waitFor(() => all.every((c) => c.round()?.id === 2 && c.round()?.state === 'active'), 9000)));
  await waitFor(() => all.every((c) => c.inits >= 2), 3000);
  check('fresh scores and cooldowns after the rematch', all.every((c) => c.init.you.ko === 0 && c.init.you.special === 0));
  for (const c of all) c.move(c.init.you.x, 0, c.init.you.z, 0);
  await sleep(150);
  Al1.move(40, 0, 40, 0);
  Zo1.move(40, 0, 42.3, 0);
  await sleep(150);
  const k = await swingAt(Al1, Zo1);
  check('the species abilities work after a rematch (Energy Pulse at 2.3 m)', !!k);
  // Reconnect: the same session keeps its species kit (from the handshake look), and a running cooldown.
  let t0 = Date.now();
  Al1.special(40, 0, 45);
  await waitFor(() => Al1.since('ability:used', t0).length === 1, 1500);
  const session = Al1.session;
  Al1.close();
  await sleep(500);
  const back = await client('Ada', { session, look: ALIEN('golden') });
  await waitFor(() => !!back.init, 3000);
  check('reconnect: the Teleport is still cooling down (not reset)', back.init?.you?.special > 3000, String(back.init?.you?.special));
  Al1 = back;
  back.move(back.init.you.x, 0, back.init.you.z, 0);
  Al2.move(40, 0, 41.5, 0);
  Al1.move(40, 0, 40, 0);
  Zo2.move(75, 0, 75, 0);
  await sleep(300);
  check('reconnect: the Energy Pulse still works', !!(await swingAt(back, Al2)));
  for (const c of [Al1, Al2, Zo1, Zo2]) c.close();
}

head('6 Aliens vs. Zombies is unchanged');
{
  const [a1, z1, a2, z2] = await roomOf([['Ava', ALIEN()], ['Zane', ZOMBIE()], ['Abe', ALIEN('cherry')], ['Zia', ZOMBIE('lilac')]], { mode: AVZ, roundSeconds: 40 });
  await play(a1, [a1, z1, a2, z2]);
  check('teams and specials as before', a1.init.you.team === 'aliens' && z1.init.you.team === 'zombies' && a1.init.you.special === 0 && JSON.stringify(a1.init.teamScores) === '[0,0]');
  a1.move(40, 0, 40, 0);
  a2.move(40, 0, 42.2, 0);
  await sleep(150);
  check('team mates still cannot tag each other (Energy Pulse)', !(await swingAt(a1, a2, 700)));
  z1.move(60, 0, 60, 0);
  a1.move(60, 0, 61.5, 0);
  await sleep(150);
  check('opponents are tagged, with the team totals', !!(await swingAt(z1, a1)) && z1.ev.filter((e) => e.ev === 'player:ko').pop().msg.length === 7);
  let t0 = Date.now();
  a2.special(40, 0, 45);
  check('the alien team\'s Teleport as before', await waitFor(() => z2.since('ability:used', t0).some((e) => e.msg[1] === 'teleport'), 1500));
  for (const c of [a1, z1, a2, z2]) c.close();
}
for (const c of [...clients]) c.close();

// =============================================================================================
// Part 2: UI
// =============================================================================================
const browsers = [];
const loaded = (p) => p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
async function open(label, { init = null, viewport = { width: 1280, height: 720 }, mobile = false } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage();
  if (init) await p.addInitScript(init);
  p.label = label;
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) { errors.push(`${label}: ${m.text()}`); console.error('[console]', label, m.text()); } });
  const sep = base.includes('?') ? '&' : '?';
  await p.goto(`${base}${sep}quality=low&env=classic&evening=0&quickplay`);
  await loaded(p);
  return p;
}
async function enter(p, name) {
  await p.fill('#nickname', name);
  await p.click('#play');
  await p.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you && window.koreez.welcome().playing, null, { timeout: 30000 });
  await sleep(500);
}
const TM = (p) => p.evaluate(() => window.koreez.teams());
const stand = (p, x, z, yaw = 0) => p.evaluate(([x, z, yaw]) => {
  const k = window.koreez;
  k.teleport(x, z, yaw);
  const c = k.camera; c.yaw = c.targetYaw = yaw - Math.PI; c.pitch = c.targetPitch = 0.25; c.distance = c.targetDistance = 4; c.snap();
}, [x, z, yaw]).then(() => sleep(350));
const capture = async (p) => {
  if (!(await p.evaluate(() => !!document.pointerLockElement))) {
    await p.click('#esc-resume').catch(() => {});
    await p.waitForFunction(() => !!document.pointerLockElement, null, { timeout: 3000 }).catch(() => {});
    await sleep(300);
  }
};
const axeCount = (p) => p.evaluate(() => { let n = 0; window.koreez.scene.traverse((o) => { if (/axe/i.test(o.name)) n++; }); return n; });
const sent = (p, ev) => p.evaluate((ev) => window.koreez.net().stats.sent, ev);
const ZOMBIE_SAVE = () => localStorage.setItem('koreez-town.look', JSON.stringify({ v: 2, species: 'zombie', looks: {} }));

head('UI 1 two species in Free-for-All');
const A = await open('Alien');
const B = await open('Zombie', { init: ZOMBIE_SAVE });
await enter(A, 'Anna');
await enter(B, 'Zed');
await stand(B, 0, 30, 0);
await stand(A, 0, 12, 0);
await capture(A);
{
  const ta = await TM(A), tb = await TM(B);
  check('Anna is an alien, Zed a zombie', ta.look.species === 'alien' && tb.look.species === 'zombie');
  check('Free-for-All: no team for either', ta.team === null && tb.team === null && !ta.marker && !tb.marker);
  check('Anna: Energy Pulse + Teleport; Zed: Zombie Swipe + Zombie Stomp', ta.kit.primary === 'energy-pulse' && ta.kit.special === 'teleport' && tb.kit.primary === 'zombie-swipe' && tb.kit.special === 'zombie-stomp', JSON.stringify([ta.kit, tb.kit]));
  check('the ability bar shows the species\' abilities (primary, special, species, no team name)', ta.hud.shown && ta.hud.primary.name === 'Energy Pulse' && ta.hud.special.shown && ta.hud.special.name === 'Teleport' && /You are an Alien/.test(ta.hud.team) && tb.hud.primary.name === 'Zombie Swipe' && tb.hud.special.name === 'Zombie Stomp' && /You are a Zombie/.test(tb.hud.team), JSON.stringify([ta.hud, tb.hud]));
  check('the help line shows both abilities, with no mention of an axe', ta.help === 'Q: Teleport' && tb.help === 'Q: Zombie Stomp' && !(await A.evaluate(() => /axe/i.test(document.getElementById('help').textContent))), JSON.stringify([ta.help, tb.help]));
  check('swing pace: each primary\'s own cooldown', Math.abs(ta.swingCooldown - 0.65) < 1e-9 && Math.abs(tb.swingCooldown - 0.48) < 1e-9, JSON.stringify([ta.swingCooldown, tb.swingCooldown]));
  check('the alien holds the energy orb, the zombie nothing: no axe in hand', ta.accessory === 'orb' && tb.accessory === 'none', JSON.stringify([ta.accessory, tb.accessory]));
  check('no axe model exists anywhere in either scene (local and remote characters)', (await axeCount(A)) === 0 && (await axeCount(B)) === 0);
  const ra = await A.evaluate(() => window.koreez.net().remotes), rb = await B.evaluate(() => window.koreez.net().remotes);
  check('Anna sees Zed with the Zombie Swipe; Zed sees Anna with the Energy Pulse (no team labels)', ra.length === 1 && ra[0].primary === 'zombie-swipe' && !ra[0].marker && rb.length === 1 && rb[0].primary === 'energy-pulse' && rb[0].team === null, JSON.stringify([ra[0]?.primary, rb[0]?.primary]));
  check('remote characters hold the orb / nothing too', rb[0].accessory === 'orb' && ra[0].accessory === 'none', JSON.stringify([rb[0].accessory, ra[0].accessory]));
}

head('UI 2 primaries: animation, effects, sounds, local and remote');
{
  const a0 = await TM(A);
  await A.evaluate(() => window.koreez.swing());
  await sleep(120);
  const mid = await TM(A);
  await sleep(800);
  const bs = await B.evaluate(() => window.koreez.audio().played);
  const ba = (await TM(B)).fx.played;
  const aa = (await TM(A)).fx.played;
  check('Anna\'s click: the swing animation runs and the Pulse effect plays (local)', mid.state.swingTime < 0.4 && aa.pulse === a0.fx.played.pulse + 1, JSON.stringify({ t: mid.state.swingTime, pulse: aa.pulse }));
  check('Zed sees it: the Pulse effect and sound at her position (remote)', ba.pulse >= 1 && (bs.pulse ?? 0) >= 1 && !bs.swing, JSON.stringify({ fx: ba, sound: bs }));
  const b0 = (await TM(B)).fx.played;
  await B.evaluate(() => window.koreez.swing());
  await sleep(900);
  const ab = (await TM(A)).fx.played, bb = (await TM(B)).fx.played;
  const as = await A.evaluate(() => window.koreez.audio().played);
  check('Zed\'s click: the Swipe effect locally and on Anna\'s page, with the swipe sound and no axe whoosh', bb.swipe === b0.swipe + 1 && ab.swipe >= 1 && (as.swipe ?? 0) >= 1 && !as.swing, JSON.stringify({ local: bb, remote: ab, sounds: as }));
  // A real mouse click (pointer captured), not the test hook.
  await sleep(700);
  const sw0 = await A.evaluate(() => window.koreez.net().stats.sent);
  const p0 = (await TM(A)).fx.played.pulse;
  await A.mouse.click(640, 360);
  await sleep(700);
  check('a real mouse click does the same (desktop controls unchanged)', (await TM(A)).fx.played.pulse === p0 + 1 && (await A.evaluate(() => window.koreez.net().stats.sent)) > sw0);
}

head('UI 3 specials and cooldown HUD in Free-for-All');
{
  await stand(A, 0, 12, 0);
  const t0 = await TM(A);
  const ok = await A.evaluate(() => window.koreez.special());
  await sleep(500);
  const t1 = await TM(A);
  const pos = await A.evaluate(() => window.koreez.player().position);
  check('Anna\'s Q teleports her ahead (a hop of several metres), with both effects', ok && t1.fx.played.teleportOut === t0.fx.played.teleportOut + 1 && t1.fx.played.teleportIn === t0.fx.played.teleportIn + 1 && Math.hypot(pos.x - 0, pos.z - 12) > 3, JSON.stringify({ pos, fx: t1.fx.played }));
  check('Zed sees her vanish and appear (remote)', (await TM(B)).fx.played.teleportOut >= 1 && (await TM(B)).fx.played.teleportIn >= 1);
  check('the HUD counts the Teleport down from 6 s', t1.hud.special.state === '6 s' || t1.hud.special.state === '5 s', JSON.stringify(t1.hud.special));
  const again = await A.evaluate(() => window.koreez.special());
  check('Q again while cooling down sends nothing', again === false);
  await stand(B, 0, 30, 0);
  const z0 = (await TM(B)).fx.played.stomp;
  const zok = await B.evaluate(() => window.koreez.special());
  await sleep(900);
  check('Zed\'s Q is the Zombie Stomp: the ring plays here and on Anna\'s page', zok && (await TM(B)).fx.played.stomp === z0 + 1 && (await TM(A)).fx.played.stomp >= 1);
  const hb = (await TM(B)).hud.special;
  check('his HUD shows the 8 s Stomp cooldown', hb.cd > 0.5 && /\d s/.test(hb.state), JSON.stringify(hb));
  await sleep(6500);
  const ha = (await TM(A)).hud.special;
  check('Anna\'s Teleport is Ready again after 6 s', ha.state === 'Ready' && ha.cd === 0, JSON.stringify(ha));
}

head('UI 4 equipment: the Flame Blaster takes the click, then the species ability returns');
{
  await sleep(1500);
  const flame = await A.evaluate(() => window.koreez.powerups().list.find((c) => c.kind === 'flame') ?? null);
  if (!flame) {
    check('a Flame Blaster power-up is in town (start the server with MAX_POWERUPS=46)', false);
  } else {
    await stand(B, flame.x + 8, flame.z, 0);
    await A.evaluate(([x, z, y]) => window.koreez.teleport(x, z, 0, y), [flame.x, flame.z, flame.y]);
    await A.waitForFunction(() => window.koreez.teams().accessory === 'blaster', null, { timeout: 4000 }).catch(() => {});
    const t = await TM(A);
    check('Anna picks up the Flame Blaster: it is in her hand, the bar says the click is the blaster', t.accessory === 'blaster' && t.hud.primary.state === 'Click: Flame Blaster', JSON.stringify({ acc: t.accessory, hud: t.hud.primary }));
    const sw = await A.evaluate(() => window.koreez.audio().played);
    await A.evaluate(() => window.koreez.swing());
    await sleep(500);
    const sw2 = await A.evaluate(() => window.koreez.audio().played);
    check('the click puffs a flame (no Energy Pulse while the blaster lasts)', (sw2['flame-puff'] ?? 0) === (sw['flame-puff'] ?? 0) + 1 && (sw2.pulse ?? 0) === (sw.pulse ?? 0));
    check('the special (Q) is unaffected by the equipment', (await TM(A)).kit.special === 'teleport' && (await TM(A)).hud.special.shown);
    check('no axe while equipment is held', (await axeCount(A)) === 0);
    await A.waitForFunction(() => window.koreez.teams().accessory === 'orb', null, { timeout: 40000 }).catch(() => {});
    const e = await TM(A);
    check('when the blaster runs out the alien\'s orb (Energy Pulse) is back, not an axe', e.accessory === 'orb' && e.hud.primary.state === '' && e.kit.primary === 'energy-pulse', JSON.stringify({ acc: e.accessory, hud: e.hud.primary }));
  }
}

head('UI 5 knocked out, respawn and reconnect: never an axe');
{
  await stand(A, 20, 20, 0);
  await stand(B, 20, 18.7, 0); // Zed 1.3 m south of Anna, facing her
  await B.evaluate(() => window.koreez.swing());
  await A.waitForFunction(() => window.koreez.net().you && document.getElementById('ko') && !document.getElementById('ko').hidden, null, { timeout: 3000 }).catch(() => {});
  const down = await A.evaluate(() => !document.getElementById('ko').hidden);
  check('Zed tags Anna with the Swipe: knocked out', down);
  let axes = 0;
  for (let i = 0; i < 12; i++) { axes += await axeCount(A); await sleep(300); }
  await A.waitForFunction(() => document.getElementById('ko').hidden, null, { timeout: 6000 }).catch(() => {});
  const back = await TM(A);
  check('respawned: the orb again, the bar, no axe at any time', back.accessory === 'orb' && back.hud.shown && axes === 0 && (await axeCount(A)) === 0, JSON.stringify({ acc: back.accessory, axes }));
  // Reconnect: reload the page (same session in sessionStorage): the species kit returns at once.
  await B.reload();
  await loaded(B);
  await enter(B, 'Zed');
  const tb = await TM(B);
  check('after a reload Zed is a zombie again with the Swipe and the Stomp', tb.kit.primary === 'zombie-swipe' && tb.kit.special === 'zombie-stomp' && tb.accessory === 'none' && (await axeCount(B)) === 0, JSON.stringify({ kit: tb.kit, acc: tb.accessory }));
}

head('UI 6 touch controls show the species\' abilities (emulated phone)');
{
  const phone = { width: 844, height: 390 };
  for (const [label, init, primary, special] of [['phone-alien', null, 'Energy Pulse', 'Teleport'], ['phone-zombie', ZOMBIE_SAVE, 'Zombie Swipe', 'Zombie Stomp']]) {
    const P = await open(label, { init, viewport: phone, mobile: true });
    await enter(P, label === 'phone-alien' ? 'Pia' : 'Zip');
    const m = await P.evaluate(() => window.koreez.input());
    check(`${label}: touch UI on; primary "${primary}" and special "${special}" buttons shown`, m.touchUi && m.buttons.primary.shown && m.buttons.primary.label === primary && m.buttons.special.shown && m.buttons.special.label === special, JSON.stringify({ p: m.buttons.primary.label, s: m.buttons.special.label }));
    check(`${label}: the ability bar and no axe`, (await TM(P)).hud.shown && (await axeCount(P)) === 0);
    // A real tap on the special button (a finger, not the test hook).
    const r = m.buttons.special.rect;
    const t0 = (await TM(P)).fx.played;
    await P.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
    await sleep(900);
    const t1 = (await TM(P)).fx.played;
    check(`${label}: a finger on the special button uses it`, label === 'phone-alien' ? t1.teleportOut === t0.teleportOut + 1 : t1.stomp === t0.stomp + 1, JSON.stringify(t1));
    const after = (await P.evaluate(() => window.koreez.input())).buttons.special;
    check(`${label}: the special button shows its cooldown`, /cooling/.test(after.extra) && /\d/.test(after.extra), after.extra);
    const pr = m.buttons.primary.rect;
    const s0 = (await TM(P)).fx.played;
    await P.touchscreen.tap(pr.x + pr.w / 2, pr.y + pr.h / 2);
    await sleep(900);
    const s1 = (await TM(P)).fx.played;
    check(`${label}: a finger on the primary button fires it`, label === 'phone-alien' ? s1.pulse === s0.pulse + 1 : s1.swipe === s0.swipe + 1, JSON.stringify(s1));
  }
}

for (const b of browsers) await b.close().catch(() => {});
head('summary');
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${failed ? failed + ' FAILED' : 'all passed'}`);
process.exit(failed ? 1 : 0);
