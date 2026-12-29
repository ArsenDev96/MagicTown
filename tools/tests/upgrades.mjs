// Phase 3.19.6 regression: Survival's between-wave upgrades (pure rules, then over the wire with raw Socket.IO clients).
//
//   node tools/tests/upgrades.mjs [serverUrl=http://localhost:3362/] [--part rules|solo|coop]   (the parts can run side by side, on one server)
//
// Two server set-ups, both with short waves. The main run offers every upgrade still open (upgradeCards 12: nine general, three of the weapon, a development-only
// override) so the test can pick exactly what it checks; the second run (`--cards 3`) uses the real three random cards:
//   PORT=3362 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":5000,"soloZombies":[2,2,2,2,2],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"zombieClearOfPlayers":12,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000,"boss":{"king":{"health":300}},"upgradeCards":12}' \
//   node server/index.ts
//   PORT=3363 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
//   SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":5000,"soloZombies":[2,2,2,2,2],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"zombieClearOfPlayers":12}' \
//   node server/index.ts                       then: node tools/tests/upgrades.mjs http://localhost:3363/ --cards 3
// Everything else (damage, health, immunity, cooldowns, the upgrades' own numbers) is as shared/survival.ts and
// shared/upgrades.ts say.
//
// Covers: random offers (three different cards, never one at its maximum, variety), valid and invalid picks (malformed, wrong
// wave, not offered, twice, outside an intermission, paused, another mode), stacking and maximum levels, the automatic pick,
// health (Vitality, Full Health to the upgraded maximum, Resistance, Regeneration, Recovery), damage (Power Surge), attack
// cooldown (Quick Pulse), reach (Long Reach), Frost Touch, two players' separate builds, elimination and revival, reconnecting,
// the solo pause freezing the choice, and the rematch reset.
import { io } from 'socket.io-client';
import { DEFAULT_WEAPON } from '../../shared/weapons.ts';
import { SURVIVAL, withTuning } from '../../shared/survival.ts';
import { BOT_TUNING } from '../../shared/bots.ts';
import { RESPAWN_POINTS } from '../../shared/respawn-points.ts';
import { PRIMARIES, primaryRange, SPECIES_STRENGTHS } from '../../shared/abilities.ts';
import {
  GENERAL_UPGRADE_IDS, UPGRADES, UPGRADE_DEFS, UPGRADE_IDS, WEAPON_UPGRADE_IDS, availableUpgrades, fitsWeapon, damageTaken, parsePick, rollOffer, upgradeMods, upgradedCooldownMs, upgradedDamage,
  upgradedIntervalMs, upgradedMaxHealth, upgradedRange,
} from '../../shared/upgrades.ts';

const args = process.argv.slice(2);
const server = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:3362/').replace(/\/?$/, '/');
const cardsArg = args.indexOf('--cards');
const part = args.includes('--part') ? args[args.indexOf('--part') + 1] : null;
const CARDS = cardsArg >= 0 ? Number(args[cardsArg + 1]) : 12;
/** What a player with the default weapon can get (Phase 3.21.9): the nine general upgrades and the Energy Pulse's own three. The other weapons': weapon-upgrades.mjs. */
const OURS = [...GENERAL_UPGRADE_IDS, ...WEAPON_UPGRADE_IDS[DEFAULT_WEAPON]];
/** A spot on open ground (the first respawn point), where zombies can reach a player standing still. */
const BAIT = { x: RESPAWN_POINTS[0].x, z: RESPAWN_POINTS[0].z };
const TUNING = { events: { chance: 0 }, intermissionMs: 5000, soloZombies: [2, 2, 2, 2, 2], maxActive: 2, waveMix: [[1, 0, 0]], zombieTypes: { normal: { health: 50 } }, zombieClearOfPlayers: 12, healthRespawnMinMs: 1500, healthRespawnMaxMs: 2000, boss: { king: { health: 300 } } };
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

