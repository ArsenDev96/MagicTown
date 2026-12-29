import { Frustum, Matrix4, Sphere, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { BOT_STATE_NAMES, BotState, type BotsMessage, type BotWire } from '../../shared/bots.ts';
import { DEFAULT_LOOKS } from '../../shared/cosmetics.ts';
import { kitFor } from '../../shared/abilities.ts';
import { wrapAngle } from '../../shared/protocol';
import { bossAt, kindAt } from '../../shared/survival.ts';
import { ZOMBIE_LOOKS, type CrowdKind } from '../character/zombieTypes';
import { PlayerCharacter } from '../character/PlayerCharacter';
import { createPlayerState, NO_SWING, type PlayerState } from '../character/PlayerState';
import type { Heightfield } from '../world/Heightfield';

/**
 * The zombie bots' crowd (Phase 3.18.3A): draws what the server simulates. A bot is the existing zombie character
 * (the same model, rig and animations as a zombie player) with a little state; there is no label, no ability
 * effects and no collision work, because bots only walk on the ground and the server has already kept them out of
 * walls. Characters are pooled, so a round with bots allocates nothing while it runs, and a bot outside the camera's
 * view is not even animated.
 *
 * Network: snapshots (BotsMessage) set each bot's target; the displayed position follows its target smoothly,
 * leading it by the bot's speed for at most MAX_LEAD seconds, so ten snapshots a second look continuous and a late
 * snapshot never makes a bot run on.
 */

const POS_RATE = 12;
const YAW_RATE = 12;
const VEL_RATE = 10;
/** Predict at most this far (s) past the last snapshot. */
const MAX_LEAD = 0.15;
/** A correction larger than this (m) teleports (a relocation) instead of gliding. */
const SNAP_DISTANCE = 4;
/** Bots with no news for this long (s) are standing still (the server stopped sending: play is off). */
const STALE_AFTER = 0.5;
/** Bots farther than this (m) from the camera are not drawn at all. */
const DRAW_DISTANCE = 110;
/**
 * Beyond FAR_DETAIL (m) a bot is drawn in far detail: body, head and arms each merged with what is worn on them (five draw calls
 * fewer for the default zombie, the same look: PlayerCharacter.setFarDetail); back inside NEAR_DETAIL the near meshes return.
 * (Before Phase 3.20.1 its hair and jacket were hidden instead, so it seemed to change clothes with the distance.)
 */
const FAR_DETAIL = 30;
const NEAR_DETAIL = 26;
/** Survival (Phase 3.19.3): a defeated zombie finishes its pop for this long (s) before it goes. */
const DEFEAT_SHOW = 0.34;

const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));

class Bot {
  readonly character = new PlayerCharacter();
  readonly state: PlayerState = createPlayerState('', 0, 0, 0, 0);
  id = 0;
  /** The latest snapshot's values. */
  tx = 0;
  tz = 0;
  tyaw = 0;
  speed = 0;
  botState: number = BotState.Idle;
  swingSeq = 0;
  updatedAt = 0;
  /** When the latest swipe started (local seconds). */
  swingAt = -NO_SWING;
  /** Whether it was drawn (and animated) last frame, and whether it is in near detail (else far detail, the same look). */
  shown = false;
  near = true;
  /** Survival's zombie type (Phase 3.19.7; a boss: Phase 3.19.9): what it wears, its size and its gait. Development bots are Normal. */
  kind: CrowdKind = 'normal';
  constructor() {
    this.character.setShadowCasting(false); // the contact-shadow blob only, like remote players
    this.character.setAppearance({ ...DEFAULT_LOOKS.zombie });
    this.character.object.visible = false;
  }

  /** Dresses a (possibly pooled) character as `kind`: only the slots that differ are swapped; geometry is shared and cached. */
  setKind(kind: CrowdKind): void {
    if (kind === this.kind) return;
    this.kind = kind;
    const z = ZOMBIE_LOOKS[kind];
    this.character.setAppearance(z.look, true);
    this.character.object.scale.setScalar(z.scale);
    this.character.gait = z.gait;
    this.character.walkSpeedRef = z.walkSpeedRef;
  }
}

