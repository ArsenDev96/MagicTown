// Phase 3.19.9 regression: boss waves (the Zombie King). Three parts:
//   1. rules: the configuration, which waves are boss waves (5, 10, 15, …; 1–4 untouched), the smaller horde, the King's numbers
//      for each appearance and for 1–64 players (bounded at any input), the tuning's overrides, the boss bar's texts and the
//      personal best for Kings defeated;
//   2. headless (no server; the real director and bots on a fake clock): the King first in wave 5 with his own numbers, his rise,
//      his Ground Slam (warning, wind-up standing still, landing on the ground but not on a jumper or someone who left the ring,
//      cooldown), a solo pause freezing every ability timer, his Zombie Summon (near him, away from the players, within the
//      limits and never above 24 in play), Rage Mode, his defeat (the wave waits for the rest), later and huge appearances, the
//      result's boss record, and the big body finding its way across the town (compared with a Tank);
//   3. over the wire (raw Socket.IO clients): a solo boss wave (state, the King on the wire, his slam hitting, a jump and a step
//      out of the ring avoiding it, a pause holding it, summons within the population limit, Frost Touch on him, rage, his
//      defeat, the wave completing only after the rest), a later stronger King, the results' boss record and a rematch that
//      starts clean; two players (his health scaled, the same fight on both pages, a reconnect mid-fight).
//
//   node --disable-warning=ExperimentalWarning tools/tests/boss.mjs [serverUrl=http://localhost:3368/] [--no-server]
//
// Server for part 3 (a boss every 2nd wave, a 300 HP King whose abilities come quickly, 4 zombies in play at most):
//   PORT=3368 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"playerHealth":400,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":2,"escortShare":0,"minEscorts":2,"king":{"health":300,"introMs":1000},"slam":{"firstMs":2500,"cooldownMs":4500,"windupMs":1500,"damage":20},"summon":{"firstMs":3500,"cooldownMs":4000,"count":2,"maxAlive":3,"maxPerBoss":5}},"upgradeCards":12}' \
//   node server/index.ts
import { io } from 'socket.io-client';
import {
  BOSS_NAMES, BOSS_WIRE, SURVIVAL, ZOMBIE_KINDS, bossAppearance, bossAt, bossEscorts, bossStats, isBossWave, waveKinds, withTuning, zombiesForWave,
} from '../../shared/survival.ts';
import { BOT_TUNING, BotState } from '../../shared/bots.ts';
import { SPAWN_POINTS } from '../../shared/protocol.ts';
import { lineClear, room, walkable } from '../../server/navigation.ts';
import { BotManager } from '../../server/bots.ts';
import { SurvivalDirector } from '../../server/survival.ts';
import { RECORDS_KEY, loadBest, recordRun } from '../../src/ui/survivalRecords.ts';
import { roman } from '../../src/ui/BossHud.ts';

const args = process.argv.slice(2);
const server = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3368/').replace(/\/?$/, '/');
const noServer = args.includes('--no-server');
const B = SURVIVAL.boss;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const info = (text) => console.log(`INFO  ${text}`);
const waitFor = async (fn, ms = 6000, step = 40) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(step);
  }
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const finite = (...v) => v.every((x) => typeof x === 'number' && Number.isFinite(x));

// --- 1. Rules --------------------------------------------------------------------------------------------------------------
function rules() {
  head('rules: configuration');
  check('a boss every 5 waves; the King: 600 HP, 3.0 m/s, scale 2', B.every === 5 && B.king.health === 600 && B.king.speed === 3 && B.king.scale === 2 && BOSS_NAMES.king === 'Zombie King');
  check('Ground Slam: 6 m ring, 1.8 s warning, 25 damage, 9 s cooldown, cleared by a jump (feet above 0.6 m)', B.slam.radius === 6 && B.slam.windupMs === 1800 && B.slam.damage === 25 && B.slam.cooldownMs === 9000 && B.slam.jumpClear === 0.6);
  check('Zombie Summon: 3 Normal zombies every 15 s, at most 6 of his at once and 24 in all; Rage below 30%: ×1.3 speed, ×0.7 cooldowns', B.summon.count === 3 && B.summon.cooldownMs === 15000 && B.summon.maxAlive === 6 && B.summon.maxPerBoss === 24 && B.rage.threshold === 0.3 && B.rage.speedFactor === 1.3 && B.rage.cooldownFactor === 0.7);
  check('the population limit is unchanged: 24 in play', SURVIVAL.maxActive === 24);
  check('the boss is kind 3 on the wire (after Normal, Runner, Tank), never mistaken for a zombie type', BOSS_WIRE === ZOMBIE_KINDS.length && bossAt(3) === 'king' && bossAt(2) === null && bossAt(undefined) === null && bossAt(9) === null);

  head('rules: which waves');
  check('boss waves 5, 10, 15, 100, 1000; never 1–4, 6–9, 11–14, 0, negatives or NaN', [5, 10, 15, 100, 1000].every((w) => isBossWave(w)) && ![1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 0, -10, NaN, Infinity, 9.9].some((w) => isBossWave(w)));
  check('appearances: wave 5 → 1st King, 10 → 2nd, 15 → 3rd; any other wave → 0', bossAppearance(5) === 1 && bossAppearance(10) === 2 && bossAppearance(15) === 3 && bossAppearance(12) === 0 && bossAppearance(4) === 0);
  check('wave sizes before escorts (6, 9, 12, 15, 18, 21, 24, 27, 30)', [1, 2, 3, 4, 5, 6, 7, 8, 9].map((w) => zombiesForWave(w, 1)).join() === '6,9,12,15,18,21,24,27,30');
  const esc = [[10, 1], [10, 2], [10, 4], [20, 1], [30, 4], [1000, 16]].map(([w, p]) => bossEscorts(w, p));
  check('a smaller horde: 40% of the wave (wave 10 alone: 13 of 33; two players 20; four 32; wave 20 alone 19), at most 79', esc.join() === '13,20,32,25,32,32', esc.join());
  check('…at least 4 even for a tiny wave, and at most room for the boss under the wave cap', bossEscorts(10, 1, withTuning({ soloZombies: [1], waveMix: [[1, 0, 0]], endless: { zombiesPerWave: 0 } })) === 4
    && bossEscorts(10, 1, withTuning({ boss: { escortShare: 1 }, maxWaveZombies: 20 })) === 19);
  check('the escorts keep the usual kinds (wave 10 alone: 6 Normal, 4 Runners, 3 Tanks)', waveKinds(10, 13).join() === '6,4,3');

  head('rules: the King\'s numbers');
  const k1 = bossStats(1), k2 = bossStats(2), k3 = bossStats(3);
  check('1st King: 600 HP, swipe 25, slam 25, 3.0 m/s', k1.health === 600 && k1.damage === 25 && k1.slamDamage === 25 && near(k1.speed, 3), JSON.stringify(k1));
  check('2nd: 750 HP, swipe 28, slam 28, 3.09 m/s; 3rd: 900, 30, 30, 3.18', k2.health === 750 && k2.damage === 28 && k2.slamDamage === 28 && near(k2.speed, 3.09) && k3.health === 900 && k3.damage === 30 && k3.slamDamage === 30 && near(k3.speed, 3.18), JSON.stringify([k2, k3]));
  const kMax = bossStats(1e6);
  check('capped for any later King: ×3 health (1800), ×2 damage (50 / 50), ×1.15 speed (3.45)', kMax.health === 1800 && kMax.damage === 50 && kMax.slamDamage === 50 && near(kMax.speed, 3.45), JSON.stringify(kMax));
  const crowd = [1, 2, 3, 4, 16, 64].map((p) => bossStats(1, p).health);
  check('multiplayer: +35% health per extra player, at most ×2 (600, 810, 1020, 1200, 1200, 1200)', crowd.join() === '600,810,1020,1200,1200,1200', crowd.join());
  const weird = [0, -5, NaN, Infinity, 2 ** 53, 1.5];
  check('any appearance or player count gives finite, bounded numbers', weird.every((a) => weird.every((p) => { const s = bossStats(a, p); return finite(s.health, s.damage, s.slamDamage, s.speed) && s.health >= 600 && s.health <= 3600 && s.speed <= 3.45 + 1e-9 && s.damage <= 50; })));
  const bad = withTuning({ boss: { scaling: { healthPerAppearance: -1, maxHealthFactor: NaN, maxPlayerFactor: -3 }, king: { health: -50 } } });
  const sb = bossStats(5, 4, bad);
  check('a broken boss tuning never gives a weaker-than-1 HP or non-finite King', finite(sb.health, sb.damage, sb.speed) && sb.health >= 1, JSON.stringify(sb));
  const t = withTuning({ boss: { every: 2, slam: { cooldownMs: 3000 } } });
  check('overrides merge per group and field (the rest keeps its value)', t.boss.every === 2 && t.boss.slam.cooldownMs === 3000 && t.boss.slam.radius === 6 && t.boss.king.health === 600 && SURVIVAL.boss.every === 5 && SURVIVAL.boss.slam.cooldownMs === 9000);

  head('rules: the boss bar and the bests');
  check('later Kings are numbered: II, III, IV, X, XX (the bar\'s name)', ['II', 'III', 'IV', 'X', 'XX'].join() === [2, 3, 4, 10, 20].map(roman).join() && roman(0) === '0');
  const m = new Map();
  const s = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
  m.set(RECORDS_KEY, JSON.stringify({ wave: 12, cleared: 11, defeats: 90, activeMs: 900000, matches: 3 })); // a Phase 3.19.8 record: no bosses field
  check('an older record reads with 0 Kings', loadBest(s).bosses === 0);
  const r1 = recordRun({ wave: 11, cleared: 10, defeats: 50, activeMs: 100, bosses: 1 }, 'K:1:1', s);
  check('a match with a King defeated raises that best alone ("bosses")', r1.improved.join() === 'bosses' && r1.best.bosses === 1 && r1.best.wave === 12);
  const r2 = recordRun({ wave: 5, cleared: 4, defeats: 5, activeMs: 1 }, 'K:2:2', s);
  check('a match without Kings keeps it', r2.improved.length === 0 && r2.best.bosses === 1);
}

