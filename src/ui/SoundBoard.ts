import type { AmbienceId } from '../audio/Ambience';
import type { GameAudio } from '../audio/GameAudio';
import { TRACK_NAMES, type TrackId } from '../audio/Music';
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
  const fx = section('Sound effects (every click plays another variant)');
  for (const id of Object.keys(SOUNDS) as SoundId[]) button(fx, id, () => audio.engine.play(id, { local: true }));
  document.getElementById('app')!.append(el);
}
