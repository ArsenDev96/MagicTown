import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshLambertMaterial,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type ShaderMaterial,
  type WebGLRenderer,
} from 'three';
import type { Look } from '../../shared/cosmetics.ts';
import { CELEBRATIONS, type GestureId } from '../character/gestures';
import { PlayerCharacter } from '../character/PlayerCharacter';
import { createPlayerState, type PlayerState } from '../character/PlayerState';
import { backdropMaterial } from './CharacterPreview';

/** One character on the stage (Phase 3.18). `y` is the height of what it stands on (a podium step). */
export interface StageFigure {
  look: Look;
  x: number;
  y: number;
  z: number;
  /** Facing (0 = towards the camera). */
  yaw: number;
  scale: number;
  /** 'winner': celebrates in a loop; 'short': one short celebration; 'idle': just stands. */
  role: 'winner' | 'short' | 'idle';
  /** Seconds after the stage opens before it starts. */
  delay: number;
}

export interface StagePlatform {
  x: number;
  /** Height of the top (m). */
  top: number;
  width: number;
  depth: number;
  color: string;
}

export interface StageSpec {
  figures: StageFigure[];
  platforms: StagePlatform[];
  /** Backdrop gradient, bottom → middle → top. */
  colors: [string, string, string];
  /** Confetti and sparkle colours. */
  confetti: string[];
  /** Half the width to show (m) and the height (m above the floor). */
  halfWidth: number;
  top: number;
  /** A round floor under the figures (when there are no platforms). */
  floor: boolean;
}

/** The stage's particle pool is fixed: this many (fewer on Low graphics). */
const PARTICLES = 90;
const PARTICLES_LOW = 36;
const GRAVITY = 3.2;

/**
 * The results celebration (Phase 3.18): the winning characters, with their saved looks, on a podium or
 * a stage, celebrating with procedural gestures under a bounded pool of confetti.
 *
 * Like the customization preview it is drawn by the game's own renderer into the rectangle of a
 * transparent `stage` element, right after the town each frame: no second WebGL context or canvas,
 * and nothing at all while closed or hidden. The scene, its backdrop and the pool exist only while
 * open; `close` disposes what the stage alone owns (the characters share the game's geometry and
 * materials).
 */
export class ResultsStage {
  private scene: Scene | null = null;
  private bgScene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private backdrop: ShaderMaterial | null = null;
  private stage: HTMLElement | null = null;
  private owned: { dispose(): void }[] = [];
  private rig: { character: PlayerCharacter; state: PlayerState; fig: StageFigure; seq: GestureId[]; next: number }[] = [];
  private spec: StageSpec | null = null;
  private rect = { x: 0, y: 0, w: 0, h: 0 };
  private resizeObserver: ResizeObserver | null = null;
  private readonly onResize = () => this.measure();
  private readonly size = new Vector2();
  private age = 0;
  // Particles: one Points object, positions and velocities in typed arrays (no per-frame allocation).
  private points: Points | null = null;
  private pos = new Float32Array(0);
  private vel = new Float32Array(0);
  private life = new Float32Array(0);
  private colors = new Float32Array(0);
  private cursor = 0;
  private palette: [number, number, number][] = [];
  /** Particles shown and bursts started (tests). */
  burstCount = 0;
  /** Called with each figure's screen position (0..1 of the stage, y up) whenever the framing changes. */
  onLayout: ((points: { x: number; y: number }[]) => void) | null = null;

  get isOpen(): boolean {
    return this.scene !== null;
  }