// --- 2. Headless -------------------------------------------------------------------------------------------------------------
const realNow = performance.now.bind(performance);
const realDate = Date.now;
let clock = 1_000_000;
function fakeClock() { performance.now = () => clock; Date.now = () => clock; }
function realClock() { performance.now = realNow; Date.now = realDate; }

/** A director and its real bots, `players` players, a slam that hits like the world's (on the ground, in the ring). */
function arena(players = 1, tuning = {}, seed = 5) {
  const ps = Array.from({ length: players }, (_, i) => ({ id: i + 1, x: SPAWN_POINTS[i % SPAWN_POINTS.length].x, y: 0.1, z: SPAWN_POINTS[i % SPAWN_POINTS.length].z, alive: true }));
  const wraps = ps.map((p) => ({ info: p }));
  const tags = [], slams = [], sent = [], ends = [];
  const T = withTuning(tuning);
  const m = new BotManager({
    targets: (out) => { let n = 0; wraps.forEach((w) => { if (w.info.alive) out[n++] = w; }); return n; },
    tag: (bot, v) => tags.push({ at: clock, bot: bot.id, damage: bot.damage, v: v.info.id }),
    send: () => {},
    lure: () => ps[0],
    hunt: true,
  }, T.maxActive, seed, SPAWN_POINTS, true);
  const host = {
    eachPlayer: (fn) => ps.forEach(fn), intermission() {}, send: (s) => sent.push(s), end: (r) => ends.push(r),
    slam: (x, z, r, damage, id) => {
      let hits = 0;
      for (const p of ps) if (p.alive && p.y <= T.boss.slam.jumpClear && Math.hypot(p.x - x, p.z - z) <= r) hits++;
      slams.push({ at: clock, x, z, r, damage, id, hits });
      return hits;
    },
  };
  const d = new SurvivalDirector(host, m, seed * 31, { events: { chance: 0 }, ...tuning });
  return { m, d, ps, tags, slams, sent, ends, T };
}
const bossBot = (m) => m.describe().find((b) => b.kind === BOSS_WIRE && b.state !== BotState.Inactive) ?? null;
const lastBoss = (sent) => [...sent].reverse().find((s) => s.boss)?.boss ?? null;
/** `ms` of bot ticks (the boss's abilities run in them). */
const ticks = (m, ms, each) => { for (let t = 0; t < ms; t += BOT_TUNING.tickMs) { clock += BOT_TUNING.tickMs; m.run(); each?.(); } };
/** A walkable spot `dist` m from (x, z) in a clear line, or null. */
function spotNear(x, z, dist) {
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    const px = x + Math.sin(a) * dist, pz = z + Math.cos(a) * dist;
    if (walkable(px, pz) && room(px, pz) >= 2 && lineClear(x, z, px, pz)) return { x: px, z: pz };
  }
  return null;
}
/** Defeats a zombie as the world does (out of play, then counted). */
const defeat = (m, d, id) => { m.damage(id, 1e9); m.deactivate(id); d.zombieDefeated(id); };

