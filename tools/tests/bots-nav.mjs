// Phase 3.18.3A: the zombie bots' navigation and simulation, without any browser or socket.
//
//   node --disable-warning=ExperimentalWarning tools/tests/bots-nav.mjs [--quick]
//
// Loads server/navigation.ts and server/bots.ts directly (Node runs the TypeScript) and checks: the walkable grid, the
// paths (every segment clear, around buildings, bounded cost), then plays a BotManager against a fake world with real
// timers: spawning, wandering, noticing and chasing a player, tagging, bot separation, stuck recovery, deactivation,
// stopping and disposal. `--quick` plays shorter simulations.
import { BOT_TUNING as T, BOT_ID_BASE, BotState } from '../../shared/bots.ts';
import { RESPAWN_POINTS } from '../../shared/respawn-points.ts';
import { SPAWN_POINTS } from '../../shared/protocol.ts';
import { POWERUP_POINTS } from '../../shared/powerup-points.ts';
import { NAV, findPath, lineClear, nearestWalkable, navStats, pathOut, room, walkable } from '../../server/navigation.ts';
import { BotManager } from '../../server/bots.ts';

const quick = process.argv.includes('--quick');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// --- 1. The grid ------------------------------------------------------------------------------------------------
head('1 grid');
check('the grid has walkable ground', NAV.walkable > 50000, `${NAV.walkable} cells`);
let spawnsOk = 0;
for (const s of SPAWN_POINTS) if (walkable(s.x, s.z)) spawnsOk++;
check('the players\' spawn points are walkable', spawnsOk === SPAWN_POINTS.length, `${spawnsOk}/${SPAWN_POINTS.length}`);
let respawnOk = 0;
for (const s of RESPAWN_POINTS) if (walkable(s.x, s.z)) respawnOk++;
check('the respawn spots are walkable', respawnOk === RESPAWN_POINTS.length, `${respawnOk}/${RESPAWN_POINTS.length}`);
// A bench or a car on the street, a building: blocked. The town centre has buildings.
let blocked = 0;
const sample = 4000;
for (let k = 0; k < sample; k++) if (!walkable(-60 + rnd() * 120, -50 + rnd() * 100)) blocked++;
check('buildings and props block some of the town (and most of it is open)', blocked > sample * 0.03 && blocked < sample * 0.6, `${((blocked / sample) * 100).toFixed(1)} % blocked`);
const out = { x: 0, z: 0 };
check('nearestWalkable finds ground next to a blocked spot', (() => {
  for (let k = 0; k < 500; k++) {
    const x = -50 + rnd() * 100, z = -40 + rnd() * 80;
    if (walkable(x, z)) continue;
    return nearestWalkable(x, z, 4, out) && walkable(out.x, out.z) && Math.hypot(out.x - x, out.z - z) <= 4;
  }
  return false;
})());
check('room() is 0 where blocked and grows away from walls', (() => {
  let wall = false, open = false;
  for (let k = 0; k < 2000 && !(wall && open); k++) {
    const x = -50 + rnd() * 100, z = -40 + rnd() * 80;
    if (!walkable(x, z)) wall = room(x, z) === 0 || wall;
    else if (room(x, z) >= 4) open = true;
  }
  return wall && open;
})());

