// Phase 3.21.9: the weapons' own Survival upgrades (shared/upgrades.ts), rules and server, in real Survival rooms inside this process.
//
//   node --disable-warning=ExperimentalWarning tools/tests/weapon-upgrades.mjs [port=3130] [--only=2,3]
//
// Sections: 1 rules (levels, limits, damage falloff, offers); 2 Energy Pulse; 3 Plasma Blaster; 4 Arc Blaster; 5 the Zombie King; 6 shields, team
// mates and duplicate rewards; 7 cards over the wire: two players, refusals, automatic pick, pause, revival, reconnect, rematch. They do not
// depend on each other: --only runs some of them, so several runs on different ports can share the work (each about 20 s or less).
import { SURVIVAL } from '../../shared/survival.ts';
import { COMBAT } from '../../shared/combat.ts';
import {
  allMaxed, availableUpgrades, chainDamage, fitsWeapon, GENERAL_UPGRADE_IDS, NO_MODS, rollOffer, slowedBy, upgradedDamage, upgradedHalfAngle, upgradedKnockback,
  upgradeMods, UPGRADES, UPGRADE_DEFS, UPGRADE_IDS, WEAPON_UPGRADE_IDS,
} from '../../shared/upgrades.ts';
import { WEAPON_IDS, WEAPONS } from '../../shared/weapons.ts';
import { BOT_ID_BASE, BotState } from '../../shared/bots.ts';
import { sleep, survivalRooms, waitFor } from './survival-rooms.mjs';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 3130);
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').map(Number);
const want = (n) => !only || only.includes(n);
let failed = 0, passed = 0, section = '';
const check = (name, ok, extra = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra !== '' ? '  ' + extra : ''}`); };
const head = (n) => { section = n; console.log(`\n--- ${n}`); };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const S = (v) => JSON.stringify(v);
const L = UPGRADES.limits;
const maxOf = (ids) => Object.fromEntries(ids.map((id) => [id, UPGRADE_DEFS[id].maxLevel]));
const GENERAL_MAX = maxOf(GENERAL_UPGRADE_IDS);
const [PULSE, PLASMA, ARC] = WEAPON_IDS.map((id) => WEAPONS[id]);

if (want(1)) {
  head('1 rules');
  check('nine general upgrades as before, three more for each weapon', GENERAL_UPGRADE_IDS.join() === 'vitality,quick-pulse,power-surge,long-reach,fast-feet,resistance,regeneration,frost-touch,recovery' && WEAPON_IDS.every((w) => WEAPON_UPGRADE_IDS[w].length === 3 && WEAPON_UPGRADE_IDS[w].every((id) => UPGRADE_DEFS[id].weapon === w)) && UPGRADE_IDS.length === 18);
  check('maximum levels as specified', S(WEAPON_IDS.map((w) => WEAPON_UPGRADE_IDS[w].map((id) => UPGRADE_DEFS[id].maxLevel))) === '[[3,2,1],[2,1,2],[2,3,2]]');
  const lv = (id, l) => upgradeMods({ [id]: l });
  const three = (id, key) => [1, 2, 3].map((l) => +lv(id, l)[key].toFixed(4));
  check('Force Wave +25/50/75%, Wide Pulse +15/30%, Echo 40%', S(three('force-wave', 'knockFactor')) === '[1.25,1.5,1.75]' && S(three('wide-pulse', 'coneFactor')) === '[1.15,1.3,1.3]' && S(three('echo-pulse', 'echoShare')) === '[0.4,0.4,0.4]');
  check('Piercing +1/+2, Twin Shot 50%, Critical Charge 15/30%', S(three('piercing-shot', 'pierce')) === '[1,2,2]' && S(three('twin-shot', 'twinShare')) === '[0.5,0.5,0.5]' && S(three('critical-charge', 'critChance')) === '[0.15,0.3,0.3]' && UPGRADES.criticalCharge.damageFactor === 2);
  check('Extended Chain +1/+2, Overload +25/50/75%, Paralysis 20% for 1.5 s and 35% for 2 s', S(three('extended-chain', 'chainExtra')) === '[1,2,2]' && S(three('overload', 'chainFactor')) === '[1.25,1.5,1.75]' && S(three('paralysis', 'shockFactor')) === '[0.8,0.65,0.65]' && S(three('paralysis', 'shockMs')) === '[1500,2000,2000]');
  check('none of them changes anything the general upgrades do', UPGRADE_IDS.filter((id) => UPGRADE_DEFS[id].weapon).every((id) => { const m = lv(id, 9); return GENERAL_UPGRADE_IDS.length && ['healthBonus', 'cooldownFactor', 'damageFactor', 'rangeFactor', 'speedFactor', 'resistance', 'regenPerSecond', 'frostFactor', 'frostMs', 'healPerDefeat'].every((k) => m[k] === NO_MODS[k]); }));
  const all = upgradeMods(maxOf(UPGRADE_IDS));
  check('limits hold with everything at once', all.knockFactor <= L.maxKnockFactor && all.coneFactor <= L.maxConeFactor && all.pierce <= L.maxPierce && all.critChance <= L.maxCritChance && all.chainExtra <= L.maxChainExtra && all.chainFactor <= L.maxChainFactor);
  check('knockback: the types keep their proportions, the King stays at 0', near(upgradedKnockback(COMBAT.survivalKnockback.tank, all) / upgradedKnockback(COMBAT.survivalKnockback.normal, all), 0.375) && upgradedKnockback(COMBAT.survivalKnockback.king, all) === 0);
  check('Wide Pulse 2: 38° → 49.4° to each side', near((upgradedHalfAngle(PULSE.shape.halfAngle, all) * 180) / Math.PI, 49.4, 1e-6));
  check('one hit is never more than 3.2× the base, whatever is multiplied', upgradedDamage(40, all, 2) === 128 && upgradedDamage(40, { ...all, damageFactor: 2 }, 50) === 128);
  // the chain, for every combination of Extended Chain, Overload and Power Surge: whole HP, each hit smaller than the one before
  const rows = [];
  let falls = true;
  for (let e = 0; e <= 2; e++) for (let o = 0; o <= 3; o++) for (let p = 0; p <= 3; p++) {
    const m = upgradeMods({ 'extended-chain': e, overload: o, 'power-surge': p });
    const hp = chainDamage(ARC.damage, m).map((d) => upgradedDamage(d, m));
    if (hp.length !== 3 + e || hp.some((h, i) => i && h >= hp[i - 1])) falls = false;
    if (e === 2 && (p === 0 || p === 3)) rows.push(`O${o}P${p}: ${hp.join('/')}`);
  }
  console.log('      ' + rows.join('  '));
  check('the chain always falls off from zombie to zombie, in every combination', falls);
  check('Overload leaves the first hit alone and gives the others 25% per level (held just under the hit before)', S(chainDamage(ARC.damage, upgradeMods({ overload: 1 }))) === '[30,25,12.5]' && S(chainDamage(ARC.damage, upgradeMods({ overload: 3 }))) === '[30,28.5,17.5]');
  check('no upgrades: 30, 20, 10', S(chainDamage(ARC.damage, NO_MODS)) === '[30,20,10]');
  check('Frost Touch and Paralysis together stop at 40% of the speed', slowedBy(0.5, 0.65) === 0.4 && near(slowedBy(0.7, 0.8), 0.56) && slowedBy(1, 1) === 1 && slowedBy(0.5, 1) === 0.5);

  head('1 offers');
  for (const w of WEAPON_IDS) {
    let always = true, clean = true, count = 0;
    const seen = new Map();
    for (let i = 0; i < 6000; i++) {
      const o = rollOffer({}, w);
      const own = o.filter((id) => UPGRADE_DEFS[id].weapon);
      if (!own.length) always = false;
      if (o.length !== 3 || new Set(o).size !== 3 || !o.every((id) => fitsWeapon(id, w))) clean = false;
      if (own.length > 1) count++;
      for (const id of o) seen.set(id, (seen.get(id) ?? 0) + 1);
    }
    const n = (ids) => ids.map((id) => seen.get(id) ?? 0);
    const spread = (l) => Math.max(...l) / Math.min(...l);
    check(`${w}: 6000 offers: always one of its own, three different cards, never another weapon's`, always && clean);
    check(`${w}: still random: all twelve come up, evenly within each group, sometimes two of its own`, seen.size === 12 && spread(n(GENERAL_UPGRADE_IDS)) < 1.25 && spread(n(WEAPON_UPGRADE_IDS[w])) < 1.15 && count > 500, S(Object.fromEntries(seen)));
    const [a, b, c] = WEAPON_UPGRADE_IDS[w];
    const oneLeft = { ...maxOf([a, b]), [c]: UPGRADE_DEFS[c].maxLevel - 1 };
    check(`${w}: the last open one is in every offer; once all are at their maximum, only general cards`, [...Array(300)].every(() => rollOffer(oneLeft, w).includes(c)) && [...Array(300)].every(() => { const o = rollOffer(maxOf([a, b, c]), w); return o.length === 3 && o.every((id) => !UPGRADE_DEFS[id].weapon); }));
    check(`${w}: general ones maxed: its own remain; everything maxed: no cards`, rollOffer(GENERAL_MAX, w).every((id) => UPGRADE_DEFS[id].weapon === w) && rollOffer({ ...GENERAL_MAX, ...maxOf([a, b, c]) }, w).length === 0 && allMaxed({ ...GENERAL_MAX, ...maxOf([a, b, c]) }, w) && availableUpgrades({}, w).length === 12);
  }
}

