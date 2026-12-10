/**
 * Mini-map settings (Phase 3.16.7), saved on this device: whether the compact map shows, and the key
 * that opens the full map on a keyboard. Shared by the Settings screen and the map itself.
 */
export interface MiniMapSettings {
  /** The compact mini-map is shown during the game (the full map still opens with its key). */
  shown: boolean;
  /** `KeyboardEvent.code` of the key that opens and closes the full map. */
  key: string;
}

export const MINIMAP_DEFAULT_KEY = 'KeyN';
export const MINIMAP_DEFAULTS: MiniMapSettings = { shown: true, key: MINIMAP_DEFAULT_KEY };

/** Keys the game already uses (or the browser reserves): never offered for the map. */
export const RESERVED_KEYS: readonly string[] = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'Escape', 'Enter',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight',
  'KeyQ', 'KeyE', 'KeyC', 'KeyF', 'KeyH', 'KeyM',
];

/** A key code that may open the map: a letter or digit key not already used. */
export function validMapKey(code: unknown): code is string {
  return typeof code === 'string' && /^(Key[A-Z]|Digit[0-9])$/.test(code) && !RESERVED_KEYS.includes(code);
}

/** A short label for a key code ("KeyN" → "N"). */
export function keyLabel(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '');
}

const KEY = 'avz.minimap.v1';

export function sanitizeMiniMapSettings(raw: unknown): MiniMapSettings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return { shown: typeof r.shown === 'boolean' ? r.shown : MINIMAP_DEFAULTS.shown, key: validMapKey(r.key) ? r.key : MINIMAP_DEFAULT_KEY };
}

export class MiniMapSettingsStore {
  settings: MiniMapSettings;
  private readonly listeners: ((s: MiniMapSettings) => void)[] = [];

  constructor() {
    let saved: unknown = null;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch { /* storage disabled or broken: defaults */ }
    this.settings = sanitizeMiniMapSettings(saved);
  }

  update(patch: Partial<MiniMapSettings>): void {
    this.settings = sanitizeMiniMapSettings({ ...this.settings, ...patch });
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch { /* not remembered */ }
    for (const l of this.listeners) l(this.settings);
  }

  subscribe(fn: (s: MiniMapSettings) => void): void {
    this.listeners.push(fn);
    fn(this.settings);
  }
}
