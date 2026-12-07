import type { CosmeticId, LookSlot } from '../../../shared/cosmetics.ts';
import { HATS } from './hats';
import { FACE, GLASSES } from './face';
import { BACK, CLOTHING } from './outfits';
import type { AccessoryDef, AccessoryModel } from './types';

/**
 * Procedural models of the cosmetic items (Phase 3.8), keyed by the identifiers in
 * shared/cosmetics.ts. The type below makes the build fail if an item in the shared registry has
 * no model here. (A model with no item is not caught by the type, but it is never shown or
 * built, since the UI and the server only list items from the shared registry.)
 * Body colours are palettes, not models: see bodyColors.ts.
 */
type AccessorySlot = Exclude<LookSlot, 'body'>;
type Models = { [S in AccessorySlot]: Record<CosmeticId<S>, AccessoryDef | null> };

export const ACCESSORY_MODELS: Models = {
  hat: HATS,
  glasses: GLASSES,
  face: FACE,
  clothing: CLOTHING,
  back: BACK,
};

export const ACCESSORY_SLOTS: readonly AccessorySlot[] = ['hat', 'glasses', 'face', 'clothing', 'back'];

const built = new Map<AccessoryDef, AccessoryModel>();

/** The item's geometry, built on first use and then shared by every character (null = none). */
export function accessoryModel<S extends AccessorySlot>(slot: S, id: CosmeticId<S>): { def: AccessoryDef; model: AccessoryModel } | null {
  const def = (ACCESSORY_MODELS[slot] as Record<string, AccessoryDef | null>)[id] ?? null;
  if (!def) return null;
  let model = built.get(def);
  if (!model) {
    model = def.build();
    built.set(def, model);
  }
  return { def, model };
}

/** Builds every model now (tests, and to measure their cost); returns triangles per item. */
export function buildAllAccessories(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const slot of ACCESSORY_SLOTS) {
    for (const id of Object.keys(ACCESSORY_MODELS[slot])) {
      const m = accessoryModel(slot, id as never);
      if (!m) continue;
      let tris = 0;
      for (const g of [m.model.cloth, m.model.shiny, m.model.sleeve]) {
        if (g) tris += g.attributes.position.count / 3 * (g === m.model.sleeve ? 2 : 1);
      }
      out[`${slot}:${id}`] = Math.round(tris);
    }
  }
  return out;
}
