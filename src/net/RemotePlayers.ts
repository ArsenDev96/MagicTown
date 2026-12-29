import { Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { wrapAngle, type MovedMessage, type PlayerId, type PlayerInfo, type RespawnMessage, type SwungMessage } from '../../shared/protocol';
import { sanitizeLook, type Look } from '../../shared/cosmetics.ts';
import { isTeamId, kitFor, moveSpeedFactor, type PrimaryId, type SpecialId } from '../../shared/abilities.ts';
import type { TeamId } from '../../shared/modes.ts';
import { isWeaponId, type WeaponId } from '../../shared/weapons.ts';
import { TEAM_ICON, TEAM_NAME } from '../ui/teamIcons';
import { bodySwatch } from '../character/cosmetics/bodyColors';
import { PlayerCharacter } from '../character/PlayerCharacter';
import { DEFAULT_TUNING, jumpPhysics } from '../character/PlayerController';
import { createPlayerState, NO_SWING, type PlayerState } from '../character/PlayerState';
import { AbilityEffects } from '../fx/AbilityEffects';
import { createFlameEmitter, type MagicFlames } from '../fx/MagicFlames';
import { ROOF_MAX_SLOPE, roofStepOffset, STEP_UP, type CollisionWorld } from '../world/CollisionWorld';
import type { Heightfield } from '../world/Heightfield';

/** Corrections larger than this (m) teleport instead of gliding across the map. */
const SNAP_DISTANCE = 6;
/** Predict at most this far (s) past the last update, so a lagging player never drifts far. */
const MAX_EXTRAPOLATION = 0.2;
/** No update for this long (s) while moving → treat as stopped (sender froze or lost connection). */
const STALE_AFTER = 0.6;
/** Exponential smoothing rates (1/s): frame-rate independent. */
const POS_RATE = 12;
const YAW_RATE = 14;
const VEL_RATE = 10;

/**
 * Overhead name labels (Phase 3.7) sit on top of a vertical cylinder that holds the character and
 * whatever it carries, so they never cover it from any camera angle:
 * - height (m above the feet): the highest point, 1.47 m (the axe raised during a jump); 1.58 m
 *   while ability badges circle the head (their top ~1.57 m). Eased between the two.
 * - radius: seen from above (or below), parts away from the axis reach higher on screen than the
 *   top point, e.g. the axe swung forward. 0.6 m holds all of them for views up to 75° steep.
 * The shield bubble needs no extra height: its outline stays inside this cylinder at every angle.
 * Measured on the real meshes over swings, jumps and sprints.
 */
const LABEL_HEIGHT = 1.48;
const LABEL_HEIGHT_BADGES = 1.58;
const LABEL_RADIUS = 0.6;
const LABEL_LIFT_RATE = 8;
/** Labels are fully opaque up to this distance (m), then fade out until LABEL_MAX_DISTANCE. */
const LABEL_FADE_START = 28;
const LABEL_MAX_DISTANCE = 40;
/** Shown at full size up close; shrinks a little with distance, never below this scale (readable). */
const LABEL_NEAR = 10;
const LABEL_FAR = 32;
const LABEL_MIN_SCALE = 0.85;
/** Seconds to fade in or out when a label becomes hidden by / visible from behind an obstacle. */
const LABEL_FADE_TIME = 0.15;
/** Seconds between occlusion ray tests per label (staggered). */
const OCCLUSION_INTERVAL = 0.2;
/** The last metres before the label point never count as blocking (the label sits above the head). */
const OCCLUSION_MARGIN = 0.4;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));

/** Jumps (Phase 3.2): remote arcs are predicted with the same gravity as the local player. */
const GRAVITY = jumpPhysics(DEFAULT_TUNING).gravity;
const HEAD = DEFAULT_TUNING.headHeight;
/** Never predict an arc longer than this (s) without news. */
const MAX_AIR_PREDICTION = 1.2;
/** How fast a vertical correction from a new message is blended away (1/s). */
const Y_CORRECTION_RATE = 20;

class RemotePlayer {
  readonly character = new PlayerCharacter();
  readonly state: PlayerState = createPlayerState('', 0, 0, 0, 0);
  readonly label = document.createElement('div');
  private readonly dot = document.createElement('i');
  private readonly nameText = document.createTextNode('');
  /** Team icon in the label (Phase 3.16; hidden without a team). */
  private readonly teamIcon = document.createElement('i');

