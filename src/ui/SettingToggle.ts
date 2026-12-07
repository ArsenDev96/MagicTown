/**
 * On/off visual settings shown in several places at once (Phases 3.9, 3.9.4): a checkbox in the
 * settings bar plus buttons in the pause menu and on the welcome / customization screen. All of
 * them show the same state; any of them switches it. Used for Winter Mode and Evening Mode.
 */
export class SettingToggle {
  /** Called when the player switches the setting (not when `set` is called). */
  onChange: ((on: boolean) => void) | null = null;
  private on = false;
  private readonly checkbox: HTMLInputElement;
  private readonly buttons: HTMLButtonElement[];

  constructor(checkboxId: string, buttonIds: string[]) {
    this.checkbox = document.getElementById(checkboxId) as HTMLInputElement;
    this.buttons = buttonIds.map((id) => document.getElementById(id) as HTMLButtonElement);
    this.checkbox.addEventListener('change', () => {
      this.checkbox.blur(); // keep Space/arrow keys for the game
      this.emit(this.checkbox.checked);
    });
    for (const b of this.buttons) b.addEventListener('click', () => this.emit(!this.on));
  }

  set(on: boolean): void {
    this.on = on;
    this.checkbox.checked = on;
    for (const b of this.buttons) {
      b.setAttribute('aria-pressed', String(on));
      const state = b.querySelector('.toggle-state');
      if (state) state.textContent = on ? 'On' : 'Off';
    }
  }

  private emit(on: boolean): void {
    this.set(on);
    this.onChange?.(on);
  }
}
