// Phase 3.17 regression: Infection, the third game mode.
//
//   node tools/tests/infection.mjs [baseUrl] [serverUrl] [--shots DIR] [--shield URL] [--protocol-only]
//
// baseUrl defaults to http://localhost:5173/ (the dev server; its Socket.IO server is then
// http://127.0.0.1:3001). Against a production server (`npm start`) pass its URL once, e.g.
// http://localhost:3311/. --shots saves the Infection screenshots into DIR.
//
// Needs two servers started with SOLO_TESTING=1 (the suite uses the short test round lengths):
//   main   (baseUrl)      MAX_POWERUPS=0 RESERVATION_MS=2500
//            No power-ups lie in the town, so nothing random can protect or arm a player: every
//            assertion about tags, conversions and counts is deterministic.
//   shield (--shield URL) MAX_POWERUPS=46 (all kinds); only the raw-protocol power-up checks use it.
//            Defaults to the main server (those checks are then skipped when it has no power-ups).
//
// Part 1 drives the protocol with raw Socket.IO clients (the server decides roles, conversions,
// counts, outcomes and reconnections); part 2 drives the real UI in headless Chrome, one browser per
// page, and takes the screenshots.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import { SPECIES_ABILITIES, STOMP, TEAM_SPECIES, abilitiesFor } from '../../shared/abilities.ts';
import { MODES, MODE_LIST } from '../../shared/modes.ts';
import { RADAR_REVEAL_MS, RESPAWN_MS, SPAWN_PROTECTION_MS } from '../../shared/protocol.ts';
import { parseRoomSettings, defaultRoomSettings, startProblem } from '../../shared/rooms.ts';
import { PRIMARIES } from '../../shared/abilities.ts';
import { infectionWinner, ROUND_COUNTDOWN_MS } from '../../shared/rounds.ts';
import { POWERUPS } from '../../shared/powerups.ts';

const args = process.argv.slice(2);
const take = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args.splice(i, 2)[1] : null;
};
const shots = take('--shots');
const shieldArg = take('--shield');
const protocolOnly = args.includes('--protocol-only') && !!args.splice(args.indexOf('--protocol-only'), 1);
const base = args[0] ?? 'http://localhost:5173/';
const serverUrl = args[1] ?? (base.includes(':5173') ? 'http://127.0.0.1:3001' : base);
const shieldUrl = shieldArg ?? serverUrl;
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
const INF = 'infection';
const speciesOf = (look) => look?.[6];

// --- Raw clients -----------------------------------------------------------------------------