function headless() {
  fakeClock();
  try {
    head('headless: wave 5 brings the King');
    const a = arena(1, {}, 7);
    const { m, d, ps, slams, sent } = a;
    d.start(); // its timer never fires: everything here runs synchronously on the fake clock (it is there for the pause)
    m.start();
    for (let w = 1; w <= 4; w++) {
      if (w > 1) d.beginWave(w);
      if (d.state().boss || d.order.includes('king')) check(`wave ${w} has no boss`, false);
      for (let guard = 0; guard < 100 && d.phase === 'wave'; guard++) for (const b of m.describe()) if (b.state !== BotState.Inactive) defeat(m, d, b.id);
    }
    check('waves 1–4: no boss, sizes as before', d.cleared === 4 && d.stats.defeated === [1, 2, 3, 4].reduce((s, w) => s + zombiesForWave(w, 1), 0));
    sent.length = 0;
    const t0 = clock;
    d.beginWave(5);
    const st = d.state();
    const k = bossBot(m);
    check('the King comes first, then 7 others (3 Normal, 2 Runners, 2 Tanks): 8 to defeat, all 8 in play at once', d.order[0] === 'king' && st.goal === 8 && st.mix.join() === '3,2,2' && m.active === 8, JSON.stringify({ goal: st.goal, mix: st.mix, active: m.active }));
    check('the King on the bots: kind 3, 600 HP, scale 2, reach 2.3 m, 3.0 m/s, swipe 25 every 2.2 s', !!k && k.maxHp === 600 && k.hp === 600 && k.scale === 2 && k.reach === 2.3 && near(k.pursue, 3) && k.damage === 25 && k.cooldownMs === 2200, JSON.stringify(k && { hp: k.maxHp, s: k.scale, r: k.reach, v: k.pursue, d: k.damage, c: k.cooldownMs }));
    check('he appears with room round him (≥ 1.5 m from walls) and at least 24 m from the player', !!k && room(k.x, k.z) >= 3 && Math.hypot(k.x - ps[0].x, k.z - ps[0].z) >= 24, `room ${k && room(k.x, k.z)}`);
    const b0 = st.boss;
    check('the state names him: id, King, 1st appearance, 600/600, slam in 6 s, summon in 9 s, 0/6 minions', !!b0 && b0.id === k.id && b0.kind === 'king' && b0.appearance === 1 && b0.hp === 600 && b0.max === 600 && b0.slamIn === 6000 && b0.summonIn === 9000 && b0.minions === 0 && b0.maxMinions === 6 && b0.slams === 0 && !b0.rage && !b0.slam, JSON.stringify(b0));
    check('the state stays small with him in it', JSON.stringify(st).length < 400, String(JSON.stringify(st).length));

    head('headless: his rise and his Ground Slam');
    // The player stands still far away: he rises (held), then comes.
    const far = spotNear(k.x, k.z, 30) ?? { x: k.x + 30, z: k.z };
    Object.assign(ps[0], far);
    const x0 = k.x, z0 = k.z;
    ticks(m, 1700);
    const k1 = bossBot(m);
    check('rising: he stands where he appeared for 1.8 s (introMs)', near(k1.x, x0, 1e-6) && near(k1.z, z0, 1e-6) && k1.held, JSON.stringify({ x0, z0, x: k1.x, z: k1.z, held: k1.held }));
    ticks(m, 600);
    check('then he hunts', Math.hypot(bossBot(m).x - x0, bossBot(m).z - z0) > 0.3);
    // Walk the player to 5 m from him and keep them there until the slam is marked.
    let marked = null;
    for (let i = 0; i < 200 && !marked; i++) {
      const kb = bossBot(m);
      const s = spotNear(kb.x, kb.z, 5);
      if (s) Object.assign(ps[0], s);
      ticks(m, 100);
      marked = d.state().boss.slam ? { at: clock, st: d.state().boss, bot: bossBot(m) } : null;
    }
    check('the first slam is marked 6 s after he appeared, a player being within 7 m', !!marked && marked.at - t0 >= 6000 && marked.at - t0 <= 6100 + 100 * 40, `${marked && marked.at - t0} ms`);
    const [sx, sz, sr, left] = marked?.st.slam ?? [];
    check('the warning: a 6 m ring round him, landing in 1.8 s', sr === 6 && near(sx, marked.bot.x, 0.01) && near(sz, marked.bot.z, 0.01) && left === 1800, JSON.stringify(marked?.st.slam));
    const held = [];
    ticks(m, 1700, () => held.push(bossBot(m)));
    check('he stands still through the wind-up (no step, no swipe)', held.every((b) => b.speed === 0 && near(b.x, marked.bot.x, 1e-6) && b.held) && slams.length === 0);
    ticks(m, 200);
    check('it lands after 1.8 s: 25 damage in a 6 m ring at his feet; the player inside, on the ground, is hit', slams.length === 1 && slams[0].damage === 25 && slams[0].r === 6 && slams[0].hits === 1 && near(slams[0].x, sx, 0.006) && slams[0].at - marked.at >= 1800 && slams[0].at - marked.at <= 1900, JSON.stringify({ ...slams[0], after: slams[0]?.at - marked?.at }));
    check('the state counts it (1 slam), the warning is gone, the next is 9 s away', d.state().boss.slams === 1 && !d.state().boss.slam && d.state().boss.slamIn > 8500);
    ticks(m, 800);
    check('he stands 0.7 s more, then hunts again', !bossBot(m).held);
    // A second slam, cleared by a jump; a third, by leaving the ring.
    const slamCycle = (dodge) => {
      let mk = null;
      for (let i = 0; i < 160 && !mk; i++) {
        const kb = bossBot(m);
        const s = spotNear(kb.x, kb.z, 5);
        if (s) Object.assign(ps[0], s, { y: 0.1 });
        ticks(m, 100);
        if (d.state().boss.slam) mk = { at: clock, slam: d.state().boss.slam };
      }
      if (!mk) return null;
      const n = slams.length;
      for (let i = 0; i < 30 && slams.length === n; i++) { dodge(mk); ticks(m, 100); }
      ps[0].y = 0.1;
      return { gap: mk.at, slam: slams[n] };
    };
    const jumped = slamCycle((mk) => { if (clock >= mk.at + 1500) ps[0].y = 1.1; });
    check('2nd slam: the player jumps as it lands (feet 1.1 m up): not hit', !!jumped?.slam && jumped.slam.hits === 0, JSON.stringify(jumped?.slam));
    check('…and it came no sooner than 9 s after the first', !!jumped && jumped.gap - slams[0].at >= 9000);
    const stepped = slamCycle((mk) => { const o = spotNear(mk.slam[0], mk.slam[1], 7.5); if (o) Object.assign(ps[0], o); });
    check('3rd slam: the player walks out of the ring (7.5 m): not hit', !!stepped?.slam && stepped.slam.hits === 0, JSON.stringify(stepped?.slam));

    head('headless: a solo pause freezes every ability timer');
    let mk = null;
    for (let i = 0; i < 160 && !mk; i++) {
      const kb = bossBot(m);
      const s = spotNear(kb.x, kb.z, 5);
      if (s) Object.assign(ps[0], s, { y: 0.1 });
      ticks(m, 100);
      if (d.state().boss.slam) mk = d.state().boss;
    }
    ticks(m, 500);
    const before = d.state().boss;
    m.pause(); d.pause();
    const n = slams.length;
    clock += 60_000; // a minute paused: no tick runs
    const during = d.state().boss;
    check('paused mid-wind-up: the slam, slam and summon timers show the same time left after a minute', !!mk && during.slam?.[3] === before.slam?.[3] && during.summonIn === before.summonIn && d.state().paused === true, JSON.stringify([before.slam, during.slam, before.summonIn, during.summonIn]));
    m.resume(); d.resume();
    ticks(m, Math.max(0, before.slam[3] - 200));
    check('resumed: it has not landed early…', slams.length === n);
    ticks(m, 400);
    check('…and lands when its time is up', slams.length === n + 1 && slams[n].hits === 1);

    head('headless: Zombie Summon');
    const summonState = [...sent].reverse().find((s) => s.boss?.summons >= 1)?.boss;
    check('he has summoned by now (first 9 s after appearing, then every 15 s)', !!summonState, JSON.stringify(d.state().boss));
    const fb = d.boss;
    check('each summon: 3 Normal zombies, counted in the wave (its goal grows by them)', fb.stats.summons >= 1 && fb.stats.summoned === fb.stats.summons * 3 && d.state().goal === 8 + fb.stats.summoned && d.state().mix[0] === 3 + fb.stats.summoned, JSON.stringify({ stats: fb.stats, goal: d.state().goal, mix: d.state().mix }));
    d.dispose(); m.dispose();

    // Summons near him, away from the players, within every limit: four players (a full 24 in play) and one player.
    for (const players of [1, 4]) {
      const A = arena(players, {}, 11 + players);
      A.d.start(); A.d.stop();
      A.d.beginWave(10); // a crowded later boss wave (escorts fill the board), to stress the 24-in-play cap against his summons
      const king = bossBot(A.m);
      let maxActive = 0, maxMinions = 0, placedOk = true;
      let arrivals = 0; // pooled slots come back under the same ids, so they are counted, not collected
      const wraps = A.ps;
      let defeatAt = clock + 20_000;
      const keep = 3; // a few of the wave are always left standing, so the King's fall does not end it
      for (let t = 0; t < 240_000; t += 100) {
        // The players hover 9 m from him (out of his slam's reach, so the summons are the test).
        const kb = bossBot(A.m);
        if (kb) wraps.forEach((p, i) => { const s = spotNear(kb.x, kb.z, 9 + i); if (s) Object.assign(p, s); });
        const before = new Set(A.m.describe().filter((b) => b.state !== BotState.Inactive).map((b) => b.id));
        ticks(A.m, 100);
        const live = A.m.describe().filter((b) => b.state !== BotState.Inactive);
        maxActive = Math.max(maxActive, live.length);
        const ka = bossBot(A.m) ?? kb; // where he stands once the tick is over (he summons after moving)
        // Zombies that came during a bot tick are his summons (the queue sends its replacements only when one is defeated).
        for (const b of live) {
          if (before.has(b.id)) continue;
          arrivals++;
          const dk = ka ? Math.hypot(b.x - ka.x, b.z - ka.z) : 99;
          const dp = Math.min(...wraps.map((p) => Math.hypot(b.x - p.x, b.z - p.z)));
          if (dk < B.summon.minDistance - 0.01 || dk > B.summon.maxDistance + 0.01 || dp < B.summon.clearOfPlayers || b.kind !== 0) { placedOk = false; info(`misplaced: ${b.id} kind ${b.kind} ${dk.toFixed(2)} m from him, ${dp.toFixed(2)} m from a player`); }
        }
        maxMinions = Math.max(maxMinions, A.d.boss?.state(A.m.now()).minions ?? 0);
        // Now and then the players defeat a zombie that is not the King (so the queue and his summons keep turning over).
        if (clock >= defeatAt && A.d.goal - A.d.defeated > keep + 1) {
          defeatAt = clock + 2500;
          const v = live.find((b) => b.kind !== BOSS_WIRE);
          if (v) defeat(A.m, A.d, v.id);
        }
      }
      const fs = A.d.boss.stats;
      info(`${players} player(s): ${fs.summons} summons, ${fs.summoned} zombies summoned, at most ${maxMinions} of his at once, at most ${maxActive} in play`);
      check(`${players} player(s): never more than 24 in play, his summons included`, maxActive <= 24 && (players === 1 || maxActive === 24));
      check(`${players} player(s): at most 6 of his at once, at most 24 summoned in all`, maxMinions <= 6 && fs.summoned <= 24 && fs.summoned > 0);
      check(`${players} player(s): his zombies rise 2.5–5.5 m from him, at least 4 m from every player, all Normal`, placedOk && arrivals === A.d.boss.stats.summoned, `${arrivals} seen`);
      check(`${players} player(s): the wave's goal counts every zombie he summoned`, A.d.state().goal === bossEscorts(10, players) + 1 + fs.summoned);
      // The King falls; the wave goes on until everyone else is down.
      const kid = king.id;
      defeat(A.m, A.d, kid);
      const sb = A.d.state().boss;
      check(`${players} player(s): the King down: the state says so (and how long he lasted); the wave goes on`, sb?.down === 1 && sb.ms > 0 && A.d.phase === 'wave' && A.d.state().goal - A.d.defeated > 0, JSON.stringify(sb));
      const slamsBefore = A.d.boss.stats.slams;
      ticks(A.m, 20_000);
      check(`${players} player(s): a fallen King slams and summons no more`, A.d.boss.stats.slams === slamsBefore && A.d.boss.stats.summoned === fs.summoned);
      for (let guard = 0; guard < 500 && A.d.phase === 'wave'; guard++) {
        const v = A.m.describe().find((b) => b.state !== BotState.Inactive);
        if (v) defeat(A.m, A.d, v.id); else ticks(A.m, 300);
      }
      check(`${players} player(s): the wave is cleared once the last of them falls; the intermission has no boss`, A.d.phase === 'intermission' && !A.d.state().boss && A.d.defeated === A.d.goal && A.m.afterTick === null);
      check(`${players} player(s): the result records him: 1 met, 1 defeated, the quickest time`, JSON.stringify(A.d.result('ended').bosses) === JSON.stringify({ met: 1, defeated: 1, fastestMs: sb.ms }));
      A.d.dispose(); A.m.dispose();
    }

    head('headless: Rage Mode');
    {
      const A = arena(1, {}, 23);
      A.d.start(); A.d.stop();
      A.d.beginWave(5);
      const kid = bossBot(A.m).id;
      ticks(A.m, 2000);
      const before = A.d.state().boss;
      A.m.damage(kid, 419);
      ticks(A.m, 100);
      check('above 30% (181/600): no rage', !A.d.state().boss.rage);
      A.m.damage(kid, 2);
      ticks(A.m, 100);
      const kb = bossBot(A.m), st2 = A.d.state().boss;
      check('below 30%: Rage Mode at once (the state says so)', st2.rage === 1 && A.sent.some((s) => s.boss?.rage === 1));
      check('…faster (3.0 → 3.9 m/s) with a quicker swipe (2.2 → 1.54 s)', near(kb.pursue, 3.9) && kb.cooldownMs === 1540, JSON.stringify({ v: kb.pursue, c: kb.cooldownMs }));
      check('…and the slam and summon timers left shrink to 70%', st2.slamIn <= before.slamIn * 0.7 && st2.summonIn <= before.summonIn * 0.7, JSON.stringify([before.slamIn, before.summonIn, st2.slamIn, st2.summonIn]));
      A.m.damage(kid, 100);
      ticks(A.m, 300);
      check('it happens once (no second boost)', near(bossBot(A.m).pursue, 3.9));
      A.d.dispose(); A.m.dispose();
    }

    head('headless: later Kings, huge waves, the slam vs. a defeated King');
    {
      const A = arena(4, {}, 31);
      A.d.start(); A.d.stop();
      const seen = [];
      for (const w of [10, 15, 1e6, 2 ** 31 * 10, 9007199254740990]) {
        A.d.beginWave(w);
        const k = bossBot(A.m), st = A.d.state();
        const s = bossStats(bossAppearance(w), 4);
        if (!k || k.maxHp !== s.health || k.damage !== s.damage || !near(k.pursue, s.speed) || st.boss.appearance !== bossAppearance(w) || st.goal !== bossEscorts(w, 4) + 1 || A.m.active > 24 || JSON.stringify(st).length > 420) seen.push(`bad ${w}`);
        else seen.push(`${w}: #${st.boss.appearance} ${k.maxHp} HP/${k.damage}/${k.pursue.toFixed(2)} + ${st.goal - 1}`);
      }
      info(seen.join(' | '));
      check('four players: 2nd King 1500 HP (750 × 2), 3rd 1800; huge waves: capped (3600 HP, 50, 3.45 m/s), ≤ 24 in play', !seen.some((s) => s.startsWith('bad')) && seen[0].includes('1500 HP/28') && seen[1].includes('1800 HP/30') && seen[2].includes('3600 HP/50/3.45'), seen.join(' | '));
      // A slam winding up when he falls never lands.
      A.d.beginWave(40);
      const kid = bossBot(A.m).id;
      ticks(A.m, B.king.introMs + 200);
      let mk2 = false;
      for (let i = 0; i < 120 && !mk2; i++) {
        const kb = bossBot(A.m);
        A.ps.forEach((p) => { const s = spotNear(kb.x, kb.z, 4); if (s) Object.assign(p, s); });
        ticks(A.m, 100);
        mk2 = !!A.d.state().boss.slam;
      }
      const n0 = A.slams.length;
      defeat(A.m, A.d, kid);
      ticks(A.m, 3000);
      check('a slam still winding up when he falls never lands', mk2 && A.slams.length === n0 && !A.d.state().boss.slam);
      A.d.dispose(); A.m.dispose();
    }

    head('headless: the big body finds its way across the town');
    {
      let seed = 99;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const pairs = [];
      while (pairs.length < 8) {
        const x = (rnd() * 2 - 1) * 70, z = (rnd() * 2 - 1) * 70, x2 = (rnd() * 2 - 1) * 70, z2 = (rnd() * 2 - 1) * 70;
        if (walkable(x, z) && room(x, z) >= 3 && walkable(x2, z2) && room(x2, z2) >= 2 && Math.hypot(x2 - x, z2 - z) > 45) pairs.push([x, z, x2, z2]);
      }
      const run = (spec) => {
        const out = [];
        for (const [x, z, tx, tz] of pairs) {
          const target = { info: { id: 1, x: tx, y: 0.1, z: tz } };
          const m = new BotManager({ targets: (o) => { o[0] = target; return 1; }, tag: () => {}, send: () => {}, hunt: true }, 1, 5, [], true);
          m.activate(1, [], 0, [spec]);
          const b = m.bots[0];
          b.x = x; b.z = z; b.checkX = x; b.checkZ = z;
          let reachedAt = -1, roomy = 0, n = 0, minRoom = 9;
          for (let t = 0; t < 90_000 && reachedAt < 0; t += 100) {
            clock += 100; m.run();
            n++;
            const r = room(b.x, b.z);
            if (r >= 2) roomy++;
            minRoom = Math.min(minRoom, r);
            if (Math.hypot(b.x - tx, b.z - tz) <= (spec.reach ?? BOT_TUNING.tagRange) + 0.3) reachedAt = t;
          }
          out.push({ reached: reachedAt >= 0, s: reachedAt / 1000, straight: Math.hypot(tx - x, tz - z), roomy: roomy / n, minRoom, relocations: m.stats.relocations, recoveries: m.stats.recoveries });
          m.dispose();
        }
        return out;
      };
      const ks = bossStats(1);
      const king = run({ kind: BOSS_WIRE, health: ks.health, speed: ks.speed, damage: ks.damage, cooldownMs: 2200, scale: 2, reach: 2.3 });
      const T0 = SURVIVAL.zombieTypes.tank;
      const tank = run({ kind: 2, health: T0.health, speed: T0.speed, damage: T0.damage, cooldownMs: T0.attackCooldownMs, scale: T0.scale });
      const sum = (r) => `${r.filter((x) => x.reached).length}/${r.length} reached, ${r.map((x) => (x.reached ? `${x.s.toFixed(0)}s/${x.straight.toFixed(0)}m` : 'no')).join(' ')}, wall-side ${(100 * (1 - r.reduce((a, x) => a + x.roomy, 0) / r.length)).toFixed(0)}% of the time, ${r.reduce((a, x) => a + x.recoveries, 0)} stuck, ${r.reduce((a, x) => a + x.relocations, 0)} relocations`;
      info(`King: ${sum(king)}`);
      info(`Tank: ${sum(tank)}`);
      const kRoomy = king.reduce((a, x) => a + x.roomy, 0) / king.length, tRoomy = tank.reduce((a, x) => a + x.roomy, 0) / tank.length;
      check('the King reaches a far player across the town every time (8 routes of 45 m+, within 90 s each)', king.every((x) => x.reached), sum(king));
      check('…never needs to be put back on his feet, and keeps off the walls at least as well as a Tank (1 m+ of room most of the time)', king.every((x) => x.relocations === 0) && kRoomy >= tRoomy - 0.02 && kRoomy >= 0.8, `${(kRoomy * 100).toFixed(0)}% vs Tank ${(tRoomy * 100).toFixed(0)}%`);
    }
  } finally { realClock(); }
}

