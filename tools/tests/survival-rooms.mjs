// Real Survival rooms on a real Socket.IO server inside the test's own process (Phase 3.21.8; its own file since 3.21.9), so zombies can be put exactly
// where a check needs them and the world can be looked into. Used by weapons.mjs, weapon-upgrades.mjs, events.mjs and crates.mjs.
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io } from 'socket.io-client';
import { BOT_ID_BASE } from '../../shared/bots.ts';
import { DEFAULT_WEAPON, isWeaponId } from '../../shared/weapons.ts';
import { blockedStretch, lineClear, NAV, walkable } from '../../server/navigation.ts';
import { Lobby } from '../../server/rooms.ts';
import { BotManager } from '../../server/bots.ts';
import { SurvivalDirector } from '../../server/survival.ts';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(15); } };

/** Starts the server on `PORT` with this SURVIVAL tuning (`worldCfg.survival.tuning` may be replaced before the next match). */
export async function survivalRooms(PORT, tuning) {
  const http = createServer();
  const server = new Server(http);
  let nextId = 1;
  const worldCfg = { maxPowerups: 0, onlyKinds: [], flameRange: 4, bots: 0, botManager: BotManager, combat: {}, survival: { director: SurvivalDirector, tuning } };
  const lobby = new Lobby(server, { maxRooms: 24, cleanupMs: 60_000, reservationMs: 20_000, soloTesting: true, world: worldCfg, loadSurvival: async () => true, nextPlayerId: () => nextId++ });
  server.on('connection', (socket) => {
    const a = socket.handshake.auth;
    const conn = { socket, session: a.session, requested: a.name, look: null, looks: {}, weapon: isWeaponId(a.weapon) ? a.weapon : DEFAULT_WEAPON, resume: a.resume ?? null, member: null, tokens: 99, tokensAt: Date.now() };
    if (!lobby.attach(conn)) socket.emit('room:state', null);
    for (const [ev, fn] of [['room:create', 'create'], ['room:join', 'join'], ['room:ready', 'ready'], ['room:start', 'start'], ['room:weapon', 'weapon']]) socket.on(ev, (x, ack) => { conn.tokens = 99; lobby[fn](conn, x, ack); });
    socket.on('round:loaded', (id) => lobby.roundLoaded(conn, id));
    socket.on('round:end', (ack) => lobby.endRound(conn, ack));
    socket.on('round:rematch', (ack) => lobby.rematch(conn, ack));
    socket.on('room:end', (ack) => lobby.end(conn, ack));
    socket.on('game:pause', (p, ack) => lobby.pause(conn, p, ack));
    for (const [ev, fn] of [['player:move', 'move'], ['player:swing', 'swing'], ['powerup:collect', 'collect']]) socket.on(ev, (p) => { const m = conn.member; if (m?.room.world && m.player) m.room.world[fn](m.player, p); });
    socket.on('upgrade:pick', (p, ack) => ack(conn.member.room.world.pickUpgrade(conn.member.player, p)));
    socket.on('crate:open', (p, ack) => { const m = conn.member, w = m?.room.world; const r = w && m.player ? w.openCrate(m.player, p) : { ok: false, code: 'not-in-game' }; if (typeof ack === 'function') ack(r); });
    socket.on('disconnect', (r) => lobby.detach(conn, r));
  });
  await new Promise((r) => http.listen(PORT, '127.0.0.1', r));

  async function page(url, name, { session = name + '-session-' + Math.random().toString(36).slice(2), weapon, resume } = {}) {
    const s = io(url, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { name, session, ...(weapon ? { weapon } : {}), ...(resume ? { resume } : {}) } });
    const c = { s, name, session, room: null, init: null, hits: [], shots: [], swung: [], joined: [], health: [], pickups: [], crates: [], paused: [], up: null, sv: null, seq: 0, sw: 0 };
    s.on('room:state', (r) => { c.room = r; });
    s.on('world:init', (m) => { c.init = m; c.up = m.upgrades ?? null; c.sv = m.survival ?? null; if (c.room?.round) s.emit('round:loaded', c.room.round.id); });
    s.on('zombie:hit', (m) => c.hits.push({ m, t: performance.now() }));
    s.on('weapon:shot', (m) => c.shots.push({ m, t: performance.now() }));
    s.on('player:swung', (m) => c.swung.push(m));
    s.on('player:joined', (m) => c.joined.push(m));
    s.on('player:health', (m) => c.health.push(m));
    for (const e of ['spawned', 'taken', 'gone']) s.on(`powerup:${e}`, (m) => c.pickups.push([e, m]));
    for (const e of ['spawned', 'opening', 'opened', 'gone']) s.on(`crate:${e}`, (m) => c.crates.push([e, m, performance.now()]));
    s.on('world:paused', (m) => c.paused.push(m));
    s.on('upgrade:state', (m) => { c.up = m; });
    s.on('survival:state', (m) => { c.sv = m; });
    c.ask = (ev, ...a) => s.timeout(5000).emitWithAck(ev, ...a);
    c.move = (x, z, yaw = 0, y = 0.1) => { c.at = { x, z, yaw }; s.emit('player:move', [++c.seq, x, y, z, yaw, 0, 0, 0]); };
    c.swing = (reach = 99, yaw = c.at?.yaw ?? 0) => s.emit('player:swing', reach === null ? ++c.sw : yaw === null ? [++c.sw, reach] : [++c.sw, reach, yaw]);
    await new Promise((r) => s.once('room:state', r));
    return c;
  }
  const LOCAL = `http://127.0.0.1:${PORT}`;
  const roomOf = (c) => lobby.rooms.get(c.room.code);
  const worldOf = (c) => roomOf(c).world;
  const recOf = (c) => worldOf(c).players.get(c.room.you);
  /** Creates a Survival room with these pages in it (the first is the host), picks weapons, starts, waits for the zombies. */
  async function match(list) {
    const pages = [];
    for (const [name, weapon] of list) pages.push(Object.assign(await page(LOCAL, name), { want: weapon }));
    const [host] = pages;
    await host.ask('room:create', { mode: 'survival' });
    for (const c of pages.slice(1)) await c.ask('room:join', host.room.code);
    for (const c of pages) { if (c.want) await c.ask('room:weapon', c.want); await c.ask('room:ready', true); }
    await host.ask('room:start', { solo: pages.length === 1 });
    if (!(await waitFor(() => host.room?.round?.state === 'active' && pages.every((c) => c.init) && worldOf(host)?.bots.active > 0, 12_000))) throw new Error('the match did not start');
    freeze(host);
    return pages;
  }
  /** Zombies stand still from now on (held by the manager, as a boss's wind-up does); everyone is safe from swipes. */
  const freeze = (c) => { for (const b of worldOf(c).bots.bots) { b.holdUntil = Infinity; b.x = far.x; b.z = far.z; } for (const p of worldOf(c).players.values()) p.hurtUntil = Infinity; };
  /** Puts zombie `i` somewhere (everything else stays parked far away). */
  const put = (c, i, x, z, more = {}) => Object.assign(worldOf(c).bots.bots[i], { x, z, holdUntil: Infinity, ...more });
  const park = (c) => { for (const b of worldOf(c).bots.bots) { b.x = far.x; b.z = far.z; } };
  const id = (i) => BOT_ID_BASE + i;
  /** One attack; resolves with the hits it made: [zombie, damage]. */
  async function fire(c, reach, yaw, ms = 0) {
    const bots = worldOf(c).bots.bots, before = bots.map((b) => b.hp), n = c.shots.length, h = c.hits.length;
    recOf(c).swingDue = 0; recOf(c).swingAt = 0; // each check starts with a rested weapon
    c.swing(reach, yaw);
    await sleep(ms || 620);
    return { hits: c.hits.slice(h).map((x) => [x.m[0] - BOT_ID_BASE, before[x.m[0] - BOT_ID_BASE] - x.m[1]]), raw: c.hits.slice(h), shot: c.shots.slice(n)[0] };
  }

  // A stage: open ground 27 m long and a few metres wide along +z, a wall case, and a parking spot out of everyone's reach.
  let stage = null, far = null;
  for (let j = 0; j < 40000 && !stage; j++) {
    const x = NAV.minX + 20 + ((j * 7.31) % (NAV.maxX - NAV.minX - 40)), z = NAV.minZ + 20 + ((j * 3.77) % (NAV.maxZ - NAV.minZ - 60));
    let ok = true;
    for (let dx = -4; ok && dx <= 4; dx += 0.5) ok = lineClear(x + dx, z, x + dx, z + 26);
    if (ok) stage = { x, z };
  }
  for (let j = 0; j < 20000 && !far; j++) { const x = NAV.minX + ((j * 5.13) % (NAV.maxX - NAV.minX)), z = NAV.minZ + ((j * 9.7) % (NAV.maxZ - NAV.minZ)); if (walkable(x, z) && Math.hypot(x - stage.x, z - stage.z) > 70) far = { x, z }; }
  /** Two walkable spots `lo`–`hi` m apart with a solid between them (a blocked stretch of `min`–`max` m). */
  function across(lo, hi, min, max) {
    for (let j = 0; j < 400000; j++) {
      const x = NAV.minX + ((j * 1.37) % (NAV.maxX - NAV.minX)), z = NAV.minZ + ((j * 2.91) % (NAV.maxZ - NAV.minZ)), a = j * 0.7, d = lo + ((j * 0.31) % (hi - lo));
      const x2 = x + Math.sin(a) * d, z2 = z + Math.cos(a) * d;
      if (!walkable(x, z) || !walkable(x2, z2)) continue;
      const r = blockedStretch(x, z, x2, z2);
      if (r >= min && r <= max) return { ax: x, az: z, bx: x2, bz: z2, yaw: Math.atan2(x2 - x, z2 - z), d, r };
    }
    return null;
  }

  const close = () => { server.close(); http.close(); };
  return { worldCfg, page, LOCAL, roomOf, worldOf, recOf, match, freeze, put, park, id, fire, stage, far, across, close };
}
