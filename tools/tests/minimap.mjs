// Phase 3.16.7 regression: the tactical mini-map.
//
//   node tools/tests/minimap.mjs [baseUrl] [serverUrl] [--shots <dir>]
//
// baseUrl defaults to http://localhost:5173/ (dev server; its Socket.IO server is http://127.0.0.1:3001).
// Against a production server (`npm start`) pass its URL once. The server needs SOLO_TESTING=1 and, for
// plenty of power-ups to collect and to find a Flame Blaster, MAX_POWERUPS=46:
//   $env:PORT=3310; $env:SOLO_TESTING=1; $env:MAX_POWERUPS=46; npm start
//
// Part 0 (pure): the map model — coordinate conversion, relations, fade, planMarkers, settings keys.
// Part 1 (raw Socket.IO clients): the server's radar:ping — which accepted actions send one (primary
//   abilities, Stomp, snowball, Flame Blaster; hit or miss), who gets it (opponents only, same room and
//   round), what never sends one (Teleport, movement, refused, repeated and cooldown-blocked actions),
//   the position (the server's own), reconnects, rounds, rooms and client-sent fakes.
// Part 2 (headless Chrome): the map itself — local marker, hidden opponents, the 3-second ping, refresh,
//   team mates, power-up markers, the full map, controls, Settings, layouts on desktop and phones,
//   room and round lifecycle.
// `--shots <dir>` also saves the representative screenshots (docs/screenshots/phase3/minimap/).
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { RADAR_REVEAL_MS } from '../../shared/protocol.ts';
import { SNOWBALL_POINTS } from '../../shared/snowball-points.ts';
import { PRIMARIES } from '../../shared/abilities.ts';
import {
  COMPACT_RADIUS_M, MAP_RATE_HZ, RADAR_HOLD_S, RADAR_SHOW_S, compactView, foeAlpha, fullView, mapToWorld, planMarkers, pulseProgress, relationOf, worldToMap,
} from '../../src/ui/minimap/mapModel.ts';
import { MINIMAP_DEFAULT_KEY, RESERVED_KEYS, keyLabel, sanitizeMiniMapSettings, validMapKey } from '../../src/ui/minimap/miniMapSettings.ts';

const rawArgs = process.argv.slice(2);
const shotsAt = rawArgs.includes('--shots') ? rawArgs[rawArgs.indexOf('--shots') + 1] : null;
const args = rawArgs.filter((a, i) => !a.startsWith('--') && rawArgs[i - 1] !== '--shots');
const base = args[0] ?? 'http://localhost:5173/';
const serverUrl = args[1] ?? (base.includes(':5173') ? 'http://127.0.0.1:3001' : base);
if (shotsAt) mkdirSync(shotsAt, { recursive: true });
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
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;

// =============================================================================================
// Part 0: the pure model
// =============================================================================================
head('0 the model');
{
  const o = { x: 0, y: 0 };
  const v = compactView(10, -20, 168, COMPACT_RADIUS_M);
  check('the compact map: 168 px across for 2 × 42 m (2 px per metre), centred on the player', v.scale === 2 && v.w === 168 && v.h === 168);
  const c = worldToMap(v, 10, -20, o);
  check('the player is at the centre', c.x === 84 && c.y === 84);
  const n = worldToMap(v, 10, -30, { x: 0, y: 0 });
  const e = worldToMap(v, 20, -20, { x: 0, y: 0 });
  check('north (−z) is up and east (+x) is right', n.y < 84 && n.x === 84 && e.x > 84 && e.y === 84, JSON.stringify([n, e]));
  const w = worldToMap(v, 17.5, -3.25, { x: 0, y: 0 });
  const back = mapToWorld(v, w.x, w.y, { x: 0, y: 0 });
  check('world → map → world gives the same point', Math.abs(back.x - 17.5) < 1e-9 && Math.abs(back.y + 3.25) < 1e-9);
  const f = fullView({ minX: -60, minZ: -40, maxX: 60, maxZ: 40 }, 600, 300, 10);
  const fa = worldToMap(f, -60, -40, { x: 0, y: 0 }), fb = worldToMap(f, 60, 40, { x: 0, y: 0 });
  check('the full map fits the whole town (with its margin) in the canvas', fa.x >= 0 && fa.y >= 0 && fb.x <= 600 && fb.y <= 300 && f.cx === 0 && f.cz === 0, JSON.stringify([fa, fb, f.scale]));
  check('relations: same team = ally, other team = foe, no team = foe (Free-for-All, whatever the species)', relationOf('aliens', 'aliens') === 'ally' && relationOf('aliens', 'zombies') === 'foe' && relationOf(null, null) === 'foe' && relationOf(null, 'aliens') === 'foe' && relationOf('zombies', null) === 'foe');
  check('relations follow a change of team (the same player is a foe, then an ally)', relationOf('aliens', 'zombies') === 'foe' && relationOf('zombies', 'zombies') === 'ally');
  check('the reveal lasts 3 s on the map and in the protocol', RADAR_SHOW_S === 3 && RADAR_REVEAL_MS === 3000);
  check('a ping: full strength, then a gradual fade, gone at 3 s', foeAlpha(0) === 1 && foeAlpha(RADAR_HOLD_S) === 1 && foeAlpha(2) > 0 && foeAlpha(2) < 1 && foeAlpha(2.5) < foeAlpha(2) && foeAlpha(2.99) > 0 && foeAlpha(3) === 0 && foeAlpha(10) === 0 && foeAlpha(-1) === 0 && foeAlpha(NaN) === 0);
  check('the pulse ring expands over the first second only', pulseProgress(0) === 0 && pulseProgress(0.5) === 0.5 && pulseProgress(1) === -1 && pulseProgress(2) === -1);
  const view = compactView(0, 0, 168);
  const out = [];
  const players = [
    [1, 10, 0, 0, 'aliens', false], // a team mate, in view
    [2, 200, 0, 0, 'aliens', false], // a team mate far away: pinned to the rim
    [3, 5, 5, 0, 'zombies', false], // an opponent: never shown by position
    [4, -8, 3, 0, 'aliens', true], // a knocked-out team mate: faded
  ];
  const src = {
    self: { x: 0, z: 0, yaw: Math.PI }, myTeam: 'aliens',
    forEachPlayer: (visit) => players.forEach((p) => visit(...p)),
    radar: new Map([[3, { x: -10, z: 8, at: 100 }], [5, { x: 1, z: 1, at: 90 }]]),
    powerups: new Map([[7, { kind: 'shield', x: 4, z: 4 }], [8, { kind: 'speed', x: 90, z: 0 }]]),
    now: 101,
  };
  let k = planMarkers(src, view, 84, out);
  const kinds = out.slice(0, k).map((m) => `${m.kind}${m.id}`).join(',');
  check('markers: the power-up in view, team mates (also the far one and the knocked-out one), the ping, and us on top', kinds === 'power7,ally1,ally2,ally4,foe3,self-1', kinds);
  check('an opponent walking about is not on the map; only its ping is (5, whose ping ran out, is not)', !out.slice(0, k).some((m) => m.kind === 'foe' && m.id === 5) && !out.slice(0, k).some((m) => m.kind === 'foe' && near(m.x, 5, 0.01) && near(m.z, 5, 0.01)));
  const far = out.slice(0, k).find((m) => m.id === 2);
  check('a team mate out of view is pinned to the rim', far.edge && Math.abs(Math.hypot(far.mx - 84, far.my - 84) - 84 * 0.9) < 0.01);
  const ping = out.slice(0, k).find((m) => m.kind === 'foe');
  check('the ping is where the action was (not where the opponent is), strength from its age', ping.x === -10 && ping.z === 8 && ping.alpha === 1 && !ping.edge);
  check('a knocked-out team mate is faded', out.slice(0, k).find((m) => m.id === 4).alpha < 0.5);
  src.now = 102.5;
  k = planMarkers(src, view, 84, out);
  const p2 = out.slice(0, k).find((m) => m.kind === 'foe');
  check('later the ping is fainter, then gone', p2 && p2.alpha > 0 && p2.alpha < 1);
  src.now = 103.01;
  k = planMarkers(src, view, 84, out);
  check('after 3 s no ping', !out.slice(0, k).some((m) => m.kind === 'foe'));
  src.myTeam = null; // Free-for-All: nobody is a team mate, whatever their team field says
  k = planMarkers(src, view, 84, out);
  check('Free-for-All (no team): no team mates at all', !out.slice(0, k).some((m) => m.kind === 'ally') && out[k - 1].kind === 'self');
  src.self = null;
  k = planMarkers(src, view, 84, out);
  check('without a local player there is no self marker', !out.slice(0, k).some((m) => m.kind === 'self'));
  check('the map redraws about 12 times a second', MAP_RATE_HZ >= 10 && MAP_RATE_HZ <= 15);
  check('the full-map key defaults to N and the game\'s own keys are refused', MINIMAP_DEFAULT_KEY === 'KeyN' && !validMapKey('KeyM') && !validMapKey('KeyQ') && !validMapKey('KeyE') && !validMapKey('KeyC') && !validMapKey('KeyF') && !validMapKey('KeyH') && !validMapKey('KeyW') && !validMapKey('Tab') && !validMapKey('Space') && !validMapKey('Escape') && validMapKey('KeyN') && validMapKey('KeyB') && validMapKey('Digit5') && !validMapKey('F5') && !validMapKey(5));
  check('every reserved key really is refused', RESERVED_KEYS.every((c) => !validMapKey(c)));
  check('settings are sanitised (garbage → defaults; a good key and the shown flag are kept)', JSON.stringify(sanitizeMiniMapSettings({ shown: 'yes', key: 'KeyM' })) === JSON.stringify({ shown: true, key: 'KeyN' }) && sanitizeMiniMapSettings({ shown: false, key: 'KeyB' }).shown === false && sanitizeMiniMapSettings({ shown: false, key: 'KeyB' }).key === 'KeyB' && sanitizeMiniMapSettings(null).key === 'KeyN');
  check('key labels', keyLabel('KeyN') === 'N' && keyLabel('Digit7') === '7');
}

