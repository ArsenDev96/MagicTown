import { IcosahedronGeometry, MeshStandardMaterial, type BufferGeometry } from 'three';
import { rng } from '../world/seasons/decorBatch';

/**
 * Snowball look (Phase 3.10), shared by the held snowball, the flying ones and the supply piles: a
 * slightly lumpy, faceted low-poly ball (80 triangles) with a cool white material that stays bright
 * in shadow. Created once; never disposed (a few hundred bytes).
 */

let geometry: BufferGeometry | null = null;
let material: MeshStandardMaterial | null = null;

/** Unit-radius lumpy ball (scale it to the snowball radius). Non-indexed, flat normals. */
export function snowballGeometry(): BufferGeometry {
  if (geometry) return geometry;
  const g = new IcosahedronGeometry(1, 1);
  // Push each corner in or out a little (the same amount for every copy of a shared corner,
  // so the surface stays closed), then use flat normals: hand-packed snow, not a perfect sphere.
  const pos = g.attributes.position;
  const rand = rng(31);
  const bumps = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let k = bumps.get(key);
    if (k === undefined) bumps.set(key, (k = 0.9 + rand() * 0.18));
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  geometry = g;
  return g;
}

/** Snow white with a hint of blue in the shade; faceted. */
export function snowballMaterial(): MeshStandardMaterial {
  material ??= new MeshStandardMaterial({
    name: 'snowball',
    color: '#f6f9ff',
    roughness: 0.86,
    metalness: 0,
    emissive: '#b9cdec',
    emissiveIntensity: 0.22,
    flatShading: true,
  });
  return material;
}
