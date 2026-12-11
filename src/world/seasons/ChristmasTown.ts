import {
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Raycaster,
  Vector3,
  type Intersection,
} from 'three';
import type { QualityLevel } from '../../core/quality';
import { createGlowMaterial, createOrnamentMaterial, disposeGlowPointsMaterial, GlowPoints } from '../atmosphere/glowFx';
import type { Town } from '../Town';
import { runSliced } from '../../core/slice';
import {
  addBigTree,
  addGarland,
  addGiftPile,
  addLampGarland,
  addLightString,
  addSleigh,
  addSmallTree,
  addWreath,
  BULBS,
  disposePropTemplates,
  RED_GREEN_BULBS,
  WARM_BULBS,
} from './christmasProps';
import { DecorBuilder, HALO, type DecorLayer, type DecorMaterial } from './decorBatch';
import { BIG_TREE, BUILDINGS, GIFT_PILES, SLEIGH, SMALL_TREES, SNOWMEN, type LightStyle } from './placements';
import { addRoadSnowBanks } from './roadSnow';
import { analyzeRoof, type RoofInfo } from './roofSnow';
import { InteractiveSnowmen } from './snowmen/InteractiveSnowmen';
import { createWinterMaterial, disposeSnowNoise, type SnowParams } from './winterMaterials';

/**
 * Christmas Town (Phase 3.9): a reversible visual layer over the unchanged Classic Town.
 *
 * - Materials: map meshes are switched to winter *clones* of their materials (snowy ground,
 *   frosted foliage, snow on props); turning the layer off puts the original material objects
 *   back. The shared map materials themselves are never modified.
 * - Geometry: roof snow, road snow banks and every decoration are procedural meshes, merged into
 *   a few static batches under one group. Hidden = not rendered, no shadow pass, no updates.
 * - Built once, on first use (or at load when Christmas Town is selected), and kept: switching
 *   back and forth creates nothing new. Collision, ground heights and the GLB are untouched.
 * - Phase 3.9.3: bulbs twinkle, the star pulses and the main tree's baubles shimmer (GPU, shared
 *   uniforms in atmosphere/glowFx.ts); halos and sparkles are one Points batch. All of it is part
 *   of this layer, so hiding the layer stops it too.
 * - Phase 3.9.5: the snowmen are interactive (snowmen/), kept out of the static batches; they are
 *   children of this layer too, and only updated while it is shown and one of them is moving.
 */

const LIGHTS: Record<LightStyle, readonly string[]> = { multi: BULBS, warm: WARM_BULBS, redgreen: RED_GREEN_BULBS };

/** Winter look of each map material (by name); materials not listed stay as they are. */
const GROUND: Record<string, SnowParams> = {
  ground_outer: { mode: 'patches', base: '#a3ad96', amount: 1, edge: 0.25, soft: 0.06, roughness: 0.95 },
  grass: { mode: 'patches', base: '#9eaa90', amount: 1, edge: 0.27, soft: 0.06, roughness: 0.95 },
  sidewalk: { mode: 'patches', base: '#a3a39e', amount: 0.85, edge: 0.56, soft: 0.06, shade: '#c9d3dd', light: '#e9eef3' },
  gravel: { mode: 'patches', base: '#857b70', amount: 0.95, edge: 0.44, soft: 0.07 },
  asphalt: { mode: 'patches', base: '#3b3f47', amount: 0.55, edge: 0.66, soft: 0.05, shade: '#8f99a4', light: '#b7c1cb' },
  leaf_a: { mode: 'up', base: '#1d5537', amount: 0.95, edge: 0.45, soft: 0.25, upLo: 0.5, upHi: 0.66 },
  leaf_b: { mode: 'up', base: '#3f6a45', amount: 1, edge: 0.4, soft: 0.25, upLo: 0.52, upHi: 0.78 },
  leaf_c: { mode: 'up', base: '#4d7348', amount: 1, edge: 0.4, soft: 0.25, upLo: 0.52, upHi: 0.78 },
  lamp_metal: { mode: 'up', amount: 1, edge: 0.2, soft: 0.2, upLo: 0.8, upHi: 0.95 },
};
/** Props and vehicles: snow on their flat tops (container roofs, van roofs, bench seats, truck beds). */
const TOPS: SnowParams = { mode: 'up', amount: 0.97, edge: 0.3, soft: 0.25, upLo: 0.84, upHi: 0.95 };

const gltfName = (o: Object3D): string => (o.userData.name as string | undefined) ?? o.name;
/**
 * Doors in the town's 2048² texture atlas (px, glTF UV origin top-left): the wooden door and the
 * green-wall door. A wall hit whose UV falls inside one of them is on a door.
 */
