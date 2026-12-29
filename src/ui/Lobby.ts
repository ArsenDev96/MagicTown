import { applyPreset, DEFAULT_LOOKS, PRESETS, sanitizeLook, SPECIES, type Look, type SpeciesId } from '../../shared/cosmetics.ts';
import { DEFAULT_MODE, MODE_LIST, MODES, type ModeDefinition, type ModeId } from '../../shared/modes.ts';
import {
  defaultRoomSettings,
  normalizeRoomCode,
  parseRoomSettings,
  ROOM_CODE_LENGTH,
  startProblem,
  type RoomMemberView,
  type RoomReply,
  type RoomSettings,
  type RoomView,
} from '../../shared/rooms.ts';
import { ROUND_DURATIONS, ROUND_TEST_DURATIONS, roundLabel, UNLIMITED } from '../../shared/rounds.ts';
import { TEAM_IDS, TEAM_SPECIES } from '../../shared/abilities.ts';
import type { TeamId } from '../../shared/modes.ts';
import { DEFAULT_WEAPON, isWeaponId, WEAPON_IDS, WEAPONS, type WeaponId } from '../../shared/weapons.ts';
import { bodySwatch } from '../character/cosmetics/bodyColors';
import { ABILITY_ICON, TEAM_ICON, TEAM_NAME } from './teamIcons';
import type { RoomClient } from '../net/RoomClient';
import { avatarKey, avatarSpec, type Figure, type PortraitStudio } from './Portraits';
import { CharacterPreview } from './CharacterPreview';
import { characterPolicy, lobbySpecies, policyText, selectionProblem, type CharacterPolicy } from './characterPolicy';

type Screen = 'modes' | 'create' | 'join' | 'room';
export type LobbyLink = 'connecting' | 'connected' | 'offline';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const preset = (id: string) => PRESETS.find((p) => p.id === id)!;
const A = DEFAULT_LOOKS.alien;
const Z = DEFAULT_LOOKS.zombie;

/**
 * Mode-card illustrations (Phase 3.13): the game's own characters, posed. Free-for-All: a scramble
 * of both species; Aliens vs. Zombies: face-off; Survival: two aliens running from the horde.
 */
const MODE_ART: Record<ModeId, { colors: [string, string, string]; figures: Figure[] }> = {
  'free-for-all': {
    colors: ['#ffd9b0', '#fff3e2', '#ffc6a6'],
    figures: [
      { look: applyPreset({ ...A, body: 'ocean' }, preset('cool')), x: -1.05, z: -0.35, yaw: 0.95, pose: 'run' },
      { look: applyPreset(Z, preset('cowboy')), x: 0, z: 0.25, yaw: -0.35, pose: 'swing' },
      { look: { ...A, body: 'golden', horns: 'antennae' } as Look, x: 1.05, z: -0.35, yaw: -1.0, pose: 'run' },
    ],
  },
  'aliens-vs-zombies': {
    colors: ['#d8c6ff', '#f4f0ff', '#c6efb2'],
    figures: [
      { look: A, x: -0.62, yaw: 1.25, pose: 'swing' },
      { look: Z, x: 0.62, yaw: -1.25, pose: 'swing' },
    ],
  },
  survival: {
    colors: ['#ffcf9e', '#fff1dc', '#b8e0a6'],
    figures: [
      { look: A, x: -0.95, z: -0.3, yaw: 1.3, pose: 'run' },
      { look: { ...A, body: 'golden' } as Look, x: -0.1, z: -0.5, yaw: 1.2, pose: 'run' },
      { look: { ...Z, body: 'lime' } as Look, x: 1.0, z: 0.1, yaw: -1.35, pose: 'swing' },
      { look: Z, x: 1.55, z: -0.45, yaw: -1.3, pose: 'run' },
    ],
  },
};

/** The length chip of a mode: a clock for timed modes, the wave count for Survival. */
const lengthChip = (m: ModeDefinition) => (m.rules.teams === 'survival' ? { icon: '🌊', text: 'Endless waves' } : { icon: '⏱', text: roundLabel(m.roundSeconds) });

/** "5 minutes", "1 minute", "Unlimited" (the round-length choices). */
const durationName = (seconds: number) =>
  seconds === UNLIMITED ? 'Unlimited' : seconds % 60 === 0 ? `${seconds / 60} minute${seconds === 60 ? '' : 's'}` : `${seconds} seconds (test)`;
const speciesLabel = (s: SpeciesId) => {
  const info = SPECIES.find((x) => x.id === s)!;
  return `${info.icon} ${info.name}`;
};

/** The create form's last choices per mode (Phase 3.16.1: returning players start from them). */
const CREATE_KEY = 'avz.create.v1';
function loadCreatePrefs(): { last: ModeId | null; settings: Partial<Record<ModeId, Pick<RoomSettings, 'maxPlayers' | 'roundSeconds'>>> } {
  try {
    const raw = JSON.parse(localStorage.getItem(CREATE_KEY) ?? 'null') as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return { last: null, settings: {} };
    const last = MODE_LIST.find((m) => m.id === raw.last && m.available)?.id ?? null;
    const settings: Partial<Record<ModeId, Pick<RoomSettings, 'maxPlayers' | 'roundSeconds'>>> = {};
    const saved = raw.settings && typeof raw.settings === 'object' ? (raw.settings as Record<string, unknown>) : {};
    for (const m of MODE_LIST) {
      const r = parseRoomSettings(saved[m.id] ?? {}, defaultRoomSettings(m.id), 0);
      if (r.ok) settings[m.id] = { maxPlayers: r.settings.maxPlayers, roundSeconds: r.settings.roundSeconds };
    }
    return { last, settings };
  } catch {
    return { last: null, settings: {} };
  }
}

/** Room settings fields (mode, capacity, round length, name), used by the create form and the room lobby. */
class SettingsFields {
  readonly root = document.createElement('div');
  /** A field changed (the room lobby sends it at once; the create form waits for Create). */
  onChange: ((patch: Partial<RoomSettings>) => void) | null = null;
  values: RoomSettings = defaultRoomSettings();
  private readonly modes = new Map<ModeId, HTMLButtonElement>();
  private readonly max: HTMLInputElement;
  private readonly range: HTMLElement;
  private readonly duration: HTMLSelectElement;
  private readonly durationField: HTMLElement;
  private readonly durationNote: HTMLElement;
  private readonly testGroup: HTMLOptGroupElement;
  /** The "Unlimited" round-length choice (hidden in modes without unlimited rounds). */
  private unlimitedOption: HTMLOptionElement | null = null;
  readonly name: HTMLInputElement;
  private readonly steps: HTMLButtonElement[] = [];
  private enabled = true;

