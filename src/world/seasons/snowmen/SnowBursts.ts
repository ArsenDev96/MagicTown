import {
  BufferAttribute,
  BufferGeometry,
  NormalBlending,
  Points,
  ShaderMaterial,
  type Vector3,
} from 'three';
import type { QualityLevel } from '../../../core/quality';
import { FX } from '../../atmosphere/glowFx';
import { rng } from '../decorBatch';

/**
 * Snow puffs for the snowmen (Phase 3.9.5): one pooled Points object (one draw call) for every
 * burst in town. Particles are recycled round-robin from a fixed pool sized by quality; nothing is
 * allocated per burst. The CPU moves them (a few hundred at most) only while some are alive; the
 * rest of the time the object is hidden and costs nothing.
 */

/** Pool size per quality; a burst's particle count is scaled to it (Low ≈ 40%). */
export const BURST_POOL: Record<QualityLevel, number> = { low: 64, medium: 160, high: 240 };
const GRAVITY = -5.5;
const DRAG = 1.6;

const VERT = /* glsl */ `
attribute vec3 aData; // size (m), alpha, sparkle (0/1)
uniform float uScale;
varying float vAlpha;
varying float vSparkle;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = aData.x * uScale / max(0.1, -mv.z);
  gl_PointSize = clamp(px, 1.0, 48.0);
  vAlpha = aData.y * min(1.0, px);
  vSparkle = aData.z;
  if (vAlpha < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uEvening;
uniform vec3 uSparkle;
varying float vAlpha;
varying float vSparkle;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r = length(d);
  float a = 1.0 - smoothstep(0.45, 1.0, r);
  if (vSparkle > 0.5) a = max(a * 0.6, max(exp(-abs(d.x) * 10.0) * (1.0 - abs(d.y)), exp(-abs(d.y) * 10.0) * (1.0 - abs(d.x))));
  a *= vAlpha;
  if (a < 0.01) discard;
  vec3 snow = mix(vec3(1.0), vec3(0.78, 0.83, 0.94), uEvening);
  vec3 c = mix(snow, uSparkle, vSparkle);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

/** Per-burst options (Phase 3.10). */
export interface BurstOptions {
  /** Lifetime and size multipliers (default 1). */
  life?: number;
  size?: number;
  /** Emit exactly `count` particles instead of scaling it to the quality's pool (trails). */
  exact?: boolean;
}

export class SnowBursts {
  readonly object: Points;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly data: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size: Float32Array;
  private readonly floor: Float32Array;
  private readonly material: ShaderMaterial;
  private readonly rand = rng(4242);
  private capacity: number;
  private next = 0;
  private alive = 0;

  /**
   * `pool`: particles per quality (the snowmen's BURST_POOL by default). `sparkle`: colour of the
   * sparkle particles (warm gold for the snowmen; Phase 3.10's snowballs use an icy blue).
   */
  constructor(
    private readonly pool: Record<QualityLevel, number> = BURST_POOL,
    sparkle: [number, number, number] = [1, 0.95, 0.78],
    name = 'snowman-bursts',
  ) {
    const MAX = (this.max = pool.high);
    this.capacity = pool.medium;
    this.pos = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.data = new Float32Array(MAX * 3);
    this.age = new Float32Array(MAX);
    this.life = new Float32Array(MAX);
    this.size = new Float32Array(MAX);
    this.floor = new Float32Array(MAX);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    geo.setAttribute('aData', new BufferAttribute(this.data, 3));
    this.material = new ShaderMaterial({
      name: 'koreez_snow_bursts',
      uniforms: { uScale: FX.uScale, uEvening: FX.uEvening, uSparkle: { value: sparkle } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    this.object = new Points(geo, this.material);
    this.object.name = name;
    this.object.frustumCulled = false; // a handful of particles, positions change every frame
    this.object.matrixAutoUpdate = false;
    this.object.renderOrder = 7;
    this.object.visible = false;
  }

  setLevel(level: QualityLevel): void {
    this.capacity = this.pool[level];
    this.object.geometry.setDrawRange(0, this.capacity);
    // Particles beyond the new pool size are retired.
    for (let i = this.capacity; i < this.max; i++) this.life[i] = 0;
    this.next %= this.capacity;
  }

  /** A puff of `count` particles (at High; scaled to the pool) from `at` (world), lying down at `floorY`. */
  burst(at: Vector3, count: number, speed: number, floorY: number, sparkle = false, o?: BurstOptions): void {
    const n = o?.exact ? count : Math.max(3, Math.round((count * this.capacity) / this.max));
    const lifeK = o?.life ?? 1, sizeK = o?.size ?? 1;
    const r = this.rand;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.capacity;
      if (this.life[i] <= 0 || this.age[i] >= this.life[i]) this.alive++;
      const a = r() * Math.PI * 2, up = sparkle ? 0.3 + r() * 0.6 : 0.35 + r() * 0.9;
      const s = speed * (0.45 + r() * 0.75);
      this.pos[i * 3] = at.x + Math.cos(a) * 0.12;
      this.pos[i * 3 + 1] = at.y + (r() - 0.3) * 0.2;
      this.pos[i * 3 + 2] = at.z + Math.sin(a) * 0.12;
      this.vel[i * 3] = Math.cos(a) * s;
      this.vel[i * 3 + 1] = up * s * (sparkle ? 0.8 : 1.3);
      this.vel[i * 3 + 2] = Math.sin(a) * s;
      this.age[i] = 0;
      this.life[i] = (sparkle ? 0.7 + r() * 0.5 : 0.75 + r() * 0.6) * lifeK;
      this.size[i] = (sparkle ? 0.09 + r() * 0.06 : 0.05 + r() * 0.09) * sizeK;
      this.floor[i] = floorY + 0.03;
      this.data[i * 3 + 2] = sparkle ? 1 : 0;
    }
    this.object.visible = true;
  }

  /** Moves the live particles; hides the object when none are left. */
  update(dt: number): void {
    if (!this.object.visible) return;
    let alive = 0;
    const drag = Math.exp(-DRAG * dt);
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) continue;
      const age = (this.age[i] += dt);
      const life = this.life[i];
      if (age >= life) {
        this.life[i] = 0;
        this.data[i * 3 + 1] = 0;
        continue;
      }
      alive++;
      const j = i * 3;
      const sparkle = this.data[j + 2] > 0.5;
      this.vel[j] *= drag;
      this.vel[j + 2] *= drag;
      this.vel[j + 1] = this.vel[j + 1] * drag + (sparkle ? 0.4 : GRAVITY) * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < this.floor[i]) {
        // Lands on the ground: stops there and melts away.
        this.pos[j + 1] = this.floor[i];
        this.vel[j] = this.vel[j + 1] = this.vel[j + 2] = 0;
      }
      const u = age / life;
      this.data[j] = this.size[i] * (sparkle ? 1 - u * 0.5 : 1);
      this.data[j + 1] = Math.min(1, u * 8) * (1 - u * u) * (sparkle ? 1 : 0.95);
    }
    this.alive = alive;
    const geo = this.object.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aData.needsUpdate = true;
    if (alive === 0) this.object.visible = false;
  }

  get active(): number {
    return this.object.visible ? this.alive : 0;
  }

  /** Clears every particle (e.g. Winter Mode turned off). */
  clear(): void {
    this.life.fill(0);
    this.data.fill(0);
    this.alive = 0;
    this.object.visible = false;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
