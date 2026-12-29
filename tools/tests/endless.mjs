// Phase 3.19.8 regression: Endless Survival. Three parts:
//   1. rules: waves 1–5 untouched, the endless growth after them (zombies, health, damage, speed) and its limits, at any wave
//      number (overflow, NaN, bad tuning), milestones, upgrade exhaustion (fewer cards, then none), the pick payload, the HUD's
//      texts and the personal bests kept on the device;
//   2. headless (no server): the director playing waves 1–60 for 1, 2, 4 and 16 players (sizes, kinds, every zombie's stats,
//      at most 24 in play with the rest queued, never a victory), wave numbers up to 2^53, 500 waves in a row (time and memory),
//      the measured speed of a capped Runner, the time in play leaving out a pause, and the result of a lost match;
//   3. over the wire (raw Socket.IO clients): a solo match well past wave 5 with growing, stronger waves (health, damage and
//      speed as measured), queued zombies counted as remaining, upgrades until every one is maxed (fewer cards, an automatic
//      pick, then no cards and no deadlock); a lost match (results, time in play without the pause, the upgrades taken) and its
//      rematch reset; two players kept in step, one reconnecting, the host ending the match.
//
//   node --disable-warning=ExperimentalWarning tools/tests/endless.mjs [serverUrl=http://localhost:3366/] [--no-server] [--part rules|long|lost|duo]
//   (the parts can run side by side, on one server; all of them one after the other take almost five minutes)
//
// Server for part 3 (one-hit zombies that grow fast: endless from wave 3, every factor capped low so the caps are reached):
//   PORT=3366 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"playerHealth":30,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":10,"maxActive":2,"endless":{"after":2,"zombiesPerWave":0.5,"healthPerWave":0.5,"damagePerWave":0.5,"speedPerWave":0.05,"maxHealthFactor":2,"maxDamageFactor":3,"maxSpeedFactor":1.1},"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
//   node server/index.ts
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { io } from 'socket.io-client';
import {
  SURVIVAL, ZOMBIE_KINDS, bossEscorts, endlessStep, isBossWave, isMilestone, kindIndex, waveKinds, wavePower, withTuning, zombieHealthFor, zombieTypeAt, zombiesForWave,
} from '../../shared/survival.ts';
import { BOT_TUNING, BotState } from '../../shared/bots.ts';
import { botSpeedFactor } from '../../shared/abilities.ts';
import { DEFAULT_WEAPON } from '../../shared/weapons.ts';
import { UPGRADES, UPGRADE_DEFS, UPGRADE_IDS as ALL_UPGRADES, allMaxed, fitsWeapon, availableUpgrades, damageTaken, parsePick, rollOffer, upgradeMods } from '../../shared/upgrades.ts';
import { SPAWN_POINTS } from '../../shared/protocol.ts';
import { lineClear, room, walkable } from '../../server/navigation.ts';
import { BotManager } from '../../server/bots.ts';
import { SurvivalDirector } from '../../server/survival.ts';
import { RECORDS_KEY, loadBest, recordRun } from '../../src/ui/survivalRecords.ts';
import { playedClock, powerText } from '../../src/ui/SurvivalHud.ts';

/** What this suite's player (the Energy Pulse) can get: the general upgrades and that weapon's own (Phase 3.21.9). */
const UPGRADE_IDS = ALL_UPGRADES.filter((id) => fitsWeapon(id, DEFAULT_WEAPON));

const args = process.argv.slice(2);
const server = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3366/').replace(/\/?$/, '/');
const noServer = args.includes('--no-server');
const part = args.includes('--part') ? args[args.indexOf('--part') + 1] : null;
const Z = SURVIVAL.zombieTypes;
const E = SURVIVAL.endless;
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
/** A full garbage collection (for the heap check), without needing --expose-gc on the command line. */
const gc = (() => { if (global.gc) return global.gc; setFlagsFromString('--expose-gc'); return runInNewContext('gc'); })();
const finite = (...v) => v.every((x) => typeof x === 'number' && Number.isFinite(x));

