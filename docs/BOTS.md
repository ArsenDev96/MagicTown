# Zombie bots and town navigation (Phase 3.18.3A)

Foundation for the cooperative Survival mode (all real players are aliens, every zombie is a bot). This phase
builds the bots only. Infection, Aliens vs. Zombies and Free-for-All are unchanged, and no public control starts bots.

## Architecture

- **Server-authoritative.** One `BotManager` (`server/bots.ts`) lives inside each `GameWorld` (one per round). It is created
  only when the world's config asks for bots, it starts and stops with `setPlay()`, and `GameWorld.dispose()` releases it
  (timer, spatial-hash entries). Ending a round, a room going empty and the lobby's cleanup therefore all remove the bots;
  nothing outlives the world.
- **Bots are not players.** They have no socket, no connection slot, no roster entry and no entry in `players`. Ids are
  `BOT_ID_BASE (1,000,000) + n` (`isBotId`), numbering restarts per world. A bot tag goes through the same knockout path as a
  normal tag (`takeOut()`), names the bot id as tagger, and in team modes credits `teamScores.zombies`.
- **Tick.** 10 Hz (`BOT_TUNING.tickMs`). Path planning is round-robin with a budget of 6 searches per tick and a back-off
  after failures; re-targeting scans run every 400 ms per bot.
- **State machine** (`BotState`): Idle, Wander, Pursue, Navigate (following a planned path around obstacles), Tag (swipe, then
  a cooldown), Recover (backs off a blocked spot), Inactive (removed). Every number is in `BOT_TUNING` (`shared/bots.ts`).
- **Targets.** A real player is eligible when taggable (in play, no spawn protection, no shield), at height <= 1.4 m
  (`chaseHeight`) and, in team modes, not on the zombie team. The tag itself needs height <= 1.0 m.
- **Spawning.** Seeded (mulberry32 over the room channel), on walkable cells with >= 1 m clearance, >= 22 m from the
  spawn points, >= 3 m apart.

## Navigation

- `tools/nav-grid.mjs` builds `shared/nav-grid.ts` from the client's own collision world through Playwright (so the server
  never loads the town model). Run it against a running server after any change to the town:
  `node tools/nav-grid.mjs [debug.png]`.
- 0.5 m grid, 432 x 352 cells, 139,967 walkable (about 35,000 m2), stored as a 25 KB base64 bitset. A cell is walkable when
  a 0.45 m circle fits, the ground is not covered by a bench, crate or roof surface, and it is reachable from the spawn
  with steps of at most 0.25 m. Unreachable open cells: 0.
- `server/navigation.ts`: 8-neighbour A* without corner cutting, a wall-clearance penalty, a weighted heuristic (1.3),
  line-of-sight shortening of the path, a shared binary heap and generation-stamped scratch arrays (no allocation, shared by all
  worlds), a cap of 9,000 expansions per search. Mean search about 1.35 ms in open field, worst 11 ms.
- **Separation** uses a 2 m spatial hash; **stuck detection** looks at progress every 1.5 s, then Recover, and relocates to the
  nearest walkable cell after 4 failures.
- Ground only: no rooftops, no climbing, wandering limited to +-85 m from the centre.

## Network

- `bots:state` carries `{n, full?, bots: [id, x, z, yaw, speed, state, swing][]}`. A message carries only bots that changed;
  a full snapshot is sent every 20 ticks (2 s) and inside `world:init` (late joiners, reconnects). The client ignores any
  `n` older than the last it applied, and a full message removes bots it does not list.
- Typical traffic: 4 bots 1.5 KB/s, 16 bots 5 KB/s, 32 bots 9.7 KB/s per client.
- The stream is not held back while the town loads; `world:init` holds the full list.

## Client

`src/net/BotCrowd.ts` draws bots with pooled `PlayerCharacter` zombies (the default zombie look), with no labels, effects or
collision queries. Interpolation is a smoothed lead of `speed * min(age, 0.15)`; ground height comes from the heightfield.
Bots outside the view skip animation; accessories (hair, jacket) are hidden beyond 30 m and restored inside 26 m, which
saves about 5 draw calls per bot. Footsteps and the swipe sound and effect reuse the existing zombie audio and effects.
Bots appear on the mini-map as zombies. There is no second renderer or WebGL context.

## Development configuration

- `SOLO_TESTING=1 DEV_BOTS=<n> node server/index.ts` puts `n` bots (clamped to 48) in every round. `DEV_BOTS` is ignored
  unless `SOLO_TESTING` is on, and there is no UI for it.
- `GET /__bots` (only when `DEV_BOTS > 0`): per-room bot counts, states and update/path/byte counters.
- Page debug API: `koreez.bots()`, `koreez.botStats()`, `koreez.botsApply(msg)`, `koreez.botsClear()`.
- Tests: `tools/tests/bots-nav.mjs` (no server, no browser) and `tools/tests/bots.mjs` (needs `DEV_BOTS=8`, see
  `tools/tests/README.md`). Benchmark: `tools/performance/bots.mjs`.

