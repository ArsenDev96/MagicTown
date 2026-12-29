// Phase 3.20 (release check): the Protection Shield against the Zombie King's Ground Slam, over the wire.
// Two players stand in the same slam ring, on the ground: A carries a shield, B does not. The slam must hit B (−20) and not A.
// Once A's shield has run out, a later slam must hit A too (so it was the shield, not where A stood).
//
//   node --disable-warning=ExperimentalWarning tools/tests/boss-shield.mjs [serverUrl=http://localhost:3371/]
//
// Server (a boss every 2nd wave, a King too tough to fall during the test whose swipe does 3 and whose slam does 20, only shields):
//   PORT=3371 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 POWERUP_KINDS=shield MAX_POWERUPS=40 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"playerHealth":400,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":2,"escortShare":0,"minEscorts":1,"king":{"health":5000,"damage":3,"introMs":1000},"slam":{"firstMs":2500,"cooldownMs":4500,"windupMs":1500,"damage":20},"summon":{"firstMs":60000}},"upgradeCards":9}' \
//   node server/index.ts
import { io } from 'socket.io-client';
import { BOSS_WIRE } from '../../shared/survival.ts';
import { BotState } from '../../shared/bots.ts';
import { lineClear, walkable } from '../../server/navigation.ts';
import { POWERUPS } from '../../shared/powerups.ts';

const server = (process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:3371/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 6000, step = 25) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(step);
  }
};
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const info = (t) => console.log(`INFO  ${t}`);
const SLAM = 20;
const rand = () => Math.random().toString(36).slice(2, 10);

const open = (name) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'sh' + rand() } });
  const c = { s, name, room: null, init: null, st: null, bots: new Map(), items: new Map(), health: [], hp: null, seq: 1, swingN: 1, pos: { x: 0, y: 0.12, z: 0 }, shieldUntil: 0, up: null };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => {
    c.init = m; c.st = m.survival ?? null; c.hp = m.you.hp; c.up = m.upgrades ?? null;
    c.bots.clear(); for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w);
    c.items.clear(); for (const p of m.powerups ?? []) c.items.set(p[0], p);
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; });
  s.on('upgrade:state', (m) => { if (!c.up || m.n > c.up.n) c.up = m; });
  s.on('bots:state', (m) => {
    if (m.full) c.bots.clear();
    for (const w of m.bots) { if (w[5] === BotState.Inactive) c.bots.delete(w[0]); else c.bots.set(w[0], w); }
  });
  s.on('powerup:spawned', (p) => c.items.set(p[0], p));
  s.on('powerup:taken', (t) => { c.items.delete(t[0]); if (t[1] === c.init?.you.id && t[2] === 'shield') c.shieldUntil = Date.now() + t[3]; });
  s.on('player:health', (m) => { if (m[0] === c.init?.you.id) { c.health.push({ m, at: Date.now(), before: c.hp }); c.hp = m[1]; } });
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.at = (x, y, z, yaw = 0) => { c.pos = { x, y, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
  c.king = () => [...c.bots.values()].find((w) => w[7] === BOSS_WIRE) ?? null;
});

/** A walkable spot `dist` m from (x, z) in a clear line, at angle index `k` of 24 (so two players can stand apart). */
function ringSpot(x, z, dist, k0) {
  for (let i = 0; i < 24; i++) {
    const a = (((k0 + i) % 24) / 24) * Math.PI * 2;
    const px = x + Math.sin(a) * dist, pz = z + Math.cos(a) * dist;
    if (walkable(px, pz) && lineClear(px, pz, x, z)) return { x: px, z: pz };
  }
  return null;
}
/** Both stand in the King's ring (4.3 m, on the ground), on opposite sides. */
function holdRing(A, B) {
  const k = A.king();
  if (!k) return;
  for (const [c, k0] of [[A, 0], [B, 12]]) {
    const s = ringSpot(k[1], k[2], 4.3, k0);
    if (s) c.at(s.x, 0.12, s.z, Math.atan2(k[1] - s.x, k[2] - s.z));
  }
}
/** Holds both in the ring until the next slam lands; returns when it landed and who it hit (−20 from the King). */
async function nextSlam(A, B, ms = 15000) {
  const end = Date.now() + ms;
  const before = A.st?.boss?.slams ?? 0;
  const from = Date.now();
  while (Date.now() < end && (A.st?.boss?.slams ?? 0) <= before) { holdRing(A, B); await sleep(90); }
  const landed = (A.st?.boss?.slams ?? 0) > before;
  await sleep(250);
  const id = A.st?.boss?.id;
  const hit = (c) => c.health.some((h) => h.at >= from && h.m[3] === 'hit' && h.m[4] === id && h.before - h.m[1] === SLAM);
  return { landed, at: Date.now(), a: hit(A), b: hit(B) };
}

