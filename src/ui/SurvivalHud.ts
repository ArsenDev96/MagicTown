import { WAVE_EVENT_DEFS } from '../../shared/events.ts';
import { BOSS_NAMES, isMilestone, SURVIVAL, type SurvivalResult, type SurvivalState } from '../../shared/survival.ts';

/** A banner's look: plain, the golden milestone (Phase 3.19.8), or the boss's (Phase 3.19.9: his wave, his rage, his fall), or a wave event's (Phase 3.21.10). */
export type BannerStyle = '' | 'milestone' | 'boss' | 'rage' | 'event';

/** "+15% health · +9% damage · +5% speed" for an endless wave's zombie factors (Phase 3.19.8); '' when they are all 1. */
export function powerText(power: readonly number[] | undefined): string {
  if (!power) return '';
  const names = ['health', 'damage', 'speed'];
  return power.map((f, i) => ({ p: Math.round((f - 1) * 100), n: names[i] })).filter((x) => x.p > 0).map((x) => `+${x.p}% ${x.n}`).join(' · ');
}

/** "12:34" or "1:02:03" for a time in play (ms, whole seconds). */
export function playedClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/**
 * Survival's HUD (Phase 3.19.1; zombie combat since Phase 3.19.3; one compact row since Phase 3.21.7): a small panel (wave, zombies left, players still standing, our
 * own zombie defeats, the intermission countdown), our health bar (in every mode since Phase 3.21.7: `updateHealth`), a red flash when a zombie hits us, a banner for wave changes,
 * intermissions, milestones (every five waves cleared: Phase 3.19.8) and the end, and a line for an eliminated player. Self-contained DOM, touched only when a value changes.
 * Everything shown comes from the server (shared/survival.ts); nothing here decides anything.
 */
export class SurvivalHud {
  private readonly panel: HTMLElement;
  private readonly wave: HTMLElement;
  /** The running wave's event, beside the wave number: its icon, and its name where there is room (Phase 3.21.10). */
  private readonly event: HTMLElement;
  private readonly eventIcon: HTMLElement;
  private readonly eventName: HTMLElement;
  private readonly left: HTMLElement;
  private readonly alive: HTMLElement;
  private readonly mine: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly bannerTitle: HTMLElement;
  private readonly bannerSub: HTMLElement;
  private readonly bannerNote: HTMLElement;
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
    this.event = el('div', 'sv-event');
    this.event.hidden = true;
    this.event.setAttribute('role', 'img');
    this.eventIcon = el('span', 'sv-event-ico');
    this.eventName = el('span', 'sv-event-name');
    this.event.append(this.eventIcon, this.eventName);
    const stats = el('div', 'sv-stats');
    const stat = (icon: string, title: string, cls = ''): HTMLElement => {
      const s = el('span', `sv-stat ${cls}`.trim());
      s.title = title;
      const b = el('b', '');
      s.append(el('span', 'sv-ico', icon), b);
      stats.append(s);
      return b;
    };
    this.left = stat('🧟', 'Zombies left in this wave (those still to come included)');
    this.alive = stat('👽', 'Players still standing', 'sv-alive');
    this.mine = stat('★', 'Score: zombies you defeated', 'sv-score');
    this.bar = el('div', 'sv-bar');
    this.bar.append(el('i', ''));
    this.panel.append(this.wave, this.event, stats, this.bar);

