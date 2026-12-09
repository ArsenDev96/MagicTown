import { isFullscreen, onFullscreenChange, toggleFullscreen, enterFullscreen, type DeviceInfo, type FullscreenResult } from '../core/device';

const ENTER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const EXIT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Set (for this tab) once the player has left fullscreen or the browser refused it: no more tries. */
const AUTO_KEY = 'avz.autoFullscreen.v1';
/** Buttons that take the player towards play (Create room, Join room, Ready, Start, Play again…). */
const PLAY_ENTRY = '[data-play-entry]';

/**
 * How an automatic fullscreen attempt stands: `ready` (none yet), `tried` (made on this page),
 * `off` (the player left fullscreen, or the browser refused: never again in this tab), `never`
 * (this device doesn't get one: no Fullscreen API, not a phone or tablet, or a Home Screen app).
 */
export type AutoFullscreen = 'ready' | 'tried' | 'off' | 'never';

/**
 * The display (Phase 3.16.3, simplified in 3.16.4): the game opens and plays in the browser, with
 * nothing to install and nothing to confirm.
 *
 * - On a phone or tablet whose browser has the Fullscreen API (Android, iPad), the first
 *   intentional step towards play (the entry card's Play, Create room, Join room, Ready, Start,
 *   Play again) also asks for fullscreen, inside that same tap: no extra button or screen.
 * - One try per page. A refusal is silent and the game carries on; once the player leaves
 *   fullscreen (or the browser refused) it is never asked for again in this tab, reloads included.
 * - Settings keeps a Fullscreen toggle wherever the API works; there is none where it doesn't
 *   (iPhone Safari), and no message about it either.
 * - The manifest and icons stay as optional browser capabilities; Chrome's own install banner is
 *   suppressed (its menu still offers Install), so the game never advertises installation.
 */
export class DisplayUi {
  /** After the page enters or leaves fullscreen (any cause). */
  onChange: (() => void) | null = null;
  private readonly buttons: HTMLButtonElement[] = [];
  private auto: AutoFullscreen;
  private wasFullscreen = isFullscreen();
  /** Results of manual (Settings) requests (tests). */
  readonly results: FullscreenResult[] = [];
  /** Results of automatic requests (tests). */
  readonly autoResults: FullscreenResult[] = [];
  /** Install banners the browser wanted to show and didn't (tests). */
  installBannersSuppressed = 0;

  constructor(private readonly device: DeviceInfo) {
    let off = false;
    try {
      off = sessionStorage.getItem(AUTO_KEY) === 'off';
    } catch {
      /* storage blocked: decide per page */
    }
    this.auto = !this.autoEligible ? 'never' : off ? 'off' : 'ready';

    onFullscreenChange(() => {
      const on = isFullscreen();
      // Leaving fullscreen, by any means (Settings, Esc, Android's back gesture), is the player's
      // choice: respect it for the rest of this tab.
      if (this.wasFullscreen && !on) this.stopAuto();
      this.wasFullscreen = on;
      this.refreshButtons();
      this.onChange?.();
    });

    // The automatic try rides on the click of a button towards play, in the capture phase so it is
    // made inside the browser's user gesture, before that button's own handler runs.
    document.addEventListener('click', (e) => {
      if ((e.target as Element | null)?.closest?.(PLAY_ENTRY)) this.autoFullscreen();
    }, true);

    // Chrome's mini-infobar ("Add … to Home screen") would advertise installation: suppress it.
    // The browser menu's Install stays available to anyone who looks for it.
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installBannersSuppressed++;
    });
  }

  /** A phone or tablet in a browser tab whose browser can show the page fullscreen. */
  get autoEligible(): boolean {
    return this.device.fullscreen && this.device.touch && this.device.coarse && !this.device.standalone;
  }

  /**
   * Called from inside a click that starts play: on an eligible device, the first one also enters
   * fullscreen. Silent on refusal; never again once tried and left or refused.
   */
  autoFullscreen(): void {
    if (this.auto !== 'ready' || isFullscreen()) return;
    // Without a live user gesture the browser would refuse: keep the try for a real tap.
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (activation && !activation.isActive) return;
    this.auto = 'tried';
    void enterFullscreen().then((result) => {
      this.autoResults.push(result);
      if (result !== 'entered') this.stopAuto();
    });
  }

  private stopAuto(): void {
    if (this.auto === 'never') return;
    this.auto = 'off';
    try {
      sessionStorage.setItem(AUTO_KEY, 'off');
    } catch {
      /* not saved: off for this page */
    }
  }

  /** Wires a fullscreen toggle (Settings): shown only where fullscreen works; icon and label follow. */
  bindButton(button: HTMLButtonElement): void {
    this.buttons.push(button);
    button.hidden = !this.device.fullscreen;
    if (!this.device.fullscreen) return;
    button.addEventListener('click', () => void this.request(toggleFullscreen));
    this.refreshButtons();
  }

  private icon(exit: boolean): HTMLElement {
    const span = document.createElement('span');
    span.className = 'fs-svg';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = exit ? EXIT_ICON : ENTER_ICON;
    return span;
  }

  private refreshButtons(): void {
    const on = isFullscreen();
    for (const b of this.buttons) {
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? 'Exit fullscreen' : 'Fullscreen';
      const ico = b.querySelector('.fs-ico');
      if (ico) ico.replaceChildren(this.icon(on));
      const label = b.querySelector('.fs-label');
      if (label) label.textContent = on ? ' Exit fullscreen' : ' Fullscreen';
    }
  }

  /** Runs a manual fullscreen request (from a click). A refusal changes nothing and says nothing. */
  async request(action: () => Promise<FullscreenResult>): Promise<FullscreenResult> {
    const result = await action();
    this.results.push(result);
    this.refreshButtons();
    return result;
  }

  /** State for tests. */
  describe(): {
    fullscreenSupported: boolean;
    fullscreen: boolean;
    standalone: boolean;
    auto: AutoFullscreen;
    autoResults: FullscreenResult[];
    results: FullscreenResult[];
    installBannersSuppressed: number;
    buttons: { id: string; shown: boolean; pressed: string | null; label: string }[];
  } {
    return {
      fullscreenSupported: this.device.fullscreen,
      fullscreen: isFullscreen(),
      standalone: this.device.standalone,
      auto: this.auto,
      autoResults: [...this.autoResults],
      results: [...this.results],
      installBannersSuppressed: this.installBannersSuppressed,
      buttons: this.buttons.map((b) => ({ id: b.id, shown: !b.hidden && b.getClientRects().length > 0, pressed: b.getAttribute('aria-pressed'), label: b.title })),
    };
  }
}
