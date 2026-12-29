import { PRIMARIES, SPECIALS, type PrimaryId, type SpecialId } from '../../shared/abilities.ts';
import type { SpeciesId } from '../../shared/cosmetics.ts';
import type { TeamId } from '../../shared/modes.ts';
import { ABILITY_KINDS } from '../../shared/powerups.ts';
import { ABILITY_ICON, TEAM_ICON, TEAM_MEMBER, TEAM_NAME, teamBadge } from './teamIcons';
import type { PerfSnapshot } from '../core/PerfMonitor';
import { css, iconSvg, POWERUP_COLORS, POWERUP_NAMES } from '../fx/powerupArt';
import { rewardSvg } from '../fx/crateArt';
import { BOOST_IDS, CRATE_REWARD_DEFS } from '../../shared/crates.ts';
import { QUALITY_MODES, type QualityMode } from '../core/quality';
import type { LoadProgress } from '../world/Town';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

/** Wraps a nickname in Unicode isolates for use inside a sentence (right-to-left names stay in place). */
export const isolate = (name: string) => `⁨${name}⁩`;

/** Thin wrapper around the static overlay markup in index.html. */
/** What the prompt (and the touch controls' Interact button) says by a mystery crate. */
export const CRATE_PROMPTS = { open: 'Open crate', opening: 'Opening…', busy: 'Being opened' } as const;

export class Hud {
  private readonly loader = $('loader');
  private readonly bar = $('loader-bar');
  private readonly loaderText = $('loader-text');
  private readonly chip = $('town-chip');
  private readonly chipText = $('town-chip-text');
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

  /**
   * The town's loading, in words and (only where it is measured) a fraction. Only the download has one: bytes loaded of
   * bytes in the file. The later steps (reading the model, building the town, preparing the graphics) take as long as
   * they take on this device and are shown as steps, never as an invented percentage.
   */
  townText(p: LoadProgress | { stage: 'compile'; loaded: number; total: number }): string {
    switch (p.stage) {
      case 'parse': return 'Preparing the town… (1/3)';
      case 'build': return 'Building the town… (2/3)';
      case 'compile': return 'Preparing the graphics… (3/3)';
      default: return p.total > 0 ? `Loading the town… ${mb(p.loaded)} / ${mb(p.total)} MB` : `Loading the town… ${mb(p.loaded)} MB`;
    }
  }

  /** The loader card's bar and text (shown only while something must wait for the town). */
  setProgress(p: LoadProgress | { stage: 'compile'; loaded: number; total: number }): void {
    const downloading = !p.stage || p.stage === 'download';
    if (downloading && p.total > 0) {
      this.bar.classList.remove('indeterminate');
      this.bar.style.width = `${Math.min(100, (p.loaded / p.total) * 100).toFixed(1)}%`;
    } else {
      this.bar.classList.add('indeterminate');
    }
    this.loaderText.textContent = this.townText(p);
  }

  /** The small pill over the welcome screen and the lobby; null hides it. */
  setTownChip(text: string | null): void {
    this.chip.hidden = text === null;
    if (text !== null) this.chipText.textContent = text;
  }

  setStatus(text: string): void {
    this.loaderText.textContent = text;
  }

  /** Brings the full-screen loader back (a round, or exploring offline, is waiting for the town). */
  showLoader(text: string): void {
    this.loader.classList.remove('hidden', 'error');
    this.loaderText.textContent = text;
  }

  hideLoader(): void {
    this.loader.classList.add('hidden');
  }

  get loaderVisible(): boolean {
    return !this.loader.classList.contains('hidden');
  }

