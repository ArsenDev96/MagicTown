import { AWARDS, type AwardId, type PlayerStats } from '../../shared/awards.ts';
import { sanitizeLook } from '../../shared/cosmetics.ts';
import { TEAM_IDS } from '../../shared/abilities.ts';
import { MODES, type TeamId } from '../../shared/modes.ts';
import type { RoomView } from '../../shared/rooms.ts';
import { formatClock, ordinal, placeOf, ROUND_WARNINGS, roundLabel, UNLIMITED, type InfectionPlayer, type RoundStanding, type RoundView } from '../../shared/rounds.ts';
import type { RoundCue, RoundFlavor } from '../audio/GameAudio';
import { bodySwatch } from '../character/cosmetics/bodyColors';
import { Celebration } from './Celebration';
import { planCelebration } from './celebrationPlan';
import { avatarKey, avatarSpec, type PortraitStudio } from './Portraits';
import { TEAM_ICON, TEAM_NAME, teamBadge } from './teamIcons';
import { SurvivalHud } from './SurvivalHud';

/** Team modes (Phase 3.16): the team totals right now and our team, for the round bar. */
export interface TeamScoreView {
  scores: [aliens: number, zombies: number];
  mine: TeamId | null;
}

/** Infection (Phase 3.17): survivors and infected as the server counts them, and our role. */
export interface InfectionView {
  survivors: number;
  infected: number;
  mine: TeamId | null;
}

/** The starting-role announcement shown during the countdown (Infection). */
const ROLE_TEXT: Record<TeamId, { title: string; sub: string }> = {
  aliens: { title: 'YOU ARE A SURVIVOR', sub: 'Stay uninfected until time runs out.' },
  zombies: { title: 'YOU ARE THE FIRST INFECTED', sub: 'Tag the remaining survivors.' },
};

/** m:ss, whole seconds rounded down (time survived). */
const mmss = (ms: number) => `${Math.floor(Math.max(0, ms) / 60000)}:${String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, '0')}`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** How long GO! stays on screen, and a final-time notice (ms). */
const GO_MS = 900;
const ALERT_MS = 1800;
const MEDALS = ['🥇', '🥈', '🥉'];
const CONFETTI = ['#ffd23f', '#ff8a1f', '#8a4fe0', '#7cc35a', '#4fb3ff', '#ff5e8a'];

export interface RoundUiHooks {
  /** Plays a round sound (the game's audio: volumes and mute apply). */
  cue(cue: RoundCue, flavor?: RoundFlavor): void;
  /** Low graphics (Phase 3.18): the celebration uses fewer particles. */
  lowFx?(): boolean;
  /** Results buttons. */
  onAgain(): void;
  onLobby(): void;
  onLeave(): void;
}

/**
 * The page's side of a round (Phase 3.15): the round bar (mode, room, time left, score, place,
 * players), the 3-2-1-GO countdown, the final-time warnings and the results card. One instance for
 * the page. It never decides anything: it shows the round the server last described, counting the
 * time from the server's timestamps measured from the moment that state arrived (no clock of its
 * own, no ticking messages). Every round is keyed by its id, so nothing from one round (a cue, a
 * notice, the results) carries into the next.
 */
export class RoundUi {
  private room: RoomView | null = null;
  private round: RoundView | null = null;
  /** performance.now() when `round` arrived. */
  private receivedAt = 0;
  private visible = false;
  // Per round (reset when the id changes).
  private roundId = -1;
  private readonly done = new Set<string>();
  private sawCountdown = false;
  private lastLeft = Infinity;
  private goShownAt = -1;
  // What the DOM shows (touched only on change).
  private timeText = '';
  private timeClass = '';
  private countKey = '';
  private meKey = '';
  /** What the team totals show ('?': not drawn yet, so the first update always writes). */
  private teamKey = '?';
  private resultsKey = '';
  private alertTimers: number[] = [];
  private confettiTimer = 0;
  /** Phase 3.18: the results celebration, the rounds already celebrated, and whether this results screen followed a live end. */
  readonly celebration: Celebration;
  private readonly celebrated = new Set<number>();
  private liveEnd = false;
  /** Recent cues (tests). */
  readonly cues: string[] = [];

  constructor(
    private readonly studio: PortraitStudio,
    private readonly hooks: RoundUiHooks,
  ) {
    $('rs-again').addEventListener('click', () => this.hooks.onAgain());
    $('rs-lobby').addEventListener('click', () => this.hooks.onLobby());
    $('rs-leave').addEventListener('click', () => this.hooks.onLeave());
    this.celebration = new Celebration({ cue: (c, f) => this.cue(c, f), low: () => this.hooks.lowFx?.() ?? false });
    $('rs-replay').addEventListener('click', () => this.replay());
  }

  /** Movement and actions wait: before GO, and after the end. */
  get frozen(): boolean {
    return !!this.round && this.round.state !== 'active';
  }

  get resultsShown(): boolean {
    return !$('results').hidden;
  }

  get current(): RoundView | null {
    return this.round;
  }

  /** The room as the server last described it (every room:state). */
  setRoom(room: RoomView | null): void {
    const r = room?.round ?? null;
    const prev = this.round && r && this.round.id === r.id ? this.round : null;
    this.room = room;
    this.round = r;
    this.receivedAt = performance.now();
    if (!r) {
      this.clear();
      return;
    }
    if (r.id !== this.roundId) {
      // A new round (first start or Play Again): nothing of the last one stays.
      this.clear();
      this.roundId = r.id;
    }
    if (r.state === 'countdown' || r.state === 'loading') this.sawCountdown = true;
    // The end, seen live (not on a page that came back into the results): its sound and the confetti.
    const live = prev?.state === 'active' && (r.state === 'results' || r.state === 'returning');
    if (live && r.outcome !== 'cancelled') this.ended(r);
    if (r.state === 'returning' && r.outcome === 'cancelled' && !this.done.has('cancelled')) {
      this.done.add('cancelled');
      this.alert('Round cancelled: back to the lobby', true);
    }
    this.render();
  }

