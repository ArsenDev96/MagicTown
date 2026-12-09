import { applyPreset, DEFAULT_LOOKS, PRESETS, sanitizeLook, SPECIES, type Look, type SpeciesId } from '../../shared/cosmetics.ts';
import { DEFAULT_MODE, MODE_LIST, MODES, type ModeId } from '../../shared/modes.ts';
import {
  defaultRoomSettings,
  normalizeRoomCode,
  parseRoomSettings,
  ROOM_CODE_LENGTH,
  startProblem,
  type RoomReply,
  type RoomSettings,
  type RoomView,
} from '../../shared/rooms.ts';
import { ROUND_DURATIONS, ROUND_TEST_DURATIONS, roundLabel, UNLIMITED } from '../../shared/rounds.ts';
import { bodySwatch } from '../character/cosmetics/bodyColors';
import type { RoomClient } from '../net/RoomClient';
import { avatarKey, avatarSpec, type Figure, type PortraitStudio } from './Portraits';

type Screen = 'modes' | 'create' | 'join' | 'room';
export type LobbyLink = 'connecting' | 'connected' | 'offline';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const preset = (id: string) => PRESETS.find((p) => p.id === id)!;
const A = DEFAULT_LOOKS.alien;
const Z = DEFAULT_LOOKS.zombie;

/**
 * Mode-card illustrations (Phase 3.13): the game's own characters, posed. Free-for-All: a scramble
 * of both species; Aliens vs. Zombies: face-off; Infection: a zombie chasing two aliens.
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
  infection: {
    colors: ['#b9e6a0', '#effbe6', '#9fd98c'],
    figures: [
      { look: { ...Z, body: 'lime' } as Look, x: -0.95, z: 0.25, yaw: 1.2, pose: 'run' },
      { look: A, x: 0.35, z: -0.25, yaw: 1.45, pose: 'run' },
      { look: { ...A, body: 'cherry' } as Look, x: 1.2, z: -0.55, yaw: 1.7, pose: 'run' },
    ],
  },
};

/** "5 minutes", "1 minute", "Unlimited" (the round-length choices). */
const durationName = (seconds: number) =>
  seconds === UNLIMITED ? 'Unlimited' : seconds % 60 === 0 ? `${seconds / 60} minute${seconds === 60 ? '' : 's'}` : `${seconds} seconds (test)`;