  constructor(prefix: string) {
    this.root.className = 'lb-fields';
    const field = (label: string, ...children: HTMLElement[]) => {
      const f = document.createElement('div');
      f.className = 'lb-field';
      const l = document.createElement('span');
      l.className = 'welcome-label';
      l.textContent = label;
      f.append(l, ...children);
      this.root.append(f);
      return l;
    };

    const seg = document.createElement('div');
    seg.className = 'lb-seg';
    seg.setAttribute('role', 'radiogroup');
    for (const m of MODE_LIST) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lb-seg-btn';
      b.dataset.mode = m.id;
      b.setAttribute('role', 'radio');
      b.textContent = m.name;
      if (!m.available) {
        const soon = document.createElement('span');
        soon.className = 'lb-soon';
        soon.textContent = 'Soon';
        b.append(soon);
        b.title = `${m.name}: coming soon`;
      }
      b.addEventListener('click', () => {
        if (!MODES[m.id].available || m.id === this.values.mode) return;
        this.emit({ mode: m.id });
      });
      seg.append(b);
      this.modes.set(m.id, b);
    }
    field('Game mode', seg).id = `${prefix}-mode-label`;
    seg.setAttribute('aria-labelledby', `${prefix}-mode-label`);

    const name = document.createElement('input');
    name.type = 'text';
    name.id = `${prefix}-name`;
    name.maxLength = 40;
    name.spellcheck = false;
    name.addEventListener('change', () => this.emit({ name: name.value }));
    this.name = name;
    const nameLabel = field('Room name');
    nameLabel.append(Object.assign(document.createElement('span'), { className: 'lb-optional', textContent: ' (optional)' }));
    nameLabel.parentElement!.append(name);
    nameLabel.id = `${prefix}-name-label`;
    name.setAttribute('aria-labelledby', nameLabel.id);

    const stepper = document.createElement('div');
    stepper.className = 'lb-stepper';
    const minus = document.createElement('button');
    const plus = document.createElement('button');
    const max = document.createElement('input');
    for (const [b, d, label] of [[minus, -1, 'Fewer players'], [plus, 1, 'More players']] as const) {
      b.type = 'button';
      b.className = 'lb-step';
      b.textContent = d < 0 ? '−' : '+';
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => this.emit({ maxPlayers: this.values.maxPlayers + d }));
      this.steps.push(b);
    }
    max.type = 'number';
    max.id = `${prefix}-max`;
    max.inputMode = 'numeric';
    max.addEventListener('change', () => this.emit({ maxPlayers: Math.round(Number(max.value)) }));
    this.max = max;
    this.range = document.createElement('span');
    this.range.className = 'lb-note';
    stepper.append(minus, max, plus, this.range);
    const maxLabel = field('Maximum players', stepper);
    maxLabel.id = `${prefix}-max-label`;
    max.setAttribute('aria-labelledby', maxLabel.id);

    const duration = document.createElement('select');
    duration.id = `${prefix}-duration`;
    for (const sec of ROUND_DURATIONS) {
      const o = document.createElement('option');
      o.value = String(sec);
      o.textContent = durationName(sec);
      if (sec === UNLIMITED) this.unlimitedOption = o;
      duration.append(o);
    }
    // Short rounds for development and test servers (shown only when the server accepts them).
    this.testGroup = document.createElement('optgroup');
    this.testGroup.label = 'Testing (this server only)';
    for (const sec of ROUND_TEST_DURATIONS) {
      const o = document.createElement('option');
      o.value = String(sec);
      o.textContent = durationName(sec);
      this.testGroup.append(o);
    }
    duration.addEventListener('change', () => this.emit({ roundSeconds: Number(duration.value) }));
    this.duration = duration;
    this.durationNote = document.createElement('span');
    this.durationNote.className = 'lb-note';
    const durLabel = field('Round length', duration, this.durationNote);
    this.durationField = durLabel.parentElement!; // the whole field: caption, dropdown and note
    durLabel.id = `${prefix}-duration-label`;
    duration.setAttribute('aria-labelledby', durLabel.id);
  }

  /** What the text fields show right now (may be invalid: the caller validates). */
  read(): { name: string; maxPlayers: number } {
    return { name: this.name.value, maxPlayers: this.max.value.trim() === '' ? NaN : Number(this.max.value) };
  }

  private emit(patch: Partial<RoomSettings>): void {
    if (!this.enabled) return;
    this.onChange?.(patch);
  }

  /** Shows these values (a field being edited keeps what is typed). */
  set(s: RoomSettings, placeholder: string): void {
    this.values = { ...s };
    const mode = MODES[s.mode];
    for (const [id, b] of this.modes) {
      b.setAttribute('aria-checked', String(id === s.mode));
      b.disabled = !this.enabled || !MODES[id].available;
    }
    if (document.activeElement !== this.max) this.max.value = String(s.maxPlayers);
    this.max.min = String(mode.players.min);
    this.max.max = String(mode.players.max);
    this.range.textContent = `${mode.players.min}–${mode.players.max}`;
    this.steps[0].disabled = !this.enabled || s.maxPlayers <= mode.players.min;
    this.steps[1].disabled = !this.enabled || s.maxPlayers >= mode.players.max;
    // A mode that needs a deadline offers no unlimited rounds (every current mode allows them).
    if (this.unlimitedOption) this.unlimitedOption.hidden = this.unlimitedOption.disabled = !mode.unlimitedRounds;
    this.duration.value = String(s.roundSeconds);
    this.durationField.hidden = mode.rules.teams === 'survival'; // a Survival match ends with its last wave, not on a clock
    this.durationNote.textContent =
      s.roundSeconds === UNLIMITED
        ? 'The round goes on until the host ends it.'
        : mode.rules.teams === 'two-teams'
          ? 'The team with more knockouts when the time runs out wins. Equal totals are a draw.'
          : 'Most knockouts when the time runs out wins. Equal scores share the place.';
    if (document.activeElement !== this.name) this.name.value = s.name;
    this.name.placeholder = placeholder;
  }

  /** Offers the short test round lengths (development and test servers). */
  setTestRounds(on: boolean): void {
    if (on === !!this.testGroup.parentElement) return;
    if (on) this.duration.append(this.testGroup);
    else this.testGroup.remove();
    this.duration.value = String(this.values.roundSeconds);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.root.classList.toggle('readonly', !enabled);
    this.max.disabled = this.duration.disabled = this.name.disabled = !enabled;
    this.set(this.values, this.name.placeholder);
  }
}

