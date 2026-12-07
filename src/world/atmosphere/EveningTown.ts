import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import type { Town } from '../Town';
import { HALO, type Halo } from '../seasons/decorBatch';
import { GlowPoints } from './glowFx';
import { createWindowGlowMaterial, disposeWindowMask } from './windowGlow';

/**
 * Evening Mode's additions to the town (Phase 3.9.4), with either season:
 * - warm lit windows (an evening clone of the building atlas material, see windowGlow.ts);
 * - street lamps: their light panels glow brighter (clone of the lamp_light material), each gets
 *   a soft halo, and a warm pool of light lies on the ground below it (one merged additive mesh
 *   that follows the ground heights). No real lights are added.
 *
 * Like Christmas Town it is a reversible layer: the originals are swapped back (the very same
 * material objects) when the evening has faded out, and the layer is hidden (no draw calls, no
 * updates). Built once on first use.
 */

const gltfName = (o: Object3D): string => (o.userData.name as string | undefined) ?? o.name;
function topGroupOf(o: Object3D): string {
  for (let p: Object3D | null = o; p; p = p.parent) {
    if (p.parent && gltfName(p.parent) === 'SmallTown') return gltfName(p);
  }
  return '';
}

/** Light pool under each lamp: radius (m), rings and segments of the disc. */
const POOL = { radius: 3.9, rings: 6, segments: 24, color: new Color('#ffd49a'), strength: 0.2 };

export interface EveningStats {
  built: boolean;
  active: boolean;
  amount: number;
  windowMeshes: number;
  lamps: number;
  poolTriangles: number;
  halos: number;
}

export class EveningTown {
  readonly object = new Group();
  private built = false;
  private active = false;
  private amount = 0;
  private readonly windows = { value: 0 };
  private readonly swaps: { mesh: Mesh; classic: Material | Material[]; evening: Material }[] = [];
  private readonly owned: Material[] = [];
  private lampMaterial: MeshStandardMaterial | null = null;
  private lampBase = 1;
  private poolMaterial: MeshBasicMaterial | null = null;
  private pools: Mesh | null = null;
  private halos: GlowPoints | null = null;
  private lamps = 0;
  private windowMeshes = 0;

  constructor(private readonly town: Town) {
    this.object.name = 'evening-town';
    this.object.visible = false;
    this.object.matrixAutoUpdate = false;
  }

  /**
   * Evening amount 0..1 (eased by the Environment during a switch). Above 0 the evening
   * materials are on and their glow follows the amount; at 0 the originals are back.
   */
  setAmount(e: number): void {
    if (e > 0 && !this.built) this.build();
    this.amount = e;
    const on = e > 0.001;
    if (on !== this.active) {
      this.active = on;
      this.object.visible = on;
      for (const s of this.swaps) s.mesh.material = on ? s.evening : s.classic;
    }
    if (!on) return;
    this.windows.value = e;
    if (this.lampMaterial) this.lampMaterial.emissiveIntensity = this.lampBase * (1 + 2.2 * e);
    this.poolMaterial?.color.setScalar(e);
  }

  describe(): EveningStats {
    return {
      built: this.built,
      active: this.active,
      amount: +this.amount.toFixed(3),
      windowMeshes: this.windowMeshes,
      lamps: this.lamps,
      poolTriangles: this.pools ? this.pools.geometry.attributes.position.count / 3 : 0,
      halos: this.halos?.count ?? 0,
    };
  }

  dispose(): void {
    this.setAmount(0);
    for (const m of this.owned) m.dispose();
    this.pools?.geometry.dispose();
    this.halos?.dispose();
    disposeWindowMask();
    this.object.clear();
    this.swaps.length = 0;
    this.owned.length = 0;
    this.built = false;
  }