  /** Builds the scene and starts drawing into `stage`. `low`: fewer particles. */
  open(stage: HTMLElement, spec: StageSpec, low = false): void {
    if (this.scene) this.close();
    this.stage = stage;
    this.spec = spec;
    const scene = new Scene();
    const bgGeo = new PlaneGeometry(2, 2);
    const bgMat = backdropMaterial();
    const bg = new Mesh(bgGeo, bgMat);
    bg.frustumCulled = false;
    this.bgScene = new Scene().add(bg);
    this.backdrop = bgMat;
    const cols = bgMat.uniforms.colors.value as Vector3[];
    spec.colors.forEach((hex, i) => {
      const c = parseInt(hex.slice(1), 16);
      cols[i].set(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    });
    scene.add(new HemisphereLight(0xeef4ff, 0xa89cb5, 1.75));
    const sun = new DirectionalLight(0xfff0d8, 2.5);
    sun.position.set(1.4, 3.2, 3.4);
    scene.add(sun);
    this.owned.push(bgGeo, bgMat);

    // Podium steps, or a soft round floor.
    for (const p of spec.platforms) {
      const geo = new BoxGeometry(p.width, p.top, p.depth);
      const mat = new MeshLambertMaterial({ color: p.color });
      const m = new Mesh(geo, mat);
      m.position.set(p.x, p.top / 2, 0);
      scene.add(m);
      this.owned.push(geo, mat);
    }
    if (spec.floor) {
      const geo = new CircleGeometry(spec.halfWidth * 0.95, 48);
      const tex = floorTexture();
      const mat = new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
      const m = new Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.003;
      scene.add(m);
      this.owned.push(geo, mat, tex);
    }

    // Characters (the game's own models and materials).
    this.rig = spec.figures.map((fig) => {
      const character = new PlayerCharacter();
      character.setShadowCasting(false);
      character.setAppearance(fig.look);
      character.object.scale.setScalar(fig.scale);
      scene.add(character.object);
      const state = createPlayerState('stage', fig.x, fig.y, fig.z, fig.yaw);
      state.ground = fig.y;
      const sp = fig.look.species;
      const seq = fig.role === 'winner' ? CELEBRATIONS[sp].winner : fig.role === 'short' ? CELEBRATIONS[sp].short : [];
      return { character, state, fig, seq, next: 0 };
    });

    // The particle pool.
    const n = low ? PARTICLES_LOW : PARTICLES;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.colors = new Float32Array(n * 3);
    this.pos.fill(-1000);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new BufferAttribute(this.colors, 3));
    const tex = dotTexture();
    const mat = new PointsMaterial({ size: 0.16, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, sizeAttenuation: true });
    this.points = new Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.owned.push(geo, mat, tex);
    this.palette = spec.confetti.map((hex) => {
      const c = parseInt(hex.slice(1), 16);
      return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
    });
    this.cursor = 0;

    this.camera = new PerspectiveCamera(28, 1, 0.1, 40);
    this.scene = scene;
    this.age = 0;
    this.burstCount = 0;
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(stage);
    window.addEventListener('resize', this.onResize);
    this.measure();
  }