/**
 * The multiplayer lobby (Phases 3.13–3.14): game modes, room creation, joining by code and the
 * room's waiting lobby, over the live town like the welcome screen. It shows what the server says
 * (RoomClient) and sends the player's requests; it never decides anything itself. Entering and
 * leaving the game is up to main.ts, which follows the room's phase.
 */
export class Lobby {
  /** "Nickname": back to the welcome screen. */
  onEditCharacter: (() => void) | null = null;
  /**
   * "Customize" in a room's lobby (the welcome screen's edit mode). `species`: which look to edit
   * where the server assigns the species (both are prepared); otherwise the one played.
   */
  onCustomize: (() => void) | null = null;
  /** Free-for-All (Phase 3.16.1): the player picked a species in the room's character panel. */
  onSpecies: ((species: SpeciesId) => void) | null = null;
  /** Survival (Phase 3.21.8): the server took our weapon choice (main.ts remembers it). */
  onWeapon: ((weapon: WeaponId) => void) | null = null;
  /** The Settings button in the top bar. */
  onSettings: (() => void) | null = null;
  /** The character preview in the room's lobby (Phase 3.16.1). */
  readonly preview = new CharacterPreview();
  /** The look the preview shows (its avatar key), to update it only on a change. */
  private previewKey = '';
  /** No server: explore the town alone. */
  onExplore: (() => void) | null = null;
  onRetry: (() => void) | null = null;

  private readonly root = $('lobby');
  private readonly app = $('app');
  private screen: Screen = 'modes';
  private mode: ModeId = DEFAULT_MODE;
  private link: LobbyLink = 'connecting';
  private profile: { name: string; look: Look } = { name: '', look: DEFAULT_LOOKS.alien };
  private readonly create = new SettingsFields('lb-create');
  private readonly roomFields = new SettingsFields('lb-room');
  private createSettings: RoomSettings = defaultRoomSettings();
  private readonly cards = new Map<ModeId, { el: HTMLElement; button: HTMLButtonElement; img: HTMLImageElement }>();
  private readonly art = new Map<ModeId, string>();
  private artRequested = false;
  /** Avatar pictures made so far (key → image URL), so a re-render shows them at once. */
  private readonly avatars = new Map<string, string>();
  private toastTimer = 0;
  private busy = false;
  /** A join just succeeded before its room state arrived: name the room's mode when it does. */
  private joinToast = false;
  /** The last room code copied (tests). */
  copied = '';

