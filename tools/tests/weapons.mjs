// Phase 3.21.8: selectable Survival weapons (shared/weapons.ts), rules and server. Three parts:
//   1. headless: the definitions, the attack geometry, the chain, the pace check, upgrades and their caps per weapon;
//   2. real Survival rooms on a real Socket.IO server inside this process (so zombies can be put exactly where a check needs them): damage,
//      range, walls, chains, cooldowns, upgrades, the King, pause, reconnect, revival, rematch, what the other players hear;
//   3. the ordinary server process (server/index.ts): room:weapon, the handshake, every refusal, other modes untouched.
//
//   node --disable-warning=ExperimentalWarning tools/tests/weapons.mjs [port=3114] [--only=5,6]
//
// Uses the port and the next one. The sections (1-3 headless, 4-9 rooms, 10 the server process) do not depend on each other: --only runs
// some of them, so several runs on different ports can share the work.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io } from 'socket.io-client';
import { PRIMARIES, primaryRange, PULSE_WALL_SLACK } from '../../shared/abilities.ts';
import { BOT_ID_BASE, BotState } from '../../shared/bots.ts';
import { COMBAT } from '../../shared/combat.ts';
import { parseSwing } from '../../shared/protocol.ts';
import { SURVIVAL } from '../../shared/survival.ts';
import { NO_MODS, upgradedCooldownMs, upgradedDamage, upgradedRange, upgradeMods, UPGRADES } from '../../shared/upgrades.ts';
import { attackDistance, cadenceDue, chainTargets, DEFAULT_WEAPON, isWeaponId, WEAPON_IDS, WEAPONS } from '../../shared/weapons.ts';
import { blockedStretch, lineClear, NAV, walkable } from '../../server/navigation.ts';
import { Lobby } from '../../server/rooms.ts';
import { BotManager } from '../../server/bots.ts';
import { SurvivalDirector } from '../../server/survival.ts';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 3114);
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').map(Number);
const want = (n) => !only || only.includes(n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0, section = '';
const check = (name, ok, extra = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra !== '' ? '  ' + extra : ''}`); };
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(15); } };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const [PULSE, PLASMA, ARC] = WEAPON_IDS.map((id) => WEAPONS[id]);
const maxed = upgradeMods({ 'quick-pulse': 3, 'power-surge': 3, 'long-reach': 2, 'frost-touch': 2, recovery: 2, vitality: 3 });

// --- 1. headless ---------------------------------------------------------------------------------------------------------
head('1 definitions');
check('Energy Pulse: 25 HP, 7.8 m, 38° cone, 650 ms, knockback, the default', DEFAULT_WEAPON === 'energy-pulse' && PULSE.damage.join() === '25' && near(PULSE.range, primaryRange('energy-pulse', 'aliens')) && near(PULSE.shape.halfAngle, (38 * Math.PI) / 180) && PULSE.cooldownMs === 650 && PULSE.knockback);
{
  const p = PRIMARIES['energy-pulse'];
  check('…its definition agrees with the ability the other modes play', p.range === 2.6 && ['maxRise', 'impactMs', 'durationMs', 'cooldownMs', 'minIntervalMs'].every((k) => p[k] === PULSE[k]) && p.halfAngle === PULSE.shape.halfAngle && PULSE.maxRange === UPGRADES.limits.maxRange && PULSE.damage[0] === SURVIVAL.primaryDamage);
}
check('Plasma Blaster: 40 HP, 18 m, 900 ms, one target, no knockback', PLASMA.damage.join() === '40' && PLASMA.range === 18 && PLASMA.cooldownMs === 900 && PLASMA.chainRange === 0 && !PLASMA.knockback && PLASMA.shape.kind === 'beam');
check('Arc Blaster: 30/20/10 HP, 10 m, 4 m jumps, 1400 ms, no knockback', ARC.damage.join() === '30,20,10' && ARC.range === 10 && ARC.chainRange === 4 && ARC.cooldownMs === 1400 && !ARC.knockback);
check('ids: only the three are weapons', WEAPON_IDS.every(isWeaponId) && ![null, undefined, 1, '', 'axe', 'zombie-swipe', '__proto__', 'toString', ['arc-blaster']].some(isWeaponId));
check('swing payloads: the old forms still work, the aim is optional and checked', JSON.stringify([parseSwing(4), parseSwing([4, 2]), parseSwing([4, 2, 1]), parseSwing([4, 2, NaN]), parseSwing([4, 2, 'x']), parseSwing([4, 2, 5000]), parseSwing([4, 2, 1, 1]), parseSwing([4, 'x', 1])]) === JSON.stringify([[4, -1, null], [4, 2, null], [4, 2, 1], null, null, null, null, null]));

if (want(2)) head('2 geometry, chain, pace');
if (want(2)) {
  const at = (w, x, z, pad = 0, range = w.range) => attackDistance(w.shape, range, x, z, 0, 1, pad);
  check('plasma: a straight corridor: 18 m ahead hits, 18.1 does not', at(PLASMA, 0, 18) === 18 && at(PLASMA, 0, 18.1) === -1);
  check('plasma: 0.8 m to the side hits near and far, 0.9 m misses, behind misses', at(PLASMA, 0.8, 5) > 0 && at(PLASMA, 0.8, 17) > 0 && at(PLASMA, 0.9, 5) === -1 && at(PLASMA, 0.9, 17) === -1 && at(PLASMA, 0, -2) === -1);
  check('arc: a 20° cone', at(ARC, Math.sin(0.34) * 9, Math.cos(0.34) * 9) > 0 && at(ARC, Math.sin(0.37) * 9, Math.cos(0.37) * 9) === -1 && at(ARC, 0, 10.1) === -1);
  check('the King is reached sooner and wider (hitRadius)', near(at(PLASMA, 0, 18.7, 0.75), 17.95) && at(PLASMA, 1.5, 10, 0.75) > 0 && at(PLASMA, 1.6, 10, 0.75) === -1);
  const b = (id, x, z, pad = 0) => ({ id, x, z, pad });
  const run = (first, all, clear = () => true, max = 3) => chainTargets(first, all, 4, max, clear).map((t) => t.id).join();
  const line = [b(1, 0, 0), b(2, 0, 3.9), b(3, 0, 7.8), b(4, 0, 11.7)];
  check('chain: from each zombie to the next, three at most', run(line[0], line) === '1,2,3');
  check('chain: 4 m reaches, 4.05 m does not', run(b(1, 0, 0), [b(1, 0, 0), b(2, 4, 0)]) === '1,2' && run(b(1, 0, 0), [b(1, 0, 0), b(2, 4.05, 0)]) === '1');
  check('chain: never the same zombie twice (two zombies: two hits)', run(b(1, 0, 0), [b(1, 0, 0), b(2, 1, 0)]) === '1,2');
  check('chain: the nearest next, whatever the order of the list', run(b(1, 0, 0), [b(9, 3, 0), b(5, 1, 0), b(1, 0, 0), b(7, 2, 0)]) === '1,5,7');
  check('chain: a blocked jump is not made, another way round is', run(b(1, 0, 0), [b(1, 0, 0), b(2, 1, 0), b(3, 2, 0)], (p, q) => p.id + q.id !== 3) === '1,3,2');
  check('chain: the King’s body counts', run(b(1, 0, 0), [b(1, 0, 0), b(2, 4.7, 0, 0.75)]) === '1,2');
  // pace: a page that attacks exactly on its cooldown with ±200 ms of network jitter is never refused; a page twice as fast gets no more than the cooldown allows
  let due = 0, refused = 0;
  for (let i = 0; i < 400; i++) { const d = cadenceDue(1e6 + i * 900 + (i % 3) * 70, due, 900, 680); if (d < 0) refused++; else due = d; }
  check('pace: jittery but honest attacks all count', refused === 0);
  let n = 0; due = 0;
  for (let t = 0; t < 90_000; t += 10) { const d = cadenceDue(1e6 + t, due, 900, 680); if (d >= 0) { due = d; n++; } }
  check('pace: hammering for 90 s gives the cooldown’s 100 attacks (one early at most)', n >= 100 && n <= 101, n);
}

if (want(3)) head('3 upgrades and their caps');
if (want(3)) {
  const row = (w, m) => [upgradedCooldownMs(w.cooldownMs, m), w.damage.map((d) => upgradedDamage(d, m)), +upgradedRange(w.range, m, w.maxRange).toFixed(2)];
  console.log(WEAPON_IDS.map((id) => `      ${id}: base ${JSON.stringify(row(WEAPONS[id], NO_MODS))} max ${JSON.stringify(row(WEAPONS[id], maxed))}`).join('\n'));
  check('Energy Pulse at the maximum: 357.5 ms, 40 HP, 10.14 m (as before)', near(row(PULSE, maxed)[0], 357.5, 1e-6) && row(PULSE, maxed)[1][0] === 40 && row(PULSE, maxed)[2] === 10.14);
  check('Plasma at the maximum: 495 ms, 64 HP, 23.4 m', near(row(PLASMA, maxed)[0], 495, 1e-6) && row(PLASMA, maxed)[1][0] === 64 && row(PLASMA, maxed)[2] === 23.4);
  check('Arc at the maximum: 770 ms, 48/32/16 HP, 13 m', near(row(ARC, maxed)[0], 770, 1e-6) && row(ARC, maxed)[1].join() === '48,32,16' && row(ARC, maxed)[2] === 13);
  check('one level of Long Reach helps every weapon by its full 15%', WEAPON_IDS.every((id) => near(upgradedRange(WEAPONS[id].range, upgradeMods({ 'long-reach': 1 }), WEAPONS[id].maxRange), WEAPONS[id].range * 1.15, 1e-9)));
  const wild = { ...NO_MODS, rangeFactor: 9 };
  check('the caps hold whatever the factor', WEAPON_IDS.every((id) => upgradedRange(WEAPONS[id].range, wild, WEAPONS[id].maxRange) === WEAPONS[id].maxRange));
}

// --- 2. real rooms, in this process ----------------------------------------------------------------------------------------
const http = createServer();
const server = new Server(http);
let nextId = 1;
const tuning = {
  intermissionMs: 700, upgradeCards: 9, soloZombies: [8, 8, 8], waveMix: [[8, 0, 0]], zombieClearOfPlayers: 10, zombiesPerExtraPlayer: 0,
  zombieTypes: { normal: { health: 1000, damage: 1, speed: 0.1 } }, healthPickups: 0, boss: { every: 99 },
};
const worldCfg = { maxPowerups: 0, onlyKinds: [], flameRange: 4, bots: 0, botManager: BotManager, combat: {}, survival: { director: SurvivalDirector, tuning } };
const lobby = new Lobby(server, { maxRooms: 8, cleanupMs: 60_000, reservationMs: 20_000, soloTesting: true, world: worldCfg, loadSurvival: async () => true, nextPlayerId: () => nextId++ });
server.on('connection', (socket) => {
  const a = socket.handshake.auth;
  const conn = { socket, session: a.session, requested: a.name, look: null, looks: {}, weapon: isWeaponId(a.weapon) ? a.weapon : DEFAULT_WEAPON, resume: a.resume ?? null, member: null, tokens: 99, tokensAt: Date.now() };
  if (!lobby.attach(conn)) socket.emit('room:state', null);
  for (const [ev, fn] of [['room:create', 'create'], ['room:join', 'join'], ['room:ready', 'ready'], ['room:start', 'start'], ['room:weapon', 'weapon']]) socket.on(ev, (x, ack) => { conn.tokens = 99; lobby[fn](conn, x, ack); });
  socket.on('round:loaded', (id) => lobby.roundLoaded(conn, id));
  socket.on('round:end', (ack) => lobby.endRound(conn, ack));
  socket.on('round:rematch', (ack) => lobby.rematch(conn, ack));
  socket.on('room:end', (ack) => lobby.end(conn, ack));
  socket.on('game:pause', (p, ack) => lobby.pause(conn, p, ack));
  for (const [ev, fn] of [['player:move', 'move'], ['player:swing', 'swing']]) socket.on(ev, (p) => { const m = conn.member; if (m?.room.world && m.player) m.room.world[fn](m.player, p); });
  socket.on('upgrade:pick', (p, ack) => ack(conn.member.room.world.pickUpgrade(conn.member.player, p)));
  socket.on('disconnect', (r) => lobby.detach(conn, r));
});
await new Promise((r) => http.listen(PORT, '127.0.0.1', r));

async function page(url, name, { session = name + '-session-' + Math.random().toString(36).slice(2), weapon, resume } = {}) {
  const s = io(url, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session, ...(weapon ? { weapon } : {}), ...(resume ? { resume } : {}) } });
  const c = { s, name, session, room: null, init: null, hits: [], shots: [], swung: [], joined: [], health: [], up: null, sv: null, seq: 0, sw: 0 };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => { c.init = m; c.up = m.upgrades ?? null; c.sv = m.survival ?? null; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
  s.on('zombie:hit', (m) => c.hits.push({ m, t: performance.now() }));
  s.on('weapon:shot', (m) => c.shots.push({ m, t: performance.now() }));
  s.on('player:swung', (m) => c.swung.push(m));
  s.on('player:joined', (m) => c.joined.push(m));
  s.on('player:health', (m) => c.health.push(m));
  s.on('upgrade:state', (m) => { c.up = m; });
  s.on('survival:state', (m) => { c.sv = m; });
  c.ask = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a);
  c.move = (x, z, yaw = 0, y = 0.1) => { c.at = { x, z, yaw }; s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]); };
  c.swing = (reach = 99, yaw = c.at?.yaw ?? 0) => s.emit('player:swing', reach === null ? ++c.sw : yaw === null ? [++c.sw, reach] : [++c.sw, reach, yaw]);
  await new Promise((r) => s.once('room:state', r));
  return c;
}
const LOCAL = `http://127.0.0.1:${PORT}`;
const roomOf = (c) => lobby.rooms.get(c.room.code);
const worldOf = (c) => roomOf(c).world;
const recOf = (c) => worldOf(c).players.get(c.room.you);
/** Creates a Survival room with these pages in it (the first is the host), picks weapons, starts, waits for the zombies. */
async function match(list) {
  const pages = [];
  for (const [name, weapon] of list) pages.push(Object.assign(await page(LOCAL, name), { want: weapon }));
  const [host] = pages;
  await host.ask('room:create', { mode: 'survival' });
  for (const c of pages.slice(1)) await c.ask('room:join', host.room.code);
  for (const c of pages) { if (c.want) await c.ask('room:weapon', c.want); await c.ask('room:ready', true); }
  await host.ask('room:start', { solo: pages.length === 1 });
  if (!(await waitFor(() => host.room?.round?.state === 'active' && pages.every((c) => c.init) && worldOf(host)?.bots.active > 0, 12_000))) throw new Error('the match did not start');
  freeze(host);
  return pages;
}
/** Zombies stand still from now on (held by the manager, as a boss's wind-up does); everyone is safe from swipes. */
const freeze = (c) => { for (const b of worldOf(c).bots.bots) { b.holdUntil = Infinity; b.x = far.x; b.z = far.z; } for (const p of worldOf(c).players.values()) p.hurtUntil = Infinity; };
/** Puts zombie `i` somewhere (everything else stays parked far away). */
const put = (c, i, x, z, more = {}) => Object.assign(worldOf(c).bots.bots[i], { x, z, holdUntil: Infinity, ...more });
const park = (c) => { for (const b of worldOf(c).bots.bots) { b.x = far.x; b.z = far.z; } };
const id = (i) => BOT_ID_BASE + i;
/** One attack; resolves with the hits it made: [zombie, damage]. */
async function fire(c, reach, yaw, ms = 0) {
  const bots = worldOf(c).bots.bots, before = bots.map((b) => b.hp), n = c.shots.length, h = c.hits.length;
  recOf(c).swingDue = 0; recOf(c).swingAt = 0; // each check starts with a rested weapon
  c.swing(reach, yaw);
  await sleep(ms || 620);
  return { hits: c.hits.slice(h).map((x) => [x.m[0] - BOT_ID_BASE, before[x.m[0] - BOT_ID_BASE] - x.m[1]]), raw: c.hits.slice(h), shot: c.shots.slice(n)[0] };
}
const S = (v) => JSON.stringify(v);

// A stage: open ground 27 m long and a few metres wide along +z, a wall case, and a parking spot out of everyone's reach.
let stage = null, far = null;
for (let j = 0; j < 40000 && !stage; j++) {
  const x = NAV.minX + 20 + ((j * 7.31) % (NAV.maxX - NAV.minX - 40)), z = NAV.minZ + 20 + ((j * 3.77) % (NAV.maxZ - NAV.minZ - 60));
  let ok = true;
  for (let dx = -4; ok && dx <= 4; dx += 0.5) ok = lineClear(x + dx, z, x + dx, z + 26);
  if (ok) stage = { x, z };
}
for (let j = 0; j < 20000 && !far; j++) { const x = NAV.minX + ((j * 5.13) % (NAV.maxX - NAV.minX)), z = NAV.minZ + ((j * 9.7) % (NAV.maxZ - NAV.minZ)); if (walkable(x, z) && Math.hypot(x - stage.x, z - stage.z) > 70) far = { x, z }; }
/** Two walkable spots `lo`–`hi` m apart with a solid between them (a blocked stretch of `min`–`max` m). */
function across(lo, hi, min, max) {
  for (let j = 0; j < 400000; j++) {
    const x = NAV.minX + ((j * 1.37) % (NAV.maxX - NAV.minX)), z = NAV.minZ + ((j * 2.91) % (NAV.maxZ - NAV.minZ)), a = j * 0.7, d = lo + ((j * 0.31) % (hi - lo));
    const x2 = x + Math.sin(a) * d, z2 = z + Math.cos(a) * d;
    if (!walkable(x, z) || !walkable(x2, z2)) continue;
    const r = blockedStretch(x, z, x2, z2);
    if (r >= min && r <= max) return { ax: x, az: z, bx: x2, bz: z2, yaw: Math.atan2(x2 - x, z2 - z), d, r };
  }
  return null;
}
console.log(`\nstage ${S(stage)}, parked at ${S(far)}`);

if (want(4)) head('4 Energy Pulse in a room (unchanged)');
if (want(4)) {
  const [c] = await match([['Pia', null]]);
  check('nobody chose: Energy Pulse', c.room.members[0].weapon === 'energy-pulse' && c.init.you.weapon === 'energy-pulse' && recOf(c).primary === 'energy-pulse');
  c.move(stage.x, stage.z, 0);
  await sleep(50);
  put(c, 0, stage.x, stage.z + 7.7); put(c, 1, stage.x + 1, stage.z + 7.75);
  let r = await fire(c, 7.8, null);
  check('25 HP to the nearest one only, at 7.7 m, with its knockback', S(r.hits) === S([[0, 25]]) && r.raw[0].m[7] === COMBAT.survivalKnockback.normal, S(r.raw.map((x) => x.m)));
  check('no weapon:shot message: old pages see nothing new', !r.shot);
  park(c); put(c, 0, stage.x, stage.z + 7.9);
  r = await fire(c, 7.8, null);
  check('7.9 m: out of range', r.hits.length === 0);
  park(c); put(c, 0, stage.x + Math.sin(0.64) * 5, stage.z + Math.cos(0.64) * 5);
  r = await fire(c, 7.8, null);
  check('36.7° to the side: inside the cone', S(r.hits) === S([[0, 25]]));
  r = await fire(c, 3, null);
  check('a wall at 3 m stops it', r.hits.length === 0);
  c.s.disconnect();
}

if (want(5)) head('5 Plasma Blaster in a room');
if (want(5)) {
  const [c] = await match([['Pax', 'plasma-blaster']]);
  c.move(stage.x, stage.z, 0);
  await sleep(50);
  put(c, 0, stage.x, stage.z + 17.8); put(c, 1, stage.x + 0.3, stage.z + 17.9);
  let r = await fire(c, 18, 0);
  check('40 HP to one zombie at 17.8 m, no knockback', S(r.hits) === S([[0, 40]]) && r.raw[0].m[7] === undefined, S(r.raw.map((x) => x.m)));
  check('weapon:shot names the player, the weapon, the aim, the reach and the target', S(r.shot?.m) === S([c.room.you, 1, 0, 18, [id(0)]]), S(r.shot?.m));
  check('the damage lands when the bolt does (17.8 m at 60 m/s: about 300 ms after the shot)', near(r.raw[0].t - r.shot.t, 297, 60), (r.raw[0].t - r.shot.t).toFixed(0));
  put(c, 0, stage.x, stage.z + 18.1); put(c, 1, far.x, far.z);
  r = await fire(c, 18, 0);
  check('18.1 m: out of range (a claimed reach of 99 m too)', r.hits.length === 0 && (await fire(c, 99, 0)).hits.length === 0);
  put(c, 0, stage.x + 0.75, stage.z + 12);
  r = await fire(c, 18, 0);
  const aside = r.hits.length;
  put(c, 0, stage.x + 0.95, stage.z + 12);
  check('focused: 0.75 m off the line hits, 0.95 m misses', aside === 1 && (await fire(c, 18, 0)).hits.length === 0);
  park(c); put(c, 0, stage.x, stage.z + 6); put(c, 1, stage.x, stage.z + 4);
  check('one target: the nearest on the line', S((await fire(c, 18, 0)).hits) === S([[1, 40]]));
  check('the aim sent with the shot decides, not the last reported facing', (await fire(c, 18, Math.PI)).hits.length === 0);
  check('a wall 3 m away stops it before a zombie at 4 m', (await fire(c, 3, 0)).hits.length === 0 && (await fire(c, 4 - PULSE_WALL_SLACK + 0.01, 0)).hits.length === 1);
  check('without a wall measurement it reaches no farther than an unmeasured pulse (2.6 m)', (await fire(c, null)).hits.length === 0 && (put(c, 1, stage.x, stage.z + 2.5), (await fire(c, null)).hits.length === 1));
  put(c, 1, far.x, far.z);
  const wall = across(8, 17, 4, 12);
  c.move(wall.ax, wall.az, wall.yaw); await sleep(50);
  put(c, 0, wall.bx, wall.bz);
  check(`through a building with a false measurement (99 m): refused by the server’s own map (${wall.r.toFixed(1)} m of building)`, (await fire(c, 99, wall.yaw)).hits.length === 0);
  c.move(stage.x, stage.z, 0, 3); await sleep(50); put(c, 0, stage.x, stage.z + 5);
  check('from a roof (3 m up): nothing, as for the pulse', (await fire(c, 18, 0)).hits.length === 0);
  // cooldown
  c.move(stage.x, stage.z, 0); await sleep(50);
  recOf(c).swingDue = 0; recOf(c).swingAt = 0;
  let h = c.shots.length;
  for (let t = 0; t < 3000; t += 50) { c.swing(18, 0); await sleep(50); }
  await sleep(300);
  const n = c.shots.length - h;
  check('hammering for 3 s: 4 or 5 shots, not 60 (900 ms cooldown)', n >= 4 && n <= 5, n);
  // a pause holds the bolt in flight
  put(c, 0, stage.x, stage.z + 17); await sleep(1200);
  recOf(c).swingDue = 0; h = c.hits.length;
  c.swing(18, 0);
  await sleep(200);
  const p = await c.ask('game:pause', true);
  await sleep(700);
  const during = c.hits.length - h;
  await c.ask('game:pause', false);
  check('pause: a bolt in flight waits, and lands after the resume', p.ok && during === 0 && (await waitFor(() => c.hits.length - h === 1, 1500)));
  // a slot given to a new zombie while the bolt flies
  await sleep(1000); recOf(c).swingDue = 0; h = c.hits.length; const s0 = c.shots.length;
  c.swing(18, 0);
  await waitFor(() => c.shots.length > s0, 1000);
  { const w = worldOf(c); const old = w.bots.bots[0]; w.bots.bots[0] = { ...old, wire: [...old.wire] }; }
  await sleep(500);
  check('a bolt never hits a new zombie that took its target’s place', c.hits.length === h);
  c.s.disconnect();
}

if (want(6)) head('6 Arc Blaster in a room');
if (want(6)) {
  const [c] = await match([['Ari', 'arc-blaster']]);
  c.move(stage.x, stage.z, 0);
  await sleep(50);
  const row = () => { park(c); put(c, 0, stage.x, stage.z + 9.5); put(c, 1, stage.x + 3, stage.z + 11.5); put(c, 2, stage.x, stage.z + 13.5); put(c, 3, stage.x - 3, stage.z + 15); };
  row();
  let r = await fire(c, 10, 0);
  check('30, 20, 10 HP to three different zombies, in order, no knockback; a fourth in reach is spared', S(r.hits) === S([[0, 30], [1, 20], [2, 10]]) && r.raw.every((x) => x.m[7] === undefined), S(r.hits));
  check('weapon:shot lists them in order', S(r.shot?.m) === S([c.room.you, 2, 0, 10, [id(0), id(1), id(2)]]), S(r.shot?.m));
  park(c); put(c, 0, stage.x, stage.z + 5); put(c, 1, stage.x, stage.z + 6);
  check('two zombies: 30 and 20, nobody twice', S((await fire(c, 10, 0)).hits) === S([[0, 30], [1, 20]]));
  put(c, 1, stage.x, stage.z + 9.1);
  check('4.1 m apart: no jump', S((await fire(c, 10, 0)).hits) === S([[0, 30]]));
  put(c, 0, stage.x, stage.z + 10.1); put(c, 1, stage.x, stage.z + 11);
  check('the first must be within 10 m', (await fire(c, 10, 0)).hits.length === 0);
  put(c, 0, stage.x + 3, stage.z + 5);
  put(c, 1, far.x, far.z);
  check('31° to the side: outside its cone', (await fire(c, 10, 0)).hits.length === 0);
  // jumps past solids: many places on the real map
  let tried = 0, jumped = 0;
  for (let k = 0; k < 12; k++) {
    const w = across(1.2 + k * 0.2, 1.7 + k * 0.2, 0.3, 5);
    if (!w) continue;
    // the player stands close to the first one, on the side away from the second
    let from = null;
    for (let a = 0; a < 6.3 && !from; a += 0.2) { const x = w.ax + Math.sin(a) * 1.5, z = w.az + Math.cos(a) * 1.5; if (lineClear(x, z, w.ax, w.az) && Math.hypot(x - w.bx, z - w.bz) > w.d + 0.8) from = { x, z, yaw: Math.atan2(w.ax - x, w.az - z) }; }
    if (!from) continue;
    tried++;
    park(c); put(c, 0, w.ax, w.az); put(c, 1, w.bx, w.bz);
    c.move(from.x, from.z, from.yaw); await sleep(40);
    r = await fire(c, 10, from.yaw, 320);
    if (r.hits.length !== 1 || r.hits[0][0] !== 0) jumped++;
  }
  check(`never jumps past a solid (${tried} places with one between two zombies under 4 m apart)`, tried >= 5 && jumped === 0, `jumped ${jumped}`);
  c.move(stage.x, stage.z, 0); await sleep(50);
  row();
  recOf(c).swingDue = 0; recOf(c).swingAt = 0;
  const h = c.shots.length;
  for (let t = 0; t < 4200; t += 60) { c.swing(10, 0); await sleep(60); }
  await sleep(250);
  check('hammering for 4.2 s: 3 or 4 attacks (1400 ms cooldown)', c.shots.length - h >= 3 && c.shots.length - h <= 4, c.shots.length - h);
  // a defeat in the middle of the chain
  row(); const ko = recOf(c).info.ko;
  worldOf(c).bots.bots[0].hp = 5; worldOf(c).bots.bots[1].hp = 20; worldOf(c).bots.bots[2].hp = 11;
  r = await fire(c, 10, 0);
  check('defeats inside a chain count, and the rest of the chain still lands', r.raw.map((x) => x.m[5]).join() === '1,1,0' && recOf(c).info.ko === ko + 2, S(r.raw.map((x) => x.m)));
  c.s.disconnect();
}

if (want(7)) head('7 upgrades in a room');
if (want(7)) for (const w of [PLASMA, ARC]) {
  const [c] = await match([['Uma', w.id]]);
  const rec = recOf(c);
  rec.build.mods = maxed; // the levels a long match would give
  Object.assign(rec.build.levels, { 'quick-pulse': 3, 'power-surge': 3, 'long-reach': 2, 'frost-touch': 2, recovery: 2, vitality: 3 });
  c.move(stage.x, stage.z, 0); await sleep(50);
  const reach = w.maxRange - 0.1;
  put(c, 0, stage.x, stage.z + reach); if (w === ARC) { put(c, 1, stage.x + 3.9, stage.z + reach); put(c, 2, stage.x + 3.9, stage.z + reach - 3.9); }
  let r = await fire(c, 99, 0, 800);
  check(`${w.name}: Power Surge and Long Reach: ${w.damage.map((d) => Math.round(d * 1.6)).join('/')} HP at ${reach.toFixed(1)} m`, S(r.hits.map((x) => x[1])) === S(w.damage.map((d) => Math.round(d * 1.6))), S(r.hits));
  check(`${w.name}: Frost Touch slows every zombie it hits`, r.raw.every((x) => x.m[6] === 1) && worldOf(c).bots.bots[0].slowFactor === 0.5);
  put(c, 0, stage.x, stage.z + w.maxRange + 0.2); put(c, 1, far.x, far.z); put(c, 2, far.x, far.z);
  check(`${w.name}: the cap (${w.maxRange} m) holds`, (await fire(c, 99, 0, 800)).hits.length === 0);
  rec.hp = 50; put(c, 0, stage.x, stage.z + 3, { hp: 1 }); 
  await fire(c, 99, 0);
  check(`${w.name}: Recovery: +10 HP for the defeat`, rec.hp === 60, rec.hp);
  rec.swingDue = 0; rec.swingAt = 0;
  const h = c.shots.length, cd = w.cooldownMs * 0.55;
  for (let t = 0; t < 2600; t += 40) { c.swing(99, 0); await sleep(40); }
  await sleep(200);
  const n = c.shots.length - h, most = Math.ceil(2800 / cd) + 1;
  check(`${w.name}: Quick Pulse: about one attack every ${cd} ms`, n >= Math.floor(2600 / cd) && n <= most, `${n} in 2.6 s`);
  c.s.disconnect();
}

if (want(8)) head('8 the Zombie King');
if (want(8)) for (const w of WEAPON_IDS.map((x) => WEAPONS[x])) {
  worldCfg.survival.tuning = { ...tuning, boss: { every: 1, minEscorts: 3, escortShare: 0, king: { health: 5000, damage: 1, introMs: 1 }, slam: { firstMs: 999999 }, summon: { firstMs: 999999 } } };
  const [c] = await match([['Kit', w.id]]);
  const bots = worldOf(c).bots.bots;
  const k = bots.findIndex((b) => b.kind >= 3 && b.state !== BotState.Inactive);
  c.move(stage.x, stage.z, 0); await sleep(50);
  put(c, k, stage.x, stage.z + w.range + 0.6);
  let r = await fire(c, 99, 0);
  check(`${w.name}: ${w.damage[0]} HP to the King, whose big body is reached ${w.range + 0.6} m away; he is not pushed`, S(r.hits) === S([[k, w.damage[0]]]) && r.raw[0].m[7] === undefined, S(r.raw.map((x) => x.m)));
  if (w === ARC) {
    const e = bots.map((b, i) => i).filter((i) => i !== k && bots[i].state !== BotState.Inactive);
    put(c, k, stage.x, stage.z + 9.5); put(c, e[0], stage.x, stage.z + 7); put(c, e[1], stage.x + 3, stage.z + 11);
    r = await fire(c, 99, 0);
    check('Arc Blaster: jumps through the King’s escort and him', r.hits.map((x) => x[1]).join() === '30,20,10' && new Set(r.hits.map((x) => x[0])).size === 3 && r.hits.some((x) => x[0] === k), S(r.hits));
  }
  c.s.disconnect();
}
worldCfg.survival.tuning = tuning;

if (want(9)) head('9 several players: independent weapons, everyone sees every shot');
if (want(9)) {
  const pages = await match([['Ann', 'plasma-blaster'], ['Ben', 'arc-blaster'], ['Cat', null]]);
  const [a, b, c] = pages;
  check('the lobby showed everyone’s choice', a.room.members.map((m) => m.weapon).join() === 'plasma-blaster,arc-blaster,energy-pulse');
  const known = new Map([...c.init.players, ...c.joined].map((p) => [p.id, p.weapon]));
  check('the game tells who carries what', known.get(a.room.you) === 'plasma-blaster' && known.get(b.room.you) === 'arc-blaster', S([...known]));
  for (const p of pages) p.move(stage.x, stage.z, 0);
  await sleep(60);
  put(a, 0, stage.x, stage.z + 7); put(a, 1, stage.x + 2, stage.z + 7);
  let r = await fire(a, 18, 0);
  check('Ann’s bolt: everyone gets the same shot and the same hit', S(r.hits) === S([[0, 40]]) && pages.every((p) => S(p.shots.at(-1).m) === S(r.shot.m) && S(p.hits.at(-1).m) === S(r.raw[0].m)));
  check('…and the others the swing', b.swung.some((m) => m[0] === a.room.you) && !a.swung.some((m) => m[0] === a.room.you));
  r = await fire(b, 10, 0);
  check('Ben’s lightning: 30 and 20, the same for everyone', S(r.hits) === S([[0, 30], [1, 20]]) && pages.every((p) => S(p.shots.at(-1).m) === S(r.shot.m)));
  r = await fire(c, 7.8, null);
  check('Cat’s pulse: 25', S(r.hits) === S([[0, 25]]) || S(r.hits) === S([[1, 25]]));
  check('no friendly fire: nobody lost health', pages.every((p) => !p.health.some((m) => m[3] === 'hit')));
  check('no changes during a match', (await a.ask('room:weapon', 'arc-blaster')).code === 'wrong-phase' && recOf(a).primary === 'plasma-blaster');

  // reconnect: a new connection of the same page (it even claims another weapon)
  recOf(b).swingDue = worldOf(b).now() + 5000;
  const due = recOf(b).swingDue;
  b.s.disconnect(); await sleep(150);
  const b2 = await page(LOCAL, 'Ben', { session: b.session, weapon: 'plasma-blaster', resume: [stage.x, 0.1, stage.z, 0] });
  await waitFor(() => b2.init);
  check('reconnect: Ben still has the Arc Blaster, whatever the page says, and its cooldown', b2.init.you.weapon === 'arc-blaster' && recOf(b2).primary === 'arc-blaster' && recOf(b2).swingDue === due);
  check('…and still shoots with it', (put(a, 0, stage.x, stage.z + 7), (await fire(b2, 10, 0)).shot?.m[1] === 2));

  // elimination and revival at the intermission
  const rec = recOf(a);
  rec.hurtUntil = 0;
  worldOf(a).injure(rec, 999, id(0), 1, worldOf(a).now());
  check('Ann is out: she cannot shoot', rec.respawnAt > 0 && (await fire(a, 18, 0)).hits.length === 0);
  for (const b of worldOf(a).bots.bots) if (b.state !== BotState.Inactive) worldOf(a).hitZombie(recOf(c), b.id, 1e6);
  await waitFor(() => { const w = worldOf(a); for (const b of w.bots.bots) if (b.state !== BotState.Inactive && b.hp > 0) w.hitZombie(recOf(c), b.id, 1e6); return a.sv?.phase === 'intermission'; }, 6000);
  check('revived at the intermission with the Plasma Blaster', await waitFor(() => rec.respawnAt === 0 && rec.primary === 'plasma-blaster', 3000));
  check('upgrade cards as usual', await waitFor(() => a.up?.offer?.cards.length === 9, 2000) && (await a.ask('upgrade:pick', [a.up.offer.wave, 'long-reach'])).ok);
  await waitFor(() => a.sv?.phase === 'wave' && worldOf(a).bots.active > 0, 5000);
  freeze(a); a.move(stage.x, stage.z, 0); await sleep(60);
  put(a, 0, stage.x, stage.z + 20.5);
  check('the picked Long Reach: 20.5 m', S((await fire(a, 99, 0)).hits) === S([[0, 40]]));

  // results, a change, a rematch
  await a.ask('round:end');
  await waitFor(() => a.room.round?.state === 'results');
  check('between matches (the results) a choice is accepted', (await a.ask('room:weapon', 'arc-blaster')).ok && (await waitFor(() => c.room.members[0].weapon === 'arc-blaster')));
  a.init = null; c.init = null;
  await a.ask('round:rematch');
  await waitFor(() => a.init && c.init && a.room.round?.state === 'active', 9000);
  check('rematch: Ann plays the new one, the others keep theirs, upgrades are gone', recOf(a).primary === 'arc-blaster' && recOf(b2).primary === 'arc-blaster' && recOf(c).primary === 'energy-pulse' && recOf(a).build.mods.rangeFactor === 1);
  check('…and it is locked again', (await a.ask('room:weapon', 'energy-pulse')).code === 'wrong-phase');
  await a.ask('room:end');
  await waitFor(() => a.room.phase === 'waiting');
  check('back in the lobby: the choices are still there and can be changed', a.room.members.map((m) => m.weapon).join() === 'arc-blaster,arc-blaster,energy-pulse' && (await c.ask('room:weapon', 'plasma-blaster')).ok);
  for (const p of [a, b2, c]) p.s.disconnect();
}
server.close(); http.close();

// --- 3. the ordinary server ------------------------------------------------------------------------------------------------
if (want(10)) head('10 the server process: requests, handshake, other modes');
if (want(10)) {
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts', '--dev'], { env: { ...process.env, SOLO_TESTING: '1', MP_PORT: String(PORT + 1) }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${PORT + 1}`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(url + '/socket.io/?EIO=4&transport=polling')).ok) break; } catch {} await sleep(150); }
  const a = await page(url, 'Ada', { weapon: 'arc-blaster' });
  check('outside a room: refused', (await a.ask('room:weapon', 'plasma-blaster')).code === 'not-in-room');
  await a.ask('room:create', { mode: 'survival' });
  check('the page’s remembered weapon comes with it', (await waitFor(() => a.room)) && a.room.members[0].weapon === 'arc-blaster');
  const b = await page(url, 'Bo', { weapon: 'death-ray' });
  await b.ask('room:join', a.room.code);
  check('an unknown remembered weapon: Energy Pulse', (await waitFor(() => b.room?.members.length === 2)) && b.room.members[1].weapon === 'energy-pulse');
  const bad = [];
  for (const v of ['axe', 'zombie-swipe', '__proto__', 7, null, {}]) { bad.push((await b.ask('room:weapon', v)).code); await sleep(120); }
  check('unknown weapons are refused', bad.every((x) => x === 'bad-settings'), S(bad));
  check('a valid one is accepted and everyone sees it', (await b.ask('room:weapon', 'plasma-blaster')).ok && (await waitFor(() => a.room.members[1].weapon === 'plasma-blaster')) && a.room.members[0].weapon === 'arc-blaster');
  await a.ask('room:settings', { mode: 'free-for-all' });
  await waitFor(() => a.room.mode === 'free-for-all');
  check('Free-for-All: no weapons, no choosing', a.room.members.every((m) => m.weapon === undefined) && (await a.ask('room:weapon', 'plasma-blaster')).code === 'no-weapons');
  await sleep(1500);
  await a.ask('room:settings', { mode: 'aliens-vs-zombies' });
  await waitFor(() => a.room.mode === 'aliens-vs-zombies');
  check('Aliens vs. Zombies: no weapons, no choosing', a.room.members.every((m) => m.weapon === undefined) && (await a.ask('room:weapon', 'plasma-blaster')).code === 'no-weapons');
  for (const p of [a, b]) await p.ask('room:ready', true);
  await a.ask('room:start', {});
  await waitFor(() => a.init && b.init && a.room.round?.state === 'active', 12_000);
  check('…its players carry none, and an attack with an aim plays as the ordinary pulse', a.init.you.weapon === undefined && b.init.you.weapon === undefined);
  const [alien, zombie] = a.init.you.team === 'aliens' ? [a, b] : [b, a];
  await sleep(2500); // spawn protection
  zombie.move(stage.x, stage.z + 7, Math.PI); alien.move(stage.x, stage.z, 0);
  await sleep(100);
  alien.swing(7.8, 0);
  check('…25 HP at 7 m to the zombie player', await waitFor(() => zombie.health.some((m) => m[0] === zombie.init.you.id && m[1] === 125), 1500), S(zombie.health));
  check('…and no weapon:shot', alien.shots.length === 0 && zombie.shots.length === 0);
  await a.ask('room:end');
  await waitFor(() => a.room.phase === 'waiting');
  await sleep(1200);
  await a.ask('room:settings', { mode: 'survival' });
  check('back to Survival: both choices are still there', (await waitFor(() => a.room.mode === 'survival')) && a.room.members.map((m) => m.weapon).join() === 'arc-blaster,plasma-blaster', S(a.room.members.map((m) => m.weapon)));
  a.s.disconnect(); b.s.disconnect();
  proc.kill();
}
console.log(`\n${failed ? `${failed} FAILED, ` : ''}${passed} passed`);
process.exit(failed ? 1 : 0);
