import type { AudioSettingsStore } from '../audio/audioSettings';
import { DEAD_ZONE_RANGE, LOOK_SENSITIVITY_RANGE, type TouchMode, type TouchSettingsStore } from '../controls/touchSettings';
import type { DeviceInfo } from '../core/device';
import { QUALITY_MODES, type QualityMode } from '../core/quality';
import { AudioSettingsPanel } from './AudioSettingsPanel';
import type { DisplayUi } from './DisplayUi';
import { keyLabel, validMapKey, type MiniMapSettingsStore } from './minimap/miniMapSettings';

export interface SettingsSheetHooks {
  /** The graphics choice now and a short description of what Auto picked. */
  quality: () => { mode: QualityMode; detail: string };
  setQuality: (mode: QualityMode) => void;
  fps: () => boolean;
  toggleFps: () => void;
}

/**
 * Settings (Phase 3.16.2): one screen for graphics, the town's look, controls, display and audio,
 * opened from the welcome screen, the lobby and the pause menu. A centred card on large screens, a
 * full-height sheet on phones; every control is a large touch target and nothing depends on hover.
 * It changes the same settings as the HUD's settings bar and the pause menu's buttons.
 */
export class SettingsSheet {
  readonly root = document.createElement('div');
  onClose: (() => void) | null = null;
  private readonly qualityButtons = new Map<QualityMode, HTMLButtonElement>();
  private readonly touchButtons = new Map<TouchMode, HTMLButtonElement>();
  private readonly qualityNote = document.createElement('p');
  private readonly fpsBox: HTMLInputElement;

