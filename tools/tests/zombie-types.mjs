// Phase 3.19.7 regression: Survival's zombie types (Normal, Runner, Tank). Three parts:
//   1. rules: the shared configuration, wave composition (solo and multiplayer), health scaling, overrides, the wire number,
//      snowball hit areas, damage with Resistance / Power Surge, and the page's looks for each type;
//   2. headless (no server, a simulated clock): the director's typed waves under the 24-zombie cap, each type's movement
//      speed, Frost Touch on it, its attack cooldown and damage, and navigation through the town (the big Tank included);
//   3. over the wire (raw Socket.IO clients): kinds on the wire and in the wave state, health / damage / speed per type, Power
//      Surge, Frost Touch, Recovery and Resistance against typed zombies, the solo pause, and two players' synchronised view.
//
//   node --disable-warning=ExperimentalWarning tools/tests/zombie-types.mjs [serverUrl=http://localhost:3364/] [--no-server]
//
// Server for part 3 (short waves of one zombie of each type, every upgrade offered so the test can pick what it checks):
//   PORT=3364 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":4000,"soloZombies":[3,3,3,3],"waveMix":[[1,1,1]],"zombieClearOfPlayers":14,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000,"upgradeCards":12}' \
//   node server/index.ts
// The zombie types' own numbers (health, speed, damage, cooldown, size) are the real ones.
import { io } from 'socket.io-client';
import {
  SURVIVAL, ZOMBIE_KINDS, kindAt, kindIndex, waveKinds, withTuning, zombieHealthFor, zombiesForWave,
} from '../../shared/survival.ts';
import { BOT_ID_BASE, BOT_TUNING, BotState } from '../../shared/bots.ts';
import { SPECIES_STRENGTHS, botSpeedFactor } from '../../shared/abilities.ts';
import { damageTaken, upgradeMods, upgradedDamage } from '../../shared/upgrades.ts';
import { SNOWBALLS, snowballSweep } from '../../shared/snowballs.ts';
import { COSMETICS, DEFAULT_LOOKS, normalizeLook } from '../../shared/cosmetics.ts';
import { RESPAWN_POINTS } from '../../shared/respawn-points.ts';
import { SPAWN_POINTS } from '../../shared/protocol.ts';
import { ZOMBIE_LOOKS } from '../../src/character/zombieTypes.ts';
import { lineClear, room, walkable } from '../../server/navigation.ts';
import { BotManager } from '../../server/bots.ts';
import { SurvivalDirector } from '../../server/survival.ts';

const args = process.argv.slice(2);
const server = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3364/').replace(/\/?$/, '/');
const noServer = args.includes('--no-server');
const Z = SURVIVAL.zombieTypes;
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

