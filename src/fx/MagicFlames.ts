import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  NormalBlending,
  Points,
  ShaderMaterial,
  type Blending,
  type PerspectiveCamera,
  Vector3,
} from 'three';
import type { PlayerState } from '../character/PlayerState';
import type { QualityLevel } from '../core/quality';
import { POWERUPS } from '../../shared/powerups.ts';

/**
 * Flame Blaster's magical flame (Phase 3.6): a playful puff of soft, stylised flame from the
 * gadget's nozzle, shown for the local player and remote players alike. It burns nothing,
 * doesn't spread and casts no light.
 *
 * Phase 3.6.1: the flame shows the tagging area. It reaches the configured range (the server
 * tags a player whose body it touches), grows to that length the way the server's check does
 * (shared/powerups.ts, flameFront) and stops at walls and other solids.
 *
 * One pooled particle system for every character, two draw calls in total:
 * - soft layer (normal blending): orange flame tongues turning red as they rise and fade;
 * - glow layer (additive blending): a bright yellow core and small golden embers.
 * Shapes are drawn in the fragment shader (a teardrop pointing up, or a round ember): no
 * textures. Buffers are allocated once at the largest size; each frame only the live particles
 * are written and uploaded. Particle counts and emission rates follow the graphics quality.
 */

/** Seconds of flame per puff (one click); a new click within it simply continues the flame. */
export const FLAME_EMIT = 0.6;

type Kind = 0 | 1 | 2; // tongue (soft layer), core (glow layer), ember (glow layer)

/**
 * Per kind: particles per second (full quality), life (s), reach (how far it travels in its life,
 * as a fraction of the flame's length), spread, size from/to (m), drag (1/s), lift (m/s²).
 * Tongues use the server's growth drag and live about its growth time, so the visible flame grows
 * exactly as fast as the tagging area.
 */
const KINDS = [
  { rate: 75, life: [0.42, 0.55], reach: [0.88, 1], spread: 0.17, size: [0.12, 0.46], drag: POWERUPS.flame.growDrag, lift: 2.2 },
  { rate: 60, life: [0.26, 0.36], reach: [0.4, 0.6], spread: 0.1, size: [0.09, 0.27], drag: 3.0, lift: 1.6 },
  { rate: 22, life: [0.45, 0.75], reach: [0.6, 0.95], spread: 0.24, size: [0.055, 0.03], drag: 1.3, lift: 1.2 },
] as const;

/**
 * The flame's centre line ends this far (m) before the range: the range is centre to centre, so
 * the flame then just touches the body of a player standing at it.
 */
const TIP_BACK = 0.3;

/** Live particles per layer and the emission rate factor for each graphics quality. */
const BUDGET: Record<QualityLevel, { soft: number; glow: number; rate: number }> = {
  low: { soft: 40, glow: 36, rate: 0.5 },
  medium: { soft: 70, glow: 64, rate: 0.75 },
  high: { soft: 110, glow: 100, rate: 1 },
};
const MAX_SOFT = 110;
const MAX_GLOW = 100;
/** Remote flames farther than this from the camera are not emitted (m). */
const EMIT_DISTANCE = 70;

// Colours (linear working space).
const TONGUE_A = new Color('#ff9a1f');
const TONGUE_B = new Color('#ef3d1c');
const TONGUE_C = new Color('#c4202c');
const CORE_A = new Color('#fff3a6');
const CORE_B = new Color('#ffa726');
const EMBER = new Color('#ffd25a');

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const rand = (r: readonly [number, number]) => r[0] + Math.random() * (r[1] - r[0]);

/** Per-character emission state: the flame's strength (eased in and out) and the fractional particles carried between frames. */
export interface FlameEmitter {
  level: number;
  puffing: boolean;
  carry: [number, number, number];
}

export function createFlameEmitter(): FlameEmitter {
  return { level: 0, puffing: false, carry: [0, 0, 0] };
}