// --- 1. Rules --------------------------------------------------------------------------------------------------------------
function rules() {
  head('rules: waves 1–5 are untouched');
  check('solo waves 6, 9, 12, 15, 18 with the Phase 3.19.7 mix', [1, 2, 3, 4, 5].map((w) => zombiesForWave(w, 1)).join() === '6,9,12,15,18'
    && [1, 2, 3, 4, 5].map((w) => waveKinds(w, zombiesForWave(w, 1)).join('/')).join(' ') === '6/0/0 6/3/0 7/3/2 7/5/3 8/6/4');
  check('two and four players: the same multiplayer scaling (wave 5: 27 and 45)', zombiesForWave(5, 2) === 27 && zombiesForWave(5, 4) === 45 && zombiesForWave(1, 2) === 9);
  check('no strength factor before wave 6: every type plays exactly as defined', [1, 2, 3, 4, 5].every((w) => {
    const p = wavePower(w);
    return p.health === 1 && p.damage === 1 && p.speed === 1 && endlessStep(w) === 0
      && ZOMBIE_KINDS.every((k) => JSON.stringify(zombieTypeAt(k, w)) === JSON.stringify(Z[k]) && zombieHealthFor(3, SURVIVAL, k, p.health) === zombieHealthFor(3, SURVIVAL, k));
  }));
  check('no victory any more: the tuning has no wave limit; 10 s intermission and 24 in play are kept', !('waves' in SURVIVAL) && SURVIVAL.intermissionMs === 10_000 && SURVIVAL.maxActive === 24);

  head('rules: endless growth after wave 5');
  check('configuration: +3 zombies, +5% health, +3% damage, +1% speed per wave after wave 5', E.after === 5 && E.zombiesPerWave === 3 && E.healthPerWave === 0.05 && E.damagePerWave === 0.03 && E.speedPerWave === 0.01);
  check('limits: health ×3, damage ×2, speed ×1.2 (+20%), 80 zombies per wave, 24 in play', E.maxHealthFactor === 3 && E.maxDamageFactor === 2 && E.maxSpeedFactor === 1.2 && SURVIVAL.maxWaveZombies === 80);
  const solo = [6, 7, 8, 10, 15, 20, 25, 26, 30].map((w) => zombiesForWave(w, 1));
  check('solo wave sizes grow by 3: wave 6 → 21, 7 → 24, 8 → 27, 10 → 33, 15 → 48, 20 → 63, 25 → 78, then the 80 cap', solo.join() === '21,24,27,33,48,63,78,80,80', solo.join());
  check('multiplayer scaling on top: two players wave 6 → 32 (21 × 1.5), four players wave 6 → 53, capped at 80 from wave 10', zombiesForWave(6, 2) === 32 && zombiesForWave(6, 4) === 53 && zombiesForWave(10, 4) === 80);
  const p6 = wavePower(6), p10 = wavePower(10);
  check('wave 6: zombies ×1.05 health, ×1.03 damage, ×1.01 speed; wave 10: ×1.25, ×1.15, ×1.05', near(p6.health, 1.05) && near(p6.damage, 1.03) && near(p6.speed, 1.01) && near(p10.health, 1.25) && near(p10.damage, 1.15) && near(p10.speed, 1.05), JSON.stringify([p6, p10]));
  const caps = [24, 25, 26, 38, 39, 44, 45, 46].map((w) => wavePower(w));
  check('speed reaches +20% at wave 25 and stays there; damage ×2 from wave 39; health ×3 from wave 45', near(caps[0].speed, 1.19) && caps[1].speed === 1.2 && caps[2].speed === 1.2
    && near(caps[3].damage, 1.99) && caps[4].damage === 2 && near(caps[5].health, 2.95) && caps[6].health === 3 && caps[7].health === 3, JSON.stringify(caps.map((c) => [c.health, c.damage, c.speed].map((x) => +x.toFixed(3)))));
  const t6 = Object.fromEntries(ZOMBIE_KINDS.map((k) => [k, zombieTypeAt(k, 6)]));
  check('wave 6 swipes: Normal 15 → 15 (rounded), Runner 10 → 10, Tank 30 → 31; speeds 3.717 / 5.555 / 2.525', t6.normal.damage === 15 && t6.runner.damage === 10 && t6.tank.damage === 31
    && near(t6.normal.speed, 3.68 * 1.01) && near(t6.runner.speed, 5.5 * 1.01) && near(t6.tank.speed, 2.5 * 1.01), JSON.stringify(t6));
  const top = Object.fromEntries(ZOMBIE_KINDS.map((k) => [k, { ...zombieTypeAt(k, 1000), hp: zombieHealthFor(1, SURVIVAL, k, wavePower(1000).health) }]));
  check('at the caps (wave 1000): Normal 180 HP / 30 dmg / 4.42 m/s, Runner 120 / 20 / 6.6, Tank 480 / 60 / 3.0', top.normal.hp === 180 && top.normal.damage === 30 && near(top.normal.speed, 4.416)
    && top.runner.hp === 120 && top.runner.damage === 20 && near(top.runner.speed, 6.6) && top.tank.hp === 480 && top.tank.damage === 60 && near(top.tank.speed, 3), JSON.stringify(top));
  check('the types stay distinct at every wave: the Runner fastest, the Tank toughest and hardest-hitting; cooldowns and sizes never change', [6, 20, 50, 1000].every((w) => {
    const t = Object.fromEntries(ZOMBIE_KINDS.map((k) => [k, zombieTypeAt(k, w)]));
    return t.runner.speed > t.normal.speed && t.normal.speed > t.tank.speed && t.tank.health > t.normal.health && t.tank.damage > t.normal.damage && t.normal.damage > t.runner.damage
      && ZOMBIE_KINDS.every((k) => t[k].attackCooldownMs === Z[k].attackCooldownMs && t[k].scale === Z[k].scale && t[k].health === Z[k].health);
  }));
  check('later waves keep wave 5\'s proportions (8 : 6 : 4): wave 6 is 9 + 7 + 5 = 21', waveKinds(6, 21).join() === '9,7,5' && waveKinds(30, 80).reduce((a, b) => a + b, 0) === 80);

  head('rules: any wave number is safe');
  const weird = [0, -3, 1.5, 1e6, 2 ** 31, Number.MAX_SAFE_INTEGER, 1e300, Infinity, NaN, -Infinity];
  const ok = weird.every((w) => {
    const n = zombiesForWave(w, 16), p = wavePower(w);
    return Number.isInteger(n) && n >= 1 && n <= 80 && finite(p.health, p.damage, p.speed) && p.health <= 3 && p.damage <= 2 && p.speed <= 1.2 && p.health >= 1
      && ZOMBIE_KINDS.every((k) => { const t = zombieTypeAt(k, w); return finite(t.damage, t.speed) && t.damage >= 1 && t.damage <= Z[k].damage * 2 && zombieHealthFor(16, SURVIVAL, k, p.health) < 1e5; });
  });
  check('0, negatives, fractions, 2^31, 2^53, 1e300, ±Infinity and NaN: whole sizes in 1–80, factors finite and within their limits', ok,
    weird.map((w) => `${w}:${zombiesForWave(w, 1)}`).join(' '));
  const bad = withTuning({ endless: { healthPerWave: -1, damagePerWave: NaN, speedPerWave: 1e9, maxSpeedFactor: Infinity, maxHealthFactor: -5, zombiesPerWave: -10 } });
  const pb = wavePower(50, bad);
  check('a broken endless tuning can never weaken zombies, shrink waves or give non-finite values', pb.health === 1 && pb.damage === 1 && pb.speed === 1 && zombiesForWave(50, 1, bad) === 18, JSON.stringify(pb));
  check('overrides merge per field (the rest keeps its value)', withTuning({ endless: { after: 2 } }).endless.zombiesPerWave === 3 && withTuning({ endless: { after: 2 } }).endless.after === 2);
  check('milestones every five waves cleared: 5, 10, 15, 100; not 4, 6 or 0', [5, 10, 15, 100].every((w) => isMilestone(w)) && ![0, 4, 6, 11].some((w) => isMilestone(w)) && SURVIVAL.milestoneEvery === 5);

  head('rules: upgrade exhaustion');
  const total = UPGRADE_IDS.reduce((a, id) => a + UPGRADE_DEFS[id].maxLevel, 0);
  check('levels to take: 23 general ones and the weapon\'s own (29 in all with the Energy Pulse)', total === 29, String(total));
  let levels = {};
  let rng = 7;
  const r = () => { rng = (rng * 1103515245 + 12345) >>> 0; return rng / 4294967296; };
  const sizes = [];
  let neverMaxed = true;
  for (let i = 0; i < total + 3; i++) {
    const cards = rollOffer(levels, DEFAULT_WEAPON, r, UPGRADES.offerSize);
    sizes.push(cards.length);
    if (cards.some((id) => (levels[id] ?? 0) >= UPGRADE_DEFS[id].maxLevel) || new Set(cards).size !== cards.length) neverMaxed = false;
    if (!cards.length) continue;
    const id = cards[Math.floor(r() * cards.length)];
    levels = { ...levels, [id]: (levels[id] ?? 0) + 1 };
  }
  check(`every upgrade maxed after ${total} picks (one per wave cleared, so after wave ${total})`, allMaxed(levels, DEFAULT_WEAPON) && UPGRADE_IDS.every((id) => levels[id] === UPGRADE_DEFS[id].maxLevel));
  check('offers never hold a maxed or repeated upgrade; they shrink below three cards near the end, then are empty', neverMaxed && sizes.slice(0, total).every((n) => n >= 1 && n <= 3) && sizes.slice(0, total).some((n) => n < 3) && sizes.slice(total).every((n) => n === 0), sizes.join(''));
  check('two upgrades left → exactly two cards; one left → one card', rollOffer({ ...Object.fromEntries(UPGRADE_IDS.map((id) => [id, UPGRADE_DEFS[id].maxLevel])), vitality: 2, recovery: 1 }, DEFAULT_WEAPON).length === 2
    && rollOffer({ ...Object.fromEntries(UPGRADE_IDS.map((id) => [id, UPGRADE_DEFS[id].maxLevel])), vitality: 2 }, DEFAULT_WEAPON).join() === 'vitality' && availableUpgrades(levels, DEFAULT_WEAPON).length === 0);
  check('picks name any whole wave (endless): 7, 1234567 and 2^53−1 accepted; 0, −1, 1.5, NaN, Infinity and strings refused',
    !!parsePick([7, 'vitality']) && !!parsePick([1234567, 'recovery']) && !!parsePick([Number.MAX_SAFE_INTEGER, 'vitality'])
    && [0, -1, 1.5, NaN, Infinity, '3', 2 ** 53 + 2].every((w) => parsePick([w, 'vitality']) === null));

  head('rules: the HUD\'s and results\' texts');
  check('the strength note: "+15% health · +9% damage · +3% speed"; nothing before wave 6', powerText([1.15, 1.09, 1.03]) === '+15% health · +9% damage · +3% speed' && powerText(undefined) === '' && powerText([1, 1, 1]) === '');
  check('time in play: 0:00, 9:05, 1:02:03', playedClock(0) === '0:00' && playedClock(545_999) === '9:05' && playedClock(3_723_000) === '1:02:03' && playedClock(-5) === '0:00');

  head('rules: personal bests on this device');
  const store = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const s = store();
  const first = recordRun({ wave: 7, cleared: 6, defeats: 40, activeMs: 300_000 }, 'A:1:100', s);
  check('the first match sets every best (no "new best" against nothing) and is saved', !first.hadBest && first.best.wave === 7 && first.best.matches === 1 && JSON.parse(s.m.get(RECORDS_KEY)).wave === 7);
  const again = recordRun({ wave: 7, cleared: 6, defeats: 40, activeMs: 300_000 }, 'A:1:100', s);
  check('the same match again (a reload into its results) changes nothing', again.improved.length === 0 && again.best.matches === 1);
  const worse = recordRun({ wave: 5, cleared: 4, defeats: 55, activeMs: 100_000 }, 'A:2:200', s);
  check('a later match raises only the bests it beat (here: zombies), each kept on its own', worse.improved.join() === 'defeats' && worse.best.wave === 7 && worse.best.defeats === 55 && worse.best.matches === 2);
  const better = recordRun({ wave: 12, cleared: 11, defeats: 90, activeMs: 900_000 }, 'B:1:300', s);
  check('a better match: new bests for wave, waves completed, zombies and time', better.improved.join() === 'wave,cleared,defeats,activeMs' && loadBest(s).wave === 12);
  s.m.set(RECORDS_KEY, '{"wave":"lots","cleared":-4,"defeats":1e99,"matches":2}');
  const odd = loadBest(s);
  check('stored values that make no sense are read safely (0, or capped)', odd && odd.wave === 0 && odd.cleared === 0 && odd.defeats === 1e9);
  s.m.set(RECORDS_KEY, '{broken');
  check('unreadable storage: no bests, and recording starts afresh', loadBest(s) === null && !recordRun({ wave: 3, cleared: 2, defeats: 5, activeMs: 1 }, 'C:1:1', s).hadBest);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  check('blocked storage (privacy settings): no error, the match still shows its numbers', recordRun({ wave: 3, cleared: 2, defeats: 5, activeMs: 1 }, 'D', blocked).best.wave === 3 && loadBest(blocked) === null && recordRun({ wave: 3, cleared: 2, defeats: 5, activeMs: 1 }, 'D', null).best.wave === 3);
}