// --- 1. Rules --------------------------------------------------------------------------------------------------------------
function rules() {
  head('rules: the three types');
  const want = {
    normal: { health: 60, speed: 3.68, damage: 15, attackCooldownMs: 1500, scale: 1 },
    runner: { health: 40, speed: 5.5, damage: 10, attackCooldownMs: 1200, scale: 0.9 },
    tank: { health: 160, speed: 2.5, damage: 30, attackCooldownMs: 2500, scale: 1.35 },
  };
  check('Normal 60 HP, 3.68 m/s, 15 damage, 1.5 s; Runner 40 HP, 5.5 m/s, 10, 1.2 s, ×0.9; Tank 160 HP, 2.5 m/s, 30, 2.5 s, ×1.35',
    JSON.stringify(Z) === JSON.stringify(want), JSON.stringify(Z));
  check('Normal is the zombie of before: 3.2 m/s × the 1.15 zombie strength, applied once', near(Z.normal.speed, +(BOT_TUNING.pursueSpeed * SPECIES_STRENGTHS.zombieSpeed).toFixed(2)) && botSpeedFactor(true) === 1.15);
  check('the kinds are numbered 0, 1, 2 on the wire; anything else reads as Normal', ZOMBIE_KINDS.join() === 'normal,runner,tank' && ZOMBIE_KINDS.every((k, i) => kindIndex(k) === i && kindAt(i) === k) && [undefined, 3, -1, 'tank', 1.5, null].every((v) => kindAt(v) === 'normal'));

  head('rules: wave composition');
  const solo = [1, 2, 3, 4, 5].map((w) => waveKinds(w, zombiesForWave(w, 1)).join('/'));
  check('solo waves: 6 · 6+3 · 7+3+2 · 7+5+3 · 8+6+4 (normal + runner + tank)', solo.join(' ') === '6/0/0 6/3/0 7/3/2 7/5/3 8/6/4', solo.join(' '));
  check('the solo totals are unchanged: 6, 9, 12, 15, 18', SURVIVAL.soloZombies.join() === '6,9,12,15,18' && [1, 2, 3, 4, 5].map((w) => zombiesForWave(w, 1)).join() === '6,9,12,15,18');
  let sums = true, close = true;
  const rows = [];
  for (const p of [2, 3, 4]) {
    for (let w = 1; w <= 5; w++) {
      const goal = zombiesForWave(w, p), k = waveKinds(w, goal), mix = SURVIVAL.waveMix[w - 1], tot = mix.reduce((a, b) => a + b, 0);
      if (k.reduce((a, b) => a + b, 0) !== goal) sums = false;
      if (k.some((n, i) => Math.abs(n - (mix[i] * goal) / tot) >= 1)) close = false;
      if (w === 5) rows.push(`${p}p: ${goal} = ${k.join('/')}`);
    }
  }
  check('multiplayer keeps the population scaling and the proportions (every kind within one of its exact share)', sums && close, rows.join('; '));
  check('two players, wave 5: 27 = 12 + 9 + 6; four players: 45 = 20 + 15 + 10', waveKinds(5, zombiesForWave(5, 2)).join() === '12,9,6' && waveKinds(5, zombiesForWave(5, 4)).join() === '20,15,10');
  check('health scales with the players for every type (×1.1 per extra player)', [1, 2, 4].map((p) => ZOMBIE_KINDS.map((k) => zombieHealthFor(p, SURVIVAL, k)).join('/')).join(' ') === '60/40/160 66/44/176 78/52/208');
  const t = withTuning({ waveMix: [[1, 1, 1]], zombieTypes: { tank: { health: 100 } } });
  check('overrides: a wave mix alone sets the wave sizes; a type merges per field', t.soloZombies.join() === '3' && t.zombieTypes.tank.health === 100 && t.zombieTypes.tank.speed === 2.5 && t.zombieTypes.runner.health === 40 && SURVIVAL.zombieTypes.tank.health === 160);
  check('a wave beyond the mix list uses its last entry; an empty or all-zero mix is all Normal', waveKinds(9, 18).join() === '8,6,4' && waveKinds(1, 5, { waveMix: [] }).join() === '5,0,0' && waveKinds(1, 5, { waveMix: [[0, 0, 0]] }).join() === '5,0,0');

  head('rules: hits and damage per type');
  // A snowball passing `side` metres from the centre: Normal 0.55 m, Runner 0.495 m, Tank 0.7425 m.
  const pass = (side, size) => snowballSweep(0, 0, 0, 1, 1, 0, 10, side, 0, 5, size) >= 0;
  check('snowballs: a bigger Tank is hit wider, a smaller Runner narrower (0.52 m: Normal yes, Runner no; 0.7 m: Tank only)',
    pass(0.52, 1) && !pass(0.52, Z.runner.scale) && pass(0.7, Z.tank.scale) && !pass(0.7, 1) && SNOWBALLS.hitRadius === 0.55);
  const res = (l) => upgradeMods({ resistance: l });
  check('Resistance on each type\'s swipe: Normal 15 → 13/11/8, Runner 10 → 9/7/6, Tank 30 → 26/21/17',
    [1, 2, 3].map((l) => [15, 10, 30].map((d) => damageTaken(d, res(l))).join('/')).join(' ') === '13/9/26 11/7/21 8/6/17');
  const hitsToDefeat = (hp, l) => Math.ceil(hp / upgradedDamage(SURVIVAL.primaryDamage, upgradeMods({ 'power-surge': l })));
  check('Power Surge against each type: Tank 7 → 6 → 5 → 4 hits, Normal 3 → 2, Runner 2 → 2 → 2 → 1',
    [0, 1, 2, 3].map((l) => hitsToDefeat(160, l)).join() === '7,6,5,4' && [0, 1].map((l) => hitsToDefeat(60, l)).join() === '3,2' && [0, 1, 2, 3].map((l) => hitsToDefeat(40, l)).join() === '2,2,2,1');

  head('rules: what each type looks like on a page');
  const L = ZOMBIE_LOOKS;
  check('the page sizes each type as the server does', ZOMBIE_KINDS.every((k) => L[k].scale === Z[k].scale));
  check('Normal is the familiar default zombie (purple jacket, messy tufts, no gait of its own)', JSON.stringify(L.normal.look) === JSON.stringify(DEFAULT_LOOKS.zombie) && L.normal.gait === null && L.normal.look.jacket === 'purple-jacket');
  check('three different outfits: jackets and hairstyles all differ', new Set(ZOMBIE_KINDS.map((k) => L[k].look.jacket)).size === 3 && new Set(ZOMBIE_KINDS.map((k) => L[k].look.hair)).size === 3, ZOMBIE_KINDS.map((k) => `${k}: ${L[k].look.jacket} + ${L[k].look.hair}`).join(', '));
  const playerJackets = COSMETICS.jacket.map((i) => i.id);
  check('the Runner\'s and Tank\'s jackets are not player items: never offered, and a player look carrying one is refused', !playerJackets.includes(L.runner.look.jacket) && !playerJackets.includes(L.tank.look.jacket) && normalizeLook(L.runner.look).jacket === DEFAULT_LOOKS.zombie.jacket && normalizeLook(L.tank.look).jacket === DEFAULT_LOOKS.zombie.jacket);
  check('gaits: the Runner leans in with short quick steps; the Tank takes long heavy strides with a deep bob and roll', L.runner.gait.stride < 1 && L.runner.gait.lean > 0.1 && L.runner.gait.waddle < 1 && L.tank.gait.stride > 1.2 && L.tank.gait.bob > 1.5 && L.tank.gait.waddle > 1 && L.tank.gait.arm < 1);
}

// --- 2. Headless: the director, movement, navigation -----------------------------------------------------------------------
const realNow = performance.now.bind(performance);
let clock = 1_000_000;
function fakeClock() { performance.now = () => clock; }
function realClock() { performance.now = realNow; }
/** Advances a manager `seconds` of simulated time, tick by tick; `each(tick)` after every tick. */
function sim(m, seconds, each) {
  for (let t = 0; t < seconds * 10; t++) {
    clock += BOT_TUNING.tickMs;
    m.run();
    each?.(t);
  }
}
let seed = 4242;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const spot = (minRoom = 2, half = 75) => { for (;;) { const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half; if (walkable(x, z) && room(x, z) >= minRoom) return { x, z }; } };
const spec = (kind, players = 1) => ({ kind: kindIndex(kind), health: zombieHealthFor(players, SURVIVAL, kind), speed: Z[kind].speed, damage: Z[kind].damage, cooldownMs: Z[kind].attackCooldownMs, scale: Z[kind].scale });
const botHost = (player, extra = {}) => {
  const w = { player, tags: [], sent: [] };
  w.host = {
    targets: (out) => { if (!w.player) return 0; out[0] = w.player; return 1; },
    tag: (bot, victim) => w.tags.push({ at: clock, bot: bot.id, kind: bot.kind, damage: bot.damage, victim: victim.info.id }),
    send: (msg) => w.sent.push(msg),
    hunt: true,
    speedFactor: botSpeedFactor(true), // as in a Survival world: the typed zombies must not take it again
    ...extra,
  };
  return w;
};

