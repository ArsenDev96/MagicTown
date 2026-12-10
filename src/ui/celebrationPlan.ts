import { sanitizeLook, type Look } from '../../shared/cosmetics.ts';
import type { AwardId } from '../../shared/awards.ts';
import type { TeamId } from '../../shared/modes.ts';
import type { InfectionPlayer, RoundStanding, RoundView } from '../../shared/rounds.ts';
import type { RoundFlavor } from '../audio/GameAudio';
import type { StageFigure, StagePlatform, StageSpec } from './ResultsStage';

/**
 * What the results celebration shows (Phase 3.18), decided from the round the server described and
 * nothing else: pure and deterministic, so it can be tested without a browser. It never invents a
 * winner: tied scores share the podium step, a draw is neutral, a round nobody scored in (or that was
 * ended early by the host) has no celebration at all.
 */
export type CelebrationKind = 'podium' | 'team' | 'draw' | 'survivors' | 'infected';

export interface CelebrationFigure extends StageFigure {
  id: number;
  name: string;
  /** First caption line under the figure (rank, role) and second (score, detail). */
  title: string;
  detail: string;
  /** Free-for-All: the podium place (1–3). */
  place: number | null;
  /** The figure's own awards (at most three). */
  awards: AwardId[];
}

export interface CelebrationPlan {
  kind: CelebrationKind;
  /** The sound: the faction's tune, the Free-for-All fanfare, or the draw's. */
  flavor: RoundFlavor;
  stage: StageSpec;
  figures: CelebrationFigure[];
  /** Winners left out of the picture (more than the stage shows). */
  more: number;
}

const THEMES = {
  ffa: { colors: ['#ffc98a', '#fff3dc', '#ffe58a'] as [string, string, string], confetti: ['#ffd23f', '#ff8a1f', '#8a4fe0', '#7cc35a', '#4fb3ff', '#ff5e8a'] },
  aliens: { colors: ['#b79bff', '#e9f0ff', '#6fe3ff'] as [string, string, string], confetti: ['#8a4fe0', '#4fd8ff', '#c9a8ff', '#7ef0ff'] },
  zombies: { colors: ['#a6e08a', '#f4f9e6', '#ffc27a'] as [string, string, string], confetti: ['#7cc35a', '#ff8a1f', '#b6e88c', '#ffb84f'] },
  draw: { colors: ['#cfd6e6', '#f5f6fb', '#e5ecff'] as [string, string, string], confetti: ['#d9d9e6', '#b8c4d8', '#ffe58a', '#c6efb2'] },
};

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const sort = <T extends { name: string }>(list: T[], key: (x: T) => number) => [...list].sort((a, b) => key(b) - key(a) || byName(a.name, b.name));

/** Most characters the stage shows at once (lightweight on phones). */
export const MAX_STAGE_FIGURES = 6;

/** Positions for `n` characters in up to two rows, the first (hero) front and centre. */
export function arrange(n: number): { x: number; z: number; yaw: number }[] {
  const front = n <= 3 ? n : Math.ceil(n / 2);
  const back = n - front;
  const out: { x: number; z: number; yaw: number }[] = [];
  const row = (count: number, z: number, step: number, offset = 0) => {
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * step + offset;
      out.push({ x, z, yaw: -x * 0.12 });
    }
  };
  // The hero (index 0) is in the middle of the front row: reorder so the centre-most slot comes first.
  row(front, 0, 1.15);
  if (front > 1) {
    const centre = Math.floor((front - 1) / 2);
    const mid = out.splice(centre, 1)[0];
    out.unshift(mid);
  }
  row(back, -0.85, 1.15, 0);
  return out;
}

function figure(look: Look, p: { x: number; z: number; yaw: number }, extra: Partial<CelebrationFigure> & { id: number; name: string; title: string; detail: string }): CelebrationFigure {
  return {
    look, x: p.x, y: 0, z: p.z, yaw: p.yaw, scale: 1, role: 'winner', delay: 0, place: null, awards: [],
    ...extra,
  };
}

