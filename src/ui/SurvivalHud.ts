import { SURVIVAL, type SurvivalResult, type SurvivalState } from '../../shared/survival.ts';

/**
 * Survival's HUD (Phase 3.19.1): a small panel (wave, zombies, cells, survivors), a banner for wave changes, intermissions and the
 * end, a line for an eliminated player, and an arrow to the nearest energy cell. Self-contained DOM, touched only when a value
 * changes. Everything shown comes from the server's state (shared/survival.ts); nothing here decides anything.
 */
export class SurvivalHud {
  private readonly panel: HTMLElement;
  private readonly wave: HTMLElement;
  private readonly zombies: HTMLElement;
  private readonly cells: HTMLElement;
  private readonly alive: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly bannerTitle: HTMLElement;
  private readonly bannerSub: HTMLElement;
  private readonly out: HTMLElement;
  private readonly arrow: HTMLElement;
  private readonly arrowIcon: HTMLElement;
  private readonly arrowText: HTMLElement;
  private state: SurvivalState | null = null;
  /** performance.now()/1000 when `state` arrived (the intermission counts down from it). */
  private receivedAt = 0;
  private bannerUntil = 0;
  private shown = '';
  private bannerKey = '';
  private lastWave = 0;
  private lastPhase = '';
  private arrowKey = '';