// --- 3. Over the wire -------------------------------------------------------------------------------------------------------
const TUNING = {
  events: { chance: 0 }, intermissionMs: 1500, playerHealth: 400, soloZombies: [1, 1, 1, 1, 1], waveMix: [[1, 0, 0]], zombieTypes: { normal: { health: 10, damage: 1 } },
  zombieClearOfPlayers: 12, maxActive: 4,
  boss: { every: 2, escortShare: 0, minEscorts: 2, king: { health: 300, introMs: 1000 }, slam: { firstMs: 2500, cooldownMs: 4500, windupMs: 1500, damage: 20 }, summon: { firstMs: 3500, cooldownMs: 4000, count: 2, maxAlive: 3, maxPerBoss: 5 } },
};
const T = withTuning(TUNING);
const rand = () => Math.random().toString(36).slice(2, 10);
const all = [];
const open = (name, session = 'bs' + rand()) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session } });
  const c = { s, name, session, room: null, init: null, inits: 0, st: null, states: [], bots: new Map(), seen: [], health: [], zhits: [], up: null, hp: null, seq: 1, swingN: 1, pos: { x: 0, y: 0.12, z: 0 }, maxBots: 0 };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => {
    c.init = m; c.inits++; c.st = m.survival ?? null; c.bots.clear(); c.up = m.upgrades ?? null;
    if (m.survival) c.states.push({ m: m.survival, at: Date.now(), init: true });
    c.hp = typeof m.you.hp === 'number' ? m.you.hp : null;
    for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w);
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { c.states.push({ m, at: Date.now() }); if (!c.st || m.n > c.st.n) c.st = m; });
  s.on('upgrade:state', (m) => { if (!c.up || m.n > c.up.n) c.up = m; });
  s.on('bots:state', (m) => {
    // A full snapshot resends every bot: only those missing from the last view are new arrivals.
    const had = m.full ? new Map(c.bots) : c.bots;
    if (m.full) c.bots.clear();
    for (const w of m.bots) {
      if (w[5] === BotState.Inactive) { c.bots.delete(w[0]); continue; }
      if (!had.has(w[0])) c.seen.push({ at: Date.now(), w: [...w], boss: c.st?.boss ? { ...c.st.boss } : null, bossAt: [...had.values()].find((b) => b[7] === BOSS_WIRE) ?? null });
      c.bots.set(w[0], w);
    }
    c.maxBots = Math.max(c.maxBots, c.bots.size);
    if (c.seen.length > 4000) c.seen.splice(0, 2000);
  });
  s.on('player:health', (m) => { if (m[0] === c.init?.you.id) { c.health.push({ m, at: Date.now(), before: c.hp }); c.hp = m[1]; } });
  s.on('zombie:hit', (m) => c.zhits.push({ m, at: Date.now() }));
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.at = (x, y, z, yaw = 0) => { c.pos = { x, y, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
  c.id = () => c.init?.you.id;
  c.king = () => [...c.bots.values()].find((w) => w[7] === BOSS_WIRE) ?? null;
  all.push(c);
});

