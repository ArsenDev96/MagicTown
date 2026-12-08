/**
 * Aliens vs. Zombies multiplayer server: plain Node.js HTTP + Socket.IO, in-memory state only.
 *
 *   npm start                 serves dist/ and Socket.IO on one origin (PORT, default 3000)
 *   node server/index.ts --dev   Socket.IO only, on 127.0.0.1:MP_PORT (default 3001), behind
 *                                the Vite dev proxy (started for you by `npm run dev`)
 *
 * Environment: PORT, HOST (default 0.0.0.0), MP_PORT (dev), MAX_PLAYERS (default 32),
 * MAX_POWERUPS (power-ups lying in the town at once, default from shared/powerups.ts),
 * POWERUP_KINDS (testing: only these collectible kinds appear, e.g. "flame,mystery"; default all),
 * FLAME_RANGE (the Flame Blaster's tagging reach in m, for balancing; default from shared/powerups.ts).
 * Snowball balance (Phase 3.10: range, speed, capacity, cooldowns) is in shared/snowballs.ts.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { Server, type Socket } from 'socket.io';
import { RESPAWN_POINTS } from '../shared/respawn-points.ts';
import { DEFAULT_LOOK, LOOK_MIN_INTERVAL_MS, lookToWire, parseLook, type LookWire } from '../shared/cosmetics.ts';
import { nicknameKey, normalizeNickname, withSuffix } from '../shared/nickname.ts';
import { POWERUP_POINTS } from '../shared/powerup-points.ts';
import {
  ABILITY_INDEX,
  ABILITY_KINDS,
  COLLECTIBLES,
  COLLECTIBLE_KINDS,
  FLAME_RANGE_MAX,
  POWERUPS,
  flameFront,
  isCollectibleKind,
  parseCollect,
  type AbilityKind,
  type AbilityTimes,
  type CollectibleKind,
} from '../shared/powerups.ts';
import {
  MAX_MOVES_PER_SECOND,
  RESPAWN_MS,
  SPAWN_PROTECTION_MS,
  SWING_IMPACT_MS,
  TAG_HALF_ANGLE,
  TAG_RANGE,
  MOVE_BURST,
  SPAWN_POINTS,
  SWING_MIN_INTERVAL_MS,
  parseMove,
  parseResume,
  parseSession,
  parseSwing,
  wrapAngle,
  type ClientToServerEvents,
  type CollectibleMessage,
  type KnockoutMessage,
  type LookMessage,
  type MovedMessage,
  type PlayerId,
  type PlayerInfo,
  type RefilledMessage,
  type RespawnMessage,
  type ServerToClientEvents,
  type SnowHitMessage,
  type ThrownMessage,
  type SwungMessage,
  type SnowmanMessage,
  type TakenMessage,
} from '../shared/protocol.ts';
import { SNOWMAN, SNOWMAN_CYCLE_MS, SNOWMAN_SPOTS, parseSnowmanId } from '../shared/snowmen.ts';
import { SNOWBALL_POINTS } from '../shared/snowball-points.ts';
import { SNOWBALLS, SNOWBALL_MAX_FLIGHT_S, parseSupplyId, parseThrow, snowballHeight, snowballSweep } from '../shared/snowballs.ts';

const DEV = process.argv.includes('--dev');
const HOST = process.env.HOST ?? (DEV ? '127.0.0.1' : '0.0.0.0');
const PORT = Number(DEV ? (process.env.MP_PORT ?? 3001) : (process.env.PORT ?? 3000));
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS ?? 32);
const MAX_POWERUPS = Math.max(0, Math.min(POWERUP_POINTS.length, Math.floor(Number(process.env.MAX_POWERUPS ?? COLLECTIBLES.activeCount)) || 0));
/** Testing aid: limit the collectible kinds that appear (unknown names are ignored). */
const ONLY_KINDS = (process.env.POWERUP_KINDS ?? '').split(',').map((k) => k.trim()).filter(isCollectibleKind);
/** Flame Blaster reach (m): balancing knob, sent to clients so the visible flame matches. */
const FLAME_RANGE = Math.min(FLAME_RANGE_MAX, Math.max(POWERUPS.flame.nozzleAhead + 0.5, Number(process.env.FLAME_RANGE) || POWERUPS.flame.range));
const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));

if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
  console.error(`Invalid port "${DEV ? process.env.MP_PORT : process.env.PORT}"`);
  process.exit(1);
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

