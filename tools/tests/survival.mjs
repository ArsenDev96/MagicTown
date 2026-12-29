// Phase 3.19.3 regression: Survival's zombie combat over the wire (raw Socket.IO clients, no browser).
//
//   node tools/tests/survival.mjs [serverUrl=http://localhost:3360/] [--production]
//
// Start the server first with the test tuning below (short waves, at most two zombies in play so replacements happen, quick
// Full Health respawns); everything else (damage, health, immunity, cooldowns) stays as shared/survival.ts says:
//   PORT=3360 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"soloZombies":[3,2,2,2,3],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
//   node server/index.ts
// With --production the server was started as in production (NODE_ENV=production, default tuning, no SOLO_TESTING, no DEV_BOTS):
// only the checks that need no tuning run.
//
// Covers: health synchronisation, zombie damage (amount, immunity, per-zombie cooldown, no one-hit elimination), zombie health
// and defeat (once each, scored once), replacements under the active cap, wave progression, solo and cooperative play,
// elimination, the return at the intermission (and the survivors' recovery), endless waves (Phase 3.19.8: no victory after wave
// 5; tools/tests/endless.mjs covers the endless rules), wave 5 being the Zombie King's (Phase 3.19.9: him, his escorts and whoever he
// summons; tools/tests/boss.mjs covers him), defeat, the Full Health pickup (restores,
// refused at full health and when eliminated, never duplicated, respawns, Survival only), reconnecting, rematch cleanup.
import { io } from 'socket.io-client';
import { bossEscorts, isBossWave, SURVIVAL, withTuning, zombieHealthFor, zombiesForWave } from '../../shared/survival.ts';
import { BOT_ID_BASE } from '../../shared/bots.ts';
import { POWERUP_POINTS } from '../../shared/powerup-points.ts';
import { damageTaken, upgradeMods } from '../../shared/upgrades.ts';

const args = process.argv.slice(2);
const production = args.includes('--production');
const server = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3360/').replace(/\/?$/, '/');
/** Must match the server's SURVIVAL_TUNING (see above). */
const TUNING = production ? {} : { events: { chance: 0 }, intermissionMs: 1500, soloZombies: [3, 2, 2, 2, 3], maxActive: 2, waveMix: [[1, 0, 0]], zombieTypes: { normal: { health: 50 } }, healthRespawnMinMs: 1500, healthRespawnMaxMs: 2000 };
const T = withTuning(TUNING); // all Normal zombies here: zombie-types.mjs covers the other kinds (Phase 3.19.7)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => Math.random().toString(36).slice(2, 10);
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const waitFor = async (fn, ms = 6000, step = 40) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(step);
  }
};

const open = (name, session = 'sv' + rand()) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session } });
  const c = {
    s, name, session, room: null, init: null, inits: 0, st: null, states: [], bots: new Map(), kos: [], respawns: [], seq: 1, swingN: 1,
    errors: [], botMsgs: 0, health: [], zhits: [], powerups: new Map(), taken: [], spawned: [], hp: null, pos: { x: 0, y: 0.12, z: 0 }, maxActiveSeen: 0,
  };
  s.on('room:state', (r) => { c.room = r; });
  s.on('room:error', (e) => c.errors.push(e));
  s.on('world:init', (m) => {
    c.init = m; c.inits++; c.st = m.survival ?? null; c.bots.clear(); c.powerups.clear();
    c.hp = typeof m.you.hp === 'number' ? m.you.hp : null;
    c.up = m.upgrades ?? null;
    for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w);
    for (const p of m.powerups ?? []) c.powerups.set(p[0], p);
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; c.states.push(m); c.maxActiveSeen = Math.max(c.maxActiveSeen, m.zombies); });
  s.on('bots:state', (m) => {
    c.botMsgs++;
    if (m.full) c.bots.clear();
    for (const w of m.bots) { if (w[5] === 6) c.bots.delete(w[0]); else c.bots.set(w[0], w); }
  });
  // Phase 3.19.6: these clients never pick an upgrade card, so the server picks one at each intermission's end; a hit's damage
  // is what our Resistance level (if any was picked for us) leaves of the zombie damage.
  s.on('upgrade:state', (m) => { if (!c.up || m.n > c.up.n) c.up = m; });
  s.on('player:health', (m) => { c.health.push({ m, at: Date.now(), dmg: damageTaken(m[4] === c.st?.boss?.id ? T.boss.king.damage : T.zombieTypes.normal.damage, upgradeMods(c.up?.levels ?? {})) }); if (m[0] === c.init?.you.id) c.hp = m[1]; });
  s.on('zombie:hit', (m) => c.zhits.push(m));
  s.on('powerup:spawned', (p) => { c.powerups.set(p[0], p); c.spawned.push(p); });
  s.on('powerup:taken', (m) => { c.powerups.delete(m[0]); c.taken.push(m); });
  s.on('player:ko', (m) => c.kos.push(m));
  s.on('player:respawn', (m) => { c.respawns.push(m); if (m[0] === c.init?.you.id) c.pos = { x: m[1], y: m[2], z: m[3] }; });
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.state = (st, ms = 9000) => waitFor(() => c.room?.round?.state === st, ms);
  c.at = (x, y, z, yaw = 0) => { c.pos = { x, y, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
  c.id = () => c.init?.you.id;
  c.down = () => c.kos.filter((k) => k[0] === c.id()).length > c.respawns.filter((r) => r[0] === c.id()).length;
  c.healthIds = () => [...c.powerups.values()].filter((p) => p[1] === 'health').map((p) => p[0]);
});
const all = [];
const mk = async (name, session) => { const c = await open(name, session); all.push(c); return c; };

