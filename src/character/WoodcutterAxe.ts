import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Small cartoon woodcutter axe (Phase 3.0). Built from a few primitives that are merged
 * into one vertex-coloured geometry, so every axe in the scene is a single draw call and
 * all axes share the same geometry and material.
 *
 * Local frame: the grip (where the hand holds it) is at the origin, the handle runs
 * along +Y and the cutting edge faces +Z. Units are metres before the character scale.
 */

/** Handle length (m) from the butt to the top of the head. */
export const AXE_LENGTH = 0.34;
/** Handle below the grip point (the knob end sticks out under the hand). */
const BUTT = 0.055;

const WOOD = '#c98a4e';
const WOOD_DARK = '#8a5530';
const WRAP = '#e0564f'; // little red band under the head: friendly, toy-like
const STEEL = '#9fb0c2';
const EDGE = '#eef4fa';

let shared: { geometry: BufferGeometry; material: MeshStandardMaterial } | null = null;

/** Paints every vertex of `g` with one colour (non-indexed copy, ready for merging). */
function painted(g: BufferGeometry, color: string): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  const c = new Color(color);
  const n = out.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new BufferAttribute(colors, 3));
  return out;
}

function build(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const top = AXE_LENGTH - BUTT;

  // Handle: slightly tapered, a touch thicker at the butt.
  const handle = new CylinderGeometry(0.0155, 0.019, AXE_LENGTH, 7, 1);
  handle.translate(0, AXE_LENGTH / 2 - BUTT, 0);
  parts.push(painted(handle, WOOD));

  // Rounded knob at the butt end.
  const knob = new SphereGeometry(0.026, 8, 6);
  knob.translate(0, -BUTT, 0);
  parts.push(painted(knob, WOOD_DARK));

  // Red band just under the head.
  const band = new CylinderGeometry(0.021, 0.021, 0.026, 7, 1);
  band.translate(0, top - 0.085, 0);
  parts.push(painted(band, WRAP));

  // Head: a chunky, rounded blade profile (shape X = toward the edge, shape Y = along the handle),
  // extruded for thickness. Caps are steel; the bevelled sides read as a bright cutting edge.
  const s = new Shape();
  s.moveTo(-0.04, -0.03);
  s.lineTo(0.03, -0.027);
  s.quadraticCurveTo(0.062, -0.034, 0.088, -0.066);
  s.quadraticCurveTo(0.135, 0, 0.088, 0.066);
  s.quadraticCurveTo(0.062, 0.034, 0.03, 0.027);
  s.lineTo(-0.04, 0.03);
  s.quadraticCurveTo(-0.056, 0, -0.04, -0.03);
  const head = new ExtrudeGeometry(s, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 1,
    curveSegments: 5,
  });
  head.translate(0, 0, -0.011); // centre the thickness on the handle
  // Shape plane XY → axe ZY: rotate so the shape's +X becomes +Z (blade faces forward).
  head.rotateY(-Math.PI / 2);
  head.translate(0, top - 0.035, 0);
  // Two colours: flat caps (group 0) steel, sides/bevel (group 1) bright edge.
  const flat = head.index ? head.toNonIndexed() : head;
  const n = flat.attributes.position.count;
  const colors = new Float32Array(n * 3);
  const steel = new Color(STEEL), edge = new Color(EDGE);
  for (const grp of head.groups) {
    const c = grp.materialIndex === 0 ? steel : edge;
    for (let i = grp.start; i < Math.min(n, grp.start + grp.count); i++) colors.set([c.r, c.g, c.b], i * 3);
  }
  flat.setAttribute('color', new BufferAttribute(colors, 3));
  flat.clearGroups();
  parts.push(flat);

  for (const p of parts) {
    // Merge needs identical attribute sets.
    for (const name of Object.keys(p.attributes)) {
      if (!['position', 'normal', 'color'].includes(name)) p.deleteAttribute(name);
    }
  }
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('axe: geometry merge failed');
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * A new axe mesh. Geometry and material are created once and shared by every axe.
 * The axe never casts a dynamic shadow (cheap on every quality preset).
 */
export function createWoodcutterAxe(): Mesh {
  shared ??= {
    geometry: build(),
    material: new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      metalness: 0.15,
      // A hint of self-illumination keeps the colours cheerful on the shaded side, like the body.
      emissive: '#2a2018',
      emissiveIntensity: 0.6,
    }),
  };
  const m = new Mesh(shared.geometry, shared.material);
  m.name = 'WoodcutterAxe';
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}
