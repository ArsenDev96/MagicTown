/**
 * What the device can do (Phase 3.16.2), from capabilities rather than the user-agent string:
 * touch points, the kind of primary pointer, whether any fine pointer (mouse, trackpad) exists, and
 * the screen size. A hybrid laptop with a touchscreen reports touch *and* a fine pointer; a phone or
 * tablet reports touch with a coarse primary pointer.
 *
 * `handheld` (a phone or tablet: touch, coarse primary pointer, no fine pointer at all) picks the
 * conservative Auto graphics start and shows the touch controls from the first frame. Everything
 * else decides from what the player actually uses (InputManager switches the touch controls on at
 * the first touch and off again at real mouse use).
 */
export interface DeviceInfo {
  /** The browser reports touch input (touch points or touch events). */
  touch: boolean;
  /** The primary pointer is coarse (a finger). */
  coarse: boolean;
  /** Any fine pointer is present (mouse, trackpad, pen with hover). */
  fine: boolean;
  /** Phone or tablet: touch, coarse primary pointer and no fine pointer. */
  handheld: boolean;
  /** Small screen: the shorter side is at most 500 CSS px (phones). */
  small: boolean;
  /**
   * The Fullscreen API really works here: enabled for this document *and* the request method exists
   * (Phase 3.16.3). False on iPhone Safari (fullscreen there is for videos only) and in frames that
   * don't allow it.
   */
  fullscreen: boolean;
  /**
   * Running as a Home Screen / installed web app (Phase 3.16.3), which a player can still do on their
   * own: no browser bars, so no automatic fullscreen either. Decided once at load (an API fullscreen
   * later is not this).
   */
  standalone: boolean;
}

const media = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;

export function detectDevice(): DeviceInfo {
  const nav = typeof navigator === 'undefined' ? null : navigator;
  const touch = (nav?.maxTouchPoints ?? 0) > 0 || (typeof window !== 'undefined' && 'ontouchstart' in window);
  const coarse = media('(pointer: coarse)');
  const fine = media('(any-pointer: fine)');
  const shortSide = typeof screen === 'undefined' ? 1000 : Math.min(screen.width, screen.height);
  return {
    touch,
    coarse,
    fine,
    handheld: touch && coarse && !fine,
    small: shortSide <= 500,
    fullscreen: fullscreenSupported(),
    standalone: isStandalone(),
  };
}

/** Running as an installed / Home Screen web app rather than in a browser tab. */
export function isStandalone(): boolean {
  if (typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true) return true; // iOS
  if (media('(display-mode: standalone)') || media('(display-mode: minimal-ui)')) return true;
  // Chrome also reports display-mode: fullscreen during an API fullscreen; at load there is none.
  return media('(display-mode: fullscreen)') && !isFullscreen();
}

/** The Fullscreen API is enabled here and has a request method (standard or WebKit-prefixed). */
export function fullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const d = document as Document & { webkitFullscreenEnabled?: boolean };
  const el = document.documentElement as FsElement;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled) && typeof (el.requestFullscreen ?? el.webkitRequestFullscreen) === 'function';
}

type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void | Promise<void> };
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => void | Promise<void> };

/** True while the page is shown fullscreen. */
export function isFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const d = document as FsDocument;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

/**
 * What a fullscreen request did: entered or left it, the browser has no fullscreen here, or it
 * refused (no user gesture, a permission policy, the user declined). The page never reloads either
 * way: the room, the game and the controls carry on.
 */
export type FullscreenResult = 'entered' | 'exited' | 'unsupported' | 'denied';

/** Fires after the page enters or leaves fullscreen (any cause: our buttons, Esc, Android's back). */
export function onFullscreenChange(listener: () => void): void {
  document.addEventListener('fullscreenchange', listener);
  document.addEventListener('webkitfullscreenchange', listener);
}

/** Waits (briefly) for the fullscreen state the request asked for; old WebKit returns no promise. */
function settle(want: boolean): Promise<boolean> {
  if (isFullscreen() === want) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = () => {
      document.removeEventListener('fullscreenchange', done);
      document.removeEventListener('webkitfullscreenchange', done);
      clearTimeout(timer);
      resolve(isFullscreen() === want);
    };
    const timer = setTimeout(done, 1500);
    onFullscreenChange(done);
  });
}

/**
 * Enters fullscreen. Call it straight from a click (a tap's click, a key): browsers refuse it
 * without a recent user gesture, and a touch's pointerdown is not one.
 */
export async function enterFullscreen(): Promise<FullscreenResult> {
  if (!fullscreenSupported()) return 'unsupported';
  if (isFullscreen()) return 'entered';
  const el = document.documentElement as FsElement;
  try {
    const request = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
    if (request instanceof Promise) await request;
    return (await settle(true)) ? 'entered' : 'denied';
  } catch {
    return 'denied';
  }
}

/** Leaves fullscreen (no gesture needed). */
export async function exitFullscreen(): Promise<FullscreenResult> {
  if (!isFullscreen()) return 'exited';
  const d = document as FsDocument;
  try {
    const exit = d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.();
    if (exit instanceof Promise) await exit;
    return (await settle(false)) ? 'exited' : 'denied';
  } catch {
    return 'denied';
  }
}

/** Enters or leaves fullscreen (call from a click). */
export function toggleFullscreen(): Promise<FullscreenResult> {
  return isFullscreen() ? exitFullscreen() : enterFullscreen();
}