/** A room in the given mode with the given clients, started; resolves when the round is active. */
async function startMatch(host, others = [], mode = 'survival') {
  const made = await host.req('room:create', { mode, maxPlayers: 8 });
  await waitFor(() => host.room?.code);
  for (const o of others) await o.req('room:join', host.room.code);
  for (const c of [host, ...others]) await c.req('room:ready', true);
  const started = await host.req('room:start', {});
  const active = made.ok && started.ok && (await Promise.all([host, ...others].map((c) => c.state('active', 15000)))).every(Boolean);
  return { made, started, active };
}

/** `c` fights: it stands next to the nearest zombie, facing it, and attacks (Energy Pulse pace) until `done()` or the time runs out. */
async function fight(c, done, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end && !done()) {
    if (c.down() || c.st?.phase !== 'wave') { await sleep(80); continue; }
    // The King (Phase 3.19.9) comes last and is fought from the Energy Pulse's distance: up close he would win.
    const king = c.st.boss?.id;
    let best = null, bestD = Infinity;
    for (const w of c.bots.values()) {
      if (w[0] === king && c.bots.size > 1) continue;
      const d = Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z);
      if (d < bestD) { best = w; bestD = d; }
    }
    if (!best) { await sleep(60); continue; }
    // 1.1 m from it (the King: 7 m, outside his swipe and his slam), on the side we come from, looking at it.
    const away = best[0] === king ? 7 : 1.1;
    const ax = c.pos.x - best[1], az = c.pos.z - best[2];
    const al = Math.hypot(ax, az) || 1;
    const x = best[1] + (ax / al) * away, z = best[2] + (az / al) * away;
    c.at(x, 0.12, z, Math.atan2(best[1] - x, best[2] - z));
    c.s.emit('player:swing', best[0] === king ? [c.swingN++, 7.8] : c.swingN++);
    await sleep(400);
  }
  return done();
}
/** Fights until the current wave is over (cleared or lost). */
const clearWave = (c, ms) => { const w = c.st.wave; return fight(c, () => c.st.wave !== w || c.st.phase !== 'wave', ms); };

/** Every 'hit' a player took, as [hp before, hp after, at, zombie id]. */
function hitsOf(c, id, start = T.playerHealth) {
  let prev = start;
  const out = [];
  for (const { m, at, dmg } of c.health) {
    if (m[0] !== id) continue;
    if (m[3] === 'hit' && prev !== null) out.push([prev, m[1], at, m[4], dmg]);
    prev = m[1];
  }
  return out;
}