const DOOR_RECTS = [[920, 1372, 1050, 1676], [968, 1168, 1043, 1350]] as const;
const ATLAS = 2048;
function isDoor(hit: Intersection): boolean {
  if (!hit.uv) return false;
  const u = (hit.uv.x - Math.floor(hit.uv.x)) * ATLAS, v = (hit.uv.y - Math.floor(hit.uv.y)) * ATLAS;
  return DOOR_RECTS.some(([x0, y0, x1, y1]) => u >= x0 && u <= x1 && v >= y0 && v <= y1);
}
/**
 * Scans the wall behind the porch (rays every 10 cm along the porch eave, at height y) and returns
 * the hit in the middle of the widest run on a door, or null (no door found).
 */
function findDoor(ray: Raycaster, wall: Object3D, mid: Vector3, along: Vector3, out: Vector3, y: number): Intersection | null {
  const back = out.clone().negate();
  let best: Intersection[] = [], run: Intersection[] = [];
  for (let s = -3; s <= 3.001; s += 0.1) {
    ray.set(new Vector3(mid.x + along.x * s, y, mid.z + along.z * s), back);
    ray.far = 8;
    const hit = ray.intersectObject(wall, false)[0];
    if (hit && isDoor(hit)) run.push(hit);
    else run = [];
    if (run.length > best.length) best = run.slice();
  }
  return best.length >= 3 ? best[Math.floor(best.length / 2)] : null;
}

function topGroupOf(o: Object3D): string {
  for (let p: Object3D | null = o; p; p = p.parent) {
    if (p.parent && gltfName(p.parent) === 'SmallTown') return gltfName(p);
  }
  return '';
}

export interface ChristmasStats {
  built: boolean;
  enabled: boolean;
  detail: boolean;
  buildMs: number;
  /** Triangles in the decoration batches per layer (core: always; detail: Medium/High; low: Low only). */
  triangles: { core: number; detail: number; low: number };
  /** Decoration meshes (= draw calls when all are in view) per layer. */
  meshes: { core: number; detail: number; low: number };
  /** Glow sprites (bulb and star halos, sparkles) in the one Points batch, and how many draw on Low. */
  halos: number;
  materialSwaps: number;
  roofs: number;
  decorated: number;
  lights: number;
  wreaths: number;
  /** Door wreaths centred on a door found in the texture atlas (the rest: the porch wall's middle). */
  doorWreaths: number;
  /** Decorations that found no wall to hang on (skipped, never floating). */
  skipped: string[];
  roadBanks: { edges: number; length: number };
  /** Triangles per kind of decoration (before splitting into layers). */
  breakdown: Record<string, number>;
}

export class ChristmasTown {
  /** Add to the scene once; it is only visible (and only rendered) while Christmas Town is on. */
  readonly object = new Group();
  private layers: Record<DecorLayer, Group> | null = null;
  /** Decoration meshes drawn with the snow material (switched to a flat one on Low). */
  private snowMeshes: Mesh[] = [];
  private snowMaterials: [Material, Material] | null = null;
  private meshes: Mesh[] = [];
  private readonly swaps: { mesh: Mesh; classic: Material | Material[]; winter: Material; winterLow: Material }[] = [];
  private readonly ownedMaterials: Material[] = [];
  private enabled = false;
  private showDetail = true;
  private quality: QualityLevel = 'medium';
  /** Star glow and sparkles (day and evening), and the bulbs' halos (evening only: hidden by day, no cost). */
  private glints: GlowPoints | null = null;
  private halos: GlowPoints | null = null;
  private evening = 0;
  /** The interactive snowmen (Phase 3.9.5). Exists from the start, so their state can arrive before the build. */
  readonly snowmen = new InteractiveSnowmen();
  private readonly stats: ChristmasStats = {
    built: false, enabled: false, detail: true, buildMs: 0,
    triangles: { core: 0, detail: 0, low: 0 }, meshes: { core: 0, detail: 0, low: 0 }, halos: 0,
    materialSwaps: 0, roofs: 0, decorated: 0, lights: 0, wreaths: 0, doorWreaths: 0, skipped: [], roadBanks: { edges: 0, length: 0 }, breakdown: {},
  };

  constructor(private readonly town: Town) {
    this.object.name = 'christmas-town';
    this.object.visible = false;
    this.object.matrixAutoUpdate = false;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    if (on && !this.stats.built) this.build();
    this.enabled = on;
    this.object.visible = on;
    this.stats.enabled = on;
    if (!on) this.snowmen.onHidden();
    this.applyMaterials();
  }

