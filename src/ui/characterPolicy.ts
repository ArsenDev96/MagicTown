import { TEAM_SPECIES } from '../../shared/abilities.ts';
import type { SpeciesId } from '../../shared/cosmetics.ts';
import type { ModeDefinition, TeamId } from '../../shared/modes.ts';

/**
 * Who decides a player's species in a mode, and so what the waiting lobby's character panel offers
 * (Phase 3.16.1). Derived from the mode's rules (shared/modes.ts), never from the mode's name, so a
 * new mode needs no change here.
 *
 * - `choose` (Free-for-All): the player picks Alien or Zombie and customizes that species.
 * - `team` (Aliens vs. Zombies): the team decides the species; changing team shows that species'
 *   saved look (the server keeps one per species).
 * - `assigned` (Infection): the server assigns each player's species when the
 *   round starts, so the player prepares both looks and chooses neither.
 */
export type CharacterPolicy = 'choose' | 'team' | 'assigned';

export function characterPolicy(mode: ModeDefinition): CharacterPolicy {
  if (mode.rules.species === 'player') return 'choose';
  return mode.rules.teams === 'two-teams' || mode.rules.teams === 'survival' ? 'team' : 'assigned';
}

/** The species a member plays in the lobby, if it's known yet (null: assigned by the server later). */
export function lobbySpecies(policy: CharacterPolicy, team: TeamId | null, chosen: SpeciesId): SpeciesId | null {
  if (policy === 'choose') return chosen;
  if (policy === 'team') return team ? TEAM_SPECIES[team] : null;
  return null;
}

/**
 * What still has to be chosen before this player can be ready (null: nothing). The host's Start
 * already needs everyone ready, so the host can't start while anyone's choices are incomplete, and
 * opening the customization screen withdraws Ready until the player is back.
 */
export function selectionProblem(policy: CharacterPolicy, team: TeamId | null, customizing: boolean): string | null {
  if (customizing) return 'Finish customizing first.';
  if (policy === 'team' && !team) return 'Choose a team first.';
  return null;
}

/** Short explanation for the character panel. */
export function policyText(policy: CharacterPolicy): string {
  switch (policy) {
    case 'choose':
      return 'Free-for-All: play either species. Each one keeps its own saved look.';
    case 'team':
      return 'Your team decides your species. Switching teams loads that species’ saved look.';
    case 'assigned':
      return 'Your starting role is picked at random when the round starts: one player begins as the zombie, everyone else as an alien. Prepare both looks.';
  }
}
