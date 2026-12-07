import {
  applyPreset,
  COLLECTIONS,
  COSMETICS,
  DEFAULT_LOOK,
  LOOK_SLOTS,
  matchesPreset,
  PRESETS,
  sameLook,
  sanitizeLook,
  SLOT_NAMES,
  type CollectionId,
  type CosmeticItem,
  type CostumePreset,
  type Look,
  type LookSlot,
} from '../../shared/cosmetics.ts';
import { normalizeNickname, nicknameMessage } from '../../shared/nickname';
import { bodySwatchGradient } from '../character/cosmetics/bodyColors';
import { CharacterPreview } from './CharacterPreview';

const NICK_KEY = 'koreez-town.nickname';
/** Saved appearance (Phase 3.8): `{ v: LOOK_VERSION, look: { body, hat, … } }`. */
const LOOK_KEY = 'koreez-town.look';
const LOOK_VERSION = 1;

/** The preferred nickname from earlier visits ('' if none or no longer valid). */
export function loadNickname(): string {
  try {
    const r = normalizeNickname(localStorage.getItem(NICK_KEY));
    return r.ok ? r.name : '';
  } catch {
    return '';
  }
}

function saveNickname(name: string): void {
  try {
    localStorage.setItem(NICK_KEY, name);
  } catch { /* storage disabled: just not remembered */ }
}

/**
 * The saved appearance, or Original Koreez. Broken, outdated or unknown values never fail: each
 * slot that isn't a known item (renamed or removed items, other versions, hand-edited storage)
 * falls back to its Original Koreez value.
 */
export function loadLook(): Look {
  try {
    const raw = localStorage.getItem(LOOK_KEY);
    if (!raw) return { ...DEFAULT_LOOK };
    const data: unknown = JSON.parse(raw);
    const look = data !== null && typeof data === 'object' && 'look' in data ? (data as { look: unknown }).look : data;
    return sanitizeLook(look);
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

export function saveLook(look: Look): void {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify({ v: LOOK_VERSION, look }));
  } catch { /* storage disabled: just not remembered */ }
}

type Mode = 'welcome' | 'edit';
type Filter = 'all' | CollectionId;

interface ItemButton {
  el: HTMLButtonElement;
  slot: LookSlot;
  item: CosmeticItem;
}

interface PresetButton {
  el: HTMLButtonElement;
  preset: CostumePreset;
}

const ACCESSORY_SLOTS = LOOK_SLOTS.filter((s) => s !== 'body');

/**
 * Welcome screen and character customization (Phase 3.4, redesigned in Phase 3.8).
 *
 * - Welcome mode (before entering the town): 3D preview on the left; nickname, costumes, body
 *   colours and every accessory slot on the right; Randomize, Reset appearance and Enter Town.
 * - Edit mode (in-game "Customize character"): the same screen without the nickname; Apply sends
 *   the new look to everyone, Cancel (or Esc) leaves the applied one untouched.
 *
 * The option buttons are generated from the shared cosmetic registry, so new items and new
 * collections appear here without changes to this file.
 */
export class Welcome {
  /** Enter Town with a valid nickname and the chosen appearance (already saved). */
  onPlay: ((name: string, look: Look) => void) | null = null;
  /** Edit mode: Apply (the look is already saved) or Cancel. */
  onApply: ((look: Look) => void) | null = null;
  onCancel: (() => void) | null = null;
  readonly preview = new CharacterPreview();

  private readonly root = document.getElementById('welcome')!;
  private readonly form = document.getElementById('welcome-form') as HTMLFormElement;
  private readonly input = document.getElementById('nickname') as HTMLInputElement;
  private readonly message = document.getElementById('welcome-msg')!;
  private readonly stage = document.getElementById('cz-stage')!;
  private readonly submit = document.getElementById('play') as HTMLButtonElement;
  private readonly cancel = document.getElementById('cz-cancel') as HTMLButtonElement;
  private readonly app = document.getElementById('app')!;
  /** After a failed attempt the message follows the typing, so it clears as soon as the name is fine. */
  private live = false;
  private mode: Mode = 'welcome';
  private look: Look = { ...DEFAULT_LOOK };
  private filter: Filter = 'all';
  private readonly items: ItemButton[] = [];
  private readonly presets: PresetButton[] = [];
  private readonly filterButtons: { el: HTMLButtonElement; id: Filter }[] = [];
  private readonly sections = new Map<string, HTMLElement>();

