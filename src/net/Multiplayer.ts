import { io, type Socket } from 'socket.io-client';
import { RESPAWN_POINTS } from '../../shared/respawn-points';
import { SPECIALS, TEAM_SPECIES, isSpecialId, isTeamId, kitFor, type PrimaryId, type SpecialId } from '../../shared/abilities.ts';
import type { TeamId } from '../../shared/modes.ts';
import type { BotsMessage } from '../../shared/bots.ts';
import { COMBAT, maxHealthFor } from '../../shared/combat.ts';
import { SURVIVAL, type HealthMessage, type PausedMessage, type SurvivalState, type ZombieHitMessage } from '../../shared/survival.ts';
import { NO_MODS, upgradeMods, upgradedMaxHealth, type PickReply, type UpgradeId, type UpgradeMods, type UpgradeState } from '../../shared/upgrades.ts';
import { DEFAULT_WEAPON, isWeaponId, type ShotMessage, type WeaponId } from '../../shared/weapons.ts';
import { ABILITY_KINDS, POWERUPS, type AbilityKind, type CollectibleKind } from '../../shared/powerups.ts';
import { DEFAULT_LOOK, lookToWire, parseLook, sameLook, sanitizeLook, type CosmeticId, type Look } from '../../shared/cosmetics.ts';
import {
  SEND_RATE_HZ,
  wrapAngle,
  type ClientToServerEvents,
  type CollectibleMessage,
  type HandshakeAuth,
  type KnockMessage,
  type MoveMessage,
  type PlayerId,
  type PlayerInfo,
  type RadarMessage,
  RADAR_REVEAL_MS,
  type ServerToClientEvents,
  type SnowHitMessage,
  type SnowmanMessage,
  type ThrownMessage,
  type UsedMessage,
} from '../../shared/protocol';
import { SNOWBALLS } from '../../shared/snowballs.ts';
import { BOOST_IDS, BOOST_INDEX, boostMs, isCrateReward, type BoostId, type CrateMessage, type CrateOpenedMessage, type CrateReply } from '../../shared/crates.ts';
import type { PlayerState } from '../character/PlayerState';
import type { RemotePlayers } from './RemotePlayers';

/**
 * 'connected': in a room's running game (world:init received). 'connecting': connecting, or connected
 * but not in a game (the lobby). 'offline': the server can't be reached (or was left on purpose).
 */
export type NetStatus = 'connecting' | 'connected' | 'offline';

export interface MultiplayerHooks {
  /** Connection status or player count changed. */
  onStatus(status: NetStatus, count: number, you: PlayerInfo | null): void;
  /** Server accepted us (`first` = first time on this page; later ones are reconnects). */
  onWelcome(you: PlayerInfo, first: boolean): void;
  /** Someone was tagged (knockout game). Scores in `roster` are already updated. */
  onKnockout(victim: PlayerId, by: PlayerId): void;
  /** The local player is back in play at this spot (from the server, or locally while offline). */
  onLocalRespawn(x: number, z: number, yaw: number): void;
  /** The server refused the requested nickname (Phase 3.4); nothing is retried until `connect` again. */
  onNameRejected(): void;
  /** The connection to the server opened or closed (Phase 3.14: the lobby shows it). `error`: why it failed, if known. */
  onLink?(connected: boolean, error?: string): void;
  /** Power-ups (Phase 3.5): the set was replaced (world:init) or emptied (gone offline). */
  onPowerupsReset(list: readonly CollectibleMessage[]): void;
  onPowerupSpawned(c: CollectibleMessage): void;
  /**
   * Someone collected power-up `id` (what it was, if we knew it) and got `ability` for
   * `durationMs`. The local or remote player's ability timer is already updated. Survival's Full
   * Health pickup (Phase 3.19.3) is `health` (0 ms; player:health brings the new health).
   */
  /** These went uncollected (Phase 3.21.10: a Supply Drop's, when its wave ends). */
  onPowerupsGone?(ids: readonly number[]): void;
  onPowerupTaken(id: number, was: CollectibleKind | null, by: PlayerId, ability: AbilityKind | 'health', durationMs: number): void;
  /**
   * Snowmen (Phase 3.9.5): `list` replaces what we knew (world:init: the snowmen down right now,
   * as [id, ms since they fell]); then one call per snowman knocked over while we're here.
   */
  onSnowmenReset?(list: readonly SnowmanMessage[]): void;
  onSnowman?(id: number, elapsedMs: number): void;
  /**
   * Snowballs (Phase 3.10). `onSnowballsReset`: the snowballs in flight when we (re)joined.
   * `onSnowballThrown`: someone threw one (`mine`: our own, already drawn since the click).
   * `onSnowballHit`: one hit a player (their player:ko follows). `onRefilled`: someone refilled at a
   * supply point. `onSnowCount`: our count changed because the server says so (refused request).
   * Counts in `snow` and on remote players are already updated.
   */
  onSnowballsReset?(list: readonly ThrownMessage[]): void;
  onSnowballThrown?(msg: ThrownMessage, mine: boolean): void;
  onSnowballHit?(msg: SnowHitMessage): void;
  onRefilled?(id: PlayerId, supply: number, count: number, mine: boolean): void;
  onSnowCount?(count: number): void;
  /** Sounds (Phase 3.11): another player started a swing (shown now), or respawned at (x, z). */
  onRemoteSwing?(id: PlayerId): void;
  onRemoteRespawn?(id: PlayerId, x: number, z: number): void;
  /**
   * Species abilities (Phase 3.16): someone used their special (`mine`: we did; the Teleport has
   * already moved a remote player, ours is moved by the game). `onSpecialRefused`: the server said
   * no (our cooldown is corrected already).
   */
  onSpecial?(msg: UsedMessage, mine: boolean): void;
  onSpecialRefused?(readyInMs: number): void;
  /**
   * Zombie bots (Phase 3.18.3A): a snapshot of the server's bots (`init`: the full list that came with world:init, which
   * replaces whatever was shown), and the end of the world they belonged to. Never held back while the town loads.
   */
  onBots?(msg: BotsMessage, init: boolean): void;
  onBotsReset?(): void;
  /**
   * Survival (Phase 3.19.1): the match's authoritative state (null: not a Survival game, or the game ended). `prev` is the one it
   * replaces; `init`: it came with world:init (nothing to announce, just show it).
   */
  onSurvival?(state: SurvivalState | null, prev: SurvivalState | null, init: boolean): void;
  /** Energy Pulse knockback (Phase 3.21.7): a player is being pushed back (`mine`: us: the page moves the character). */
  onKnock?(msg: KnockMessage, mine: boolean): void;
  /** A player's health changed (every mode since Phase 3.21.7; `mine`: ours; `hp` and `maxHp` are already updated). */
  onHealth?(msg: HealthMessage, mine: boolean): void;
  /** Survival (Phase 3.19.3): a player's attack hit a zombie (the attacker's score line is already updated). */
  onZombieHit?(msg: ZombieHitMessage): void;
  /** Survival (Phase 3.21.8): what a Plasma or Arc Blaster shot did (`mine`: ours), for the effects. */
  onShot?(msg: ShotMessage, mine: boolean): void;
  /**
   * Survival upgrades (Phase 3.19.6): our levels and cards as the server last said (null: none, the game ended). `prev` is the
   * one it replaces; `init`: it came with world:init. `upgrades` and `mods` are already updated.
   */
  onUpgrades?(state: UpgradeState | null, prev: UpgradeState | null, init: boolean): void;
  /**
   * Survival's mystery crates (Phase 3.21.11): the set was replaced (world:init) or emptied; one appeared; `player` started to open it (0: they
   * stopped); it is open (our own boost or shield clock is already set); these went unopened.
   */
  onCratesReset?(list: readonly CrateMessage[]): void;
  onCrateSpawned?(c: CrateMessage): void;
  onCrateOpening?(id: number, player: PlayerId): void;
  onCrateOpened?(msg: CrateOpenedMessage, mine: boolean): void;
  onCratesGone?(ids: readonly number[]): void;
}