## Measurements (Intel i5-7400, AMD HD 5450, Chrome, loopback)

Results are in `docs/performance/results/phase-3.18.3a/`.

**Server bots against a playing page (Auto graphics, 40 s)**

| Bots | FPS | p95 frame | Draw calls | Server CPU | Bot tick | A* mean | Bot traffic |
|---|---|---|---|---|---|---|---|
| 0 | 54.2 | 33.3 ms | 104 | 0.35% | - | - | 0 |
| 4 | 50.9 | 33.4 ms | 111 | 0.51% | 0.48 ms | 0.69 ms | 1.5 KB/s |
| 8 | 53.3 | 33.3 ms | 104 | 0.56% | 0.54 ms | 0.29 ms | 2.6 KB/s |
| 16 | 51.1 | 33.4 ms | 145 | 0.50% | 0.51 ms | 0.76 ms | 5.0 KB/s |
| 24 | 51.4 | 33.4 ms | 204 | 1.12% | 0.70 ms | 1.12 ms | 7.3 KB/s |
| 32 | 50.5 | 33.4 ms | 235 | 1.66% | 0.60 ms | 0.62 ms | 9.7 KB/s |

In this run the player stands at spawn and the bots wander the whole town, so only some are in view. At 32 bots Auto
dropped the canvas to 985x554 (the others 1062-1088 wide), so that row's FPS is partly bought with resolution. Frame times
are quantised to 16.7/33.3 ms; "p95 33.4" means a frame occasionally took two refreshes.

**Worst case: every zombie in view (Low graphics, 960x540, 25 s)**

| Zombies | FPS | p95 frame | Draw calls |
|---|---|---|---|
| 0 | 60.0 | 16.8 ms | 103 |
| 4 | 58.8 | 16.8 ms | 175 |
| 8 | 58.4 | 16.8 ms | 247 |
| 16 | 52.4 | 33.4 ms | 391 |
| 24 | 45.4 | 33.4 ms | 535 |
| 32 | 42.1 | 33.4 ms | 669 |

The limit on this GPU is draw calls (about 18 per fully dressed zombie in view, about 13 in far detail: since Phase 3.20.1 far zombies keep their hair and jacket, merged into the body parts they sit on, instead of hiding them), not the
server: the server never exceeded 1.7% of one core, and a bot tick stays below 1 ms.

Node-level simulation (`bots-nav.mjs`): 24 bots, mean tick 0.36 ms, worst 3.3 ms; closest bot pair 1.30 m; bots never
leave the walkable grid.

## Supported population

- **Initial recommendation for Survival: at most 16 bots visible per player at once** (up to about 24 total in a room;
  the server and network handle 32 without effort, the weak GPU is what limits the picture). 16 zombies all in view hold
  about 52 fps on the HD 5450 at Low; 8 hold 58 fps.
- 24 and 32 are experimental (`DEV_BOTS`); 48 is the hard clamp.
- A larger crowd needs draw-call work first (see below), not a faster server.

## Players above 1.4 m (elevated players)

**What the code does.** A player counts as a target only while `y <= chaseHeight (1.4 m)`, and a swipe lands only when `y <= tagHeight (1.0 m)` at
its impact. A bot hunting a player who rises above 1.4 m loses the target (Idle for 0.3 s, then it scans again and finds nobody).
Both heights are absolute `y`; the server has no ground model, and the town's ground is 0 to 0.5 m (95% of walkable cells are at or below 0.16 m,
measured on the 0.5 m grid), so absolute and ground-relative heights differ by at most half a metre.

**Gameplay implications.**
- A player standing on anything higher than 1.4 m (a roof, a tall prop, a ledge they can jump onto) cannot be hunted or tagged. Bots that
  already chased them lose interest and wander off, so for a cooperative Survival round this is an **invulnerability spot**: stand up there
  and the wave can never reach you. Survival would stall (or be won) by camping.
- A normal jump peaks at exactly 1.4 m on flat ground (`jumpHeight`), so on ground at 0 m a jump never drops the target. On the higher ground
  (up to 0.5 m) the apex is 0.16-0.5 m above the cut-off, and a bot briefly loses sight of a jumping player (about 0.3 s above the line
  at 0.16 m of ground); a Super Jump always does. A swipe whose impact falls while the player is higher than 1.0 m misses, so well-timed jumps
  dodge a tag. Both are mild today and may be intended; they need a decision once Survival has real stakes.
- Bots cannot follow onto roofs (no rooftop navigation), and the players cannot hurt bots at all yet (bots are not in `players`), so there is
  no way to dislodge a camper.

**Design options for Survival (none implemented; no rooftop navigation and no change to player movement in this phase).**
1. *Make camping pointless, not impossible.* Give the round an objective that lives on the ground (carry supplies to a drop, hold or reach
   points, repair something) and scale the wave's size with the time spent without progress. A player on a roof then helps nobody and the
   wave keeps growing.
