// Phase 3.21.11: Survival's mystery crates (shared/crates.ts): when and where they come, how they are opened, what is in them, in real Survival
// rooms inside this process.
//
//   node --disable-warning=ExperimentalWarning tools/tests/crates.mjs [port=3170] [--only=2,3]
//
// Sections: 1 rules (settings, probabilities, substitution, limits); 2 spawning and places; 3 opening (reach, cancelling, one opener, wave end);
// 4 the rewards with the three weapons; 5 pause, reconnect, rematch, defeat, other modes; 6 events and the Zombie King. They do not depend on each
// other: --only runs some of them, so several runs on different ports can share the work. A test names its rewards with SURVIVAL_TUNING's `crates.plan`.
import { SURVIVAL, withTuning } from '../../shared/survival.ts';
import {
  BOOST_IDS, CRATES, CRATE_REWARD_DEFS, CRATE_REWARD_IDS, CRATE_TUNING_FIELDS, drawReward, isCrateReward, nearCrate, parseCrateOpen, rapidFactor, rewardText, rewardUseful, rollReward, speedFactor,
} from '../../shared/crates.ts';
import { eventCooldownFactor } from '../../shared/events.ts';
import { UPGRADE_DEFS, UPGRADE_IDS, UPGRADES, fitsWeapon, upgradedCooldownMs, upgradedDamage, upgradedIntervalMs, upgradeMods, withCooldownFactor } from '../../shared/upgrades.ts';
import { WEAPON_IDS, WEAPONS } from '../../shared/weapons.ts';
import { POWERUPS } from '../../shared/powerups.ts';
import { POWERUP_POINTS } from '../../shared/powerup-points.ts';
import { SPAWN_POINTS } from '../../shared/protocol.ts';
import { BotState } from '../../shared/bots.ts';
import { findPath, room as roomAt, walkable } from '../../server/navigation.ts';
import { HEALTH_SPOTS } from '../../server/survival.ts';
import { sleep, survivalRooms, waitFor } from './survival-rooms.mjs';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 3170);
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').map(Number);
const want = (n) => !only || only.includes(n);
let failed = 0, passed = 0, section = '';
const check = (name, ok, extra = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra !== '' ? '  ' + extra : ''}`); };
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const S = (v) => JSON.stringify(v);
const near = (a, b, eps) => Math.abs(a - b) <= eps;

const NEEDS = { hurt: true, shielded: false, fast: false, damage: false, rapid: false, rapidHelps: true, upgrades: 5 };

if (want(1)) {
  head('1 rules');
  check('the settings of the phase', S([CRATES.firstWave, CRATES.firstMinMs, CRATES.firstMaxMs, CRATES.respawnMinMs, CRATES.respawnMaxMs, CRATES.max, CRATES.openMs]) === '[2,15000,25000,35000,50000,2,800]'
    && S(CRATES.weights) === S({ health: 25, shield: 25, damage: 15, speed: 15, rapid: 15, upgrade: 5 }) && S([CRATES.damage, CRATES.speed, CRATES.rapid]) === S([{ factor: 2, durationMs: 12000 }, { factor: 1.25, durationMs: 15000 }, { cooldownCut: 0.3, durationMs: 12000 }]));
  check('the match’s tuning carries them, and merges per field', CRATE_TUNING_FIELDS.every((f) => SURVIVAL.crates[f] === CRATES[f]) && S(withTuning({ crates: { max: 0 } }).crates) === S({ ...SURVIVAL.crates, max: 0 }));
  const count = (needs, n = 200_000) => { const c = Object.fromEntries(CRATE_REWARD_IDS.map((id) => [id, 0])); for (let i = 0; i < n; i++) c[rollReward(needs, Math.random)]++; for (const id in c) c[id] = (100 * c[id]) / n; return c; };
  const pct = count(NEEDS);
  check('200,000 crates for a player who can use everything: 25 / 25 / 15 / 15 / 15 / 5%', CRATE_REWARD_IDS.every((id) => near(pct[id], CRATES.weights[id], 0.5)), S(pct));
  const full = count({ ...NEEDS, hurt: false });
  // what Full Health would have been is drawn again among the rest: 25 × w / 75 more each
  check('at full health: never Full Health; its share goes to the others by their own weights', full.health === 0 && CRATE_REWARD_IDS.slice(1).every((id) => near(full[id], CRATES.weights[id] * (1 + 25 / 75), 0.5)), S(full));
  const maxed = count({ ...NEEDS, upgrades: 0 });
  check('every upgrade maxed: never a Bonus Upgrade', maxed.upgrade === 0 && near(maxed.health, 25 + (5 * 25) / 95, 0.5), S(maxed));
  const one = count({ hurt: false, shielded: true, fast: true, damage: true, rapid: false, rapidHelps: true, upgrades: 0 }, 2000);
  check('one useful thing left: always that', one.rapid === 100, S(one));
  check('nothing useful left: null (the server restarts the boost that ends first)', rollReward({ hurt: false, shielded: true, fast: true, damage: true, rapid: true, rapidHelps: true, upgrades: 0 }, Math.random) === null);
  const active = [['shield', 'shielded'], ['damage', 'damage'], ['speed', 'fast'], ['rapid', 'rapid']];
  check('nothing already active is given again, Rapid Fire neither when the cooldown is at its limit', active.every(([id, k]) => !rewardUseful(id, { ...NEEDS, [k]: true }) && rewardUseful(id, NEEDS)) && !rewardUseful('rapid', { ...NEEDS, rapidHelps: false }));
  check('a test’s wish is still replaced when it is of no use', rollReward({ ...NEEDS, hurt: false }, Math.random, 'health') !== 'health' && rollReward(NEEDS, Math.random, 'health') === 'health');
  check('the dice at their very ends stay in range', CRATE_REWARD_IDS.includes(drawReward(CRATE_REWARD_IDS, () => 0.999999999999)) && drawReward(CRATE_REWARD_IDS, () => 0) === 'health' && drawReward([], Math.random) === null);
  check('every reward has a name and a line; the texts say what the settings say', CRATE_REWARD_IDS.every((id) => CRATE_REWARD_DEFS[id].name && rewardText(id, 8000).length < 40) && rewardText('damage', 12000) === '×2 damage for 12 s' && rewardText('speed', 15000) === '+25% speed for 15 s' && rewardText('rapid', 12000) === '30% shorter cooldown for 12 s');
  check('reach: 1.9 m for the page, 2.6 m for the server; not from a roof', nearCrate({ x: 1.8, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, false) && !nearCrate({ x: 2, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, false) && nearCrate({ x: 2.5, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, true) && !nearCrate({ x: 2.7, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, true) && !nearCrate({ x: 0, y: 3, z: 0 }, { x: 0, y: 0, z: 0 }, true));
  check('only a crate’s number is accepted', [1, 7].every((v) => parseCrateOpen(v) === v) && [0, -1, 1.5, '1', null, undefined, NaN, Infinity, [1], { id: 1 }, true].every((v) => parseCrateOpen(v) === null) && isCrateReward('shield') && !isCrateReward('gold'));

  head('1 limits');
  const L = UPGRADES.limits;
  const rows = [];
  let ok = true;
  for (const id of WEAPON_IDS) for (let q = 0; q <= 3; q++) for (const ev of [null, 'supercharged']) {
    const w = WEAPONS[id], m = withCooldownFactor(upgradeMods({ 'quick-pulse': q }), eventCooldownFactor(ev) * rapidFactor(true));
    const cd = upgradedCooldownMs(w.cooldownMs, m), gap = upgradedIntervalMs(w.minIntervalMs, m);
    if (!ev) rows.push(`${id} Q${q}: ${Math.round(upgradedCooldownMs(w.cooldownMs, upgradeMods({ 'quick-pulse': q })))} → ${Math.round(cd)}`);
    if (!near(cd, Math.max(L.minCooldownMs, w.cooldownMs * Math.max(0.5, (1 - 0.15 * q) * (ev ? 0.75 : 1) * 0.7)), 1e-6) || cd < L.minCooldownMs || cd < w.cooldownMs * 0.5 - 1e-9 || gap < L.minServerIntervalMs) ok = false;
  }
  console.log('      ' + rows.join('\n      '));
  check('Rapid Fire with Quick Pulse at every level, with and without Supercharged: never under half the cooldown, 300 ms or the server’s 160 ms', ok);
  const surge = upgradeMods({ 'power-surge': 3 });
  check('Double Damage with Power Surge 3: 3.2 times, the limit; a critical hit on top adds nothing more', upgradedDamage(100, surge, 2) === 320 && upgradedDamage(100, surge, 2 * UPGRADES.criticalCharge.damageFactor) === 320 && upgradedDamage(100, upgradeMods({}), 2) === 200);
  check('Speed Boost and the Speed power-up: the faster of the two', speedFactor(1, true) === 1.25 && speedFactor(POWERUPS.speed.speedMultiplier, true) === POWERUPS.speed.speedMultiplier && speedFactor(1, false) === 1);
}

const rooms = [2, 3, 4, 5, 6].some(want) ? await survivalRooms(PORT, {}) : null;
if (rooms) {
  const { worldCfg, page, LOCAL, worldOf, recOf, match, freeze, put, park, fire, stage, close } = rooms;
  const withCrates = (crates = {}, more = {}) => { worldCfg.survival.tuning = { healthPickups: 0, events: { chance: 0 }, soloZombies: [6, 6, 6, 6, 6], maxActive: 6, zombiesPerExtraPlayer: 0, intermissionMs: 600, boss: { every: 99 }, ...more, crates }; };
  /** Straight to wave `n`; its zombies stand still, far away. */
  const wave = (c, n) => { worldOf(c).director.beginWave(n); freeze(c); };
  const clear = (c) => waitFor(() => { const w = worldOf(c); if (w.director.phase === 'wave') for (const z of w.bots.bots) if (z.state !== BotState.Inactive && z.hp > 0) w.hitZombie(recOf(c), z.id, 1e6); return w.director.phase !== 'wave'; }, 4000);
  const cratesOf = (c) => [...worldOf(c).crates.values()];
  const spotOf = (x) => POWERUP_POINTS[x.spot];
  const goto = async (c, x, off = 0.8) => { const p = spotOf(x); c.move(p.x + off, p.z, 0, p.y); await sleep(50); };
  const open = (c, id) => c.s.timeout(3000).emitWithAck('crate:open', id);
  const got = (c, e) => c.crates.filter(([k]) => k === e).map((x) => x[1]);
  /** A crate right now (the timer's own spawn), at least `off` from anything. */
  const spawn = (c) => { const w = worldOf(c); w.cancel(w.crateTimer); w.crateTimer = null; w.spawnCrate(); return [...w.crates.values()].at(-1); };
  /** The whole thing: a crate, the way there, opened; resolves with the message about it. */
  const take = async (c) => { const x = spawn(c); await goto(c, x); const r = await open(c, x.id); if (!r.ok) throw new Error(S(r)); await waitFor(() => got(c, 'opened').some((m) => m[0] === x.id), 2000); return got(c, 'opened').find((m) => m[0] === x.id); };
  const give = (c, levels) => { const b = recOf(c).build; for (const id of UPGRADE_IDS) b.levels[id] = Math.min(UPGRADE_DEFS[id].maxLevel, levels[id] ?? 0); b.mods = upgradeMods(b.levels); };
  const allLevels = Object.fromEntries(UPGRADE_IDS.map((id) => [id, 9]));
  const down = (c) => { const w = worldOf(c), r = recOf(c); r.hurtUntil = 0; w.injure(r, 9999, 1000, 1, w.now()); };
  const QUIET = { firstMinMs: 600_000, firstMaxMs: 600_000, respawnMinMs: 600_000, respawnMaxMs: 600_000 }; // only the crates a check asks for
  const leave = (...l) => l.forEach((c) => c.s.disconnect());

  if (want(2)) {
    head('2 spawning');
    withCrates();
    const [a] = await match([['Ada', null]]);
    const w = worldOf(a);
    check('wave 1: no crate, none on its way', !w.cratesOn && !w.crateTimer && w.crates.size === 0);
    const first = [], next = [];
    for (let i = 0; i < 1500; i++) {
      w.startCrates(2 + (i % 20)); first.push(w.crateTimer.due - w.now());
      if (i % 5 === 0) { const c = spawn(a); next.push(w.crateTimer.due - w.now()); if (!c) throw new Error('no crate'); }
      w.endCrates();
    }
    const range = (l) => [Math.min(...l), Math.max(...l)];
    check('from wave 2: the first after 15–25 s, all over that range', range(first)[0] >= 14_900 && range(first)[0] < 15_300 && range(first)[1] <= 25_000 && range(first)[1] > 24_700, S(range(first).map(Math.round)));
    check('the next one 35–50 s after it', range(next)[0] >= 34_900 && range(next)[0] < 36_000 && range(next)[1] <= 50_000 && range(next)[1] > 49_000, S(range(next).map(Math.round)));
    leave(a);
    await sleep(50);

    withCrates({ firstMinMs: 200, firstMaxMs: 300, respawnMinMs: 300, respawnMaxMs: 400 });
    const [b, c] = await match([['Bo', null], ['Cy', null]]);
    const v = worldOf(b);
    await sleep(500);
    check('wave 1 with quick settings: still none', got(b, 'spawned').length === 0);
    wave(b, 2);
    const t0 = performance.now();
    await waitFor(() => got(b, 'spawned').length === 2, 3000);
    const at = b.crates.map((x) => x[2] - t0);
    check('wave 2: one, then another, at the times set', at.length === 2 && near(at[0], 250, 90) && near(at[1] - at[0], 350, 90), S(at.map(Math.round)));
    await sleep(1200);
    check('never more than two, with none on its way meanwhile', v.crates.size === 2 && got(b, 'spawned').length === 2 && v.crateTimer === null);
    check('both players are told of the same crates', S(b.crates.map((x) => x.slice(0, 2))) === S(c.crates.map((x) => x.slice(0, 2))) && got(b, 'spawned').every((m) => m.length === 6 && m[4] === 0));
    const [x] = cratesOf(b);
    await goto(b, x); await open(b, x.id);
    await waitFor(() => got(b, 'opened').length === 1, 1500);
    const openedAt = performance.now();
    await waitFor(() => got(b, 'spawned').length === 3, 1500);
    check('one is opened: the next comes after the respawn time', near(performance.now() - openedAt, 350, 110), Math.round(performance.now() - openedAt));
    const ids = cratesOf(b).map((q) => q.id);
    await clear(b); await sleep(60);
    check('the wave is cleared: they go, on every page, and nothing more is coming', v.crates.size === 0 && !v.crateTimer && S(got(b, 'gone')) === S([ids]) && S(got(c, 'gone')) === S([ids]));
    const n = got(b, 'spawned').length;
    v.director.intermissionEnds = Date.now() + 60_000; await sleep(900);
    check('none during the intermission', got(b, 'spawned').length === n && v.crates.size === 0);
    wave(b, 3); await waitFor(() => got(b, 'spawned').length > n, 1500);
    check('the next wave starts again', got(b, 'spawned').length === n + 1);
    await b.ask('round:end'); await sleep(80);
    check('the round is ended by the host: they go, and the results bring none', v.crates.size === 0 && got(b, 'gone').length === 2 && !v.crateTimer);
    const m = b.crates.length; await sleep(700);
    check('…nothing more afterwards', b.crates.length === m);
    leave(b, c);

    head('2 places');
    check('every place is reachable ground with room around it: a way there from every spawn point', HEALTH_SPOTS.length >= 25 && HEALTH_SPOTS.every((i) => { const p = POWERUP_POINTS[i]; return p.y <= 0.5 && walkable(p.x, p.z) && roomAt(p.x, p.z) >= 2 && [SPAWN_POINTS[0], SPAWN_POINTS.at(-1)].every((s) => findPath(s.x, s.z, p.x, p.z, 200_000)); }), `${HEALTH_SPOTS.length} places`);
    withCrates(QUIET); worldCfg.maxPowerups = 8;
    const [d, e] = await match([['Dee', null], ['Eli', null]]);
    worldCfg.maxPowerups = 0;
    const y = worldOf(d), bots = y.bots.bots;
    y.startCrates(2);
    const seen = new Map();
    let bad = 0, ideal = 0, total = 0;
    for (let k = 0; k < 4000; k++) {
      for (const p of [d, e]) { const q = POWERUP_POINTS[HEALTH_SPOTS[Math.floor(Math.random() * HEALTH_SPOTS.length)]]; Object.assign(recOf(p).info, { x: q.x + Math.random() * 6 - 3, z: q.z + Math.random() * 6 - 3 }); }
      for (const b of bots) { const q = POWERUP_POINTS[HEALTH_SPOTS[Math.floor(Math.random() * HEALTH_SPOTS.length)]]; b.x = q.x + Math.random() * 3; b.z = q.z; }
      if (k % 3 === 0) y.crates.clear();
      const spot = y.crateSpot();
      if (spot === null) { bad++; continue; }
      total++;
      const p = POWERUP_POINTS[spot], dist = (o) => Math.hypot(o.x - p.x, o.z - p.z);
      const players = [d, e].map((q) => dist(recOf(q).info));
      if (Math.min(...players) < CRATES.playerClearance || bots.some((b) => b.state !== BotState.Inactive && dist(b) < CRATES.zombieClearance) || [...y.collectibles.values(), ...y.crates.values()].some((o) => dist(POWERUP_POINTS[o.spot]) < CRATES.spacing) || !HEALTH_SPOTS.includes(spot)) bad++;
      if (Math.min(...players) >= CRATES.idealMin && Math.min(...players) <= CRATES.idealMax) ideal++;
      seen.set(spot, (seen.get(spot) ?? 0) + 1);
      if (y.crates.size < 2) y.crates.set(k + 1, { id: k + 1, spot, opener: null, since: 0, timer: null });
    }
    check('4,000 crates among 8 pickups, 6 zombies and 2 players put near such places at random: never near a player (6 m), a zombie (3 m), a pickup or another crate (6 m)', bad === 0 && total === 4000, `${bad} bad`);
    check('a detour (14–50 m from the nearest player) whenever there is such a place', ideal / total > 0.99, `${((100 * ideal) / total).toFixed(1)}%`);
    check('all over the town', seen.size >= HEALTH_SPOTS.length - 8, `${seen.size} of ${HEALTH_SPOTS.length} places`);
    y.crates.clear();
    // pickups keep away from crates as well
    const only2 = HEALTH_SPOTS.slice(0, 2);
    y.collectibles.clear();
    y.crates.set(1, { id: 1, spot: only2[0], opener: null, since: 0, timer: null });
    check('a pickup never lands on a crate', [...Array(200)].every(() => y.pickSpot(-1, only2) === only2[1]));
    y.crates.set(2, { id: 2, spot: only2[1], opener: null, since: 0, timer: null });
    check('…not even when no other place is left', y.pickSpot(-1, only2) === null);
    // no place at all: it tries again a little later
    y.crates.clear(); y.healthSpots.length; const spots = y.crateSpot; y.crateSpot = () => null;
    y.cancel(y.crateTimer); y.crateTimer = null; y.spawnCrate();
    check('no good place now: another look 2 s later', y.crates.size === 0 && near(y.crateTimer.due - y.now(), CRATES.retryMs, 20));
    y.crateSpot = spots;
    leave(d, e);
  }

  if (want(3)) {
    head('3 opening');
    withCrates({ ...QUIET, plan: ['shield'] });
    const [a, b] = await match([['Ada', null], ['Bo', null]]);
    const w = worldOf(a);
    wave(a, 2);
    let x = spawn(a);
    await sleep(40);
    const p = spotOf(x);
    a.move(p.x + 3, p.z, 0, p.y); await sleep(50);
    check('3 m away: refused', S(await open(a, x.id)) === S({ ok: false, code: 'too-far' }) && got(a, 'opening').length === 0);
    check('a crate that does not exist, and nonsense: refused', (await open(a, 999)).code === 'gone' && (await open(a, 'x')).code === 'bad-request' && (await open(a, { id: x.id, reward: 'upgrade' })).code === 'bad-request' && (await open(a, null)).code === 'bad-request');
    await goto(a, x);
    const t0 = performance.now();
    check('by it: accepted, and everyone sees it', (await open(a, x.id)).ok && await waitFor(() => got(b, 'opening').length === 1, 500) && S(got(b, 'opening')[0]) === S([x.id, a.room.you]));
    await goto(b, x, -0.8);
    check('someone else at the same time: busy', S(await open(b, x.id)) === S({ ok: false, code: 'busy' }));
    check('asking again changes nothing', (await open(a, x.id)).ok);
    await waitFor(() => got(a, 'opened').length === 1, 2000);
    const took = a.crates.find(([e]) => e === 'opened')[2] - t0;
    check('it opens after 0.8 s', near(took, 800, 60), Math.round(took));
    check('one reward, for the one who opened it; both pages say the same', S(got(a, 'opened')) === S([[x.id, a.room.you, 'shield', POWERUPS.shield.durationMs]]) && S(got(b, 'opened')) === S(got(a, 'opened')) && recOf(a).abilityUntil[2] > w.now() && recOf(b).abilityUntil[2] === 0);
    check('it is gone for good', (await open(a, x.id)).code === 'gone' && (await open(b, x.id)).code === 'gone' && w.crates.size === 0 && recOf(a).crate === null);

    head('3 cancelling');
    recOf(a).abilityUntil[2] = 0;
    x = spawn(a);
    const q = spotOf(x);
    await goto(a, x); await open(a, x.id); await sleep(300);
    a.move(q.x + 1.5, q.z + 0.5, 0, q.y); await sleep(60);
    check('moving about within reach: it goes on', recOf(a).crate?.id === x.id);
    a.move(q.x + 4, q.z, 0, q.y); await sleep(60);
    check('out of reach: it stops, everyone sees it closed', recOf(a).crate === null && x.opener === null && S(got(b, 'opening').at(-1)) === S([x.id, 0]));
    await sleep(700);
    check('…and stays closed', w.crates.has(x.id) && got(a, 'opened').length === 1 && recOf(a).abilityUntil[2] === 0);
    await goto(b, x);
    const t1 = performance.now(); await open(b, x.id); await waitFor(() => got(b, 'opened').length === 2, 2000);
    check('another player opens it then, from the start', near(performance.now() - t1, 800, 70) && got(b, 'opened')[1][1] === b.room.you);
    x = spawn(a);
    await goto(a, x); recOf(a).hurtUntil = 0; await open(a, x.id); await sleep(200);
    const hp = recOf(a).hp;
    w.injure(recOf(a), 20, 1000, 1, w.now()); await sleep(50);
    check('hurt while opening: the damage counts, and it goes on', recOf(a).hp === hp - 20 && recOf(a).crate?.id === x.id);
    down(a); await sleep(60);
    check('eliminated: it stops', recOf(a).crate === null && S(got(b, 'opening').at(-1)) === S([x.id, 0]) && (await open(a, x.id)).code === 'down');
    await sleep(700);
    check('…and gives nothing', got(a, 'opened').length === 2 && w.crates.has(x.id));
    w.endCrates();
    leave(a, b); await sleep(80);

    const [c, d] = await match([['Cy', null], ['Dee', null]]);
    const v = worldOf(c); wave(c, 2);
    x = spawn(c); await goto(c, x); await goto(d, x, -0.8);
    const rs = await Promise.all([open(c, x.id), open(d, x.id), open(c, x.id), open(d, x.id), open(d, x.id)]);
    await waitFor(() => got(c, 'opened').length > 0, 2000); await sleep(300);
    check('five requests from two players at once: one opener, one reward', new Set([rs[0].ok, rs[2].ok]).size === 1 && rs[0].ok !== rs[1].ok && got(c, 'opened').length === 1 && [c, d].filter((o) => recOf(o).abilityUntil[2] > v.now()).length === 1, S(rs));
    recOf(c).abilityUntil[2] = recOf(d).abilityUntil[2] = 0;
    x = spawn(c); await goto(c, x); await open(c, x.id); await sleep(200);
    c.s.disconnect(); await sleep(80);
    check('the page that opens it is gone: closed again for the others', v.crates.get(x.id)?.opener === null && S(got(d, 'opening').at(-1)) === S([x.id, 0]));
    await goto(d, x); await open(d, x.id); await sleep(300);
    await clear(d); v.director.intermissionEnds = Date.now() + 60_000; await sleep(700);
    check('the wave ends while it opens: it goes, without a reward', got(d, 'gone').length === 1 && got(d, 'opened').length === 1 && recOf(d).crate === null && recOf(d).abilityUntil[2] === 0 && (await open(d, x.id)).code === 'gone');
    leave(d);
    const attack = await match([['Eli', null]]);
    const [e] = attack; wave(e, 2);
    x = spawn(e); await goto(e, x); put(e, 0, spotOf(x).x + 0.8, spotOf(x).z + 1.6, { hp: 1000 });
    await open(e, x.id); const r = await fire(e, 99, 0, 500);
    check('attacking while it opens works, and does not stop it', r.hits.length === 1 && await waitFor(() => got(e, 'opened').length === 1, 1000));
    leave(e);
  }

  if (want(4)) {
    head('4 rewards');
    withCrates({ ...QUIET, plan: ['health', 'damage', 'speed', 'rapid', 'upgrade', 'shield'] });
    const cs = await Promise.all(WEAPON_IDS.map(async (id) => (await match([[id, id]]))[0]));
    for (const c of cs) wave(c, 2);
    const each = (fn) => Promise.all(cs.map(fn));
    const every = async (name, fn) => { const l = await each(fn); check(name, l.every(([ok]) => ok), l.every(([ok]) => ok) ? '' : S(l.map((x) => x[1]))); };
    await every('Full Health: from 12 to the player’s own maximum (Vitality included)', async (c) => { give(c, { vitality: 2 }); worldOf(c).setHealth(recOf(c), 12, 'hit', 0); const m = await take(c); return [m[2] === 'health' && m[3] === 0 && recOf(c).hp === 150, [m, recOf(c).hp]]; });
    /** One attack at one zombie 5 m ahead: the damage of its (first) hit. */
    const damage = async (c, levels, roll = 0.999) => { give(c, levels); worldOf(c).roll = () => roll; c.move(stage.x, stage.z, 0); await sleep(50); park(c); put(c, 0, stage.x, stage.z + 2, { hp: 5000 }); const r = await fire(c, 99, 0, 520); return r.hits[0]?.[1]; };
    const plain = await each((c) => damage(c, {}));
    await every('Double Damage: 12 s', async (c) => { const m = await take(c), left = recOf(c).boostUntil[0] - worldOf(c).now(); return [m[2] === 'damage' && m[3] === 12_000 && near(left, 12_000, 300), [m, left]]; });
    const twice = await each((c) => damage(c, {}));
    check('…every weapon hits exactly twice as hard', twice.every((v, i) => v === plain[i] * 2 && v > 0), S([plain, twice]));
    const capped = await each((c) => damage(c, { 'power-surge': 3 })), crit = await each((c) => damage(c, { 'power-surge': 3, 'critical-charge': 3 }, 0));
    check('…with Power Surge 3 and a critical hit: 3.2 times, never more', capped.every((v, i) => near(v, plain[i] * 3.2, 1)) && crit.every((v, i) => v <= Math.round(plain[i] * 3.2)), S([capped, crit]));
    for (const c of cs) recOf(c).boostUntil[0] = worldOf(c).now() + 1;
    await sleep(30);
    check('…and as before once it has run out', S(await each((c) => damage(c, {}))) === S(plain));
    await every('Speed Boost: 15 s', async (c) => { const m = await take(c); return [m[2] === 'speed' && m[3] === 15_000 && near(recOf(c).boostUntil[1] - worldOf(c).now(), 15_000, 300), m]; });
    await every('Rapid Fire: 12 s', async (c) => { const m = await take(c); return [m[2] === 'rapid' && m[3] === 12_000 && near(recOf(c).boostUntil[2] - worldOf(c).now(), 12_000, 300), m]; });
    /** Asks for an attack every few ms; the average time between the accepted ones. */
    const pace = async (c, ms) => {
      const w = worldOf(c), rec = recOf(c), at = []; let n = rec.info.swing + 1e6, last = rec.swingAt;
      rec.swingDue = 0;
      for (const end = performance.now() + ms; performance.now() < end; await sleep(4)) { rec.tokens = 50; w.swing(rec, [++n, 99, 0]); if (rec.swingAt !== last) { last = rec.swingAt; at.push(last); } }
      return (at.at(-1) - at[1]) / (at.length - 2);
    };
    const expect = (i, m) => (i === 0 ? upgradedIntervalMs(WEAPONS[WEAPON_IDS[i]].minIntervalMs, m) : upgradedCooldownMs(WEAPONS[WEAPON_IDS[i]].cooldownMs, m));
    for (const c of cs) { park(c); recOf(c).boostUntil[2] = worldOf(c).now() + 60_000; }
    for (const q of [0, 3]) {
      for (const c of cs) give(c, { 'quick-pulse': q });
      await sleep(1000);
      const p = await each((c) => pace(c, 5000)), e = cs.map((_, i) => expect(i, withCooldownFactor(upgradeMods({ 'quick-pulse': q }), 0.7)));
      check(`…with Quick Pulse ${q}: an attack every ${e.map(Math.round).join(' / ')} ms, never faster`, p.every((v, i) => v >= e[i] - 8 && v <= e[i] + 25), p.map(Math.round).join(' / '));
    }
    for (const c of cs) { recOf(c).boostUntil.fill(0); give(c, {}); }
    await every('Bonus Upgrade: one level of an upgrade this weapon can have; the page gets its new levels', async (c) => {
      const id = recOf(c).info.weapon, m = await take(c), b = recOf(c).build;
      await sleep(40);
      return [m[2] === 'upgrade' && fitsWeapon(m[4], id) && m[5] === 1 && b.levels[m[4]] === 1 && Object.values(b.levels).reduce((x, y) => x + y, 0) === 1 && c.up.levels[m[4]] === 1 && S(b.mods) === S(upgradeMods(b.levels)), [m, c.up?.levels]];
    });
    await every('Shield: the power-up’s own, 8 s; no zombie gets through', async (c) => { const m = await take(c); const w = worldOf(c), r = recOf(c); r.hurtUntil = 0; const hp = r.hp; w.botTag({ id: 1000, tags: 0, damage: 20 }, r); return [m[2] === 'shield' && m[3] === POWERUPS.shield.durationMs && r.hp === hp && r.hp > 0, m]; });

    head('4 fair rewards');
    const fresh = (c, plan) => { worldOf(c).sv.crates.plan = plan; worldOf(c).crateRewards = 0; recOf(c).boostUntil.fill(0); recOf(c).abilityUntil.fill(0); };
    await every('at full health a crate holds something else', async (c) => { fresh(c, ['health']); give(c, {}); recOf(c).hp = 100; const m = await take(c); return [m[2] !== 'health', m]; });
    await every('every upgrade maxed: something else than a Bonus Upgrade, and no level goes over its limit', async (c) => { fresh(c, ['upgrade']); give(c, allLevels); const before = S(recOf(c).build.levels), m = await take(c); return [m[2] !== 'upgrade' && S(recOf(c).build.levels) === before, m]; });
    await every('one level missing: exactly that one, once', async (c) => { fresh(c, ['upgrade']); give(c, allLevels); recOf(c).build.levels.regeneration--; const m = await take(c), m2 = await take(c); return [m[4] === 'regeneration' && m[5] === UPGRADE_DEFS.regeneration.maxLevel && m2[2] !== 'upgrade', [m, m2]]; });
    await every('the same reward twice in a row while it is active: replaced, its time not touched', async (c) => { fresh(c, ['damage']); give(c, {}); await take(c); const until = recOf(c).boostUntil[0], m = await take(c); return [m[2] !== 'damage' && recOf(c).boostUntil[0] === until, m]; });
    await every('Speed Boost never with the Speed power-up', async (c) => { fresh(c, ['speed']); recOf(c).abilityUntil[0] = worldOf(c).now() + 9000; const m = await take(c); return [m[2] !== 'speed' && recOf(c).boostUntil[1] === 0, m]; });
    await every('everything active and maxed: the boost that ends first runs its full time again, nothing is added up', async (c) => {
      fresh(c, ['health']); give(c, allLevels); const r = recOf(c), n = worldOf(c).now(); r.hp = worldOf(c).maxHp(r.build);
      r.abilityUntil[2] = n + 20_000; r.boostUntil = [n + 9000, n + 14_000, n + 5000];
      const m = await take(c), left = r.boostUntil.map((t) => t - worldOf(c).now());
      return [m[2] === 'rapid' && near(left[2], 12_000, 60) && left[0] < 9000 && left[1] < 14_000, [m, left]];
    });
    // the real dice, straight at the server's own roll
    const c = cs[1]; fresh(c, undefined); give(c, {});
    const tally = Object.fromEntries(CRATE_REWARD_IDS.map((id) => [id, 0])), w = worldOf(c), r = recOf(c);
    let bad = 0;
    for (let i = 0; i < 20_000; i++) {
      r.hp = 50; r.boostUntil.fill(0); r.abilityUntil.fill(0); if (i % 200 === 0) { give(c, {}); r.build.picks.length = 0; }
      const m = w.reward(r, 1); tally[m[2]]++;
      if (UPGRADE_IDS.some((id) => r.build.levels[id] > UPGRADE_DEFS[id].maxLevel || (r.build.levels[id] && !fitsWeapon(id, 'plasma-blaster')))) bad++;
    }
    check('20,000 rolls of the world’s own dice: the probabilities of the settings, no level over its limit, none of another weapon', bad === 0 && CRATE_REWARD_IDS.every((id) => near(tally[id] / 200, CRATES.weights[id], 1.2)), S(tally));
    leave(...cs);
  }

  if (want(5)) {
    head('5 pause');
    withCrates({ ...QUIET, plan: ['damage', 'speed', 'rapid', 'shield'] });
    const [a] = await match([['Ada', null]]);
    wave(a, 2);
    const w = worldOf(a), r = recOf(a);
    await take(a); await take(a); await take(a);
    w.cancel(w.crateTimer); w.crateTimer = null; w.nextCrate(900, 900);
    const x = [...w.crates.values()][0] ?? (() => { const spot = w.crateSpot(); const c = { id: 777, spot, opener: null, since: 0, timer: null }; w.crates.set(777, c); return c; })();
    await goto(a, x); await open(a, x.id); await sleep(300);
    const p = await a.ask('game:pause', true), left = r.boostUntil.map((t) => t - w.now()), openLeft = x.timer.due - w.now(), nextLeft = w.crateTimer.due - w.now();
    check('paused: the page gets its boosts’ time left', p.ok && a.paused.at(-1)[0] === 1 && a.paused.at(-1)[4].every((v, i) => near(v, left[i], 5)) && left.every((v) => v > 5000), S(a.paused.at(-1)));
    await sleep(1600);
    check('a pause of 1.6 s: boosts, the opening and the next crate all stand still', r.boostUntil.every((t, i) => t - w.now() === left[i]) && x.timer.due - w.now() === openLeft && w.crateTimer.due - w.now() === nextLeft && got(a, 'opened').length === 3 && got(a, 'spawned').length === 3);
    check('…and nothing can be opened', (await open(a, x.id)).code === 'paused');
    const t0 = performance.now();
    await a.ask('game:pause', false);
    await waitFor(() => got(a, 'opened').length === 4, 2000);
    check('resumed: the opening takes what was left of it', near(performance.now() - t0, openLeft, 70) && a.paused.at(-1)[0] === 0, `${Math.round(performance.now() - t0)} of ${Math.round(openLeft)} ms`);
    await waitFor(() => got(a, 'spawned').length === 4, 2000);
    check('…and so does the next crate', near(performance.now() - t0, nextLeft, 90), `${Math.round(performance.now() - t0)} of ${Math.round(nextLeft)} ms`);
    r.boostUntil[0] = w.now() + 400;
    await a.ask('game:pause', true); await sleep(700);
    const still = w.boosted(r, 'damage');
    await a.ask('game:pause', false); await sleep(480);
    check('0.4 s left before a pause: still there after it, then it runs out', still && !w.boosted(r, 'damage'));
    leave(a); await sleep(60);

    head('5 reconnect');
    const [b, c] = await match([['Bo', null], ['Cy', null]]);
    const v = worldOf(b); wave(b, 2);
    await take(b); await take(b);
    const y = spawn(b), until = [...recOf(b).boostUntil];
    await goto(c, y); await open(c, y.id); await sleep(150);
    b.s.disconnect(); await sleep(120);
    const b2 = await page(LOCAL, 'Bo', { session: b.session, resume: [stage.x, 0.1, stage.z, 0] });
    await waitFor(() => b2.init);
    const m = b2.init.crates[0];
    check('coming back: the crate, who opens it and since when', b2.init.crates.length === 1 && m[0] === y.id && m[1] === spotOf(y).x && m[4] === c.room.you && m[5] > 200 && m[5] < 700, S(b2.init.crates));
    check('…and the boosts, still running, not restarted', S(recOf(b2).boostUntil) === S(until) && near(b2.init.boosts[0], until[0] - v.now(), 150) && b2.init.boosts[0] < 12_000 && b2.init.boosts[1] > 0 && b2.init.boosts[2] === 0, S(b2.init.boosts));
    down(b2);
    check('eliminated: the boosts end, as every ability does', recOf(b2).boostUntil.every((t) => t === 0));
    recOf(c).boostUntil[0] = v.now() + 60_000;

    head('5 rematch and defeat');
    down(c);
    await waitFor(() => c.room.round?.state === 'results', 5000);
    check('defeat: no crates, nothing on its way', v.crates.size === 0 && !v.crateTimer && !v.cratesOn);
    const old = v; b2.crates.length = c.crates.length = 0; c.init = b2.init = null;
    const hostPage = c.room.hostId === c.room.you ? c : b2;
    const rr = await hostPage.ask('round:rematch');
    await waitFor(() => c.init && b2.init && worldOf(c) !== old && c.room.round?.state === 'active', 12_000);
    check('a rematch starts without crates, boosts or bonus levels', rr.ok && worldOf(c) !== old && [c, b2].every((o) => o.init.crates.length === 0 && o.init.boosts.every((t) => t === 0) && Object.values(o.init.upgrades.levels).every((l) => l === 0)) && old.timers.size === 0, S([rr, c.init?.boosts]));
    leave(b2, c); await sleep(60);

    head('5 other modes');
    for (const mode of ['free-for-all', 'aliens-vs-zombies']) {
      const h = await page(LOCAL, `Host ${mode}`);
      await h.ask('room:create', { mode }); await h.ask('room:ready', true); await h.ask('room:start', { solo: true });
      const ok = await waitFor(() => h.init && h.room.round?.state === 'active', 12_000);
      const z = worldOf(h); h.move(0, 12); await sleep(60);
      check(`${mode}: no crates, no message about them, and opening is refused`, ok && z.crates.size === 0 && !z.crateTimer && h.init.crates === undefined && h.init.boosts === undefined && (await open(h, 1)).code === 'not-survival', S(h.init && Object.keys(h.init)));
      leave(h);
    }
    const lobbyOnly = await page(LOCAL, 'Lonely');
    check('without a room: refused', (await open(lobbyOnly, 1)).code === 'not-in-game');
    leave(lobbyOnly);
  }

  if (want(6)) {
    head('6 events');
    for (const ev of ['supercharged', 'supply-drop', 'golden-zombie', 'runner-rush']) {
      withCrates({ ...QUIET, plan: ['rapid'] }, { events: { firstWave: 2, chance: 0, plan: { 2: ev } } });
      const [a] = await match([['Ada', 'plasma-blaster']]);
      wave(a, 2); await sleep(40);
      const w = worldOf(a), m = await take(a);
      const f = eventCooldownFactor(ev) * 0.7, mods = w.pace(recOf(a), true);
      const drop = [...w.collectibles.values()];
      check(`${ev}: crates come and open as ever; Rapid Fire ${ev === 'supercharged' ? 'and the event together' : 'alone'}: ${Math.round(100 * (1 - Math.max(0.5, f)))}% off`, w.director.event === ev && m[2] === 'rapid' && near(mods.cooldownFactor, Math.max(0.5, f), 1e-9) && drop.length === (ev === 'supply-drop' ? 3 : 0));
      if (ev === 'supply-drop') check('…a crate keeps clear of the Supply Drop’s pickups', [...Array(200)].every(() => { const s = POWERUP_POINTS[w.crateSpot()]; return drop.every((c) => Math.hypot(POWERUP_POINTS[c.spot].x - s.x, POWERUP_POINTS[c.spot].z - s.z) >= CRATES.spacing); }));
      if (ev === 'supercharged') { give(a, { 'quick-pulse': 3 }); recOf(a).boostUntil.fill(0); const m2 = await take(a); check('…Quick Pulse 3 and Supercharged are at the limit already: something more useful than Rapid Fire', m2[2] !== 'rapid', S(m2)); }
      leave(a); await sleep(40);
    }
    head('6 Zombie King');
    withCrates({ ...QUIET, plan: ['damage'] }, { boss: { every: 2 } });
    const [a, b] = await match([['Ada', 'arc-blaster'], ['Bo', null]]);
    wave(a, 2); await sleep(40);
    const w = worldOf(a), king = w.bots.bots.find((x) => x.id === a.sv.boss?.id);
    check('a boss wave has crates too', !!king && a.sv.boss && w.cratesOn && w.crateTimer !== null, S(a.sv.boss));
    const m = await take(a);
    a.move(stage.x, stage.z, 0); b.move(stage.x, stage.z, 0); await sleep(50); park(a);
    const i = w.bots.bots.indexOf(king), base = WEAPONS['arc-blaster'];
    put(a, i, stage.x, stage.z + 4); king.hp = king.maxHp;
    const hit = (await fire(a, 99, 0, 500)).hits.find(([z]) => z === i)?.[1];
    recOf(a).boostUntil.fill(0); king.hp = king.maxHp;
    const usual = (await fire(a, 99, 0, 500)).hits.find(([z]) => z === i)?.[1];
    check('Double Damage counts against him: twice, no more', m[2] === 'damage' && hit === usual * 2 && usual > 0, S([hit, usual, base.damage]));
    recOf(b).hurtUntil = 0; recOf(b).boostUntil[0] = w.now() + 9000; recOf(b).hp = 100;
    const x = spawn(b); await goto(b, x); await open(b, x.id);
    king.x = spotOf(x).x; king.z = spotOf(x).z;
    const slam = w.bossSlam(king.x, king.z, 5, 30, king.id); await sleep(40);
    check('his slam hurts a player who is opening one', slam >= 1 && recOf(b).hp === 70);
    leave(a, b);
  }
  close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