if (only && !only.some((n) => n > 1)) { console.log(`\n${failed ? `${failed} FAILED, ` : ''}${passed} passed`); process.exit(failed ? 1 : 0); }

const tuning = {
  events: { chance: 0 }, intermissionMs: 900, upgradeCards: 18, soloZombies: [8, 8, 8], waveMix: [[8, 0, 0]], zombieClearOfPlayers: 10, zombiesPerExtraPlayer: 0,
  zombieTypes: { normal: { health: 1000, damage: 1, speed: 0.1 } }, healthPickups: 0, boss: { every: 99 },
};
const { worldCfg, page, LOCAL, worldOf, recOf, match, freeze, put, park, id, fire, stage, far, across, close } = await survivalRooms(PORT, tuning);
const botsOf = (c) => worldOf(c).bots.bots;
/** The levels a player would have after picking these cards. */
const give = (c, levels) => { const b = recOf(c).build; for (const k of UPGRADE_IDS) b.levels[k] = levels[k] ?? 0; b.mods = upgradeMods(b.levels); };
const stand = async (c, yaw = 0) => { c.move(stage.x, stage.z, yaw); await sleep(50); };
/** The zombies' own clock (their slows run on it). */
const clock = (c) => worldOf(c).bots.clock();
const dice = (c, v) => { worldOf(c).roll = typeof v === 'function' ? v : () => v; };