// =============================================================================================
// Part 1: protocol
// =============================================================================================
const clients = new Set();
function client(name, { session = 'mm' + rand(), look, quick } = {}) {
  return new Promise((resolve, reject) => {
    const auth = { name, session };
    if (look) auth.look = look;
    if (quick !== undefined) auth.quick = quick;
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
    const c = { s, name, session, room: undefined, states: [], ev: [], init: null, inits: 0, seq: 0, swings: 0, specials: 0, throws: 0, look, last: null };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; c.states.push(r); });
    s.on('world:init', (m) => { c.init = m; c.inits++; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    if (quick !== undefined) s.once('world:init', () => resolve(c));
    c.req = async (ev, ...a) => {
      const n = c.states.length;
      const r = await s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
      if (r.ok) await waitFor(() => c.states.length > n, 600);
      return r;
    };
    c.id = () => c.init?.you.id;
    c.round = () => c.room?.round ?? null;
    c.move = (x, y, z, yaw = 0, vy = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, vy]);
    c.put = (x, z, yaw = 0) => { c.last = { x, z }; c.move(x, 0, z, yaw); };
    c.swing = () => s.emit('player:swing', ++c.swings);
    c.special = (x = 0, y = 0, z = 0) => s.emit('ability:special', [++c.specials, x, y, z]);
    c.throwBall = () => s.emit('snowball:throw', [++c.throws, 0, 10]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
    c.pings = (t = 0) => c.since('radar:ping', t).map((e) => e.msg);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
async function roomOf(specs, settings = { mode: FFA, roundSeconds: 60 }) {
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
  for (const c of all) c.put(c.init.you.x, c.init.you.z);
  await sleep(120);
  return h.round();
}
const PACE = PRIMARIES['energy-pulse'].cooldownMs + 200;

head('1 server: which actions reveal (Free-for-All, same-species opponents)');
{
  const [Al1, Al2, Zo1] = await roomOf([['Ada', ALIEN('golden')], ['Abel', ALIEN('cherry')], ['Zoe', ZOMBIE('lime')]], { mode: FFA, roundSeconds: 60 });
  const [Out1, Out2] = await roomOf([['Otto', ALIEN()], ['Olga', ZOMBIE()]], { mode: FFA, roundSeconds: 60 });
  const r = await play(Al1, [Al1, Al2, Zo1]);
  await play(Out1, [Out1, Out2]);
  check('both rooms are playing', !!r && Out1.round()?.state === 'active');
  Al1.put(40, 40); Al2.put(-40, 40); Zo1.put(40, -40); Out1.put(40.5, 40.5); Out2.put(0, 0);
  await sleep(200);
  check('nothing yet: movement alone sends no ping', [Al1, Al2, Zo1, Out1, Out2].every((c) => c.pings().length === 0));
  Al1.move(41, 0.5, 41, 1, 4); await sleep(60); Al1.move(42, 0, 42, 1, 0); Al1.put(40, 40);
  await sleep(150);
  check('walking, jumping and landing show nothing', Al2.pings().length === 0 && Zo1.pings().length === 0);
  let t0 = Date.now();
  Al1.swing();
  check('an accepted Energy Pulse (a miss) pings the other alien (same species: still an opponent) and the zombie', await waitFor(() => Al2.pings(t0).length === 1 && Zo1.pings(t0).length === 1, 1500));
  const m = Al2.pings(t0)[0];
  check('the ping: Ada\'s id, where she stood (the server\'s own record), age 0', m[0] === Al1.id() && near(m[1], 40) && near(m[2], 40) && m[3] === 0, JSON.stringify(m));
  check('the actor gets no ping of her own', Al1.pings(t0).length === 0);
  check('another room gets nothing', Out1.pings().length === 0 && Out2.pings().length === 0);
  t0 = Date.now();
  Al1.swing(); // faster than the Energy Pulse's pace: refused
  await sleep(150);
  check('a swing inside the cooldown is refused: no ping', Al2.pings(t0).length === 0 && Zo1.pings(t0).length === 0);
  Al1.s.emit('player:swing', Al1.swings); // the same counter again
  await sleep(100);
  check('a repeated swing counter is ignored: no ping', Al2.pings(t0).length === 0);
  for (const bad of ['x', null, -3, [1], { a: 1 }, 1.5, [1, 'a']]) Al1.s.emit('player:swing', bad);
  await sleep(100);
  check('malformed swings send nothing', Al2.pings(t0).length === 0);
  await sleep(PACE);
  Al1.put(20, 33); await sleep(100);
  t0 = Date.now();
  Al1.swing();
  check('the next accepted swing sends a new ping from the new place', await waitFor(() => Al2.pings(t0).length === 1, 1500) && near(Al2.pings(t0)[0][1], 20) && near(Al2.pings(t0)[0][2], 33));
  await sleep(300);
  t0 = Date.now();
  Zo1.swing();
  check('the Zombie Swipe pings too', await waitFor(() => Al1.pings(t0).length === 1 && Al2.pings(t0).length === 1, 1500) && Al1.pings(t0)[0][0] === Zo1.id() && near(Al1.pings(t0)[0][1], 40) && near(Al1.pings(t0)[0][2], -40));
  t0 = Date.now();
  Al2.special(-40 + 4, 0, 40);
  check('the alien Teleport is accepted (ability:used)…', await waitFor(() => Al1.since('ability:used', t0).length === 1, 1500));
  await sleep(150);
  check('…and reveals nothing', Al1.pings(t0).length === 0 && Zo1.pings(t0).length === 0);
  const t1 = Date.now();
  Al2.special(-40 + 8, 0, 40); // still cooling down: refused
  await sleep(250);
  check('a cooldown-blocked special is refused (ability:ready) and reveals nothing', Al2.since('ability:ready', t1).length >= 1 && Al1.pings(t1).length === 0 && Zo1.pings(t1).length === 0);
  t0 = Date.now();
  Zo1.special(40, 0, -40);
  check('the Zombie Stomp (accepted, nobody near: a miss) pings', await waitFor(() => Al1.pings(t0).length === 1 && Al2.pings(t0).length === 1, 1500) && near(Al1.pings(t0)[0][1], 40) && near(Al1.pings(t0)[0][2], -40));
  const t2 = Date.now();
  Zo1.special(40, 0, -40);
  await sleep(250);
  check('a second Stomp inside its cooldown reveals nothing', Al1.pings(t2).length === 0);
  const sp = SNOWBALL_POINTS[5];
  Zo1.put(sp.x + 1.2, sp.z);
  await sleep(120);
  t0 = Date.now();
  Zo1.throwBall(); // no snowballs: refused
  await sleep(250);
  check('a throw with no snowballs is refused and reveals nothing', Al1.pings(t0).length === 0 && Al2.pings(t0).length === 0);
  Zo1.s.emit('snowball:refill', 5);
  check('refilled at a supply point', await waitFor(() => Zo1.since('snowball:refilled', t0).length === 1, 1500));
  t0 = Date.now();
  Zo1.throwBall();
  check('an accepted snowball throw pings from where it was thrown', await waitFor(() => Al1.pings(t0).length === 1, 1500) && near(Al1.pings(t0)[0][1], sp.x + 1.2) && near(Al1.pings(t0)[0][2], sp.z) && Al1.pings(t0)[0][0] === Zo1.id());
  const flame = Al1.init.powerups.find((p) => p[1] === 'flame');
  if (!flame) check('a Flame Blaster lies in the town (start the server with MAX_POWERUPS=46)', false);
  else {
    Al2.put(flame[2], flame[4]);
    await sleep(150);
    t0 = Date.now();
    Al2.s.emit('powerup:collect', flame[0]);
    check('Abel collects the Flame Blaster', await waitFor(() => Al2.since('powerup:taken', t0).some((e) => e.msg[2] === 'flame'), 1500));
    await sleep(500);
    t0 = Date.now();
    Al2.swing();
    check('a Flame Blaster puff (hit or miss) pings', await waitFor(() => Al1.pings(t0).length === 1 && Zo1.pings(t0).length === 1, 1500) && Al1.pings(t0)[0][0] === Al2.id() && near(Al1.pings(t0)[0][1], flame[2]) && near(Al1.pings(t0)[0][2], flame[4]));
  }
  t0 = Date.now();
  Al1.s.emit('radar:ping', [Zo1.id(), 1, 2, 0]);
  Al1.s.emit('radar:reveal', [Zo1.id(), 1, 2, 0]);
  Al1.s.emit('radar:ping', 'x');
  await sleep(250);
  check('a client cannot send a reveal: nobody receives anything', Al2.pings(t0).length === 0 && Zo1.pings(t0).length === 0 && Al1.pings(t0).length === 0);
  for (const c of [Al1, Al2, Zo1, Out1, Out2]) c.close();
  // A knocked-out player's swing is refused (a fresh room, so nothing earlier gets in the way).
  const [K1, K2, K3] = await roomOf([['Kaia', ALIEN()], ['Kimi', ALIEN('cherry')], ['Kito', ZOMBIE()]], { mode: FFA, roundSeconds: 60 });
  await play(K1, [K1, K2, K3]);
  K2.put(10, 10); K3.put(30, 30); K1.put(10, 11.2, Math.PI);
  await sleep(1800);
  t0 = Date.now();
  // v0.4.2: health-based combat: a tag takes 25 of 100 health, so four tags (one per cooldown) knock Kimi out
  for (let i = 0; i < 4 && !K1.since('player:ko', t0).length; i++) {
    K1.swing(); // tags Kimi, who stands in front
    await sleep(PRIMARIES['energy-pulse'].impactMs + 500);
    if (!K1.since('player:ko', t0).length) await sleep(1700);
  }
  const ko = K1.since('player:ko', t0).at(-1);
  check('Kimi was tagged (to test a knocked-out swing)', !!ko && ko.msg[0] === K2.id(), JSON.stringify(K1.ev.slice(-4).map((e) => e.ev)));
  if (ko) {
    const t3 = Date.now();
    K2.swing();
    await sleep(400);
    check('a knocked-out player\'s swing is refused: no ping to anyone', K1.pings(t3).length === 0 && K3.pings(t3).length === 0);
  }
  for (const c of [K1, K2, K3]) c.close();
}

head('2 server: teams (Aliens vs. Zombies) and reconnects');
{
  const [Ta1, Tz1, Ta2, Tz2] = await roomOf([['Ava', ALIEN()], ['Zane', ZOMBIE()], ['Abe', ALIEN('cherry')], ['Zia', ZOMBIE('lilac')]], { mode: AVZ, roundSeconds: 40 });
  await play(Ta1, [Ta1, Tz1, Ta2, Tz2]);
  check('teams: Ava and Abe aliens, Zane and Zia zombies', Ta1.init.you.team === 'aliens' && Ta2.init.you.team === 'aliens' && Tz1.init.you.team === 'zombies' && Tz2.init.you.team === 'zombies');
  Ta1.put(40, 40); Ta2.put(44, 40); Tz1.put(-40, -40); Tz2.put(-44, -40);
  await sleep(200);
  let t0 = Date.now();
  Ta1.swing();
  check('an alien\'s Energy Pulse pings both zombies', await waitFor(() => Tz1.pings(t0).length === 1 && Tz2.pings(t0).length === 1, 1500));
  check('…and not her team mate, nor herself', Ta2.pings(t0).length === 0 && Ta1.pings(t0).length === 0);
  await sleep(300);
  t0 = Date.now();
  Tz1.special(-40, 0, -40);
  check('a zombie\'s Stomp pings both aliens only', await waitFor(() => Ta1.pings(t0).length === 1 && Ta2.pings(t0).length === 1, 1500) && Tz2.pings(t0).length === 0 && Tz1.pings(t0).length === 0);
  t0 = Date.now();
  Ta2.special(44 + 4, 0, 40);
  await waitFor(() => Tz1.since('ability:used', t0).length === 1, 1500);
  await sleep(150);
  check('an alien Teleport reveals nothing to anyone', [Ta1, Ta2, Tz1, Tz2].every((c) => c.pings(t0).length === 0));
  // Reconnect: a zombie drops and comes back within the window.
  await sleep(PACE);
  Ta1.put(30, 30);
  await sleep(100);
  t0 = Date.now();
  Ta1.swing();
  await waitFor(() => Tz2.pings(t0).length === 1, 1500);
  const session = Tz2.session;
  Tz2.close();
  await sleep(700);
  const back = await client('Zia', { session, look: ZOMBIE('lilac') });
  await waitFor(() => back.init, 5000);
  const radar = back.init?.radar ?? [];
  check('reconnect inside 3 s: world:init carries the opponent\'s ping, with its age', radar.length === 1 && radar[0][0] === Ta1.id() && near(radar[0][1], 30) && near(radar[0][2], 30) && radar[0][3] >= 500 && radar[0][3] < RADAR_REVEAL_MS, JSON.stringify(radar));
  check('…and never a team mate\'s', !radar.some((r) => r[0] === Tz1.id()));
  back.close();
  await sleep(RADAR_REVEAL_MS + 300);
  const back2 = await client('Zia', { session, look: ZOMBIE('lilac') });
  await waitFor(() => back2.init, 5000);
  check('reconnect after 3 s: nothing carried', (back2.init?.radar ?? []).length === 0, JSON.stringify(back2.init?.radar));
  for (const c of [Ta1, Tz1, Ta2, back2]) c.close();
}

head('3 server: rounds');
{
  const [h, g] = await roomOf([['Rhea', ALIEN()], ['Gus', ZOMBIE()]], { mode: FFA, roundSeconds: 40 });
  await play(h, [h, g]);
  h.put(50, 50); g.put(-50, 50); await sleep(150);
  let t0 = Date.now();
  h.swing();
  check('a ping in round 1', await waitFor(() => g.pings(t0).length === 1, 1500));
  const r = await h.req('round:end');
  check('the host ends the round', r.ok && (await waitFor(() => g.round()?.state === 'results', 4000)));
  await sleep(PACE);
  t0 = Date.now();
  h.swing();
  await sleep(300);
  check('after the round has ended a swing pings nobody', g.pings(t0).length === 0);
  const again = await h.req('round:rematch');
  const ok = again.ok && (await waitFor(() => g.round()?.id === 2 && g.round()?.state === 'active' && g.inits >= 2, 12000));
  check('Play Again: round 2 is active with a fresh world', ok);
  check('round 2\'s world:init carries no old ping', (g.init?.radar ?? []).length === 0, JSON.stringify(g.init?.radar));
  check('world:init always has the radar list (possibly empty)', Array.isArray(g.init?.radar));
  h.close(); g.close();
}
for (const c of [...clients]) c.close();

// =============================================================================================
// Part 2: the UI
// =============================================================================================
const browsers = [];
const loaded = (p) => p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
async function open(label, { viewport = { width: 1280, height: 720 }, mobile = false, query = '&quickplay' } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport, deviceScaleFactor: mobile || shotsAt ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage();
  p.label = label;
  // Headless Chrome never locks the mouse, so the pause menu would cover the pictures.
  if (shotsAt) await p.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#esc-menu{display:none!important}#lock-hint{display:none!important}'; document.head.append(st); }));
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) { errors.push(`${label}: ${m.text()}`); console.error('[console]', label, m.text()); } });
  await p.goto(`${base}${base.includes('?') ? '&' : '?'}quality=low&env=classic&evening=0${query}`);
  await loaded(p);
  return p;
}
async function enter(p, name) {
  await p.fill('#nickname', name);
  await p.click('#play');
  await p.waitForFunction(() => window.koreez.net().status === 'connected' && window.koreez.net().you && window.koreez.welcome().playing, null, { timeout: 30000 });
  await sleep(500);
}
const MM = (p) => p.evaluate(() => window.koreez.minimap());
const RD = (p) => p.evaluate(() => window.koreez.radar());
const stand = (p, x, z, yaw = 0) => p.evaluate(([x, z, yaw]) => {
  const k = window.koreez;
  k.teleport(x, z, yaw);
  const c = k.camera; c.yaw = c.targetYaw = yaw - Math.PI; c.pitch = c.targetPitch = 0.25; c.distance = c.targetDistance = 4; c.snap();
}, [x, z, yaw]).then(() => sleep(350));
const foes = (m) => m.markers.filter((k) => k.kind === 'foe');
const shot = async (p, name) => {
  if (!shotsAt) return;
  await p.screenshot({ path: join(shotsAt, name), scale: 'css' });
  // The radar alone, sharp, for the documentation.
  const mini = p.locator('#minimap');
  if (await mini.isVisible()) await mini.screenshot({ path: join(shotsAt, name.replace('.png', '-radar.png')) });
};
/** Samples the map and the radar together inside the page every `every` ms for `ms`. */
const sample = (p, ms, every = 70) => p.evaluate(([ms, every]) => new Promise((res) => {
  const out = [];
  const t0 = performance.now();
  const id = setInterval(() => {
    const m = window.koreez.minimap();
    out.push({ t: performance.now() - t0, foe: m.markers.filter((k) => k.kind === 'foe').map((k) => ({ id: k.id, x: k.x, z: k.z, alpha: k.alpha })), radar: window.koreez.radar() });
    if (performance.now() - t0 > ms) { clearInterval(id); res(out); }
  }, every);
}), [ms, every]);