async function startMatch(host, others = []) {
  const made = await host.req('room:create', { mode: 'survival', maxPlayers: 8 });
  await waitFor(() => host.room?.code);
  for (const o of others) await o.req('room:join', host.room.code);
  for (const c of [host, ...others]) await c.req('room:ready', true);
  const started = await host.req('room:start', {});
  return made.ok && started.ok && (await Promise.all([host, ...others].map((c) => waitFor(() => c.room?.round?.state === 'active' && c.st?.wave === 1, 15000)))).every(Boolean);
}
/** A walkable spot `dist` m from (x, z), in a clear line, preferring one away from other zombies. */
function standOff(c, x, z, dist, skip = 0) {
  const others = [...c.bots.values()].filter((o) => o[0] !== skip);
  let best = null, bestScore = -Infinity;
  for (let k = 0; k < 48; k++) {
    const a = (k / 24) * Math.PI * 2, r = dist * (k < 24 ? 1 : 0.85);
    const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    if (!walkable(px, pz) || !lineClear(px, pz, x, z)) continue;
    const score = Math.min(99, ...others.map((o) => Math.hypot(o[1] - px, o[2] - pz))) + (Math.hypot(px - c.pos.x, pz - c.pos.z) < 3 ? 2 : 0);
    if (score > bestScore) { bestScore = score; best = { x: px, z: pz }; }
  }
  return best;
}
/** Attacks: the King (`target` 'king') or the nearest zombie, from a few metres, until `done()`. */
async function fight(c, done, ms = 45000, target = 'nearest', dist = 4.2) {
  const end = Date.now() + ms;
  while (Date.now() < end && !done()) {
    if (c.st?.phase !== 'wave' || c.hp === 0) { await sleep(60); continue; }
    const list = [...c.bots.values()];
    let best = target === 'king' ? c.king() : null;
    if (!best) {
      let bestD = Infinity;
      for (const w of list) { if (target === 'others' && w[7] === BOSS_WIRE) continue; const d = Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z); if (d < bestD) { best = w; bestD = d; } }
    }
    if (!best) { await sleep(50); continue; }
    const s = standOff(c, best[1], best[2], best[7] === BOSS_WIRE ? dist + 1 : dist, best[0]) ?? { x: best[1] + 1.2, z: best[2] };
    c.at(s.x, 0.12, s.z, Math.atan2(best[1] - s.x, best[2] - s.z));
    c.s.emit('player:swing', [c.swingN++, 9]);
    await sleep(380);
  }
  return done();
}
const inWave = (c, w, ms = 15000) => waitFor(() => c.st?.wave === w && c.st.phase === 'wave', ms);
const inBreak = (c, w, ms = 10000) => waitFor(() => c.st?.wave === w && c.st.phase === 'intermission', ms);
const waveOver = (c, w) => () => c.st?.wave !== w || c.st?.phase !== 'wave';
const bossHits = (c, from = 0) => c.health.filter((h) => h.at >= from && h.m[3] === 'hit' && h.m[4] === c.st?.boss?.id);
/** Stays `dist` m from the King until a slam is marked; returns its state and when it was seen. */
async function untilSlam(c, dist = 4.3, ms = 15000) {
  const end = Date.now() + ms;
  let last = c.st?.boss?.slams ?? 0;
  while (Date.now() < end) {
    const b = c.st?.boss;
    if (b?.slam && b.slams === last) return { slam: [...b.slam], at: Date.now(), n: c.st.n, slams: b.slams };
    if (b && !b.slam) last = b.slams;
    const k = c.king();
    if (k) { const s = standOff(c, k[1], k[2], dist, k[0]); if (s) c.at(s.x, 0.12, s.z, Math.atan2(k[1] - s.x, k[2] - s.z)); }
    await sleep(100);
  }
  return null;
}
const slamLanded = (c, n) => waitFor(() => (c.st?.boss?.slams ?? 0) > n, 5000, 30);

