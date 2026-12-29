# Survival (Phase 3.19.3; endless since Phase 3.19.8, boss waves since 3.19.9): cooperative zombie combat

> History: Phase 3.19.1 introduced Survival as an energy-cell collection mode; Phase 3.19.2 made it **replace** Infection (the game
> has three modes: Free-for-All, Aliens vs. Zombies, Survival); Phase 3.19.3 replaced the cell objective with combat (this page).

Everyone in the room is an alien. The zombies are computer-controlled (the Phase 3.18.3A bots). Each wave the players **defeat
every zombie** with their normal attacks while the zombies wear the players' health down. The waves never end (Phase 3.19.8):
after wave 5 each one is bigger and its zombies stronger, until every player is down. Play alone or
with up to 16 friends. Nothing here changes Free-for-All or Aliens vs. Zombies: health and damage exist only in Survival.

## Play it locally

```
npm run build
npm start                      # http://localhost:3000/
```

Enter a nickname, **Play**, the **Survival** card, **Create**, **Ready**, **Start**. A lone player can start it. For a quick test
with short waves (development servers only, ignored when `NODE_ENV=production`):

```
SURVIVAL_TUNING='{"intermissionMs":2000,"soloZombies":[2,2,2,2,2]}' npm start
```

## The match

```
Lobby → Countdown (3 s) → Wave 1 → every zombie defeated → Intermission (10 s) → Wave 2 → … → Wave 5 → Wave 6 → … (endless)
                                   every player at 0 HP ──────────────────────────────────────────────→ Game over (results)
```

- **Combat.** The alien primary attack (click / tap, the Energy Pulse: 7.8 m in Survival and Aliens vs. Zombies, stopped by walls; see
  Phase 3.20 in the README) hits a zombie in front of you for 25. A Normal zombie has
  60 HP (three hits; more with more players, see below); Runners and Tanks differ (see Zombie types). A hit zombie flinches (pop, puff sound); a defeated one bursts (green burst,
  stars) and is removed from play and from navigation at once. Each zombie is defeated and scored exactly once (to the attacker).
- **Health.** Players have 100 HP. A Normal zombie's landed swipe takes 15 (Runner 10, Tank 30); each zombie can land at most one
  swipe per its cooldown (1.5 s, Runner 1.2 s, Tank 2.5 s), and after any hit the player is immune for 0.8 s. Nobody is eliminated
  by one hit (seven Normal hits, four Tank hits from full).
- **Elimination.** At 0 HP a player is out for the rest of the wave (stays connected, sees the HUD). At the next intermission the
  survivors recover 30 HP (capped at 100) and the eliminated return with 50 HP, as long as at least one teammate survived. When
  every player is down the match is over (**defeat**). There is no victory: the score is how far you got.