if (want(2)) {
  head('2 Energy Pulse');
  const [c] = await match([['Pia', null]]);
  await stand(c);
  const push = async (kind, levels) => {
    park(c); give(c, levels); put(c, 0, stage.x, stage.z + 4, { kind });
    const r = await fire(c, 7.8, null, 800);
    return { said: r.raw[0]?.m[7], moved: +(botsOf(c)[0].z - stage.z - 4).toFixed(2), dmg: r.hits[0]?.[1] };
  };
  const t = [];
  for (const l of [0, 1, 2, 3]) t.push(await push(0, { 'force-wave': l }));
  check('Force Wave: a Normal zombie really moves 0.8, 1.0, 1.2, 1.4 m', t.every((r, l) => near(r.said, 0.8 * (1 + 0.25 * l)) && near(r.moved, r.said, 0.06) && r.dmg === 25), S(t));
  const run = await push(1, { 'force-wave': 3 }), tank = await push(2, { 'force-wave': 3 });
  check('…at level 3 a Runner 1.75 m, a Tank only 0.53 m', near(run.moved, 1.75, 0.07) && near(tank.moved, 0.525, 0.06), S([run, tank]));

  const at = (deg, d) => [stage.x + Math.sin((deg * Math.PI) / 180) * d, stage.z + Math.cos((deg * Math.PI) / 180) * d];
  const wide = [];
  for (const [l, deg] of [[0, 37], [0, 40], [1, 42], [1, 45], [2, 48], [2, 51], [2, -48]]) { give(c, { 'wide-pulse': l }); park(c); put(c, 0, ...at(deg, 5)); wide.push([l, deg, (await fire(c, 7.8, null, 420)).hits.length]); }
  check('Wide Pulse: 38°, 43.7°, 49.4° to each side', S(wide.map((w) => w[2])) === '[1,0,1,0,1,0,1]', S(wide));
  give(c, { 'wide-pulse': 2 }); park(c); put(c, 0, ...at(0, 7.9));
  check('…its reach stays 7.8 m', (await fire(c, 7.8, null, 420)).hits.length === 0);
  let tried = 0, through = 0;
  for (let k = 0; k < 6; k++) { // a zombie behind a solid, only inside the widened part of the cone
    const w = across(3 + k * 0.5, 3.6 + k * 0.5, 1.6, 5);
    if (!w) continue;
    tried++;
    c.move(w.ax, w.az, w.yaw + 0.8); await sleep(50);
    park(c); put(c, 0, w.bx, w.bz);
    if ((await fire(c, 7.8, null, 420)).hits.length) through++;
  }
  check(`Wide Pulse does not reach round a corner through a wall (${tried} places)`, tried >= 4 && through === 0, through);

  await stand(c); give(c, { 'echo-pulse': 1 }); park(c); put(c, 0, stage.x, stage.z + 5, { kind: 0 });
  let r = await fire(c, 7.8, null, 1300);
  check('Echo Pulse: 25 HP, then once 10 HP; the echo has no echo', S(r.hits.map(([i]) => i)) === '[0,0]' && r.raw[0].m[1] - r.raw[1].m[1] === 10 && c.shots.length === 1, S(r.raw.map((x) => x.m)));
  check('…a quarter of a second later, without a second push', near(r.raw[1].t - r.raw[0].t, 250, 60) && r.raw[1].m[7] === undefined && r.raw[0].m[7] === 0.8, (r.raw[1].t - r.raw[0].t).toFixed(0));
  check('…everyone hears of it (weapon:shot, marked as an extra attack)', S(r.shot?.m) === S([c.room.you, 0, 0, 7.8, [id(0)], 1]), S(r.shot?.m));
  give(c, { 'echo-pulse': 1, 'power-surge': 3, 'frost-touch': 1, recovery: 2 }); park(c); put(c, 0, stage.x, stage.z + 3, { hp: 40 }); put(c, 1, stage.x, stage.z + 5, { hp: 16 }); put(c, 2, stage.x, stage.z + 6, { hp: 500 });
  const rec = recOf(c); rec.hp = 50; const ko = rec.info.ko;
  r = await fire(c, 7.8, null, 1300);
  check('Power Surge 3: 40 HP and 16 HP; the first falls, the echo takes the next one; two defeats, +20 HP, nothing twice', S(r.raw.map((x) => [x.m[0] - BOT_ID_BASE, x.m[5]])) === '[[0,1],[1,1]]' && rec.info.ko === ko + 2 && rec.hp === 70, S([r.raw.map((x) => x.m), rec.hp]));
  give(c, { 'echo-pulse': 1, 'quick-pulse': 3 }); park(c); put(c, 3, stage.x, stage.z + 5, { hp: 1000 });
  let h = c.hits.length; const s0 = c.shots.length;
  rec.swingAt = 0;
  for (let k = 0; k < 6; k++) { put(c, 3, stage.x, stage.z + 5); c.swing(7.8, null); await sleep(360); } // put back each time: every pulse pushes it
  await sleep(700);
  check('Quick Pulse 3: six pulses, six echoes, never more', c.hits.length - h === 12 && c.shots.length - s0 === 6, `${c.hits.length - h} hits, ${c.shots.length - s0} echoes`);
  // a pause between the pulse and its echo
  park(c); put(c, 3, stage.x, stage.z + 5, { hp: 1000 }); h = c.hits.length; rec.swingAt = 0;
  c.swing(7.8, null);
  await waitFor(() => c.hits.length === h + 1, 1000);
  await c.ask('game:pause', true); await sleep(700);
  const during = c.hits.length - h;
  await c.ask('game:pause', false);
  check('a pause holds the echo; it comes after the resume', during === 1 && (await waitFor(() => c.hits.length === h + 2, 1000)));
  put(c, 3, stage.x, stage.z + 5, { hp: 1000 }); h = c.hits.length; rec.swingAt = 0;
  await sleep(400);
  c.swing(7.8, null);
  await waitFor(() => c.hits.length === h + 1, 1000);
  rec.respawnAt = worldOf(c).now() + 1e6; await sleep(500);
  check('a player who goes down in between gets no echo', c.hits.length === h + 1);
  c.s.disconnect();
}

