// Phase 3.16 regression: Aliens vs. Zombies team mode and the species abilities.
//
//   node tools/tests/team-mode.mjs [baseUrl] [serverUrl] [--shots DIR]
//
// baseUrl defaults to http://localhost:5173/ (the dev server; its Socket.IO server is then
// http://127.0.0.1:3001). Against a production server (`npm start`) pass its URL once, e.g.
// http://localhost:3000/. --shots saves the team-mode screenshots into DIR.
//
// Needs a server with SOLO_TESTING=1 (on by default with `npm run dev`): the suite uses the short
// test round lengths (10 and 40 s) that only such servers accept. It also needs the one-hit rules it was
// written for (COMBAT_TUNING, development and test servers only), because it scores with single hits:
//
//   PORT=3310 SOLO_TESTING=1 COMBAT_TUNING='{"oneHit":true}' node server/index.ts
//   node tools/tests/team-mode.mjs http://localhost:3310/
//
// On a server with the real health rules it stops at the first hit and says so. Those rules are covered by
// combat.mjs, combat-ui.mjs and release-smoke.mjs.
//
// Part 1 drives the protocol with raw Socket.IO clients (the server decides teams, abilities,
// cooldowns, scores and outcomes); part 2 drives the real UI in headless Chrome, one browser per
// page, and takes the screenshots.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { chromeOptions } from './chrome.mjs';
import { PRIMARIES, SPECIES_ABILITIES, STOMP, TELEPORT, abilitiesFor, parseSpecial } from '../../shared/abilities.ts';
import { MODES } from '../../shared/modes.ts';
import { smallerTeam, startProblem } from '../../shared/rooms.ts';
import { teamWinner } from '../../shared/rounds.ts';
import { SNOWBALL_POINTS } from '../../shared/snowball-points.ts';
import { SNOWBALLS } from '../../shared/snowballs.ts';
import { RESPAWN_MS, SPAWN_PROTECTION_MS, SWING_COOLDOWN_MS, TAG_HALF_ANGLE, TAG_RANGE } from '../../shared/protocol.ts';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const base = args[0] ?? 'http://localhost:5173/';
const serverUrl = args[1] ?? (base.includes(':5173') ? 'http://127.0.0.1:3001' : base);
const quality = shots ? 'medium' : 'low';
if (shots) mkdirSync(shots, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let section = '';
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const head = (n) => {
  section = n;
  console.log(`\n--- ${n}`);
};
const errors = [];
const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(15);
  }
};
const wire = (o) => ['body', 'hat', 'glasses', 'face', 'clothing', 'back', 'species', 'horns', 'headphones', 'hair', 'jacket'].map((k) => o[k]);
const ALIEN = (body = 'golden', extra = {}) => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'alien', horns: 'antennae', headphones: 'none', hair: 'none', jacket: 'none', ...extra });
const ZOMBIE = (body = 'lime', extra = {}) => wire({ body, hat: 'none', glasses: 'none', face: 'none', clothing: 'none', back: 'none', species: 'zombie', horns: 'curved', headphones: 'none', hair: 'mohawk', jacket: 'hoodie', ...extra });
const rand = () => Math.random().toString(36).slice(2, 12);
const AVZ = 'aliens-vs-zombies';
/** Down for RESPAWN_MS, then protected: a victim can be tagged again after this. */
const AGAIN_MS = RESPAWN_MS + SPAWN_PROTECTION_MS + 300;

// --- Raw clients -----------------------------------------------------------------------------

