/**
 * Aliens vs. Zombies multiplayer server: plain Node.js HTTP + Socket.IO, in-memory state only.
 *
 *   npm start                 serves dist/ and Socket.IO on one origin (PORT, default 3000)
 *   node server/index.ts --dev   Socket.IO only, on 127.0.0.1:MP_PORT (default 3001), behind
 *                                the Vite dev proxy (started for you by `npm run dev`)
 *
 * Rooms (Phase 3.14): players meet in isolated rooms (server/rooms.ts); each playing room runs its
 * own game world (server/world.ts) in this one process. Rounds (Phase 3.15): each playing room's
 * round controller (server/round.ts) runs its countdown, timer, results and rematches. Teams and
 * species abilities (Phase 3.16): team selection in the room, abilities in the world
 * (shared/abilities.ts holds their balance).
 *
 * Environment: PORT, HOST (default 0.0.0.0), MP_PORT (dev),
 * MAX_PLAYERS (connected pages on the whole server, default 64),
 * MAX_ROOMS (rooms open at once, default 32; each holds 2–16 players, set by its host),
 * ROOM_CLEANUP_MS (a room with nobody connected closes after this long, default 60000),
 * RESERVATION_MS (a dropped page keeps its place and scores this long, default 30000; tests shorten it),
 * SOLO_TESTING (1 = hosts may start alone, `?quickplay` works and the short test round lengths
 *   of shared/rounds.ts are accepted; on by default with --dev, 0 turns it off),
 * MAX_POWERUPS (power-ups lying in each room's town at once, default from shared/powerups.ts),
 * POWERUP_KINDS (testing: only these collectible kinds appear, e.g. "flame,mystery"; default all),
 * FLAME_RANGE (the Flame Blaster's tagging reach in m, for balancing; default from shared/powerups.ts),
 * DEV_BOTS (development and tests only, needs solo testing: this many zombie bots in every round's town, Phase 3.18.3A;
 *   default 0 = none, the normal game; at most BOT_TUNING.maxBots; above 16 is experimental). With bots on,
 *   GET /__bots reports every room's bots, their states and the simulation's timings (JSON, for the tests and benchmarks).
 * Snowball balance (Phase 3.10: range, speed, capacity, cooldowns) is in shared/snowballs.ts.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { Server } from 'socket.io';
import { lookToWire, parseLook } from '../shared/cosmetics.ts';
import { normalizeNickname } from '../shared/nickname.ts';
import { POWERUP_POINTS } from '../shared/powerup-points.ts';
import { COLLECTIBLES, FLAME_RANGE_MAX, POWERUPS, isCollectibleKind } from '../shared/powerups.ts';
import { parseResume, parseSession, type ClientToServerEvents, type ServerToClientEvents } from '../shared/protocol.ts';
import { BOT_ID_BASE, BOT_TUNING } from '../shared/bots.ts';
import { oneHitCombat, type CombatOverrides } from '../shared/combat.ts';
import { BOSS_GROUPS, SURVIVAL, ZOMBIE_KINDS, type BossGroup, type SurvivalOverrides } from '../shared/survival.ts';
import { isWaveEventId } from '../shared/events.ts';
import { CRATE_TUNING_FIELDS, isCrateReward, type CrateReply } from '../shared/crates.ts';
import { isUpgradeId, type PickReply, type UpgradeTestTuning } from '../shared/upgrades.ts';
import { DEFAULT_WEAPON, isWeaponId } from '../shared/weapons.ts';
import { Lobby, type Conn } from './rooms.ts';
import type { GameWorld, PlayerRecord, WorldConfig } from './world.ts';

const DEV = process.argv.includes('--dev');
const HOST = process.env.HOST ?? (DEV ? '127.0.0.1' : '0.0.0.0');
const PORT = Number(DEV ? (process.env.MP_PORT ?? 3001) : (process.env.PORT ?? 3000));
const MAX_PLAYERS = positive(process.env.MAX_PLAYERS, 64);
const MAX_ROOMS = positive(process.env.MAX_ROOMS, 32);
const ROOM_CLEANUP_MS = positive(process.env.ROOM_CLEANUP_MS, 60_000);
/** Development and tests: hosts may start alone, and pages may use `?quickplay`. */
// A production deployment (NODE_ENV=production) never offers the development and test aids, whatever else is set.
const PRODUCTION = process.env.NODE_ENV === 'production';
const SOLO_TESTING = PRODUCTION ? false : process.env.SOLO_TESTING ? process.env.SOLO_TESTING === '1' : DEV;
if (PRODUCTION && (process.env.SOLO_TESTING === '1' || Number(process.env.DEV_BOTS) > 0)) console.warn('[mp] NODE_ENV=production: SOLO_TESTING and DEV_BOTS are ignored');
/**
 * Browser origins allowed to connect (ALLOWED_ORIGINS, comma-separated, e.g. "https://magictown.vercel.app"). Empty = same origin only in
 * production (the server serves the page itself), any origin in development. Checked on every handshake, WebSocket included.
 */
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
/**
 * A page served by this very server is always same-origin (its Origin host equals the request's Host header). In production
 * with ALLOWED_ORIGINS empty that is the only thing allowed; in development an empty list means any origin.
 */