  private build(): void {
    this.built = true;
    const { root, heightfield: ground } = this.town;
    root.updateMatrixWorld(true);
    const atlasOf = new Map<Material, Material>();
    let lampLight: Mesh | null = null;
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const group = topGroupOf(mesh);
      if (group === 'Buildings' && mesh.material.name === 'buildings_atlas') {
        let evening = atlasOf.get(mesh.material);
        if (!evening) {
          evening = createWindowGlowMaterial(mesh.material, this.windows);
          atlasOf.set(mesh.material, evening);
          this.owned.push(evening);
        }
        this.swaps.push({ mesh, classic: mesh.material, evening });
        this.windowMeshes++;
      }
      if (group === 'StreetLamps' && mesh.material.name === 'lamp_light') lampLight = mesh;
    });

    // Street lamps: brighter panels, a halo each, and pools of light on the ground.
    const lamp = lampLight as Mesh | null;
    if (!lamp) return;
    const mat = (lamp.material as MeshStandardMaterial).clone();
    mat.name = 'lamp_light_evening';
    this.lampBase = mat.emissiveIntensity;
    this.lampMaterial = mat;
    this.owned.push(mat);
    this.swaps.push({ mesh: lamp, classic: lamp.material as Material, evening: mat });

    // Lamp heads: clusters of the light panels' vertices.
    const pos = lamp.geometry.attributes.position;
    const v = new Vector3();
    const heads: { x: number; y: number; z: number; n: number }[] = [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(lamp.matrixWorld);
      let h = heads.find((c) => Math.hypot(c.x / c.n - v.x, c.z / c.n - v.z) < 1.5);
      if (!h) heads.push((h = { x: 0, y: 0, z: 0, n: 0 }));
      h.x += v.x;
      h.y += v.y;
      h.z += v.z;
      h.n++;
    }
    this.lamps = heads.length;
    const halos: Halo[] = [];
    const posArr: number[] = [], colArr: number[] = [];
    const { radius: R, rings, segments } = POOL;
    // The highest ground around a point: the pool never sinks under a kerb (it floats ≤ 12 cm over the road next to it).
    const groundAt = (x: number, z: number) => {
      let y = -Infinity;
      for (const [dx, dz] of [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]) y = Math.max(y, ground.sample(x + dx, z + dz));
      return y + 0.045;
    };
    for (const h of heads) {
      const x = h.x / h.n, y = h.y / h.n, z = h.z / h.n;
      halos.push({ x, y: y - 0.12, z, color: new Color('#ffcf8a'), size: 2.8, phase: 0, kind: HALO.lamp, layer: 'core' });
      halos.push({ x, y: y - 0.12, z, color: new Color('#fff1d6'), size: 0.9, phase: 0, kind: HALO.lamp, layer: 'core' });
      // Disc: centre + rings, brightness (1 - (r/R)²)² — bright under the lamp, nothing at the rim.
      const ring = (k: number) => {
        const r = (k / rings) * R;
        const f = (1 - (r / R) ** 2) ** 2 * POOL.strength;
        const pts: [number, number, number, number][] = [];
        for (let s = 0; s < segments; s++) {
          const a = (s / segments) * Math.PI * 2;
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          pts.push([px, groundAt(px, pz), pz, f]);
        }
        return pts;
      };
      const centre: [number, number, number, number] = [x, groundAt(x, z), z, POOL.strength];
      let prev = ring(1);
      const push = (p: [number, number, number, number]) => {
        posArr.push(p[0], p[1], p[2]);
        colArr.push(POOL.color.r * p[3], POOL.color.g * p[3], POOL.color.b * p[3]);
      };
      for (let s = 0; s < segments; s++) {
        push(centre);
        push(prev[(s + 1) % segments]);
        push(prev[s]);
      }
      for (let k = 2; k <= rings; k++) {
        const cur = ring(k);
        for (let s = 0; s < segments; s++) {
          const s2 = (s + 1) % segments;
          push(prev[s]);
          push(prev[s2]);
          push(cur[s2]);
          push(prev[s]);
          push(cur[s2]);
          push(cur[s]);
        }
        prev = cur;
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(posArr), 3));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(colArr), 3));
    geo.computeBoundingSphere();
    this.poolMaterial = new MeshBasicMaterial({
      name: 'evening_lamp_pools',
      vertexColors: true,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    });
    this.owned.push(this.poolMaterial);
    this.pools = new Mesh(geo, this.poolMaterial);
    this.pools.name = 'evening-lamp-pools';
    this.pools.matrixAutoUpdate = false;
    this.pools.renderOrder = 2;
    this.halos = new GlowPoints(halos, 'evening-lamp-halos');
    this.object.add(this.pools, this.halos.object);
  }
}
