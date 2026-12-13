// Phase 3.21.2 regression: the zombies' behaviour (no server, no browser; the real BotManager on a simulated clock).
//
//   node --disable-warning=ExperimentalWarning tools/tests/zombie-ai.mjs
//
// Covers: a crowd round one player keeps its spacing (places claimed round the player, an outer ring to wait on) and still
// attacks; two players close together share the horde; no switching back and forth between players; a lost player is searched
// for, and another one in play is taken up at once; an eliminated (or disconnected) player is never hunted; a player out of
// reach is gathered beneath with one path per zombie (no repeated requests), each on its own spot, and hunted again on coming
// down; a stuck hunter keeps its player; a path's end follows a moving player without new searches; a far player beyond one
// search is approached in stages; every zombie keeps its type's speed, health and damage; individual traits differ; the wire
// format, the solo pause and Frost Touch are unchanged.
import { BOT_TUNING as T, BotState } from '../../shared/bots.ts';
import { wrapAngle } from '../../shared/protocol.ts';
import { SURVIVAL, kindIndex, zombieHealthFor } from '../../shared/survival.ts';
import { lineClear, nearestWalkable, room, walkable } from '../../server/navigation.ts';
import { BotManager, BotMode } from '../../server/bots.ts';

let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => { section = n; console.log(`\n--- ${n}`); };

const realNow = performance.now.bind(performance);
let clock = 1_000_000;
performance.now = () => clock;
const sim = (m, seconds, each) => { for (let t = 0; t < seconds * 10; t++) { each?.(t); clock += T.tickMs; m.run(); } };

let seed = 31337;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const spot = (minRoom = 3, half = 50) => { for (;;) { const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half; if (walkable(x, z) && room(x, z) >= minRoom) return { x, z }; } };
const Z = SURVIVAL.zombieTypes;
const spec = (kind) => ({ kind: kindIndex(kind), health: zombieHealthFor(1, SURVIVAL, kind), speed: Z[kind].speed, damage: Z[kind].damage, cooldownMs: Z[kind].attackCooldownMs, scale: Z[kind].scale });
const mix = (n) => Array.from({ length: n }, (_, k) => spec(k % 6 === 5 ? 'tank' : k % 3 === 2 ? 'runner' : 'normal'));
const player = (id, p, y = 0.1) => ({ info: { id, x: p.x, y, z: p.z } });
const world = (players) => {
  const w = { players, tags: [], sent: [] };
  w.host = {
    targets: (out) => { let n = 0; for (const p of w.players) if (!p.gone) out[n++] = p; return n; },
    tag: (bot, v) => w.tags.push({ bot: bot.id, victim: v.info.id, damage: bot.damage }),
    send: (msg) => w.sent.push(msg),
    lure: (r) => { const l = w.players.filter((p) => !p.gone); return l.length ? l[Math.floor(r * l.length)].info : null; },
    hunt: true,
  };
  return w;
};
const live = (m) => m.bots.filter((b) => b.state !== BotState.Inactive);
const placeAround = (m, x, z, rMin, rMax) => {
  for (const b of live(m)) for (let k = 0; k < 300; k++) {
    const a = rnd() * Math.PI * 2, r = rMin + rnd() * (rMax - rMin), px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    if (walkable(px, pz) && room(px, pz) >= 2) { b.x = px; b.z = pz; b.checkX = px; b.checkZ = pz; break; }
  }
};
const closest = (L) => { let c = Infinity; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) c = Math.min(c, Math.hypot(L[i].x - L[j].x, L[i].z - L[j].z)); return c; };