const originAllowed = (origin: string | undefined, host?: string): boolean => {
  if (!origin) return true; // non-browser clients send no Origin
  if (ALLOWED_ORIGINS.includes(origin.replace(/\/+$/, ''))) return true;
  try {
    if (host && new URL(origin).host === host) return true;
  } catch {
    return false;
  }
  return ALLOWED_ORIGINS.length === 0 && !PRODUCTION;
};
/** Development and tests: zombie bots per round (0 in the normal game; ignored unless solo testing is on). */
const DEV_BOTS = SOLO_TESTING ? Math.min(BOT_TUNING.maxBots, Math.max(0, Math.floor(Number(process.env.DEV_BOTS)) || 0)) : 0;
// The bots' code and navigation tables (about 10 MB) load only when bots are on, never in the normal game.
const botsCode = DEV_BOTS > 0 ? await import('./bots.ts') : null;
const navCode = DEV_BOTS > 0 ? await import('./navigation.ts') : null;
/**
 * Survival's balance can be overridden for tests (SURVIVAL_TUNING='{"intermissionMs":1500,"soloZombies":[2,2,2,2,2]}'), never in production.
 * `upgradeCards` (Phase 3.19.6) sets how many upgrade cards are offered (12: every upgrade still open, so a test can pick any), `startUpgrades`
 * (Phase 3.21.9) the levels every player starts a match with ({"echo-pulse":1}; those of another weapon are left out). `events` (Phase 3.21.10)
 * sets when wave events come: {"chance":0} for none, {"firstWave":1,"plan":{"1":"supply-drop"}} for these and no others. `crates` (Phase 3.21.11)
 * the same for the mystery crates: {"max":0} for none, {"firstWave":1,"firstMinMs":500,"firstMaxMs":500,"plan":["shield"]} for early ones with these rewards.
 */