const clients = new Set();
/** A Socket.IO page without the UI; reports each round's world as loaded. Resolves after its first room state. */
function client(name, { session = 'tm' + rand(), look, looks } = {}) {
  return new Promise((resolve, reject) => {
    const auth = { name, session };
    if (look) auth.look = look;
    if (looks) auth.looks = looks;
    const s = io(serverUrl, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
    const c = { s, name, session, room: undefined, states: [], ev: [], init: null, inits: 0, seq: 0, swings: 0, specials: 0 };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => {
      c.room = r;
      c.states.push(r);
    });
    s.on('world:init', (m) => {
      c.init = m;
      c.inits++;
      if (c.room?.round) s.emit('round:loaded', c.room.round.id);
    });
    s.on('connect_error', (e) => reject(new Error(`${name}: ${e.message}`)));
    s.once('room:state', () => resolve(c));
    c.req = async (ev, ...a) => {
      const n = c.states.length;
      const r = await s.timeout(5000).emitWithAck(ev, ...a).catch(() => ({ ok: false, code: 'timeout' }));
      if (r.ok) await waitFor(() => c.states.length > n, 600);
      return r;
    };
    c.id = () => c.init?.you.id;
    c.me = () => c.room?.members.find((m) => m.id === c.room.you) ?? null;
    c.member = (other) => c.room?.members.find((m) => m.name === other.name) ?? null;
    c.round = () => c.room?.round ?? null;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = () => s.emit('player:swing', ++c.swings);
    c.special = (x = 0, y = 0, z = 0) => s.emit('ability:special', [++c.specials, x, y, z]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
/**
 * A room of raw clients, everyone ready; the first one hosts. Newcomers join the smaller team, so in
 * Aliens vs. Zombies the order alternates aliens, zombies, aliens, zombies.
 */
async function room(names, settings = { mode: AVZ }) {
  const cs = [];
  for (const [i, n] of names.entries()) cs.push(await client(n, { look: i % 2 ? ZOMBIE() : ALIEN() }));
  const [h, ...g] = cs;
  await h.req('room:create', settings);
  for (const x of g) await x.req('room:join', h.room.code);
  for (const x of cs) await x.req('room:ready', true);
  return cs;
}
/** Starts `h`'s room and waits for the round to be active for everyone in `all`. */
async function play(h, all = [h]) {
  const r = await h.req('room:start', all.length === 1 ? { solo: true } : {});
  const ok = r.ok && (await waitFor(() => all.every((c) => c.room?.round?.state === 'active' && c.init?.you), 8000));
  if (!ok) return null;
  for (const c of all) c.move(c.init.you.x, 0, c.init.you.z, 0); // every player placed (specials need it)
  await sleep(120);
  return h.round();
}
/** `a` swings; resolves with the player:ko it sees for `victim` (or null) within `ms`. */
async function swingAt(a, victim, ms = 1200) {
  const t0 = Date.now();
  a.swing();
  const ok = await waitFor(() => a.since('player:ko', t0).some((e) => e.msg[0] === victim.id()), ms);
  if (!ok && a.since('player:health', t0).some((e) => e.msg[0] === victim.id() && e.msg[3] === 'hit' && e.msg[1] > 0)) {
    console.error(`\nThis server uses the health rules: a hit only hurt ${victim.name}. Start it with COMBAT_TUNING='{"oneHit":true}' (see the top of this file).`);
    process.exit(2);
  }
  return ok ? a.since('player:ko', t0).find((e) => e.msg[0] === victim.id()).msg : null;
}
const teamsOf = (c) => Object.fromEntries((c.room?.members ?? []).map((m) => [m.name, m.team]));

// =============================================================================================
// Part 1: protocol
// =============================================================================================

head('0 server');
{
  const probe = await client('Probe');
  await probe.req('room:create', {});
  const solo = probe.room.soloTesting;
  check('the server runs with SOLO_TESTING (needed by this suite)', solo === true);
  probe.close();
  if (!solo) {
    console.log('\nStart the server with SOLO_TESTING=1 (npm run dev turns it on).');
    process.exit(1);
  }
}

head('1 rules and balance parameters');
{
  const a = MODES[AVZ];
  check('Aliens vs. Zombies is playable: two teams, 2–16 players, 5 min, team and individual scoring', a.available && a.rules.teams === 'two-teams' && a.players.min === 2 && a.players.max === 16 && a.roundSeconds === 300 && a.rules.scoring === 'team-and-individual');
  check('no friendly tagging; the higher team total wins', !a.rules.friendlyTagging && a.rules.victory === 'team-knockouts');
  check('Infection was replaced by Survival (Phase 3.19.2); Aliens vs. Zombies is unchanged by it', !('infection' in MODES) && MODES.survival.available && a.rules.teams === 'two-teams');
  const axe = PRIMARIES.axe;
  check('the axe keeps its Phase 3.0 values (Free-for-All unchanged)', axe.range === TAG_RANGE && Math.abs(axe.halfAngle - TAG_HALF_ANGLE) < 1e-9 && axe.cooldownMs === SWING_COOLDOWN_MS, JSON.stringify(axe));
  // Phase 3.16.5: the species decides the abilities in every mode (it was the axe and no special in Free-for-All before).
  check('Free-for-All (Phase 3.16.5): the species decides: alien Energy Pulse + Teleport, zombie Swipe + Stomp, a team is ignored', JSON.stringify(abilitiesFor(MODES['free-for-all'], null, 'alien')) === '{"primary":"energy-pulse","special":"teleport"}' && JSON.stringify(abilitiesFor(MODES['free-for-all'], null, 'zombie')) === '{"primary":"zombie-swipe","special":"zombie-stomp"}' && abilitiesFor(MODES['free-for-all'], 'zombies', 'alien').primary === 'energy-pulse');
  check('teams: the team decides, whatever the look', abilitiesFor(a, 'aliens', 'zombie').primary === 'energy-pulse' && abilitiesFor(a, 'zombies', 'alien').special === 'zombie-stomp');
  check('aliens: Energy Pulse + Teleport; zombies: Zombie Swipe + Zombie Stomp', SPECIES_ABILITIES.alien.primary === 'energy-pulse' && SPECIES_ABILITIES.alien.special === 'teleport' && SPECIES_ABILITIES.zombie.primary === 'zombie-swipe' && SPECIES_ABILITIES.zombie.special === 'zombie-stomp');
  const p = PRIMARIES['energy-pulse'], w = PRIMARIES['zombie-swipe'];
  check('Energy Pulse reaches further and narrower than the axe; the Swipe is wider and shorter than the Pulse', p.range > axe.range && p.halfAngle < axe.halfAngle && w.halfAngle > axe.halfAngle && w.range < p.range);
  check('special cooldowns: Teleport 6 s, Stomp 8 s', TELEPORT.cooldownMs === 6000 && STOMP.cooldownMs === 8000);
  check('special payloads are validated', parseSpecial([1, 2, 3, 4])?.length === 4 && [null, [1, 2, 3], [-1, 0, 0, 0], [1.5, 0, 0, 0], [1, NaN, 0, 0], [1, 999, 0, 0], ['1', 0, 0, 0]].every((x) => parseSpecial(x) === null));
  check('teams: draws on equal totals', teamWinner({ aliens: 3, zombies: 1 }) === 'aliens' && teamWinner({ aliens: 0, zombies: 2 }) === 'zombies' && teamWinner({ aliens: 2, zombies: 2 }) === 'draw');
  check('newcomers join the smaller team (aliens on a tie)', smallerTeam({ aliens: 0, zombies: 0 }) === 'aliens' && smallerTeam({ aliens: 2, zombies: 1 }) === 'zombies' && smallerTeam({ aliens: 1, zombies: 2 }) === 'aliens');
  check('a start needs a player on each team', startProblem(a, 3, 3, false, false, { aliens: 3, zombies: 0 })?.code === 'empty-team' && startProblem(a, 3, 3, false, false, { aliens: 2, zombies: 1 }) === null);
}

head('2 team selection and auto-assign');
let T = [];
{
  T = await room(['Ava', 'Zane', 'Abe', 'Zia'], { mode: AVZ, roundSeconds: 40 });
  const [h, z1, a2, z2] = T;
  const teams = teamsOf(h);
  check('newcomers alternate between the teams (balanced)', teams.Ava === 'aliens' && teams.Zane === 'zombies' && teams.Abe === 'aliens' && teams.Zia === 'zombies', JSON.stringify(teams));
  let r = await z1.req('room:team', 'aliens');
  check('a player changes team before the start; everyone sees it', r.ok && (await waitFor(() => h.member(z1)?.team === 'aliens' && a2.member(z1)?.team === 'aliens')));
  r = await z1.req('room:team', 'auto');
  check('auto-assign: back to the smaller team', r.ok && (await waitFor(() => h.member(z1)?.team === 'zombies')), JSON.stringify(teamsOf(h)));
  r = await z1.req('room:team', 'auto');
  check('auto-assign on equal teams keeps the team', r.ok && h.member(z1)?.team === 'zombies');
  r = await z1.req('room:team', 'pirates');
  check('an unknown team is refused', !r.ok && r.code === 'bad-settings', r.code);
  check('the team decides the species shown (the saved look of that species)', h.member(z1)?.species === 'zombie' && h.member(a2)?.species === 'alien' && h.member(z2)?.species === 'zombie');
  const f = await client('Fran');
  await f.req('room:create', {});
  r = await f.req('room:team', 'aliens');
  check('Free-for-All has no teams', !r.ok && r.code === 'no-teams' && f.me()?.team === null, JSON.stringify({ r, team: f.me()?.team }));
  r = await f.req('room:settings', { mode: AVZ });
  check('switching the room to Aliens vs. Zombies assigns teams', r.ok && f.me()?.team === 'aliens');
  r = await f.req('room:settings', { mode: 'free-for-all' });
  check('and back to Free-for-All removes them', r.ok && f.me()?.team === null);
  f.close();
}

head('3 balancing, ready and start requirements');
{
  const [h, z1, a2, z2] = T;
  await z1.req('room:team', 'aliens');
  await z2.req('room:team', 'aliens');
  await waitFor(() => Object.values(teamsOf(h)).every((t) => t === 'aliens'));
  let r = await h.req('room:start', {});
  check('everyone on one team: the start is refused (empty team)', !r.ok && r.code === 'empty-team', r.code);
  r = await z1.req('room:balance');
  check('only the host balances', !r.ok && r.code === 'not-host', r.code);
  r = await h.req('room:balance');
  const after = teamsOf(h);
  check('Balance: 2 vs 2, the most recent arrivals moved', r.ok && after.Ava === 'aliens' && after.Zane === 'aliens' && after.Abe === 'zombies' && after.Zia === 'zombies', JSON.stringify(after));
  // Back to the usual sides for the rest of the suite.
  await a2.req('room:team', 'aliens');
  await z1.req('room:team', 'zombies');
  await waitFor(() => teamsOf(h).Zane === 'zombies' && teamsOf(h).Abe === 'aliens');
  await z2.req('room:ready', false);
  r = await h.req('room:start', {});
  check('not everyone ready: refused as before', !r.ok && r.code === 'not-ready', r.code);
  await z2.req('room:ready', true);
}

head('4 species appearance and independent saved looks');
let L;
{
  // Lena prefers aliens (her look) but saved a lilac zombie too.
  L = await client('Lena', { look: ALIEN('ocean', { hat: 'cap' }), looks: [ALIEN('ocean', { hat: 'cap' }), ZOMBIE('lilac', { hat: 'cowboy-hat' })] });
  const h = T[0];
  await L.req('room:join', h.room.code);
  check('joins the smaller team', L.me()?.team === 'aliens' || L.me()?.team === 'zombies');
  await L.req('room:team', 'zombies');
  await waitFor(() => h.member(L)?.team === 'zombies');
  let m = h.member(L);
  check('on the zombies: her saved zombie look (lilac, cowboy hat)', m?.species === 'zombie' && m.body === 'lilac' && m.look[1] === 'cowboy-hat', JSON.stringify(m?.look));
  // She edits her alien look while a zombie: the zombie look is untouched.
  L.s.emit('player:look', ALIEN('cherry', { hat: 'cap' }));
  await sleep(300);
  m = h.member(L);
  check('editing the other species does not change the team look', m?.species === 'zombie' && m.body === 'lilac');
  await L.req('room:team', 'aliens');
  await waitFor(() => h.member(L)?.team === 'aliens');
  m = h.member(L);
  check('switching to the aliens shows her (edited) alien look', m?.species === 'alien' && m.body === 'cherry', JSON.stringify(m?.look));
  L.s.emit('player:look', ZOMBIE('lime', { hat: 'cowboy-hat' }));
  await sleep(1200);
  await L.req('room:team', 'zombies');
  await waitFor(() => h.member(L)?.team === 'zombies');
  check('each species keeps its own saved look', h.member(L)?.body === 'lime' && h.member(L)?.species === 'zombie', JSON.stringify(h.member(L)?.look));
  await L.req('room:leave');
  L.close();
}

head('5 primary abilities');
let A1, Z1, A2, Z2;
{
  [A1, Z1, A2, Z2] = T;
  const rd = await play(A1, T);
  check('the round starts for everyone', !!rd);
  const init = A1.init;
  check('world:init: teams, specials and team totals', init.you.team === 'aliens' && init.you.special === 0 && JSON.stringify(init.teamScores) === '[0,0]' && init.players.every((p) => p.team === 'aliens' || p.team === 'zombies'), JSON.stringify({ team: init.you.team, special: init.you.special, ts: init.teamScores }));
  // Everyone's world:init (the others may enter the world after us: then player:joined carries them).
  const joinedZane = A1.ev.find((e) => (e.ev === 'player:joined' && e.msg.name === 'Zane'))?.msg ?? init.players.find((p) => p.name === 'Zane');
  check('the look shown in the game is the team species', Z1.init.you.look[6] === 'zombie' && joinedZane?.look[6] === 'zombie' && joinedZane.team === 'zombies' && init.you.look[6] === 'alien', JSON.stringify({ zane: joinedZane?.look, you: init.you.look }));
  // Energy Pulse: 2.3 m straight ahead (the axe reaches 1.7 m).
  A1.move(10, 0, 10, 0);
  Z1.move(10, 0, 12.3, Math.PI);
  await sleep(150);
  const k1 = await swingAt(A1, Z1);
  check('Energy Pulse tags an opponent 2.3 m ahead', !!k1);
  check('player:ko carries the team totals (aliens 1, zombies 0)', k1?.length === 7 && k1[5] === 1 && k1[6] === 0, JSON.stringify(k1));
  // Narrow: an opponent beside the alien is not hit.
  await sleep(PRIMARIES['energy-pulse'].cooldownMs + 50);
  A1.move(20, 0, 20, 0);
  Z2.move(21.2, 0, 20, 0);
  await sleep(150);
  check('…but not one beside it (narrow cone)', !(await swingAt(A1, Z2, 700)));
  // Friendly: a team mate right in front is never tagged.
  await sleep(PRIMARIES['energy-pulse'].cooldownMs + 50);
  A2.move(20, 0, 21.2, 0);
  await sleep(150);
  check('team mates are never tagged (Energy Pulse)', !(await swingAt(A1, A2, 700)));
  // Zombie Swipe: wide, an alien beside the zombie (90°) is hit.
  Z2.move(30, 0, 30, 0);
  A2.move(31.4, 0, 30, 0);
  await sleep(150);
  const k2 = await swingAt(Z2, A2);
  check('Zombie Swipe tags an opponent beside it (wide sweep)', !!k2 && k2[5] === 1 && k2[6] === 1, JSON.stringify(k2));
  await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 50);
  Z1.move(30, 0, 31.2, 0); // Zane is still down (respawning): not tagged either way
  A2.move(29, 0, 29, 0);
  Z2.move(30, 0, 30, 0);
  await sleep(150);
  check('team mates are never tagged (Zombie Swipe)', !(await swingAt(Z2, Z1, 700)));
  check('team totals agree everywhere', [A1, Z1, A2, Z2].every((c) => { const k = c.ev.filter((e) => e.ev === 'player:ko').pop()?.msg; return k && k[5] === 1 && k[6] === 1; }));
}

head('6 Teleport');
{
  await sleep(AGAIN_MS); // everyone back in play
  A1.move(40, 0, 40, 0);
  await sleep(150);
  let t0 = Date.now();
  A1.special(40, 0, 40 + TELEPORT.distance + TELEPORT.slack + 1.5);
  check('too far: refused (ready now)', await waitFor(() => A1.since('ability:ready', t0).length === 1, 1000) && A1.since('ability:ready', t0)[0].msg === 0 && Z1.since('ability:used', t0).length === 0);
  t0 = Date.now();
  A1.special(44, 3.5, 40);
  check('too high: refused', await waitFor(() => A1.since('ability:ready', t0).length === 1, 1000) && Z1.since('ability:used', t0).length === 0);
  t0 = Date.now();
  A1.special(40, 0.4, 45);
  const used = await waitFor(() => [A1, Z1, A2, Z2].every((c) => c.since('ability:used', t0).length === 1), 1500);
  const u = A1.since('ability:used', t0)[0]?.msg;
  check('valid hop: everyone sees ability:used (destination, origin, cooldown)', used && u[0] === A1.id() && u[1] === 'teleport' && u[2] === 40 && u[3] === 0.4 && u[4] === 45 && u[5] === TELEPORT.cooldownMs && u[6] === 40 && u[8] === 40, JSON.stringify(u));
  t0 = Date.now();
  A1.special(40, 0.4, 48);
  const ready = await waitFor(() => A1.since('ability:ready', t0).length === 1, 1000);
  const left = A1.since('ability:ready', t0)[0]?.msg;
  check('cooling down: refused with the time left (server clock)', ready && left > 5000 && left <= TELEPORT.cooldownMs && Z1.since('ability:used', t0).length === 0, String(left));
  // The server moved the player: a zombie beside the destination can tag there.
  Z1.move(40, 0, 43.8, 0);
  await sleep(150);
  check('the server placed the player at the destination', !!(await swingAt(Z1, A1)));
}

head('7 Zombie Stomp');
{
  await sleep(AGAIN_MS);
  Z2.move(60, 0, 60, 0);
  A2.move(62.4, 0, 60, 0); // opponent inside the ring
  Z1.move(60.8, 0, 60, 0); // team mate inside the ring
  A1.move(66, 0, 60, 0); // opponent outside the ring
  await sleep(150);
  const t0 = Date.now();
  Z2.special(0, 0, 0);
  const used = await waitFor(() => [A1, Z1, A2, Z2].every((c) => c.since('ability:used', t0).length === 1), 1500);
  const u = Z2.since('ability:used', t0)[0]?.msg;
  check('ability:used for everyone, at the zombie, 8 s cooldown', used && u[1] === 'zombie-stomp' && u[2] === 60 && u[4] === 60 && u[5] === STOMP.cooldownMs, JSON.stringify(u));
  const ko = await waitFor(() => Z2.since('player:ko', t0).some((e) => e.msg[0] === A2.id()), 1500);
  const k = Z2.since('player:ko', t0).find((e) => e.msg[0] === A2.id());
  check('the ring tags the opponent inside it when the bounce lands', ko && k.t - t0 >= STOMP.impactMs - 60, k ? `${k.t - t0} ms` : '');
  await sleep(300);
  const kos = Z2.since('player:ko', t0).map((e) => e.msg[0]);
  check('…but not the team mate, nor the opponent outside', !kos.includes(Z1.id()) && !kos.includes(A1.id()), JSON.stringify(kos));
  // A stomp cancelled by the end of the round never scores.
}

head('8 cooldown sync and reconnection');
{
  const before = Z2.ev.filter((e) => e.ev === 'player:ko').pop()?.msg;
  const session = Z2.session;
  Z2.close();
  await sleep(400);
  const back = await client('Zia', { session, look: ZOMBIE() });
  await waitFor(() => !!back.init, 3000);
  const you = back.init?.you;
  check('reconnect: same team', you?.team === 'zombies');
  check('reconnect: the special keeps cooling down (not reset, not extended)', you?.special > 3000 && you?.special < STOMP.cooldownMs, String(you?.special));
  check('reconnect: the team totals so far', JSON.stringify(back.init?.teamScores) === JSON.stringify([before[5], before[6]]), JSON.stringify(back.init?.teamScores));
  check('reconnect: the others\' teams too', back.init.players.every((p) => p.team === (p.name.startsWith('A') ? 'aliens' : 'zombies')));
  const t0 = Date.now();
  back.move(70, 0, 70, 0);
  await sleep(100);
  back.special(0, 0, 0);
  check('and Q is still refused until the cooldown ends', await waitFor(() => back.since('ability:ready', t0).length === 1, 1000) && back.since('ability:ready', t0)[0].msg > 2000);
  Z2 = back;
  T[3] = back;
}

head('9 round completion and team victory');
{
  // The 40 s round goes on (aliens 1, zombies 3 so far: the swipe, the tag at the Teleport's destination
  // and the stomp); one more for the aliens, then the host ends it.
  await sleep(AGAIN_MS);
  A2.move(80, 0, 80, 0);
  Z1.move(80, 0, 81.5, 0);
  await sleep(150);
  const k = await swingAt(A2, Z1);
  check('one more for the aliens (2–3)', !!k && k[5] === 2 && k[6] === 3, JSON.stringify(k));
  // A stomp started just before the end never scores after it.
  Z2.move(80, 0, 83, 0);
  await sleep(100);
  await A1.req('round:end');
  check('results for everyone', await waitFor(() => T.every((c) => c.round()?.state === 'results'), 3000));
  const r = A1.round();
  check('results: the higher total wins (zombies 3–2), with both totals', r.teams?.winner === 'zombies' && r.teams.scores.aliens === 2 && r.teams.scores.zombies === 3, JSON.stringify(r.teams));
  check('every standing carries its team and its own knockouts', r.standings.length === 4 && r.standings.every((s) => (s.team === 'aliens' || s.team === 'zombies') && typeof s.score === 'number'));
  check('individual contributions add up to the team totals', ['aliens', 'zombies'].every((t) => r.standings.filter((s) => s.team === t).reduce((n, s) => n + s.score, 0) === r.teams.scores[t]), JSON.stringify(r.standings.map((s) => [s.name, s.team, s.score])));
  const t0 = Date.now();
  Z2.special(0, 0, 0);
  await sleep(STOMP.impactMs + 300);
  check('no specials or knockouts after the end', Z2.since('ability:used', t0).length === 0 && Z2.since('player:ko', t0).length === 0);
}

head('10 rematch keeps the teams; a draw');
{
  const r = await A1.req('round:rematch');
  check('Play Again: a new round, same teams', r.ok && (await waitFor(() => T.every((c) => c.round()?.id === 2 && c.round()?.state === 'active'), 9000)) && JSON.stringify(teamsOf(A1)) === JSON.stringify({ Ava: 'aliens', Zane: 'zombies', Abe: 'aliens', Zia: 'zombies' }), JSON.stringify(teamsOf(A1)));
  await waitFor(() => T.every((c) => c.inits >= 2 || c === Z2), 3000);
  check('fresh totals and specials', JSON.stringify(A1.init.teamScores) === '[0,0]' && A1.init.you.special === 0 && Z2.init.you.special === 0, JSON.stringify({ ts: A1.init.teamScores, s: Z2.init.you.special }));
  for (const c of T) c.move(c.init.you.x, 0, c.init.you.z, 0);
  await sleep(150);
  A1.move(90, 0, 90, 0);
  Z1.move(90, 0, 92, 0);
  await sleep(150);
  const k1 = await swingAt(A1, Z1);
  Z2.move(100, 0, 100, 0);
  A2.move(101.3, 0, 100, 0);
  await sleep(150);
  const k2 = await swingAt(Z2, A2);
  check('one knockout each', !!k1 && !!k2 && k2[5] === 1 && k2[6] === 1);
  await A1.req('round:end');
  await waitFor(() => A1.round()?.state === 'results', 3000);
  check('equal totals: a draw', A1.round().teams?.winner === 'draw' && A1.round().teams.scores.aliens === 1, JSON.stringify(A1.round().teams));
}

head('11 host transfer');
{
  await A1.req('round:rematch');
  await waitFor(() => T.every((c) => c.round()?.id === 3 && c.round()?.state === 'active'), 9000);
  await A1.req('room:leave');
  check('the host leaves: a new host, the teams stay', await waitFor(() => Z1.room?.hostId === Z1.room?.you || Z1.room?.members.some((m) => m.host && m.name !== 'Ava'), 2000) && Z1.member(A2)?.team === 'aliens' && Z1.me()?.team === 'zombies');
  check('the round goes on', Z1.round()?.state === 'active');
  for (const c of [Z1, A2, Z2]) c.move(c.init.you.x, 0, c.init.you.z, 0);
  await sleep(150);
  A2.move(110, 0, 110, 0);
  await sleep(100);
  const t0 = Date.now();
  A2.special(110, 0, 114);
  check('abilities keep working after the host change', await waitFor(() => Z1.since('ability:used', t0).length === 1, 1500));
  A1.close();
}

head('12 room isolation and late joiners');
{
  const other = await room(['Opal', 'Ozzy'], { mode: AVZ, roundSeconds: 40 });
  await play(other[0], other);
  const t0 = Date.now();
  other[0].move(5, 0, 5, 0);
  await sleep(100);
  other[0].special(5, 0, 9);
  await waitFor(() => other[1].since('ability:used', t0).length === 1, 1500);
  await sleep(300);
  check('a special in one room reaches only that room', other[1].since('ability:used', t0).length === 1 && [Z1, A2, Z2].every((c) => c.since('ability:used', t0).length === 0));
  check('team totals are per room', JSON.stringify(other[0].init.teamScores) === '[0,0]');
  const late = await client('Lou');
  const r = await late.req('room:join', Z1.room.code);
  check('joining a running Aliens vs. Zombies game is refused (no drop-in)', !r.ok && r.code === 'in-progress', r.code);
  await Z1.req('room:end');
  await waitFor(() => Z1.room?.phase === 'waiting', 3000);
  const r2 = await late.req('room:join', Z1.room.code);
  check('joining the lobby afterwards: the smaller team', r2.ok && late.me()?.team === 'aliens', JSON.stringify({ r2, team: late.me()?.team, teams: teamsOf(Z1) }));
  late.close();
  for (const c of other) c.close();
}

head('13 Free-for-All unchanged');
{
  const [f1, f2] = await room(['Finn', 'Flo'], { mode: 'free-for-all', roundSeconds: 40 });
  await play(f1, [f1, f2]);
  check('no teams or team totals in the game', f1.init.you.team == null && f1.init.teamScores === undefined && f1.me()?.team === null);
  // Phase 3.16.5: Finn plays an alien (Energy Pulse, 2.6 m, narrow), Flo a zombie. The axe (1.7 m) is gone.
  f1.move(5, 0, 5, 0);
  f2.move(5, 0, 7.3, 0);
  await sleep(150);
  const k = await swingAt(f1, f2);
  check('Free-for-All: the alien\'s Energy Pulse tags 2.3 m ahead (the old axe could not); player:ko has no team totals', !!k && k.length === 5, JSON.stringify(k));
  await sleep(AGAIN_MS);
  const t0 = Date.now();
  f1.special(5, 0, 9);
  check('Free-for-All: the alien has Teleport now', await waitFor(() => f2.since('ability:used', t0).some((e) => e.msg[1] === 'teleport'), 1500));
  f1.close();
  f2.close();
}
for (const c of [...clients]) c.close();

// =============================================================================================
// Part 2: the UI in Chrome
// =============================================================================================

const browsers = [];
async function page(label, { size = { width: 1366, height: 768 } } = {}) {
  const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport: size, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.label = label;
  p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  await p.goto(`${base}?quality=${quality}`);
  await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  return p;
}
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name) }); };
const waitL = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const LB = (p) => p.evaluate(() => window.koreez.lobby());
const TM = (p) => p.evaluate(() => window.koreez.teams());
const RD = (p) => p.evaluate(() => window.koreez.round());
/** In-game screenshots: headless Chrome never locks the mouse, so the pause menu would cover the view. */
const hideMenu = (p) => p.addStyleTag({ content: '#esc-menu{display:none!important}#lock-hint{display:none!important}' });
const showMenu = (p) => p.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent.includes('#esc-menu{display:none') && s.remove()));
/** A spot `d` m in front of a player (and `side` m to the right), facing back at them: [x, y, z, yaw]. */
const ahead = (p, d, side = 0) => [p.x + Math.sin(p.yaw) * d - Math.cos(p.yaw) * side, p.y, p.z + Math.cos(p.yaw) * d + Math.sin(p.yaw) * side, p.yaw + Math.PI];
const you = (p) => p.evaluate(() => window.koreez.net().you && { ...window.koreez.player().position, yaw: window.koreez.player().yaw, id: window.koreez.net().you.id });
const raw = (id) => [...clients].find((c) => c.id() === id);