const vertexShader = /* glsl */ `
  attribute vec4 aColor;
  attribute float aSize;
  attribute float aShape;
  uniform float uScale;
  varying vec4 vColor;
  varying float vShape;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale / max(0.1, -mv.z);
    vColor = aColor;
    vShape = aShape;
  }`;

const fragmentShader = /* glsl */ `
  varying vec4 vColor;
  varying float vShape;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    c.y = -c.y;
    float d;
    if (vShape < 0.5) {
      // Teardrop: round at the bottom, narrowing to a soft tip at the top.
      float w = mix(1.0, 0.28, smoothstep(-0.4, 1.0, c.y));
      d = length(vec2(c.x / w, c.y));
    } else {
      d = length(c);
    }
    float a = 1.0 - smoothstep(0.3, 1.0, d);
    if (a < 0.004) discard;
    // A slightly hotter middle.
    vec3 col = vColor.rgb * (1.0 + 0.4 * (1.0 - smoothstep(0.0, 0.55, d)));
    gl_FragColor = vec4(col, vColor.a * a);
    #include <colorspace_fragment>
  }`;

class Layer {
  readonly points: Points;
  readonly geometry = new BufferGeometry();
  readonly material: ShaderMaterial;
  private readonly pos: BufferAttribute;
  private readonly col: BufferAttribute;
  private readonly size: BufferAttribute;
  private readonly shape: BufferAttribute;
  // Simulation state (structure of arrays; live particles are packed at [0, count)).
  readonly p: Float32Array;
  readonly v: Float32Array;
  readonly age: Float32Array;
  readonly life: Float32Array;
  readonly seed: Float32Array;
  readonly kind: Uint8Array;
  /** Wall stop per particle: it ends when (wx, wz) · position passes wd (a wall in its way). */
  readonly wx: Float32Array;
  readonly wz: Float32Array;
  readonly wd: Float32Array;
  count = 0;
  cap: number;

  constructor(readonly max: number, blending: Blending, uScale: { value: number }, name: string) {
    this.cap = max;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.seed = new Float32Array(max);
    this.kind = new Uint8Array(max);
    this.wx = new Float32Array(max);
    this.wz = new Float32Array(max);
    this.wd = new Float32Array(max);
    const attr = (n: number) => new BufferAttribute(new Float32Array(max * n), n).setUsage(DynamicDrawUsage);
    this.pos = attr(3);
    this.col = attr(4);
    this.size = attr(1);
    this.shape = attr(1);
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('aColor', this.col);
    this.geometry.setAttribute('aSize', this.size);
    this.geometry.setAttribute('aShape', this.shape);
    this.geometry.setDrawRange(0, 0);
    this.material = new ShaderMaterial({
      uniforms: { uScale },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending,
      fog: false,
      toneMapped: false,
    });
    this.points = new Points(this.geometry, this.material);
    this.points.name = name;
    this.points.frustumCulled = false; // positions change every frame; the pool is tiny
    this.points.renderOrder = blending === AdditiveBlending ? 5 : 4;
  }

