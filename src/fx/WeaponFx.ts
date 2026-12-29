import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Vector3,
  type Object3D,
} from 'three';
import { FX_COLORS } from './speciesArt';
import type { SpeciesFx } from './SpeciesFx';

/**
 * The shots of Survival's Plasma and Arc Blasters (Phase 3.21.8): blue bolts that fly, and lightning that jumps from zombie to zombie. The
 * flashes, impacts and sparks are SpeciesFx's pooled rings and particles.
 *
 * Fixed pools, nothing allocated while playing, no lights, no textures: BOLTS bolts (two small meshes each, hidden when idle) and one mesh
 * for all the lightning (at most ARCS strokes, drawn together in one call and only while one is alive).
 */
type Point = { x: number; y: number; z: number };

/** A zombie a bolt goes through: its distance from the shooter (m) and where its body is now. */
export interface BoltStop {
  d: number;
  body: () => Point | null;
}

const BOLTS = 8;
const ARCS = 24;
/** Straight pieces of one stroke, how long a stroke lives (s), how often it changes shape (s), its width (m). */
const PIECES = 9;
const ARC_LIFE = 0.26;
const ARC_FLICKER = 0.045;
const ARC_WIDTH = 0.16;
const VERTS = PIECES * 6 * 2; // the edge, then the core

interface Bolt {
  object: Group;
  from: Vector3;
  /** Where it ends; `follow` moves the end with its target while it flies. */
  to: Vector3;
  follow: (() => Point | null) | null;
  /** The zombies it goes through on the way (Piercing Shot): how far along each is (m), nearest first, and how many are behind it already. */
  through: readonly BoltStop[];
  passed: number;
  start: number;
  duration: number;
  /** What it does at the end: hits something (a burst), or just fades (the end of its range). */
  burst: boolean;
  sparkAt: number;
  active: boolean;
}

interface Arc {
  from: Vector3;
  to: Vector3;
  start: number;
  /** 0–1: later jumps are thinner. */
  power: number;
  shapeAt: number;
  /** Sideways offsets of its inner points, as shares of its length. */
  jag: Float32Array;
  active: boolean;
}

export class WeaponFx {
  private readonly bolts: Bolt[] = [];
  private readonly arcs: Arc[] = [];
  private readonly arcMesh: Mesh;
  private readonly pos = new Float32Array(ARCS * VERTS * 3);
  private readonly col = new Float32Array(ARCS * VERTS * 4);
  private nextBolt = 0;
  private nextArc = 0;
  private time = 0;
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly dir = new Vector3();
  private readonly side = new Vector3();
  private readonly up = new Vector3();
  /** What was played (tests): bolts, lightning strokes, and the ends of the last ones. */
  readonly played = { bolts: 0, arcs: 0, lastBolt: 0, lastArc: 0 };

