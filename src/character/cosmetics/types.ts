import type { BufferGeometry } from 'three';

/** Geometry of one accessory, built once and shared by every character wearing it. */
export interface AccessoryModel {
  /** Body-local parts (attached to the body pivot): matte and shiny material. */
  cloth?: BufferGeometry;
  shiny?: BufferGeometry;
  /** Arm-local part worn on each upper arm (sleeves), matte. */
  sleeve?: BufferGeometry;
}

/** Procedural model of a cosmetic item. */
export interface AccessoryDef {
  build(): AccessoryModel;
  /** The leaf on top of the head would poke through: hidden while this is worn. */
  hidesLeaf?: boolean;
}