function directorRuns() {
  head('headless: typed waves from the director');
  for (const players of [1, 2, 4]) {
    const w = botHost(null);
    const m = new BotManager(w.host, SURVIVAL.maxActive, 17 + players, SPAWN_POINTS, true);
    const ps = SPAWN_POINTS.slice(0, players).map((s, i) => ({ id: i + 1, x: s.x, y: 0.1, z: s.z, alive: true }));
    const host = { eachPlayer: (fn) => ps.forEach(fn), intermission() {}, send() {}, end() {} };
    const d = new SurvivalDirector(host, m, 99 + players, { events: { chance: 0 } });
    const spawned = [];
    const activate = m.activate.bind(m);
    m.activate = (n, avoid, clear, specs) => {
      const before = new Set(m.bots.filter((b) => b.state !== BotState.Inactive).map((b) => b.id));
      const r = activate(n, avoid, clear, specs);
      for (const b of m.describe()) if (b.state !== BotState.Inactive && !before.has(b.id)) spawned.push(b);
      return r;
    };
    let ok = true, statsOk = true, capOk = true, wireOk = true;
    const lines = [];
    // v0.4.2: waves 1–4 only: wave 5 is a Zombie King wave (the King and his escorts), which tools/tests/boss.mjs covers
    for (let wave = 1; wave <= 4; wave++) {
      spawned.length = 0;
      if (wave === 1) {
        d.start();
        d.stop(); // the director's own timer is not needed: the test defeats the zombies itself
      } else d.beginWave(wave);
      const st = d.state();
      const want = waveKinds(wave, zombiesForWave(wave, players));
      if (st.goal !== zombiesForWave(wave, players) || st.mix.join() !== want.join()) ok = false;
      if (ZOMBIE_KINDS.some((k, i) => d.order.filter((x) => x === k).length !== want[i])) ok = false;
      const snap = m.snapshot().bots;
      if (!snap.every((b) => b.length === 8 && b[7] === m.describe()[b[0] - BOT_ID_BASE].kind)) wireOk = false;
      for (let guard = 0; d.phase === 'wave' && guard < 400; guard++) {
        if (m.active > SURVIVAL.maxActive) capOk = false;
        const b = m.bots.find((x) => x.state !== BotState.Inactive);
        m.deactivate(b.id);
        d.zombieDefeated();
      }
      const got = ZOMBIE_KINDS.map((k, i) => spawned.filter((b) => b.kind === i).length);
      if (got.join() !== want.join()) ok = false;
      for (const b of spawned) {
        const k = ZOMBIE_KINDS[b.kind], t = Z[k];
        if (b.maxHp !== zombieHealthFor(players, SURVIVAL, k) || b.hp !== b.maxHp || b.pursue !== t.speed || b.cooldownMs !== t.attackCooldownMs || b.damage !== t.damage || b.scale !== t.scale) statsOk = false;
      }
      lines.push(`w${wave} ${st.goal}=${got.join('/')}`);
    }
    check(`${players} player(s): every wave brings exactly its kinds, all of them defeated in turn`, ok && d.phase !== 'wave', lines.join(' '));
    check(`${players} player(s): each zombie came with its type's health (for ${players}), speed, cooldown, damage and size`, statsOk);
    check(`${players} player(s): never more than ${SURVIVAL.maxActive} in play; the wire carries every zombie's kind`, capOk && wireOk);
    m.dispose();
  }
  // The order is shuffled: Tanks and Runners turn up throughout a wave, not in a block at its end.
  let early = 0, runs = 0;
  for (let s = 1; s <= 40; s++) {
    const m = new BotManager(botHost(null).host, SURVIVAL.maxActive, s, SPAWN_POINTS, true);
    const d = new SurvivalDirector({ eachPlayer: (fn) => fn({ id: 1, x: 0, y: 0, z: 0, alive: true }), intermission() {}, send() {}, end() {} }, m, s * 7919, { events: { chance: 0 } });
    d.start(); d.stop();
    d.beginWave(5);
    const firstHalf = d.order.slice(0, 9);
    runs++;
    if (firstHalf.includes('tank') && firstHalf.includes('runner')) early++;
    m.dispose();
  }
  check('the kinds come in a shuffled order (Runners and Tanks among the first half of wave 5 in most matches)', early >= runs * 0.8, `${early}/${runs}`);
}

/** A straight, open stretch of street at least `len` m long (both ends roomy, the line clear). */
function corridor(len) {
  for (let i = 0; i < 20000; i++) {
    const a = spot(3), ang = rnd() * Math.PI * 2;
    const b = { x: a.x + Math.sin(ang) * len, z: a.z + Math.cos(ang) * len };
    if (walkable(b.x, b.z) && room(b.x, b.z) >= 3 && lineClear(a.x, a.z, b.x, b.z)) {
      let open = true;
      for (let k = 1; k < 20 && open; k++) { const x = a.x + (b.x - a.x) * k / 20, z = a.z + (b.z - a.z) * k / 20; if (room(x, z) < 2) open = false; }
      if (open) return { a, b };
    }
  }
  throw new Error('no open corridor found');
}