  id: PlayerId = 0;
  seq = -1;
  // Latest network target.
  tx = 0;
  tz = 0;
  tyaw = 0;
  tvx = 0;
  tvz = 0;
  /** Vertical: height and vertical speed in the latest message (tvy ≠ 0 = in the air). */
  ty = 0;
  tvy = 0;
  /** Displayed minus predicted height right after a message, decayed to 0 (no vertical pops). */
  yOff = 0;
  updatedAt = 0;
  /** Last swing counter seen (duplicates and older swings are ignored). */
  swingSeq = -1;
  /** Local arrival time of the latest swing (s); the animation plays from here. */
  swingAt = -NO_SWING;
  /** Knockout game: knocked out (hidden until the server's respawn) and protection end (local s). */
  down = false;
  protectUntil = 0;
  /** Power-ups (Phase 3.5/3.6): when each ability ends, local s ([speed, jump, shield, flame]; 0 = none). */
  readonly abilityUntil: [number, number, number, number] = [0, 0, 0, 0];
  readonly effects = new AbilityEffects();
  /** Flame Blaster puffs (Phase 3.6). */
  readonly flame = createFlameEmitter();
  /** Snowballs carried (Phase 3.10) and when the latest throw arrived (local s). */
  snow = 0;
  throwAt = -NO_SWING;
  /** Team modes (Phase 3.16): team, abilities, and the special shown (local arrival time). */
  team: TeamId | null = null;
  primary: PrimaryId = 'energy-pulse';
  /** Survival (Phase 3.21.8): the weapon this player carries instead of the species' primary (null: every other mode). */
  weapon: WeaponId | null = null;
  specialKind: SpecialId | null = null;
  specialAt = -NO_SWING;

  /** Label state (Phase 3.7): displayed at all, on screen last frame, behind an obstacle. */
  labelShown = false;
  onScreen = false;
  occluded = false;
  occlusionTimer = 0;
  /** Obstacle fade (0 hidden … 1 visible) and the label's current height above the feet (m). */
  labelAlpha = 0;
  labelLift = LABEL_HEIGHT;
  labelLiftTarget = LABEL_HEIGHT;
  /** Last values written to the DOM (writes are skipped while these don't change). */
  lx = NaN;
  ly = NaN;
  ls = NaN;
  lo = NaN;

  constructor() {
    this.character.setShadowCasting(false); // contact-shadow blob only
    this.label.className = 'name-label';
    this.label.hidden = true;
    const inner = document.createElement('span');
    const nick = document.createElement('b'); // nickname as a plain text node, never HTML
    nick.className = 'nick';
    nick.append(this.nameText);
    this.teamIcon.className = 'team-icon';
    this.teamIcon.hidden = true;
    inner.append(this.teamIcon, this.dot, nick);
    this.label.append(inner);
  }

  /** (Re)initialises from a full player record; places the character immediately. */
  reset(info: PlayerInfo, now: number, ground: Heightfield): void {
    this.id = info.id;
    this.state.id = String(info.id);
    this.seq = info.seq;
    this.swingSeq = info.swing;
    this.swingAt = -NO_SWING; // a swing that happened before we saw this player is not replayed
    this.state.swingTime = NO_SWING;
    this.down = info.down > 0;
    this.protectUntil = info.protect > 0 ? now + info.protect / 1000 : 0;
    this.snow = info.snow ?? 0;
    this.throwAt = -NO_SWING;
    for (let i = 0; i < this.abilityUntil.length; i++) {
      const left = info.abilities?.[i] ?? 0;
      this.abilityUntil[i] = left > 0 ? now + left / 1000 : 0;
    }
    this.nameText.data = info.name;
    this.weapon = isWeaponId(info.weapon) ? info.weapon : null;
    this.setLook(sanitizeLook(info.look));
    this.setTeam(isTeamId(info.team) ? info.team : null);
    this.specialKind = null;
    this.specialAt = -NO_SWING;
    this.setTarget(info.x, info.z, info.yaw, info.vx, info.vz, now);
    const s = this.state;
    s.position.x = info.x;
    s.position.z = info.z;
    s.position.y = info.vy !== 0 ? info.y : ground.sample(info.x, info.z);
    this.ty = info.y;
    this.tvy = info.vy;
    this.yOff = 0;
    s.yaw = info.yaw;
    s.velocity.x = info.vx;
    s.velocity.z = info.vz;
    this.updateLabelLift(now);
    this.resetLabel();
  }

  /** Appearance (Phase 3.8): the character's cosmetics and the label's colour dot. */
  setLook(look: Look): void {
    this.character.setAppearance(look);
    this.primary = this.weapon ?? kitFor(this.team, look.species).primary; // the species decides the abilities (Phase 3.16.5)
    this.dot.style.background = bodySwatch(look.body);
  }

