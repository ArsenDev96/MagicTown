// Phase 3.21.10: Survival's random wave events (shared/events.ts): when they come, and what each one does, in real Survival rooms inside this process.
//
//   node --disable-warning=ExperimentalWarning tools/tests/events.mjs [port=3150] [--only=2,3]
//
// Sections: 1 rules (chance, restrictions, mixes, cooldown limits); 2 the director over many waves (no sockets); 3 Supercharged with the three weapons;
// 4 Supply Drop; 5 Golden Zombie; 6 two players, pause, reconnect, rematch, defeat. They do not depend on each other: --only runs some of them, so
// several runs on different ports can share the work (each about 20 s or less). A test names its events with SURVIVAL_TUNING's `events.plan`.
import { bossEscorts, HIT_GOLD, isBossWave, SURVIVAL, waveKinds, wavePower, withTuning, zombieHealthFor, zombiesForWave, zombieTypeAt } from '../../shared/survival.ts';
import { eventAllowed, eventCooldownFactor, eventMix, rollWaveEvent, supplyKinds, WAVE_EVENT_DEFS, WAVE_EVENT_IDS, WAVE_EVENTS } from '../../shared/events.ts';
import { NO_MODS, UPGRADES, UPGRADE_IDS, upgradedCooldownMs, upgradedIntervalMs, upgradeMods, withCooldownFactor } from '../../shared/upgrades.ts';
import { WEAPON_IDS, WEAPONS } from '../../shared/weapons.ts';
import { POWERUP_POINTS } from '../../shared/powerup-points.ts';
import { SPAWN_POINTS } from '../../shared/protocol.ts';
import { BotState } from '../../shared/bots.ts';
import { BotManager } from '../../server/bots.ts';
import { room as roomAt, walkable } from '../../server/navigation.ts';
import { HEALTH_SPOTS, SurvivalDirector } from '../../server/survival.ts';
import { sleep, survivalRooms, waitFor } from './survival-rooms.mjs';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 3150);
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').map(Number);
const want = (n) => !only || only.includes(n);
let failed = 0, passed = 0, section = '';
const check = (name, ok, extra = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra !== '' ? '  ' + extra : ''}`); };
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const S = (v) => JSON.stringify(v);
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const sum = (l) => l.reduce((a, b) => a + b, 0);

if (want(1)) {
  head('1 rules');
  check('from wave 3, 30%, six events, each with a name, an icon and one line', WAVE_EVENTS.firstWave === 3 && WAVE_EVENTS.chance === 0.3 && WAVE_EVENT_IDS.length === 6 && WAVE_EVENT_IDS.every((id) => { const d = WAVE_EVENT_DEFS[id]; return d.id === id && d.name && d.icon && d.blurb.length <= 50; }) && SURVIVAL.events.firstWave === 3 && SURVIVAL.events.chance === 0.3);
  let eligible = 0, events = 0, bad = 0;
  const each = new Map();
  for (let m = 0; m < 20000; m++) {
    let last = null;
    for (let w = 1; w <= 30; w++) {
      const boss = isBossWave(w), can = eventAllowed(w, boss, last), id = rollWaveEvent(w, boss, last, Math.random);
      if (can) eligible++;
      if (!id) continue;
      events++;
      if (w < 3 || boss || (last && (w - last.wave < 2 || id === last.id))) bad++;
      each.set(id, (each.get(id) ?? 0) + 1);
      last = { wave: w, id };
    }
  }
  check(`20,000 matches of 30 waves: an event on 30% of the eligible waves (${((100 * events) / eligible).toFixed(2)}%)`, near(events / eligible, 0.3, 0.005));
  check('never before wave 3, on a boss wave, on two waves in a row, or the same one twice in a row', bad === 0, bad);
  check('all six come up, equally often', each.size === 6 && Math.max(...each.values()) / Math.min(...each.values()) < 1.06, S(Object.fromEntries(each)));
  const never = { firstWave: 3, chance: 0 }, always = { firstWave: 3, chance: 1 };
  check('chance 0: never; chance 1: every eligible wave', rollWaveEvent(3, false, null, () => 0, never) === null && [3, 4, 5, 6].map((w) => !!rollWaveEvent(w, isBossWave(w), null, Math.random, always)).join() === 'true,true,false,true');
  const plan = { firstWave: 3, chance: 0, plan: { 2: 'supply-drop', 3: 'supply-drop', 4: 'supercharged', 5: 'supercharged', 6: 'supply-drop' } };
  check('a test plan replaces only the dice: the restrictions hold for it too', rollWaveEvent(2, false, null, Math.random, plan) === null && rollWaveEvent(3, false, null, Math.random, plan) === 'supply-drop' && rollWaveEvent(4, false, { wave: 3, id: 'supply-drop' }, Math.random, plan) === null && rollWaveEvent(5, true, null, Math.random, plan) === null && rollWaveEvent(6, false, { wave: 3, id: 'supply-drop' }, Math.random, plan) === null);
  check('the tuning merges per field', S(withTuning({ events: { chance: 1 } }).events) === S({ firstWave: 3, chance: 1 }));

  let sizes = true, bounds = true;
  const share = [[1, 0], [1, 0], [1, 0]];
  for (let i = 0; i < 20000; i++) {
    const mix = eventMix('mystery-horde', Math.random);
    mix.forEach((v, k) => { share[k][0] = Math.min(share[k][0], v); share[k][1] = Math.max(share[k][1], v); });
    if (!near(sum(mix), 1, 1e-9)) bounds = false;
    if (sum(waveKinds(9, 7 + (i % 74), { waveMix: [mix] })) !== 7 + (i % 74)) sizes = false;
  }
  check('Mystery Horde: Normal 10–80%, Runners 10–50%, Tanks 10–40%, every time different, the size always kept', sizes && bounds && share[0][0] >= 0.0999 && share[0][1] <= 0.8001 && share[1][0] >= 0.1 && share[1][1] <= 0.5 && share[2][0] >= 0.1 && share[2][1] <= 0.4 && share.every(([lo, hi]) => hi - lo > 0.25), S(share.map((x) => x.map((v) => +v.toFixed(2)))));
  check('Runner Rush 25/75/0, Tank Invasion 40/0/60, the others leave the mix alone', S(waveKinds(9, 40, { waveMix: [eventMix('runner-rush', Math.random)] })) === '[10,30,0]' && S(waveKinds(9, 40, { waveMix: [eventMix('tank-invasion', Math.random)] })) === '[16,0,24]' && ['supercharged', 'supply-drop', 'golden-zombie', null].every((id) => eventMix(id, Math.random) === null));
  check('a Supply Drop always holds three, Full Health and a Shield among them', [...Array(500)].every(() => { const k = supplyKinds(Math.random); return k.length === 3 && k.includes('health') && k.includes('shield') && k.every((x) => x === 'health' || x === 'shield'); }));

  head('1 cooldowns');
  const f = eventCooldownFactor('supercharged'), L = UPGRADES.limits;
  check('Supercharged: 25% off; every other event, and none: nothing', f === 0.75 && [...WAVE_EVENT_IDS.filter((id) => id !== 'supercharged'), null, undefined].every((id) => eventCooldownFactor(id) === 1));
  const rows = [];
  let ok = true;
  for (const id of WEAPON_IDS) for (let q = 0; q <= 3; q++) {
    const m = upgradeMods({ 'quick-pulse': q }), w = WEAPONS[id], fast = withCooldownFactor(m, f);
    const cd = upgradedCooldownMs(w.cooldownMs, fast), gap = upgradedIntervalMs(w.minIntervalMs, fast);
    rows.push(`${id} Q${q}: ${upgradedCooldownMs(w.cooldownMs, m)} → ${cd}`);
    if (!near(cd, w.cooldownMs * Math.max(0.5, (1 - 0.15 * q) * 0.75), 1e-6) || cd < L.minCooldownMs || cd < w.cooldownMs * L.minCooldownFactor || gap < L.minServerIntervalMs || gap < w.minIntervalMs * L.minCooldownFactor) ok = false;
  }
  console.log('      ' + rows.join('\n      '));
  check('with Quick Pulse at every level: 25% off what is left, never under half the base, 300 ms or the server’s 160 ms', ok);
  const every = upgradeMods(Object.fromEntries(UPGRADE_IDS.map((id) => [id, 9]))), fast = withCooldownFactor(every, f);
  check('nothing but the cooldown changes: damage, chain, knockback and every other limit stay; the player’s own modifiers too', S({ ...fast, cooldownFactor: 0 }) === S({ ...every, cooldownFactor: 0 }) && every.cooldownFactor === 0.55 && withCooldownFactor(NO_MODS, 1) === NO_MODS);
}

if (want(2)) {
  head('2 director');
  /** A director whose timer is off; `plan`: a wave's event. */
  const director = (players, events, seed = 5, tuning = {}) => {
    const m = new BotManager({ targets: () => 0, tag() {}, send() {}, hunt: true, speedFactor: 1 }, tuning.maxActive ?? SURVIVAL.maxActive, seed, SPAWN_POINTS, true);
    const calls = [], sent = [];
    const ps = SPAWN_POINTS.slice(0, players).map((s, i) => ({ id: i + 1, x: s.x, y: 0.1, z: s.z, alive: true }));
    const d = new SurvivalDirector({ eachPlayer: (fn) => ps.forEach(fn), intermission() {}, send: (s) => sent.push(s), end() {}, eventStart: (id) => calls.push('+' + id), eventEnd: (id) => calls.push('-' + id) }, m, seed * 31, { ...tuning, events });
    d.start(); clearInterval(d.timer); // stop() would end the event
    return { m, d, calls, sent, ps };
  };
  const clear = (x, each) => { let guard = 0; while (x.d.phase === 'wave' && guard++ < 400) { const b = x.m.bots.find((q) => q.state !== BotState.Inactive); each?.(b); x.m.deactivate(b.id); x.d.zombieDefeated(b.id); } };

  // The real dice, many matches: the waves of a match as the director begins them.
  let bad = 0, n = 0, pairs = 0, popOk = true;
  const plans = new Set();
  for (let s = 1; s <= 120; s++) {
    const x = director(1 + (s % 4), {}, s);
    let last = null, line = '';
    for (let w = 1; w <= 20; w++) {
      if (w > 1) x.d.beginWave(w);
      const id = x.d.event, st = x.d.state(), boss = isBossWave(w), players = 1 + (s % 4);
      const goal = boss ? bossEscorts(w, players) + 1 : zombiesForWave(w, players);
      if (st.goal !== goal || sum(st.mix) !== (boss ? goal - 1 : goal) || x.d.order.length !== goal || x.m.active !== Math.min(goal, 24)) popOk = false;
      if ((st.event?.id ?? null) !== id) bad++;
      if (id) { n++; if (w < 3 || boss || (last && (w - last.w < 2 || last.id === id))) bad++; if (last) pairs++; last = { w, id }; }
      line += id ? WAVE_EVENT_IDS.indexOf(id) : '.';
    }
    x.d.dispose();
    if (x.calls.filter((c) => c[0] === '+').length !== x.calls.filter((c) => c[0] === '-').length) bad++;
    plans.add(line);
    x.m.dispose();
  }
  check(`120 matches of 20 waves (${n} events, ${pairs} pairs): the rules hold, every start has its end, matches differ`, bad === 0 && n > 300 && plans.size > 110, `${bad} bad, ${plans.size} different`);
  check('every wave has exactly the population it always had, boss waves included, never more than 24 in play', popOk);

  for (const [id, wave, players] of [['runner-rush', 3, 1], ['tank-invasion', 7, 2], ['mystery-horde', 14, 4], ['golden-zombie', 8, 1], ['supercharged', 4, 1], ['supply-drop', 6, 3]]) {
    const x = director(players, { plan: { [wave]: id } }, 40 + wave);
    x.d.beginWave(wave);
    const goal = zombiesForWave(wave, players), st = x.d.state(), usual = waveKinds(wave, goal), p = wavePower(wave);
    const seen = new Map();
    let spec = true, golden = 0, most = 0;
    clear(x, (b) => {
      most = Math.max(most, x.m.active);
      const kind = ['normal', 'runner', 'tank'][b.kind], t = zombieTypeAt(kind, wave);
      seen.set(b.kind, (seen.get(b.kind) ?? 0) + 1);
      if (b.maxHp !== zombieHealthFor(players, SURVIVAL, kind, p.health) || b.damage !== t.damage || !near(b.pursue, t.speed, 1e-9) || b.scale !== t.scale) spec = false;
      if (x.d.state().event?.golden === b.id) { golden++; if (b.kind !== 0) spec = false; }
    });
    const got = [0, 1, 2].map((k) => seen.get(k) ?? 0);
    const mixOk = id === 'runner-rush' ? S(got) === S(waveKinds(1, goal, { waveMix: [[25, 75, 0]] })) : id === 'tank-invasion' ? S(got) === S(waveKinds(1, goal, { waveMix: [[40, 0, 60]] })) : id === 'mystery-horde' ? got.every((v) => v > 0) && S(got) !== S(usual) : S(got) === S(usual);
    check(`${WAVE_EVENT_DEFS[id].name}, wave ${wave}, ${players} player(s): ${goal} zombies ${S(got)} (usually ${S(usual)}), each as strong as the wave makes its type`, st.event?.id === id && st.goal === goal && sum(got) === goal && S(st.mix) === S(got) && mixOk && spec && most <= 24);
    check(`…its end: once, with the wave; none between waves${id === 'golden-zombie' ? '; one golden zombie, a Normal one' : ''}`, S(x.calls) === S(['+' + id, '-' + id]) && x.d.event === null && x.d.phase === 'intermission' && x.d.state().event === undefined && golden === (id === 'golden-zombie' ? 1 : 0), S([x.calls, golden]));
    x.d.dispose(); x.m.dispose();
  }
  // A wave without any Normal zombie: the golden one takes another's place.
  const x = director(1, { firstWave: 1, plan: { 1: 'golden-zombie' } }, 9, { waveMix: [[0, 1, 2]], soloZombies: [9] });
  const g = x.d.state().event.golden;
  check('a wave of Runners and Tanks only: one of them is replaced by a golden Normal one', S(x.d.state().goal) === '9' && sum(x.d.state().mix) === 9 && x.d.state().mix[0] === 1 && x.m.info(g)?.kind === 0, S(x.d.state()));
  check('its reward can be taken once, and only for it', !x.d.takeGolden(g + 1) && x.d.takeGolden(g) && !x.d.takeGolden(g) && x.d.state().event.golden === undefined && x.d.state().event.id === 'golden-zombie');
  x.d.dispose(); x.m.dispose();
  const y = director(1, { firstWave: 1, plan: { 1: 'golden-zombie' } }, 12, { maxActive: 3, soloZombies: [12], waveMix: [[1, 0, 0]] });
  const first = y.d.state().event.golden;
  y.m.deactivate(first); y.d.zombieDefeated(first);
  check('its place is taken by an ordinary zombie, though the id is the same', y.m.info(first) !== null && y.d.state().event.golden === undefined && y.m.active === 3);
  for (const p of y.ps) p.alive = false;
  y.d.changed();
  check('every player down: the event is over with the match', y.d.phase === 'defeat' && y.d.state().event === undefined && S(y.calls) === S(['+golden-zombie', '-golden-zombie']));
  y.d.dispose(); y.m.dispose();
}

if (only && !only.some((n) => n > 2)) { console.log(`\n${failed ? `${failed} FAILED, ` : ''}${passed} passed`); process.exit(failed ? 1 : 0); }

const tuning = {
  intermissionMs: 1500, soloZombies: [8, 8, 8, 8, 8], waveMix: [[1, 0, 0]], zombieClearOfPlayers: 10, zombiesPerExtraPlayer: 0,
  zombieTypes: { normal: { health: 1000, damage: 1, speed: 0.1 } }, healthPickups: 0, boss: { every: 99 },
};
const { worldCfg, page, LOCAL, worldOf, recOf, match, freeze, put, park, id, fire, stage, far, close } = await survivalRooms(PORT, tuning);
const withEvents = (plan, more = {}) => { worldCfg.survival.tuning = { ...tuning, ...more, events: { firstWave: 1, plan } }; };
const give = (c, levels) => { const b = recOf(c).build; for (const k of UPGRADE_IDS) b.levels[k] = levels[k] ?? 0; b.mods = upgradeMods(b.levels); };
const botsOf = (c) => worldOf(c).bots.bots;
const down = (c) => { recOf(c).hurtUntil = 0; worldOf(c).injure(recOf(c), 9999, id(0), 1, worldOf(c).now()); };
const clear = async (c, k) => waitFor(() => { for (const z of botsOf(c)) if (z.state !== BotState.Inactive && z.hp > 0) worldOf(c).hitZombie(recOf(c), z.id, 1e6); return c.sv?.phase === 'intermission' && c.sv.wave === k; }, 6000);
const next = (c, k) => waitFor(() => c.sv?.phase === 'wave' && c.sv.wave === k && worldOf(c).bots.active > 0, 8000).then(() => freeze(c));
const supplies = (c) => [...worldOf(c).collectibles.values()].filter((x) => x.supply);
const types = (c) => c.pickups.map(([e]) => e).join();

if (want(3)) {
  head('3 Supercharged');
  withEvents({ 1: 'supercharged' }, { intermissionMs: 60_000 });
  const each = () => Promise.all(WEAPON_IDS.map(async (w) => (await match([[w, w]]))[0]));
  const cs = await each();
  check('every page hears of the event', cs.every((c) => c.sv.event?.id === 'supercharged'));
  /** Asks for an attack every few ms for `ms`; the average time between the accepted ones. */
  const pace = async (c, ms) => {
    const w = worldOf(c), rec = recOf(c), at = [];
    let n = rec.info.swing + 1e6, last = rec.swingAt;
    const end = performance.now() + ms;
    while (performance.now() < end) {
      rec.tokens = 50;
      w.swing(rec, [++n, 99, 0]);
      if (rec.swingAt !== last) { last = rec.swingAt; at.push(last); }
      await sleep(4);
    }
    return (at[at.length - 1] - at[1]) / (at.length - 2);
  };
  // the Energy Pulse's pace is the page's own (its cooldown); the server's bound for it is the shorter interval
  const base = (i, m) => (i === 0 ? upgradedIntervalMs(WEAPONS[WEAPON_IDS[i]].minIntervalMs, m) : upgradedCooldownMs(WEAPONS[WEAPON_IDS[i]].cooldownMs, m));
  for (const c of cs) { c.move(stage.x, stage.z, 0); park(c); }
  await sleep(60);
  for (const [label, q, f] of [['no upgrades', 0, 0.75], ['Quick Pulse 3', 3, 0.75], ['the wave is over', 3, 1]]) {
    if (f === 1) { await Promise.all(cs.map((c) => clear(c, 1))); check('the event ends with the wave', cs.every((c) => c.sv.event === undefined && worldOf(c).director.event === null)); }
    for (const c of cs) give(c, { 'quick-pulse': q });
    await sleep(1500); // what is owed from the pace before runs out
    const got = await Promise.all(cs.map((c) => pace(c, 5600)));
    const expect = cs.map((_, i) => base(i, withCooldownFactor(upgradeMods({ 'quick-pulse': q }), f)));
    check(`${label}: the server lets nobody attack faster than ${expect.map(Math.round).join(' / ')} ms, and nobody waits longer`, got.every((v, i) => v >= expect[i] - 8 && v <= expect[i] + 25), got.map(Math.round).join(' / '));
  }
  for (const c of cs) c.s.disconnect();
  await sleep(100);

  const all = Object.fromEntries(UPGRADE_IDS.map((u) => [u, 9]));
  const shots = async (events) => {
    withEvents(events);
    return S(await Promise.all((await each()).map(async (c, k) => {
      c.move(stage.x, stage.z, 0); await sleep(50);
      give(c, all); worldOf(c).roll = () => 0.999; park(c);
      for (let i = 0; i < 6; i++) put(c, i, stage.x, stage.z + 3 + i * 1.5, { hp: 1000 });
      const r = await fire(c, k === 0 ? 7.8 : 99, 0, 900);
      c.s.disconnect();
      return r.raw.map((h) => h.m.slice(0, 3).concat(h.m.slice(6)));
    })));
  };
  const [plain, fast] = [await shots({}), await shots({ 1: 'supercharged' })];
  check('with every upgrade at its maximum, one attack of each weapon does exactly the same with and without the event (damage, targets, pushes)', plain === fast && plain.length > 60, plain === fast ? '' : `${plain}\n${fast}`);
}

if (want(4)) {
  head('4 Supply Drop');
  withEvents({ 1: 'supply-drop' });
  const [a, b] = await match([['Ada', null], ['Bo', null]]);
  const w = worldOf(a), drop = supplies(a);
  check('three extra pickups, Full Health and a Shield among them; every page is told', drop.length === 3 && drop.some((c) => c.kind === 'health') && drop.some((c) => c.kind === 'shield') && [a, b].every((c) => c.pickups.length === 3 && types(c) === 'spawned,spawned,spawned'), S(a.pickups));
  check('on reachable ground, each on its own spot, not far from a player', new Set(drop.map((c) => c.spot)).size === 3 && drop.every((c) => { const p = POWERUP_POINTS[c.spot]; return HEALTH_SPOTS.includes(c.spot) && p.y <= 0.5 && walkable(p.x, p.z) && roomAt(p.x, p.z) >= 2 && SPAWN_POINTS.some((s) => Math.hypot(s.x - p.x, s.z - p.z) <= WAVE_EVENTS.supplyDrop.nearPlayers + 5); }), S(drop.map((c) => POWERUP_POINTS[c.spot])));
  const at = (c, x) => { const p = POWERUP_POINTS[x.spot]; c.move(p.x, p.z, 0, p.y); };
  const shield = drop.find((c) => c.kind === 'shield'), health = drop.find((c) => c.kind === 'health'), third = drop.find((c) => c !== shield && c !== health);
  const timers = w.timers.size;
  at(a, shield); at(b, shield); await sleep(60);
  for (let i = 0; i < 3; i++) { a.s.emit('powerup:collect', shield.id); b.s.emit('powerup:collect', shield.id); }
  await sleep(120);
  const got = [a, b].filter((c) => recOf(c).abilityUntil[2] > w.now());
  check('two players on one Shield, asking three times each: one of them gets it, once', a.pickups.filter(([e]) => e === 'taken').length === 1 && got.length === 1 && a.pickups.find(([e]) => e === 'taken')[1][1] === got[0].room.you);
  at(a, health); await sleep(60);
  a.s.emit('powerup:collect', health.id); await sleep(80);
  check('at full health the Full Health pickup stays where it is', w.collectibles.has(health.id));
  w.setHealth(recOf(a), 20, 'hit', 0); a.s.emit('powerup:collect', health.id); a.s.emit('powerup:collect', health.id); await sleep(100);
  check('hurt: health is full again', recOf(a).hp === SURVIVAL.playerHealth && !w.collectibles.has(health.id) && a.pickups.filter(([e]) => e === 'taken').length === 2);
  check('no replacement is on its way for either of them', w.timers.size === timers && w.collectibles.size === 1);
  a.pickups.length = b.pickups.length = 0;
  await clear(a, 1); await sleep(60);
  check('the wave is cleared: the last one goes, on every page', w.collectibles.size === 0 && [a, b].every((c) => S(c.pickups) === S([['gone', [third.id]]])), S(a.pickups));
  at(b, third); await sleep(60);
  recOf(b).abilityUntil[2] = 0; w.setHealth(recOf(b), 20, 'hit', 0); b.s.emit('powerup:collect', third.id); await sleep(80);
  check('…and can no longer be collected', recOf(b).hp === 20 && recOf(b).abilityUntil[2] === 0);
  await next(a, 2);
  check('the next wave is an ordinary one, without extra pickups', a.sv.event === undefined && supplies(a).length === 0);
  a.s.disconnect(); b.s.disconnect();

  withEvents({ 1: 'supply-drop' }, { healthPickups: 2 }); worldCfg.maxPowerups = 4;
  const [c] = await match([['Cy', null]]);
  const usual = [...worldOf(c).collectibles.values()].filter((x) => !x.supply).map((x) => x.id);
  const before = worldOf(c).collectibles.size;
  await clear(c, 1);
  check('the town’s usual pickups (4 and 2 Full Health) are untouched by the event and its end', usual.length === 6 && before === 9 && S([...worldOf(c).collectibles.keys()]) === S(usual) && worldOf(c).describe().powerups === 4 && worldOf(c).describe().health === 2);
  worldCfg.maxPowerups = 0;
  c.s.disconnect();
}

if (want(5)) {
  head('5 Golden Zombie');
  withEvents({ 1: 'golden-zombie' }, { soloZombies: [8, 8, 8], maxActive: 5 });
  const rooms = await Promise.all(WEAPON_IDS.map((w) => match([[w + ' A', w], [w + ' B', w]])));
  for (const [k, [a, b]] of rooms.entries()) {
    const T = WEAPONS[WEAPON_IDS[k]].name, w = worldOf(a), g = a.sv.event.golden, z = botsOf(a).find((x) => x.id === g), o = botsOf(a).find((x) => x.id !== g);
    check(`${T}: both pages know the same golden zombie; it has a Normal zombie’s health, speed and damage`, g > 0 && b.sv.event.golden === g && ['kind', 'hp', 'maxHp', 'pursue', 'damage', 'scale', 'cooldownMs', 'reach'].every((f) => z[f] === o[f]), S([a.sv.event, b.sv.event]));
    a.move(stage.x, stage.z, 0); b.move(stage.x, stage.z, 0); await sleep(60);
    give(a, { vitality: 2, recovery: 2, 'echo-pulse': 1, 'twin-shot': 1, 'quick-pulse': 3 });
    park(a); const i = botsOf(a).indexOf(z);
    put(a, i, stage.x, stage.z + 5, { hp: 1000 });
    w.setHealth(recOf(a), 10, 'hit', 0); w.setHealth(recOf(b), 10, 'hit', 0);
    await fire(a, 99, 0, 600);
    check(`${T}: hurting it gives nothing`, recOf(a).hp === 10 && a.sv.event.golden === g);
    z.hp = 1; z.x = stage.x; z.z = stage.z + 5;
    const goal = a.sv.goal, defeated = a.sv.defeated, ko = recOf(a).info.ko;
    a.health.length = 0; b.hits.length = 0;
    const r = await fire(a, 99, 0, 900);
    const gold = r.raw.filter((x) => (x.m[6] ?? 0) & HIT_GOLD);
    check(`${T}: defeated: its player is at full health (Vitality’s 150), once; the hit says so to everyone`, recOf(a).hp === 150 && a.health.filter((m) => m[0] === a.room.you && m[3] === 'pickup').length === 1 && gold.length === 1 && gold[0].m[0] === g && gold[0].m[5] === 1 && b.hits.filter((x) => (x.m[6] ?? 0) & HIT_GOLD).length === 1, S([recOf(a).hp, r.raw.map((x) => x.m)]));
    check(`${T}: the team mate gets nothing; it counted as one zombie of the wave`, recOf(b).hp === 10 && a.sv.goal === goal && a.sv.defeated === defeated + 1 && recOf(a).info.ko === ko + 1 && a.sv.event.golden === undefined && a.sv.event.id === 'golden-zombie', S(a.sv));
    freeze(a);
    w.setHealth(recOf(a), 30, 'hit', 0); give(a, {});
    const again = botsOf(a)[i];
    put(a, i, stage.x, stage.z + 5, { hp: 1 });
    await fire(a, 99, 0, 600);
    check(`${T}: the zombie that took its place is an ordinary one`, again.id === g && recOf(a).hp === 30);
  }
  for (const r of rooms) for (const c of r) c.s.disconnect();
  await sleep(100);

  const [a, b, c] = await match([['Ann', 'plasma-blaster'], ['Ben', 'plasma-blaster'], ['Cat', 'plasma-blaster']]);
  const w = worldOf(a), g = a.sv.event.golden, i = botsOf(a).findIndex((x) => x.id === g);
  for (const p of [a, b, c]) { p.move(stage.x, stage.z, 0); w.setHealth(recOf(p), 10, 'hit', 0); }
  await sleep(60);
  park(a); put(a, i, stage.x, stage.z + 6, { hp: 1 });
  for (const p of [a, b, c]) p.swing(99, 0);
  await sleep(700);
  check('three bolts at it at once: one player rewarded', [a, b, c].filter((p) => recOf(p).hp === 100).length === 1 && [a, b, c].filter((p) => recOf(p).hp === 10).length === 2, S([a, b, c].map((p) => recOf(p).hp)));
  for (const p of [a, b, c]) p.s.disconnect();
  await sleep(100);
  // It is defeated by a bolt whose player goes down while it flies.
  const [d, e] = await match([['Dee', 'plasma-blaster'], ['Eli', null]]);
  const gi = botsOf(d).findIndex((x) => x.id === d.sv.event.golden);
  d.move(stage.x, stage.z, 0); await sleep(60);
  park(d); put(d, gi, stage.x, stage.z + 17, { hp: 1 });
  recOf(d).swingAt = recOf(d).swingDue = 0; d.swing(99, 0);
  await waitFor(() => d.shots.length > 0, 1000);
  down(d); await sleep(600);
  check('a player who is down when it falls stays down (no early revival)', d.shots[0].m[4].length === 1 && d.hits.some((x) => (x.m[6] ?? 0) & HIT_GOLD) && recOf(d).hp === 0 && recOf(d).respawnAt > 0 && e.sv.alive === 1, S([d.hits.map((x) => x.m), recOf(d).hp]));
  d.s.disconnect(); e.s.disconnect();
}

if (want(6)) {
  head('6 two players');
  withEvents({ 1: 'supply-drop', 2: 'supercharged', 3: 'golden-zombie', 4: 'supply-drop', 5: 'supply-drop' }, { boss: { every: 5 } });
  const [a, b] = await match([['Ada', null], ['Bo', null]]);
  const w = () => worldOf(a);
  check('both see the same event', a.sv.event.id === 'supply-drop' && S(a.sv.event) === S(b.sv.event));
  const left = supplies(a).map((x) => x.id);
  b.s.disconnect(); await sleep(150);
  const b2 = await page(LOCAL, 'Bo', { session: b.session, resume: [stage.x, 0.1, stage.z, 0] });
  await waitFor(() => b2.init);
  check('reconnected in the middle: the same event, and its pickups, in world:init', S(b2.init.survival.event) === S(a.sv.event) && left.every((x) => b2.init.powerups.some((p) => p[0] === x)) && S(supplies(a).map((x) => x.id)) === S(left));
  await clear(a, 1);
  check('between waves: no event', a.sv.event === undefined && b2.sv.event === undefined);
  b2.s.disconnect(); await sleep(100); // away for the end of the wave, back in the next one
  await next(a, 2);
  check('wave 2, right after an event wave: none, whatever the plan says', a.sv.event === undefined);
  await clear(a, 2); await next(a, 3);
  const b3 = await page(LOCAL, 'Bo', { session: b.session, resume: [stage.x, 0.1, stage.z, 0] });
  await waitFor(() => b3.init);
  check('wave 3: the Golden Zombie; a page coming back during it knows which one', a.sv.event?.id === 'golden-zombie' && b3.init.survival.event.golden === a.sv.event.golden && a.sv.event.golden > 0, S(b3.init.survival.event));
  await clear(a, 3); await next(a, 4); await clear(a, 4); await next(a, 5);
  check('wave 5 belongs to the Zombie King: no event', !!a.sv.boss && a.sv.event === undefined && supplies(a).length === 0);
  await a.ask('round:end');
  await waitFor(() => a.room.round?.state === 'results');
  a.init = null; b3.init = null; a.sv = null;
  await a.ask('round:rematch');
  await waitFor(() => a.init && b3.init && a.room.round?.state === 'active' && w().bots.active > 0, 9000); freeze(a);
  check('rematch: the event history starts afresh (wave 1 has its event again, with three new pickups)', a.sv.event?.id === 'supply-drop' && S(a.sv.event) === S(b3.sv.event) && supplies(a).length === 3);
  a.pickups.length = 0;
  down(a); down(b3); await sleep(150);
  check('both down: the match is lost, the event and its pickups are gone', a.sv.phase === 'defeat' && a.sv.event === undefined && supplies(a).length === 0 && types(a) === 'gone');
  a.s.disconnect(); b3.s.disconnect();

  head('6 pause');
  withEvents({ 1: 'supply-drop' });
  const [p] = await match([['Solo', null]]);
  const x = supplies(p)[0], at = POWERUP_POINTS[x.spot];
  p.move(at.x, at.z, 0, at.y); worldOf(p).setHealth(recOf(p), 20, 'hit', 0); await sleep(60);
  await p.ask('game:pause', true);
  p.s.emit('powerup:collect', x.id); await sleep(500);
  check('paused: the event stays as it is, nothing can be collected', p.sv.paused && p.sv.event?.id === 'supply-drop' && supplies(p).length === 3);
  await p.ask('game:pause', false);
  p.s.emit('powerup:collect', x.id); await sleep(100);
  check('resumed: the event goes on', !p.sv.paused && p.sv.event?.id === 'supply-drop' && supplies(p).length === 2);
  await p.ask('game:pause', true);
  await p.ask('round:end'); await sleep(200);
  check('ended from the pause menu: nothing of it is left', worldOf(p) === null || worldOf(p) === undefined || supplies(p).length === 0);
  p.s.disconnect();
}
close();
console.log(`\n${failed ? `${failed} FAILED, ` : ''}${passed} passed`);
process.exit(failed ? 1 : 0);