/** The Free-for-All podium: places by the server's ranks (ties share a step); nobody on it if nobody scored. */
function podium(r: RoundView): CelebrationPlan | null {
  const list = r.standings ?? [];
  const best = list.find((s) => s.rank === 1)?.score ?? 0;
  if (!list.length || best <= 0) return null;
  const slot = (rank: number, cap: number) => sort(list.filter((s) => s.rank === rank), (s) => s.score).slice(0, cap);
  const gold = slot(1, 3);
  let silver = slot(2, 2);
  let bronze = slot(3, 2);
  while (gold.length + silver.length + bronze.length > MAX_STAGE_FIGURES) {
    if (bronze.length > 1) bronze = bronze.slice(0, 1);
    else if (silver.length > 1) silver = silver.slice(0, 1);
    else break;
  }
  const shown = gold.length + silver.length + bronze.length;
  const total = list.filter((s) => s.rank <= 3).length;
  const W = (n: number) => Math.max(1.05, n * 0.95);
  const wg = W(gold.length), ws = silver.length ? W(silver.length) : 0, wb = bronze.length ? W(bronze.length) : 0;
  const gap = 0.12;
  const steps: { list: RoundStanding[]; x: number; w: number; top: number; delay: number; place: number; role: 'winner' | 'short' }[] = [
    { list: gold, x: 0, w: wg, top: 0.95, delay: 0, place: 1, role: 'winner' },
  ];
  if (silver.length) steps.push({ list: silver, x: -(wg / 2 + ws / 2 + gap), w: ws, top: 0.62, delay: 0.25, place: 2, role: 'short' });
  if (bronze.length) steps.push({ list: bronze, x: wg / 2 + wb / 2 + gap, w: wb, top: 0.4, delay: 0.5, place: 3, role: 'short' });
  const platforms: StagePlatform[] = steps.map((s) => ({ x: s.x, top: s.top, width: s.w, depth: 1.0, color: s.place === 1 ? '#f2c94c' : s.place === 2 ? '#c9d1dc' : '#d89b62' }));
  const figures: CelebrationFigure[] = [];
  for (const s of steps) {
    s.list.forEach((st, i) => {
      const x = s.x + (i - (s.list.length - 1) / 2) * 0.95;
      figures.push(figure(sanitizeLook(st.look), { x, z: 0, yaw: -x * 0.08 }, {
        id: st.id, name: st.name, y: s.top, role: s.role, delay: s.delay, place: s.place, scale: s.place === 1 ? 1.08 : 1,
        title: `${s.place === 1 ? '🥇' : s.place === 2 ? '🥈' : '🥉'} ${s.place}${s.place === 1 ? 'st' : s.place === 2 ? 'nd' : 'rd'}`,
        detail: `${st.score} KO`, awards: st.awards ?? [],
      }));
    });
  }
  const half = Math.max(...steps.map((s) => Math.abs(s.x) + s.w / 2)) + 0.45;
  return {
    kind: 'podium', flavor: 'ffa', figures, more: Math.max(0, total - shown),
    stage: { figures, platforms, colors: THEMES.ffa.colors, confetti: THEMES.ffa.confetti, halfWidth: half, top: 0.95 + 1.55, floor: false },
  };
}

/** Aliens vs. Zombies: the winners (the MVP in front), or both sides' best in a draw. */
function teams(r: RoundView): CelebrationPlan | null {
  const t = r.teams!;
  const list = r.standings ?? [];
  const w = t.winner;
  const mk = (stars: RoundStanding[], theme: keyof typeof THEMES, kind: CelebrationKind, flavor: RoundFlavor): CelebrationPlan | null => {
    if (!stars.length) return null;
    const shown = stars.slice(0, MAX_STAGE_FIGURES - 1);
    const spots = arrange(shown.length);
    const figures = shown.map((st, i) => figure(sanitizeLook(st.look), spots[i], {
      id: st.id, name: st.name, role: i === 0 ? 'winner' : 'short', delay: i * 0.12, scale: i === 0 ? 1.12 : 1,
      title: st.awards?.includes('mvp') ? '🏆 MVP' : kind === 'draw' ? (st.team === 'aliens' ? 'Aliens' : 'Zombies') : '',
      detail: `${st.score} KO`, awards: st.awards ?? [],
    }));
    return {
      kind, flavor, figures, more: Math.max(0, stars.length - shown.length),
      stage: { figures, platforms: [], colors: THEMES[theme].colors, confetti: THEMES[theme].confetti, halfWidth: 1.2 + shown.length * 0.32, top: 2.0, floor: true },
    };
  };
  const byTeam = (team: TeamId) => sort(list.filter((s) => s.team === team), (s) => s.score);
  if (w === 'draw') {
    // Neutral: the best of each side (up to two), facing each other.
    const stars = [...byTeam('aliens').slice(0, 2), ...byTeam('zombies').slice(0, 2)];
    const plan = mk(stars, 'draw', 'draw', 'draw');
    if (plan) {
      const a = plan.figures.filter((f) => f.look.species === 'alien'), z = plan.figures.filter((f) => f.look.species === 'zombie');
      a.forEach((f, i) => { f.x = -0.9 - i * 0.9; f.z = i * -0.1; f.yaw = 0.5; f.role = 'short'; f.scale = 1; });
      z.forEach((f, i) => { f.x = 0.9 + i * 0.9; f.z = i * -0.1; f.yaw = -0.5; f.role = 'short'; f.scale = 1; });
      plan.stage.halfWidth = 2.6;
    }
    return plan;
  }
  // The winners: the MVP first, then the best scorers (a team that scored nothing still wins on its tally).
  const mine = byTeam(w);
  const mvp = mine.findIndex((s) => s.awards?.includes('mvp'));
  const ordered = mvp > 0 ? [mine[mvp], ...mine.filter((_, i) => i !== mvp)] : mine;
  return mk(ordered, w === 'aliens' ? 'aliens' : 'zombies', 'team', w === 'aliens' ? 'alien' : 'zombie');
}

