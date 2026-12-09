import {
  applyPreset,
  COLLECTIONS,
  COSMETICS,
  DEFAULT_LOOKS,
  DEFAULT_SPECIES,
  isSpecies,
  ITEM_SLOTS,
  itemFits,
  itemsFor,
  matchesPreset,
  normalizeLook,
  PRESETS,
  sameLook,
  sanitizeLook,
  slotFits,
  slotName,
  SPECIES,
  type CollectionId,
  type CosmeticItem,
  type CostumePreset,
  type ItemSlot,
  type Look,
  type SpeciesId,
} from '../../shared/cosmetics.ts';
import { normalizeNickname, nicknameMessage } from '../../shared/nickname';
import { bodySwatchGradient } from '../character/cosmetics/bodyColors';
import { CharacterPreview } from './CharacterPreview';

/** Player-facing game name (Phase 3.12 rebranding). */
export const GAME_NAME = 'Aliens vs. Zombies';

// Storage keys keep their Phase 3.x names, so saved nicknames and appearances carry over.
const NICK_KEY = 'koreez-town.nickname';
/**
 * Saved appearance. Version 2 (Phase 3.12): `{ v: 2, species, looks: { alien, zombie } }`, one look
 * per species, so switching species back and forth keeps both. Version 1 (Phase 3.8):
 * `{ v: 1, look: { body, hat, … } }`, a look from before the species, read as an alien.
 */
const LOOK_KEY = 'koreez-town.look';
const LOOK_VERSION = 2;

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

export interface SavedLooks {
  species: SpeciesId;
  looks: Record<SpeciesId, Look>;
}

/** Phase 3.8 eyewear on an alien: the closest one-eyed goggles. */
const LEGACY_GLASSES: Record<string, string> = { sunglasses: 'mono-shades', 'round-glasses': 'space-goggles', 'pixel-glasses': 'pixel-monocle' };

/** A Phase 3.8 appearance (no species), as an alien. Its default peach becomes the default purple. */
function migrateLegacy(value: unknown): Look {
  const raw = value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
  if (raw.body === 'original' || raw.body === undefined) raw.body = DEFAULT_LOOKS.alien.body;
  if (typeof raw.glasses === 'string' && LEGACY_GLASSES[raw.glasses]) raw.glasses = LEGACY_GLASSES[raw.glasses];
  raw.species = 'alien';
  return sanitizeLook(raw);
}

/**
 * Saved appearances of both species and the one chosen last. Broken, outdated or unknown values
 * never fail: each slot that isn't a known item for its species falls back to that species' default.
 */
export function loadLooks(): SavedLooks {
  const fresh = (): SavedLooks => ({ species: DEFAULT_SPECIES, looks: { alien: { ...DEFAULT_LOOKS.alien }, zombie: { ...DEFAULT_LOOKS.zombie } } });
  try {
    const raw = localStorage.getItem(LOOK_KEY);
    if (!raw) return fresh();
    const data = JSON.parse(raw) as Record<string, unknown> | null;
    const out = fresh();
    if (data && typeof data === 'object' && data.v === LOOK_VERSION && data.looks && typeof data.looks === 'object') {
      const looks = data.looks as Record<string, unknown>;
      for (const s of SPECIES) {
        if (looks[s.id] === undefined) continue;
        const l = sanitizeLook({ ...(looks[s.id] as object), species: s.id });
        out.looks[s.id] = l;
      }
      if (isSpecies(data.species)) out.species = data.species;
      return out;
    }
    // Version 1 (or older: the bare look).
    out.looks.alien = migrateLegacy(data && typeof data === 'object' && 'look' in data ? data.look : data);
    return out;
  } catch {
    return fresh();
  }
}

/** The appearance to play with: the saved look of the species chosen last. */
export function loadLook(): Look {
  const s = loadLooks();
  return { ...s.looks[s.species] };
}

export function saveLooks(saved: SavedLooks): void {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify({ v: LOOK_VERSION, species: saved.species, looks: saved.looks }));
  } catch { /* storage disabled: just not remembered */ }
}

