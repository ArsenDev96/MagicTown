// Phase 3.18 regression: victory celebrations, round statistics and awards.
//
//   node tools/tests/results.mjs [baseUrl] [serverUrl] [--shots DIR] [--shield URL] [--protocol-only]
//
// baseUrl defaults to http://localhost:5173/ (the dev server; its Socket.IO server is then
// http://127.0.0.1:3001). Against a production server (`npm start`) pass its URL once, e.g.
// http://localhost:3311/. --shots saves the representative screenshots into DIR.
//
// Needs two servers started with SOLO_TESTING=1 (short test round lengths):
//   main   (baseUrl)      MAX_POWERUPS=0 RESERVATION_MS=2500   deterministic: nothing random in the town
//   shield (--shield URL) MAX_POWERUPS=46 RESERVATION_MS=2500  power-ups of every kind (the pickup and
//                         shield statistics; defaults to the main server, where those checks are skipped)
//
// Part 0 and 1 are pure (award rules, celebration plans): no server, no browser.
// Part 2 drives the protocol with raw Socket.IO clients: what the server measures and awards.
// Part 3 (results-ui.mjs) drives the real UI in headless Chrome.
import { mkdirSync } from 'node:fs';
import { io } from 'socket.io-client';
import {
  AWARD_MIN, AWARD_ORDER, AWARDS, MAX_AWARDS_PER_PLAYER, computeAwards,
} from '../../shared/awards.ts';
import { TELEPORT } from '../../shared/abilities.ts';
import { planCelebration, MAX_STAGE_FIGURES, arrange } from '../../src/ui/celebrationPlan.ts';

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

// =============================================================================================
// Part 0: the award rules (pure)
// =============================================================================================
const stats = (o = {}) => ({ powerups: 0, teleports: 0, blocked: 0, distance: 0, areas: 0, ...o });
const P = (id, name, o = {}) => ({ id, name, score: 0, out: 0, rank: 1, team: null, start: null, conversions: 0, ...o, stats: stats(o.stats) });
const awardsOf = (input) => Object.fromEntries([...computeAwards(input)].map(([id, list]) => [id, list]));

