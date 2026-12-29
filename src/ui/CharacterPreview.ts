import {
  CanvasTexture,
  CircleGeometry,
  PlaneGeometry,
  ShaderMaterial,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import type { Look, SpeciesId } from '../../shared/cosmetics.ts';
import { DEFAULT_WEAPON, WEAPONS, type WeaponId } from '../../shared/weapons.ts';
import { PlayerCharacter } from '../character/PlayerCharacter';
import { createPlayerState, NO_SWING } from '../character/PlayerState';

/** Front three-quarter view the preview starts at (and returns to on "reset rotation"). */
const HOME_YAW = 0.42;
/** Slow automatic turn (rad/s) after this long (s) without dragging. */
const AUTO_SPEED = 0.35;
const AUTO_AFTER = 2.5;
/** Drag sensitivity (rad per CSS px) and how quickly a flick's spin dies down (1/s). */
const DRAG_RATE = 0.011;
const SPIN_DECAY = 4;

/**
 * Backdrop colours (bottom, middle, top) per species: a colour that sets the character off (mint
 * behind the purple alien, lilac behind the green zombie).
 */
const THEMES: Record<SpeciesId, [string, string, string]> = {
  alien: ['#fff1c4', '#dcfff1', '#8de8d0'],
  zombie: ['#ffe2c6', '#f1e9ff', '#c4b0ff'],
};

/**
 * Interactive 3D character preview for the customization screen (Phase 3.8; several at once since
 * Phase 3.12, for the species cards).
 *
 * Drawn by the game's own renderer into the rectangle of a transparent `stage` element, right
 * after the town each frame: no second WebGL context, canvas or render loop, and nothing at all
 * while closed. The scene (its own lights and backdrop, one character sharing all geometry and
 * materials with the game) exists only while open; `close` disposes what it alone owns.
 */
export class CharacterPreview {
  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private character: PlayerCharacter | null = null;
  private readonly state = createPlayerState('preview', 0, 0, 0, HOME_YAW);
  private readonly homePrimary = this.state.primary;
  private owned: { dispose(): void }[] = [];
  private backdrop: ShaderMaterial | null = null;
  private bgScene: Scene | null = null;
  private stage: HTMLElement | null = null;
  /** Stage rectangle in CSS px (kept up to date by a ResizeObserver and window resizes). */
  private rect = { x: 0, y: 0, w: 0, h: 0 };
  /** Seconds since opening: the stage is re-measured every frame while the screen animates in. */
  private age = 0;
  private resizeObserver: ResizeObserver | null = null;
  private readonly onResize = () => this.measure();
  private readonly size = new Vector2();

  /**
   * Shows the held gameplay item (axe, Flame Blaster, snowball) too: an equipment preview. Off by
   * default, so that the preview shows the character design alone (Phase 3.12.1).
   */
  equipment = false;
  /**
   * Fixed framing height (m above the feet) instead of fitting the character and its accessories:
   * the same camera and scale for every character, for comparison screenshots. null = fit.
   */
  framingTop: number | null = null;
  /**
   * The scrolling box the stage sits in (Phase 3.16.2: the waiting lobby scrolls on phones): the
   * preview is drawn only where that box shows the stage, and re-measured as it scrolls.
   */
  clipTo: HTMLElement | null = null;

  private yaw = HOME_YAW;
  private spin = 0;
  private idle = AUTO_AFTER;
  private homing = false;
  private dragId = -1;
  private lastX = 0;
  private lastT = 0;

  get isOpen(): boolean {
    return this.scene !== null;
  }

  /** Builds the preview scene and starts drawing into `stage` (call when the screen opens). */
  open(stage: HTMLElement, look: Look): void {
    if (this.scene) this.close();
    this.stage = stage;
    const scene = new Scene();
    // Backdrop: a rounded panel drawn over the town (corners blend into what is behind).
    const bgGeo = new PlaneGeometry(2, 2);
    const bgMat = backdropMaterial();
    const bg = new Mesh(bgGeo, bgMat);
    bg.frustumCulled = false;
    this.bgScene = new Scene().add(bg); // its own pass: drawn first, the character on top
    this.backdrop = bgMat;
    // Same kind of light as the town (sky / ground hemisphere and a warm sun), from the front.
    scene.add(new HemisphereLight(0xeef4ff, 0xa89cb5, 1.75));
    const sun = new DirectionalLight(0xfff0d8, 2.5);
    sun.position.set(1.2, 2.6, 3);
    scene.add(sun);
    // A soft round "stage" spot under the character.
    const spotGeo = new CircleGeometry(0.85, 40);
    const spotMat = new MeshBasicMaterial({ map: spotTexture(), transparent: true, depthWrite: false });
    const spot = new Mesh(spotGeo, spotMat);
    spot.rotation.x = -Math.PI / 2;
    spot.position.y = 0.003;
    scene.add(spot);
    this.owned = [bgGeo, bgMat, spotGeo, spotMat, spotMat.map!];

    const character = new PlayerCharacter();
    character.setShadowCasting(false);
    character.setAppearance(look);
    scene.add(character.object);
    this.character = character;
    this.setTheme(look.species);
    this.camera = new PerspectiveCamera(26, 1, 0.1, 20);
    this.scene = scene;
    this.yaw = HOME_YAW;
    this.spin = 0;
    this.idle = 0; // a short look at the front first, then the slow turn
    this.age = 0;

    stage.addEventListener('pointerdown', this.onDown);
    stage.addEventListener('pointermove', this.onMove);
    stage.addEventListener('pointerup', this.onUp);
    stage.addEventListener('pointercancel', this.onUp);
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(stage);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('scroll', this.onResize, { capture: true, passive: true });
    this.measure();
  }

  /** Compiles the preview's shaders ahead of its first frame (its lights differ from the town's). */
  async compile(renderer: WebGLRenderer): Promise<void> {
    if (!this.scene || !this.camera || !this.character) return;
    this.character.update(this.state, 0);
    await renderer.compileAsync(this.scene, this.camera);
    if (this.bgScene) await renderer.compileAsync(this.bgScene, this.camera);
  }

  /** Stops drawing and frees everything only the preview used (shared character resources stay). */
  close(): void {
    const stage = this.stage;
    if (stage) {
      stage.removeEventListener('pointerdown', this.onDown);
      stage.removeEventListener('pointermove', this.onMove);
      stage.removeEventListener('pointerup', this.onUp);
      stage.removeEventListener('pointercancel', this.onUp);
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('scroll', this.onResize, { capture: true });
    for (const o of this.owned) o.dispose();
    this.owned = [];
    this.scene?.clear();
    this.scene = null;
    this.camera = null;
    this.character = null;
    this.backdrop = null;
    this.bgScene?.clear();
    this.bgScene = null;
    this.stage = null;
    this.dragId = -1;
  }

  /** Shows another appearance (only the changed accessories are swapped). */
  setLook(look: Look): void {
    this.character?.setAppearance(look);
    this.setTheme(look.species);
  }

  /** What the character holds: a Survival weapon (Phase 3.21.8), or null for the usual pose. */
  setWeapon(weapon: WeaponId | null): void {
    this.state.primary = weapon ?? this.homePrimary;
    this.equipment = weapon !== null;
    // A gun is shown held up, not hanging at the side: a shot's pose, held still after its kick.
    this.state.swingTime = weapon && weapon !== DEFAULT_WEAPON ? WEAPONS[weapon].impactMs / 1000 + 0.22 : NO_SWING;
  }

  /** Backdrop colours for the species. */
  private setTheme(species: SpeciesId): void {
    const u = this.backdrop?.uniforms;
    if (!u) return;
    THEMES[species].forEach((hex, i) => {
      const c = parseInt(hex.slice(1), 16);
      (u.colors.value as Vector3[])[i].set(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    });
  }

  /** Turns back to the starting three-quarter view. */
  resetRotation(): void {
    this.homing = true;
    this.spin = 0;
    this.idle = 0;
  }

  /** Turns to `yaw` and holds still for a while (screenshots and tests). */
  turnTo(yaw: number): void {
    this.yaw = yaw;
    this.spin = 0;
    this.homing = false;
    this.idle = -30;
  }

  /** The character shown (tests). */
  describe(): { open: boolean; yaw: number; look: Look | null; accessoryTop: number; rect: { x: number; y: number; w: number; h: number } } {
    return { open: this.isOpen, yaw: this.yaw, look: this.character?.appearance ?? null, accessoryTop: this.character?.accessoryTop ?? 0, rect: { ...this.rect } };
  }

  /** The character shown (tests and screenshots). */
  get shown(): PlayerCharacter | null {
    return this.character;
  }

  /**
   * Advances the idle animation and draws the preview into the stage's rectangle. Call once per
   * frame after the main scene was rendered; does nothing while closed or with no room to draw.
   */
  render(renderer: WebGLRenderer, dt: number): void {
    const { scene, camera, character } = this;
    if (!scene || !camera || !character) return;
    // The screen slides in (CSS animation; transforms don't trigger the ResizeObserver).
    if (this.age < 0.6) this.measure();
    this.age += dt;
    const r = this.rect;
    if (r.w < 8 || r.h < 8) return;

    // Rotation: dragging, then a little spin, then (after a pause) a slow automatic turn.
    if (this.dragId === -1) {
      this.idle += dt;
      if (this.homing) {
        const d = Math.atan2(Math.sin(HOME_YAW - this.yaw), Math.cos(HOME_YAW - this.yaw));
        this.yaw += d * (1 - Math.exp(-8 * dt));
        if (Math.abs(d) < 0.002) {
          this.yaw = HOME_YAW;
          this.homing = false;
        }
        this.idle = 0;
      } else {
        this.yaw += this.spin * dt;
        this.spin *= Math.exp(-SPIN_DECAY * dt);
        if (this.idle > AUTO_AFTER) this.yaw += AUTO_SPEED * dt * Math.min(1, this.idle - AUTO_AFTER);
      }
    }
    this.state.yaw = this.yaw;
    character.update(this.state, dt);

    // Frame the whole character (tall hats included) whatever the stage's shape.
    const aspect = r.w / r.h;
    camera.aspect = aspect;
    character.showHeldItem = this.equipment;
    const top = this.framingTop ?? Math.max(1.25, character.visualTop - 0.04);
    const height = top + 0.2;
    const fitH = height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const fitW = 1.15 / 2 / Math.tan((camera.fov * Math.PI) / 360) / aspect;
    const dist = Math.max(fitH, fitW) * 1.05;
    const cy = height / 2 - 0.08;
    camera.position.set(0, cy + dist * 0.16, dist);
    camera.lookAt(0, cy, 0);
    camera.updateProjectionMatrix();

    this.backdrop!.uniforms.size.value.set(r.w, r.h);
    renderer.getSize(this.size);
    const y = this.size.y - (r.y + r.h);
    // Only the part its scrolling box shows (the whole stage when there is none).
    const c = this.clip;
    const sx = Math.max(r.x, c.x), sy = Math.max(r.y, c.y);
    const sw = Math.min(r.x + r.w, c.x + c.w) - sx, sh = Math.min(r.y + r.h, c.y + c.h) - sy;
    if (sw < 1 || sh < 1) return;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setScissor(sx, this.size.y - (sy + sh), sw, sh);
    renderer.setViewport(r.x, y, r.w, r.h);
    renderer.clearDepth();
    if (this.bgScene) renderer.render(this.bgScene, camera);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.x, this.size.y);
    renderer.autoClear = autoClear;
  }

  /** The visible part of `clipTo` in CSS px (the whole window without one). */
  private clip = { x: -1e5, y: -1e5, w: 2e5, h: 2e5 };

  private measure(): void {
    if (!this.stage) return;
    const b = this.stage.getBoundingClientRect();
    this.rect = { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
    const c = this.clipTo?.getBoundingClientRect();
    this.clip = c ? { x: Math.round(c.left), y: Math.round(c.top), w: Math.round(c.width), h: Math.round(c.height) } : { x: -1e5, y: -1e5, w: 2e5, h: 2e5 };
  }

  private readonly onDown = (e: PointerEvent) => {
    if (this.dragId !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.dragId = e.pointerId;
    this.lastX = e.clientX;
    this.lastT = e.timeStamp;
    this.spin = 0;
    this.homing = false;
    this.stage?.setPointerCapture(e.pointerId);
    this.stage?.classList.add('dragging');
    e.preventDefault();
  };

  private readonly onMove = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    const dx = e.clientX - this.lastX;
    const dt = Math.max(1 / 240, (e.timeStamp - this.lastT) / 1000);
    this.lastX = e.clientX;
    this.lastT = e.timeStamp;
    this.yaw += dx * DRAG_RATE;
    // Remember the flick speed (rad/s), smoothed over the last few moves.
    this.spin = this.spin * 0.6 + ((dx * DRAG_RATE) / dt) * 0.4;
    this.idle = 0;
  };

  private readonly onUp = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    this.dragId = -1;
    this.idle = 0;
    this.spin = Math.max(-6, Math.min(6, this.spin));
    this.stage?.classList.remove('dragging');
  };
}

/** Corner radius of the preview panel (CSS px; matches .cz-stage-wrap in style.css). */
const PANEL_RADIUS = 22;

/**
 * Backdrop of the preview: a soft three-colour gradient (see THEMES) filling the stage, with rounded,
 * anti-aliased corners through which the town behind stays visible. A full-viewport quad.
 * Also used by the lobby's portraits (src/ui/Portraits.ts), with square corners.
 */
export function backdropMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      size: { value: new Vector2(1, 1) },
      radius: { value: PANEL_RADIUS },
      colors: { value: [new Vector3(1, 0.851, 0.8), new Vector3(0.914, 0.894, 1), new Vector3(0.749, 0.882, 1)] },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    // Colours are written as sRGB directly (no colour-space conversion for this pass).
    fragmentShader: /* glsl */ `
      uniform vec2 size;
      uniform float radius;
      uniform vec3 colors[3];
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * size;
        vec2 q = abs(p) - (size * 0.5 - radius);
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
        float a = clamp(0.5 - d, 0.0, 1.0);
        vec3 bottom = colors[0];
        vec3 mid = colors[1];
        vec3 top = colors[2];
        float t = vUv.y;
        vec3 c = t > 0.45 ? mix(mid, top, (t - 0.45) / 0.55) : mix(bottom, mid, t / 0.45);
        // A light glow behind the character.
        float g = 1.0 - smoothstep(0.0, 0.62, length((vUv - vec2(0.5, 0.5)) * vec2(size.x / size.y, 1.0)));
        c = mix(c, vec3(1.0), g * 0.35);
        gl_FragColor = vec4(c, a);
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

/** Round soft spot for the floor under the character. */
function spotTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,0.95)');
  r.addColorStop(0.62, 'rgba(255,255,255,0.75)');
  r.addColorStop(0.8, 'rgba(255,255,255,0.25)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