head('UI 1 Free-for-All: the compact map');
const A = await open('Alien');
await enter(A, 'Anna');
const X = await client('Xena', { look: ALIEN('cherry'), quick: '' }); // a raw quick-play opponent, an alien like Anna
{
  await sleep(600);
  await stand(A, 0, 12, Math.PI);
  X.put(8, 14);
  await sleep(500);
  let m = await MM(A);
  check('the mini-map shows during the game, about 168 px', m.shown && m.size >= 160 && m.size <= 180, `${m.size}px`);
  check('it was drawn from the town\'s picture (buildings, roads), not the 3D scene', m.world && m.world.buildings >= 20 && m.world.major >= 1 && m.world.roadRuns > 50 && m.world.ms < 60 && m.draws > 0, JSON.stringify(m.world));
  const self = m.markers.find((k) => k.kind === 'self');
  const pl = await A.evaluate(() => ({ x: window.koreez.player().position.x, z: window.koreez.player().position.z, yaw: window.koreez.player().yaw }));
  check('the local player is always there, at the centre, at their real position', !!self && near(self.mx, m.px / 2, 0.51) && near(self.my, m.px / 2, 0.51) && near(self.x, pl.x, 0.05) && near(self.z, pl.z, 0.05));
  check('the arrow faces where the character faces (yaw π: north, up)', near(self.yaw, pl.yaw, 0.01) && near(Math.cos(self.yaw), -1, 0.01), `yaw ${self.yaw.toFixed(2)}`);
  await stand(A, 0, 12, Math.PI / 2);
  m = await MM(A);
  const s2 = m.markers.find((k) => k.kind === 'self');
  check('turning updates the arrow (yaw π/2: east, right)', near(s2.yaw, Math.PI / 2, 0.01), `yaw ${s2.yaw.toFixed(2)}`);
  await stand(A, 0, 12, Math.PI);
  m = await MM(A);
  const pu = m.markers.find((k) => k.kind === 'power');
  const exp = pu && { mx: m.px / 2 + pu.x * m.scale, my: m.px / 2 + (pu.z - 12) * m.scale };
  check('a power-up marker sits where world→map puts it (north-up)', !!pu && near(pu.mx, exp.mx, 3) && near(pu.my, exp.my, 3), pu ? `${pu.mx.toFixed(1)},${pu.my.toFixed(1)} vs ${exp.mx.toFixed(1)},${exp.my.toFixed(1)}` : 'none');
  check('the opponent standing 8 m away is not on the map', foes(m).length === 0 && !m.markers.some((k) => k.kind === 'ally'));
  X.move(8, 0, 20, 0, 5); await sleep(150); X.put(9, 21);
  await sleep(400);
  check('…also after it moved, jumped and landed', foes(await MM(A)).length === 0);
  X.special(9 + 4, 0, 21);
  await sleep(500);
  check('…nor after its Teleport (an alien opponent, the same species as Anna)', foes(await MM(A)).length === 0 && (await RD(A)).length === 0);
  await shot(A, '01-free-for-all.png');
}