    this.banner = el('div', 'sv-banner');
    this.banner.hidden = true;
    this.bannerTitle = el('div', 'sv-banner-title');
    this.bannerSub = el('div', 'sv-banner-sub');
    this.bannerNote = el('div', 'sv-banner-note');
    this.bannerNote.hidden = true;
    this.banner.append(this.bannerTitle, this.bannerSub, this.bannerNote);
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
      // Phase 3.19.8: an endless wave's stronger zombies ("Stronger horde: +15% health · +9% damage · +5% speed").
      const power = powerText(s.power);
      if (s.boss) {
        // A boss wave (Phase 3.19.9): the boss is the news; his horde is smaller.
        const name = BOSS_NAMES[s.boss.kind] ?? 'boss';
        const escorts = Math.max(0, s.goal - 1);
        this.say(`👑 Boss wave ${s.wave}`, `The ${name} ${s.boss.appearance > 1 ? 'returns, stronger' : 'rises'}! · ${escorts} zombie${escorts === 1 ? '' : 's'} with him`, now + 4.5,
          'Ground Slam: leave the red ring, or jump as it lands', 'boss');
      } else if (s.event && WAVE_EVENT_DEFS[s.event.id]) {
        // A wave event (Phase 3.21.10): what is different about this wave is the news.
        const ev = WAVE_EVENT_DEFS[s.event.id];
        this.say(`${ev.icon} ${ev.name}`, ev.blurb, now + 4.5, `Wave ${s.wave} · ${s.goal} zombie${s.goal === 1 ? '' : 's'}${power ? ' · stronger horde' : ''}`, 'event');
      } else this.say(`Wave ${s.wave}`, `Defeat ${s.goal} zombie${s.goal === 1 ? '' : 's'}!${extra.length ? ' · ' + extra.join(' · ') : ''}`, now + 3.2, power ? `Stronger horde: ${power}` : '');
    } else if (s.phase === 'intermission' && this.lastPhase !== 'intermission') {
      // A milestone every five waves cleared (Phase 3.19.8): a golden banner.
      const until = now + SURVIVAL.intermissionMs / 1000 + 5;
      if (isMilestone(s.wave)) this.say(`🏆 ${s.wave} waves survived!`, '', until, 'Milestone reached. The horde keeps growing…', 'milestone');
      else this.say(`Wave ${s.wave} cleared!`, '', until);
    } else if (s.phase === 'defeat' && this.lastPhase !== 'defeat') {
      this.say('Game over', `The horde stopped you in wave ${s.wave}.`, now + 8);
    }
    this.lastWave = s.wave > 0 ? s.wave : this.lastWave;
    this.lastPhase = s.phase;
  }

  /**
   * The compact personal health bar, in every mode (Phase 3.21.7; Survival only before). Every frame: `show` says whether it belongs on
   * screen now (a game in play), `hp`/`maxHp` are ours as the server last said (null: unknown), `eliminated` that we are down, and
   * `pvp` that this is a player-versus-player mode (where it makes room for the snowball count). It is the same bar that Survival
   * always had; the DOM is touched only when a value changes.
   */
  updateHealth(show: boolean, hp: number | null, maxHp: number, eliminated: boolean, pvp: boolean): void {
    const visible = show && hp !== null;
    const shownHp = eliminated ? 0 : Math.max(0, hp ?? 0);
    const hk = visible ? `${shownHp}|${maxHp}|${eliminated}|${pvp}` : '';
    if (hk === this.healthKey) return;
    this.healthKey = hk;
    this.health.hidden = !visible;
    document.getElementById('app')?.classList.toggle('hp-pvp', visible && pvp);
    if (!visible) return;
    const pct = maxHp > 0 ? Math.max(0, Math.min(100, (100 * shownHp) / maxHp)) : 0;
    this.healthFill.style.width = `${pct}%`;
    this.healthText.textContent = `${shownHp} / ${maxHp}`;
    this.health.setAttribute('aria-valuenow', String(shownHp));
    this.health.setAttribute('aria-valuemax', String(maxHp));
    this.health.classList.toggle('low', pct <= 30);
    this.health.classList.toggle('out', eliminated);
  }

  /** A banner of its own (Phase 3.19.9: the boss's rage and fall) for `seconds`, from `now` (s). */
  announce(title: string, sub: string, now: number, seconds: number, note = '', style: BannerStyle = ''): void {
    this.say(title, sub, now + seconds, note, style);
  }

  private say(title: string, sub: string, until: number, note = '', style: BannerStyle = ''): void {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.bannerNote.textContent = note;
    this.bannerNote.hidden = !note;
    for (const c of ['milestone', 'boss', 'rage', 'event'] as const) this.banner.classList.toggle(c, style === c);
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
  update(now: number, eliminated: boolean, defeats: number): void {
    const s = this.state;
    if (!s || s.wave === 0) return;
    // A paused match (Phase 3.20.1) shows its intermission's time left without counting down.
    const left = s.phase !== 'intermission' ? 0 : Math.max(0, Math.ceil((s.leftMs - (s.paused ? 0 : (now - this.receivedAt) * 1000)) / 1000));
    const remaining = Math.max(0, s.goal - s.defeated);
    const key = `${s.phase}|${s.wave}|${remaining}|${s.goal}|${s.zombies}|${s.alive}|${s.total}|${defeats}|${left}|${s.event?.id ?? ''}`;
    if (key !== this.shown) {
      this.shown = key;
      this.panel.hidden = false;
      // Endless (Phase 3.19.8): "Wave 7", never "of N". Zombies left counts those still to come (a wave bigger than the 24 in play).
      this.wave.textContent = s.phase === 'intermission' ? `Wave ${s.wave} · next in ${left}s` : `Wave ${s.wave}`;
      const ev = s.event ? WAVE_EVENT_DEFS[s.event.id] : undefined;
      this.event.hidden = !ev;
      if (ev) {
        this.eventIcon.textContent = ev.icon;
        this.eventName.textContent = ev.name;
        this.event.title = `${ev.name}: ${ev.blurb}`;
        this.event.setAttribute('aria-label', this.event.title);
      }
      this.left.parentElement!.title = s.phase === 'wave' ? `${remaining} zombies left in this wave: ${s.zombies} in play, ${Math.max(0, remaining - s.zombies)} still to come` : 'Zombies left in this wave';
      this.left.textContent = s.phase === 'wave' ? String(remaining) : '0';
      this.alive.textContent = `${s.alive}/${s.total}`;
      this.mine.textContent = String(defeats);
      (this.bar.firstElementChild as HTMLElement).style.width = `${s.goal > 0 ? Math.round((100 * s.defeated) / s.goal) : 0}%`;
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
  }

  /** The intermission's time left (s; 0 outside one), frozen while a solo match is paused (the upgrade cards' timer). */
  intermissionLeft(now: number): number {
    const s = this.state;
    if (!s || s.phase !== 'intermission') return 0;
    return Math.max(0, (s.leftMs - (s.paused ? 0 : (now - this.receivedAt) * 1000)) / 1000);
  }

  /** What the results show for a finished match (Phase 3.19.8: endless, so the wave reached is the headline). */
  static describe(r: SurvivalResult): { title: string; sub: string } {
    const n = r.defeated ?? 0;
    const c = r.cleared ?? 0;
    const zombies = `${n} zombie${n === 1 ? '' : 's'} defeated`;
    const waves = `${c} wave${c === 1 ? '' : 's'} survived`;
    const k = r.bosses?.defeated ?? 0;
    const kings = k > 0 ? ` · ${k} King${k === 1 ? '' : 's'} defeated` : ''; // boss waves (Phase 3.19.9)
    if (r.result === 'defeat') return { title: `Wave ${r.wave} reached`, sub: `The horde stopped you · ${waves} · ${zombies}${kings}` };
    return { title: `Wave ${r.wave} reached`, sub: `The host ended the match · ${waves} · ${zombies}${kings}` };
  }
}
