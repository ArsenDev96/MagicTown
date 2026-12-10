import type { SpeciesId } from '../../shared/cosmetics.ts';

/**
 * Procedural celebration gestures (Phase 3.18). Each one is a small pure function of time that
 * says where the limbs and the body should be; `PlayerCharacter` blends it over whatever it is doing
 * (see `playGesture`). They know nothing about the rig, the network or the results screen, so the
 * later gesture and emote system can list, trigger and extend them without touching any of those.
 *
 * Angles are radians in the same convention as the rig (an arm's rotation.z lifts it sideways: the
 * left one up with a positive value, the right one with a negative one; rotation.x swings it forward).
 */
export type GestureId =
  | 'alien-cheer' | 'alien-bounce' | 'alien-pose' | 'alien-dance'
  | 'zombie-shuffle' | 'zombie-raise' | 'zombie-clumsy' | 'zombie-pose';

/** Where the limbs and body are at one moment of a gesture. Arms and legs are absolute, the body offsets are added to the usual pose. */
export interface GesturePose {
  armLx: number; armLz: number; armRx: number; armRz: number;
  legLx: number; legRx: number;
  /** Body offsets (m, radians) and scale changes added on top. */
  bodyY: number; bodyRx: number; bodyRy: number; bodyRz: number;
  squash: number;
}

export interface GestureDefinition {
  id: GestureId;
  species: SpeciesId;
  /** Seconds one play lasts (a loop repeats it). */
  duration: number;
  /** Writes the pose at `t` seconds (0 ≤ t ≤ duration) into `out`. */
  pose(t: number, out: GesturePose): void;
}

export const newGesturePose = (): GesturePose => ({ armLx: 0, armLz: 0, armRx: 0, armRz: 0, legLx: 0, legRx: 0, bodyY: 0, bodyRx: 0, bodyRy: 0, bodyRz: 0, squash: 0 });

const TAU = Math.PI * 2;
const saw = (t: number, hz: number) => Math.abs(Math.sin(t * hz * Math.PI)); // 0..1 bounce arcs

/** Both hands up, bouncing: the alien's cheer. */
const alienCheer = (t: number, o: GesturePose): void => {
  const hop = saw(t, 2.4);
  o.armLz = 2.55 + Math.sin(t * TAU * 2.4) * 0.18;
  o.armRz = -2.55 - Math.sin(t * TAU * 2.4) * 0.18;
  o.armLx = -0.15; o.armRx = -0.15;
  o.bodyY = hop * 0.2;
  o.squash = (1 - hop) * 0.5;
  o.legLx = -0.25 * hop; o.legRx = 0.25 * hop;
};

/** Springy hops with the arms swinging up and down together. */
const alienBounce = (t: number, o: GesturePose): void => {
  const hop = saw(t, 1.8);
  o.bodyY = hop * 0.3;
  o.squash = (1 - hop) * 0.9;
  const swing = Math.sin(t * Math.PI * 1.8);
  o.armLz = 0.9 + hop * 1.3; o.armRz = -0.9 - hop * 1.3;
  o.armLx = -swing * 0.2; o.armRx = -swing * 0.2;
  o.bodyRz = Math.sin(t * Math.PI * 0.9) * 0.08;
};

/** A proud victory pose: one fist up, a lean back, a little wiggle. */
const alienPose = (t: number, o: GesturePose): void => {
  const settle = Math.min(1, t / 0.35);
  o.armLz = 2.9 * settle + Math.sin(t * 9) * 0.06;
  o.armRz = -0.9 * settle;
  o.armRx = -0.5 * settle;
  o.bodyRx = -0.12 * settle;
  o.bodyRz = 0.1 * settle * Math.sin(t * 3);
  o.bodyY = 0.03 * Math.sin(t * 5) * settle;
  o.legLx = -0.12 * settle; o.legRx = 0.2 * settle;
};

/** A short dance: arms wave in turn, hips sway, little hops on the beat. */
const alienDance = (t: number, o: GesturePose): void => {
  const beat = t * Math.PI * 2.6;
  o.armLz = 1.8 + Math.sin(beat) * 0.7;
  o.armRz = -1.8 + Math.sin(beat + Math.PI) * 0.7;
  o.armLx = Math.cos(beat) * 0.4; o.armRx = -Math.cos(beat) * 0.4;
  o.bodyRz = Math.sin(beat) * 0.16;
  o.bodyRy = Math.sin(beat * 0.5) * 0.35;
  o.bodyY = Math.abs(Math.sin(beat)) * 0.1;
  o.squash = (1 - Math.abs(Math.sin(beat))) * 0.4;
  o.legLx = Math.sin(beat) * 0.5; o.legRx = -Math.sin(beat) * 0.5;
};

