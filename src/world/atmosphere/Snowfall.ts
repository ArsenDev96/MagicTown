import {
  BufferAttribute,
  BufferGeometry,
  Color,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
} from 'three';
import type { QualityLevel } from '../../core/quality';
import { FX } from './glowFx';
import { rng } from '../seasons/decorBatch';

/**
 * Snowfall for Winter Mode (Phase 3.9.3): one Points object, one draw call, animated entirely on
 * the GPU.
 *
 * Every flake has a fixed seed (start position in a unit box, size, fall speed, sway). The vertex
 * shader moves it (falling, gentle sideways sway, a light breeze) in world space and wraps it into
 * a box that follows the camera, so the snow is endless wherever the player goes (streets,
 * rooftops, mid-jump) while the town itself has no snow particles at all. Flakes fade in and out
 * near the box faces and close to the lens, so nothing pops. The CPU only writes two uniforms per
 * frame (time, box origin).
 */

/**
 * Flakes and box size (m) per quality. The box is smaller on Low, so the snow around the player
 * looks about as dense with fewer flakes. Tuned by eye in the game: enough to read as steady
 * snowfall from the street and from rooftops, light enough that players and paths stay clear.
 */
export const SNOW_BUDGET: Record<QualityLevel, { count: number; width: number; height: number }> = {
  low: { count: 260, width: 22, height: 11 },
  medium: { count: 650, width: 28, height: 14 },
  high: { count: 1200, width: 34, height: 16 },
};
const MAX = Math.max(...Object.values(SNOW_BUDGET).map((b) => b.count));

const VERT = /* glsl */ `
attribute vec4 aSeed; // size (m), fall speed (m/s), phase (0..1), sway (m)
uniform float uTime;
uniform vec3 uOrigin;
uniform vec3 uBox;
uniform vec2 uWind;
uniform float uScale;
uniform float uOpacity;
varying float vAlpha;
void main() {
  float ph = aSeed.z * 6.2831853;
  vec3 p = position * uBox;
  p.y -= aSeed.y * uTime;
  p.xz += uWind * uTime * (0.6 + 0.4 * aSeed.y);
  p.x += sin(uTime * (0.55 + 0.5 * aSeed.z) + ph) * aSeed.w;
  p.z += cos(uTime * (0.45 + 0.4 * aSeed.z) + ph * 1.7) * aSeed.w;
  // Wrap into the box that follows the camera.
  p = mod(p - uOrigin, uBox);
  vec3 q = p / uBox;
  p += uOrigin;
  float edge = smoothstep(0.0, 0.12, q.x) * smoothstep(1.0, 0.88, q.x)
             * smoothstep(0.0, 0.12, q.z) * smoothstep(1.0, 0.88, q.z)
             * smoothstep(0.0, 0.15, q.y) * smoothstep(1.0, 0.85, q.y);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  float px = aSeed.x * uScale / max(0.05, dist);
  gl_PointSize = clamp(px, 1.0, 16.0);
  // Closest flakes fade out (no blobs on the lens), sub-pixel ones get fainter instead of flickering.
  vAlpha = uOpacity * edge * smoothstep(0.9, 2.4, dist) * min(1.0, px);
  if (vAlpha < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = vAlpha * (1.0 - smoothstep(0.35, 1.0, r));
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

const DAY = new Color('#ffffff');
const EVENING = new Color('#dfe8ff');

export class Snowfall {
  readonly object: Points;
  private readonly material: ShaderMaterial;
  private readonly uniforms = {
    uTime: FX.uTime,
    uScale: FX.uScale,
    uOrigin: { value: new Vector3() },
    uBox: { value: new Vector3(28, 14, 28) },
    uWind: { value: [0.28, 0.12] },
    uOpacity: { value: 0.9 },
    uColor: { value: new Color('#ffffff') },
  };
  private readonly forward = new Vector3();
  private enabled = false;
  private level: QualityLevel = 'medium';

  constructor() {
    const rand = rng(1225);
    const pos = new Float32Array(MAX * 3), seed = new Float32Array(MAX * 4);
    for (let i = 0; i < MAX; i++) {
      pos.set([rand(), rand(), rand()], i * 3);
      const big = rand();
      // Mostly small flakes with a few bigger, slower ones.
      seed.set([0.045 + big * big * 0.06, 1.15 - big * 0.45 + rand() * 0.35, rand(), 0.12 + rand() * 0.35], i * 4);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new BufferAttribute(seed, 4));
    this.material = new ShaderMaterial({
      name: 'koreez_snowfall',
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    this.object = new Points(geo, this.material);
    this.object.name = 'snowfall';
    this.object.frustumCulled = false; // positions are computed in the shader
    this.object.renderOrder = 7;
    this.object.matrixAutoUpdate = false;
    this.object.visible = false;
    this.setLevel('medium');
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Hidden = no draw call and no updates (the main loop only calls update() while enabled). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    this.object.visible = on;
  }

  setLevel(level: QualityLevel): void {
    this.level = level;
    const b = SNOW_BUDGET[level];
    this.uniforms.uBox.value.set(b.width, b.height, b.width);
    this.object.geometry.setDrawRange(0, b.count);
  }

  /** Call once per frame while enabled (FX uniforms are written by the caller). */
  update(camera: PerspectiveCamera, evening: number): void {
    const box = this.uniforms.uBox.value;
    // Centred a little ahead of the camera, and more above it than below: most of the box is in view.
    camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    if (this.forward.lengthSq() > 1e-6) this.forward.normalize();
    const ahead = box.x * 0.28;
    this.uniforms.uOrigin.value.set(
      camera.position.x + this.forward.x * ahead - box.x / 2,
      camera.position.y - box.y * 0.35,
      camera.position.z + this.forward.z * ahead - box.z / 2,
    );
    this.uniforms.uColor.value.copy(DAY).lerp(EVENING, evening);
    this.uniforms.uOpacity.value = 0.9 - 0.1 * evening;
  }

  describe(): { enabled: boolean; level: QualityLevel; flakes: number; box: number[] } {
    const b = SNOW_BUDGET[this.level];
    return { enabled: this.enabled, level: this.level, flakes: b.count, box: [b.width, b.height, b.width] };
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