export class BotCrowd {
  private ground: Heightfield;
  private readonly bots = new Map<number, Bot>();
  private readonly pool: Bot[] = [];
  /** Survival: defeated zombies finishing their pop (no longer in `bots`, so their id can return as a new zombie at once). */
  private readonly dying: { bot: Bot; until: number }[] = [];
  private lastN = -1;
  private readonly frustum = new Frustum();
  private readonly viewProjection = new Matrix4();
  private readonly sphere = new Sphere(new Vector3(), 1.6);
  private readonly primary = kitFor(null, 'zombie').primary;
  /** A bot began a swipe (the swing counter went up): the page plays the zombie swipe's sound and effect. */
  onSwipe: ((id: number, state: PlayerState) => void) | null = null;
  /** How many zombies are drawn at once (the nearest; shared/survival.ts says 16). A boss is always drawn, on top of these. */
  maxVisible = 16;
  /**
   * Phase 3.19.9: how high above the ground a boss is drawn now (rising from the ground, the jump of his slam), or 0. Asked every
   * frame for each boss shown, with his id and `now` (s).
   */
  liftOf: ((id: number, now: number) => number) | null = null;
  private readonly distances: number[] = [];
  /** The Golden Zombie's id (Phase 3.21.10; 0: none in play). */
  private golden = 0;
  /** Counters for the benchmark: bots animated and bots skipped (outside the view) in the latest update. */
  readonly stats = { animated: 0, culled: 0, snapshots: 0, ignored: 0 };

  constructor(private readonly scene: Object3D, ground: Heightfield) {
    this.ground = ground;
  }

  /** The real town's ground replaces the placeholder (the page starts before the town is built). */
  setGround(ground: Heightfield): void {
    this.ground = ground;
  }

  get size(): number {
    return this.bots.size;
  }

  /** Forgets every bot (leaving a world, a new round's world:init). Their characters go back to the pool. */
  clear(): void {
    for (const bot of this.bots.values()) this.release(bot);
    this.bots.clear();
    for (const d of this.dying) this.release(d.bot);
    this.dying.length = 0;
    this.lastN = -1;
  }

  /** Which zombie is the golden one now (0: none): it is dressed at once, whichever message came first. */
  setGolden(id: number): void {
    if (id === this.golden) return;
    const was = this.bots.get(this.golden);
    this.golden = id;
    if (was?.kind === 'golden') was.setKind('normal');
    const now = this.bots.get(id);
    if (now?.kind === 'normal') now.setKind('golden');
  }

  /**
   * Survival (Phase 3.19.3): a player's attack hit zombie `id` (the server decided): it flinches with a squash-and-pop; a defeated
   * one pops and goes (the server's Inactive that follows finds it gone). Returns where it stood, or null for a zombie not shown.
   */
  hit(id: number, defeated: boolean, now: number): { x: number; y: number; z: number } | null {
    const bot = this.bots.get(id);
    if (!bot) return null;
    bot.character.convertPop();
    const p = bot.state.position;
    const at = { x: p.x, y: p.y, z: p.z };
    if (defeated) {
      if (id === this.golden) this.golden = 0; // it falls golden; whoever gets its id next is not
      this.bots.delete(id);
      this.dying.push({ bot, until: now + DEFEAT_SHOW });
    }
    return at;
  }

  /** The ground's height at (x, z) (the boss's effects lie on it: Phase 3.19.9). */
  groundAt(x: number, z: number): number {
    return this.ground.sample(x, z);
  }

  /** Where a zombie is drawn now (feet), or null. */
  positionOf(id: number): { x: number; y: number; z: number } | null {
    const b = this.bots.get(id);
    return b ? b.state.position : null;
  }

  /**
   * Visits every zombie in play now (Phase 3.21.6, for the aiming crosshair in Survival): feet
   * positions as displayed. Defeated and dying ones are already out of this set.
   */
  forEachTarget(visit: (x: number, y: number, z: number, id: number) => void): void {
    for (const bot of this.bots.values()) {
      const p = bot.state.position;
      visit(p.x, p.y, p.z, bot.id);
    }
  }

  /** The point above a zombie's head (m), where its health bar goes (Phase 3.21.7), or null for one not shown. */
  headOf(id: number): { x: number; y: number; z: number; scale: number } | null {
    const b = this.bots.get(id);
    if (!b) return null;
    const p = b.state.position, k = b.character.object.scale.y;
    return { x: p.x, y: p.y + 1.85 * k, z: p.z, scale: k };
  }

