import { normalizeNickname, nicknameMessage } from '../../shared/nickname';

const STORAGE_KEY = 'koreez-town.nickname';

/** The preferred nickname from earlier visits ('' if none or no longer valid). Nothing else is stored. */
export function loadNickname(): string {
  try {
    const r = normalizeNickname(localStorage.getItem(STORAGE_KEY));
    return r.ok ? r.name : '';
  } catch {
    return '';
  }
}

function saveNickname(name: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, name);
  } catch { /* storage disabled: just not remembered */ }
}

/**
 * Welcome overlay (Phase 3.4): title, mascot, nickname field and Play, over the live town
 * scene. Static markup in index.html; this only toggles it, checks the name (same rules as
 * the server) and remembers it.
 */
export class Welcome {
  /** Called with the normalised nickname when the player presses Play with a valid name. */
  onPlay: ((name: string) => void) | null = null;

  private readonly root = document.getElementById('welcome')!;
  private readonly form = document.getElementById('welcome-form') as HTMLFormElement;
  private readonly input = document.getElementById('nickname') as HTMLInputElement;
  private readonly message = document.getElementById('welcome-msg')!;
  private readonly app = document.getElementById('app')!;
  /** After a failed attempt the message follows the typing, so it clears as soon as the name is fine. */
  private live = false;

  constructor() {
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = normalizeNickname(this.input.value);
      if (!r.ok) {
        this.live = true;
        this.setMessage(nicknameMessage(r.error));
        this.input.focus();
        return;
      }
      this.input.value = r.name;
      saveNickname(r.name);
      this.hide();
      this.onPlay?.(r.name);
    });
    this.input.addEventListener('input', () => {
      if (!this.live) return;
      const r = normalizeNickname(this.input.value);
      this.setMessage(r.ok ? '' : nicknameMessage(r.error));
    });
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Shows the overlay with the nickname pre-filled (editable) and an optional message. */
  show(nickname: string, message = ''): void {
    this.input.value = nickname;
    this.live = message !== '';
    this.setMessage(message);
    this.root.hidden = false;
    this.app.classList.add('welcome-open');
    // Keyboard focus on desktop; on touch screens wait for a tap (no keyboard popping up).
    if (matchMedia('(pointer: fine)').matches) {
      this.input.focus();
      this.input.select();
    }
  }

  hide(): void {
    this.root.hidden = true;
    this.app.classList.remove('welcome-open');
    this.input.blur();
  }

  private setMessage(text: string): void {
    this.message.textContent = text;
    this.message.hidden = text === '';
    this.input.setAttribute('aria-invalid', String(text !== ''));
  }
}