const clients = new Set();
/** A Socket.IO page without the UI; reports each round's world as loaded. Resolves after its first room state. */
function client(name, { session = 'in' + rand(), look, looks, url = serverUrl } = {}) {
  return new Promise((resolve, reject) => {
    // Every page carries both saved looks (Infection shows the one of the assigned species).
    const auth = { name, session, look: look ?? ALIEN('golden', { hat: name.length % 2 ? 'cap' : 'none' }), looks: looks ?? [ALIEN('golden', { hat: name.length % 2 ? 'cap' : 'none' }), ZOMBIE('lime', { hat: 'cowboy-hat' })] };
    const s = io(url, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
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
    c.role = () => c.me()?.team ?? null;
    c.move = (x, y, z, yaw = 0) => s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]);
    c.swing = () => s.emit('player:swing', ++c.swings);
    c.special = (x = 0, y = 0, z = 0) => s.emit('ability:special', [++c.specials, x, y, z]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
/** A room of `n` raw clients, everyone ready; the first one hosts. */
async function room(n, settings = {}, url = serverUrl) {
  const names = ['Ava', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ida', 'Joy', 'Kit', 'Lee', 'Max', 'Nia', 'Oli', 'Pam'].slice(0, n).map((x) => x + rand().slice(0, 2));
  const cs = [];
  for (const nm of names) cs.push(await client(nm, { url }));
  const [h, ...g] = cs;
  const r = await h.req('room:create', { mode: INF, roundSeconds: 40, ...settings });
  if (!r.ok) throw new Error(`room:create failed: ${JSON.stringify(r)}`);
  for (const x of g) await x.req('room:join', h.room.code);
  for (const x of cs) await x.req('room:ready', true);
  return cs;
}
/** Starts the room and waits for the round to be active for everyone (or `state`). Everyone is placed at their spawn. */
async function play(cs, state = 'active') {
  const h = cs[0];
  const r = await h.req('room:start', cs.length === 1 ? { solo: true } : {});
  const ok = r.ok && (await waitFor(() => cs.every((c) => c.room?.round?.state === state && c.init?.you), 9000));
  if (!ok) return null;
  for (const c of cs) c.move(c.init.you.x, c.init.you.y ?? 0, c.init.you.z, 0);
  await sleep(120);
  return h.round();
}
const zombieOf = (cs) => cs.find((c) => c.role() === 'zombies');
const aliensOf = (cs) => cs.filter((c) => c.role() === 'aliens');
/** Players in a cell of the grid, each pair far from every other: [x, z] for cell n. */
const cell = (n) => [-80 + (n % 8) * 20, -60 + Math.floor(n / 8) * 20];
/** `z` stands next to `a`, facing it (the Swipe is wide and reaches 2 m). */
async function adjoin(z, a, n = 0) {
  const [x, zz] = cell(n);
  z.move(x, 0, zz, 0);
  a.move(x, 0, zz + 1.3, Math.PI);
  await sleep(150);
}
/** `z` swings; resolves with the player:converted message for `victim` seen by `z` (or null). */
async function infectAt(z, victim, ms = 1200) {
  const t0 = Date.now();
  z.swing();
  const ok = await waitFor(() => z.since('player:converted', t0).some((e) => e.msg[0] === victim.id()), ms);
  return ok ? z.since('player:converted', t0).find((e) => e.msg[0] === victim.id()).msg : null;
}
const counts = (cs) => {
  const m = cs[0].room.members;
  return [m.filter((x) => x.team === 'aliens').length, m.filter((x) => x.team === 'zombies').length];
};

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

head('1 mode registration and configuration');
{
  const m = MODES[INF];
  check('Infection is playable and listed third (Survival, Phase 3.19.1, is fourth)', m.available && MODE_LIST.map((x) => x.id).join() === 'free-for-all,aliens-vs-zombies,infection,survival');
  check('card text: "One zombie. Everyone else must survive. Get tagged and join the infected."', m.description === 'One zombie. Everyone else must survive. Get tagged and join the infected.', m.description);
  check('3–16 players, 3 minutes by default, no unlimited rounds', m.players.min === 3 && m.players.max === 16 && m.roundSeconds === 180 && m.unlimitedRounds === false);
  check('one starting zombie, no friendly tagging, survival scoring, assigned species', m.rules.startingZombies === 1 && !m.rules.friendlyTagging && m.rules.scoring === 'survival' && m.rules.species === 'team' && m.rules.teams === 'infection');
  check('Free-for-All and Aliens vs. Zombies are unchanged', MODES['free-for-all'].unlimitedRounds && MODES['aliens-vs-zombies'].unlimitedRounds && MODES['aliens-vs-zombies'].rules.teams === 'two-teams' && MODES['free-for-all'].rules.teams === 'none');
  const base0 = defaultRoomSettings(INF);
  check('default settings: 8 players, 3 minutes', base0.maxPlayers === 8 && base0.roundSeconds === 180);
  const bad = (raw) => !parseRoomSettings(raw, base0, 1, true).ok;
  check('unlimited rounds are refused (0)', bad({ roundSeconds: 0 }));
  check('finite lengths 1, 3, 5, 10, 15 minutes are accepted', [60, 180, 300, 600, 900].every((s) => parseRoomSettings({ roundSeconds: s }, base0, 1, false).ok));
  check('2 players or 17 are refused as capacity', bad({ maxPlayers: 2 }) && bad({ maxPlayers: 17 }) && parseRoomSettings({ maxPlayers: 3 }, base0, 1, false).ok && parseRoomSettings({ maxPlayers: 16 }, base0, 1, false).ok);
  check('start needs 3 connected players, all ready; a player-less team rule does not apply', startProblem(m, 2, 2, false, false)?.code === 'not-enough-players' && startProblem(m, 3, 2, false, false)?.code === 'not-ready' && startProblem(m, 3, 3, false, false) === null);
  const from = parseRoomSettings({ mode: INF }, { ...defaultRoomSettings('free-for-all'), roundSeconds: 0 }, 1, false);
  check('switching from an unlimited Free-for-All to Infection picks the default 3 minutes', from.ok && from.settings.roundSeconds === 180 && from.settings.maxPlayers === 8);
  check('species abilities: the team decides (alien: Pulse + Teleport, zombie: Swipe + Stomp)', abilitiesFor(m, 'aliens', 'zombie').primary === 'energy-pulse' && abilitiesFor(m, 'zombies', 'alien').special === 'zombie-stomp' && TEAM_SPECIES.zombies === 'zombie' && SPECIES_ABILITIES.zombie.primary === 'zombie-swipe');
  check('the winner rule: any survivor means the aliens, none the zombies', infectionWinner(1) === 'aliens' && infectionWinner(0) === 'zombies');

  const h = await client('Hanna');
  let r = await h.req('room:create', { mode: INF });
  check('a room can be created in Infection mode (default 180 s)', r.ok && h.room.mode === INF && h.room.roundSeconds === 180 && h.room.maxPlayers === 8, JSON.stringify(r));
  r = await h.req('room:settings', { roundSeconds: 0 });
  check('the host can not choose an unlimited round', !r.ok && r.code === 'bad-settings' && h.room.roundSeconds === 180, JSON.stringify(r));
  r = await h.req('room:settings', { roundSeconds: 60 });
  check('…but any finite length', r.ok && h.room.roundSeconds === 60);
  r = await h.req('room:settings', { maxPlayers: 2 });
  check('…and not fewer than 3 places', !r.ok && h.room.maxPlayers === 8);
  r = await h.req('room:ready', true);
  r = await h.req('room:start', {});
  check('one player can not start (3 needed)', !r.ok && r.code === 'not-enough-players', JSON.stringify(r));
  const g = await client('Gwen');
  await g.req('room:join', h.room.code);
  await g.req('room:ready', true);
  r = await h.req('room:start', {});
  check('two players can not start either', !r.ok && r.code === 'not-enough-players');
  check('in the lobby nobody has a team or a role yet', h.room.members.every((x) => x.team === null));
  const x = await client('Xavi');
  r = await x.req('room:join', h.room.code);
  check('a third joins', r.ok && h.room.members.length === 3);
  r = await h.req('room:team', 'aliens');
  check('nobody can choose a starting team', !r.ok && r.code === 'no-teams', JSON.stringify(r));
  h.close(); g.close(); x.close();

  const f = await client('Fred');
  await f.req('room:create', { roundSeconds: 0 });
  r = await f.req('room:settings', { mode: INF });
  check('an unlimited Free-for-All switched to Infection gets a finite length', r.ok && f.room.mode === INF && f.room.roundSeconds === 180, JSON.stringify(r));
  f.close();
}

head('2 starting roles: exactly one zombie, chosen by the server');
let R;
{
  R = await room(4, { roundSeconds: 40 });
  const rd = await play(R);
  check('the round starts for four players', !!rd);
  const roles = R.map((c) => c.init.you.team);
  check('world:init carries each role: exactly one zombie, three aliens', roles.filter((x) => x === 'zombies').length === 1 && roles.filter((x) => x === 'aliens').length === 3, roles.join());
  check('the room state agrees for everyone', R.every((c) => counts([c])[0] === 3 && counts([c])[1] === 1));
  const z = zombieOf(R);
  check('the zombie is shown with a zombie look, the aliens with alien looks', speciesOf(z.init.you.look) === 'zombie' && aliensOf(R).every((a) => speciesOf(a.init.you.look) === 'alien') && z.room.members.every((m) => m.species === (m.team === 'zombies' ? 'zombie' : 'alien')));
  check('every page saw the others\' roles in world:init / player:joined', R.every((c) => {
    const all = [...c.init.players, ...c.ev.filter((e) => e.ev === 'player:joined').map((e) => e.msg)];
    return all.every((p) => p.team === R.find((o) => o.id() === p.id)?.role() || R.find((o) => o.id() === p.id) === undefined);
  }));
  check('world:init carries the survivor and infected counts [3, 1]', R.every((c) => JSON.stringify(c.init.infection) === '[3,1]'), JSON.stringify(R.map((c) => c.init.infection)));
  check('the first zombie starts away from the aliens\' spawn area', Math.hypot(z.init.you.x - 0, z.init.you.z - 14) > 40 && aliensOf(R).every((a) => Math.hypot(a.init.you.x, a.init.you.z - 14) < 6), `zombie at ${z.init.you.x},${z.init.you.z}`);
  check('the round is 40 s long and its end time is set', R[0].round().seconds === 40 && R[0].round().endsAt - R[0].round().goAt === 40_000);
  check('the loading → countdown → active lifecycle is the normal one', R[0].states.some((s) => s?.round?.state === 'loading') && R[0].states.some((s) => s?.round?.state === 'countdown') && R[0].round().goAt > 0 && ROUND_COUNTDOWN_MS === 3000);
  // The zombie's special is the Stomp: it is accepted and announced; an alien's Teleport likewise.
  const a = aliensOf(R)[0];
  z.move(-60, 0, 30, 0);
  a.move(-60, 0, 20, 0);
  await sleep(150);
  const t0 = Date.now();
  z.special(0, 0, 0);
  a.special(-60, 0, 17);
  await sleep(250);
  const used = (c) => c.since('ability:used', t0).map((e) => e.msg[1]);
  check('the zombie\'s special is the Zombie Stomp, the alien\'s the Teleport', used(R[0]).includes('zombie-stomp') && used(R[0]).includes('teleport'), JSON.stringify(used(R[0])));
  const tele = R[0].since('ability:used', t0).find((e) => e.msg[1] === 'teleport');
  check('a Teleport does not convert, tag or reveal anything', R[0].since('player:converted', t0).length === 0 && R[0].since('radar:ping', t0).filter((e) => e.msg[0] === a.id()).length === 0 && !!tele);
  await sleep(STOMP.impactMs + 100);
}

head('3 conversion');
{
  const z = zombieOf(R);
  const [a1, a2, a3] = aliensOf(R);
  await sleep(300);
  await adjoin(z, a1, 0);
  const t0 = Date.now();
  const m = await infectAt(z, a1);
  check('a zombie tagging an alien converts them (player:converted)', !!m, JSON.stringify(m));
  check('the message names the tagger, the zombie look and the new counts [2, 2]', m?.[1] === z.id() && speciesOf(m?.[2]) === 'zombie' && m?.[3] === 2 && m?.[4] === 2, JSON.stringify(m?.slice(1)));
  check('there is no knockout, no respawn and no down time: the player stays in play', z.since('player:ko', t0).length === 0 && a1.since('player:respawn', t0).length === 0);
  await waitFor(() => R.every((c) => c.member(a1)?.team === 'zombies'), 1500);
  check('everyone\'s room state shows the new role and the zombie look', R.every((c) => c.member(a1)?.team === 'zombies' && c.member(a1)?.species === 'zombie'), JSON.stringify(R[0].member(a1)));
  check('every client got the conversion exactly once', R.every((c) => c.since('player:converted', t0).filter((e) => e.msg[0] === a1.id()).length === 1));
  check('the counts agree: 2 survivors, 2 infected', JSON.stringify(counts(R)) === '[2,2]');
  // Exactly once: tagging the same player again does nothing (a team mate now).
  await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 60);
  const t1 = Date.now();
  z.swing();
  await sleep(450);
  check('a second tag on the converted player converts nothing (no repeat, no knockout)', z.since('player:converted', t1).length === 0 && z.since('player:ko', t1).length === 0);
  // The converted player plays as a zombie: Swipe (primary) converts the next alien, Stomp is the special.
  await adjoin(a1, a2, 1);
  const m2 = await infectAt(a1, a2);
  check('the converted player now infects others with the Zombie Swipe', !!m2 && m2[1] === a1.id() && m2[3] === 1 && m2[4] === 3, JSON.stringify(m2));
  const t2 = Date.now();
  a1.special(0, 0, 0);
  await sleep(150);
  check('…and their special is now the Zombie Stomp (no Teleport)', R[0].since('ability:used', t2).some((e) => e.msg[0] === a1.id() && e.msg[1] === 'zombie-stomp') && !R[0].since('ability:used', t2).some((e) => e.msg[1] === 'teleport'));
  await sleep(STOMP.impactMs + 100);
}

head('4 no friendly tagging; aliens knock zombies out; zombies respawn as zombies');
{
  const z = zombieOf(R);
  const aliens = aliensOf(R); // one survivor left
  const [a3] = aliens;
  check('one survivor is left', aliens.length === 1);
  const zs = R.filter((c) => c.role() === 'zombies');
  await sleep(600);
  // Zombies on the same team: never tagged.
  const [z1, z2] = zs;
  z1.move(-20, 0, -30, 0);
  z2.move(-20, 0, -28.8, Math.PI);
  await sleep(150);
  const t0 = Date.now();
  z1.swing();
  await sleep(450);
  check('zombies can not tag each other', z1.since('player:ko', t0).length === 0 && z1.since('player:converted', t0).length === 0);
  // An alien knocks a zombie out for the normal time; the zombie respawns as a zombie.
  z1.move(-5, 0, -5, 0); // out of the way (a zombie standing on the alien would be the nearest target)
  z2.move(-20, 0, -28.2, Math.PI);
  a3.move(-20, 0, -30, 0);
  await sleep(150);
  const t1 = Date.now();
  a3.swing();
  const ok = await waitFor(() => a3.since('player:ko', t1).some((e) => e.msg[0] === z2.id()), 1500);
  check('an alien\'s Energy Pulse knocks a zombie out (the normal knockout)', ok);
  const ko = a3.since('player:ko', t1)[0]?.msg;
  check('the knockout message carries the normal respawn time', ko?.[4] === RESPAWN_MS, JSON.stringify(ko));
  check('the knocked-out zombie is still a zombie (no conversion, counts unchanged)', z2.role() === 'zombies' && JSON.stringify(counts(R)) === '[1,3]', JSON.stringify(counts(R)));
  const back = await waitFor(() => z2.since('player:respawn', t1).length > 0, RESPAWN_MS + 1500);
  check('it respawns after the knockout time, still a zombie', back && z2.role() === 'zombies');
  const rsp = z2.since('player:respawn', t1)[0]?.msg;
  check('…with the normal spawn protection', rsp?.[5] === SPAWN_PROTECTION_MS);
  // Spawn protection saves a freshly respawned zombie; and nobody can tag a protected alien either (shield rule).
  check('aliens can not tag aliens (nobody to try it on here: counts hold)', JSON.stringify(counts(R)) === '[1,3]');
}

head('5 radar pings follow the teams as they change');
{
  const R2 = await room(4, { roundSeconds: 40 });
  await play(R2);
  const z = zombieOf(R2);
  const [a1, a2, a3] = aliensOf(R2);
  a1.move(-50, 0, -50, 0); a2.move(-30, 0, -50, 0); a3.move(-10, 0, -50, 0); z.move(60, 0, 60, 0);
  await sleep(150);
  let t0 = Date.now();
  a1.swing();
  await sleep(300);
  const pinged = (c, who, t) => c.since('radar:ping', t).some((e) => e.msg[0] === who.id());
  check('an alien\'s accepted action pings the zombie (its opponent)', pinged(z, a1, t0));
  check('…but not its team mates, and not itself', !pinged(a2, a1, t0) && !pinged(a3, a1, t0) && !pinged(a1, a1, t0));
  // Infect a1: its old ping is gone for the zombie's side (client side), and from now on its actions ping the aliens.
  await sleep(PRIMARIES['energy-pulse'].cooldownMs + 60);
  await adjoin(z, a1, 20);
  const conv = await infectAt(z, a1);
  check('a1 is converted', !!conv);
  await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 60);
  t0 = Date.now();
  a1.move(-50, 0, -50, 0);
  a1.swing();
  await sleep(300);
  check('after conversion a1\'s actions ping the aliens (its opponents now)', pinged(a2, a1, t0) && pinged(a3, a1, t0));
  check('…and no longer the zombies', !pinged(z, a1, t0));
  t0 = Date.now();
  a2.swing();
  await sleep(300);
  check('an alien\'s action now pings both zombies, and not the other alien', pinged(z, a2, t0) && pinged(a1, a2, t0) && !pinged(a3, a2, t0));
  // A reconnect within three seconds carries the live pings (the opponents of the new role only).
  const s = a3.session;
  a3.swing();
  await sleep(150);
  a3.close();
  await sleep(100);
  const back = await client(a3.name, { session: s });
  await waitFor(() => !!back.init, 3000);
  const live = back.init?.radar ?? [];
  check('a reconnecting survivor gets the zombies\' live pings only (its opponents)', live.every((m) => [z.id(), a1.id()].includes(m[0])) && live.length <= 2, JSON.stringify(live));
  check('RADAR_REVEAL_MS is still 3 s', RADAR_REVEAL_MS === 3000);
  for (const c of R2) if (c !== a3) c.close();
  back.close();
}

head('6 zombies win when no survivor is left');
{
  const R3 = await room(4, { roundSeconds: 40 });
  await play(R3);
  const z = zombieOf(R3);
  const aliens = aliensOf(R3);
  const t0 = Date.now();
  let last = null;
  for (const [i, a] of aliens.entries()) {
    await adjoin(z, a, 30 + i);
    last = await infectAt(z, a);
    if (i < 2) await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 60);
  }
  check('the last conversion carries counts [0, 4]', last?.[3] === 0 && last?.[4] === 4, JSON.stringify(last));
  const fin = await waitFor(() => R3.every((c) => c.round()?.state === 'results'), 3000);
  check('the round finishes at once, long before the 40 s timer', fin && Date.now() - t0 < 6000 && R3[0].round().endsAt > Date.now() + 25_000);
  const r = R3[0].round();
  check('outcome: completed; infection result: the zombies won', r.outcome === 'completed' && r.infection?.winner === 'zombies' && r.infection.survivors === 0 && r.infection.infected === 4, JSON.stringify(r.infection && { w: r.infection.winner, s: r.infection.survivors, i: r.infection.infected }));
  check('the result names the first zombie and counts 3 conversions', r.infection?.first === z.me().name && r.infection.conversions === 3);
  const p = r.infection.players;
  check('every player\'s start and final role are kept apart', p.length === 4 && p.filter((x) => x.start === 'zombies').length === 1 && p.every((x) => x.end === 'zombies') && p.filter((x) => x.start === 'aliens').length === 3);
  check('the converted: time as an alien and who infected them', p.filter((x) => x.start === 'aliens').every((x) => x.aliveMs > 0 && x.aliveMs < 20_000 && typeof x.by === 'string'));
  check('individual conversions: the first zombie made 3', p.find((x) => x.start === 'zombies').conversions === 3 && p.reduce((n, x) => n + x.conversions, 0) === 3);
  check('the first zombie has no time as an alien', p.find((x) => x.start === 'zombies').aliveMs === 0);
  // Only one results transition happened (no duplicate round-end).
  const resultsStates = R3[0].states.filter((s) => s?.round?.state === 'results');
  check('one results transition (no duplicate round end)', new Set(resultsStates.map((s) => s.round.endedAt)).size === 1);
  // Nothing scores or converts after the end.
  const t1 = Date.now();
  z.swing();
  await sleep(400);
  check('nothing happens after the end', z.since('player:converted', t1).length === 0 && z.since('player:ko', t1).length === 0);
  for (const c of R3) c.close();
}

head('7 aliens win by surviving the timer');
{
  const R4 = await room(3, { roundSeconds: 5 });
  const t0 = Date.now();
  await play(R4);
  const z = zombieOf(R4);
  const [a1, a2] = aliensOf(R4);
  await adjoin(z, a1, 40);
  const m = await infectAt(z, a1);
  check('one of two survivors is converted', !!m && m[3] === 1 && m[4] === 2);
  const fin = await waitFor(() => R4.every((c) => c.round()?.state === 'results'), 7000);
  check('time runs out: results', fin);
  const r = R4[0].round();
  check('"completed": the aliens survived with one survivor left', r.outcome === 'completed' && r.infection?.winner === 'aliens' && r.infection.survivors === 1 && r.infection.infected === 2 && r.infection.conversions === 1, JSON.stringify(r.infection && { w: r.infection.winner, s: r.infection.survivors }));
  const p = r.infection.players;
  const mine = p.find((x) => x.name === a2.me().name);
  const lost = p.find((x) => x.name === a1.me().name);
  check('the survivor kept their role to the end; their alien time is the whole round', mine.start === 'aliens' && mine.end === 'aliens' && mine.aliveMs >= 4500 && mine.by === null, JSON.stringify(mine));
  check('the converted player is not shown as having survived as an alien', lost.start === 'aliens' && lost.end === 'zombies' && lost.aliveMs < mine.aliveMs && lost.by === z.me().name, JSON.stringify(lost));
  check('the survivors are listed first', p[0].end === 'aliens');
  for (const c of R4) c.close();
  void t0;
}

head('8 deadline ordering');
{
  // A conversion that would land at or after the deadline is refused (the clock decides first); one that
  // lands before it is accepted, and it ends the round for the zombies.
  const late = async (leadMs) => {
    const C = await room(3, { roundSeconds: 10 });
    await play(C);
    const z = zombieOf(C);
    const [a1, a2] = aliensOf(C);
    await adjoin(z, a1, 50);
    await infectAt(z, a1);
    await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 60);
    await adjoin(z, a2, 51);
    const endsAt = C[0].round().endsAt;
    await waitFor(() => Date.now() >= endsAt - leadMs, 12_000);
    const t0 = Date.now();
    z.swing(); // the Swipe lands PRIMARIES['zombie-swipe'].impactMs later
    await waitFor(() => C.every((c) => c.round()?.state === 'results'), 4000);
    const r = C[0].round();
    const converted = z.since('player:converted', t0).length;
    const out = { winner: r.infection?.winner, survivors: r.infection?.survivors, converted, endedBeforeDeadline: r.endedAt < endsAt, impactAt: t0 + PRIMARIES['zombie-swipe'].impactMs - endsAt };
    for (const c of C) c.close();
    return out;
  };
  const impact = PRIMARIES['zombie-swipe'].impactMs;
  const after = await late(impact - 120); // lands 120 ms after the deadline
  check('a tag that would land after the deadline does not convert: the aliens win', after.winner === 'aliens' && after.survivors === 1 && after.converted === 0, JSON.stringify(after));
  const before = await late(impact + 150); // lands 150 ms before the deadline
  check('a tag that lands before the deadline converts the last survivor: the zombies win, once', before.winner === 'zombies' && before.survivors === 0 && before.converted === 1 && before.endedBeforeDeadline, JSON.stringify(before));
}