head('UI 2 the reveal: 3 seconds, stationary, refreshed');
{
  X.put(14, 18);
  await sleep(PACE);
  const done = sample(A, 4300);
  await sleep(300);
  X.swing(); // an accepted Energy Pulse: a miss, at (14, 18)
  await sleep(450);
  await shot(A, '03-revealed-opponent.png');
  await sleep(300);
  X.put(30, 40); // Xena walks away: the marker must stay where the action was
  const samples = await done;
  const withFoe = samples.filter((s) => s.foe.length > 0);
  check('a red marker appears after the accepted action', withFoe.length > 5);
  check('it is at the place of the action (14, 18), sample after sample, though Xena walked away', withFoe.every((s) => near(s.foe[0].x, 14, 0.02) && near(s.foe[0].z, 18, 0.02)) && samples.some((s) => s.radar.length && near(s.radar[0].x, 14, 0.02)));
  const first = withFoe[0], last = withFoe.at(-1);
  const ageOf = (s) => s.radar[0]?.age ?? 0;
  check('it shows for about 3 s (ping age from the page clock)', ageOf(last) > 2.7 && ageOf(last) <= 3.2 && ageOf(first) < 0.45, `first ${ageOf(first).toFixed(2)} s, last ${ageOf(last).toFixed(2)} s`);
  const lag = 0.22; // the map redraws 12 times a second and the page samples on its own beat
  const early = samples.filter((s) => s.radar.length && ageOf(s) > lag && ageOf(s) < 2.8), late = samples.filter((s) => ageOf(s) > 3 + lag);
  check('every sample between 0.22 s and 2.8 s old shows it; none older than 3.2 s does', early.length > 15 && early.every((s) => s.foe.length > 0) && late.every((s) => s.foe.length === 0), `${early.length} early, ${late.length} late`);
  const alphas = withFoe.map((s) => s.foe[0].alpha);
  check('full strength first, then a gradual fade (non-increasing, ending below 0.6)', alphas[0] === 1 && alphas.every((a, i) => i === 0 || a <= alphas[i - 1] + 1e-9) && alphas.at(-1) < 0.6 && alphas.some((a) => a > 0 && a < 1), `${alphas[0].toFixed(2)} → ${alphas.at(-1).toFixed(2)}`);
  await sleep(500);
  check('after 3 s the marker is gone', foes(await MM(A)).length === 0);
  await shot(A, '04-expired-marker.png');

  // A second accepted action moves the marker and restarts the 3 seconds.
  X.put(-12, 30);
  await sleep(PACE);
  X.swing();
  await waitFor(async () => foes(await MM(A)).length === 1, 2000);
  await sleep(1600);
  const age1 = (await RD(A))[0].age;
  X.put(-6, 22);
  await sleep(100);
  X.swing(); // well past the cooldown: accepted, from a new place
  await waitFor(async () => (await RD(A))[0]?.x > -7, 2000);
  const r1 = (await RD(A))[0];
  check('a second accepted action moves the marker and restarts its 3 seconds', age1 > 1.3 && near(r1.x, -6, 0.02) && near(r1.z, 22, 0.02) && r1.age < 0.6, `age ${age1.toFixed(2)} → ${r1.age.toFixed(2)}`);
  await sleep(2200); // 3.8 s after the first action, 2.2 s after the second: still showing
  const mid = await MM(A);
  check('it is still there 3.8 s after the first action', foes(mid).length === 1 && near(foes(mid)[0].x, -6, 0.02));
  // Two swings at once: only the first is accepted.
  X.put(-30, 40);
  await sleep(PACE);
  X.swing();
  X.swing();
  await sleep(500);
  const rr = await RD(A);
  check('two swings at once: one accepted (the marker is at the new spot), the other adds nothing', rr.length === 1 && near(rr[0].x, -30, 0.02) && rr[0].age < 0.9, JSON.stringify(rr));
  X.put(-33, 41);
  await sleep(120);
  X.s.emit('player:swing', X.swings - 1); // a repeat of the counter that was accepted
  await sleep(300);
  const pos1 = (await RD(A))[0];
  check('a refused (repeated) action does not move or refresh the marker', near(pos1.x, rr[0].x, 0.001) && pos1.age > rr[0].age);
  await sleep(3200);
}

