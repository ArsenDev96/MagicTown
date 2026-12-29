import {
  BoxGeometry, CanvasTexture, CircleGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Sprite, SpriteMaterial,
  type BufferGeometry, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CRATES, CRATE_REWARD_IDS, type CrateMessage, type CrateRewardId } from '../../shared/crates.ts';
import { questionCanvas, rewardCanvas } from './crateArt';
import { glowCanvas } from './powerupArt';

/**
 * Survival's mystery crates in the town (Phase 3.21.11): a purple box with metal edges and a hinged lid, a glowing question mark on every
 * side and one floating above it. While someone opens it, it rattles and light leaks from under the lid; then the lid flies open and a card
 * with the reward rises out of it.
 *
 * Cheap by construction, like the power-ups (Collectibles.ts): built from boxes once and shared by every crate, pooled, no lights, no shadows,
 * at most seven draw calls each and two crates at a time. Everything that glows ignores the lighting, so it looks the same on every graphics
 * preset, in the evening and in winter. The server says where crates are, who opens them and what was inside; nothing here decides anything.
 */

const W = 0.84, H = 0.5, D = 0.66, LID = 0.16;
/** The rest of the opening: lid flying open, the card rising and standing, everything shrinking away (s from the moment it is open). */
const LID_TIME = 0.28;
const CARD_RISE = 0.4;
const REVEAL = 1.6;
const SHRINK = 0.3;
/** Appearing: a drop with a little bounce (s). */
const ARRIVE = 0.45;
const DRAW_DISTANCE = 130;
/** The floating question mark (m): smaller right by the crate, where it would hang in the crosshair, and larger from across a street. */
const MARK = 0.5;
const MARK_NEAR = 0.6;
const MARK_FAR = 2.4;

const PURPLE = new Color('#8a45e6'), PURPLE_DARK = new Color('#6529bd'), METAL = new Color('#f1f3fb'), METAL_DARK = new Color('#b4b8d2');

interface Resources {
  body: BufferGeometry;
  lid: BufferGeometry;
  marks: BufferGeometry;
  inner: BufferGeometry;
  disc: BufferGeometry;
  paint: MeshStandardMaterial;
  mark: MeshBasicMaterial;
  light: MeshBasicMaterial;
  glow: MeshBasicMaterial;
  float: SpriteMaterial;
  cards: Record<CrateRewardId, SpriteMaterial>;
}

let shared: Resources | null = null;

/** A box of one colour (as vertex colours, so the whole crate is one material). */
function box(w: number, h: number, d: number, x: number, y: number, z: number, color: Color): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(c, i * 3);
  g.setAttribute('color', new Float32BufferAttribute(c, 3));
  return g;
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

