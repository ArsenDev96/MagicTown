import type { TeamId } from '../../shared/modes.ts';

/**
 * Team icons (Phase 3.16): small inline SVGs so a team never relies on colour alone. The alien: a
 * round head with one big eye and two antennae. The zombie: a head with stitches and a crooked grin.
 * Static strings written here (never built from player input), drawn in `currentColor`.
 */
export const TEAM_ICON: Record<TeamId, string> = {
  aliens:
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 6.5 6 2.5M16 6.5l2-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><circle cx="6" cy="2.5" r="1.6" fill="currentColor"/><circle cx="18" cy="2.5" r="1.6" fill="currentColor"/><ellipse cx="12" cy="14" rx="8.5" ry="8" fill="currentColor"/><ellipse cx="12" cy="13" rx="3.6" ry="3.4" fill="#fff"/><circle cx="12.6" cy="13.4" r="1.7" fill="#241338"/><path d="M9 18.6q3 1.6 6 0" stroke="#fff" stroke-width="1.3" stroke-linecap="round" fill="none"/></svg>',
  zombies:
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 11q0-8 8-8t8 8v5q0 5-8 5t-8-5z" fill="currentColor"/><path d="M7 5.5l2 2M9 5l-1.2 3" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/><circle cx="8.6" cy="12" r="2.4" fill="#fff"/><circle cx="15.6" cy="12.6" r="1.7" fill="#fff"/><circle cx="9" cy="12.3" r="1" fill="#1c2a12"/><circle cx="15.4" cy="12.9" r="0.8" fill="#1c2a12"/><path d="M8 17.2l1.6-.8 1.6.9 1.6-.9 1.6.9 1.6-.8" stroke="#fff" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
};

export const TEAM_NAME: Record<TeamId, string> = { aliens: 'Aliens', zombies: 'Zombies' };
/** One member of the team. */
export const TEAM_MEMBER: Record<TeamId, string> = { aliens: 'Alien', zombies: 'Zombie' };

/** A team badge element: icon + optional text, classed `team-badge team-<id>`. */
export function teamBadge(team: TeamId, text: string | null = TEAM_NAME[team]): HTMLElement {
  const b = document.createElement('span');
  b.className = `team-badge team-${team}`;
  b.innerHTML = TEAM_ICON[team];
  if (text) {
    const t = document.createElement('span');
    t.textContent = text;
    b.append(t);
  } else {
    b.setAttribute('role', 'img');
    b.setAttribute('aria-label', TEAM_NAME[team]);
    b.title = TEAM_NAME[team];
  }
  return b;
}

/**
 * Ability icons (Phase 3.16) for the HUD: the Energy Pulse (an orb with rings), the Teleport (a swirl
 * with sparkles), the Zombie Swipe (three cartoon swoosh lines) and the Zombie Stomp (a foot over a
 * ring), plus the axe for Free-for-All. Static strings, drawn in `currentColor`.
 */
export const ABILITY_ICON: Record<'axe' | 'energy-pulse' | 'zombie-swipe' | 'teleport' | 'zombie-stomp', string> = {
  axe: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 21 16 6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M13 4q5-2 8 2-1 5-6 5z" fill="currentColor"/></svg>',
  'energy-pulse': '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="7" cy="12" r="4" fill="currentColor"/><path d="M13 6q4 6 0 12M17 3.5q6 8.5 0 17" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg>',
  teleport: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 12m-1.5 0a1.5 1.5 0 1 0 3 0q0-4-4-4a5 5 0 0 0-5 5q0 7 7.5 7a8 8 0 0 0 8-8q0-9-9-9" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" fill="none"/><path d="M19.5 3.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" fill="currentColor"/></svg>',
  'zombie-swipe': '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7q9-3 16 3M3 12.5q9-3 17 3M5 18q7-2 13 2" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" fill="none"/></svg>',
  'zombie-stomp': '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 3h5v7l4 2q2 1 1 3H7z" fill="currentColor"/><ellipse cx="12" cy="19.5" rx="9.5" ry="2.6" stroke="currentColor" stroke-width="1.8" fill="none"/></svg>',
};
