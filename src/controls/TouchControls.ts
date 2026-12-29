import { TOUCH_DEFAULTS } from './touchSettings';

/** What a touch button asks for. The game maps each to the same handler the keyboard and mouse use. */
export type TouchAction = 'primary' | 'special' | 'jump' | 'sprint' | 'interact' | 'pause' | 'scoreboard';

/**
 * Joystick output for a finger (dx, dy) CSS px from the stick's centre (Phase 3.16.2): a direction
 * with a length in [0, 1], x = right, y = forward (screen up). Radial, so a diagonal is exactly as
 * fast as a straight line. Inside the dead zone nothing moves; past it the length rises from 0 to 1
 * at the rim (and snaps to 1 just before it, so full speed is easy to hold).
 */
export function stickVector(dx: number, dy: number, radius: number, deadZone: number): { x: number; y: number } {
  const len = Math.hypot(dx, dy);
  if (len === 0 || radius <= 0) return { x: 0, y: 0 };
  const m = Math.min(1, len / radius);
  if (m <= deadZone) return { x: 0, y: 0 };
  let s = (m - deadZone) / (1 - deadZone);
  if (s > 0.94) s = 1;
  return { x: (dx / len) * s, y: (-dy / len) * s };
}

/** Fraction of the screen width (from the left) where a touch drives the joystick; the rest turns the camera. */
const STICK_ZONE = 0.42;
/** A touch on the camera side shorter than this (ms) that moved less than TAP_SLOP (px) is a tap on the world. */
const TAP_MS = 260;
const TAP_SLOP = 10;
/** A finger on the attack button must drag this far (px) before it starts turning the camera, so a tap to fire never drifts the aim. */
const AIM_SLOP = 10;
/** The stick's base follows a finger that drags this far past the rim (×radius), so reversing is quick. */
const FOLLOW = 1.35;

type Role =
  | { kind: 'stick'; ox: number; oy: number; x: number; y: number }
  | { kind: 'look'; x: number; y: number; sx: number; sy: number; at: number; travel: number; noTap?: boolean }
  | { kind: 'aim'; x: number; y: number; travel: number; armed: boolean };