// --- Pure rules (no server) ---------------------------------------------------------------------------------------------
function pure() {
  head('rules: definitions, stacking, limits');
  check('nine general upgrades and three per weapon, each with a name, a description and a maximum level', GENERAL_UPGRADE_IDS.length === 9 && UPGRADE_IDS.length === 18 && UPGRADE_IDS.every((id) => UPGRADE_DEFS[id].name && UPGRADE_DEFS[id].blurb && UPGRADE_DEFS[id].maxLevel >= 1));
  const max = Object.fromEntries(GENERAL_UPGRADE_IDS.map((id) => [id, UPGRADE_DEFS[id].maxLevel]));
  check('maximum levels as specified', JSON.stringify(max) === JSON.stringify({ vitality: 3, 'quick-pulse': 3, 'power-surge': 3, 'long-reach': 2, 'fast-feet': 3, resistance: 3, regeneration: 2, 'frost-touch': 2, recovery: 2 }), JSON.stringify(max));
  const none = upgradeMods({});
  check('no upgrades: every modifier neutral', none.healthBonus === 0 && none.cooldownFactor === 1 && none.damageFactor === 1 && none.rangeFactor === 1 && none.speedFactor === 1 && none.resistance === 0 && none.regenPerSecond === 0 && none.frostMs === 0 && none.healPerDefeat === 0);
  check('neutral modifiers leave every base value untouched', upgradedMaxHealth(100, none) === 100 && upgradedCooldownMs(650, none) === 650 && upgradedIntervalMs(320, none) === 320 && upgradedDamage(25, none) === 25 && upgradedRange(7.8, none) === 7.8 && damageTaken(15, none) === 15);
  const lv = (id, l) => upgradeMods({ [id]: l });
  check('Vitality: +25 max HP per level (125, 150, 175)', [1, 2, 3].map((l) => upgradedMaxHealth(100, lv('vitality', l))).join() === '125,150,175');
  check('Quick Pulse: 15% shorter cooldown per level (650 → 552.5, 455, 357.5 ms; server 320 → 272, 224, 176 ms)', [1, 2, 3].map((l) => upgradedCooldownMs(650, lv('quick-pulse', l)).toFixed(1)).join() === '552.5,455.0,357.5' && [1, 2, 3].map((l) => upgradedIntervalMs(320, lv('quick-pulse', l)).toFixed(1)).join() === '272.0,224.0,176.0');
  check('Power Surge: +20% damage per level (25 → 30, 35, 40)', [1, 2, 3].map((l) => upgradedDamage(25, lv('power-surge', l))).join() === '30,35,40');
  check('Long Reach: +15% reach per level, on the alien pulse\'s 7.8 m (8.97, 10.14 m)', [1, 2].map((l) => upgradedRange(7.8, lv('long-reach', l)).toFixed(2)).join() === '8.97,10.14');
  check('Fast Feet: +10% speed per level (1.1, 1.2, 1.3)', [1, 2, 3].map((l) => lv('fast-feet', l).speedFactor.toFixed(2)).join() === '1.10,1.20,1.30');
  check('Resistance: 15% less damage per level (a 15 HP swipe takes 13, 11, 8)', [1, 2, 3].map((l) => damageTaken(15, lv('resistance', l))).join() === '13,11,8');
  check('Regeneration: 1 HP/s per level', lv('regeneration', 1).regenPerSecond === 1 && lv('regeneration', 2).regenPerSecond === 2);
  check('Frost Touch: slows a hit zombie (level 1: 70% speed for 1.5 s; level 2: 50% for 2.5 s)', lv('frost-touch', 1).frostFactor === 0.7 && lv('frost-touch', 1).frostMs === 1500 && lv('frost-touch', 2).frostFactor === 0.5 && lv('frost-touch', 2).frostMs === 2500);
  check('Recovery: 5 HP per defeated zombie per level', lv('recovery', 1).healPerDefeat === 5 && lv('recovery', 2).healPerDefeat === 10);
  const over = upgradeMods(Object.fromEntries(GENERAL_UPGRADE_IDS.map((id) => [id, 99])));
  const top = upgradeMods(max);
  check('levels beyond the maximum count as the maximum (stacking stops)', JSON.stringify(over) === JSON.stringify(top));
  const L = UPGRADES.limits;
  check('safety limits hold at the maximum: cooldown ≥ 50% and ≥ 300 / 160 ms, reach ≤ 10.5 m, speed ≤ 1.3×, resistance ≤ 60%, a hit always takes ≥ 1',
    top.cooldownFactor >= L.minCooldownFactor && upgradedCooldownMs(650, top) >= L.minCooldownMs && upgradedIntervalMs(320, top) >= L.minServerIntervalMs
    && upgradedRange(7.8, top) <= L.maxRange && top.speedFactor <= L.maxSpeedFactor && top.resistance <= L.maxResistance && damageTaken(1, top) === 1,
    JSON.stringify(top));
  const fake = { cooldownFactor: 0.01, rangeFactor: 5, speedFactor: 1, damageFactor: 1, resistance: 0.99, healthBonus: 0, regenPerSecond: 0, frostFactor: 1, frostMs: 0, healPerDefeat: 0 };
  check('the apply functions keep their floors even with absurd modifiers', upgradedCooldownMs(650, fake) === 300 && upgradedIntervalMs(320, fake) === 160 && upgradedRange(7.8, fake) === 10.5 && damageTaken(15, fake) === 1);
  check('garbage levels are ignored (negative, fractional, text)', JSON.stringify(upgradeMods({ vitality: -3, resistance: 'x', 'fast-feet': 1.9, nope: 3 })) === JSON.stringify(upgradeMods({ 'fast-feet': 1 })));
  check('Long Reach applies once, on the strength-adjusted reach (never on the 2.6 m base twice)', upgradedRange(primaryRange('energy-pulse', 'aliens'), lv('long-reach', 2)) === PRIMARIES['energy-pulse'].range * SPECIES_STRENGTHS.alienPulseRange * 1.3);

  head('rules: random offers');
  let distinct = true, valid = true;
  const seen = new Map(OURS.map((id) => [id, 0]));
  for (let i = 0; i < 3000; i++) {
    const o = rollOffer({}, DEFAULT_WEAPON);
    if (o.length !== 3 || new Set(o).size !== 3) distinct = false;
    if (!o.every((id) => OURS.includes(id))) valid = false;
    for (const id of o) seen.set(id, seen.get(id) + 1);
  }
  const counts = GENERAL_UPGRADE_IDS.map((id) => seen.get(id)), own = WEAPON_UPGRADE_IDS[DEFAULT_WEAPON].map((id) => seen.get(id));
  check('three different, valid cards every time', distinct && valid);
  // 3 of 12 at random, then a weapon card in the place of one of three general ones where there was none (38% of the draws, Phase 3.21.9)
  check('every upgrade comes up, the general ones about equally often (624 ± 150 in 3000 offers), the weapon\'s own too (1132 ± 200)', counts.every((n) => n > 474 && n < 774) && own.every((n) => n > 932 && n < 1332), JSON.stringify(Object.fromEntries(seen)));
  const ownMax = Object.fromEntries(WEAPON_UPGRADE_IDS[DEFAULT_WEAPON].map((id) => [id, UPGRADE_DEFS[id].maxLevel]));
  const nearlyDone = { ...max, ...ownMax, recovery: 1 };
  check('an upgrade at its maximum level is never offered', [...Array(200)].every(() => !rollOffer({ ...max, 'fast-feet': 0, recovery: 0 }, DEFAULT_WEAPON).some((id) => ['vitality', 'resistance', 'long-reach'].includes(id))));
  check('fewer cards when fewer upgrades are open; none when all are at the maximum', rollOffer(nearlyDone, DEFAULT_WEAPON).join() === 'recovery' && rollOffer({ ...max, ...ownMax }, DEFAULT_WEAPON).length === 0 && availableUpgrades({ ...max, ...ownMax }, DEFAULT_WEAPON).length === 0);
  const seq = [0.99, 0.5, 0];
  check('the roll uses the random source it is given', rollOffer({}, DEFAULT_WEAPON, () => seq.shift()).join() === 'echo-pulse,resistance,vitality');
  check('a pick payload is [wave, upgrade id]; anything else is rejected', JSON.stringify(parsePick([2, 'vitality'])) === '[2,"vitality"]'
    && [null, 'vitality', [2], [0, 'vitality'], [1.5, 'vitality'], ['1', 'vitality'], [1, 'nope'], [1, 'vitality', 3], { wave: 1, id: 'vitality' }].every((p) => parsePick(p) === null));
}