if (want(3)) {
  head('3 Plasma Blaster');
  const [c] = await match([['Pax', 'plasma-blaster']]);
  await stand(c); dice(c, 0.999);
  const line = (more = {}) => { park(c); for (let i = 0; i < 4; i++) put(c, i, stage.x + (i % 2 ? 0.4 : -0.4), stage.z + 5 + i * 4, { hp: 1000, ...more }); };
  const got = [];
  let r;
  for (const l of [0, 1, 2]) { give(c, { 'piercing-shot': l }); line(); r = await fire(c, 99, 0, 750); got.push(r.hits); }
  check('Piercing Shot: one, two, three zombies in a line, 40 HP each, nearest first; the fourth is spared', S(got) === '[[[0,40]],[[0,40],[1,40]],[[0,40],[1,40],[2,40]]]', S(got));
  check('…each when the bolt gets there (4 m further: 67 ms later)', near(r.raw[1].t - r.raw[0].t, 67, 30) && near(r.raw[2].t - r.raw[1].t, 67, 30), S(r.raw.map((x) => Math.round(x.t - r.raw[0].t))));
  check('…all its power used: no flag; some left: it flew on', r.shot.m.length === 5 && (park(c), put(c, 0, stage.x, stage.z + 6), (await fire(c, 99, 0)).shot.m[5] === 2));
  line(); r = await fire(c, 10, 0);
  check('a wall 10 m away: the two before it, never the one behind', S(r.hits.map((x) => x[0])) === '[0,1]', S(r.hits));
  let tried = 0, through = 0;
  for (let k = 0; k < 6; k++) { // the page lies about the wall; one zombie before the building, one behind it
    const w = across(9 + k, 9.9 + k, 4, 12);
    if (!w) continue;
    tried++;
    c.move(w.ax, w.az, w.yaw); await sleep(40); park(c);
    put(c, 0, w.ax + Math.sin(w.yaw) * 0.6, w.az + Math.cos(w.yaw) * 0.6); put(c, 1, w.bx, w.bz);
    if ((await fire(c, 99, w.yaw, 520)).hits.some((x) => x[0] === 1)) through++;
  }
  check(`never through a building, whatever the page claims (${tried} places)`, tried >= 4 && through === 0, through);

  await stand(c); give(c, { 'twin-shot': 1 }); park(c); put(c, 0, stage.x, stage.z + 6, { hp: 1000 });
  let s = c.shots.length;
  r = await fire(c, 99, 0, 900);
  check('Twin Shot: 40 HP and once 20 HP, 110 ms apart; no third bolt', S(r.raw.map((x) => x.m[1])) === '[960,940]' && near(r.raw[1].t - r.raw[0].t, 110, 45) && c.shots.length - s === 2 && c.shots.at(-1).m[5] === 1, S([r.raw.map((x) => x.m), (r.raw[1]?.t - r.raw[0]?.t).toFixed(0)]));
  put(c, 0, stage.x, stage.z + 4, { hp: 30 }); put(c, 1, stage.x, stage.z + 9, { hp: 1000 }); const ko = recOf(c).info.ko;
  r = await fire(c, 99, 0, 900);
  check('…when the first bolt defeats its zombie, the second flies on to the next one; one defeat counted', S(r.hits) === '[[0,30],[1,20]]' && recOf(c).info.ko === ko + 1, S(r.hits));

  give(c, { 'critical-charge': 1 }); const rolls = [];
  for (const v of [0, 0.149, 0.15, 0.9]) { dice(c, v); put(c, 1, stage.x, stage.z + 6, { hp: 1000 }); r = await fire(c, 99, 0, 420); rolls.push([1000 - r.raw[0].m[1], r.raw[0].m[6] ?? 0]); }
  check('Critical Charge 1: a roll under 0.15 doubles the damage (80 HP) and is marked; others do not', S(rolls) === '[[80,4],[80,4],[40,0],[40,0]]', S(rolls));
  give(c, { 'critical-charge': 2 }); dice(c, 0.29); put(c, 1, stage.x, stage.z + 6, { hp: 1000 });
  check('…level 2: under 0.30', (await fire(c, 99, 0, 420)).raw[0].m[1] === 920);
  let crits = 0; { let seed = 9; dice(c, () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }); const w = worldOf(c); for (let i = 0; i < 20000; i++) if (w.roll() < recOf(c).build.mods.critChance) crits++; }
  check('…about 30% of many shots', near(crits / 20000, 0.3, 0.02), crits / 20000);

  give(c, { ...GENERAL_MAX, ...maxOf(WEAPON_UPGRADE_IDS['plasma-blaster']) }); dice(c, 0); line({ hp: 5000 }); s = c.shots.length;
  r = await fire(c, 99, 0, 900);
  check('everything at its maximum, both bolts critical: 128 and 64 HP to each of three zombies, two bolts, all slowed by Frost Touch', S(r.raw.map((x) => 5000 - x.m[1]).sort((a, b) => a - b)) === '[128,128,128,192,192,192]' && c.shots.length - s === 2 && r.raw.every((x) => (x.m[6] & 1) === 1 && (x.m[6] & 4) === 4), S(r.raw.map((x) => x.m)));
  park(c); for (const i of [1, 2, 3, 4]) put(c, i, stage.x, stage.z + 1 + i * 4, { hp: 1 }); // (zombie 0 fell above)
  recOf(c).hp = 60; const k0 = recOf(c).info.ko;
  r = await fire(c, 99, 0, 900);
  check('…one shot through zombies about to fall: three by the first bolt, the fourth by the second; four defeats, +40 HP', r.raw.length === 4 && r.raw.every((x) => x.m[5] === 1) && recOf(c).info.ko === k0 + 4 && recOf(c).hp >= 100 && recOf(c).hp <= 103 /* Regeneration */, S([r.raw.map((x) => x.m), recOf(c).hp]));
  c.s.disconnect();
}

