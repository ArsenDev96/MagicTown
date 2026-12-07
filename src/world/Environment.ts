import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Matrix4,
  Mesh,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import type { QualityPreset } from '../core/quality';
import type { EnvironmentId } from './seasons/environmentMode';

/**
 * Sky, light and fog per look. Phase 3.9 added the winter daytime preset; Phase 3.9.4 adds the
 * evening (blue hour) for both seasons: four looks in all, switched with a short cross-fade.
 */
interface LookDef {
  /** Vertical sky gradient: [position from the zenith (0) to the nadir (1), sRGB colour]; 5 stops. */
  sky: [number, string][];
  fog: string;
  /** Fog starts at min(fogNear, far plane × fogNearFactor). */
  fogNear: number;
  fogNearFactor: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** The sun by day, the moon in the evening (same direction, so cached shadows stay valid). */
  sunColor: string;
  sunIntensity: number;
}

const LOOKS: Record<EnvironmentId, { day: LookDef; evening: LookDef }> = {
  classic: {
    // The original Classic Town look (unchanged since Phase 1).
    day: {
      sky: [[0, '#5d9ee8'], [0.42, '#a9d0f2'], [0.5, '#cfe6f7'], [0.56, '#b9d4e4'], [1, '#9fbccc']],
      fog: '#cfe6f7',
      fogNear: 90,
      fogNearFactor: 0.4,
      hemiSky: '#dcecff',
      hemiGround: '#6f6a4a',
      hemiIntensity: 1.25,
      sunColor: '#fff0d8',
      sunIntensity: 2.4,
    },
    // Blue hour: deep blue sky with a last lilac glow at the horizon, soft blue ambient light,
    // a cool moon, and enough light that streets, buildings and players stay easy to see.
    evening: {
      sky: [[0, '#0c1c48'], [0.38, '#2a4a8a'], [0.5, '#7a7fb8'], [0.56, '#3a4f7e'], [1, '#26344f']],
      fog: '#3b4f80',
      fogNear: 55,
      fogNearFactor: 0.3,
      hemiSky: '#8aa6e8',
      hemiGround: '#3e4258',
      hemiIntensity: 1.32,
      sunColor: '#a9c2ff',
      sunIntensity: 0.85,
    },
  },
  // Winter daytime: pale blue sky, soft low sun, cool blue-gray shadows (from the sky light),
  // bright snow bounce from below, and a gentle haze for depth. Still a cheerful, clear day.
  christmas: {
    day: {
      sky: [[0, '#6fa6e0'], [0.38, '#a9cdee'], [0.5, '#e2eef8'], [0.56, '#d6e3ee'], [1, '#c2d2de']],
      fog: '#dde9f4',
      fogNear: 70,
      fogNearFactor: 0.33,
      hemiSky: '#d4e6ff',
      hemiGround: '#a9b6c6',
      hemiIntensity: 1.3,
      sunColor: '#fff1df',
      sunIntensity: 2.05,
    },
    // Christmas blue hour: like Classic's, with the snow reflecting a little more light.
    evening: {
      sky: [[0, '#0b1a44'], [0.38, '#284684'], [0.5, '#7d80b6'], [0.56, '#40567f'], [1, '#2c3b56']],
      fog: '#42578a',
      fogNear: 55,
      fogNearFactor: 0.3,
      hemiSky: '#86a2e2',
      hemiGround: '#52608a',
      hemiIntensity: 1.2,
      sunColor: '#a9c2ff',
      sunIntensity: 0.75,
    },
  },
};

/** A look in tweenable form (linear working-space colours; sky stops in sRGB for the gradient). */
interface Look {
  skyAt: number[];
  sky: Color[];
  fog: Color;
  fogNear: number;
  fogNearFactor: number;
  hemiSky: Color;
  hemiGround: Color;
  hemiIntensity: number;
  sunColor: Color;
  sunIntensity: number;
  evening: number;
}

function resolve(def: LookDef, evening: number): Look {
  return {
    skyAt: def.sky.map((s) => s[0]),
    sky: def.sky.map((s) => new Color(s[1]).convertLinearToSRGB()),
    fog: new Color(def.fog),
    fogNear: def.fogNear,
    fogNearFactor: def.fogNearFactor,
    hemiSky: new Color(def.hemiSky),
    hemiGround: new Color(def.hemiGround),
    hemiIntensity: def.hemiIntensity,
    sunColor: new Color(def.sunColor),
    sunIntensity: def.sunIntensity,
    evening,
  };
}

