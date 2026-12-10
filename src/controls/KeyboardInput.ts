import type { MoveIntent } from '../character/PlayerController';

const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
/**
 * Keys whose browser default is suppressed: scrolling, pressing a focused button, and Tab
 * moving focus (Tab is held for the scoreboard).
 */
const MOVEMENT = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, 'Space', 'Tab']);

/** Tracks held keys by physical code (layout-independent WASD). */
export class KeyboardInput {
  private readonly down = new Set<string>();
  private readonly handlers = new Map<string, () => void>();
  private readonly intent: MoveIntent = { x: 0, y: 0, sprint: false };

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (isTypingTarget(e.target)) return;
      if (MOVEMENT.has(e.code)) e.preventDefault();
      if (!e.repeat) this.handlers.get(e.code)?.();
      this.down.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    target.addEventListener('blur', () => this.down.clear());
    document.addEventListener('visibilitychange', () => this.down.clear());
  }

  /** Registers a one-shot action for a key press (e.g. toggles). */
  onPress(code: string, fn: () => void): void {
    this.handlers.set(code, fn);
  }

  /** Forgets every held key (a screen takes over: the full map, Phase 3.16.7). */
  releaseAll(): void {
    this.down.clear();
  }

  /** True while the key is held (e.g. Tab for the scoreboard). */
  held(code: string): boolean {
    return this.down.has(code);
  }

  private any(codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }

  moveIntent(): MoveIntent {
    this.intent.x = (this.any(RIGHT) ? 1 : 0) - (this.any(LEFT) ? 1 : 0);
    this.intent.y = (this.any(FORWARD) ? 1 : 0) - (this.any(BACK) ? 1 : 0);
    this.intent.sprint = this.down.has('ShiftLeft') || this.down.has('ShiftRight');
    return this.intent;
  }
}

/** Text fields, and anything in the welcome card (its Play button keeps Space/Enter/Tab as usual). */
function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable || !!el.closest?.('.welcome'));
}
