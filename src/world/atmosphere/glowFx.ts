import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Points,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from 'three';
import type { Halo } from '../seasons/decorBatch';

/**
 * Animated glow for Christmas Town and Evening Mode (Phase 3.9.3–3.9.4), entirely on the GPU.
 *
 * Three shared uniforms drive everything: time, the evening amount (0 = day, 1 = evening, eased
 * during a switch) and the pixel scale for sprites. The main loop writes them once per frame; no
 * per-object work, no allocations, no lights.
 *
 * - Glow material (bulbs, stars): the merged decoration batches keep their vertex colours; a
 *   per-vertex tag (phase, kind) makes each bulb fade gently in and out on its own phase, the star
 *   pulse slowly, and everything shine brighter in the evening.
 * - Ornament material: the main tree's baubles slowly shimmer (a faint emissive that grows in
 *   the evening, as if lit by the tree's lights).
 * - Glow sprites (GlowPoints): one Points object per layer draws a soft halo around every bulb,
 *   star and street lamp, plus a few sparkles on the main tree. Halos only show in the evening;
 *   by day their sprites collapse to nothing in the vertex shader (no fragments).
 */

export const FX = {
  uTime: { value: 0 },
  uEvening: { value: 0 },
  /** Pixels per metre at 1 m from the camera: buffer height / (2 tan(fov / 2)). */
  uScale: { value: 800 },
};

/** Brightness of a tagged part: anim.x = phase (0..1), anim.y = kind / 3 (see ANIM in decorBatch). */
const GLOW_LEVEL = /* glsl */ `
attribute vec2 anim;
uniform float uTime;
uniform float uEvening;
float glowLevel() {
  float kind = floor(anim.y * 3.0 + 0.5);
  float ph = anim.x * 6.2831853;
  if (kind < 0.5) return 1.0 + 0.35 * uEvening;
  if (kind < 1.5) {
    // Twinkle: a smooth fade between 62% and 100%, 0.18–0.42 Hz, each bulb on its own phase.
    float w = 0.5 + 0.5 * sin(uTime * (1.1 + 1.5 * anim.x) + ph);
    w = w * w * (3.0 - 2.0 * w);
    return mix(0.62, 1.0, w) * (1.0 + 0.8 * uEvening);
  }
  if (kind < 2.5) return (0.9 + 0.1 * sin(uTime * 1.3 + ph)) * (1.0 + 0.55 * uEvening);
  return 0.5 + 0.5 * sin(uTime * (0.35 + 0.3 * anim.x) + ph);
}`;

/** Unlit glowing parts (bulbs, stars) with their animation. */
export function createGlowMaterial(): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ vertexColors: true, name: 'xmas_glow' });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = FX.uTime;
    shader.uniforms.uEvening = FX.uEvening;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GLOW_LEVEL}\nvarying float vGlow;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glowLevel();');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vGlow;');
  };
  mat.customProgramCacheKey = () => 'koreez-glow';
  return mat;
}

/** Baubles of the main tree: shiny, with a slow shimmer that brightens in the evening. */
export function createOrnamentMaterial(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.15, name: 'xmas_ornament' });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = FX.uTime;
    shader.uniforms.uEvening = FX.uEvening;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GLOW_LEVEL}\nvarying float vShimmer;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShimmer = glowLevel();');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShimmer;\nuniform float uEvening;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.04 + 0.12 * vShimmer) * (1.0 + 2.6 * uEvening);',
      );
  };
  mat.customProgramCacheKey = () => 'koreez-ornament';
  return mat;
}