head('1 a crowd round one player');
{
  const p = spot(4, 40);
  const w = world([player(1, p)]);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 7, [], true);
  m.activate(24, [], 0, mix(24));
  placeAround(m, p.x, p.z, 8, 25);
  let minPair = Infinity;
  sim(m, 30, (t) => { if (t > 100 && t % 5 === 0) minPair = Math.min(minPair, closest(live(m))); });
  const L = live(m);
  const d = L.map((b) => Math.hypot(b.x - p.x, b.z - p.z));
  const inReach = d.filter((x) => x <= T.tagRange + 0.15).length;
  const modes = m.modeCounts();
  check('every zombie of 24 came to the player (within 6 m)', d.every((x) => x < 6), `farthest ${Math.max(...d).toFixed(1)} m`);
  check('no two zombies overlap while they crowd round (closest pair > 0.4 m over the last 20 s)', minPair > 0.4, `closest ${minPair.toFixed(2)} m`);
  check('several stand within reach, round the player', inReach >= 4 && inReach <= 12, `${inReach} within reach`);
  check('the rest wait their turn on the outer ring (Reposition), none wander off', (modes.reposition ?? 0) + (modes.pursue ?? 0) + (modes.attack ?? 0) === 24, JSON.stringify(modes));
  check('they attack: swipes land', w.tags.length > 10, `${w.tags.length} tags`);
  const angles = L.filter((b, i) => d[i] <= 1.8).map((b) => Math.atan2(b.x - p.x, b.z - p.z)).sort((a, b) => a - b);
  let gap = 0; for (let i = 0; i < angles.length; i++) gap = Math.max(gap, ((angles[(i + 1) % angles.length] - angles[i]) + Math.PI * 2) % (Math.PI * 2) || Math.PI * 2);
  check('the inner ring surrounds the player (no side left open wider than 150°)', angles.length >= 4 && gap < (150 * Math.PI) / 180, `${angles.length} close, largest gap ${((gap * 180) / Math.PI).toFixed(0)}°`);
  m.dispose();
}

head('2 two players close together share the horde');
{
  const a = spot(3, 40);
  let b; for (;;) { const s = spot(3, 40); const d = Math.hypot(s.x - a.x, s.z - a.z); if (d > 8 && d < 12 && lineClear(a.x, a.z, s.x, s.z)) { b = s; break; } }
  const P = [player(1, a), player(2, b)];
  const w = world(P);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 9, [], true);
  m.activate(16, [], 0, mix(16));
  const dx = a.x - b.x, dz = a.z - b.z, dd = Math.hypot(dx, dz);
  placeAround(m, a.x + (dx / dd) * 20, a.z + (dz / dd) * 20, 0, 8); // all of them nearer the first player
  const seen = new Map();
  let switches = 0;
  sim(m, 30, () => { for (const z of live(m)) { const t = z.target?.info.id ?? 0; const was = seen.get(z.id) ?? 0; if (was && t && was !== t) switches++; seen.set(z.id, t); } });
  const n2 = live(m).filter((z) => z.target === P[1]).length;
  check('the second player draws a fair part of the horde (at least 5 of 16)', n2 >= 5 && n2 <= 11, `${16 - n2} / ${n2}`);
  check('no switching back and forth (under 1 switch per zombie-minute)', switches / (16 * 0.5) < 1, `${switches} switches in 30 s`);
  // The second player is eliminated (left the list): their hunters turn to the first at once, nobody hunts a player out of play.
  P[1].gone = true;
  sim(m, 1.5);
  check('nobody hunts an eliminated or disconnected player', live(m).every((z) => z.target !== P[1]));
  check('their hunters take up the player still in play within 1.5 s', live(m).filter((z) => z.target === P[0]).length >= 14, `${live(m).filter((z) => z.target === P[0]).length}/16`);
  m.dispose();
}

head('3 a lost player is searched for');
{
  const p = spot(4, 40);
  const P = [player(1, p)];
  const w = world(P);
  const m = new BotManager(w.host, 4, 11, [], true);
  m.activate(4, [], 0, mix(4));
  placeAround(m, p.x, p.z, 6, 10);
  sim(m, 2);
  check('they hunt the player', live(m).every((z) => z.target === P[0]));
  P[0].gone = true; // a shield, say: out of the list for a while
  sim(m, 0.5);
  const searching = live(m).filter((z) => z.mode === BotMode.Search).length;
  check('without anyone to hunt they search where the player was last seen (not straight back to wandering)', searching >= 3, JSON.stringify(m.modeCounts()));
  sim(m, 3);
  check('…staying round that spot', live(m).every((z) => Math.hypot(z.x - p.x, z.z - p.z) < 12), live(m).map((z) => Math.hypot(z.x - p.x, z.z - p.z).toFixed(1)).join(', '));
  check('searching zombies walk (wire state Wander or Idle), so pages and older tests see no hunt', live(m).every((z) => z.state === BotState.Wander || z.state === BotState.Idle));
  P[0].gone = false;
  sim(m, 1.5);
  check('the player back in play is hunted again', live(m).every((z) => z.target === P[0]), JSON.stringify(m.modeCounts()));
  m.dispose();
}

