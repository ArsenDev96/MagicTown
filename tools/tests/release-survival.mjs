// Release check: Survival as the public server plays it, from wave 1 to the fall of the first Zombie King (wave 5), with the real balance and
// no test tuning. Solo matches with every weapon run side by side; each player picks an upgrade after every wave, waits for a mystery crate
// and opens it, and the wave events come as the dice decide.
//
//   node --disable-warning=ExperimentalWarning tools/tests/release-survival.mjs <serverUrl> [allowedOrigin] [--each 2]
//
// Server: NODE_ENV=production (a SURVIVAL_TUNING in its environment must make no difference). It also runs against the deployment.
// --each: matches per weapon (default 2: six rooms, so a match without any wave event is rare). Up to five minutes: that is how long five real
// waves take. Raw Socket.IO clients that hop between the zombies and out of their reach, dodge the King's slam and fetch
// Full Health when they are low (a match can still be lost: that is the game, run it again); the page is covered by the other suites.
import { io } from 'socket.io-client';
import { PRIMARIES } from '../../shared/abilities.ts';
import { BotState } from '../../shared/bots.ts';
import { CRATES, CRATE_REWARD_IDS } from '../../shared/crates.ts';
import { WAVE_EVENT_IDS } from '../../shared/events.ts';
import { bossEscorts, bossStats, zombiesForWave, SURVIVAL } from '../../shared/survival.ts';
import { WEAPONS, WEAPON_IDS } from '../../shared/weapons.ts';