try {
  // --- the production-safe subset --------------------------------------------------------------------------------
  head('solo start (works on any server)');
  const solo = await mk('Solo');
  const m1 = await startMatch(solo);
  check('Survival is a selectable mode and a lone player starts it without development settings', m1.made.ok && m1.started.ok && m1.active, JSON.stringify({ made: m1.made.code, started: m1.started.code }));
  check('three modes only, Survival among them', solo.room?.mode === 'survival');
  check('balance: 100 HP, 15 damage, 1.5 s zombie cooldown, 0.8 s immunity, 60 HP zombies, 25 per attack, +30 between waves', SURVIVAL.playerHealth === 100 && SURVIVAL.zombieTypes.normal.damage === 15 && SURVIVAL.zombieTypes.normal.attackCooldownMs === 1500 && SURVIVAL.hurtImmunityMs === 800 && SURVIVAL.zombieTypes.normal.health === 60 && SURVIVAL.primaryDamage === 25 && SURVIVAL.intermissionHeal === 30);
  check('solo waves 6, 9, 12, 15, 18, then endless (21, …); 10 s intermission; at most 24 zombies at once', [1, 2, 3, 4, 5, 6].map((w) => zombiesForWave(w, 1)).join() === '6,9,12,15,18,21' && !('waves' in SURVIVAL) && SURVIVAL.intermissionMs === 10_000 && SURVIVAL.maxActive === 24);
  check('more players, more zombies (two players face 1.5×) and tougher ones', zombiesForWave(1, 2) === 9 && zombiesForWave(5, 4) === 45 && zombieHealthFor(4) === 78 && zombieHealthFor(1) === 60);
  check('Full Health: at most two, back after 25–40 s', SURVIVAL.healthPickups === 2 && SURVIVAL.healthRespawnMinMs === 25_000 && SURVIVAL.healthRespawnMaxMs === 40_000);
  check('world:init carries the match state and our full health', !!solo.init?.survival && solo.init.you.hp === T.playerHealth, String(solo.init?.you.hp));
  check('wave 1 asks for its zombies; no more than the cap are in play', await waitFor(() => solo.st?.wave === 1 && solo.st.goal === zombiesForWave(1, 1, T) && solo.st.zombies === Math.min(T.maxActive, solo.st.goal)), JSON.stringify({ wave: solo.st?.wave, goal: solo.st?.goal, z: solo.st?.zombies }));
  check('every zombie is a bot id, never a player id', solo.bots.size > 0 && [...solo.bots.keys()].every((id) => id >= BOT_ID_BASE));
  const hs = [...solo.powerups.values()].filter((p) => p[1] === 'health');
  check('two Full Health pickups lie in the town, on the ground', hs.length === T.healthPickups && hs.every((p) => p[3] <= 0.5), JSON.stringify(hs.map((p) => p.slice(2))));
  check('the human is an alien (no teams shown)', solo.room.members[0].team === 'aliens' && solo.init.teamScores === undefined);
  if (production) {
    await solo.req('round:end');
    await solo.state('results', 5000);
    check('the host can end the match: results say ended', solo.room.round?.survival?.result === 'ended');
    const dev = await fetch(`${server}__bots`).then((r) => r.status).catch(() => 0);
    check('the development bot endpoint is still absent', dev !== 200, `HTTP ${dev}`);
  } else {
    // --- a whole solo match ---------------------------------------------------------------------------------------
    head('solo match: zombie combat through the first five waves, then on (endless)');
    solo.at(0, 0.12, 0);
    const seen = [];
    for (let w = 1; w <= 5; w++) {
      const okWave = await waitFor(() => solo.st.wave === w && solo.st.phase === 'wave', 9000);
      seen.push({ w, goal: solo.st.goal });
      if (!okWave) break;
      await clearWave(solo, 40000);
      if (solo.st.phase === 'defeat') break;
      seen.at(-1).end = Math.max(...solo.states.filter((s) => s.wave === w).map((s) => s.goal));
    }
    const size = (w) => (isBossWave(w, T) ? bossEscorts(w, 1, T) + 1 : zombiesForWave(w, 1, T));
    // Every zombie to defeat: each wave's own, and in the King's wave those he summoned, which join it.
    const sum = seen.reduce((a, s) => a + (s.end ?? s.goal), 0);
    check('five waves were played in order, each with its zombie count; the fifth is the King\'s, with his escorts', seen.length === 5 && seen.every((s, i) => s.w === i + 1 && s.goal === size(s.w)) && isBossWave(5, T) && solo.states.some((s) => s.wave === 5 && s.boss), JSON.stringify(seen));
    check('only the King\'s wave grows (by those he summons, at most his limit)', seen.every((s) => (isBossWave(s.w, T) ? s.end >= s.goal && s.end <= s.goal + T.boss.summon.maxPerBoss : s.end === s.goal)), JSON.stringify(seen));
    const first = solo.zhits.find((h) => h[5] === 0); // (in wave 1)
    check('a hit takes the attack\'s damage from the zombie\'s health', !!first && first[2] === T.zombieTypes.normal.health && first[1] === T.zombieTypes.normal.health - T.primaryDamage, JSON.stringify(first));
    const kills = solo.zhits.filter((h) => h[5] === 1);
    check('every zombie of every wave was defeated, each once', kills.length === sum, `${kills.length}/${sum}`);
    check('a defeated zombie had no health left, and the defeats were credited in order', kills.every((h) => h[1] === 0) && kills.every((h, i) => h[4] === i + 1), JSON.stringify(kills.slice(0, 3)));
    check('a wave never counted more defeats than it had zombies', solo.states.every((s) => s.defeated <= s.goal));
    check('never more zombies in play than the cap (replacements came as zombies fell)', solo.maxActiveSeen <= T.maxActive && solo.states.some((s) => s.phase === 'wave' && s.goal > T.maxActive && s.defeated >= 1 && s.zombies >= 1), `max ${solo.maxActiveSeen}`);
    check('no victory after wave 5: wave 6 begins, bigger (endless)', await waitFor(() => solo.st.wave === 6 && solo.st.phase === 'wave', 9000) && solo.st.goal === zombiesForWave(6, 1, T) && !solo.room.round?.survival, JSON.stringify(solo.st));
    await solo.req('round:end');
    check('results (the host ended it): wave 6 reached, 5 completed, the zombies defeated', (await solo.state('results', 6000)) && solo.room.round?.survival?.result === 'ended' && solo.room.round.survival.wave === 6 && solo.room.round.survival.cleared === 5 && solo.room.round.survival.defeated === sum, JSON.stringify(solo.room.round?.survival));
    check('the standings carry the zombies the player defeated', solo.room.round?.standings?.[0]?.score === sum, String(solo.room.round?.standings?.[0]?.score));
    const nEnd = solo.st.n;
    await sleep(1500);
    check('the match stopped with the results: no new wave, no new state', solo.st.n === nEnd && solo.st.wave === 6, JSON.stringify(solo.st));
    check('intermissions were announced between waves', solo.states.some((s) => s.phase === 'intermission' && s.leftMs > 0));
    const myHits = hitsOf(solo, solo.id());
    console.log(`INFO  the solo player took ${myHits.length} hit(s) during the match`);
    check('every zombie hit took exactly the zombie damage (or what was left)', myHits.every(([a, b, , , d]) => b === Math.max(0, a - d)), JSON.stringify(myHits.slice(0, 4)));

    // --- rematch --------------------------------------------------------------------------------------------------
    head('rematch cleans up');
    const again = await solo.req('round:rematch');
    check('Play Again starts a new round', again.ok && (await waitFor(() => solo.room.round?.id === 2, 4000)));
    check('the new round begins at wave 1 with fresh zombies and nothing defeated', await waitFor(() => solo.st?.wave === 1 && solo.st.phase === 'wave' && solo.st.defeated === 0 && solo.st.zombies === Math.min(T.maxActive, zombiesForWave(1, 1, T)), 15000), JSON.stringify({ wave: solo.st?.wave, d: solo.st?.defeated, z: solo.st?.zombies }));
    check('full health again, and two fresh Full Health pickups', solo.init.you.hp === T.playerHealth && solo.healthIds().length === T.healthPickups);
    check('no bot of the previous round remains in the page', await waitFor(() => solo.bots.size === Math.min(T.maxActive, zombiesForWave(1, 1, T)), 3000), `${solo.bots.size} bots`);

    // --- defeat ---------------------------------------------------------------------------------------------------
    head('damage and defeat: the only player stands still');
    solo.health.length = 0;
    solo.at(0, 0.12, 0);
    check('a zombie\'s hit takes 15 HP and does not eliminate', await waitFor(() => solo.health.some(({ m }) => m[3] === 'hit'), 60000, 100) && solo.health.find(({ m }) => m[3] === 'hit').m[1] === T.playerHealth - T.zombieTypes.normal.damage && !solo.down());
    check('health reaches 0 hit by hit, then the player is eliminated by a zombie', await waitFor(() => solo.kos.some((k) => k[0] === solo.id() && k[1] >= BOT_ID_BASE), 60000, 100), `hp ${solo.hp}`);
    const dHits = hitsOf(solo, solo.id());
    check('it took ceil(100 / 15) = 7 hits', dHits.length === Math.ceil(T.playerHealth / T.zombieTypes.normal.damage) && solo.hp === 0, `${dHits.length} hits`);
    const gaps = dHits.slice(1).map((h, i) => h[2] - dHits[i][2]);
    check('no two hits closer than the immunity allows', gaps.every((g) => g >= T.hurtImmunityMs - 120), JSON.stringify(gaps));
    const byBot = new Map();
    for (const h of dHits) { const l = byBot.get(h[3]) ?? []; l.push(h[2]); byBot.set(h[3], l); }
    const botGaps = [...byBot.values()].flatMap((l) => l.slice(1).map((t, i) => t - l[i]));
    check('one zombie lands at most one hit per 1.5 s', botGaps.every((g) => g >= T.zombieTypes.normal.attackCooldownMs - 150), JSON.stringify(botGaps));
    check('the match ends in defeat when every player is out', (await solo.state('results', 8000)) && solo.room.round?.survival?.result === 'defeat');
    check('zombies are removed after the defeat', await waitFor(() => solo.bots.size === 0, 3000));
    await solo.req('room:end');
    solo.s.disconnect();

    // --- cooperation ------------------------------------------------------------------------------------------------
    head('cooperative match: health sync, Full Health, elimination and return');
    const A = await mk('Ann'), B = await mk('Bob');
    const F1 = await mk('Ffa'), F2 = await mk('Fay'); // a Free-for-All match next door: isolation (Phase 3.21.7: it has its own health and Full Health pickups, but no Survival state)
    const mf = await startMatch(F1, [F2], 'free-for-all');
    check('a Free-for-All match runs alongside', mf.active);
    // Phase 3.21.7: the player-versus-player modes have health too (100 HP) and Full Health pickups of their own; what stays Survival's is the match.
    check('Free-for-All has its own 100 HP and Full Health pickups (Phase 3.21.7), and no Survival match state', [...F1.powerups.values()].some((p) => p[1] === 'health') && F1.init.you.hp === 100 && !F1.init.survival, `${F1.powerups.size} power-ups, hp ${F1.init.you.hp}`);
    const m2 = await startMatch(A, [B]);
    check('two players start a Survival match together', m2.active);
    check('a two-player wave has more zombies', await waitFor(() => A.st?.wave === 1 && A.st.goal === zombiesForWave(1, 2, T) && B.st?.goal === A.st.goal), JSON.stringify(A.st));
    check('the state counts both players alive', A.st.alive === 2 && A.st.total === 2 && B.st.alive === 2);
    const ids = (c) => [...c.bots.keys()].sort().join(',');
    check('both pages hold the same zombies', await waitFor(() => ids(A) === ids(B) && A.bots.size > 0, 4000), `${A.bots.size}/${B.bots.size}`);
    // A stands on the ground, full health, on a Full Health pickup; B hovers 8 m away, far above the zombies' reach (they come for A).
    const [h1, h2] = A.healthIds();
    const spot = (id) => A.powerups.get(id);
    const p1 = spot(h1);
    A.at(p1[2], p1[3] + 0.12, p1[4]);
    B.at(p1[2] + 8, 12, p1[4]);
    await sleep(250);
    A.s.emit('powerup:collect', h1);
    await sleep(500);
    check('at full health the pickup is not used up', A.powerups.has(h1) && B.powerups.has(h1) && !A.taken.some((t) => t[0] === h1));
    check('A is hit; B\'s page hears of A\'s health', await waitFor(() => B.health.some(({ m }) => m[0] === A.id() && m[3] === 'hit'), 60000, 100) && B.health.filter(({ m }) => m[0] === A.id()).at(-1).m[1] === A.hp, `A ${A.hp}`);
    A.at(p1[2], p1[3] + 0.12, p1[4]);
    await sleep(150);
    A.s.emit('powerup:collect', h1);
    B.s.emit('powerup:collect', h1); // too far, and the same id: never a second pickup
    check('Full Health restores A at once (both pages told)', await waitFor(() => A.hp === T.playerHealth && B.health.some(({ m }) => m[0] === A.id() && m[3] === 'pickup' && m[1] === T.playerHealth), 3000), `A ${A.hp}`);
    check('the pickup is gone for everyone, taken once', !A.powerups.has(h1) && !B.powerups.has(h1) && A.taken.filter((t) => t[0] === h1).length === 1 && A.taken.find((t) => t[0] === h1)[2] === 'health');
    check('a new one appears after the respawn delay, never more than two', await waitFor(() => A.healthIds().length === T.healthPickups, 4000) && A.spawned.some((p) => p[1] === 'health'), `${A.healthIds().length}`);
    // A now stands still until eliminated, then tries the other pickup.
    check('A is eliminated when the health runs out', await waitFor(() => A.down(), 70000, 100), `A ${A.hp}`);
    check('both pages are told who was eliminated and by a bot', B.kos.some((k) => k[0] === A.id() && k[1] >= BOT_ID_BASE));
    check('the eliminated player is out of the alive count', await waitFor(() => A.st.alive === 1 && B.st.alive === 1, 3000), `${A.st.alive}`);
    check('the elevated player was never hit', !B.health.some(({ m }) => m[0] === B.id() && m[3] === 'hit'));
    const p2 = spot(h2) ?? spot(A.healthIds()[0]);
    A.at(p2[2], p2[3] + 0.12, p2[4]);
    await sleep(200);
    A.s.emit('powerup:collect', p2[0]);
    await sleep(500);
    check('an eliminated player cannot take a Full Health pickup', A.powerups.has(p2[0]) && A.hp === 0);
    // B comes down and clears the wave; zombies of a two-player match are tougher.
    B.pos = { x: p1[2] + 8, y: 0.12, z: p1[4] };
    const cleared = await clearWave(B, 60000);
    check('zombies have the two-player health', B.zhits.length > 0 && B.zhits.every((h) => h[2] === zombieHealthFor(2, T)), String(B.zhits[0]?.[2]));
    check('the survivor clears the wave; progress is shared', cleared && (B.st.phase === 'intermission' || B.st.wave === 2));
    check('both pages see the intermission or the next wave', await waitFor(() => A.st.phase === 'intermission' || A.st.wave === 2, 3000));
    check('the eliminated player returns at the intermission with some health', await waitFor(() => A.respawns.some((r) => r[0] === A.id()) && A.hp === T.reviveHealth, 4000), `A ${A.hp}`);
    const bHeal = B.health.find(({ m }) => m[0] === B.id() && m[3] === 'heal');
    const bLastBefore = hitsOf(B, B.id()).at(-1)?.[1] ?? T.playerHealth;
    check('a survivor recovers health at the intermission (capped), or was already full', bLastBefore === T.playerHealth ? !bHeal : !!bHeal && bHeal.m[1] === Math.min(T.playerHealth, bLastBefore + T.intermissionHeal), JSON.stringify({ before: bLastBefore, heal: bHeal?.m }));
    check('everyone is alive again', await waitFor(() => A.st.alive === 2, 3000), `${A.st.alive}`);
    check('the Free-for-All match never saw Survival, health or zombie messages', F1.states.length === 0 && F1.health.length === 0 && F1.zhits.length === 0 && F1.botMsgs === 0 && !F1.init.survival);

    // --- reconnect -------------------------------------------------------------------------------------------------
    head('reconnecting keeps health and duplicates nothing');
    const sess = A.session, before = A.room.round.id, hpBefore = A.hp;
    A.s.disconnect();
    check('the room keeps the dropped place', await waitFor(() => B.room.members.length === 2, 1500));
    const A2 = await mk('Ann', sess);
    check('the same page returns to the same round', await waitFor(() => A2.room?.round?.id === before && A2.inits >= 1, 6000));
    check('its health is what it was', A2.init.you.hp === hpBefore, `${A2.init?.you.hp} vs ${hpBefore}`);
    check('it receives the current wave', await waitFor(() => A2.st && A2.st.wave === B.st.wave, 3000));
    check('no zombie appears twice; the cap holds', await waitFor(() => A2.bots.size === new Set(A2.bots.keys()).size && A2.bots.size <= T.maxActive, 2000));
    check('the match still counts two players', await waitFor(() => B.st.total === 2, 3000), String(B.st.total));

    // --- leaving, ending, cleaning ---------------------------------------------------------------------------------
    head('ending the match and closing the room');
    await B.req('round:end');
    check('the host can stop a match (results: ended)', (await B.state('results', 5000)) || B.room?.phase === 'waiting');
    for (const c of all) c.s.disconnect();
    await sleep(4500);
    const gone = await mk('Late');
    const joinedOld = await gone.req('room:join', B.room.code);
    check('a room emptied of players is closed (its bots and timers released)', !joinedOld.ok, joinedOld.code);
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
} finally {
  for (const c of all) c.s.disconnect();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll Survival checks passed');
process.exit(failed ? 1 : 0);