function copyLook(out: Look, a: Look): void {
  for (let i = 0; i < out.sky.length; i++) {
    out.sky[i].copy(a.sky[i]);
    out.skyAt[i] = a.skyAt[i];
  }
  out.fog.copy(a.fog);
  out.hemiSky.copy(a.hemiSky);
  out.hemiGround.copy(a.hemiGround);
  out.sunColor.copy(a.sunColor);
  out.fogNear = a.fogNear;
  out.fogNearFactor = a.fogNearFactor;
  out.hemiIntensity = a.hemiIntensity;
  out.sunIntensity = a.sunIntensity;
  out.evening = a.evening;
}

function lerpLook(out: Look, a: Look, b: Look, t: number): void {
  const mix = (x: number, y: number) => x + (y - x) * t;
  for (let i = 0; i < out.sky.length; i++) {
    out.sky[i].copy(a.sky[i]).lerp(b.sky[i], t);
    out.skyAt[i] = mix(a.skyAt[i], b.skyAt[i]);
  }
  out.fog.copy(a.fog).lerp(b.fog, t);
  out.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
  out.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, t);
  out.sunColor.copy(a.sunColor).lerp(b.sunColor, t);
  out.fogNear = mix(a.fogNear, b.fogNear);
  out.fogNearFactor = mix(a.fogNearFactor, b.fogNearFactor);
  out.hemiIntensity = mix(a.hemiIntensity, b.hemiIntensity);
  out.sunIntensity = mix(a.sunIntensity, b.sunIntensity);
  out.evening = mix(a.evening, b.evening);
}

/** Length of a switch between looks (s). */
const FADE = 0.8;

