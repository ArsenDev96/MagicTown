import { SURVIVAL, type SurvivalResult, type SurvivalState } from '../../shared/survival.ts';

/**
 * Survival's HUD (Phase 3.19.1; zombie combat since Phase 3.19.3): a small panel (wave, zombies left, players still standing, our
 * own zombie defeats, the intermission countdown), our health bar, a red flash when a zombie hits us, a banner for wave changes,
 * intermissions and the end, and a line for an eliminated player. Self-contained DOM, touched only when a value changes.
 * Everything shown comes from the server (shared/survival.ts); nothing here decides anything.
 */
export class SurvivalHud {
  private readonly panel: HTMLElement;
  private readonly wave: HTMLElement;
  private readonly left: HTMLElement;
  private readonly alive: HTMLElement;
  private readonly mine: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly bannerTitle: HTMLElement;
  private readonly bannerSub: HTMLElement;
  private readonly out: HTMLElement;
  private readonly health: HTMLElement;
  private readonly healthFill: HTMLElement;
  private readonly healthText: HTMLElement;
  private readonly hurtFlash: HTMLElement;
  private state: SurvivalState | null = null;
  /** performance.now()/1000 when `state` arrived (the intermission counts down from it). */
  private receivedAt = 0;
  private bannerUntil = 0;
  private shown = '';
  private bannerKey = '';
  private healthKey = '';
  private lastWave = 0;
  private lastPhase = '';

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
    const stat = (icon: string, title: string, cls = ''): HTMLElement => {
      const s = el('span', `sv-stat ${cls}`.trim());
      s.title = title;
      const b = el('b', '');
      s.append(el('span', 'sv-ico', icon), b);
      stats.append(s);
      return b;
    };
    this.left = stat('🧟', 'Zombies left in this wave');
    this.alive = stat('👽', 'Players still standing', 'sv-alive');
    this.mine = stat('💥', 'Zombies you defeated');
    this.bar = el('div', 'sv-bar');
    this.bar.append(el('i', ''));
    this.panel.append(this.wave, stats, this.bar);

    this.banner = el('div', 'sv-banner');
    this.banner.hidden = true;
    this.bannerTitle = el('div', 'sv-banner-title');
    this.bannerSub = el('div', 'sv-banner-sub');
    this.banner.append(this.bannerTitle, this.bannerSub);
    this.banner.setAttribute('role', 'status');

    this.out = el('div', 'sv-out', 'You are down! You return when your team clears the wave.');
    this.out.hidden = true;

    this.health = el('div', 'sv-health');
    this.health.hidden = true;
    this.health.setAttribute('role', 'meter');
    this.health.setAttribute('aria-label', 'Health');
    this.healthFill = el('i', '');
    const track = el('div', 'sv-health-bar');
    track.append(this.healthFill);
    this.healthText = el('span', 'sv-health-text');
    this.health.append(el('span', 'sv-health-ico', '❤️'), track, this.healthText);