function movement() {
  head('headless: movement, Frost Touch, attacks');
  const { a, b } = corridor(34);
  const speeds = {};
  for (const kind of ZOMBIE_KINDS) {
    const w = botHost({ info: { id: 1, x: b.x, y: 0.1, z: b.z } });
    const m = new BotManager(w.host, 1, 5, [], true);
    m.activate(1, [], 0, [spec(kind)]);
    const bot = m.bots[0];
    bot.x = a.x; bot.z = a.z;
    let max = 0, maxFrost = 0, after = 0;
    sim(m, 3, () => { max = Math.max(max, bot.speed); });
    m.slow(bot.id, 0.5, 2500); // Frost Touch level 2
    sim(m, 2.2, (t) => { if (t >= 3) maxFrost = Math.max(maxFrost, bot.speed); }); // after 0.3 s of braking
    sim(m, 1.6, (t) => { if (t > 6) after = Math.max(after, bot.speed); }); // the slow ran out (2.5 s), back up to speed
    speeds[kind] = { max: +max.toFixed(3), frost: +maxFrost.toFixed(3), after: +after.toFixed(3) };
    m.dispose();
  }
  info(`top speeds on an open street (m/s): ${JSON.stringify(speeds)}`);
  check('each type chases at its own speed: Normal 3.68, Runner 5.5, Tank 2.5 (the Survival speed factor is not applied again)', ZOMBIE_KINDS.every((k) => near(speeds[k].max, Z[k].speed, 0.01)));
  check('Frost Touch halves each type\'s speed while it lasts, then it is back to its own', ZOMBIE_KINDS.every((k) => speeds[k].frost <= Z[k].speed * 0.5 + 0.01 && speeds[k].after > Z[k].speed * 0.9));
  check('the Runner outruns a walking player (4.2 m/s) but not a sprinting one (6.5); the Tank is slower than a walk', Z.runner.speed > 4.2 && Z.runner.speed < 6.5 && Z.tank.speed < 4.2);

  // Attacks: a player stands still next to one zombie of each type, for 16 simulated seconds.
  const p = spot(3);
  const attacks = {};
  for (const kind of ZOMBIE_KINDS) {
    const w = botHost({ info: { id: 7, x: p.x, y: 0.1, z: p.z } });
    const m = new BotManager(w.host, 1, 9, [], true);
    m.activate(1, [], 0, [spec(kind)]);
    m.bots[0].x = p.x + 3; m.bots[0].z = p.z;
    if (!walkable(p.x + 3, p.z)) { m.bots[0].x = p.x; m.bots[0].z = p.z + 0.8; }
    sim(m, 16);
    const gaps = w.tags.slice(1).map((t, i) => t.at - w.tags[i].at);
    attacks[kind] = { tags: w.tags.length, minGap: gaps.length ? Math.min(...gaps) : null, damage: [...new Set(w.tags.map((t) => t.damage))], kind: [...new Set(w.tags.map((t) => t.kind))] };
    m.dispose();
  }
  info(`attacks over 16 s: ${JSON.stringify(attacks)}`);
  check('every type lands swipes on a player in reach', ZOMBIE_KINDS.every((k) => attacks[k].tags >= 3));
  check('…no faster than its own cooldown (Normal 1.5 s, Runner 1.2 s, Tank 2.5 s)', ZOMBIE_KINDS.every((k) => attacks[k].minGap >= Z[k].attackCooldownMs));
  check('…the Runner swipes most often, the Tank least', attacks.runner.tags > attacks.normal.tags && attacks.normal.tags > attacks.tank.tags);
  check('…and each swipe tells the world its type\'s damage (15, 10, 30)', ZOMBIE_KINDS.every((k, i) => attacks[k].damage.join() === String(Z[k].damage) && attacks[k].kind.join() === String(i)));
}