// The same vertical gradient the earlier sky texture had (stops mixed in sRGB, as a canvas
// gradient is). The colours are uniforms, so a switch can fade smoothly. Computed per vertex of a
// finely divided dome (64 rings, ~3° each): per pixel it measurably slowed software rendering.
const SKY_VERT = /* glsl */ `
uniform vec3 uSky[5];
uniform float uSkyAt[5];
varying vec3 vColor;
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
void main() {
  vec3 d = normalize(position);
  float s = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.14159265;
  vec3 c = uSky[0];
  for (int i = 1; i < 5; i++) c = mix(c, uSky[i], clamp((s - uSkyAt[i - 1]) / max(1e-4, uSkyAt[i] - uSkyAt[i - 1]), 0.0, 1.0));
  vColor = toLinear(c);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Sky gradient, hemisphere + sun lighting and light distance fog.
 * The sun's shadow camera follows the player and is snapped to shadow-map
 * texels to avoid shimmering.
 */
export class Environment {
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  private readonly sunDir = new Vector3(0.55, 1.0, 0.4).normalize();
  private readonly lightBasis = new Matrix4();
  private readonly lightBasisInv = new Matrix4();
  private readonly tmp = new Vector3();
  private extent = 28;
  private mapSize = 1024;
  private mode: QualityPreset['shadowUpdate'] = 'dynamic';
  private readonly center = new Vector3();
  private hasCenter = false;
  private farPlane = 300;
  private readonly looks: Record<EnvironmentId, { day: Look; evening: Look }>;
  private readonly from: Look;
  private readonly to: Look;
  private readonly current: Look;
  private fade = 1;
  private readonly skyDome: Mesh;
  private readonly skyMaterial: ShaderMaterial;
  private season: EnvironmentId = 'classic';
  private eveningOn = false;

  constructor(private readonly scene: Scene) {
    this.looks = {
      classic: { day: resolve(LOOKS.classic.day, 0), evening: resolve(LOOKS.classic.evening, 1) },
      christmas: { day: resolve(LOOKS.christmas.day, 0), evening: resolve(LOOKS.christmas.evening, 1) },
    };
    this.from = resolve(LOOKS.classic.day, 0);
    this.to = resolve(LOOKS.classic.day, 0);
    this.current = resolve(LOOKS.classic.day, 0);

    // Sky: a dome around the camera, drawn first and behind everything.
    this.skyMaterial = new ShaderMaterial({
      name: 'koreez_sky',
      uniforms: { uSky: { value: this.current.sky }, uSkyAt: { value: this.current.skyAt } },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.skyDome = new Mesh(new SphereGeometry(10, 24, 64), this.skyMaterial);
    this.skyDome.name = 'sky';
    this.skyDome.renderOrder = -1000;
    this.skyDome.frustumCulled = false;
    this.skyDome.matrixAutoUpdate = false;
    // Centred on whichever camera draws it (the game camera, or any other view of this scene).
    this.skyDome.onBeforeRender = (_r, _s, camera) => {
      this.skyDome.matrixWorld.makeTranslation(camera.matrixWorld.elements[12], camera.matrixWorld.elements[13], camera.matrixWorld.elements[14]);
    };
    scene.background = null;
    scene.add(this.skyDome);
    scene.fog = new Fog(new Color(LOOKS.classic.day.fog), 90, 300);

    this.hemi = new HemisphereLight(LOOKS.classic.day.hemiSky, LOOKS.classic.day.hemiGround, LOOKS.classic.day.hemiIntensity);
    scene.add(this.hemi);

    this.sun = new DirectionalLight(LOOKS.classic.day.sunColor, LOOKS.classic.day.sunIntensity);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);

    this.lightBasis.lookAt(new Vector3(), this.sunDir.clone().negate(), new Vector3(0, 1, 0));
    this.lightBasisInv.copy(this.lightBasis).invert();
    this.apply();
  }

  applyQuality(q: QualityPreset): void {
    const s = this.sun.shadow;
    this.sun.castShadow = q.shadows;
    this.extent = q.shadowExtent;
    this.mapSize = q.shadowMapSize;
    this.mode = q.shadowUpdate;
    this.hasCenter = false;
    s.camera.left = -q.shadowExtent;
    s.camera.right = q.shadowExtent;
    s.camera.top = q.shadowExtent;
    s.camera.bottom = -q.shadowExtent;
    s.camera.updateProjectionMatrix();
    s.radius = q.shadowRadius;
    if (s.mapSize.x !== q.shadowMapSize) {
      s.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      s.map?.dispose();
      s.map = null;
    }
    this.farPlane = q.farPlane;
    this.applyFog();
  }

  /**
   * Switches to the look of `season` by day or in the evening (Phases 3.9, 3.9.4). With `instant`
   * it applies at once; otherwise it fades over FADE seconds in animate(). Shadows are unchanged.
   */
  setLook(season: EnvironmentId, evening: boolean, instant = false): void {
    this.season = season;
    this.eveningOn = evening;
    copyLook(this.from, this.current);
    copyLook(this.to, this.looks[season][evening ? 'evening' : 'day']);
    this.fade = instant ? 1 : 0;
    if (instant) {
      copyLook(this.current, this.to);
      this.apply();
    }
  }

  get look(): { season: EnvironmentId; evening: boolean; amount: number; fading: boolean } {
    return { season: this.season, evening: this.eveningOn, amount: this.current.evening, fading: this.fade < 1 };
  }

  /** Evening amount, 0 (day) to 1 (evening), eased during a switch. */
  get evening(): number {
    return this.current.evening;
  }

  /**
   * Per frame: advances a running switch. Returns true while the look is changing (the caller
   * then refreshes what depends on the evening amount).
   */
  animate(dt: number): boolean {
    if (this.fade >= 1) return false;
    this.fade = Math.min(1, this.fade + dt / FADE);
    const t = this.fade * this.fade * (3 - 2 * this.fade);
    lerpLook(this.current, this.from, this.to, t);
    this.apply();
    return true;
  }

  private apply(): void {
    const c = this.current;
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = c.hemiIntensity;
    this.sun.color.copy(c.sunColor);
    this.sun.intensity = c.sunIntensity;
    this.applyFog();
  }

  private applyFog(): void {
    const c = this.current;
    const fog = this.scene.fog as Fog;
    fog.color.copy(c.fog);
    fog.far = this.farPlane * 0.98;
    fog.near = Math.min(c.fogNear, this.farPlane * c.fogNearFactor);
  }

  /**
   * Re-centres the sun and its shadow frustum on `focus`. In 'cached' mode it
   * only moves once the focus has drifted `extent * 0.35` from the current
   * centre. Returns true when the shadow map must be re-rendered.
   */
  update(focus: Vector3): boolean {
    if (this.mode === 'cached' && this.hasCenter) {
      const dx = focus.x - this.center.x, dz = focus.z - this.center.z;
      const limit = this.extent * 0.35;
      if (dx * dx + dz * dz < limit * limit) return false;
    }
    this.center.copy(focus);
    this.hasCenter = true;
    const texel = (2 * this.extent) / this.mapSize;
    const p = this.tmp.copy(focus).applyMatrix4(this.lightBasisInv);
    p.x = Math.round(p.x / texel) * texel;
    p.y = Math.round(p.y / texel) * texel;
    p.applyMatrix4(this.lightBasis);
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(this.sunDir, 80);
    this.sun.target.updateMatrixWorld();
    return true;
  }
}