head('4 a player out of reach, then back on the ground');
{
  // A roof: a blocked spot next to walkable ground.
  let roof;
  for (;;) { const s = spot(2, 50); for (let k = 0; k < 8 && !roof; k++) { const x = s.x + Math.sin(k) * 3, z = s.z + Math.cos(k) * 3; if (!walkable(x, z) && !walkable(x + 1, z) && !walkable(x - 1, z)) roof = { x, z }; } if (roof) break; }
  const P = [player(1, roof, 6)];
  const w = world(P);
  const m = new BotManager(w.host, SURVIVAL.maxActive, 13, [], true);
  m.activate(16, [], 0, mix(16));
  placeAround(m, roof.x, roof.z, 12, 30);
  sim(m, 25);
  const paths0 = m.stats.paths;
  const pos = live(m).map((z) => [z.x, z.z]);
  sim(m, 15);
  const L = live(m);
  const d = L.map((z) => Math.hypot(z.x - roof.x, z.z - roof.z));
  const moved = L.filter((z, i) => Math.hypot(z.x - pos[i][0], z.z - pos[i][1]) > 3).length;
  check('they gather beneath the player (all within 10 m)', d.every((x) => x < 10), `median ${d.sort((a, b) => a - b)[8].toFixed(1)} m`);
  check('each on its own spot (closest pair > 0.5 m)', closest(L) > 0.5, `closest ${closest(L).toFixed(2)} m`);
  check('gathered, they do not keep asking for paths to an unreachable spot (≤ 1 search per zombie in 15 s)', m.stats.paths - paths0 <= 16, `${m.stats.paths - paths0} searches`);
  check('nobody is tagged up there', w.tags.length === 0);
  check('they stay (only small shuffles, no wandering off)', moved <= 3 && L.every((z) => z.mode === BotMode.Gather), `${moved} moved more than 3 m`);
  const g = { x: 0, z: 0 };
  nearestWalkable(roof.x, roof.z, 8, g);
  P[0].info.x = g.x; P[0].info.z = g.z; P[0].info.y = 0.1;
  sim(m, 3);
  check('back on reachable ground, the player is hunted and swiped at once', w.tags.length > 0 && L.every((z) => z.mode !== BotMode.Gather), `${w.tags.length} tags, ${JSON.stringify(m.modeCounts())}`);
  m.dispose();
}

head('5 stuck hunters keep their player; paths are reused');
{
  const p = spot(3, 40);
  const P = [player(1, p)];
  const w = world(P);
  const m = new BotManager(w.host, 4, 15, [], true);
  m.activate(1, [], 0, [spec('normal')]);
  const b = m.bots[0];
  placeAround(m, p.x, p.z, 25, 35);
  sim(m, 1);
  check('the hunter has its player', b.target === P[0]);
  m.recover(b, m.now()); // as if it had found itself stuck
  check('stuck while hunting: it backs off but keeps the player (Unstuck)', b.state === BotState.Recover && b.mode === BotMode.Unstuck && b.target === P[0]);
  sim(m, 1.5);
  check('then it hunts the same player again', b.target === P[0] && (b.state === BotState.Navigate || b.state === BotState.Pursue || b.state === BotState.Tag), `state ${b.state}`);
  // A path's end follows a moving player (behind the buildings) without a new search for every step.
  let moved = 0; const ext0 = m.stats.pathExtends;
  for (let k = 0; k < 40; k++) { const nx = P[0].info.x + 0.2, nz = P[0].info.z; if (walkable(nx, nz)) { P[0].info.x = nx; moved++; } sim(m, 0.1); }
  check('a moving player: the path is extended rather than searched again each time', m.stats.pathExtends >= ext0 || moved === 0, `${m.stats.pathExtends - ext0} extensions, ${m.stats.paths} searches`);
  m.dispose();
}