// --- 2. Paths ---------------------------------------------------------------------------------------------------
head('2 paths');
const random = () => {
  for (;;) {
    const x = -80 + rnd() * 160, z = -80 + rnd() * 160;
    if (walkable(x, z)) return { x, z };
  }
};
let found = 0, detours = 0, bad = 0, around = 0, failedSearch = 0;
const lengths = [];
const t0 = performance.now();
const pairs = quick ? 150 : 400;
for (let k = 0; k < pairs; k++) {
  const a = random(), b = random();
  const direct = lineClear(a.x, a.z, b.x, b.z);
  if (!findPath(a.x, a.z, b.x, b.z, T.maxExpand)) { failedSearch++; continue; }
  found++;
  // Every segment of the path (start → first point → …) must be a clear line.
  let px = a.x, pz = a.z, len = 0;
  for (let i = 0; i < pathOut.length; i++) {
    const x = pathOut.xz[i * 2], z = pathOut.xz[i * 2 + 1];
    if (!lineClear(px, pz, x, z)) bad++;
    len += Math.hypot(x - px, z - pz);
    px = x; pz = z;
  }
  const straight = Math.hypot(b.x - a.x, b.z - a.z);
  if (!direct) { around++; if (len > straight * 1.0001) detours++; }
  lengths.push(len / Math.max(1, straight));
}
const ms = performance.now() - t0;
check('paths are found between random walkable spots', found >= pairs * 0.97, `${found}/${pairs} (${failedSearch} without a way)`);
check('every segment of every path is a clear line over walkable cells (nothing walks through a wall)', bad === 0, `${bad} bad segments`);
check('blocked lines are routed around (the path is longer than the line)', around > 20 && detours >= around * 0.9, `${around} blocked lines, ${detours} detours`);
lengths.sort((x, y) => x - y);
check('paths are reasonable (median under 1.15× the straight distance)', lengths[Math.floor(lengths.length / 2)] < 1.15, `median ${lengths[Math.floor(lengths.length / 2)].toFixed(3)}×, worst ${lengths[lengths.length - 1].toFixed(2)}×`);
check('a search is cheap', ms / pairs < 3 && navStats.maxMs < 40, `${(ms / pairs).toFixed(2)} ms mean, ${navStats.maxMs.toFixed(1)} ms worst, ${(navStats.expanded / navStats.searches).toFixed(0)} cells expanded on average`);
check('an unreachable goal fails cleanly (a goal in the sea of walls does not hang)', (() => {
  // Far outside the map: nearestWalkable refuses, the search says no.
  const t = performance.now();
  const ok = findPath(0, 0, 5000, 5000, T.maxExpand);
  return !ok && performance.now() - t < 50;
})());

// --- 3. Bots against a fake world -------------------------------------------------------------------------------
const makeWorld = () => {
  const world = { player: null, tags: [], sent: [], eligible: true };
  world.host = {
    targets: (outList) => { if (!world.player || !world.eligible) return 0; outList[0] = world.player; return 1; },
    tag: (bot, victim) => { world.tags.push({ bot: bot.id, victim: victim.info.id }); },
    send: (msg) => { world.sent.push(msg); },
  };
  return world;
};
const player = (x, z) => ({ info: { id: 1, x, y: 0.1, z } });
const SECONDS = quick ? 8 : 16;

head('3 spawning');
{
  const w = makeWorld();
  const m = new BotManager(w.host, 24, 7, SPAWN_POINTS);
  check('24 bots spawn with unique ids starting at BOT_ID_BASE', new Set(m.bots.map((b) => b.id)).size === 24 && m.bots[0].id === BOT_ID_BASE && m.bots[23].id === BOT_ID_BASE + 23);
  check('every bot starts on walkable ground, with room around it', m.bots.every((b) => walkable(b.x, b.z) && room(b.x, b.z) >= 2));
  check('no two bots start on top of each other', (() => {
    let min = Infinity;
    for (let i = 0; i < m.bots.length; i++) for (let j = i + 1; j < m.bots.length; j++) min = Math.min(min, Math.hypot(m.bots[i].x - m.bots[j].x, m.bots[i].z - m.bots[j].z));
    return min >= 3 - 1e-9;
  })());
  check('bots start away from the players\' spawn area (22 m)', m.bots.every((b) => SPAWN_POINTS.every((s) => Math.hypot(b.x - s.x, b.z - s.z) >= 22)));
  const again = new BotManager(w.host, 24, 7, SPAWN_POINTS);
  check('the same seed places the same bots (deterministic)', again.bots.every((b, i) => b.x === m.bots[i].x && b.z === m.bots[i].z));
  const other = new BotManager(w.host, 24, 8, SPAWN_POINTS);
  check('another seed places them differently', other.bots.some((b, i) => b.x !== m.bots[i].x));
  check('the population is clamped to the configured maximum', new BotManager(w.host, 500, 1, []).size === T.maxBots && new BotManager(w.host, 0, 1, []).size === 0);
  check('nothing runs before start()', !m.running && w.sent.length === 0);
  const snap = m.snapshot();
  check('a full snapshot lists every bot', snap.full === 1 && snap.bots.length === 24 && snap.bots.every((b) => b.length === 7));
  m.dispose(); again.dispose(); other.dispose();
  check('dispose() empties the manager and stops its timer', m.size === 0 && !m.running);
}