const args = process.argv.slice(2);
const eachAt = args.indexOf('--each');
const each = eachAt >= 0 ? Math.max(1, Number(args.splice(eachAt, 2)[1]) || 1) : 2;
const server = (args[0] ?? 'http://127.0.0.1:3400').replace(/\/+$/, '');
const origin = args[1];
const LAST = SURVIVAL.boss.every; // the first King's wave
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { if (fn()) return true; if (Date.now() > end) return false; await sleep(25); } };
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== '' ? '  ' + extra : ''}`); };
const S = JSON.stringify;

function open(name) {
  return new Promise((resolve, reject) => {
    const s = io(server, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session: 'rv' + Math.random().toString(36).slice(2, 12) }, extraHeaders: origin ? { Origin: origin } : undefined });
    const c = { s, name, room: null, init: null, st: null, up: null, bots: new Map(), crates: new Map(), powerups: new Map(), opened: [], hits: [], shots: 0, picks: [], events: new Map(), goals: new Map(), king: null, drop: null, seq: 0, sw: 0, at: [0, 0, 0] };
    const state = (m) => { if (c.st && m.n <= c.st.n) return; c.st = m; c.goals.set(m.wave, Math.max(c.goals.get(m.wave) ?? 0, m.goal)); if (m.event) c.events.set(m.wave, m.event.id); if (m.boss) c.king = m.boss.id; };
    const bot = (w) => { if (w[5] === BotState.Inactive) c.bots.delete(w[0]); else c.bots.set(w[0], w); };
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', (m) => { c.init = m; c.st = null; if (m.survival) state(m.survival); c.up = m.upgrades ?? null; c.hp = m.you.hp; c.bots.clear(); (m.bots?.bots ?? []).forEach(bot); c.powerups = new Map((m.powerups ?? []).map((p) => [p[0], p])); if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('survival:state', state);
    s.on('bots:state', (m) => { if (m.full) c.bots.clear(); m.bots.forEach(bot); });
    s.on('upgrade:state', (m) => { c.up = m; });
    s.on('player:health', (m) => { if (m[0] === c.init?.you.id) c.hp = m[1]; });
    s.on('zombie:hit', (m) => c.hits.push(m));
    s.on('powerup:spawned', (p) => c.powerups.set(p[0], p));
    s.on('powerup:taken', (m) => c.powerups.delete(m[0]));
    s.on('powerup:gone', (ids) => ids.forEach((id) => c.powerups.delete(id)));
    s.on('crate:spawned', (m) => c.crates.set(m[0], m));
    s.on('crate:opened', (m) => { c.crates.delete(m[0]); c.opened.push(m); });
    s.on('crate:gone', (ids) => ids.forEach((id) => c.crates.delete(id)));
    s.on('disconnect', (why) => { if (why !== 'io client disconnect') c.drop = why; });
    s.on('connect_error', (e) => reject(e));
    s.once('room:state', () => resolve(c));
    c.req = (ev, ...a) => s.timeout(8000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
    c.move = (x, y, z, yaw = 0) => { c.at = [x, y, z]; s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]); };
  });
}

/** One player's match. Returns what it saw. */
async function match(weapon, i) {
  const c = await open(`Rel${i}`), W = WEAPONS[weapon], end = Date.now() + 480000, over = () => Date.now() > end || !!c.drop || c.st?.phase === 'defeat' || c.room?.round?.state === 'results';
  const made = await c.req('room:create', { mode: 'survival' });
  await waitFor(() => c.room?.code);
  const armed = await c.req('room:weapon', weapon);
  await c.req('room:ready', true);
  const started = await c.req('room:start', {});
  c.ok = made.ok && armed.ok && started.ok && (await waitFor(() => c.st?.wave === 1 && c.st.phase === 'wave', 20000));
  if (!c.ok) return c;
  const aloft = () => c.move(c.at[0], 20, c.at[2]); // out of every zombie's reach
  /** Hops next to a zombie, attacks, and up again. */
  const hit = async () => {
    if (c.st.boss?.slam) { aloft(); return sleep(60); } // his Ground Slam is on its way: stay off the ground, as a player would jump
    const cross = c.hp < 60 ? [...c.powerups.values()].find((p) => p[1] === 'health') : null;
    if (cross) { c.move(cross[2], cross[3] + 0.12, cross[4]); await sleep(150); c.s.emit('powerup:collect', cross[0]); await sleep(150); return aloft(); }
    const all = [...c.bots.values()], b = all.find((w) => w[0] !== c.king) ?? all[0];
    if (!b) return sleep(80);
    const far = b[0] === c.king ? Math.min(7.5, W.range + SURVIVAL.boss.king.hitRadius - 0.3) : 1.6, // the King: beyond his swipe, and his slam if the weapon reaches that far
      yaw = b[3] + Math.PI, x = b[1] + Math.sin(b[3]) * far, z = b[2] + Math.cos(b[3]) * far; // in front of it, facing it
    c.move(x, 0.12, z, yaw);
    c.s.emit('player:swing', [++c.sw, W.range, yaw]); c.shots++;
    await sleep(PRIMARIES[weapon].impactMs + 80); // the attack lands this long after the click: stay until then
    aloft();
    await sleep(Math.max(60, W.cooldownMs - PRIMARIES[weapon].impactMs - 40));
  };
  while (!over()) {
    const w = c.st.wave;
    if (c.st.phase === 'intermission') {
      if (w >= LAST) break;
      if (await waitFor(() => c.up?.offer?.wave === w, 4000)) { const id = c.up.offer.cards[0], r = await c.req('upgrade:pick', [w, id]); c.picks.push([w, id, r.ok]); }
      await waitFor(() => over() || c.st.wave > w, 20000);
      continue;
    }
    // From wave 2 on the last few zombies are left standing until a crate has come and been opened (once per wave, not in the King's).
    // A few, not one: a chain or a piercing bolt defeats several at once.
    const want = w >= CRATES.firstWave && w < LAST && !c.opened.some((o) => o.wave === w);
    if (want && c.st.goal - c.st.defeated <= 4) {
      aloft();
      const came = await waitFor(() => over() || c.crates.size > 0, CRATES.firstMaxMs + 5000);
      const k = [...c.crates.values()][0];
      if (!came || !k) { c.noCrate = w; c.opened.push({ wave: w }); continue; }
      const n = c.opened.length;
      c.move(k[1] + 1, k[2] + 0.1, k[3]);
      await sleep(80);
      const r = await c.req('crate:open', k[0]);
      await waitFor(() => over() || c.opened.length > n, CRATES.openMs + 3000);
      aloft();
      const o = c.opened[n];
      if (o) o.wave = w; else { c.noCrate = `${w}: ${S(r)}`; c.opened.push({ wave: w }); }
      continue;
    }
    await hit();
  }
  aloft();
  // The match stays open until it is ended here: later waves would only blur what is checked.
  c.done = { wave: c.st?.wave, phase: c.st?.phase, levels: { ...c.up?.levels } };
  c.secs = Math.round((Date.now() - end) / 1000) + 480;
  const r = await c.req('round:end');
  c.res = r.ok && (await waitFor(() => c.room?.round?.state === 'results', 6000)) && c.room.round.survival;
  return c;
}

const t0 = Date.now();
const health = await fetch(`${server}/health`).then((r) => r.json()).catch(() => null);
check('GET /health answers {ok:true}', health?.ok === true);
const plan = Array.from({ length: each }, () => WEAPON_IDS).flat();
const cs = await Promise.all(plan.map((w, i) => match(w, i)));
for (const [i, c] of cs.entries()) {
  const T = `${plan[i]} ${Math.floor(i / WEAPON_IDS.length) + 1}`;
  const real = c.opened.filter((o) => Array.isArray(o));
  check(`${T}: cleared waves 1–${LAST}, the Zombie King included`, c.ok && !c.drop && c.done?.phase === 'intermission' && c.done.wave === LAST && c.king !== null, S({ wave: c.done?.wave, phase: c.done?.phase, hp: c.hp, drop: c.drop, seconds: c.secs }));
  check(`${T}: the standard wave sizes`, [1, 2, 3, 4].every((w) => c.goals.get(w) === zombiesForWave(w, 1)) && c.goals.get(LAST) >= bossEscorts(LAST, 1) + 1, S([...c.goals]));
  const kingMax = Math.max(0, ...c.hits.filter((h) => h[0] === c.king).map((h) => h[2])); // ids are reused: an earlier zombie may have had his
  check(`${T}: the King has his standard health`, kingMax === bossStats(1, 1).health, String(kingMax));
  // The first hit on a fresh zombie before any upgrade or boost (wave 1).
  const first = c.hits.find((h) => h[2] < 1000 && h[2] - h[1] > 0);
  check(`${T}: its own damage`, first && first[2] - first[1] === WEAPONS[plan[i]].damage[0], first && `${first[2] - first[1]} of ${first[2]}`);
  check(`${T}: an upgrade after each of the four waves`, c.picks.length === LAST - 1 && c.picks.every((p) => p[2]) && Object.values(c.done.levels).reduce((a, b) => a + b, 0) >= LAST - 1, S(c.picks.map((p) => p[1])));
  check(`${T}: a mystery crate opened in each of waves ${CRATES.firstWave}–${LAST - 1}`, real.length === LAST - CRATES.firstWave && real.every((o) => o[1] === c.init.you.id && CRATE_REWARD_IDS.includes(o[2])), S([real.map((o) => o[2]), c.noCrate]));
  check(`${T}: wave events only from wave ${SURVIVAL.events.firstWave}, never in the King's`, [...c.events].every(([w, id]) => w >= SURVIVAL.events.firstWave && w < LAST && WAVE_EVENT_IDS.includes(id)), S([...c.events]));
}
const met = cs.flatMap((c) => [...c.events.values()]);
const luck = `random wave events come (${cs.length} matches, two chances each)`;
if (met.length || cs.length >= 6) check(luck, met.length > 0, met.join(', ') || 'none this time: rare with six matches, run it again');
else console.log(`INFO  ${luck}: none this time (about one run in eight with three matches)`);
check('the host ends each match: results with the waves cleared', cs.every((c) => c.res && c.res.cleared === LAST), S(cs.map((c) => c.res && [c.res.result, c.res.wave, c.res.cleared, c.res.defeated])));
for (const c of cs) c.s.disconnect();
console.log(`${failed ? `\n${failed} check(s) FAILED` : '\nAll production Survival checks passed'} (${Math.round((Date.now() - t0) / 1000)} s)`);
process.exit(failed ? 1 : 0);