const POINTS_VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 color;
attribute float aSize;
attribute float aPhase;
attribute float aKind;
uniform float uTime;
uniform float uEvening;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
varying float vKind;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float ph = aPhase * 6.2831853;
  float size = aSize;
  float alpha = 0.0;
  if (aKind < 0.5) {
    // Bulb halo: evening only, breathing with the bulb's own twinkle.
    float w = 0.5 + 0.5 * sin(uTime * (1.1 + 1.5 * aPhase) + ph);
    w = w * w * (3.0 - 2.0 * w);
    size *= uEvening * (0.8 + 0.2 * w);
    alpha = 0.8 * mix(0.5, 1.0, w);
  } else if (aKind < 1.5) {
    // Star: a soft glow by day, a big warm one in the evening, slowly pulsing.
    size *= (0.4 + 0.6 * uEvening) * (0.93 + 0.07 * sin(uTime * 1.3 + ph));
    alpha = 0.35 + 0.4 * uEvening;
  } else if (aKind < 2.5) {
    // Sparkle: a brief glint now and then.
    float s = max(0.0, sin(uTime * (0.8 + 0.9 * aPhase) + ph * 5.0));
    size *= pow(s, 16.0) * (0.7 + 0.5 * uEvening);
    alpha = 0.95;
  } else {
    // Street lamp: evening only.
    size *= uEvening;
    alpha = 0.5;
  }
  // Drawn a little in front of the bulb, so the wall or branch it hangs on doesn't cut the halo.
  mvPosition.xyz += normalize(-mvPosition.xyz) * min(0.3, aSize * 0.4);
  gl_Position = projectionMatrix * mvPosition;
  float px = size * uScale / max(0.1, -mvPosition.z);
  gl_PointSize = min(px, 180.0);
  vAlpha = alpha * smoothstep(0.6, 3.0, px);
  // Nothing to draw (daytime halos, resting sparkles): move it off-screen, no fragments at all.
  if (px < 0.6) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vColor = color;
  vKind = aKind;
  #include <fog_vertex>
}`;

const POINTS_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
varying float vKind;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  float a;
  if (vKind > 1.5 && vKind < 2.5) {
    // Four-pointed glint.
    float rays = max(exp(-abs(d.x) * 16.0) * (1.0 - abs(d.y)), exp(-abs(d.y) * 16.0) * (1.0 - abs(d.x)));
    a = rays + exp(-r2 * 20.0);
  } else {
    // Soft halo with a brighter core, fading to zero at the sprite's edge.
    a = (exp(-r2 * 4.5) * 0.75 + exp(-r2 * 30.0) * 0.5) * (1.0 - smoothstep(0.6, 1.0, r2));
  }
  a *= vAlpha;
  #ifdef USE_FOG
    a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

let pointsMaterial: ShaderMaterial | null = null;

/** One shared additive material for every glow sprite. */
function glowPointsMaterial(): ShaderMaterial {
  if (pointsMaterial) return pointsMaterial;
  pointsMaterial = new ShaderMaterial({
    name: 'koreez_glow_points',
    uniforms: { ...UniformsUtils.clone(UniformsLib.fog), uTime: FX.uTime, uEvening: FX.uEvening, uScale: FX.uScale },
    vertexShader: POINTS_VERT,
    fragmentShader: POINTS_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: true,
  });
  return pointsMaterial;
}

/**
 * Glow sprites for a list of halos, in one Points object (one draw call). Halos of the 'detail'
 * layer come last, so Low quality simply draws fewer of them (`setDetail`).
 */
export class GlowPoints {
  readonly object: Points;
  readonly count: number;
  private readonly coreCount: number;

  constructor(halos: readonly Halo[], name: string) {
    const sorted = [...halos].sort((a, b) => Number(a.layer === 'detail') - Number(b.layer === 'detail'));
    const n = (this.count = sorted.length);
    this.coreCount = sorted.filter((h) => h.layer !== 'detail').length;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), phase = new Float32Array(n), kind = new Float32Array(n);
    sorted.forEach((h, i) => {
      pos.set([h.x, h.y, h.z], i * 3);
      col.set([h.color.r, h.color.g, h.color.b], i * 3);
      size[i] = h.size;
      phase[i] = h.phase;
      kind[i] = h.kind;
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('color', new BufferAttribute(col, 3));
    geo.setAttribute('aSize', new BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new BufferAttribute(phase, 1));
    geo.setAttribute('aKind', new BufferAttribute(kind, 1));
    geo.computeBoundingSphere();
    this.object = new Points(geo, glowPointsMaterial());
    this.object.name = name;
    this.object.renderOrder = 6;
    this.object.matrixAutoUpdate = false;
  }

  /** Medium/High: every halo and sparkle. Low: only the core ones (no wire-light or lamp-garland halos, no sparkles). */
  setDetail(on: boolean): void {
    this.object.geometry.setDrawRange(0, on ? this.count : this.coreCount);
  }

  dispose(): void {
    this.object.geometry.dispose();
  }
}

/** Releases the shared sprite material (after every GlowPoints using it is gone). */
export function disposeGlowPointsMaterial(): void {
  pointsMaterial?.dispose();
  pointsMaterial = null;
}