const http = createServer((req, res) => {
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

// --- Multiplayer state ----------------------------------------------------------

interface PlayerRecord {
  info: PlayerInfo;
  /** The nickname this page asked for (normalised); `info.name` may carry a suffix ("Anna 2"). */
  requested: string;
  session: string | null;
  socket: Socket<ClientToServerEvents, ServerToClientEvents>;
  tokens: number;
  tokensAt: number;
  dropped: number;
  /** When the last swing was accepted (ms). */
  swingAt: number;
  /** Knockout game: when a knocked-out player respawns (ms, 0 = in play) and protection end (ms). */
  respawnAt: number;
  protectUntil: number;
  respawnTimer: ReturnType<typeof setTimeout> | undefined;
  /** Power-ups (Phase 3.5): when each ability ends (ms; [speed, jump, shield, flame]; 0 = not active). */
  abilityUntil: AbilityTimes;
  /**
   * Flame Blaster flame (Phase 3.6.1): when the current flame started growing and when it goes
   * out (ms), the latest click's wall reach (m), whether that click already tagged, and the
   * timer that checks it.
   */
  flameFrom: number;
  flameUntil: number;
  flameReach: number;
  flameTagged: boolean;
  flameTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Appearance changes (Phase 3.8): when the last one was relayed (ms), the newest change waiting
   * for the rate limit (validated), and the timer that relays it.
   */
  lookAt: number;
  lookPending: LookWire | null;
  lookTimer: ReturnType<typeof setTimeout> | undefined;
  /** Snowballs (Phase 3.10; the count itself is `info.snow`): last throw counter seen, when the last throw and refill were accepted (ms). */
  throwSeq: number;
  throwAt: number;
  refillAt: number;
}

/** What a page keeps when it drops and reconnects (or refreshes) within RESERVATION_MS. */
interface Reservation {
  /** Final nickname (held for this page: nobody else can take it meanwhile) and what was asked for. */
  name: string;
  requested: string;
  /** Appearance (Phase 3.8), used if the returning page doesn't send a valid one. */
  look: LookWire;
  ko: number;
  out: number;
  /** Still knocked out until then (ms; 0 = was in play). */
  respawnAt: number;
  /** Ability end times (ms): they keep running while away, so a reconnect never extends them. */
  abilityUntil: AbilityTimes;
  /** Snowballs carried (Phase 3.10): kept, like the scores. */
  snow: number;
}

/** Nickname, appearance and scores kept for a page that drops and reconnects within this window. */
const RESERVATION_MS = 30_000;
const players = new Map<PlayerId, PlayerRecord>();
const reservations = new Map<string, Reservation & { until: number }>();
let nextId = 1;

/** Nicknames in use (comparison keys): connected players and pages that may still come back. */
function takenNames(): Set<string> {
  const now = Date.now();
  const taken = new Set<string>();
  for (const p of players.values()) taken.add(nicknameKey(p.info.name));
  for (const [key, r] of reservations) {
    if (r.until < now) reservations.delete(key);
    else taken.add(nicknameKey(r.name));
  }
  return taken;
}

/** The requested nickname, or with the lowest free suffix ("Anna 2", "Anna 3", …) if taken. */
function pickName(requested: string): string {
  const taken = takenNames();
  if (!taken.has(nicknameKey(requested))) return requested;
  let n = 2;
  while (taken.has(nicknameKey(withSuffix(requested, n)))) n++;
  return withSuffix(requested, n);
}

/**
 * Relays a player's newest appearance change to everyone else (Phase 3.8), unless it's what they
 * already wear. Called at most once per LOOK_MIN_INTERVAL_MS per player (see 'player:look').
 */
function applyLook(rec: PlayerRecord): void {
  rec.lookTimer = undefined;
  const look = rec.lookPending;
  rec.lookPending = null;
  if (!look || players.get(rec.info.id) !== rec) return;
  if (look.every((v, i) => v === rec.info.look[i])) return;
  rec.info.look = look;
  rec.lookAt = Date.now();
  const msg: LookMessage = [rec.info.id, look];
  rec.socket.broadcast.emit('player:look', msg);
}

function pickSpawn(): { x: number; z: number; yaw: number } {
  // First spawn point with nobody standing on it (by last known position).
  for (const s of SPAWN_POINTS) {
    let free = true;
    for (const p of players.values()) {
      if (Math.hypot(p.info.x - s.x, p.info.z - s.z) < 1.2) { free = false; break; }
    }
    if (free) return s;
  }
  return SPAWN_POINTS[(nextId - 1) % SPAWN_POINTS.length];
}

// --- Knockout game (Phase 3.1): the server decides tags, scores and respawns ---------

/** The record as sent to clients, with the countdowns as "ms from now". */
function wire(rec: PlayerRecord, now = Date.now()): PlayerInfo {
  rec.info.down = rec.respawnAt > 0 ? Math.max(1, rec.respawnAt - now) : 0;
  rec.info.protect = Math.max(0, rec.protectUntil - now);
  const a = rec.info.abilities;
  for (let i = 0; i < a.length; i++) a[i] = Math.max(0, rec.abilityUntil[i] - now);
  return rec.info;
}

/** Ends all of a player's power-up abilities (tagged, or respawning). Clients do the same. */
function clearAbilities(rec: PlayerRecord): void {
  rec.abilityUntil.fill(0);
}

type SpawnSpot = (typeof RESPAWN_POINTS)[number];

/** A random respawn spot with nobody in play within 6 m (any spot if all are busy). */
function pickRespawn(self: PlayerRecord): SpawnSpot {
  const clear = RESPAWN_POINTS.filter((s) => {
    for (const p of players.values()) {
      if (p !== self && p.respawnAt === 0 && Math.hypot(p.info.x - s.x, p.info.z - s.z) < 6) return false;
    }
    return true;
  });
  const list = clear.length ? clear : RESPAWN_POINTS;
  return list[Math.floor(Math.random() * list.length)];
}

/** Puts a knocked-out player back in play at a random spot, with spawn protection. */
function respawn(rec: PlayerRecord): void {
  clearTimeout(rec.respawnTimer);
  if (players.get(rec.info.id) !== rec) return;
  const s = pickRespawn(rec);
  const info = rec.info;
  rec.respawnAt = 0;
  rec.protectUntil = Date.now() + SPAWN_PROTECTION_MS;
  clearAbilities(rec); // already cleared by the tag; abilities never carry over a respawn
  info.x = s.x; info.y = s.y; info.z = s.z; info.yaw = s.yaw; info.vx = 0; info.vz = 0; info.vy = 0;
  const msg: RespawnMessage = [info.id, s.x, s.y, s.z, s.yaw, SPAWN_PROTECTION_MS];
  io.emit('player:respawn', msg);
}

function scheduleRespawn(rec: PlayerRecord): void {
  clearTimeout(rec.respawnTimer);
  rec.respawnTimer = setTimeout(() => respawn(rec), Math.max(0, rec.respawnAt - Date.now()));
}

/**
 * Runs at the swing's impact moment: tags the nearest other player in play, unprotected,
 * within TAG_RANGE and inside the cone in front of the swinger (by the latest reported
 * positions). One tag per swing.
 */
function resolveSwing(rec: PlayerRecord): void {
  if (players.get(rec.info.id) !== rec || rec.respawnAt > 0) return;
  const now = Date.now();
  const a = rec.info;
  const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
  const minDot = Math.cos(TAG_HALF_ANGLE);
  let best: PlayerRecord | null = null;
  let bestD = TAG_RANGE;
  for (const p of players.values()) {
    if (p === rec || !taggable(p, now)) continue;
    const dx = p.info.x - a.x, dz = p.info.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d > bestD || Math.abs(p.info.y - a.y) > 1.2) continue;
    if (d > 0.3 && (dx * fx + dz * fz) / d < minDot) continue; // behind or beside the swinger
    best = p;
    bestD = d;
  }
  if (best) knockout(rec, best, now);
}

/** In play and unprotected: spawn protection and the Protection Shield power-up each save you. */
function taggable(p: PlayerRecord, now: number): boolean {
  return p.respawnAt === 0 && p.protectUntil <= now && p.abilityUntil[SHIELD] <= now;
}

/**
 * Flame Blaster (Phase 3.6.1): a click starts or continues the flame. A new flame grows from the
 * nozzle like the visible one; clicking during a flame keeps it at its length. Each click can tag
 * one player.
 */
function startFlame(rec: PlayerRecord, reach: number, now: number): void {
  if (now > rec.flameUntil) rec.flameFrom = now;
  rec.flameUntil = now + POWERUPS.flame.puffMs;
  // Without a reach (not sent) assume nothing in the way; never beyond the flame's range.
  rec.flameReach = Math.min(FLAME_RANGE, reach < 0 ? FLAME_RANGE : reach);
  rec.flameTagged = false;
  if (!rec.flameTimer) rec.flameTimer = setTimeout(flameTick, POWERUPS.flame.tickMs, rec);
}

/** Checks a burning flame for a tag; reschedules itself until the flame goes out. */
function flameTick(rec: PlayerRecord): void {
  rec.flameTimer = undefined;
  const now = Date.now();
  // Gone, knocked out, out of Flame Blaster time, or the flame went out: stop checking.
  if (players.get(rec.info.id) !== rec || rec.respawnAt > 0 || rec.abilityUntil[FLAME] <= now || now > rec.flameUntil) return;
  if (!rec.flameTagged) {
    const best = flameTarget(rec, Math.min(rec.flameReach, flameFront(now - rec.flameFrom, FLAME_RANGE)), now);
    if (best) {
      rec.flameTagged = true; // this click has scored; the next click can tag again
      knockout(rec, best, now);
    }
  }
  rec.flameTimer = setTimeout(flameTick, POWERUPS.flame.tickMs, rec);
}

/**
 * The nearest taggable player inside the flame: ahead of the player (centre to centre at most
 * `reach`, along the flame's axis), within the flame's widening half-width of the axis, and at
 * about the same height. Uses the latest reported positions, like the axe.
 */
function flameTarget(rec: PlayerRecord, reach: number, now: number): PlayerRecord | null {
  const f = POWERUPS.flame;
  const a = rec.info;
  const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
  // The character's +x (the side the gadget is held on); the flame's axis is offset by nozzleSide.
  const sx = Math.cos(a.yaw), sz = -Math.sin(a.yaw);
  let best: PlayerRecord | null = null;
  let bestD = Infinity;
  for (const p of players.values()) {
    if (p === rec || !taggable(p, now)) continue;
    const dx = p.info.x - a.x, dz = p.info.z - a.z;
    const ahead = dx * fx + dz * fz;
    if (ahead <= 0 || ahead > reach || Math.abs(p.info.y - a.y) > f.maxRise) continue;
    const side = Math.abs(dx * sx + dz * sz - f.nozzleSide);
    if (side > f.halfWidth + f.widen * ahead || ahead >= bestD) continue;
    best = p;
    bestD = ahead;
  }
  return best;
}

/** `by` tagged `victim`: scores, the three-second respawn and the knockout message (axe and flame alike). */
function knockout(rec: PlayerRecord, best: PlayerRecord, now: number): void {
  const a = rec.info;
  const v = best.info;
  a.ko++;
  v.out++;
  v.vx = 0; v.vz = 0; v.vy = 0;
  v.snow = 0; // a knockout empties the snowball pockets (clients do the same on player:ko)
  best.respawnAt = now + RESPAWN_MS;
  best.protectUntil = 0;
  clearAbilities(best);
  scheduleRespawn(best);
  const msg: KnockoutMessage = [v.id, a.id, a.ko, v.out, RESPAWN_MS];
  io.emit('player:ko', msg);
  console.log('[mp] ' + a.name + ' tagged ' + v.name + ' (' + a.ko + ' knockouts / ' + v.out + ' times out)');
}

// --- Power-ups (Phase 3.5): the server places them, accepts pickups and keeps the ability timers ---

const SHIELD = ABILITY_INDEX.shield;
const FLAME = ABILITY_INDEX.flame;

interface Collectible {
  id: number;
  kind: CollectibleKind;
  /** Index into POWERUP_POINTS. */
  spot: number;
}

const collectibles = new Map<number, Collectible>();

// --- Snowmen (Phase 3.9.5): when each one was knocked over (Date.now()); decoration only, no score.
const snowmanFell = new Map<number, number>();

/** Snowmen still collapsing, lying in a pile or rebuilding, as [id, ms since they fell]. */
function activeSnowmen(now: number): SnowmanMessage[] {
  const out: SnowmanMessage[] = [];
  for (const [id, at] of snowmanFell) {
    if (now - at < SNOWMAN_CYCLE_MS) out.push([id, now - at]);
    else snowmanFell.delete(id);
  }
  return out;
}
let nextCollectibleId = 1;

function collectibleMessage(c: Collectible): CollectibleMessage {
  const s = POWERUP_POINTS[c.spot];
  return [c.id, c.kind, s.x, s.y, s.z];
}

function pickKind(): CollectibleKind {
  const w = COLLECTIBLES.weights;
  let total = 0;
  const kinds = ONLY_KINDS.length ? ONLY_KINDS : COLLECTIBLE_KINDS;
  for (const k of kinds) total += Math.max(0, w[k]);
  let r = Math.random() * total;
  for (const k of kinds) {
    r -= Math.max(0, w[k]);
    if (r < 0) return k;
  }
  return 'mystery';
}

/**
 * A random free spot (never one holding a power-up, and not `avoid`, the spot just emptied, unless
 * nothing else is free). Preferred: away from other power-ups and from players in play; then
 * just away from players; then anywhere free.
 */
function pickSpot(avoid: number): number | null {
  const used = new Set<number>();
  for (const c of collectibles.values()) used.add(c.spot);
  const quality = (i: number): number => {
    const s = POWERUP_POINTS[i];
    for (const p of players.values()) {
      if (p.respawnAt === 0 && Math.hypot(p.info.x - s.x, p.info.z - s.z) < COLLECTIBLES.playerClearance) return 0;
    }
    for (const c of collectibles.values()) {
      const o = POWERUP_POINTS[c.spot];
      if (Math.hypot(o.x - s.x, o.z - s.z) < COLLECTIBLES.minSpacing) return 1;
    }
    return 2;
  };
  const free: number[] = [];
  for (let i = 0; i < POWERUP_POINTS.length; i++) if (!used.has(i) && i !== avoid) free.push(i);
  if (free.length === 0) return avoid >= 0 && !used.has(avoid) ? avoid : null;
  const scored = free.map((i) => [i, quality(i)] as const);
  for (const level of [2, 1, 0]) {
    const list = scored.filter(([, q]) => q >= level);
    if (list.length) return list[Math.floor(Math.random() * list.length)][0];
  }
  return null;
}

function spawnCollectible(avoid = -1): void {
  if (collectibles.size >= MAX_POWERUPS) return;
  const spot = pickSpot(avoid);
  if (spot === null) return;
  const c: Collectible = { id: nextCollectibleId++, kind: pickKind(), spot };
  collectibles.set(c.id, c);
  io.emit('powerup:spawned', collectibleMessage(c));
}

/** A replacement appears after a random delay (COLLECTIBLES.respawnMinMs–respawnMaxMs). */
function scheduleCollectible(emptied: number): void {
  const { respawnMinMs: min, respawnMaxMs: max } = COLLECTIBLES;
  setTimeout(() => spawnCollectible(emptied), min + Math.random() * (max - min));
}

/** Can this player touch the power-up at `s`, judging by its last reported position? */
function canReach(info: PlayerInfo, s: (typeof POWERUP_POINTS)[number]): boolean {
  const dy = info.y - s.y;
  return Math.hypot(info.x - s.x, info.z - s.z) <= COLLECTIBLES.serverReach && dy >= -COLLECTIBLES.serverBelow && dy <= COLLECTIBLES.serverAbove;
}

// --- Snowballs (Phase 3.10): the server flies every snowball and decides hits ---------------

/** A snowball in flight. Its path: from the thrower's feet (ox, oy, oz) offset to the throwing hand, along (dx, dz). */
interface Flight {
  id: number;
  owner: PlayerRecord;
  seq: number;
  ox: number; oy: number; oz: number;
  yaw: number;
  /** Start of the path line (the hand's side offset applied) and its direction (unit). */
  bx: number; bz: number;
  dx: number; dz: number;
  /** Metres along the path where it ends (wall or ground, as the thrower's page measured it; at most the range). */
  stop: number;
  /** When the throw arrived and when the snowball leaves the hand (ms). */
  thrownAt: number;
  releaseAt: number;
  /** Metres along the path already checked for hits. */
  s: number;
}

const flights = new Map<number, Flight>();
let nextFlightId = 1;
let flightTimer: ReturnType<typeof setInterval> | undefined;

function thrownMessage(f: Flight, now: number): ThrownMessage {
  return [f.id, f.owner.info.id, f.seq, f.ox, f.oy, f.oz, f.yaw, f.stop, f.owner.info.snow ?? 0, now - f.thrownAt];
}

/**
 * The first taggable player (not the thrower) the snowball meets between `s0` and `s1` metres
 * along its path: its centre within hitRadius of the path (horizontally) and the snowball at body
 * height there. Swept, so a fast snowball never skips anyone between two ticks. Latest reported
 * positions, like the axe and the flame.
 */
function flightTarget(f: Flight, s0: number, s1: number, now: number): { p: PlayerRecord; s: number } | null {
  let best: PlayerRecord | null = null;
  let bestS = Infinity;
  const handY = f.oy + SNOWBALLS.handUp;
  for (const p of players.values()) {
    if (p === f.owner || !taggable(p, now) || p.info.seq < 0) continue;
    const s = snowballSweep(f.bx, f.bz, f.dx, f.dz, handY, s0, s1, p.info.x, p.info.y, p.info.z);
    if (s < 0 || s >= bestS) continue;
    best = p;
    bestS = s;
  }
  return best ? { p: best, s: bestS } : null;
}

/** Advances every snowball to now: hits end it (one knockout per snowball), the end of its path removes it. */
function flightTick(): void {
  const now = Date.now();
  for (const f of flights.values()) {
    if (players.get(f.owner.info.id) !== f.owner) { flights.delete(f.id); continue; } // thrower left: no one to score
    if (now < f.releaseAt) continue;
    const s1 = Math.min(f.stop, SNOWBALLS.handAhead + (SNOWBALLS.speed * (now - f.releaseAt)) / 1000);
    const hit = flightTarget(f, f.s, s1, now);
    if (hit) {
      flights.delete(f.id); // synchronous: never scores twice
      const x = f.bx + f.dx * hit.s, z = f.bz + f.dz * hit.s;
      const msg: SnowHitMessage = [f.id, hit.p.info.id, x, f.oy + SNOWBALLS.handUp + snowballHeight(hit.s), z];
      io.emit('snowball:hit', msg);
      knockout(f.owner, hit.p, now);
      continue;
    }
    f.s = s1;
    if (s1 >= f.stop || now - f.releaseAt > SNOWBALL_MAX_FLIGHT_S * 1000 + 100) flights.delete(f.id);
  }
  if (flights.size === 0) {
    clearInterval(flightTimer);
    flightTimer = undefined;
  }
}

function launch(rec: PlayerRecord, seq: number, yaw: number, stop: number, now: number): Flight {
  const a = rec.info;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  // The character's +x is (cos yaw, -sin yaw); the throwing hand is on its right (handSide < 0).
  const f: Flight = {
    id: nextFlightId++, owner: rec, seq, ox: a.x, oy: a.y, oz: a.z, yaw,
    bx: a.x + Math.cos(yaw) * SNOWBALLS.handSide, bz: a.z - Math.sin(yaw) * SNOWBALLS.handSide,
    dx, dz, stop: Math.max(SNOWBALLS.handAhead, stop), thrownAt: now, releaseAt: now + SNOWBALLS.releaseMs, s: SNOWBALLS.handAhead,
  };
  flights.set(f.id, f);
  flightTimer ??= setInterval(flightTick, SNOWBALLS.tickMs);
  return f;
}

/** Snowball flights in progress, for late joiners. */
function activeFlights(now: number): ThrownMessage[] {
  return [...flights.values()].map((f) => thrownMessage(f, now));
}

const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, {
  path: '/socket.io',
  serveClient: false,
  // Detect vanished clients within ~15 s (defaults: 25 s + 20 s).
  pingInterval: 10_000,
  pingTimeout: 5_000,
  // Movement messages are ~60 bytes; reject anything absurd at the transport level.
  maxHttpBufferSize: 8 * 1024,
});

