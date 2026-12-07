import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBAFormat,
  type ColorRepresentation,
  type IUniform,
  type Material,
} from 'three';

/**
 * Winter versions of the town's materials (Phase 3.9).
 *
 * The map's own materials are never changed: each winter material is a clone whose fragment
 * shader blends towards snow. Two cheap variants:
 *  - 'patches': snow cover from a tiny tileable noise texture sampled in world XZ (ground, lawns,
 *    sidewalks, yards, roads). Two texture fetches per pixel, no extra geometry, no UVs needed
 *    (the ground is a single 2-triangle quad without UVs).
 *  - 'up': snow on upward-facing faces only (tree foliage, lamp heads, flat tops of props and
 *    vehicles), from the world-space normal plus the same noise, so silhouettes stay unchanged.
 * All clones of one variant share one GPU program (customProgramCacheKey); per-material values are uniforms.
 *
 * Low quality uses cheap variants (`cheap`): 'patches' becomes a plain colour (the average of the
 * snow cover, no shader change at all) and 'up' drops the noise texture (normal.y only). Measured
 * under software rendering, the noise fetches on full-screen ground were the main per-pixel cost.
 */

export interface SnowParams {
  /** 'patches': world-space noise only. 'up': upward-facing faces (normal.y) modulated by noise. */
  mode: 'patches' | 'up';
  /** Colour the base surface is tinted to before snow is applied (keeps roads, sidewalks readable). */
  base?: ColorRepresentation;
  /** Overall snow amount 0..1 (max blend). */
  amount: number;
  /** Noise threshold: higher = less of the surface covered. */
  edge: number;
  /** Softness of the snow/no-snow border. */
  soft?: number;
  /** 'up' mode: normal.y range over which snow fades in (e.g. 0.5..0.8). */
  upLo?: number;
  upHi?: number;
  /** Snow colours: shaded (blue-gray) and lit (white); the noise picks between them. */
  shade?: ColorRepresentation;
  light?: ColorRepresentation;
  roughness?: number;
}

const SNOW_LIGHT = '#f6f9fc';
const SNOW_SHADE = '#d5e1ee';

let noiseTexture: DataTexture | null = null;

/** 128² tileable value noise: R = large blobs, G = medium detail, B = fine grain. Generated once. */
export function snowNoiseTexture(): DataTexture {
  if (noiseTexture) return noiseTexture;
  const N = 128;
  const data = new Uint8Array(N * N * 4);
  const layer = (cells: number, seed: number, octaves: number) => {
    const out = new Float32Array(N * N);
    let norm = 0;
    for (let o = 0, amp = 1, c = cells; o < octaves; o++, amp *= 0.5, c *= 2) {
      const lattice = new Float32Array(c * c);
      let s = (seed + o * 7919) >>> 0;
      for (let i = 0; i < lattice.length; i++) {
        s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
        lattice[i] = (s & 0xffff) / 0xffff;
      }
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const fx = (x / N) * c, fy = (y / N) * c;
          const x0 = Math.floor(fx), y0 = Math.floor(fy);
          const tx = fx - x0, ty = fy - y0;
          const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
          const at = (i: number, j: number) => lattice[((j % c) * c) + (i % c)];
          const v = (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
          out[y * N + x] += v * amp;
        }
      }
      norm += amp;
    }
    for (let i = 0; i < out.length; i++) out[i] /= norm;
    return out;
  };
  const r = layer(4, 11, 3), g = layer(8, 23, 2), b = layer(32, 37, 1);
  for (let i = 0; i < N * N; i++) {
    data[i * 4] = Math.round(r[i] * 255);
    data[i * 4 + 1] = Math.round(g[i] * 255);
    data[i * 4 + 2] = Math.round(b[i] * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new DataTexture(data, N, N, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.name = 'snow-noise';
  tex.needsUpdate = true;
  noiseTexture = tex;
  return tex;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function disposeSnowNoise(): void {
  noiseTexture?.dispose();
  noiseTexture = null;
}

const VERT_DECL = /* glsl */ `#include <common>
varying vec3 vSnowWorld;`;
const VERT_BODY = /* glsl */ `#include <project_vertex>
vSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`;

const FRAG_DECL = /* glsl */ `#include <common>
varying vec3 vSnowWorld;
uniform sampler2D snowNoise;
uniform vec3 snowBase;
uniform float snowBaseMix;
uniform vec3 snowShade;
uniform vec3 snowLight;
uniform vec4 snowCover; // amount, edge, soft, unused
uniform vec2 snowUp;    // normal.y range`;

const FRAG_BODY = (up: boolean, noise: boolean) => /* glsl */ `#include <normal_fragment_maps>
{
  ${noise ? `float nA = texture2D(snowNoise, vSnowWorld.xz * 0.021).r;
  float nB = texture2D(snowNoise, vSnowWorld.xz * 0.12 + vec2(0.37, 0.61)).g;` : 'float nA = 0.5, nB = 0.5;'}
  float n = nA * 0.55 + nB * 0.45;
  diffuseColor.rgb = mix(diffuseColor.rgb, snowBase, snowBaseMix);
  float cover = smoothstep(snowCover.y - snowCover.z, snowCover.y + snowCover.z, n);
  ${up ? `vec3 snowN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  cover = smoothstep(snowUp.x, snowUp.y, snowN.y + (n - 0.5) * 0.35) * (0.55 + 0.45 * cover);` : ''}
  vec3 snowCol = mix(snowShade, snowLight, smoothstep(0.3, 0.7, nA * 0.6 + nB * 0.4));
  diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, cover * snowCover.x);
}`;

/** Clone of `source` that renders snow-covered. The source material is not modified. */
export function createWinterMaterial(source: Material, params: SnowParams, cheap = false): MeshStandardMaterial {
  const mat = (source as MeshStandardMaterial).clone();
  mat.name = `${source.name}_winter${cheap ? '_low' : ''}`;
  if (params.roughness !== undefined) mat.roughness = params.roughness;
  if (cheap && params.mode === 'patches') {
    // Average look of the patches: base tint, then the expected share of snow cover.
    if (params.base !== undefined) mat.color.set(params.base);
    const cover = params.amount * smoothstep(params.edge - 0.2, params.edge + 0.2, 0.5);
    const snow = new Color(params.shade ?? SNOW_SHADE).lerp(new Color(params.light ?? SNOW_LIGHT), 0.6);
    mat.color.lerp(snow, cover);
    return mat;
  }
  const uniforms: Record<string, IUniform> = {
    snowNoise: { value: snowNoiseTexture() },
    snowBase: { value: new Color(params.base ?? '#ffffff') },
    snowBaseMix: { value: params.base !== undefined ? 1 : 0 },
    snowShade: { value: new Color(params.shade ?? SNOW_SHADE) },
    snowLight: { value: new Color(params.light ?? SNOW_LIGHT) },
    snowCover: { value: [params.amount, params.edge, params.soft ?? 0.08, 0] },
    snowUp: { value: [params.upLo ?? 0.5, params.upHi ?? 0.8] },
  };
  // vec4/vec2 uniforms: plain arrays are uploaded as-is by three's uniform setters.
  const up = params.mode === 'up';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERT_DECL).replace('#include <project_vertex>', VERT_BODY);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', FRAG_DECL).replace('#include <normal_fragment_maps>', FRAG_BODY(up, !cheap));
  };
  const key = `koreez-snow-${up ? 'up' : 'patches'}${cheap ? '-low' : ''}`;
  mat.customProgramCacheKey = () => key;
  mat.userData.snow = uniforms;
  return mat;
}