const speciesLabel = (s: SpeciesId) => {
  const info = SPECIES.find((x) => x.id === s)!;
  return `${info.icon} ${info.name}`;
};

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
  private readonly durationNote: HTMLElement;
  private readonly testGroup: HTMLOptGroupElement;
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
    this.duration.value = String(s.roundSeconds);
    this.durationNote.textContent =
      s.roundSeconds === UNLIMITED ? 'The round goes on until the host ends it.' : 'Most knockouts when the time runs out wins. Equal scores share the place.';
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
  /** "Edit character": back to the welcome screen. */
  onEditCharacter: (() => void) | null = null;
  /** "Customize" in a room's lobby (the welcome screen's edit mode). */
  onCustomize: (() => void) | null = null;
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
    $('lb-retry').addEventListener('click', () => this.onRetry?.());
    $('lb-explore').addEventListener('click', () => this.onExplore?.());
    $('lb-to-join').addEventListener('click', () => this.show('join'));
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
    $('lb-ready').addEventListener('click', () => void this.toggleReady());
    $('lb-start').addEventListener('click', () => void this.start(false));
    $('lb-solo').addEventListener('click', () => void this.start(true));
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
      meta.append(chip('👥', `${m.players.min}–${m.players.max} players`), chip('⏱', roundLabel(m.roundSeconds)));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lb-card-btn';
      button.textContent = m.available ? 'Create room ›' : 'Coming soon';
      button.disabled = !m.available;
      button.addEventListener('click', () => {
        if (!MODES[m.id].available) return;
        this.mode = m.id;
        this.createSettings = { ...defaultRoomSettings(m.id), name: this.createSettings.name };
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
    for (const [id, c] of this.cards) {
      const m = MODES[id];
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
    meta.append(chip('👥', `${m.players.min}–${m.players.max} players`), chip('⏱', `${roundLabel(m.roundSeconds)} default`));
    box.append(img, h, p, meta);
  }

  private async submitCreate(): Promise<void> {
    if (this.busy) return;
    const settings = { ...this.createSettings, ...this.create.read() };
    const check = parseRoomSettings(settings, defaultRoomSettings(settings.mode), 0);
    if (!check.ok) return this.message('lb-create-msg', check.message);
    await this.request('lb-create-go', 'lb-create-msg', () => this.rooms.create(check.settings));
  }

  // --- Join ---------------------------------------------------------------------------------------

  private async submitJoin(): Promise<void> {
    if (this.busy) return;
    const raw = $<HTMLInputElement>('lb-code').value;
    const code = normalizeRoomCode(raw);
    if (!code) {
      return this.message('lb-join-msg', raw.trim() === '' ? 'Enter the room code.' : `Room codes have ${ROOM_CODE_LENGTH} letters and numbers (no I, L, O, 0 or 1).`);
    }
    await this.request('lb-join-go', 'lb-join-msg', () => this.rooms.join(code));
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
    $('lb-room-time').textContent = `⏱ ${roundLabel(room.roundSeconds)}`;
    $('lb-room-time').title = room.roundSeconds === UNLIMITED ? 'Unlimited round: it goes on until the host ends it' : `Round length: ${durationName(room.roundSeconds)}`;
    $('lb-count').textContent = `${room.members.length} / ${room.maxPlayers}`;

    // Players, then open places.
    const list = $('lb-members');
    const rows: HTMLElement[] = room.members.map((x) => {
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
      main.append(name, sub);
      const tags = document.createElement('div');
      tags.className = 'lb-member-tags';
      if (x.host) tags.append(badge('lb-host', '👑 Host'));
      const state = !x.connected ? ['away', 'Reconnecting…'] : room.phase === 'playing' ? ['playing', 'In game'] : x.ready ? ['ready', '✓ Ready'] : ['', 'Not ready'];
      tags.append(badge(`lb-pill ${state[0]}`, state[1]));
      li.append(av, main, tags);
      return li;
    });
    for (let i = room.members.length; i < room.maxPlayers; i++) {
      const li = document.createElement('li');
      li.className = 'lb-member open';
      li.textContent = 'Open slot';
      rows.push(li);
    }
    list.replaceChildren(...rows);

    // Settings: the host changes them while waiting; everyone sees them.
    this.roomFields.setTestRounds(room.soloTesting);
    this.roomFields.setEnabled(host && waiting);
    this.roomFields.set({ mode: room.mode, maxPlayers: room.maxPlayers, roundSeconds: room.roundSeconds, name: room.name }, room.name);
    $('lb-settings').dataset.host = String(host);

    // Status line, Ready, Start.
    const problem = startProblem(mode, connected.length, ready, false, room.soloTesting);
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
    $('lb-status').textContent = status;
    $('lb-status').classList.toggle('good', host && waiting && !problem);
    const readyBtn = $<HTMLButtonElement>('lb-ready');
    readyBtn.hidden = !waiting;
    readyBtn.setAttribute('aria-pressed', String(!!me?.ready));
    readyBtn.textContent = me?.ready ? '✓ Ready' : 'Ready';
    readyBtn.title = me?.ready ? 'Click if you are not ready after all' : 'Tell everyone you are ready to play';
    const start = $<HTMLButtonElement>('lb-start');
    start.hidden = !host || !waiting;
    start.disabled = !!problem;
    start.title = problem ? problem.message : 'Start the game for everyone';
    $('lb-solo').hidden = !(host && waiting && room.soloTesting && connected.length === 1);
    $('lb-starting').hidden = room.phase !== 'starting';
    $<HTMLButtonElement>('lb-customize').disabled = !waiting;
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

  /** Sends a request with its button disabled meanwhile; a refusal is shown in `msgId`. */
  private async request(buttonId: string, msgId: string, send: () => Promise<RoomReply>): Promise<void> {
    const button = $<HTMLButtonElement>(buttonId);
    this.busy = true;
    button.disabled = true;
    this.message(msgId, '');
    try {
      const reply = await send();
      if (!reply.ok) this.message(msgId, reply.message);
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
    ready: { shown: boolean; pressed: boolean };
    solo: boolean;
    portraits: number;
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
      ready: { shown: !ready.hidden, pressed: ready.getAttribute('aria-pressed') === 'true' },
      solo: !$('lb-solo').hidden,
      portraits: this.studio.rendered,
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
