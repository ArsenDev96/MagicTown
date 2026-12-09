import {
  CanvasTexture,
  CircleGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type ShaderMaterial,
  type WebGLRenderer,
} from 'three';
import type { Look, SpeciesId } from '../../shared/cosmetics.ts';
import { PlayerCharacter } from '../character/PlayerCharacter';
import { createPlayerState, NO_SWING } from '../character/PlayerState';
import { backdropMaterial } from './CharacterPreview';

export type Pose = 'idle' | 'run' | 'swing';

/** One character in a portrait: where it stands (m), which way it faces (yaw 0 = towards the camera), its pose. */
export interface Figure {
  look: Look;
  x: number;
  z?: number;
  yaw: number;
  pose?: Pose;
  /** Show the held item (the axe while swinging). Default: only for 'swing'. */
  item?: boolean;
}

export interface PortraitSpec {
  /** Size in CSS px (drawn at up to twice that for sharp HiDPI images). */
  width: number;
  height: number;
  figures: Figure[];
  /** Backdrop gradient, bottom → middle → top (CSS hex). */
  colors: [string, string, string];
  /** 'full': whole characters (mode cards); 'head': head and shoulders (avatars). */
  framing?: 'full' | 'head';
}

/** Avatar backdrops per species (the customization preview's colours). */
const AVATAR_COLORS: Record<SpeciesId, [string, string, string]> = {
  alien: ['#fff1c4', '#dcfff1', '#8de8d0'],
  zombie: ['#ffe2c6', '#f1e9ff', '#c4b0ff'],
};

/** A player's avatar (head and shoulders), as the lobby and the round results show it: its cache key and picture. */
export function avatarKey(look: Look): string {
  return 'av:' + Object.values(look).join(',');
}

export function avatarSpec(look: Look, size = 72): PortraitSpec {
  return { width: size, height: size, framing: 'head', colors: AVATAR_COLORS[look.species], figures: [{ look, x: 0, yaw: 0.3 }] };
}

interface Job {
  spec: PortraitSpec;
  resolve: (url: string) => void;
}

/**
 * Still pictures of the characters for the lobby (Phase 3.13–3.14): mode-card illustrations and
 * player avatars, made from the game's own character models, so no artwork is downloaded.
 *
 * Drawn by the game's renderer into the bottom-left corner of the canvas and copied out to an
 * image straight away, inside the frame and before the town is drawn over that corner: no second
 * WebGL context, no render target (the picture gets the same tone mapping and colours as the game),
 * and nothing ever shows on screen. Each picture is made once and cached by its key.
 */
export class PortraitStudio {
  /** Pictures made (tests). */
  rendered = 0;
  private readonly cache = new Map<string, Promise<string>>();
  private readonly queue: Job[] = [];
  private scene: Scene | null = null;
  private bgScene: Scene | null = null;
  private backdrop: ShaderMaterial | null = null;
  private readonly camera = new PerspectiveCamera(24, 1, 0.1, 40);
  private readonly pool: { character: PlayerCharacter; shadow: Mesh }[] = [];
  private readonly state = createPlayerState('portrait', 0, 0, 0, 0);
  private readonly copy = document.createElement('canvas');
  private readonly size = new Vector2();
  private shadowGeo: CircleGeometry | null = null;
  private shadowMat: MeshBasicMaterial | null = null;

  /** The picture for `key` (made on a coming frame the first time, then from the cache): a data URL. */
  get(key: string, spec: PortraitSpec): Promise<string> {
    let p = this.cache.get(key);
    if (!p) {
      p = new Promise<string>((resolve) => this.queue.push({ spec, resolve }));
      this.cache.set(key, p);
    }
    return p;
  }

  get pending(): number {
    return this.queue.length;
  }

  /**
   * Makes up to `max` waiting pictures. Call each frame before the scene is rendered (the scene then
   * covers the corner used here), or while the loading screen hides the canvas.
   */
  process(renderer: WebGLRenderer, max = 2): void {
    for (let i = 0; i < max && this.queue.length; i++) {
      if (!this.draw(renderer, this.queue[0])) return; // canvas too small right now: try again later
      this.queue.shift();
    }
  }

