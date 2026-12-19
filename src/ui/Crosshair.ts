/**
 * Aiming crosshair (Phase 3.21.6): a small reticle at the centre of the screen that shows where the
 * player's directional attack points and whether it can land right now.
 *
 *   white  — ready, no valid target in reach
 *   red    — a valid enemy is inside the current weapon's real hit area (cone, range, not through a wall)
 *   grey   — the attack is on cooldown
 *   a brief tick marker — a server-confirmed hit
 *
 * It only draws; the game decides the state each frame from the real ability geometry (range, cone,
 * Survival upgrades, obstacle blocking), so the colour matches what an attack would actually do. The
 * reticle sits at the screen centre, the camera's aim point, so a third-person camera offset never
 * makes it lie: the target test is done in world space from the player, not by where anyone is drawn.
 *
 * Self-contained DOM, touched only when a value changes. It carries no weapon knowledge, so any
 * weapon (melee, blast, projectile, area) can drive it.
 */
export type CrosshairState = 'ready' | 'target' | 'cooldown';

export class Crosshair {
  readonly root: HTMLElement;
  private shown = false;
  private state: CrosshairState | '' = '';
  private markerTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.className = 'crosshair';
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    // Four ticks around a small centre dot: compact, unobtrusive, no laser line or large overlay.
    el.innerHTML =
      '<span class="xh-dot"></span>' +
      '<i class="xh-t xh-up"></i><i class="xh-t xh-down"></i><i class="xh-t xh-left"></i><i class="xh-t xh-right"></i>' +
      '<span class="xh-hit" aria-hidden="true"></span>';
    this.root = el;
    parent.append(el);
  }

  /** Shows or hides the reticle (hidden while a menu, the results or the pause screen is up). */
  setVisible(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.root.hidden = !on;
    if (!on) {
      this.root.classList.remove('xh-hitting');
      clearTimeout(this.markerTimer);
    }
  }

  /** The reticle's state this frame. */
  set(state: CrosshairState): void {
    if (state === this.state) return;
    this.state = state;
    this.root.classList.toggle('xh-target', state === 'target');
    this.root.classList.toggle('xh-cooldown', state === 'cooldown');
  }

  /** A server-confirmed hit: a brief tick marker, whatever the current state. */
  hit(): void {
    if (!this.shown) return;
    this.root.classList.remove('xh-hitting');
    void this.root.offsetWidth; // restart the animation
    this.root.classList.add('xh-hitting');
    clearTimeout(this.markerTimer);
    this.markerTimer = setTimeout(() => this.root.classList.remove('xh-hitting'), 320);
  }
}