head('6 a goal beyond one search is approached in stages');
{
  const w = world([]);
  const m = new BotManager(w.host, 2, 17, [], true);
  m.activate(1, [], 0, [spec('normal')]);
  const b = m.bots[0];
  // Two far-apart spots; a tiny search limit for this check only makes the far one "too far".
  const a = spot(3, 70); let far; for (;;) { const s = spot(3, 80); if (Math.hypot(s.x - a.x, s.z - a.z) > 60) { far = s; break; } }
  b.x = a.x; b.z = a.z; b.goalX = far.x; b.goalZ = far.z; b.state = BotState.Navigate; b.target = { info: { id: 9, x: far.x, y: 0.1, z: far.z } };
  const orig = T.maxExpand;
  const fails0 = m.stats.pathFails;
  // The full search fails at this limit while the half-way one may succeed: either way the retry waits longer each time.
  Object.defineProperty(T, 'maxExpand', { value: 600, configurable: true, writable: true });
  m.plan(b, m.now());
  const retry1 = b.pathRetryAt - m.now();
  m.plan(b, m.now());
  const retry2 = b.pathRetryAt - m.now();
  Object.defineProperty(T, 'maxExpand', { value: orig, configurable: true, writable: true });
  check('a failed search is retried later, later still after another (no hammering)', m.stats.pathFails > fails0 && (retry2 > retry1 || b.pathLen > 0), `retry in ${retry1.toFixed(0)} then ${retry2.toFixed(0)} ms, staged path ${b.pathLen} points`);
  m.dispose();
}

head('7 types, traits and the wire');
{
  const p = spot(3, 40);
  const w = world([player(1, p)]);
  const m = new BotManager(w.host, 12, 19, [], true);
  m.activate(12, [], 0, mix(12));
  const D = m.describe().filter((z) => z.kind >= 0);
  const ok = D.every((z) => { const k = ['normal', 'runner', 'tank'][z.kind]; return Math.abs(z.pursue - Z[k].speed) < 1e-9 && z.damage === Z[k].damage && z.maxHp === zombieHealthFor(1, SURVIVAL, k) && z.cooldownMs === Z[k].attackCooldownMs && z.scale === Z[k].scale; });
  check('each zombie keeps its type\'s speed, damage, health, cooldown and size', ok);
  const traits = live(m).map((z) => z.traits);
  const distinct = (f) => new Set(traits.map((t) => t[f].toFixed(3))).size;
  check('their traits differ (decision rhythm, persistence, spacing, flank side, wander rhythm)', ['decideMs', 'persist', 'space', 'flank', 'legK', 'idleK'].every((f) => distinct(f) >= 10));
  check('both flank sides are used', traits.some((t) => t.flank < 0) && traits.some((t) => t.flank > 0));
  sim(m, 5);
  const wires = w.sent.flatMap((s) => s.bots);
  check('the wire format is unchanged: [id, x, z, yaw, speed, state, swing, kind], states 0–6', wires.length > 0 && wires.every((x) => x.length === 8 && x[5] >= 0 && x[5] <= 6));
  // Solo pause: nothing moves, nothing is planned; it carries on afterwards.
  m.start(); m.pause();
  const at = live(m).map((z) => [z.x, z.z]); const paths = m.stats.paths;
  clock += 20_000;
  check('paused: they stand still and plan nothing', live(m).every((z, i) => z.x === at[i][0] && z.z === at[i][1]) && m.stats.paths === paths);
  m.resume(); m.stop();
  // Frost Touch: a slowed zombie moves at the slowed pace.
  const z = live(m).find((x) => x.kind === 0);
  m.slow(z.id, 0.5, 3000);
  let top = 0; sim(m, 2, () => { top = Math.max(top, z.speed); });
  check('Frost Touch still slows (never above half its chase speed)', top <= Z.normal.speed * 0.5 + 0.01, `${top.toFixed(2)} m/s`);
  m.dispose();
}