  /**
   * Team (Phase 3.16): the label's icon and colour (ally or opponent is set by RemotePlayers), the
   * ground marker, and the team's primary ability. The player's own colours are kept.
   */
  setTeam(team: TeamId | null): void {
    this.team = team;
    this.primary = this.weapon ?? kitFor(team, this.character.species).primary;
    // Phase 3.20: a zombie in a team mode moves faster; its walk and sprint poses follow its real speeds (base x the factor).
    const k = moveSpeedFactor(team);
    this.character.walkSpeedRef = DEFAULT_TUNING.walkSpeed * k;
    this.character.sprintSpeedRef = DEFAULT_TUNING.sprintSpeed * k;
    this.teamIcon.hidden = !team;
    if (team) {
      this.teamIcon.innerHTML = TEAM_ICON[team];
      this.teamIcon.title = TEAM_NAME[team];
    }
    this.label.classList.toggle('team-aliens', team === 'aliens');
    this.label.classList.toggle('team-zombies', team === 'zombies');
    this.character.setTeam(team);
  }

  /**
   * Label height for the abilities and accessories shown now: above the speed / jump badges, if
   * any, and above the top of tall hats and antlers (Phase 3.8).
   */
  updateLabelLift(now: number): void {
    const u = this.abilityUntil;
    const base = u[0] > now || u[1] > now ? LABEL_HEIGHT_BADGES : LABEL_HEIGHT;
    this.labelLiftTarget = Math.max(base, this.character.accessoryTop);
  }

  /**
   * The label fades in from nothing after its first occlusion test (never flashes through a wall),
   * at the height for the abilities shown right now.
   */
  resetLabel(): void {
    this.occlusionTimer = 0;
    this.occluded = false;
    this.onScreen = false;
    this.labelAlpha = 0;
    this.labelLift = this.labelLiftTarget;
    this.lx = this.ly = this.ls = this.lo = NaN;
  }

  setTarget(x: number, z: number, yaw: number, vx: number, vz: number, now: number): void {
    this.tx = x;
    this.tz = z;
    this.tyaw = yaw;
    this.tvx = vx;
    this.tvz = vz;
    this.updatedAt = now;
  }
}

/**
 * Remote characters (aliens and zombies) driven by network updates. Objects are pooled and
 * reused: movement updates only change target numbers, never the scene graph.
 */
export class RemotePlayers {
  /** Flame Blaster particles (Phase 3.6), shared with the local player; set by the game. */
  flames: MagicFlames | null = null;
  /**
   * The local player's id (set on world:init). Never shown as a remote player, so we never see our
   * own character or overhead nickname even if a stale copy of ourselves were ever announced.
   */
  selfId: PlayerId = -1;
  private readonly players = new Map<PlayerId, RemotePlayer>();
  private readonly pool: RemotePlayer[] = [];
  private readonly probe = { x: 0, z: 0 };
  private readonly v = new Vector3();

  constructor(
    private readonly scene: Object3D,
    private ground: Heightfield,
    private world: CollisionWorld,
    private readonly labelLayer: HTMLElement,
    private ceiling: Heightfield | null = null,
  ) {}

  /**
   * The real town replaces the placeholder this was built with (Phase 3.18.2B: the page starts, and the lobby works,
   * before the town has loaded; remote players only exist in a round, which waits for the town).
   */
  setWorld(ground: Heightfield, world: CollisionWorld, ceiling: Heightfield | null): void {
    this.ground = ground;
    this.world = world;
    this.ceiling = ceiling;
  }

  get size(): number {
    return this.players.size;
  }

  /** Replaces the whole set (on world:init), reusing existing characters. */
  sync(list: PlayerInfo[], now: number): void {
    const keep = new Set(list.map((p) => p.id));
    for (const id of [...this.players.keys()]) if (!keep.has(id) || id === this.selfId) this.remove(id);
    for (const p of list) this.upsert(p, now);
  }

  upsert(info: PlayerInfo, now: number): void {
    if (info.id === this.selfId) return;
    let r = this.players.get(info.id);
    if (!r) {
      r = this.pool.pop() ?? new RemotePlayer();
      this.players.set(info.id, r);
      this.scene.add(r.character.object, r.effects.object);
      this.labelLayer.append(r.label);
    }
    r.reset(info, now, this.ground);
    this.markAlly(r);
  }