function survivalTuning(): SurvivalOverrides & UpgradeTestTuning {
  if (PRODUCTION || !process.env.SURVIVAL_TUNING) return {};
  try {
    const raw = JSON.parse(process.env.SURVIVAL_TUNING) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    for (const [k, v] of Object.entries(raw)) {
      if (k === 'upgradeCards' && num(v)) { out[k] = v; continue; }
      if (k === 'startUpgrades' && v && typeof v === 'object') { out[k] = Object.fromEntries(Object.entries(v).filter(([id, l]) => isUpgradeId(id) && num(l))); continue; }
      if (!(k in SURVIVAL)) continue;
      if (k === 'zombieTypes') { // Phase 3.19.7: {"tank":{"health":100}}: numbers per known kind and field
        if (!v || typeof v !== 'object') continue;
        const types: Record<string, Record<string, number>> = {};
        for (const kind of ZOMBIE_KINDS) {
          const given = (v as Record<string, unknown>)[kind];
          if (!given || typeof given !== 'object') continue;
          types[kind] = {};
          for (const [f, n] of Object.entries(given)) if (f in SURVIVAL.zombieTypes[kind] && num(n)) types[kind][f] = n;
        }
        out[k] = types;
      } else if (k === 'endless') { // Phase 3.19.8: {"after":2,"healthPerWave":0.5}: known numeric fields only
        if (!v || typeof v !== 'object') continue;
        const e: Record<string, number> = {};
        for (const [f, n] of Object.entries(v)) if (f in SURVIVAL.endless && num(n)) e[f] = n;
        out[k] = e;
      } else if (k === 'boss') { // Phase 3.19.9: {"every":2,"slam":{"cooldownMs":3000}}: known numeric fields, per group
        if (!v || typeof v !== 'object') continue;
        const b: Record<string, unknown> = {};
        for (const [f, n] of Object.entries(v)) {
          if (!(f in SURVIVAL.boss)) continue;
          if ((BOSS_GROUPS as readonly string[]).includes(f)) {
            if (!n || typeof n !== 'object') continue;
            const group = SURVIVAL.boss[f as BossGroup] as Record<string, unknown>;
            const g: Record<string, number> = {};
            for (const [gf, gn] of Object.entries(n)) if (gf in group && typeof group[gf] === 'number' && num(gn)) g[gf] = gn;
            b[f] = g;
          } else if (num(n)) b[f] = n;
        }
        out[k] = b;
      } else if (k === 'events') {
        if (!v || typeof v !== 'object') continue;
        const { firstWave, chance, plan } = v as Record<string, unknown>;
        out[k] = {
          ...(num(firstWave) ? { firstWave } : {}), ...(num(chance) ? { chance } : {}),
          ...(plan && typeof plan === 'object' ? { plan: Object.fromEntries(Object.entries(plan).filter(([, id]) => isWaveEventId(id))) } : {}),
        };
      } else if (k === 'crates') {
        if (!v || typeof v !== 'object') continue;
        const given = v as Record<string, unknown>;
        out[k] = {
          ...Object.fromEntries(CRATE_TUNING_FIELDS.filter((f) => num(given[f])).map((f) => [f, given[f]])),
          ...(Array.isArray(given.plan) ? { plan: given.plan.filter(isCrateReward) } : {}),
        };
      } else if (k === 'waveMix') { // [[normal, runner, tank], ...] per wave
        if (Array.isArray(v) && v.length > 0 && v.every((m) => Array.isArray(m) && m.length <= 3 && m.every(num))) out[k] = v;
      } else if (num(v)) out[k] = v;
      else if (Array.isArray(v) && v.length > 0 && v.every(num)) out[k] = v; // the wave list
    }
    return out as SurvivalOverrides;
  } catch {
    console.warn('[mp] SURVIVAL_TUNING is not valid JSON: ignored');
    return {};
  }
}
/**
 * Health, damage and knockback can be overridden for tests (COMBAT_TUNING='{"species":{"alien":{"primaryDamage":50}}}', or '{"oneHit":true}' for
 * the one-hit game of the earlier phases), never in production. Numbers only; withCombat() drops anything else (shared/combat.ts).
 */
function combatTuning(): CombatOverrides {
  if (PRODUCTION || !process.env.COMBAT_TUNING) return {};
  try {
    const raw = JSON.parse(process.env.COMBAT_TUNING) as Record<string, unknown>;
    return raw && typeof raw === 'object' ? (raw.oneHit === true ? oneHitCombat() : (raw as CombatOverrides)) : {};
  } catch {
    console.warn('[mp] COMBAT_TUNING is not valid JSON: ignored');
    return {};
  }
}
const MAX_POWERUPS = Math.max(0, Math.min(POWERUP_POINTS.length, Math.floor(Number(process.env.MAX_POWERUPS ?? COLLECTIBLES.activeCount)) || 0));
/** Testing aid: limit the collectible kinds that appear (unknown names are ignored). */
const ONLY_KINDS = (process.env.POWERUP_KINDS ?? '').split(',').map((k) => k.trim()).filter(isCollectibleKind);
/** Flame Blaster reach (m): balancing knob, sent to clients so the visible flame matches. */
const FLAME_RANGE = Math.min(FLAME_RANGE_MAX, Math.max(POWERUPS.flame.nozzleAhead + 0.5, Number(process.env.FLAME_RANGE) || POWERUPS.flame.range));
/** Nickname, appearance, room place and scores are kept for a page that drops and reconnects within this window. */
const RESERVATION_MS = positive(process.env.RESERVATION_MS, 30_000);
const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));

if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
  console.error(`Invalid port "${DEV ? process.env.MP_PORT : process.env.PORT}"`);
  process.exit(1);
}

/** A positive whole number from the environment, or the default. */
function positive(value: string | undefined, fallback: number): number {
  const n = Math.floor(Number(value));
  return value !== undefined && value !== '' && Number.isFinite(n) && n > 0 ? n : fallback;
}