head('UI 3 power-up markers');
{
  await stand(A, 0, 12, Math.PI);
  const list = await A.evaluate(() => window.koreez.powerups().list.map((c) => ({ id: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z })));
  const m = await MM(A);
  const inView = list.filter((c) => Math.hypot(c.x, c.z - 12) <= m.radius * 0.93);
  const markers = m.markers.filter((k) => k.kind === 'power');
  check('the compact map shows the power-ups lying within its view', markers.length >= 1 && Math.abs(markers.length - inView.length) <= 2, `${markers.length} markers, ${inView.length} in view`);
  const total = list.length;
  const target = list.filter((c) => c.y < 1).sort((p, q) => Math.hypot(p.x, p.z - 12) - Math.hypot(q.x, q.z - 12))[0] ?? list[0];
  await stand(A, target.x, target.z, 0);
  const gone = await waitFor(async () => !(await A.evaluate((id) => window.koreez.powerups().list.some((c) => c.id === id), target.id)), 4000);
  await sleep(450);
  const m2 = await MM(A);
  check('picking one up removes its marker', gone && !m2.markers.some((k) => k.kind === 'power' && Math.hypot(k.x - target.x, k.z - target.z) < 0.05));
  await stand(A, 0, 12, Math.PI);
  const respawned = await waitFor(async () => (await A.evaluate(() => window.koreez.powerups().list.length)) >= total, 26000);
  await sleep(500);
  const m3 = await MM(A);
  const list3 = await A.evaluate(() => window.koreez.powerups().list.map((c) => ({ x: c.x, z: c.z })));
  const inView3 = list3.filter((c) => Math.hypot(c.x, c.z - 12) <= m3.radius * 0.93);
  check('the replacement power-up appears on the map when it respawns', respawned && Math.abs(m3.markers.filter((k) => k.kind === 'power').length - inView3.length) <= 2 && list3.length >= total, `${m3.markers.filter((k) => k.kind === 'power').length} vs ${inView3.length}`);
}

