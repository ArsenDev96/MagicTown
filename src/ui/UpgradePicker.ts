import { UPGRADE_DEFS, levelOf, type PickReply, type UpgradeId, type UpgradeState } from '../../shared/upgrades.ts';
import { isMilestone } from '../../shared/survival.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import { ABILITY_ICON } from './teamIcons';

/**
 * Survival's between-wave upgrade cards (Phase 3.19.6). During an intermission the server offers three cards; this shows them
 * (icon, name, description, current and next level), the time left to choose, and the choice: a click, a tap, or the keys 1–3.
 * The server decides everything (which cards, whether a pick counts, the automatic pick when time runs out); this only asks and
 * shows. A weapon's own upgrades (Phase 3.21.9) carry the weapon's picture and name on a tag. Self-contained DOM with procedural SVG icons (no image assets), touched only when something changes.
 */

type Pick = (wave: number, id: UpgradeId) => Promise<PickReply | { ok: false; code: 'no-answer' }>;

/** Each card's colour (CSS) and its icon, drawn in a 48×48 box. */
const LOOK: Record<UpgradeId, { color: string; icon: () => string }> = {
  vitality: { color: '#e5484d', icon: () => `${heart('#ff6b6b', '#c62f3a')}<path d="M24 16v14M17 23h14" stroke="#fff" stroke-width="4" stroke-linecap="round"/>` },
  'quick-pulse': { color: '#f2b705', icon: () => `<circle cx="24" cy="24" r="19" fill="#fff3c4" stroke="#f2b705" stroke-width="3"/><path d="M27 6 13 27h10l-3 15 15-22H25z" fill="#ffcf33" stroke="#b07a00" stroke-width="2" stroke-linejoin="round"/>` },
  'power-surge': { color: '#f06a1d', icon: () => `<path d="${star(24, 24, 21, 10, 9)}" fill="#ffb14a" stroke="#c4470c" stroke-width="2.5" stroke-linejoin="round"/><circle cx="24" cy="24" r="7" fill="#fff1c9"/>` },
  'long-reach': { color: '#7b5cf0', icon: () => `<circle cx="28" cy="24" r="16" fill="none" stroke="#b9a5ff" stroke-width="3"/><circle cx="28" cy="24" r="9" fill="none" stroke="#8a6cf5" stroke-width="3"/><circle cx="28" cy="24" r="3.5" fill="#5b3fd6"/><path d="M3 24h20m-6-6 6 6-6 6" stroke="#5b3fd6" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  'fast-feet': { color: '#13a8c9', icon: () => `<path d="M8 15h10M4 24h12M8 33h10" stroke="#7ad8ec" stroke-width="3.5" stroke-linecap="round"/><path d="M22 12l11 12-11 12M31 12l11 12-11 12" stroke="#0e88a6" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  resistance: { color: '#4a6fa5', icon: () => `<path d="M24 4l16 6v12c0 11-7 18-16 22C15 40 8 33 8 22V10z" fill="#9fb8dc" stroke="#2f4f7f" stroke-width="2.5" stroke-linejoin="round"/><path d="M24 9v30c7-3.5 11-9 11-17V13.5z" fill="#c9d8ee"/><path d="M17 23l5 5 9-10" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  regeneration: { color: '#2fb36b', icon: () => `<path d="M38 18A15 15 0 1 0 39 30" stroke="#2fb36b" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M41 9l-2 10-9-3" stroke="#2fb36b" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 17v14M17 24h14" stroke="#1a8a4c" stroke-width="4.5" stroke-linecap="round"/>` },
  'frost-touch': { color: '#3a9be0', icon: () => `<circle cx="24" cy="24" r="20" fill="#e3f3ff"/>${snowflake(24, 24, 17, '#2b86cf')}` },
  recovery: { color: '#d14fa0', icon: () => `${heart('#f59ad0', '#a8337a')}<path d="M24 31V17m-6 6 6-6 6 6" stroke="#fff" stroke-width="3.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  // Energy Pulse (Phase 3.21.9): a wave pushing outwards; a cone opening wide; an orb with its fading repeats.
  'force-wave': { color: '#0f9f8c', icon: () => `<path d="M8 12q9 12 0 24M17 8q12 16 0 32" stroke="#4fd8c4" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M26 24h17m-8-8 8 8-8 8" stroke="#0b7d6e" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  'wide-pulse': { color: '#1c8fc4', icon: () => `<path d="M24 43 5 15a24 24 0 0 1 38 0z" fill="#a9e2fb" stroke="#1c8fc4" stroke-width="2.5" stroke-linejoin="round"/><path d="M24 43 15 17a20 20 0 0 1 18 0z" fill="#4db8e8"/><path d="M12 7 4 12l1.500-9M36 7l8 5-1.500-9" stroke="#0f6d99" stroke-width="3.500" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  'echo-pulse': { color: '#7a55e6', icon: () => `<circle cx="14" cy="24" r="9.500" fill="#7a55e6"/><circle cx="14" cy="24" r="4" fill="#efe7ff"/><path d="M28 12q8 12 0 24" stroke="#9c80f2" stroke-width="4.500" fill="none" stroke-linecap="round"/><path d="M36 8q11 16 0 32" stroke="#c9b9fa" stroke-width="4" fill="none" stroke-linecap="round" stroke-dasharray="5 6"/>` },
  // Plasma Blaster: a bolt through two rings; two bolts; a target with a burst in it.
  'piercing-shot': { color: '#2f6fe0', icon: () => `<ellipse cx="17" cy="24" rx="6" ry="13" fill="none" stroke="#9dbdf5" stroke-width="4"/><ellipse cx="31" cy="24" rx="6" ry="13" fill="none" stroke="#9dbdf5" stroke-width="4"/><path d="M3 24h34" stroke="#2f6fe0" stroke-width="5.500" stroke-linecap="round"/><path d="M35 16l11 8-11 8z" fill="#1d4fae"/>` },
  'twin-shot': { color: '#3a4fd0', icon: () => `<path d="M5 16h14M11 33h10" stroke="#a9b6f7" stroke-width="4" stroke-linecap="round"/><ellipse cx="31" cy="16" rx="12" ry="7" fill="#3a4fd0"/><ellipse cx="34" cy="16" rx="5.500" ry="3" fill="#dbe3ff"/><ellipse cx="31" cy="33" rx="9" ry="5" fill="#6f82ee"/><ellipse cx="33" cy="33" rx="4" ry="2.200" fill="#e8edff"/>` },
  'critical-charge': { color: '#d9780f', icon: () => `<circle cx="24" cy="24" r="15" fill="none" stroke="#2f6fe0" stroke-width="3.500"/><path d="M24 3v9M24 36v9M3 24h9M36 24h9" stroke="#2f6fe0" stroke-width="3.500" stroke-linecap="round"/><path d="${star(24, 24, 12, 5.5, 6)}" fill="#ffc23a" stroke="#c4600c" stroke-width="2" stroke-linejoin="round"/>` },
  // Arc Blaster: linked zombies-to-be; a bolt that grows; a bolt in a ring that pulls down.
  'extended-chain': { color: '#7d4df0', icon: () => `<path d="M9 36 18 17l8 15 9-18 6 9" stroke="#b79bff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><g fill="#6a35e6"><circle cx="9" cy="36" r="5.500"/><circle cx="18" cy="16" r="5"/><circle cx="27" cy="33" r="4.500"/><circle cx="36" cy="13" r="4"/></g><path d="M41 26v10M36 31h10" stroke="#e0a100" stroke-width="3.500" stroke-linecap="round"/>` },
  overload: { color: '#c99400', icon: () => `<path d="M20 3 6 26h10l-4 19 22-26H22l7-16z" fill="#ffd23a" stroke="#a87400" stroke-width="2.500" stroke-linejoin="round"/><path d="M39 32V14m-6 6 6-6 6 6" stroke="#7d4df0" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
  paralysis: { color: '#a043c9', icon: () => `<circle cx="24" cy="22" r="17" fill="#f3e4fb" stroke="#a043c9" stroke-width="3" stroke-dasharray="7 4"/><path d="M27 8 15 24h8l-3 12 13-17h-8z" fill="#ffd23a" stroke="#8a5a00" stroke-width="2" stroke-linejoin="round"/><path d="M15 40l9 5 9-5" stroke="#a043c9" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` },
};

function heart(fill: string, stroke: string): string {
  return `<path d="M24 42C11 33 5 26 5 18a9.5 9.5 0 0 1 19-3 9.5 9.5 0 0 1 19 3c0 8-6 15-19 24z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>`;
}

/** A star's outline: `n` points between radius `r` and `ri` around (cx, cy). */
function star(cx: number, cy: number, r: number, ri: number, n: number): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const rr = i % 2 ? ri : r;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

/** A six-armed snowflake with two twigs on each arm. */
function snowflake(cx: number, cy: number, r: number, color: string): string {
  let d = '';
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 - Math.PI / 2;
    const ex = cx + Math.cos(a) * r, ey = cy + Math.sin(a) * r;
    d += `M${cx} ${cy}L${ex.toFixed(1)} ${ey.toFixed(1)}`;
    for (const t of [0.55, 0.8]) {
      const bx = cx + Math.cos(a) * r * t, by = cy + Math.sin(a) * r * t;
      const len = r * 0.28 * (t === 0.55 ? 1 : 0.75);
      for (const s of [-1, 1]) {
        const b = a + s * 0.75;
        d += `M${bx.toFixed(1)} ${by.toFixed(1)}l${(Math.cos(b) * len).toFixed(1)} ${(Math.sin(b) * len).toFixed(1)}`;
      }
    }
  }
  return `<path d="${d}" stroke="${color}" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="3.5" fill="${color}"/>`;
}

export function upgradeIcon(id: UpgradeId): string {
  return `<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">${LOOK[id].icon()}</svg>`;
}

/** How long a made choice stays on screen before the cards step aside (s). */
const CHOSEN_SHOW = 1.6;
/** How long the "chosen for you" note shows (s). */
const TOAST_SHOW = 3.2;

export class UpgradePicker {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly timerFill: HTMLElement;
  private readonly timerText: HTMLElement;
  private readonly cardsEl: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly parent: HTMLElement;
  private cards: { id: UpgradeId; el: HTMLButtonElement }[] = [];
  private state: UpgradeState | null = null;
  /** The offer shown ("wave|cards"), the card asked for and not yet answered, and when a made choice stops being shown. */
  private shownKey = '';
  private pending: UpgradeId | null = null;
  private chosenUntil = 0;
  private toastUntil = 0;
  /** Time left when the cards appeared (s): the bar's full length. */
  private total = 10;
  private timerKey = '';
  private visible = false;
  private now = 0;
  /** Set by the game: the pause menu is open in front (keys do nothing), or the cards may not show at all (not an intermission). */
  blocked = false;
  private readonly pick: Pick;
  /** Called after a card was chosen by click or tap (the game takes the mouse back). */
  onChosen: (() => void) | null = null;

  constructor(parent: HTMLElement, pick: Pick) {
    this.pick = pick;
    this.parent = parent;
    const el = (tag: string, cls: string, text = ''): HTMLElement => {
      const e = document.createElement(tag);
      e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    this.root = el('div', 'up-picker');
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Choose an upgrade');
    const head = el('div', 'up-head');
    this.title = el('div', 'up-title', 'Choose an upgrade');
    const timer = el('div', 'up-timer');
    const track = el('div', 'up-timer-bar');
    this.timerFill = el('i', '');
    track.append(this.timerFill);
    this.timerText = el('span', 'up-timer-text');
    timer.append(el('span', 'up-timer-ico', '⏱'), track, this.timerText);
    head.append(this.title, timer);
    this.cardsEl = el('div', 'up-cards');
    this.foot = el('div', 'up-foot');
    this.root.append(head, this.cardsEl, this.foot);
    this.toast = el('div', 'up-toast');
    this.toast.hidden = true;
    this.toast.setAttribute('role', 'status');
    parent.append(this.root, this.toast);
    document.addEventListener('keydown', (e) => {
      if (!this.open || this.blocked || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (!m) return;
      const card = this.cards[Number(m[1]) - 1];
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      this.choose(card.id, false);
    }, true);
  }

  /** Waiting for this player's choice (cards showing, nothing picked or asked yet). */
  get open(): boolean {
    const o = this.state?.offer;
    return this.visible && !!o && !o.picked && this.pending === null;
  }

  /** The cards are on screen (waiting for a choice, or showing the one just made). */
  get shown(): boolean {
    return this.visible;
  }

  /** The server's upgrade state (null: none). An automatic pick is announced. */
  set(u: UpgradeState | null, prev: UpgradeState | null): void {
    this.state = u;
    const o = u?.offer ?? null;
    if (o?.picked && o.auto && !prev?.offer?.picked) {
      const def = UPGRADE_DEFS[o.picked];
      this.say(`⏱ Time's up: ${def.name} chosen for you (Lv ${levelOf(u!.levels, o.picked)})`);
    }
    if (o?.picked && !o.auto && prev?.offer && !prev.offer.picked) this.chosenUntil = this.now + CHOSEN_SHOW;
    if (!o || o.picked) this.pending = null;
    this.render();
  }

  private say(text: string): void {
    this.toast.textContent = text;
    this.toast.hidden = false;
    this.toast.classList.remove('pop');
    void this.toast.offsetWidth;
    this.toast.classList.add('pop');
    this.toastUntil = this.now + TOAST_SHOW;
    this.placeToast();
  }

  /** Builds the cards for a new offer; marks the chosen one. */
  private render(): void {
    const u = this.state;
    const o = u?.offer ?? null;
    const key = o ? `${o.wave}|${o.cards.join(',')}` : '';
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.cardsEl.textContent = '';
      this.cards = [];
      // Phase 3.19.8: every fifth wave is a milestone (the HUD's banner steps behind the cards, so they say it); an offer can
      // have fewer than three cards once most upgrades are maxed, and the grid narrows to fit them.
      const milestone = !!o && isMilestone(o.wave);
      this.title.textContent = !o ? 'Choose an upgrade' : milestone ? `🏆 ${o.wave} waves survived! Choose an upgrade` : `Wave ${o.wave} cleared! Choose an upgrade`;
      this.root.classList.toggle('milestone', milestone);
      this.cardsEl.style.setProperty('--up-n', String(Math.max(1, o?.cards.length ?? 3)));
      if (o) {
        o.cards.forEach((id, i) => {
          const def = UPGRADE_DEFS[id];
          const level = levelOf(u!.levels, id);
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'up-card';
          b.dataset.id = id;
          const own = def.weapon ? WEAPONS[def.weapon] : null; // only for this weapon (Phase 3.21.9)
          b.classList.toggle('own', !!own);
          b.style.setProperty('--up', LOOK[id].color);
          const next = level + 1;
          const pips = Array.from({ length: def.maxLevel }, (_, k) => `<i class="${k < level ? 'on' : k === level ? 'next' : ''}"></i>`).join('');
          b.innerHTML = `<span class="up-key">${i + 1}</span><span class="up-icon">${upgradeIcon(id)}</span>`
            + `<span class="up-name"></span><span class="up-desc"></span>`
            + `<span class="up-level"><span class="up-pips">${pips}</span><span class="up-lv"></span></span>`
            + (own ? `<span class="up-weapon">${ABILITY_ICON[own.id]}<span></span></span>` : '')
            + `<span class="up-total"></span><span class="up-check" aria-hidden="true">✓</span>`;
          b.querySelector('.up-name')!.textContent = def.name;
          if (own) b.querySelector('.up-weapon span')!.textContent = own.name;
          b.querySelector('.up-desc')!.textContent = def.blurb;
          b.querySelector('.up-lv')!.textContent = level === 0 ? `New · Lv 1${def.maxLevel === 1 ? ' (max)' : ''}` : `Lv ${level} → ${next}${next >= def.maxLevel ? ' (max)' : ''}`;
          b.querySelector('.up-total')!.textContent = `Lv ${next}: ${def.total(next)}`;
          b.setAttribute('aria-label', `${def.name}${own ? ` (${own.name} only)` : ''}: ${def.blurb}. Level ${level} to ${next} of ${def.maxLevel}. Key ${i + 1}.`);
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            this.choose(id, true);
          });
          this.cardsEl.append(b);
          this.cards.push({ id, el: b });
        });
      }
    }
    const picked = o?.picked ?? this.pending;
    for (const c of this.cards) {
      c.el.classList.toggle('picked', c.id === picked);
      c.el.classList.toggle('dim', !!picked && c.id !== picked);
      c.el.classList.toggle('waiting', c.id === this.pending);
      c.el.disabled = !!picked;
      c.el.setAttribute('aria-pressed', String(c.id === picked));
    }
    this.root.classList.toggle('chosen', !!o?.picked);
    if (o?.picked) {
      const def = UPGRADE_DEFS[o.picked];
      this.foot.textContent = `✓ ${def.name} Lv ${levelOf(u!.levels, o.picked)}${o.auto ? ' (chosen for you)' : ''}`;
    } else {
      const n = this.cards.length;
      this.foot.textContent = this.pending ? 'Choosing…' : `Click or tap a card, or press ${n > 1 ? `1–${n}` : '1'}`;
    }
  }

  private async choose(id: UpgradeId, byPointer: boolean): Promise<void> {
    const o = this.state?.offer;
    if (!o || o.picked || this.pending || !o.cards.includes(id)) return;
    this.pending = id;
    this.render();
    if (byPointer) this.onChosen?.();
    const reply = await this.pick(o.wave, id);
    if (this.pending !== id) return; // the server's state already settled it
    this.pending = null;
    if (!reply.ok && reply.code !== 'already-picked') {
      const card = this.cards.find((c) => c.id === id)?.el;
      card?.classList.remove('refused');
      void card?.offsetWidth;
      card?.classList.add('refused');
    }
    this.render();
  }

  /**
   * Every frame. `active`: a Survival intermission is on (cards may show). `leftSec`: the intermission's time left (frozen while a
   * solo match is paused).
   */
  update(now: number, active: boolean, leftSec: number): void {
    this.now = now;
    const o = this.state?.offer ?? null;
    const show = active && !!o && (!o.picked || now < this.chosenUntil);
    if (show !== this.visible) {
      this.visible = show;
      this.root.hidden = !show;
      if (show && !o!.picked) {
        this.total = Math.max(1, leftSec);
        this.root.classList.remove('enter');
        void this.root.offsetWidth;
        this.root.classList.add('enter');
      }
    }
    if (show) {
      const secs = Math.ceil(Math.max(0, leftSec));
      const frac = Math.max(0, Math.min(1, leftSec / this.total));
      const tk = `${secs}|${Math.round(frac * 100)}`;
      if (tk !== this.timerKey) {
        this.timerKey = tk;
        this.timerText.textContent = `${secs} s`;
        this.timerFill.style.width = `${Math.round(frac * 100)}%`;
        this.root.classList.toggle('hurry', secs <= 3 && !o!.picked);
      }
    }
    if (!this.toast.hidden) {
      if (now >= this.toastUntil) this.toast.hidden = true;
      else this.placeToast();
    }
  }

  /**
   * The toast usually appears as the next wave starts, with its banner: it then sits just below the banner instead of on top of it
   * (the banner's height depends on the screen and the wave), and below the health bar if that is in the way, never lower than the
   * screen allows. Layout boxes, not on-screen rectangles: the banner pops in scaled, and the toast should not drift with it.
   * Without a banner the toast keeps its place from the style sheet. On a touch screen it also slides left, clear of the action
   * buttons, if that low it would reach them (a short phone held sideways; v0.4.0 mobile review).
   */
  private placeToast(): void {
    const box = (e: HTMLElement | null): { top: number; bottom: number } | null => {
      if (!e || e.hidden || !e.offsetHeight || getComputedStyle(e).visibility === 'hidden') return null;
      if (e.offsetParent === this.parent) return { top: e.offsetTop, bottom: e.offsetTop + e.offsetHeight };
      const r = e.getBoundingClientRect(), p = this.parent.getBoundingClientRect();
      return { top: r.top - p.top, bottom: r.bottom - p.top };
    };
    const banner = box(this.parent.querySelector<HTMLElement>('.sv-banner'));
    let top = '';
    let left = '';
    if (banner) {
      const h = this.toast.offsetHeight || 40;
      let y = banner.bottom + 10;
      const hp = box(this.parent.querySelector<HTMLElement>('.sv-health'));
      if (hp && y < hp.bottom && y + h > hp.top) y = hp.bottom + 8;
      y = Math.round(Math.max(0, Math.min(y, this.parent.clientHeight - h - 8)));
      top = `${y}px`;
      // The touch buttons in the toast's rows (none on desktop: the touch controls are hidden there).
      const w = this.toast.offsetWidth, p = this.parent.getBoundingClientRect();
      let edge = Infinity;
      for (const b of this.parent.querySelectorAll<HTMLElement>('.tc-actions .tc-btn')) {
        const r = b.getBoundingClientRect();
        if (r.width && r.top - p.top < y + h && r.bottom - p.top > y) edge = Math.min(edge, r.left - p.left);
      }
      const centre = this.parent.clientWidth / 2;
      if (centre + w / 2 > edge - 8) left = `${Math.round(Math.max(8 + w / 2, edge - 8 - w / 2))}px`;
    }
    if (this.toast.style.top !== top) this.toast.style.top = top;
    if (this.toast.style.left !== left) this.toast.style.left = left;
  }

  /** Test and debugging aid. */
  describe(): { shown: boolean; open: boolean; cards: string[]; picked: string | null; pending: string | null; timer: string; toast: string | null; title: string; milestone: boolean; foot: string; columns: string } {
    return {
      shown: this.visible, open: this.open, cards: this.cards.map((c) => c.id), picked: this.state?.offer?.picked ?? null, pending: this.pending,
      timer: this.timerText.textContent ?? '', toast: this.toast.hidden ? null : this.toast.textContent,
      title: this.title.textContent ?? '', milestone: this.root.classList.contains('milestone'), foot: this.foot.textContent ?? '',
      columns: getComputedStyle(this.cardsEl).gridTemplateColumns,
    };
  }
}