/** Infection: the surviving aliens, or the infected with the first zombie and the leading converter in front. */
function infection(r: RoundView): CelebrationPlan | null {
  const inf = r.infection!;
  const awards = new Map<number, AwardId[]>((r.standings ?? []).map((s) => [s.id, s.awards ?? []]));
  const mkFig = (p: InfectionPlayer, spot: { x: number; z: number; yaw: number }, hero: boolean, title: string, detail: string, i: number) =>
    figure(sanitizeLook(p.look), spot, { id: p.id, name: p.name, role: hero ? 'winner' : 'short', delay: i * 0.12, scale: hero ? 1.12 : 1, title, detail, awards: awards.get(p.id) ?? [] });
  if (inf.winner === 'aliens') {
    // Only players who are aliens at the end (never presented as survivors if they were converted).
    const alive = sort(inf.players.filter((p) => p.end === 'aliens' && p.start === 'aliens'), (p) => p.aliveMs);
    if (!alive.length) return null;
    const last = alive.findIndex((p) => (awards.get(p.id) ?? []).includes('last-survivor'));
    const ordered = last > 0 ? [alive[last], ...alive.filter((_, i) => i !== last)] : alive;
    const shown = ordered.slice(0, MAX_STAGE_FIGURES);
    const spots = arrange(shown.length);
    const figures = shown.map((p, i) => mkFig(p, spots[i], i === 0, (awards.get(p.id) ?? []).includes('last-survivor') ? '🛡️ Last Survivor' : 'Survivor', p.conversions ? `${p.conversions} infected` : 'uninfected', i));
    return {
      kind: 'survivors', flavor: 'alien', figures, more: Math.max(0, alive.length - shown.length),
      stage: { figures, platforms: [], colors: THEMES.aliens.colors, confetti: THEMES.aliens.confetti, halfWidth: 1.2 + shown.length * 0.32, top: 2.0, floor: true },
    };
  }
  // Zombie victory: the starting zombie, the leading converter, then other infected players.
  const zombies = inf.players.filter((p) => p.end === 'zombies');
  if (!zombies.length) return null;
  const first = zombies.find((p) => p.start === 'zombies') ?? zombies[0];
  const lead = sort(zombies.filter((p) => p.conversions > 0), (p) => p.conversions)[0];
  const order: InfectionPlayer[] = [first];
  if (lead && lead !== first) order.push(lead);
  for (const p of sort(zombies, (z) => z.conversions)) if (!order.includes(p) && order.length < MAX_STAGE_FIGURES) order.push(p);
  const spots = arrange(order.length);
  const figures = order.map((p, i) => mkFig(p, spots[i], i === 0, p === first ? '🧟 First infected' : p === lead ? 'Top converter' : p.start === 'zombies' ? 'Infected' : `Infected${p.by ? ` by ${p.by}` : ''}`, p.conversions ? `${p.conversions} infected` : '', i));
  return {
    kind: 'infected', flavor: 'zombie', figures, more: Math.max(0, zombies.length - order.length),
    stage: { figures, platforms: [], colors: THEMES.zombies.colors, confetti: THEMES.zombies.confetti, halfWidth: 1.2 + order.length * 0.32, top: 2.0, floor: true },
  };
}

/**
 * The plan for a round's results, or null where there is nothing honest to celebrate: a round that did
 * not run its course (host-ended), a Free-for-All round nobody scored in, or no results.
 */
export function planCelebration(r: RoundView): CelebrationPlan | null {
  if (r.outcome !== 'completed' || (r.state !== 'results' && r.state !== 'returning')) return null;
  if (r.infection) return infection(r);
  if (r.teams) return teams(r);
  return podium(r);
}
