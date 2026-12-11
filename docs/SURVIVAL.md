# Survival (Phase 3.19.1): cooperative mode, MVP

> Phase 3.19.2: Survival **replaced** Infection. The game has three modes: Free-for-All, Aliens vs. Zombies and Survival (the third
> card, where Infection used to be). Infection is no longer playable and the server refuses requests for it.

Everyone in the room is an alien. The zombies are computer-controlled (the Phase 3.18.3A bots). Each wave the players collect energy
cells scattered over the ground of the town without being tagged. Five waves, then victory. Play alone or with up to 16 friends.

This is an MVP: it is complete (lobby → countdown → waves → intermissions → results, rematch, reconnect) and meant to be played and
judged, not final. Nothing here changed the other two modes (Free-for-All, Aliens vs. Zombies).

## Play it locally

```
npm run build
npm start                      # http://localhost:3000/  (production-like: the page and the server on one port)
```

Open the page, enter a nickname, **Play**, pick the **Survival** card, **Create**, **Ready**, **Start**. A lone player can start it
(no development settings: `NODE_ENV=production` works too). For friends on the same network use the `LAN:` address `npm start` prints.
For a quick test with short pauses (development servers only, ignored in production):

```
SURVIVAL_TUNING='{"intermissionMs":2000,"stallMs":4000}' npm start
```

Development with hot reload: `npm run dev` as before; Survival needs nothing extra.

## The match

```
Lobby → Countdown (3 s) → Wave 1 → cells collected → Intermission (10 s) → Wave 2 → … → Wave 5 → Victory
                                   every player eliminated ─────────────────────────────→ Defeat
```

| | Wave 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Energy cells to collect | 3 | 4 | 5 | 6 | 7 |
| Zombies at the start | 6 | 9 | 12 | 15 | 18 |

- **Energy cells** are glowing green orbs with a tall beam you can see across the town, on reachable *ground* only (never on roofs,
  benches or inside buildings). Walk into one to collect it. The count is shared: any player's pickup counts for all, each cell once.
  An arrow at the bottom of the screen points to the nearest one.
- **Zombies** wander, drift towards the players, notice them within about 28 m, chase and tag. They are slower than a walking player
  (3.2 m/s against 4.2). A swipe reaches about 1.35 m; a jump above 1 m dodges it.