head('0 award rules');
{
  const ffa = (players, extra = {}) => ({ mode: 'free-for-all', outcome: 'completed', winner: null, players, ...extra });
  check('every award has a name, an icon and a rule text', AWARD_ORDER.every((a) => AWARDS[a]?.name && AWARDS[a].icon && AWARDS[a].text) && AWARD_ORDER.length === 8);
  check('a host-ended round has no awards, whatever the numbers', computeAwards(ffa([P(1, 'A', { score: 5, stats: { distance: 900, powerups: 4 } })], { outcome: 'host-ended' })).size === 0);
  check('a cancelled round has no awards', computeAwards(ffa([P(1, 'A', { score: 5 })], { outcome: 'cancelled' })).size === 0);
  check('nobody has anything: no awards (no zero-value achievements)', computeAwards(ffa([P(1, 'A'), P(2, 'B', { rank: 1 })])).size === 0);
  // Free-for-All MVP: the existing winner(s).
  check('Free-for-All MVP: the first place, with a score', awardsOf(ffa([P(1, 'A', { score: 3, rank: 1 }), P(2, 'B', { score: 1, rank: 2 })]))[1]?.[0] === 'mvp' && !awardsOf(ffa([P(1, 'A', { score: 3, rank: 1 }), P(2, 'B', { score: 1, rank: 2 })]))[2]);
  const shared = awardsOf(ffa([P(1, 'A', { score: 2, rank: 1 }), P(2, 'B', { score: 2, rank: 1 }), P(3, 'C', { score: 0, rank: 3 })]));
  check('a shared first place shares the MVP (nobody is invented as the winner)', shared[1]?.includes('mvp') && shared[2]?.includes('mvp') && !shared[3]);
  check('nobody scored: no MVP even though everyone "shares first"', computeAwards(ffa([P(1, 'A', { rank: 1 }), P(2, 'B', { rank: 1 })])).size === 0);
  // Minimums.
  const one = (key, value) => computeAwards(ffa([P(1, 'A', { rank: 2, stats: { [key]: value } }), P(2, 'B', { rank: 1, score: 1 })])).get(1) ?? [];
  const min = AWARD_MIN;
  check('Speedster: needs the minimum distance', !one('distance', min.speedster - 1).includes('speedster') && one('distance', min.speedster).includes('speedster'));
  check('Explorer: needs the minimum number of areas', !one('areas', min.explorer - 1).includes('explorer') && one('areas', min.explorer).includes('explorer'));
  check('Collector: at least one power-up', !one('powerups', 0).includes('collector') && one('powerups', min.collector).includes('collector'));
  check('Shield Master: at least one attack stopped', !one('blocked', 0).includes('shield-master') && one('blocked', min['shield-master']).includes('shield-master'));
  check('Teleport Master: needs the minimum number of teleports', !one('teleports', min['teleport-master'] - 1).includes('teleport-master') && one('teleports', min['teleport-master']).includes('teleport-master'));
  // Ties: the same winner whatever the order of the list.
  const tied = [P(1, 'Zed', { score: 1, out: 2, stats: { powerups: 2 } }), P(2, 'Amy', { score: 1, out: 2, stats: { powerups: 2 } }), P(3, 'Bob', { score: 1, out: 1, stats: { powerups: 2 } }), P(4, 'Cat', { score: 0, stats: { powerups: 2 } })];
  const holder = (list) => [...computeAwards(ffa(list, {}))].find(([, a]) => a.includes('collector'))?.[0];
  check('a tie goes to the higher score, then fewer times out (Bob: same score, fewer outs)', holder(tied) === 3);
  const tied2 = [P(1, 'Zed', { score: 1, out: 2, stats: { powerups: 2 } }), P(2, 'Amy', { score: 1, out: 2, stats: { powerups: 2 } })];
  check('then the nickname in natural order (Amy before Zed)', holder(tied2) === 2);
  const tied3 = [P(7, 'Same', { stats: { powerups: 1 } }), P(5, 'Same', { stats: { powerups: 1 } })];
  check('then the lower id', holder(tied3) === 5);
  const perms = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]].map((o) => holder(o.map((i) => tied[i])));
  check('the same holder for every ordering of the players (deterministic)', new Set(perms).size === 1);
  // Team modes.
  const avz = (winner, players) => ({ mode: 'aliens-vs-zombies', outcome: 'completed', winner, players });
  const T = [P(1, 'A1', { team: 'aliens', score: 3 }), P(2, 'A2', { team: 'aliens', score: 1 }), P(3, 'Z1', { team: 'zombies', score: 5 }), P(4, 'Z2', { team: 'zombies', score: 0 })];
  check('team MVP: the best scorer of the winning team, not the best overall', JSON.stringify(awardsOf(avz('aliens', T))) === JSON.stringify({ 1: ['mvp'] }));
  check('a draw has no MVP', computeAwards(avz('draw', T)).size === 0);
  check('the winning team without a scorer: no MVP', computeAwards(avz('zombies', [P(3, 'Z1', { team: 'zombies' }), P(1, 'A1', { team: 'aliens', score: 2 })])).size === 0);
  const tie2 = [P(1, 'Bea', { team: 'aliens', score: 2, out: 3 }), P(2, 'Abe', { team: 'aliens', score: 2, out: 3 }), P(3, 'Cy', { team: 'aliens', score: 2, out: 1 })];
  check('team MVP tie: fewer times out, then name', awardsOf(avz('aliens', tie2))[3]?.[0] === 'mvp' && !awardsOf(avz('aliens', tie2))[1]);
  // Infection.
  const inf = (winner, players) => ({ mode: 'infection', outcome: 'completed', winner, players });
  const I = (id, name, start, end, conversions = 0, o = {}) => P(id, name, { start, team: end, conversions, score: conversions, ...o });
  const aliensWin = inf('aliens', [I(1, 'Zoe', 'zombies', 'zombies', 2), I(2, 'Ann', 'aliens', 'aliens'), I(3, 'Bo', 'aliens', 'zombies'), I(4, 'Cy', 'aliens', 'zombies')]);
  const a1 = awardsOf(aliensWin);
  check('Last Survivor: the aliens won and exactly one player was never infected', a1[2]?.includes('last-survivor') && !a1[3] && !a1[4]);
  check('Infection Master: the most conversions', a1[1]?.includes('infection-master'));
  check('no MVP in Infection', Object.values(a1).every((l) => !l.includes('mvp')));
  const two = inf('aliens', [I(1, 'Zoe', 'zombies', 'zombies', 1), I(2, 'Ann', 'aliens', 'aliens'), I(3, 'Bo', 'aliens', 'aliens'), I(4, 'Cy', 'aliens', 'zombies')]);
  check('two survivors: no Last Survivor', Object.values(awardsOf(two)).every((l) => !l.includes('last-survivor')));
  const zWin = inf('zombies', [I(1, 'Zoe', 'zombies', 'zombies', 2), I(2, 'Ann', 'aliens', 'zombies', 1), I(3, 'Bo', 'aliens', 'zombies')]);
  const z1 = awardsOf(zWin);
  check('a zombie victory: no Last Survivor, even for the last one converted', Object.values(z1).every((l) => !l.includes('last-survivor')));
  check('…and the leading converter is the Infection Master', z1[1]?.includes('infection-master') && !z1[2]?.includes('infection-master'));
  check('nobody infected anybody: no Infection Master', Object.values(awardsOf(inf('aliens', [I(1, 'Zoe', 'zombies', 'zombies'), I(2, 'Ann', 'aliens', 'aliens')]))).every((l) => !l.includes('infection-master')));
  check('a converted player is never a Last Survivor, whatever else', !(awardsOf(inf('aliens', [I(1, 'Zoe', 'zombies', 'zombies', 1), I(2, 'Ann', 'aliens', 'zombies')]))[2] ?? []).includes('last-survivor'));
  // The cap and the order.
  const big = awardsOf(ffa([P(1, 'Ace', { score: 4, rank: 1, stats: { powerups: 5, distance: 900, areas: 30, teleports: 9, blocked: 4 } }), P(2, 'Bee', { rank: 2 })]));
  check(`at most ${MAX_AWARDS_PER_PLAYER} awards each, in priority order`, big[1].length === 3 && JSON.stringify(big[1]) === JSON.stringify(AWARD_ORDER.filter((a) => big[1].includes(a))) && big[1][0] === 'mvp', JSON.stringify(big[1]));
  check('the awards left out are not handed on to someone else', Object.keys(big).length === 1);
  const sameTwice = JSON.stringify(awardsOf(aliensWin)) === JSON.stringify(awardsOf(aliensWin));
  check('the same input always gives the same awards', sameTwice);
  check('the Teleport hop is far enough to measure (sanity: constants exist)', TELEPORT.distance > 0 && TELEPORT.cooldownMs > 0);
}