// --- 2. Headless: the director ------------------------------------------------------------------------------------------
const realNow = performance.now.bind(performance);
const realDate = Date.now;
let clock = 1_000_000;
function fakeClock() { performance.now = () => clock; Date.now = () => clock; }
function realClock() { performance.now = realNow; Date.now = realDate; }
const botHost = (player) => {
  const w = { player, tags: [] };
  w.host = {
    targets: (out) => { if (!w.player) return 0; out[0] = w.player; return 1; },
    tag: (bot) => w.tags.push({ at: clock, damage: bot.damage }),
    send: () => {},
    hunt: true,
    speedFactor: botSpeedFactor(true),
  };
  return w;
};
/** A director whose own timer is off (the test defeats every zombie itself), with `players` players and its sent states. */
function director(players, tuning = {}, seed = 5) {
  const m = new BotManager(botHost(null).host, SURVIVAL.maxActive, seed, SPAWN_POINTS, true);
  const ps = Array.from({ length: players }, (_, i) => ({ id: i + 1, x: SPAWN_POINTS[i % SPAWN_POINTS.length].x, y: 0.1, z: SPAWN_POINTS[i % SPAWN_POINTS.length].z, alive: true }));
  const sent = [], ends = [];
  const host = { eachPlayer: (fn) => ps.forEach(fn), intermission() {}, send: (s) => sent.push(s), end: (r) => ends.push(r) };
  const d = new SurvivalDirector(host, m, seed * 31, { events: { chance: 0 }, ...tuning });
  const spawned = [];
  const activate = m.activate.bind(m);
  m.activate = (n, avoid, clear, specs, ids) => {
    const before = new Set(m.bots.filter((b) => b.state !== BotState.Inactive).map((b) => b.id));
    const r = activate(n, avoid, clear, specs, ids);
    for (const b of m.describe()) if (b.state !== BotState.Inactive && !before.has(b.id)) spawned.push(b);
    return r;
  };
  return { m, d, ps, sent, ends, spawned };
}
/** Defeats the current wave's zombies one by one (as the world does); returns the most in play at once and the queue seen. */
function clearWave(m, d) {
  let maxActive = 0, maxQueued = 0, guard = 0;
  while (d.phase === 'wave' && guard++ < 1000) {
    maxActive = Math.max(maxActive, m.active);
    maxQueued = Math.max(maxQueued, d.goal - d.spawned);
    const b = m.bots.find((x) => x.state !== BotState.Inactive);
    if (!b) break;
    m.deactivate(b.id);
    d.zombieDefeated(b.id);
  }
  return { maxActive, maxQueued };
}

