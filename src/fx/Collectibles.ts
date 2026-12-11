import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SRGBColorSpace,
  Shape,
  Sprite,
  SpriteMaterial,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { CollectibleMessage } from '../../shared/protocol.ts';
import { DRAWN_KINDS, type CollectibleKind } from '../../shared/powerups.ts';
import { FLAME_INNER_COLOR, FLAME_INNER_POINTS, glowCanvas, ICON_POINTS, mysteryCanvas, POWERUP_COLORS } from './powerupArt';

/**
 * Power-up collectibles in the town (Phase 3.5). Each one is a floating, slowly turning,
 * gently bobbing emissive icon above a soft glow disc on whatever it rests on. All animation is
 * local; the network only says where they are and when they go.
 *
 * Cheap by construction: one geometry and one material per kind shared by every collectible,
 * two draw calls each, pooled objects (appearing and disappearing allocates nothing after the
 * first few), no lights, no shadows, small canvas textures.
 */

/** Height of the icon's centre above what it rests on (m), bob amplitude (m) and turn speed (rad/s). */
const FLOAT = 0.78;
const BOB = 0.08;
const SPIN = 1.3;
/** Icon size (m). */
const ICON = 0.6;
/** Not drawn (or animated) beyond this distance from the camera (m). */
const DRAW_DISTANCE = 110;
/** Pickup burst: pooled rings and the icon's quick pop (s). */
const BURST = 0.5;
const BURST_POOL = 4;

interface Resources {
  icon: Record<CollectibleKind, BufferGeometry>;
  iconMat: Record<CollectibleKind, Material>;
  /** Flame Blaster: the raised yellow-orange inner flame (both faces). */
  flameInner: BufferGeometry;
  flameInnerMat: Material;
  disc: BufferGeometry;
  discMat: Record<CollectibleKind, MeshBasicMaterial>;
  /** Full Health (Survival, Phase 3.19.3): the soft glow around the cross. */
  halo: SpriteMaterial;
  ring: BufferGeometry;
}

let shared: Resources | null = null;