  /**
   * Low quality: simplified stand-ins replace the detail layer (rounded roof lips, road banks, bulb
   * wires, lamp spirals, tinsel, small gifts...) and the cheap winter materials are used.
   */
  setQuality(level: QualityLevel): void {
    this.quality = level;
    this.showDetail = level !== 'low';
    if (this.layers) {
      this.layers.detail.visible = this.showDetail;
      this.layers.low.visible = !this.showDetail;
    }
    this.glints?.setDetail(this.showDetail);
    this.halos?.setDetail(this.showDetail);
    this.snowmen.setQuality(level);
    this.stats.detail = this.showDetail;
    this.applyMaterials();
  }

  private applyMaterials(): void {
    for (const s of this.swaps) s.mesh.material = !this.enabled ? s.classic : this.showDetail ? s.winter : s.winterLow;
    if (this.snowMaterials) for (const m of this.snowMeshes) m.material = this.snowMaterials[this.showDetail ? 0 : 1];
  }

  /** Evening amount (0..1): the bulbs' halos are drawn only while it is above 0. */
  setEvening(amount: number): void {
    this.evening = amount;
    if (this.halos) this.halos.object.visible = amount > 0.001;
  }

  describe(): ChristmasStats {
    return JSON.parse(JSON.stringify(this.stats)) as ChristmasStats;
  }

  /** Releases everything the layer created and restores the classic materials. */
  dispose(): void {
    this.setEnabled(false);
    for (const m of this.meshes) m.geometry.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.glints?.dispose();
    this.halos?.dispose();
    this.glints = this.halos = null;
    this.snowmen.dispose();
    disposeGlowPointsMaterial();
    this.object.clear();
    this.meshes = [];
    this.swaps.length = 0;
    this.ownedMaterials.length = 0;
    this.layers = null;
    this.snowMeshes = [];
    this.snowMaterials = null;
    this.stats.built = false;
    disposeSnowNoise();
    disposePropTemplates();
  }

  /** Builds all the decorations at once (the first time Winter Mode is switched on without `prepare`). */
  private build(): void {
    const steps = this.buildSteps();
    while (!steps.next().done);
  }

  /**
   * Builds the decorations in the background in short slices (Phase 3.18.2B), so the welcome screen stays responsive.
   * Safe to call more than once; `setEnabled` finds the work done.
   */
  async prepare(): Promise<void> {
    if (this.stats.built) return;
    await runSliced(this.buildSteps());
  }