type Mode = 'welcome' | 'edit';
type Step = 'entry' | 'species' | 'customize';
/**
 * What the customization screen may do with the species (Phase 3.16.1, from the room's mode):
 * `free` switch species (Free-for-All, and outside rooms), `locked` keep the one the team decides,
 * `both` edit either look without choosing one (modes where the server assigns the species).
 */
export type SpeciesEdit = 'free' | 'locked' | 'both';
type Filter = 'all' | CollectionId;

interface ItemButton {
  el: HTMLButtonElement;
  slot: ItemSlot;
  item: CosmeticItem;
}

interface PresetButton {
  el: HTMLButtonElement;
  preset: CostumePreset;
}

interface SpeciesCard {
  id: SpeciesId;
  el: HTMLElement;
  stage: HTMLElement;
  choose: HTMLButtonElement;
  preview: CharacterPreview;
}

/**
 * Welcome screen and character customization (Phase 3.4, redesigned in Phase 3.8; species in
 * Phase 3.12; mode-first entry in Phase 3.16.1).
 *
 * - Entry (Phase 3.16.1, the normal start): a small card with the nickname, Play (to the game
 *   modes) and Settings. No species choice here: the player chooses it in the room, where the
 *   mode decides what can be chosen (src/ui/characterPolicy.ts). The saved nickname and looks are
 *   restored, so a returning player just presses Play.
 *
 * Quick play (`?quickplay`, development and tests) has no lobby, so its welcome keeps the species
 * step below as the first screen.
 *
 * - Step 1, species: two cards, Alien and Zombie, each with its own live 3D preview (drag to turn
 *   it). Choosing one opens step 2. The nickname and the continue button ("Choose game mode", to
 *   the multiplayer lobby since Phase 3.14) are here too: returning players go straight on with the
 *   species and look they played last.
 * - Step 2, customization: big 3D preview on the left; nickname, costumes, colours and every slot
 *   of that species on the right; Randomize, Reset appearance and Enter Town. "Change species"
 *   goes back to step 1.
 * - Edit mode (in-game "Customize character"): step 2 without the nickname (species can still be
 *   changed); Apply sends the new look to everyone, Cancel (or Esc) leaves the applied one untouched.
 *
 * The option buttons are generated from the shared cosmetic registry, so new items and new
 * collections appear here without changes to this file.
 */
export class Welcome {
  /** Continue with a valid nickname and the chosen appearance (already saved): to the lobby (Phase 3.14). */
  onPlay: ((name: string, look: Look) => void) | null = null;
  /** The continue button's text in welcome mode (`?quickplay` goes straight into a game: "Enter Town"). */
  playLabel = 'Choose game mode ›';
  /** Edit mode: Apply (the look is already saved) or Cancel. */
  onApply: ((look: Look) => void) | null = null;
  onCancel: (() => void) | null = null;
  /** The entry card's Settings button. */
  onSettings: (() => void) | null = null;
  /**
   * Mode-first entry (Phase 3.16.1): welcome mode opens the nickname card. False for quick play,
   * which has no lobby to choose the species in: the species step comes first there.
   */
  entryFlow = true;
  readonly preview = new CharacterPreview();

  private readonly root = document.getElementById('welcome')!;
  private readonly form = document.getElementById('welcome-form') as HTMLFormElement;
  private readonly input = document.getElementById('nickname') as HTMLInputElement;
  private readonly message = document.getElementById('welcome-msg')!;
  private readonly stage = document.getElementById('cz-stage')!;
  private readonly submit = document.getElementById('play') as HTMLButtonElement;
  private readonly cancel = document.getElementById('cz-cancel') as HTMLButtonElement;
  private readonly app = document.getElementById('app')!;
  private readonly nameBlock = document.getElementById('cz-name')!;
  /** After a failed attempt the message follows the typing, so it clears as soon as the name is fine. */
  private live = false;
  private mode: Mode = 'welcome';
  private step: Step = 'species';
  private speciesEdit: SpeciesEdit = 'free';
  private saved: SavedLooks = loadLooks();
  private filter: Filter = 'all';
  private readonly items: ItemButton[] = [];
  private readonly presets: PresetButton[] = [];
  private readonly filterButtons: { el: HTMLButtonElement; id: Filter }[] = [];
  private readonly sections = new Map<string, { root: HTMLElement; title: HTMLElement }>();
  private readonly cards: SpeciesCard[] = [];