head('UI 1 team selection lobby');
const [A, B] = await Promise.all([page('A'), page('B')]);
const C = await client('Cosmo', { look: ALIEN('golden', { hat: 'cap', headphones: 'headphones' }) });
const D = await client('Mabel', { look: ZOMBIE('lilac', { hat: 'cowboy-hat' }), looks: [ALIEN('cherry'), ZOMBIE('lilac', { hat: 'cowboy-hat' })] });
let code = '';
{
  await A.fill('#nickname', 'Anna');
  await A.click('#play');
  await waitL(A, () => window.koreez.lobby().link === 'connected');
  check('the Aliens vs. Zombies card can be chosen', await A.evaluate(() => window.koreez.lobby().cards.find((c) => c.id === 'aliens-vs-zombies')?.enabled));
  await A.click('.lb-card[data-mode="aliens-vs-zombies"] .lb-card-btn');
  await A.fill('#lb-create-name', 'Saucer vs Graveyard');
  await A.press('#lb-create-name', 'Tab');
  await A.click('#lb-create-go');
  await waitL(A, () => window.koreez.lobby().screen === 'room');
  code = (await LB(A)).room.code;
  await B.evaluate(() => window.koreez.chooseSpecies('zombie', false));
  await B.fill('#nickname', 'Zed');
  await B.click('#play');
  await waitL(B, () => window.koreez.lobby().link === 'connected');
  await B.click('#lb-to-join');
  await B.fill('#lb-code', code);
  await B.click('#lb-join-go');
  await waitL(B, () => window.koreez.lobby().screen === 'room');
  await C.req('room:join', code);
  await D.req('room:join', code);
  check('four players', await waitL(A, () => window.koreez.lobby().room.members.length === 4));
  let t = (await LB(A)).teams;
  check('two team columns with names and sizes', t.shown && t.columns.length === 2 && t.columns[0].team === 'aliens' && t.columns[1].team === 'zombies' && t.columns[0].count === 2 && t.columns[1].count === 2, JSON.stringify(t.columns));
  check('the plain player list is hidden in team modes', await A.evaluate(() => document.getElementById('lb-members').hidden));
  check('Anna is on the aliens (her team marked, its Join button off)', t.columns[0].mine && t.columns[0].names.includes('Anna') && !t.columns[0].joinEnabled && t.columns[1].joinEnabled && /Join Zombies/.test(t.columns[1].join));
  check('Zed (prefers zombies) joined the smaller team: zombies', t.columns[1].names.includes('Zed'));
  check('auto-assign offered; teams balanced', t.auto && /balanced/i.test(t.hint), t.hint);
  // The team decides the species: Zed on the aliens shows his saved (default) alien look.
  await B.click('.lb-team-join[data-team="aliens"]');
  check('Zed joins the aliens: he is shown as an alien', await waitL(A, () => { const m = window.koreez.lobby().room.members.find((x) => x.name === 'Zed'); return m.team === 'aliens' && m.species === 'alien'; }, null, 3000));
  check('his own saved zombie look is untouched on his computer', (await TM(B)).saved.species === 'zombie');
  await D.req('room:team', 'aliens');
  check('both on one side: start disabled, "Both teams need at least one player."', await waitL(A, () => { const l = window.koreez.lobby(); return l.teams.columns[1].count === 0 && !l.start.enabled && /Both teams/.test(l.teams.hint); }, null, 3000), JSON.stringify((await LB(A)).teams.hint));
  await D.req('room:team', 'zombies');
  t = (await LB(A)).teams;
  await waitL(A, () => window.koreez.lobby().teams.columns[0].count === 3);
  t = (await LB(A)).teams;
  check('3 vs 1: the hint suggests balanced teams; the host can Balance', /Uneven teams \(3 vs 1\)/.test(t.hint) && t.balance.shown && t.balance.enabled, t.hint);
  check('a guest has no Balance button', !(await LB(B)).teams.balance.shown);
  await A.waitForFunction(() => [...document.querySelectorAll('.lb-member-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 15000 }).catch(() => {});
  await shot(A, '01-team-selection-lobby.png');
  await A.click('#lb-balance');
  check('Balance: 2 vs 2 for everyone', await waitL(B, () => window.koreez.lobby().teams.columns.every((c) => c.count === 2), null, 3000));
  // Zed back on the zombies (his choice), Cosmo with Anna.
  const now = (await LB(A)).room.members;
  if (now.find((m) => m.name === 'Zed').team !== 'zombies') {
    await B.click('.lb-team-join[data-team="zombies"]');
    await C.req('room:team', 'aliens');
  }
  check('teams: Anna and Cosmo aliens, Zed and Mabel zombies', await waitL(A, () => { const ms = window.koreez.lobby().room.members; const t = (n) => ms.find((m) => m.name === n).team; return t('Anna') === 'aliens' && t('Cosmo') === 'aliens' && t('Zed') === 'zombies' && t('Mabel') === 'zombies'; }, null, 3000), JSON.stringify((await LB(A)).room.members.map((m) => [m.name, m.team])));
  check('Zed is a zombie again, with his own look', await waitL(A, () => window.koreez.lobby().room.members.find((x) => x.name === 'Zed').species === 'zombie'));
  await B.click('#lb-ready');
  await C.req('room:ready', true);
  await D.req('room:ready', true);
  await waitL(A, () => window.koreez.lobby().room.members.filter((m) => m.ready).length === 3);
  await A.waitForFunction(() => [...document.querySelectorAll('.lb-member-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 15000 }).catch(() => {});
  await sleep(300);
  await shot(B, '02-teams-waiting-room.png');
  await A.selectOption('#lb-room-duration', '40');
  await waitL(B, () => window.koreez.lobby().room.roundSeconds === 40);
}

head('UI 2 the round: team HUD and identification');
{
  await A.click('#lb-ready');
  await waitL(A, () => window.koreez.lobby().start.enabled);
  await A.click('#lb-start');
  check('both pages enter the round', await waitL(A, () => window.koreez.lobby().playing, null, 10000) && (await waitL(B, () => window.koreez.lobby().playing, null, 10000)));
  check('GO', await waitL(A, () => window.koreez.round().state === 'active' && window.koreez.round().controller, null, 9000));
  for (const c of [C, D]) c.move(c.init.you.x, 0, c.init.you.z, 0);
  const ta = await TM(A), tb = await TM(B);
  check('Anna: aliens, Energy Pulse + Teleport', ta.team === 'aliens' && ta.kit.primary === 'energy-pulse' && ta.kit.special === 'teleport', JSON.stringify(ta.kit));
  check('Zed: zombies, Zombie Swipe + Zombie Stomp', tb.team === 'zombies' && tb.kit.primary === 'zombie-swipe' && tb.kit.special === 'zombie-stomp');
  check('the ability bar: team, primary and special (with names)', ta.hud.shown && /Aliens/.test(ta.hud.team) && ta.hud.primary.name === 'Energy Pulse' && ta.hud.special.name === 'Teleport' && /Ready/.test(ta.hud.special.state) && tb.hud.primary.name === 'Zombie Swipe' && tb.hud.special.name === 'Zombie Stomp', JSON.stringify(ta.hud));
  check('help: Q for the special', /Q.*Teleport/.test(ta.help ?? ''), ta.help);
  check('the round bar shows both team totals, ours marked', await waitL(A, () => { const b = window.koreez.round().bar; return b?.teams?.length === 2 && b.teams[0].team === 'aliens' && b.teams[0].mine && !b.teams[1].mine && /Aliens \(you\)/.test(b.teams[0].text); }, null, 3000), JSON.stringify((await RD(A)).bar?.teams));
  check('the characters show the team species with the players\' own colours', ta.look.species === 'alien' && tb.look.species === 'zombie' && tb.look.body === tb.saved.body);
  check('the alien holds the energy orb; the zombie has its hands free', ta.accessory === 'orb' && tb.accessory === 'none', `${ta.accessory} ${tb.accessory}`);
  check('team markers under the characters', ta.marker && tb.marker);
  const rs = (await A.evaluate(() => window.koreez.net().remotes));
  const z = rs.find((r) => r.name === 'Zed'), c = rs.find((r) => r.name === 'Cosmo');
  check('labels: team icon; Cosmo a team mate, Zed an opponent', z?.team === 'zombies' && z.foe && !z.ally && c?.team === 'aliens' && c.ally && z.marker && c.marker, JSON.stringify({ z: z && [z.team, z.ally, z.foe], c: c && [c.team, c.ally, c.foe] }));
  check('remote players use their team\'s primary', z?.primary === 'zombie-swipe' && c?.primary === 'energy-pulse');
  check('the primary\'s own pace (Energy Pulse 0.65 s)', Math.abs(ta.swingCooldown - PRIMARIES['energy-pulse'].cooldownMs / 1000) < 1e-9 && Math.abs(tb.swingCooldown - PRIMARIES['zombie-swipe'].cooldownMs / 1000) < 1e-9);
}

head('UI 3 Energy Pulse');
{
  const a = await you(A);
  D.move(...ahead(a, 2.2));
  C.move(...ahead(a, 3.5, -2.2));
  await sleep(400);
  await hideMenu(A);
  const t0 = Date.now();
  await A.evaluate(() => window.koreez.swing());
  await sleep(PRIMARIES['energy-pulse'].impactMs + 70);
  await shot(A, '03-energy-pulse.png');
  check('the pulse tags Mabel (2.2 m ahead)', await waitFor(() => D.since('player:ko', t0).some((e) => e.msg[0] === D.id()), 1500));
  const ta = await TM(A);
  check('the pulse effect played (rings and sparkles)', ta.fx.played.pulse >= 1 && ta.fx.rings + ta.fx.particles > 0, JSON.stringify(ta.fx));
  check('Zed sees Anna\'s pulse too', await waitL(B, () => window.koreez.teams().fx.played.pulse >= 1, null, 2000));
  const au = await A.evaluate(() => window.koreez.audio());
  check('the Energy Pulse sound played (or audio is not running in this browser)', au.played.pulse >= 1 || au.engine.state !== 'running', JSON.stringify({ played: au.played.pulse, state: au.engine.state }));
  check('every ability sound is rendered', await A.evaluate(() => ['pulse', 'swipe', 'teleport-out', 'teleport-in', 'stomp', 'special-ready'].every((k) => k in window.koreez.audioLevels())));
  check('the aliens lead 1–0 in the round bar', await waitL(A, () => { const b = window.koreez.round().bar; return b.teams[0].score === 1 && b.teams[1].score === 0 && b.teams[0].lead; }, null, 2000));
  await showMenu(A);
}

head('UI 4 Teleport and the cooldown HUD');
{
  // Face a way with room ahead.
  let target = null;
  for (let i = 0; i < 16 && !(target && Math.hypot(target.x - (await you(A)).x, target.z - (await you(A)).z) >= 4); i++) {
    await A.evaluate(() => window.koreez.camera.rotate(140, 0));
    await sleep(60);
    target = await A.evaluate(() => window.koreez.teleportTarget());
  }
  check('a destination ahead, inside the town and on the ground', !!target, JSON.stringify(target));
  const p0 = await you(A);
  await hideMenu(A);
  const t0 = Date.now();
  const sent = await A.evaluate(() => window.koreez.special());
  check('Q sends the Teleport', sent);
  check('the server confirms it to everyone', await waitFor(() => C.since('ability:used', t0).some((e) => e.msg[1] === 'teleport'), 1500));
  await sleep(TELEPORT.vanishMs + 60);
  await shot(A, '04-teleport.png');
  const p1 = await you(A);
  // The destination the server confirmed (the camera may still have been turning: then it is a
  // little to the side of the one measured above, which is fine).
  const u = C.since('ability:used', t0).find((e) => e.msg[1] === 'teleport')?.msg;
  check('Anna is at the destination', u && Math.hypot(p1.x - u[2], p1.z - u[4]) < 0.2 && Math.hypot(p1.x - p0.x, p1.z - p0.z) > 3, JSON.stringify({ p0, p1, measured: target, confirmed: u && [u[2], u[3], u[4]] }));
  const ta = await TM(A);
  check('vanish and arrival effects, and the pop-in animation', ta.fx.played.teleportOut === 1 && ta.fx.played.teleportIn === 1 && ta.state.special === 'teleport', JSON.stringify(ta.fx.played));
  check('Zed sees her vanish and appear (remote animation)', await waitL(B, () => { const r = window.koreez.net().remotes.find((x) => x.name === 'Anna'); return r?.special === 'teleport' && window.koreez.teams().fx.played.teleportIn >= 1; }, null, 2000));
  check('cooldown: the HUD counts down from 6 s', ta.specialLeft > 5 && ta.hud.special.cd > 0.8 && /^[56] s$/.test(ta.hud.special.state), JSON.stringify(ta.hud.special));
  const again = await A.evaluate(() => window.koreez.special());
  check('Q again while cooling down: nothing sent, a hint instead', !again && (await A.evaluate(() => /ready in/.test(document.getElementById('snow-toast').textContent))));
  await sleep(1500);
  await shot(A, '08-cooldown-hud.png');
  const t2 = await TM(A);
  check('the shade shrinks as it recovers', t2.hud.special.cd < ta.hud.special.cd && t2.hud.special.cd > 0 && /^[1-5] s$/.test(t2.hud.special.state), JSON.stringify(t2.hud.special));
  await showMenu(A);
}

head('UI 5 Zombie Swipe');
{
  const z = await you(B);
  C.move(...ahead(z, 0.3, 1.3)); // beside Zed
  D.move(...ahead(z, 3.5, -2.4));
  await sleep(400);
  await hideMenu(B);
  const t0 = Date.now();
  await B.evaluate(() => window.koreez.swing());
  await sleep(PRIMARIES['zombie-swipe'].impactMs + 30);
  await shot(B, '05-zombie-swipe.png');
  check('the swipe tags Cosmo beside Zed (a wide sweep)', await waitFor(() => C.since('player:ko', t0).some((e) => e.msg[0] === C.id()), 1500));
  const tb = await TM(B);
  check('the swipe effect played; the arm grows and the face reacts', tb.fx.played.swipe >= 1, JSON.stringify(tb.fx));
  await showMenu(B);
}

head('UI 6 Zombie Stomp');
{
  await sleep(AGAIN_MS);
  const z = await you(B);
  C.move(...ahead(z, 2.4, 0.4)); // an alien inside the ring
  D.move(...ahead(z, 1.0, -0.8)); // a team mate inside the ring
  await sleep(400);
  await hideMenu(B);
  const t0 = Date.now();
  check('Q sends the Stomp', await B.evaluate(() => window.koreez.special()));
  await sleep(STOMP.impactMs + 90);
  await shot(B, '06-zombie-stomp.png');
  check('the ring tags Cosmo', await waitFor(() => C.since('player:ko', t0).some((e) => e.msg[0] === C.id()), 1500));
  await sleep(300);
  check('but not Mabel (team mate)', !D.since('player:ko', t0).some((e) => e.msg[0] === D.id()));
  const tb = await TM(B);
  check('bounce animation and the green ring', tb.state.special === 'zombie-stomp' && tb.fx.played.stomp === 1);
  check('Anna sees Zed\'s stomp', await waitL(A, () => { const r = window.koreez.net().remotes.find((x) => x.name === 'Zed'); return r?.special === 'zombie-stomp' && window.koreez.teams().fx.played.stomp >= 1; }, null, 2000));
  check('the zombies lead 2–1', await waitL(A, () => { const b = window.koreez.round().bar; return b.teams[0].score === 1 && b.teams[1].score === 2; }, null, 2000));
  const perf = await B.evaluate(() => window.koreez.perf());
  console.log(`      (Zed's page during the stomp: ${perf.drawCalls} draw calls, ${(perf.triangles / 1000).toFixed(0)}k triangles, ${perf.fps?.toFixed?.(0)} FPS)`);
  await showMenu(B);
}

head('UI 7 team scoreboard');
{
  await hideMenu(A);
  await A.keyboard.down('Tab');
  check('Tab: the scoreboard grouped by team with totals', await waitL(A, () => { const s = window.koreez.teams().scoreboard; return s.length === 2 && /Zombies.*2 KO/.test(s[0]) && /Aliens.*1 KO/.test(s[1]); }, null, 2000), JSON.stringify((await TM(A)).scoreboard));
  await sleep(200);
  await shot(A, '07-team-scoreboard.png');
  await A.keyboard.up('Tab');
  await showMenu(A);
}

head('UI 8 equipment priority');
{
  const s = SNOWBALL_POINTS[0];
  await A.evaluate(([x, z]) => window.koreez.teleport(x + 0.6, z + 0.6), [s.x, s.z]);
  await sleep(300);
  check('snowballs refilled at a snow pile', await A.evaluate(() => window.koreez.refill()) && (await waitL(A, () => window.koreez.snowballs().count === 5, null, 3000)));
  check('the hand takes a snowball; the click throws (the bar says so)', await waitL(A, () => { const t = window.koreez.teams(); return t.accessory === 'snowball' && /Snowballs/.test(t.hud.primary.state); }, null, 2000), JSON.stringify((await TM(A)).hud.primary));
  for (let i = 0; i < 5; i++) {
    await A.evaluate(() => window.koreez.throwSnowball());
    await sleep(SNOWBALLS.throwCooldownMs + 40);
  }
  check('after the last snowball: the energy orb is back, click = Energy Pulse', await waitL(A, () => { const t = window.koreez.teams(); return window.koreez.snowballs().count === 0 && t.accessory === 'orb' && t.hud.primary.state === ''; }, null, 3000), JSON.stringify(await TM(A)));
  check('the special (Q) never changed with equipment', (await TM(A)).kit.special === 'teleport');
}

head('UI 9 team victory results');
{
  await A.click('#esc-end-round');
  check('results on both pages', await waitL(A, () => !!window.koreez.round().results, null, 4000) && (await waitL(B, () => !!window.koreez.round().results, null, 3000)));
  const ra = (await RD(A)).results, rb = (await RD(B)).results;
  check('"Zombies win!" with both team totals', ra.title === 'Zombies win!' && /Zombies 2 – 1 Aliens/.test(ra.sub) && ra.teams?.length === 2 && ra.teams.find((t) => t.team === 'zombies').win && ra.teams.find((t) => t.team === 'zombies').score === 2 && ra.teams.find((t) => t.team === 'aliens').score === 1, JSON.stringify({ t: ra.title, s: ra.sub, teams: ra.teams }));
  check('personal results: Zed\'s team won, Anna\'s lost', /Your team won/.test(rb.you) && /won this time/.test(ra.you), `${rb.you} | ${ra.you}`);
  check('every player with a team badge, the winners first', rb.rows.length === 4 && rb.rows.every((r) => r.badge && r.team) && rb.rows[0].team === 'zombies' && rb.rows[0].name === 'Zed' && rb.rows[0].score === 2, JSON.stringify(rb.rows));
  // Phase 3.18: this round was ended by the host, so nobody gets a victory fanfare or confetti (the live-victory cases are in results-ui.mjs).
  { const ca = (await RD(A)).cues, cb = (await RD(B)).cues;
    check('ended by the host: no victory cue for either team, only the end sound; no confetti', !ca.includes('1:victory') && !cb.includes('1:victory') && cb.includes('1:end') && (await RD(B)).results.confetti === 0, JSON.stringify([ca, cb])); }
  check('Play Again and Return to Lobby for the host', ra.again && ra.lobby && !rb.again);
  await waitL(B, () => window.koreez.round().results.art, null, 8000);
  await B.waitForFunction(() => [...document.querySelectorAll('.rs-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 10000 }).catch(() => {});
  await sleep(500);
  await shot(B, '09-team-victory.png');
}

head('UI 10 rematch and a draw');
{
  await A.click('#rs-again');
  check('a new round with the same teams', await waitL(A, () => { const r = window.koreez.round(); return r.id === 2 && !r.results && r.state === 'active'; }, null, 9000) && (await TM(A)).team === 'aliens' && (await TM(B)).team === 'zombies');
  check('team totals back to 0–0; the special ready', await waitL(A, () => { const t = window.koreez.teams(); return t.teamScores?.[0] === 0 && t.teamScores[1] === 0 && t.specialLeft === 0; }, null, 3000), JSON.stringify((await TM(A)).teamScores));
  for (const c of [C, D]) c.move(c.init.you.x, 0, c.init.you.z, 0);
  await sleep(150);
  C.move(70, 0, 70, 0);
  D.move(70, 0, 71.5, 0);
  await sleep(150);
  const k1 = await swingAt(C, D);
  await sleep(AGAIN_MS);
  D.move(90, 0, 90, 0);
  C.move(91.2, 0, 90, 0);
  await sleep(150);
  const k2 = await swingAt(D, C);
  check('one knockout each', !!k1 && !!k2, JSON.stringify([k1, k2]));
  await A.click('#esc-end-round');
  check('equal totals: "It’s a draw!"', await waitL(A, () => window.koreez.round().results?.title === 'It’s a draw!', null, 4000), (await RD(A)).results?.title);
  const ra = (await RD(A)).results;
  check('both teams 1, marked Draw', ra.teams.every((t) => t.score === 1 && /Draw/.test(t.tag) && !t.win) && /Both teams scored 1 knockout/.test(ra.sub), JSON.stringify(ra.teams));
  { const ca = (await RD(A)).cues, cb = (await RD(B)).cues;
    check('ended by the host: no draw tune or victory (the end sound only)', ['2:shared', '2:victory'].every((c) => !ca.includes(c) && !cb.includes(c)) && ca.includes('2:end'), JSON.stringify([ca, cb])); }
  await waitL(A, () => window.koreez.round().results.art, null, 8000);
  await A.waitForFunction(() => [...document.querySelectorAll('.rs-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 10000 }).catch(() => {});
  await sleep(500);
  await shot(A, '10-draw-results.png');
}

head('UI 11 back to Free-for-All');
{
  await A.click('#rs-lobby');
  check('Return to Lobby: the team columns again, same teams', await waitL(A, () => { const l = window.koreez.lobby(); return l.visible && !l.playing && l.teams.shown && l.teams.columns[0].names.includes('Anna') && l.teams.columns[1].names.includes('Zed'); }, null, 5000));
  check('the character is back to the player\'s own look, no marker', await waitL(A, () => { const t = window.koreez.teams(); return !t.marker && !t.hud.shown && t.team === null; }, null, 2000));
  await A.click('#lb-settings .lb-seg-btn[data-mode="free-for-all"]');
  check('Free-for-All: no teams in the lobby', await waitL(B, () => { const l = window.koreez.lobby(); return l.room.mode === 'free-for-all' && !l.teams.shown && l.room.members.every((m) => m.team === null); }, null, 3000));
  check('everyone shown with their own chosen species again', await waitL(A, () => window.koreez.lobby().room.members.find((m) => m.name === 'Zed').species === 'zombie' && window.koreez.lobby().room.members.find((m) => m.name === 'Mabel').species === 'zombie'));
  await B.click('#lb-ready');
  await C.req('room:ready', true);
  await D.req('room:ready', true);
  await A.click('#lb-ready');
  await waitL(A, () => window.koreez.lobby().start.enabled);
  await A.click('#lb-start');
  check('Free-for-All round', await waitL(A, () => window.koreez.round().state === 'active', null, 12000));
  const ta = await TM(A);
  // Phase 3.16.5: the species' own abilities (Anna is an alien here); no team HUD marker or team label.
  check('Free-for-All: the alien\'s orb in hand (no axe), Energy Pulse pace, Teleport, species bar, no team marker', ta.accessory === 'orb' && Math.abs(ta.swingCooldown - PRIMARIES['energy-pulse'].cooldownMs / 1000) < 1e-9 && ta.kit.special === 'teleport' && ta.hud.shown && !ta.marker && ta.help === 'Q: Teleport', JSON.stringify({ acc: ta.accessory, cd: ta.swingCooldown, hud: ta.hud.shown, m: ta.marker, help: ta.help }));
  check('no team totals in the round bar', (await RD(A)).bar?.teams === null);
  const rs = await A.evaluate(() => window.koreez.net().remotes);
  check('remote players: the abilities of their species, no team labels', rs.every((r) => r.primary === (r.look.species === 'alien' ? 'energy-pulse' : 'zombie-swipe') && r.team === null && !r.ally && !r.foe && !r.marker), JSON.stringify(rs.map((r) => [r.look.species, r.primary])));
  const tp0 = (await TM(A)).fx.played.teleportOut;
  await A.evaluate(() => window.koreez.special());
  await sleep(300);
  check('Q teleports in Free-for-All (Phase 3.16.5)', (await TM(A)).fx.played.teleportOut === tp0 + 1);
  await A.click('#esc-end');
}

for (const c of [...clients]) c.close();
for (const b of browsers) await b.close();
check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