if (want(4)) {
  head('4 Arc Blaster');
  const [c] = await match([['Ari', 'arc-blaster']]);
  await stand(c);
  const row = (hp = 1000) => { park(c); for (let i = 0; i < 6; i++) put(c, i, stage.x + (i % 2 ? 1.5 : -1.5), stage.z + 6 + i * 2.5, { hp }); };
  const got = [];
  let r;
  for (const l of [0, 1, 2]) { give(c, { 'extended-chain': l }); row(); r = await fire(c, 99, 0, 420); got.push(r.hits); }
  check('Extended Chain: three, four, five different zombies: 30/20/10, then 8 and 6 HP; the sixth is spared', S(got) === '[[[0,30],[1,20],[2,10]],[[0,30],[1,20],[2,10],[3,8]],[[0,30],[1,20],[2,10],[3,8],[4,6]]]', S(got));
  park(c); put(c, 0, stage.x, stage.z + 5); put(c, 1, stage.x, stage.z + 7);
  check('…two zombies only: two hits, nobody twice', S((await fire(c, 99, 0, 420)).hits) === '[[0,30],[1,20]]');
  put(c, 2, stage.x, stage.z + 11.1);
  check('…its jumps are still 4 m at most', (await fire(c, 99, 0, 420)).hits.length === 2);
  let tried = 0, jumped = 0;
  for (let k = 0; k < 8; k++) {
    const w = across(1.4 + k * 0.25, 1.9 + k * 0.25, 0.3, 5);
    if (!w) continue;
    tried++;
    park(c); put(c, 0, w.ax, w.az); put(c, 1, w.bx, w.bz);
    c.move(w.ax - Math.sin(w.yaw) * 0.2, w.az - Math.cos(w.yaw) * 0.2, w.yaw); await sleep(40);
    if ((await fire(c, 0.5, w.yaw, 320)).hits.some((x) => x[0] === 1)) jumped++;
  }
  check(`…and never past a solid (${tried} places)`, tried >= 5 && jumped === 0, jumped);
  await stand(c);
  give(c, { overload: 1 }); row(); const o1 = (await fire(c, 99, 0, 420)).hits.map((x) => x[1]);
  give(c, { overload: 3, 'extended-chain': 2 }); row(); const o3 = (await fire(c, 99, 0, 420)).hits.map((x) => x[1]);
  give(c, { overload: 3, 'extended-chain': 2, 'power-surge': 3 }); row(); const o3p = (await fire(c, 99, 0, 420)).hits.map((x) => x[1]);
  check('Overload: 30/25/13; at 3 with the long chain 30/29/18/14/11; with Power Surge 3 48/46/28/22/17', S([o1, o3, o3p]) === '[[30,25,13],[30,29,18,14,11],[48,46,28,22,17]]', S([o1, o3, o3p]));

  // Paralysis: what the server really does to the walking speed of a zombie
  const speed = async (levels) => {
    give(c, levels); row();
    const r = await fire(c, 99, 0, 420), b = botsOf(c)[0], now = clock(c);
    return { flags: r.raw.map((x) => x.m[6] ?? 0), left: [b.slowUntil, b.shockUntil].map((t) => (t > now ? Math.round((t - now) / 100) * 100 : 0)), k: +slowedBy(now < b.slowUntil ? b.slowFactor : 1, now < b.shockUntil ? b.shockFactor : 1).toFixed(3) };
  };
  const p1 = await speed({ paralysis: 1 });
  check('Paralysis 1: every zombie in the chain slowed by 20%', S(p1.flags) === '[2,2,2]' && p1.k === 0.8, S(p1));
  await sleep(1700);
  const p2 = await speed({ paralysis: 2 });
  check('Paralysis 2: by 35%, for 2 s', p2.k === 0.65 && p2.left[1] >= 1600 && p2.left[1] <= 1900, S(p2));
  await sleep(2200);
  const both = await speed({ paralysis: 2, 'frost-touch': 1 });
  check('with Frost Touch 1: both, 70% × 65%', S(both.flags) === '[3,3,3]' && both.k === 0.455, S(both));
  const cap = await speed({ paralysis: 2, 'frost-touch': 2 });
  check('with Frost Touch 2: never under 40% of the speed', cap.k === 0.4, S(cap));
  await sleep(2700);
  // measured on a walking zombie: the same walk with and without
  const bots = worldOf(c).bots, b = botsOf(c)[0];
  const walk = async (hit) => {
    park(c); put(c, 0, stage.x, stage.z + 20, { holdUntil: 0, pursue: 3, speed: 0, slowUntil: 0, shockUntil: 0, yaw: Math.PI });
    await sleep(600);
    if (hit) { bots.slow(id(0), 0.65, 2000, true); }
    await sleep(500);
    const v = b.speed; b.holdUntil = Infinity;
    return v;
  };
  recOf(c).hurtUntil = Infinity;
  const v0 = await walk(false), v1 = await walk(true);
  check('a walking zombie really goes at 65% of its speed', v0 > 2 && near(v1 / v0, 0.65, 0.06), `${v0.toFixed(2)} → ${v1.toFixed(2)} m/s`);
  // a pause does not use the time up
  give(c, { paralysis: 2 }); row(); await fire(c, 99, 0, 300);
  const left = b.shockUntil - clock(c);
  await c.ask('game:pause', true); await sleep(900); await c.ask('game:pause', false);
  check('a pause holds the paralysis', left > 1000 && near(b.shockUntil - clock(c), left, 200), `${left.toFixed(0)} → ${(b.shockUntil - clock(c)).toFixed(0)}`);
  row(1); recOf(c).hp = 50; give(c, { 'extended-chain': 2, recovery: 2, paralysis: 2 }); const ko = recOf(c).info.ko;
  r = await fire(c, 99, 0, 420);
  check('five defeats in one stroke: five counted, +50 HP, no slow on the fallen', r.raw.length === 5 && r.raw.every((x) => x.m[5] === 1 && x.m[6] === undefined) && recOf(c).info.ko === ko + 5 && recOf(c).hp === 100, S([r.raw.map((x) => x.m), recOf(c).hp]));
  c.s.disconnect();
}