head('UI 4 the full map');
{
  await stand(A, 0, 12, Math.PI);
  X.put(10, 5);
  await sleep(PACE);
  X.swing();
  await waitFor(async () => foes(await MM(A)).length === 1, 2000);
  await A.keyboard.down('KeyW');
  await sleep(300);
  const v0 = await A.evaluate(() => Math.hypot(window.koreez.player().velocity.x, window.koreez.player().velocity.z));
  await A.keyboard.press('KeyN');
  await sleep(500);
  let m = await MM(A);
  const r = await A.evaluate(() => ({ controller: window.koreez.round().controller, menu: window.koreez.round().menu, hidden: document.getElementById('map-full').hidden, close: !!document.getElementById('map-close').offsetParent }));
  check('N opens the full map, with an obvious Close button', m.expanded && !r.hidden && r.close);
  check('opening releases the controls: the held key is let go and movement is off', v0 > 0.5 && r.controller === false);
  await sleep(400);
  const v1 = await A.evaluate(() => Math.hypot(window.koreez.player().velocity.x, window.koreez.player().velocity.z));
  await A.keyboard.up('KeyW');
  check('the character stands still while the map is open (the server and the others carry on)', v1 < 0.3, `v ${v1.toFixed(2)}`);
  check('the pause menu does not appear over the map', !r.menu);
  check('the full map follows the same rules: no team mates here, at most the one ping', !m.markers.some((k) => k.kind === 'ally') && foes(m).length <= 1);
  await shot(A, '05-expanded-map.png');
  await A.keyboard.press('Escape');
  await sleep(300);
  check('Esc closes it', !(await MM(A)).expanded);
  await sleep(300);
  check('closing hands the controls back', await A.evaluate(() => window.koreez.round().controller));
  await A.keyboard.press('KeyN'); await sleep(250);
  check('N opens it again…', (await MM(A)).expanded);
  await A.keyboard.press('KeyN'); await sleep(250);
  check('…and N closes it', !(await MM(A)).expanded);
  await A.keyboard.press('KeyN'); await sleep(250);
  await A.click('#map-close'); await sleep(250);
  check('the Close button closes it', !(await MM(A)).expanded);
  await A.evaluate(() => document.getElementById('minimap').click()); await sleep(250);
  check('clicking the mini-map opens it', (await MM(A)).expanded);
  await A.mouse.click(5, 5); await sleep(250);
  check('clicking the dark area outside the card closes it', !(await MM(A)).expanded);
  await A.keyboard.press('KeyN'); await sleep(250);
  X.put(-20, 20);
  await sleep(PACE);
  X.swing();
  check('the game goes on while the map is open: a new ping arrives and shows', await waitFor(async () => { const rd = await RD(A); return rd.length === 1 && near(rd[0].x, -20, 0.05); }, 2500));
  const pt = await A.evaluate(() => { const c = document.querySelector('.mf-canvas').getBoundingClientRect(); return window.koreez.minimapPoint(c.left + c.width / 2, c.top + c.height / 2); });
  check('on the full map the point at its centre is the middle of the town', pt && Math.abs(pt.x) < 20 && Math.abs(pt.z) < 20, JSON.stringify(pt));
  await A.keyboard.press('Escape'); await sleep(250);
}

