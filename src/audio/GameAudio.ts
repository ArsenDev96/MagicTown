import type { PrimaryId, SpecialId } from '../../shared/abilities.ts';
import type { AbilityKind, CollectibleKind } from '../../shared/powerups.ts';
import type { PlayerCharacter } from '../character/PlayerCharacter';
import type { PlayerState } from '../character/PlayerState';
import type { CollisionWorld } from '../world/CollisionWorld';
import type { Heightfield } from '../world/Heightfield';
import type { SurfaceMap } from '../world/SurfaceMap';
import { Ambience, type AmbienceId } from './Ambience';
import { AudioEngine } from './AudioEngine';
import type { AudioSettingsStore } from './audioSettings';
import { Music } from './Music';
import { STEP_TUNING, StepTracker, type StepEvent } from './footsteps';
import { stepId } from './footstepSounds';
import { SOUNDS, type SoundId, type StepSurface } from './sounds';
import type { SpeciesId } from '../../shared/cosmetics.ts';

/** The sound of each primary ability (Phase 3.16). */
const PRIMARY_SOUND: Record<PrimaryId, SoundId> = { axe: 'swing', 'energy-pulse': 'pulse', 'zombie-swipe': 'swipe', 'plasma-blaster': 'plasma', 'arc-blaster': 'arc' };

/**
 * The game's sounds (Phase 3.11): turns game events into calls on the audio engine. Owns the
 * engine, the music and the ambience. Everything here reuses events the game already has (the
 * animation's footstep and landing counters, the multiplayer messages, the snowman timeline);
 * nothing new travels over the network.
 *
 * Duplicates: our own actions sound once, when we do them (a throw, a swing), and the server's
 * echo of them is silent; things only the server decides (refills while online, power-ups,
 * knockouts, respawns) sound on its message only.
 */

export interface AudioCharacter {
  id: number;
  character: PlayerCharacter;
  state: PlayerState;
}

/** Remote footsteps, jumps and landings farther than this (m) aren't even looked at. */
const REMOTE_MOVE_RANGE = 24;
/**
 * Footstep mix (Phase 3.16.6). Our own steps are the reference (1.0); other players' are a little
 * lower before distance (they are also panned, darkened and attenuated), so ours stay the clearest.
 * Sprinting lands harder. Each species has its own base pitch.
 */
const STEP_LEVEL = { local: 1, remote: 0.85, sprint: 1.14 };
const STEP_PITCH: Record<SpeciesId, number> = { alien: 1.03, zombie: 0.96 };
/** Landings softer than this (m/s down) make no sound (stepping off a kerb). */
const LAND_MIN_SPEED = 2.2;

const PICKUP: Record<AbilityKind, SoundId> = {
  speed: 'pickup-speed',
  jump: 'pickup-jump',
  shield: 'pickup-shield',
  flame: 'flame-get',
};

/** Level and pitch of one footstep (the same for the game and the soundboard). */
export function stepMix(species: SpeciesId, step: StepEvent, local: boolean): { gain: number; rate: number } {
  return {
    gain: (local ? STEP_LEVEL.local : STEP_LEVEL.remote) * (step.sprint ? STEP_LEVEL.sprint : 1) * step.weight,
    // Sprinting steps are a little higher; the two feet differ by a hair.
    rate: STEP_PITCH[species] * (step.sprint ? 1.05 : 1) * (step.foot === 0 ? 1 : 1.015),
  };
}

interface Counters {
  /** Footstep timing from the distance travelled (footsteps.ts); jumps and landings still use the animation's counters. */
  tracker: StepTracker;
  jumps: number;
  landings: number;
  seen: number;
}

export class GameAudio {
  readonly engine: AudioEngine;
  readonly music: Music;
  readonly ambience: Ambience;
  /** Christmas Town shown: snowy surfaces crunch. */
  private winter = false;
  private readonly local: Counters = { tracker: new StepTracker(), jumps: 0, landings: 0, seen: 0 };
  private lastClock = 0;
  private dt = 0;
  private readonly remote = new Map<number, Counters>();
  private readonly abilitiesWas = [0, 0, 0, 0, 0, 0, 0]; // the power-ups, then the mystery crates' boosts (Phase 3.21.11)
  private frame = 0;
  /** Footsteps played (local by surface, remote in total) and the last surface (tests). */
  readonly steps: Record<StepSurface | 'remote' | 'alien' | 'zombie' | 'sprint', number> & { last: StepSurface | ''; lastSpecies: SpeciesId | ''; lastSprint: boolean } = {
    asphalt: 0, grass: 0, gravel: 0, snow: 0, roof: 0, remote: 0, alien: 0, zombie: 0, sprint: 0, last: '', lastSpecies: '', lastSprint: false,
  };

