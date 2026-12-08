import { ABILITY_KINDS } from '../../shared/powerups.ts';
import type { PerfSnapshot } from '../core/PerfMonitor';
import { css, iconSvg, POWERUP_COLORS, POWERUP_NAMES } from '../fx/powerupArt';
import { QUALITY_MODES, type QualityMode } from '../core/quality';
import type { LoadProgress } from '../world/Town';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

/** Wraps a nickname in Unicode isolates for use inside a sentence (right-to-left names stay in place). */
export const isolate = (name: string) => `⁨${name}⁩`;

/** Thin wrapper around the static overlay markup in index.html. */
export class Hud {
  private readonly loader = $('loader');
  private readonly bar = $('loader-bar');
  private readonly loaderText = $('loader-text');
  private readonly quality = $<HTMLSelectElement>('quality');
  private readonly fpsToggle = $<HTMLInputElement>('fps-toggle');
  private readonly stats = $('stats');
  private readonly help = $('help');

  constructor() {
    for (const { value, label } of QUALITY_MODES) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      this.quality.append(opt);
    }
    this.fpsToggle.addEventListener('change', () => this.applyFpsVisibility());
  }

  setProgress({ loaded, total }: LoadProgress): void {
    if (total > 0) {
      const pct = Math.min(100, (loaded / total) * 100);
      this.bar.style.width = `${pct.toFixed(1)}%`;
      this.loaderText.textContent = `Loading town… ${mb(loaded)} / ${mb(total)} MB`;
    } else {
      this.bar.classList.add('indeterminate');
      this.loaderText.textContent = `Loading town… ${mb(loaded)} MB`;
    }
  }

  setStatus(text: string): void {
    this.loaderText.textContent = text;
  }

  hideLoader(): void {
    this.loader.classList.add('hidden');
  }

  showError(title: string, detail: string): void {
    this.loader.classList.add('error');
    this.bar.style.width = '0';
    this.loaderText.innerHTML = '';
    const h = document.createElement('strong');
    h.textContent = title;
    const p = document.createElement('p');
    p.textContent = detail;
    this.loaderText.append(h, p);
  }

  onQualityChange(fn: (level: QualityMode) => void): void {
    this.quality.addEventListener('change', () => {
      fn(this.quality.value as QualityMode);
      this.quality.blur();
    });
  }

  setQuality(level: QualityMode): void {
    this.quality.value = level;
  }

  toggleFps(): void {
    this.fpsToggle.checked = !this.fpsToggle.checked;
    this.applyFpsVisibility();
  }

  get fpsVisible(): boolean {
    return this.fpsToggle.checked;
  }

  private applyFpsVisibility(): void {
    this.stats.hidden = !this.fpsToggle.checked;
    this.fpsToggle.blur();
  }

  /**
   * Short non-blocking message at the top. Stays until clicked or `hideNotice()`
   * (a timer is unreliable here: it targets slow machines where frames take 100s of ms).
   */
  showNotice(text: string): void {
    const el = $('notice');
    el.textContent = text;
    el.title = 'Click to dismiss';
    el.hidden = false;
    el.onclick = () => this.hideNotice();
  }

  hideNotice(): void {
    $('notice').hidden = true;
  }

  /** Multiplayer indicator in the top-right panel. */
  setConnection(status: 'connecting' | 'connected' | 'offline', count: number, you: { name: string; swatch: string } | null): void {
    const el = $('net');
    el.className = `net ${status}`;
    $('net-text').textContent =
      status === 'connected' ? `Connected · ${count} player${count === 1 ? '' : 's'}` : status === 'connecting' ? 'Connecting…' : 'Offline';
    el.title =
      status === 'offline' ? 'Multiplayer server not reachable; exploring alone. Retrying in the background.' : 'Multiplayer';
    const youEl = $('net-you');
    youEl.hidden = !you;
    if (you) {
      (youEl.firstElementChild as HTMLElement).style.background = you.swatch;
      youEl.lastElementChild!.textContent = you.name;
      youEl.title = `You are ${you.name}`;
    }
  }

  // --- Knockout game (Phase 3.1) ---------------------------------------------------

  private scoreKo = -1;
  private scoreOut = -1;

  /** Personal score next to the connection status (`null` hides it, e.g. offline). */
  setScore(score: { ko: number; out: number } | null): void {
    $('score').hidden = !score;
    if (!score || (score.ko === this.scoreKo && score.out === this.scoreOut)) return;
    this.scoreKo = score.ko;
    this.scoreOut = score.out;
    $('score-ko').textContent = String(score.ko);
    $('score-out').textContent = String(score.out);
  }

  setScoreboardVisible(visible: boolean): void {
    $('scoreboard').hidden = !visible;
  }

  /** Rows sorted by knockouts (desc), then fewer times knocked out, then name. */
  renderScoreboard(rows: { id: number; name: string; swatch: string; ko: number; out: number }[], meId: number | null): void {
    const sorted = [...rows].sort((a, b) => b.ko - a.ko || a.out - b.out || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const body = $('scoreboard-rows');
    body.replaceChildren(
      ...sorted.map((r) => {
        const tr = document.createElement('tr');
        if (r.id === meId) tr.className = 'me';
        const name = document.createElement('td');
        const dot = document.createElement('i');
        dot.style.background = r.swatch;
        const nick = document.createElement('span');
        nick.className = 'nick';
        nick.textContent = r.name;
        nick.title = r.name;
        name.append(dot, nick);
        if (r.id === meId) name.append(' (you)');
        const ko = document.createElement('td');
        ko.textContent = String(r.ko);
        const out = document.createElement('td');
        out.textContent = String(r.out);
        tr.append(name, ko, out);
        return tr;
      }),
    );
  }

  private koShown: number | null = null;

  /** Knocked-out overlay with a countdown; `secondsLeft = null` hides it. */
  setKnockout(by: string, secondsLeft: number | null): void {
    if (secondsLeft === this.koShown) return;
    this.koShown = secondsLeft;
    $('ko').hidden = secondsLeft === null;
    if (secondsLeft === null) return;
    $('ko-by').textContent = by ? `Tagged by ${isolate(by)}!` : 'Tagged!';
    $('ko-count').textContent = String(Math.max(1, secondsLeft));
  }

  /** Short line at the top ("Anna tagged Aram"); plain text only. Fades after a few seconds. */
  feed(text: string, mine: boolean): void {
    const box = $('feed');
    const line = document.createElement('div');
    line.textContent = text;
    if (mine) line.className = 'mine';
    box.prepend(line);
    while (box.childElementCount > 4) box.lastElementChild!.remove();
    window.setTimeout(() => line.classList.add('fade'), 3500);
    window.setTimeout(() => line.remove(), 4000);
  }

  // --- Power-ups (Phase 3.5) ----------------------------------------------------------

  private abilityRows: { row: HTMLElement; time: Text; bar: HTMLElement; secs: number; fill: number; ending: boolean }[] | null = null;
  private abilitiesShown = false;

  private buildAbilities() {
    const box = $('abilities');
    this.abilityRows = ABILITY_KINDS.map((kind) => {
      const row = document.createElement('div');
      row.className = `ab ab-${kind}`;
      row.style.setProperty('--ab-color', css(POWERUP_COLORS[kind]));
      row.hidden = true;
      const name = document.createElement('span');
      name.className = 'ab-name';
      name.textContent = POWERUP_NAMES[kind];
      const timeEl = document.createElement('span');
      timeEl.className = 'ab-time';
      const time = document.createTextNode('');
      timeEl.append(time);
      const track = document.createElement('i');
      track.className = 'ab-bar';
      const bar = document.createElement('b');
      track.append(bar);
      row.append(iconSvg(kind), name, timeEl, track);
      box.append(row);
      return { row, time, bar, secs: -1, fill: -1, ending: false };
    });
    return this.abilityRows;
  }

  /**
   * Active abilities with time left and a shrinking bar. `left`/`total` in seconds, in
   * ABILITY_KINDS order. Cheap to call every frame: the DOM changes only when the whole seconds
   * or the bar's width (in 0.5 % steps) change.
   */
  setAbilities(left: readonly number[], total: readonly number[]): void {
    const rows = this.abilityRows ?? this.buildAbilities();
    let any = false;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const l = left[i];
      const on = l > 0;
      any ||= on;
      if (r.row.hidden === on) r.row.hidden = !on;
      if (!on) continue;
      const secs = Math.ceil(l);
      if (secs !== r.secs) {
        r.secs = secs;
        r.time.data = `${secs} s`;
      }
      const fill = Math.round(Math.min(1, l / Math.max(0.001, total[i])) * 200);
      if (fill !== r.fill) {
        r.fill = fill;
        r.bar.style.transform = `scaleX(${fill / 200})`;
      }
      const ending = l <= 2;
      if (ending !== r.ending) {
        r.ending = ending;
        r.row.classList.toggle('ending', ending);
      }
    }
    if (any !== this.abilitiesShown) {
      this.abilitiesShown = any;
      $('abilities').hidden = !any;
    }
  }

  // --- Snowballs (Phase 3.10) -------------------------------------------------------

  private snowShown = -1;
  private toastTimers: number[] = [];

  /** Snowball count ("3 / 5"); `null` hides it (not playing). Touches the DOM only on change. */
  setSnowballs(count: number | null, capacity: number): void {
    const key = count === null ? -1 : count;
    if (key === this.snowShown) return;
    const el = $('snowballs');
    const grew = count !== null && this.snowShown >= 0 && count > this.snowShown;
    this.snowShown = key;
    el.hidden = count === null;
    if (count === null) return;
    $('snowball-count').textContent = String(count);
    el.lastElementChild!.textContent = `/ ${capacity}`;
    el.classList.toggle('empty', count === 0);
    if (grew) {
      el.classList.remove('bump');
      void el.offsetWidth; // restart the animation
      el.classList.add('bump');
    }
  }

  private promptShown: string | null = null;

  /** The refill prompt near a supply point (`null` hides it); `full`: already carrying the most. */
  setRefillPrompt(state: 'refill' | 'full' | null): void {
    if (state === this.promptShown) return;
    this.promptShown = state;
    const el = $('refill-prompt');
    el.hidden = state === null;
    if (!state) return;
    el.classList.toggle('full', state === 'full');
    $('refill-text').textContent = state === 'full' ? 'Snowballs full' : 'Refill snowballs';
  }

  onRefillClick(fn: () => void): void {
    const el = $('refill-prompt');
    el.addEventListener('click', () => {
      fn();
      el.blur(); // keys go back to the game
    });
  }

  /** Short notice above the snowball count ("Snowballs refilled"); `muted` for hints. Fades after a moment. */
  snowToast(text: string, muted = false): void {
    const el = $('snow-toast');
    for (const t of this.toastTimers) window.clearTimeout(t);
    el.textContent = text;
    el.classList.toggle('muted', muted);
    el.classList.remove('fade');
    el.hidden = false;
    this.toastTimers = [
      window.setTimeout(() => el.classList.add('fade'), 1400),
      window.setTimeout(() => { el.hidden = true; }, 1800),
    ];
  }

  setLockHint(visible: boolean): void {
    $('lock-hint').hidden = !visible;
  }

  toggleHelp(): void {
    this.help.classList.toggle('collapsed');
  }

  updateStats(s: PerfSnapshot, extra: string): void {
    if (this.stats.hidden) return;
    this.stats.textContent =
      `${s.fps.toFixed(0)} FPS  ${s.frameMs.toFixed(1)} ms (max ${s.maxFrameMs.toFixed(0)}, cpu ${s.cpuMs.toFixed(1)})\n` +
      `draw calls ${s.drawCalls}  tris ${(s.triangles / 1000).toFixed(1)}k\n` +
      `geo ${s.geometries}  tex ${s.textures}  prog ${s.programs}\n` +
      extra;
  }
}
