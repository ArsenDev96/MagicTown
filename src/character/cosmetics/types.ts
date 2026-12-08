import type { BufferGeometry } from 'three';
import type { SpeciesId } from '../../../shared/cosmetics.ts';

/** Geometry of one accessory for one species, built once and shared by every character wearing it. */
export interface AccessoryModel {
  /** Parts on the head or body pivot (see the slot's anchor): matte, shiny and see-through material. */
  cloth?: BufferGeometry;
  shiny?: BufferGeometry;
  glass?: BufferGeometry;
  /** Arm-local part worn on each upper arm (sleeves), matte. */
  sleeve?: BufferGeometry;
}

/** Procedural model of a cosmetic item. */
export interface AccessoryDef {
  /** Builds the item fitted to the species (only species that can wear it are asked). */
  build(species: SpeciesId): AccessoryModel;
  /** Hats: hair would poke through, so it is hidden while this is worn. */
  coversHair?: boolean;
  /** Replaces an alien's horns (antlers). */
  hidesHorns?: boolean;
  /** Clothing: a full costume worn instead of the zombie's jacket. */
  hidesJacket?: boolean;
}