  remove(id: PlayerId): void {
    const r = this.players.get(id);
    if (!r) return;
    this.players.delete(id);
    this.scene.remove(r.character.object, r.effects.object);
    r.label.remove();
    r.label.hidden = true;
    r.labelShown = false;
    this.pool.push(r);
  }

  clear(): void {
    for (const id of [...this.players.keys()]) this.remove(id);
  }

  applyMove(m: MovedMessage, now: number): void {
    const r = this.players.get(m[0]);
    if (!r || m[1] <= r.seq) return; // unknown player or outdated update
    r.seq = m[1];
    r.setTarget(m[2], m[4], m[5], m[6], m[7], now);
    // A jump arc restarts from this message; keep the displayed height continuous.
    r.yOff = m[8] !== 0 && r.state.airborne ? r.state.position.y - m[3] : 0;
    r.ty = m[3];
    r.tvy = m[8] ?? 0;
  }

  /**
   * Starts a remote player's swing animation now (the message arrives ~one network delay late).
   * Returns false for an unknown player, a duplicate or an out-of-date swing (nothing to show).
   */
  applySwing(m: SwungMessage, now: number): boolean {
    const r = this.players.get(m[0]);
    if (!r || m[1] <= r.swingSeq) return false;
    r.swingSeq = m[1];
    r.swingAt = now;
    r.protectUntil = 0; // swinging ends spawn protection (the server does the same)
    return true;
  }

  /** Whether remote player `id` has ability `index` (ABILITY_KINDS order) at `now`. */
  hasAbility(id: PlayerId, index: number, now: number): boolean {
    return (this.players.get(id)?.abilityUntil[index] ?? 0) > now;
  }

  /** Visits every remote character in play (Phase 3.11: their footsteps, jumps and landings). */
  forEachCharacter(visit: (c: { id: number; character: PlayerCharacter; state: PlayerState }) => void): void {
    for (const r of this.players.values()) if (!r.down) visit(r);
  }

  /** Visits every remote player for the mini-map (Phase 3.16.7): displayed position and facing, team, and whether knocked out. */
  forEachMarker(visit: (id: PlayerId, x: number, z: number, yaw: number, team: TeamId | null, down: boolean) => void): void {
    for (const [id, r] of this.players) visit(id, r.state.position.x, r.state.position.z, r.state.yaw, r.team, r.down);
  }

  /** A remote player's displayed state (null if unknown): position and facing for effects. */
  stateOf(id: PlayerId): PlayerState | null {
    return this.players.get(id)?.state ?? null;
  }

  /** Where a remote player is displayed (null if unknown). */
  positionOf(id: PlayerId): PlayerState['position'] | null {
    return this.players.get(id)?.state.position ?? null;
  }

  /**
   * Where a remote player's health bar goes (Phase 3.21.7): the point above their name label's anchor, or null while they are unknown or down.
   * The bar is drawn over the name, so the name stays readable.
   */
  barSpot(id: PlayerId): { x: number; y: number; z: number } | null {
    const r = this.players.get(id);
    if (!r || r.down) return null;
    const p = r.state.position;
    return { x: p.x, y: p.y + r.labelLift, z: p.z };
  }

  /** A remote player took a hit (Phase 3.21.7): the short squash-and-pop, a subtle flinch. */
  flinch(id: PlayerId): void {
    const r = this.players.get(id);
    if (r && !r.down) r.character.convertPop();
  }

  /** A remote player was tagged: hides it. Returns where it stood (for the star effect), or null. */
  knockOut(id: PlayerId): PlayerState['position'] | null {
    const r = this.players.get(id);
    if (!r) return null;
    r.down = true;
    r.protectUntil = 0;
    r.snow = 0; // a knockout empties the snowball pockets
    r.abilityUntil.fill(0); // abilities end when tagged
    r.tvx = r.tvz = 0;
    return r.state.position;
  }

  /** A remote player respawned: appears at once at the new spot (no glide across the map). */
  respawn(m: RespawnMessage, now: number): void {
    const r = this.players.get(m[0]);
    if (!r) return;
    r.down = false;
    r.protectUntil = now + m[5] / 1000;
    r.abilityUntil.fill(0);
    r.setTarget(m[1], m[3], m[4], 0, 0, now);
    const s = r.state;
    s.position.x = m[1];
    s.position.z = m[3];
    s.position.y = this.ground.sample(m[1], m[3]);
    s.yaw = m[4];
    s.velocity.x = s.velocity.z = 0;
    r.tvy = 0;
    r.yOff = 0;
    s.airborne = false;
    s.vy = 0;
    r.updateLabelLift(now);
    r.resetLabel(); // fresh occlusion test at the new spot, then a quick fade-in
  }