// --- Over the wire --------------------------------------------------------------------------------------------------
const open = (name, session = 'up' + rand()) => new Promise((resolve, reject) => {
  const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session } });
  const c = {
    s, name, session, room: null, init: null, inits: 0, st: null, states: [], bots: new Map(), botSpeeds: new Map(), kos: [], respawns: [], seq: 1, swingN: 1,
    health: [], zhits: [], powerups: new Map(), taken: [], up: null, ups: [], swungBy: new Map(), hp: null, max: null, pos: { x: 0, y: 0.12, z: 0 },
  };
  s.on('room:state', (r) => { c.room = r; });
  s.on('world:init', (m) => {
    c.init = m; c.inits++; c.st = m.survival ?? null; c.bots.clear(); c.powerups.clear();
    c.hp = typeof m.you.hp === 'number' ? m.you.hp : null;
    c.up = m.upgrades ?? null;
    if (m.you.down === 0) { c.kos.length = 0; c.respawns.length = 0; } // a new round (or a page back in play): nobody is down
    c.max = m.upgrades ? upgradedMaxHealth(T.playerHealth, upgradeMods(m.upgrades.levels)) : null;
    for (const w of m.bots?.bots ?? []) c.bots.set(w[0], w);
    for (const p of m.powerups ?? []) c.powerups.set(p[0], p);
    if (c.room?.round) s.emit('round:loaded', c.room.round.id);
  });
  s.on('survival:state', (m) => { if (!c.st || m.n > c.st.n) c.st = m; c.states.push(m); });
  s.on('upgrade:state', (m) => { c.ups.push({ m, at: Date.now() }); if (!c.up || m.n > c.up.n) c.up = m; });
  s.on('bots:state', (m) => {
    if (m.full) c.bots.clear();
    for (const w of m.bots) {
      if (w[5] === 6) c.bots.delete(w[0]); else c.bots.set(w[0], w);
      const l = c.botSpeeds.get(w[0]) ?? [];
      l.push([Date.now(), w[4]]);
      if (l.length > 200) l.shift();
      c.botSpeeds.set(w[0], l);
    }
  });
  s.on('player:health', (m) => { c.health.push({ m, at: Date.now() }); if (m[0] === c.init?.you.id) { c.hp = m[1]; c.max = m[2]; } });
  s.on('zombie:hit', (m) => c.zhits.push({ m, at: Date.now() }));
  s.on('player:swung', (m) => { c.swungBy.set(m[0], (c.swungBy.get(m[0]) ?? 0) + 1); });
  s.on('powerup:spawned', (p) => c.powerups.set(p[0], p));
  s.on('powerup:taken', (m) => { c.powerups.delete(m[0]); c.taken.push(m); });
  s.on('player:ko', (m) => c.kos.push(m));
  s.on('player:respawn', (m) => { c.respawns.push(m); if (m[0] === c.init?.you.id) c.pos = { x: m[1], y: m[2], z: m[3] }; });
  s.on('connect_error', (e) => reject(new Error(e.message)));
  s.once('room:state', () => resolve(c));
  c.req = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
  c.pick = (wave, id) => c.req('upgrade:pick', [wave, id]);
  c.state = (st, ms = 9000) => waitFor(() => c.room?.round?.state === st, ms);
  c.at = (x, y, z, yaw = 0) => { c.pos = { x, y, z }; s.emit('player:move', [c.seq++, x, y, z, yaw, 0, 0, 0]); };
  c.id = () => c.init?.you.id;
  c.down = () => c.kos.filter((k) => k[0] === c.id()).length > c.respawns.filter((r) => r[0] === c.id()).length;
  c.level = (id) => c.up?.levels?.[id] ?? 0;
  c.offerFor = (wave) => waitFor(() => c.up?.offer?.wave === wave, 9000);
  c.healthIds = () => [...c.powerups.values()].filter((p) => p[1] === 'health').map((p) => p[0]);
});
const all = [];
const mk = async (name, session) => { const c = await open(name, session); all.push(c); return c; };

async function startMatch(host, others = [], mode = 'survival') {
  const made = await host.req('room:create', { mode, maxPlayers: 8 });
  await waitFor(() => host.room?.code);
  for (const o of others) await o.req('room:join', host.room.code);
  for (const c of [host, ...others]) await c.req('room:ready', true);
  const started = await host.req('room:start', {});
  const active = made.ok && started.ok && (await Promise.all([host, ...others].map((c) => c.state('active', 15000)))).every(Boolean);
  return { made, started, active };
}