  private release(bot: Bot): void {
    this.scene.remove(bot.character.object);
    bot.character.object.visible = false;
    bot.shown = false;
    this.pool.push(bot);
  }

  /**
   * Applies a snapshot. A numbered one older than what was applied is ignored (the stream can overtake world:init);
   * a full one (every bot) also removes the bots it does not list. `now` is in seconds.
   */
  apply(msg: BotsMessage, now: number): void {
    if (msg.n < this.lastN) {
      this.stats.ignored++;
      return;
    }
    this.lastN = msg.n;
    this.stats.snapshots++;
    if (msg.full) {
      const listed = new Set<number>();
      for (const w of msg.bots) listed.add(w[0]);
      for (const id of [...this.bots.keys()]) {
        if (!listed.has(id)) {
          this.release(this.bots.get(id)!);
          this.bots.delete(id);
        }
      }
    }
    for (const w of msg.bots) this.set(w, now);
  }

  private set(w: BotWire, now: number): void {
    const [id, x, z, yaw, speed, state, swing] = w;
    if (state === BotState.Inactive) {
      const gone = this.bots.get(id);
      if (gone) {
        this.release(gone);
        this.bots.delete(id);
      }
      return;
    }
    let bot = this.bots.get(id);
    if (!bot) {
      bot = this.pool.pop() ?? new Bot();
      bot.id = id;
      this.bots.set(id, bot);
      this.scene.add(bot.character.object);
      const s = bot.state;
      s.position.x = x;
      s.position.z = z;
      s.position.y = this.ground.sample(x, z);
      s.yaw = yaw;
      s.velocity.x = s.velocity.z = 0;
      bot.swingSeq = swing; // a swipe before we saw it is not replayed
      bot.swingAt = -NO_SWING;
      bot.shown = false;
    }
    const kind = bossAt(w[7]) ?? kindAt(w[7]);
    bot.setKind(kind === 'normal' && id === this.golden ? 'golden' : kind); // a slot reused for another type (Survival replacements) is dressed anew; the same type: nothing to do
    bot.tx = x;
    bot.tz = z;
    bot.tyaw = yaw;
    bot.speed = speed;
    bot.botState = state;
    bot.updatedAt = now;
    if (swing !== bot.swingSeq) {
      bot.swingSeq = swing;
      bot.swingAt = now;
      this.onSwipe?.(id, bot.state);
    }
  }