// Nobody enters the world without an acceptable nickname (checked again on 'connection').
io.use((socket, next) => {
  const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
  if (!normalizeNickname(auth.name).ok) next(new Error('bad-name'));
  else if (players.size >= MAX_PLAYERS) next(new Error('server-full'));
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
  const requested = nick.name;

  // Same page reconnecting before its old connection timed out: drop the stale one now,
  // so other players never see a frozen duplicate.
  let reserved: Reservation | undefined;
  if (session) {
    for (const p of players.values()) {
      if (p.session === session) {
        reserved = {
          name: p.info.name, requested: p.requested, look: p.lookPending ?? p.info.look, ko: p.info.ko, out: p.info.out,
          respawnAt: p.respawnAt, abilityUntil: [...p.abilityUntil], snow: p.info.snow ?? 0,
        };
        p.socket.disconnect(true);
      }
    }
    reserved ??= reservations.get(session);
    reservations.delete(session);
  }

  // Same page back within the grace period: keeps its final name (no new suffix) unless it now
  // asks for a different one. Scores are kept either way.
  const name = reserved && nicknameKey(reserved.requested) === nicknameKey(requested) ? reserved.name : pickName(requested);
  // Appearance (Phase 3.8): what the page sends (validated against the registry); a returning page
  // that sends nothing valid keeps its previous one; anyone else is the default alien.
  const sentLook = parseLook(auth.look);
  if (auth.look !== undefined && !sentLook) console.warn(`[mp] invalid appearance from ${socket.handshake.address}; using ${reserved ? 'the previous one' : 'the default alien'}`);
  const look = sentLook ? lookToWire(sentLook) : (reserved?.look ?? lookToWire(DEFAULT_LOOK));
  const resume = parseResume(auth.resume);
  const spawn = resume ? { x: resume[0], z: resume[2], yaw: resume[3] } : pickSpawn();
  const id = nextId++;
  const info: PlayerInfo = {
    id,
    name,
    look,
    seq: -1,
    x: spawn.x,
    y: resume ? resume[1] : 0,
    z: spawn.z,
    yaw: spawn.yaw,
    vx: 0,
    vz: 0,
    vy: 0,
    swing: -1,
    ko: reserved?.ko ?? 0,
    out: reserved?.out ?? 0,
    down: 0,
    protect: 0,
    abilities: [0, 0, 0, 0],
    // Snowballs carried before a refresh or a dropped connection are kept (none if knocked out meanwhile).
    snow: reserved && reserved.respawnAt === 0 ? Math.min(SNOWBALLS.capacity, reserved.snow) : 0,
  };
  const now = Date.now();
  const others = [...players.values()].map((p) => wire(p, now));
  const rec: PlayerRecord = {
    info, requested, session, socket, tokens: MOVE_BURST, tokensAt: now, dropped: 0, swingAt: 0,
    respawnAt: 0, protectUntil: 0, respawnTimer: undefined,
    flameFrom: 0, flameUntil: 0, flameReach: 0, flameTagged: false, flameTimer: undefined,
    lookAt: 0, lookPending: null, lookTimer: undefined,
    throwSeq: -1, throwAt: 0, refillAt: 0,
    // Abilities picked up before a refresh or a dropped connection keep their original end times.
    abilityUntil: reserved ? [...reserved.abilityUntil] : [0, 0, 0, 0],
  };
  players.set(id, rec);
  // Knocked out when the page dropped: still out for the rest of the countdown, then a normal
  // respawn (straight away if the countdown already ran out while disconnected).
  if (reserved && reserved.respawnAt > 0) {
    rec.respawnAt = Math.max(reserved.respawnAt, now + 1);
    scheduleRespawn(rec);
  }

  socket.emit('world:init', {
    you: wire(rec, now),
    players: others,
    count: players.size,
    powerups: [...collectibles.values()].map(collectibleMessage),
    flameRange: FLAME_RANGE,
    snowmen: activeSnowmen(now),
    snowballs: activeFlights(now),
  });
  socket.broadcast.emit('player:joined', wire(rec, now));
  io.emit('world:count', players.size);
  console.log(`[mp] + ${info.name} (#${id}${resume ? ', resumed' : ''}${reserved ? ', returning' : ''}) from ${socket.handshake.address}, ${players.size} online`);

  // Token bucket shared by all player messages: tolerates bursts (e.g. the "stopped" update)
  // but caps the sustained rate.
  const takeToken = (now: number): boolean => {
    rec.tokens = Math.min(MOVE_BURST, rec.tokens + ((now - rec.tokensAt) / 1000) * MAX_MOVES_PER_SECOND);
    rec.tokensAt = now;
    if (rec.tokens < 1) {
      if (++rec.dropped === 500) {
        console.warn(`[mp] ${info.name} (#${id}) is flooding; disconnecting`);
        socket.disconnect(true);
      }
      return false;
    }
    rec.tokens -= 1;
    return true;
  };

  socket.on('player:move', (payload) => {
    try {
      if (!takeToken(Date.now())) return;
      const move = parseMove(payload);
      if (!move || move[0] <= info.seq) return; // malformed or out of date
      if (rec.respawnAt > 0) return; // knocked out: can't move until respawned
      const [seq, x, y, z, yaw, vx, vz, vy] = move;
      info.seq = seq; info.x = x; info.y = y; info.z = z; info.yaw = yaw; info.vx = vx; info.vz = vz; info.vy = vy;
      const msg: MovedMessage = [id, seq, x, y, z, yaw, vx, vz, vy];
      socket.broadcast.emit('player:moved', msg);
    } catch (err) {
      console.warn(`[mp] bad message from #${id}:`, err);
    }
  });

  socket.on('player:swing', (payload) => {
    try {
      const now = Date.now();
      if (!takeToken(now)) return;
      const parsed = parseSwing(payload);
      if (parsed === null) return;
      const [swing, reach] = parsed;
      // Duplicate/out of date, or faster than the cooldown allows.
      if (swing <= info.swing || now - rec.swingAt < SWING_MIN_INTERVAL_MS) return;
      if (rec.respawnAt > 0) return; // knocked out players can't swing
      info.swing = swing;
      rec.swingAt = now;
      rec.protectUntil = 0; // swinging ends your own spawn protection (clients do the same on player:swung)
      const msg: SwungMessage = [id, swing];
      socket.broadcast.emit('player:swung', msg);
      // With the Flame Blaster (Phase 3.6) the same input puffs a magical flame instead of
      // swinging the axe; the flame tags with its own, longer reach (Phase 3.6.1).
      if (rec.abilityUntil[FLAME] > now) startFlame(rec, reach, now);
      else setTimeout(() => resolveSwing(rec), SWING_IMPACT_MS);
    } catch (err) {
      console.warn(`[mp] bad message from #${id}:`, err);
    }
  });

  // Power-ups: the first valid request for a collectible wins it. Everything else is ignored without
  // a reply: malformed ids, unknown or already collected ones, players knocked out or not yet
  // placed, and players too far away by their last reported position.
  socket.on('powerup:collect', (payload) => {
    try {
      const now = Date.now();
      if (!takeToken(now)) return;
      const cid = parseCollect(payload);
      if (cid === null || players.get(id) !== rec || rec.respawnAt > 0 || info.seq < 0) return;
      const c = collectibles.get(cid);
      if (!c || !canReach(info, POWERUP_POINTS[c.spot])) return;
      collectibles.delete(cid); // synchronous: a second request for it finds nothing
      const ability: AbilityKind = c.kind === 'mystery' ? ABILITY_KINDS[Math.floor(Math.random() * ABILITY_KINDS.length)] : c.kind;
      const durationMs = POWERUPS[ability].durationMs;
      rec.abilityUntil[ABILITY_INDEX[ability]] = now + durationMs; // picking it up again restarts it; never stacks
      const msg: TakenMessage = [cid, id, ability, durationMs];
      io.emit('powerup:taken', msg);
      scheduleCollectible(c.spot);
      console.log(`[mp] ${info.name} collected ${c.kind}${c.kind === 'mystery' ? ' → ' + ability : ''}`);
    } catch (err) {
      console.warn(`[mp] bad message from #${id}:`, err);
    }
  });

  // Appearance changes (Phase 3.8): validated against the registry (anything unknown, malformed or
  // oversized is ignored), then relayed to the others at most once per LOOK_MIN_INTERVAL_MS. A
  // faster change replaces the one waiting, so the newest always arrives and nothing piles up.
  socket.on('player:look', (payload) => {
    try {
      const now = Date.now();
      if (!takeToken(now)) return;
      const look = parseLook(payload);
      if (!look) {
        console.warn(`[mp] ignored an invalid appearance from #${id}`);
        return;
      }
      rec.lookPending = lookToWire(look);
      if (rec.lookTimer) return; // already waiting: it will relay this newer one
      const wait = rec.lookAt + LOOK_MIN_INTERVAL_MS - now;
      if (wait <= 0) applyLook(rec);
      else rec.lookTimer = setTimeout(applyLook, wait, rec);
    } catch (err) {
      console.warn(`[mp] bad message from #${id}:`, err);
    }
  });

  // Snowmen (Phase 3.9.5): the first click on a standing snowman knocks it over for everyone.
  // Ignored without a reply while it is already down or rebuilding (no restart, nothing
  // duplicated), from players not placed yet or knocked out, and from too far away (by the last
  // reported position, with some slack for the time since). No score, no effect on the game.
  socket.on('snowman:hit', (payload) => {
    try {
      const now = Date.now();
      if (!takeToken(now)) return;
      const sid = parseSnowmanId(payload);
      if (sid === null || players.get(id) !== rec || rec.respawnAt > 0 || info.seq < 0) return;
      const at = snowmanFell.get(sid);
      if (at !== undefined && now - at < SNOWMAN_CYCLE_MS) return;
      const spot = SNOWMAN_SPOTS[sid];
      if (Math.hypot(info.x - spot.x, info.z - spot.z) > SNOWMAN.reach + 3) return;
      snowmanFell.set(sid, now);
      const msg: SnowmanMessage = [sid, 0];
      io.emit('snowman:state', msg);
    } catch (err) {
      console.warn(`[mp] bad message from #${id}:`, err);
    }
  });

  // Snowballs (Phase 3.10). Refill: a placed player in play, near the supply point (by the last
  // reported position, with some slack), not full, at most once per refillMinIntervalMs. Throw: a
  // new throw counter, in play, at least one snowball, not faster than throwMinIntervalMs. Malformed
  // payloads and unknown ids are ignored silently; any other refusal is answered with the real count.
  socket.on('snowball:refill', (payload) => {
    try {
      const now = Date.now();
      if (!takeToken(now)) return;
      const sid = parseSupplyId(payload, SNOWBALL_POINTS.length);
      if (sid === null || players.get(id) !== rec || info.seq < 0) return;
      const spot = SNOWBALL_POINTS[sid];
      const near = Math.hypot(info.x - spot.x, info.z - spot.z) <= SNOWBALLS.supplyReach + SNOWBALLS.supplySlack
        && Math.abs(info.y - spot.y) <= SNOWBALLS.supplyRise + 0.3;
      const snow = info.snow ?? 0;
      if (rec.respawnAt > 0 || !near || snow >= SNOWBALLS.capacity || now - rec.refillAt < SNOWBALLS.refillMinIntervalMs) {
        socket.emit('snowball:count', snow);
        return;
      }
      rec.refillAt = now;
      info.snow = SNOWBALLS.capacity;
      const msg: RefilledMessage = [id, sid, info.snow];
      io.emit('snowball:refilled', msg);
    } catch (err) {
      console.warn(`[mp] bad message from #${id}:`, err);
    }
  });

  socket.on('snowball:throw', (payload) => {
    try {
      const now = Date.now();
      if (!takeToken(now)) return;
      const parsed = parseThrow(payload);
      if (!parsed || players.get(id) !== rec || info.seq < 0) return;
      const [seq, yaw, stop] = parsed;
      if (seq <= rec.throwSeq) return; // duplicate or out of date
      rec.throwSeq = seq;
      const snow = info.snow ?? 0;
      if (rec.respawnAt > 0 || snow <= 0 || now - rec.throwAt < SNOWBALLS.throwMinIntervalMs) {
        socket.emit('snowball:count', snow);
        return;
      }
      info.snow = snow - 1;
      rec.throwAt = now;
      rec.protectUntil = 0; // throwing ends your own spawn protection, like swinging (clients do the same)
      io.emit('snowball:thrown', thrownMessage(launch(rec, seq, wrapAngle(yaw), stop, now), now));
    } catch (err) {
      console.warn(`[mp] bad message from #${id}:`, err);
    }
  });

  socket.on('disconnect', (reason) => {
    if (players.get(id) !== rec) return;
    players.delete(id);
    clearTimeout(rec.respawnTimer);
    clearTimeout(rec.lookTimer);
    if (session) {
      reservations.set(session, {
        name: info.name, requested, look: rec.lookPending ?? info.look, ko: info.ko, out: info.out, respawnAt: rec.respawnAt,
        abilityUntil: [...rec.abilityUntil], snow: info.snow ?? 0, until: Date.now() + RESERVATION_MS,
      });
    }
    io.emit('player:left', id);
    io.emit('world:count', players.size);
    console.log(`[mp] - ${info.name} (#${id}, ${reason}), ${players.size} online`);
  });
});

// --- Start ------------------------------------------------------------------

if (!DEV && !existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ not found: run "npm run build" first.');
  process.exit(1);
}

// Power-ups lie in the town from the start, waiting for players.
for (let i = 0; i < MAX_POWERUPS; i++) spawnCollectible();

http.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use (set ${DEV ? 'MP_PORT' : 'PORT'} to change it).` : err);
  process.exit(1);
});

http.listen(PORT, HOST, () => {
  if (FLAME_RANGE !== POWERUPS.flame.range) console.log(`[mp] Flame Blaster range ${FLAME_RANGE} m (FLAME_RANGE)`);
  if (DEV) {
    console.log(`[mp] multiplayer server (dev) on http://${HOST}:${PORT}/socket.io`);
    return;
  }
  console.log(`Aliens vs. Zombies on http://localhost:${PORT}/`);
  if (HOST === '0.0.0.0' || HOST === '::') {
    for (const list of Object.values(networkInterfaces())) {
      for (const a of list ?? []) {
        if (a.family === 'IPv4' && !a.internal) console.log(`  LAN: http://${a.address}:${PORT}/`);
      }
    }
  }
});

function shutdown(): void {
  io.close();
  http.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