  constructor(scene: Object3D, private readonly sparks: SpeciesFx) {
    const ball = new SphereGeometry(1, 10, 8);
    const core = new MeshBasicMaterial({ color: '#e8f6ff', toneMapped: false, fog: false });
    const halo = new MeshBasicMaterial({ color: '#2f7dff', transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false, fog: false }); // plain blending: a glow that adds light would vanish over snow
    for (let i = 0; i < BOLTS; i++) {
      const object = new Group();
      object.name = 'PlasmaBolt';
      const c = new Mesh(ball, core), h = new Mesh(ball, halo);
      c.scale.set(0.075, 0.075, 0.3);
      h.scale.set(0.17, 0.17, 0.52);
      h.renderOrder = 3;
      object.add(h, c);
      object.visible = false;
      scene.add(object);
      this.bolts.push({ object, from: new Vector3(), to: new Vector3(), follow: null, through: [], passed: 0, start: 0, duration: 1, burst: false, sparkAt: 0, active: false });
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.pos, 3));
    geometry.setAttribute('color', new BufferAttribute(this.col, 4));
    geometry.setDrawRange(0, 0);
    this.arcMesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, fog: false }));
    this.arcMesh.name = 'ArcLightning';
    this.arcMesh.frustumCulled = false;
    this.arcMesh.renderOrder = 4;
    this.arcMesh.visible = false;
    scene.add(this.arcMesh);
    for (let i = 0; i < ARCS; i++) this.arcs.push({ from: new Vector3(), to: new Vector3(), start: 0, power: 1, shapeAt: 0, jag: new Float32Array((PIECES - 1) * 2), active: false });
  }

  /**
   * A plasma bolt from the muzzle to `to` at `speed` m/s. `follow`: the target's position while it flies (it moves on meanwhile; null:
   * it is gone, the bolt keeps its last end). `burst`: something is hit at the end (a zombie, a wall). Phase 3.21.9: `through`: the zombies
   * it pierces before that; `size`: under 1 for the smaller bolt Twin Shot adds.
   */
  bolt(from: Point, to: Point, speed: number, burst: boolean, follow: (() => Point | null) | null = null, through: readonly BoltStop[] = [], size = 1): void {
    const b = this.bolts[this.nextBolt];
    this.nextBolt = (this.nextBolt + 1) % BOLTS;
    b.from.set(from.x, from.y, from.z);
    b.to.set(to.x, to.y, to.z);
    b.follow = follow;
    b.through = through;
    b.passed = 0;
    b.object.scale.setScalar(size);
    b.start = b.sparkAt = this.time;
    b.duration = Math.max(0.03, b.from.distanceTo(b.to) / speed);
    b.burst = burst;
    b.active = true;
    this.played.bolts++;
    this.played.lastBolt = b.from.distanceTo(b.to);
    this.dir.subVectors(b.to, b.from).normalize();
    this.sparks.muzzle(from.x, from.y, from.z, this.dir.x, this.dir.z, FX_COLORS.plasma, FX_COLORS.plasmaEdge);
    this.placeBolt(b);
  }

  /** One stroke of lightning. `power` 1: the first and strongest. */
  arc(from: Point, to: Point, power = 1): void {
    const a = this.arcs[this.nextArc];
    this.nextArc = (this.nextArc + 1) % ARCS;
    a.from.set(from.x, from.y, from.z);
    a.to.set(to.x, to.y, to.z);
    a.start = this.time;
    a.shapeAt = -1;
    a.power = power;
    a.active = true;
    this.played.arcs++;
    this.played.lastArc = a.from.distanceTo(a.to);
  }

  private placeBolt(b: Bolt): void {
    const at = b.follow?.();
    if (at) b.to.set(at.x, at.y, at.z);
    const u = Math.min(1, (this.time - b.start) / b.duration);
    b.object.position.lerpVectors(b.from, b.to, u);
    b.object.lookAt(b.to);
    b.object.visible = true;
  }

  /** Animates everything (`dt` seconds); the lightning turns its flat strokes towards `eye` (the camera). */
  update(dt: number, eye: Point): void {
    this.time += dt;
    for (const b of this.bolts) {
      if (!b.active) continue;
      this.placeBolt(b);
      const done = this.time - b.start >= b.duration;
      const flown = b.object.position.distanceTo(b.from);
      while (b.passed < b.through.length && (done || flown >= b.through[b.passed].d)) {
        const at = b.through[b.passed++].body();
        if (at) this.sparks.plasmaHit(at.x, at.y, at.z);
      }
      if (done) {
        b.active = false;
        b.object.visible = false;
        b.follow = null;
        b.through = [];
        if (b.burst) this.sparks.plasmaHit(b.to.x, b.to.y, b.to.z);
        else this.sparks.trail(b.to.x, b.to.y, b.to.z, FX_COLORS.plasma);
      } else if (this.time >= b.sparkAt) {
        b.sparkAt = this.time + 0.03;
        this.sparks.trail(b.object.position.x, b.object.position.y, b.object.position.z, FX_COLORS.plasma);
      }
    }
    let n = 0;
    for (const a of this.arcs) {
      if (!a.active) continue;
      const age = this.time - a.start;
      if (age >= ARC_LIFE) { a.active = false; continue; }
      if (age - a.shapeAt >= ARC_FLICKER || a.shapeAt < 0) {
        a.shapeAt = age;
        for (let i = 0; i < a.jag.length; i++) a.jag[i] = (Math.random() - 0.5) * 0.17;
      }
      this.stroke(a, n++, 1 - (age / ARC_LIFE) ** 2, eye);
    }
    this.arcMesh.visible = n > 0;
    if (n === 0) return;
    const g = this.arcMesh.geometry;
    g.setDrawRange(0, n * VERTS);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  /** Writes stroke number `n`: a jagged ribbon facing the camera, twice: a wide violet edge that shows over snow and sky, and its bright core. */
  private stroke(a: Arc, n: number, bright: number, eye: Point): void {
    this.ribbon(a, n * VERTS, 1, bright * 0.7, eye, true);
    this.ribbon(a, n * VERTS + VERTS / 2, 0.36, bright, eye, false);
  }

  private ribbon(a: Arc, first: number, wide: number, bright: number, eye: Point, edge: boolean): void {
    const len = a.from.distanceTo(a.to);
    this.dir.subVectors(a.to, a.from).normalize();
    this.side.set(-this.dir.z, 0, this.dir.x);
    if (this.side.lengthSq() < 1e-4) this.side.set(1, 0, 0);
    this.side.normalize();
    this.up.crossVectors(this.dir, this.side);
    const point = (i: number, out: Vector3) => {
      out.lerpVectors(a.from, a.to, i / PIECES);
      if (i > 0 && i < PIECES) out.addScaledVector(this.side, a.jag[(i - 1) * 2] * Math.min(len, 5)).addScaledVector(this.up, a.jag[(i - 1) * 2 + 1] * Math.min(len, 5));
      return out;
    };
    const w = (ARC_WIDTH * wide * (0.5 + 0.5 * a.power)) / 2;
    let k = first * 3, m = first * 4;
    point(0, this.a);
    for (let i = 1; i <= PIECES; i++) {
      point(i, this.b);
      // The ribbon's width: across the piece, at a right angle to the line of sight.
      const dx = this.b.x - this.a.x, dy = this.b.y - this.a.y, dz = this.b.z - this.a.z;
      const ex = eye.x - this.a.x, ey = eye.y - this.a.y, ez = eye.z - this.a.z;
      let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
      const s = w / (Math.hypot(sx, sy, sz) || 1);
      sx *= s; sy *= s; sz *= s;
      const c = edge ? FX_COLORS.arc : i % 3 === 0 ? FX_COLORS.arcEdge : FX_COLORS.arcCore;
      for (const [p, q] of CORNERS) {
        const v = p ? this.b : this.a;
        this.pos[k] = v.x + sx * q;
        this.pos[k + 1] = v.y + sy * q;
        this.pos[k + 2] = v.z + sz * q;
        this.col[m] = c.r;
        this.col[m + 1] = c.g;
        this.col[m + 2] = c.b;
        this.col[m + 3] = bright;
        k += 3;
        m += 4;
      }
      this.a.copy(this.b);
    }
  }

  describe(): { bolts: number; arcs: number; played: WeaponFx['played'] } {
    return { bolts: this.bolts.filter((b) => b.active).length, arcs: this.arcs.filter((a) => a.active).length, played: { ...this.played } };
  }

  resetCounts(): void {
    Object.assign(this.played, { bolts: 0, arcs: 0, lastBolt: 0, lastArc: 0 });
  }
}

/** A quad's two triangles: [end of the piece?, side]. */
const CORNERS: readonly (readonly [number, number])[] = [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]];