/** The zombie's funny shuffle: stiff legs, a sway, arms dangling and flapping. */
const zombieShuffle = (t: number, o: GesturePose): void => {
  const step = t * Math.PI * 2.2;
  o.legLx = Math.sin(step) * 0.7; o.legRx = -Math.sin(step) * 0.55;
  o.bodyRz = Math.sin(step) * 0.12;
  o.bodyRy = Math.sin(step * 0.5) * 0.25;
  o.bodyY = Math.abs(Math.sin(step)) * 0.05;
  o.armLx = -0.7 + Math.sin(step + 1) * 0.5; o.armRx = -0.2 - Math.sin(step) * 0.6;
  o.armLz = 0.5 + Math.abs(Math.sin(step)) * 0.4; o.armRz = -0.4 - Math.abs(Math.sin(step + 1)) * 0.4;
};

/** Both arms raised overhead, wobbling, with a groan-like sway. */
const zombieRaise = (t: number, o: GesturePose): void => {
  const settle = Math.min(1, t / 0.3);
  const wob = Math.sin(t * Math.PI * 2.4);
  o.armLz = (2.3 + wob * 0.25) * settle; o.armRz = (-2.3 + wob * 0.25) * settle;
  o.armLx = -0.5 * settle; o.armRx = -0.5 * settle;
  o.bodyRz = wob * 0.09 * settle;
  o.bodyRx = -0.08 * settle;
  o.bodyY = Math.abs(wob) * 0.05;
  o.legLx = Math.sin(t * Math.PI * 1.2) * 0.15; o.legRx = -Math.sin(t * Math.PI * 1.2) * 0.15;
};

/** A clumsy dance: it nearly falls over, recovers, spins an arm. */
const zombieClumsy = (t: number, o: GesturePose): void => {
  const lurch = Math.sin(t * Math.PI * 1.3);
  o.bodyRz = lurch * 0.25;
  o.bodyRx = Math.sin(t * Math.PI * 2.6) * 0.1;
  o.bodyRy = Math.sin(t * Math.PI * 0.8) * 0.4;
  o.bodyY = Math.abs(Math.sin(t * Math.PI * 2.6)) * 0.07;
  o.armLz = 1.2 + Math.sin(t * 7) * 0.8; o.armLx = Math.cos(t * 7) * 0.9;
  o.armRz = -0.6 - Math.abs(lurch) * 0.9; o.armRx = Math.sin(t * 3.1) * 0.6;
  o.legLx = Math.sin(t * Math.PI * 2.6) * 0.6; o.legRx = Math.cos(t * Math.PI * 2.6) * 0.5;
};

/** A victory pose: fists out, chest up, a slow proud wobble. */
const zombiePose = (t: number, o: GesturePose): void => {
  const settle = Math.min(1, t / 0.35);
  o.armLz = 1.35 * settle; o.armRz = -1.35 * settle;
  o.armLx = -0.9 * settle; o.armRx = -0.9 * settle;
  o.bodyRx = -0.1 * settle;
  o.bodyRz = Math.sin(t * 2.2) * 0.07 * settle;
  o.bodyY = 0.02 * Math.sin(t * 4) * settle;
};

export const GESTURES: Record<GestureId, GestureDefinition> = {
  'alien-cheer': { id: 'alien-cheer', species: 'alien', duration: 2.4, pose: alienCheer },
  'alien-bounce': { id: 'alien-bounce', species: 'alien', duration: 1.6, pose: alienBounce },
  'alien-pose': { id: 'alien-pose', species: 'alien', duration: 2.4, pose: alienPose },
  'alien-dance': { id: 'alien-dance', species: 'alien', duration: 3.2, pose: alienDance },
  'zombie-shuffle': { id: 'zombie-shuffle', species: 'zombie', duration: 3.2, pose: zombieShuffle },
  'zombie-raise': { id: 'zombie-raise', species: 'zombie', duration: 2.4, pose: zombieRaise },
  'zombie-clumsy': { id: 'zombie-clumsy', species: 'zombie', duration: 3.2, pose: zombieClumsy },
  'zombie-pose': { id: 'zombie-pose', species: 'zombie', duration: 2.4, pose: zombiePose },
};

export const GESTURE_IDS = Object.keys(GESTURES) as GestureId[];

/** The celebration sequences of each species: a winner's long one and a runner-up's short one. */
export const CELEBRATIONS: Record<SpeciesId, { winner: GestureId[]; short: GestureId[] }> = {
  alien: { winner: ['alien-cheer', 'alien-dance', 'alien-pose'], short: ['alien-bounce'] },
  zombie: { winner: ['zombie-raise', 'zombie-shuffle', 'zombie-pose'], short: ['zombie-clumsy'] },
};
