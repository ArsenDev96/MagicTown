import type { AmbienceId } from '../audio/Ambience';
import type { GameAudio } from '../audio/GameAudio';
import { TRACK_NAMES, type TrackId } from '../audio/Music';
import { STEP_SPECIES, STEP_SURFACES } from '../audio/footstepSounds';
import { SOUNDS, type SoundId } from '../audio/sounds';

/**
 * Audio review panel (Phase 3.11), only with `?soundboard` in the address: every sound effect,
 * each music track and each ambience preset, to listen to them one by one. Loaded on demand, so
 * it costs normal players nothing. Picking a track or preset here overrides the look's choice
 * until the look changes again.
 */
export function openSoundBoard(audio: GameAudio): void {
  const el = document.createElement('div');
  el.className = 'hud soundboard';
  el.innerHTML = '<div class="sb-head"><b>Aliens vs. Zombies · Soundboard</b> <span class="muted">(click the game once to enable audio)</span></div>';
  const section = (title: string) => {
    const h = document.createElement('div');
    h.className = 'sb-section';
    h.textContent = title;
    const wrap = document.createElement('div');
    wrap.className = 'sb-grid';
    el.append(h, wrap);
    return wrap;
  };
  const button = (wrap: HTMLElement, label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => {
      fn();
      b.blur();
    });
    wrap.append(b);
  };
  const tracks = section('Music');
  for (const id of Object.keys(TRACK_NAMES) as TrackId[]) button(tracks, TRACK_NAMES[id], () => audio.music.set(id));
  const amb = section('Ambience');
  for (const id of ['classic-day', 'classic-evening', 'christmas-day', 'christmas-evening'] as AmbienceId[]) button(amb, id, () => audio.ambience.set(id));
  // Movement (Phase 3.16.6): eight steps at the game's walking or sprinting cadence, per species and
  // surface, to compare them quickly (and the surfaces against each other) without starting a round.
  const move = section('Movement: eight steps at walking / sprinting cadence, as the local player');
  for (const species of STEP_SPECIES) {
    for (const sprint of [false, true]) {
      for (const surface of STEP_SURFACES) {
        button(move, `${species} ${sprint ? 'sprint' : 'walk'} · ${surface}`, () => audio.previewSteps(species, surface, sprint));
      }
    }
  }
  const fx = section('Sound effects (every click plays another variant)');
  for (const id of Object.keys(SOUNDS) as SoundId[]) button(fx, id, () => audio.engine.play(id, { local: true }));
  document.getElementById('app')!.append(el);
}