  /** Stops drawing and frees what only the stage used. */
  close(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.onResize);
    for (const o of this.owned) o.dispose();
    this.owned = [];
    for (const r of this.rig) r.character.stopGesture();
    this.rig = [];
    this.life.fill(0); // no stale confetti is carried into the next celebration
    this.scene?.clear();
    this.scene = null;
    this.bgScene?.clear();
    this.bgScene = null;
    this.points = null;
    this.camera = null;
    this.backdrop = null;
    this.stage = null;
    this.spec = null;
    this.onLayout = null;
  }

  /** A burst of confetti from the middle top of the stage (the start, and each award reveal). */
  burst(count = 40): void {
    if (!this.scene) return;
    this.burstCount++;
    const n = this.life.length;
    const half = this.spec?.halfWidth ?? 2;
    const top = this.spec?.top ?? 2;
    for (let k = 0; k < Math.min(count, n); k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % n;
      this.pos[i * 3] = (Math.random() - 0.5) * half;
      this.pos[i * 3 + 1] = top * (0.7 + Math.random() * 0.4);
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
      this.vel[i * 3] = (Math.random() - 0.5) * 2.6;
      this.vel[i * 3 + 1] = 1.2 + Math.random() * 2;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * 1.2;
      this.life[i] = 1.8 + Math.random() * 1.4;
      const c = this.palette[Math.floor(Math.random() * this.palette.length)] ?? [1, 1, 1];
      this.colors[i * 3] = c[0]; this.colors[i * 3 + 1] = c[1]; this.colors[i * 3 + 2] = c[2];
    }
    const geo = this.points!.geometry;
    geo.attributes.color.needsUpdate = true;
  }

  /** Live characters and particles (tests). */
  describe(): { open: boolean; figures: number; gestures: (GestureId | null)[]; particles: number; capacity: number; bursts: number; rect: { x: number; y: number; w: number; h: number } } {
    let live = 0;
    for (let i = 0; i < this.life.length; i++) if (this.life[i] > 0) live++;
    return { open: this.isOpen, figures: this.rig.length, gestures: this.rig.map((r) => r.character.gestureId), particles: live, capacity: this.life.length, bursts: this.burstCount, rect: { ...this.rect } };
  }

  /** Advances the gestures and the particles and draws the stage into its rectangle (call once per frame after the town). */
  render(renderer: WebGLRenderer, dt: number): void {
    const { scene, camera } = this;
    if (!scene || !camera || !this.stage) return;
    if (this.age < 1) this.measure(); // the card animates in
    dt = Math.min(dt, 0.1);
    this.age += dt;
    const r = this.rect;
    if (r.w < 8 || r.h < 8) return;

    for (const rig of this.rig) {
      const { character, state, fig } = rig;
      // Gestures: the winner's sequence repeats; the others play theirs once.
      if (this.age >= fig.delay && character.gestureId === null && rig.seq.length && (fig.role === 'winner' || rig.next === 0)) {
        character.playGesture(rig.seq[rig.next % rig.seq.length]);
        rig.next++;
      }
      character.update(state, dt);
    }
    this.stepParticles(dt);
    this.frame(r);

    this.backdrop!.uniforms.size.value.set(r.w, r.h);
    renderer.getSize(this.size);
    const y = this.size.y - (r.y + r.h);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setScissor(r.x, y, r.w, r.h);
    renderer.setViewport(r.x, y, r.w, r.h);
    renderer.clearDepth();
    if (this.bgScene) renderer.render(this.bgScene, camera);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.x, this.size.y);
    renderer.autoClear = autoClear;
  }

  private stepParticles(dt: number): void {
    const n = this.life.length;
    let any = false;
    for (let i = 0; i < n; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      this.vel[i * 3 + 1] -= GRAVITY * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    if (any && this.points) this.points.geometry.attributes.position.needsUpdate = true;
  }

  private lastKey = '';

  /** Frames every figure whatever the stage's shape, and reports where each stands on the screen. */
  private frame(r: { w: number; h: number }): void {
    const spec = this.spec!;
    const camera = this.camera!;
    const aspect = r.w / r.h;
    const key = `${r.w}x${r.h}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    camera.aspect = aspect;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const fitH = (spec.top + 0.3) / 2 / tan;
    const fitW = (spec.halfWidth * 2 + 0.4) / 2 / tan / aspect;
    const dist = Math.max(fitH, fitW);
    const cy = spec.top / 2 - 0.05;
    camera.position.set(0, cy + dist * 0.1, dist);
    camera.lookAt(0, cy, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (this.onLayout) {
      const v = new Vector3();
      this.onLayout(spec.figures.map((f) => {
        v.set(f.x, f.y, f.z).project(camera);
        return { x: (v.x + 1) / 2, y: (v.y + 1) / 2 };
      }));
    }
  }

  private measure(): void {
    if (!this.stage) return;
    const b = this.stage.getBoundingClientRect();
    this.rect = { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
  }
}

function dotTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.5, 'rgba(255,255,255,0.7)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function floorTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,0.9)');
  r.addColorStop(0.7, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