    this.hurtFlash = el('div', 'sv-hurt');
    this.hurtFlash.setAttribute('aria-hidden', 'true');
    parent.append(this.hurtFlash, this.panel, this.banner, this.out, this.health);
  }

  /** A new state arrived (or null: the match is over / not Survival). */
  set(s: SurvivalState | null, now: number): void {
    this.state = s;
    this.receivedAt = now;
    document.getElementById('app')?.classList.toggle('survival', !!s);
    const heads = document.querySelectorAll('#scoreboard thead th');
    if (heads.length === 3) {
      heads[1].textContent = s ? 'Zombies defeated' : 'Knockouts';
      heads[2].textContent = s ? 'Times down' : 'Times knocked out';
    }
    if (!s) {
      this.panel.hidden = this.banner.hidden = this.out.hidden = this.health.hidden = true;
      this.shown = this.bannerKey = this.healthKey = '';
      this.lastWave = 0;
      this.lastPhase = '';
      return;
    }
    // Announcements.
    if (s.phase === 'wave' && s.wave > 0 && s.wave !== this.lastWave) {
      // Phase 3.19.7: the wave's Runners and Tanks, when there are any ("Defeat 12 zombies! · 3 Runners · 2 Tanks").
      const [, runners = 0, tanks = 0] = s.mix ?? [];
      const extra = [runners ? `${runners} Runner${runners === 1 ? '' : 's'}` : '', tanks ? `${tanks} Tank${tanks === 1 ? '' : 's'}` : ''].filter(Boolean);
      this.say(`Wave ${s.wave}`, `Defeat ${s.goal} zombie${s.goal === 1 ? '' : 's'}!${extra.length ? ' · ' + extra.join(' · ') : ''}`, now + 3.2);
    } else if (s.phase === 'intermission' && this.lastPhase !== 'intermission') {
      this.say(`Wave ${s.wave} cleared!`, '', now + SURVIVAL.intermissionMs / 1000 + 5);
    } else if (s.phase === 'victory' && this.lastPhase !== 'victory') {
      this.say('Victory!', `All ${s.waves} waves survived.`, now + 8);
    } else if (s.phase === 'defeat' && this.lastPhase !== 'defeat') {
      this.say('Defeat', `The horde won in wave ${s.wave}.`, now + 8);
    }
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

  /** We were hit (`hit`) or healed: the bar shakes or glows; a hit also flashes the screen's edges red. */
  pulse(kind: 'hit' | 'healed'): void {
    const cls = kind === 'hit' ? 'hit' : 'healed';
    this.health.classList.remove('hit', 'healed');
    void this.health.offsetWidth;
    this.health.classList.add(cls);
    if (kind === 'hit') {
      this.hurtFlash.classList.remove('on');
      void this.hurtFlash.offsetWidth;
      this.hurtFlash.classList.add('on');
    }
  }

  /**
   * Every frame. `now`: performance.now()/1000. `eliminated`: this player is out. `hp`/`maxHp`: our health (null: unknown yet).
   * `defeats`: the zombies we defeated this match.
   */
  update(now: number, eliminated: boolean, hp: number | null, maxHp: number, defeats: number): void {
    const s = this.state;
    if (!s || s.wave === 0) return;
    // A paused match (Phase 3.20.1) shows its intermission's time left without counting down.
    const left = s.phase !== 'intermission' ? 0 : Math.max(0, Math.ceil((s.leftMs - (s.paused ? 0 : (now - this.receivedAt) * 1000)) / 1000));
    const remaining = Math.max(0, s.goal - s.defeated);
    const key = `${s.phase}|${s.wave}|${s.waves}|${remaining}|${s.goal}|${s.alive}|${s.total}|${defeats}|${left}`;
    if (key !== this.shown) {
      this.shown = key;
      this.panel.hidden = false;
      this.wave.textContent = s.phase === 'intermission' ? `Wave ${s.wave} / ${s.waves} · next in ${left}s` : `Wave ${s.wave} / ${s.waves}`;
      this.left.textContent = s.phase === 'wave' ? String(remaining) : '0';
      this.alive.textContent = `${s.alive}/${s.total}`;
      this.mine.textContent = String(defeats);
      (this.bar.firstElementChild as HTMLElement).style.width = `${s.goal > 0 ? Math.round((100 * s.defeated) / s.goal) : 0}%`;
      this.panel.classList.toggle('done', s.phase !== 'wave');
      this.panel.classList.toggle('danger', s.phase === 'wave' && s.alive <= 1 && s.total > 1);
    }
    // Health.
    const showHealth = hp !== null && (s.phase === 'wave' || s.phase === 'intermission');
    const shownHp = eliminated ? 0 : Math.max(0, hp ?? 0);
    const hk = showHealth ? `${shownHp}|${maxHp}|${eliminated}` : '';
    if (hk !== this.healthKey) {
      this.healthKey = hk;
      this.health.hidden = !showHealth;
      if (showHealth) {
        const pct = maxHp > 0 ? Math.max(0, Math.min(100, (100 * shownHp) / maxHp)) : 0;
        this.healthFill.style.width = `${pct}%`;
        this.healthText.textContent = `${shownHp} / ${maxHp}`;
        this.health.setAttribute('aria-valuenow', String(shownHp));
        this.health.setAttribute('aria-valuemax', String(maxHp));
        this.health.classList.toggle('low', pct <= 30);
        this.health.classList.toggle('out', eliminated);
      }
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
  }

  /** The intermission's time left (s; 0 outside one), frozen while a solo match is paused (the upgrade cards' timer). */
  intermissionLeft(now: number): number {
    const s = this.state;
    if (!s || s.phase !== 'intermission') return 0;
    return Math.max(0, (s.leftMs - (s.paused ? 0 : (now - this.receivedAt) * 1000)) / 1000);
  }

  /** What the results show for a finished match. */
  static describe(r: SurvivalResult): { title: string; sub: string } {
    const n = r.defeated ?? 0;
    const zombies = `${n} zombie${n === 1 ? '' : 's'} defeated`;
    if (r.result === 'victory') return { title: 'Victory!', sub: `All ${r.waves} waves survived · ${zombies}` };
    if (r.result === 'defeat') return { title: 'Defeat', sub: `The horde won in wave ${r.wave} of ${r.waves} · ${zombies}` };
    return { title: 'Match ended', sub: `The host ended the match in wave ${r.wave} of ${r.waves} · ${zombies}` };
  }
}