  constructor() {
    this.build();
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.mode === 'edit') {
        const look = { ...this.look };
        saveLook(look);
        this.hide();
        this.onApply?.(look);
        return;
      }
      const r = normalizeNickname(this.input.value);
      if (!r.ok) {
        this.live = true;
        this.setMessage(nicknameMessage(r.error));
        this.input.focus();
        return;
      }
      this.input.value = r.name;
      saveNickname(r.name);
      const look = { ...this.look };
      saveLook(look);
      this.hide();
      this.onPlay?.(r.name, look);
    });
    this.input.addEventListener('input', () => {
      if (!this.live) return;
      const r = normalizeNickname(this.input.value);
      this.setMessage(r.ok ? '' : nicknameMessage(r.error));
    });
    this.cancel.addEventListener('click', () => this.cancelEdit());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.editing) {
        e.preventDefault();
        this.cancelEdit();
      }
    });
    document.getElementById('cz-random')!.addEventListener('click', () => this.setLook(this.randomLook()));
    document.getElementById('cz-reset')!.addEventListener('click', () => this.setLook({ ...DEFAULT_LOOK }));
    document.getElementById('cz-reset-view')!.addEventListener('click', () => this.preview.resetRotation());
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  get editing(): boolean {
    return this.visible && this.mode === 'edit';
  }

  /** The appearance selected on the screen right now (tests). */
  get selected(): Look {
    return { ...this.look };
  }

  /** Welcome mode: nickname pre-filled (editable), the given appearance, an optional message. */
  show(nickname: string, look: Look, message = ''): void {
    this.setMode('welcome');
    this.input.value = nickname;
    this.live = message !== '';
    this.setMessage(message);
    this.open(look);
    // Keyboard focus on desktop; on touch screens wait for a tap (no keyboard popping up).
    if (matchMedia('(pointer: fine)').matches) {
      this.input.focus();
      this.input.select();
    }
  }

  /** Edit mode (in-game): starts from the appearance the player has now. */
  edit(look: Look): void {
    this.setMode('edit');
    this.open(look);
    this.submit.focus({ preventScroll: true });
  }

  hide(): void {
    this.root.hidden = true;
    this.app.classList.remove('welcome-open');
    this.input.blur();
    this.preview.close();
  }

  /** Draws the 3D preview (once per frame, after the town). */
  renderPreview(...args: Parameters<CharacterPreview['render']>): void {
    this.preview.render(...args);
  }

  /** Selects a whole appearance (presets, Randomize, Reset; tests). */
  setLook(look: Look): void {
    this.look = { ...look };
    this.preview.setLook(this.look);
    this.refresh();
  }

  private open(look: Look): void {
    this.look = { ...look };
    this.root.hidden = false;
    this.app.classList.add('welcome-open');
    this.refresh();
    this.preview.open(this.stage, this.look);
  }

  private cancelEdit(): void {
    if (this.mode !== 'edit' || !this.visible) return;
    this.hide();
    this.onCancel?.();
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.root.classList.toggle('editing', mode === 'edit');
    document.getElementById('cz-name')!.hidden = mode === 'edit';
    document.getElementById('cz-edit-head')!.hidden = mode !== 'edit';
    document.getElementById('cz-title')!.textContent = mode === 'edit' ? 'Customize character' : 'Koreez Town';
    this.cancel.hidden = mode !== 'edit';
    this.submit.textContent = mode === 'edit' ? 'Apply' : 'Enter Town';
  }

  private setMessage(text: string): void {
    this.message.textContent = text;
    this.message.hidden = text === '';
    this.input.setAttribute('aria-invalid', String(text !== ''));
  }

  // --- Options (generated from the registry) ------------------------------------------

  private build(): void {
    const tabs = document.getElementById('cz-collections')!;
    const filters: { id: Filter; label: string; icon: string }[] = [
      { id: 'all', label: 'All', icon: '✨' },
      ...COLLECTIONS.map((c) => ({ id: c.id, label: c.name, icon: c.icon })),
    ];
    for (const f of filters) {
      const b = button('cz-tab', f.icon, f.label);
      b.dataset.collection = f.id;
      b.addEventListener('click', () => this.setFilter(f.id));
      tabs.append(b);
      this.filterButtons.push({ el: b, id: f.id });
    }

    const box = document.getElementById('cz-sections')!;
    // Costume presets.
    const presets = section('Costumes', 'cz-presets');
    for (const p of PRESETS) {
      const b = button('cz-preset', p.icon, p.name);
      b.dataset.collection = p.collection;
      b.addEventListener('click', () => this.setLook(applyPreset(this.look, p)));
      presets.grid.append(b);
      this.presets.push({ el: b, preset: p });
    }
    this.sections.set('presets', presets.root);
    box.append(presets.root);

    // Body colours: gradient swatches.
    const body = section(SLOT_NAMES.body, 'cz-swatches');
    for (const item of COSMETICS.body) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cz-swatch';
      b.title = item.name;
      b.setAttribute('aria-label', item.name);
      b.style.setProperty('--swatch', bodySwatchGradient(item.id));
      b.addEventListener('click', () => this.setSlot('body', item.id));
      body.grid.append(b);
      this.items.push({ el: b, slot: 'body', item });
    }
    this.sections.set('body', body.root);
    box.append(body.root);

    // One row of choices per accessory slot.
    for (const slot of ACCESSORY_SLOTS) {
      const s = section(SLOT_NAMES[slot], 'cz-chips');
      for (const item of COSMETICS[slot] as readonly CosmeticItem[]) {
        const b = button('cz-chip', item.icon, item.name);
        b.dataset.collection = item.id === 'none' ? '' : item.collection;
        if (item.id === 'none') b.classList.add('none');
        b.addEventListener('click', () => this.setSlot(slot, item.id));
        s.grid.append(b);
        this.items.push({ el: b, slot, item });
      }
      this.sections.set(slot, s.root);
      box.append(s.root);
    }
    this.setFilter('all');
  }

  private setSlot(slot: LookSlot, id: string): void {
    this.setLook({ ...this.look, [slot]: id } as Look);
  }

  /** Collection tabs. */
  private setFilter(filter: Filter): void {
    this.filter = filter;
    this.root.dataset.collection = filter;
    for (const f of this.filterButtons) f.el.setAttribute('aria-pressed', String(f.id === filter));
    this.applyFilter();
  }

  /**
   * Shows the tab's collection: its costumes and items, plus "None", the body colours and whatever is
   * worn now (the Snowman's top hat stays visible, and selected, in the Christmas tab).
   */
  private applyFilter(): void {
    const filter = this.filter;
    const shown = (collection: string) => filter === 'all' || collection === '' || collection === filter;
    for (const p of this.presets) p.el.hidden = !shown(p.preset.collection);
    for (const b of this.items) {
      if (b.slot !== 'body') b.el.hidden = !shown(b.el.dataset.collection ?? '') && this.look[b.slot] !== b.item.id;
    }
    // Hide a slot with nothing from this collection (only "None" left).
    for (const slot of ACCESSORY_SLOTS) {
      const any = this.items.some((b) => b.slot === slot && b.item.id !== 'none' && !b.el.hidden);
      this.sections.get(slot)!.hidden = !any;
    }
  }

  /** Marks what is selected: items worn, and a costume when the look is exactly that costume. */
  private refresh(): void {
    for (const b of this.items) b.el.setAttribute('aria-pressed', String(this.look[b.slot] === b.item.id));
    for (const p of this.presets) p.el.setAttribute('aria-pressed', String(matchesPreset(this.look, p.preset)));
    if (this.filter !== 'all') this.applyFilter();
  }

  /** A random appearance from the collection shown (any body colour), never the current one. */
  private randomLook(): Look {
    const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
    for (let tries = 0; tries < 20; tries++) {
      const next = {} as Record<LookSlot, string>;
      for (const slot of LOOK_SLOTS) {
        const options = (COSMETICS[slot] as readonly CosmeticItem[]).filter(
          (c) => slot === 'body' || c.id === 'none' || this.filter === 'all' || c.collection === this.filter,
        );
        next[slot] = pick(options).id;
      }
      const look = sanitizeLook(next);
      if (!sameLook(look, this.look)) return look;
    }
    return { ...this.look };
  }
}

function button(className: string, icon: string, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  if (icon) {
    const i = document.createElement('span');
    i.className = 'cz-ico';
    i.setAttribute('aria-hidden', 'true');
    i.textContent = icon;
    b.append(i);
  }
  const t = document.createElement('span');
  t.className = 'cz-label';
  t.textContent = label;
  b.append(t);
  return b;
}

function section(title: string, gridClass: string): { root: HTMLElement; grid: HTMLElement } {
  const root = document.createElement('section');
  root.className = 'cz-section';
  const h = document.createElement('h3');
  h.textContent = title;
  const grid = document.createElement('div');
  grid.className = gridClass;
  root.append(h, grid);
  return { root, grid };
}