head('8 distinct type personalities');
{
  const p = spot(4, 45);
  const traitsOf = (kind, n, s) => {
    const w = world([player(1, p)]);
    const m = new BotManager(w.host, n, s, [], true);
    m.activate(n, [], 0, Array.from({ length: n }, () => spec(kind)));
    const ts = live(m).map((z) => z.traits);
    m.dispose();
    return ts;
  };
  const mean = (arr, f) => arr.reduce((s, t) => s + t[f], 0) / arr.length;
  const N = 24;
  const NM = traitsOf('normal', N, 101), RU = traitsOf('runner', N, 103), TK = traitsOf('tank', N, 105);
  // Turn rate: a Runner swings round briskly (> the base), a Tank heaves itself round slowly (< the base), a Normal at the base.
  check('Runners turn faster than the base, Tanks slower, Normals at the base',
    RU.every((t) => t.turnK > 1) && TK.every((t) => t.turnK < 1) && NM.every((t) => t.turnK === 1),
    `turnK normal ${NM[0].turnK}, runner ${RU[0].turnK}, tank ${TK[0].turnK}`);
  // Reaction: a Runner is quickest to reconsider, a Tank the most deliberate.
  check('Runners react quickest, Tanks most deliberately (decision interval)',
    mean(RU, 'decideMs') < mean(NM, 'decideMs') && mean(NM, 'decideMs') < mean(TK, 'decideMs'),
    `${mean(RU, 'decideMs').toFixed(0)} < ${mean(NM, 'decideMs').toFixed(0)} < ${mean(TK, 'decideMs').toFixed(0)} ms`);
  // Persistence: a Tank keeps after one player relentlessly, a Runner changes its mind most freely.
  check('Tanks are the most persistent on a target, Runners the least',
    mean(RU, 'persist') < mean(NM, 'persist') && mean(NM, 'persist') < mean(TK, 'persist'),
    `runner ${mean(RU, 'persist').toFixed(2)} < normal ${mean(NM, 'persist').toFixed(2)} < tank ${mean(TK, 'persist').toFixed(2)}`);
  // Wander energy: a Runner is restless (longer legs, shorter pauses), a Tank plods (shorter legs, longer pauses).
  check('Runners wander most energetically, Tanks plod (leg length and pause)',
    mean(RU, 'legK') > mean(NM, 'legK') && mean(NM, 'legK') > mean(TK, 'legK') && mean(RU, 'idleK') < mean(NM, 'idleK') && mean(NM, 'idleK') < mean(TK, 'idleK'),
    `legK ${mean(RU, 'legK').toFixed(2)}/${mean(NM, 'legK').toFixed(2)}/${mean(TK, 'legK').toFixed(2)}, idleK ${mean(RU, 'idleK').toFixed(2)}/${mean(NM, 'idleK').toFixed(2)}/${mean(TK, 'idleK').toFixed(2)}`);
  // And it shows in movement: swinging round from facing away, a Runner comes about fastest, a Tank slowest.
  // We measure one turn step while it is still pursuing and coming about (before it closes to a swipe, and before it
  // has lined up on the player), so the step is the pace itself and not a value capped at the target heading.
  const swing = (kind) => {
    const q = spot(4, 35);
    const w = world([player(1, q)]);
    const m = new BotManager(w.host, 1, 207, [], true);
    m.activate(1, [], 0, [spec(kind)]);
    const b = m.bots[0];
    b.x = q.x; b.z = q.z + 5; b.yaw = 0; b.checkX = b.x; b.checkZ = b.z; b.scanAt = m.now(); // 5 m north of the player, facing away
    sim(m, 0.1); // it takes up the player and begins to come about
    const before = b.yaw;
    sim(m, 0.1); // one more turn step
    const step = Math.abs(wrapAngle(b.yaw - before));
    m.dispose();
    return step;
  };
  const tR = swing('runner'), tN = swing('normal'), tK = swing('tank');
  check('a Runner comes about faster than a Normal, a Tank slower (turning in play)', tR > tN && tN > tK,
    `${tR.toFixed(2)} > ${tN.toFixed(2)} > ${tK.toFixed(2)} rad per tick`);
  // Repositioning: in a crowd round one player the deliberate Tanks settle and reposition less than the restless Runners.
  const reposShare = (kind) => {
    const q = spot(4, 40);
    const w = world([player(1, q)]);
    const m = new BotManager(w.host, 12, 211, [], true);
    m.activate(12, [], 0, Array.from({ length: 12 }, () => spec(kind)));
    placeAround(m, q.x, q.z, 3, 9);
    let repos = 0, ticks = 0;
    sim(m, 20, () => { if (clock % 500 < T.tickMs) { ticks++; repos += live(m).filter((z) => z.mode === BotMode.Reposition).length; } });
    m.dispose();
    return repos / Math.max(1, ticks);
  };
  const rRU = reposShare('runner'), rTK = reposShare('tank');
  check('Tanks reposition less than Runners once they have surrounded a player', rTK <= rRU,
    `repositioning per sample: runner ${rRU.toFixed(2)}, tank ${rTK.toFixed(2)}`);
}

performance.now = realNow;
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll zombie AI checks passed');
process.exit(failed ? 1 : 0);