function directorRuns() {
  head('headless: waves 1–60, solo and cooperative');
  for (const players of [1, 2, 4, 16]) {
    const { m, d, spawned, ends } = director(players, {}, 11 + players);
    d.start(); d.stop();
    let sizes = true, kinds = true, stats = true, cap = true, queued = false, phases = true, power = true;
    const line = [];
    for (let wave = 1; wave <= 60; wave++) {
      if (wave > 1) { spawned.length = 0; d.beginWave(wave); } // wave 1 came with start()
      const st = d.state();
      // Phase 3.19.9: every 5th wave is a boss wave (the King and fewer zombies: tools/tests/boss.mjs checks it in full).
      const boss = isBossWave(wave);
      const goal = boss ? bossEscorts(wave, players) + 1 : zombiesForWave(wave, players);
      if (st.goal !== goal || goal > SURVIVAL.maxWaveZombies || boss !== !!st.boss) sizes = false;
      if (st.mix.join() !== waveKinds(wave, boss ? goal - 1 : goal).join()) kinds = false;
      const p = wavePower(wave);
      if (wave <= 5 ? st.power !== undefined : st.power?.join() !== [p.health, p.damage, p.speed].join()) power = false;
      const { maxActive, maxQueued } = clearWave(m, d);
      if (maxActive > SURVIVAL.maxActive) cap = false;
      if (maxQueued > 0 && goal > SURVIVAL.maxActive) queued = true;
      if (d.phase !== 'intermission' || d.cleared !== wave || ends.length) phases = false;
      for (const b of spawned) {
        if (b.kind >= 3) continue; // the boss (his own numbers)
        const k = ZOMBIE_KINDS[b.kind], t = zombieTypeAt(k, wave);
        if (b.maxHp !== zombieHealthFor(players, SURVIVAL, k, p.health) || !near(b.pursue, t.speed) || b.damage !== t.damage || b.cooldownMs !== Z[k].attackCooldownMs || b.scale !== Z[k].scale) stats = false;
      }
      if (spawned.length !== goal) sizes = false;
      if ([1, 5, 6, 10, 25, 45, 60].includes(wave)) line.push(`w${wave}:${goal}=${st.mix.join('/')}`);
    }
    check(`${players} player(s): every wave has its size and kinds (scaled for ${players}, at most 80; a boss wave: the King and fewer)`, sizes && kinds, line.join(' '));
    check(`${players} player(s): each zombie comes with its type's health, damage and speed for that wave; cooldown and size unchanged`, stats);
    check(`${players} player(s): never more than 24 in play; the rest wait in the queue and come as zombies fall`, cap && (players === 1 ? true : queued));
    check(`${players} player(s): every wave cleared leads to an intermission (no victory), counted as completed`, phases);
    check(`${players} player(s): the state carries the strength factors from wave 6 only`, power);
    m.dispose();
  }

  head('headless: huge wave numbers, and 500 waves in a row');
  {
    const { m, d, spawned } = director(16, {}, 3);
    d.start(); d.stop();
    const rows = [];
    let ok = true;
    for (const wave of [101, 1001, 1e6 + 1, 2 ** 31, Number.MAX_SAFE_INTEGER]) { // ordinary waves (huge boss waves: boss.mjs)
      spawned.length = 0;
      const t0 = realNow();
      d.beginWave(wave);
      const st = d.state();
      const { maxActive } = clearWave(m, d);
      const ms = realNow() - t0;
      const json = JSON.stringify(st);
      const fin = spawned.every((b) => finite(b.maxHp, b.pursue, b.damage, b.wander) && b.pursue <= Z.runner.speed * 1.2 + 1e-9 && b.maxHp <= 480 * (1 + 0.1 * 15) + 1);
      if (st.goal !== 80 || spawned.length !== 80 || maxActive > 24 || !fin || json.length > 300 || ms > 250 || d.cleared < 1) ok = false;
      rows.push(`${wave}: ${st.goal} zombies, ${json.length} B state, ${ms.toFixed(1)} ms`);
    }
    check('waves 101 to 2^53−1 with 16 players: 80 zombies (24 in play at most), finite capped stats, a small state, quick to set up', ok, rows.join(' | '));
    m.dispose();
  }
  {
    const { m, d, sent, spawned } = director(4, {}, 9);
    d.start(); d.stop();
    clearWave(m, d);
    const pool = m.bots.length;
    gc();
    const heap0 = process.memoryUsage().heapUsed;
    const t0 = realNow();
    let spawnedTotal = 0;
    for (let wave = 2; wave <= 501; wave++) {
      d.beginWave(wave);
      spawnedTotal += d.goal;
      clearWave(m, d);
      sent.length = 0; spawned.length = 0; // the test's own logs (not the director's)
    }
    const ms = realNow() - t0;
    gc();
    const grow = (process.memoryUsage().heapUsed - heap0) / 1048576;
    info(`500 waves (4 players, ${spawnedTotal} zombies): ${ms.toFixed(0)} ms, ${(ms / 500).toFixed(2)} ms per wave, heap ${grow >= 0 ? '+' : ''}${grow.toFixed(1)} MB, bot pool ${pool} → ${m.bots.length}`);
    check('500 waves in a row: the zombie pool never grows, nothing piles up (heap under 4 MB), and a wave costs a few ms at most', m.bots.length === pool && d.cleared === 501 && grow < 4 && ms / 500 < 20 && d.stats.defeated === spawnedTotal + zombiesForWave(1, 4), `cleared ${d.cleared}, defeated ${d.stats.defeated}`);
    m.dispose();
  }

  head('headless: a capped Runner on an open street');
  fakeClock();
  try {
    let seed = 4242;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    let a = null, b = null;
    for (let i = 0; i < 20000 && !a; i++) {
      const x = (rnd() * 2 - 1) * 75, z = (rnd() * 2 - 1) * 75, ang = rnd() * Math.PI * 2;
      const bx = x + Math.sin(ang) * 34, bz = z + Math.cos(ang) * 34;
      if (walkable(x, z) && room(x, z) >= 3 && walkable(bx, bz) && room(bx, bz) >= 3 && lineClear(x, z, bx, bz)) {
        let open = true;
        for (let k = 1; k < 20 && open; k++) if (room(x + (bx - x) * k / 20, z + (bz - z) * k / 20) < 2) open = false;
        if (open) { a = { x, z }; b = { x: bx, z: bz }; }
      }
    }
    const speeds = {};
    for (const wave of [5, 15, 25, 200]) {
      const w = botHost({ info: { id: 1, x: b.x, y: 0.1, z: b.z } });
      const m = new BotManager(w.host, 1, 5, [], true);
      const t = zombieTypeAt('runner', wave);
      m.activate(1, [], 0, [{ kind: kindIndex('runner'), health: 40, speed: t.speed, damage: t.damage, cooldownMs: t.attackCooldownMs, scale: t.scale }]);
      const bot = m.bots[0];
      bot.x = a.x; bot.z = a.z;
      let max = 0;
      for (let k = 0; k < 30; k++) { clock += BOT_TUNING.tickMs; m.run(); max = Math.max(max, bot.speed); }
      speeds[wave] = +max.toFixed(3);
      m.dispose();
    }
    info(`Runner top speeds by wave (m/s): ${JSON.stringify(speeds)}`);
    check('the Runner really runs 5.5 m/s in wave 5, 5.5 × 1.1 in wave 15, and 6.6 (+20%, the cap) in waves 25 and 200', near(speeds[5], 5.5, 0.01) && near(speeds[15], 6.05, 0.01) && near(speeds[25], 6.6, 0.01) && near(speeds[200], 6.6, 0.01));
  } finally { realClock(); }

  head('headless: time in play and the result of a lost match');
  fakeClock();
  try {
    const { m, d, ps, ends } = director(1, {}, 21);
    d.start();
    clock += 10_000;
    check('paused (solo pause)', d.pause() === true);
    clock += 60_000;
    d.resume();
    clock += 5_000;
    check('time in play leaves out the pause: 10 s + 5 s = 15 s (75 s went by)', d.activeMs === 15_000, String(d.activeMs));
    clearWave(m, d);
    d.beginWave(2);
    clock += 2_000;
    ps[0].alive = false;
    d.changed(); // every player down: the match is over
    clock += 30_000; // the results screen: no longer time in play
    const r = ends[0];
    check('every player down: one result, `defeat`, wave 2 reached, 1 wave completed, 6 zombies, 17 s in play', ends.length === 1 && r.result === 'defeat' && r.wave === 2 && r.cleared === 1 && r.defeated === 6 && r.activeMs === 17_000 && d.over, JSON.stringify(r));
    check('…and the clock stopped with the match (the host-ended result reads the same time)', d.activeMs === 17_000 && d.result('ended').activeMs === 17_000 && !('waves' in r));
    d.dispose(); m.dispose();
  } finally { realClock(); }
}