const A = await open('Shielded');
const B = await open('Plain');
await A.req('room:create', { mode: 'survival', maxPlayers: 4 });
await waitFor(() => A.room?.code);
await B.req('room:join', A.room.code);
for (const c of [A, B]) await c.req('room:ready', true);
const started = await A.req('room:start', {});
check('a two-player Survival match starts', started.ok && (await waitFor(() => A.st?.wave === 1 && B.st?.wave === 1 && A.st.phase === 'wave', 15000)));

// Wave 1: one zombie.
for (let end = Date.now() + 40000; Date.now() < end && A.st?.wave === 1 && A.st.phase === 'wave';) {
  const z = [...A.bots.values()][0];
  if (z) { A.at(z[1] + 1.2, 0.12, z[2], -Math.PI / 2); A.s.emit('player:swing', [A.swingN++, 9]); }
  await sleep(380);
}
check('wave 1 cleared', await waitFor(() => A.st?.phase === 'intermission', 3000));
// Cards that leave the slam's 20 untouched (no Resistance, no Vitality-only checks needed).
for (const c of [A, B]) {
  await waitFor(() => c.up?.offer?.wave === 1, 3000);
  const card = c.up?.offer?.cards.find((id) => id !== 'resistance' && id !== 'regeneration');
  if (card) await c.req('upgrade:pick', [1, card]);
}
check('wave 2 brings the King, the same on both pages', await waitFor(() => A.st?.wave === 2 && A.st.phase === 'wave' && !!A.st.boss && B.st?.boss?.id === A.st.boss.id, 15000) && await waitFor(() => !!A.king(), 3000));

// A fetches a shield lying on the ground, then both go into his ring.
const ground = [...A.items.values()].filter((p) => p[1] === 'shield' && p[3] < 0.8 && walkable(p[2], p[4]));
info(`shields lying on the ground: ${ground.length} of ${[...A.items.values()].filter((p) => p[1] === 'shield').length}`);
const k0 = A.king();
ground.sort((p, q) => Math.hypot(p[2] - k0[1], p[4] - k0[2]) - Math.hypot(q[2] - k0[1], q[4] - k0[2]));
let got = false;
for (const p of ground.slice(0, 6)) {
  A.at(p[2], 0.12, p[4]);
  await sleep(120);
  A.s.emit('powerup:collect', p[0]);
  if (await waitFor(() => A.shieldUntil > Date.now(), 1500)) { got = true; break; }
}
check(`A carries a Protection Shield (${POWERUPS.shield.durationMs / 1000} s)`, got);
const s1 = await nextSlam(A, B);
info(`first slam: landed ${s1.landed}, shield left ${Math.max(0, A.shieldUntil - s1.at)} ms`);
check('the slam lands with both in the ring, while A is shielded', s1.landed && A.shieldUntil > s1.at - 250);
check('…it hits B (no shield): −20', s1.b);
check('…and not A (the shield stops it)', !s1.a, JSON.stringify(A.health.map((h) => [h.before, h.m[1], h.m[3]])));

// After the shield: the same place, a later slam, A is hit.
await waitFor(() => Date.now() > A.shieldUntil + 300, 12000);
let s2 = null;
for (let i = 0; i < 3 && !(s2?.landed && s2.at > A.shieldUntil); i++) s2 = await nextSlam(A, B);
check('once the shield has run out, a later slam hits A as well', !!s2 && s2.landed && s2.a && s2.b, JSON.stringify(s2));
check('both pages agree on the King\'s health and slams', await waitFor(() => A.st?.boss?.hp === B.st?.boss?.hp && A.st?.boss?.slams === B.st?.boss?.slams, 2000));

for (const c of [A, B]) c.s.disconnect();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll shield checks passed');
process.exit(failed ? 1 : 0);