  /** Advances every bot's displayed position and animation. `now` in seconds; the camera decides which bots are on screen. */
  update(dt: number, now: number, camera: PerspectiveCamera): void {
    // Defeated zombies: standing still while their pop plays, then gone.
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      if (now >= d.until) {
        this.release(d.bot);
        this.dying.splice(i, 1);
        continue;
      }
      const s = d.bot.state;
      s.velocity.x = s.velocity.z = 0;
      s.anim = 'idle';
      if (d.bot.shown) d.bot.character.update(s, dt);
    }
    if (this.bots.size === 0) return;
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);
    const cam = camera.position;
    // At most `maxVisible` zombies are drawn and animated: the nearest ones (the rest keep walking, unseen). Survival's crowd can be 24.
    // A boss (Phase 3.19.9) is always drawn and does not take one of those places.
    let cutoff = Infinity;
    let bosses = 0;
    for (const b of this.bots.values()) if (b.kind === 'king') bosses++;
    if (this.bots.size - bosses > this.maxVisible) {
      const d = this.distances;
      d.length = 0;
      for (const b of this.bots.values()) if (b.kind !== 'king') d.push((b.tx - cam.x) ** 2 + (b.tz - cam.z) ** 2);
      d.sort((p, q) => p - q);
      cutoff = d[this.maxVisible - 1];
    }
    let animated = 0, culled = 0;
    for (const b of this.bots.values()) {
      const s = b.state;
      const age = now - b.updatedAt;
      const stale = age > STALE_AFTER;
      const speed = stale ? 0 : b.speed;
      // The target: the latest position plus a short lead along its heading.
      const lead = Math.min(age, MAX_LEAD) * speed;
      const px = b.tx + Math.sin(b.tyaw) * lead, pz = b.tz + Math.cos(b.tyaw) * lead;
      const ex = px - s.position.x, ez = pz - s.position.z;
      if (ex * ex + ez * ez > SNAP_DISTANCE * SNAP_DISTANCE) {
        s.position.x = px;
        s.position.z = pz;
      } else {
        const k = 1 - Math.exp(-POS_RATE * dt);
        s.position.x += ex * k;
        s.position.z += ez * k;
      }
      s.position.y = this.ground.sample(s.position.x, s.position.z);
      s.ground = s.position.y;
      const boss = b.kind === 'king';
      if (boss && this.liftOf) s.position.y += this.liftOf(b.id, now);
      s.yaw = wrapAngle(s.yaw + wrapAngle(b.tyaw - s.yaw) * (1 - Math.exp(-YAW_RATE * dt)));
      s.velocity.x = damp(s.velocity.x, Math.sin(b.tyaw) * speed, VEL_RATE, dt);
      s.velocity.z = damp(s.velocity.z, Math.cos(b.tyaw) * speed, VEL_RATE, dt);

      // Far or off screen: nothing to draw, nothing to animate.
      this.sphere.center.set(s.position.x, s.position.y + 0.9 * b.character.object.scale.y, s.position.z);
      this.sphere.radius = 1.6 * b.character.object.scale.y;
      const dx = s.position.x - cam.x, dz = s.position.z - cam.z;
      const visible = dx * dx + dz * dz < DRAW_DISTANCE * DRAW_DISTANCE && (boss || (b.tx - cam.x) ** 2 + (b.tz - cam.z) ** 2 <= cutoff) && this.frustum.intersectsSphere(this.sphere);
      if (!visible) {
        if (b.shown) {
          b.shown = false;
          b.character.object.visible = false;
        }
        culled++;
        continue;
      }
      if (!b.shown) {
        b.shown = true;
        b.character.object.visible = true;
      }
      const d2 = dx * dx + dz * dz;
      if (b.near ? d2 > FAR_DETAIL * FAR_DETAIL : d2 < NEAR_DETAIL * NEAR_DETAIL) {
        b.near = !b.near;
        b.character.setFarDetail(!b.near);
      }
      s.anim = Math.hypot(s.velocity.x, s.velocity.z) > 0.15 ? 'walk' : 'idle';
      s.swingTime = Math.min(now - b.swingAt, NO_SWING);
      s.down = false;
      s.protectTime = 0;
      s.blaster = 0;
      s.snowballs = 0;
      s.throwTime = NO_SWING;
      s.primary = this.primary;
      s.special = null;
      s.specialTime = NO_SWING;
      b.character.update(s, dt);
      animated++;
    }
    this.stats.animated = animated;
    this.stats.culled = culled;
  }

  /** Visits every bot for the footsteps (Phase 3.11): the same visitor shape as the remote players'. */
  forEachCharacter(visit: (c: { id: number; character: PlayerCharacter; state: PlayerState }) => void): void {
    for (const b of this.bots.values()) if (b.shown) visit({ id: b.id, character: b.character, state: b.state });
  }

  /** Visits every bot for the mini-map: displayed position and facing (they are zombies). */
  forEachMarker(visit: (id: number, x: number, z: number, yaw: number) => void): void {
    for (const b of this.bots.values()) visit(b.id, b.state.position.x, b.state.position.z, b.state.yaw);
  }

  /** Debug and test view. */
  describe(): { id: number; x: number; z: number; y: number; yaw: number; speed: number; state: string; swing: number; anim: string; shown: boolean; targetX: number; targetZ: number; far: boolean; drawCalls: number; kind: CrowdKind; scale: number; jacket: string; hair: string; hat: string; clothing: string; steps: number }[] {
    return [...this.bots.values()].map((b) => ({
      kind: b.kind, scale: b.character.object.scale.x, jacket: b.character.appearance.jacket, hair: b.character.appearance.hair, steps: b.character.steps,
      hat: b.character.appearance.hat, clothing: b.character.appearance.clothing, y: b.state.position.y,
      id: b.id, x: b.state.position.x, z: b.state.position.z, yaw: b.state.yaw, speed: Math.hypot(b.state.velocity.x, b.state.velocity.z),
      state: BOT_STATE_NAMES[b.botState] ?? '?', swing: b.swingSeq, anim: b.state.anim, shown: b.shown, targetX: b.tx, targetZ: b.tz,
      far: !b.near, drawCalls: b.character.describeDetail().meshes,
    }));
  }
}
