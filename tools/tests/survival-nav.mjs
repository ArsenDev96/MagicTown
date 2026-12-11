// Phase 3.19.1: the zombies' Survival behaviour without a browser or a socket: the population pool, the ground-relative chase
// rule (gathering beneath a player out of reach, stable targeting through ordinary jumps, crowd spacing) and the cost of a
// full horde.
//
//   node --disable-warning=ExperimentalWarning tools/tests/survival-nav.mjs
import { BOT_TUNING as T, BOT_ID_BASE, BotState } from '../../shared/bots.ts';
import { SURVIVAL } from '../../shared/survival.ts';
import { SPAWN_POINTS } from '../../shared/protocol.ts';
import { room, walkable } from '../../server/navigation.ts';
import { BotManager } from '../../server/bots.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
let seed = 777;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const world = () => {
  const w = { player: null, tags: [], sent: [] };
  w.host = {
    targets: (out) => { if (!w.player) return 0; out[0] = w.player; return 1; },
    tag: (bot, victim) => { w.tags.push({ bot: bot.id, victim: victim.info.id, y: victim.info.y }); },
    send: (m) => w.sent.push(m),
  };
  return w;
};
const spot = (minRoom = 2) => { for (;;) { const x = -60 + rnd() * 120, z = -50 + rnd() * 100; if (walkable(x, z) && room(x, z) >= minRoom) return { x, z }; } };

head('1 the population pool');
{
  const w = world();
  const m = new BotManager(w.host, SURVIVAL.maxActive, 3, SPAWN_POINTS, true);
  check('a pool has every slot out of play until the director fills it', m.size === SURVIVAL.maxActive && m.active === 0);
  check('the snapshot of an empty pool lists no bot', m.snapshot().bots.length === 0);
  check('setPopulation(6) puts six zombies in play away from the players', m.setPopulation(6, SPAWN_POINTS, 24) === 6 && m.bots.filter((b) => b.state !== BotState.Inactive).every((b) => SPAWN_POINTS.every((s) => Math.hypot(b.x - s.x, b.z - s.z) >= 24)));
  check('their ids are bot ids', m.bots.slice(0, 6).every((b, i) => b.id === BOT_ID_BASE + i));
  const first = w.sent.at(-1);
  check('the pages are told in a message (the six appear)', first && first.bots.length === 6 && first.bots.every((b) => b[5] !== BotState.Inactive));
  check('growing to 18 adds twelve, keeping the first six where they are', (() => { const keep = m.bots.slice(0, 6).map((b) => [b.x, b.z]); m.setPopulation(18, SPAWN_POINTS, 24); return m.active === 18 && m.bots.slice(0, 6).every((b, i) => b.x === keep[i][0] && b.z === keep[i][1]); })());
  m.setPopulation(0, [], 0);
  const gone = w.sent.at(-1);
  check('setPopulation(0) removes every zombie with one message of Inactive entries', m.active === 0 && gone.bots.length === 18 && gone.bots.every((b) => b[5] === BotState.Inactive));
  check('a later wave reuses the slots with new positions', m.setPopulation(9, SPAWN_POINTS, 24) === 9 && m.size === SURVIVAL.maxActive);
  check('more than the pool is clamped', m.setPopulation(500, [], 0) === SURVIVAL.maxActive);
  m.dispose();
}

head('2 gathering beneath a player out of reach');
{
  const w = world();
  const p = spot(3);
  w.player = { info: { id: 1, x: p.x, y: 6, z: p.z } }; // far above the ground (a roof)
  const m = new BotManager(w.host, SURVIVAL.maxActive, 5, [], true);
  // The horde starts 10–30 m away from the player.
  m.setPopulation(16, [], 0);
  for (const b of m.bots) if (b.state !== BotState.Inactive) { const a = rnd() * 6.28, r = 10 + rnd() * 20; for (let k = 0; k < 20; k++) { const x = p.x + Math.sin(a + k) * r, z = p.z + Math.cos(a + k) * r; if (walkable(x, z) && room(x, z) >= 2) { b.x = x; b.z = z; break; } } }
  m.start();
  await sleep(26_000);
  const live = m.bots.filter((b) => b.state !== BotState.Inactive);
  const d = live.map((b) => Math.hypot(b.x - p.x, b.z - p.z));
  const within = d.filter((x) => x < 9).length;
  let minSep = Infinity;
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) minSep = Math.min(minSep, Math.hypot(live[i].x - live[j].x, live[i].z - live[j].z));
  check('most zombies came to the ground beneath the elevated player', within >= 10, `${within}/16 within 9 m (median ${d.sort((a, b) => a - b)[8].toFixed(1)} m)`);
  check('nobody was tagged while the player stayed out of reach', w.tags.length === 0, `${w.tags.length} tags`);
  check('the crowd does not pile up (closest pair above 0.4 m)', minSep > 0.4, `closest ${minSep.toFixed(2)} m`);
  check('every zombie is still on walkable ground', live.every((b) => walkable(b.x, b.z)));
  // The player drops to the ground right among them: the swipes start.
  w.player.info.y = 0.1;
  await sleep(4000);
  check('when the player comes down within reach they are tagged', w.tags.length > 0, `${w.tags.length} tags`);
  m.dispose();
}

head('3 ordinary jumps keep the target');
{
  const w = world();
  const p = spot(3);
  w.player = { info: { id: 1, x: p.x, y: 0.1, z: p.z } };
  const m = new BotManager(w.host, 4, 9, [], false);
  const b = m.bots[0];
  for (let k = 0; k < 80; k++) { const a = rnd() * 6.28, r = 8 + rnd() * 8; const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r; if (walkable(x, z) && room(x, z) >= 2) { b.x = x; b.z = z; break; } }
  m.start();
  await sleep(2500);
  const targeted = b.target !== null;
  let lost = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    // A jump: up to 1.4 m (the standard jump) and back, repeatedly, while standing still.
    const ph = ((Date.now() - t0) % 900) / 900;
    w.player.info.y = 0.1 + 1.3 * Math.sin(Math.PI * ph);
    await sleep(60);
    if (b.target === null && b.state !== BotState.Tag) lost++;
  }
  check('the bot had the player as its target', targeted);
  check('jumping to 1.4 m never made it let go of the target', lost === 0, `${lost} samples without a target`);
  m.dispose();
}

head('4 the cost of a full horde');
{
  const w = world();
  const p = spot(3);
  w.player = { info: { id: 1, x: p.x, y: 0.1, z: p.z } };
  const m = new BotManager(w.host, SURVIVAL.maxActive, 4, [], true);
  m.setPopulation(SURVIVAL.maxActive, SPAWN_POINTS, 24);
  m.start();
  await sleep(15_000);
  const s = m.stats;
  check('24 zombies: the mean tick is cheap', s.updateMs / s.ticks < 2, `${(s.updateMs / s.ticks).toFixed(3)} ms mean, ${s.maxUpdateMs.toFixed(2)} ms worst over ${s.ticks} ticks`);
  check('path searches stay bounded', s.paths === 0 || s.pathMs / s.paths < 5, `${s.paths} paths, ${(s.pathMs / Math.max(1, s.paths)).toFixed(2)} ms each`);
  check('traffic stays small', s.bytes / (s.ticks / 10) < 8000, `${(s.bytes / (s.ticks / 10) / 1000).toFixed(1)} kB/s estimated`);
  m.dispose();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