const ICONS: Record<'jump' | 'sprint' | 'pause' | 'scoreboard' | 'interact', string> = {
  jump: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4.5 11h4.5v6h6v-6h4.5z" fill="currentColor"/><path d="M7 21h10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  sprint: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6l7 6-7 6M12 6l7 6-7 6" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
  scoreboard: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v4a5 5 0 0 1-10 0z" fill="currentColor"/><path d="M7 6H4q0 4 4 4M17 6h3q0 4-4 4" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M12 13v4M8 20h8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  interact: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L3.6 14a1.5 1.5 0 0 1 2.4-1.8L9 15" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export interface PrimaryLook {
  /** Inline SVG markup (a static icon string) or '' for the snowball icon. */
  icon: string;
  label: string;
  /** Small count on the button (snowballs), or null. */
  badge: string | null;
  kind: 'ability' | 'snowball' | 'blaster';
}

export interface SpecialLook {
  icon: string;
  label: string;
  /** Cooldown left as a fraction (0 = ready). */
  cd: number;
  /** Whole seconds left (0 = ready). */
  secs: number;
  /** Can't be used right now (knocked out, waiting for GO). */
  blocked: boolean;
}

/**
 * On-screen touch controls (Phase 3.16.2): a floating joystick on the left, camera dragging on the
 * right, and action buttons (primary, special, jump, sprint, the contextual interaction, pause and
 * the scoreboard). Several fingers at once: each pointer gets one role when it lands (joystick,
 * camera, a button) and keeps it until it lifts or is cancelled, so moving, turning and pressing
 * buttons all work together.
 *
 * It only reports input: the joystick vector and sprint (read every frame by InputManager, which
 * feeds the same PlayerController as the keyboard), camera deltas (the same ThirdPersonCamera.rotate
 * as the mouse), and actions (the game's existing handlers). No movement or physics of its own.
 *
 * A lifted, cancelled or lost touch always ends its role; hiding the controls, a hidden page, a lost
 * window focus and an orientation change end every role, so nothing can stay held.
 */
export class TouchControls {
  readonly root = document.createElement('div');
  /** Joystick output, x = right, y = forward, length ≤ 1. */
  readonly stick = { x: 0, y: 0 };
  /** Sprint toggled on (ends when the joystick is released). */
  sprint = false;
  /** The scoreboard is toggled open. */
  scoreboard = false;
  deadZone = TOUCH_DEFAULTS.deadZone;
  /** Camera drag factor (1 = the mouse's rate per CSS pixel). */
  sensitivity = TOUCH_DEFAULTS.lookSensitivity;
  onAction: ((action: TouchAction) => void) | null = null;
  /** A short tap on the world (the camera side), at client (x, y): e.g. a snowman. */
  onTap: ((x: number, y: number) => void) | null = null;

  private active = false;
  private readonly roles = new Map<number, Role>();
  private lookDx = 0;
  private lookDy = 0;
  private readonly base = document.createElement('div');
  private readonly knob = document.createElement('div');
  private readonly buttons = new Map<TouchAction, HTMLButtonElement>();
  private primaryKey = '';
  private specialKey = '';
  private interactKey = '';
  /** Presses per action since load (tests). */
  readonly presses: Record<TouchAction, number> = { primary: 0, special: 0, jump: 0, sprint: 0, interact: 0, pause: 0, scoreboard: 0 };

  constructor(parent: HTMLElement) {
    const root = this.root;
    root.id = 'touch';
    root.className = 'touch';
    root.hidden = true;
    root.setAttribute('aria-label', 'Touch controls');
    this.base.className = 'tc-stick';
    this.knob.className = 'tc-knob';
    this.base.append(this.knob);
    root.append(this.base);

    const make = (action: TouchAction, label: string, className: string, icon: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `tc-btn ${className}`;
      b.dataset.action = action;
      b.setAttribute('aria-label', label);
      b.innerHTML = `<span class="tc-ico">${icon}</span><span class="tc-label"></span>`;
      b.querySelector('.tc-label')!.textContent = label;
      this.buttons.set(action, b);
      return b;
    };
    const top = document.createElement('div');
    top.className = 'tc-top';
    top.append(make('pause', 'Pause', 'tc-pause', ICONS.pause), make('scoreboard', 'Scoreboard', 'tc-board', ICONS.scoreboard));
    const actions = document.createElement('div');
    actions.className = 'tc-actions';
    const primary = make('primary', 'Attack', 'tc-primary', '');
    const badge = document.createElement('b');
    badge.className = 'tc-badge';
    badge.hidden = true;
    primary.append(badge);
    const special = make('special', 'Special', 'tc-special', '');
    const cd = document.createElement('span');
    cd.className = 'tc-cd';
    const secs = document.createElement('b');
    secs.className = 'tc-secs';
    special.prepend(cd);
    special.append(secs);
    special.hidden = true;
    const interact = make('interact', 'Interact', 'tc-interact', ICONS.interact);
    interact.hidden = true;
    actions.append(primary, special, make('jump', 'Jump', 'tc-jump', ICONS.jump), make('sprint', 'Sprint', 'tc-sprint', ICONS.sprint), interact);
    this.buttons.get('sprint')!.setAttribute('aria-pressed', 'false');
    this.buttons.get('scoreboard')!.setAttribute('aria-pressed', 'false');
    root.append(top, actions);
    parent.append(root);

    // Buttons act on the press itself (no click delay, and it works while other fingers are down).
    for (const [action, b] of this.buttons) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.active) return;
        // The primary button also aims: dragging it turns the camera (fire and aim with one thumb). A
        // short slop before it arms keeps a tap-to-fire from nudging the camera (Phase 3.21.6).
        if (action === 'primary') this.roles.set(e.pointerId, { kind: 'aim', x: e.clientX, y: e.clientY, travel: 0, armed: false });
        this.press(action);
      });
      b.addEventListener('click', (e) => e.preventDefault());
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    root.addEventListener('pointerdown', (e) => this.down(e));
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    // Touch pointers stay with the element they landed on; listening on the window also covers a
    // finger that slides over the HUD or off the edge of the screen.
    window.addEventListener('pointermove', (e) => this.move(e), { passive: true });
    window.addEventListener('pointerup', (e) => this.up(e, false));
    window.addEventListener('pointercancel', (e) => this.up(e, true));
    // Anything that can swallow a finger's release ends every touch.
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());
    window.addEventListener('orientationchange', () => this.reset());
    screen.orientation?.addEventListener?.('change', () => this.reset());
    // No page scrolling, pull-to-refresh or pinch zoom while the controls are up (iOS Safari).
    root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  }

  get shown(): boolean {
    return this.active;
  }

  /** Shows or hides the controls; hiding ends every touch (nothing stays pressed). */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.root.hidden = !on;
    if (!on) {
      this.reset();
      this.setScoreboard(false);
    }
  }

  /** Ends every touch: the joystick centres, sprint stops, camera drags end. */
  reset(): void {
    this.roles.clear();
    this.stick.x = this.stick.y = 0;
    this.lookDx = this.lookDy = 0;
    this.setSprint(false);
    this.base.classList.remove('on');
    this.knob.style.transform = '';
  }

  /** Camera deltas since the last call, in mouse pixels (sensitivity applied). */
  consumeLook(): { dx: number; dy: number } {
    const out = { dx: this.lookDx * this.sensitivity, dy: this.lookDy * this.sensitivity };
    this.lookDx = this.lookDy = 0;
    return out;
  }

  setScoreboard(on: boolean): void {
    this.scoreboard = on;
    this.buttons.get('scoreboard')!.setAttribute('aria-pressed', String(on));
  }

  private setSprint(on: boolean): void {
    if (on === this.sprint) return;
    this.sprint = on;
    this.buttons.get('sprint')!.setAttribute('aria-pressed', String(on));
  }

  /** Runs an action (a button press, or tests). */
  press(action: TouchAction): void {
    this.presses[action]++;
    const b = this.buttons.get(action);
    if (b) {
      b.classList.remove('hit');
      void b.offsetWidth;
      b.classList.add('hit');
    }
    if (action === 'sprint') this.setSprint(!this.sprint);
    else if (action === 'scoreboard') this.setScoreboard(!this.scoreboard);
    this.onAction?.(action);
  }

  private radius(): number {
    return Math.max(42, Math.min(64, Math.min(innerWidth, innerHeight) * 0.13));
  }

  private down(e: PointerEvent): void {
    if (!this.active || e.target !== this.root) return;
    e.preventDefault();
    const stickTaken = [...this.roles.values()].some((r) => r.kind === 'stick');
    const lookTaken = [...this.roles.values()].some((r) => r.kind === 'look');
    const left = e.clientX < innerWidth * STICK_ZONE;
    if (left && !stickTaken) {
      // The stick appears under the finger (kept fully on screen).
      const R = this.radius();
      const ox = Math.max(R + 8, Math.min(innerWidth * STICK_ZONE - 8, e.clientX));
      const oy = Math.max(R + 8, Math.min(innerHeight - R - 8, e.clientY));
      this.roles.set(e.pointerId, { kind: 'stick', ox, oy, x: e.clientX, y: e.clientY });
      this.base.style.setProperty('--r', `${R}px`);
      this.base.style.left = `${ox}px`;
      this.base.style.top = `${oy}px`;
      this.base.classList.add('on');
      this.updateStick(e.pointerId);
    } else if (!lookTaken) {
      this.roles.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, at: e.timeStamp, travel: 0 });
    }
  }

  /**
   * A finger that landed on an on-screen piece that keeps its own press (the mini-map's button) turns the camera when it drags, so a
   * drag that starts on the map is not lost (Phase 3.21.7A). Not a tap on the world: the piece's own click does what a tap means.
   */
  forwardLook(e: PointerEvent): void {
    if (!this.active || e.pointerType === 'mouse' || this.roles.has(e.pointerId)) return;
    if ([...this.roles.values()].some((r) => r.kind === 'look')) return;
    this.roles.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, at: e.timeStamp, travel: 0, noTap: true });
  }

  private move(e: PointerEvent): void {
    const r = this.roles.get(e.pointerId);
    if (!r) return;
    const dx = e.clientX - r.x, dy = e.clientY - r.y;
    r.x = e.clientX;
    r.y = e.clientY;
    if (r.kind === 'stick') this.updateStick(e.pointerId);
    else if (r.kind === 'aim') {
      // Discard the first few pixels so firing doesn't jog the camera; past the slop, drag aims freely.
      r.travel += Math.abs(dx) + Math.abs(dy);
      if (!r.armed) { if (r.travel < AIM_SLOP) return; r.armed = true; }
      this.lookDx += dx;
      this.lookDy += dy;
    } else {
      this.lookDx += dx;
      this.lookDy += dy;
      r.travel += Math.abs(dx) + Math.abs(dy);
    }
  }

  private up(e: PointerEvent, cancelled: boolean): void {
    const r = this.roles.get(e.pointerId);
    if (!r) return;
    this.roles.delete(e.pointerId);
    if (r.kind === 'stick') {
      this.stick.x = this.stick.y = 0;
      this.setSprint(false); // sprint lasts while moving
      this.base.classList.remove('on');
      this.knob.style.transform = '';
    } else if (r.kind === 'look' && !r.noTap && !cancelled && r.travel < TAP_SLOP && e.timeStamp - r.at < TAP_MS) {
      this.onTap?.(r.sx, r.sy);
    }
  }

  private updateStick(id: number): void {
    const r = this.roles.get(id);
    if (!r || r.kind !== 'stick') return;
    const R = this.radius();
    let dx = r.x - r.ox, dy = r.y - r.oy;
    const len = Math.hypot(dx, dy);
    if (len > R * FOLLOW) {
      // Drag the base along behind the finger.
      const k = (len - R * FOLLOW) / len;
      r.ox += dx * k;
      r.oy += dy * k;
      this.base.style.left = `${r.ox}px`;
      this.base.style.top = `${r.oy}px`;
      dx = r.x - r.ox;
      dy = r.y - r.oy;
    }
    const v = stickVector(dx, dy, R, this.deadZone);
    this.stick.x = v.x;
    this.stick.y = v.y;
    const k = Math.min(1, R / Math.max(1e-6, Math.hypot(dx, dy)));
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  }

  // --- Button looks (the DOM changes only when what they show changes) ---------------------------

  setPrimary(p: PrimaryLook): void {
    const key = `${p.kind}|${p.label}|${p.badge}`;
    if (key === this.primaryKey) return;
    this.primaryKey = key;
    const b = this.buttons.get('primary')!;
    b.dataset.kind = p.kind;
    b.setAttribute('aria-label', p.label);
    b.querySelector('.tc-ico')!.innerHTML = p.kind === 'snowball' ? '<i class="snowball-icon"></i>' : p.icon;
    b.querySelector('.tc-label')!.textContent = p.label;
    b.classList.toggle('tc-long', p.label.length > 12);
    const badge = b.querySelector<HTMLElement>('.tc-badge')!;
    badge.hidden = p.badge === null;
    badge.textContent = p.badge ?? '';
  }

  /** The special ability button with its cooldown; null hides it (no special in this mode). */
  setSpecial(s: SpecialLook | null): void {
    const b = this.buttons.get('special')!;
    const key = s ? `${s.label}|${Math.round(s.cd * 60)}|${s.secs}|${s.blocked}` : '';
    if (key === this.specialKey) return;
    const iconChanged = !s || this.specialKey.split('|')[0] !== s.label;
    this.specialKey = key;
    b.hidden = !s;
    if (!s) return;
    if (iconChanged) {
      b.querySelector('.tc-ico')!.innerHTML = s.icon;
      b.querySelector('.tc-label')!.textContent = s.label;
    }
    b.style.setProperty('--cd', String(Math.round(s.cd * 60) / 60));
    b.classList.toggle('cooling', s.cd > 0);
    b.classList.toggle('blocked', s.blocked);
    b.querySelector('.tc-secs')!.textContent = s.secs > 0 ? String(s.secs) : '';
    b.setAttribute('aria-label', s.secs > 0 ? `${s.label}: ready in ${s.secs} seconds` : `${s.label}: ready`);
    b.setAttribute('aria-disabled', String(s.cd > 0 || s.blocked));
  }

  /** The contextual interaction ("Refill", "Knock over"); null hides it. */
  setInteract(label: string | null, disabled = false): void {
    const key = label === null ? '' : `${label}|${disabled}`;
    if (key === this.interactKey) return;
    this.interactKey = key;
    const b = this.buttons.get('interact')!;
    b.hidden = label === null;
    if (label === null) return;
    b.querySelector('.tc-label')!.textContent = label;
    b.setAttribute('aria-label', label);
    b.classList.toggle('disabled', disabled);
  }

  /** State for tests: the stick, buttons shown and their labels. */
  describe(): {
    shown: boolean;
    stick: { x: number; y: number };
    sprint: boolean;
    scoreboard: boolean;
    touches: string[];
    buttons: Record<string, { shown: boolean; label: string; rect: { x: number; y: number; w: number; h: number } | null; extra: string }>;
    presses: Record<TouchAction, number>;
  } {
    const buttons: Record<string, { shown: boolean; label: string; rect: { x: number; y: number; w: number; h: number } | null; extra: string }> = {};
    for (const [a, b] of this.buttons) {
      const shown = this.active && !b.hidden;
      const r = shown ? b.getBoundingClientRect() : null;
      buttons[a] = {
        shown,
        label: b.querySelector('.tc-label')?.textContent ?? '',
        rect: r && { x: r.x, y: r.y, w: r.width, h: r.height },
        extra: a === 'special' ? (b.querySelector('.tc-secs')?.textContent ?? '') + (b.classList.contains('cooling') ? ' cooling' : '') : a === 'primary' ? (b.querySelector<HTMLElement>('.tc-badge')!.hidden ? '' : b.querySelector('.tc-badge')!.textContent ?? '') : '',
      };
    }
    return {
      shown: this.active,
      stick: { ...this.stick },
      sprint: this.sprint,
      scoreboard: this.scoreboard,
      touches: [...this.roles.values()].map((r) => r.kind),
      buttons,
      presses: { ...this.presses },
    };
  }
}
