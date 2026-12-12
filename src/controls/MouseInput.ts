/** A press shorter than this (ms) that moved less than CLICK_SLOP (px) counts as a click. */
const CLICK_MAX_MS = 500;
const CLICK_SLOP = 6;
/** Presses this soon after the cursor is captured are ignored (no accidental swing). */
const LOCK_GRACE_MS = 200;
/** Some browsers report a huge jump on the first locked move; clamp per event (px). */
const MAX_LOCKED_STEP = 250;

/**
 * Mouse look and the swing button.
 *
 * Desktop (Phase 3.1): click the game to capture the cursor (Pointer Lock). While captured,
 * moving the mouse turns the camera without holding a button, and a left press swings
 * immediately. Esc releases the cursor (browser default); click again to recapture. The
 * capturing click itself never swings.
 *
 * Touch, pens and browsers without Pointer Lock keep the earlier behaviour: drag to look,
 * and a press released without dragging is a click (swing). The wheel zooms in both modes.
 *
 * Phase 3.9.5: every left press in the game is also reported with where it points (onPress), for
 * clicking things in the world (the snowmen): the cursor position, or the screen centre while
 * captured. Unlike a swing, the capturing click counts too, since the cursor was visible.
 * Deltas accumulate between frames and are consumed once per frame.
 */
export class MouseInput {
  dx = 0;
  dy = 0;
  wheel = 0;
  /** Cursor captured by Pointer Lock. */
  locked = false;
  readonly lockSupported: boolean;
  /** Called on a swing press (captured left press, or a tap/click without dragging otherwise). */
  onClick: (() => void) | null = null;
  /** Called on a left press in the game with its client position, or (null, null) = screen centre (captured). */
  onPress: ((x: number | null, y: number | null) => void) | null = null;
  /** Called when the cursor is captured or released. */
  onLockChange: ((locked: boolean) => void) | null = null;
  /**
   * Touch presses are left to the on-screen touch controls (Phase 3.16.2, set while they are the way
   * of playing): no drag-to-look and no tap-to-swing from a finger here, so nothing happens twice.
   */
  ignoreTouch = false;

  private dragging = false;
  private pointerId = -1;
  private clickCandidate = false;
  private downAt = 0;
  private travel = 0;
  private lockedAt = 0;

  constructor(private readonly el: HTMLElement) {
    this.lockSupported = typeof el.requestPointerLock === 'function';

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === el;
      if (locked === this.locked) return;
      this.locked = locked;
      if (locked) {
        this.lockedAt = performance.now();
        this.endDrag();
      }
      this.onLockChange?.(locked);
    });

    // Esc releases the cursor. Browsers do this themselves; this also covers ones that pass Esc on.
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.locked) document.exitPointerLock();
    });

    el.addEventListener('pointerdown', (e) => {
      if (this.locked) {
        // Captured: the cursor is hidden and every press lands here. Left button swings.
        if (e.button === 0 && performance.now() - this.lockedAt > LOCK_GRACE_MS) {
          this.onClick?.();
          this.onPress?.(null, null);
        }
        return;
      }
      if (this.ignoreTouch && e.pointerType === 'touch') return;
      if (this.dragging || (e.target as HTMLElement).closest('.hud, .loader, .welcome, .lobby, .results, .touch, .settings-sheet, .up-picker')) return;
      // Release focus from UI controls (e.g. the quality <select>) so keys reach the game.
      (document.activeElement as HTMLElement | null)?.blur?.();
      const capture = e.pointerType === 'mouse' && this.lockSupported;
      // Drag-to-look until (or unless) the lock engages; the capturing click never swings.
      this.dragging = true;
      this.pointerId = e.pointerId;
      this.clickCandidate = e.button === 0 && !capture;
      this.downAt = e.timeStamp;
      this.travel = 0;
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
      if (capture) {
        if (e.button === 0) this.onPress?.(e.clientX, e.clientY);
        this.requestLock();
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (this.locked) {
        this.dx += Math.max(-MAX_LOCKED_STEP, Math.min(MAX_LOCKED_STEP, e.movementX));
        this.dy += Math.max(-MAX_LOCKED_STEP, Math.min(MAX_LOCKED_STEP, e.movementY));
        return;
      }
      if (!this.dragging || e.pointerId !== this.pointerId) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
      this.travel += Math.abs(e.movementX) + Math.abs(e.movementY);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointerId) return;
      const click =
        e.type === 'pointerup' && this.clickCandidate && this.travel < CLICK_SLOP && e.timeStamp - this.downAt < CLICK_MAX_MS;
      this.endDrag();
      if (click) {
        this.onClick?.();
        this.onPress?.(e.clientX, e.clientY);
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        // Scrolling lists in overlays (the customization screen, Phase 3.8; the lobby, Phase 3.14) scroll as usual.
        if ((e.target as HTMLElement).closest?.('.welcome, .lobby, .results, .settings-sheet')) return;
        e.preventDefault();
        // Normalise line/page modes to pixels.
        const scale = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
        this.wheel += e.deltaY * scale;
      },
      { passive: false },
    );
  }

  /** Captures the cursor now (desktop mouse only); call from a user gesture such as the Play button. */
  capture(): void {
    if (this.lockSupported && matchMedia('(pointer: fine)').matches && !this.locked) this.requestLock();
  }

  private requestLock(): void {
    try {
      // Returns a promise in current browsers; it rejects e.g. right after Esc (browser cooldown).
      const r = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => { /* stays in drag mode; the next click tries again */ });
    } catch {
      /* not allowed here: drag mode */
    }
  }

  private endDrag(): void {
    try {
      if (this.pointerId !== -1 && this.el.hasPointerCapture(this.pointerId)) this.el.releasePointerCapture(this.pointerId);
    } catch { /* capture already gone (e.g. replaced by the pointer lock) */ }
    this.clickCandidate = false;
    this.dragging = false;
    this.pointerId = -1;
    this.el.classList.remove('dragging');
  }

  private readonly out = { dx: 0, dy: 0, wheel: 0 };

  /** Returns the accumulated deltas (reused object) and resets them. */
  consume(): { dx: number; dy: number; wheel: number } {
    const out = this.out;
    out.dx = this.dx;
    out.dy = this.dy;
    out.wheel = this.wheel;
    this.dx = this.dy = this.wheel = 0;
    return out;
  }
}