  private build(): Scene {
    if (this.scene) return this.scene;
    const scene = new Scene();
    // The customization preview's lighting: hemisphere sky / ground and a warm sun from the front.
    scene.add(new HemisphereLight(0xeef4ff, 0xa89cb5, 1.75));
    const sun = new DirectionalLight(0xfff0d8, 2.5);
    sun.position.set(1.2, 2.6, 3);
    scene.add(sun);
    const bg = new Mesh(new PlaneGeometry(2, 2), (this.backdrop = backdropMaterial()));
    bg.frustumCulled = false;
    this.backdrop.uniforms.radius.value = 0; // square: the page rounds the image's corners
    this.bgScene = new Scene().add(bg);
    this.shadowGeo = new CircleGeometry(0.5, 32);
    this.shadowMat = new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false });
    this.scene = scene;
    return scene;
  }

  private figure(i: number): { character: PlayerCharacter; shadow: Mesh } {
    let f = this.pool[i];
    if (!f) {
      const character = new PlayerCharacter();
      character.setShadowCasting(false);
      const shadow = new Mesh(this.shadowGeo!, this.shadowMat!);
      shadow.rotation.x = -Math.PI / 2;
      shadow.scale.set(1.25, 0.9, 1);
      this.scene!.add(character.object, shadow);
      f = this.pool[i] = { character, shadow };
    }
    return f;
  }

  private draw(renderer: WebGLRenderer, job: Job): boolean {
    const scene = this.build();
    const { spec } = job;
    renderer.getDrawingBufferSize(this.size);
    const pr = renderer.getPixelRatio();
    // Drawing-buffer pixels: twice the CSS size at most, and never more than the canvas holds.
    const k = Math.min(2, this.size.x / spec.width, this.size.y / spec.height);
    const w = Math.floor(spec.width * k), h = Math.floor(spec.height * k);
    if (w < 16 || h < 16) return false;

    // Characters, posed.
    let top = 0;
    let minX = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].character.object.visible = false;
      this.pool[i].shadow.visible = false;
    }
    spec.figures.forEach((fig, i) => {
      const { character, shadow } = this.figure(i);
      character.setAppearance(fig.look);
      character.showHeldItem = fig.item ?? fig.pose === 'swing';
      this.pose(character, fig, i);
      character.object.visible = true;
      shadow.visible = true;
      shadow.position.set(fig.x, 0.004, fig.z ?? 0);
      top = Math.max(top, character.visualTop);
      minX = Math.min(minX, fig.x);
      maxX = Math.max(maxX, fig.x);
      maxZ = Math.max(maxZ, fig.z ?? 0);
    });

    // Camera: everything in frame (or head and shoulders), whatever the picture's shape.
    const cam = this.camera;
    const aspect = w / h;
    cam.aspect = aspect;
    const t = Math.tan((cam.fov * Math.PI) / 360);
    const head = spec.framing === 'head';
    const height = head ? 0.95 : Math.max(1.3, top) + 0.22;
    const width = head ? 0.95 : maxX - minX + 1.25;
    const cx = (minX + maxX) / 2;
    const cy = head ? Math.max(0.9, top - 0.42) : height / 2 - 0.1;
    const dist = Math.max(height / 2 / t, width / 2 / t / aspect) * (head ? 1.02 : 1.06);
    cam.position.set(cx, cy + dist * (head ? 0.06 : 0.14), maxZ + dist);
    cam.lookAt(cx, cy, 0);
    cam.updateProjectionMatrix();

    // Backdrop colours.
    const u = this.backdrop!.uniforms;
    u.size.value.set(w, h);
    spec.colors.forEach((hex, i) => {
      const c = parseInt(hex.slice(1), 16);
      (u.colors.value as Vector3[])[i].set(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    });

    // Draw into the bottom-left corner, then copy it out (same task: the canvas still holds it).
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, w / pr, h / pr);
    renderer.setViewport(0, 0, w / pr, h / pr);
    renderer.clearDepth();
    renderer.render(this.bgScene!, cam);
    renderer.render(scene, cam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.x / pr, this.size.y / pr);
    renderer.autoClear = autoClear;
    this.copy.width = w;
    this.copy.height = h;
    const g = this.copy.getContext('2d')!;
    g.drawImage(renderer.domElement, 0, renderer.domElement.height - h, w, h, 0, 0, w, h);
    job.resolve(this.copy.toDataURL('image/png'));
    this.rendered++;
    return true;
  }

  /** Runs the character's own animation to a pose (the same number of steps each time: the same picture). */
  private pose(character: PlayerCharacter, fig: Figure, index: number): void {
    const s = this.state;
    s.position.x = fig.x;
    s.position.y = 0;
    s.position.z = fig.z ?? 0;
    s.yaw = fig.yaw;
    s.ground = 0;
    s.airborne = false;
    s.vy = 0;
    const run = fig.pose === 'run';
    s.velocity.x = run ? Math.sin(fig.yaw) * 6 : 0;
    s.velocity.z = run ? Math.cos(fig.yaw) * 6 : 0;
    s.swingTime = NO_SWING;
    const steps = 30 + index * 4;
    for (let i = 0; i < steps; i++) {
      if (fig.pose === 'swing') s.swingTime = i === steps - 6 ? 0 : s.swingTime === NO_SWING ? NO_SWING : s.swingTime + 1 / 30;
      character.update(s, 1 / 30);
      s.position.x = fig.x; // a running pose stays on its spot
      s.position.z = fig.z ?? 0;
    }
  }
}

/** Soft round contact shadow under each character. */
function shadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(42,33,64,0.32)');
  r.addColorStop(0.6, 'rgba(42,33,64,0.16)');
  r.addColorStop(1, 'rgba(42,33,64,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