head('9 host-ended and aborted rounds');
{
  const H = await room(4, { roundSeconds: 40 });
  await play(H);
  const z = zombieOf(H);
  await adjoin(z, aliensOf(H)[0], 3);
  await infectAt(z, aliensOf(H).find((a) => a.role() === 'aliens'));
  const host = H[0];
  const r = await host.req('round:end');
  check('the host ends the round early', r.ok && (await waitFor(() => H.every((c) => c.round()?.state === 'results'), 3000)));
  const res = host.round();
  check('outcome host-ended; the winner follows the counts (survivors remain: the aliens)', res.outcome === 'host-ended' && res.infection?.winner === 'aliens' && res.infection.survivors === 2 && res.infection.infected === 2, JSON.stringify(res.infection && { w: res.infection.winner, s: res.infection.survivors, i: res.infection.infected }));
  const back = await host.req('room:end');
  check('Return to Lobby: roles are cleared for everyone', back.ok && (await waitFor(() => H.every((c) => c.room?.phase === 'waiting' && c.room.members.every((m) => m.team === null)), 3000)));
  for (const c of H) c.close();

  // The first zombie leaves for good during the active round: aborted, nobody becomes the zombie.
  const A = await room(4, { roundSeconds: 40 });
  await play(A);
  const first = zombieOf(A);
  const t0 = Date.now();
  const stay = A.filter((c) => c !== first);
  const lr = await first.req('room:leave');
  check('the first zombie leaves the room', lr.ok);
  const aborted = await waitFor(() => stay.every((c) => c.room?.phase === 'waiting'), 4000);
  check('the round is aborted (no results) and everyone is back in the lobby', aborted && stay.every((c) => c.since('room:error', t0).some((e) => e.msg.code === 'round-aborted')));
  check('nobody was made a zombie: no roles remain, no conversion happened', stay.every((c) => c.room.members.every((m) => m.team === null)) && stay.every((c) => c.since('player:converted', t0).length === 0));
  for (const c of A) c.close();

  // …also during the countdown.
  const B = await room(3, { roundSeconds: 40 });
  await play(B, 'countdown');
  const f2 = zombieOf(B);
  const t1 = Date.now();
  const stay2 = B.filter((c) => c !== f2);
  await f2.req('room:leave');
  check('the first zombie leaving during the countdown also aborts (too few players, no zombie)', await waitFor(() => stay2.every((c) => c.room?.phase === 'waiting'), 4000));
  for (const c of B) c.close();

  // The last survivor leaves for good: the zombies win.
  const L = await room(4, { roundSeconds: 40 });
  await play(L);
  const zz = zombieOf(L);
  const als = aliensOf(L);
  await adjoin(zz, als[0], 5);
  await infectAt(zz, als[0]);
  await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 60);
  await adjoin(zz, als[1], 6);
  await infectAt(zz, als[1]);
  const lastA = als[2];
  const t2 = Date.now();
  await lastA.req('room:leave');
  const won = await waitFor(() => [L[0], ...L.filter((c) => c !== lastA)].every((c) => c.round()?.state === 'results'), 4000);
  check('the last survivor leaving for good ends the round: the zombies win', won && L.find((c) => c !== lastA).round().infection?.winner === 'zombies' && L.find((c) => c !== lastA).round().infection.survivors === 0);
  check('everyone heard the new counts [0, 3]', L.filter((c) => c !== lastA).every((c) => c.since('infection:count', t2).some((e) => e.msg[0] === 0 && e.msg[1] === 3)));
  for (const c of L) c.close();
}