  /** A remote player changed their appearance (Phase 3.8). The label eases to its new height. */
  setLook(id: PlayerId, look: Look): void {
    this.players.get(id)?.setLook(look);
  }

  /** Our own team (Phase 3.16): labels say whether each player is a team mate or an opponent. */
  setMyTeam(team: TeamId | null): void {
    this.myTeam = team;
    for (const r of this.players.values()) this.markAlly(r);
  }

  private myTeam: TeamId | null = null;

  private markAlly(r: RemotePlayer): void {
    r.label.classList.toggle('ally', !!r.team && r.team === this.myTeam);
    r.label.classList.toggle('foe', !!r.team && !!this.myTeam && r.team !== this.myTeam);
  }

  /**
   * A remote player used a special ability (Phase 3.16): the animation starts now; a Teleport moves
   * them at once to (x, y, z) (no glide across the map). Returns false for an unknown player.
   */
  applySpecial(id: PlayerId, kind: SpecialId, x: number, y: number, z: number, now: number): boolean {
    const r = this.players.get(id);
    if (!r || r.down) return false;
    r.specialKind = kind;
    r.specialAt = now;
    r.protectUntil = 0;
    if (kind === 'teleport') {
      r.setTarget(x, z, r.tyaw, 0, 0, now);
      const s = r.state;
      s.position.x = x;
      s.position.z = z;
      s.position.y = y;
      s.velocity.x = s.velocity.z = 0;
      r.ty = y;
      r.tvy = 0;
      r.yOff = 0;
      s.airborne = false;
      s.vy = 0;
      r.resetLabel();
    }
    return true;
  }

  /** Where the Plasma or Arc Blaster in a remote player's hand shoots from (Phase 3.21.8), written to `pos`; false when not known. */
  muzzleOf(id: PlayerId, pos: Vector3): boolean {
    return this.players.get(id)?.character.muzzleOrigin(pos) ?? false;
  }

  /** A remote player's team and primary (tests, effects). */
  kitOf(id: PlayerId): { team: TeamId | null; primary: PrimaryId } | null {
    const r = this.players.get(id);
    return r ? { team: r.team, primary: r.primary } : null;
  }

  /** Snowballs (Phase 3.10): a remote player's count changed (refill, or the server's word). */
  setSnow(id: PlayerId, count: number): void {
    const r = this.players.get(id);
    if (r) r.snow = count;
  }

  /** A remote player threw a snowball (arrived now, `elapsed` s after the throw): the throw plays, they have `left`. */
  applyThrow(id: PlayerId, left: number, now: number, elapsed: number): void {
    const r = this.players.get(id);
    if (!r) return;
    r.snow = left;
    r.throwAt = now - elapsed;
    r.protectUntil = 0; // throwing ends spawn protection (the server does the same)
  }

  /**
   * Visits every remote player a snowball could hit right now (Phase 3.10, for drawing hits): in
   * play, not protected, not shielded; `skip` (the thrower) excluded. Feet positions as displayed.
   */
  forEachTarget(skip: PlayerId, now: number, visit: (t: { id: number; x: number; y: number; z: number }) => void): void {
    const t = this.target;
    for (const r of this.players.values()) {
      if (r.id === skip || r.down || r.protectUntil > now || r.abilityUntil[2] > now) continue;
      t.id = r.id; t.x = r.state.position.x; t.y = r.state.position.y; t.z = r.state.position.z;
      visit(t);
    }
  }

  /**
   * Visits every remote player the local player could tag right now (Phase 3.21.6, for the aiming
   * crosshair): in play, not protected, not shielded, and an opponent — everyone in Free-for-All (no
   * team), only the other team in a team mode. Feet positions as displayed. Same team rule as the
   * labels' ally/foe and the server's canTag.
   */
  forEachFoe(now: number, visit: (t: { id: number; x: number; y: number; z: number }) => void): void {
    const t = this.target;
    for (const r of this.players.values()) {
      if (r.down || r.protectUntil > now || r.abilityUntil[2] > now) continue;
      if (this.myTeam !== null && (r.team === null || r.team === this.myTeam)) continue; // team mate (or teamless) in a team mode
      t.id = r.id; t.x = r.state.position.x; t.y = r.state.position.y; t.z = r.state.position.z;
      visit(t);
    }
  }