function resources(): Resources {
  if (shared) return shared;
  const extrude = (points: readonly [number, number][], depth = 0.1) => {
    const shape = new Shape();
    points.forEach(([x, y], i) => (i ? shape.lineTo(x * ICON, y * ICON) : shape.moveTo(x * ICON, y * ICON)));
    shape.closePath();
    const g = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 1 });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    return g;
  };
  const standard = (kind: CollectibleKind) =>
    new MeshStandardMaterial({ color: POWERUP_COLORS[kind], emissive: POWERUP_COLORS[kind], emissiveIntensity: 0.55, roughness: 0.4, metalness: 0 });
  const qTex = new CanvasTexture(mysteryCanvas());
  qTex.colorSpace = SRGBColorSpace;
  const glow = new CanvasTexture(glowCanvas());
  glow.colorSpace = SRGBColorSpace;
  const disc = new CircleGeometry(0.62, 24);
  disc.rotateX(-Math.PI / 2);
  const discMat = {} as Record<CollectibleKind, MeshBasicMaterial>;
  for (const k of DRAWN_KINDS) {
    discMat[k] = new MeshBasicMaterial({ map: glow, color: POWERUP_COLORS[k], transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  }
  shared = {
    icon: {
      speed: extrude(ICON_POINTS.speed),
      jump: extrude(ICON_POINTS.jump),
      shield: extrude(ICON_POINTS.shield),
      flame: extrude(ICON_POINTS.flame),
      mystery: new BoxGeometry(0.44, 0.44, 0.44),
      health: extrude(ICON_POINTS.health, 0.16),
    },
    iconMat: {
      speed: standard('speed'),
      jump: standard('jump'),
      shield: standard('shield'),
      flame: standard('flame'),
      mystery: new MeshStandardMaterial({ map: qTex, emissive: 0xffffff, emissiveMap: qTex, emissiveIntensity: 0.4, roughness: 0.5 }),
      health: new MeshStandardMaterial({ color: POWERUP_COLORS.health, emissive: POWERUP_COLORS.health, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0 }),
    },
    flameInner: extrude(FLAME_INNER_POINTS, 0.17),
    flameInnerMat: new MeshStandardMaterial({ color: FLAME_INNER_COLOR, emissive: FLAME_INNER_COLOR, emissiveIntensity: 0.7, roughness: 0.4, metalness: 0 }),
    disc,
    discMat,
    halo: new SpriteMaterial({ map: glow, color: POWERUP_COLORS.health, transparent: true, opacity: 0.55, depthWrite: false, fog: false }),
    ring: new RingGeometry(0.5, 0.62, 32).rotateX(-Math.PI / 2),
  };
  return shared;
}

class Item {
  readonly group = new Group();
  readonly icon: Mesh;
  readonly disc: Mesh;
  id = 0;
  /** Random phase so neighbours don't bob in sync. */
  phase = 0;

  constructor(readonly kind: CollectibleKind) {
    const r = resources();
    this.group.name = 'Powerup';
    this.icon = new Mesh(r.icon[kind], r.iconMat[kind]);
    this.disc = new Mesh(r.disc, r.discMat[kind]);
    this.disc.position.y = 0.03;
    this.disc.renderOrder = 1;
    if (kind === 'mystery') this.icon.rotation.x = 0.32; // tumbling box
    if (kind === 'flame') this.icon.add(new Mesh(r.flameInner, r.flameInnerMat)); // turns with the icon
    if (kind === 'health') {
      // A subtle glow behind the cross (a sprite: it always faces the camera, so the turning cross never hides it).
      const halo = new Sprite(r.halo);
      halo.scale.setScalar(1.25);
      halo.renderOrder = 1;
      this.icon.add(halo);
    }
    this.group.add(this.icon, this.disc);
    for (const m of [this.icon, this.disc]) {
      m.castShadow = false;
      m.receiveShadow = false;
    }
  }
}

interface Burst {
  ring: Mesh;
  mat: MeshBasicMaterial;
  /** The collected icon, popping out (taken from the pool and returned afterwards). */
  item: Item | null;
  /** Height the ring starts at (m). */
  baseY: number;
  start: number;
  active: boolean;
}

export interface CollectibleView {
  id: number;
  kind: CollectibleKind;
  x: number;
  y: number;
  z: number;
}

export class Collectibles {
  private readonly items = new Map<number, Item>();
  private readonly data = new Map<number, CollectibleView>();
  private readonly pool: Record<CollectibleKind, Item[]> = { speed: [], jump: [], shield: [], flame: [], mystery: [], health: [] };
  private readonly bursts: Burst[] = [];
  private readonly color = new Color();

  constructor(private readonly scene: Object3D) {
    const r = resources();
    for (let i = 0; i < BURST_POOL; i++) {
      const mat = new MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false });
      const ring = new Mesh(r.ring, mat);
      ring.renderOrder = 2;
      this.bursts.push({ ring, mat, item: null, baseY: 0, start: 0, active: false });
    }
  }

  /** Every collectible currently shown (id → kind and resting position). */
  get list(): ReadonlyMap<number, CollectibleView> {
    return this.data;
  }

  /** One of each kind, for compiling shaders before the game starts. Remove it afterwards. */
  warmup(): Group {
    const g = new Group();
    for (const k of DRAWN_KINDS) g.add(new Item(k).group);
    const b = this.bursts[0];
    g.add(b.ring);
    return g;
  }

  /** Replaces the whole set (on world:init). */
  sync(list: readonly CollectibleMessage[]): void {
    const keep = new Set(list.map((c) => c[0]));
    for (const id of [...this.items.keys()]) if (!keep.has(id)) this.remove(id);
    for (const c of list) if (!this.items.has(c[0])) this.add(c);
  }

  add([id, kind, x, y, z]: CollectibleMessage): void {
    if (this.items.has(id)) return;
    const item = this.pool[kind].pop() ?? new Item(kind);
    item.id = id;
    item.phase = Math.random() * Math.PI * 2;
    item.group.position.set(x, y, z);
    item.group.scale.setScalar(1);
    item.disc.visible = true;
    this.items.set(id, item);
    this.data.set(id, { id, kind, x, y, z });
    this.scene.add(item.group);
  }

  /** Removes a collectible without an effect (e.g. after losing the connection). */
  remove(id: number): void {
    const item = this.items.get(id);
    if (!item) return;
    this.items.delete(id);
    this.data.delete(id);
    this.scene.remove(item.group);
    this.pool[item.kind].push(item);
  }

  clear(): void {
    for (const id of [...this.items.keys()]) this.remove(id);
  }

  /** Someone collected it: the icon pops and a ring of its colour spreads out. `now` in s. */
  collect(id: number, now: number): void {
    const item = this.items.get(id);
    if (!item) return;
    this.items.delete(id);
    this.data.delete(id);
    let b = this.bursts.find((x) => !x.active);
    if (!b) {
      b = this.bursts.reduce((a, x) => (x.start < a.start ? x : a));
      this.finish(b);
    }
    b.active = true;
    b.start = now;
    b.item = item;
    b.mat.color.copy(this.color.setHex(POWERUP_COLORS[item.kind]));
    b.baseY = item.group.position.y + 0.05;
    b.ring.position.set(item.group.position.x, b.baseY, item.group.position.z);
    this.scene.add(b.ring);
  }

  private finish(b: Burst): void {
    b.active = false;
    this.scene.remove(b.ring);
    if (b.item) this.release(b.item);
    b.item = null;
  }

  private release(item: Item): void {
    this.scene.remove(item.group);
    item.disc.visible = true;
    this.pool[item.kind].push(item);
  }

  /** Animates everything near the camera (no allocations). `now` in s. */
  update(now: number, cameraX: number, cameraZ: number): void {
    for (const item of this.items.values()) {
      const p = item.group.position;
      const dx = p.x - cameraX, dz = p.z - cameraZ;
      const near = dx * dx + dz * dz < DRAW_DISTANCE * DRAW_DISTANCE;
      item.group.visible = near;
      if (!near) continue;
      const t = now + item.phase;
      item.icon.position.y = FLOAT + Math.sin(t * 2.1) * BOB;
      item.icon.rotation.y = t * SPIN;
      const pulse = 1 + Math.sin(t * 3) * 0.06;
      item.disc.scale.set(pulse, 1, pulse);
    }
    for (const b of this.bursts) {
      if (!b.active) continue;
      const u = (now - b.start) / BURST;
      if (u >= 1 || u < 0) {
        this.finish(b);
        continue;
      }
      const s = 1 + 2.2 * (1 - (1 - u) * (1 - u));
      b.ring.scale.set(s, 1, s);
      b.ring.position.y = b.baseY + u * 0.6;
      b.mat.opacity = 0.9 * (1 - u);
      if (b.item) {
        // Quick pop: grows a little, then shrinks away while spinning faster.
        const pop = u < 0.25 ? 1 + 0.4 * (u / 0.25) : Math.max(0, 1.4 * (1 - (u - 0.25) / 0.45));
        b.item.group.scale.setScalar(pop);
        b.item.icon.rotation.y = (now + b.item.phase) * SPIN + u * 9;
        b.item.disc.visible = u < 0.2;
        if (pop === 0) {
          this.release(b.item);
          b.item = null;
        }
      }
    }
  }
}