/** Our boosts from mystery crates (Phase 3.21.11), like AbilityClock: [damage, speed, rapid fire]. */
export interface BoostClock {
  until: [number, number, number];
  total: [number, number, number];
}

/** Local player's power-up abilities (Phase 3.5/3.6), in local seconds: [speed, jump, shield, flame]. */
export interface AbilityClock {
  /** When each ability ends (0 = not active). */
  until: [number, number, number, number];
  /** Its full length (s), for the HUD's progress bars. */
  total: [number, number, number, number];
}

/** A pickup request is repeated at most this often (s) while still touching the collectible. */
const COLLECT_RETRY = 0.6;

/** Scoreboard entry (knockout game). Includes the local player. */
export interface RosterEntry {
  id: PlayerId;
  name: string;
  /** Body colour (Phase 3.8), for the coloured dot next to the name. */
  body: CosmeticId<'body'>;
  ko: number;
  out: number;
  /** Team modes (Phase 3.16): the player's team; null in Free-for-All. */
  team: TeamId | null;
}

/** If the server can't be reached while we're knocked out, respawn locally this long after the countdown (s). */
const OFFLINE_RESPAWN_GRACE = 2;

/** Remote players vanish if we stay disconnected this long (s); a quick reconnect keeps them. */
const CLEAR_AFTER_MS = 5000;
const SEND_PERIOD = 1 / SEND_RATE_HZ;

const now = () => performance.now() / 1000;
const round = (v: number, f: number) => Math.round(v * f) / f;

const SESSION_KEY = 'koreez-town.session';

/** New random session key (crypto.randomUUID needs a secure context; LAN http is not one). */
function newSession(): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  const key = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem(SESSION_KEY, key); } catch { /* storage disabled: per-page key */ }
  return key;
}

/** Per-tab key kept across refreshes, so a reload keeps the same name and colour. */
function loadSession(): string {
  try {
    const key = sessionStorage.getItem(SESSION_KEY);
    if (key && /^[0-9a-f]{24}$/.test(key)) return key;
  } catch { /* ignore */ }
  return newSession();
}

/**
 * Same-origin Socket.IO connection. The local player is never held back by the
 * network: this only reports what the controller already did, ~15 times a second
 * while moving, once when stopping, and not at all while standing still.
 */
export class Multiplayer {
  status: NetStatus = 'connecting';
  count = 0;
  you: PlayerInfo | null = null;
  readonly stats = { sent: 0, received: 0, connects: 0 };
  /** Everyone connected (including you) with scores; `rosterVersion` changes whenever it does. */
  readonly roster = new Map<PlayerId, RosterEntry>();
  rosterVersion = 0;
  /**
   * Local knockout state (server-driven). Times are local seconds (performance.now() / 1000).
   * `by` = name of whoever tagged us.
   */
  readonly game = { down: false, respawnAt: 0, protectUntil: 0, by: '' };
  /** Power-ups lying in the town as the server last said (id → kind), and our own abilities. */
  readonly powerups = new Map<number, CollectibleKind>();
  readonly abilities: AbilityClock = { until: [0, 0, 0, 0], total: [0, 0, 0, 0] };
  /** Our boosts from mystery crates (Phase 3.21.11), in local seconds. */
  readonly boosts: BoostClock = { until: [0, 0, 0], total: [0, 0, 0] };
  /** Pickup requests sent (collectible id → local time), so a touch isn't sent every frame. */
  private readonly asked = new Map<number, number>();
  /**
   * Snowballs we carry (Phase 3.10): the server's count, lowered at once when we throw (the server
   * confirms or corrects it). While offline the game keeps it locally.
   */
  snow = 0;
  /** Our throw counter (sent with each throw; the server ignores repeats). */
  private throwSeq = 0;
  /**
   * Team modes (Phase 3.16): the team totals [aliens, zombies] as the server last said (null in
   * Free-for-All), and when our special ability is ready again (local s, the server's cooldown).
   */
  teamScores: [number, number] | null = null;
  /** Survival: the match as the server last said (null outside Survival). */
  survival: SurvivalState | null = null;
  /** Survival (Phase 3.19.3): our health and its maximum as the server last said (null outside Survival). */
  hp: number | null = null;
  maxHp = 100;
  /** Phase 3.21.7: the other players' health as the server last said, by id (their enemy bars read it). */
  private readonly health = new Map<PlayerId, { hp: number; max: number }>();
  /** Phase 3.21.7: an Energy Pulse is pushing us (set by the page every frame): our position goes out while it moves us, as when walking. */
  shoving = false;
  /**
   * Survival upgrades (Phase 3.19.6): our levels and the cards on offer as the server last said (null outside Survival), and
   * the modifiers they imply (shared/upgrades.ts; neutral outside Survival). The server applies the same ones on its side.
   */
  upgrades: UpgradeState | null = null;
  mods: UpgradeMods = { ...NO_MODS };
  specialReadyAt = 0;
  /**
   * Solo Survival pause (Phase 3.20.1): the server has paused our match (its world:paused), and the local time it did (our
   * ability and cooldown displays stand still from then). `pauseWanted`: what we last asked for; a refusal is not asked again
   * until the wish changes.
   */
  paused = false;
  private pausedAt = 0;
  private pauseWanted = false;
  private pauseAskedAt = -Infinity;
  pauseRefused = false;
  /** Our special-ability use counter (the server ignores repeats). */
  private specialSeq = 0;
  /**
   * Radar (Phase 3.16.7): where each opponent last took an accepted offensive action, as the server
   * said (id → x, z and the local time of the action, s). Only ever filled by the server's radar:ping
   * (and world:init after a reconnect); it is forgotten with the world, the round's play phase and on
   * any team change, and the mini-map only shows entries younger than RADAR_REVEAL_MS.
   */
  readonly radar = new Map<PlayerId, { x: number; z: number; at: number }>();
  /** Our saved look of each species (Phase 3.16), sent in the handshake: a team mode uses the team's one. */
  private savedLooks: [Look, Look] | null = null;
  /** The Survival weapon last chosen on this page (Phase 3.21.8), sent in the handshake: the next Survival room starts with it. */
  savedWeapon: WeaponId = DEFAULT_WEAPON;
  /** The latest snowball hit, so the knockout that follows it can say "with a snowball". */
  lastSnowHit = { victim: -1, at: 0 };