  /** Is this remote player an opponent of ours (Phase 3.21.7: enemy bars)? Everyone in Free-for-All, the other team in a team mode, nobody in Survival. */
  isFoe(id: PlayerId): boolean {
    const r = this.players.get(id);
    if (!r) return false;
    return !(this.myTeam !== null && (r.team === null || r.team === this.myTeam));
  }

  private readonly target = { id: 0, x: 0, y: 0, z: 0 };

  /** A remote player got a power-up ability (index in ABILITY_KINDS) until `until` (local s). */
  setAbility(id: PlayerId, index: number, until: number): void {
    const r = this.players.get(id);
    if (r) r.abilityUntil[index] = until;
  }

  /** Advances interpolation and animation. `now` in seconds. */
  update(dt: number, now: number): void {
    const radius = DEFAULT_TUNING.radius;
    for (const r of this.players.values()) {
      const s = r.state;
      const age = now - r.updatedAt;
      const stale = age > STALE_AFTER;

      // Bounded prediction: last position + velocity × min(age, 0.2 s), kept out of solids.
      const lead = Math.min(age, MAX_EXTRAPOLATION);
      let px = r.tx, pz = r.tz;
      if (lead > 0 && (r.tvx !== 0 || r.tvz !== 0)) {
        this.probe.x = px + r.tvx * lead;
        this.probe.z = pz + r.tvz * lead;
        // Height-aware, like the sender. On a roof, judged from the roof under the predicted spot
        // (a slope rises over the predicted distance; Phase 3.5.1).
        const standY = this.world.roofBelow(this.probe.x, this.probe.z, r.ty + STEP_UP + ROOF_MAX_SLOPE * Math.hypot(r.tvx, r.tvz) * lead);
        this.world.resolveCircle(this.probe, radius, s.position.y, undefined, Math.max(s.position.y, standY));
        px = this.probe.x;
        pz = this.probe.z;
      }

      const ox = s.position.x, oz = s.position.z, prevGround = s.ground;
      const ex = px - s.position.x, ez = pz - s.position.z;
      if (ex * ex + ez * ez > SNAP_DISTANCE * SNAP_DISTANCE) {
        s.position.x = px;
        s.position.z = pz;
      } else {
        const k = 1 - Math.exp(-POS_RATE * dt);
        s.position.x += ex * k;
        s.position.z += ez * k;
      }

      // Vertical: in the air, predict the arc from the last message (same gravity as the sender,
      // stopped by ceilings, landing on the ground here); on the ground, follow it as before.
      // Surfaces (bench, van roof...) are looked up at the network position, so a player standing
      // on one is drawn on it even while the smoothed position is still catching up: on a surface,
      // at the last *reported* spot (it matches the reported height; extrapolating could run past a
      // roof edge before the sender actually steps off); in the air, along the predicted arc.
      // Roofs (Phase 3.5.1) are followed at the drawn position instead: their slopes are
      // continuous, so the feet stay on the roof while the position catches up.
      const hf = this.ground.sample(s.position.x, s.position.z);
      let onRoof = false;
      const withRoof = (base: number, roofTop: number) => {
        const roof = this.world.roofBelow(s.position.x, s.position.z, roofTop);
        onRoof = roof > base;
        return onRoof ? roof : base;
      };
      const standing = () => withRoof(
        Math.max(hf, this.world.surfaceBelow(r.tx, r.tz, r.ty + STEP_UP)),
        r.ty + STEP_UP + ROOF_MAX_SLOPE * Math.hypot(s.position.x - r.tx, s.position.z - r.tz),
      );
      let gy = r.tvy !== 0 ? withRoof(Math.max(hf, this.world.surfaceBelow(px, pz, s.position.y + 0.05)), s.position.y + 0.05) : standing();
      let air = false;
      if (r.tvy !== 0) {
        const a = Math.min(age, MAX_AIR_PREDICTION);
        let py = r.ty + r.tvy * a - 0.5 * GRAVITY * a * a;
        let vy = r.tvy - GRAVITY * a;
        const ceil = this.ceiling ? this.ceiling.nearest(s.position.x, s.position.z) : Infinity;
        if (ceil > Math.max(s.position.y + 0.3, onRoof ? gy + 0.6 : -Infinity) && py + HEAD > ceil) {
          py = Math.max(gy, ceil - HEAD);
          if (vy > 0) vy = 0;
        }
        r.yOff *= Math.exp(-Y_CORRECTION_RATE * dt);
        if ((py <= gy && vy <= 0) || a >= MAX_AIR_PREDICTION) {
          r.tvy = 0; // landed (by prediction; the sender's landing message confirms it)
          r.ty = gy; // standing on what we landed on
          s.vy = vy; // impact speed, for the landing squash
        } else {
          air = true;
          s.vy = vy;
          s.position.y = Math.max(gy, py + r.yOff);
        }
      }
      if (!air && r.tvy === 0) gy = standing();
      s.ground = gy;
      s.airborne = air;
      if (!air) {
        // On a roof, exactly on its slope at the drawn position (a small step between two roofs is
        // eased in, like the sender); elsewhere as before.
        const slope = ROOF_MAX_SLOPE * Math.hypot(s.position.x - ox, s.position.z - oz);
        if (onRoof && Math.abs(gy - s.position.y) <= 1) s.position.y = gy + roofStepOffset(s.position.y - prevGround, gy - prevGround, slope, dt);
        else s.position.y = Math.abs(gy - s.position.y) > 1 ? gy : damp(s.position.y, gy, 20, dt);
        if (r.tvy === 0 && s.position.y - gy < 0.01) s.vy = 0;
      }

      s.yaw = wrapAngle(s.yaw + wrapAngle(r.tyaw - s.yaw) * (1 - Math.exp(-YAW_RATE * dt)));
      s.velocity.x = damp(s.velocity.x, stale ? 0 : r.tvx, VEL_RATE, dt);
      s.velocity.z = damp(s.velocity.z, stale ? 0 : r.tvz, VEL_RATE, dt);
      s.anim = Math.hypot(s.velocity.x, s.velocity.z) > 0.15 ? 'walk' : 'idle';
      // Wall-clock based: if this tab was hidden when a swing arrived, it is not replayed late.
      s.swingTime = Math.min(now - r.swingAt, NO_SWING);
      s.down = r.down;
      s.protectTime = Math.max(0, r.protectUntil - now);
      const u = r.abilityUntil;
      s.blaster = Math.max(0, u[3] - now);
      s.snowballs = r.snow;
      s.throwTime = Math.min(now - r.throwAt, NO_SWING);
      s.primary = r.primary;
      s.special = r.specialKind;
      s.specialTime = Math.min(now - r.specialAt, NO_SWING);
      r.updateLabelLift(now);
      r.character.update(s, dt);
      r.effects.update(s, u[0] - now, u[1] - now, u[2] - now, now);
      this.flames?.follow(r.flame, r.character, s, dt, false);
    }
  }

