import { AWARDS, type AwardId } from '../../shared/awards.ts';
import type { RoundCue, RoundFlavor } from '../audio/GameAudio';
import type { CelebrationPlan } from './celebrationPlan';
import { ResultsStage } from './ResultsStage';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The celebration shows for this long (ms) before the details, plus a moment for each award. */
export const CELEBRATION_MS = 6500;
export const AWARD_FIRST_MS = 1900;
export const AWARD_STEP_MS = 1300;

export interface CelebrationHooks {
  cue(cue: RoundCue, flavor?: RoundFlavor): void;
  /** Low graphics: fewer particles. */
  low(): boolean;
}

/**
 * The results celebration (Phase 3.18): the stage with the winners, their captions, the personal
 * award reveals and the way back to the detailed results. It only shows what the round says; skipping
 * it (the button, a click, Enter, Space or Escape) goes to the details at once, and the details are
 * one button away at any time. Everything it creates is removed by `stop`.
 */
export class Celebration {
  readonly stage = new ResultsStage();
  private plan: CelebrationPlan | null = null;
  private timers: number[] = [];
  private playing = false;
  /** Awards revealed in this showing, and how many showings there were (tests). */
  revealed: AwardId[] = [];
  showings = 0;
  skipped = 0;

  constructor(private readonly hooks: CelebrationHooks) {
    $('rs-skip').addEventListener('click', () => this.skip());
    $('rs-stage').addEventListener('click', () => this.skip());
  }

  get active(): boolean {
    return this.playing;
  }

  /**
   * Starts the celebration of `plan`. `audio`: the winners' tune (only for a round seen ending live;
   * a replay and a page that came back into the results are silent). `awards`: this player's own, revealed in turn.
   */
  start(plan: CelebrationPlan, opts: { audio: boolean; awards: AwardId[] }): void {
    this.stop();
    this.plan = plan;
    this.playing = true;
    this.showings++;
    this.revealed = [];
    const results = $('results');
    results.dataset.view = 'celebrate';
    $('rs-celebrate').hidden = false;
    const stage = $('rs-stage');
    // Captions under each figure, placed from the camera's own projection.
    const caps = plan.figures.map((f) => {
      const el = document.createElement('div');
      el.className = `rs-cap${f.place ? ` place-${f.place}` : ''}`;
      el.dataset.id = String(f.id);
      const name = document.createElement('span');
      name.className = 'rs-cap-name';
      name.textContent = f.name;
      const title = document.createElement('span');
      title.className = 'rs-cap-title';
      title.textContent = [f.title, f.detail].filter(Boolean).join(' · ');
      el.append(name, title);
      return el;
    });
    $('rs-captions').replaceChildren(...caps);
    this.stage.onLayout = (pts) => {
      pts.forEach((p, i) => {
        caps[i].style.left = `${(p.x * 100).toFixed(1)}%`;
        caps[i].style.top = `calc(${((1 - p.y) * 100).toFixed(1)}% + 4px)`;
      });
    };
    this.stage.open(stage, plan.stage, this.hooks.low());
    this.stage.burst(plan.kind === 'podium' ? 46 : 36);
    if (plan.more > 0) {
      const more = document.createElement('div');
      more.className = 'rs-cap-more';
      more.textContent = `+${plan.more} more`;
      $('rs-captions').append(more);
    }
    document.addEventListener('keydown', this.onKey, true);

    // Awards are shown one at a time; then the details.
    opts.awards.slice(0, 3).forEach((award, i) => {
      this.at(AWARD_FIRST_MS + i * AWARD_STEP_MS, () => this.reveal(award, opts.audio));
    });
    this.at(CELEBRATION_MS + Math.min(3, opts.awards.length) * AWARD_STEP_MS, () => this.finish());
  }

  /** Back to the detailed results at once. */
  skip(): void {
    if (!this.playing) return;
    this.skipped++;
    this.finish();
  }

  /** Ends the celebration and shows the details. */
  private finish(): void {
    this.stop();
  }

  /** Removes everything: the stage, captions, timers and listeners. `toDetails`: show the detailed results. */
  stop(): void {
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    document.removeEventListener('keydown', this.onKey, true);
    this.stage.close();
    this.playing = false;
    this.plan = null;
    $('rs-captions').replaceChildren();
    const pop = $('rs-award-pop');
    pop.hidden = true;
    pop.replaceChildren();
    $('rs-celebrate').hidden = true;
    $('results').dataset.view = 'details';
  }

  private at(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private reveal(id: AwardId, audio: boolean): void {
    if (!this.playing) return;
    const def = AWARDS[id];
    this.revealed.push(id);
    const pop = $('rs-award-pop');
    const icon = Object.assign(document.createElement('span'), { className: 'rs-award-icon', textContent: def.icon });
    const name = Object.assign(document.createElement('strong'), { textContent: def.name });
    const text = Object.assign(document.createElement('small'), { textContent: def.text });
    pop.dataset.award = id;
    pop.replaceChildren(icon, name, text);
    pop.hidden = false;
    // Restart the pop-in animation.
    pop.classList.remove('in');
    void pop.offsetWidth;
    pop.classList.add('in');
    if (audio) this.hooks.cue('award');
    this.stage.burst(16);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
      this.skip();
      e.preventDefault();
      e.stopPropagation();
    }
  };

  /** Tests. */
  describe(): Record<string, unknown> {
    return {
      active: this.playing,
      view: $('results').dataset.view ?? '',
      kind: this.plan?.kind ?? null,
      flavor: this.plan?.flavor ?? null,
      figures: this.plan?.figures.map((f) => ({ id: f.id, name: f.name, species: f.look.species, place: f.place, role: f.role, title: f.title, detail: f.detail, y: f.y })) ?? [],
      more: this.plan?.more ?? 0,
      captions: [...$('rs-captions').querySelectorAll('.rs-cap')].length,
      stage: this.stage.describe(),
      revealed: [...this.revealed],
      showings: this.showings,
      skipped: this.skipped,
    };
  }
}
