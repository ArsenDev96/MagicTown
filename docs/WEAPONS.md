# Selectable Survival weapons (Phases 3.21.8 and 3.21.9)

In Survival every player picks one of three weapons in the room's lobby. Free-for-All and Aliens vs. Zombies are unchanged. Every number lives in
[shared/weapons.ts](../shared/weapons.ts), used by the server (which decides) and the page (which aims, animates and paces).

## The numbers

| | Energy Pulse (default) | Plasma Blaster | Arc Blaster |
|---|---|---|---|
| Damage | 25 | 40 | 30, then 20, then 10 |
| Range | 7.8 m | 18 m | 10 m, then up to 4 m per jump |
| Cooldown | 0.65 s | 0.9 s | 1.4 s |
| Area | 38° to each side | straight, 0.8 m to each side | 20° to each side |
| Targets | the nearest | the nearest on the line | up to three different zombies |
| Knockback | Runner 1.0, Normal 0.8, Tank 0.3 m | none | none |
| Damage per second, one zombie | 38 | 44 | 21 |
| Damage per second, most | 38 | 44 | 43 (three zombies) |
| Every general upgrade taken | 40 HP, 10.1 m, 0.36 s | 64 HP, 23.4 m, 0.50 s | 48/32/16 HP, 13 m, 0.77 s |
| Every upgrade taken, its own too | 40 HP and a 16 HP echo, 49° | 64 HP (30%: 128) and a 32 HP bolt, three targets each | 48/46/28/22/17 HP, slowed to 65% |
| …damage per second, one zombie | 157 | 252 (average) | 62 |
| …damage per second, most | 157 | 756 (three in a line) | 209 (five zombies) |

The plasma bolt flies at 60 m/s: the damage lands when it arrives (0.3 s at 18 m), and nothing happens if the zombie was defeated meanwhile. The
lightning lands at once. The Zombie King takes the first-target damage of each weapon and is never pushed; his big body is reached a little
sooner (`hitRadius`), and the lightning can jump to and from him.

## General upgrades

All nine cards work with every weapon, from the weapon's own base values:

- **Power Surge** multiplies each hit, all three of the Arc Blaster's included.
- **Quick Pulse** shortens the weapon's own cooldown (never under half of it, as before).
- **Long Reach** lengthens the first shot; its cap is ×1.3 of each weapon's own range (`maxRange`). The 4 m jumps stay 4 m.
- **Frost Touch** freezes every zombie that is hit. **Recovery** heals for every zombie defeated, up to three in one Arc shot.
- **Vitality**, Fast Feet, Resistance and Regeneration do not depend on the weapon.

The Flame Blaster and the other power-ups work as before, whatever the weapon.

**Supercharged** (a random wave event, Phase 3.21.10; see [SURVIVAL.md](SURVIVAL.md)) shortens all three weapons' cooldowns by 25% while its wave lasts, on top of
Quick Pulse and under the same limits:

| | normal | Supercharged | Quick Pulse 3 | both |
|---|---|---|---|---|
| Energy Pulse | 650 ms | 488 ms | 358 ms | 325 ms (limit) |
| Plasma Blaster | 900 ms | 675 ms | 495 ms | 450 ms (limit) |
| Arc Blaster | 1400 ms | 1050 ms | 770 ms | 700 ms (limit) |

Damage, reach, chain and knockback do not change.