// =============================================================================================
// Part 1: the celebration plans (pure)
// =============================================================================================
const look = (species, body = 'golden') => (species === 'zombie' ? ZOMBIE(body) : ALIEN(body));
const S = (id, name, score, rank, o = {}) => ({ id, name, look: look(o.species ?? 'alien'), score, out: 0, rank, away: false, team: o.team ?? null, stats: stats(), awards: o.awards ?? [] });
const round = (o) => ({ id: 1, state: 'results', seconds: 40, serverNow: 0, goAt: 0, endsAt: 0, endedAt: 0, outcome: 'completed', standings: null, teams: null, infection: null, waitingFor: 0, ...o });

head('1 celebration plans');
{
  const plan = (st) => planCelebration(round({ standings: st }));
  let p = plan([S(1, 'Ann', 3, 1), S(2, 'Bo', 2, 2), S(3, 'Cy', 1, 3), S(4, 'Di', 0, 4)]);
  check('podium: first in the middle and the highest, second left, third right', p.kind === 'podium' && p.figures.map((f) => f.place).join() === '1,2,3' && p.figures[0].y > p.figures[1].y && p.figures[1].y > p.figures[2].y && p.figures[1].x < p.figures[0].x && p.figures[2].x > p.figures[0].x);
  check('…the fourth place is not on the podium', p.figures.length === 3 && !p.figures.some((f) => f.name === 'Di'));
  check('…each figure wears its own saved look', p.figures.every((f) => f.look.species === 'alien' && f.look.body === 'golden'));
  check('…first place celebrates in a loop, the others once and shorter', p.figures[0].role === 'winner' && p.figures[1].role === 'short' && p.figures[2].role === 'short');
  p = plan([S(1, 'Ann', 3, 1), S(2, 'Bo', 1, 2)]);
  check('two players: no third step', p.figures.length === 2 && p.stage.platforms.length === 2);
  p = plan([S(1, 'Ann', 3, 1)]);
  check('one player: a single step', p.figures.length === 1 && p.stage.platforms.length === 1);
  p = plan([S(1, 'Ann', 2, 1), S(2, 'Bo', 2, 1), S(3, 'Cy', 0, 3)]);
  check('a tie for first shares the gold step: both on it, no second step, the third on the bronze', p.figures.filter((f) => f.place === 1).length === 2 && !p.figures.some((f) => f.place === 2) && p.figures.some((f) => f.place === 3));
  p = plan([S(1, 'A', 1, 1), S(2, 'B', 1, 1), S(3, 'C', 1, 1), S(4, 'D', 1, 1), S(5, 'E', 1, 1)]);
  check('five shared firsts: three on the stage and "+2 more"', p.figures.length === 3 && p.more === 2);
  p = plan(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n, i) => S(i + 1, n, 5 - Math.min(i, 2), 1 + Math.min(i, 2))));
  check(`never more than ${MAX_STAGE_FIGURES} characters`, p.figures.length <= MAX_STAGE_FIGURES);
  check('nobody scored: no celebration (no invented winner)', plan([S(1, 'Ann', 0, 1), S(2, 'Bo', 0, 1)]) === null);
  check('no players: no celebration', plan([]) === null);
  check('a host-ended round: no celebration', planCelebration(round({ outcome: 'host-ended', standings: [S(1, 'Ann', 3, 1)] })) === null);
  check('a round still being played: no celebration', planCelebration(round({ state: 'active', standings: [S(1, 'Ann', 3, 1)] })) === null);
  // Teams.
  const teamRound = (winner, st, scores = { aliens: 2, zombies: 1 }) => round({ standings: st, teams: { scores, winner } });
  const tm = [S(1, 'A1', 1, 1, { team: 'aliens' }), S(2, 'A2', 3, 1, { team: 'aliens', awards: ['mvp'] }), S(3, 'Z1', 5, 1, { team: 'zombies', species: 'zombie' })];
  p = planCelebration(teamRound('aliens', tm));
  check('alien victory: the alien faction, purple and cyan, the MVP first', p.kind === 'team' && p.flavor === 'alien' && p.figures.every((f) => f.look.species === 'alien') && p.figures[0].name === 'A2' && p.figures[0].title.includes('MVP') && p.stage.confetti.includes('#4fd8ff'));
  p = planCelebration(teamRound('zombies', tm, { aliens: 1, zombies: 5 }));
  check('zombie victory: the zombie faction, green and orange, only winners shown', p.flavor === 'zombie' && p.figures.every((f) => f.look.species === 'zombie') && p.stage.confetti.includes('#ff8a1f'));
  p = planCelebration(teamRound('draw', tm, { aliens: 3, zombies: 3 }));
  check('a draw: neutral, both factions facing each other, the draw tune', p.kind === 'draw' && p.flavor === 'draw' && p.figures.some((f) => f.look.species === 'alien') && p.figures.some((f) => f.look.species === 'zombie'));
  p = planCelebration(teamRound('draw', [S(1, 'A1', 0, 1, { team: 'aliens' }), S(3, 'Z1', 0, 1, { team: 'zombies', species: 'zombie' })], { aliens: 0, zombies: 0 }));
  check('a 0–0 draw still has a neutral picture', p?.kind === 'draw' && p.figures.length === 2);
  // Infection.
  const IP = (id, name, start, end, conversions = 0, aliveMs = 0, by = null) => ({ id, name, look: look(end === 'zombies' ? 'zombie' : 'alien'), start, end, conversions, aliveMs, by, away: false });
  const infRound = (winner, players, st = []) => round({ standings: st, infection: { winner, first: 'Zoe', conversions: 2, survivors: players.filter((x) => x.end === 'aliens').length, infected: players.filter((x) => x.end === 'zombies').length, players } });
  const players = [IP(1, 'Zoe', 'zombies', 'zombies', 2), IP(2, 'Ann', 'aliens', 'aliens', 0, 30000), IP(3, 'Bo', 'aliens', 'zombies', 0, 5000, 'Zoe'), IP(4, 'Cy', 'aliens', 'aliens', 0, 30000)];
  p = planCelebration(infRound('aliens', players));
  check('Infection, aliens win: only the surviving aliens, not the converted', p.kind === 'survivors' && p.flavor === 'alien' && p.figures.map((f) => f.name).sort().join() === 'Ann,Cy' && p.figures.every((f) => f.look.species === 'alien'));
  const zp = [IP(1, 'Zoe', 'zombies', 'zombies', 1), IP(2, 'Ann', 'aliens', 'zombies', 3, 8000, 'Zoe'), IP(3, 'Bo', 'aliens', 'zombies', 0, 5000, 'Ann')];
  p = planCelebration(infRound('zombies', zp));
  check('Infection, zombies win: the first zombie in front, then the leading converter, only zombies', p.kind === 'infected' && p.flavor === 'zombie' && p.figures[0].name === 'Zoe' && p.figures[1].name === 'Ann' && p.figures[1].title === 'Top converter' && p.figures.every((f) => f.look.species === 'zombie'));
  p = planCelebration(infRound('zombies', [IP(1, 'Zoe', 'zombies', 'zombies', 2), IP(2, 'Ann', 'aliens', 'zombies', 0, 8000, 'Zoe')]));
  check('…the first zombie who is also the top converter appears once', p.figures.filter((f) => f.name === 'Zoe').length === 1 && p.figures.length === 2);
  check('Infection, host-ended: no celebration', planCelebration({ ...infRound('aliens', players), outcome: 'host-ended' }) === null);
  const spots = [1, 2, 3, 4, 5, 6].map((n) => arrange(n));
  check('the arrangement puts the first character front and as central as it gets, and never overlaps', spots.every((s) => s.length > 0 && s[0].z === 0 && s.every((q) => Math.abs(s[0].x) <= Math.abs(q.x) + 0.01) && s.every((a, i) => s.every((b, j) => i === j || Math.hypot(a.x - b.x, a.z - b.z) > 0.7))), JSON.stringify(spots.map((s) => s.map((q) => [q.x.toFixed(2), q.z]))));
}