- **Pressure**: if nobody collects a cell for 25 s, one more zombie joins every 12 s, up to 24. Waiting in one safe place does not work.
- **Elimination**: a tagged player is out until the wave is done. They keep their connection and HUD ("You were tagged. You return
  when the wave is done."), cannot collect cells, and come back at the next intermission as long as a teammate survived.
  When every player is eliminated the match is a **defeat**. Finishing wave 5 is a **victory**.
- **Power-ups** are on (speed, jump, shield only). A shield makes you untouchable for its duration.
- Late joining is off (like Aliens vs. Zombies). A dropped page returns to its place and state within 30 s.

## Balancing: one file

Every number is in [`shared/survival.ts`](../shared/survival.ts) (`SURVIVAL`) and the zombies' own in
[`shared/bots.ts`](../shared/bots.ts) (`BOT_TUNING`).

| Setting | Value | Meaning |
|---|---|---|
| `waves` | 5 | waves in a match |
| `startingZombies` / `zombiesPerWave` | 6 / +3 | zombies in wave *n* = min(24, 6 + 3·(n−1)) |
| `maxActive` | 24 | zombies at once, pressure included (the server's pool size) |
| `targetVisible` | 16 | zombies a page draws at once (the nearest 16) |
| `intermissionMs` | 10 000 | pause between waves; the eliminated return at its start |
| `startingCells` / `cellsPerWave` | 3 / +1 | cells needed in wave *n* |
| `pickupRadius` / `pickupHeight` | 1.7 m / 2.6 m | how close and how high a pickup works |
| `cellSpacing` / `cellClearOfPlayers` | 28 m / 18 m | cells are spread out and away from the players (relaxed if the town has too few spots) |
| `zombieClearOfPlayers` | 24 m | a zombie appears at least this far from every player |
| `stallMs` / `pressureEveryMs` | 25 000 / 12 000 | no progress for this long, then one more zombie per interval |
| `chaseHeight` | 2.0 m | above this over the ground a player is out of reach (see below) |
| `tickMs`, `refreshMs` | 250, 5000 | the director's step; how often the full state is repeated |

`SURVIVAL_TUNING` (a JSON object with any of these keys) overrides them on a non-production server, for tests. It is ignored when
`NODE_ENV=production`.

## How it is built

```
shared/survival.ts      balancing, the state message (SurvivalState), the result, zombiesForWave / cellsForWave
shared/modes.ts         the 'survival' mode (rules.teams: 'survival', players 1–16, no round clock)
server/survival.ts      SurvivalDirector: waves, cells, pressure, defeat/victory, one timer per match
server/bots.ts          BotManager (Phase 3.18.3A) + a slot pool, setPopulation(), the ground-relative chase rule
server/world.ts         the match's world: elimination, revive, the bots, the director's host interface
server/rooms.ts         the room: everyone is an alien, loads the bot modules on demand, ends the round on victory/defeat
server/index.ts         loadSurvival(): the bot modules and navigation tables load when the first Survival game starts
src/fx/SurvivalCells.ts the cells in the town (core, ring, beam, pop)
src/ui/SurvivalHud.ts   the panel, banners, "tagged" line, arrow to the nearest cell
src/net/Multiplayer.ts  `survival:state` and world:init's `survival`; pickups raise the scoreboard
```

- **Server-authoritative.** The director decides waves, cell placement and pickup (by the server's last known position of each
  player), the zombie population, elimination, revival and the result. Pages send nothing about any of it; a page can only show
  the state it is sent. (The server already trusts the positions pages report, as in every mode; see Limitations.)
- **Bots on demand.** The bot code and the 6 MB navigation tables load the first time a Survival game starts (`loadSurvival()`),
  not at server start, so a server nobody plays Survival on never carries them. `DEV_BOTS` and `SOLO_TESTING` are not needed and
  stay development-only; production behaviour for the other modes is unchanged. If loading fails the start is cancelled with an error.
- **One pool of 24 zombie slots per match**, created once; waves reuse the slots (`setPopulation`), so memory stays fixed. Ids are
  `BOT_ID_BASE + slot` (never a player's id); a page removes a zombie when it is told `Inactive` and re-adds it when the slot is reused.
- **State on the wire**: `survival:state` (whole match state, about 120–250 bytes) whenever something a page shows changes, at most
  every 250 ms, plus a repeat every 5 s; the same object rides in `world:init`, so a late or reconnecting page gets the current wave,
  the remaining cells, who is alive and the zombies at once. Pages ignore an older `n`.
- **Cleanup**: ending the round, a rematch, closing the room or the last player leaving disposes the director (its timer), the bots
  (their timer, slots and spatial hash) and the world; the tests check no zombie, cell or timer outlives a match.

## Zombies and height (ground-relative chase)

The town's ground is almost flat (respawn points between 0.03 and 0.18 m). The one-off scan of reachable elevated spots (power-up
points are the hand-checked reachable places): ground spots at 0.03–0.18 m, and raised spots on benches, vehicles, containers and
generators up to 1.85 m, all reachable with the standard 1.4 m jump. Nothing reachable is higher than 2.0 m except by building tops, which
are not reachable on foot.

- A player at or below `chaseHeight` (2.0 m) over the ground **is chased**, jump or not: the target is stable through ordinary
  jumps (tested: repeated 1.4 m jumps never made a zombie let go). A swipe still lands only at 1.0 m or lower, so a well-timed
  jump dodges one.
- A player above 2.0 m, or on a spot with no walkable ground (a roof, a bench top), **cannot be tagged**: the zombies go to the nearest
  walkable ground beneath or beside them and **gather there**, each on its own place on a ring around it (golden-angle spacing), pushing
  apart so they do not pile up (tested: 12 of 16 within 9 m, closest pair 0.67 m, nobody tagged, then tags land once the player
  comes down).
- No rooftop navigation, no climbing, no special classes (deferred).
- Design consequence: standing on a high spot is a defence, but not a win. Cells lie on the ground and pressure keeps growing, so
  camping on a roof only delays the next wave while the horde reaches 24.

## Tests

| Script | Covers | Needs |
|---|---|---|
| `tools/tests/survival-nav.mjs` | slot pool and population, gathering beneath an out-of-reach player, jump stability, crowd spacing, a full horde's cost | nothing (pure Node) |
| `tools/tests/survival.mjs` | over the wire: solo start without dev settings, five waves to victory, defeat, rematch cleanup, two players (shared progress, elevated player, elimination, return, no collecting while out), reconnect without duplicates, room isolation, room cleanup | a server (see the file's header); `--production` runs only the production-safe part |
| `tools/tests/survival-ui.mjs` | in Chrome: the mode card, create form, room, start, HUD panel, banner, arrow, cells drawn, ≤16 zombies drawn, five waves, victory screen | built page + the same server |
| `tools/performance/survival.mjs` | client FPS and frame times, server CPU, network, memory, cleanup over eight matches | built page |

## Performance (Intel i5-7400, AMD HD 5450, Chrome, production build)

Raw results: `docs/performance/results/phase-3.19.1/` (`node tools/performance/survival.mjs --only wave1|horde|repeat`).

| Scenario | Client | Network | Server |
|---|---|---|---|
| Wave 1, lone player, Auto graphics (6 zombies) | 49.7 FPS, p95 33.4 ms, 1088x612 medium | ~2.0 kB/s | 0.27% CPU |
| Horde: 24 zombies gathered under a hovering player, Low | 41.6 FPS, p95 33.4 ms, 960x540 | ~6.8 kB/s | 0.7% CPU |
| 8 complete matches in a row | - | - | RSS 65.9 -> 66.2 MB, heap 14.9 -> 15.5 MB, no rooms or timers left |

Director + bot tick at 24 zombies: 0.146 ms mean, 1.79 ms worst (survival-nav). Client heap about 70 MB. Free Render CPU/memory were not measured; the local numbers suggest large headroom.

## Regression results

tsc (client, server) and production build pass. Passing: survival protocol (solo, 5 waves, victory, defeat, co-op, reconnect, rematch, isolation; also with `--production` on a NODE_ENV=production server, where `/__bots` is 404), survival-nav, bots-nav --quick, survival-ui (28 checks, real Chrome), lobby 185/185, rounds 149/149, team-mode 153/153 (one earlier timing miss on a swipe-effect check, unrelated), infection 199, bots protocol 39, minimap 153. Not rerun: audio, display, mobile, results (known baseline failures).

## Known limitations

- Cells are collected from client-reported positions (existing trust model); teleporting could collect them.
- The alien primary cannot hurt zombies; there is no player-vs-bot body collision.
- No cell markers on the minimap.
- Zombies only react within detection range (28 m); gathering beneath an elevated player works best once they are near (wanderers drift toward players via lure).
- UI verified headless on desktop only; phones, Safari, Firefox untested.

## Next improvements

Tune balance by playing; minimap cell markers; ground-relative height table; a way to damage or slow zombies; difficulty and special zombies later.
