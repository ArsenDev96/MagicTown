/**
 * Audio settings (Phase 3.11): four volumes and a mute switch, saved on this computer
 * (localStorage) and applied at once. One store is shared by every settings panel and the HUD's
 * mute button, so they always show the same values.
 */

export interface AudioSettings {
  /** 0..1 each. */
  master: number;
  sfx: number;
  music: number;
  ambience: number;
  muted: boolean;
}

export type AudioChannel = 'master' | 'sfx' | 'music' | 'ambience';

export const AUDIO_CHANNELS: readonly { id: AudioChannel; label: string }[] = [
  { id: 'master', label: 'Master volume' },
  { id: 'sfx', label: 'Sound effects' },
  { id: 'music', label: 'Music' },
  { id: 'ambience', label: 'Ambience' },
];

export const AUDIO_DEFAULTS: Readonly<AudioSettings> = { master: 0.8, sfx: 0.75, music: 0.3, ambience: 0.4, muted: false };

const KEY = 'koreez-town.audio';

const unit = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 100) / 100)) : fallback;

/** Reads saved settings; anything missing or invalid falls back to the default. */
export function loadAudioSettings(): AudioSettings {
  let raw: Partial<Record<keyof AudioSettings, unknown>> = {};
  try {
    const s = localStorage.getItem(KEY);
    if (s) raw = JSON.parse(s) ?? {};
  } catch { /* storage disabled or corrupt: defaults */ }
  const d = AUDIO_DEFAULTS;
  return {
    master: unit(raw.master, d.master),
    sfx: unit(raw.sfx, d.sfx),
    music: unit(raw.music, d.music),
    ambience: unit(raw.ambience, d.ambience),
    muted: typeof raw.muted === 'boolean' ? raw.muted : d.muted,
  };
}

export class AudioSettingsStore {
  private value: AudioSettings = loadAudioSettings();
  private readonly listeners: ((s: Readonly<AudioSettings>) => void)[] = [];

  get settings(): Readonly<AudioSettings> {
    return this.value;
  }

  /** Calls `fn` now and after every change. */
  subscribe(fn: (s: Readonly<AudioSettings>) => void): void {
    this.listeners.push(fn);
    fn(this.value);
  }

  setVolume(channel: AudioChannel, v: number): void {
    this.update({ [channel]: unit(v, this.value[channel]) });
  }

  setMuted(muted: boolean): void {
    this.update({ muted });
  }

  toggleMuted(): void {
    this.setMuted(!this.value.muted);
  }

  restoreDefaults(): void {
    this.update({ ...AUDIO_DEFAULTS });
  }

  private update(patch: Partial<AudioSettings>): void {
    this.value = { ...this.value, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch { /* storage disabled: this page only */ }
    for (const fn of this.listeners) fn(this.value);
  }
}