if (failed && process.argv.includes('--pure')) process.exit(1);
if (process.argv.includes('--pure')) {
  console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} (pure parts only)`);
  process.exit(failed ? 1 : 0);
}

// =============================================================================================
// Part 2: what the server measures and awards (raw Socket.IO clients)
// =============================================================================================
const clients = new Set();
function client(name, { session = 'rs' + rand(), look: lk, url = serverUrl } = {}) {
  return new Promise((resolve, reject) => {
    const auth = { name, session, look: lk ?? ALIEN('golden'), looks: [ALIEN('golden'), ZOMBIE('lime')] };
    const s = io(url, { transports: ['websocket'], reconnection: false, forceNew: true, auth });
    const c = { s, name, session, room: undefined, states: [], ev: [], init: null, inits: 0, seq: 0, swings: 0, specials: 0, x: 0, y: 0, z: 0 };
    clients.add(c);
    s.onAny((ev, msg) => c.ev.push({ ev, msg, t: Date.now() }));
    s.on('room:state', (r) => { c.room = r; c.states.push(r); });
    s.on('world:init', (m) => { c.init = m; c.inits++; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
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
    c.round = () => c.room?.round ?? null;
    c.role = () => c.me()?.team ?? null;
    c.move = (x, y, z, yaw = 0) => { c.x = x; c.y = y; c.z = z; s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]); };
    c.swing = () => s.emit('player:swing', ++c.swings);
    c.special = (x = 0, y = 0, z = 0) => s.emit('ability:special', [++c.specials, x, y, z]);
    c.since = (ev, t) => c.ev.filter((e) => e.ev === ev && e.t >= t);
    c.close = () => { s.disconnect(); clients.delete(c); };
  });
}
async function room(n, settings = {}, url = serverUrl, looks = []) {
  const names = ['Ava', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ida', 'Joy'].slice(0, n).map((x) => x + rand().slice(0, 2));
  const cs = [];
  for (let i = 0; i < n; i++) cs.push(await client(names[i], { url, look: looks[i] }));
  const [h, ...g] = cs;
  const r = await h.req('room:create', { mode: 'free-for-all', roundSeconds: 40, ...settings });
  if (!r.ok) throw new Error(`room:create failed: ${JSON.stringify(r)}`);
  for (const x of g) await x.req('room:join', h.room.code);
  for (const x of cs) await x.req('room:ready', true);
  return cs;
}
async function play(cs, state = 'active') {
  const h = cs[0];
  const r = await h.req('room:start', cs.length === 1 ? { solo: true } : {});
  const ok = r.ok && (await waitFor(() => cs.every((c) => c.room?.round?.state === state && c.init?.you), 9000));
  if (!ok) return null;
  for (const c of cs) c.move(c.init.you.x, c.init.you.y ?? 0, c.init.you.z, 0);
  await sleep(120);
  return h.round();
}
const cell = (n) => [-80 + (n % 8) * 20, -60 + Math.floor(n / 8) * 20];
/** `a` stands next to `v`, facing it, and swings; resolves true if the server reported the tag. */
async function tag(a, v, n = 0) {
  const [x, z] = cell(n);
  a.move(x, 0, z, 0);
  v.move(x, 0, z + 1.3, Math.PI);
  await sleep(200);
  const t0 = Date.now();
  a.swing();
  return waitFor(() => a.since('player:ko', t0).some((e) => e.msg[0] === v.id()), 1500);
}
const results = (cs) => cs[0].round();
const standing = (cs, c) => results(cs)?.standings?.find((s) => s.id === c.me()?.id);

if (shieldUrl) {
  head('2 server statistics and awards (raw clients)');
  const probe = await client('Probe', { url: shieldUrl });
  const hasPowerups = await (async () => {
    const r = await probe.req('room:create', { mode: 'free-for-all', roundSeconds: 40 });
    if (!r.ok) return false;
    await probe.req('room:ready', true);
    await probe.req('room:start', { solo: true });
    await waitFor(() => probe.init, 6000);
    return (probe.init?.powerups?.length ?? 0) > 0;
  })();
  probe.close();
  const C = await room(5, { roundSeconds: 40 }, shieldUrl);
  const [runner, tele, shield, attacker, victim] = C;
  const r0 = await play(C);
  check('a round of five starts', !!r0);
  const startTime = Date.now();
  // Cheating: a step of 500 m adds no distance.
  victim.move(victim.x + 500, 0, victim.z, 0);
  await sleep(150);
  victim.move(victim.x, 0, victim.z + 500, 0);
  await sleep(150);
  // The runner: 100 m east then 100 m south, 0.8 m per message at 10 messages a second (8 m/s).
  (async () => {
    let x = runner.x, z = runner.z;
    for (let i = 0; i < 125; i++) { x += 0.8; runner.move(x, 0, z, Math.PI / 2); await sleep(100); }
    for (let i = 0; i < 125; i++) { z += 0.8; runner.move(x, 0, z, 0); await sleep(100); }
  })();
  // The teleporter: three hops, one per cooldown.
  (async () => {
    tele.move(tele.x, 0, tele.z, 0);
    await sleep(300);
    for (let i = 0; i < 3; i++) {
      tele.special(tele.x + TELEPORT.distance * 0.7, 0, tele.z);
      await sleep(150);
      tele.move(tele.x + TELEPORT.distance * 0.7, 0, tele.z, 0);
      await sleep(TELEPORT.cooldownMs + 100);
    }
  })();
  // The shield: the third player picks up a Protection Shield (if the server has one), then is attacked.
  let blockedTried = false;
  const pu = shield.init?.powerups?.find((p) => p[1] === 'shield') ?? shield.init?.powerups?.[0];
  if (pu) {
    shield.move(pu[2], pu[3], pu[4], 0);
    await sleep(200);
    const t0 = Date.now();
    shield.s.emit('powerup:collect', pu[0]);
    const took = await waitFor(() => shield.since('powerup:taken', t0).length > 0, 1500);
    const kind = shield.since('powerup:taken', t0)[0]?.msg?.[2];
    check('the server accepted the pickup', took);
    if (took && kind === 'shield') {
      await sleep(200);
      attacker.move(pu[2], pu[3], pu[4] + 1.2, Math.PI);
      shield.move(pu[2], pu[3], pu[4], 0);
      await sleep(250);
      const t1 = Date.now();
      attacker.swing();
      blockedTried = true;
      await sleep(600);
      check('a swing at the shielded player knocks nobody out', attacker.since('player:ko', t1).length === 0);
    }
  }
  // A real knockout for the MVP.
  const [kx, kz] = cell(20);
  const gotKo = await tag(attacker, victim, 20);
  check('the attacker knocks the victim out', gotKo);
  await waitFor(() => C.every((c) => c.round()?.state === 'results'), 60000);
  const rr = results(C);
  check('the round ended as completed with standings', rr?.state === 'results' && rr.outcome === 'completed' && rr.standings?.length === 5);
  const st = (c) => standing(C, c);
  check('every standing carries statistics and awards', rr.standings.every((s) => s.stats && Array.isArray(s.awards)));
  check('the runner: validated distance above the Speedster minimum, below the physical limit, and enough areas', st(runner).stats.distance >= AWARD_MIN.speedster && st(runner).stats.distance <= 11 * ((Date.now() - startTime) / 1000) + 3 && st(runner).stats.areas >= AWARD_MIN.explorer, JSON.stringify(st(runner).stats));
  check('the runner earned Speedster and Explorer', ['speedster', 'explorer'].every((a) => st(runner).awards.includes(a)), JSON.stringify(st(runner).awards));
  check('impossible 500 m steps added no distance', st(victim).stats.distance <= 3, JSON.stringify(st(victim).stats));
  check('three accepted teleports are counted, and earn Teleport Master', st(tele).stats.teleports === 3 && st(tele).awards.includes('teleport-master'), JSON.stringify(st(tele)));
  check('the attacker scored 1 and earned the Free-for-All MVP', st(attacker).score === 1 && st(attacker).rank === 1 && st(attacker).awards.includes('mvp'), JSON.stringify(st(attacker)));
  if (pu) {
    check('the pickup is counted, and earns Collector', st(shield).stats.powerups === 1 && st(shield).awards.includes('collector'), JSON.stringify(st(shield)));
    if (blockedTried) check('the attack the shield stopped is counted, and earns Shield Master', st(shield).stats.blocked === 1 && st(shield).awards.includes('shield-master'), JSON.stringify(st(shield)));
    else console.log('SKIP  [2] no Protection Shield among the first power-ups: the shield statistic is covered by the pure rules');
  } else console.log('SKIP  [2] no power-ups on this server: the pickup and shield statistics are skipped');
  check('nobody is awarded twice for one award, and nobody holds more than three', (() => { const seen = new Map(); for (const s of rr.standings) { if (s.awards.length > 3) return false; for (const a of s.awards) { if (a !== 'mvp' && seen.has(a)) return false; seen.set(a, s.id); } } return true; })());
  check('the victim, with nothing, has no awards', st(victim).awards.length === 0);
  // The results carry the same numbers for a page that joins the room view later (a reconnect).
  const sess = victim.session, nm = victim.name;
  victim.close();
  await sleep(300);
  const back = await client(nm, { session: sess, url: shieldUrl });
  await waitFor(() => back.room?.round?.state === 'results', 3000);
  check('a reconnecting page sees the same results, statistics and awards', JSON.stringify(back.round()?.standings?.map((s) => [s.name, s.stats, s.awards])) === JSON.stringify(rr.standings.map((s) => [s.name, s.stats, s.awards])));
  for (const c of C) c.close();
  back.close();
}

head('3 host-ended and isolated rooms');
{
  const H = await room(3, { roundSeconds: 40 });
  await play(H);
  H[1].move(0, 0, 0);
  for (let i = 1; i <= 40; i++) { H[1].move(i * 0.8, 0, 0); await sleep(100); }
  const r = await H[0].req('round:end');
  check('the host ends the round early', r.ok && (await waitFor(() => H.every((c) => c.round()?.state === 'results'), 3000)));
  const rr = results(H);
  check('host-ended: standings and numbers are there, but no awards at all', rr.outcome === 'host-ended' && rr.standings.every((s) => s.awards.length === 0) && rr.standings.some((s) => s.stats.distance > 0), JSON.stringify(rr.standings.map((s) => [s.name, s.stats.distance, s.awards])));
  await H[0].req('room:end');
  for (const c of H) c.close();
  // Two rooms at once: their statistics and awards never mix.
  const A = await room(3, { roundSeconds: 20 });
  const B = await room(3, { roundSeconds: 20 });
  await Promise.all([play(A), play(B)]);
  A[1].move(0, 0, 0);
  for (let i = 1; i <= 140; i++) { A[1].move(i * 0.8, 0, 0); await sleep(100); }
  await waitFor(() => A.every((c) => c.round()?.state === 'results') && B.every((c) => c.round()?.state === 'results'), 30000);
  const ra = results(A), rb = results(B);
  check('room A: the runner has distance and the award; room B (nobody ran) has neither', ra.standings.some((s) => s.stats.distance >= AWARD_MIN.speedster && s.awards.includes('speedster')) && rb.standings.every((s) => s.stats.distance < 10 && s.awards.length === 0), JSON.stringify([ra.standings.map((s) => s.stats.distance), rb.standings.map((s) => s.stats.distance)]));
  // Rematch: statistics start from zero.
  await A[0].req('round:rematch');
  await waitFor(() => A.every((c) => c.round()?.id === 2 && c.round().state !== 'results'), 8000);
  await waitFor(() => A.every((c) => c.round()?.state === 'active'), 9000);
  await A[0].req('round:end');
  await waitFor(() => A.every((c) => c.round()?.state === 'results'), 4000);
  const r2 = results(A);
  check('a rematch starts with clean statistics and no awards', r2.id === 2 && r2.standings.every((s) => s.stats.distance < 5 && s.awards.length === 0), JSON.stringify({ id: r2.id, outcome: r2.outcome, rows: r2.standings.map((s) => [s.stats.distance, s.awards]) }));
  for (const c of [...A, ...B]) c.close();
}

if (protocolOnly) {
  console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} (protocol only)`);
  for (const c of clients) c.s.disconnect();
  process.exit(failed ? 1 : 0);
}

await import('./results-ui.mjs').then((m) => m.run({ check, head, waitFor, sleep, client, room, play, tag, cell, clients, base, serverUrl, shieldUrl, shots, quality, errors, ALIEN, ZOMBIE, wire }));

console.log(`\n${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'}`);
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
for (const c of clients) c.s.disconnect();
process.exit(failed || errors.length ? 1 : 0);