async function solo() {
  head('over the wire: a solo boss wave');
  const A = await open('Regent');
  check('a solo match starts (wave 1: no boss)', await startMatch(A) && !A.st.boss);
  await fight(A, waveOver(A, 1));
  check('wave 1 cleared; the cards are offered', await inBreak(A, 1) && await waitFor(() => A.up?.offer?.wave === 1, 3000));
  const fr = A.up.offer.cards.includes('frost-touch') ? 'frost-touch' : A.up.offer.cards[0];
  await A.req('upgrade:pick', [1, fr]);
  check('wave 2 is a boss wave: the King and 2 zombies (3 to defeat)', await inWave(A, 2) && !!A.st.boss && A.st.goal === 3 && A.st.mix.join() === '2,0,0', JSON.stringify(A.st));
  const b = A.st.boss;
  check('the state: the Zombie King (1st), 300/300, his abilities\' timers, no minions yet', b.kind === 'king' && b.appearance === 1 && b.hp === 300 && b.max === 300 && b.slamIn === 2500 && b.summonIn === 3500 && b.minions === 0 && b.maxMinions === 3, JSON.stringify(b));
  check('…and on the bots: kind 3 with his id', await waitFor(() => A.king()?.[0] === b.id, 2000));
  const k0 = A.king();
  const t0 = Date.now();
  await sleep(800);
  check('he rises: still where he appeared after 0.8 s', !!A.king() && Math.hypot(A.king()[1] - k0[1], A.king()[2] - k0[2]) < 0.05 && A.king()[4] === 0);

  head('over the wire: his Ground Slam');
  // 1. Standing in the ring, on the ground: hit.
  const s1 = await untilSlam(A);
  check('marked: a 6 m ring at his feet, landing within 1.5 s', !!s1 && s1.slam[2] === 6 && s1.slam[3] <= 1500 && s1.slam[3] > 900 && Math.hypot(s1.slam[0] - A.king()[1], s1.slam[1] - A.king()[2]) < 0.6, JSON.stringify(s1));
  const kAt = A.king() && [A.king()[1], A.king()[2]];
  const hp1 = A.hp;
  const landed1 = await slamLanded(A, s1?.slams ?? 0);
  await sleep(150);
  const h1 = bossHits(A, s1?.at ?? 0).find((h) => h.before - h.m[1] === 20);
  check('he stood still through the wind-up', !!kAt && Math.hypot(A.king()[1] - kAt[0], A.king()[2] - kAt[1]) < 0.05);
  check('it landed on the player standing 4.3 m from him: −20 (the slam), credited to him', landed1 && !!h1 && h1.at - s1.at >= s1.slam[3] - 250, JSON.stringify({ hp1, hits: bossHits(A, s1?.at ?? 0).map((h) => [h.before, h.m[1], h.at - s1?.at]) }));
  // 2. A jump as it lands.
  const s2 = await untilSlam(A);
  const t2 = Date.now();
  const jumpAt = s2 ? s2.at + s2.slam[3] - 300 : 0;
  while (s2 && Date.now() < s2.at + s2.slam[3] + 450) {
    const y = Date.now() >= jumpAt ? 1.15 : 0.12;
    A.at(A.pos.x, y, A.pos.z);
    await sleep(40);
  }
  A.at(A.pos.x, 0.12, A.pos.z);
  const landed2 = await slamLanded(A, s2?.slams ?? 0);
  await sleep(150);
  check('the second, at least 4.5 s after the first: the player jumps as it lands, and is not hit', !!s2 && landed2 && s2.at - s1.at >= 4500 && bossHits(A, t2).filter((h) => h.before - h.m[1] === 20).length === 0, JSON.stringify(bossHits(A, t2).map((h) => [h.before, h.m[1]])));
  // 3. Out of the ring before it lands.
  const s3 = await untilSlam(A);
  const t3 = Date.now();
  const out = s3 && standOff(A, s3.slam[0], s3.slam[1], 8.5);
  if (out) A.at(out.x, 0.12, out.z);
  const landed3 = await slamLanded(A, s3?.slams ?? 0);
  await sleep(150);
  check('the third: the player steps out of the ring (8.5 m), and is not hit', !!s3 && !!out && landed3 && bossHits(A, t3).filter((h) => h.before - h.m[1] === 20).length === 0);

  head('over the wire: a solo pause holds the fight');
  const s4 = await untilSlam(A);
  await sleep(300);
  const p = await A.req('game:pause', true);
  const frozen = A.st.boss;
  const t4 = Date.now();
  await sleep(2500);
  check('paused while a slam winds up: nothing lands for 2.5 s; the state shows its time left frozen', p.ok && !!s4 && A.st.paused === true && A.st.boss.slams === s4.slams && A.st.boss.slam?.[3] === frozen.slam?.[3] && bossHits(A, t4).length === 0, JSON.stringify({ p, slam: A.st.boss.slam, frozen: frozen.slam }));
  const r = await A.req('game:pause', false);
  const t5 = Date.now();
  const landed4 = await slamLanded(A, s4?.slams ?? 0);
  check('resumed: it lands after the time it had left (not at once, not lost)', r.ok && landed4 && Date.now() - t5 >= (frozen.slam?.[3] ?? 0) - 300, `${Date.now() - t5} ms vs ${frozen.slam?.[3]}`);

  head('over the wire: his Zombie Summon');
  check('he has summoned (2 at a time, at most 5 in all), and the wave counts them: its goal grew from 3', A.st.boss.summons >= 1 && A.st.goal > 3 && A.st.goal <= 3 + 5 && A.st.goal - 3 <= A.st.boss.summons * 2, JSON.stringify({ goal: A.st.goal, b: A.st.boss }));
  const risen = A.seen.filter((s) => s.at > t0 && s.w[7] !== BOSS_WIRE && s.bossAt);
  const placed = risen.map((s) => Math.hypot(s.w[1] - s.bossAt[1], s.w[2] - s.bossAt[2]));
  info(`summoned zombies first seen ${placed.map((d) => d.toFixed(1)).join(', ')} m from him; ${A.st.boss.summons} summons; goal ${A.st.goal}; most bots seen at once ${A.maxBots}`);
  check('they appear 2.5–5.5 m from him (within the summon ring)', placed.length >= 1 && placed.every((d) => d >= 2 && d <= 6.2));
  check('the population limit holds: never more than 4 in play (his King, his escorts and his summons together)', A.maxBots <= 4);

  head('over the wire: Frost Touch, Rage, and his fall');
  const tf = Date.now();
  await fight(A, () => A.zhits.some((h) => h.at >= tf && h.m[0] === b.id), 20000, 'king');
  const fh = A.zhits.find((h) => h.at >= tf && h.m[0] === b.id);
  check('a hit on him: his health goes down by 25 (no Power Surge), the bar\'s maximum is his', !!fh && fh.m[2] === 300 && fh.m[1] <= 275);
  check(fr === 'frost-touch' ? 'Frost Touch slows him too (the hit says so; half as strong and long on a boss)' : 'Frost Touch was not offered (skipped)', fr !== 'frost-touch' || fh?.m[6] === 1);
  await fight(A, () => (A.st.boss?.rage === 1), 40000, 'king');
  const hpAtRage = A.zhits.filter((h) => h.m[0] === b.id).at(-1)?.m[1];
  check('below 30% (90 HP) he flies into a rage (the state says so)', A.st.boss?.rage === 1 && hpAtRage < 90, String(hpAtRage));
  await fight(A, () => !!A.st.boss?.down || waveOver(A, 2)(), 40000, 'king');
  const dn = A.states.find((s) => s.m.boss?.down === 1)?.m;
  check('he falls: the state says how long he lasted; his bar stays until the wave is over', !!dn && dn.boss.ms > 3000 && dn.boss.hp === 0, JSON.stringify(dn?.boss));
  check('the wave goes on while his zombies are left (it ends only when they are down too)', !!dn && dn.phase === 'wave' && dn.goal - dn.defeated > 0, JSON.stringify(dn && { goal: dn.goal, defeated: dn.defeated }));
  await fight(A, waveOver(A, 2), 40000, 'nearest');
  check('then the intermission, without a boss', await inBreak(A, 2) && !A.st.boss && A.st.defeated === A.st.goal);
  if (A.up?.offer) await A.req('upgrade:pick', [2, A.up.offer.cards[0]]);

  head('over the wire: the next boss wave, the results, the rematch');
  await inWave(A, 3);
  check('wave 3 is an ordinary wave', !A.st.boss && !A.king());
  await fight(A, waveOver(A, 3));
  await inBreak(A, 3);
  check('wave 4: the 2nd King, stronger (375 HP)', await inWave(A, 4) && A.st.boss?.appearance === 2 && A.st.boss.max === 375 && A.st.boss.slams === 0 && A.st.boss.summons === 0, JSON.stringify(A.st.boss));
  await A.req('round:end');
  const res = await waitFor(() => A.room.round?.survival?.result === 'ended', 6000) ? A.room.round.survival : null;
  check('the results record the bosses: 2 met, 1 defeated, his time', !!res && res.bosses?.met === 2 && res.bosses.defeated === 1 && res.bosses.fastestMs === dn?.boss.ms, JSON.stringify(res));
  const again = await A.req('round:rematch');
  check('Play Again: wave 1, no boss on the page or the bots', again.ok && await waitFor(() => A.inits >= 2 && A.st?.wave === 1 && A.st.phase === 'wave', 15000) && !A.st.boss && !A.king());
  await fight(A, waveOver(A, 1));
  await inBreak(A, 1);
  check('…and wave 2 brings a fresh 1st King (300 HP, nothing used up)', await inWave(A, 2) && A.st.boss?.appearance === 1 && A.st.boss.max === 300 && A.st.boss.hp === 300 && A.st.boss.slams === 0 && A.st.boss.summons === 0, JSON.stringify(A.st.boss));
  await A.req('round:end');
  const res2 = await waitFor(() => A.room.round?.survival?.result === 'ended', 6000) ? A.room.round.survival : null;
  check('…whose results count only its own boss (1 met, 0 defeated)', !!res2 && res2.bosses?.met === 1 && res2.bosses.defeated === 0, JSON.stringify(res2?.bosses));
  await A.req('room:end');
  A.s.disconnect();
}