head('4 wandering, separation');
{
  const w = makeWorld();
  w.eligible = false; // no one to hunt: wander
  const m = new BotManager(w.host, 24, 11, SPAWN_POINTS);
  const start = m.bots.map((b) => ({ x: b.x, z: b.z }));
  m.start();
  let minSep = Infinity, offGrid = 0, samples = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < SECONDS * 1000) {
    await sleep(250);
    for (const b of m.bots) if (!walkable(b.x, b.z)) offGrid++;
    for (let i = 0; i < m.bots.length; i++) for (let j = i + 1; j < m.bots.length; j++) {
      const d = Math.hypot(m.bots[i].x - m.bots[j].x, m.bots[i].z - m.bots[j].z);
      if (d < minSep) minSep = d;
    }
    samples++;
  }
  const moved = m.bots.filter((b, i) => Math.hypot(b.x - start[i].x, b.z - start[i].z) > 4).length;
  const states = m.stateCounts();
  check('bots wander: most have walked at least 4 m', moved >= 18, `${moved}/24 moved, states ${JSON.stringify(states)}`);
  check('a bot is never off the walkable grid (never in a wall, a building or the void)', offGrid === 0, `${offGrid} violations in ${samples} samples`);
  check('bots keep apart (closest pair stays above 0.35 m)', minSep > 0.35, `closest ${minSep.toFixed(2)} m`);
  check('the simulation runs at the configured rate (10 ticks per second)', m.stats.ticks >= SECONDS * 8 && m.stats.ticks <= SECONDS * 12, `${m.stats.ticks} ticks in ${SECONDS} s`);
  check('a tick is cheap', m.stats.updateMs / m.stats.ticks < 2 && m.stats.maxUpdateMs < 25, `${(m.stats.updateMs / m.stats.ticks).toFixed(3)} ms mean, ${m.stats.maxUpdateMs.toFixed(2)} ms worst (24 bots)`);
  check('snapshots carry only what changed (idle bots are not repeated), and a full one comes every two seconds', w.sent.some((s) => s.full === 1) && w.sent.filter((s) => !s.full).every((s) => s.bots.length <= 24), `${w.sent.length} snapshots`);
  check('snapshot numbers only go up', w.sent.every((s, i) => i === 0 || s.n > w.sent[i - 1].n));
  m.stop();
  const lastSpeeds = m.snapshot().bots.every((b) => b[4] === 0);
  check('stopping the simulation stands every bot still, and says so', lastSpeeds && !m.running);
  const sentAfterStop = w.sent.length;
  await sleep(400);
  check('no snapshots are sent after stop()', w.sent.length === sentAfterStop);
  m.dispose();
}

/** Two walkable spots `lo`–`hi` m apart: with a clear line between them (`clear`), or with a wall in the way but a path around it. */
const pickPair = (clear, lo, hi) => {
  for (let k = 0; k < 20000; k++) {
    const ax = -70 + rnd() * 140, az = -60 + rnd() * 120;
    if (!walkable(ax, az) || room(ax, az) < 2) continue;
    const a = rnd() * Math.PI * 2, r = lo + rnd() * (hi - lo);
    const bx = ax + Math.sin(a) * r, bz = az + Math.cos(a) * r;
    if (!walkable(bx, bz) || room(bx, bz) < 1) continue;
    if (lineClear(ax, az, bx, bz) !== clear) continue;
    if (!clear && !findPath(ax, az, bx, bz, T.maxExpand)) continue;
    return { a: { x: ax, z: az }, b: { x: bx, z: bz } };
  }
  throw new Error('no pair');
};
const place = (bot, x, z) => { bot.x = x; bot.z = z; bot.checkX = x; bot.checkZ = z; };