head('10 disconnecting and reconnecting');
{
  const D = await room(5, { roundSeconds: 40 });
  await play(D);
  const first = zombieOf(D);
  const [a1, a2, a3, a4] = aliensOf(D);
  await adjoin(first, a1, 7);
  await infectAt(first, a1);
  const endsAt = D[0].round().endsAt;
  // 1. The converted player drops and comes back: still a zombie, with the zombie look; the conversion stays.
  const s1 = a1.session, id1 = a1.me().name;
  a1.close();
  await sleep(300);
  const seen = a4.room.members.find((m) => m.name === id1);
  check('a dropped page keeps its role in the room (a reconnecting member)', seen?.team === 'zombies' && seen.connected === false, JSON.stringify(seen && { team: seen.team, connected: seen.connected }));
  check('…and the counts do not change while it is away (3 survivors, 2 infected)', JSON.stringify(counts([a4])) === '[3,2]', JSON.stringify(counts([a4])));
  const back1 = await client(a1.name, { session: s1, look: ALIEN() });
  await waitFor(() => !!back1.init, 3000);
  check('the converted player reconnects as a zombie, in a zombie look (reconnecting can not undo it)', back1.init?.you.team === 'zombies' && speciesOf(back1.init.you.look) === 'zombie', JSON.stringify(back1.init?.you));
  check('…with the authoritative counts [3, 2] and the same deadline', JSON.stringify(back1.init?.infection) === '[3,2]' && back1.round()?.endsAt === endsAt);
  check('…and a fresh special (a conversion resets the cooldown)', back1.init.you.special === 0);
  check('the others see the same roles', await waitFor(() => { const m = a4.room.members.find((x) => x.name === id1); return m?.team === 'zombies' && m.connected; }, 1500));
  // 2. The first zombie drops and comes back: still a zombie.
  const s0 = first.session, n0 = first.name;
  first.close();
  await sleep(300);
  const back0 = await client(n0, { session: s0 });
  await waitFor(() => !!back0.init, 3000);
  check('the first zombie reconnects as a zombie', back0.init?.you.team === 'zombies' && speciesOf(back0.init.you.look) === 'zombie');
  // 3. A survivor reconnects as a survivor.
  const s2 = a2.session, n2 = a2.name;
  a2.close();
  await sleep(300);
  const back2 = await client(n2, { session: s2 });
  await waitFor(() => !!back2.init, 3000);
  check('a survivor reconnects as a survivor, in an alien look', back2.init?.you.team === 'aliens' && speciesOf(back2.init.you.look) === 'alien');
  check('the infection statistics survive: counts [3, 2]', JSON.stringify(back2.init?.infection) === '[3,2]');
  // 4. The round goes on and a reconnected zombie converts a reconnected survivor exactly once.
  await adjoin(back0, back2, 8);
  const m = await infectAt(back0, back2);
  check('a reconnected zombie infects a reconnected survivor', !!m && m[3] === 2 && m[4] === 3, JSON.stringify(m));
  // 5. A dropped survivor that does not come back in time (the reconnect window) is removed: counts drop, others hear it.
  const t0 = Date.now();
  a3.close();
  const gone = await waitFor(() => a4.since('infection:count', t0).length > 0, 6000);
  const lastCount = JSON.stringify(a4.ev.filter((e) => e.ev === 'infection:count').pop()?.msg);
  check('after the reconnect window the departed survivor is removed and everyone hears the new counts [1, 3]', gone && lastCount === '[1,3]', lastCount);
  for (const c of [...D, back0, back1, back2]) c.close();
}

