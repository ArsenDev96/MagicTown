import {
  DataTexture,
  NearestFilter,
  RedFormat,
  UnsignedByteType,
  type Material,
  type MeshStandardMaterial,
} from 'three';

/**
 * Warm lit windows for Evening Mode (Phase 3.9.4).
 *
 * Every building shares one 2048² texture atlas, and its windows are drawn in that atlas
 * (white four-pane, blinds, sash, multi-pane, the barn's gable window, the barracks' windows...).
 * So the windows are lit right where the texture draws them, with no extra geometry: an evening
 * clone of the atlas material adds a warm glow to texels that are (1) inside one of the window
 * rectangles below and (2) dark, i.e. the glass, not the frame, the muntins or a sticker.
 *
 * The rectangles were measured on the atlas (pixels, origin top-left, as glTF UVs are) and
 * checked against the UVs the building meshes actually use. The broken window is left dark.
 * Variation: each building facade gets its own warm tint and brightness, and about one in ten
 * stays dark, from a hash of the building's position and the facade's direction. Each lit pane is
 * brightest in its middle, so it reads as light from inside rather than a flat panel.
 */

const ATLAS = 2048;
/**
 * [x0, y0, x1, y1] in atlas pixels (the glass area), and how glass is told apart: a brightness
 * threshold (darker = glass), or -1 for "bluish" (the barred window, whose bars are as dark as its glass).
 */
const WINDOWS: [number, number, number, number, number][] = [
  [764, 1253, 900, 1317, 0.5], // green wall, two panes
  [672, 1517, 778, 1662, 0.5], // white frame, four panes
  [810, 1520, 900, 1662, 0.78], // blinds (light grey slats: lit through)
  [1064, 1408, 1127, 1510, 0.55], // multi-pane, left
  [1147, 1432, 1222, 1512, 0.55], // multi-pane, right
  [1062, 1530, 1137, 1665, 0.68], // sash window (blue-grey glass)
  [1426, 1337, 1449, 1373, 0.5], // barn gable window
  [463, 1200, 543, 1240, 0.45], // barrack concrete wall window
  [135, 1004, 202, 1020, 0.6], // barrack window strip
  [537, 1812, 732, 1882, -1], // yellow barrack, window behind bars
];

/** Distinct glass tests (index = class 1..7 in the mask; 0 = not a window). */
const CLASSES = [...new Set(WINDOWS.map((w) => w[4]))];
/** Mask resolution: 4 atlas pixels per texel (window edges are frames, which the glass test excludes anyway). */
const MASK = 512;
let mask: DataTexture | null = null;

/**
 * The window rectangles as a 512² one-byte mask over the atlas (256 KB, built once): per texel the
 * glass test class (3 bits) and how close it is to the window's middle (5 bits). One texture fetch
 * per pixel instead of testing every rectangle (which measurably slowed software rendering).
 */
function windowMask(): DataTexture {
  if (mask) return mask;
  const data = new Uint8Array(MASK * MASK);
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (const [x0, y0, x1, y1, thr] of WINDOWS) {
    const cls = CLASSES.indexOf(thr) + 1;
    for (let j = Math.floor((y0 / ATLAS) * MASK); j <= Math.ceil((y1 / ATLAS) * MASK); j++) {
      for (let i = Math.floor((x0 / ATLAS) * MASK); i <= Math.ceil((x1 / ATLAS) * MASK); i++) {
        const px = ((i + 0.5) / MASK) * ATLAS, py = ((j + 0.5) / MASK) * ATLAS;
        if (px < x0 || px > x1 || py < y0 || py > y1) continue;
        // Brightest in the middle of the window, softer towards its frame (0.5..1, stored as 0..31).
        const d = Math.hypot((px - x0) / (x1 - x0) - 0.5, (py - y0) / (y1 - y0) - 0.5) * 2;
        const centre = 1 - smooth(0.25, 1.35, d);
        data[j * MASK + i] = cls * 32 + Math.round(centre * 31);
      }
    }
  }
  mask = new DataTexture(data, MASK, MASK, RedFormat, UnsignedByteType);
  mask.magFilter = mask.minFilter = NearestFilter;
  mask.generateMipmaps = false;
  mask.name = 'window-mask';
  mask.needsUpdate = true;
  return mask;
}

export function disposeWindowMask(): void {
  mask?.dispose();
  mask = null;
}

/**
 * Evening clone of the building atlas material. `amount` (shared uniform, 0..1) fades the glow in
 * and out during a switch. The source material is not modified.
 */
export function createWindowGlowMaterial(source: Material, amount: { value: number }): MeshStandardMaterial {
  const mat = (source as MeshStandardMaterial).clone();
  mat.name = `${source.name}_evening`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWinMask = { value: windowMask() };
    shader.uniforms.uWinThresh = { value: [0, ...CLASSES] };
    shader.uniforms.uWindows = amount;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWinSeed;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
{
  // One value per building facade: the building's position and the facade's direction (quadrant).
  // Faces that aren't walls (sills, hood tops sharing a window's texels) get 0: never lit.
  vec3 wn = normalize(mat3(modelMatrix) * objectNormal);
  float facade = floor(atan(wn.z, wn.x) / 1.5707963 + 0.5);
  vec2 key = floor(modelMatrix[3].xz * 0.5) + facade * 7.31;
  vWinSeed = abs(wn.y) > 0.6 ? 0.0 : fract(sin(dot(key, vec2(127.1, 311.7))) * 43758.5453);
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vWinSeed;
uniform sampler2D uWinMask;
uniform float uWinThresh[${CLASSES.length + 1}];
uniform float uWindows;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
{
  float m = floor(texture2D(uWinMask, fract(vMapUv)).r * 255.0 + 0.5);
  float cls = floor(m / 32.0);
  if (cls > 0.5) {
    float centre = 0.5 + 0.5 * (m - cls * 32.0) / 31.0;
    float t = uWinThresh[int(cls)];
    float lum = sqrt(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
    float glass = t < 0.0 ? smoothstep(0.0, 0.05, diffuseColor.b - diffuseColor.r) : smoothstep(t, t - 0.22, lum);
    float lit = step(0.1, vWinSeed);
    vec3 warm = mix(vec3(1.0, 0.66, 0.3), vec3(1.0, 0.5, 0.18), fract(vWinSeed * 7.13));
    totalEmissiveRadiance += warm * glass * centre * lit * uWindows * (0.6 + 0.4 * fract(vWinSeed * 3.71)) * (0.45 + 0.55 * (1.0 - lum));
  }
}`,
      );
  };
  mat.customProgramCacheKey = () => 'koreez-window-glow';
  return mat;
}