if (want(5)) {
  head('5 the Zombie King');
  worldCfg.survival.tuning = { ...tuning, boss: { every: 1, minEscorts: 5, escortShare: 0, king: { health: 5000, damage: 1, introMs: 1 }, slam: { firstMs: 999999 }, summon: { firstMs: 999999 } } };
  const kings = await Promise.all(WEAPON_IDS.map(async (w) => { const [c] = await match([['K-' + w, w]]); return { w, c, k: botsOf(c).findIndex((b) => b.kind >= 3 && b.state !== BotState.Inactive) }; }));
  for (const { w, c, k } of kings) {
    give(c, maxOf(WEAPON_UPGRADE_IDS[w])); dice(c, 0); await stand(c); park(c);
    const King = botsOf(c)[k], e = botsOf(c).map((b, i) => i).filter((i) => i !== k && botsOf(c)[i].state !== BotState.Inactive);
    put(c, k, stage.x, stage.z + 6);
    if (w === 'energy-pulse') {
      const r = await fire(c, 99, null, 900);
      check('Force Wave 3 and Echo Pulse: 25 and 10 HP, and he does not move at all', S(r.raw.map((x) => x.m[1])) === S([King.maxHp - 25, King.maxHp - 35]) && r.raw.every((x) => x.m[7] === undefined) && King.z === stage.z + 6, S(r.raw.map((x) => x.m)));
    } else if (w === 'plasma-blaster') {
      put(c, e[0], stage.x, stage.z + 3, { hp: 1000 }); put(c, e[1], stage.x, stage.z + 9, { hp: 1000 });
      const r = await fire(c, 99, 0, 900);
      check('a piercing, critical double shot: 80 and 40 HP to him and to the zombies before and behind him', r.raw.length === 6 && King.hp === King.maxHp - 120 && [e[0], e[1]].every((i) => botsOf(c)[i].hp === 880), S(r.raw.map((x) => x.m)));
    } else {
      put(c, e[0], stage.x + 1, stage.z + 9, { hp: 1000 }); put(c, e[1], stage.x - 1, stage.z + 11.5, { hp: 1000 });
      const r = await fire(c, 99, 0, 420), now = clock(c), z = botsOf(c)[e[0]];
      const said = r.hits.map((x) => x[1]);
      check('the chain goes through him', said[0] === 30 && said[1] === 29 && r.hits[0][0] === k, S(r.hits));
      check('Paralysis 2 on him: half as strong and half as long (17.5% for 1 s), as with Frost Touch; his escort in full', near(King.shockFactor, 1 - 0.35 * (1 - SURVIVAL.boss.frostResist)) && King.shockUntil - now < 1000 && z.shockFactor === 0.65 && z.shockUntil - now > 1000, S([King.shockFactor, King.shockUntil - now, z.shockFactor]));
    }
    c.s.disconnect();
  }
  worldCfg.survival.tuning = tuning;
}

