import { InstancedMesh, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { SNOWBALLS, SNOWBALL_MAX_FLIGHT_S, snowballHeight, snowballSweep } from '../../shared/snowballs.ts';
import type { QualityLevel } from '../core/quality';
import { SnowBursts } from '../world/seasons/snowmen/SnowBursts';
import { snowballGeometry, snowballMaterial } from './snowballArt';

/**
 * Flying snowballs and their snow effects (Phase 3.10).
 *
 * Every flight follows the shared arc (shared/snowballs.ts) on the local clock: the thrower's page
 * starts it at the click, everyone else when snowball:thrown arrives (minus the ms it already
 * flew). A flight ends on its own at its `stop` distance (a wall, a prop or the ground, measured by
 * the thrower's page) with a small puff, or earlier where it meets a player who can be tagged right
 * now: that's only a prediction of the server's decision, drawn so the snowball never passes
 * through someone. The knockout itself always comes from the server (snowball:hit + player:ko).
 *
 * Cost: one InstancedMesh (one draw call) for every snowball in the air, hidden when there are
 * none; one pooled Points object (one draw call) for the trails, hit puffs and refill puffs. No
 * allocation per throw or per frame.
 */

/** Most snowballs drawn in the air at once (more are simply not drawn). */
const MAX_FLIGHTS = 48;
/** Trail particles per second per snowball, by quality. */
const TRAIL_RATE: Record<QualityLevel, number> = { low: 22, medium: 45, high: 60 };
/** Effect particle pools: trails + puffs. */
const POOL: Record<QualityLevel, number> = { low: 96, medium: 220, high: 320 };
/** Icy sparkles for hits. */
const ICY: [number, number, number] = [0.72, 0.88, 1];

/** Someone a snowball can hit: id, feet position, and whether they can be tagged now. */
export interface SnowTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Body size (Survival's Runner and Tank zombies, Phase 3.19.7); 1 when missing. */
  size?: number;
}

interface Flight {
  /** Server id, or -1 while our own throw waits for its snowball:thrown. */
  id: number;
  owner: number;
  seq: number;
  bx: number; bz: number;
  dx: number; dz: number;
  handY: number;
  stop: number;
  /** Local time (s) when it leaves the hand. */
  releaseAt: number;
  /** Metres along the path drawn so far. */
  s: number;
  trail: number;
  spin: number;
  /** Ended (drawn no more); `victim` = who it was drawn hitting (-1: a wall, the ground or nothing). */
  done: boolean;
  victim: number;
}

const tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpS = new Vector3(), tmpP = new Vector3(), axis = new Vector3(1, 0.3, 0).normalize();

export class Snowballs {
  readonly mesh: InstancedMesh;
  readonly bursts = new SnowBursts(POOL, ICY, 'snowball-bursts');
  private readonly flights: Flight[] = [];
  private readonly free: Flight[] = [];
  private level: QualityLevel = 'medium';
  /** Counters for tests and debugging. */
  readonly stats = { thrown: 0, hitsDrawn: 0, impacts: 0, predicted: 0, serverHits: 0 };

  /**
   * `floorAt(x, z, y)`: height of whatever is under (x, z) at or below y (ground, a prop's top, a
   * roof), so puffs settle on it. `targets(owner)`: everyone this snowball can hit right now, for the
   * drawn prediction (not the thrower, nobody knocked out, protected or shielded).
   */
  constructor(
    private readonly floorAt: (x: number, z: number, y: number) => number,
    private readonly targets: (owner: number, visit: (t: SnowTarget) => void) => void,
  ) {
    this.mesh = new InstancedMesh(snowballGeometry(), snowballMaterial(), MAX_FLIGHTS);
    this.mesh.name = 'snowballs-flying';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false; // a few small balls; bounds change every frame
    this.mesh.castShadow = false;
  }

  /** Everything to add to the scene. */
  get objects(): Object3D[] {
    return [this.mesh, this.bursts.object];
  }

  setLevel(level: QualityLevel): void {
    this.level = level;
    this.bursts.setLevel(level);
  }

  /**
   * Starts a flight: from the thrower's feet (x, y, z) towards `yaw`, ending at `stop` m, released
   * `releaseIn` s from now (negative: already flying that long). Returns it (for our own throws).
   */
  launch(id: number, owner: number, seq: number, x: number, y: number, z: number, yaw: number, stop: number, releaseIn: number, now: number): Flight | null {
    if (this.flights.length >= MAX_FLIGHTS) return null;
    const f = this.free.pop() ?? ({} as Flight);
    f.id = id;
    f.owner = owner;
    f.seq = seq;
    f.dx = Math.sin(yaw);
    f.dz = Math.cos(yaw);
    // The character's +x is (cos yaw, -sin yaw); the throwing hand is on its right.
    f.bx = x + Math.cos(yaw) * SNOWBALLS.handSide;
    f.bz = z - Math.sin(yaw) * SNOWBALLS.handSide;
    f.handY = y + SNOWBALLS.handUp;
    f.stop = Math.max(SNOWBALLS.handAhead, Math.min(SNOWBALLS.range, stop));
    f.releaseAt = now + releaseIn;
    f.s = SNOWBALLS.handAhead;
    f.trail = 0;
    f.spin = (seq * 1.7) % 6.28;
    f.done = false;
    f.victim = -1;
    this.flights.push(f);
    this.stats.thrown++;
    return f;
  }

  /** Our own throw `seq` got its server id (snowball:thrown). False if it isn't flying here (e.g. ended already). */
  confirm(owner: number, seq: number, id: number): boolean {
    for (const f of this.flights) {
      if (f.owner === owner && f.seq === seq && f.id === -1) {
        f.id = id;
        return true;
      }
    }
    return false;
  }

  /** Whether snowball `id` is known here (flying, or ended but not yet recycled). */
  has(id: number): boolean {
    return this.flights.some((f) => f.id === id);
  }

  /**
   * The server says snowball `id` hit `victim` at (x, y, z). Ends the flight there if it is still
   * drawn; a hit puff plays unless the drawing already predicted this very hit.
   */
  serverHit(id: number, victim: number, x: number, y: number, z: number): void {
    this.stats.serverHits++;
    const f = this.flights.find((q) => q.id === id);
    if (f && f.done && f.victim === victim) return; // already drawn hitting them
    if (f) {
      f.done = true;
      f.victim = victim;
    }
    this.hitPuff(tmpP.set(x, y, z));
  }

  /** A puff of snow from a supply point (someone refilled there). */
  refillPuff(x: number, y: number, z: number): void {
    tmpP.set(x, y + 0.45, z);
    this.bursts.burst(tmpP, 18, 1.6, y);
  }

  /** A snowball ended where it is drawn (Phase 3.11 sounds): on a player (`hit`) or anything else. */
  onPuff: ((kind: 'hit' | 'impact', x: number, y: number, z: number) => void) | null = null;

  private hitPuff(p: Vector3): void {
    this.stats.hitsDrawn++;
    this.onPuff?.('hit', p.x, p.y, p.z);
    const floor = this.floorAt(p.x, p.z, p.y);
    this.bursts.burst(p, 30, 2.8, floor);
    this.bursts.burst(p, 9, 1.7, floor, true); // a few icy sparkles
  }

  private impact(p: Vector3): void {
    this.stats.impacts++;
    this.onPuff?.('impact', p.x, p.y, p.z);
    this.bursts.burst(p, 16, 1.7, this.floorAt(p.x, p.z, p.y), false, { size: 0.9 });
  }

  /** Advances every flight to `now` (s) and draws them. */
  update(now: number, dt: number): void {
    let n = 0;
    const rate = TRAIL_RATE[this.level];
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      const t = now - f.releaseAt;
      if (f.done || t > SNOWBALL_MAX_FLIGHT_S + 0.3) {
        // Kept a moment after it ended, so a late server hit still finds it (no double puff).
        if (t > SNOWBALL_MAX_FLIGHT_S + 1.5) {
          this.flights.splice(i, 1);
          this.free.push(f);
        }
        continue;
      }
      if (t < 0) continue; // still in the hand (the throw's wind-up)
      const s1 = Math.min(f.stop, SNOWBALLS.handAhead + SNOWBALLS.speed * t);
      // Drawn hit: the first player it reaches between the last frame and this one.
      let hitS = Infinity, victim = -1;
      this.targets(f.owner, (p) => {
        const s = snowballSweep(f.bx, f.bz, f.dx, f.dz, f.handY, f.s, s1, p.x, p.y, p.z, p.size ?? 1);
        if (s >= 0 && s < hitS) { hitS = s; victim = p.id; }
      });
      const s = Math.min(s1, hitS);
      const x = f.bx + f.dx * s, y = f.handY + snowballHeight(s), z = f.bz + f.dz * s;
      // Trail: a few tiny, short-lived puffs along the way.
      f.trail += dt * rate;
      if (f.trail >= 1) {
        const floor = this.floorAt(x, z, y);
        while (f.trail >= 1) {
          f.trail -= 1;
          const back = (f.trail / rate) * SNOWBALLS.speed; // spread along the segment flown this frame
          this.bursts.burst(tmpP.set(x - f.dx * back, y, z - f.dz * back), 1, 0.35, floor, false, { exact: true, life: 0.42, size: 0.75 });
        }
      }
      f.s = s;
      if (victim >= 0) {
        f.done = true;
        f.victim = victim;
        this.stats.predicted++;
        this.hitPuff(tmpP.set(x, y, z));
        continue;
      }
      if (s >= f.stop) {
        f.done = true;
        this.impact(tmpP.set(x, y, z));
        continue;
      }
      if (n < MAX_FLIGHTS) {
        f.spin += dt * 9;
        tmpQ.setFromAxisAngle(axis, f.spin);
        tmpS.setScalar(SNOWBALLS.radius);
        this.mesh.setMatrixAt(n++, tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS));
      }
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = true;
    this.bursts.update(dt);
  }

  /** Drops every flight and puff (e.g. gone offline). */
  clear(): void {
    for (const f of this.flights) this.free.push(f);
    this.flights.length = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.bursts.clear();
  }

  /** Test/debug view. */
  describe(): { flying: { id: number; owner: number; s: number; stop: number; x: number; y: number; z: number }[]; ended: number; drawn: number; particles: number; stats: Snowballs['stats'] } {
    const now = performance.now() / 1000;
    const flying = this.flights
      .filter((f) => !f.done && now - f.releaseAt <= SNOWBALL_MAX_FLIGHT_S + 0.3)
      .map((f) => ({ id: f.id, owner: f.owner, s: f.s, stop: f.stop, x: f.bx + f.dx * f.s, y: f.handY + snowballHeight(f.s), z: f.bz + f.dz * f.s }));
    return { flying, ended: this.flights.length - flying.length, drawn: this.mesh.count, particles: this.bursts.active, stats: { ...this.stats } };
  }
}
