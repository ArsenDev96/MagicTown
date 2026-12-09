/**
 * Touch control settings (Phase 3.16.2), saved on this device: when the on-screen controls show,
 * how fast dragging turns the camera, and the joystick's dead zone. Shared by the settings screen
 * and the touch controls; listeners hear every change.
 */
export type TouchMode = 'auto' | 'on' | 'off';

export interface TouchSettings {
  /** auto: on phones and tablets, and on any device after a touch; on: always; off: never. */
  mode: TouchMode;
  /** Camera drag speed factor (0.4–2.5, 1 = default). */
  lookSensitivity: number;
  /** Joystick dead zone as a fraction of its radius (0.04–0.35). */
  deadZone: number;
}

export const TOUCH_DEFAULTS: TouchSettings = { mode: 'auto', lookSensitivity: 1, deadZone: 0.14 };
export const LOOK_SENSITIVITY_RANGE = [0.4, 2.5] as const;
export const DEAD_ZONE_RANGE = [0.04, 0.35] as const;

const KEY = 'avz.touch.v1';
const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

export function sanitizeTouchSettings(raw: unknown): TouchSettings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    mode: r.mode === 'on' || r.mode === 'off' || r.mode === 'auto' ? r.mode : TOUCH_DEFAULTS.mode,
    lookSensitivity: clamp(num(r.lookSensitivity, TOUCH_DEFAULTS.lookSensitivity), LOOK_SENSITIVITY_RANGE),
    deadZone: clamp(num(r.deadZone, TOUCH_DEFAULTS.deadZone), DEAD_ZONE_RANGE),
  };
}

export class TouchSettingsStore {
  settings: TouchSettings;
  private readonly listeners: ((s: TouchSettings) => void)[] = [];

  constructor() {
    let saved: unknown = null;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch { /* storage disabled or broken: defaults */ }
    this.settings = sanitizeTouchSettings(saved);
  }

  update(patch: Partial<TouchSettings>): void {
    this.settings = sanitizeTouchSettings({ ...this.settings, ...patch });
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch { /* not remembered */ }
    for (const l of this.listeners) l(this.settings);
  }

  subscribe(fn: (s: TouchSettings) => void): void {
    this.listeners.push(fn);
    fn(this.settings);
  }
}