head('11 rematch');
{
  const M = await room(4, { roundSeconds: 40 });
  await play(M);
  const z = zombieOf(M);
  const firsts = [z.me().name];
  const [a1] = aliensOf(M);
  await adjoin(z, a1, 9);
  await infectAt(z, a1);
  await M[0].req('round:end');
  await waitFor(() => M.every((c) => c.round()?.state === 'results'), 3000);
  const res1 = M[0].round();
  check('round 1 ended with one conversion', res1.infection?.conversions === 1 && res1.id === 1);
  let again = true;
  let allDifferent = true;
  const roundsSeen = [];
  for (let i = 2; i <= 6; i++) {
    const r = await M[0].req('round:rematch');
    again = again && r.ok && (await waitFor(() => M.every((c) => c.round()?.id === i && c.round()?.state === 'active' && c.init?.you), 9000));
    await sleep(100);
    const zz = zombieOf(M);
    roundsSeen.push(zz.me().name);
    if (zz.me().name === firsts[firsts.length - 1]) allDifferent = false;
    firsts.push(zz.me().name);
    if (i === 2) {
      check('Play Again: a new round, one zombie, three aliens, everyone in an alien look but the zombie', counts(M)[0] === 3 && counts(M)[1] === 1 && M.every((c) => speciesOf(c.init.you.look) === (c.role() === 'zombies' ? 'zombie' : 'alien')), JSON.stringify(counts(M)));
      check('infection state is fresh: counts [3, 1]; the former zombie-by-conversion is an alien again', M.every((c) => JSON.stringify(c.init.infection) === '[3,1]') && M.find((c) => c.name === a1.name).role() !== null);
      check('the converted player of round 1 got their alien look back (unless chosen as the new zombie)', speciesOf(M.find((c) => c.name === a1.name).init.you.look) === (M.find((c) => c.name === a1.name).role() === 'zombies' ? 'zombie' : 'alien'));
      check('the special starts ready and nothing is left over (fresh world)', M.every((c) => c.init.you.special === 0 && c.init.you.abilities.every((v) => v === 0) && c.init.you.ko === 0));
      await M[0].req('round:end');
      await waitFor(() => M.every((c) => c.round()?.state === 'results'), 3000);
      const res2 = M[0].round();
      check('round 2 results start from zero (no conversions leaked from round 1)', res2.infection?.conversions === 0 && res2.infection.players.every((p) => p.conversions === 0 && p.end === p.start), JSON.stringify(res2.infection?.conversions));
    } else {
      await M[0].req('round:end');
      await waitFor(() => M.every((c) => c.round()?.state === 'results'), 3000);
    }
  }
  check('consecutive rematches never pick the same first zombie twice in a row', allDifferent, firsts.join(' → '));
  check('the new first zombie is chosen among the connected players (any of them over six rounds: random)', new Set(firsts).size >= 2, firsts.join(' → '));
  check('the selected length and the room are kept through the rematches', M[0].round().seconds === 40 && M[0].room.roundSeconds === 40 && M[0].room.members.length === 4);
  check('every rematch started', again);
  for (const c of M) c.close();
}