function resources(): Resources {
  if (shared) return shared;
  const t = 0.075; // the metal's width
  const body = [box(W, H - 0.03, D, 0, (H - 0.03) / 2, 0, PURPLE)]; // a little under the metal rim, so the two never flicker
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.push(box(t * 1.5, H + 0.02, t * 1.5, sx * (W / 2 - t / 2), H / 2, sz * (D / 2 - t / 2), METAL)); // corner posts
  for (const sz of [-1, 1]) {
    body.push(box(W + 0.03, t, t, 0, t / 2, sz * (D / 2 - t / 4), METAL_DARK), box(W + 0.03, t * 0.8, t, 0, H - t * 0.4, sz * (D / 2 - t / 4), METAL));
  }
  for (const sx of [-1, 1]) {
    body.push(box(t, t, D + 0.03, sx * (W / 2 - t / 4), t / 2, 0, METAL_DARK), box(t, t * 0.8, D + 0.03, sx * (W / 2 - t / 4), H - t * 0.4, 0, METAL));
  }
  // The lid turns about its back edge: its own origin.
  const lid = [box(W + 0.06, LID, D + 0.06, 0, LID / 2, D / 2, PURPLE_DARK), box(W - 0.12, 0.05, D - 0.12, 0, LID + 0.02, D / 2, PURPLE)];
  for (const sx of [-1, 1]) lid.push(box(0.1, LID + 0.03, D + 0.1, sx * W * 0.31, LID / 2 + 0.005, D / 2, METAL));
  lid.push(box(0.17, 0.2, 0.06, 0, 0.02, D + 0.05, METAL), box(0.07, 0.08, 0.03, 0, 0, D + 0.085, PURPLE_DARK)); // the latch
  // A question mark on every side.
  const marks: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const side = i % 2 === 1;
    const p = new PlaneGeometry(0.36, 0.36);
    p.translate(0, H / 2 - 0.005, (side ? W : D) / 2 + 0.012);
    p.rotateY((i * Math.PI) / 2);
    marks.push(p);
  }
  const q = new CanvasTexture(questionCanvas());
  q.colorSpace = SRGBColorSpace;
  const glow = new CanvasTexture(glowCanvas());
  glow.colorSpace = SRGBColorSpace;
  const cards = {} as Record<CrateRewardId, SpriteMaterial>;
  for (const id of CRATE_REWARD_IDS) {
    const map = new CanvasTexture(rewardCanvas(id));
    map.colorSpace = SRGBColorSpace;
    cards[id] = new SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  }
  shared = {
    body: merge(body),
    lid: merge(lid),
    marks: merge(marks),
    inner: new BoxGeometry(W - 0.14, 0.05, D - 0.14),
    disc: new CircleGeometry(0.95, 28).rotateX(-Math.PI / 2),
    // A little light of its own, so the purple stays purple in the shade and in the evening.
    paint: new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, emissive: '#46346e', emissiveIntensity: 0.4 }),
    mark: new MeshBasicMaterial({ map: q, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    light: new MeshBasicMaterial({ color: '#ffe89a', toneMapped: false }),
    glow: new MeshBasicMaterial({ map: glow, color: '#a95cff', transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    float: new SpriteMaterial({ map: q, transparent: true, depthWrite: false, fog: false, toneMapped: false }),
    cards,
  };
  return shared;
}

class Crate {
  readonly group = new Group();
  /** Everything that rattles: box, lid, question marks. */
  private readonly shell = new Group();
  private readonly hinge = new Group();
  private readonly light: Mesh;
  private readonly disc: Mesh;
  private readonly mark: Sprite;
  private readonly card: Sprite;
  id = 0;
  opener = 0;
  /** 0–1 of the opening time. */
  progress = 0;
  reward: CrateRewardId | null = null;
  leaving = false;
  /** Seconds since it appeared, opened or began to leave. */
  age = 0;
  private phase = 0;
  yaw = 0;

  constructor() {
    const r = resources();
    this.group.name = 'MysteryCrate';
    this.hinge.position.set(0, H, -D / 2);
    this.hinge.add(new Mesh(r.lid, r.paint));
    this.light = new Mesh(r.inner, r.light);
    this.light.position.y = H - 0.01;
    const marks = new Mesh(r.marks, r.mark);
    marks.renderOrder = 1;
    this.shell.add(new Mesh(r.body, r.paint), this.hinge, this.light, marks);
    this.disc = new Mesh(r.disc, r.glow);
    this.disc.position.y = 0.035;
    this.disc.renderOrder = 1;
    this.mark = new Sprite(r.float);
    this.mark.renderOrder = 2;
    this.card = new Sprite(r.cards.health);
    this.card.renderOrder = 4;
    this.card.visible = false;
    this.group.add(this.shell, this.disc, this.mark, this.card);
  }

  place(id: number, x: number, y: number, z: number, arriving: boolean): void {
    this.id = id;
    this.opener = 0;
    this.progress = 0;
    this.reward = null;
    this.leaving = false;
    this.age = arriving ? 0 : ARRIVE;
    this.phase = id * 1.7;
    this.yaw = id * 2.4; // the same on every page
    this.group.position.set(x, y, z);
    this.shell.rotation.set(0, this.yaw, 0);
    this.card.visible = false;
    this.mark.visible = true;
  }

  /** The lid opens away from the camera, so what comes out is not behind it (a half turn: the box looks the same from both sides). */
  face(camera: { x: number; z: number }): void {
    const p = this.group.position;
    if (Math.sin(this.yaw) * (camera.x - p.x) + Math.cos(this.yaw) * (camera.z - p.z) < 0) this.yaw += Math.PI;
  }

  open(reward: CrateRewardId): void {
    this.reward = reward;
    this.opener = 0;
    this.progress = 1;
    this.age = 0;
    this.card.material = resources().cards[reward];
    this.mark.visible = false;
  }

  /** For the shader warm-up: every part drawn once. */
  showAll(): void {
    this.card.visible = true;
  }

  /** One frame; false when it is over and can go back to the pool. */
  update(dt: number, now: number, distance: number, held: boolean): boolean {
    this.age += dt;
    const open = this.reward !== null;
    // Opening: along with the server's clock (which stands still while a solo match is paused); let go, it settles quickly.
    if (!open) {
      if (this.opener) { if (!held) this.progress = Math.min(1, this.progress + (dt * 1000) / CRATES.openMs); } else this.progress = Math.max(0, this.progress - dt * 6);
    }
    const p = this.progress;
    const busy = !open && p > 0;
    // Appearing and going.
    let size = 1, drop = 0;
    if (!open && !this.leaving && this.age < ARRIVE) {
      const u = this.age / ARRIVE;
      size = 0.35 + 0.65 * Math.min(1, u * 1.6);
      drop = u < 0.6 ? 1.3 * (1 - (u / 0.6) ** 2) : 0.14 * Math.sin(((u - 0.6) / 0.4) * Math.PI);
    }
    const end = open ? REVEAL : this.leaving ? 0 : Infinity;
    if (this.age > end) size = Math.max(0, 1 - (this.age - end) / SHRINK);
    if (size === 0) return false;
    this.group.scale.setScalar(size);

    const t = now + this.phase;
    const shake = busy ? 0.25 + 0.75 * p : 0;
    this.shell.position.y = drop + (busy ? Math.abs(Math.sin(now * 34)) * 0.045 * shake : 0);
    this.shell.rotation.set(Math.sin(now * 47) * 0.05 * shake, this.yaw + Math.sin(now * 39) * 0.045 * shake, Math.sin(now * 53 + 1) * 0.055 * shake);
    // A hop now and then while it waits: something is in there.
    if (!busy && !open) {
      const hop = (t % 4.2) / 0.5;
      if (hop < 1) {
        this.shell.position.y += Math.sin(hop * Math.PI) * 0.05;
        this.shell.rotation.z += Math.sin(hop * Math.PI * 3) * 0.035;
      }
    }
    const lid = open ? Math.min(1, this.age / LID_TIME) : 0;
    this.hinge.rotation.x = open ? -(0.16 + 1.75 * (1 - (1 - lid) ** 3)) : -0.16 * p - (busy ? Math.abs(Math.sin(now * 41)) * 0.07 * p : 0);
    this.light.visible = p > 0;
    // The glow on the ground breathes, and swells as the crate opens.
    this.disc.scale.setScalar(1 + Math.sin(t * 2.6) * 0.07 + (open ? 0.35 : p * 0.3));
    if (this.mark.visible) {
      const s = MARK * (distance < 14 ? MARK_NEAR + (1 - MARK_NEAR) * Math.min(1, Math.max(0, (distance - 4) / 4)) : Math.min(MARK_FAR, distance / 14)) * (1 + Math.sin(t * 3.2) * 0.05 + p * 0.25);
      this.mark.scale.setScalar(s);
      this.mark.position.y = H + LID + 0.18 + s * 0.5 + Math.sin(t * 2.1) * 0.06 + drop;
    }
    if (open) {
      const u = Math.min(1, Math.max(0, (this.age - 0.08) / CARD_RISE));
      const ease = 1 - (1 - u) ** 3;
      this.card.visible = u > 0;
      const s = (0.3 + 0.7 * ease) * (u < 1 ? 1 + Math.sin(u * Math.PI) * 0.22 : 1) * Math.min(1.7, Math.max(1, distance / 10));
      this.card.scale.set(1.1 * s, 0.69 * s, 1);
      this.card.position.y = H + 0.25 + ease * 0.8 + Math.sin(now * 2.6) * 0.03 * ease;
    }
    return true;
  }
}

export interface CrateView {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Who is opening it (0: nobody). */
  opener: number;
}

export class MysteryCrates {
  /** The crates that wait in the town (those just opened are only shown any more). */
  readonly list = new Map<number, CrateView>();
  private readonly waiting = new Map<number, Crate>();
  private readonly ending: Crate[] = [];
  private readonly pool: Crate[] = [];
  private readonly camera = { x: 0, z: 0 };
  /** What was shown so far (tests). */
  readonly played = { spawned: 0, opening: 0, cancelled: 0, opened: 0, gone: 0 };

  constructor(private readonly scene: Object3D) {}

  /** One crate with everything visible, for compiling shaders before the game starts (every reward card's texture included). Remove it afterwards. */
  warmup(): Group {
    const g = new Group();
    const c = new Crate();
    c.progress = 0.5;
    c.showAll();
    g.add(c.group);
    for (const id of CRATE_REWARD_IDS) {
      const s = new Sprite(resources().cards[id]);
      s.scale.setScalar(0.01);
      g.add(s);
    }
    return g;
  }

  /** Replaces the whole set (world:init, or nothing). */
  reset(list: readonly CrateMessage[]): void {
    for (const c of [...this.waiting.values(), ...this.ending]) this.release(c);
    this.waiting.clear();
    this.ending.length = 0;
    this.list.clear();
    for (const m of list) this.add(m, false);
  }

  add([id, x, y, z, opener, elapsedMs]: CrateMessage, arriving = true): void {
    if (this.waiting.has(id)) return;
    const c = this.pool.pop() ?? new Crate();
    c.place(id, x, y, z, arriving);
    if (opener) { c.opener = opener; c.progress = Math.min(1, elapsedMs / CRATES.openMs); }
    this.waiting.set(id, c);
    this.list.set(id, { id, x, y, z, opener });
    this.scene.add(c.group);
    if (arriving) this.played.spawned++;
  }

  /** `player` started to open it (0: they stopped). */
  opening(id: number, player: number): void {
    const c = this.waiting.get(id), v = this.list.get(id);
    if (!c || !v) return;
    c.opener = v.opener = player;
    if (player && c.progress === 0) c.face(this.camera);
    this.played[player ? 'opening' : 'cancelled']++;
  }

  /** It is open: the lid flies up and the reward shows. */
  opened(id: number, reward: CrateRewardId): void {
    const c = this.waiting.get(id);
    if (!c) return;
    this.waiting.delete(id);
    this.list.delete(id);
    if (c.progress === 0) c.face(this.camera);
    c.open(reward);
    this.ending.push(c);
    this.played.opened++;
  }

  /** Nobody opened it in time. */
  gone(id: number): void {
    const c = this.waiting.get(id);
    if (!c) return;
    this.waiting.delete(id);
    this.list.delete(id);
    c.opener = 0;
    c.leaving = true;
    c.age = 0;
    this.ending.push(c);
    this.played.gone++;
  }

  private release(c: Crate): void {
    this.scene.remove(c.group);
    this.pool.push(c);
  }

  /** `now` and `dt` in s; `held`: a solo match is paused. */
  update(dt: number, now: number, camera: { x: number; z: number }, held: boolean): void {
    this.camera.x = camera.x;
    this.camera.z = camera.z;
    for (const c of this.waiting.values()) this.show(c, dt, now, camera, held);
    for (let i = this.ending.length - 1; i >= 0; i--) {
      if (this.show(this.ending[i], dt, now, camera, held)) continue;
      this.release(this.ending[i]);
      this.ending.splice(i, 1);
    }
  }

  private show(c: Crate, dt: number, now: number, camera: { x: number; z: number }, held: boolean): boolean {
    const p = c.group.position;
    const d = Math.hypot(p.x - camera.x, p.z - camera.z);
    c.group.visible = d < DRAW_DISTANCE;
    return c.update(dt, now, d, held);
  }

  describe() {
    return {
      list: [...this.list.values()].map((v) => ({ ...v, progress: this.waiting.get(v.id)!.progress })),
      ending: this.ending.map((c) => ({ id: c.id, reward: c.reward, age: c.age })),
      pooled: this.pool.length, played: { ...this.played },
    };
  }
}
