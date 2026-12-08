import { AUDIO_CHANNELS, type AudioSettingsStore } from '../audio/audioSettings';

/**
 * Audio settings (Phase 3.11): four volume sliders, Mute all and Restore defaults. Built into
 * a container, opened and closed by a toggle button; several panels (welcome screen, pause menu)
 * share one store and always show the same values. Changes apply at once and are saved.
 */
export class AudioSettingsPanel {
  private readonly sliders = new Map<string, { input: HTMLInputElement; value: HTMLElement }>();
  private readonly mute: HTMLInputElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly toggle: HTMLButtonElement | null,
    store: AudioSettingsStore,
  ) {
    root.classList.add('audio-panel');
    const title = document.createElement('div');
    title.className = 'audio-title';
    title.textContent = 'Audio settings';
    root.append(title);

    for (const { id, label } of AUDIO_CHANNELS) {
      const row = document.createElement('label');
      row.className = 'audio-row';
      const name = document.createElement('span');
      name.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '1';
      input.dataset.channel = id;
      input.setAttribute('aria-label', label);
      const value = document.createElement('output');
      value.className = 'audio-value';
      input.addEventListener('input', () => store.setVolume(id, Number(input.value) / 100));
      input.addEventListener('change', () => input.blur()); // arrow keys go back to the game
      row.append(name, input, value);
      root.append(row);
      this.sliders.set(id, { input, value });
    }

    const foot = document.createElement('div');
    foot.className = 'audio-foot';
    const muteLabel = document.createElement('label');
    muteLabel.className = 'audio-mute';
    this.mute = document.createElement('input');
    this.mute.type = 'checkbox';
    this.mute.dataset.role = 'mute';
    this.mute.addEventListener('change', () => {
      store.setMuted(this.mute.checked);
      this.mute.blur();
    });
    muteLabel.append(this.mute, ' Mute all');
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'cz-btn audio-reset';
    reset.dataset.role = 'defaults';
    reset.textContent = 'Restore defaults';
    reset.addEventListener('click', () => {
      store.restoreDefaults();
      reset.blur();
    });
    foot.append(muteLabel, reset);
    root.append(foot);

    store.subscribe((s) => {
      for (const { id } of AUDIO_CHANNELS) {
        const el = this.sliders.get(id)!;
        const pct = Math.round(s[id] * 100);
        if (el.input.value !== String(pct)) el.input.value = String(pct);
        el.value.textContent = `${pct}%`;
        el.input.style.setProperty('--fill', `${pct}%`);
      }
      this.mute.checked = s.muted;
      root.classList.toggle('muted', s.muted);
    });

    toggle?.addEventListener('click', () => {
      this.setOpen(!this.open);
      toggle.blur();
    });
    this.setOpen(false);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  setOpen(open: boolean): void {
    this.root.hidden = !open;
    this.toggle?.setAttribute('aria-expanded', String(open));
  }
}

/** The compact mute button in the HUD (and the M key): shows 🔊 / 🔇. */
export function bindMuteButton(button: HTMLButtonElement, store: AudioSettingsStore): void {
  button.addEventListener('click', () => {
    store.toggleMuted();
    button.blur();
  });
  store.subscribe((s) => {
    button.textContent = s.muted ? '🔇' : '🔊';
    button.setAttribute('aria-pressed', String(s.muted));
    button.title = s.muted ? 'Sound is off: click or press M to turn it on' : 'Mute all sounds (M)';
  });
}