head('UI 5 Settings');
{
  const s0 = await A.evaluate(() => window.koreez.minimapSettings());
  check('defaults: shown, key N', s0.shown === true && s0.key === 'KeyN');
  await A.evaluate(() => window.koreez.minimapSettings({ key: 'KeyM' }));
  check('the mute key (M) cannot be chosen', (await A.evaluate(() => window.koreez.minimapSettings())).key === 'KeyN');
  await A.evaluate(() => window.koreez.minimapSettings({ key: 'KeyB' }));
  await A.keyboard.press('KeyB'); await sleep(250);
  check('another key can: B opens the map', (await MM(A)).expanded);
  await A.keyboard.press('KeyB'); await sleep(250);
  await A.keyboard.press('KeyN'); await sleep(250);
  check('…and N does nothing now', !(await MM(A)).expanded);
  check('the choice is saved on this device', await A.evaluate(() => JSON.parse(localStorage.getItem('avz.minimap.v1')).key === 'KeyB'));
  await A.evaluate(() => window.koreez.minimapSettings({ key: 'KeyN' }));
  await A.evaluate(() => document.getElementById('esc-settings').click());
  await sleep(300);
  check('the Settings screen has the mini-map section', await A.evaluate(() => !!document.getElementById('st-minimap') && /Full map key/.test(document.getElementById('st-mapkey').textContent)));
  await A.evaluate(() => document.getElementById('st-minimap').click());
  await sleep(250);
  let m = await MM(A);
  check('unticking "Show the mini-map" hides it', !m.shown && !m.settings.shown && (await A.evaluate(() => document.getElementById('minimap').hidden)));
  const d0 = m.draws;
  await sleep(700);
  check('nothing is drawn while it is hidden', (await MM(A)).draws === d0);
  await A.evaluate(() => document.getElementById('st-close').click());
  await sleep(300);
  await A.keyboard.press('KeyN'); await sleep(300);
  check('the full map still opens from its key while the compact one is hidden', (await MM(A)).expanded);
  await A.keyboard.press('Escape'); await sleep(250);
  await A.evaluate(() => window.koreez.minimapSettings({ shown: true }));
  await sleep(300);
  m = await MM(A);
  check('shown again: drawing resumes', m.shown && m.draws > d0);
  await A.evaluate(() => document.getElementById('esc-settings').click());
  await sleep(250);
  await A.evaluate(() => document.getElementById('st-mapkey').click());
  await A.keyboard.press('KeyM');
  await sleep(150);
  check('choosing a used key in Settings is refused with a message', await A.evaluate(() => /already used/.test(document.getElementById('st-mapnote').textContent)) && (await A.evaluate(() => window.koreez.minimapSettings())).key === 'KeyN');
  await A.keyboard.press('KeyJ');
  await sleep(150);
  check('a free key is taken (J)', (await A.evaluate(() => window.koreez.minimapSettings())).key === 'KeyJ' && (await A.evaluate(() => document.getElementById('st-mapkey-v').textContent)) === 'J');
  await A.evaluate(() => document.getElementById('st-close').click());
  await A.evaluate(() => window.koreez.minimapSettings({ key: 'KeyN' }));
  await sleep(200);
  const rate = await A.evaluate(() => new Promise((res) => { const a = window.koreez.minimap().draws; setTimeout(() => res((window.koreez.minimap().draws - a) / 2), 2000); }));
  check('the map redraws at about 12 Hz (not every frame)', rate >= 8 && rate <= 16, `${rate.toFixed(1)} per second`);
  const cost = (await MM(A)).cost;
  check('a redraw is cheap (average under 2 ms, even in headless software rendering)', cost.avgMs < 2, `avg ${cost.avgMs.toFixed(2)} ms, slowest ${cost.maxMs.toFixed(1)} ms`);
  console.log(`INFO  [${section}] draw cost: average ${cost.avgMs.toFixed(3)} ms at ~${rate.toFixed(0)} Hz = ${(cost.avgMs * rate / 10).toFixed(2)} % of one CPU core`);
}

head('UI 6 leaving the game');
{
  X.put(5, 20);
  await sleep(PACE);
  X.swing();
  await waitFor(async () => (await RD(A)).length === 1, 2000);
  await A.evaluate(() => document.getElementById('esc-leave').click());
  await waitFor(async () => !(await A.evaluate(() => window.koreez.welcome().playing)), 5000);
  await sleep(300);
  const m = await MM(A);
  check('leaving the game clears every ping and hides the map', (await RD(A)).length === 0 && !m.shown && foes(m).length === 0);
}
X.close();
await A.context().browser().close();

head('UI 7 team mode');
{
  const TP = await open('Team page', { query: '' });
  const H = await client('Hera', { look: ALIEN('golden') });
  const T1 = await client('Tess', { look: ZOMBIE('lime') });
  const T2 = await client('Tom', { look: ALIEN('cherry') });
  const T3 = await client('Tia', { look: ZOMBIE('lilac') });
  await H.req('room:create', { mode: AVZ, roundSeconds: 40 });
  for (const c of [T1, T2, T3]) await c.req('room:join', H.room.code);
  await TP.fill('#nickname', 'Uma');
  await TP.click('#play');
  await TP.waitForFunction(() => window.koreez.lobby().link === 'connected', null, { timeout: 15000 });
  await TP.click('#lb-to-join');
  await TP.fill('#lb-code', H.room.code);
  await TP.click('#lb-join-go');
  await TP.waitForFunction(() => window.koreez.lobby().screen === 'room', null, { timeout: 15000 });
  for (const c of [H, T1, T2, T3]) await c.req('room:ready', true);
  await TP.click('#lb-ready');
  await sleep(300);
  const all = [H, T1, T2, T3];
  const r = await H.req('room:start', {});
  const ok = r.ok && (await waitFor(() => all.every((c) => c.round()?.state === 'active' && c.init?.you), 9000));
  check('a team round with five players', ok);
  await TP.waitForFunction(() => window.koreez.round().state === 'active' && window.koreez.round().controller, null, { timeout: 12000 });
  const myTeam = (await TP.evaluate(() => window.koreez.teams())).team;
  const mates = all.filter((c) => c.init.you.team === myTeam);
  const foesRaw = all.filter((c) => c.init.you.team !== myTeam);
  check('Uma has a team, with team mates and opponents among the others', !!myTeam && mates.length >= 1 && foesRaw.length >= 1, `${myTeam}: ${mates.map((c) => c.name)} vs ${foesRaw.map((c) => c.name)}`);
  await stand(TP, 0, 12, Math.PI);
  mates[0].put(6, 16);
  for (const f of foesRaw) f.put(-7, 14);
  for (const o of mates.slice(1)) o.put(90, 90);
  await sleep(700);
  let m = await MM(TP);
  const allies = m.markers.filter((k) => k.kind === 'ally');
  check('team mates are always visible, at their synchronized positions', allies.some((k) => near(k.x, 6, 0.3) && near(k.z, 16, 0.3)), JSON.stringify(allies.map((k) => [k.id, +k.x.toFixed(1), +k.z.toFixed(1)])));
  if (mates.length > 1) check('a distant team mate is pinned to the rim', allies.some((k) => k.edge));
  check('opponents standing next to Uma are not shown', foes(m).length === 0 && allies.length === mates.length);
  await shot(TP, '02-team-mode.png');
  mates[0].swing();
  await sleep(400);
  check('a team mate\'s attack does not make a red marker', foes(await MM(TP)).length === 0 && (await RD(TP)).length === 0);
  const actor = foesRaw[0];
  if (actor.init.you.team === 'zombies') actor.special(-7, 0, 14); else actor.swing();
  check('an opponent\'s accepted action does', await waitFor(async () => foes(await MM(TP)).length === 1, 2000));
  const pm = foes(await MM(TP))[0];
  check('…at the place of the action', near(pm.x, -7, 0.05) && near(pm.z, 14, 0.05) && pm.id === actor.id());
  const teleporter = [...mates, ...foesRaw].find((c) => c.init.you.team === 'aliens' && c !== actor);
  await sleep(300);
  if (teleporter) {
    const before = (await RD(TP)).length;
    teleporter.special(teleporter.last.x + 4, 0, teleporter.last.z);
    await sleep(500);
    check('an alien\'s Teleport adds nothing, on either side', (await RD(TP)).length <= before && !foes(await MM(TP)).some((k) => k.id === teleporter.id() && k.age < 0.4));
  }
  await TP.keyboard.press('KeyN'); await sleep(400);
  const fm = await MM(TP);
  check('the full map shows the team mates too, and no opponent but the ping', fm.expanded && fm.markers.filter((k) => k.kind === 'ally').length === mates.length && fm.markers.filter((k) => k.kind === 'foe').length <= 1);
  await TP.keyboard.press('Escape'); await sleep(250);
  await sleep(PACE);
  actor.swing();
  await waitFor(async () => (await RD(TP)).length >= 1, 2000);
  await H.req('round:end');
  await TP.waitForFunction(() => window.koreez.round().results, null, { timeout: 8000 }).catch(() => {});
  await sleep(500);
  m = await MM(TP);
  check('when the round ends, the pings are cleared and the map is away (the results take over)', (await RD(TP)).length === 0 && foes(m).length === 0 && !m.shown, JSON.stringify({ radar: await RD(TP), shown: m.shown, round: await TP.evaluate(() => window.koreez.round().state + '/' + window.koreez.round().results) }));
  const again = await H.req('round:rematch');
  await TP.waitForFunction(() => { const rd = window.koreez.round(); return rd.id === 2 && rd.state === 'active' && !rd.results; }, null, { timeout: 14000 }).catch(() => {});
  await sleep(1200);
  m = await MM(TP);
  check('Play Again: a new round starts with no old ping and the map back', again.ok && m.shown && foes(m).length === 0 && (await RD(TP)).length === 0);
  for (const c of [H, T1, T2, T3]) c.close();
  await TP.context().browser().close();
}