  /** Shown while playing a room's round (hidden in the lobby and when exploring offline). */
  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    this.render();
  }

  /** A short message over everything (e.g. a refused results button). */
  notice(text: string): void {
    this.alert(text, true);
  }

  /** Leaving the room or the game: every timer and overlay goes. */
  reset(): void {
    this.room = null;
    this.round = null;
    this.clear();
    this.render();
  }

  /**
   * Every frame while playing: time left, countdown, warnings, and the player's score and place
   * among `scores` (everyone in the game). Touches the DOM only when something shown changes.
   */
  update(now: number, me: { ko: number } | null, scores: readonly number[], players: number, teams: TeamScoreView | null = null, infection: InfectionView | null = null): void {
    const r = this.round;
    if (!r || !this.visible) return;
    const t = this.serverTime(now);

    // Countdown: 3 → 2 → 1 → GO! (GO at the planned moment, or when the server says active).
    let count = '';
    if (r.state === 'loading') count = `wait:${r.waitingFor}`;
    else if (r.state === 'countdown') {
      const left = r.goAt - t;
      if (left > 0) {
        const n = Math.max(1, Math.min(3, Math.ceil(left / 1000)));
        count = `n:${n}`;
        if (!this.done.has(`tick${n}`)) {
          this.done.add(`tick${n}`);
          this.cue('tick');
        }
      } else this.go(now);
    } else if (r.state === 'active' && this.sawCountdown) this.go(now);
    if (this.goShownAt >= 0) {
      if (now - this.goShownAt < GO_MS) count = 'go';
      else this.goShownAt = -2; // shown and gone
    }
    this.setCount(count, r);

    // Time left.
    let text: string, cls = '';
    if (r.seconds === UNLIMITED) {
      text = '∞';
      cls = 'unlimited';
    } else if (r.state === 'active') {
      const left = r.endsAt - t;
      text = formatClock(left);
      cls = left <= 10_000 ? 'urgent' : left <= 30_000 ? 'warn' : '';
      for (const s of ROUND_WARNINGS) {
        const at = s * 1000;
        if (this.lastLeft > at && left <= at && !this.done.has(`w${s}`)) {
          this.done.add(`w${s}`);
          this.alert(`${s} seconds left!`, s <= 10);
          this.cue(s <= 10 ? 'warning-10' : 'warning-30');
        }
      }
      this.lastLeft = left;
    } else if (r.state === 'results' || r.state === 'returning') {
      text = formatClock(r.endsAt && r.outcome === 'completed' ? 0 : Math.max(0, (r.endsAt || r.endedAt) - r.endedAt));
      cls = 'over';
    } else {
      text = formatClock(r.seconds * 1000); // not started yet: the whole round
    }
    if (text !== this.timeText) $('rb-time').textContent = this.timeText = text;
    if (cls !== this.timeClass) $('rb-time').className = `rb-time ${(this.timeClass = cls)}`;

    // Score, place and players.
    const list = scores;
    const place = me ? placeOf(me.ko, list) : 0;
    const tied = me ? list.filter((s) => s === me.ko).length > 1 : false;
    const key = `${me?.ko ?? '-'}|${place}|${tied}|${list.length}|${players}`;
    if (key !== this.meKey) {
      this.meKey = key;
      $('rb-score').textContent = me ? String(me.ko) : '–';
      const rank = $('rb-rank');
      rank.textContent = me && list.length ? `${tied ? '=' : ''}${ordinal(place)} of ${list.length}` : '';
      rank.className = `rb-rank${place === 1 && me ? ' first' : ''}`;
      rank.title = tied ? 'Tied with someone: equal scores share the place' : '';
      $('rb-players').textContent = String(players);
    }

    // Team modes (Phase 3.16): both team totals, ours marked (icon, name and score, not colour alone).
    // Infection (Phase 3.17) replaces the team scores with the survivors and the infected (and our role).
    const tkey = infection ? `inf:${infection.survivors}|${infection.infected}|${infection.mine}` : teams ? `${teams.scores[0]}|${teams.scores[1]}|${teams.mine}` : '';
    if (tkey !== this.teamKey) {
      this.teamKey = tkey;
      const el = $('rb-teams');
      el.hidden = !teams && !infection;
      el.dataset.mode = infection ? 'infection' : '';
      if (infection) {
        const chip = (team: TeamId, n: number, label: string, what: string) => {
          const t = document.createElement('span');
          t.className = `rb-team team-${team}${infection.mine === team ? ' mine' : ''}`;
          t.dataset.team = team;
          t.title = `${n} ${what}${infection.mine === team ? ' (your side)' : ''}`;
          const icon = document.createElement('span');
          icon.className = 'rb-team-icon';
          icon.innerHTML = TEAM_ICON[team];
          const name = document.createElement('span');
          name.className = 'rb-team-name';
          name.textContent = label;
          const count = document.createElement('b');
          count.textContent = String(n);
          t.append(icon, name, count);
          return t;
        };
        const role = document.createElement('span');
        role.className = `rb-role team-${infection.mine ?? 'aliens'}`;
        role.textContent = infection.mine === 'zombies' ? 'You: infected' : infection.mine === 'aliens' ? 'You: survivor' : '';
        el.replaceChildren(chip('aliens', infection.survivors, 'Survivors', 'survivors left'), chip('zombies', infection.infected, 'Infected', 'infected'), role);
      } else if (teams) {
        const [a, z] = teams.scores;
        const lead: TeamId | null = a > z ? 'aliens' : z > a ? 'zombies' : null;
        el.replaceChildren(
          ...TEAM_IDS.map((team, i) => {
            const t = document.createElement('span');
            t.className = `rb-team team-${team}${teams.mine === team ? ' mine' : ''}${lead === team ? ' lead' : ''}`;
            t.dataset.team = team;
            t.title = `${TEAM_NAME[team]}${teams.mine === team ? ' (your team)' : ''}: ${teams.scores[i]} knockout${teams.scores[i] === 1 ? '' : 's'}`;
            const icon = document.createElement('span');
            icon.className = 'rb-team-icon';
            icon.innerHTML = TEAM_ICON[team];
            const name = document.createElement('span');
            name.className = 'rb-team-name';
            name.textContent = teams.mine === team ? `${TEAM_NAME[team]} (you)` : TEAM_NAME[team];
            const score = document.createElement('b');
            score.textContent = String(teams.scores[i]);
            t.append(icon, name, score);
            return t;
          }),
        );
        el.insertBefore(Object.assign(document.createElement('span'), { className: 'rb-vs', textContent: 'vs' }), el.lastChild);
      }
    }
  }

  // --- Internals ---------------------------------------------------------------------------------

  private serverTime(now: number): number {
    return this.round ? this.round.serverNow + (now - this.receivedAt) : 0;
  }

  private cue(cue: RoundCue, flavor?: RoundFlavor): void {
    this.cues.push(`${this.roundId}:${cue}`);
    if (this.cues.length > 40) this.cues.shift();
    this.hooks.cue(cue, flavor);
  }

  private go(now: number): void {
    if (this.done.has('go')) return;
    this.done.add('go');
    this.goShownAt = now;
    this.cue('go');
  }

  /** The round ended while we watched: the end sound, a fanfare for the winner(s), confetti. */
  private ended(r: RoundView): void {
    if (this.done.has('end')) return;
    this.done.add('end');
    this.cue('end');
    this.liveEnd = true;
    // Phase 3.18: a round the host ended early has no winner's celebration: the end sound and the standings only.
    if (r.outcome === 'host-ended') return;
    if (r.infection) {
      // Infection: a fanfare for the winning side's players (by the role they ended with), confetti for the win.
      const end = r.infection.players.find((p) => p.id === this.room?.you)?.end ?? null;
      if (end === r.infection.winner) this.cue('victory', r.infection.winner === 'aliens' ? 'alien' : 'zombie');
      this.confetti();
      return;
    }
    if (r.teams) {
      // Team modes: the winning faction's tune when our team wins, the draw's tune for a draw, confetti for a win.
      const mine = (r.standings ?? []).find((s) => s.id === this.room?.you)?.team ?? null;
      if (r.teams.winner === 'draw') this.cue('shared', 'draw');
      else if (mine === r.teams.winner) this.cue('victory', r.teams.winner === 'aliens' ? 'alien' : 'zombie');
      if (r.teams.winner !== 'draw') this.confetti();
      return;
    }
    const top = (r.standings ?? []).filter((s) => s.rank === 1);
    const mine = top.some((s) => s.id === this.room?.you);
    if (mine && top[0].score > 0) this.cue(top.length > 1 ? 'shared' : 'victory');
    if (top.length && top[0].score > 0) this.confetti();
  }

  private clear(): void {
    this.celebration.stop();
    this.celebrated.clear();
    this.liveEnd = false;
    this.roundId = -1;
    this.done.clear();
    this.sawCountdown = false;
    this.lastLeft = Infinity;
    this.goShownAt = -1;
    this.resultsKey = '';
    this.meKey = '';
    this.teamKey = '?';
    for (const t of this.alertTimers) window.clearTimeout(t);
    this.alertTimers = [];
    $('round-alert').hidden = true;
    window.clearTimeout(this.confettiTimer);
    $('rs-confetti').replaceChildren();
  }

  private render(): void {
    const r = this.round;
    const show = this.visible && !!r;
    $('round-bar').hidden = !show;
    $('app').classList.toggle('in-round', show);
    if (!show) {
      this.setCount('', null);
      $('results').hidden = true;
      return;
    }
    $('rb-mode').textContent = this.room ? MODES[this.room.mode].name : '';
    $('rb-code').textContent = this.room?.code ?? '';
    const results = (r.state === 'results' || r.state === 'returning') && r.outcome !== 'cancelled' && !!r.standings;
    $('results').hidden = !results;
    if (results) this.renderResults(r);
  }

  private setCount(key: string, r: RoundView | null): void {
    if (key === this.countKey) return;
    this.countKey = key;
    const el = $('round-count');
    el.hidden = key === '';
    el.className = `round-count${key.startsWith('wait') ? ' waiting' : ''}`;
    if (!key) return el.replaceChildren();
    const big = document.createElement('b');
    const small = document.createElement('span');
    if (key === 'go') {
      big.className = 'go';
      big.textContent = 'GO!';
    } else if (key.startsWith('n:')) {
      big.textContent = key.slice(2);
      small.textContent = 'Get ready…';
      // Infection (Phase 3.17): the role the server assigned, announced during the countdown (no extra screen).
      const role = this.myRole();
      if (role) {
        const banner = document.createElement('div');
        banner.className = `round-role team-${role}`;
        banner.dataset.role = role;
        banner.append(Object.assign(document.createElement('strong'), { textContent: ROLE_TEXT[role].title }), Object.assign(document.createElement('em'), { textContent: ROLE_TEXT[role].sub }));
        el.replaceChildren(big, small, banner);
        return;
      }
    } else {
      big.textContent = 'Get ready…';
      const n = r?.waitingFor ?? 0;
      small.textContent = n > 0 ? `Waiting for ${n} player${n === 1 ? '' : 's'} to load` : '';
    }
    el.replaceChildren(big, small);
  }

  /** Our Infection role this round (null: another mode, or not known). */
  private myRole(): TeamId | null {
    const room = this.room;
    if (!room || MODES[room.mode].rules.teams !== 'infection') return null;
    return room.members.find((m) => m.id === room.you)?.team ?? null;
  }

  private alert(text: string, urgent: boolean): void {
    const el = $('round-alert');
    for (const t of this.alertTimers) window.clearTimeout(t);
    el.textContent = text;
    el.className = `round-alert${urgent ? ' urgent' : ''}`;
    el.hidden = false;
    this.alertTimers = [
      window.setTimeout(() => el.classList.add('fade'), ALERT_MS),
      window.setTimeout(() => (el.hidden = true), ALERT_MS + 400),
    ];
  }

  private confetti(): void {
    const box = $('rs-confetti');
    const pieces: HTMLElement[] = [];
    for (let i = 0; i < 30; i++) {
      const p = document.createElement('i');
      p.style.left = `${(i * 37) % 100}%`;
      p.style.background = CONFETTI[i % CONFETTI.length];
      p.style.setProperty('--d', `${((i * 7) % 10) * 0.09}s`);
      p.style.setProperty('--t', `${2.2 + ((i * 13) % 10) * 0.08}s`);
      p.style.setProperty('--x', `${((i * 29) % 21) - 10}vw`);
      p.style.setProperty('--r', `${360 + ((i * 53) % 360)}deg`);
      pieces.push(p);
    }
    box.replaceChildren(...pieces);
    window.clearTimeout(this.confettiTimer);
    this.confettiTimer = window.setTimeout(() => box.replaceChildren(), 4000);
  }

  private renderResults(r: RoundView): void {
    const room = this.room!;
    const host = room.hostId === room.you;
    const key = JSON.stringify([r.id, r.state, room.hostId, room.you, r.standings, r.teams, r.infection, r.survival]);
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    if (r.survival) this.renderSurvivalResults(r, r.survival);
    else if (r.infection) this.renderInfectionResults(r, r.infection);
    else if (r.teams) this.renderTeamResults(r, r.teams);
    else this.renderSoloResults(r);
    $('rs-teams').hidden = !r.teams && !r.infection;
    this.renderPersonal(r);
    this.presentation(r);

    const elapsed = Math.max(0, r.endedAt - r.goAt);
    const played = elapsed - (elapsed % 1000); // time played counts whole seconds down (the clock counts up)
    if (r.survival) $('rs-meta').textContent = `Survival · Round ${r.id} · wave ${r.survival.wave} of ${r.survival.waves} · played ${formatClock(played)}`;
    else $('rs-meta').textContent = `${MODES[room.mode].name} · Round ${r.id} · ${r.seconds === UNLIMITED ? 'Unlimited round' : `${roundLabel(r.seconds)} round`} · played ${formatClock(played)}`;

    const returning = r.state === 'returning';
    const again = $<HTMLButtonElement>('rs-again');
    const lobby = $<HTMLButtonElement>('rs-lobby');
    again.disabled = lobby.disabled = !host || returning;
    again.title = host ? (r.infection ? 'A new round: a new first zombie, everyone else an alien' : r.teams ? 'A new round with everyone in the room (same teams)' : 'A new round with everyone in the room') : 'Only the host can start a rematch';
    lobby.title = host ? 'Everyone back to the room’s lobby' : 'Only the host can take the room back to its lobby';
    const hostName = room.members.find((m) => m.id === room.hostId)?.name ?? 'the host';
    $('rs-wait').textContent = returning ? 'Returning to the lobby…' : host ? '' : `Waiting for ${hostName} to play again or return to the lobby…`;
  }

  private reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private myAwards(r: RoundView): AwardId[] {
    return (r.standings ?? []).find((s) => s.id === this.room?.you)?.awards ?? [];
  }

  /**
   * How the results are first shown (Phase 3.18): a round seen ending live gets the celebration (skippable, with its tune);
   * a page that came back into the results, reduced motion, a host-ended round and a round nobody can honestly be
   * celebrated for start on the details. Once per round: re-rendering never restarts it or repeats its sounds.
   */
  private presentation(r: RoundView): void {
    const plan = r.survival ? null : planCelebration(r); // Survival has its own banner; no celebration plan yet
    const note = $('rs-note');
    note.hidden = r.outcome !== 'host-ended';
    if (!note.hidden) note.textContent = 'The host ended this round early: these are the standings as they stood, with no celebration or awards.';
    $<HTMLButtonElement>('rs-replay').hidden = !plan || this.reducedMotion();
    if (this.celebrated.has(r.id)) return;
    this.celebrated.add(r.id);
    if (plan && !this.reducedMotion() && this.liveEnd) this.celebration.start(plan, { audio: true, awards: this.myAwards(r) });
    else $('results').dataset.view = 'details';
  }

  /** The celebration again (silent), from the button in the details. */
  private replay(): void {
    const r = this.round;
    const plan = r && !r.survival ? planCelebration(r) : null;
    if (!r || !plan || this.reducedMotion()) return;
    this.celebration.start(plan, { audio: false, awards: this.myAwards(r) });
  }

  /** Your own round: the numbers the server measured and the awards you earned (Phase 3.18). */
  private renderPersonal(r: RoundView): void {
    const box = $('rs-personal');
    const me = (r.standings ?? []).find((s) => s.id === this.room?.you) ?? null;
    if (!me) {
      box.hidden = true;
      return;
    }
    const inf = r.infection?.players.find((p) => p.id === me.id) ?? null;
    const chip = (icon: string, label: string, value: string, dim = false): HTMLElement => {
      const li = document.createElement('li');
      li.className = `rs-stat${dim ? ' dim' : ''}`;
      li.dataset.stat = label;
      li.append(Object.assign(document.createElement('span'), { className: 'rs-stat-icon', textContent: icon }), Object.assign(document.createElement('b'), { textContent: value }), Object.assign(document.createElement('small'), { textContent: label }));
      return li;
    };
    const s: PlayerStats = me.stats;
    const stats: HTMLElement[] = [];
    if (inf) {
      stats.push(chip('🎭', 'Role', `${inf.start === 'zombies' ? 'Zombie' : 'Alien'} → ${inf.end === 'zombies' ? 'Zombie' : 'Alien'}`));
      stats.push(chip('🧟', 'Infected', String(inf.conversions), inf.conversions === 0));
      if (inf.start === 'aliens') stats.push(chip('⏱', 'Alien for', mmss(inf.aliveMs)));
    } else {
      stats.push(chip(r.survival ? '🔋' : '🎯', r.survival ? 'Energy cells' : 'Knockouts', String(me.score), me.score === 0));
      stats.push(chip('💫', r.survival ? 'Tagged' : 'Times out', String(me.out), me.out === 0));
    }
    stats.push(chip('⭐', 'Power-ups', String(s.powerups), s.powerups === 0));
    stats.push(chip('🌀', 'Teleports', String(s.teleports), s.teleports === 0));
    stats.push(chip('🔰', 'Shield blocks', String(s.blocked), s.blocked === 0));
    stats.push(chip('👟', 'Distance', `${s.distance} m`, s.distance === 0));
    stats.push(chip('🧭', 'Areas', String(s.areas), s.areas === 0));
    $('rs-stats').replaceChildren(...stats);
    const awards = me.awards.map((id) => {
      const def = AWARDS[id];
      const li = document.createElement('li');
      li.className = 'rs-award';
      li.dataset.award = id;
      li.title = def.text;
      li.append(Object.assign(document.createElement('span'), { className: 'rs-award-icon', textContent: def.icon }), Object.assign(document.createElement('b'), { textContent: def.name }), Object.assign(document.createElement('small'), { textContent: def.text }));
      return li;
    });
    $('rs-awards').replaceChildren(...awards);
    $('rs-awards').hidden = awards.length === 0;
    box.hidden = false;
  }

  /** Small award icons for a leaderboard row. */
  private badges(awards: readonly AwardId[]): HTMLElement {
    const el = document.createElement('span');
    el.className = 'rs-badges';
    for (const id of awards) el.append(Object.assign(document.createElement('i'), { textContent: AWARDS[id].icon, title: AWARDS[id].name }));
    return el;
  }

  private kicker(r: RoundView): void {
    const kicker = $('rs-kicker');
    kicker.textContent = r.outcome === 'completed' ? 'Time’s up!' : r.seconds === UNLIMITED ? 'Round over' : 'Ended early by the host';
    kicker.classList.toggle('early', r.outcome === 'host-ended');
  }

  /** Draws the winners (up to three) with the game's characters, or hides the picture. */
  private winnersArt(looks: ReturnType<typeof sanitizeLook>[], colors: [string, string, string]): void {
    const art = $<HTMLImageElement>('rs-art');
    if (!looks.length) {
      art.hidden = true;
      art.dataset.key = '';
      return;
    }
    const artKey = 'win:' + colors.join(',') + ':' + looks.map((l) => Object.values(l).join(',')).join('|');
    art.dataset.key = artKey;
    const xs = looks.length === 1 ? [0] : looks.length === 2 ? [-0.5, 0.5] : [-0.95, 0, 0.95];
    void this.studio
      .get(artKey, {
        width: 300, height: 150, colors,
        figures: looks.map((look, i) => ({ look, x: xs[i], z: i === 1 && looks.length === 3 ? 0.25 : 0, yaw: -xs[i] * 0.35, pose: 'idle' as const })),
      })
      .then((url) => {
        if (art.dataset.key === artKey) {
          art.src = url;
          art.hidden = false;
        }
      });
  }

  /**
   * Team results (Phase 3.16): the winning team or a draw, both team totals, then every player's
   * contribution grouped by team (the winners first), with portraits and team badges.
   */
  private renderTeamResults(r: RoundView, teams: NonNullable<RoundView['teams']>): void {
    const room = this.room!;
    const list = r.standings ?? [];
    const me = list.find((s) => s.id === room.you) ?? null;
    this.kicker(r);
    const w = teams.winner;
    const a = teams.scores.aliens;
    $('rs-title').textContent = w === 'draw' ? 'It’s a draw!' : `${TEAM_NAME[w]} win!`;
    $('rs-sub').textContent = w === 'draw' ? (a === 0 ? 'No knockouts on either side.' : `Both teams scored ${a} knockout${a === 1 ? '' : 's'}.`) : `${TEAM_NAME[w]} ${teams.scores[w]} – ${teams.scores[w === 'aliens' ? 'zombies' : 'aliens']} ${TEAM_NAME[w === 'aliens' ? 'zombies' : 'aliens']}`;
    $('rs-title').dataset.team = w;

    // Team totals: icon, name, score; the winner marked with a crown and text.
    $('rs-teams').replaceChildren(
      ...TEAM_IDS.map((team) => {
        const box = document.createElement('div');
        box.className = `rs-team team-${team}${w === team ? ' win' : ''}${me?.team === team ? ' mine' : ''}`;
        box.dataset.team = team;
        const icon = document.createElement('span');
        icon.className = 'rs-team-icon';
        icon.innerHTML = TEAM_ICON[team];
        const name = document.createElement('span');
        name.className = 'rs-team-name';
        name.textContent = TEAM_NAME[team] + (me?.team === team ? ' (your team)' : '');
        const score = document.createElement('b');
        score.className = 'rs-team-score';
        score.textContent = String(teams.scores[team]);
        const tag = document.createElement('span');
        tag.className = 'rs-team-tag';
        tag.textContent = w === team ? '👑 Winner' : w === 'draw' ? 'Draw' : '';
        box.append(icon, name, score, tag);
        return box;
      }),
    );

    // The winning team's best players (or each team's best in a draw).
    const byTeam = (team: TeamId) => list.filter((s) => s.team === team).sort((p, q) => q.score - p.score);
    const stars = w === 'draw' ? TEAM_IDS.map((t) => byTeam(t)[0]).filter((s) => s && s.score > 0) : byTeam(w).filter((s) => s.score > 0).slice(0, 3);
    this.winnersArt(stars.map((s) => sanitizeLook(s.look)), w === 'zombies' ? ['#c6efb2', '#f2fbe9', '#a6e08a'] : w === 'aliens' ? ['#d8c6ff', '#f4f0ff', '#bfa3ff'] : ['#d8c6ff', '#f6f3fb', '#c6efb2']);

    const you = $('rs-you');
    you.className = 'rs-you';
    if (!me || !me.team) you.textContent = 'You joined after this round ended.';
    else {
      const mates = byTeam(me.team);
      const place = mates.findIndex((s) => s.id === me.id) + 1;
      const ko = `${me.score} knockout${me.score === 1 ? '' : 's'}`;
      const share = teams.scores[me.team] > 0 ? ` (${place === 1 && me.score > 0 ? 'top scorer' : `${ordinal(place)} of ${mates.length}`} on your team)` : '';
      if (w === 'draw') you.textContent = `A draw! You scored ${ko}${share}.`;
      else if (w === me.team) {
        you.textContent = `Your team won! You scored ${ko}${share}.`;
        you.classList.add('win');
      } else you.textContent = `The ${TEAM_NAME[w]} won this time. You scored ${ko}${share}.`;
    }

    // Everyone, grouped by team (the winners first), ranked by knockouts within the team.
    const order: TeamId[] = w === 'zombies' ? ['zombies', 'aliens'] : ['aliens', 'zombies'];
    const rows: HTMLElement[] = [];
    for (const team of order) {
      const members = byTeam(team);
      members.forEach((s) => {
        const rank = 1 + members.filter((o) => o.score > s.score).length;
        rows.push(this.row({ ...s, rank }, room.you, team));
      });
    }
    $('rs-board').replaceChildren(...rows);
  }

  /**
   * Infection results (Phase 3.17): the winning side, the first zombie and the totals, then every
   * player's round: the role they started with and the one they ended with (a converted player did
   * not survive as an alien), how long they stayed an alien, and whom they infected.
   */
  private renderInfectionResults(r: RoundView, inf: NonNullable<RoundView['infection']>): void {
    const room = this.room!;
    const me = inf.players.find((p) => p.id === room.you) ?? null;
    this.kicker(r);
    const w = inf.winner;
    $('rs-title').textContent = w === 'aliens' ? 'ALIENS SURVIVED!' : 'THE TOWN IS INFECTED!';
    $('rs-title').dataset.team = w;
    const c = inf.conversions;
    $('rs-sub').textContent = `${inf.first} was the first infected · ${c} conversion${c === 1 ? '' : 's'}${w === 'aliens' ? ` · ${inf.survivors} survivor${inf.survivors === 1 ? '' : 's'} made it to the end` : ''}`;
    $('rs-teams').replaceChildren(
      ...(['aliens', 'zombies'] as const).map((team) => {
        const n = team === 'aliens' ? inf.survivors : inf.infected;
        const box = document.createElement('div');
        box.className = `rs-team team-${team}${w === team ? ' win' : ''}${me?.end === team ? ' mine' : ''}`;
        box.dataset.team = team;
        const icon = document.createElement('span');
        icon.className = 'rs-team-icon';
        icon.innerHTML = TEAM_ICON[team];
        const name = document.createElement('span');
        name.className = 'rs-team-name';
        name.textContent = team === 'aliens' ? 'Survivors' : 'Infected';
        const score = document.createElement('b');
        score.className = 'rs-team-score';
        score.textContent = String(n);
        const tag = document.createElement('span');
        tag.className = 'rs-team-tag';
        tag.textContent = w === team ? '👑 Winner' : '';
        box.append(icon, name, score, tag);
        return box;
      }),
    );
    const stars = inf.players.filter((p) => (w === 'aliens' ? p.end === 'aliens' : p.end === 'zombies')).slice(0, 3);
    this.winnersArt(stars.map((p) => sanitizeLook(p.look)), w === 'zombies' ? ['#c6efb2', '#f2fbe9', '#a6e08a'] : ['#d8c6ff', '#f4f0ff', '#bfa3ff']);

    const you = $('rs-you');
    you.className = 'rs-you';
    if (!me) you.textContent = 'You joined after this round ended.';
    else if (me.start === 'zombies') {
      you.textContent = `You were the first infected: ${me.conversions} conversion${me.conversions === 1 ? '' : 's'}.${w === 'zombies' ? ' The town is yours!' : ''}`;
      if (w === 'zombies') you.classList.add('win');
    } else if (me.end === 'aliens') {
      you.textContent = `You survived as an alien until the end! (${mmss(me.aliveMs)})`;
      you.classList.add('win');
    } else {
      you.textContent = `You were infected after ${mmss(me.aliveMs)}${me.by ? ` by ${me.by}` : ''}${me.conversions ? ` and infected ${me.conversions} more` : ''}.${w === 'zombies' ? ' The town is infected!' : ''}`;
      if (w === 'zombies') you.classList.add('win');
    }
    $('rs-board').replaceChildren(...inf.players.map((p, i) => this.infectionRow(p, i + 1, room.you)));
  }

  private infectionRow(p: InfectionPlayer, rank: number, you: number): HTMLElement {
    const li = document.createElement('li');
    li.className = `rs-row team-${p.end}${p.id === you ? ' me' : ''}`;
    li.dataset.team = p.end;
    li.dataset.start = p.start;
    li.dataset.end = p.end;
    li.dataset.rank = String(rank);
    const badge = document.createElement('span');
    badge.className = 'rs-rank';
    badge.append(teamBadge(p.end, null));
    const look = sanitizeLook(p.look);
    const av = document.createElement('img');
    av.className = 'rs-av';
    av.alt = '';
    av.style.setProperty('--swatch', bodySwatch(look.body));
    const key = avatarKey(look);
    av.dataset.key = key;
    void this.studio.get(key, avatarSpec(look)).then((url) => {
      if (av.dataset.key === key) av.src = url;
    });
    const name = document.createElement('span');
    name.className = 'rs-name';
    const nick = document.createElement('span');
    nick.className = 'nick';
    nick.textContent = p.name;
    nick.title = p.name;
    const roles = document.createElement('small');
    const was = p.start === 'zombies' ? 'First infected' : p.end === 'aliens' ? 'Survivor' : `Infected${p.by ? ` by ${p.by}` : ''}`;
    roles.textContent = `${was}${p.id === you ? ' · you' : p.away ? ' · disconnected' : ''}`;
    const earned = this.round?.standings?.find((s) => s.id === p.id)?.awards ?? [];
    name.append(nick, ...(earned.length ? [this.badges(earned)] : []), roles);
    const alive = document.createElement('span');
    alive.className = 'rs-score';
    alive.append(p.start === 'zombies' ? '–' : mmss(p.aliveMs), Object.assign(document.createElement('small'), { textContent: p.start === 'zombies' ? '' : p.end === 'aliens' ? ' alien' : ' as alien' }));
    const conv = document.createElement('span');
    conv.className = 'rs-out';
    conv.textContent = `${p.conversions} infected`;
    li.append(badge, av, name, alive, conv);
    return li;
  }

  /** Survival (Phase 3.19.1): one result for everyone (the team won or lost); the board ranks the cells each player collected. */
  private renderSurvivalResults(r: RoundView, sv: NonNullable<RoundView['survival']>): void {
    const room = this.room!;
    const list = r.standings ?? [];
    const me = list.find((s) => s.id === room.you) ?? null;
    const { title, sub } = SurvivalHud.describe(sv);
    this.kicker(r);
    $('rs-title').textContent = title;
    $('rs-title').dataset.team = sv.result === 'victory' ? 'aliens' : sv.result === 'defeat' ? 'zombies' : '';
    $('rs-sub').textContent = sub;
    this.winnersArt(sv.result === 'victory' ? list.slice(0, 3).map((s) => sanitizeLook(s.look)) : [], ['#b8f0c8', '#f2fff5', '#fff3a8']);
    const you = $('rs-you');
    you.className = 'rs-you';
    if (!me) you.textContent = 'You joined after this match ended.';
    else {
      you.textContent = `You collected ${me.score} energy cell${me.score === 1 ? '' : 's'}${me.out ? ` and were tagged ${me.out} time${me.out === 1 ? '' : 's'}` : ''}.`;
      if (sv.result === 'victory') you.classList.add('win');
    }
    $('rs-board').replaceChildren(...list.map((s) => this.row(s, room.you)));
  }

  private renderSoloResults(r: RoundView): void {
    const room = this.room!;
    const list = r.standings ?? [];
    const top = list.filter((s) => s.rank === 1);
    const best = top[0]?.score ?? 0;
    const me = list.find((s) => s.id === room.you) ?? null;
    this.kicker(r);
    let title: string, sub = '';
    if (!list.length) title = 'Round over';
    else if (best === 0) {
      title = 'No knockouts this round';
      sub = 'Everyone shares first place.';
    } else if (top.length === 1) {
      title = top[0].id === room.you ? 'You win!' : `${top[0].name} wins!`;
      sub = `${best} knockout${best === 1 ? '' : 's'}`;
    } else {
      title = 'Shared first place!';
      const names = top.slice(0, 4).map((s) => (s.id === room.you ? 'You' : s.name));
      sub = `${names.join(' · ')}${top.length > 4 ? ` and ${top.length - 4} more` : ''} — ${best} knockout${best === 1 ? '' : 's'} each`;
    }
    $('rs-title').textContent = title;
    $('rs-title').dataset.team = '';
    $('rs-sub').textContent = sub;

    // The winner (or up to three shared winners), drawn with the game's characters.
    const winners = best > 0 ? top.slice(0, 3) : [];
    this.winnersArt(winners.map((s) => sanitizeLook(s.look)), ['#ffc98a', '#fff3dc', '#ffe58a']);

    const you = $('rs-you');
    you.className = 'rs-you';
    if (!me) you.textContent = 'You joined after this round ended.';
    else if (me.rank === 1 && best > 0) {
      you.textContent = top.length > 1 ? 'You share first place!' : 'You finished first!';
      you.classList.add('win');
    } else {
      you.textContent = `You finished ${top.length > 1 && me.rank === 1 ? '=' : ''}${ordinal(me.rank)} of ${list.length} with ${me.score} knockout${me.score === 1 ? '' : 's'}`;
    }

    $('rs-board').replaceChildren(...list.map((s) => this.row(s, room.you)));
  }

  private row(s: RoundStanding, you: number, team: TeamId | null = null): HTMLElement {
    const li = document.createElement('li');
    li.className = `rs-row${s.rank <= 3 ? ` p${s.rank}` : ''}${s.id === you ? ' me' : ''}${team ? ` team-${team}` : ''}`;
    if (team) li.dataset.team = team;
    li.dataset.rank = String(s.rank);
    const rank = document.createElement('span');
    rank.className = 'rs-rank';
    if (s.rank <= 3) {
      const m = document.createElement('span');
      m.className = 'medal';
      m.textContent = MEDALS[s.rank - 1];
      m.title = ordinal(s.rank);
      rank.append(m);
    } else rank.textContent = String(s.rank);
    const look = sanitizeLook(s.look);
    const av = document.createElement('img');
    av.className = 'rs-av';
    av.alt = '';
    av.style.setProperty('--swatch', bodySwatch(look.body));
    const key = avatarKey(look);
    av.dataset.key = key;
    void this.studio.get(key, avatarSpec(look)).then((url) => {
      if (av.dataset.key === key) av.src = url;
    });
    const name = document.createElement('span');
    name.className = 'rs-name';
    const nick = document.createElement('span');
    nick.className = 'nick';
    nick.textContent = s.name;
    nick.title = s.name;
    if (team) name.prepend(teamBadge(team, null));
    name.append(nick);
    const note = s.id === you ? 'you' : s.away ? 'disconnected' : '';
    if (s.awards?.length) name.append(this.badges(s.awards));
    if (note) name.append(Object.assign(document.createElement('small'), { textContent: note }));
    const score = document.createElement('span');
    score.className = 'rs-score';
    score.append(String(s.score), Object.assign(document.createElement('small'), { textContent: ' KO' }));
    const out = document.createElement('span');
    out.className = 'rs-out';
    out.textContent = `${s.out} out`;
    li.append(rank, av, name, score, out);
    return li;
  }

  /** Round HUD state (tests). */
  describe(): Record<string, unknown> {
    const r = this.round;
    const msg = (id: string) => ($(id).hidden ? '' : ($(id).textContent ?? ''));
    return {
      id: r?.id ?? null,
      state: r?.state ?? null,
      outcome: r?.outcome ?? null,
      frozen: this.frozen,
      left: r && r.state === 'active' && r.endsAt ? Math.round(r.endsAt - this.serverTime(performance.now())) : null,
      bar: $('round-bar').hidden ? null : {
        mode: $('rb-mode').textContent, code: $('rb-code').textContent, time: $('rb-time').textContent, timeClass: $('rb-time').className, score: $('rb-score').textContent, rank: $('rb-rank').textContent, players: $('rb-players').textContent,
        infection: $('rb-teams').hidden || $('rb-teams').dataset.mode !== 'infection' ? null : { chips: [...$('rb-teams').querySelectorAll<HTMLElement>('.rb-team')].map((t) => ({ team: t.dataset.team, n: Number(t.querySelector('b')?.textContent), mine: t.classList.contains('mine') })), role: $('rb-teams').querySelector('.rb-role')?.textContent ?? '' },
        teams: $('rb-teams').hidden || $('rb-teams').dataset.mode === 'infection' ? null : [...$('rb-teams').querySelectorAll<HTMLElement>('.rb-team')].map((t) => ({ team: t.dataset.team, score: Number(t.querySelector('b')?.textContent), mine: t.classList.contains('mine'), lead: t.classList.contains('lead'), text: t.textContent })),
      },
      count: msg('round-count'),
      role: document.querySelector<HTMLElement>('#round-count .round-role') ? { title: document.querySelector('#round-count .round-role strong')?.textContent ?? '', sub: document.querySelector('#round-count .round-role em')?.textContent ?? '', team: document.querySelector<HTMLElement>('#round-count .round-role')!.dataset.role ?? '' } : null,
      alert: msg('round-alert'),
      results: this.resultsShown
        ? {
            kicker: $('rs-kicker').textContent, title: $('rs-title').textContent, sub: $('rs-sub').textContent, you: $('rs-you').textContent, meta: $('rs-meta').textContent, wait: $('rs-wait').textContent,
            rows: [...$('rs-board').children].map((li) => ({ rank: Number((li as HTMLElement).dataset.rank), name: li.querySelector('.nick')?.textContent, score: Number(li.querySelector('.rs-score')?.firstChild?.textContent), top: /\bp[123]\b/.test(li.className), me: li.classList.contains('me'), team: (li as HTMLElement).dataset.team ?? null, start: (li as HTMLElement).dataset.start ?? null, end: (li as HTMLElement).dataset.end ?? null, note: li.querySelector('.rs-name small')?.textContent ?? '', alive: li.querySelector('.rs-score')?.textContent ?? '', infected: li.querySelector('.rs-out')?.textContent ?? '', badge: !!li.querySelector('.team-badge') })),
            teams: $('rs-teams').hidden ? null : [...$('rs-teams').children].map((b) => ({ team: (b as HTMLElement).dataset.team, score: Number(b.querySelector('.rs-team-score')?.textContent), win: b.classList.contains('win'), mine: b.classList.contains('mine'), tag: b.querySelector('.rs-team-tag')?.textContent })),
            note: $('rs-note').hidden ? '' : $('rs-note').textContent, view: $('results').dataset.view ?? '', replay: !$('rs-replay').hidden,
            personal: $('rs-personal').hidden ? null : { stats: [...$('rs-stats').children].map((li) => ({ k: (li as HTMLElement).dataset.stat, v: li.querySelector('b')?.textContent })), awards: [...$('rs-awards').children].map((li) => (li as HTMLElement).dataset.award) },
            again: !$<HTMLButtonElement>('rs-again').disabled, lobby: !$<HTMLButtonElement>('rs-lobby').disabled, art: !$('rs-art').hidden, confetti: $('rs-confetti').childElementCount,
          }
        : null,
      cues: [...this.cues],
    };
  }
}