  /** The town's ground data, for the surface under a foot. Set when the town has loaded (Phase 3.18.2B); before that the ground is "grass". */
  private world: { surfaces: SurfaceMap; ground: Heightfield; collision: CollisionWorld } | null = null;

  constructor(store: AudioSettingsStore) {
    this.engine = new AudioEngine(store.settings);
    this.music = new Music(this.engine);
    this.ambience = new Ambience(this.engine);
    this.engine.onRunning = () => {
      this.music.sync();
      this.ambience.sync();
    };
    store.subscribe((s) => {
      this.engine.applySettings(s);
      // A channel turned up from 0 starts its loops; turned down to 0 releases them.
      this.music.sync();
      this.ambience.sync();
    });
  }

  /** The town has loaded: footsteps can tell its surfaces apart. */
  setWorld(world: { surfaces: SurfaceMap; ground: Heightfield; collision: CollisionWorld }): void {
    this.world = world;
  }

  /**
   * Prepares the sounds by tier (soundTiers.ts), each tier when the page is ready for it. Safe before the first
   * gesture (rendering does not need a running context). `essential` resolves when tier 1 is cached; `all` when every
   * sound is.
   */
  readonly progress = { essential: false, all: false, essentialAt: 0, allAt: 0, startedAt: 0 };
  private essentialPromise: Promise<unknown> | null = null;
  /** Tier 1: footsteps, jump and landing, swing, countdown, core abilities. Call as soon as the welcome screen works. */
  prepareEssential(): Promise<unknown> {
    if (!this.essentialPromise) {
      this.progress.startedAt = performance.now();
      performance.mark('av:audio-start');
      this.essentialPromise = this.engine.prepareTier(1).then(() => {
        this.progress.essential = true;
        this.progress.essentialAt = performance.now();
        performance.mark('av:audio-essential-ready');
      });
    }
    return this.essentialPromise;
  }
  /** Tiers 2 and 3: everything else, in the background (the rare ones last). */
  prepareRest(): Promise<unknown> {
    return this.engine.prepareTier(2).then(() => this.engine.prepareTier(3)).then(() => {
      this.progress.all = true;
      this.progress.allAt = performance.now();
      performance.mark('av:audio-all-ready');
    });
  }
  /** Resolves when the essential sounds are cached, or after `ms` (the round start waits for them, but never long). */
  essentialWithin(ms: number): Promise<boolean> {
    return Promise.race([
      this.prepareEssential().then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms)),
    ]);
  }

  /** The look changed (Winter / Evening Mode): ambience and music crossfade to its preset. */
  setScene(environment: 'classic' | 'christmas', evening: boolean): void {
    this.winter = environment === 'christmas';
    const id = `${environment}-${evening ? 'evening' : 'day'}` as AmbienceId;
    this.music.set(id);
    this.ambience.set(id);
  }

  setPaused(paused: boolean): void {
    this.engine.setPaused(paused);
  }

  /** What the feet are on at (x, y, z): ground material, roofs and prop tops, snow in Winter Mode. */
  surfaceAt(x: number, y: number, z: number): StepSurface {
    const w = this.world;
    if (!w) return this.winter ? 'snow' : 'grass'; // the town is not here yet (nothing is walked on)
    if (y > w.ground.sample(x, z) + 0.25) {
      // Up on a roof (Super Jump) or on a bench, crate or vehicle: all have snow on top in winter.
      return this.winter ? 'snow' : 'roof';
    }
    const g = w.surfaces.at(x, z);
    // Winter: everything but the (cleared) road surface is snowy.
    if (this.winter) return g === 'asphalt' ? 'asphalt' : 'snow';
    return g === 'hard' ? 'asphalt' : g;
  }

  /**
   * Per frame. `look`: the camera's facing yaw. `local`: the local character while playing (null on
   * the welcome screen). `abilities`: seconds left of [speed, jump, shield, flame].
   */
  update(
    ear: { x: number; y: number; z: number }, lookYaw: number,
    local: AudioCharacter | null, remotes: (visit: (c: AudioCharacter) => void) => void,
    abilities: readonly number[], down: boolean,
  ): void {
    const e = this.engine;
    e.setListener(ear.x, ear.y, ear.z, lookYaw);
    const live = e.live;
    this.frame++;
    // Time between frames (s), from the page's clock: a pause (hidden tab, lag spike) shows up as a
    // long frame, which the footstep timing treats as a restart, never as steps to catch up.
    const clock = performance.now() / 1000;
    this.dt = this.lastClock === 0 ? 0 : clock - this.lastClock;
    this.lastClock = clock;

    if (local) {
      if (this.local.seen === 0) {
        // First frame in the game: count from here.
        Object.assign(this.local, { jumps: local.character.jumps, landings: local.character.landings });
        this.local.tracker.reset();
      } else if (this.local.seen < this.frame - 1) {
        this.local.tracker.reset(); // we were out of the game for a while
      }
      this.local.seen = this.frame;
      this.character(local, this.local, true, live, abilities[1] > 0);
    }
    remotes((c) => {
      let k = this.remote.get(c.id);
      if (!k) {
        // First seen: start counting from here (nothing that happened before plays now).
        k = { tracker: new StepTracker(), jumps: c.character.jumps, landings: c.character.landings, seen: this.frame };
        this.remote.set(c.id, k);
      }
      k.seen = this.frame;
      const p = c.state.position;
      const near = Math.hypot(p.x - ear.x, p.z - ear.z) < REMOTE_MOVE_RANGE;
      this.character(c, k, false, live && near, false);
    });
    // Forget players that are gone.
    if (this.frame % 60 === 0) for (const [id, k] of this.remote) if (k.seen < this.frame - 60) this.remote.delete(id);

    // A power-up ran out (not a knockout, which ends them all at once).
    let ended = false;
    for (let i = 0; i < this.abilitiesWas.length; i++) {
      const left = abilities[i] ?? 0;
      if (this.abilitiesWas[i] > 0 && left <= 0 && !down) ended = true;
      this.abilitiesWas[i] = down ? 0 : left;
    }
    if (ended && live) e.play('powerup-end', { local: true });

    e.update();
    this.ambience.update();
  }

  /** Footsteps, jumps and landings of one character, from its animation's counters. */
  private character(c: AudioCharacter, k: Counters, local: boolean, play: boolean, superJump: boolean): void {
    const ch = c.character, s = c.state, p = s.position;
    // Footsteps: from the ground distance travelled while standing on something (not in the air, not
    // knocked out). The tracker is fed every frame, even when too far or muted, so it never stores up.
    const step = k.tracker.update(p.x, p.z, !s.airborne && !s.down, this.dt);
    if (step && play) this.footstep(c, step, local);
    if (ch.jumps !== k.jumps) {
      k.jumps = ch.jumps;
      if (play) this.engine.play(superJump || s.vy > 9 ? 'jump-super' : 'jump', { local, at: p });
    }
    if (ch.landings !== k.landings) {
      k.landings = ch.landings;
      if (play && ch.landSpeed > LAND_MIN_SPEED) {
        const snow = this.surfaceAt(p.x, p.y, p.z) === 'snow';
        this.engine.play(snow ? 'land-snow' : 'land', { local, at: p, gain: Math.min(1.2, 0.5 + ch.landSpeed / 12) });
      }
    }
  }

  /**
   * Soundboard (Phase 3.16.6): `count` steps of a species on a surface, walking or sprinting, at the
   * game's own cadence (STEP_TUNING strides at walking and sprinting speed) and mix, as the local player.
   */
  previewSteps(species: SpeciesId, surface: StepSurface, sprint: boolean, count = 8): void {
    const speed = sprint ? 6.5 : 4.2;
    const gap = (sprint ? STEP_TUNING.sprintStride : STEP_TUNING.walkStride) / speed;
    for (let i = 0; i < count; i++) {
      const step: StepEvent = { sprint, foot: i % 2 === 0 ? 1 : 0, speed, weight: 1 };
      this.engine.play(stepId(species, surface), { local: true, delay: i * gap, ...stepMix(species, step, true) });
    }
  }

  /** One footstep: the sound of this species on this surface, from where the feet are. */
  private footstep(c: AudioCharacter, step: StepEvent, local: boolean): void {
    const p = c.state.position;
    const species = c.character.species;
    const surface = this.surfaceAt(p.x, p.y, p.z);
    const ok = this.engine.play(stepId(species, surface), { local, at: p, ...stepMix(species, step, local) });
    if (!ok) return;
    if (local) {
      this.steps[surface]++;
      this.steps.last = surface;
      this.steps.lastSpecies = species;
      this.steps.lastSprint = step.sprint;
      this.steps[species]++;
      if (step.sprint) this.steps.sprint++;
    } else {
      this.steps.remote++;
    }
  }

  // --- Game events -----------------------------------------------------------------------

  /** Our own primary: the axe swing, the Energy Pulse or the Zombie Swipe; or a Flame Blaster puff. */
  swing(blaster: boolean, primary: PrimaryId = 'axe'): void {
    this.engine.play(blaster ? 'flame-puff' : PRIMARY_SOUND[primary], { local: true });
  }

  /** The attack an upgrade added (Echo Pulse, Twin Shot; Phase 3.21.9): the weapon's sound again, softer and higher. */
  extraShot(primary: PrimaryId, follow: (() => { x: number; y: number; z: number } | null) | null): void {
    this.engine.play(PRIMARY_SOUND[primary], { ...(follow ? { follow } : { local: true }), gain: 0.5, rate: 1.25 });
  }

  /** Someone else swung (or puffed a flame); the sound follows them. */
  remoteSwing(follow: () => { x: number; y: number; z: number } | null, blaster: boolean, primary: PrimaryId = 'axe'): void {
    this.engine.play(blaster ? 'flame-puff' : PRIMARY_SOUND[primary], { follow });
  }

  /**
   * A special ability (Phase 3.16), ours (local) or another player's (positional): the Teleport's
   * vanish at `from` and arrival at `to`, or the Zombie Stomp (its landing thump is in the sound).
   */
  special(id: SpecialId, mine: boolean, from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): void {
    if (id === 'teleport') {
      this.engine.play('teleport-out', mine ? { local: true } : { at: from });
      this.engine.play('teleport-in', mine ? { local: true, delay: 0.1 } : { at: to, delay: 0.1 });
    } else {
      this.engine.play('stomp', mine ? { local: true } : { at: from });
    }
  }

  /** A player became a zombie (made for Phase 3.17's Infection; no current mode plays it, kept for reuse): one brief sound, ours or positional. Voices are limited (the sound's own cap). */
  convert(mine: boolean, at: { x: number; y: number; z: number } | null): void {
    if (mine) this.engine.play('convert', { local: true });
    else if (at) this.engine.play('convert', { at });
  }

  /** Our special ability is ready again. */
  specialReady(): void {
    this.engine.play('special-ready', { local: true });
  }

  /** A snowball thrown: ours (at once, never again on the server's echo) or someone else's. */
  toss(at?: { x: number; y: number; z: number }): void {
    this.engine.play('toss', at ? { at } : { local: true });
  }

  /** A snowball's puff where it ended: on a player (`hit`) or anything else. */
  puff(kind: 'hit' | 'impact', x: number, y: number, z: number): void {
    this.engine.play(kind === 'hit' ? 'snow-hit' : 'snow-puff', { at: { x, y, z } });
  }

  /** Snowballs collected at a supply point (ours: the scoop and a chime). */
  refill(mine: boolean, at: { x: number; y: number; z: number } | null): void {
    if (mine) {
      this.engine.play('snow-scoop', { local: true });
      this.engine.play('refilled', { local: true, delay: 0.3 });
    } else if (at) {
      this.engine.play('snow-scoop', { at });
    }
  }

  /** Snowball notices: pockets full (a refill refused), or the last one thrown. */
  inventory(kind: 'full' | 'empty'): void {
    this.engine.play(kind === 'full' ? 'snow-full' : 'snow-empty', { local: true, delay: kind === 'empty' ? 0.25 : 0 });
  }

  /** Someone was tagged (axe, flame or snowball): a cartoon bonk where they stood; a chime if we scored. */
  knockout(at: { x: number; y: number; z: number } | null, victimIsMe: boolean, byMe: boolean): void {
    if (victimIsMe) this.engine.play('ko-bonk', { local: true });
    else if (at) this.engine.play('ko-bonk', { at });
    if (byMe) this.engine.play('ko-score', { local: true, delay: 0.15 });
  }

  respawn(at: { x: number; y: number; z: number } | null, mine: boolean): void {
    if (mine) this.engine.play('respawn', { local: true });
    else if (at) this.engine.play('respawn', { at });
  }

  /** A power-up was collected (by us, or by someone at `at`). Mystery boxes have their own cue. */
  powerup(ability: AbilityKind, was: CollectibleKind | null, mine: boolean, at: { x: number; y: number; z: number } | null): void {
    const id: SoundId = was === 'mystery' ? 'pickup-mystery' : PICKUP[ability];
    if (mine) this.engine.play(id, { local: true });
    else if (at) this.engine.play(id, { at });
  }

  /** Mystery crates (Phase 3.21.11), at the crate: it appears, someone opens it, it springs open (`mine`: for us). */
  crate(kind: 'appear' | 'rattle' | 'open', at: { x: number; y: number; z: number }, mine = false): void {
    this.engine.play(`crate-${kind}`, mine ? { local: true } : { at });
  }

  /** Snowman timeline events (Phase 3.9.5), at the snowman. */
  snowman(kind: SnowmanSound, x: number, y: number, z: number, variant?: number): void {
    this.engine.play(SNOWMAN_SOUNDS[kind], { at: { x, y, z }, variant });
  }

  /**
   * Round cues (Phase 3.15), heard by the player only: the countdown's 3-2-1 and GO, the final-time
   * warnings (30 s and 10 s left), the end of the round, and a win (alone or shared first place).
   */
  round(cue: RoundCue, flavor?: RoundFlavor): void {
    let c = ROUND_CUES[cue];
    // Phase 3.18: a win sounds like the winning faction (the Free-for-All fanfare stays the default); a draw has its own tune.
    if (cue === 'victory' && (flavor === 'alien' || flavor === 'zombie')) c = { id: flavor === 'alien' ? 'win-alien' : 'win-zombie', delay: 0.5 };
    else if (cue === 'shared' && flavor === 'draw') c = { id: 'win-draw', delay: 0.5 };
    this.engine.play(c.id, { local: true, variant: c.variant, delay: c.delay });
  }

  /**
   * Disconnected from the server: sounds that follow remote players stop and their counters are
   * forgotten (a reconnect starts clean). Music and ambience are untouched (never doubled).
   */
  disconnected(): void {
    this.engine.stopFollowing();
    this.remote.clear();
  }

  describe(): Record<string, unknown> {
    return {
      engine: this.engine.describe(),
      sounds: Object.keys(SOUNDS).length,
      music: this.music.describe(),
      ambience: this.ambience.describe(),
      steps: { ...this.steps },
      remotesTracked: this.remote.size,
      played: Object.fromEntries(this.engine.played),
      recent: this.engine.recent.slice(-20),
    };
  }
}