  /** The build, as a sequence of steps (see `prepare`): one per building, then one per later stage. */
  private *buildSteps(): Generator<void, void, void> {
    const t0 = performance.now();
    const { root, heightfield: ground, collision } = this.town;
    root.updateMatrixWorld(true);
    const b = new DecorBuilder();
    const groundY = (x: number, z: number) => ground.sample(x, z);
    let mark = 0;
    const tally = (what: string) => {
      this.stats.breakdown[what] = (this.stats.breakdown[what] ?? 0) + b.triangles - mark;
      mark = b.triangles;
    };

    // 1. Winter materials: one clone per original material, assigned per mesh.
    const winterOf = new Map<Material, [Material, Material]>();
    const winter = (src: Material, params: SnowParams) => {
      let w = winterOf.get(src);
      if (!w) {
        w = [createWinterMaterial(src, params), createWinterMaterial(src, params, true)];
        winterOf.set(src, w);
        this.ownedMaterials.push(...w);
      }
      return w;
    };
    const buildingMeshes: Mesh[] = [];
    const found: { roads?: Mesh; markings?: Mesh } = {};
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const group = topGroupOf(mesh);
      const mat = mesh.material;
      if (group === 'Buildings') buildingMeshes.push(mesh);
      if (group === 'Roads') found.roads = mesh;
      if (group === 'RoadMarkings') found.markings = mesh;
      const params = GROUND[mat.name] ?? (group === 'Props' || group === 'Vehicles' ? TOPS : null);
      if (params) {
        const [full, low] = winter(mat, params);
        this.swaps.push({ mesh, classic: mat, winter: full, winterLow: low });
      }
    });
    this.stats.materialSwaps = this.swaps.length;

    // 2. Roof snow on every building; lights, garlands and wreaths on the selected ones.
    const instances = new Map<string, Mesh[]>();
    for (const m of buildingMeshes) {
      const inst = m.parent ? gltfName(m.parent) : gltfName(m);
      if (!instances.has(inst)) instances.set(inst, []);
      instances.get(inst)!.push(m);
    }
    const ray = new Raycaster();
    let bulbCounter = 0;
    for (const [inst, meshes] of instances) {
      yield;
      const roofs = new Map<Mesh, RoofInfo>();
      for (const m of meshes) {
        const porch = /_roof(_\d+)?$/.test(gltfName(m));
        const info = analyzeRoof(m, b, { thickness: porch ? 0.07 : 0.1, drip: porch ? 0.06 : 0.11 });
        if (info.faces) this.stats.roofs++;
        roofs.set(m, info);
      }
      tally('roofSnow');
      const decor = BUILDINGS[inst];
      if (!decor) continue;
      this.stats.decorated++;
      const main = meshes.find((m) => /^(house|barn|barrack)\d+$/.test(gltfName(m)));
      const porch = meshes.find((m) => /_roof(_\d+)?$/.test(gltfName(m)));
      const mainRoof = main ? roofs.get(main) : undefined;
      const centre = main ? new Vector3().setFromMatrixPosition(main.matrixWorld) : new Vector3();
      if (main) {
        const box = main.geometry.boundingBox ?? (main.geometry.computeBoundingBox(), main.geometry.boundingBox!);
        box.getCenter(centre).applyMatrix4(main.matrixWorld);
      }

      if (decor.lights && mainRoof) {
        const colors = LIGHTS[decor.lights];
        for (const e of mainRoof.edges) {
          // Only the real roof surfaces (window hoods and ledges get snow, but no lights).
          if (e.partArea >= 6 && (e.kind === 'eave' || (decor.outline && e.kind === 'rake'))) {
            const before = bulbCounter;
            bulbCounter = addLightString(b, e.a, e.b, e.out, colors, bulbCounter);
            this.stats.lights += bulbCounter - before;
          }
        }
      }
      tally('houseLights');

      // Porch: the front eave of the porch roof (farthest from the house).
      const porchRoof = porch ? roofs.get(porch) : undefined;
      const front = porchRoof?.edges
        .filter((e) => e.kind === 'eave')
        .sort((p, q) => q.a.clone().add(q.b).multiplyScalar(0.5).distanceTo(centre) - p.a.clone().add(p.b).multiplyScalar(0.5).distanceTo(centre))[0];
      if (decor.porch && front) addGarland(b, front.a, front.b, front.out);

      if (decor.wreath === 'door' && !(front && main)) this.stats.skipped.push(`${inst}: no porch`);
      if (decor.wreath === 'door' && front && main) {
        const mid = front.a.clone().add(front.b).multiplyScalar(0.5);
        const deck = groundY(mid.x - front.out.x * 0.8, mid.z - front.out.z * 0.8);
        const hit = findDoor(ray, main, mid, front.a.clone().sub(front.b).setY(0).normalize(), front.out, deck + 1.55)
          ?? (ray.set(new Vector3(mid.x, deck + 1.55, mid.z), front.out.clone().negate()), ray.far = 8, ray.intersectObject(main, false)[0]);
        if (hit?.face) {
          const n = hit.face.normal.clone().transformDirection(main.matrixWorld).setY(0).normalize();
          if (isDoor(hit)) this.stats.doorWreaths++;
          addWreath(b, hit.point.clone().addScaledVector(n, 0.005), n, 0.34);
          this.stats.wreaths++;
          if (decor.gifts) addGiftPile(b, hit.point.x + n.x * 0.9 + front.out.z * 0.9, deck, hit.point.z + n.z * 0.9 - front.out.x * 0.9, 2, inst.length * 31 + inst.charCodeAt(inst.length - 1), 'detail', 0.35);
        } else {
          this.stats.skipped.push(`${inst}: door wreath (no wall hit)`);
        }
      }

      if (decor.wreath === 'gable' && main && mainRoof) {
        // The gable that faces the nearest street (streets: x = 0, z = 0, ring road at x = ±58, z = ±46).
        const toStreet = (p: Vector3) => {
          const lines = [
            { d: Math.abs(p.x), dir: new Vector3(-Math.sign(p.x), 0, 0) },
            { d: Math.abs(p.z), dir: new Vector3(0, 0, -Math.sign(p.z)) },
            { d: Math.abs(58 - Math.abs(p.x)), dir: new Vector3(Math.sign(p.x), 0, 0) },
            { d: Math.abs(46 - Math.abs(p.z)), dir: new Vector3(0, 0, Math.sign(p.z)) },
          ];
          return lines.sort((l1, l2) => l1.d - l2.d)[0].dir;
        };
        const g = [...mainRoof.gables].sort((g1, g2) => g2.out.dot(toStreet(g2.apex)) - g1.out.dot(toStreet(g1.apex)))[0];
        if (g) {
          const y = g.eaveY + (g.apex.y - g.eaveY) * 0.3;
          ray.set(new Vector3(g.apex.x, y, g.apex.z).addScaledVector(g.out, 3), g.out.clone().negate());
          ray.far = 6;
        } else {
          // Roofs without a simple gable (house02's stepped roof): the street-side wall, below the eaves.
          const dir = toStreet(centre);
          ray.set(new Vector3(centre.x, mainRoof.minY - 0.75, centre.z).addScaledVector(dir, 20), dir.clone().negate());
          ray.far = 20;
        }
        const hit = ray.intersectObject(main, false)[0];
        if (hit?.face) {
          const n = hit.face.normal.clone().transformDirection(main.matrixWorld).setY(0).normalize();
          addWreath(b, hit.point.clone().addScaledVector(n, 0.005), n, gltfName(main).startsWith('barn') ? 0.5 : 0.4);
          this.stats.wreaths++;
        } else {
          this.stats.skipped.push(`${inst}: gable wreath (no wall hit)`);
        }
      }
      tally('garlandsWreaths');
    }

    yield;
    // 3. Street lamps: garland, bulbs and a bow facing the street.
    for (const c of collision.colliders) {
      if (c.kind !== 'circle' || !c.name.startsWith('StreetLamps')) continue;
      const face = Math.abs(c.x) < Math.abs(c.z) ? new Vector3(-Math.sign(c.x), 0, 0) : new Vector3(0, 0, -Math.sign(c.z));
      addLampGarland(b, c.x, groundY(c.x, c.z), c.z, face);
    }
    tally('lampGarlands');

    yield;
    // 4. Snow banks along the road edges.
    if (found.roads) this.stats.roadBanks = addRoadSnowBanks(b, found.roads, found.markings ?? null);
    tally('roadBanks');

    yield;
    // 5. Landmarks: the main tree, the sleigh, snowmen, small trees and presents.
    addBigTree(b, BIG_TREE.x, groundY(BIG_TREE.x, BIG_TREE.z), BIG_TREE.z, 0);
    tally('bigTree');
    addSleigh(b, SLEIGH.x, groundY(SLEIGH.x, SLEIGH.z), SLEIGH.z, SLEIGH.yaw);
    tally('sleigh');
    this.snowmen.build(ground, SNOWMEN);
    SMALL_TREES.forEach((t, i) => addSmallTree(b, t.x, groundY(t.x, t.z), t.z, t.h, 100 + i, t.layer));
    tally('smallTrees');
    GIFT_PILES.forEach((g, i) => addGiftPile(b, g.x, groundY(g.x, g.z), g.z, g.n, 300 + i, g.layer));
    tally('giftPiles');

    yield;
    // 6. Merge into static batches.
    const snowBase = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, name: 'xmas_snow_base' });
    const materials: Record<DecorMaterial, Material> = {
      matte: new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, name: 'xmas_matte' }),
      shiny: new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.15, name: 'xmas_shiny' }),
      glow: createGlowMaterial(),
      snow: createWinterMaterial(snowBase, { mode: 'patches', amount: 0.45, edge: 0.3, soft: 0.5 }),
      ornament: createOrnamentMaterial(),
    };
    snowBase.dispose();
    const snowLow = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, name: 'xmas_snow_low' });
    this.snowMaterials = [materials.snow, snowLow];
    this.ownedMaterials.push(...Object.values(materials), snowLow);
    const halos = [...b.halos];
    const { layers, meshes } = b.build(materials);
    this.layers = layers;
    this.meshes = meshes;
    this.snowMeshes = meshes.filter((m) => m.material === materials.snow);
    this.glints = new GlowPoints(halos.filter((h) => h.kind !== HALO.bulb), 'christmas-glints');
    this.halos = new GlowPoints(halos.filter((h) => h.kind === HALO.bulb), 'christmas-halos');
    this.halos.object.visible = this.evening > 0.001;
    this.stats.halos = halos.length;
    this.object.add(layers.core, layers.detail, layers.low, this.glints.object, this.halos.object, this.snowmen.object);
    this.setQuality(this.quality);
    const tris = (g: Group) => g.children.reduce((n, m) => n + (m as Mesh).geometry.attributes.position.count / 3, 0);
    this.stats.triangles = { core: tris(layers.core), detail: tris(layers.detail), low: tris(layers.low) };
    this.stats.meshes = { core: layers.core.children.length, detail: layers.detail.children.length, low: layers.low.children.length };
    this.stats.built = true;
    this.stats.buildMs = Math.round(performance.now() - t0);
  }
}