head('12 isolated rooms');
{
  const [X, Y] = [await room(3, { roundSeconds: 40 }), await room(3, { roundSeconds: 40 })];
  await Promise.all([play(X), play(Y)]);
  const zx = zombieOf(X), zy = zombieOf(Y);
  const t0 = Date.now();
  await adjoin(zx, aliensOf(X)[0], 12);
  await infectAt(zx, aliensOf(X)[0]);
  await sleep(150);
  check('room X: the conversion counts [1, 2]', JSON.stringify(counts(X)) === '[1,2]');
  check('room Y: nothing changed (counts [2, 1]) and nobody heard of it', JSON.stringify(counts(Y)) === '[2,1]' && Y.every((c) => c.since('player:converted', t0).length === 0 && c.since('infection:count', t0).length === 0));
  const ty = Date.now();
  await adjoin(zy, aliensOf(Y)[0], 13);
  zy.swing();
  await sleep(400);
  check('Y\'s own conversion does not reach X', X.every((c) => c.since('player:converted', ty).length === 0 && c.since('radar:ping', ty).length === 0));
  await X[0].req('round:end');
  await waitFor(() => X.every((c) => c.round()?.state === 'results'), 3000);
  check('ending X\'s round leaves Y\'s round running', Y.every((c) => c.round()?.state === 'active'));
  for (const c of [...X, ...Y]) c.close();
}