  showError(title: string, detail: string): void {
    this.loader.classList.remove('hidden');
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

  /**
   * Rows sorted by knockouts (desc), then fewer times knocked out, then name. Team modes (Phase 3.16):
   * grouped by team, each group under a heading with the team's icon, name and total (`teamScores`).
   */
  renderScoreboard(rows: { id: number; name: string; swatch: string; ko: number; out: number; team?: TeamId | null }[], meId: number | null, teamScores: [number, number] | null = null): void {
    const sorted = [...rows].sort((a, b) => b.ko - a.ko || a.out - b.out || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const row = (r: (typeof rows)[number]) => {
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
    };
    const body = $('scoreboard-rows');
    const second = $('scoreboard-team2');
    $('scoreboard').classList.toggle('teams', !!teamScores);
    if (!teamScores) {
      second.hidden = true;
      body.replaceChildren(...sorted.map(row));
      return;
    }
    // Leading team first (aliens first on a tie).
    const order: TeamId[] = teamScores[1] > teamScores[0] ? ['zombies', 'aliens'] : ['aliens', 'zombies'];
    const group = (team: TeamId, el: HTMLElement) => {
      const head = document.createElement('tr');
      head.className = `sb-team team-${team}`;
      const th = document.createElement('th');
      th.colSpan = 3;
      const total = teamScores[team === 'aliens' ? 0 : 1];
      th.append(teamBadge(team, TEAM_NAME[team]), Object.assign(document.createElement('b'), { className: 'sb-team-score', textContent: `${total} KO` }));
      head.append(th);
      const members = sorted.filter((r) => r.team === team);
      el.replaceChildren(head, ...members.map(row));
      el.dataset.team = team;
    };
    group(order[0], body);
    group(order[1], second);
    second.hidden = false;
  }

  // --- Species abilities (Phase 3.16) ---------------------------------------------------

  private kitKey = '';
  private kitPrimaryCd = -1;
  private kitSpecialCd = -1;
  private kitSpecialSecs = -1;
  private kitPrimaryState = '';

  /**
   * The ability bar (every mode since Phase 3.16.5): our team in a team mode, our species in
   * Free-for-All (icon, name), the primary ability (click) and the special (Q), each with its cooldown
   * (a sweeping shade, plus seconds left for the special), and what the click does instead while
   * equipment is in hand. `null` hides it.
   */
  setKit(kit: { team: TeamId | null; species: SpeciesId; primary: PrimaryId; special: SpecialId | null; primaryLeft: number; primaryCooldown?: number; specialLeft: number; equipment: 'blaster' | 'snowball' | null; survival?: boolean } | null): void {
    const el = $('kit');
    const key = kit ? `${kit.team}|${kit.species}|${kit.primary}|${kit.special}|${!!kit.survival}` : '';
    if (key !== this.kitKey) {
      this.kitKey = key;
      el.hidden = !kit;
      $('app').classList.toggle('has-kit', !!kit);
      $('help-special').hidden = !kit?.special;
      $('help-snow').hidden = !!kit?.survival; // no snowballs in Survival (Phase 3.21)
      $('help-primary').innerHTML = kit ? `<b>Click</b>: ${PRIMARIES[kit.primary].name} · ${kit.survival ? 'hit a zombie' : 'tag an opponent to score'}` : '<b>Click</b>: primary ability · tag a player to score';
      if (kit?.special) $('help-special').innerHTML = `<kbd>Q</kbd>: ${SPECIALS[kit.special].name}`;
      this.kitPrimaryCd = this.kitSpecialCd = this.kitSpecialSecs = -1;
      this.kitPrimaryState = '';
      if (!kit) return;
      // The colours and icon are the species' (the team's species in a team mode).
      const look: TeamId = kit.species === 'alien' ? 'aliens' : 'zombies';
      el.className = `hud kit team-${look}${kit.team ? '' : ' ffa'}`;
      const team = $('kit-team');
      const icon = document.createElement('span');
      icon.className = 'kit-team-icon';
      icon.innerHTML = TEAM_ICON[look];
      const member = TEAM_MEMBER[look];
      team.replaceChildren(icon, Object.assign(document.createElement('span'), {
        textContent: kit.team ? `${TEAM_NAME[kit.team]} · you are ${member === 'Alien' ? 'an' : 'a'} ${member}` : `You are ${member === 'Alien' ? 'an' : 'a'} ${member}`,
      }));
      team.title = kit.team ? `Your team: ${TEAM_NAME[kit.team]} (${kit.species})` : `Your species: ${kit.species}`;
      const slot = (id: string, icon: string, name: string) => {
        const s = $(id);
        s.querySelector('.kit-icon')!.innerHTML = icon;
        s.querySelector('.kit-name')!.textContent = name;
      };
      slot('kit-primary', ABILITY_ICON[kit.primary], PRIMARIES[kit.primary].name);
      $('kit-special').hidden = !kit.special;
      if (kit.special) slot('kit-special', ABILITY_ICON[kit.special], SPECIALS[kit.special].name);
    }
    if (!kit) return;
    // Primary: the click's cooldown, or the equipment that takes the click for now.
    const pState = kit.equipment === 'blaster' ? 'Flame Blaster' : kit.equipment === 'snowball' ? 'Snowballs' : '';
    if (pState !== this.kitPrimaryState) {
      this.kitPrimaryState = pState;
      const p = $('kit-primary');
      p.classList.toggle('swapped', !!pState);
      p.querySelector('.kit-state')!.textContent = pState ? `Click: ${pState}` : '';
      p.title = pState ? `Click uses the ${pState} for now; the ${PRIMARIES[kit.primary].name} is back when it runs out` : `${PRIMARIES[kit.primary].name}: click`;
    }
    const pTotal = kit.primaryCooldown && kit.primaryCooldown > 0 ? kit.primaryCooldown : PRIMARIES[kit.primary].cooldownMs / 1000;
    const pcd = Math.round(Math.min(1, kit.primaryLeft / pTotal) * 40);
    if (pcd !== this.kitPrimaryCd) {
      this.kitPrimaryCd = pcd;
      const p = $('kit-primary');
      p.style.setProperty('--cd', String(pcd / 40));
      p.classList.toggle('cooling', pcd > 0);
    }
    if (!kit.special) return;
    const sTotal = SPECIALS[kit.special].cooldownMs / 1000;
    const scd = Math.round(Math.min(1, kit.specialLeft / sTotal) * 100);
    const secs = Math.ceil(kit.specialLeft);
    if (scd !== this.kitSpecialCd || secs !== this.kitSpecialSecs) {
      const wasCooling = this.kitSpecialCd > 0;
      this.kitSpecialCd = scd;
      this.kitSpecialSecs = secs;
      const sp = $('kit-special');
      sp.style.setProperty('--cd', String(scd / 100));
      sp.classList.toggle('cooling', scd > 0);
      sp.querySelector('.kit-state')!.textContent = secs > 0 ? `${secs} s` : 'Ready';
      sp.title = secs > 0 ? `${SPECIALS[kit.special].name}: ready in ${secs} s` : `${SPECIALS[kit.special].name}: ready (Q)`;
      if (wasCooling && scd === 0) {
        sp.classList.remove('ready-flash');
        void sp.offsetWidth;
        sp.classList.add('ready-flash');
      }
    }
  }

  /** The ability bar (tests). */
  describeKit(): { shown: boolean; team: string; primary: { name: string; cd: number; state: string }; special: { shown: boolean; name: string; cd: number; state: string } } {
    const p = $('kit-primary'), sp = $('kit-special');
    return {
      shown: !$('kit').hidden,
      team: $('kit-team').textContent ?? '',
      primary: { name: p.querySelector('.kit-name')!.textContent ?? '', cd: Number(p.style.getPropertyValue('--cd') || 0), state: p.querySelector('.kit-state')!.textContent ?? '' },
      special: { shown: !sp.hidden, name: sp.querySelector('.kit-name')!.textContent ?? '', cd: Number(sp.style.getPropertyValue('--cd') || 0), state: sp.querySelector('.kit-state')!.textContent ?? '' },
    };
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
    // The power-ups, then the mystery crates' boosts (Phase 3.21.11): the same chip for all of them.
    const chips = [
      ...ABILITY_KINDS.map((kind) => ({ cls: `ab-${kind}`, color: POWERUP_COLORS[kind], label: POWERUP_NAMES[kind], icon: iconSvg(kind) })),
      ...BOOST_IDS.map((id) => ({ cls: `ab-crate-${id}`, color: CRATE_REWARD_DEFS[id].color, label: CRATE_REWARD_DEFS[id].name, icon: rewardSvg(id) })),
    ];
    this.abilityRows = chips.map(({ cls, color, label, icon }) => {
      const row = document.createElement('div');
      row.className = `ab ${cls}`;
      row.style.setProperty('--ab-color', css(color));
      row.hidden = true;
      const name = document.createElement('span');
      name.className = 'ab-name';
      name.textContent = label;
      const timeEl = document.createElement('span');
      timeEl.className = 'ab-time';
      const time = document.createTextNode('');
      timeEl.append(time);
      const track = document.createElement('i');
      track.className = 'ab-bar';
      const bar = document.createElement('b');
      track.append(bar);
      row.append(icon, name, timeEl, track);
      box.append(row);
      return { row, time, bar, secs: -1, fill: -1, ending: false };
    });
    return this.abilityRows;
  }

  /**
   * Active abilities with time left and a shrinking bar. `left`/`total` in seconds, in
   * ABILITY_KINDS order, then the crates' boosts in BOOST_IDS order. Cheap to call every frame: the DOM changes only when the whole seconds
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

  /**
   * The prompt for what E does here (`null` hides it): refill near a supply point (`full`: already carrying the most), or open a mystery
   * crate (Phase 3.21.11; `opening`: it is being opened, by us or `busy`: by someone else).
   */
  setRefillPrompt(state: 'refill' | 'full' | keyof typeof CRATE_PROMPTS | null): void {
    if (state === this.promptShown) return;
    this.promptShown = state;
    const el = $('refill-prompt');
    el.hidden = state === null;
    if (!state) return;
    const crate = state in CRATE_PROMPTS;
    el.classList.toggle('full', state !== 'refill' && state !== 'open');
    el.classList.toggle('crate', crate);
    $('refill-text').textContent = crate ? CRATE_PROMPTS[state as keyof typeof CRATE_PROMPTS] : state === 'full' ? 'Snowballs full' : 'Refill snowballs';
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
