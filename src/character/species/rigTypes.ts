import type { BufferGeometry } from 'three';

/**
 * A species' geometry for one detail level and colour (Phase 3.12), built once and shared by every
 * character of that kind. Frames: see anatomy.ts. Every geometry carries vertex colours.
 */
export interface RigGeometry {
  /** Static parts on the body pivot (the alien's body and face; the zombie's torso). */
  body: BufferGeometry;
  /** Static parts on the head pivot (the zombie's head, ears, nose, mouth). */
  head: BufferGeometry | null;
  /** Eyeballs (glossy), on the head pivot. */
  eyes: BufferGeometry;
  /** Iris and pupil of the alien's eye: rotates about the eye's centre to look around. */
  iris: RigPart | null;
  /** Catch-lights (unlit white), on the head pivot. */
  glints: BufferGeometry;
  /** Eyelids (each rotates about X at `pivot` to blink) and brows (move and tilt), head-local. */
  lids: RigPart[];
  brows: RigPart[];
  /** Arm-local arms (left: +X side, right) hanging from the shoulder pivot; leg-local legs. */
  arms: [BufferGeometry, BufferGeometry];
  legs: [BufferGeometry, BufferGeometry];
}

/** A moving part: its geometry is built around `pivot` (head-local) and placed there. */
export interface RigPart {
  geometry: BufferGeometry;
  pivot: [number, number, number];
}