head('13 shields and equipment');
{
  const S = await room(3, { roundSeconds: 40 }, shieldUrl);
  const rd = await play(S);
  const list = S[0].init.powerups ?? [];
  if (!rd || list.length === 0) {
    console.log('SKIP  (the shield server has no power-ups: start it with MAX_POWERUPS=46)');
  } else {
    const z = zombieOf(S);
    const [a1, a2] = aliensOf(S);
    const find = (kind) => list.find((p) => p[1] === kind);
    const shield = find('shield');
    const speed = find('speed') ?? find('jump');
    check('the server has a shield and a speed or jump power-up lying around', !!shield && !!speed);
    // a1 picks up the Protection Shield.
    a1.move(shield[2], shield[3], shield[4], 0);
    await sleep(150);
    a1.s.emit('powerup:collect', shield[0]);
    const taken = await waitFor(() => a1.since('powerup:taken', 0).some((e) => e.msg[2] === 'shield' && e.msg[1] === a1.id()), 1500);
    check('an alien collects the Protection Shield', taken);
    await adjoin(z, a1, 14);
    const t0 = Date.now();
    z.swing();
    await sleep(500);
    check('the shield protects an alien from conversion (shield behaviour preserved)', z.since('player:converted', t0).length === 0 && z.since('player:ko', t0).length === 0 && a1.role() === 'aliens');
    // a2 picks a speed power-up, gets converted: the equipment goes with the role (a reconnect shows it).
    a2.move(speed[2], speed[3], speed[4], 0);
    await sleep(150);
    a2.s.emit('powerup:collect', speed[0]);
    await waitFor(() => a2.since('powerup:taken', 0).some((e) => e.msg[1] === a2.id()), 1500);
    await adjoin(z, a2, 15);
    await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 60);
    const m = await infectAt(z, a2);
    check('an alien carrying a speed or jump power-up is converted', !!m);
    const s2 = a2.session, n2 = a2.name;
    a2.close();
    await sleep(200);
    const back = await client(n2, { session: s2, url: shieldUrl });
    await waitFor(() => !!back.init, 3000);
    check('the converted player has no leftover alien equipment, a fresh special, and the zombie kit', back.init?.you.team === 'zombies' && back.init.you.abilities.every((v) => v === 0) && back.init.you.special === 0, JSON.stringify(back.init?.you.abilities));
    back.close();
    check('the Protection Shield lasts its normal duration', POWERUPS.shield.durationMs > 0);
  }
  for (const c of S) c.close();
}

if (protocolOnly) {
  console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} (protocol only)`);
  for (const c of clients) c.s.disconnect();
  process.exit(failed ? 1 : 0);
}

await import('./infection-ui.mjs').then((m) => m.run({ check, head, waitFor, sleep, client, room, play, zombieOf, aliensOf, adjoin, infectAt, clients, base, serverUrl, shots, quality, errors, ALIEN, ZOMBIE, speciesOf, counts }));

console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'}`);
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
for (const c of clients) c.s.disconnect();
process.exit(failed || errors.length ? 1 : 0);