  constructor() {
    this.build();
    this.buildCards();
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.mode === 'edit') {
        const look = { ...this.look };
        saveLooks(this.saved);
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
      saveLooks(this.saved);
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
        if (this.step === 'species' && this.speciesEdit !== 'locked') this.setStep('customize');
        else this.cancelEdit();
      }
    });
    document.getElementById('cz-random')!.addEventListener('click', () => this.setLook(this.randomLook()));
    document.getElementById('cz-reset')!.addEventListener('click', () => this.setLook({ ...DEFAULT_LOOKS[this.species] }));
    document.getElementById('cz-reset-view')!.addEventListener('click', () => this.preview.resetRotation());
    document.getElementById('cz-change-species')!.addEventListener('click', () => this.setStep('species'));
    document.getElementById('cz-to-customize')!.addEventListener('click', () => this.setStep('customize'));
    document.getElementById('welcome-settings')!.addEventListener('click', () => this.onSettings?.());
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  get editing(): boolean {
    return this.visible && this.mode === 'edit';
  }

  /** The species selected now. */
  get species(): SpeciesId {
    return this.saved.species;
  }

  private get look(): Look {
    return this.saved.looks[this.saved.species];
  }

  /** The appearance selected on the screen right now (tests). */
  get selected(): Look {
    return { ...this.look };
  }

  /** Both species' looks as edited on the screen (copies). */
  get savedLooks(): SavedLooks {
    return { species: this.saved.species, looks: { alien: { ...this.saved.looks.alien }, zombie: { ...this.saved.looks.zombie } } };
  }

  /** The screen's step and the card previews (tests and screenshots). */
  describe(): { step: Step; species: SpeciesId; speciesEdit: SpeciesEdit; cards: ReturnType<CharacterPreview['describe']>[] } {
    return { step: this.step, species: this.species, speciesEdit: this.speciesEdit, cards: this.cards.map((c) => c.preview.describe()) };
  }

  /** Card preview of a species (screenshots). */
  cardPreview(species: SpeciesId): CharacterPreview | undefined {
    return this.cards.find((c) => c.id === species)?.preview;
  }

  /** Welcome mode: nickname pre-filled (editable), the given appearance, an optional message. */
  show(nickname: string, look: Look, message = ''): void {
    this.speciesEdit = 'free';
    this.setMode('welcome');
    this.input.value = nickname;
    this.live = message !== '';
    this.setMessage(message);
    this.open(look, this.entryFlow ? 'entry' : 'species');
    // Keyboard focus on desktop; on touch screens wait for a tap (no keyboard popping up).
    if (matchMedia('(pointer: fine)').matches) {
      this.input.focus();
      this.input.select();
    }
  }

  /**
   * Edit mode (in the game, or from a room's lobby): starts from the appearance the player has now.
   * `species` says what may happen to the species (Phase 3.16.1: from the room's mode).
   */
  edit(look: Look, species: SpeciesEdit = 'free'): void {
    this.speciesEdit = species;
    this.setMode('edit');
    this.open(look, 'customize');
    this.submit.focus({ preventScroll: true });
  }

  hide(): void {
    this.root.hidden = true;
    this.app.classList.remove('welcome-open');
    this.input.blur();
    this.closePreviews();
  }

  /** Draws the 3D previews shown (once per frame, after the town). */
  renderPreview(...args: Parameters<CharacterPreview['render']>): void {
    this.preview.render(...args);
    for (const c of this.cards) c.preview.render(...args);
  }

  /** Compiles the previews' shaders (their lights differ from the town's). */
  async compilePreviews(...args: Parameters<CharacterPreview['compile']>): Promise<void> {
    await this.preview.compile(...args);
    for (const c of this.cards) await c.preview.compile(...args);
  }

  /** Selects a whole appearance (presets, Randomize, Reset; tests); its species becomes the selected one. */
  setLook(look: Look): void {
    const l = normalizeLook(look);
    this.saved.looks[l.species] = l;
    const speciesChanged = l.species !== this.saved.species;
    this.saved.species = l.species;
    this.preview.setLook(l);
    this.cards.find((c) => c.id === l.species)?.preview.setLook(l);
    if (speciesChanged) this.applySpecies();
    this.refresh();
  }

  /** Picks a species (its saved look) and goes on to customize it. */
  chooseSpecies(species: SpeciesId, customize = true): void {
    this.setLook(this.saved.looks[species]);
    if (customize) this.setStep('customize');
  }

  private open(look: Look, step: Step): void {
    // The other species keeps the look saved on this computer.
    this.saved = loadLooks();
    const l = normalizeLook(look);
    this.saved.looks[l.species] = l;
    this.saved.species = l.species;
    this.root.hidden = false;
    this.app.classList.add('welcome-open');
    this.applySpecies();
    this.refresh();
    this.setStep(step);
  }

  private closePreviews(): void {
    this.preview.close();
    for (const c of this.cards) c.preview.close();
  }

  /** Shows one of the steps (and opens only its previews). */
  private setStep(step: Step): void {
    if (step === 'species' && this.speciesEdit === 'locked') step = 'customize';
    this.step = step;
    this.root.dataset.step = step;
    document.getElementById('cz-entry-step')!.hidden = step !== 'entry';
    document.getElementById('cz-species-step')!.hidden = step !== 'species';
    document.getElementById('cz-customize-step')!.hidden = step !== 'customize';
    // The nickname belongs to whichever step is shown (welcome mode only).
    const host = document.getElementById(step === 'entry' ? 'cz-entry-name' : step === 'species' ? 'cz-species-name' : 'cz-panel-name')!;
    if (this.nameBlock.parentElement !== host) host.append(this.nameBlock);
    this.nameBlock.hidden = this.mode === 'edit';
    // Play sits on the entry card, otherwise in the footer (after Cancel, before the audio popover).
    if (step === 'entry') {
      const entry = document.getElementById('cz-entry-actions')!;
      if (this.submit.parentElement !== entry) entry.append(this.submit);
    } else if (this.submit.previousElementSibling !== this.cancel) this.cancel.after(this.submit);
    document.getElementById('cz-edit-head')!.hidden = this.mode !== 'edit' || step !== 'customize';
    for (const id of ['cz-random', 'cz-reset']) document.getElementById(id)!.hidden = step !== 'customize';
    document.getElementById('cz-change-species')!.hidden = this.speciesEdit === 'locked';
    this.closePreviews();
    if (!this.visible) return;
    if (step === 'species') {
      for (const c of this.cards) c.preview.open(c.stage, this.saved.looks[c.id]);
    } else if (step === 'customize') {
      this.preview.open(this.stage, this.look);
    }
  }

  private cancelEdit(): void {
    if (this.mode !== 'edit' || !this.visible) return;
    this.hide();
    this.onCancel?.();
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.root.classList.toggle('editing', mode === 'edit');
    document.getElementById('cz-edit-head')!.hidden = mode !== 'edit';
    document.getElementById('cz-title')!.textContent = mode === 'edit' ? 'Customize character' : GAME_NAME;
    document.getElementById('cz-species-sub')!.textContent =
      mode !== 'edit'
        ? 'Choose your species and a nickname, then pick a game mode.'
        : this.speciesEdit === 'both'
          ? 'Prepare both looks: the server decides which species you play when the round starts.'
          : 'Switch species: each one keeps its own look. Everyone sees the change when you press Apply.';
    document.getElementById('cz-change-species')!.lastChild!.textContent = this.speciesEdit === 'both' ? ' Other species' : ' Change species';
    this.cancel.hidden = mode !== 'edit';
    if (mode === 'edit') this.submit.textContent = 'Apply';
    else if (this.entryFlow) {
      // "Play", with where it leads underneath.
      this.submit.innerHTML = '<span class="play-main">Play <span aria-hidden="true">›</span></span><span class="play-sub">Choose a game mode</span>';
    } else this.submit.textContent = this.playLabel;
  }

  private setMessage(text: string): void {
    this.message.textContent = text;
    this.message.hidden = text === '';
    this.input.setAttribute('aria-invalid', String(text !== ''));
  }

  // --- Species cards -------------------------------------------------------------------

  private buildCards(): void {
    const box = document.getElementById('cz-cards')!;
    for (const s of SPECIES) {
      const el = document.createElement('div');
      el.className = 'cz-card';
      el.dataset.species = s.id;
      const stage = document.createElement('div');
      stage.className = 'cz-card-stage';
      stage.setAttribute('role', 'img');
      stage.setAttribute('aria-label', `${s.name} preview. Drag to turn it around.`);
      const hint = document.createElement('div');
      hint.className = 'cz-stage-hint';
      hint.setAttribute('aria-hidden', 'true');
      hint.textContent = 'Drag to rotate';
      const name = document.createElement('h2');
      name.className = 'cz-card-name';
      name.innerHTML = `<span aria-hidden="true">${s.icon}</span> ${s.name}`;
      const tag = document.createElement('p');
      tag.className = 'cz-card-tag';
      tag.textContent = s.tagline;
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'cz-btn cz-choose';
      choose.textContent = `Choose ${s.name}`;
      choose.addEventListener('click', () => this.chooseSpecies(s.id));
      const wrap = document.createElement('div');
      wrap.className = 'cz-card-stage-wrap';
      wrap.append(stage, hint);
      const badge = document.createElement('span');
      badge.className = 'cz-card-badge';
      badge.textContent = 'Last played';
      wrap.append(badge);
      const info = document.createElement('div');
      info.className = 'cz-card-info';
      info.append(name, tag, choose);
      el.append(wrap, info);
      // Selecting from the card's text (not the preview: dragging it only turns the character).
      info.addEventListener('click', (e) => {
        if (e.target !== choose) this.chooseSpecies(s.id);
      });
      box.append(el);
      this.cards.push({ id: s.id, el, stage, choose, preview: new CharacterPreview() });
    }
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
    // Costume presets (every costume fits both species).
    const presets = section('Costumes', 'cz-presets');
    for (const p of PRESETS) {
      const b = button('cz-preset', p.icon, p.name);
      b.dataset.collection = p.collection;
      b.addEventListener('click', () => this.setLook(applyPreset(this.look, p)));
      presets.grid.append(b);
      this.presets.push({ el: b, preset: p });
    }
    this.sections.set('presets', { root: presets.root, title: presets.title });
    box.append(presets.root);

    // Body / skin colours: gradient swatches.
    const body = section(slotName('body', this.species), 'cz-swatches');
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
    this.sections.set('body', { root: body.root, title: body.title });
    box.append(body.root);

    // One row of choices per item slot (the species' own slots first: horns / hair, then the rest).
    const order: ItemSlot[] = ['horns', 'hair', 'jacket', 'hat', 'glasses', 'headphones', 'face', 'clothing', 'back'];
    for (const slot of order) {
      const s = section(slotName(slot, this.species), 'cz-chips');
      for (const item of COSMETICS[slot] as readonly CosmeticItem[]) {
        const b = button('cz-chip', item.icon, item.name);
        b.dataset.collection = item.id === 'none' ? '' : item.collection;
        if (item.id === 'none') b.classList.add('none');
        b.addEventListener('click', () => this.setSlot(slot, item.id));
        s.grid.append(b);
        this.items.push({ el: b, slot, item });
      }
      this.sections.set(slot, { root: s.root, title: s.title });
      box.append(s.root);
    }
    this.setFilter('all');
  }

  private setSlot(slot: ItemSlot, id: string): void {
    this.setLook({ ...this.look, [slot]: id } as Look);
  }

  /** Shows the selected species' options (titles, colours, its own slots). */
  private applySpecies(): void {
    const species = this.species;
    this.root.dataset.species = species;
    const info = SPECIES.find((s) => s.id === species)!;
    document.getElementById('cz-species-label')!.innerHTML = `<span aria-hidden="true">${info.icon}</span> ${info.name}`;
    document.getElementById('cz-to-customize')!.innerHTML = `Customize your ${info.name.toLowerCase()} <span aria-hidden="true">›</span>`;
    this.stage.setAttribute('aria-label', `Your ${info.name.toLowerCase()}. Drag to turn it around.`);
    for (const slot of ITEM_SLOTS) {
      const sec = this.sections.get(slot);
      if (sec) sec.title.textContent = slotName(slot, species);
    }
    for (const c of this.cards) {
      const on = c.id === species;
      c.el.classList.toggle('selected', on);
      c.el.setAttribute('aria-current', String(on));
    }
    this.applyFilter();
  }

  /** Collection tabs. */
  private setFilter(filter: Filter): void {
    this.filter = filter;
    this.root.dataset.collection = filter;
    for (const f of this.filterButtons) f.el.setAttribute('aria-pressed', String(f.id === filter));
    this.applyFilter();
  }

  /**
   * Shows the species' options from the tab's collection: its costumes and items, plus "None", the
   * colours and whatever is worn now (the Snowman's top hat stays visible, and selected, in the
   * Christmas tab). Slots the species doesn't have are hidden.
   */
  private applyFilter(): void {
    const filter = this.filter;
    const species = this.species;
    const shown = (collection: string) => filter === 'all' || collection === '' || collection === filter;
    for (const p of this.presets) p.el.hidden = !shown(p.preset.collection);
    for (const b of this.items) {
      const fits = itemFits(b.slot, b.item, species);
      if (b.slot === 'body') b.el.hidden = !fits;
      else b.el.hidden = !fits || (!shown(b.el.dataset.collection ?? '') && this.look[b.slot] !== b.item.id);
    }
    // Hide a slot the species doesn't have, or with nothing from this collection (only "None" left).
    for (const slot of ITEM_SLOTS) {
      if (slot === 'body') continue;
      const any = slotFits(slot, species) && this.items.some((b) => b.slot === slot && b.item.id !== 'none' && !b.el.hidden);
      this.sections.get(slot)!.root.hidden = !any;
    }
  }

  /** Marks what is selected: items worn, and a costume when the look is exactly that costume. */
  private refresh(): void {
    for (const b of this.items) b.el.setAttribute('aria-pressed', String(this.look[b.slot] === b.item.id));
    for (const p of this.presets) p.el.setAttribute('aria-pressed', String(matchesPreset(this.look, p.preset)));
    this.applyFilter();
  }

  /** A random appearance of the species from the collection shown (any colour), never the current one. */
  private randomLook(): Look {
    const species = this.species;
    const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
    for (let tries = 0; tries < 20; tries++) {
      const next = { ...DEFAULT_LOOKS[species] } as Record<string, string>;
      for (const slot of ITEM_SLOTS) {
        const options = itemsFor(slot, species).filter(
          (c) => slot === 'body' || slot === 'horns' || slot === 'hair' || c.id === 'none' || this.filter === 'all' || c.collection === this.filter,
        );
        if (options.length) next[slot] = pick(options).id;
      }
      const look = normalizeLook(next as unknown as Look);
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

function section(title: string, gridClass: string): { root: HTMLElement; grid: HTMLElement; title: HTMLElement } {
  const root = document.createElement('section');
  root.className = 'cz-section';
  const h = document.createElement('h3');
  h.textContent = title;
  const grid = document.createElement('div');
  grid.className = gridClass;
  root.append(h, grid);
  return { root, grid, title: h };
}