export type SnowmanSound = 'wobble' | 'crack' | 'land' | 'slump' | 'rebuild' | 'rebuilt';

const SNOWMAN_SOUNDS: Record<SnowmanSound, SoundId> = {
  wobble: 'snowman-wobble',
  crack: 'snowman-crack',
  land: 'snowman-land',
  slump: 'snowman-slump',
  rebuild: 'snowman-rebuild',
  rebuilt: 'snowman-rebuilt',
};

export type RoundCue = 'tick' | 'go' | 'warning-30' | 'warning-10' | 'end' | 'victory' | 'shared' | 'award';
/** Which tune a `victory` or `shared` cue plays (Phase 3.18): the faction's own, the Free-for-All fanfare, or the draw's. */
export type RoundFlavor = 'alien' | 'zombie' | 'ffa' | 'draw';

const ROUND_CUES: Record<RoundCue, { id: SoundId; variant?: number; delay?: number }> = {
  tick: { id: 'round-tick' },
  go: { id: 'round-go' },
  'warning-30': { id: 'round-warning', variant: 0 },
  'warning-10': { id: 'round-warning', variant: 1 },
  end: { id: 'round-end' },
  victory: { id: 'round-victory', delay: 0.9 },
  shared: { id: 'round-shared', delay: 0.9 },
  award: { id: 'award-reveal' },
};