  /**
   * `length`: how far the flame reaches (m from the nozzle); `hx`, `hz`, `wall`: the flame's
   * horizontal direction and the distance to a wall along it (Infinity: none).
   */
  spawn(kind: Kind, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, ivx: number, ivz: number, pre: number,
    length: number, hx: number, hz: number, wall: number): void {
    if (this.count >= this.cap) return; // budget reached: skip (the flame just looks a little thinner)
    const k = KINDS[kind];
    const i = this.count++;
    const life = rand(k.life);
    // Direction inside a cone around the nozzle's axis.
    let x = dx + (Math.random() * 2 - 1) * k.spread;
    let y = dy + (Math.random() * 2 - 1) * k.spread;
    let z = dz + (Math.random() * 2 - 1) * k.spread;
    const inv = 1 / Math.hypot(x, y, z);
    // Fast enough to travel its share of the flame's length in its life, slowing down with drag.
    const sp = (rand(k.reach) * length * k.drag) / (1 - Math.exp(-k.drag * life));
    x *= inv * sp;
    y *= inv * sp;
    z *= inv * sp;
    const v = this.v, p = this.p, j = i * 3;
    v[j] = x + ivx;
    v[j + 1] = y;
    v[j + 2] = z + ivz;
    // Spread over the frame (pre = time already lived) so low frame rates don't leave clumps.
    p[j] = ox + v[j] * pre + (Math.random() - 0.5) * 0.03;
    p[j + 1] = oy + v[j + 1] * pre + (Math.random() - 0.5) * 0.03;
    p[j + 2] = oz + v[j + 2] * pre + (Math.random() - 0.5) * 0.03;
    this.age[i] = pre;
    this.life[i] = life;
    this.seed[i] = Math.random() * 6.28;
    this.kind[i] = kind;
    this.wx[i] = hx;
    this.wz[i] = hz;
    this.wd[i] = ox * hx + oz * hz + wall;
  }

  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    const p = this.p, v = this.v;
    for (let c = 0; c < 3; c++) {
      p[i * 3 + c] = p[last * 3 + c];
      v[i * 3 + c] = v[last * 3 + c];
    }
    this.age[i] = this.age[last];
    this.life[i] = this.life[last];
    this.seed[i] = this.seed[last];
    this.kind[i] = this.kind[last];
    this.wx[i] = this.wx[last];
    this.wz[i] = this.wz[last];
    this.wd[i] = this.wd[last];
  }

  /** Moves, ages and writes every live particle (no allocations). */
  update(dt: number): void {
    const p = this.p, v = this.v;
    for (let i = 0; i < this.count; ) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.kill(i); // the last particle moved into slot i: handle it next
        continue;
      }
      const k = KINDS[this.kind[i]];
      const j = i * 3;
      const drag = Math.exp(-k.drag * dt);
      v[j] *= drag;
      v[j + 1] = v[j + 1] * drag + k.lift * dt;
      v[j + 2] *= drag;
      p[j] += v[j] * dt;
      p[j + 1] += v[j + 1] * dt;
      p[j + 2] += v[j + 2] * dt;
      if (p[j] * this.wx[i] + p[j + 2] * this.wz[i] > this.wd[i]) {
        this.kill(i); // reached a wall: the flame stops there
        continue;
      }
      i++;
    }
    const pos = this.pos.array as Float32Array;
    const col = this.col.array as Float32Array;
    const size = this.size.array as Float32Array;
    const shape = this.shape.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const kind = this.kind[i];
      const k = KINDS[kind];
      const u = this.age[i] / this.life[i];
      pos[i * 3] = p[i * 3];
      pos[i * 3 + 1] = p[i * 3 + 1];
      pos[i * 3 + 2] = p[i * 3 + 2];
      const grow = 1 - (1 - u) * (1 - u);
      const pop = u < 0.12 ? 0.55 + 0.45 * (u / 0.12) : 1; // swell in rather than appear
      size[i] = (k.size[0] + (k.size[1] - k.size[0]) * grow) * pop;
      const c4 = i * 4;
      let r: number, g: number, b: number, a: number;
      if (kind === 0) {
        // Orange tongue → red → deep red, fading out over its second half.
        const t1 = smooth(0.05, 0.5, u), t2 = smooth(0.5, 1, u);
        r = TONGUE_A.r + (TONGUE_B.r - TONGUE_A.r) * t1 + (TONGUE_C.r - TONGUE_B.r) * t2;
        g = TONGUE_A.g + (TONGUE_B.g - TONGUE_A.g) * t1 + (TONGUE_C.g - TONGUE_B.g) * t2;
        b = TONGUE_A.b + (TONGUE_B.b - TONGUE_A.b) * t1 + (TONGUE_C.b - TONGUE_B.b) * t2;
        a = 0.88 * Math.min(1, u / 0.08) * (1 - smooth(0.4, 1, u));
        shape[i] = 0;
      } else if (kind === 1) {
        // Bright yellow core turning orange; additive, so alpha is its brightness.
        const t = smooth(0, 0.8, u);
        r = CORE_A.r + (CORE_B.r - CORE_A.r) * t;
        g = CORE_A.g + (CORE_B.g - CORE_A.g) * t;
        b = CORE_A.b + (CORE_B.b - CORE_A.b) * t;
        a = 0.8 * (1 - u) * (1 - u);
        shape[i] = 0;
      } else {
        // Golden ember, twinkling.
        r = EMBER.r;
        g = EMBER.g;
        b = EMBER.b;
        a = (0.65 + 0.35 * Math.sin(this.age[i] * 38 + this.seed[i])) * (1 - u);
        shape[i] = 1;
      }
      col[c4] = r;
      col[c4 + 1] = g;
      col[c4 + 2] = b;
      col[c4 + 3] = a;
    }
    this.geometry.setDrawRange(0, this.count);
    if (this.count > 0) {
      for (const [attr, n] of [[this.pos, 3], [this.col, 4], [this.size, 1], [this.shape, 1]] as const) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, this.count * n);
        attr.needsUpdate = true;
      }
    }
  }

  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /** Furthest live particle centre ahead of a point along (fx, fz), and its largest distance to the side (tests). */
  extent(ox: number, oz: number, fx: number, fz: number, out: { ahead: number; side: number }): void {
    for (let i = 0; i < this.count; i++) {
      const dx = this.p[i * 3] - ox, dz = this.p[i * 3 + 2] - oz;
      out.ahead = Math.max(out.ahead, dx * fx + dz * fz);
      out.side = Math.max(out.side, Math.abs(dx * fz - dz * fx));
    }
  }
}

