import type { MoveIntent } from '../character/PlayerController';
import type { DeviceInfo } from '../core/device';
import { KeyboardInput } from './KeyboardInput';
import { MouseInput } from './MouseInput';
import { TouchControls, type TouchAction } from './TouchControls';
import type { TouchSettingsStore } from './touchSettings';

/** Gameplay actions any input can trigger (Phase 3.16.2). */
export type GameAction = 'primary' | 'special' | 'jump' | 'interact' | 'pause' | 'customize';

/** Keyboard keys for the actions (unchanged since the phases that added them). */
// E (refill) and C (customize) stay bound directly in main.ts: on desktop E keeps its old meaning.
const KEYS: Partial<Record<GameAction, string>> = { jump: 'Space', special: 'KeyQ' };

/**
 * One input layer for desktop and touch (Phase 3.16.2). The keyboard, the mouse and the on-screen
 * touch controls all end in the same places:
 *
 * - movement: `moveIntent()`, the keyboard's keys and the joystick added together (length ≤ 1, so a
 *   diagonal is never faster), for the one PlayerController;
 * - camera: `look()`, mouse movement and touch drags, for ThirdPersonCamera.rotate;
 * - actions: `on(action, handler)`, one handler per action whatever pressed it (left click or the
 *   primary button, Q or the special button, Space or the jump button, the interaction button; E and C stay bound in main.ts).
 *
 * The touch controls show on phones and tablets from the start; on other touch devices (a laptop
 * with a touchscreen) after the first touch, and they go away again when a real mouse is used.
 * The keyboard always works, also together with the touch controls. The setting (Auto / On / Off)
 * can override this.
 */
export class InputManager {
  readonly keyboard = new KeyboardInput();
  readonly mouse: MouseInput;
  readonly touch: TouchControls;
  /** The touch controls are the current way of playing (whether or not they are on screen now). */
  touchUi = false;
  /** Called when `touchUi` changes. */
  onTouchUiChange: ((on: boolean) => void) | null = null;
  private readonly handlers = new Map<GameAction, () => void>();
  private readonly intent: MoveIntent = { x: 0, y: 0, sprint: false };
  private readonly lookOut = { dx: 0, dy: 0, wheel: 0 };
  /** What the last pointer was (Auto mode follows it on devices with both). */
  private lastPointer: 'touch' | 'mouse' | null = null;

  constructor(
    app: HTMLElement,
    private readonly device: DeviceInfo,
    private readonly settings: TouchSettingsStore,
  ) {
    this.mouse = new MouseInput(app);
    this.touch = new TouchControls(app);
    for (const [action, code] of Object.entries(KEYS) as [GameAction, string][]) {
      this.keyboard.onPress(code, () => this.handlers.get(action)?.());
    }
    this.mouse.onClick = () => this.handlers.get('primary')?.();
    this.touch.onAction = (a: TouchAction) => {
      if (a === 'sprint' || a === 'scoreboard') return; // held states, read every frame
      this.handlers.get(a)?.();
    };
    // Which pointer the player uses: a touch shows the touch controls (Auto); moving a real mouse
    // hides them again on devices that have one.
    window.addEventListener('pointerdown', (e) => this.notePointer(e.pointerType), { capture: true, passive: true });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) this.notePointer('mouse');
    }, { capture: true, passive: true });
    settings.subscribe((s) => {
      this.touch.deadZone = s.deadZone;
      this.touch.sensitivity = s.lookSensitivity;
      this.refreshTouchUi();
    });
  }

  /** The handler for an action (replaces an earlier one). */
  on(action: GameAction, handler: () => void): void {
    this.handlers.set(action, handler);
  }

  /** Runs an action as if its key or button were pressed (tests). */
  trigger(action: GameAction): void {
    this.handlers.get(action)?.();
  }

  private notePointer(type: string): void {
    const kind = type === 'touch' ? 'touch' : type === 'mouse' ? 'mouse' : null;
    if (!kind || kind === this.lastPointer) return;
    this.lastPointer = kind;
    this.refreshTouchUi();
  }

  private refreshTouchUi(): void {
    const mode = this.settings.settings.mode;
    const on =
      mode === 'on' ? true
        : mode === 'off' ? false
          : this.lastPointer === 'touch' ? true
            : this.lastPointer === 'mouse' ? !this.device.fine && this.device.touch
              : this.device.handheld;
    if (on === this.touchUi) return;
    this.touchUi = on;
    // Touch presses on the game go to the touch controls, not to mouse-style drag and tap.
    this.mouse.ignoreTouch = on;
    if (!on) this.touch.setActive(false);
    this.onTouchUiChange?.(on);
  }

  /** Movement for this frame: keys plus joystick, at most length 1; sprint from Shift or the toggle. */
  moveIntent(): MoveIntent {
    const k = this.keyboard.moveIntent();
    let x = k.x, y = k.y;
    if (this.touch.shown) {
      x += this.touch.stick.x;
      y += this.touch.stick.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    this.intent.x = x;
    this.intent.y = y;
    this.intent.sprint = !!k.sprint || (this.touch.shown && this.touch.sprint);
    return this.intent;
  }

  /** Camera input since the last frame: mouse and touch drags (pixels) and the wheel. */
  look(): { dx: number; dy: number; wheel: number } {
    const m = this.mouse.consume();
    const t = this.touch.consumeLook();
    const out = this.lookOut;
    out.dx = m.dx + t.dx;
    out.dy = m.dy + t.dy;
    out.wheel = m.wheel;
    return out;
  }

  /** Tab held, or the scoreboard button toggled on. */
  get scoreboardHeld(): boolean {
    return this.keyboard.held('Tab') || (this.touch.shown && this.touch.scoreboard);
  }
}
