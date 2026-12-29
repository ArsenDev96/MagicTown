import type { SoundId } from './sounds';

/**
 * When each sound is prepared (Phase 3.18.2B). Sounds are synthesized procedurally (nothing is downloaded): a short
 * recipe builds a small Web Audio graph on the main thread (about 2 ms each) and the browser's audio thread renders it.
 * Rendering all 59 at once right after loading kept the queue busy; now they are made in the order the game needs them,
 * one job at a time with a pause between jobs, and a sound that is needed earlier than planned jumps the queue.
 *
 *  0  needed right now (a play() found no buffer): promoted to the front, whatever its planned tier
 *  1  essential: footsteps of both species on every surface, jump and landing, the axe swing, the countdown, the core
 *     species abilities (Energy Pulse and Survival's other weapons, Zombie Swipe, Teleport, Stomp), the special-ready chime and the zombie-conversion sound (kept, unused by the current modes).
 *     Prepared as soon as the welcome screen is usable; the round start waits for them (briefly) so the countdown is heard.
 *  2  common gameplay: snowballs, snow supplies, knockouts, power-ups, flames, snowmen, the ambient one-shots. Prepared
 *     once the town is ready.
 *  3  rare, and the victory sounds: the end-of-round sequence, win jingles and award reveal. Prepared when idle after the
 *     round has begun, or immediately if the results come early.
 */
export type SoundTier = 0 | 1 | 2 | 3;

const ESSENTIAL = new Set<string>([
  'jump', 'land', 'land-snow', 'swing', 'round-tick', 'round-go', 'round-warning',
  'pulse', 'plasma', 'arc', 'swipe', 'teleport-out', 'teleport-in', 'stomp', 'special-ready', 'convert',
]);

const RARE = new Set<string>([
  'round-end', 'round-victory', 'round-shared', 'win-alien', 'win-zombie', 'win-draw', 'award-reveal',
]);

/** The planned tier of a sound (1–3). */
export function soundTier(id: SoundId): Exclude<SoundTier, 0> {
  if (id.startsWith('step-') || ESSENTIAL.has(id)) return 1;
  if (RARE.has(id)) return 3;
  return 2;
}