async function duo() {
  head('over the wire: two players and the King');
  const P = await open('Pia');
  const Q = await open('Quin');
  check('a two-player match starts', await startMatch(P, [Q]));
  await Promise.all([fight(P, waveOver(P, 1)), fight(Q, waveOver(Q, 1))]);
  await inBreak(P, 1);
  check('wave 2: two players face a King with 405 HP (300 × 1.35) and 2 escorts', await inWave(P, 2) && await inWave(Q, 2) && P.st.boss?.max === 405 && P.st.goal === 3, JSON.stringify(P.st.boss));
  const same = (s) => JSON.stringify([s.wave, s.goal, s.defeated, s.boss?.id, s.boss?.max, s.boss?.slams, s.boss?.summons, s.boss?.rage]);
  // P provokes a slam; both pages see the same.
  const s1 = await untilSlam(P);
  check('a slam marked for one is marked for both (same ring, same state)', !!s1 && await waitFor(() => Q.st.n === P.st.n && same(Q.st) === same(P.st) && JSON.stringify(Q.st.boss.slam?.slice(0, 3)) === JSON.stringify(P.st.boss.slam?.slice(0, 3)), 3000), `${same(P.st)} | ${same(Q.st)}`);
  await fight(P, () => P.zhits.filter((h) => h.m[0] === P.st.boss?.id).length >= 3, 20000, 'king');
  const hpP = P.zhits.filter((h) => h.m[0] === P.st.boss.id).at(-1)?.m[1];
  check('hits on him reach both pages (the same health)', await waitFor(() => Q.zhits.filter((h) => h.m[0] === P.st.boss.id).at(-1)?.m[1] === hpP, 3000), String(hpP));
  // Q drops and comes back mid-fight.
  const id = P.st.boss.id;
  Q.s.disconnect();
  await sleep(500);
  const Q2 = await open('Quin', Q.session);
  check('Q reconnects mid-fight: world:init has the King (same id, his health now) and the King among the bots', await waitFor(() => Q2.inits >= 1 && Q2.st?.boss?.id === id, 8000) && Q2.st.boss.hp <= hpP && Q2.st.boss.max === 405 && !!Q2.king(), JSON.stringify(Q2.st?.boss));
  const n0 = P.st.boss.slams + P.st.boss.summons;
  check('the fight goes on for both (his abilities keep coming)', await waitFor(() => P.st.boss && P.st.boss.slams + P.st.boss.summons > n0, 12000) && await waitFor(() => same(Q2.st) === same(P.st), 3000));
  check('their pause menus do not pause it (not solo)', (await P.req('game:pause', true)).code === 'not-solo');
  await P.req('round:end');
  const r = await waitFor(() => P.room.round?.survival?.result === 'ended', 6000) ? P.room.round.survival : null;
  check('ended by the host: 1 King met, not defeated', !!r && r.bosses?.met === 1 && r.bosses.defeated === 0, JSON.stringify(r));
  await P.req('room:end');
  P.s.disconnect(); Q2.s.disconnect();
}

// --- Run -----------------------------------------------------------------------------------------------------------------------
try {
  rules();
  headless();
  if (!noServer) {
    await solo();
    await duo();
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
} finally {
  for (const c of all) c.s.disconnect();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll boss wave checks passed');
process.exit(failed ? 1 : 0);