**Mystery crates** (Phase 3.21.11; see [SURVIVAL.md](SURVIVAL.md)) can double every hit for 12 s, bolts, echoes and lightning jumps included (with Power Surge and critical hits never over
3.2 times the weapon's own damage), or shorten the cooldown by 30% for 12 s, on top of Quick Pulse and Supercharged and under the same limits:

| | normal | Rapid Fire | + Supercharged | + Quick Pulse 3 |
|---|---|---|---|---|
| Energy Pulse | 650 ms | 455 ms | 341 ms | 325 ms (limit) |
| Plasma Blaster | 900 ms | 630 ms | 472 ms | 450 ms (limit) |
| Arc Blaster | 1400 ms | 980 ms | 735 ms | 700 ms (limit) |

## Each weapon's own upgrades (Phase 3.21.9)

| Weapon | Upgrade | Per level | Max level |
|---|---|---|---|
| Energy Pulse | **Force Wave** | +25% knockback | 3 |
| | **Wide Pulse** | +15% cone width (38° → 44° → 49° to each side) | 2 |
| | **Echo Pulse** | a second pulse 0.25 s later with 40% of the damage | 1 |
| Plasma Blaster | **Piercing Shot** | the bolt goes through one more zombie, full damage to each | 2 |
| | **Twin Shot** | a second bolt 0.11 s later with 50% of the damage | 1 |
| | **Critical Charge** | +15% chance of double damage | 2 |
| Arc Blaster | **Extended Chain** | one more different zombie (the fourth takes 8, the fifth 6) | 2 |
| | **Overload** | +25% damage to every zombie after the first | 3 |
| | **Paralysis** | slows every zombie hit: 20% for 1.5 s, then 35% for 2 s | 2 |

Only the cards of the player's own weapon are offered, and every offer has at least one of them while any is left. Everything is free. The numbers and
all the limits are in [shared/upgrades.ts](../shared/upgrades.ts) (`UPGRADES`, `UPGRADES.limits`).

How they work together:

- **Force Wave** multiplies each type's own push (Runner 1.75 m, Normal 1.4 m, Tank 0.53 m at level 3). The Zombie King is still never moved.
- **Wide Pulse** still hits only the nearest zombie. What only the wider cone reaches must also have a clear line on the server's map.
- **The echo and the second bolt** come from the same place in the same direction, pick their own targets, and bring nothing further. The echo does not push.
- **Piercing** stops at the first wall like any bolt, and each zombie is hit once per bolt.
- **Critical hits** are rolled by the server, once per bolt: a critical bolt is critical for everyone it goes through.
- **Damage falls off along the chain, always.** Overload raises the later hits, but none takes more than 95% of the hit before it. At level 3 an
  ordinary chain is 30, 29, 18 (the plain +75% would make the second hit 35, more than the first).
- **Paralysis and Frost Touch** each keep their own time; together they never slow a zombie below 40% of its speed, nor does either stack with itself.
  The King resists half of the slowdown and half of its time, as for Frost Touch.
- **One hit is never more than 3.2 times** the weapon's own damage for it, whatever comes together (Power Surge, a critical hit, Overload).
- Every defeat is counted, scored and rewarded once (Recovery included), whichever bolt, echo or jump made it.

## Choosing

- The Survival lobby shows three buttons (picture, name, damage, range), the picked weapon's style in a line under them, and the character
  holding it. The players' list shows what everyone brings. Arrow keys move between the buttons.
- `room:weapon` (weapon id, answered) asks the server. It is refused outside Survival (`no-weapons`), while a match is starting or being played
  (`wrong-phase`) and for anything that is not one of the three ids (`bad-settings`). Host status, Ready and other players are not affected.
- The room keeps the choice: through a dropped page, being down, the next match and the return to the lobby. The browser remembers it for the next
  room (`avz.weapon.v1`) and sends it with the handshake. An older page, or one that says nothing, plays the Energy Pulse.

## How a shot is decided

1. The page sends `player:swing` `[count, reach, yaw]`: how far the first solid along the aim is, and the exact aim. The Energy Pulse still sends `[count, reach]`.
2. The server checks the pace (the minimum gap, and the cooldown over several shots so that network jitter is forgiven but speeding is not), and at the
   weapon's impact time picks the targets from its own positions: the area, the height, and the walls.
3. **Walls** are checked twice: the page's measured reach, and the server's own walkable map (a line that crosses more than 3 m of blocked ground on the
   aim, 1 m beside it, is refused). Every jump of the lightning must have a clear line on the server's map.
4. Everyone receives `weapon:shot` `[player, weapon, yaw, reach, zombie ids, flags?]` for the effects (flags: 1 an echo or a second bolt, 2 the bolt goes
   on past the last zombie), and `zombie:hit` for each hit, which also gives the shooter the hit marker (its 7th entry: 1 frozen, 2 paralysed, 4 critical).

## On screen

- Models: `src/character/SurvivalWeapons.ts`, primitives merged into two draw calls each, no textures or lights.
- `src/fx/WeaponFx.ts`: pooled bolts and one shared mesh for all the lightning. Sounds: `plasma` and `arc` recipes in `src/audio/sounds.ts`.
- The reticle turns red with the same test the server uses. Its ticks are tight for the Plasma Blaster and turned 45° for the Arc Blaster.
- The attack button and the ability panel show the weapon's name and picture. Nothing was added to the HUD.
- A weapon's own upgrade card has a coloured rim and a tag with the weapon's picture and name. In play: a fainter ring for the echo, a smaller second bolt,
  a splash at every zombie a bolt goes through, a golden hit marker and burst for a critical hit, yellow sparks for Paralysis. The reticle follows the wider cone.

## Known limitations

- The aim and the first wall come from the page (the existing trust model); the server's own map refuses only clear cheating. A clear shot over ground
  that is not walkable (a wide pond, a row of props) can be refused in rare cases (0.08 % of the clear lines measured).
- The lightning can refuse a jump the eye sees as clear when a prop stands close to the line (under 1 % of the pairs measured).
- The server also accepts a change of weapon on the results screen, but the page only offers it in the lobby.
- Other players see your pulse at its ordinary width and reach, whatever your Wide Pulse and Long Reach say (as Long Reach before); only what you hit counts.
