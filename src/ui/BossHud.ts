import { BOSS_NAMES, SURVIVAL, type BossState } from '../../shared/survival.ts';

/**
 * Survival's boss bar (Phase 3.19.9; compact since Phase 3.21.7): while a boss is in the wave, one slim strip under the wave panel:
 * his name, his health as numbers (current / maximum) and a thin bar (a notch at the Rage Mode threshold). Nothing else is
 * permanent: a Ground Slam warning shows only while a slam is incoming, and "Enraged!" for a few seconds when he becomes
 * enraged (the bar itself stays red for as long as the rage lasts). Everything comes from the server (SurvivalState.boss, and
 * his health with every hit); the slam countdown stands still while a solo match is paused.
 */
export class BossHud {
  private readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly warn: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly hpText: HTMLElement;
  private boss: BossState | null = null;
  private paused = false;
  private receivedAt = 0;
  private hp = 0;
  private max = 1;
  private shown = '';
  /** performance.now()/1000 until which "Enraged!" is shown (he just became enraged). */
  private rageTagUntil = 0;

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
    this.warn = el('span', 'sv-boss-warn', '💥 Ground Slam!');
    this.warn.hidden = true;
    this.tag = el('span', 'sv-boss-tag');
    this.hpText = el('span', 'sv-boss-hp');
    head.append(el('span', 'sv-boss-crown', '👑'), this.name, this.warn, this.tag, this.hpText);
    const bar = el('div', 'sv-boss-bar');
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-label', 'Boss health');
    this.fill = el('i', 'sv-boss-fill');
    const mark = el('i', 'sv-boss-mark');
    mark.style.left = `${Math.round(SURVIVAL.boss.rage.threshold * 100)}%`;
    bar.append(this.fill, mark);
    this.root.append(head, bar);
    parent.append(this.root);
  }

  /** The boss as the server sent him (null: no boss in the wave); `now` in seconds. */
  set(b: BossState | null, paused: boolean, now: number): void {
    const sameBoss = !!b && this.boss?.id === b.id;
    if (b?.rage && sameBoss && !this.boss?.rage) this.rageTagUntil = now + 3; // he has just become enraged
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

  /** Every frame (`now` in seconds): the bar, the slam warning and the rage tag. */
  update(now: number): void {
    const b = this.boss;
    if (!b) {
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    const down = b.down === 1;
    const hp = down ? 0 : this.hp;
    const incoming = !down && !!b.slam && this.left(b.slam[3], now) >= 0;
    const enragedNow = !down && !!b.rage && now < this.rageTagUntil;
    const key = `${b.id}|${hp}|${this.max}|${down}|${b.rage ?? 0}|${incoming}|${enragedNow}`;
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = false;
    const name = BOSS_NAMES[b.kind] ?? 'Boss';
    this.name.textContent = b.appearance > 1 ? `${name} ${roman(b.appearance)}` : name;
    this.tag.textContent = down ? 'Defeated!' : enragedNow ? 'Enraged!' : '';
    this.tag.hidden = !down && !enragedNow;
    this.warn.hidden = !incoming;
    this.root.classList.toggle('rage', !!b.rage && !down);
    this.root.classList.toggle('down', down);
    this.root.classList.toggle('slam', incoming);
    const pct = Math.max(0, Math.min(100, (100 * hp) / this.max));
    this.fill.style.width = `${pct}%`;
    this.hpText.textContent = `${Math.ceil(hp)} / ${this.max}`;
    const meter = this.fill.parentElement!;
    meter.setAttribute('aria-valuenow', String(Math.ceil(hp)));
    meter.setAttribute('aria-valuemax', String(this.max));
  }

  /** Tests: what the bar shows. `slam`: "Incoming!" only while a slam is on its way; `rage`: "ON" while he is enraged. */
  describe(): { shown: boolean; name: string; tag: string; hp: string; pct: number; slam: string; rage: string; classes: string } {
    return {
      shown: !this.root.hidden, name: this.name.textContent ?? '', tag: this.tag.hidden ? '' : this.tag.textContent ?? '', hp: this.hpText.textContent ?? '',
      pct: parseFloat(this.fill.style.width) || 0, slam: this.warn.hidden ? '' : 'Incoming!', rage: this.root.classList.contains('rage') ? 'ON' : '',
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
