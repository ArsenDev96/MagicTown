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
import { SOUNDS, type SoundId, type StepSurface } from './sounds';

/** The sound of each primary ability (Phase 3.16). */
const PRIMARY_SOUND: Record<PrimaryId, SoundId> = { axe: 'swing', 'energy-pulse': 'pulse', 'zombie-swipe': 'swipe' };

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
/** Landings softer than this (m/s down) make no sound (stepping off a kerb). */
const LAND_MIN_SPEED = 2.2;

const PICKUP: Record<AbilityKind, SoundId> = {
  speed: 'pickup-speed',
  jump: 'pickup-jump',
  shield: 'pickup-shield',
  flame: 'flame-get',
};

const STEP: Record<StepSurface, SoundId> = {
  asphalt: 'step-asphalt',
  grass: 'step-grass',
  gravel: 'step-gravel',
  snow: 'step-snow',
  roof: 'step-roof',
};

interface Counters {
  steps: number;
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
  private readonly local: Counters = { steps: 0, jumps: 0, landings: 0, seen: 0 };
  private readonly remote = new Map<number, Counters>();
  private readonly abilitiesWas = [0, 0, 0, 0];
  private frame = 0;
  /** Footsteps played (local by surface, remote in total) and the last surface (tests). */
  readonly steps: Record<StepSurface | 'remote', number> & { last: StepSurface | '' } = {
    asphalt: 0, grass: 0, gravel: 0, snow: 0, roof: 0, remote: 0, last: '',
  };

  constructor(
    store: AudioSettingsStore,
    private readonly world: { surfaces: SurfaceMap; ground: Heightfield; collision: CollisionWorld },
  ) {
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

  /** Renders every effect in the background (footsteps first); call once the game is loaded. */
  prepare(): void {
    void this.engine.prepareAll(['step-asphalt', 'step-grass', 'step-snow', 'step-roof', 'step-gravel', 'jump', 'land', 'land-snow', 'swing', 'toss', 'snow-puff', 'round-tick', 'round-go', 'pulse', 'swipe', 'teleport-out', 'teleport-in', 'stomp']);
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

    if (local) {
      if (this.local.seen === 0) {
        // First frame in the game: count from here.
        Object.assign(this.local, { steps: local.character.steps, jumps: local.character.jumps, landings: local.character.landings });
      }
      this.local.seen = this.frame;
      this.character(local, this.local, true, live, abilities[1] > 0);
    }
    remotes((c) => {
      let k = this.remote.get(c.id);
      if (!k) {
        // First seen: start counting from here (nothing that happened before plays now).
        k = { steps: c.character.steps, jumps: c.character.jumps, landings: c.character.landings, seen: this.frame };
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
    if (ch.steps !== k.steps) {
      k.steps = ch.steps;
      if (play) {
        const surface = this.surfaceAt(p.x, p.y, p.z);
        const speed = Math.hypot(s.velocity.x, s.velocity.z);
        const sprint = speed > 5.2;
        const ok = this.engine.play(STEP[surface], {
          local, at: p, gain: sprint ? 1.25 : speed < 2.5 ? 0.7 : 1, rate: sprint ? 1.08 : 1,
        });
        if (ok) {
          if (local) {
            this.steps[surface]++;
            this.steps.last = surface;
          } else {
            this.steps.remote++;
          }
        }
      }
    }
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

  // --- Game events -----------------------------------------------------------------------

  /** Our own primary: the axe swing, the Energy Pulse or the Zombie Swipe; or a Flame Blaster puff. */
  swing(blaster: boolean, primary: PrimaryId = 'axe'): void {
    this.engine.play(blaster ? 'flame-puff' : PRIMARY_SOUND[primary], { local: true });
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

  /** Snowman timeline events (Phase 3.9.5), at the snowman. */
  snowman(kind: SnowmanSound, x: number, y: number, z: number, variant?: number): void {
    this.engine.play(SNOWMAN_SOUNDS[kind], { at: { x, y, z }, variant });
  }

  /**
   * Round cues (Phase 3.15), heard by the player only: the countdown's 3-2-1 and GO, the final-time
   * warnings (30 s and 10 s left), the end of the round, and a win (alone or shared first place).
   */
  round(cue: RoundCue): void {
    const c = ROUND_CUES[cue];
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

export type RoundCue = 'tick' | 'go' | 'warning-30' | 'warning-10' | 'end' | 'victory' | 'shared';

const ROUND_CUES: Record<RoundCue, { id: SoundId; variant?: number; delay?: number }> = {
  tick: { id: 'round-tick' },
  go: { id: 'round-go' },
  'warning-30': { id: 'round-warning', variant: 0 },
  'warning-10': { id: 'round-warning', variant: 1 },
  end: { id: 'round-end' },
  victory: { id: 'round-victory', delay: 0.9 },
  shared: { id: 'round-shared', delay: 0.9 },
};