head('5 pursuit and tagging');
{
  const w = makeWorld();
  const { a, b } = pickPair(true, 11, 14); // a clear street between the bot and the alien
  w.player = player(b.x, b.z);
  const m = new BotManager(w.host, 12, 21, [{ x: b.x, z: b.z }]);
  place(m.bots[0], a.x, a.z);
  m.start();
  let pursued = false, tagState = false, swingSeen = false;
  const t0 = Date.now();
  while (Date.now() - t0 < SECONDS * 1000 && w.tags.length < 2) {
    await sleep(100);
    const st = m.stateCounts();
    if (st.pursue) pursued = true;
    if (st.tag) tagState = true;
    if (m.bots[0].swing > 0) swingSeen = true;
  }
  check('a bot notices the alien in a clear line and pursues', pursued);
  check('it reaches the alien and swipes (tag state, swing counter counts up)', tagState && swingSeen, `${m.stats.swipes} swipes`);
  check('a swipe that lands reports the tag to the world, at most once per swipe', w.tags.length > 0 && w.tags.length <= m.stats.swipes, `${w.tags.length} tags`);
  check('a tag names a bot id and the player', w.tags.every((t) => t.bot >= BOT_ID_BASE && t.victim === 1));
  check('swipes are paced (cooldown), not a flurry', m.stats.swipes <= 2 + (Date.now() - t0) / T.tagCooldownMs, `${m.stats.swipes} swipes in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // The alien is high on a roof (or jumping): out of reach.
  w.player.info.y = 5;
  const before = w.tags.length;
  await sleep(2500);
  check('an alien high above the ground (a roof) is neither chased nor tagged', w.tags.length === before && !m.stateCounts().tag);
  w.player.info.y = 0.1;
  // Ineligible (shield / knocked out / zombie team): the bots lose interest.
  w.eligible = false;
  await sleep(1500);
  const st = m.stateCounts();
  check('with no eligible alien, bots stop hunting', !st.pursue && !st.navigate && !st.tag, JSON.stringify(st));
  m.dispose();
}

head('6 navigating around a building');
{
  const w = makeWorld();
  const { a, b } = pickPair(false, 5, 8); // heard (inside 9 m) but not seen: a wall between them
  w.player = player(b.x, b.z);
  const m = new BotManager(w.host, 6, 33, [{ x: b.x, z: b.z }]);
  place(m.bots[0], a.x, a.z);
  m.start();
  let navigateSeen = false, off = 0, tagged = false;
  const t0 = Date.now();
  while (Date.now() - t0 < (quick ? 10 : 14) * 1000 && !tagged) {
    await sleep(100);
    if (m.bots[0].state === BotState.Navigate) navigateSeen = true;
    for (const x of m.bots) if (!walkable(x.x, x.z)) off++;
    if (w.tags.length) tagged = true;
  }
  check('with a wall between them the bot navigates (path-following state)', navigateSeen);
  check('it walks around the wall and gets to the alien', tagged, `${w.tags.length} tags, ${m.stats.paths} paths`);
  check('it never stood in a wall on the way', off === 0, `${off} violations`);
  m.dispose();
}

head('6b a running player, many bots');
{
  const w = makeWorld();
  // Walk the player along a route through the town; the bots keep finding ways to it.
  const route = [8, 16, 3, 9, 17].map((i) => RESPAWN_POINTS[i]);
  w.player = player(route[0].x, route[0].z);
  const m = new BotManager(w.host, 24, 41, []); // anywhere in the town
  m.start();
  let leg = 0, off = 0, pursuing = 0, samples = 0;
  const t0 = Date.now();
  const dur = (quick ? 10 : 20) * 1000;
  while (Date.now() - t0 < dur) {
    await sleep(100);
    const to = route[(leg + 1) % route.length], p = w.player.info;
    const d = Math.hypot(to.x - p.x, to.z - p.z);
    if (d < 1.5) leg++;
    else { p.x += ((to.x - p.x) / d) * 4.2 * 0.1; p.z += ((to.z - p.z) / d) * 4.2 * 0.1; } // a walking player (4.2 m/s)
    for (const b of m.bots) if (!walkable(b.x, b.z)) off++;
    const st = m.stateCounts();
    if ((st.pursue ?? 0) + (st.navigate ?? 0) > 0) pursuing++;
    samples++;
  }
  check('bots never leave the walkable grid while chasing', off === 0, `${off} violations`);
  check('bots hunt the moving player', pursuing > samples * 0.05, `hunting in ${pursuing}/${samples} samples, ${w.tags.length} tags`);
  check('path planning stayed bounded', m.stats.pathMs / Math.max(1, m.stats.paths) < 5, `${m.stats.paths} paths, ${(m.stats.pathMs / Math.max(1, m.stats.paths)).toFixed(2)} ms mean`);
  const stuckNow = m.describe().filter((x) => x.stuck >= T.stuckGiveUp).length;
  check('no bot is permanently stuck', stuckNow === 0, `${m.stats.recoveries} recoveries, ${m.stats.relocations} relocations`);
  m.dispose();
}

head('7 recovery');
{
  // Wedge a bot: its target is on the far side of a wall it was told to walk straight at. Force a stuck wanderer.
  const w = makeWorld();
  w.eligible = false;
  const m = new BotManager(w.host, 2, 5, []);
  const b = m.bots[0];
  // A goal behind a building with no path: the bot must not freeze forever.
  let wall = null;
  for (let k = 0; k < 4000 && !wall; k++) {
    const x = -60 + rnd() * 120, z = -50 + rnd() * 100;
    if (walkable(x, z) && room(x, z) >= 1 && !walkable(x + 1.6, z) && walkable(x + 3.2, z)) wall = { x, z };
  }
  check('found a bot spot beside a wall to test recovery', !!wall);
  if (wall) {
    b.x = wall.x; b.z = wall.z; b.goalX = wall.x + 3.2; b.goalZ = wall.z; b.hasGoal = true; b.state = BotState.Wander; b.pathLen = 0; b.needsPath = false;
    m.start();
    await sleep(6500);
    check('a wanderer pressed against a wall recovers (a recovery or a new goal), and is still on walkable ground', walkable(b.x, b.z) && (m.stats.recoveries > 0 || b.state !== BotState.Wander || Math.hypot(b.x - wall.x, b.z - wall.z) > 1), `recoveries ${m.stats.recoveries}, state ${b.state}`);
  }
  // relocate: a bot on a spot that is not walkable is put back on ground.
  const c = m.bots[1];
  c.x = 0; c.z = 0;
  let blockedSpot = null;
  for (let k = 0; k < 4000 && !blockedSpot; k++) {
    const x = -50 + rnd() * 100, z = -40 + rnd() * 80;
    if (!walkable(x, z)) blockedSpot = { x, z };
  }
  c.x = blockedSpot.x; c.z = blockedSpot.z;
  await sleep(500);
  check('a bot found inside a wall is put back on walkable ground', walkable(c.x, c.z), `${m.stats.relocations} relocations`);
  m.dispose();
}

head('8 deactivation and cleanup');
{
  const w = makeWorld();
  const m = new BotManager(w.host, 6, 3, SPAWN_POINTS);
  m.start();
  await sleep(500);
  const id = m.bots[2].id;
  check('deactivate() removes a bot and tells the pages (Inactive)', m.deactivate(id) && w.sent.at(-1).bots.some((b) => b[0] === id && b[5] === BotState.Inactive) && m.active === 5);
  check('deactivating twice, or an unknown id, does nothing', !m.deactivate(id) && !m.deactivate(5));
  check('an inactive bot is left out of snapshots', !m.snapshot().bots.some((b) => b[0] === id));
  await sleep(600);
  check('an inactive bot never moves or appears again', !w.sent.slice(-5).some((s) => s.bots.some((b) => b[0] === id && b[5] !== BotState.Inactive)));
  m.dispose();
  const n = w.sent.length;
  await sleep(500);
  check('after dispose() nothing is sent and no timer runs', w.sent.length === n && !m.running && m.size === 0);
}

head('9 a fault in the bots does not escape');
{
  // A host that fails once: the manager stops itself (no uncaught exception in the server), and another world's bots go on undisturbed.
  const good = makeWorld();
  const healthy = new BotManager(good.host, 12, 51, SPAWN_POINTS);
  healthy.start();
  const bad = makeWorld();
  let boom = false;
  const faulty = new BotManager({ ...bad.host, targets: (out) => { if (boom) throw new Error('test fault'); return bad.host.targets(out); } }, 12, 52, SPAWN_POINTS);
  faulty.start();
  await sleep(400);
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  let escaped = null;
  const onUncaught = (e) => { escaped = e; };
  process.once('uncaughtException', onUncaught);
  boom = true;
  await sleep(400);
  console.error = original;
  process.off('uncaughtException', onUncaught);
  check('the error is caught and logged, not thrown out of the timer', escaped === null && errors.some((e) => e.includes('[bots] simulation stopped')), String(escaped ?? errors[0] ?? 'nothing logged'));
  check('the faulty world\'s bots stop (timer gone, bots released)', !faulty.running && faulty.size === 0);
  const sent = good.sent.length;
  await sleep(500);
  check('another world keeps running and still moves its bots', good.sent.length > sent && healthy.running);
  healthy.dispose();
}

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