- **Zombies** (Normal) chase at 3.68 m/s (3.2 base +15%, the zombies' Phase 3.20 strength; Runners 5.5, Tanks 2.5), spawn at least 24 m from every player and hunt the players across the whole town (no detection range in Survival);
  a player standing out of reach (higher than 2 m over the ground) makes them switch to a reachable target or gather beneath.
  Since Phase 3.21.2 they surround a player instead of piling onto one spot (places round the player, an outer ring to wait on),
  fan out and cut corners on the way, share themselves among players close together, search where a player vanished, gather each on
  its own spot under a roof, and each zombie has small traits of its own; speeds, health and damage are unchanged. See BOTS.md,
  "Behaviour".
- **At most 24 zombies are in play at once.** A wave that needs more sends replacements as zombies fall.
- **Power-ups** (speed, jump, shield) are on as before; a shield blocks zombie damage for its duration.
- **No snowballs** (Phase 3.21): Survival has no snow piles or supply crates, no snowball count and no throw. The fight is the
  Energy Pulse, the special, power-ups and upgrades. The server refuses a refill or throw in a Survival room (it answers
  `snowball:count` 0). Free-for-All and Aliens vs. Zombies keep snowballs exactly as before (`snowballs` in `shared/modes.ts`).
- **Full Health pickups** (Survival only): a floating, rotating green medical cross with a soft glow. Walking into one restores
  your health to the maximum (green burst, healing chime, "Full Health!"). At most 2 lie in the town at once, only at reachable ground
  spots; a collected one returns after a random 25–40 s. A player at full health walks through it without using it; an
  eliminated player cannot collect it. The server decides each pickup once, so two players reaching it together cannot both
  get it. No new pickups appear once the match has ended; all disappear when the round ends or restarts.
- Late joining is off. A dropped page returns to its place, health and state within 30 s.

## Endless waves (Phase 3.19.8)

Waves 1–5 are exactly as before (the scripted `waveMix`), except that every fifth wave is the Zombie King's with fewer ordinary zombies (see Boss waves). From wave 6 on, with k = wave − 5:

| | per wave | limit | reached at |
|---|---|---|---|
| zombies to defeat (alone) | +3 (18 + 3k: 21, 24, 27 …) | 80 a wave (`maxWaveZombies`) | wave 26 alone, wave 10 for four |
| zombie health | +5% | ×3 | wave 45 |
| swipe damage | +3% (rounded to whole HP) | ×2 | wave 39 |
| chase speed | +1% | ×1.2 (+20%) | wave 25 |

- Every type gets the same factors, so a Runner stays the fastest (6.6 m/s at the cap, just above a sprinting player's 6.5), a Tank
  the toughest (480 HP solo at the cap) and hardest-hitting (60); cooldowns and sizes never change. Later waves keep wave 5's
  proportions (8 : 6 : 4). The multiplayer scaling (+50% zombies and +10% health per extra player) applies on top, as before.
- Never more than 24 zombies in play: a bigger wave queues the rest and sends them as zombies fall. The HUD's 🧟 counts all that
  are left, queued ones included (its tooltip splits "in play" and "still to come").
- Any wave number is safe (the factors and sizes are clamped; a broken tuning can never weaken zombies or give non-finite values).
- **Upgrades** keep coming after every wave. An offer has min(3, upgrades still below their maximum) cards; with every level
  taken (29 with the Energy Pulse, 28 with the Plasma Blaster, 30 with the Arc Blaster, so after wave 28 at the earliest) no cards are offered and the intermission simply runs its 10 s. The intermission's +30 HP
  stays.
- **HUD**: "Wave 7" (no "of 5"); from wave 6 the wave banner adds "Stronger horde: +5% health · +3% damage · +1% speed"; every five
  waves cleared (5, 10, 15 …) a golden milestone banner, the cards' title says it too, and the full fanfare plays.
- **Results**: "Wave N reached" with "Game over" (or "Ended by the host"); tiles for the highest wave, waves completed, zombies
  defeated (everyone), yours, and the time in play (a solo pause left out); your upgrades (each at the level it reached, how many
  picks and how many were chosen for you); and this device's personal bests.
- **Personal bests** are kept in the browser (`localStorage`, key `koreez-town.survival-best.v1`): highest wave, most waves
  completed, most zombies of yours in one match, longest time in play, and the number of matches. Each is its own best; a field this
  match beat is marked "New best!". A match is counted once (a reload into its results adds nothing). No account, server or
  leaderboard; blocked storage only means no bests are kept.

## Wave events (Phase 3.21.10)

From wave 3 on, a wave has a 30% chance of a random twist, the same for everyone in the room. Never on a boss wave (5, 10, 15, …), never on two waves in a
row, and never the same event twice running. The wave's size and its zombies' strength stay as they are.

| Event | What it does |
|---|---|
| 🏃 Runner Rush | 75% Runners, 25% Normal |
| 💪 Tank Invasion | 60% Tanks, 40% Normal |
| 🎲 Mystery Horde | a random mix: Runners 10–50%, Tanks 10–40%, the rest Normal |
| ⚡ Supercharged | every weapon's cooldown is 25% shorter while the wave lasts |
| 📦 Supply Drop | three extra pickups: a Full Health, a Shield and one of the two; what is left goes when the wave ends |
| 🌟 Golden Zombie | one Normal zombie is golden; whoever defeats it is back at full health |

- **When.** The server rolls as a wave begins (`server/survival.ts`), with dice of its own, so ordinary waves are shuffled as before. The event ends with the
  wave, on defeat and when the round is disposed; a rematch starts with no memory of the last match's events.
- **Supercharged** multiplies the cooldown after Quick Pulse and stays within the same limits: never under half of the weapon's own cooldown, never under
  300 ms. With Quick Pulse 3 the two together therefore stop at half (Energy Pulse 325 ms, Plasma Blaster 450 ms, Arc Blaster 700 ms).
- **Supply Drop** uses the Full Health pickups' ground spots, near the players when there are enough free ones (45 m). Its pickups do not count towards the
  usual number of pickups and are not replaced; each is collected once, by one player.
- **Golden Zombie** is one of the wave's own zombies, with a Normal one's health, speed, damage and behaviour, and counts like any other. When a wave has no
  Normal zombie, one of another type gives way to it. The reward is given once, up to the player's own maximum (Vitality included). A player who is down stays
  down.
- **On screen.** The wave's usual banner carries the event's icon, name and one line of text; while it lasts, a small chip with its icon (and its name on wide
  screens) stands next to "Wave N" in the panel.
- **Numbers and texts** are in one file, [`shared/events.ts`](../shared/events.ts). The state is `SurvivalState.event` (`{id, golden?}`), so a page that
  comes back has it at once. `powerup:gone` (`[ids]`) takes away what is left of a Supply Drop; flag 8 in `zombie:hit` marks the golden one's defeat.
- **For tests** (never in production): `SURVIVAL_TUNING='{"events":{"firstWave":1,"plan":{"1":"supply-drop"}}}'` chooses the event of a wave instead of the
  dice (the other rules still hold); `{"events":{"chance":0}}` switches events off.

## Mystery crates (Phase 3.21.11)

From wave 2 on (boss waves included), a purple crate with a glowing question mark appears somewhere in the town now and then. Walk up to it, press **E** (or the
Interact button on a phone) and stay by it for 0.8 s: it opens and gives **one random reward to whoever opened it**. Crates are optional: no wave waits for them.

| Reward | Chance | What it does |
|---|---|---|
| Full Health | 25% | back to your own maximum (Vitality included) |
| Shield | 25% | the Protection Shield power-up, 8 s |
| Double Damage | 15% | every hit twice as strong for 12 s |
| Speed Boost | 15% | +25% speed for 15 s |
| Rapid Fire | 15% | 30% shorter weapon cooldown for 12 s |
| Bonus Upgrade | 5% | one level of a random upgrade you can still take, your weapon's own included |

- **When.** The first one 15–25 s after a wave begins, the next ones 35–50 s after that; at most two wait in a room. None come during intermissions and results.
  All go when the wave or the match ends, a crate that is just being opened too.
- **Where.** On the same open, reachable ground spots as the Full Health pickups (never a roof), at least 6 m from every player, 3 m from every zombie and 6 m from
  every pickup and other crate, and 14–50 m from the nearest player when there is such a spot. The mini-map shows each one; those further away sit on its rim.
- **Opening.** You can be hurt meanwhile. It stops when you walk away, go down or disconnect, and the crate stays for the next try. One player at a time: the others
  read "Being opened". A crate gives its reward once.
- **Never a useless reward.** Full Health at full health, a Shield while one is up, a boost that is already running, Rapid Fire at the cooldown limit and Bonus
  Upgrade with nothing left to take are replaced by another reward, by the same chances. If nothing at all would help, the boost that ends first starts again.
- **Nothing piles up.** Double Damage and Power Surge together stop at the usual limit (×3.2, critical hits included). Speed Boost and the Speed power-up do not add up: the faster
  one counts. Rapid Fire works with Quick Pulse and Supercharged under the same limit (never under half of the weapon's own cooldown). See [WEAPONS.md](WEAPONS.md).
- **Pause and reconnect.** The solo pause stops everything about crates and boosts, and they go on with the time they had. A page that comes back within 30 s finds the
  crates, an opening in progress and the rest of its own boosts. A rematch starts with none.
- **On screen.** The prompt, a card over the open crate, one line in the feed, and a small chip with the time left for each boost next to the power-ups'. No panel of its own.
  On a phone held upright (Phase 3.21.11) the wave panel stands beside the scoreboard button, the boosts are small chips and the health strip is on the joystick's side.
- **Numbers and texts** are in one file, [`shared/crates.ts`](../shared/crates.ts). The page only asks (`crate:open` with the crate's id); the server checks the place, times the
  opening and rolls the reward when it ends. Messages: `crate:spawned`, `crate:opening`, `crate:opened`, `crate:gone`; `world:init` carries `crates` and `boosts`.
- **For tests** (never in production): `SURVIVAL_TUNING='{"crates":{"firstWave":1,"firstMinMs":500,"firstMaxMs":500,"plan":["damage","upgrade"]}}'` brings them sooner and
  names the rewards; `{"crates":{"max":0}}` switches them off.

## Boss waves (Phase 3.19.9)

Every fifth wave (5, 10, 15 …) is a boss wave (every tenth until v0.4.1). The **Zombie King** rises from the
ground with fewer ordinary zombies than the wave would have: 40% of its size, at least 4, so 7 alone in wave 5 (18 otherwise) and
18 for four players; 13 and 32 in wave 10. His escorts keep the wave's types and strength. The wave is cleared only when he and every zombie left are
down. The 24-in-play limit counts him and his summons: he comes first and his escorts queue behind him as usual.

| Zombie King | 1st (wave 5) | 2nd (wave 10) | 3rd (wave 15) | cap |
|---|---|---|---|---|
| health, alone / 2 players / 4 players | 600 / 810 / 1200 | 750 / 1013 / 1500 | 900 / 1215 / 1800 | 1800 / 2430 / 3600 (9th on) |
| swipe (reach 2.3 m, every 2.2 s) / Ground Slam | 25 / 25 | 28 / 28 | 30 / 30 | 50 / 50 (11th on) |
| chase speed | 3.0 m/s | 3.09 | 3.18 | 3.45 (×1.15, 6th on) |

Each later King: +25% health (at most ×3), +10% damage (at most ×2), +3% speed (at most ×1.15). Each extra player adds 35% to his
health, at most ×2 in all (four players and more). He is ×2 a zombie's size and his body is a bigger target (0.75 m more reach for
your hits).

- **Ground Slam.** First 6 s after he rises, then every 9 s, but only when a player is within 7 m of him. He stops, and a red ring
  of 6 m around him fills for 1.8 s while his chip says *Incoming!* (with a ticking sound). Then he leaps and crashes. Anyone inside
  with their feet on the ground takes 25 HP (more from later Kings, as above), less Resistance, unless shielded. Stepping out of the ring or jumping as it lands
  avoids it. He stands still for 0.7 s afterwards.
- **Zombie Summon.** First after 9 s, then every 15 s: 3 Normal zombies (with the wave's strength) climb out 2.5–5.5 m from him,
  never within 4 m of a player. At most 6 of his are alive at once and 24 per King. There is never a summon past the 24-in-play
  limit (he tries again 1.5 s later). Summoned zombies count in the wave's goal and in the 🧟 left.
- **Rage Mode.** Once, when his health falls below 30%: ×1.3 speed and slams and summons 30% sooner. His bar turns red with
  *Enraged!*, a red-orange glow rises around him, and a banner says so.
- **Frost Touch** slows him half as much and for half as long. Power Surge, Recovery (on him and his zombies), Resistance, shields,
  Full Health and all the other upgrades work on him as on any zombie.
- **Presentation.** The banner "👑 Boss wave 5 · The Zombie King rises! · N zombies with him" with how to dodge the slam. A big
  bar under the wave panel shows his name ("Zombie King II", "III" … for later ones), health, a mark at 30%, and chips for the slam
  (seconds / *Incoming!*), his summons (alive/max · seconds) and the rage. He rises out of the ground in a green burst with a
  green aura. When he falls, a golden burst and "👑 The Zombie King has fallen! · Defeated in 0:42" mark it, with how many zombies are
  left; his bar says *Defeated!* until the wave ends. On phones the bar is slimmer and sits below the minimap; on a short screen the chips are hidden and the bar steps aside
  while a banner shows.
- **Looks.** The zombie model at ×2, bald, with a gold crown with green jewels, a dark purple cape with a green edge, and dark
  purple armour with glowing green seams. These are crowd-only items, all vertex-coloured like the zombie types, so he looks the
  same at every distance and preset. He is always drawn, beyond the per-page zombie limit too. No new textures, lights or
  post-processing: two flat rings, a disc and a cylinder, and the existing burst pools.
- **Results.** "👑 Kings defeated d/m" with the fastest kill; the personal-best line adds the Kings defeated.
- **Navigation.** The same navigation as every zombie, with more room asked for at spawn and a push off walls for his big body. In
  the test he reached the player on all 8 cross-town routes (54–131 m) with no stuck episode.

## Zombie types (Phase 3.19.7)

Survival's computer-controlled zombies come in three types. Player-controlled zombies, Free-for-All and Aliens vs. Zombies are
unchanged (their bots carry no type).

| Type | Health | Chase speed | Swipe | Cooldown | Size | Looks and moves |
|---|---|---|---|---|---|---|
| Normal | 60 HP | 3.68 m/s | 15 HP | 1.5 s | ×1 | purple jacket, messy tufts; the wobbly shuffle |
| Runner | 40 HP | 5.5 m/s | 10 HP | 1.2 s | ×0.9 | bright orange hoodie (hood behind the neck), pink mohawk; leans in, quick short steps, pumping arms |
| Tank | 160 HP | 2.5 m/s | 30 HP | 2.5 s | ×1.35 | bald, closed quilted dark-red coat; slow long strides, deep bob and side roll, heavy arms |

Solo waves: **1:** 6 Normal · **2:** 6 Normal, 3 Runners · **3:** 7 Normal, 3 Runners, 2 Tanks · **4:** 7 Normal, 5 Runners, 3 Tanks ·
**5:** 8 Normal, 6 Runners, 4 Tanks (6, 9, 12, 15, 18 as before). With more players the wave grows as before and keeps these
proportions (largest remainders: two players' wave 5 is 12 + 9 + 6, four players' 20 + 15 + 10); every type's health takes the
multiplayer scaling (+10% per extra player). The kinds come into play in a shuffled order, never more than 24 at once; the wave
banner names the Runners and Tanks ("Defeat 12 zombies! · 3 Runners · 2 Tanks").

- **One multiplier.** A type's speed is final: Normal's 3.68 already holds the zombies' +15% strength, which the server does not
  apply again to typed zombies; they wander at the same share of the base wander speed.
- **Everything else as before, per type.** Health, damage and defeats stay server-authoritative; Power Surge (more damage per hit),
  Frost Touch (slows any type by the same share), Recovery (health per defeat, any type), Resistance (cuts each type's swipe:
  13 / 9 / 26 at level 1), shields (block any swipe), Full Health, the solo pause and multiplayer sync all apply to every type. A
  zombie's hit area and the crowd's spacing scale with the body (a Tank is a bigger target and needs more room).
- **Looks.** The same zombie model, rig, materials and animations; a type changes its jacket (two crowd-only jackets, not player
  items), hairstyle, size and gait (`src/character/zombieTypes.ts`). All vertex colours, so the far-detail merge draws the same
  clothes and hair at every distance and preset (no change of clothes at the near/far switch). Geometry is built once per item and
  shared; a pooled character is re-dressed only in the slots that differ.
- **Wire.** Each zombie's `BotWire` carries its kind as an 8th entry (0 Normal, 1 Runner, 2 Tank); `SurvivalState.mix` is the
  wave's [normal, runner, tank].

## Pause (solo, Phase 3.20.1)

Alone in the room, the pause menu pauses the whole match on the server: Escape after playing (or any loss of the captured mouse),
the room chip, the touch pause button, or the customization screen opened from the menu. The zombies stand still and deal no
damage; the wave and intermission timers, Full Health respawns, power-up durations, the special's cooldown and damage immunity all
stop. The world dims behind the menu, which says **⏸ Paused**. **Back to the game** continues from exactly the same state (health,
positions, timers), and no zombie swipe counts for the 0.8 s immunity time after a resume, so nothing lands the instant play
returns. The menu shown before the first click into the game does not pause.

The server decides (`game:pause`, answered with a `PauseReply`; `world:paused` carries the paused player's timers): only the room's
one member, in a Survival round in active play that is not over. Repeats are harmless. With others in the room, in another mode,
during the countdown or on the results the request is refused and Escape only opens the local menu ("Multiplayer: the match keeps
running"). A pause ends when the player resumes, leaves or drops, or the round ends.

How: the world (`server/world.ts`) and the bots (`server/bots.ts`) keep every deadline on their own clock, which stands still while
paused; the director (`server/survival.ts`) keeps the intermission's time left; pickup respawns are timers the pause holds.

## Weapons (Phase 3.21.8)

Each player picks a weapon in the room's lobby: the Energy Pulse (default: 25 damage, 7.8 m, pushes back), the Plasma Blaster (40, 18 m, one target) or
the Arc Blaster (30/20/10, 10 m, jumps between up to three zombies). It can be changed between matches, never during one. Numbers, rules, upgrades and
limitations: [WEAPONS.md](WEAPONS.md).

## Between-wave upgrades (Phases 3.19.6 and 3.21.9)

After every wave but the last, each player is offered **three random upgrade cards** and picks one (click, tap or keys 1–3).
It applies at once. The 10 s intermission is unchanged; when it ends, anyone who has not picked gets a random card from their
own offer ("⏱ Time's up: X chosen for you"). Eliminated players pick too: they return with the next wave and keep their build.
Upgrades last for the match: they survive elimination, revival and a dropped page, and a rematch starts everyone from zero.
Maxed upgrades are never offered. Solo pause freezes the selection timer (and refuses picks while paused); in multiplayer the
menu does not stop it. The picker sits above the HUD and under the pause menu; it releases the captured mouse so the cards can be
clicked and recaptures it after the pick.

| Upgrade | Per level | Max level | Cap (`UPGRADES.limits`) |
|---|---|---|---|
| Vitality | +25 max HP (raises current HP by the same) | 3 | +100 |
| Quick Pulse | −15% attack cooldown (the weapon's own) | 3 | ≥ 50% of base, ≥ 300 ms; server interval ≥ 160 ms |
| Power Surge | +20% attack damage | 3 | ×2 |
| Long Reach | +15% primary attack range | 2 | ×1.3, ≤ 10.5 m (Plasma 23.4 m, Arc 13 m) |
| Fast Feet | +10% movement speed | 3 | ×1.3 |
| Resistance | −15% zombie damage taken | 3 | ≤ 60%, at least 1 damage |
| Regeneration | +1 HP per second | 2 | ≤ 3 HP/s |
| Frost Touch | hit zombies slowed to 70% for 1.5 s (L2: 50% for 2.5 s) | 2 | ≥ 40% speed |
| Recovery | +5 HP per zombie you defeat | 2 | ≤ 15 HP |
| *Energy Pulse:* Force Wave | +25% knockback (Tank keeps its share, King 0) | 3 | ×1.75 |
| *Energy Pulse:* Wide Pulse | +15% cone width | 2 | ×1.3 |
| *Energy Pulse:* Echo Pulse | a second pulse with 40% damage | 1 | no echo of an echo |
| *Plasma Blaster:* Piercing Shot | goes through one more zombie | 2 | +2, never through walls |
| *Plasma Blaster:* Twin Shot | a second bolt with 50% damage | 1 | one |
| *Plasma Blaster:* Critical Charge | +15% chance of double damage | 2 | 30% |
| *Arc Blaster:* Extended Chain | one more different zombie | 2 | +2 |
| *Arc Blaster:* Overload | +25% damage after the first zombie | 3 | ×1.75, each hit ≤ 95% of the one before |
| *Arc Blaster:* Paralysis | hit zombies 20% slower for 1.5 s (L2: 35% for 2 s) | 2 | ≥ 40% speed together with Frost Touch |

One hit is at most 3.2 times the weapon's own damage. A weapon's upgrades are offered only to those who play it, at least one in every offer while any is
left; how they work together is in [WEAPONS.md](WEAPONS.md).

Everything (names, levels, numbers, caps, the stacking rules and the helpers that apply them) is in
[`shared/upgrades.ts`](../shared/upgrades.ts) (`UPGRADES`, `upgradeMods`). Stacking is additive per level and each multiplier is
applied once, on top of the species strengths (long-range aliens, faster zombies). Full Health, the intermission heal and revival
use the upgraded maximum. `SURVIVAL_TUNING` accepts `upgradeCards` (cards
per offer; 12 offers everything) and `startUpgrades` (levels every player starts with, e.g. `{"echo-pulse":1}`) for tests, never in production.

Server authority: `server/world.ts` keeps each player's build by session, rolls the offers when the intermission starts, validates
`upgrade:pick` (`[wave, id]`, answered with a `PickReply`; refusals `not-in-game`, `not-survival`, `no-offer`, `stale`,
`not-offered`, `already-picked`, `paused`, `bad-request`), auto-picks at the intermission's end and applies health, damage,
resistance, attack interval, range, regeneration, Frost (`bots.slow`) and Recovery. `upgrade:state` (`{n, levels, offer}`) goes to
the player after every change and `world:init` carries it, so a reconnected page gets its levels and any open offer. The page
uses the same helpers for its cooldown, reach and walking speed. Upgrades exist only in Survival; other modes refuse picks.

## HUD and results

Top panel: **Wave n** (and "next in N s" during the intermission), **🧟 zombies remaining** (queued ones included), **👽 surviving
teammates / players**, **💥 your defeats**, a wave progress bar. Bottom centre, where the snowball count is in the other modes: your
**health bar** (green, turns red when low; flashes on a hit, glows on a heal) plus a red screen-edge flash when you are hurt. Banners: "Wave n — Defeat X zombies!" (from wave 6 with the
stronger-horde note), "Wave n cleared!", the golden milestone every five waves, "Game over"; "You are down!" while eliminated.
In a boss wave the King's bar sits under the panel (see Boss waves), with his banners: the boss wave, his rage, his fall.
Results: see Endless waves above; the board ranks the zombies each player defeated.

## Balancing: one file

All Survival numbers are in [`shared/survival.ts`](../shared/survival.ts) (`SURVIVAL`); the zombies' movement in
[`shared/bots.ts`](../shared/bots.ts) (`BOT_TUNING`).

| Setting | Value | Meaning |
|---|---|---|
| `waveMix` | [6,0,0] [6,3,0] [7,3,2] [7,5,3] [8,6,4] | solo composition per wave: [normal, runner, tank] (Phase 3.19.7) |
| `soloZombies` | 6, 9, 12, 15, 18 | zombies to defeat per wave, one player (the `waveMix` totals) |
| `zombiesPerExtraPlayer` | 0.5 | each extra player adds half the solo count (2 players 1.5×, 4 players 2.5×) |
| `healthPerExtraPlayer` | 0.1 | each extra player adds 10% zombie health (4 players: 78 HP) |
| `maxWaveZombies` | 80 | cap on a wave's total |
| `endless` | after 5; +3 zombies, +0.05 health, +0.03 damage, +0.01 speed per wave; max ×3 / ×2 / ×1.2 | Phase 3.19.8: the waves after `after` (`zombiesPerWave`, `healthPerWave`, `damagePerWave`, `speedPerWave`, `maxHealthFactor`, `maxDamageFactor`, `maxSpeedFactor`) |
| `boss` | every 5; 40% escorts (at least 4); King 600 HP, 3.0 m/s, swipe 25, ×2; slam 6 m, 25 HP, 1.8 s warning, every 9 s; summon 3 every 15 s (6 alive, 24 per King); rage below 30% | Phase 3.19.9: groups `king`, `scaling`, `slam`, `summon`, `rage` (see Boss waves) |
| `milestoneEvery` | 5 | a milestone banner after every this many waves cleared |
| `maxActive` / `targetVisible` | 24 / 16 | zombies in play at once / drawn per page |
| `events` | from wave 3, chance 0.3 | random wave events; everything else about them in `shared/events.ts` |
| crates | from wave 2, at most 2 | mystery crates; all their numbers are in `shared/crates.ts` |
| `intermissionMs` | 10 000 | pause between waves |
| `zombieClearOfPlayers` | 24 m | spawn distance from every player |
| `playerHealth` | 100 | |
| `zombieTypes` | see Zombie types | per type: `health` (before scaling), `speed` (final), `damage`, `attackCooldownMs`, `scale` |
| `hurtImmunityMs` | 800 | after any hit |
| `primaryDamage` | 25 | the primary attack's damage (there are no snowballs in Survival, Phase 3.21) |
| `intermissionHeal` / `reviveHealth` | 30 / 50 | survivors' recovery (capped) / returning players' health |
| `healthPickups` | 2 | Full Health pickups at once |
| `healthRespawnMinMs` / `MaxMs` | 25 000 / 40 000 | random respawn delay |
| `tickMs`, `refreshMs` | 250, 5 000 | the director's step; full-state repeat |

Wave size = round((solo + 3k) × (1 + 0.5 × (players − 1))), between 1 and 80 (k = waves past wave 5). `endless` merges per field too. `SURVIVAL_TUNING` (JSON, any of these keys, arrays allowed)
overrides them on a non-production server; `zombieTypes` merges per type and field, `boss` per group and field (`{"boss":{"every":2,"king":{"health":300}}}`) (`{"tank":{"health":100}}`), and a `waveMix`
given without `soloZombies` sets the wave sizes too (`"waveMix":[[1,0,0]]`: every wave all Normal, as the older tests use).

## How it is built

```
shared/survival.ts      balancing, zombie types, SurvivalState, HealthMessage, ZombieHitMessage, zombiesForWave / waveKinds / zombieHealthFor
server/survival.ts      SurvivalDirector: endless waves, goals, queue and replacements, defeat, time in play, intermission hook, one timer per match
shared/events.ts        random wave events: when they come, what they do, names and texts (Phase 3.21.10)
shared/crates.ts        mystery crates: when and where they come, how they are opened, rewards, chances and texts (Phase 3.21.11)
src/fx/MysteryCrates.ts the crate: model, idle, rattle, lid and the reward's card (drawings: src/fx/crateArt.ts)
server/boss.ts          BossFight: the King's Ground Slam, Zombie Summon and Rage, on the bots' clock (frozen by the solo pause)
server/bots.ts          BotManager: per-zombie health, damage(), activate() for replacements, Survival hunt mode
server/world.ts         players' health, hurt / immunity / elimination / revive, hitting zombies (the primary attack), Full Health
server/rooms.ts         the room: everyone is an alien, ends the round on defeat (or the host's end), each player's upgrades in the standings
src/net/BotCrowd.ts     zombie hit pop and a short defeat animation before removal
src/ui/SurvivalHud.ts   panel, health bar, hurt flash, banners (milestones, stronger-horde note, boss waves)
src/ui/BossHud.ts       the boss bar: name, health, rage mark, ability chips
src/fx/BossFx.ts        the slam's warning ring, his aura and rage glow, his rise and the slam's leap (bursts: src/fx/SpeciesFx.ts)
src/ui/survivalRecords.ts  personal bests on the device (localStorage)
src/ui/RoundUi.ts       results (Survival: tiles, upgrades taken, bests)
shared/weapons.ts       the three weapons: numbers, attack areas, the lightning's chain (Phase 3.21.8)
shared/upgrades.ts      between-wave upgrades: definitions, caps, offers, modifiers
src/ui/UpgradePicker.ts the three-card picker and the auto-pick note
src/character/zombieTypes.ts  each zombie type's look, size and gait (jackets: src/character/cosmetics/jackets.ts)
src/fx/Collectibles.ts  the Full Health cross (powerup art: src/fx/powerupArt.ts)
```

- **Server-authoritative.** The server decides hits on zombies (reach and facing check against its own positions), zombie damage
  to players, health, elimination, revival, pickups, wave goals and the result. New events: `player:health` (`[id, hp, max, cause,
  by]`, cause `hit` | `heal` | `pickup` | `revive` | `regen` | `upgrade`) and `zombie:hit` (`[id, hp, max, by, byDefeats, defeated, effects?, knock?]`; effects: 1 frozen, 2 paralysed, 4 critical, 8 the Golden Zombie); the Full Health
  pickup reuses `powerup:spawn` / `powerup:taken` with ability `health`. `world:init` carries each player's `hp`.
- **No duplicate defeats.** `damage()` ignores a zombie already at 0 HP or inactive; the defeat is counted, scored and deactivated
  in the same step, so a second hit (two players' attacks in one tick) does nothing.
- **Bounded navigation.** One pool of 24 slots per match, reused across waves (`setPopulation`, `activate`); a defeated zombie
  leaves the pool at once, so the navigation work never exceeds 24 zombies. Ground-relative chase is unchanged.
- **Cleanup**: ending the round, a rematch, closing the room or the last player leaving disposes the director, bots, pickups and
  timers (checked by the tests over repeated matches).

## Tests

| Script | Covers |
|---|---|
| `tools/tests/survival.mjs` | over the wire: health sync, damage, immunity and cooldown, no one-hit elimination, zombie health and single defeat/scoring, replacements under the cap, wave progression (wave 6 after 5: no victory), solo and co-op, elimination, return and recovery, defeat, Full Health (restore, refused at full and when eliminated, never duplicated, respawns, Survival only), reconnect, rematch cleanup. Server command in the file header. |
| `tools/tests/survival-pause.mjs` | over the wire: solo pause and resume, zombies still and harmless while paused, no damage right after resuming, health and state kept, frozen ability, cooldown, intermission and Full Health timers, repeated and malformed requests, refusals (countdown, results, two players, Free-for-All), a dropped page and the round's end ending a pause. Server command in the file header. |
| `tools/tests/upgrades.mjs` | over the wire: upgrade rules and caps, random offers (3 distinct cards, no maxed ones), valid, invalid, duplicate, stale and unoffered picks, auto pick, Vitality/Full Health, Power Surge, Quick Pulse, Long Reach, Resistance, Frost, Regeneration, Recovery, revival and reconnect keeping the build, solo pause freezing the selection, rematch reset, Free-for-All refusal. Server commands in the file header. |
| `tools/tests/weapon-upgrades.mjs`, `weapon-upgrades-ui.mjs` | the weapons' own upgrades: every level, limit and combination, walls, the King, shields, offers, two players, pause, revival, reconnect, rematch; real Chrome: the cards on a desktop and eight landscape phones, and what each upgrade shows in play |
| `tools/tests/events.mjs`, `events-ui.mjs` | wave events: 20,000 matches' worth of dice, the restrictions, all six events, the three weapons' measured paces, two players, pause, reconnect, defeat, rematch; real Chrome: the banner and the chip on a desktop and eight landscape phones, the Golden Zombie near and far. `tools/performance/events.mjs` measures an ordinary wave against each event with 24 zombies |
| `tools/tests/crates.mjs`, `crates-ui.mjs` | mystery crates: chances and replacements, times and places (all reachable), opening and cancelling, one opener, every reward with the three weapons and its limits, pause, reconnect, rematch, defeat, the other modes, events and the King; real Chrome: marker, prompt, opening, reward and chips on a desktop, eight landscape and four upright phones, two players, the look on every preset. `tools/performance/crates.mjs` measures them with 24 zombies |
| `tools/tests/zombie-types.mjs` | the types' numbers, wave composition (solo and multiplayer), health scaling, overrides, hit areas, Resistance / Power Surge per type, the page's looks; headless: the director's typed waves under the cap, each type's speed, Frost, cooldown and damage, navigation through the town (Tanks 48/48 like Normal), a mixed horde's spacing; over the wire: kinds on the wire, speeds, health, damage, Power Surge, Frost, Recovery, Resistance, the solo pause, two players' shared view. Server command in the file header. |
| `tools/tests/zombie-types-ui.mjs` | real Chrome, every preset: each type's clothes colour at 8, 18 and 45 m, no change of clothes at the near/far switch, sizes on screen, gaits (steps per second), line-up screenshots. |
| `tools/tests/upgrades-ui.mjs` | real Chrome, desktop and phone: the cards, timer, mouse/tap/key picks, feedback, modifiers applied, auto-pick note, phone fit, pause freezing the timer. |
| `tools/tests/survival-ui.mjs` | real Chrome: card, room, HUD, health bar, Full Health crosses, fighting zombies through five waves, wave 6, the results after going down |
| `tools/tests/endless.mjs` | endless rules and limits at any wave number, upgrade exhaustion, personal bests; headless waves 1–60 and up to 2^53, 500 waves in a row (time, memory); over the wire: a solo match to the end of the upgrades and past it, a lost match (results, time in play, upgrades) and rematch, two players in step with a reconnect. Server command in the file header. |
| `tools/tests/endless-ui.mjs` | real Chrome: "Wave X", queued zombies left, milestone cards and banner, two- and one-card offers, stronger-horde note, results on desktop and phone, bests across a rematch and a reload |
| `tools/tests/boss.mjs` | the King's numbers and caps, boss waves at any number, the bar's texts, the bests; headless: wave 10's King and escorts, his rise, the slam (warning, wind-up standing still, the ring, a jump), the solo pause freezing his timers, summons (placement, limits, 1 and 4 players at 24 in play), rage, later Kings, his and a Tank's routes across the town; over the wire: a solo boss wave, slam, pause, summons, Frost, rage, his fall, the next King, the results, the rematch, two players in step. Server command in the file header. |
| `tools/tests/boss-ui.mjs` | real Chrome: his look at 10, 22 and 50 m for every preset (no change at the near/far switch, ×2 size); a fight: banner, bar, chips, slam ring, rage, fall, "Zombie King II", desktop / resized and touch phone layouts, the results tile |
| `tools/tests/survival-no-snowballs.mjs` | no snowballs in Survival (Phase 3.21): refill and throw refused over the wire and still working in Free-for-All and Aliens vs. Zombies; real Chrome, desktop and a phone held sideways: no count, supply points, prompt or throw, the help, the Energy Pulse defeating a zombie, the health bar's place. Server command in the file header. |
| `tools/tests/survival-nav.mjs` | slot pool, gathering beneath an out-of-reach player, jump stability, crowd spacing, cost |
| `tools/tests/zombie-ai.mjs` | headless (Phase 3.21.2): a crowd of 24 surrounding a player without overlapping and still attacking, two players sharing the horde, no switching back and forth, eliminated players never hunted, searching a lost player, gathering under a roof (one path each, own spots, staying) and hunting again on the ground, a stuck hunter keeping its player, path extension, back-off of failed searches, unchanged type stats, traits, the wire format, the pause and Frost Touch |
| `tools/performance/zombie-ai.mjs` | the behaviour and cost of two versions of the bots on the same scenarios (`--root` another checkout) |
| `tools/performance/survival.mjs` | FPS, server CPU, network, memory; `--only repeat` plays eight short combat matches and checks cleanup |

## Known limitations

- Positions are client-reported (existing trust model); the server checks reach and facing against them.
- No player-vs-zombie body collision. One boss type (the Zombie King).
- A page draws the 16 nearest zombies: a Golden Zombie further away shows once it comes closer, like any other.
- Mystery crates are not solid: players and zombies walk through them. One that is being opened when the wave ends is lost without a reward.
- With Quick Pulse 3 Rapid Fire takes off little more (the limit is near), and with Supercharged as well nothing: it is then replaced by another reward.
- A Supply Drop has no marker of its own on the mini-map or at the screen's edge; the pickups glow like the usual ones.
- Endless difficulty stops growing at its caps (wave 45 at the latest); after that a long match is held back only by the players.
- Personal bests live in one browser on one device; clearing site data clears them.
- Full Health pickups stay visible on the results screen until the round's world is disposed (no new ones spawn after the end).
- UI verified headless on desktop only.