head('UI 8 layouts');
async function layoutCase(name, viewport, mobile) {
  const P = await open(name, { viewport, mobile });
  await enter(P, 'Lay' + name.slice(0, 3));
  await sleep(1200);
  const res = await P.evaluate(() => {
    const m = window.koreez.minimap();
    const vis = (el) => el && el.offsetParent !== null && !el.hidden && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
    const rects = {};
    for (const [k, sel] of Object.entries({
      title: '.hud.title', settings: '.hud.settings', round: '#round-bar', kit: '#kit', abilities: '#abilities', snow: '#snowballs', pause: '.tc-pause', board: '.tc-board',
      primary: '.tc-primary', special: '.tc-special', jump: '.tc-jump', sprint: '.tc-sprint', interact: '.tc-interact', stick: '.tc-stick', room: '#room-chip',
    })) {
      const el = document.querySelector(sel);
      if (vis(el)) { const r = el.getBoundingClientRect(); if (r.width > 0) rects[k] = { x: r.x, y: r.y, w: r.width, h: r.height }; }
    }
    return { m, rects, vw: innerWidth, vh: innerHeight, touchUi: document.getElementById('app').classList.contains('touch-ui') };
  });
  const r = res.m.rect;
  const hit = (b) => r.x < b.x + b.w && r.x + r.w > b.x && r.y < b.y + b.h && r.y + r.h > b.y;
  const clash = Object.entries(res.rects).filter(([, b]) => hit(b)).map(([k]) => k);
  const inside = r.x >= 0 && r.y >= 0 && r.x + r.w <= res.vw && r.y + r.h <= res.vh;
  return { P, res, r, clash, inside };
}
{
  const cases = [
    ['desktop', { width: 1280, height: 720 }, false, 160, 180],
    ['landscape-phone', { width: 844, height: 390 }, true, 85, 110],
    ['small-landscape', { width: 667, height: 320 }, true, 80, 110],
    ['portrait-phone', { width: 390, height: 844 }, true, 80, 110],
    ['small-portrait', { width: 360, height: 640 }, true, 80, 110],
  ];
  for (const [name, vp, mobile, lo, hi] of cases) {
    const c = await layoutCase(name, vp, mobile);
    check(`${name} ${vp.width}×${vp.height}: the mini-map is ${Math.round(c.r.w)} px (${lo}–${hi}) and inside the screen`, c.res.m.shown && c.r.w >= lo && c.r.w <= hi && c.inside, `${Math.round(c.r.x)},${Math.round(c.r.y)} ${Math.round(c.r.w)}px`);
    check(`${name}: it overlaps no timer, status bar, team tag, power-up timer, cooldown, pause, scoreboard or action button`, c.clash.length === 0, c.clash.join(',') + ' ' + JSON.stringify(Object.fromEntries(Object.entries(c.res.rects).filter(([k]) => c.clash.includes(k)))));
    if (mobile) {
      check(`${name}: the touch controls and the mini-map are both up`, c.res.touchUi && !!c.res.rects.pause && !!c.res.rects.primary);
      await c.P.touchscreen.tap(c.r.x + c.r.w / 2, c.r.y + c.r.h / 2);
      await sleep(500);
      const o = await c.P.evaluate(() => ({ m: window.koreez.minimap(), touch: window.koreez.round().controller, pc: !!document.querySelector('.tc-primary')?.offsetParent }));
      check(`${name}: tapping the mini-map opens the full map and releases the touch controls`, o.m.expanded && o.touch === false && !o.pc);
      const cb = await c.P.evaluate(() => { const b = document.getElementById('map-close').getBoundingClientRect(); const card = document.querySelector('.mf-card').getBoundingClientRect(); return { b: [b.x, b.y, b.width, b.height], card: [card.x, card.y, card.width, card.height], vw: innerWidth, vh: innerHeight }; });
      check(`${name}: the full map fits the screen, with a Close button of at least 38 px`, cb.card[0] >= -1 && cb.card[1] >= -1 && cb.card[0] + cb.card[2] <= cb.vw + 1 && cb.card[1] + cb.card[3] <= cb.vh + 1 && cb.b[3] >= 38, JSON.stringify(cb));
      if (name === 'landscape-phone') await shot(c.P, '06-mobile-landscape-full.png');
      if (name === 'portrait-phone') await shot(c.P, '08-mobile-portrait-full.png');
      await c.P.touchscreen.tap(cb.b[0] + cb.b[2] / 2, cb.b[1] + cb.b[3] / 2);
      await sleep(500);
      const o2 = await c.P.evaluate(() => ({ m: window.koreez.minimap(), touch: window.koreez.round().controller }));
      check(`${name}: Close hands the touch controls back`, !o2.m.expanded && o2.touch === true);
      if (name === 'landscape-phone') await shot(c.P, '06-mobile-landscape.png');
      if (name === 'portrait-phone') await shot(c.P, '07-mobile-portrait.png');
    } else await shot(c.P, '00-desktop.png');
    await c.P.context().browser().close();
  }
}
for (const b of browsers) await b.close().catch(() => {});
for (const c of [...clients]) c.close();
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