  constructor(
    private readonly rooms: RoomClient,
    private readonly studio: PortraitStudio,
  ) {
    this.buildCards();
    $('lb-create-fields').append(this.create.root);
    this.create.onChange = (patch) => {
      const r = parseRoomSettings(patch, this.createSettings, 0);
      if (r.ok) {
        this.createSettings = r.settings;
        this.mode = r.settings.mode;
        this.message('lb-create-msg', '');
        this.renderCreate();
      } else {
        // Keep what was typed on screen, with the reason; Create checks the fields again.
        this.message('lb-create-msg', r.message);
      }
    };
    $('lb-settings').append(this.roomFields.root);
    this.roomFields.onChange = (patch) => void this.changeSettings(patch);

    $('lb-edit').addEventListener('click', () => this.onEditCharacter?.());
    $('lb-settings-btn').addEventListener('click', () => this.onSettings?.());
    $('lb-retry').addEventListener('click', () => this.onRetry?.());
    $('lb-explore').addEventListener('click', () => this.onExplore?.());
    $('lb-to-join').addEventListener('click', () => this.show('join'));
    $('lb-create-join').addEventListener('click', () => this.show('join'));
    $('lb-create-back').addEventListener('click', () => this.show('modes'));
    $('lb-join-back').addEventListener('click', () => this.show('modes'));
    $<HTMLFormElement>('lb-create-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.submitCreate();
    });
    $<HTMLFormElement>('lb-join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.submitJoin();
    });
    const code = $<HTMLInputElement>('lb-code');
    code.addEventListener('input', () => {
      const v = code.value.toUpperCase();
      if (v !== code.value) code.value = v;
      this.message('lb-join-msg', '');
    });
    $('lb-copy').addEventListener('click', () => void this.copyCode());
    $('lb-leave').addEventListener('click', () => void this.leave());
    $('lb-customize').addEventListener('click', () => this.onCustomize?.());
    // Species buttons (Free-for-All), made once.
    for (const s of SPECIES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lb-sp-btn';
      b.dataset.species = s.id;
      b.setAttribute('role', 'radio');
      b.innerHTML = `<span aria-hidden="true">${s.icon}</span> ${s.name}`;
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-checked') !== 'true') this.onSpecies?.(s.id);
      });
      $('lb-me-species').append(b);
    }
    // Survival's weapons (Phase 3.21.8), made once: picture, name, damage and range; the line under them says how the picked one fights.
    for (const id of WEAPON_IDS) {
      const w = WEAPONS[id];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lb-wp-btn';
      b.dataset.weapon = id;
      b.title = w.blurb;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `${w.name}: ${w.damage.join(', ')} damage, ${w.range} metres. ${w.blurb}`);
      b.innerHTML = `${ABILITY_ICON[id]}<b>${w.name}</b><span class="lb-wp-stats"><span>${w.damage.join('·')} dmg</span><span>${w.range} m</span></span>`;
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-checked') !== 'true') void this.chooseWeapon(id);
      });
      // The arrow keys move between the choices, as in any radio group.
      b.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = WEAPON_IDS[(WEAPON_IDS.indexOf(id) + step + WEAPON_IDS.length) % WEAPON_IDS.length];
        const button = $('lb-weapons').querySelector<HTMLButtonElement>(`[data-weapon="${next}"]`)!;
        button.focus();
        button.click();
      });
      $('lb-weapons').append(b);
    }
    this.preview.clipTo = $('lb-room');
    $('lb-ready').addEventListener('click', () => void this.toggleReady());
    $('lb-start').addEventListener('click', () => void this.start(false));
    $('lb-solo').addEventListener('click', () => void this.start(true));
    $('lb-team-auto').addEventListener('click', () => void this.chooseTeam('auto'));
    $('lb-balance').addEventListener('click', () => void this.balanceTeams());
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Opens the lobby: the room's lobby if we are in one, otherwise the mode cards. */
  open(): void {
    this.prepareArt();
    this.root.hidden = false;
    this.app.classList.add('lobby-open');
    this.show(this.rooms.room ? 'room' : this.screen === 'room' ? 'modes' : this.screen);
  }

  hide(): void {
    this.root.hidden = true;
    this.app.classList.remove('lobby-open');
    this.closePreview();
  }

  /** Draws the character preview (room lobby only; once per frame, after the town). */
  renderPreview(...args: Parameters<CharacterPreview['render']>): void {
    this.preview.render(...args);
  }

  private closePreview(): void {
    this.preview.close();
    this.previewKey = '';
  }

  /** The player's name and look, shown in the top bar (and as their avatar in rooms). */
  setProfile(name: string, look: Look): void {
    this.profile = { name, look: { ...look } };
    $('lb-name').textContent = name;
    $('lb-species').textContent = speciesLabel(look.species);
    this.avatar($<HTMLImageElement>('lb-avatar'), look);
  }

  /** Connection to the server (top bar; offline also offers Retry and exploring alone). */
  setLink(link: LobbyLink, detail = ''): void {
    this.link = link;
    const el = $('lb-net');
    el.className = `lb-net ${link}`;
    $('lb-net-text').textContent = link === 'connected' ? 'Online' : link === 'connecting' ? 'Connecting…' : 'Offline';
    $('lb-offline').hidden = link !== 'offline';
    $('lb-offline-text').textContent =
      detail === 'server-full' ? 'The server is full right now.' : detail === 'bad-name' ? 'The server did not accept this nickname.' : 'Can’t reach the multiplayer server.';
    this.renderCards();
  }

  /** The room changed (or we are in none). */
  update(room: RoomView | null): void {
    if (room && this.joinToast) this.toast(`Joined ${room.name}: ${MODES[room.mode].name}`);
    if (room) this.joinToast = false;
    if (room) {
      if (this.screen !== 'room') this.show('room');
      else this.renderRoom(room);
    } else if (this.screen === 'room') {
      this.show('modes');
    }
  }

  /** Back to the mode cards with a message (e.g. the room closed). */
  notice(text: string): void {
    this.toast(text);
  }

  show(screen: Screen): void {
    if (screen === 'room' && !this.rooms.room) screen = 'modes';
    this.screen = screen;
    for (const s of ['modes', 'create', 'join', 'room'] as const) $(`lb-${s}`).hidden = s !== screen;
    this.root.dataset.screen = screen;
    if (screen !== 'room') this.closePreview();
    if (screen === 'modes') this.renderCards();
    if (screen === 'create') {
      this.message('lb-create-msg', '');
      this.renderCreate();
      if (matchMedia('(pointer: fine)').matches) $('lb-create-go').focus({ preventScroll: true });
    }
    if (screen === 'join') {
      this.message('lb-join-msg', '');
      const code = $<HTMLInputElement>('lb-code');
      if (matchMedia('(pointer: fine)').matches) {
        code.focus();
        code.select();
      }
    }
    if (screen === 'room') {
      this.message('lb-settings-msg', '');
      this.renderRoom(this.rooms.room!);
    }
  }

  // --- Mode cards -----------------------------------------------------------------------------

  private buildCards(): void {
    const box = $('lb-mode-cards');
    for (const m of MODE_LIST) {
      const el = document.createElement('article');
      el.className = `lb-card${m.available ? '' : ' soon'}`;
      el.dataset.mode = m.id;
      el.setAttribute('role', 'listitem');
      const artWrap = document.createElement('div');
      artWrap.className = 'lb-card-art';
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      artWrap.append(img);
      const badge = document.createElement('span');
      badge.className = `lb-badge ${m.available ? 'available' : 'soon'}`;
      badge.textContent = m.available ? 'Available' : 'Coming soon';
      artWrap.append(badge);
      const body = document.createElement('div');
      body.className = 'lb-card-body';
      const h = document.createElement('h3');
      h.className = 'lb-card-name';
      h.textContent = m.name;
      const tag = document.createElement('p');
      tag.className = 'lb-card-tag';
      tag.textContent = m.tagline;
      const desc = document.createElement('p');
      desc.className = 'lb-card-desc';
      desc.textContent = m.description;
      const meta = document.createElement('div');
      meta.className = 'lb-meta';
      meta.append(chip('👥', `${m.players.min}–${m.players.max} players`), chip(lengthChip(m).icon, lengthChip(m).text));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lb-card-btn';
      button.textContent = m.available ? 'Create room ›' : 'Coming soon';
      button.disabled = !m.available;
      button.addEventListener('click', () => {
        if (!MODES[m.id].available) return;
        this.mode = m.id;
        // A returning player starts from the capacity and round length they used last for this mode.
        this.createSettings = { ...defaultRoomSettings(m.id), ...loadCreatePrefs().settings[m.id], name: this.createSettings.name };
        this.show('create');
      });
      body.append(h, tag, desc, meta, button);
      el.append(artWrap, body);
      box.append(el);
      this.cards.set(m.id, { el, button, img });
    }
  }

  /**
   * Queues the mode cards' pictures (once). main.ts asks for them behind the loading screen; with
   * `?quickplay`, which skips the lobby, they wait until the lobby first opens.
   */
  prepareArt(): void {
    if (this.artRequested) return;
    this.artRequested = true;
    for (const [id, c] of this.cards) {
      void this.studio.get(`mode:${id}`, { width: 360, height: 200, ...MODE_ART[id] }).then((url) => {
        c.img.src = url;
        this.art.set(id, url);
        if (this.screen === 'create' && this.mode === id) this.renderCreate();
      });
    }
  }

  private renderCards(): void {
    const last = loadCreatePrefs().last;
    for (const [id, c] of this.cards) {
      const m = MODES[id];
      c.el.classList.toggle('last', id === last);
      c.button.disabled = !m.available || this.link !== 'connected';
      c.button.title = !m.available ? `${m.name} is coming soon` : this.link !== 'connected' ? 'Connecting to the server…' : `Create a ${m.name} room`;
    }
    $<HTMLButtonElement>('lb-to-join').disabled = this.link !== 'connected';
  }

  // --- Create -------------------------------------------------------------------------------------

  private renderCreate(): void {
    const m = MODES[this.mode];
    this.create.set(this.createSettings, `${this.profile.name || 'My'}'s room`);
    const box = $('lb-create-mode');
    box.replaceChildren();
    box.dataset.mode = m.id;
    const img = document.createElement('img');
    img.alt = '';
    const url = this.art.get(m.id);
    if (url) img.src = url;
    const h = document.createElement('h3');
    h.className = 'lb-card-name';
    h.textContent = m.name;
    const p = document.createElement('p');
    p.className = 'lb-card-desc';
    p.textContent = m.description;
    const meta = document.createElement('div');
    meta.className = 'lb-meta';
    meta.append(chip('👥', `${m.players.min}–${m.players.max} players`), chip(lengthChip(m).icon, lengthChip(m).text + (m.rules.teams === 'survival' ? '' : ' default')));
    box.append(img, h, p, meta);
  }

  private async submitCreate(): Promise<void> {
    if (this.busy) return;
    const settings = { ...this.createSettings, ...this.create.read() };
    const check = parseRoomSettings(settings, defaultRoomSettings(settings.mode), 0);
    if (!check.ok) return this.message('lb-create-msg', check.message);
    const ok = await this.request('lb-create-go', 'lb-create-msg', () => this.rooms.create(check.settings));
    if (ok) {
      // Remembered for next time: this mode first, with these settings.
      const prefs = loadCreatePrefs();
      prefs.last = check.settings.mode;
      prefs.settings[check.settings.mode] = { maxPlayers: check.settings.maxPlayers, roundSeconds: check.settings.roundSeconds };
      try {
        localStorage.setItem(CREATE_KEY, JSON.stringify(prefs));
      } catch { /* not remembered */ }
    }
  }

  // --- Join ---------------------------------------------------------------------------------------

  private async submitJoin(): Promise<void> {
    if (this.busy) return;
    const raw = $<HTMLInputElement>('lb-code').value;
    const code = normalizeRoomCode(raw);
    if (!code) {
      return this.message('lb-join-msg', raw.trim() === '' ? 'Enter the room code.' : `Room codes have ${ROOM_CODE_LENGTH} letters and numbers (no I, L, O, 0 or 1).`);
    }
    const ok = await this.request('lb-join-go', 'lb-join-msg', () => this.rooms.join(code));
    // The room's own mode is used: say which one it is (now, or when its state arrives: it follows
    // the reply).
    if (!ok) return;
    const room = this.rooms.room;
    if (room) this.toast(`Joined ${room.name}: ${MODES[room.mode].name}`);
    else this.joinToast = true;
  }

  // --- The room's lobby -----------------------------------------------------------------------------

  private renderRoom(room: RoomView): void {
    const mode = MODES[room.mode];
    const me = room.members.find((x) => x.id === room.you);
    const host = room.hostId === room.you;
    const waiting = room.phase === 'waiting';
    const connected = room.members.filter((x) => x.connected);
    const ready = connected.filter((x) => x.ready).length;
    this.root.dataset.phase = room.phase;

    $('lb-room-name-title').textContent = room.name;
    $('lb-room-name-title').title = room.name;
    $('lb-room-code').textContent = room.code;
    const chipEl = $('lb-room-mode');
    chipEl.textContent = mode.name;
    chipEl.dataset.mode = mode.id;
    $('lb-room-time').textContent = mode.rules.teams === 'survival' ? `${lengthChip(mode).icon} ${lengthChip(mode).text}` : `⏱ ${roundLabel(room.roundSeconds)}`; // the room's own length, not the mode's default
    $('lb-room-time').title = mode.rules.teams === 'survival' ? 'Endless waves: survive as long as you can' : room.roundSeconds === UNLIMITED ? 'Unlimited round: it goes on until the host ends it' : `Round length: ${durationName(room.roundSeconds)}`;
    $('lb-count').textContent = `${room.members.length} / ${room.maxPlayers}`;

    // Players, then open places (team modes: the two teams side by side).
    const teamMode = mode.rules.teams === 'two-teams';
    const list = $('lb-members');
    list.hidden = teamMode;
    $('lb-teambar').hidden = !teamMode;
    $('lb-teams').hidden = !teamMode;
    if (teamMode) this.renderTeams(room);
    const rows: HTMLElement[] = (teamMode ? [] : room.members).map((x) => this.memberRow(room, x));
    for (let i = teamMode ? room.maxPlayers : room.members.length; i < room.maxPlayers; i++) {
      const li = document.createElement('li');
      li.className = 'lb-member open';
      li.textContent = 'Open slot';
      rows.push(li);
    }
    list.replaceChildren(...rows);
    this.renderMe(room, me, waiting);
    this.renderRoomRest(room, mode, me, host, waiting, connected, ready);
  }

  /**
   * Your character (Phase 3.16.1): what this mode lets you choose (characterPolicy), the live
   * preview of the look the room shows for you, and Customize.
   */
  private renderMe(room: RoomView, me: RoomMemberView | undefined, waiting: boolean): void {
    const policy = characterPolicy(MODES[room.mode]);
    const species = lobbySpecies(policy, me?.team ?? null, me?.species ?? this.profile.look.species);
    const box = $('lb-me');
    box.dataset.policy = policy;
    box.dataset.species = species ?? '';
    const label = $('lb-me-label');
    label.textContent = species
      ? `${speciesLabel(species)}${policy === 'team' && me?.team ? ` · Team ${TEAM_NAME[me.team]}` : ''}`
      : '👽 🧟 Choose a team';
    for (const b of $('lb-me-species').querySelectorAll<HTMLButtonElement>('.lb-sp-btn')) {
      b.setAttribute('aria-checked', String(b.dataset.species === species));
      b.disabled = !waiting || this.busy;
    }
    $('lb-me-species').hidden = policy !== 'choose';
    $('lb-me-note').textContent = policyText(policy);
    // Survival (Phase 3.21.8): the weapon, as the room has it. Its line takes the place of the note about the species.
    const armed = MODES[room.mode].rules.teams === 'survival';
    const weapon = armed ? (isWeaponId(me?.weapon) ? me.weapon : DEFAULT_WEAPON) : null;
    box.dataset.weapon = weapon ?? '';
    $('lb-room').classList.toggle('armed', armed);
    $('lb-weapons').hidden = $('lb-weapon-note').hidden = !armed;
    $('lb-me-note').hidden = armed;
    if (weapon) {
      for (const b of $('lb-weapons').querySelectorAll<HTMLButtonElement>('.lb-wp-btn')) {
        const on = b.dataset.weapon === weapon;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
        b.disabled = !waiting;
      }
      $('lb-weapon-note').textContent = WEAPONS[weapon].blurb;
    }
    this.preview.setWeapon(weapon);
    // The preview: the look the room shows for us (the team species' saved look in team modes).
    const look = me ? sanitizeLook(me.look) : this.profile.look;
    if (!this.preview.isOpen && this.visible) this.preview.open($('lb-me-stage'), look);
    const key = avatarKey(look);
    if (key !== this.previewKey) {
      this.previewKey = key;
      this.preview.setLook(look);
    }
  }

  /** Who decides our species in this room (null: in no room). */
  get policy(): CharacterPolicy | null {
    return this.rooms.room ? characterPolicy(MODES[this.rooms.room.mode]) : null;
  }

  /** One player in the room's list: portrait, nickname, species, host and ready state. */
  private memberRow(room: RoomView, x: RoomMemberView): HTMLElement {
    const li = document.createElement('li');
    li.className = 'lb-member';
    li.dataset.id = String(x.id);
    li.classList.toggle('me', x.id === room.you);
    li.classList.toggle('host', x.host);
    li.classList.toggle('ready', x.ready);
    li.classList.toggle('away', !x.connected);
    const av = document.createElement('img');
    av.className = 'lb-member-av';
    av.alt = '';
    av.style.setProperty('--swatch', bodySwatch(x.body as Parameters<typeof bodySwatch>[0]));
    this.avatar(av, sanitizeLook(x.look));
    const main = document.createElement('div');
    main.className = 'lb-member-main';
    const name = document.createElement('span');
    name.className = 'nick lb-member-name';
    name.textContent = x.name;
    name.title = x.name;
    const sub = document.createElement('span');
    sub.className = 'lb-member-sp';
    sub.textContent = speciesLabel(x.species) + (x.id === room.you ? ' · you' : '');
    if (isWeaponId(x.weapon)) { // Survival (Phase 3.21.8): what everyone brings
      const w = document.createElement('span');
      w.className = 'lb-member-wp';
      w.dataset.weapon = x.weapon;
      const [first, ...rest] = WEAPONS[x.weapon].name.split(' ');
      w.innerHTML = `${ABILITY_ICON[x.weapon]}<span>${first}<span class="lb-member-wp-rest"> ${rest.join(' ')}</span></span>`; // phones: "Plasma"
      w.title = WEAPONS[x.weapon].name;
      sub.replaceChildren(w); // our own row is framed
    }
    main.append(name, sub);
    const tags = document.createElement('div');
    tags.className = 'lb-member-tags';
    if (x.host) tags.append(badge('lb-host', '👑 Host'));
    const state = !x.connected ? ['away', 'Reconnecting…'] : room.phase === 'playing' ? ['playing', 'In game'] : x.ready ? ['ready', '✓ Ready'] : ['', 'Not ready'];
    tags.append(badge(`lb-pill ${state[0]}`, state[1]));
    li.append(av, main, tags);
    return li;
  }

  /**
   * Team modes (Phase 3.16): a column per team (icon, name, size, a Join button and its players), the
   * Auto-assign and host Balance buttons, and a hint when a team is empty or the teams are uneven.
   */
  private renderTeams(room: RoomView): void {
    const waiting = room.phase === 'waiting';
    const me = room.members.find((x) => x.id === room.you);
    const host = room.hostId === room.you;
    const sizes = { aliens: 0, zombies: 0 } as Record<TeamId, number>;
    for (const x of room.members) if (x.team) sizes[x.team]++;
    const columns = TEAM_IDS.map((team) => {
      const col = document.createElement('section');
      col.className = `lb-team team-${team}`;
      col.dataset.team = team;
      col.classList.toggle('mine', me?.team === team);
      const head = document.createElement('div');
      head.className = 'lb-team-head';
      const icon = document.createElement('span');
      icon.className = 'lb-team-icon';
      icon.innerHTML = TEAM_ICON[team];
      const title = document.createElement('h3');
      title.className = 'lb-team-name';
      title.textContent = TEAM_NAME[team];
      const count = document.createElement('span');
      count.className = 'lb-team-count';
      count.textContent = `${sizes[team]} player${sizes[team] === 1 ? '' : 's'}`;
      const join = document.createElement('button');
      join.type = 'button';
      join.className = 'cz-btn lb-team-join';
      join.dataset.team = team;
      const mine = me?.team === team;
      join.textContent = mine ? '✓ Your team' : `Join ${TEAM_NAME[team]}`;
      join.disabled = mine || !waiting || this.busy;
      join.title = mine ? `You play as ${speciesLabel(TEAM_SPECIES[team])}` : `Play as ${speciesLabel(TEAM_SPECIES[team])} (your saved ${TEAM_SPECIES[team]} look)`;
      join.addEventListener('click', () => void this.chooseTeam(team));
      head.append(icon, title, count, join);
      const ul = document.createElement('ul');
      ul.className = 'lb-team-list';
      const members = room.members.filter((x) => x.team === team);
      ul.append(...members.map((x) => this.memberRow(room, x)));
      if (!members.length) {
        const li = document.createElement('li');
        li.className = 'lb-member open';
        li.textContent = 'No players yet';
        ul.append(li);
      }
      col.append(head, ul);
      return col;
    });
    $('lb-teams').replaceChildren(...columns);
    $<HTMLButtonElement>('lb-team-auto').disabled = !waiting;
    const uneven = Math.abs(sizes.aliens - sizes.zombies) > 1;
    const balance = $<HTMLButtonElement>('lb-balance');
    balance.hidden = !host;
    balance.disabled = !waiting || !uneven;
    const hint = $('lb-team-hint');
    const half = room.members.length / 2;
    hint.textContent = !sizes.aliens || !sizes.zombies
      ? 'Both teams need at least one player.'
      : uneven
        ? `Uneven teams (${sizes.aliens} vs ${sizes.zombies}): ${Math.ceil(half)} vs ${Math.floor(half)} is fairer.${host ? ' Press Balance teams.' : ''}`
        : 'Teams look balanced.';
    hint.classList.toggle('warn', !sizes.aliens || !sizes.zombies || uneven);
  }

  private async chooseTeam(choice: TeamId | 'auto'): Promise<void> {
    const reply = await this.rooms.setTeam(choice);
    if (!reply.ok) this.toast(reply.message);
  }

  private async chooseWeapon(weapon: WeaponId): Promise<void> {
    const reply = await this.rooms.setWeapon(weapon);
    if (reply.ok) this.onWeapon?.(weapon);
    else this.toast(reply.message);
  }

  private async balanceTeams(): Promise<void> {
    const reply = await this.rooms.balance();
    if (!reply.ok) this.toast(reply.message);
  }

  private renderRoomRest(room: RoomView, mode: (typeof MODES)[ModeId], me: RoomMemberView | undefined, host: boolean, waiting: boolean, connected: RoomMemberView[], ready: number): void {
    // Settings: the host changes them while waiting; everyone sees them.
    this.roomFields.setTestRounds(room.soloTesting);
    this.roomFields.setEnabled(host && waiting);
    this.roomFields.set({ mode: room.mode, maxPlayers: room.maxPlayers, roundSeconds: room.roundSeconds, name: room.name }, room.name);
    $('lb-settings').dataset.host = String(host);

    // Status line, Ready, Start.
    const teams = mode.rules.teams === 'two-teams' ? { aliens: 0, zombies: 0 } as Record<TeamId, number> : null;
    if (teams) for (const x of connected) if (x.team) teams[x.team]++;
    const problem = startProblem(mode, connected.length, ready, false, room.soloTesting, teams);
    let status: string;
    if (room.phase === 'starting') status = 'Starting the game…';
    else if (room.phase === 'playing') status = room.round?.state === 'results' ? 'The round is over: results.' : 'A round is being played.';
    else if (host) {
      status = !problem
        ? 'Everyone is ready. Start the game!'
        : problem.code === 'not-enough-players'
          ? `Waiting for players: ${connected.length} here, ${mode.players.min} needed to start.`
          : problem.code === 'not-ready'
            ? `Waiting for everyone to be ready (${ready} of ${connected.length}).`
            : problem.message;
    } else {
      status = !me?.ready ? 'Press Ready when you are set.' : `Waiting for the host to start (${ready} of ${connected.length} ready).`;
    }
    // Phase 3.16.1: Ready only once this mode's character choices are made (a team in team modes).
    const missing = waiting && !me?.ready ? selectionProblem(characterPolicy(mode), me?.team ?? null, false) : null;
    if (missing) status = `${missing} Then press Ready.`;
    $('lb-status').textContent = status;
    $('lb-status').classList.toggle('good', host && waiting && !problem);
    const readyBtn = $<HTMLButtonElement>('lb-ready');
    readyBtn.hidden = !waiting;
    readyBtn.disabled = !!missing;
    readyBtn.setAttribute('aria-pressed', String(!!me?.ready));
    readyBtn.textContent = me?.ready ? '✓ Ready' : 'Ready';
    readyBtn.title = missing ?? (me?.ready ? 'Click if you are not ready after all' : 'Tell everyone you are ready to play');
    const start = $<HTMLButtonElement>('lb-start');
    start.hidden = !host || !waiting;
    start.disabled = !!problem;
    start.title = problem ? problem.message : 'Start the game for everyone';
    $('lb-solo').hidden = !(host && waiting && room.soloTesting && connected.length === 1);
    $('lb-starting').hidden = room.phase !== 'starting';
    $<HTMLButtonElement>('lb-customize').disabled = !waiting;
  }

  /** Withdraws our Ready (opening the customization screen: we are choosing again). */
  async unready(): Promise<void> {
    if (this.rooms.me?.ready) await this.rooms.setReady(false);
  }

  private async changeSettings(patch: Partial<RoomSettings>): Promise<void> {
    const room = this.rooms.room;
    if (!room) return;
    const base: RoomSettings = { mode: room.mode, maxPlayers: room.maxPlayers, roundSeconds: room.roundSeconds, name: room.name };
    const check = parseRoomSettings(patch, base, room.members.length, room.soloTesting);
    if (!check.ok) {
      this.message('lb-settings-msg', check.message);
      this.renderRoom(room); // back to the room's real values
      return;
    }
    this.message('lb-settings-msg', '');
    const reply = await this.rooms.updateSettings(patch);
    if (!reply.ok) {
      this.message('lb-settings-msg', reply.message);
      if (this.rooms.room) this.renderRoom(this.rooms.room);
    }
  }

  private async toggleReady(): Promise<void> {
    const me = this.rooms.me;
    if (!me) return;
    const reply = await this.rooms.setReady(!me.ready);
    if (!reply.ok) this.toast(reply.message);
  }

  private async start(solo: boolean): Promise<void> {
    const reply = await this.rooms.start(solo);
    if (!reply.ok) this.toast(reply.message);
  }

  private async leave(): Promise<void> {
    const reply = await this.rooms.leave();
    if (!reply.ok && reply.code !== 'not-in-room') this.toast(reply.message);
    this.show('modes');
  }

  private async copyCode(): Promise<void> {
    const code = this.rooms.room?.code;
    if (!code) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(code);
      ok = true;
    } catch {
      // Plain http on the LAN is not a secure context: no clipboard API. The old way still works.
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    this.copied = ok ? code : '';
    this.toast(ok ? `Room code ${code} copied` : `Room code: ${code}`);
  }

  // --- Helpers --------------------------------------------------------------------------------------

  /** Sends a request with its button disabled meanwhile; a refusal is shown in `msgId`. True if accepted. */
  private async request(buttonId: string, msgId: string, send: () => Promise<RoomReply>): Promise<boolean> {
    const button = $<HTMLButtonElement>(buttonId);
    this.busy = true;
    button.disabled = true;
    this.message(msgId, '');
    try {
      const reply = await send();
      if (!reply.ok) this.message(msgId, reply.message);
      return reply.ok;
    } finally {
      this.busy = false;
      button.disabled = false;
    }
  }

  private message(id: string, text: string): void {
    const el = $(id);
    el.textContent = text;
    el.hidden = text === '';
  }

  /** Short notice at the bottom of the lobby. */
  toast(text: string): void {
    const el = $('lb-toast');
    el.textContent = text;
    el.hidden = false;
    el.classList.remove('fade');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      el.classList.add('fade');
      this.toastTimer = window.setTimeout(() => (el.hidden = true), 400);
    }, 2600);
  }

  /** Shows `look`'s avatar in `img` (made once per look). */
  private avatar(img: HTMLImageElement, look: Look): void {
    const key = avatarKey(look);
    img.dataset.key = key;
    const known = this.avatars.get(key);
    if (known) {
      img.src = known;
      return;
    }
    img.removeAttribute('src');
    void this.studio.get(key, avatarSpec(look)).then((url) => {
      this.avatars.set(key, url);
      if (img.dataset.key === key) img.src = url;
    });
  }

  /** Lobby state for tests. */
  describe(): {
    visible: boolean;
    screen: Screen;
    link: LobbyLink;
    room: RoomView | null;
    cards: { id: ModeId; available: boolean; button: string; enabled: boolean; art: boolean }[];
    messages: Record<string, string>;
    status: string;
    start: { shown: boolean; enabled: boolean };
    ready: { shown: boolean; pressed: boolean; enabled: boolean };
    solo: boolean;
    portraits: number;
    me: { policy: string; species: string; label: string; note: string; speciesButtons: { species: string; checked: boolean; enabled: boolean }[]; customize: string[]; preview: boolean };
    weapons: { shown: boolean; note: string; buttons: { id: string; text: string; checked: boolean; enabled: boolean }[]; members: string[]; held: string };
    teams: { shown: boolean; columns: { team: string; count: number; names: string[]; join: string; joinEnabled: boolean; mine: boolean }[]; hint: string; balance: { shown: boolean; enabled: boolean }; auto: boolean } ;
  } {
    const msg = (id: string) => ($(id).hidden ? '' : $(id).textContent ?? '');
    const start = $<HTMLButtonElement>('lb-start');
    const ready = $<HTMLButtonElement>('lb-ready');
    return {
      visible: this.visible,
      screen: this.screen,
      link: this.link,
      room: this.rooms.room,
      cards: [...this.cards].map(([id, c]) => ({ id, available: MODES[id].available, button: c.button.textContent ?? '', enabled: !c.button.disabled, art: !!this.art.get(id) })),
      messages: { create: msg('lb-create-msg'), join: msg('lb-join-msg'), settings: msg('lb-settings-msg'), toast: msg('lb-toast') },
      status: $('lb-status').textContent ?? '',
      start: { shown: !start.hidden, enabled: !start.disabled },
      ready: { shown: !ready.hidden, pressed: ready.getAttribute('aria-pressed') === 'true', enabled: !ready.disabled },
      solo: !$('lb-solo').hidden,
      portraits: this.studio.rendered,
      me: {
        policy: $('lb-me').dataset.policy ?? '',
        species: $('lb-me').dataset.species ?? '',
        label: $('lb-me-label').textContent ?? '',
        note: $('lb-me-note').textContent ?? '',
        speciesButtons: $('lb-me-species').hidden ? [] : [...$('lb-me-species').querySelectorAll<HTMLButtonElement>('.lb-sp-btn')].map((b) => ({ species: b.dataset.species ?? '', checked: b.getAttribute('aria-checked') === 'true', enabled: !b.disabled })),
        customize: [...$('lb-me-actions').querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.hidden).map((b) => b.textContent?.trim() ?? ''),
        preview: this.preview.isOpen,
      },
      weapons: {
        shown: !$('lb-weapons').hidden,
        note: $('lb-weapon-note').textContent ?? '',
        buttons: [...$('lb-weapons').querySelectorAll<HTMLButtonElement>('.lb-wp-btn')].map((b) => ({ id: b.dataset.weapon ?? '', text: b.innerText.replace(/\s+/g, ' ').trim(), checked: b.getAttribute('aria-checked') === 'true', enabled: !b.disabled })),
        members: [...$('lb-members').querySelectorAll<HTMLElement>('.lb-member-wp')].map((e) => e.dataset.weapon ?? ''),
        held: this.preview.shown?.accessory ?? '',
      },
      teams: {
        shown: !$('lb-teams').hidden,
        columns: [...$('lb-teams').querySelectorAll<HTMLElement>('.lb-team')].map((c) => {
          const join = c.querySelector<HTMLButtonElement>('.lb-team-join')!;
          return {
            team: c.dataset.team ?? '',
            count: c.querySelectorAll('.lb-member:not(.open)').length,
            names: [...c.querySelectorAll('.lb-member-name')].map((n) => n.textContent ?? ''),
            join: join.textContent ?? '',
            joinEnabled: !join.disabled,
            mine: c.classList.contains('mine'),
          };
        }),
        hint: $('lb-team-hint').textContent ?? '',
        balance: { shown: !$('lb-balance').hidden, enabled: !$<HTMLButtonElement>('lb-balance').disabled },
        auto: !$<HTMLButtonElement>('lb-team-auto').disabled,
      },
    };
  }
}

function chip(icon: string, text: string): HTMLElement {
  const c = document.createElement('span');
  c.className = 'lb-chip';
  const i = document.createElement('span');
  i.setAttribute('aria-hidden', 'true');
  i.textContent = icon;
  c.append(i, ` ${text}`);
  return c;
}

function badge(className: string, text: string): HTMLElement {
  const b = document.createElement('span');
  b.className = className;
  b.textContent = text;
  return b;
}