/** Finds the first solid along a horizontal ray (CollisionWorld.raycastSolid). */
export interface FlameObstacles {
  raycastSolid(ox: number, oy: number, oz: number, dx: number, dz: number, maxDist: number): number;
}

export class MagicFlames {
  readonly object = new Group();
  private readonly uScale = { value: 800 };
  private readonly soft: Layer;
  private readonly glow: Layer;
  private rate = 1;
  private camX = 0;
  private camZ = 0;
  private readonly origin = new Vector3();
  private readonly dir = new Vector3();
  /** Tagging reach (m, centre to centre): the server's, from world:init. */
  range: number = POWERUPS.flame.range;
  /** Walls and other solids the flame stops at (null: none). */
  obstacles: FlameObstacles | null = null;
  /** Puffs started (tests and debugging). */
  emitted = 0;

  constructor() {
    this.object.name = 'MagicFlames';
    this.soft = new Layer(MAX_SOFT, NormalBlending, this.uScale, 'FlameSoft');
    this.glow = new Layer(MAX_GLOW, AdditiveBlending, this.uScale, 'FlameGlow');
    this.object.add(this.soft.points, this.glow.points);
    this.setLevel('medium');
  }

  /** Particle budget for the graphics quality (Auto follows its current feature level). */
  setLevel(level: QualityLevel): void {
    const b = BUDGET[level];
    this.soft.cap = b.soft;
    this.glow.cap = b.glow;
    this.rate = b.rate;
    // Particles beyond a lowered budget simply end early.
    this.soft.count = Math.min(this.soft.count, b.soft);
    this.glow.count = Math.min(this.glow.count, b.glow);
  }

  /**
   * Whether this emitter needs `emit` this frame (a puff is on, or its flame is still dying
   * down), so callers can skip looking up the nozzle otherwise.
   */
  wants(em: FlameEmitter, t: number): boolean {
    return t < FLAME_EMIT || em.level > 0.01;
  }

