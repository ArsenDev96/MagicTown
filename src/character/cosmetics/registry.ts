import { Matrix4, type BufferGeometry } from 'three';
import { COSMETICS, itemFits, SPECIES, type CosmeticId, type CosmeticItem, type ItemSlot, type SpeciesId } from '../../../shared/cosmetics.ts';
import { BACK, CLOTHING } from './outfits';
import { FACE, GLASSES } from './face';
import { backFit, clothingFit, faceFit, hatFit, withFit, ZOMBIE_HEAD_FIT, type ClothingFit } from './fits';
import { HAIR } from './hair';
import { HATS } from './hats';
import { HEADPHONES } from './headphones';
import { JACKETS } from './jackets';
import type { AccessoryDef, AccessoryModel } from './types';

/**
 * Procedural models of the cosmetic items (Phase 3.8; per species since Phase 3.12), keyed by the
 * identifiers in shared/cosmetics.ts. The type below makes the build fail if an item in the shared
 * registry has no model here. (A model with no item is not caught by the type, but it is never
 * shown or built, since the UI and the server only list items from the shared registry.)
 * Body colours are palettes (bodyColors.ts) and horns are part of the alien itself (species/horns.ts).
 */
export type AccessorySlot = Exclude<ItemSlot, 'body' | 'horns'>;
type Models = { [S in AccessorySlot]: Record<CosmeticId<S>, AccessoryDef | null> };

export const ACCESSORY_MODELS: Models = {
  hat: HATS,
  glasses: GLASSES,
  face: FACE,
  clothing: CLOTHING,
  back: BACK,
  headphones: HEADPHONES,
  hair: HAIR,
  jacket: JACKETS,
};

export const ACCESSORY_SLOTS: readonly AccessorySlot[] = ['hat', 'glasses', 'face', 'clothing', 'back', 'headphones', 'hair', 'jacket'];

/** What each slot's parts are attached to: the head (moves with the zombie's head) or the body. */
export const SLOT_ANCHOR: Record<AccessorySlot, 'head' | 'body'> = {
  hat: 'head',
  glasses: 'head',
  face: 'head',
  headphones: 'head',
  hair: 'head',
  clothing: 'body',
  back: 'body',
  jacket: 'body',
};

const built = new Map<string, AccessoryModel>();

/** The item's geometry for the species, built on first use and then shared (null = none). */
export function accessoryModel<S extends AccessorySlot>(slot: S, id: CosmeticId<S>, species: SpeciesId): { def: AccessoryDef; model: AccessoryModel } | null {
  const def = (ACCESSORY_MODELS[slot] as Record<string, AccessoryDef | null>)[id] ?? null;
  if (!def) return null;
  const key = `${slot}:${id}:${species}`;
  let model = built.get(key);
  if (!model) {
    model = buildFor(slot, id, def, species);
    built.set(key, model);
  }
  return { def, model };
}

const bodyParts = (m: AccessoryModel) => [m.cloth, m.shiny, m.glass].filter((g): g is BufferGeometry => !!g);

/** Builds `def` fitted to the species (fits.ts). */
function buildFor(slot: AccessorySlot, id: string, def: AccessoryDef, species: SpeciesId): AccessoryModel {
  let model: AccessoryModel;
  switch (slot) {
    case 'clothing': {
      const fit = clothingFit(species);
      model = withFit(fit, () => def.build(species));
      // Designed heights → the species' heights (normals follow).
      const m = new Matrix4().makeScale(1, fit.map.a, 1).setPosition(0, fit.map.b, 0);
      for (const g of bodyParts(model)) g.applyMatrix4(m);
      if (fit.backLift) for (const g of bodyParts(model)) liftBack(g, fit);
      break;
    }
    case 'back':
      model = withFit(backFit(species), () => def.build(species));
      break;
    case 'glasses':
    case 'face': {
      const F = faceFit(species);
      model = withFit(F, () => def.build(species));
      if (slot === 'glasses' && F.glassesScale !== 1) {
        // The front (lenses, bridge) scaled round the point between the eyes; the temples fade
        // back to their own size, so they still follow the sides of the head.
        const z0 = F.front(0, F.eyeY), k = F.glassesScale;
        for (const g of bodyParts(model)) {
          const pos = g.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const t = Math.min(1, Math.max(0, (pos.getZ(i) - (z0 - 0.1)) / 0.07));
            const f = 1 + (k - 1) * t * t * (3 - 2 * t);
            pos.setXYZ(i, pos.getX(i) * f, F.eyeY + (pos.getY(i) - F.eyeY) * f, z0 + (pos.getZ(i) - z0) * f);
          }
        }
      }
      break;
    }
    case 'hair':
      model = withFit(ZOMBIE_HEAD_FIT, () => def.build(species));
      break;
    case 'hat': {
      model = def.build(species);
      const f = hatFit(species, id);
      const m = new Matrix4().makeTranslation(0, f.y, f.dz).multiply(new Matrix4().makeScale(f.s, f.s, f.s)).multiply(new Matrix4().makeTranslation(0, -0.6, 0));
      for (const g of bodyParts(model)) g.applyMatrix4(m);
      break;
    }
    default:
      model = def.build(species);
  }
  for (const g of [...bodyParts(model), model.sleeve]) {
    if (!g) continue;
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  return model;
}

/** Applies a clothing fit's back lift (see ClothingFit.backLift) to a finished, height-mapped part. */
function liftBack(g: BufferGeometry, fit: ClothingFit): void {
  const L = fit.backLift!;
  const pos = g.attributes.position;
  const y0 = fit.map.a * L.from + fit.map.b, y1 = fit.map.a * L.to + fit.map.b;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
    const s = t * t * (3 - 2 * t);
    const back = (1 - z / Math.max(1e-6, Math.hypot(x, z))) / 2; // 0 in front, 1 behind
    const ny = y + L.amount * back * back * s;
    const r0 = L.surface(y), r1 = L.surface(ny);
    const k = r0 > 0.02 && r1 > 0.02 ? r1 / r0 : 1;
    pos.setXYZ(i, x * k, ny, z * k);
  }
  pos.needsUpdate = true;
}

/** Builds every model for every species that can wear it now (tests, cost); returns triangles per item. */
export function buildAllAccessories(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { id: species } of SPECIES) {
    for (const slot of ACCESSORY_SLOTS) {
      for (const item of COSMETICS[slot] as readonly CosmeticItem[]) {
        if (!itemFits(slot, item, species)) continue;
        const m = accessoryModel(slot, item.id as never, species);
        if (!m) continue;
        let tris = 0;
        for (const g of [m.model.cloth, m.model.shiny, m.model.glass, m.model.sleeve]) {
          if (g) tris += (g.attributes.position.count / 3) * (g === m.model.sleeve ? 2 : 1);
        }
        out[`${species}:${slot}:${item.id}`] = Math.round(tris);
      }
    }
  }
  return out;
}