// --- Static files (production only) -----------------------------------------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.wasm']);
const gzipCache = new Map<string, { mtime: number; data: Buffer }>();

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = normalize(join(DIST, pathname));
  if (!file.startsWith(DIST + sep)) {
    res.writeHead(403).end();
    return;
  }
  let stat;
  try {
    stat = statSync(file);
    if (!stat.isFile()) throw new Error('not a file');
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }

  const ext = extname(file).toLowerCase();
  const etag = `W/"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  const headers: Record<string, string> = {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    // Vite's hashed bundles never change; everything else is revalidated (cheap 304s via ETag).
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end();
    return;
  }

  const gzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (gzip) {
    let cached = gzipCache.get(file);
    if (!cached || cached.mtime !== stat.mtimeMs) {
      cached = { mtime: stat.mtimeMs, data: gzipSync(await readFile(file), { level: 6 }) };
      gzipCache.set(file, cached);
    }
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': String(cached.data.length), Vary: 'Accept-Encoding' });
    res.end(req.method === 'HEAD' ? undefined : cached.data);
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': String(stat.size) });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const STARTED = Date.now();
const http = createServer((req, res) => {
  // Health check for the hosting platform and uptime monitors: cheap, no room or player details.
  if (req.url === '/health' || req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ ok: true, uptime: Math.round((Date.now() - STARTED) / 1000) }));
    return;
  }
  // Development and tests with bots on: what the bots are doing (never in the normal game).
  if (DEV_BOTS > 0 && req.url === '/__bots') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ configured: DEV_BOTS, rooms: lobby.botReport(), nav: navCode?.navStats }));
    return;
  }
  if (DEV) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Aliens vs. Zombies multiplayer server (dev): open the Vite URL instead.');
    return;
  }
  serveStatic(req, res).catch((err) => {
    console.error('[http]', err);
    if (!res.headersSent) res.writeHead(500).end();
    else res.destroy();
  });
});


// --- Multiplayer: connections, rooms and their worlds ----------------------------------------

const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, {
  path: '/socket.io',
  serveClient: false,
  // Cross-origin pages (the static frontend on another host): only the allowed origins, for polling (CORS) and WebSocket alike.
  cors: ALLOWED_ORIGINS.length ? { origin: ALLOWED_ORIGINS } : undefined,
  allowRequest: (req, callback) => {
    const ok = originAllowed(req.headers.origin, req.headers.host);
    callback(ok ? null : 'origin not allowed', ok);
  },
  // Detect vanished clients within ~15 s (defaults: 25 s + 20 s).
  pingInterval: 10_000,
  pingTimeout: 5_000,
  // Movement messages are ~60 bytes; reject anything absurd at the transport level.
  maxHttpBufferSize: 8 * 1024,
});

let nextId = 1;
/** Connected pages, by socket id. */
const conns = new Map<string, Conn>();
const worldConfig: WorldConfig = { maxPowerups: MAX_POWERUPS, onlyKinds: ONLY_KINDS, flameRange: FLAME_RANGE, bots: DEV_BOTS, botManager: botsCode?.BotManager, combat: combatTuning() };
/**
 * Survival (Phase 3.19.1) needs the bots' code and the navigation tables (about 10 MB). They are loaded the first time a Survival
 * game is about to start, not at startup: a server nobody plays Survival on never carries them. Memoised; false if loading failed.
 */
let survivalLoading: Promise<boolean> | null = null;
function loadSurvival(): Promise<boolean> {
  survivalLoading ??= (async () => {
    try {
      const [bots, survival] = await Promise.all([import('./bots.ts'), import('./survival.ts')]);
      worldConfig.botManager ??= bots.BotManager;
      worldConfig.survival = { director: survival.SurvivalDirector, tuning: survivalTuning() };
      return true;
    } catch (err) {
      console.error('[mp] Survival could not be loaded:', err);
      survivalLoading = null; // a later start may try again
      return false;
    }
  })();
  return survivalLoading;
}
const lobby = new Lobby(io, {
  maxRooms: MAX_ROOMS,
  cleanupMs: ROOM_CLEANUP_MS,
  reservationMs: RESERVATION_MS,
  soloTesting: SOLO_TESTING,
  world: worldConfig,
  loadSurvival,
  // Player ids stay below the bots' id range (BOT_ID_BASE and up), however long the server runs.
  nextPlayerId: () => {
    if (nextId >= BOT_ID_BASE) nextId = 1;
    while (lobby.idInUse(nextId)) nextId = nextId + 1 >= BOT_ID_BASE ? 1 : nextId + 1; // after a wrap: never an id a connected player holds
    return nextId++;
  },
});

// Nobody connects without an acceptable nickname (checked again on 'connection').
io.use((socket, next) => {
  const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
  if (!normalizeNickname(auth.name).ok) next(new Error('bad-name'));
  else if (conns.size >= MAX_PLAYERS) next(new Error('server-full'));
  else next();
});

io.on('connection', (socket) => {
  const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
  const session = parseSession(auth.session);
  const nick = normalizeNickname(auth.name);
  if (!nick.ok) {
    socket.disconnect(true);
    return;
  }

  // Same page reconnecting before its old connection timed out: drop the stale one now, so
  // nobody sees a frozen duplicate (its room place is kept for this new connection).
  if (session) {
    for (const c of conns.values()) if (c.session === session) c.socket.disconnect(true);
  }

  // Appearance (Phase 3.8): what the page sends (validated against the registry); a returning page
  // that sends nothing valid keeps its previous one; anyone else is the default alien.
  const sentLook = parseLook(auth.look);
  if (auth.look !== undefined && !sentLook) console.warn(`[mp] invalid appearance from ${socket.handshake.address}; using the previous or the default one`);
  // Saved looks per species (Phase 3.16): each must be valid and of its own species, else it is ignored.
  const looks: Conn['looks'] = {};
  if (Array.isArray(auth.looks) && auth.looks.length === 2) {
    (['alien', 'zombie'] as const).forEach((species, i) => {
      const l = parseLook((auth.looks as unknown[])[i]);
      if (l && l.species === species) looks[species] = lookToWire(l);
    });
  }
  const conn: Conn = {
    socket, session, requested: nick.name, weapon: isWeaponId(auth.weapon) ? auth.weapon : DEFAULT_WEAPON, look: sentLook ? lookToWire(sentLook) : null, looks, resume: parseResume(auth.resume),
    member: null, tokens: 12, tokensAt: Date.now(),
  };
  conns.set(socket.id, conn);
  console.log(`[mp] + ${nick.name} from ${socket.handshake.address}, ${conns.size} connected`);

  // Back within the reconnect window: same room (and game, if it is running). Otherwise the page
  // starts in no room, or (development) goes straight into a quick-play game.
  if (!lobby.attach(conn)) {
    if (auth.quick !== undefined) lobby.quick(conn, auth.quick);
    else socket.emit('room:state', null);
  }

  // Rooms (Phase 3.14).
  socket.on('room:create', (settings, ack) => lobby.create(conn, settings, ack));
  socket.on('room:join', (code, ack) => lobby.join(conn, code, ack));
  socket.on('room:leave', (ack) => lobby.leave(conn, ack));
  socket.on('room:ready', (ready, ack) => lobby.ready(conn, ready, ack));
  socket.on('room:settings', (settings, ack) => lobby.settings(conn, settings, ack));
  socket.on('room:start', (options, ack) => lobby.start(conn, options, ack));
  socket.on('room:end', (ack) => lobby.end(conn, ack));
  // Rounds (Phase 3.15).
  socket.on('round:loaded', (id) => lobby.roundLoaded(conn, id));
  socket.on('round:end', (ack) => lobby.endRound(conn, ack));
  socket.on('round:rematch', (ack) => lobby.rematch(conn, ack));
  // Teams (Phase 3.16).
  socket.on('room:team', (choice, ack) => lobby.team(conn, choice, ack));
  socket.on('room:balance', (ack) => lobby.balance(conn, ack));
  // Survival weapons (Phase 3.21.8).
  socket.on('room:weapon', (weapon, ack) => lobby.weapon(conn, weapon, ack));

  // Gameplay: only for a player in their own room's running world. Anything else is ignored, so a
  // message can never act on another room.
  const game = (handler: (world: GameWorld, rec: PlayerRecord, payload: unknown) => void) => (payload: unknown) => {
    const m = conn.member;
    const world = m?.room.world;
    if (!world || !m.player) return;
    try {
      handler(world, m.player, payload);
    } catch (err) {
      console.warn(`[mp] bad message from #${m.id}:`, err);
    }
  };
  socket.on('player:move', game((w, r, p) => w.move(r, p)));
  socket.on('player:swing', game((w, r, p) => w.swing(r, p)));
  socket.on('powerup:collect', game((w, r, p) => w.collect(r, p)));
  socket.on('snowman:hit', game((w, r, p) => w.snowmanHit(r, p)));
  socket.on('snowball:refill', game((w, r, p) => w.refill(r, p)));
  socket.on('snowball:throw', game((w, r, p) => w.throwSnowball(r, p)));
  socket.on('ability:special', game((w, r, p) => w.special(r, p)));
  // Solo Survival pause (Phase 3.20.1): the room and the world decide whether this page may pause.
  socket.on('game:pause', (paused, ack) => lobby.pause(conn, paused, ack));
  // Survival between-wave upgrades (Phase 3.19.6): only for a player in their own room's running world; the world decides.
  socket.on('upgrade:pick', (payload, ack) => {
    const answer = (reply: PickReply) => { if (typeof ack === 'function') ack(reply); };
    const m = conn.member;
    const world = m?.room.world;
    if (!world || !m.player) return answer({ ok: false, code: 'not-in-game' });
    try {
      answer(world.pickUpgrade(m.player, payload));
    } catch (err) {
      console.warn(`[mp] bad upgrade pick from #${m.id}:`, err);
      answer({ ok: false, code: 'bad-request' });
    }
  });

  // Survival's mystery crates (Phase 3.21.11): the world checks the distance and decides what is inside.
  socket.on('crate:open', (payload, ack) => {
    const answer = (reply: CrateReply) => { if (typeof ack === 'function') ack(reply); };
    const m = conn.member;
    const world = m?.room.world;
    if (!world || !m.player) return answer({ ok: false, code: 'not-in-game' });
    try {
      answer(world.openCrate(m.player, payload));
    } catch (err) {
      console.warn(`[mp] bad crate request from #${m.id}:`, err);
      answer({ ok: false, code: 'bad-request' });
    }
  });

  // Appearance changes (Phase 3.8): validated against the registry (anything unknown, malformed or
  // oversized is ignored), then shown in the room's lobby and relayed in its game (rate-limited).
  socket.on('player:look', (payload) => {
    try {
      const look = parseLook(payload);
      if (!look) {
        console.warn(`[mp] ignored an invalid appearance from ${conn.requested}`);
        return;
      }
      lobby.look(conn, lookToWire(look));
    } catch (err) {
      console.warn(`[mp] bad message from ${conn.requested}:`, err);
    }
  });

  socket.on('disconnect', (reason) => {
    if (conns.get(socket.id) !== conn) return;
    conns.delete(socket.id);
    lobby.detach(conn, reason);
    console.log(`[mp] - ${conn.requested} (${reason}), ${conns.size} connected`);
  });
});