  /**
   * One frame of flame from `origin` along the unit vector `dir`. `t`: seconds since the latest
   * puff started; the flame swells in over ~0.1 s and dies down over ~0.2 s, and clicking again
   * during a puff just keeps it going. `vx`/`vz`: the character's velocity (the flame travels
   * along with a running player). `isLocal` skips the distance check. `length`: how far the flame
   * reaches from the nozzle (m); `wall`: distance to a wall along it (Infinity: none).
   */
  emit(em: FlameEmitter, origin: Vector3, dir: Vector3, t: number, vx: number, vz: number, dt: number, isLocal: boolean,
    length: number, wall = Infinity): void {
    const puffing = t < FLAME_EMIT;
    if (puffing && !em.puffing) this.emitted++;
    em.puffing = puffing;
    em.level += ((puffing ? 1 : 0) - em.level) * (1 - Math.exp(-(puffing ? 22 : 12) * dt));
    if (em.level < 0.01 || dt <= 0) {
      em.carry[0] = em.carry[1] = em.carry[2] = 0;
      return;
    }
    if (!isLocal) {
      const dx = origin.x - this.camX, dz = origin.z - this.camZ;
      if (dx * dx + dz * dz > EMIT_DISTANCE * EMIT_DISTANCE) return;
    }
    const h = Math.hypot(dir.x, dir.z) || 1;
    const hx = dir.x / h, hz = dir.z / h;
    const reach = Math.min(length, wall);
    for (let kind = 0; kind < 3; kind++) {
      const n = em.carry[kind] + KINDS[kind].rate * this.rate * em.level * dt;
      const whole = Math.floor(n);
      em.carry[kind] = n - whole;
      const layer = kind === 0 ? this.soft : this.glow;
      for (let i = 0; i < whole; i++) {
        layer.spawn(kind as Kind, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, vx * 0.8, vz * 0.8, Math.random() * dt, reach, hx, hz, wall);
      }
    }
  }

  /**
   * Per frame for one character, after its view has been updated: puffs from its gadget's nozzle
   * while it has the Flame Blaster and a puff (`state.swingTime`) is on.
   */
  follow(em: FlameEmitter, view: { flameOrigin(pos: Vector3, dir: Vector3): boolean }, state: PlayerState, dt: number, isLocal: boolean): void {
    if (state.down || state.blaster <= 0) {
      if (em.level > 0 || em.puffing) this.stop(em);
      return;
    }
    if (!this.wants(em, state.swingTime)) return;
    if (!view.flameOrigin(this.origin, this.dir)) {
      this.stop(em);
      return;
    }
    // From the nozzle to TIP_BACK short of the range (measured from the character's centre).
    const o = this.origin, d = this.dir, pos = state.position;
    const h = Math.hypot(d.x, d.z) || 1;
    const hx = d.x / h, hz = d.z / h;
    const length = Math.max(0.2, this.range - TIP_BACK - ((o.x - pos.x) * hx + (o.z - pos.z) * hz));
    const wall = this.obstacles ? this.obstacles.raycastSolid(o.x, o.y, o.z, hx, hz, length + 0.5) : Infinity;
    this.emit(em, o, d, state.swingTime, state.velocity.x, state.velocity.z, dt, isLocal, length, wall > length ? Infinity : wall);
  }

  /** Stops an emitter at once (knocked out, or the gadget went away). */
  stop(em: FlameEmitter): void {
    em.level = 0;
    em.puffing = false;
    em.carry[0] = em.carry[1] = em.carry[2] = 0;
  }

  /** Advances every particle; call once per frame before rendering. `bufferHeight` in device pixels. */
  update(dt: number, camera: PerspectiveCamera, bufferHeight: number): void {
    this.camX = camera.position.x;
    this.camZ = camera.position.z;
    this.uScale.value = bufferHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    this.soft.update(dt);
    this.glow.update(dt);
  }

  clear(): void {
    this.soft.clear();
    this.glow.clear();
  }

  /** Live particles (tests and debugging). */
  describe(): { soft: number; glow: number; cap: number; puffs: number; range: number } {
    return { soft: this.soft.count, glow: this.glow.count, cap: this.soft.cap + this.glow.cap, puffs: this.emitted, range: this.range };
  }

  /** Where the live particles are, seen from a player at (x, z) facing `yaw` (tests and debugging). */
  extent(x: number, z: number, yaw: number): { ahead: number; side: number } {
    const out = { ahead: -Infinity, side: 0 };
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    this.soft.extent(x, z, fx, fz, out);
    this.glow.extent(x, z, fx, fz, out);
    return out;
  }
}