  constructor(
    parent: HTMLElement,
    private readonly hooks: SettingsSheetHooks,
    touch: TouchSettingsStore,
    audio: AudioSettingsStore,
    device: DeviceInfo,
    display: DisplayUi,
    minimap?: MiniMapSettingsStore,
  ) {
    const root = this.root;
    root.id = 'settings';
    root.className = 'settings-sheet';
    root.hidden = true;
    root.innerHTML = `
      <section class="st-card" role="dialog" aria-modal="true" aria-labelledby="st-title">
        <header class="st-head">
          <h2 id="st-title" class="st-title"><span aria-hidden="true">⚙</span> Settings</h2>
          <button type="button" class="st-close" id="st-close" aria-label="Close settings">✕</button>
        </header>
        <div class="st-body">
          <section class="st-sec" aria-labelledby="st-gfx">
            <h3 id="st-gfx">Graphics</h3>
            <div class="st-seg" id="st-quality" role="radiogroup" aria-labelledby="st-gfx"></div>
          </section>
          <section class="st-sec" aria-labelledby="st-look">
            <h3 id="st-look">Town look <small>(only on this device)</small></h3>
            <div class="st-row">
              <button type="button" id="st-winter" class="cz-btn winter-btn" aria-pressed="true"><span aria-hidden="true">❄</span> Winter Mode: <b class="toggle-state">On</b></button>
              <button type="button" id="st-evening" class="cz-btn evening-btn" aria-pressed="false"><span aria-hidden="true">🌙</span> Evening Mode: <b class="toggle-state">Off</b></button>
            </div>
          </section>
          <section class="st-sec" aria-labelledby="st-ctl">
            <h3 id="st-ctl">Touch controls</h3>
            <div class="st-seg" id="st-touch" role="radiogroup" aria-labelledby="st-ctl"></div>
            <label class="st-slider"><span>Camera sensitivity</span><input type="range" id="st-sens" step="0.05" /><output id="st-sens-v"></output></label>
            <label class="st-slider"><span>Joystick dead zone</span><input type="range" id="st-dead" step="0.01" /><output id="st-dead-v"></output></label>
            <p class="st-note">Left side of the screen: move. Right side: drag to turn the camera. Buttons on the right: attack, special, jump, sprint and interact.</p>
          </section>
          <section class="st-sec" aria-labelledby="st-map">
            <h3 id="st-map">Mini-map</h3>
            <div class="st-row">
              <label class="st-check"><input type="checkbox" id="st-minimap" /> Show the mini-map</label>
              <button type="button" id="st-mapkey" class="cz-btn" title="Choose the key that opens the full map">Full map key: <b id="st-mapkey-v">N</b></button>
            </div>
            <p class="st-note" id="st-mapnote">Tap or click the mini-map (or press its key) for the full town map. Opponents only show for 3 seconds where they attacked.</p>
          </section>
          <section class="st-sec" aria-labelledby="st-disp">
            <h3 id="st-disp">Display</h3>
            <div class="st-row">
              <label class="st-check"><input type="checkbox" id="st-fps" /> FPS counter</label>
            </div>
          </section>
          <section class="st-sec st-audio" aria-label="Audio"><div id="st-audio"></div></section>
        </div>
      </section>`;
    parent.append(root);

    const seg = <T extends string>(box: HTMLElement, items: { value: T; label: string }[], map: Map<T, HTMLButtonElement>, pick: (v: T) => void) => {
      for (const { value, label } of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'st-seg-btn';
        b.dataset.value = value;
        b.setAttribute('role', 'radio');
        b.textContent = label;
        b.addEventListener('click', () => pick(value));
        box.append(b);
        map.set(value, b);
      }
    };
    seg(root.querySelector('#st-quality')!, QUALITY_MODES, this.qualityButtons, (m) => {
      hooks.setQuality(m);
      this.refresh();
    });
    this.qualityNote.className = 'st-note';
    root.querySelector('#st-quality')!.after(this.qualityNote);
    seg(root.querySelector('#st-touch')!, [
      { value: 'auto' as TouchMode, label: 'Auto' },
      { value: 'on' as TouchMode, label: 'Always on' },
      { value: 'off' as TouchMode, label: 'Off' },
    ], this.touchButtons, (mode) => touch.update({ mode }));

    const slider = (id: string, [lo, hi]: readonly [number, number], key: 'lookSensitivity' | 'deadZone', fmt: (v: number) => string) => {
      const input = root.querySelector<HTMLInputElement>(`#${id}`)!;
      const out = root.querySelector<HTMLOutputElement>(`#${id}-v`)!;
      input.min = String(lo);
      input.max = String(hi);
      input.addEventListener('input', () => touch.update({ [key]: Number(input.value) }));
      touch.subscribe((s) => {
        if (document.activeElement !== input) input.value = String(s[key]);
        out.textContent = fmt(s[key]);
        input.style.setProperty('--fill', `${((s[key] - lo) / (hi - lo)) * 100}%`);
      });
    };
    slider('st-sens', LOOK_SENSITIVITY_RANGE, 'lookSensitivity', (v) => `${v.toFixed(2)}×`);
    slider('st-dead', DEAD_ZONE_RANGE, 'deadZone', (v) => `${Math.round(v * 100)}%`);
    touch.subscribe((s) => {
      for (const [m, b] of this.touchButtons) b.setAttribute('aria-checked', String(m === s.mode));
    });

    this.fpsBox = root.querySelector<HTMLInputElement>('#st-fps')!;
    this.fpsBox.addEventListener('change', () => {
      hooks.toggleFps();
      this.fpsBox.checked = hooks.fps();
    });
    // Fullscreen is optional: a toggle only where the browser has it (not on iPhone Safari), and
    // nothing at all where it doesn't (Phase 3.16.4: no install suggestions).
    const row = root.querySelector('#st-disp + .st-row')!;
    if (device.fullscreen) {
      const fs = document.createElement('button');
      fs.type = 'button';
      fs.id = 'st-fullscreen';
      fs.className = 'cz-btn fs-btn';
      fs.innerHTML = '<span class="fs-ico" aria-hidden="true"></span><span class="fs-label"> Fullscreen</span>';
      row.prepend(fs);
      display.bindButton(fs);
    }
    if (minimap) this.bindMiniMap(minimap);
    else root.querySelector('#st-map')!.closest('section')!.remove();
    const panel = new AudioSettingsPanel(root.querySelector('#st-audio')!, null, audio);
    panel.setOpen(true);

    root.querySelector('#st-close')!.addEventListener('click', () => this.close());
    // A tap outside the card closes it; Esc too.
    root.addEventListener('pointerdown', (e) => {
      if (e.target === root) this.close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.visible) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    }, true);
  }

  /** The mini-map's two settings (Phase 3.16.7): shown or hidden, and the key of the full map (the next key pressed). */
  private bindMiniMap(store: MiniMapSettingsStore): void {
    const box = this.root.querySelector<HTMLInputElement>('#st-minimap')!;
    const btn = this.root.querySelector<HTMLButtonElement>('#st-mapkey')!;
    const val = this.root.querySelector<HTMLElement>('#st-mapkey-v')!;
    const note = this.root.querySelector<HTMLElement>('#st-mapnote')!;
    const base = note.textContent ?? '';
    let waiting = false;
    const stop = () => {
      waiting = false;
      btn.classList.remove('waiting');
      val.textContent = keyLabel(store.settings.key);
    };
    store.subscribe((s) => {
      box.checked = s.shown;
      if (!waiting) val.textContent = keyLabel(s.key);
    });
    box.addEventListener('change', () => store.update({ shown: box.checked }));
    btn.addEventListener('click', () => {
      waiting = true;
      btn.classList.add('waiting');
      val.textContent = 'press a key…';
      note.textContent = 'Press a letter or number key that the game does not use. Esc cancels.';
    });
    document.addEventListener('keydown', (e) => {
      if (!waiting) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') note.textContent = base;
      else if (validMapKey(e.code)) {
        store.update({ key: e.code });
        note.textContent = base;
      } else {
        note.textContent = `${keyLabel(e.code)} is already used by the game. Pick another key.`;
        return;
      }
      stop();
    }, true);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.refresh();
    this.root.hidden = false;
    (this.root.querySelector('#st-close') as HTMLButtonElement).focus({ preventScroll: true });
  }

  close(): void {
    if (!this.visible) return;
    this.root.hidden = true;
    this.onClose?.();
  }

  /** Shows the current graphics choice (also while open: Auto may change what it picked). */
  refresh(): void {
    const q = this.hooks.quality();
    for (const [m, b] of this.qualityButtons) b.setAttribute('aria-checked', String(m === q.mode));
    this.qualityNote.textContent = q.detail;
    this.fpsBox.checked = this.hooks.fps();
  }
}