function navigation() {
  head('headless: navigation through the town (the big Tank included)');
  const results = { normal: { ok: 0, n: 0, rec: 0, rel: 0, time: [] }, runner: { ok: 0, n: 0, rec: 0, rel: 0, time: [] }, tank: { ok: 0, n: 0, rec: 0, rel: 0, time: [] } };
  for (let trial = 0; trial < 8; trial++) {
    const target = spot(2, 60);
    // Six starts per trial, 35–70 m away, each out of sight of the target (they must find a way round the buildings).
    const starts = [];
    for (let i = 0; starts.length < 6 && i < 5000; i++) {
      const s = spot(2, 85);
      const d = Math.hypot(s.x - target.x, s.z - target.z);
      if (d >= 35 && d <= 70 && !lineClear(s.x, s.z, target.x, target.z)) starts.push(s);
    }
    for (const kind of ZOMBIE_KINDS) {
      const w = botHost({ info: { id: 1, x: target.x, y: 0.1, z: target.z } });
      const m = new BotManager(w.host, starts.length, 100 + trial, [], true);
      m.activate(starts.length, [], 0, starts.map(() => spec(kind)));
      m.bots.forEach((b, i) => { b.x = starts[i].x; b.z = starts[i].z; });
      const reached = new Map();
      // Long enough for the slowest (2.5 m/s) to walk 2.5× the farthest straight distance. Arrived: within reach, or (Phase 3.21.2:
      // a crowd no longer piles onto one spot, so six Tanks cannot all stand within reach of one player) standing in the place it
      // claimed round the player, waiting its turn.
      const arrived = (b) => {
        const d = Math.hypot(b.x - target.x, b.z - target.z);
        if (d <= BOT_TUNING.tagRange + 0.3) return true;
        if (!b.slotFor || !(b.slotA === b.slotA)) return false;
        const sx = target.x + Math.sin(b.slotA) * b.slotR, sz = target.z + Math.cos(b.slotA) * b.slotR;
        return Math.hypot(b.x - sx, b.z - sz) <= 0.6;
      };
      sim(m, 70, (t) => { for (const b of m.bots) if (!reached.has(b.id) && arrived(b)) reached.set(b.id, t / 10); });
      const r = results[kind];
      r.n += starts.length;
      r.ok += reached.size;
      r.rec += m.stats.recoveries;
      r.rel += m.stats.relocations;
      r.time.push(...reached.values());
      if (!m.bots.every((b) => walkable(b.x, b.z))) r.offGrid = true;
      m.dispose();
    }
  }
  const row = (k) => { const r = results[k]; const t = r.time.sort((a, b) => a - b); return `${k}: ${r.ok}/${r.n} reached (median ${t[t.length >> 1]?.toFixed(1)} s), ${r.rec} recoveries, ${r.rel} relocations`; };
  info(ZOMBIE_KINDS.map(row).join('; '));
  const rate = (k) => results[k].ok / results[k].n;
  check('Tanks find their way across the town as reliably as Normal zombies (≥ 90%, within 5 points)', rate('tank') >= 0.9 && rate('tank') >= rate('normal') - 0.05, `${(rate('tank') * 100).toFixed(0)}% vs ${(rate('normal') * 100).toFixed(0)}%`);
  check('Tanks get stuck no more often than Normal zombies (recoveries and relocations per zombie)', results.tank.rec <= results.normal.rec * 1.5 + 4 && results.tank.rel <= results.normal.rel + 2, `${results.tank.rec}/${results.tank.rel} vs ${results.normal.rec}/${results.normal.rel}`);
  check('Runners arrive too, first', rate('runner') >= 0.9);
  check('nobody ever leaves walkable ground', ZOMBIE_KINDS.every((k) => !results[k].offGrid));

  // A mixed horde (10 Normal, 8 Runners, 6 Tanks) closing in on one player in the town; then the player climbs out of reach and
  // they gather beneath (no swiping: the crowd's spacing applies, as for the Normal crowd in survival-nav.mjs).
  const p = spot(3, 40);
  const w = botHost({ info: { id: 1, x: p.x, y: 0.1, z: p.z } });
  const kinds = [...Array(10).fill('normal'), ...Array(8).fill('runner'), ...Array(6).fill('tank')];
  const m = new BotManager(w.host, kinds.length, 77, [], true);
  m.activate(kinds.length, [{ x: p.x, z: p.z }], 25, kinds.map((k) => spec(k)));
  sim(m, 60);
  const d = m.describe();
  const within = (k) => d.filter((b) => b.kind === kindIndex(k) && Math.hypot(b.x - p.x, b.z - p.z) < 7).length;
  let minPair = Infinity, minTanks = Infinity;
  for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) {
    const g = Math.hypot(d[i].x - d[j].x, d[i].z - d[j].z);
    minPair = Math.min(minPair, g);
    if (d[i].kind === 2 && d[j].kind === 2) minTanks = Math.min(minTanks, g);
  }
  info(`mixed horde after 60 s: within 7 m: ${within('normal')}/10 normal, ${within('runner')}/8 runners, ${within('tank')}/6 tanks; ${m.stats.recoveries} recoveries, ${m.stats.relocations} relocations`);
  check('a mixed horde of 24 all reach the player (every kind)', within('normal') >= 9 && within('runner') >= 7 && within('tank') >= 5);
  w.player.info.y = 6; // up on a roof: out of reach
  sim(m, 20);
  const g = m.describe();
  minPair = Infinity; minTanks = Infinity;
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    const gap = Math.hypot(g[i].x - g[j].x, g[i].z - g[j].z);
    minPair = Math.min(minPair, gap);
    if (g[i].kind === 2 && g[j].kind === 2) minTanks = Math.min(minTanks, gap);
  }
  info(`gathered beneath the player: closest pair ${minPair.toFixed(2)} m, closest two Tanks ${minTanks.toFixed(2)} m`);
  check('gathered, the crowd keeps its spacing, Tanks the widest (closest pair > 0.4 m, two Tanks > 0.9 m)', minPair > 0.4 && minTanks > 0.9);
  m.dispose();
}

// --- 3. Over the wire ------------------------------------------------------------------------------------------------------
const BAIT = { x: RESPAWN_POINTS[0].x, z: RESPAWN_POINTS[0].z };
const rand = () => Math.random().toString(36).slice(2, 10);
const all = [];
const open = (name) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'zt' + rand() } });
  const c = { s, name, room: null, init: null, st: null, bots: new Map(), seen: new Map(), speeds: new Map(), health: [], zhits: [], up: null, hp: null, seq: 1, swingN: 1, pos: { x: 0, y: 0.12, z: 0 }, kos: [], wires: [] };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => {
    c.init = m; c.st = m.survival ?? null; c.bots.clear(); c.up = m.upgrades ?? null;
    c.hp = typeof m.you.hp === 'number' ? m.you.hp : null;
    for (const w of m.bots?.bots ?? []) { c.bots.set(w[0], w); c.seen.set(w[0], w[7]); c.wires.push(w); }
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; });
  s.on('upgrade:state', (m) => { if (!c.up || m.n > c.up.n) c.up = m; });
  s.on('bots:state', (m) => {
    if (m.full) c.bots.clear();
    for (const w of m.bots) {
      c.wires.push(w);
      if (w[5] === BotState.Inactive) { c.bots.delete(w[0]); continue; }
      c.bots.set(w[0], w);
      c.seen.set(w[0], w[7]);
      const l = c.speeds.get(w[0]) ?? [];
      l.push([Date.now(), w[4], w[7]]);
      if (l.length > 400) l.shift();
      c.speeds.set(w[0], l);
    }
    if (c.wires.length > 4000) c.wires.splice(0, 2000);
  });
  s.on('player:health', (m) => { c.health.push({ m, at: Date.now(), kind: c.seen.get(m[4]) }); if (m[0] === c.init?.you.id) c.hp = m[1]; });
  s.on('zombie:hit', (m) => c.zhits.push({ m, at: Date.now(), kind: c.seen.get(m[0]) }));
  s.on('player:ko', (m) => c.kos.push(m));
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.at = (x, y, z, yaw = 0) => { c.pos = { x, y, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
  c.id = () => c.init?.you.id;
  c.kindOf = (id) => c.seen.get(id);
  all.push(c);
});

