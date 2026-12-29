# Health-based combat and Energy Pulse knockback (Phase 3.21.7)

Free-for-All and Aliens vs. Zombies used to be one-hit games: a tag knocked a player out. They now use health, like Survival. The server
decides every hit, every number lives in [shared/combat.ts](../shared/combat.ts), and the page only shows what the server says.

## The numbers

| | Health | Primary attack | Reach | Knockback |
|---|---|---|---|---|
| Alien (Aliens vs. Zombies) | 100 | 25 | 7.8 m (Energy Pulse) | 0.8 m |
| Zombie (Aliens vs. Zombies) | 150 | 35 | 2 m (Zombie Swipe) | none |
| Free-for-All, either species | 100 | 25 | the species' own reach | none |
| Survival player | 100 (and its upgrades) | 25 | the Energy Pulse | Runner 1.0 m, Normal 0.8 m, Tank 0.3 m, the Zombie King immune |

Survival players can also choose a Plasma Blaster or an Arc Blaster (Phase 3.21.8): [WEAPONS.md](WEAPONS.md).

Movement speeds and cooldowns are unchanged. The other ways to tag take a share of the health, never all of it:

| Source | Damage |
|---|---|
| Snowball | 10 |
| Flame Blaster | 10 per puff |
| Zombie Stomp ring | 20 |

## Rules

- A player is eliminated only when their health reaches 0. Then the earlier rules apply: the respawn countdown, the point for the player
  who defeated them, the team totals, the results. An attack that does not defeat anyone scores nothing.
- A respawn gives full health. A Protection Shield and spawn protection still make a player untaggable: such an attack does no damage and
  pushes nothing.
- **Full Health pickups** (3 in the town, in both PvP modes) restore the taker to their own maximum (100, or 150 for a zombie). A player at
  full health leaves the pickup lying. A taken one comes back 25–40 s later.
- Survival is as before: its player health, upgrades (Vitality, Resistance, Regeneration, Recovery…) and zombie damage are untouched. The base
  values it starts from now come from `shared/combat.ts`.

## Energy Pulse knockback

Only an Energy Pulse that lands pushes. A miss, a hit stopped by a wall, a shielded or protected target and the blow that defeats someone push nothing.
The push is not a stun: no extra damage, and the target keeps moving, aiming and attacking while it happens.

- **Players** (Aliens vs. Zombies, alien pulse on a zombie): positions are reported by each player's own page, so the server sends
  `player:knock` `[id, dx, dz, distance, durationMs]` to everyone. The victim's page moves its own character along that direction with its
  normal collision (it cannot enter a wall, a building or a prop), over 220 ms with an ease-out; everyone else sees the movement in the victim's
  usual position updates. The server will not start another push on the same player until 120 ms after the last one ended, and the page
  never holds more than 1 m of displacement still to travel, so repeated hits cannot pile up.
- **Zombies** (Survival): the server moves the zombie itself, on the navigation grid in steps of 0.1 m, sliding along walls and stopping at them.
  Same duration, same gap, same rule against piling up. The `zombie:hit` message carries the distance for the effect.

## What the player sees

- A compact health bar at the bottom of the screen in every mode (Survival's own bar, reused; in the PvP modes the snowball count moves up
  above it).
- An enemy's health bar over their head for 3.5 s after they were hurt, and while the crosshair is on them (kept 1.2 s after it leaves).
  Nothing permanent: it fades with its time and while the target is behind a wall.
- The hit marker on the crosshair is confirmed by the server (it shows when the server says the attack landed on someone).
- A small squash-and-pop on the one hit, and a puff of dust on a push.

## Testing aids (development only; ignored when `NODE_ENV=production`)

`COMBAT_TUNING` takes JSON that overrides the numbers, e.g. `{"species":{"alien":{"primaryDamage":50}}}`. `{"oneHit":true}` restores the
one-hit game of the earlier phases, which the older suites (`team-mode`, `rounds`, `lobby`, `ffa-species`, `snowballs`…) assume.

| Test | Covers |
|---|---|
| `tools/tests/combat.mjs` | over the wire: health, damage and elimination at 0 in Aliens vs. Zombies and Free-for-All, respawn at full health, Full Health pickups (healing to each species' maximum, left lying at full health), knockback message (0.8 m, 220 ms, none from a zombie), reach, no accumulation, no push on a miss or a wall, shields, Flame, Stomp and snowballs not eliminating in one hit |
| `tools/tests/combat-survival.mjs` | headless: each zombie type's distance, the eased path, 400 random pushes never leaving the walkable ground, no piling up, not stunned; over the wire: the knockback in `zombie:hit` per type |
| `tools/tests/combat-ui.mjs` | real Chrome (desktop, and `--phone` for a phone held sideways): the personal bar in all modes, enemy bars when hit and targeted, the knock on the page's own character against open ground and against an obstacle, Survival's HUD unchanged |
