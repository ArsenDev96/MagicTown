import { BOSS_NAMES, SURVIVAL, type BossState } from '../../shared/survival.ts';

/**
 * Survival's boss bar (Phase 3.19.9): while a boss is in the wave, a big bar across the top of the screen with his name, his
 * health (a notch at the Rage Mode threshold) and his three abilities: when the next Ground Slam and Zombie Summon may come (or
 * that a slam is about to land) and whether he is enraged. Everything comes from the server (SurvivalState.boss, and his health
 * with every hit); the timers count down from the state's arrival and stand still while a solo match is paused.
 */
export class BossHud {
  private readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly hpText: HTMLElement;
  private readonly slam: HTMLElement;
  private readonly slamText: HTMLElement;
  private readonly summon: HTMLElement;
  private readonly summonText: HTMLElement;
  private readonly rage: HTMLElement;
  private readonly rageText: HTMLElement;
  private boss: BossState | null = null;
  private paused = false;
  private receivedAt = 0;
  private hp = 0;
  private max = 1;
  private shown = '';

  constructor(parent: HTMLElement) {
    const el = (tag: string, cls: string, text = ''): HTMLElement => {
      const e = document.createElement(tag);
      e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    this.root = el('div', 'hud sv-boss');
    this.root.hidden = true;
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Boss');
    const head = el('div', 'sv-boss-head');
    this.name = el('b', 'sv-boss-name');
    this.tag = el('span', 'sv-boss-tag');
    head.append(el('span', 'sv-boss-crown', '👑'), this.name, this.tag);
    const bar = el('div', 'sv-boss-bar');
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-label', 'Boss health');
    this.fill = el('i', 'sv-boss-fill');
    const mark = el('i', 'sv-boss-mark');
    mark.style.left = `${Math.round(SURVIVAL.boss.rage.threshold * 100)}%`;
    mark.title = 'Rage Mode starts here';
    this.hpText = el('span', 'sv-boss-hp');
    bar.append(this.fill, mark, this.hpText);
    const abilities = el('div', 'sv-boss-abilities');
    const ability = (cls: string, icon: string, label: string, title: string): [HTMLElement, HTMLElement] => {
      const a = el('span', `sv-ab ${cls}`);
      a.title = title;
      const value = el('b', '');
      a.append(el('span', 'sv-ab-ico', icon), el('span', 'sv-ab-name', label), value);
      abilities.append(a);
      return [a, value];
    };
    [this.slam, this.slamText] = ability('slam', '💥', 'Ground Slam', 'Ground Slam: when you are close, he marks a ring round him and slams it. Get out of the ring, or jump just before it lands.');
    [this.summon, this.summonText] = ability('summon', '🧟', 'Summon', 'Zombie Summon: now and then a few zombies rise round him. They count towards the wave.');
    [this.rage, this.rageText] = ability('rage', '🔥', 'Rage', `Rage Mode: below ${Math.round(SURVIVAL.boss.rage.threshold * 100)}% health he moves faster and his abilities come sooner.`);
    this.root.append(head, bar, abilities);
    parent.append(this.root);
  }

  /** The boss as the server sent him (null: no boss in the wave); `now` in seconds. */
  set(b: BossState | null, paused: boolean, now: number): void {
    const sameBoss = !!b && this.boss?.id === b.id;
    this.boss = b;
    this.paused = paused;
    this.receivedAt = now;
    if (b) {
      // His health only goes down: the state's, unless a hit since it was sent told us less (a state is not sent for every hit).
      this.hp = sameBoss ? Math.min(this.hp, b.hp) : b.hp;
      this.max = Math.max(1, b.max);
    }
    document.getElementById('app')?.classList.toggle('sv-boss-on', !!b);
    this.shown = '';
  }

  /** A hit on zombie `id` (zombie:hit): his bar follows it at once. */
  hit(id: number, hp: number, max: number): void {
    if (!this.boss || this.boss.id !== id) return;
    this.hp = Math.max(0, hp);
    this.max = Math.max(1, max);
    this.shown = '';
  }

  get id(): number {
    return this.boss?.id ?? 0;
  }

  /** ms left of a timer the state gave (frozen while paused). */
  private left(ms: number, now: number): number {
    return Math.max(0, ms - (this.paused ? 0 : (now - this.receivedAt) * 1000));
  }

  /** Every frame (`now` in seconds): the bar and the ability timers. */
  update(now: number): void {
    const b = this.boss;
    if (!b) {
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    const down = b.down === 1;
    const hp = down ? 0 : this.hp;
    const slamLeft = b.slam ? this.left(b.slam[3], now) : -1;
    const slamIn = Math.ceil(this.left(b.slamIn, now) / 1000);
    const summonIn = Math.ceil(this.left(b.summonIn, now) / 1000);
    const key = `${b.id}|${hp}|${this.max}|${down}|${b.rage ?? 0}|${slamLeft >= 0 ? Math.ceil(slamLeft / 100) : -1}|${slamIn}|${summonIn}|${b.minions}`;
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = false;
    const name = BOSS_NAMES[b.kind] ?? 'Boss';
    this.name.textContent = b.appearance > 1 ? `${name} ${roman(b.appearance)}` : name;
    this.tag.textContent = down ? 'Defeated!' : b.rage ? 'Enraged!' : '';
    this.tag.hidden = !down && !b.rage;
    this.root.classList.toggle('rage', !!b.rage && !down);
    this.root.classList.toggle('down', down);
    const pct = Math.max(0, Math.min(100, (100 * hp) / this.max));
    this.fill.style.width = `${pct}%`;
    this.hpText.textContent = down ? 'Defeated' : `${Math.ceil(hp)} / ${this.max}`;
    const meter = this.fill.parentElement!;
    meter.setAttribute('aria-valuenow', String(Math.ceil(hp)));
    meter.setAttribute('aria-valuemax', String(this.max));
    // The abilities.
    const incoming = slamLeft >= 0 && !down;
    this.slam.classList.toggle('active', incoming);
    this.slam.classList.toggle('ready', !incoming && !down && slamIn <= 0);
    this.slamText.textContent = down ? '–' : incoming ? 'Incoming!' : slamIn > 0 ? `${slamIn}s` : 'Ready';
    this.summon.classList.toggle('ready', !down && summonIn <= 0 && b.minions < b.maxMinions);
    this.summonText.textContent = down ? '–' : `${b.minions}/${b.maxMinions}${summonIn > 0 ? ` · ${summonIn}s` : ''}`;
    this.rage.classList.toggle('active', !!b.rage && !down);
    this.rageText.textContent = down ? '–' : b.rage ? 'ON' : `at ${Math.round(SURVIVAL.boss.rage.threshold * 100)}%`;
  }

  /** Tests: what the bar shows. */
  describe(): { shown: boolean; name: string; tag: string; hp: string; pct: number; slam: string; summon: string; rage: string; classes: string } {
    return {
      shown: !this.root.hidden, name: this.name.textContent ?? '', tag: this.tag.hidden ? '' : this.tag.textContent ?? '', hp: this.hpText.textContent ?? '',
      pct: parseFloat(this.fill.style.width) || 0, slam: this.slamText.textContent ?? '', summon: this.summonText.textContent ?? '', rage: this.rageText.textContent ?? '',
      classes: this.root.className,
    };
  }
}

/** II, III, IV, … for a later appearance of the same boss (up to 3999; beyond that, the number). */
export function roman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
  const table: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}
