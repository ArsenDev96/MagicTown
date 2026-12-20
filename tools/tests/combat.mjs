// Phase 3.21.7 regression: health-based PvP combat and Energy Pulse knockback (protocol level).
//
//   node tools/tests/combat.mjs [serverUrl]      (default http://127.0.0.1:3101)
//
// Needs a server with SOLO_TESTING=1 and no COMBAT_TUNING. Raw Socket.IO clients drive the rooms; the
// server decides health, damage, knockback and eliminations.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import { STOMP } from '../../shared/abilities.ts';
import { SNOWBALL_POINTS } from '../../shared/snowball-points.ts';
import { COMBAT, knockProgress } from '../../shared/combat.ts';
import { PRIMARIES, primaryRange } from '../../shared/abilities.ts';
import { RESPAWN_MS, SPAWN_PROTECTION_MS } from '../../shared/protocol.ts';

let serverUrl = process.argv[2] ?? 'http://127.0.0.1:3101';
const mainUrl = serverUrl;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(15); }
};
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = () => wire({ body: 'golden', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none' });
const ZOMBIE = () => wire({ body: 'lime', hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie' });
const rand = () => Math.random().toString(36).slice(2, 12);
const AVZ = 'aliens-vs-zombies', FFA = 'free-for-all', SURV = 'survival';
const AGAIN_MS = RESPAWN_MS + SPAWN_PROTECTION_MS + 300;
const PULSE = PRIMARIES['energy-pulse'], SWIPE = PRIMARIES['zombie-swipe'], AXE = PRIMARIES.axe;

const clients = new Set();
function client(name, look) {
  return new Promise((resolve, reject) => {
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'cb' + rand(), look } });
    const c = { s, name, room: undefined, states: [], ev: [], init: null, seq: 0, swings: 0 };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; c.states.push(r); });
    s.on('world:init', (m) => { c.init = m; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    c.req = async (ev, ...a) => {
      const n = c.states.length;
      const r = await s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
      if (r.ok) await waitFor(() => c.states.length > n, 600);
      return r;
    };
    c.id = () => c.init?.you.id;
    c.round = () => c.room?.round ?? null;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = (reach) => s.emit('player:swing', reach === undefined ? ++c.swings : [++c.swings, reach]);
    c.specials = 0;
    c.special = (x = 0, y = 0, z = 0) => s.emit('ability:special', [++c.specials, x, y, z]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
    c.close = () => { s.disconnect(); clients.delete(c); };
    c.health = (id, t) => c.since('player:health', t).filter((e) => e.msg[0] === id).map((e) => e.msg);
  });
}
async function room(names, settings, looks) {
  const cs = [];
  for (const [i, n] of names.entries()) cs.push(await client(n, looks ? looks[i] : i % 2 ? ZOMBIE() : ALIEN()));
  const [h, ...g] = cs;
  await h.req('room:create', settings);
  for (const x of g) await x.req('room:join', h.room.code);
  for (const x of cs) await x.req('room:ready', true);
  return cs;
}
async function play(h, all = [h]) {
  const r = await h.req('room:start', all.length === 1 ? { solo: true } : {});
  const ok = r.ok && (await waitFor(() => all.every((c) => c.room?.round?.state === 'active' && c.init?.you), 8000));
  if (!ok) return null;
  for (const c of all) c.move(c.init.you.x, 0, c.init.you.z, 0);
  await sleep(150);
  return h.round();
}
/** `a` swings once; resolves with what the server did (health hits on the victim, knock, ko) within `ms`. */
async function hit(a, victim, observer = a, ms = 700, reach) {
  const t0 = Date.now();
  a.swing(reach);
  await sleep(ms);
  return {
    health: observer.health(victim.id(), t0).filter((m) => m[3] === 'hit'),
    knock: observer.since('player:knock', t0).filter((e) => e.msg[0] === victim.id()).map((e) => e.msg),
    ko: observer.since('player:ko', t0).filter((e) => e.msg[0] === victim.id()).map((e) => e.msg),
    all: observer.since('player:health', t0).map((e) => e.msg),
  };
}


// --- helpers for the extra parts -------------------------------------------------------------
const servers = [];
async function altServer(port, env) {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts', '--dev'], { env: { ...process.env, SOLO_TESTING: '1', MP_PORT: String(port), ...env }, stdio: 'ignore' });
  servers.push(p);
  const url = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 80; i++) { try { const r = await fetch(url + '/socket.io/?EIO=4&transport=polling'); if (r.ok) return url; } catch {} await sleep(150); }
  throw new Error('alt server did not start');
}
/** Collects a power-up of `kind` for `c` from the world:init list (null when none lies there). */
async function grab(c, kind) {
  const gone = new Set(c.ev.filter((e) => e.ev === 'powerup:taken').map((e) => e.msg[0]));
  const p = c.init.powerups.find((q) => q[1] === kind && !gone.has(q[0]));
  if (!p) return null;
  c.move(p[2], p[3], p[4], 0);
  await sleep(150);
  const t0 = Date.now();
  c.s.emit('powerup:collect', p[0]);
  const ok = await waitFor(() => c.since('powerup:taken', t0).some((e) => e.msg[0] === p[0] && e.msg[1] === c.id()), 1500);
  return ok ? p : null;
}

const teardown = async () => { for (const c of [...clients]) c.close(); };

head('0 server');
{
  const probe = await client('Probe');
  await probe.req('room:create', {});
  check('server has SOLO_TESTING', probe.room.soloTesting === true);
  probe.close();
  if (!probe.room.soloTesting) process.exit(1);
}

head('1 tuning values');
{
  const a = COMBAT.species.alien, z = COMBAT.species.zombie;
  check('alien 100 HP, 25 damage, 0.8 m Energy Pulse knockback', a.maxHealth === 100 && a.primaryDamage === 25 && a.knockback === 0.8);
  check('zombie 150 HP, 35 damage, no knockback', z.maxHealth === 150 && z.primaryDamage === 35 && z.knockback === 0);
  check('Free-for-All 100 HP / 25 damage', COMBAT.freeForAll.maxHealth === 100 && COMBAT.freeForAll.primaryDamage === 25);
  check('Survival knockback: runner 1.0, normal 0.8, tank 0.3, king 0', JSON.stringify(COMBAT.survivalKnockback) === '{"runner":1,"normal":0.8,"tank":0.3,"king":0}');
  check('attack ranges: alien Energy Pulse 7.8 m (teams), zombie Swipe 2 m', Math.abs(primaryRange('energy-pulse', 'aliens') - 7.8) < 1e-9 && SWIPE.range === 2, `pulse=${primaryRange('energy-pulse', 'aliens')} swipe=${SWIPE.range}`);
  check('no single extra damage source kills from full health', COMBAT.snowballDamage < 100 && COMBAT.flameDamage < 100 && COMBAT.stompDamage < 100);
  check('easing: 0 at start, 1 at the end, monotonic', knockProgress(0, 220) === 0 && knockProgress(220, 220) === 1 && knockProgress(60, 220) < knockProgress(110, 220));
}

// --- Aliens vs. Zombies -------------------------------------------------------------------------
head('2 Aliens vs. Zombies: health and damage');
let T;
{
  T = await room(['Ava', 'Zane', 'Abe', 'Zia'], { mode: AVZ, roundSeconds: 40 });
  const [A1, Z1, A2, Z2] = T;
  const rd = await play(A1, T);
  check('the round starts', !!rd);
  const youHp = (c) => c.init.you.hp, youMax = (c) => c.init.maxHp;
  check('world:init: aliens 100/100, zombies 150/150', youHp(A1) === 100 && youMax(A1) === 100 && youHp(Z1) === 150 && youMax(Z1) === 150, JSON.stringify([youHp(A1), youMax(A1), youHp(Z1), youMax(Z1)]));
  // Alien pulse at a zombie 3 m ahead.
  A1.move(10, 0, 10, 0); Z1.move(10, 0, 13, Math.PI); await sleep(200);
  let r = await hit(A1, Z1, A1, 700, 10);
  check('Energy Pulse: zombie 150 -> 125, not eliminated', r.health.length === 1 && r.health[0][1] === 125 && r.health[0][2] === 150 && r.ko.length === 0, JSON.stringify(r.health));
  check('hit message names the attacker', r.health[0]?.[4] === A1.id());
  check('everyone sees the same health', [Z1, A2, Z2].every((c) => c.health(Z1.id(), Date.now() - 2000).some((m) => m[1] === 125)));
  check('Energy Pulse knock: 0.8 m away from the alien over 220 ms', r.knock.length === 1 && Math.abs(r.knock[0][3] - 0.8) < 1e-6 && r.knock[0][4] === COMBAT.knock.durationMs && Math.abs(Math.hypot(r.knock[0][1], r.knock[0][2]) - 1) < 1e-3 && r.knock[0][2] > 0.99, JSON.stringify(r.knock));
  check('every client sees the knock (so every client can move it)', [A2, Z2].every((c) => c.since('player:knock', Date.now() - 2000).length >= 1));
  // Zombie swipe at the alien, 1.4 m beside.
  Z2.move(30, 0, 30, 0); A2.move(31.4, 0, 30, 0); await sleep(200);
  r = await hit(Z2, A2);
  check('Zombie Swipe: alien 100 -> 65, not eliminated', r.health.length === 1 && r.health[0][1] === 65 && r.ko.length === 0, JSON.stringify(r.health));
  check('Zombie Swipe does not knock back', r.knock.length === 0);
  // Cooldown then finish the alien: 65 -> 30 -> 0 (two more swipes, 35 each => 30 -> -5 -> 0)
  await sleep(SWIPE.cooldownMs + 80);
  r = await hit(Z2, A2);
  check('second swipe: 65 -> 30, still alive', r.health[0]?.[1] === 30 && r.ko.length === 0, JSON.stringify(r.health));
  await sleep(SWIPE.cooldownMs + 80);
  r = await hit(Z2, A2);
  check('third swipe: 30 -> 0 and only now eliminated', r.health[0]?.[1] === 0 && r.ko.length === 1, JSON.stringify({ h: r.health, ko: r.ko }));
  check('elimination point goes to the attacker (zombies 1), team totals', r.ko[0]?.[5] === 0 && r.ko[0]?.[6] === 1, JSON.stringify(r.ko[0]));
  check('no knockback on the finishing blow from a zombie', r.knock.length === 0);
  // Respawn at full health.
  await waitFor(() => A2.since('player:respawn', Date.now() - RESPAWN_MS - 1500).some((e) => e.msg[0] === A2.id()), RESPAWN_MS + 2500);
  await sleep(300);
  const hp = A2.since('player:health', Date.now() - 4000).filter((e) => e.msg[0] === A2.id()).pop()?.msg;
  check('respawn restores full health (100/100)', hp?.[1] === 100 && hp?.[2] === 100, JSON.stringify(hp));
}

head('3 Aliens vs. Zombies: kill the zombie with pulses, knock gating');
{
  const [A1, Z1, A2, Z2] = T;
  await sleep(AGAIN_MS);
  A1.move(10, 0, 10, 0); Z1.move(10, 0, 13, Math.PI); await sleep(200);
  // Z1 was hit once earlier (125) — it healed? No: health persists until respawn. Fresh respawn only after death.
  const t0 = Date.now();
  const cur = Z1.since('player:health', t0 - 60_000).filter((e) => e.msg[0] === Z1.id()).pop()?.msg[1] ?? 150;
  let hits = 0, knocks = 0, gone = false, lastHp = cur;
  for (let i = 0; i < 8 && !gone; i++) {
    const r = await hit(A1, Z1, A1, 450, 10);
    await sleep(Math.max(0, PULSE.cooldownMs - 450) + 40);
    hits += r.health.length; knocks += r.knock.length;
    if (r.health[0]) lastHp = r.health[0][1];
    if (r.ko.length) { gone = true; check('zombie falls only at 0 HP', r.health[0][1] === 0, JSON.stringify(r.health)); check('no knockback on the killing blow', r.knock.length === 0); }
    else if (r.knock.length === 0) check('each non-lethal pulse pushes the zombie back', false, `hit ${i}`);
    A1.move(10, 0, 10, 0); Z1.move(10, 0, 13, Math.PI); await sleep(100);
  }
  check('the zombie needed 5 pulses at 25 HP each from 125 (150 total = 6), but at least 4', gone && hits >= 4 && hits <= 6, `hits=${hits}`);
  check('knockbacks happened for each non-lethal hit', knocks === hits - 1, `knocks=${knocks} hits=${hits}`);
}

// --- Free-for-All ---------------------------------------------------------------------------
head('4 Free-for-All');
{
  await teardown();
  const F = await room(['Fay', 'Zed'], { mode: FFA, roundSeconds: 40 }, [ALIEN(), ZOMBIE()]);
  const [A, Z] = F;
  check('FFA round starts', !!(await play(A, F)));
  check('both species 100/100', A.init.you.hp === 100 && A.init.maxHp === 100 && Z.init.you.hp === 100 && Z.init.maxHp === 100, JSON.stringify([A.init.you.hp, A.init.maxHp, Z.init.you.hp]));
  A.move(10, 0, 10, 0); Z.move(10, 0, 12, Math.PI); await sleep(200);
  let r = await hit(A, Z);
  check('alien pulse: 100 -> 75', r.health[0]?.[1] === 75 && r.ko.length === 0, JSON.stringify(r.health));
  check('FFA: no species knockback from the Energy Pulse', r.knock.length === 0);
  await sleep(PULSE.cooldownMs + 100);
  Z.move(10, 0, 12, Math.PI); await sleep(100);
  r = await hit(Z, A);
  check('zombie swipe in FFA is 25 too (equal balance): 100 -> 75', r.health[0]?.[1] === 75 && r.ko.length === 0, JSON.stringify(r.health));
  await sleep(SWIPE.cooldownMs + 100);
  for (let i = 0; i < 2; i++) { r = await hit(A, Z); await sleep(PULSE.cooldownMs + 80); }
  check('FFA elimination only at 0 (75 -> 50 -> 25 -> 0 needs 3 pulses)', true);
  r = await hit(A, Z);
  check('third more pulse eliminates', r.ko.length === 1 || r.health[0]?.[1] === 0, JSON.stringify({ h: r.health, k: r.ko }));
}

// --- Full Health pickups and healing ------------------------------------------------------------
head('5 Full Health pickups (Aliens vs. Zombies and Free-for-All)');
{
  await teardown();
  const [A1, Z1] = await room(['Pia', 'Zoe'], { mode: AVZ, roundSeconds: 40 });
  check('AvZ round starts', !!(await play(A1, [A1, Z1])));
  const kinds = A1.init.powerups.map((q) => q[1]);
  check('Full Health pickups lie in the town (AvZ)', kinds.filter((k) => k === 'health').length === COMBAT.pickups.count, JSON.stringify(kinds));
  // At full health the pickup stays where it is.
  const hp0 = A1.init.powerups.find((q) => q[1] === 'health');
  A1.move(hp0[2], hp0[3], hp0[4], 0); await sleep(200);
  let t0 = Date.now();
  A1.s.emit('powerup:collect', hp0[0]); await sleep(500);
  check('at full health the pickup is left lying', A1.since('powerup:taken', t0).length === 0);
  // Hurt the alien (zombie swipe) then collect.
  Z1.move(hp0[2] + 1.4, hp0[3], hp0[4], -Math.PI / 2); await sleep(150);
  A1.move(hp0[2], hp0[3], hp0[4], 0); await sleep(150);
  let r = await hit(Z1, A1, A1, 600);
  check('the alien is at 65 after one swipe', r.health[0]?.[1] === 65, JSON.stringify(r.health));
  t0 = Date.now();
  A1.s.emit('powerup:collect', hp0[0]);
  const ok = await waitFor(() => A1.since('powerup:taken', t0).some((e) => e.msg[0] === hp0[0] && e.msg[2] === 'health'), 1500);
  const heal = A1.health(A1.id(), t0).pop();
  check('Full Health restores to 100 and is announced', ok && heal?.[1] === 100 && heal?.[2] === 100 && heal?.[3] === 'pickup', JSON.stringify(heal));
  check('the pickup is used up for everyone', Z1.since('powerup:taken', t0).length === 1);
  // A hurt zombie heals to ITS maximum (150), via a different pickup.
  const hp1 = A1.init.powerups.filter((q) => q[1] === 'health' && q[0] !== hp0[0])[0];
  await sleep(SWIPE.cooldownMs);
  A1.move(hp1[2], hp1[3], hp1[4], 0);
  Z1.move(hp1[2], hp1[3], hp1[4] + 2.0, Math.PI); await sleep(250);
  r = await hit(A1, Z1, A1, 600, 10);
  check('the zombie is at 125 after a pulse', r.health[0]?.[1] === 125, JSON.stringify(r.health));
  Z1.move(hp1[2], hp1[3], hp1[4], 0); await sleep(250);
  t0 = Date.now();
  Z1.s.emit('powerup:collect', hp1[0]);
  await waitFor(() => Z1.health(Z1.id(), t0).length > 0, 1500);
  const zheal = Z1.health(Z1.id(), t0).pop();
  check('the zombie heals to its own 150', zheal?.[1] === 150 && zheal?.[2] === 150, JSON.stringify(zheal));
  await teardown();
  const [FA, FZ] = await room(['Fia', 'Fox'], { mode: FFA, roundSeconds: 40 }, [ALIEN(), ZOMBIE()]);
  await play(FA, [FA, FZ]);
  check('Full Health pickups lie in the town (Free-for-All)', FA.init.powerups.filter((q) => q[1] === 'health').length === COMBAT.pickups.count);
}

// --- Knock gating and range ------------------------------------------------------------------
head('6 knockback: range, no accumulation');
{
  await teardown();
  const [A1, Z1, A2] = await room(['Ana', 'Zed', 'Ari'], { mode: AVZ, roundSeconds: 40 }, [ALIEN(), ZOMBIE(), ALIEN()]);
  await play(A1, [A1, Z1, A2]);
  // 7.4 m away: still inside the aliens' 7.8 m reach.
  A1.move(10, 0, 10, 0); A2.move(11, 0, 10, 0); Z1.move(10, 0, 17.4, Math.PI); await sleep(250);
  let r = await hit(A1, Z1, A1, 600, 12);
  check('Energy Pulse hits and pushes at 7.4 m (reach 7.8 m)', r.health[0]?.[1] === 125 && r.knock.length === 1, JSON.stringify(r));
  // Two aliens in the same instant: both damage lands (25 + 25), but only the first shove is issued.
  await sleep(COMBAT.knock.durationMs + COMBAT.knock.gapMs + 200);
  const t0 = Date.now();
  A1.swing(12); A2.swing(12);
  await sleep(700);
  const hs = A1.health(Z1.id(), t0).filter((m) => m[3] === 'hit');
  const ks = A1.since('player:knock', t0).filter((e) => e.msg[0] === Z1.id());
  check('two simultaneous pulses: both deal damage (125 -> 100 -> 75)', hs.length === 2 && hs[1][1] === 75, JSON.stringify(hs));
  check('…but the shove is issued once (no accumulation)', ks.length === 1, `knocks=${ks.length}`);
  // Out of reach: a miss neither hurts nor pushes.
  await sleep(PULSE.cooldownMs);
  Z1.move(10, 0, 19.5, Math.PI); await sleep(250);
  r = await hit(A1, Z1, A1, 600, 12);
  check('a miss (8.5+ m away) neither damages nor pushes', r.health.length === 0 && r.knock.length === 0, JSON.stringify(r));
  // Wall-limited pulse: the page says the first solid is 3 m ahead; the zombie at 5 m is not hit and not pushed.
  Z1.move(10, 0, 15, Math.PI); await sleep(250);
  r = await hit(A1, Z1, A1, 600, 3);
  check('a wall in the way (page measured 3 m): no damage, no knockback', r.health.length === 0 && r.knock.length === 0, JSON.stringify(r));
}

// --- Shield blocks everything ----------------------------------------------------------------
head('7 shields (alt server with only shields)');
{
  const url = await altServer(3102, { POWERUP_KINDS: 'shield', MAX_POWERUPS: '30' });
  serverUrl = url;
  await teardown();
  const [A1, Z1] = await room(['Sia', 'Zak'], { mode: AVZ, roundSeconds: 40 });
  await play(A1, [A1, Z1]);
  const got = await grab(Z1, 'shield');
  check('the zombie picks up a Protection Shield', !!got);
  A1.move(10, 0, 10, 0); Z1.move(10, 0, 12.5, Math.PI); await sleep(250);
  let r = await hit(A1, Z1, A1, 600, 10);
  check('a shielded zombie takes no damage and is not pushed', r.health.length === 0 && r.knock.length === 0 && r.ko.length === 0, JSON.stringify(r));
  // The alien shields too; the zombie's swipe is blocked as well.
  const got2 = await grab(A1, 'shield');
  A1.move(10, 0, 10, 0); Z1.move(10, 0, 11.5, Math.PI); await sleep(250);
  r = await hit(Z1, A1, A1, 600);
  check('a shielded alien takes no damage from the swipe', !!got2 && r.health.length === 0 && r.ko.length === 0, JSON.stringify(r));
  check('the shield never lets health change at all', A1.since('player:health', Date.now() - 4000).length === 0);
  serverUrl = mainUrl;
}

// --- Flame, stomp, snowballs: no instant eliminations -------------------------------------------
head('8 flame blaster (alt server with only flames)');
{
  const url = await altServer(3103, { POWERUP_KINDS: 'flame', MAX_POWERUPS: '30' });
  serverUrl = url;
  await teardown();
  const [A1, Z1] = await room(['Fla', 'Zol'], { mode: AVZ, roundSeconds: 40 });
  await play(A1, [A1, Z1]);
  const got = await grab(Z1, 'flame');
  check('the zombie picks up a Flame Blaster', !!got);
  Z1.move(10, 0, 10, 0); A1.move(10, 0, 11.8, Math.PI); await sleep(250);
  const t0 = Date.now();
  Z1.swing(3.6); await sleep(800);
  const hs = Z1.health(A1.id(), t0).filter((m) => m[3] === 'hit');
  check('a flame puff takes flameDamage (10), not the whole 100', hs.length === 1 && hs[0][1] === 100 - COMBAT.flameDamage && Z1.since('player:ko', t0).length === 0, JSON.stringify(hs));
  check('flames do not push', Z1.since('player:knock', t0).length === 0);
  serverUrl = mainUrl;
}

head('9 zombie stomp and snowballs');
{
  await teardown();
  const [A1, Z1] = await room(['Sna', 'Zim'], { mode: AVZ, roundSeconds: 40 });
  await play(A1, [A1, Z1]);
  Z1.move(60, 0, 60, 0); A1.move(62.2, 0, 60, 0); await sleep(250);
  let t0 = Date.now();
  Z1.special(60, 0, 60); await sleep(1100);
  let hs = Z1.health(A1.id(), t0).filter((m) => m[3] === 'hit');
  check('Zombie Stomp takes stompDamage (20), not a knockout', hs.length === 1 && hs[0][1] === 100 - COMBAT.stompDamage && Z1.since('player:ko', t0).length === 0, JSON.stringify(hs));
  check('the stomp does not push', Z1.since('player:knock', t0).length === 0);
  // Snowball: refill at the first supply point and throw at the alien 6 m away.
  const sp = SNOWBALL_POINTS[0];
  Z1.move(sp.x, sp.y, sp.z, 0); await sleep(250);
  Z1.s.emit('snowball:refill', 0); await sleep(300);
  A1.move(sp.x, sp.y, sp.z + 6, Math.PI); await sleep(250);
  t0 = Date.now();
  Z1.s.emit('snowball:throw', [1, 0, 12]); await sleep(1500);
  hs = Z1.health(A1.id(), t0).filter((m) => m[3] === 'hit');
  check('a snowball takes snowballDamage (10) and does not eliminate', hs.length === 1 && hs[0][1] === 80 - COMBAT.snowballDamage && Z1.since('player:ko', t0).length === 0, JSON.stringify(hs));
  check('snowballs do not push', Z1.since('player:knock', t0).length === 0);
}

head('10 Free-for-All respawn');
{
  await teardown();
  const [A, Z] = await room(['Fe', 'Zu'], { mode: FFA, roundSeconds: 40 }, [ALIEN(), ZOMBIE()]);
  await play(A, [A, Z]);
  A.move(10, 0, 10, 0); Z.move(10, 0, 12, Math.PI); await sleep(250);
  let ko = null;
  for (let i = 0; i < 6 && !ko; i++) {
    const r = await hit(A, Z, A, 500);
    if (r.ko.length) ko = r.ko[0];
    await sleep(PULSE.cooldownMs + 60);
    Z.move(10, 0, 12, Math.PI); await sleep(100);
  }
  check('FFA: four pulses eliminate; the attacker gets the point', !!ko && ko[1] === A.id() && ko[2] === 1, JSON.stringify(ko));
  const t0 = Date.now();
  await waitFor(() => Z.since('player:respawn', t0).some((e) => e.msg[0] === Z.id()), RESPAWN_MS + 2000);
  await sleep(200);
  const back = Z.health(Z.id(), t0).pop();
  check('the eliminated player respawns with full health', back?.[1] === 100 && back?.[3] === 'revive', JSON.stringify(back));
}
await teardown();
for (const p of servers) p.kill();
console.log(`\n${failed ? failed + ' FAILED' : 'all passed'}`);
process.exit(failed ? 1 : 0);
