import {
  CanvasTexture,
  Color,
  Group,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Object3D,
} from 'three';
import type { PlayerState } from '../character/PlayerState';
import { iconCanvas, POWERUP_COLORS } from './powerupArt';

/**
 * Active power-up abilities shown on a character (Phase 3.5), for the local player and remote
 * players alike:
 * - Protection Shield: a transparent blue bubble, brighter at its rim (a tiny fresnel shader).
 * - Speed Boost / Super Jump: a small yellow bolt / green arrow badge circling the head.
 * Each effect blinks during its last 2 seconds. Geometry, materials and textures are shared by
 * every character; per character it is one group, one mesh and two sprites, updated in place.
 */

/** Seconds before the end when an effect starts blinking. */
const ENDING = 2;
const BUBBLE_Y = 0.66;
const BADGE_Y = 1.38;
const BADGE_RADIUS = 0.36;
const BADGE_SIZE = 0.26;

let shared: { bubble: SphereGeometry; bubbleMat: ShaderMaterial; speed: SpriteMaterial; jump: SpriteMaterial } | null = null;

function resources() {
  if (shared) return shared;
  const bubbleMat = new ShaderMaterial({
    uniforms: { color: { value: new Color(POWERUP_COLORS.shield) } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
        float a = 0.1 + 0.6 * pow(rim, 2.5);
        gl_FragColor = vec4(mix(color, vec3(1.0), rim * 0.35), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
  const sprite = (kind: 'speed' | 'jump') => {
    const tex = new CanvasTexture(iconCanvas(kind));
    tex.colorSpace = SRGBColorSpace;
    return new SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  };
  shared = { bubble: new SphereGeometry(0.78, 24, 16), bubbleMat, speed: sprite('speed'), jump: sprite('jump') };
  return shared;
}

const showing = (left: number, now: number) => left > 0 && (left > ENDING || Math.floor(now * 6) % 2 === 0);

export class AbilityEffects {
  readonly object = new Group();
  private readonly bubble: Mesh;
  private readonly speed: Sprite;
  private readonly jump: Sprite;

  constructor() {
    const r = resources();
    this.object.name = 'AbilityEffects';
    this.bubble = new Mesh(r.bubble, r.bubbleMat);
    this.bubble.position.y = BUBBLE_Y;
    this.bubble.renderOrder = 3;
    this.speed = new Sprite(r.speed);
    this.jump = new Sprite(r.jump);
    for (const s of [this.speed, this.jump]) {
      s.scale.set(BADGE_SIZE, BADGE_SIZE, 1);
      s.renderOrder = 3;
    }
    this.object.add(this.bubble, this.speed, this.jump);
    this.object.visible = false;
  }

  /** Everything visible, for compiling shaders before the game starts (add to the scene briefly). */
  warmup(parent: Object3D): void {
    this.object.visible = this.bubble.visible = this.speed.visible = this.jump.visible = true;
    parent.add(this.object);
  }

  /** What is shown right now (tests and debugging). */
  describe(): { bubble: boolean; badges: number } {
    const on = this.object.visible;
    return { bubble: on && this.bubble.visible, badges: on ? Number(this.speed.visible) + Number(this.jump.visible) : 0 };
  }

  /**
   * `left`: seconds left of [speed, jump, shield]. Hidden while the character is knocked out.
   * `now` in seconds (blinking and the badges' circling).
   */
  update(state: PlayerState, speedLeft: number, jumpLeft: number, shieldLeft: number, now: number): void {
    const any = !state.down && (speedLeft > 0 || jumpLeft > 0 || shieldLeft > 0);
    this.object.visible = any;
    if (!any) return;
    this.object.position.set(state.position.x, state.position.y, state.position.z);
    this.bubble.visible = showing(shieldLeft, now);
    if (this.bubble.visible) this.bubble.scale.setScalar(1 + Math.sin(now * 4) * 0.025);
    const sp = showing(speedLeft, now), jp = showing(jumpLeft, now);
    this.speed.visible = sp;
    this.jump.visible = jp;
    // Badges circle the head; two of them stay on opposite sides.
    const a = now * 1.8;
    if (sp) this.speed.position.set(Math.cos(a) * BADGE_RADIUS, BADGE_Y + Math.sin(now * 3) * 0.03, Math.sin(a) * BADGE_RADIUS);
    if (jp) {
      const b = speedLeft > 0 ? a + Math.PI : a;
      this.jump.position.set(Math.cos(b) * BADGE_RADIUS, BADGE_Y + Math.sin(now * 3 + 1.5) * 0.03, Math.sin(b) * BADGE_RADIUS);
    }
  }
}