2. *Pressure from below.* While a target is elevated, send the bots to the nearest walkable cell beneath or beside it (`nearestWalkable`,
   already in the navigation module) and let them mill around there instead of losing interest. This is cheap, keeps the threat visible
   and makes a camper's way down dangerous; it needs separation tuned for a dense cluster.
3. *Ground-relative eligibility.* Report or derive the player's height above the ground and compare that (about 2.0 m instead of 1.4 m) so a jump
   never drops the target, while roofs (well above 2 m) still count as out of reach. Needs the ground height on the server; a small coarse
   height table generated like the navigation grid would do.
4. *A reach for elevated players (later, with special zombie classes).* A thrower or spitter class that can hit a player on a roof gives the
   wave an answer without any climbing logic.
5. *Rooftop and ledge navigation* (a second grid layer with climb links). Largest and most fragile: the grid generator already knows which
   surfaces a player reaches by steps of at most 0.25 m, so layers are feasible, but links, falling and pathing between layers are a
   project of their own. Leave it until 1-4 are tried.
6. *Change the map.* Block the unintended high spots with colliders. Fastest, but it alters the town's geometry, which is out of scope.

**Recommendation.** For the first Survival milestone combine 1 and 2 (objective pressure plus bots gathering below the camper), take 3 if
playtests show bots dropping jumping players, and put 4 into the special-class work. Before choosing, measure how many reachable spots are above
1.4 m (a one-off scan of the collision world with the navigation generator's step rule); this phase did not.

## Known limitations

- Ground-only navigation; a player above 1.4 m (on a roof or prop) is ignored, and a bot cannot follow.
- The grid is generated from a static town; regenerate with `tools/nav-grid.mjs` after any town change.
- Wandering is limited to +-85 m from the centre.
- Bot ids restart each world, so a stale snapshot from a previous round heals within 2 s at most.
- No player-versus-bot body collision (bots separate from each other only).
- In team modes a bot tag credits the zombie team.
- Not measured: physical phones, Safari, Firefox, more than one real client against bots.

## Recommendations for Survival

1. Count bots against a visible-crowd budget, not a room total: spawn farther away, keep the nearest 16 dressed and far
   ones simple.
2. Next rendering win: merge the zombie body, hair and jacket into one draw per bot, or use GPU instancing for the far crowd.
3. Spawn waves in groups on staggered ticks; the path budget (6 per tick) already smooths bursts.
4. Add a spawn-near-player rule so late-wave bots do not wander 85 m before finding anyone.
5. Give each wave its own seed so replays are reproducible.

## Survival design decisions (decided in Phase 3.18.3B; nothing here is implemented yet)

These are the agreed starting points for Phase 3.19. They are design decisions, not code.

- **Population.** Start at **16 visible and 24 active zombies per room**. The limits are configuration (`BOT_TUNING`, later per-wave
  data), not constants buried in the simulation; 24-32 visible stays experimental until the draw-call work in "Recommendations" is done.
- **Objectives live on the ground.** Survival's goals (hold a point, collect, escort, survive the timer) are placed where bots can walk,
  so standing on a roof earns nothing. Wave pressure grows when nobody makes progress, so camping loses by itself.
- **Zombies gather beneath elevated players.** A bot whose target is out of reach walks to the nearest walkable cell under them
  (`nearestWalkable`) and waits there, so the camper sees the crowd and has to come down. No rooftop navigation.
- **Elevation is ground-relative.** Replace the absolute 1.4 m cutoff with "height above the ground under the player" (about 2.0 m),
  using a coarse server-side ground-height table built from the same collision world as the navigation grid (the town's ground is
  0-0.5 m, so this is a small table). This removes the dropout where a normal jump (apex 1.4 m) briefly hides a player standing on
  slightly raised ground.
- **Jumping stays a defence.** A swipe whose impact lands while the player is above 1.0 m still misses; a well-timed jump dodges a tag.
  Only the *chase* eligibility changes, not the tag rule.
- **Deferred.** Rooftop and multi-layer navigation, ranged or climbing zombie classes, and other special classes wait until playtests
  show the gathering behaviour is not enough.
- **Still to measure before building on it:** how many reachable spots are above the cutoff (a one-off scan of the collision world).

## Rematch consistency (Phase 3.18.3B)

The reported concern was that bots of the old world could show at the new world's positions before `world:init` is applied. Reading
the code and the socket ordering shows the visible case cannot occur: the server sends `world:init` when a world is created and starts
its bots only when play begins, so on one connection the new `world:init` (which makes the client clear its crowd and its snapshot
counter) always arrives before any new-world `bots:state`. The old world stops streaming when its round ends. The only window where
`bots:state` runs ahead of `world:init` is while the town is still downloading on the first visit (the game messages are held), and
nothing is drawn then. No client change was made; the 2 s full snapshot is the backstop.