// --- 3. Over the wire -------------------------------------------------------------------------------------------------------
const TUNING = {
  events: { chance: 0 }, intermissionMs: 1500, playerHealth: 30, soloZombies: [1, 1, 1, 1, 1], waveMix: [[1, 0, 0]], zombieTypes: { normal: { health: 10, damage: 1 } },
  zombieClearOfPlayers: 10, maxActive: 2,
  endless: { after: 2, zombiesPerWave: 0.5, healthPerWave: 0.5, damagePerWave: 0.5, speedPerWave: 0.05, maxHealthFactor: 2, maxDamageFactor: 3, maxSpeedFactor: 1.1 },
  healthRespawnMinMs: 1500, healthRespawnMaxMs: 2000,
};
const T = withTuning(TUNING);
// v0.4.2: wave 5 is a Zombie King wave (the King and his escorts), so a wave's size is not always zombiesForWave
const waveGoal = (w, players, tun) => (isBossWave(w, tun) ? bossEscorts(w, players, tun) + 1 : zombiesForWave(w, players, tun));
const rand = () => Math.random().toString(36).slice(2, 10);
const all = [];
const open = (name, session = 'en' + rand()) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session } });
  const c = { s, name, session, room: null, init: null, inits: 0, st: null, states: [], bots: new Map(), speeds: [], health: [], zhits: [], up: null, ups: [], hp: null, seq: 1, swingN: 1, pos: { x: 0, y: 0.12, z: 0 } };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => {
    c.init = m; c.inits++; c.st = m.survival ?? null; c.bots.clear(); c.up = m.upgrades ?? null;
    if (m.survival) c.states.push({ m: m.survival, at: Date.now() });
    c.hp = typeof m.you.hp === 'number' ? m.you.hp : null;
    for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w);
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { c.states.push({ m, at: Date.now() }); if (!c.st || m.n > c.st.n) c.st = m; });
  s.on('upgrade:state', (m) => { c.ups.push({ m, at: Date.now() }); if (!c.up || m.n > c.up.n) c.up = m; });
  s.on('bots:state', (m) => {
    if (m.full) c.bots.clear();
    for (const w of m.bots) {
      if (w[5] === BotState.Inactive) { c.bots.delete(w[0]); continue; }
      c.bots.set(w[0], w);
      c.speeds.push({ at: Date.now(), v: w[4], wave: c.st?.wave ?? 0 });
    }
    if (c.speeds.length > 20000) c.speeds.splice(0, 10000);
  });
  s.on('player:health', (m) => { if (m[0] === c.init?.you.id) { c.health.push({ m, at: Date.now(), before: c.hp }); c.hp = m[1]; } });
  s.on('zombie:hit', (m) => c.zhits.push({ m, at: Date.now(), wave: c.st?.wave ?? 0 }));
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.at = (x, y, z, yaw = 0) => { c.pos = { x, y, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
  c.id = () => c.init?.you.id;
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

/** A spot `dist` m from the zombie `w`, on walkable ground in a clear line to it, away from its mates. */
function standOff(c, w, dist) {
  const others = [...c.bots.values()].filter((o) => o[0] !== w[0]);
  let bestS = null, bestScore = -Infinity;
  for (let k = 0; k < 64; k++) {
    const a = (k / 16) * Math.PI * 2;
    const r = dist * [1, 1.4, 0.7, 0.45][k >> 4];
    const x = w[1] + Math.sin(a) * r, z = w[2] + Math.cos(a) * r;
    if (!walkable(x, z) || !lineClear(x, z, w[1], w[2])) continue;
    const score = Math.min(99, ...others.map((o) => Math.hypot(o[1] - x, o[2] - z)));
    if (score > bestScore) { bestScore = score; bestS = { x, z }; }
  }
  return bestS ?? { x: w[1] + 1.1, z: w[2] };
}
/** Attacks the nearest zombie from a few metres away until `done()`. */
async function fight(c, done, ms = 45000) {
  const end = Date.now() + ms;
  while (Date.now() < end && !done()) {
    if (c.st?.phase !== 'wave' || c.hp === 0) { await sleep(60); continue; }
    const list = [...c.bots.values()];
    if (!list.length) { await sleep(50); continue; }
    let best = list[0], bestD = Infinity;
    for (const w of list) { const d = Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z); if (d < bestD) { best = w; bestD = d; } }
    const s = standOff(c, best, 4.2);
    c.at(s.x, 0.12, s.z, Math.atan2(best[1] - s.x, best[2] - s.z));
    c.s.emit('player:swing', [c.swingN++, 9]);
    await sleep(380);
  }
  return done();
}
const waveOver = (c, w) => () => c.st?.wave !== w || c.st?.phase !== 'wave';
const inWave = (c, w, ms = 15000) => waitFor(() => c.st?.wave === w && c.st.phase === 'wave', ms);
const inBreak = (c, w, ms = 8000) => waitFor(() => c.st?.wave === w && c.st.phase === 'intermission', ms);
const offerFor = (c, w, ms = 1200) => waitFor(() => c.up?.offer?.wave === w, ms);
/** Lets the nearest zombie land one swipe (the player stands right on it); returns [hp before, hp after] of that hit. */
async function takeHit(c, ms = 15000) {
  const n = c.health.filter((h) => h.m[3] === 'hit').length;
  const end = Date.now() + ms;
  while (Date.now() < end && c.health.filter((h) => h.m[3] === 'hit').length === n) {
    const w = [...c.bots.values()][0];
    if (w) c.at(w[1] + 0.6, 0.12, w[2]);
    await sleep(200);
  }
  const h = c.health.filter((x) => x.m[3] === 'hit')[n];
  return h ? [h.before, h.m[1]] : null;
}
/** The upgrade to take from `cards`: health and toughness first (the solo run must not be lost by accident). */
const PREFER = ['vitality', 'resistance', 'regeneration', 'recovery', 'power-surge', 'quick-pulse', 'fast-feet', 'long-reach', 'frost-touch'];
const rank = (id) => (PREFER.includes(id) ? PREFER.indexOf(id) : PREFER.length); // the weapon's own (Phase 3.21.9) last
const preferred = (cards) => [...cards].sort((a, b) => rank(a) - rank(b))[0];
const TOUGH = ['vitality', 'resistance', 'regeneration', 'recovery'];

async function longRun() {
  head('over the wire: a solo match far past wave 5, until every upgrade is maxed');
  const A = await open('Endless');
  check('a solo match starts at wave 1 (one zombie, no strength factor)', await startMatch(A) && A.st.goal === 1 && A.st.power === undefined && !('waves' in A.st), JSON.stringify(A.st));
  const total = UPGRADE_IDS.reduce((a, id) => a + UPGRADE_DEFS[id].maxLevel, 0);
  let sizes = true, powers = true, offersOk = true, picksOk = true, noVictory = true, hpOk = true, queuedOk = false, autoOk = false, noOfferOk = false, refusals = '';
  const cardCounts = [];
  let bossesMet = 0;
  const lastWave = total + 2; // 29 picks, then waves with nothing left to offer
  for (let w = 1; w <= lastWave; w++) {
    if (!(await inWave(A, w))) { check(`wave ${w} begins`, false, JSON.stringify(A.st)); break; }
    const st = A.st;
    const p = wavePower(w, T);
    // Boss waves (Phase 3.19.9): every 5th wave (5, 10, 15, 20, 25) brings the King and fewer escorts.
    const bossWave = isBossWave(w, T);
    if (st.goal !== (bossWave ? bossEscorts(w, 1, T) + 1 : zombiesForWave(w, 1, T)) || bossWave !== !!st.boss) sizes = false;
    const kingId = st.boss?.id;
    if (bossWave) bossesMet++;
    if (w <= T.endless.after ? st.power !== undefined : st.power?.join() !== [p.health, p.damage, p.speed].join()) powers = false;
    if (w === 8) queuedOk = st.goal === 4 && st.goal - st.defeated === 4 && st.zombies <= T.maxActive; // 4 to defeat, 2 in play, 2 waiting
    if (w === 2 || w === 5) { // let them come at us for a moment: their chase speed
      const t0 = Date.now();
      await sleep(2600);
      const top = Math.max(0, ...A.speeds.filter((s) => s.at >= t0 && s.wave === w).map((s) => s.v));
      const want = 3.68 * p.speed;
      info(`wave ${w}: zombies chase at up to ${top} m/s (expected ${want.toFixed(3)})`);
      check(`wave ${w}: the zombies' measured chase speed is ${want.toFixed(2)} m/s (×${p.speed})`, top > want - 0.12 && top <= want + 0.05, String(top));
    }
    if (w === 7) { // a hit, with the wave's damage (1 × 3, the capped factor) less our Resistance
      const hit = await takeHit(A);
      const want = damageTaken(Math.round(1 * p.damage), upgradeMods(A.up.levels));
      check(`wave 7: a swipe takes ${want} (base 1 × ${p.damage}, then Resistance ${upgradeMods(A.up.levels).resistance})`, !!hit && hit[0] - hit[1] === Math.min(hit[0], want), JSON.stringify(hit));
    }
    await fight(A, waveOver(A, w));
    const maxes = [...new Set(A.zhits.filter((h) => h.wave === w && h.m[3] === A.id() && h.m[0] !== kingId).map((h) => h.m[2]))];
    const wantHp = zombieHealthFor(1, T, 'normal', p.health);
    if (maxes.length !== 1 || maxes[0] !== wantHp) { hpOk = false; info(`wave ${w}: zombie maximum health ${maxes} (expected ${wantHp})`); }
    if (!(await inBreak(A, w))) { noVictory = false; check(`wave ${w}: an intermission follows`, false, JSON.stringify({ st: A.st, result: A.room.round?.survival })); break; }
    if (A.st.phase !== 'intermission' || A.room.round?.survival) noVictory = false;
    // The cards: as many as upgrades are left (at most 3), never a maxed one; none at all once everything is maxed.
    const levels = { ...(A.up?.levels ?? {}) };
    const left = availableUpgrades(levels, DEFAULT_WEAPON);
    if (left.length) {
      if (!(await offerFor(A, w))) { offersOk = false; info(`wave ${w}: no offer`); continue; }
      const o = A.up.offer;
      cardCounts.push(o.cards.length);
      if (o.cards.length !== Math.min(3, left.length) || new Set(o.cards).size !== o.cards.length || o.cards.some((id) => !left.includes(id))) offersOk = false;
      if (w === 3) {
        const stale = await A.req('upgrade:pick', [w - 1, o.cards[0]]);
        const notOffered = await A.req('upgrade:pick', [w, UPGRADE_IDS.find((id) => !o.cards.includes(id))]);
        refusals = `${stale.code} ${notOffered.code}`;
      }
      if (w === 4) { // no pick: the server chooses one of the cards when the intermission ends
        await inWave(A, w + 1);
        const auto = A.ups.map((u) => u.m.offer).find((x) => x?.wave === w && x.picked);
        autoOk = !!auto && auto.auto === true && o.cards.includes(auto.picked);
        continue; // the next wave is already running
      }
      const id = preferred(o.cards);
      const r = await A.req('upgrade:pick', [w, id]);
      if (!r.ok || r.level !== (levels[id] ?? 0) + 1) { picksOk = false; info(`wave ${w}: pick ${id} → ${JSON.stringify(r)}`); }
    } else {
      await sleep(600);
      const r = await A.req('upgrade:pick', [w, 'vitality']);
      noOfferOk = A.up.offer === null && !A.ups.some((u) => u.m.offer?.wave === w) && !r.ok && r.code === 'no-offer';
      info(`wave ${w}: every upgrade maxed: no cards (pick refused: ${r.code})`);
    }
  }
  info(`cards per offer: ${cardCounts.join('')}`);
  const expectedBosses = Array.from({ length: lastWave }, (_, i) => isBossWave(i + 1, T)).filter(Boolean).length; // every 5th wave (5, 10, 15, 20, 25)
  check('every wave has its size: 1 zombie in waves 1–2, then +0.5 a wave (2, 2, 3, 3, 4 … 12 in wave 24); every 5th wave: the King and fewer', sizes && bossesMet === expectedBosses, `${bossesMet} boss waves (expected ${expectedBosses})`);
  check('the state names the strength factors from wave 3 (the test\'s endless start) on, capped at ×2 / ×3 / ×1.1', powers);
  check('each wave\'s zombies have its health: 10, then 15 in wave 3, then 20 (the cap) — measured from the hits (the King aside)', hpOk);
  check('wave 8: the zombies left count those still queued (4 left, at most 2 in play)', queuedOk);
  check(`never a victory: wave after wave until wave ${lastWave}`, noVictory && A.st.wave >= lastWave);
  check('every offer had min(3, upgrades left) different cards, none of them maxed; offers shrank to 2 and 1 near the end', offersOk && cardCounts.length === total && cardCounts.includes(2) && cardCounts.includes(1), cardCounts.join(''));
  check('picks accepted (each one level up); a stale wave and a card not offered are refused', picksOk && refusals === 'stale not-offered', refusals);
  check('no pick in wave 4: one of its cards was chosen automatically when the intermission ended', autoOk);
  check(`after ${total} picks every upgrade is at its maximum level`, allMaxed(A.up.levels, DEFAULT_WEAPON) && UPGRADE_IDS.every((id) => A.up.levels[id] === UPGRADE_DEFS[id].maxLevel), JSON.stringify(A.up.levels));
  check('with everything maxed: no cards, a pick is refused (no-offer), and the next wave starts on time (no deadlock)', noOfferOk && await inWave(A, lastWave + 1, 8000));
  check('upgraded health still holds: maximum 30 + 75 (Vitality 3)', A.init.you && A.health.at(-1)?.m[2] === 105, String(A.health.at(-1)?.m[2]));
  await A.req('round:end');
  check('the host ends it: results `ended` at the wave reached, waves completed, every zombie, and every upgrade for the player', await waitFor(() => A.room.round?.survival?.result === 'ended', 6000)
    && A.room.round.survival.wave === lastWave + 1 && A.room.round.survival.cleared === lastWave
    && A.room.round.standings?.[0]?.upgrades?.length === total, JSON.stringify({ sv: A.room.round?.survival, ups: A.room.round?.standings?.[0]?.upgrades?.length }));
  await A.req('room:end');
  A.s.disconnect();
}

async function lostMatch() {
  head('over the wire: a lost match, its results, and the rematch');
  const B = await open('Lost');
  check('a solo match starts', await startMatch(B));
  const t0 = Date.now();
  let paused = 0;
  for (let w = 1; w <= 5; w++) {
    if (!(await inWave(B, w))) break;
    if (w === 3) { // a solo pause in the middle of a wave: not time in play
      const p = await B.req('game:pause', true);
      const tp = Date.now();
      await sleep(3000);
      await B.req('game:pause', false);
      paused = Date.now() - tp;
      check('paused for 3 s in wave 3', p.ok && p.paused === true);
    }
    await fight(B, waveOver(B, w));
    // Attacking upgrades only, so the defeat comes quickly.
    if (await inBreak(B, w) && await offerFor(B, w)) await B.req('upgrade:pick', [w, B.up.offer.cards.find((id) => !TOUGH.includes(id)) ?? B.up.offer.cards[0]]);
  }
  check('wave 6 begins (endless) with 3 zombies hitting for 3', await inWave(B, 6) && B.st.goal === zombiesForWave(6, 1, T) && B.st.power?.[1] === 3);
  // Stand among the zombies until the health runs out.
  const end = Date.now() + 60000;
  while (Date.now() < end && !B.room.round?.survival) {
    const w = [...B.bots.values()][0];
    if (w) B.at(w[1] + 0.5, 0.12, w[2]);
    await sleep(150);
  }
  const wall = Date.now() - t0;
  const r = B.room.round?.survival;
  // The wave sizes, and in wave 5 whoever the King called to his side: he does 9 s into the fight, if he still stands.
  const all5 = [1, 2, 3, 4].reduce((a, w) => a + waveGoal(w, 1, T), 0) + Math.max(waveGoal(5, 1, T), ...B.states.filter(({ m }) => m.wave === 5).map(({ m }) => m.goal));
  info(`lost: ${JSON.stringify(r)} after ${wall} ms of wall time, ${paused} ms of it paused`);
  check('every player down: results `defeat`, wave 6 reached, 5 waves completed, every zombie defeated counted', !!r && r.result === 'defeat' && r.wave === 6 && r.cleared === 5 && r.defeated === all5 && !('waves' in r), `${all5} expected, ${JSON.stringify(r)}`);
  check('time in play leaves out the 3 s pause (it is the wall time less the pause, within a second)', !!r && Math.abs(r.activeMs - (wall - paused)) < 1500 && r.activeMs < wall - 2000, `${r?.activeMs} vs ${wall - paused}`);
  const me = B.room.round?.standings?.find((s) => s.id === B.id());
  check('the results list the upgrades taken, in order, one after each wave (5)', !!me && me.upgrades?.length === 5 && me.upgrades.map((u) => u.wave).join() === '1,2,3,4,5' && me.upgrades.every((u) => UPGRADE_DEFS[u.id] && u.level >= 1) && me.score === r.defeated, JSON.stringify(me?.upgrades));
  check('the results stay up (no new wave after the defeat)', B.st.phase === 'defeat' && B.room.round?.state === 'results');

  head('rematch: everything starts again');
  const again = await B.req('round:rematch');
  check('Play Again: wave 1, one zombie, no strength factor, no upgrades, base health', again.ok && await waitFor(() => B.inits >= 2 && B.st?.wave === 1 && B.st.phase === 'wave', 15000)
    && B.st.goal === 1 && B.st.power === undefined && Object.keys(B.up.levels).length === 0 && B.up.offer === null && B.hp === T.playerHealth, JSON.stringify({ st: B.st, up: B.up, hp: B.hp }));
  const now = Date.now();
  await sleep(1500);
  await B.req('round:end');
  check('…and a fresh clock: the new match ended at about 1.5 s in play', await waitFor(() => B.room.round?.survival?.result === 'ended', 6000) && B.room.round.survival.activeMs < (Date.now() - now) + 4000 && B.room.round.survival.cleared === 0, JSON.stringify(B.room.round?.survival));
  await B.req('room:end');
  B.s.disconnect();
}

async function duo() {
  head('over the wire: two players in step, a reconnect, the host ending the match');
  const P = await open('Pia');
  const Q = await open('Quin');
  check('a two-player match starts', await startMatch(P, [Q]));
  check('their pause menus do not pause the match (not solo)', (await P.req('game:pause', true)).code === 'not-solo');
  for (let w = 1; w <= 4; w++) {
    if (!(await inWave(P, w)) || !(await inWave(Q, w))) break;
    await Promise.all([fight(P, waveOver(P, w)), fight(Q, waveOver(Q, w))]);
    await inBreak(P, w);
    for (const c of [P, Q]) if (await offerFor(c, w)) await c.req('upgrade:pick', [w, preferred(c.up.offer.cards)]);
  }
  check('wave 5: two players face the Zombie King wave (the King and his escorts, scaled for two)', await inWave(P, 5) && P.st.goal === waveGoal(5, 2, T), `${P.st?.goal} vs ${waveGoal(5, 2, T)}`);
  await sleep(300);
  const pick = (s) => JSON.stringify([s.wave, s.phase, s.goal, s.defeated, s.mix, s.power, s.alive, s.total]);
  check('both pages hold the same match state (wave, goal, defeated, mix, strength factors, players)', await waitFor(() => P.st.n === Q.st.n && pick(P.st) === pick(Q.st), 3000), `${pick(P.st)} | ${pick(Q.st)}`);
  check('…and the same zombies', await waitFor(() => [...P.bots.keys()].sort().join() === [...Q.bots.keys()].sort().join(), 3000));
  const qLevels = JSON.stringify(Q.up.levels);
  Q.s.disconnect();
  await sleep(400);
  const Q2 = await open('Quin', Q.session);
  check('Q reconnects into wave 5: world:init has the wave, its strength factors and Q\'s upgrades', await waitFor(() => Q2.inits >= 1 && Q2.st?.wave === 5, 8000) && Q2.st.power?.join() === P.st.power?.join() && JSON.stringify(Q2.up.levels) === qLevels, JSON.stringify({ st: Q2.st, up: Q2.up?.levels, qLevels }));
  await fight(P, () => P.st.defeated >= 1, 20000);
  await P.req('round:end');
  const r = await waitFor(() => P.room.round?.survival?.result === 'ended', 6000) ? P.room.round.survival : null;
  const st = P.room.round?.standings ?? [];
  check('the host ends it: `ended` in wave 5 with 4 waves completed and the time in play', !!r && r.wave === 5 && r.cleared === 4 && r.activeMs > 1000, JSON.stringify(r));
  check('each player\'s own upgrades in the results (4 each), Q\'s kept across the reconnect', st.length === 2 && st.every((s) => s.upgrades?.length === 4), JSON.stringify(st.map((s) => [s.name, s.upgrades?.map((u) => u.id)])));
  await P.req('room:end');
  P.s.disconnect(); Q2.s.disconnect();
}

// --- Run -----------------------------------------------------------------------------------------------------------------------
try {
  const run = (p) => !part || part === p;
  if (run('rules')) { rules(); directorRuns(); }
  if (!noServer) {
    if (run('long')) await longRun();
    if (run('lost')) await lostMatch();
    if (run('duo')) await duo();
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
} finally {
  for (const c of all) c.s.disconnect();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll Endless Survival checks passed');
process.exit(failed ? 1 : 0);