if (want(6)) {
  head('6 shields, team mates');
  const pages = await match([['Ann', 'plasma-blaster'], ['Ben', 'arc-blaster'], ['Cat', null]]);
  const [a, b, c] = pages;
  for (const p of pages) { give(p, { ...GENERAL_MAX, ...maxOf(UPGRADE_IDS.filter((u) => UPGRADE_DEFS[u].weapon && fitsWeapon(u, recOf(p).primary))) }); recOf(p).hp = 100; }
  a.move(stage.x, stage.z, 0); b.move(stage.x, stage.z + 2, 0); c.move(stage.x, stage.z + 3, Math.PI); // team mates stand in Ann's line of fire
  await sleep(60); dice(a, 0.999);
  const w = worldOf(a);
  const shield = () => { for (const p of pages) { const r = recOf(p); r.abilityUntil[2] = w.now() + 60_000; r.hurtUntil = 0; r.protectUntil = 0; } };
  shield();
  put(a, 0, stage.x, stage.z + 5, { hp: 9000 }); put(a, 1, stage.x, stage.z + 7, { hp: 9000 });
  const hits = await fire(a, 99, 0, 900);
  check('Ann shoots through Ben and Cat: only the zombies are hit', hits.raw.length === 4 && pages.every((p) => !p.health.some((m) => m[3] === 'hit')), S(hits.raw.map((x) => x.m)));
  check('everyone gets both bolts and every hit alike', pages.every((p) => S(p.shots.map((x) => x.m)) === S(a.shots.map((x) => x.m)) && S(p.hits.map((x) => x.m)) === S(a.hits.map((x) => x.m))));
  c.move(stage.x, stage.z + 3, 0); await sleep(50);
  await fire(b, 99, 0, 500); await fire(c, 99, null, 900);
  check('three players’ own upgrades side by side: Ann’s, Ben’s, Cat’s attacks each with their own damage', a.hits.some((x) => x.m[3] === b.room.you && x.m[6] & 2) && a.hits.some((x) => x.m[3] === c.room.you && near(x.m[7] ?? 0, 1.4)) && a.hits.filter((x) => x.m[3] === c.room.you).length === 2);
  const zombie = botsOf(a)[0];
  for (const p of pages) w.botTag(zombie, recOf(p));
  check('the Protection Shield still stops a swipe after all these attacks', pages.every((p) => recOf(p).hp === recOf(p).info.hp && !p.health.some((m) => m[3] === 'hit')) && pages.every((p) => recOf(p).abilityUntil[2] > w.now()));
  for (const p of pages) recOf(p).abilityUntil[2] = 0;
  w.botTag(zombie, recOf(a)); await sleep(60);
  check('…and without it the swipe lands', a.health.some((m) => m[0] === a.room.you && m[3] === 'hit'));
  // two players hit the same nearly fallen zombie at once
  park(a); put(a, 2, stage.x, stage.z + 6, { hp: 1 });
  const before = pages.map((p) => recOf(p).info.ko), n = a.hits.length;
  for (const p of pages) { recOf(p).swingDue = 0; recOf(p).swingAt = 0; }
  a.swing(99, 0); b.swing(99, 0); c.swing(99, null);
  await sleep(1100);
  check('all three at one zombie: one defeat, one player rewarded', a.hits.slice(n).filter((x) => x.m[5] === 1).length === 1 && pages.reduce((s, p, i) => s + recOf(p).info.ko - before[i], 0) === 1);
  for (const p of pages) p.s.disconnect();
}