  /** The game's Socket.IO connection (the room protocol shares it: src/net/RoomClient.ts). */
  readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private session = loadSession();
  /** Requested nickname, sent with every (re)connect; '' until the player continues from the welcome screen. */
  private nickname = '';
  /** Our appearance (Phase 3.8), sent with every (re)connect and on every change. */
  private look: Look = { ...DEFAULT_LOOK };
  /** Development quick play (Phase 3.14): room code sent in the handshake, or null. */
  private quick: string | null = null;
  /** Disconnected on purpose: no automatic reconnection. */
  private stopped = true;
  /** In a room's game world (world:init received and not left since). */
  private joined = false;
  /** Phase 3.18.2B: game-world messages are held (in order) until the town has loaded. */
  private worldHeld = true;
  private held: (() => void)[] = [];
  private seq = 0;
  private force = false;
  private nextSendAt = 0;
  private clearTimer = 0;
  private readonly last = { x: NaN, y: 0, z: 0, yaw: 0, moving: false, air: false };

  constructor(
    private readonly state: PlayerState,
    private readonly remotes: RemotePlayers,
    private readonly hooks: MultiplayerHooks,
  ) {
    // Same origin by default (the Vite dev proxy, or the production server that also serves the page). A static host
    // such as Vercel sets VITE_SERVER_URL at build time to the multiplayer server's address (https:// gives wss://).
    const serverUrl = String(import.meta.env.VITE_SERVER_URL ?? '').trim().replace(/\/+$/, '');
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(serverUrl || undefined, {
      path: '/socket.io',
      autoConnect: false,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 8000,
      auth: (cb) => cb(this.handshake()),
    });
    this.socket = socket;

    // Phase 3.18.2B: the game world's messages wait until the page has the town (setWorldReady), in order. The lobby,
    // the rooms and the connection itself (RoomClient, connect, disconnect) never wait: the page is usable at once.
    const gated = <K extends keyof ServerToClientEvents>(event: K, fn: ServerToClientEvents[K]): void => {
      const handler = fn as (...args: unknown[]) => void;
      const listener = (...args: unknown[]) => {
        if (this.worldHeld) this.held.push(() => handler(...args));
        else handler(...args);
      };
      (socket.on as (ev: string, l: (...args: unknown[]) => void) => unknown).call(socket, event, listener);
    };

    gated('world:init', (msg) => {
      this.stats.received++;
      this.stats.connects++;
      window.clearTimeout(this.clearTimer);
      this.you = msg.you;
      this.count = msg.count;
      if (typeof msg.flameRange === 'number' && msg.flameRange > 0) this.flameRange = msg.flameRange;
      const t = now();
      this.remotes.selfId = msg.you.id;
      this.remotes.sync(msg.players, t);
      this.health.clear();
      for (const p of msg.players) this.noteHealth(p);
      this.roster.clear();
      for (const p of [msg.you, ...msg.players]) this.setRoster(p);
      this.rosterVersion++;
      // Our own knockout state as the server has it (e.g. tagged just before a reconnect).
      const g = this.game;
      g.down = msg.you.down > 0;
      g.respawnAt = t + msg.you.down / 1000;
      g.protectUntil = msg.you.protect > 0 ? t + msg.you.protect / 1000 : 0;
      this.hp = typeof msg.you.hp === 'number' ? msg.you.hp : null; // every mode since Phase 3.21.7
      // A new match (a rematch) starts from its own maximum, not the last one's Vitality (Phase 3.19.8 fix); the server says it (the species' in Aliens vs. Zombies, 100 in Free-for-All).
      if (typeof msg.maxHp === 'number' && msg.maxHp > 0) this.maxHp = msg.maxHp;
      else if (msg.survival) this.maxHp = upgradedMaxHealth(SURVIVAL.playerHealth, upgradeMods(msg.upgrades?.levels ?? {}));
      else this.maxHp = COMBAT.freeForAll.maxHealth;
      // Our abilities as the server has them: a reconnect neither restarts nor extends them.
      const ab = this.abilities;
      for (let i = 0; i < ABILITY_KINDS.length; i++) {
        const left = msg.you.abilities?.[i] ?? 0;
        ab.until[i] = left > 0 ? t + left / 1000 : 0;
        ab.total[i] = Math.max(left, POWERUPS[ABILITY_KINDS[i]].durationMs) / 1000;
      }
      // The same for the crates' boosts (Phase 3.21.11).
      for (const id of BOOST_IDS) {
        const i = BOOST_INDEX[id], left = Number(msg.boosts?.[i]) || 0;
        this.boosts.until[i] = left > 0 ? t + left / 1000 : 0;
        this.boosts.total[i] = Math.max(left, boostMs(id)) / 1000;
      }
      this.hooks.onCratesReset?.(Array.isArray(msg.crates) ? msg.crates : []);
      const list = Array.isArray(msg.powerups) ? msg.powerups : [];
      this.powerups.clear();
      for (const c of list) this.powerups.set(c[0], c[1]);
      this.asked.clear();
      this.hooks.onPowerupsReset(list);
      this.hooks.onSnowmenReset?.(Array.isArray(msg.snowmen) ? msg.snowmen : []);
      this.snow = Math.max(0, Math.min(SNOWBALLS.capacity, msg.you.snow ?? 0));
      this.hooks.onSnowballsReset?.(Array.isArray(msg.snowballs) ? msg.snowballs : []);
      // Teams (Phase 3.16): the totals so far and our special's cooldown as the server has it.
      const ts = msg.teamScores;
      this.teamScores = Array.isArray(ts) && ts.length === 2 ? [ts[0], ts[1]] : null;
      this.specialReadyAt = t + Math.max(0, msg.you.special ?? 0) / 1000;
      this.radar.clear();
      if (Array.isArray(msg.radar)) for (const m of msg.radar) this.noteRadar(m, t);
      if (msg.bots) this.hooks.onBots?.(msg.bots, true);
      else this.hooks.onBotsReset?.();
      this.setSurvival(msg.survival ?? null, true);
      this.setUpgrades(msg.upgrades ?? null, true);
      // A new world (or our page came back): never paused; the pause menu, if still open, asks again.
      this.paused = false;
      this.pauseWanted = false;
      this.pauseRefused = false;
      this.hooks.onWelcome(msg.you, !this.joined);
      this.joined = true;
      this.force = true; // publish our real position right away
      this.setStatus('connected');
    });
    // Solo Survival pause (Phase 3.20.1): paused or resumed, with our timers as the server has them.
    gated('world:paused', (m: PausedMessage) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 4 || !Array.isArray(m[1])) return;
      const t = now();
      const ab = this.abilities;
      for (let i = 0; i < ABILITY_KINDS.length; i++) {
        const left = Number(m[1][i]) || 0;
        ab.until[i] = left > 0 ? t + left / 1000 : 0;
      }
      for (let i = 0; i < BOOST_IDS.length; i++) {
        const left = Number(m[4]?.[i]) || 0;
        this.boosts.until[i] = left > 0 ? t + left / 1000 : 0;
      }
      this.specialReadyAt = t + Math.max(0, Number(m[2]) || 0) / 1000;
      this.game.protectUntil = m[3] > 0 ? t + m[3] / 1000 : 0;
      this.paused = m[0] === 1;
      this.pausedAt = t;
      if (!this.paused) this.force = true; // our position goes out at once (moves are not taken during a pause)
    });
    gated('upgrade:state', (m) => {
      this.stats.received++;
      if (!m || typeof m !== 'object' || typeof m.n !== 'number') return;
      this.setUpgrades(m, false);
    });
    gated('survival:state', (m) => {
      this.stats.received++;
      this.setSurvival(m, false);
    });
    gated('player:health', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 5 || typeof m[1] !== 'number' || typeof m[2] !== 'number') return;
      const mine = m[0] === this.you?.id;
      if (mine) {
        this.hp = m[1];
        this.maxHp = m[2];
      } else this.health.set(m[0], { hp: m[1], max: m[2] });
      this.hooks.onHealth?.(m, mine);
    });
    // Energy Pulse knockback (Phase 3.21.7): the server decided; our page carries out a shove on us, everyone else sees us move.
    gated('player:knock', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 5 || !m.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
      this.hooks.onKnock?.(m, m[0] === this.you?.id);
    });
    gated('zombie:hit', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 6) return;
      const r = this.roster.get(m[3]);
      if (r && typeof m[4] === 'number' && r.ko !== m[4]) {
        r.ko = m[4];
        this.rosterVersion++;
      }
      this.hooks.onZombieHit?.(m);
    });
    gated('weapon:shot', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 5 || !m.slice(0, 4).every((v) => typeof v === 'number' && Number.isFinite(v)) || !Array.isArray(m[4])) return;
      this.hooks.onShot?.(m, m[0] === this.you?.id);
    });
    gated('player:joined', (p) => {
      this.stats.received++;
      this.noteHealth(p);
      this.remotes.upsert(p, now());
      this.setRoster(p);
      this.rosterVersion++;
    });
    gated('player:moved', (m) => {
      this.stats.received++;
      this.remotes.applyMove(m, now());
    });
    gated('player:swung', (m) => {
      this.stats.received++;
      if (this.remotes.applySwing(m, now())) this.hooks.onRemoteSwing?.(m[0]);
    });
    gated('player:left', (id) => {
      this.stats.received++;
      this.health.delete(id);
      this.remotes.remove(id);
      this.radar.delete(id);
      if (this.roster.delete(id)) this.rosterVersion++;
    });
    gated('player:ko', (m) => {
      this.stats.received++;
      const [victim, by, byKnockouts, victimOut, respawnMs] = m;
      const t = now();
      const a = this.roster.get(by), v = this.roster.get(victim);
      if (a) a.ko = byKnockouts;
      if (v) v.out = victimOut;
      if (m.length === 7 && typeof m[5] === 'number' && typeof m[6] === 'number') this.teamScores = [m[5], m[6]];
      this.rosterVersion++;
      if (victim === this.you?.id) {
        const g = this.game;
        g.down = true;
        g.respawnAt = t + respawnMs / 1000;
        g.protectUntil = 0;
        g.by = a?.name ?? 'someone';
        this.abilities.until.fill(0); // abilities end when tagged (the server does the same)
        this.boosts.until.fill(0);
        this.snow = 0; // and the snowballs are dropped
      } else {
        this.remotes.knockOut(victim);
      }
      this.hooks.onKnockout(victim, by);
    });
    gated('player:respawn', (m) => {
      this.stats.received++;
      const t = now();
      if (m[0] === this.you?.id) {
        const g = this.game;
        g.down = false;
        g.protectUntil = t + m[5] / 1000;
        this.abilities.until.fill(0);
        this.boosts.until.fill(0);
        this.hooks.onLocalRespawn(m[1], m[3], m[4]);
        this.force = true; // tell everyone where we are now
      } else {
        this.remotes.respawn(m, t);
        this.hooks.onRemoteRespawn?.(m[0], m[1], m[3]);
      }
    });
    gated('powerup:spawned', (c) => {
      this.stats.received++;
      this.powerups.set(c[0], c[1]);
      this.hooks.onPowerupSpawned(c);
    });
    gated('powerup:taken', ([id, by, ability, durationMs]) => {
      this.stats.received++;
      const was = this.powerups.get(id) ?? null;
      this.powerups.delete(id);
      this.asked.delete(id);
      if (ability === 'health') return this.hooks.onPowerupTaken(id, was, by, ability, 0); // Survival's Full Health: no timer
      const i = ABILITY_KINDS.indexOf(ability);
      if (i < 0) return;
      const t = now();
      if (by === this.you?.id) {
        this.abilities.until[i] = t + durationMs / 1000; // restarted, never stacked
        this.abilities.total[i] = durationMs / 1000;
      } else {
        this.remotes.setAbility(by, i, t + durationMs / 1000);
      }
      this.hooks.onPowerupTaken(id, was, by, ability, durationMs);
    });
    gated('powerup:gone', (ids) => {
      this.stats.received++;
      if (!Array.isArray(ids)) return;
      for (const id of ids) { this.powerups.delete(id); this.asked.delete(id); }
      this.hooks.onPowerupsGone?.(ids);
    });
    // Survival's mystery crates (Phase 3.21.11): the server says where they are, who opens them and what was in them.
    gated('crate:spawned', (c) => {
      this.stats.received++;
      if (Array.isArray(c) && c.length >= 4) this.hooks.onCrateSpawned?.(c);
    });
    gated('crate:opening', (m) => {
      this.stats.received++;
      if (Array.isArray(m)) this.hooks.onCrateOpening?.(m[0], m[1]);
    });
    gated('crate:opened', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || !isCrateReward(m[2])) return;
      const [, by, reward, ms] = m;
      const t = now(), mine = by === this.you?.id;
      const boost = (BOOST_IDS as readonly string[]).includes(reward) ? BOOST_INDEX[reward as BoostId] : -1;
      if (reward === 'shield') {
        // The power-up's shield, on its own clock.
        const i = ABILITY_KINDS.indexOf('shield');
        if (mine) {
          this.abilities.until[i] = t + ms / 1000;
          this.abilities.total[i] = ms / 1000;
        } else this.remotes.setAbility(by, i, t + ms / 1000);
      } else if (boost >= 0 && mine) {
        this.boosts.until[boost] = t + ms / 1000;
        this.boosts.total[boost] = ms / 1000;
      }
      this.hooks.onCrateOpened?.(m, mine);
    });
    gated('crate:gone', (ids) => {
      this.stats.received++;
      if (Array.isArray(ids)) this.hooks.onCratesGone?.(ids);
    });
    gated('player:look', ([id, wire]) => {
      this.stats.received++;
      const look = parseLook(wire);
      if (!look || id === this.you?.id) return;
      this.remotes.setLook(id, look);
      const r = this.roster.get(id);
      if (r && r.body !== look.body) {
        r.body = look.body;
        this.rosterVersion++;
      }
    });
    gated('snowman:state', ([id, elapsedMs]) => {
      this.stats.received++;
      if (typeof id === 'number' && typeof elapsedMs === 'number') this.hooks.onSnowman?.(id, elapsedMs);
    });
    gated('snowball:refilled', ([id, supply, count]) => {
      this.stats.received++;
      if (typeof count !== 'number') return;
      const mine = id === this.you?.id;
      if (mine) this.snow = count;
      else this.remotes.setSnow(id, count);
      this.hooks.onRefilled?.(id, supply, count, mine);
    });
    gated('snowball:thrown', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 10) return;
      const mine = m[1] === this.you?.id;
      if (mine) this.snow = m[8];
      else this.remotes.applyThrow(m[1], m[8], now(), m[9] / 1000);
      this.hooks.onSnowballThrown?.(m, mine);
    });
    gated('snowball:hit', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 5) return;
      this.lastSnowHit = { victim: m[1], at: now() };
      this.hooks.onSnowballHit?.(m);
    });
    gated('snowball:count', (count) => {
      this.stats.received++;
      if (typeof count !== 'number') return;
      this.snow = count;
      this.hooks.onSnowCount?.(count);
    });
    gated('ability:used', (m) => {
      this.stats.received++;
      if (!Array.isArray(m) || m.length < 9 || !isSpecialId(m[1])) return;
      const t = now();
      const mine = m[0] === this.you?.id;
      if (mine) {
        this.specialReadyAt = t + m[5] / 1000;
        this.game.protectUntil = 0; // using an ability ends your spawn protection (the server does the same)
      } else {
        this.remotes.applySpecial(m[0], m[1], m[2], m[3], m[4], t);
      }
      this.hooks.onSpecial?.(m, mine);
    });
    gated('radar:ping', (m) => {
      this.stats.received++;
      this.noteRadar(m, now());
    });
    gated('ability:ready', (ms) => {
      this.stats.received++;
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return;
      this.specialReadyAt = now() + Math.max(0, ms) / 1000;
      this.hooks.onSpecialRefused?.(ms);
    });
    gated('world:count', (n) => {
      this.stats.received++;
      this.count = n;
      this.setStatus(this.status);
    });
    // Zombie bots (Phase 3.18.3A): the stream is not held back with the game world's events (it would pile up while the
    // town loads); the page keeps only the newest numbered snapshot, and world:init (above) carries every bot.
    socket.on('bots:state', (m) => {
      this.stats.received++;
      this.hooks.onBots?.(m, false);
    });
    socket.on('connect', () => this.hooks.onLink?.(true));
    socket.on('disconnect', (reason) => {
      this.held.length = 0; // stale: the new connection starts with its own world:init
      this.hooks.onLink?.(false);
      if (this.stopped) {
        this.setStatus('offline');
        return;
      }
      this.setStatus('connecting');
      window.clearTimeout(this.clearTimer);
      this.clearTimer = window.setTimeout(() => {
        this.remotes.clear();
        for (const id of this.roster.keys()) if (id !== this.you?.id) this.roster.delete(id);
        this.rosterVersion++;
        this.powerups.clear();
        this.hooks.onPowerupsReset([]);
        this.hooks.onCratesReset?.([]);
        this.hooks.onBotsReset?.();
      }, CLEAR_AFTER_MS);
      // Server-initiated disconnects are not retried automatically by Socket.IO. The usual cause is
      // another tab using our session key (a duplicated tab copies sessionStorage): take a new one.
      if (reason === 'io server disconnect') {
        this.session = newSession();
        window.setTimeout(() => socket.connect(), 3000);
      }
    });
    socket.on('connect_error', (err) => {
      if (err.message === 'bad-name') {
        this.setStatus('offline');
        this.hooks.onLink?.(false, 'bad-name');
        this.hooks.onNameRejected();
        return;
      }
      this.setStatus('offline');
      this.hooks.onLink?.(false, err.message === 'server-full' ? 'server-full' : 'unreachable');
      // Rejected by middleware (e.g. server full): Socket.IO stops retrying; try again later.
      if (!socket.active) window.setTimeout(() => this.stopped || socket.connect(), 5000);
    });
    // Hidden tabs stop rendering (and simulating): tell the others we're standing still.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.send(true);
    });
  }

  /**
   * Connects with this nickname and appearance (Phase 3.4; since Phase 3.14 the page then waits in
   * the lobby, in no room, until it creates or joins one). Nothing is sent before this. Each room
   * makes names unique within itself; the final name arrives in the room state and in `you.name`.
   * `quick` (development): go straight into that room's running game instead ('' = the default one).
   */
  connect(nickname: string, look: Look, quick: string | null = null): void {
    this.nickname = nickname;
    this.look = { ...look };
    this.quick = quick;
    this.stopped = false;
    this.setStatus('connecting');
    if (!this.socket.connected && !this.socket.active) this.socket.connect();
  }

  /** True while game-world messages are being held back (the town is still loading). */
  get worldPending(): boolean {
    return this.worldHeld;
  }

  /** The town is ready: deliver the held game-world messages in order, then deliver the rest as they come. */
  setWorldReady(): void {
    this.worldHeld = false;
    const queued = this.held;
    this.held = [];
    for (const run of queued) run();
  }

  /** Closes the connection on purpose (back to the character screen, exploring offline). The server frees our room place. */
  disconnect(): void {
    this.stopped = true;
    this.leaveWorld();
    this.socket.disconnect();
    this.setStatus('offline');
  }

  /** Forgets this page's session key: the next connection starts fresh, with no room place to return to. */
  renewSession(): void {
    this.session = newSession();
  }

  /** Connected to the server (in the lobby or in a game). */
  get linked(): boolean {
    return this.socket.connected;
  }

  /**
   * We are no longer in a game world (the room went back to its lobby, we left the room, or the
   * room is gone): everything from that world is forgotten locally. The server already moved us.
   */
  leaveWorld(): void {
    this.held.length = 0; // held messages belonged to the world we are leaving
    this.hooks.onBotsReset?.();
    window.clearTimeout(this.clearTimer);
    const was = this.joined;
    this.joined = false;
    this.you = null;
    this.count = 0;
    this.remotes.clear();
    this.roster.clear();
    this.rosterVersion++;
    this.powerups.clear();
    this.asked.clear();
    const g = this.game;
    g.down = false;
    g.respawnAt = 0;
    g.protectUntil = 0;
    g.by = '';
    this.abilities.until.fill(0);
    this.boosts.until.fill(0);
    this.snow = 0;
    this.lastSnowHit = { victim: -1, at: 0 };
    this.teamScores = null;
    this.setSurvival(null, true);
    this.setUpgrades(null, true);
    this.hp = null;
    this.health.clear();
    this.shoving = false;
    this.specialReadyAt = 0;
    this.radar.clear();
    this.last.x = NaN; // the next game publishes our position at once
    if (was) {
      this.hooks.onPowerupsReset([]);
      this.hooks.onCratesReset?.([]);
      this.hooks.onSnowmenReset?.([]);
      this.hooks.onSnowballsReset?.([]);
    }
    this.setStatus(this.stopped ? 'offline' : 'connecting');
  }

  /** Takes a Survival state (an older one than we hold is ignored). */
  private setSurvival(s: SurvivalState | null, init: boolean): void {
    const prev = this.survival;
    if (s && !init && prev && s.n <= prev.n) return;
    this.survival = s;
    if (s || prev) this.hooks.onSurvival?.(s, prev, init);
  }

  /** Takes our upgrade state (an older one than we hold is ignored) and recomputes the modifiers. */
  private setUpgrades(u: UpgradeState | null, init: boolean): void {
    const prev = this.upgrades;
    if (u && !init && prev && u.n <= prev.n) return;
    this.upgrades = u;
    this.mods = u ? upgradeMods(u.levels ?? {}) : { ...NO_MODS };
    if (u || prev) this.hooks.onUpgrades?.(u, prev, init);
  }

  /**
   * Survival upgrades (Phase 3.19.6): asks the server for card `id` of the intermission after wave `wave`. It checks the card
   * was offered and nothing was picked yet; the new levels arrive as upgrade:state. Resolves with its answer ('no-answer' when
   * none came).
   */
  pickUpgrade(wave: number, id: UpgradeId): Promise<PickReply | { ok: false; code: 'no-answer' }> {
    if (!this.joined || this.socket.disconnected) return Promise.resolve({ ok: false, code: 'no-answer' });
    this.stats.sent++;
    return this.socket.timeout(5000).emitWithAck('upgrade:pick', [wave, id]).catch(() => ({ ok: false as const, code: 'no-answer' as const }));
  }

  /** Keeps a radar ping (validated; never our own). */
  private noteRadar(m: RadarMessage, t: number): void {
    if (!Array.isArray(m) || m.length < 4) return;
    const [id, x, z, ageMs] = m;
    if (typeof id !== 'number' || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(ageMs) || id === this.you?.id) return;
    if (ageMs >= RADAR_REVEAL_MS) return;
    this.radar.set(id, { x, z, at: t - Math.max(0, ageMs) / 1000 });
  }

  /** Forgets every radar ping (the round stopped being played, or our team changed). */
  clearRadar(): void {
    this.radar.clear();
  }

  private handshake(): HandshakeAuth {
    const p = this.state.position;
    const look = lookToWire(this.look);
    const auth: HandshakeAuth = { session: this.session, name: this.nickname, look };
    // Back in a running game after a dropped connection: continue where we stand.
    if (this.joined) auth.resume = [round(p.x, 100), round(p.y, 100), round(p.z, 100), round(this.state.yaw, 1000)];
    if (this.quick !== null) auth.quick = this.quick;
    if (this.savedWeapon !== DEFAULT_WEAPON) auth.weapon = this.savedWeapon;
    if (this.savedLooks) auth.looks = [lookToWire(this.savedLooks[0]), lookToWire(this.savedLooks[1])];
    return auth;
  }

  /**
   * Changes our appearance (Phase 3.8, in-game Apply): the others see it without a reconnect. Only
   * the identifiers travel; the server relays at most one change per second (the newest wins).
   * While offline it is simply remembered and sent with the next connection.
   */
  setLook(look: Look): void {
    if (sameLook(look, this.look)) return;
    this.look = { ...look };
    const me = this.me;
    if (me && me.body !== look.body) {
      me.body = look.body;
      this.rosterVersion++;
    }
    // In a room's lobby too (Phase 3.14: the player list shows the species).
    if (!this.socket.connected) return;
    this.socket.emit('player:look', lookToWire(look));
    this.stats.sent++;
  }

  /**
   * Our saved alien and zombie looks (Phase 3.16), sent with the next (re)connection: in a team mode
   * the server shows the look of our team's species, leaving the other one as it is. Changes made
   * while connected travel with setLook (the server keeps one per species).
   */
  setSavedLooks(alien: Look, zombie: Look): void {
    this.savedLooks = [{ ...alien }, { ...zombie }];
  }

  private setRoster(p: PlayerInfo): void {
    // Lenient here: an item this page doesn't know (a newer server) shows as "none".
    this.roster.set(p.id, { id: p.id, name: p.name, body: sanitizeLook(p.look).body, ko: p.ko, out: p.out, team: isTeamId(p.team) ? p.team : null });
  }

  /** Our team in this game (Phase 3.16), or null (Free-for-All, or not in a game). */
  get team(): TeamId | null {
    return isTeamId(this.you?.team) ? this.you.team : null;
  }

  /**
   * Our abilities (Phase 3.16.5): the team's species abilities in a team mode, otherwise those of the
   * species we play (our own look): in every mode, offline too (the special needs the server).
   */
  get kit(): { primary: PrimaryId; special: SpecialId } {
    const kit = kitFor(this.team, this.look.species);
    const weapon = this.you?.weapon; // Survival (Phase 3.21.8): the weapon the server says we play this match with
    return isWeaponId(weapon) ? { primary: weapon, special: kit.special } : kit;
  }

  /**
   * Solo Survival pause (Phase 3.20.1), called every frame with whether this page wants the match paused (its pause menu is
   * open in a solo Survival game). A change is sent at once; a request without an answer is sent again after a second; a
   * refusal (the server decides who may pause) is not sent again until the wish changes. The server's world:paused sets
   * `paused`.
   */
  wantPause(on: boolean): void {
    if (!this.online || !this.joined) return;
    const t = now();
    if (on !== this.pauseWanted) {
      this.pauseWanted = on;
      this.pauseRefused = false;
    } else if (on === this.paused || this.pauseRefused || t - this.pauseAskedAt < 1) return;
    if (on === this.paused) return;
    this.pauseAskedAt = t;
    this.stats.sent++;
    this.socket.timeout(4000).emit('game:pause', on, (err, reply) => {
      if (err || !reply || this.pauseWanted !== on) return; // no answer: asked again shortly
      if (!reply.ok && on) this.pauseRefused = true; // not a solo Survival game in play: Escape stays a local menu
    });
  }

  /** Seconds until our special ability is ready (0 = ready), and its full cooldown (s). */
  specialLeft(t = now()): number {
    return Math.max(0, this.specialReadyAt - (this.paused ? this.pausedAt : t));
  }

  specialCooldown(): number {
    return SPECIALS[this.kit.special].cooldownMs / 1000;
  }

  /**
   * Uses our special ability (Phase 3.16, Q). (x, y, z): the Teleport destination measured here (the
   * server can't see the map; it checks the distance and height); our own position for the Stomp.
   * Our exact position goes out first. The server answers everyone with ability:used, or us alone
   * with ability:ready. Returns false if not sent (offline, knocked out, no special, cooling down).
   */
  sendSpecial(x: number, y: number, z: number): boolean {
    if (!this.online || this.game.down || !this.kit.special || this.specialLeft() > 0) return false;
    this.force = true;
    this.update();
    this.socket.emit('ability:special', [++this.specialSeq, round(x, 100), round(y, 100), round(z, 100)]);
    this.stats.sent++;
    return true;
  }

  /** Our own scoreboard entry, if connected. */
  get me(): RosterEntry | undefined {
    return this.you ? this.roster.get(this.you.id) : undefined;
  }

  private setStatus(status: NetStatus): void {
    this.status = status;
    this.hooks.onStatus(status, status === 'connected' ? this.count : 0, status === 'connected' ? this.you : null);
  }

  /** Call once per frame after the local controller has moved the player. */
  /** The health the server last said for another player (null: not known). */
  healthOf(id: PlayerId): { hp: number; max: number } | null {
    return this.health.get(id) ?? null;
  }

  /** A player we just heard of (world:init, joined): their health, with the maximum their team or mode gives them. */
  private noteHealth(p: PlayerInfo): void {
    if (typeof p.hp !== 'number') return;
    const known = this.health.get(p.id)?.max;
    const species = p.team ? TEAM_SPECIES[p.team] : null;
    const max = known ?? (this.survival ? Math.max(this.maxHp, p.hp) : maxHealthFor(COMBAT, species));
    this.health.set(p.id, { hp: p.hp, max });
  }

  update(): void {
    const g = this.game;
    if (g.down) {
      // Knocked out: nothing to send. If the server went away, don't leave the player stuck.
      if (!this.socket.connected && now() > g.respawnAt + OFFLINE_RESPAWN_GRACE) {
        const s = RESPAWN_POINTS[Math.floor(Math.random() * RESPAWN_POINTS.length)];
        g.down = false;
        g.protectUntil = 0;
        this.abilities.until.fill(0);
        this.boosts.until.fill(0);
        this.hooks.onLocalRespawn(s.x, s.z, s.yaw);
      }
      return;
    }
    if (!this.joined || !this.socket.connected || document.hidden) return;
    const s = this.state;
    const l = this.last;
    const moving = Math.hypot(s.velocity.x, s.velocity.z) > 0.05 || this.shoving; // a shove moves us too: sent at the usual pace
    const air = s.airborne;
    const dx = s.position.x - l.x, dz = s.position.z - l.z;
    const changed =
      this.force ||
      moving !== l.moving ||
      air !== l.air ||
      !(dx * dx + dz * dz <= 0.0004) || // 2 cm (NaN-safe for the first send)
      Math.abs(s.position.y - l.y) > 0.05 ||
      Math.abs(wrapAngle(s.yaw - l.yaw)) > 0.02;
    if (!changed) return;
    const t = now();
    // While moving or in the air: ~15 Hz. Starting, stopping, takeoff, landing, teleports and the
    // first update go out immediately.
    if ((moving || air) && moving === l.moving && air === l.air && !this.force && t < this.nextSendAt) return;
    this.nextSendAt = t - this.nextSendAt < SEND_PERIOD ? this.nextSendAt + SEND_PERIOD : t + SEND_PERIOD;
    this.send(!moving);
  }

  private send(idle: boolean): void {
    if (!this.joined || !this.socket.connected || this.game.down) return;
    const s = this.state;
    const msg: MoveMessage = [
      ++this.seq,
      round(s.position.x, 100),
      round(s.position.y, 100),
      round(s.position.z, 100),
      round(s.yaw, 1000),
      idle ? 0 : round(s.velocity.x, 100),
      idle ? 0 : round(s.velocity.z, 100),
      // Vertical speed: non-zero exactly while in the air (receivers predict the arc from it).
      s.airborne && !document.hidden ? round(s.vy, 100) || (s.vy < 0 ? -0.01 : 0.01) : 0,
    ];
    this.socket.emit('player:move', msg);
    this.stats.sent++;
    this.force = false;
    const l = this.last;
    l.x = s.position.x;
    l.y = s.position.y;
    l.z = s.position.z;
    l.yaw = s.yaw;
    l.moving = !idle;
    l.air = s.airborne;
  }

  /**
   * Tells the others that the local player started a swing (called right when it starts, so it
   * isn't delayed by the next frame). Offline swings are simply not sent: there is nobody to see them.
   */
  sendSwing(reach?: number, yaw?: number): void {
    this.game.protectUntil = 0; // swinging ends your spawn protection (the server does the same)
    if (!this.joined || !this.socket.connected) return;
    // With the Flame Blaster: also how far the flame gets before a wall (the server can't see walls).
    // Survival's Plasma and Arc Blasters (Phase 3.21.8) also say exactly where they aim.
    const r = Math.round((reach ?? 0) * 100) / 100;
    this.socket.emit('player:swing', reach === undefined ? this.state.swings : yaw === undefined ? [this.state.swings, r] : [this.state.swings, r, Math.round(wrapAngle(yaw) * 10_000) / 10_000]);
    this.stats.sent++;
  }

  /**
   * Seconds left of an ability for the local player (0 = not active). `ABILITY_KINDS` order.
   */
  /** The Flame Blaster's tagging reach (m), as the server has it (Phase 3.6.1). */
  flameRange: number = POWERUPS.flame.range;

  abilityLeft(i: number, t = now()): number {
    return Math.max(0, this.abilities.until[i] - (this.paused ? this.pausedAt : t));
  }

  /** Seconds left of a crate boost (Phase 3.21.11; 0: not active; it stands still during a solo pause). */
  boostLeft(id: BoostId, t = now()): number {
    return Math.max(0, this.boosts.until[BOOST_INDEX[id]] - (this.paused ? this.pausedAt : t));
  }

  /**
   * Asks the server to open mystery crate `id` (Phase 3.21.11). Our exact position goes out first, so it judges the distance by where we really
   * are. The answer says only whether we may; what was inside comes with crate:opened when the time is up.
   */
  openCrate(id: number): Promise<CrateReply | { ok: false; code: 'no-answer' }> {
    if (!this.joined || !this.socket.connected || this.game.down) return Promise.resolve({ ok: false, code: 'no-answer' });
    this.force = true;
    this.update();
    this.stats.sent++;
    return this.socket.timeout(5000).emitWithAck('crate:open', id).catch(() => ({ ok: false as const, code: 'no-answer' as const }));
  }

  /**
   * Asks the server for power-up `id` (the local character overlaps it). Our exact position goes
   * out first, so the server judges the touch by where we really are. Repeated at most every
   * COLLECT_RETRY seconds while touching; the server ignores anything it can't accept.
   */
  collect(id: number): void {
    if (!this.joined || !this.socket.connected || this.game.down || !this.powerups.has(id)) return;
    const t = now();
    if (t - (this.asked.get(id) ?? -Infinity) < COLLECT_RETRY) return;
    this.asked.set(id, t);
    this.force = true;
    this.update();
    this.socket.emit('powerup:collect', id);
    this.stats.sent++;
  }

  /**
   * Asks the server to knock snowman `id` over (Phase 3.9.5). Our exact position goes out first,
   * so the server judges the distance by where we really are. Returns false while not connected
   * (the caller then plays it locally only).
   */
  hitSnowman(id: number): boolean {
    if (!this.joined || !this.socket.connected) return false;
    if (this.game.down) return true; // knocked out: nothing happens, and nothing to play locally
    this.force = true;
    this.update();
    this.socket.emit('snowman:hit', id);
    this.stats.sent++;
    return true;
  }

  /** Connected and in the world (snowball requests go to the server; otherwise the game plays them locally). */
  get online(): boolean {
    return this.joined && this.socket.connected;
  }

  /**
   * Throws a snowball (Phase 3.10): towards `yaw`, ending `stop` m along its path (wall or ground,
   * measured here: the server can't see the map). Our exact position goes out first, since the
   * server starts the flight from it. Lowers our count at once; the server confirms (snowball:thrown)
   * or corrects it (snowball:count). Returns the throw counter, or -1 if not sent (offline).
   */
  throwSnowball(yaw: number, stop: number): number {
    if (!this.online || this.game.down) return -1;
    this.game.protectUntil = 0; // throwing ends your spawn protection (the server does the same)
    this.force = true;
    this.update();
    const seq = ++this.throwSeq;
    this.socket.emit('snowball:throw', [seq, round(wrapAngle(yaw), 1000), round(stop, 100)]);
    this.stats.sent++;
    this.snow = Math.max(0, this.snow - 1);
    return seq;
  }

  /** Asks to refill at supply point `id`; our exact position goes out first. False if offline (not sent). */
  refill(id: number): boolean {
    if (!this.online) return false;
    if (this.game.down) return true;
    this.force = true;
    this.update();
    this.socket.emit('snowball:refill', id);
    this.stats.sent++;
    return true;
  }

  /** Test hook: drops the transport as a network failure would (Socket.IO then reconnects). */
  simulateDrop(): void {
    this.socket.io.engine?.close();
  }
}