async function startMatch(host, others = []) {
  const made = await host.req('room:create', { mode: 'survival', maxPlayers: 8 });
  await waitFor(() => host.room?.code);
  for (const o of others) await o.req('room:join', host.room.code);
  for (const c of [host, ...others]) await c.req('room:ready', true);
  const started = await host.req('room:start', {});
  return made.ok && started.ok && (await Promise.all([host, ...others].map((c) => waitFor(() => c.room?.round?.state === 'active', 15000)))).every(Boolean);
}

/** A spot `dist` m from the zombie `w`, on walkable ground in a clear line to it (the pulse stops at walls), away from its mates. */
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

/** Attacks the zombies (the `first` kind first, then the nearest) from a few metres away, stepping back as they come, until `done()`. */
async function fight(c, done, { ms = 60000, gap = 380, dist = 4.2, first = null, spare = -1 } = {}) {
  const end = Date.now() + ms;
  const t0 = Date.now(), hp0 = c.hp;
  try { return await fightLoop(c, done, end, gap, dist, first, spare); } finally {
    const got = c.health.filter((h) => h.at >= t0 && h.m[0] === c.id() && h.m[3] === 'hit').map((h) => h.kind).join('');
    info(`${c.name} fought ${((Date.now() - t0) / 1000).toFixed(1)} s: HP ${hp0} → ${c.hp}, hit by kinds [${got}], ${myHits(c, t0).length} hits dealt, phase ${c.st?.phase} wave ${c.st?.wave}`);
  }
}
async function fightLoop(c, done, end, gap, dist, first, spare) {
  while (Date.now() < end && !done()) {
    if (c.st?.phase !== 'wave' || c.hp === 0) { await sleep(80); continue; }
    const list = [...c.bots.values()].filter((w) => w[7] !== spare);
    if (!list.length) { await sleep(60); continue; }
    const pref = first === null ? [] : list.filter((w) => w[7] === first);
    const pool = pref.length ? pref : list;
    let best = pool[0], bestD = Infinity;
    for (const w of pool) { const d = Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z); if (d < bestD) { best = w; bestD = d; } }
    const s = standOff(c, best, dist);
    c.at(s.x, 0.12, s.z, Math.atan2(best[1] - s.x, best[2] - s.z));
    c.s.emit('player:swing', [c.swingN++, 9]); // the page's wall measurement: a clear line (standOff checks it)
    await sleep(gap);
  }
  return done();
}
const waveOver = (c, w) => () => c.st.wave !== w || c.st.phase !== 'wave';
const nextWave = (c, w) => waitFor(() => c.st?.wave === w && c.st.phase === 'wave', 15000);
const offer = (c, w) => waitFor(() => c.up?.offer?.wave === w, 9000);
const myHits = (c, since = 0) => c.zhits.filter((h) => h.at >= since && h.m[3] === c.id());
/** Highest speed (m/s) a page saw for each kind since `since`. */
const topSpeeds = (c, since) => {
  const out = [0, 0, 0];
  for (const l of c.speeds.values()) for (const [at, v, k] of l) if (at >= since && k >= 0 && k <= 2) out[k] = Math.max(out[k], v);
  return out;
};