if (want(7)) {
  head('7 cards, two players');
  worldCfg.survival.tuning = { ...tuning, upgradeCards: 3, intermissionMs: 2500 };
  const [a, b] = await match([['Ada', 'plasma-blaster'], ['Bo', 'arc-blaster']]);
  const w = () => worldOf(a);
  const clear = async (k) => {
    await waitFor(() => { for (const z of w().bots.bots) if (z.state !== BotState.Inactive && z.hp > 0) w().hitZombie(recOf(a), z.id, 1e6); return a.sv?.phase === 'intermission' && a.sv.wave === k; }, 6000);
    return waitFor(() => a.up?.offer?.wave === k, 1500);
  };
  const next = (k) => waitFor(() => a.sv?.phase === 'wave' && a.sv.wave === k && w().bots.active > 0, 6000).then(() => freeze(a));
  const own = (p) => p.up.offer.cards.filter((u) => UPGRADE_DEFS[u].weapon);
  const sum = (p) => Object.values(p.up.levels).reduce((x, y) => x + y, 0);
  recOf(b).hurtUntil = 0; w().injure(recOf(b), 9999, id(0), 1, w().now()); // Bo is down and comes back at the intermission
  await clear(1); await waitFor(() => b.up?.offer?.wave === 1, 1500);
  check('three cards each, at least one of the player’s own weapon, none of another’s (Bo was down)', [[a, 'plasma-blaster'], [b, 'arc-blaster']].every(([p, x]) => p.up.offer.cards.length === 3 && own(p).length >= 1 && p.up.offer.cards.every((u) => fitsWeapon(u, x))), S([a.up.offer.cards, b.up.offer.cards]));
  check('another weapon’s upgrade is refused, whatever the page asks', (await a.ask('upgrade:pick', [1, 'overload'])).code === 'not-offered' && (await a.ask('upgrade:pick', [1, 'echo-pulse'])).code === 'not-offered' && sum(a) === 0);
  const pick = own(a)[0];
  const ok = await a.ask('upgrade:pick', [1, pick]);
  check('her own is accepted, once; free (health and defeats unchanged)', ok.ok && ok.level === 1 && (await a.ask('upgrade:pick', [1, pick])).code === 'already-picked' && recOf(a).build.levels[pick] === 1, S(ok));
  const cards = [...b.up.offer.cards];
  await next(2);
  check('Bo let the time run out: one of his three cards, chosen by the server', sum(b) === 1 && cards.includes(recOf(b).build.picks[0].id) && recOf(b).build.picks[0].auto === true, S(recOf(b).build.picks));
  // Bo's page drops during the second intermission and comes back claiming another weapon
  await clear(2); await waitFor(() => b.up?.offer?.wave === 2, 1500);
  const levels = S(b.up.levels), offer = S(b.up.offer.cards);
  b.s.disconnect(); await sleep(150);
  const b2 = await page(LOCAL, 'Bo', { session: b.session, weapon: 'energy-pulse', resume: [stage.x, 0.1, stage.z, 0] });
  await waitFor(() => b2.init);
  check('reconnected: the same levels, the same cards, the same weapon', S(b2.up.levels) === levels && S(b2.up.offer.cards) === offer && recOf(b2).primary === 'arc-blaster' && recOf(b2).build.weapon === 'arc-blaster');
  await b2.ask('upgrade:pick', [2, own(b2)[0]]);
  b2.s.disconnect(); await sleep(150); // and stays away over the third intermission: his offer must fit his weapon too
  await next(3); await clear(3);
  const away = [...w().builds.values()].find((x) => x.weapon === 'arc-blaster');
  check('a player who is away is offered his own weapon’s cards', away.offer?.cards.length === 3 && away.offer.cards.some((u) => UPGRADE_DEFS[u].weapon === 'arc-blaster') && away.offer.cards.every((u) => fitsWeapon(u, 'arc-blaster')), S(away.offer));
  const b3 = await page(LOCAL, 'Bo', { session: b.session, resume: [stage.x, 0.1, stage.z, 0] });
  await waitFor(() => b3.init);
  check('…and keeps his two levels', sum(b3) === 2);
  // the levels work after all that
  await next(4); give(a, { 'piercing-shot': 2 }); await stand(a); park(a); for (let i = 0; i < 3; i++) put(a, i, stage.x, stage.z + 5 + i * 3, { hp: 1000 });
  dice(a, 0.999);
  check('Ada’s piercing bolt after three waves: three zombies', (await fire(a, 99, 0)).hits.length === 3);
  await a.ask('round:end');
  await waitFor(() => a.room.round?.state === 'results');
  const mine = a.room.round.standings.find((x) => x.name === 'Ada').upgrades;
  check('the results list the weapon upgrades taken', mine.some((u) => u.id === pick), S(mine));
  check('Ada changes her weapon for the rematch', (await a.ask('room:weapon', 'energy-pulse')).ok);
  a.init = null; b3.init = null;
  await a.ask('round:rematch');
  await waitFor(() => a.init && b3.init && a.room.round?.state === 'active' && w().bots.active > 0, 9000); freeze(a);
  check('rematch: no levels, no cards, neutral effects for both', [a, b3].every((p) => sum(p) === 0 && p.up.offer === null && S(recOf(p).build.mods) === S(NO_MODS)));
  await clear(1); await waitFor(() => b3.up?.offer, 1500);
  check('…and her cards follow the new weapon', own(a).length >= 1 && a.up.offer.cards.every((u) => fitsWeapon(u, 'energy-pulse')) && b3.up.offer.cards.every((u) => fitsWeapon(u, 'arc-blaster')), S(a.up.offer.cards));
  a.s.disconnect(); b3.s.disconnect();

  head('7 cards, alone: pause');
  const [p] = await match([['Solo', null]]);
  await waitFor(() => { for (const z of botsOf(p)) if (z.state !== BotState.Inactive && z.hp > 0) worldOf(p).hitZombie(recOf(p), z.id, 1e6); return p.sv?.phase === 'intermission'; }, 6000);
  await waitFor(() => p.up?.offer, 1500);
  await p.ask('game:pause', true);
  const u = own(p)[0];
  const refused = await p.ask('upgrade:pick', [1, u]);
  await sleep(2800);
  const still = p.sv.phase === 'intermission' && p.up.offer?.picked === null;
  await p.ask('game:pause', false);
  check('paused: no pick and no automatic one either; afterwards her own card is accepted', refused.code === 'paused' && still && (await p.ask('upgrade:pick', [1, u])).ok, S([refused, still]));
  p.s.disconnect();
}
close();
console.log(`\n${failed ? `${failed} FAILED, ` : ''}${passed} passed`);
process.exit(failed ? 1 : 0);