  /** The most name labels shown at once (the nearest ones); 0: all. On a phone the names of a crowd pile up over each other (Phase 3.21.7A). */
  labelLimit = 0;

  /**
   * Positions the HTML name labels (native resolution, independent of the 3D render scale).
   * Call after rendering so the camera matrices are current.
   */
  updateLabels(camera: PerspectiveCamera, dt: number): void {
    if (this.players.size === 0) return;
    const w = window.innerWidth, h = window.innerHeight;
    const cam = camera.position;
    const fade = dt / LABEL_FADE_TIME;
    const liftK = 1 - Math.exp(-LABEL_LIFT_RATE * dt);
    const focal = camera.projectionMatrix.elements[5] * h * 0.5; // px per metre at 1 m depth
    // Beyond the limit, the farther names fade out (the nearest keep theirs).
    let crowded: Set<RemotePlayer> | null = null;
    if (this.labelLimit > 0 && this.players.size > this.labelLimit) {
      const near = [...this.players.values()].filter((r) => !r.down).map((r) => ({ r, d: Math.hypot(r.state.position.x - cam.x, r.state.position.y - cam.y, r.state.position.z - cam.z) }));
      if (near.length > this.labelLimit) crowded = new Set(near.sort((a, b) => a.d - b.d).slice(0, this.labelLimit).map((n) => n.r));
    }
    for (const r of this.players.values()) {
      const p = r.state.position;
      r.labelLift += (r.labelLiftTarget - r.labelLift) * liftK;
      // Anchored to the smoothed, displayed position (walking, sprinting, jump arcs, roofs), not to
      // the bobbing body, so the text glides instead of jittering.
      const ly = p.y + r.labelLift;
      const dx = p.x - cam.x, dy = ly - cam.y, dz = p.z - cam.z;
      const dist = Math.hypot(dx, dy, dz);
      let onScreen = !r.down && dist < LABEL_MAX_DISTANCE && dist > 0.01;
      let sx = 0, sy = 0;
      if (onScreen) {
        const v = this.v.set(p.x, ly, p.z).applyMatrix4(camera.matrixWorldInverse);
        const depth = -v.z;
        if (depth < camera.near) onScreen = false; // behind the camera
        else {
          v.applyMatrix4(camera.projectionMatrix);
          sx = (v.x * 0.5 + 0.5) * w;
          // Top of the cylinder's outline: the top point, lifted by radius × sin(view elevation).
          sy = (-v.y * 0.5 + 0.5) * h - (LABEL_RADIUS * Math.abs(dy) / dist) * (focal / depth);
          if (sx < -100 || sx > w + 100 || sy < -40 || sy > h + 40) onScreen = false;
        }
      }
      if (r.down) r.labelAlpha = 0; // fades back in after the respawn
      if (onScreen) {
        // Hidden behind buildings, roofs and tree canopies: a cheap ray test a few times a second,
        // and at once when the label comes back on screen (its old result may be stale).
        r.occlusionTimer = r.onScreen ? r.occlusionTimer - dt : 0;
        if (r.occlusionTimer <= 0) {
          r.occlusionTimer = OCCLUSION_INTERVAL * (0.8 + 0.4 * Math.random()); // jitter keeps many labels' tests on different frames
          r.occluded = this.world.sightBlocked(cam.x, cam.y, cam.z, p.x, ly, p.z, OCCLUSION_MARGIN);
        }
        r.labelAlpha = r.occluded || (crowded !== null && !crowded.has(r)) ? Math.max(0, r.labelAlpha - fade) : Math.min(1, r.labelAlpha + fade);
      }
      r.onScreen = onScreen;
      // Quantised so the DOM is only touched when the label visibly changes.
      const opacity = onScreen ? Math.round(r.labelAlpha * (1 - smoothstep(LABEL_FADE_START, LABEL_MAX_DISTANCE, dist)) * 32) / 32 : 0;
      const show = opacity > 0;
      if (show !== r.labelShown) {
        r.labelShown = show;
        r.label.hidden = !show;
      }
      if (!show) continue;
      if (opacity !== r.lo) {
        r.lo = opacity;
        r.label.style.opacity = String(opacity);
      }
      const scale = Math.round((1 - (1 - LABEL_MIN_SCALE) * smoothstep(LABEL_NEAR, LABEL_FAR, dist)) * 100) / 100;
      if (scale !== r.ls || !(Math.abs(sx - r.lx) <= 0.3 && Math.abs(sy - r.ly) <= 0.3)) { // NaN-safe: first frame always writes
        r.lx = sx;
        r.ly = sy;
        r.ls = scale;
        r.label.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0) scale(${scale})`;
      }
    }
  }

  /** Debug/test view of the remote players. */
  describe(): { id: PlayerId; name: string; look: Look; accessoryTop: number; x: number; y: number; z: number; yaw: number; speed: number; anim: string; label: boolean; labelOpacity: number; labelScale: number; labelHeight: number; swingSeq: number; swingTime: number; down: boolean; visible: boolean; protectTime: number; airborne: boolean; vy: number; abilities: number[]; effects: { bubble: boolean; badges: number }; accessory: string; flaming: boolean; snow: number; team: TeamId | null; primary: PrimaryId; special: SpecialId | null; specialTime: number; marker: boolean; ally: boolean; foe: boolean }[] {
    return [...this.players.values()].map((r) => ({
      id: r.id,
      name: r.label.textContent ?? '',
      look: r.character.appearance,
      accessoryTop: r.character.accessoryTop,
      x: r.state.position.x,
      y: r.state.position.y,
      z: r.state.position.z,
      yaw: r.state.yaw,
      speed: Math.hypot(r.state.velocity.x, r.state.velocity.z),
      anim: r.state.anim,
      label: r.labelShown,
      labelOpacity: r.labelShown ? r.lo : 0,
      labelScale: r.ls,
      labelHeight: r.labelLift,
      swingSeq: r.swingSeq,
      swingTime: r.state.swingTime,
      down: r.down,
      visible: r.character.object.visible,
      protectTime: r.state.protectTime,
      airborne: r.state.airborne,
      vy: r.state.vy,
      abilities: r.abilityUntil.map((u) => Math.max(0, u - performance.now() / 1000)),
      effects: r.effects.describe(),
      accessory: r.character.accessory,
      flaming: r.flame.level > 0.5,
      snow: r.snow,
      team: r.team,
      primary: r.primary,
      special: r.specialKind,
      specialTime: r.state.specialTime,
      marker: r.character.teamShown,
      ally: r.label.classList.contains('ally'),
      foe: r.label.classList.contains('foe'),
    }));
  }
}