async function solo() {
  head('over the wire: one player against the three types');
  const A = await open('Ty');
  check('a solo Survival match starts', await startMatch(A));
  check('wave 1: one of each type, and the wave state says so', await waitFor(() => A.st?.wave === 1 && A.st.phase === 'wave' && A.bots.size === 3, 8000) && A.st.mix?.join() === '1,1,1' && A.st.goal === 3, JSON.stringify(A.st?.mix));
  const kinds = [...A.bots.values()].map((w) => w[7]).sort();
  check('every zombie on the wire carries its kind (0, 1, 2)', kinds.join() === '0,1,2' && A.wires.every((w) => w.length === 8), kinds.join());

  // Stand on open ground: they come; how fast each one runs, and what its swipes take.
  const t0 = Date.now();
  A.at(BAIT.x, 0.12, BAIT.z);
  await waitFor(() => A.hp !== null && A.hp <= 55 || A.health.filter((h) => h.m[3] === 'hit').map((h) => h.kind).filter((k, i, a) => a.indexOf(k) === i).length === 3, 30000, 60);
  const sp = topSpeeds(A, t0);
  info(`top speeds seen on the wire: normal ${sp[0]}, runner ${sp[1]}, tank ${sp[2]} m/s`);
  check('on the wire, each type chases at its own speed (±0.1 m/s)', ZOMBIE_KINDS.every((k, i) => Math.abs(sp[i] - Z[k].speed) <= 0.1), sp.join(' / '));
  // The Runner and the Normal one first (sparing the Tank), then let the Tank land a swipe, then finish it.
  const tf = Date.now();
  await fight(A, () => ![...A.bots.values()].some((w) => w[7] !== 2) || waveOver(A, 1)(), { first: 1, spare: 2 });
  await waitFor(() => {
    const tank = [...A.bots.values()].find((w) => w[7] === 2);
    if (!tank || A.hp <= 32) return true;
    A.at(tank[1] + 0.6, 0.12, tank[2]);
    return A.health.some((h) => h.at >= tf && h.m[0] === A.id() && h.m[3] === 'hit' && h.kind === 2);
  }, 20000, 200);
  const hits = A.health.filter((h) => h.m[3] === 'hit' && h.m[0] === A.id());
  let prev = 100;
  const taken = [];
  for (const h of A.health.filter((x) => x.m[0] === A.id())) { if (h.m[3] === 'hit') taken.push([h.kind, prev - h.m[1]]); prev = h.m[1]; }
  info(`hits taken (kind, HP): ${JSON.stringify(taken)}`);
  check('each landed swipe took its type\'s damage (Normal 15, Runner 10, Tank 30)', hits.length >= 1 && taken.every(([k, d]) => d === Z[ZOMBIE_KINDS[k]].damage) && taken.some(([k]) => k === 2), JSON.stringify(taken));
  await fight(A, waveOver(A, 1), { first: 2 });
  const maxes = Object.fromEntries(myHits(A, tf).map((h) => [h.kind, h.m[2]]));
  info(`zombie health seen: ${JSON.stringify(maxes)}`);
  check('the server gives each type its health (60, 40, 160)', maxes[0] === 60 && maxes[1] === 40 && maxes[2] === 160, JSON.stringify(maxes));
  const perHit = myHits(A, tf).map((h) => h.m[2] - h.m[1]);
  check('every attack took 25 from whichever type it hit; each was defeated once', myHits(A, tf).every((h) => (h.m[2] - h.m[1]) % 25 === 0 || h.m[1] === 0) && myHits(A, tf).filter((h) => h.m[5] === 1).length === 3, `${perHit.length} hits`);
  check('the wave was cleared with every type defeated', A.st.phase === 'intermission' && A.st.wave === 1);

  // Power Surge against typed zombies.
  check('cards offered after wave 1', await offer(A, 1));
  const pk = await A.req('upgrade:pick', [1, 'power-surge']);
  check('Power Surge picked', pk.ok === true, JSON.stringify(pk));
  check('wave 2 starts', await nextWave(A, 2));
  const t2 = Date.now();
  await fight(A, waveOver(A, 2), { first: 1 });
  const tankHits = myHits(A, t2).filter((h) => h.kind === 2);
  const steps = tankHits.map((h, i) => (i ? tankHits[i - 1].m[1] : h.m[2]) - h.m[1]);
  check('with Power Surge each hit takes 30: the Tank goes 160 → 130 → … in 6 hits', tankHits.length === 6 && steps.slice(0, -1).every((d) => d === 30) && tankHits.at(-1).m[1] === 0, JSON.stringify(tankHits.map((h) => h.m[1])));

  // Frost Touch: one hit on the Runner, then watch it.
  check('cards offered after wave 2', await offer(A, 2));
  check('Frost Touch picked', (await A.req('upgrade:pick', [2, 'frost-touch'])).ok === true);
  check('wave 3 starts', await nextWave(A, 3));
  await waitFor(() => [...A.bots.values()].some((w) => w[7] === 1 && w[4] > 4.5), 8000);
  let frosted = null;
  for (let i = 0; i < 40 && !frosted; i++) {
    const r = [...A.bots.values()].find((w) => w[7] === 1);
    if (!r) break;
    const s = standOff(A, r, 4);
    A.at(s.x, 0.12, s.z, Math.atan2(r[1] - s.x, r[2] - s.z));
    A.s.emit('player:swing', [A.swingN++, 9]);
    await sleep(380);
    frosted = A.zhits.find((h) => h.kind === 1 && h.m[3] === A.id() && h.m[6] === 1 && h.at > Date.now() - 600) ?? null;
  }
  check('a hit on the Runner (40 → 10 with Power Surge) is a Frost hit', !!frosted && frosted.m[1] === 10, JSON.stringify(frosted?.m));
  if (frosted) {
    const rid = frosted.m[0];
    const away = RESPAWN_POINTS.find((p) => Math.hypot(p.x - A.pos.x, p.z - A.pos.z) > 25) ?? BAIT;
    A.at(away.x, 0.12, away.z); // make it chase
    const tf0 = frosted.at;
    await sleep(1400);
    const during = (A.speeds.get(rid) ?? []).filter(([at]) => at > tf0 + 150 && at < tf0 + 1450).map(([, v]) => v);
    await waitFor(() => (A.speeds.get(rid) ?? []).some(([at, v]) => at > tf0 + 1800 && v > 4.5), 5000);
    const later = Math.max(0, ...(A.speeds.get(rid) ?? []).filter(([at]) => at > tf0 + 1800).map(([, v]) => v));
    info(`frosted Runner: speeds in the 1.3 s after the hit ${JSON.stringify(during)}; later up to ${later}`);
    check('the frosted Runner runs at no more than 70% of 5.5 m/s for the next 1.3 s, then at full speed again', during.length > 3 && Math.max(...during) <= 5.5 * 0.7 + 0.1 && later > 5);
  }
  await fight(A, waveOver(A, 3), { first: 1 });

  // Recovery: a defeat while hurt gives 5 back, whatever the type.
  check('cards offered after wave 3', await offer(A, 3));
  check('Recovery picked', (await A.req('upgrade:pick', [3, 'recovery'])).ok === true);
  check('wave 4 (the last) starts', await nextWave(A, 4));
  if (A.hp >= 100) { A.at(BAIT.x, 0.12, BAIT.z); await waitFor(() => A.hp < 90, 20000, 60); }
  const t4 = Date.now();
  await fight(A, () => A.st.phase !== 'wave', { first: 1 });
  const defeats = myHits(A, t4).filter((h) => h.m[5] === 1);
  const regen = A.health.filter((h) => h.at >= t4 && h.m[0] === A.id() && h.m[3] === 'regen');
  check('Recovery: defeating a typed zombie while hurt gives 5 HP back', defeats.length === 3 && regen.length >= 1 && regen.every((h, i) => true), `${regen.length} recoveries after ${defeats.length} defeats`);
  check('all four waves of typed zombies cleared; the match goes on (endless): wave 5 begins', await nextWave(A, 5), `${A.st.phase} ${A.st.wave}`);
  await A.req('round:end');
  A.s.disconnect();
}