/** The nearest zombie to `c`, or null. */
function nearest(c, pred = () => true) {
  let best = null, bestD = Infinity;
  for (const w of c.bots.values()) {
    if (!pred(w)) continue;
    const d = Math.hypot(w[1] - c.pos.x, w[2] - c.pos.z);
    if (d < bestD) { best = w; bestD = d; }
  }
  return best;
}

/** `c` stands next to the nearest zombie, facing it, and attacks until `done()` (or the time runs out). */
/** Out of every zombie's reach, high above the bait's spot: whoever is only waiting there cannot be hurt or draw the zombies elsewhere. */
const aloft = (c) => c.at(BAIT.x, 20, BAIT.z);
async function fight(c, done, ms = 40000, gap = 400) {
  const end = Date.now() + ms;
  while (Date.now() < end && !done()) {
    if (c.down() || c.st?.phase !== 'wave') { await sleep(80); continue; }
    // The King (wave 5) comes last and is fought from the Energy Pulse's distance: up close he would win.
    const king = c.st.boss?.id;
    const best = nearest(c, (w) => w[0] !== king) ?? nearest(c);
    if (!best) { await sleep(60); continue; }
    const ax = c.pos.x - best[1], az = c.pos.z - best[2];
    const al = Math.hypot(ax, az) || 1;
    const away = best[0] === king ? 7 : 1.1;
    const x = best[1] + (ax / al) * away, z = best[2] + (az / al) * away;
    c.at(x, 0.12, z, Math.atan2(best[1] - x, best[2] - z));
    c.s.emit('player:swing', best[0] === king ? [c.swingN++, 7.8] : c.swingN++);
    await sleep(gap);
  }
  return done();
}
const waveOver = (c, w) => () => c.st.wave !== w || c.st.phase !== 'wave';
/** Clears the current wave with these fighters. */
async function clearWave(fighters, ms = 45000) {
  const c = fighters[0];
  const w = c.st.wave;
  await Promise.all(fighters.map((f) => fight(f, waveOver(c, w), ms)));
  return c.st.phase === 'intermission';
}
/** Waits for the next wave to start (the intermission over). */
const nextWave = (c, w) => waitFor(() => c.st.wave === w && c.st.phase === 'wave', T.intermissionMs + 6000);

/** Stands still on open ground (`at`) until hit `n` more times; returns the new hits as [before, after]. */
async function takeHits(c, n, ms = 45000, at = BAIT) {
  if (at) c.at(at.x, 0.12, at.z);
  const id = c.id();
  let cursor = c.health.length;
  let prev = c.hp;
  const hits = [];
  await waitFor(() => {
    for (; cursor < c.health.length; cursor++) {
      const { m } = c.health[cursor];
      if (m[0] !== id) continue;
      if (m[3] === 'hit') hits.push([prev, m[1]]);
      prev = m[1];
    }
    return hits.length >= n || c.down();
  }, ms, 60);
  return hits.slice(0, n);
}