  constructor(parent: HTMLElement) {
    const el = (tag: string, cls: string, text = ''): HTMLElement => {
      const e = document.createElement(tag);
      e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    this.panel = el('div', 'hud sv-panel');
    this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Survival status');
    this.wave = el('div', 'sv-wave');
    const stats = el('div', 'sv-stats');
    const stat = (icon: string, title: string): [HTMLElement, HTMLElement] => {
      const s = el('span', 'sv-stat');
      s.title = title;
      const b = el('b', '');
      s.append(el('span', 'sv-ico', icon), b);
      stats.append(s);
      return [s, b];
    };
    this.zombies = stat('🧟', 'Zombies in the town')[1];
    this.cells = stat('🔋', 'Energy cells collected / needed')[1];
    this.alive = stat('👽', 'Players still in play')[1];
    this.bar = el('div', 'sv-bar');
    this.bar.append(el('i', ''));
    this.panel.append(this.wave, stats, this.bar);

    this.banner = el('div', 'sv-banner');
    this.banner.hidden = true;
    this.bannerTitle = el('div', 'sv-banner-title');
    this.bannerSub = el('div', 'sv-banner-sub');
    this.banner.append(this.bannerTitle, this.bannerSub);
    this.banner.setAttribute('role', 'status');

    this.out = el('div', 'sv-out', 'You were tagged. You return when the wave is done.');
    this.out.hidden = true;

    this.arrow = el('div', 'sv-arrow');
    this.arrow.hidden = true;
    this.arrowIcon = el('div', 'sv-arrow-ico', '➤');
    this.arrowText = el('div', 'sv-arrow-text');
    this.arrow.append(this.arrowIcon, this.arrowText);
    this.arrow.title = 'Nearest energy cell';
    parent.append(this.panel, this.banner, this.out, this.arrow);
  }

  /** A new state arrived (or null: the match is over / not Survival). */
  set(s: SurvivalState | null, now: number): void {
    const prev = this.state;
    this.state = s;
    this.receivedAt = now;
    document.getElementById('app')?.classList.toggle('survival', !!s);
    const heads = document.querySelectorAll('#scoreboard thead th');
    if (heads.length === 3) {
      heads[1].textContent = s ? 'Energy cells' : 'Knockouts';
      heads[2].textContent = s ? 'Times tagged' : 'Times knocked out';
    }
    if (!s) {
      this.panel.hidden = this.banner.hidden = this.out.hidden = this.arrow.hidden = true;
      this.shown = this.bannerKey = this.arrowKey = '';
      this.lastWave = 0;
      this.lastPhase = '';
      return;
    }
    // Announcements.
    if (s.phase === 'wave' && s.wave > 0 && s.wave !== this.lastWave) {
      this.say(`Wave ${s.wave}`, `Collect ${s.need} energy cell${s.need === 1 ? '' : 's'}. ${s.zombies} zombie${s.zombies === 1 ? '' : 's'} about.`, now + 3.2);
    } else if (s.phase === 'intermission' && this.lastPhase !== 'intermission') {
      this.say(`Wave ${s.wave} complete!`, '', now + SURVIVAL.intermissionMs / 1000 + 5);
    } else if (s.phase === 'victory') {
      this.say('Victory!', `All ${s.waves} waves survived.`, now + 8);
    } else if (s.phase === 'defeat') {
      this.say('Defeat', `The horde won in wave ${s.wave}.`, now + 8);
    }
    if (s.pressure > (prev?.pressure ?? 0) && s.phase === 'wave') this.say('The horde grows!', 'Find the energy cells.', now + 2.4);
    this.lastWave = s.wave > 0 ? s.wave : this.lastWave;
    this.lastPhase = s.phase;
  }

  private say(title: string, sub: string, until: number): void {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.bannerUntil = until;
    this.bannerKey = '';
    this.banner.classList.remove('pop');
    void this.banner.offsetWidth; // restart the animation
    this.banner.classList.add('pop');
  }

  /**
   * Every frame. `now`: performance.now()/1000. `eliminated`: this player is out. `cell`: the nearest cell as an angle relative to
   * where the camera looks (radians, positive = to the right) and a distance in metres, or null.
   */
  update(now: number, eliminated: boolean, cell: { angle: number; dist: number } | null): void {
    const s = this.state;
    if (!s || s.wave === 0) {
      return;
    }
    const left = s.phase === 'intermission' ? Math.max(0, Math.ceil((s.leftMs - (now - this.receivedAt) * 1000) / 1000)) : 0;
    const key = `${s.phase}|${s.wave}|${s.waves}|${s.zombies}|${s.got}|${s.need}|${s.alive}|${s.total}|${left}`;
    if (key !== this.shown) {
      this.shown = key;
      this.panel.hidden = false;
      this.wave.textContent = s.phase === 'intermission' ? `Wave ${s.wave} / ${s.waves} · next in ${left}s` : `Wave ${s.wave} / ${s.waves}`;
      this.zombies.textContent = String(s.zombies);
      this.cells.textContent = `${s.got}/${s.need}`;
      this.alive.textContent = `${s.alive}/${s.total}`;
      (this.bar.firstElementChild as HTMLElement).style.width = `${s.need > 0 ? Math.round((100 * s.got) / s.need) : 0}%`;
      this.panel.classList.toggle('done', s.phase !== 'wave');
      this.panel.classList.toggle('danger', s.phase === 'wave' && s.alive <= 1 && s.total > 1);
    }
    // The banner (an intermission shows its countdown).
    const showBanner = now < this.bannerUntil;
    const sub = s.phase === 'intermission' ? `Next wave in ${left}…` : null;
    const bk = `${showBanner}|${sub}`;
    if (bk !== this.bannerKey) {
      this.bannerKey = bk;
      this.banner.hidden = !showBanner;
      if (sub !== null) this.bannerSub.textContent = sub;
    }
    const out = eliminated && s.phase === 'wave';
    if (this.out.hidden === out) this.out.hidden = !out;
    // The arrow to the nearest cell.
    const showArrow = !!cell && s.phase === 'wave' && !eliminated;
    const ak = showArrow ? `${Math.round(cell!.angle * 20)}|${Math.round(cell!.dist)}` : '';
    if (ak !== this.arrowKey) {
      this.arrowKey = ak;
      this.arrow.hidden = !showArrow;
      if (showArrow) {
        this.arrowIcon.style.transform = `rotate(${(cell!.angle - Math.PI / 2).toFixed(3)}rad)`; // the glyph points right at 0
        this.arrowText.textContent = `${Math.round(cell!.dist)} m`;
      }
    }
  }

  /** What the results show for a finished match. */
  static describe(r: SurvivalResult): { title: string; sub: string } {
    if (r.result === 'victory') return { title: 'Victory!', sub: `All ${r.waves} waves survived · ${r.cells} energy cells collected` };
    if (r.result === 'defeat') return { title: 'Defeat', sub: `The horde won in wave ${r.wave} of ${r.waves} · ${r.cells} energy cells collected` };
    return { title: 'Match ended', sub: `The host ended the match in wave ${r.wave} of ${r.waves}` };
  }
}