// --- Start ------------------------------------------------------------------

if (!DEV && !existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ not found: run "npm run build" first.');
  process.exit(1);
}

http.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use (set ${DEV ? 'MP_PORT' : 'PORT'} to change it).` : err);
  process.exit(1);
});

http.listen(PORT, HOST, () => {
  if (FLAME_RANGE !== POWERUPS.flame.range) console.log(`[mp] Flame Blaster range ${FLAME_RANGE} m (FLAME_RANGE)`);
  if (DEV_BOTS > 0) console.log(`[mp] development: ${DEV_BOTS} zombie bots in every round`);
  console.log(`[mp] up to ${MAX_ROOMS} rooms, ${MAX_PLAYERS} players; empty rooms close after ${ROOM_CLEANUP_MS / 1000} s; solo testing ${SOLO_TESTING ? 'on' : 'off'}`);
  if (DEV) {
    console.log(`[mp] multiplayer server (dev) on http://${HOST}:${PORT}/socket.io`);
    return;
  }
  console.log(`[mp] origins: ${ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS.join(', ') : (PRODUCTION ? 'same origin only (set ALLOWED_ORIGINS when the page is hosted elsewhere)' : 'any (development)')}`);
  console.log(`Aliens vs. Zombies on http://localhost:${PORT}/`);
  if (HOST === '0.0.0.0' || HOST === '::') {
    for (const list of Object.values(networkInterfaces())) {
      for (const a of list ?? []) {
        if (a.family === 'IPv4' && !a.internal) console.log(`  LAN: http://${a.address}:${PORT}/`);
      }
    }
  }
});

// A public server keeps running through a stray error (every room is somebody's game); it is logged for the hosting platform's logs.
process.on('uncaughtException', (err) => console.error('[mp] uncaught exception:', err));
process.on('unhandledRejection', (err) => console.error('[mp] unhandled rejection:', err));

function shutdown(): void {
  io.close();
  http.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