try {
  if (!part || part === 'rules') pure();
  if (CARDS < 12) await randomOffers();
  else {
    if (!part || part === 'solo') await soloRun();
    if (!part || part === 'coop') await coopRun();
  }
} catch (err) {
  failed++;
  console.log('FAIL  test crashed:', err);
} finally {
  for (const c of all) c.s.disconnect();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll upgrade checks passed');
process.exit(failed ? 1 : 0);

// --- The real three random cards (second server) ----------------------------------------------------------------------
async function randomOffers() {
  head('random offers from the server (three cards)');
  const A = await mk('Ran'), B = await mk('Dom');
  const m = await startMatch(A, [B]);
  check('a two-player match starts', m.active);
  const offers = [];
  for (let w = 1; w <= 4; w++) {
    await waitFor(() => A.st?.wave === w && A.st.phase === 'wave', 12000);
    A.at(0, 0.12, 0);
    B.at(4, 0.12, 0);
    await clearWave([A, B]);
    const got = await A.offerFor(w) && await B.offerFor(w);
    if (!got) { check(`wave ${w}: both players are offered cards`, false); break; }
    offers.push(A.up.offer.cards.join(), B.up.offer.cards.join());
    for (const c of [A, B]) {
      const o = c.up.offer;
      check(`wave ${w}, ${c.name}: three different valid cards, nothing picked, none at its maximum`, o.cards.length === 3 && new Set(o.cards).size === 3 && o.cards.every((id) => fitsWeapon(id, DEFAULT_WEAPON) && c.level(id) < UPGRADE_DEFS[id].maxLevel) && o.cards.some((id) => UPGRADE_DEFS[id].weapon) && o.picked === null, JSON.stringify(o));
    }
    const notOffered = UPGRADE_IDS.find((id) => !A.up.offer.cards.includes(id));
    const r1 = await A.pick(w, notOffered);
    check(`wave ${w}: a card that was not offered is refused`, !r1.ok && r1.code === 'not-offered', JSON.stringify(r1));
    // A picks its first card; B lets the time run out.
    const choice = A.up.offer.cards[0];
    const had = A.level(choice);
    const before = { ...B.up.levels };
    const bCards = [...B.up.offer.cards];
    const r2 = await A.pick(w, choice);
    check(`wave ${w}: one of our cards is accepted and applied`, r2.ok && r2.id === choice && r2.level === had + 1 && await waitFor(() => A.level(choice) === had + 1, 2000), JSON.stringify(r2));
    await nextWave(A, w + 1);
    const auto = B.ups.map((u) => u.m).find((u) => u.offer?.wave === w && u.offer.auto);
    check(`wave ${w}: the time ran out: B got one of B's own cards, automatically`, !!auto && bCards.includes(auto.offer.picked) && (auto.levels[auto.offer.picked] ?? 0) === (before[auto.offer.picked] ?? 0) + 1, JSON.stringify(auto?.offer));
    check(`wave ${w}: no cards stay open in the next wave`, A.up.offer === null && B.up.offer === null);
  }
  check('the offers vary (not the same three cards every time)', new Set(offers).size >= 3, JSON.stringify(offers));
  const total = (c) => Object.values(c.up.levels).reduce((a, b) => a + b, 0);
  check('each player gained exactly one level per intermission', total(A) === offers.length / 2 && total(B) === offers.length / 2, `${total(A)} / ${total(B)}`);
  await A.req('round:end');
}

// --- Every upgrade, deterministically (all open upgrades offered) -----------------------------------------------------
async function soloRun() {
  // ===== Match 1: solo — Vitality to its maximum, Power Surge, Full Health, refusals, pause, rematch =====
  head('solo: the cards and the rules of picking');
  const A = await mk('Ava');
  const m1 = await startMatch(A);
  check('a solo Survival match starts', m1.active);
  check('world:init carries our (empty) upgrades and no cards', !!A.init.upgrades && Object.keys(A.init.upgrades.levels).length === 0 && A.init.upgrades.offer === null, JSON.stringify(A.init.upgrades));
  check('our health starts at the base maximum', A.hp === T.playerHealth);
  const early = await A.pick(1, 'vitality');
  check('no pick during a wave (no cards open)', !early.ok && early.code === 'no-offer', JSON.stringify(early));
  const bad = await Promise.all([A.req('upgrade:pick', 'vitality'), A.req('upgrade:pick', [1]), A.req('upgrade:pick', [1, 'super-jump']), A.req('upgrade:pick', null)]);
  check('malformed picks are refused', bad.every((r) => !r.ok && r.code === 'bad-request'), JSON.stringify(bad));
  A.at(0, 0.12, 0);
  check('wave 1 cleared', await clearWave([A]));
  check('cards for wave 1 arrive at the intermission', await A.offerFor(1));
  const o1 = A.up.offer;
  check(`every upgrade still open is offered (test server: ${CARDS} cards), none picked`, o1.cards.length === 12 && new Set(o1.cards).size === 12 && o1.picked === null, JSON.stringify(o1));
  const stale = await A.pick(2, 'vitality');
  check('a pick for another wave is refused (stale)', !stale.ok && stale.code === 'stale', JSON.stringify(stale));
  // The solo pause freezes the choice: no pick while paused, and the intermission does not run out.
  const p = await A.req('game:pause', true);
  check('the solo match pauses during the intermission', p.ok && p.paused === true, JSON.stringify(p));
  const paused = await A.pick(1, 'vitality');
  check('no pick while paused', !paused.ok && paused.code === 'paused', JSON.stringify(paused));
  await sleep(T.intermissionMs + 600);
  check('the selection time is frozen: still the intermission, cards still open, nothing chosen for us', A.st.phase === 'intermission' && A.st.wave === 1 && A.up.offer?.picked === null && !A.ups.some((u) => u.m.offer?.auto));
  await A.req('game:pause', false);
  const hpBefore = A.hp;
  const r1 = await A.pick(1, 'vitality');
  check('after resuming, an offered card is accepted (Vitality 1)', r1.ok && r1.id === 'vitality' && r1.level === 1, JSON.stringify(r1));
  check('Vitality: maximum 125 and +25 health at once (all pages hear it)', await waitFor(() => A.max === 125 && A.hp === Math.min(125, hpBefore + 25), 2000) && A.health.some(({ m }) => m[0] === A.id() && m[3] === 'upgrade'), `${A.hp}/${A.max}`);
  check('our levels arrive with the choice marked', await waitFor(() => A.level('vitality') === 1 && A.up.offer?.picked === 'vitality' && !A.up.offer.auto, 2000), JSON.stringify(A.up));
  const twice = await A.pick(1, 'vitality');
  const other = await A.pick(1, 'power-surge');
  check('a second pick in the same intermission is refused (same card or another)', !twice.ok && twice.code === 'already-picked' && !other.ok && other.code === 'already-picked', JSON.stringify([twice, other]));
  check('still level 1 (no duplicate application)', A.level('vitality') === 1 && A.max === 125);
  check('the next wave starts when the intermission ends; the cards close', await nextWave(A, 2) && await waitFor(() => A.up.offer === null, 2000));
  const lateP = await A.pick(1, 'power-surge');
  check('a late pick after the intermission is refused', !lateP.ok && (lateP.code === 'no-offer'), JSON.stringify(lateP));

  head('solo: stacking to the maximum level');
  for (const w of [2, 3]) {
    await clearWave([A]);
    await A.offerFor(w);
    const r = await A.pick(w, 'vitality');
    check(`wave ${w}: Vitality ${w}`, r.ok && r.level === w && await waitFor(() => A.max === T.playerHealth + 25 * w, 2000), `${JSON.stringify(r)} max ${A.max}`);
    await nextWave(A, w + 1);
  }
  await clearWave([A]);
  await A.offerFor(4);
  check('an upgrade at its maximum level is no longer offered (11 cards left)', !A.up.offer.cards.includes('vitality') && A.up.offer.cards.length === 11, JSON.stringify(A.up.offer.cards));
  const maxed = await A.pick(4, 'vitality');
  check('picking it anyway is refused (not offered)', !maxed.ok && maxed.code === 'not-offered', JSON.stringify(maxed));
  const ps = await A.pick(4, 'power-surge');
  check('Power Surge 1 accepted', ps.ok && ps.level === 1);
  await nextWave(A, 5);

  head('solo: damage, Full Health to the upgraded maximum');
  A.zhits.length = 0;
  // Stand still until hit, then take a Full Health pickup: it restores the upgraded maximum (175).
  // Wave 5 is a Zombie King wave (since v0.4.1): the hit may be his (25) instead of a Normal zombie's (15); player:health names the attacker.
  const from = A.health.length;
  const hits = await takeHits(A, 1);
  const by = A.health.slice(from).find(({ m }) => m[0] === A.id() && m[3] === 'hit')?.m[4];
  const byKing = by !== undefined && by === A.st.boss?.id;
  const full = byKing ? T.boss.king.damage : T.zombieTypes.normal.damage;
  check(`a hit still takes the attacker's whole damage (${byKing ? 'the King' : 'a zombie'}: ${full}, no Resistance)`, hits.length === 1 && hits[0][0] - hits[0][1] === Math.min(hits[0][0], full), JSON.stringify(hits));
  const hid = A.healthIds()[0];
  const spot = A.powerups.get(hid);
  A.at(spot[2], spot[3] + 0.12, spot[4]);
  await sleep(200);
  A.s.emit('powerup:collect', hid);
  check('Full Health restores the upgraded maximum health (175)', await waitFor(() => A.hp === 175 && A.max === 175, 3000), `${A.hp}/${A.max}`);
  await clearWave([A]);
  const firstHit = A.zhits.map((h) => h.m).find((h) => h[3] === A.id() && h[2] === T.zombieTypes.normal.health && h[1] < T.zombieTypes.normal.health);
  check('Power Surge: a hit takes 30 instead of 25', !!firstHit && firstHit[2] - firstHit[1] === 30, JSON.stringify(firstHit));
  // Endless (Phase 3.19.8): wave 5 is not the last; its intermission offers cards too. The host then ends the match.
  check('no victory after wave 5: its intermission offers cards too (endless)', await waitFor(() => A.st.phase === 'intermission' && A.st.wave === 5 && A.up?.offer?.wave === 5, 8000) && !A.room.round?.survival);
  await A.req('round:end');
  check('the host ends the match: results', await waitFor(() => A.room.round?.survival?.result === 'ended', 8000));

  head('rematch: every upgrade resets');
  const again = await A.req('round:rematch');
  check('Play Again starts a new round', again.ok && await waitFor(() => A.inits >= 2 && A.st?.wave === 1, 15000));
  check('no levels, no cards, base maximum health', Object.keys(A.up.levels).length === 0 && A.up.offer === null && A.hp === T.playerHealth && A.max === T.playerHealth, JSON.stringify({ up: A.up, hp: A.hp, max: A.max }));
  await A.req('room:end');
  A.s.disconnect();
}

async function coopRun() {
  // ===== Match 2: two players — separate builds, Long Reach, Quick Pulse, Resistance, Frost Touch, Regeneration, auto pick =====
  head('co-op: baselines (no upgrades)');
  const P = await mk('Pia'), Q = await mk('Quinn');
  const m2 = await startMatch(P, [Q]);
  check('a two-player match starts', m2.active);
  await waitFor(() => P.st?.wave === 1 && P.bots.size > 0);
  // Quick Pulse baseline: eight swings 240 ms apart, away from everyone; Q counts what the server accepted (player:swung).
  const swingTest = async (c, observer, n = 8, gap = 240) => {
    const before = observer.swungBy.get(c.id()) ?? 0;
    c.at(-60, 0.12, -60);
    for (let i = 0; i < n; i++) { c.s.emit('player:swing', c.swingN++); await sleep(gap); }
    await sleep(300);
    return (observer.swungBy.get(c.id()) ?? 0) - before;
  };
  const base = await swingTest(P, Q);
  check('without Quick Pulse, swings 240 ms apart are partly dropped (Energy Pulse: one per 320 ms)', base >= 3 && base <= 6, `${base}/8 accepted`);
  // Long Reach baseline: a still zombie 9.6 m away, in front, is out of the 7.8 m reach.
  const reachTest = async (c, bait) => {
    bait.at(BAIT.x, 0.12, BAIT.z);
    aloft(c); // until it is its turn
    // A zombie swiping at the bait: next to it and (nearly) standing still.
    const near = (w) => w[4] <= 0.5 && Math.hypot(w[1] - BAIT.x, w[2] - BAIT.z) < 1.6;
    const still = await waitFor(() => !!nearest(c, near), 45000);
    const z = nearest(c, near);
    if (!still || !z) return null;
    // Stand 9.6 m from it, on the far side from the bait, facing it.
    const ax = z[1] - BAIT.x, az = z[2] - BAIT.z, al = Math.hypot(ax, az) || 1;
    const x = z[1] + (ax / al) * 9.6, zz = z[2] + (az / al) * 9.6;
    c.at(x, 0.12, zz, Math.atan2(z[1] - x, z[2] - zz));
    await sleep(120);
    const n0 = c.zhits.length;
    c.s.emit('player:swing', [c.swingN++, 20]);
    await sleep(700);
    if (c.down() || bait.down()) return null; // no fair test
    const hit = c.zhits.slice(n0).some(({ m }) => m[3] === c.id());
    return hit;
  };
  const reach0 = await reachTest(P, Q);
  check('without Long Reach, a zombie 9.6 m away is not reached', reach0 === false, String(reach0));
  P.at(0, 0.12, 0); Q.at(3, 0.12, 0);
  check('wave 1 cleared together', await clearWave([P, Q]));
  check('both get their own cards', await P.offerFor(1) && await Q.offerFor(1));
  const r21 = await P.pick(1, 'long-reach');
  check('P takes Long Reach 1; Q chooses nothing', r21.ok && r21.level === 1);
  const qBefore = Object.keys(Q.up.levels).length;
  check('the next wave starts on time', await nextWave(P, 2));
  const qAuto = Q.ups.map((u) => u.m).find((u) => u.offer?.wave === 1 && u.offer.auto);
  check('automatic pick: Q got one of Q\'s offered cards, applied once', !!qAuto && qAuto.offer.cards.includes(qAuto.offer.picked) && Object.values(qAuto.levels).reduce((a, b) => a + b, 0) === qBefore + 1, JSON.stringify(qAuto?.offer?.picked));
  check('each player\'s build is their own (P has only Long Reach)', JSON.stringify(P.up.levels) === '{"long-reach":1}', JSON.stringify(P.up.levels));
  const qAutoId = qAuto?.offer?.picked;
  await clearWave([P, Q]);
  await P.offerFor(2); await Q.offerFor(2);
  const r22 = await P.pick(2, 'long-reach');
  const qRes = Q.up.offer.cards.includes('resistance') ? 'resistance' : null;
  const r22q = qRes ? await Q.pick(2, 'resistance') : { ok: false };
  check('P: Long Reach 2 (its maximum); Q: Resistance', r22.ok && r22.level === 2 && r22q.ok, JSON.stringify([r22, r22q, qAutoId]));
  await nextWave(P, 3);

  head('co-op: Long Reach and Resistance in play');
  const reach2 = await reachTest(P, Q);
  check('with Long Reach 2 (10.14 m), the zombie 9.6 m away is reached', reach2 === true, String(reach2));
  // Q is the bait: zombies swipe at Q, standing still. With Resistance 1 (or more, if it was also the automatic pick) a swipe takes less.
  const qMods = upgradeMods(Q.up.levels);
  aloft(P);
  const qHits = await takeHits(Q, 2);
  const want = damageTaken(T.zombieTypes.normal.damage, qMods);
  check(`Resistance: a zombie's swipe takes ${want} instead of 15`, qHits.length === 2 && qHits.every(([a, b]) => b === Math.max(0, a - want)), JSON.stringify(qHits));
  await clearWave([P, Q]);
  await P.offerFor(3); await Q.offerFor(3);
  check('Long Reach at its maximum is no longer offered to P (still to Q)', !P.up.offer.cards.includes('long-reach') && (Q.level('long-reach') >= 2 || Q.up.offer.cards.includes('long-reach')));
  const r23 = await P.pick(3, 'quick-pulse');
  const r23q = await Q.pick(3, Q.up.offer.cards.includes('frost-touch') ? 'frost-touch' : Q.up.offer.cards[0]);
  check('P: Quick Pulse 1; Q: Frost Touch', r23.ok && r23q.ok && Q.level('frost-touch') >= 1, JSON.stringify([r23, r23q]));
  await nextWave(P, 4);

  head('co-op: Frost Touch');
  // Q hits a zombie (not defeating it: the first hit of a fresh zombie, 50 HP): it is marked frozen and moves slower for a while.
  Q.zhits.length = 0;
  let frozen = null;
  await fight(Q, () => { frozen = Q.zhits.map((h) => h).find(({ m }) => m[3] === Q.id() && m[5] === 0); return !!frozen || Q.st.phase !== 'wave'; }, 20000, 500);
  const fMods = upgradeMods(Q.up.levels);
  check('a zombie hit by Frost Touch is marked frozen on every page', !!frozen && frozen.m[6] === 1 && P.zhits.some(({ m }) => m[0] === frozen.m[0] && m[6] === 1), JSON.stringify(frozen?.m));
  if (frozen) {
    Q.at(Q.pos.x + 25, 0.12, Q.pos.z); // step away: it chases (slowly)
    await sleep(Math.min(fMods.frostMs - 300, 1300));
    const speeds = (Q.botSpeeds.get(frozen.m[0]) ?? []).filter(([t]) => t > frozen.at && t < frozen.at + fMods.frostMs - 100).map(([, v]) => v);
    const cap = BOT_TUNING.pursueSpeed * SPECIES_STRENGTHS.zombieSpeed * fMods.frostFactor + 0.15;
    check(`the frozen zombie moves at most ${Math.round(fMods.frostFactor * 100)}% of its chase speed (≤ ${cap.toFixed(2)} m/s)`, speeds.length > 0 && Math.max(...speeds) <= cap, JSON.stringify(speeds));
  }
  P.at(0, 0.12, 0);
  await clearWave([P, Q]);
  await P.offerFor(4); await Q.offerFor(4);
  const r24 = await P.pick(4, 'quick-pulse');
  const r24q = await Q.pick(4, 'regeneration');
  check('P: Quick Pulse 2; Q: Regeneration', r24.ok && r24.level === 2 && r24q.ok, JSON.stringify([r24, r24q]));
  await nextWave(P, 5);

  head('co-op: Quick Pulse and Regeneration in play');
  const fast = await swingTest(P, Q);
  check('with Quick Pulse 2 (one per 224 ms), all eight swings 240 ms apart are accepted', fast === 8, `${fast}/8 (baseline ${base}/8)`);
  // Q gets hit, then heals by itself at 1 HP per second.
  aloft(P);
  const qHurt = await takeHits(Q, 2);
  Q.at(BAIT.x, 20, BAIT.z); // out of reach (high up), so no zombie interrupts the healing
  const h0 = Q.hp, t0 = Date.now();
  check('Q was hurt before the regeneration check', qHurt.length === 2 && h0 < Q.max - 3, `${h0}/${Q.max}`);
  const regenRate = upgradeMods(Q.up.levels).regenPerSecond;
  await sleep(3200);
  const gained = Q.hp - h0;
  const regens = Q.health.filter(({ m, at }) => m[0] === Q.id() && m[3] === 'regen' && at > t0);
  check(`Regeneration: about ${regenRate} HP per second, as small 'regen' updates`, gained >= 3 * regenRate - 1 && gained <= 3.2 * regenRate + 1 && regens.length >= 2 && regens.every(({ m }) => m[1] <= m[2]), `+${gained} in 3.2 s (${regens.length} updates)`);
  P.at(0, 0.12, 0); Q.at(3, 0.12, 0);
  await clearWave([P, Q]);
  check('no victory after wave 5: cards after it too (endless)', await waitFor(() => P.st.phase === 'intermission' && P.st.wave === 5 && P.up?.offer?.wave === 5, 8000) && !P.room.round?.survival);
  await P.req('round:end');
  await waitFor(() => P.room.round?.survival?.result === 'ended', 8000);

  // ===== Match 3 (rematch): reset, Recovery, elimination and revival keep upgrades, reconnecting =====
  head('rematch (co-op): reset, Recovery, elimination keeps upgrades');
  const again2 = await P.req('round:rematch');
  check('Play Again', again2.ok && await waitFor(() => P.st?.wave === 1 && P.st.phase === 'wave' && Q.st?.wave === 1, 15000));
  check('both builds are empty again', Object.keys(P.up.levels).length === 0 && Object.keys(Q.up.levels).length === 0 && P.max === T.playerHealth && Q.max === T.playerHealth);
  P.at(0, 0.12, 0); Q.at(3, 0.12, 0);
  await clearWave([P, Q]);
  await P.offerFor(1); await Q.offerFor(1);
  const r31 = await P.pick(1, 'recovery');
  const r31q = await Q.pick(1, 'vitality');
  check('P: Recovery; Q: Vitality', r31.ok && r31q.ok && await waitFor(() => Q.max === 125, 2000));
  await nextWave(P, 2);
  // P gets hurt, then defeats zombies: each defeat gives 5 HP back. Q stands still until eliminated.
  aloft(Q);
  check('P is hurt first', (await takeHits(P, 1)).length === 1);
  const pBefore = P.health.length;
  P.at(P.pos.x, 20, P.pos.z); // out of the zombies' reach until Q is down (so the wave is not lost)
  const qDown = (async () => { Q.at(BAIT.x, 0.12, BAIT.z); return waitFor(() => Q.down(), 60000, 100); })();
  check('Q is eliminated (stood still)', await qDown, `Q ${Q.hp}/${Q.max}`);
  await clearWave([P]);
  const recov = P.health.slice(pBefore).filter(({ m }) => m[0] === P.id() && m[3] === 'regen');
  const defeats = P.zhits.filter(({ m, at }) => m[3] === P.id() && m[5] === 1 && at > (P.health[pBefore]?.at ?? 0));
  check('Recovery: +5 HP when P defeats a zombie while hurt', recov.length >= 1 && defeats.length >= 1 && recov.every(({ m }) => m[1] <= m[2]), `${recov.length} recoveries / ${defeats.length} defeats: ${JSON.stringify(recov.map(({ m }) => m[1]))}`);
  check('Q returns at the intermission with its upgrades (max 125) and the revive health', await waitFor(() => !Q.down() && Q.hp === T.reviveHealth && Q.max === 125, 4000) && Q.level('vitality') === 1, `${Q.hp}/${Q.max}`);
  check('the eliminated player is offered cards too', await Q.offerFor(2) && Q.up.offer.picked === null);

  head('reconnecting during the intermission');
  const sess = P.session;
  await P.offerFor(2);
  const pCards = P.up.offer.cards.join();
  P.s.disconnect();
  await sleep(300);
  const P2 = await mk('Pia', sess);
  check('the returning page gets its levels and the open cards in world:init', await waitFor(() => P2.inits >= 1 && P2.init?.upgrades, 6000) && P2.init.upgrades.levels.recovery === 1 && P2.init.upgrades.offer?.wave === 2 && P2.init.upgrades.offer.cards.join() === pCards && P2.init.upgrades.offer.picked === null, JSON.stringify(P2.init?.upgrades));
  check('…and its upgraded health state', P2.init.you.hp > 0);
  const r32 = await P2.pick(2, 'fast-feet');
  check('it can pick after reconnecting (Fast Feet 1 → 1.1× speed for its page)', r32.ok && await waitFor(() => P2.level('fast-feet') === 1, 2000) && upgradeMods(P2.up.levels).speedFactor === 1.1, JSON.stringify(r32));
  const r32b = await Q.pick(2, 'vitality');
  check('Q (revived) picks Vitality 2: maximum 150', r32b.ok && await waitFor(() => Q.max === 150, 2000));
  const r32c = await P2.pick(2, 'resistance');
  check('the reconnected page still cannot pick twice', !r32c.ok && r32c.code === 'already-picked');
  const ended = await P2.req('round:end');
  if (!ended.ok) await Q.req('round:end'); // the host may have moved to Q while P's page was away
  check('the host ends the match', await P2.state('results', 6000));

  head('other modes have no upgrades');
  const F1 = await mk('Ffa'), F2 = await mk('Fay');
  const mf = await startMatch(F1, [F2], 'free-for-all');
  const ffaPick = await F1.pick(1, 'vitality');
  check('Free-for-All: no upgrades in world:init, and a pick is refused', mf.active && F1.init.upgrades === undefined && !ffaPick.ok && ffaPick.code === 'not-survival', JSON.stringify(ffaPick));
  check('Free-for-All pages never get upgrade messages', F1.ups.length === 0 && F2.ups.length === 0);
  await F1.req('round:end');
}