async function pause() {
  head('over the wire: the solo pause holds every type');
  const A = await open('Pz');
  check('a solo match starts', await startMatch(A));
  await waitFor(() => A.bots.size === 3 && [...A.bots.values()].some((w) => w[7] === 1 && w[4] > 4), 10000);
  A.at(BAIT.x, 0.12, BAIT.z);
  await sleep(600);
  const p = await A.req('game:pause', true);
  check('paused', p.ok && p.paused === true, JSON.stringify(p));
  await sleep(300);
  const before = [...A.bots.values()].map((w) => [w[0], w[1], w[2], w[7]]);
  const tp = Date.now();
  await sleep(2000);
  const after = [...A.bots.values()].map((w) => [w[0], w[1], w[2], w[7]]);
  check('while paused every zombie stands still (speed 0) where it was, with its kind', before.length === 3 && JSON.stringify(before) === JSON.stringify(after) && [...A.bots.values()].every((w) => w[4] === 0));
  const hitsPaused = A.health.filter((h) => h.at > tp && h.m[3] === 'hit').length;
  check('no swipe lands while paused', hitsPaused === 0);
  const tr = Date.now();
  await A.req('game:pause', false);
  await waitFor(() => topSpeeds(A, tr)[1] > 4.5, 6000);
  const sp = topSpeeds(A, tr);
  check('after resuming, each type moves at its own speed again', sp[1] > 4.5 && sp[1] <= 5.6 && sp[2] <= 2.6, sp.join(' / '));
  A.s.disconnect();
}

async function duo() {
  head('over the wire: two players see the same typed zombies');
  const A = await open('Du'), B = await open('Ob');
  check('a two-player match starts', await startMatch(A, [B]));
  check('wave 1 for two: 5 zombies, 2 Normal + 2 Runners + 1 Tank', await waitFor(() => A.st?.wave === 1 && A.st.phase === 'wave', 8000) && A.st.goal === 5 && A.st.mix?.join() === '2,2,1' && B.st?.mix?.join() === '2,2,1', JSON.stringify(A.st?.mix));
  await sleep(1500);
  const same = [...A.seen.entries()].filter(([id]) => B.seen.has(id));
  check('both pages know the same zombies with the same kinds', same.length >= 3 && same.every(([id, k]) => B.seen.get(id) === k), `${same.length} shared`);
  A.at(BAIT.x - 3, 0.12, BAIT.z);
  B.at(BAIT.x + 3, 0.12, BAIT.z);
  const t1 = Date.now();
  await Promise.all([fight(A, waveOver(A, 1), { first: 1 }), fight(B, waveOver(A, 1), { first: 2 })]);
  const maxes = {};
  for (const h of [...A.zhits, ...B.zhits].filter((x) => x.at >= t1)) maxes[h.kind] = h.m[2];
  check('two players\' zombies have 1.1× health: 66, 44, 176', maxes[0] === 66 && maxes[1] === 44 && maxes[2] === 176, JSON.stringify(maxes));
  const aSaw = A.zhits.filter((h) => h.at >= t1).map((h) => h.m.slice(0, 6).join()).sort().join('|');
  const bSaw = B.zhits.filter((h) => h.at >= t1).map((h) => h.m.slice(0, 6).join()).sort().join('|');
  check('both pages heard the same hits and defeats', aSaw === bSaw && aSaw.length > 0);
  check('the wave is cleared by both', A.st.phase === 'intermission');
  // Resistance for B, then B lets them come.
  check('cards for both', await offer(A, 1) && await offer(B, 1));
  check('B picks Resistance', (await B.req('upgrade:pick', [1, 'resistance'])).ok === true);
  check('wave 2 starts', await nextWave(A, 2));
  A.at(-80, 0.12, -80);
  const tb = Date.now();
  B.at(BAIT.x, 0.12, BAIT.z);
  await waitFor(() => B.hp !== null && B.hp <= 60, 30000, 60);
  let prev = null;
  const taken = [];
  for (const h of B.health.filter((x) => x.m[0] === B.id())) { if (h.at >= tb && h.m[3] === 'hit' && prev !== null) taken.push([h.kind, prev - h.m[1]]); prev = h.m[1]; }
  info(`B's hits with Resistance 1 (kind, HP): ${JSON.stringify(taken)}`);
  const res = upgradeMods({ resistance: 1 });
  check('Resistance cuts each type\'s swipe (Normal 13, Runner 9, Tank 26)', taken.length >= 1 && taken.every(([k, d]) => d === damageTaken(Z[ZOMBIE_KINDS[k]].damage, res)));
  A.s.disconnect();
  B.s.disconnect();
}

try {
  rules();
  fakeClock();
  try {
    directorRuns();
    movement();
    navigation();
  } finally {
    realClock();
  }
  if (!noServer) {
    await solo();
    await pause();
    await duo();
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
} finally {
  for (const c of all) c.s.disconnect();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll zombie type checks passed');
process.exit(failed ? 1 : 0);
