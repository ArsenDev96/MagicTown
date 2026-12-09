# Browser regression tests

End-to-end tests that drive the real game in headless Google Chrome through `playwright-core`.
They were written during Phases 3.9–3.16 and preserved here, apart from making them portable (no
machine-specific paths) and the harness changes described under "Rooms and quick play",
"Rounds" and "Aliens vs. Zombies" below. No assertion was removed or weakened. They are not part of the app build.

| Script | Covers | Checks | RTX 4060 (Phase 3.9.5 build) | Latest: HD 5450 (Phase 3.15 build; Phase 3.16 where noted) |
|---|---|---|---|---|
| `team-mode.mjs` | Phase 3.16: Aliens vs. Zombies and the species abilities. Mode rules, team selection, auto-assign, balancing, the empty-team start refusal, the species look per team with independent saved looks, primaries (reach, cone, no friendly tag), Teleport and Stomp (limits, cooldowns, refusals), cooldowns over a reconnect, team scoring, round completion, rematch and draw, host transfer, room isolation, refused late joiners, Free-for-All unchanged; protocol (raw clients) and UI (team lobby, ability bar, effects, sounds, scoreboard, equipment priority, team results) | 153 | — (added in Phase 3.16) | **153/153** (Phase 3.16 build: production Low and Medium, dev server Low) |
| `rounds.mjs` | Phase 3.15: timed Free-for-All rounds. Round lengths, host-only settings, synchronized countdown, no scoring before GO or after the end, server timer accuracy, automatic completion, rankings, shared first place, Unlimited, early ending by the host, rematch reset, return to the lobby, reconnecting during the countdown, the round and the results, host transfer mid-round, independent timers in several rooms, no stale events, slow loaders, timer and resource cleanup (in-process); protocol (raw clients) and UI | 149 | — (added in Phase 3.15) | **149/149** (production build and dev server; Phase 3.16 build: production 149/149) |
| `lobby.mjs` | Phases 3.13–3.14 (adapted to 3.15 rounds and 3.16 Aliens vs. Zombies, see below): game modes, room creation and validation, unique codes, joining, invalid codes, capacity, ready sync, host-only actions, minimum players, starting Free-for-All, leaving, back to the lobby, host transfer, empty-room cleanup, reconnection, simultaneous rooms, isolation of state and scores, customization persistence; protocol (raw clients) and UI | 182 | — (added in Phase 3.14) | **180/180** at Phase 3.15 (dev server, and production build with solo testing off); Phase 3.16 build: **182/182** (production, solo testing on) |
| `winter-mode.mjs` | Phase 3.9: Winter Mode UI and persistence, live switching while playing, Classic and Christmas players together | 22 | 22/22 | 22/22 |
| `atmosphere.mjs` | Phases 3.9.3–3.9.4: snowfall, animated glow, Evening Mode, the four looks, exact restoration, 150 rapid switches | 41 | 41/41 | **38/41** (39/41 muted, Phase 3.11) |
| `snowmen.mjs` | Phase 3.9.5: interactive snowmen; real mouse click, multiplayer sync, late joiner, server guards, Winter Mode during a fall, quality presets, resource stability | 30 | 30/30 on Low, Medium and High | **28/30** on Low (Phase 3.15); 27/30 on Medium (29/30 muted, Phase 3.11); one of two Phase 3.14 runs 26/30 (late-joiner timing) |
| `snowballs.mjs` | Phase 3.10: snowball supplies and snowball tag; the arc at every distance, real `E` key and mouse click, hits and scoring, spawn protection, shield, walls, server guards against raw clients, late joiners, Winter Mode mid-flight, reconnect, Flame Blaster / snowball / axe priority, resource stability | 48 | — (added in Phase 3.10) | 48/48 on Medium (production build; Phase 3.16 build: 47/48 in both runs: the "E refills to 5" HUD race, which `57aa285` shows too; see below) |
| `audio.mjs` | Phase 3.11: sound. Start-up and failure without Web Audio, unlock on a gesture, settings (defaults, panels, saving, mute, restore, reload, `M`), music and ambience per look (seamless loops, crossfades, rapid switching, cache, render skipping), footsteps per surface and in Winter Mode, jump and landing, snowball, power-up, knockout and snowman cues (each once, local and positional), panning, attenuation and culling, pause ducking, hidden tab, voice limits and release, no heap growth, reconnect, file cache | 69 | — (added in Phase 3.11) | 69/69 on Medium (production build; Low and High too in Phase 3.11; Phase 3.16 build: 69/69) |
| `species.mjs` | Phase 3.12: species step with two live, draggable previews; per-species options and colours; switching species keeps both looks; costumes; saving, reload and migration of a Phase 3.8 save; multiplayer sync, in-game species change without duplicates, late joiner, reconnect; raw client with an invalid species, alien items on a zombie and a 6-field look; rig detail levels | 34 | — (added in Phase 3.12) | 34/34 (dev server; Phase 3.16 build: 34/34 on production) |
| `movement.mjs` | Wall stop, roof walk and bench landing with Winter Mode on and off (decorations must not change movement) | prints positions | identical in both modes | same in both modes |

**`snowballs.mjs`, "E refills to 5".** This check can fail on a slow GPU: it reads the HUD text
in the same moment the snowball count changes, and the HUD is redrawn a frame later. The
committed Phase 3.15 build shows it too (1 of 6 runs); the Phase 3.16 build showed it in 4 of 7
runs. Details in `MAGIC-TOWN-CHECKPOINT.md`, section 13. The assertion is unchanged.

**Not everything passes.** On the HD 5450 PC six checks fail, the same six since Phase 3.11:
three in `snowmen.mjs` and three in `atmosphere.mjs`. Three (two timing checks and Vite's own ping message) also fail with
sound muted and are suspected hardware or dev-server effects. Three fail only with sound on: two
heap checks (a second music track is cached) and one timing check (sound rendering adds CPU
at page start). The details, with what is confirmed and what is
suspected, are in `MAGIC-TOWN-CHECKPOINT.md`, section 13. `snowmen.mjs`'s late-joiner check
is timing-sensitive as well: the joining page must finish loading in a fresh Chrome before the
knocked-over snowman rebuilds (about 10 s).

Tools used for the visual reviews (not pass/fail tests):

| Script | Does |
|---|---|
| `snowman-sequence.mjs` | Knocks a snowman over and takes screenshots at chosen times (the collapse sequence in `docs/screenshots/phase3/christmas-decorations/`) |
| `montage.mjs` | Puts PNG screenshots side by side, two columns at half size |
| `chrome.mjs` | Shared helper: which Chrome the scripts launch |

`tools/benchmark.mjs` (the route benchmark) predates this folder and works the same way.

## Requirements

- **Node.js 22.18 or newer** and npm (the versions the project needs anyway).
- **Google Chrome** installed normally. `playwright-core` downloads no browser; the scripts use
  Playwright's `chrome` channel, which finds the installed Chrome. To use another Chrome, set
  `CHROME` to its `chrome.exe` before running a script:
  ```powershell
  $env:CHROME = 'C:\Path\To\chrome.exe'
  ```
- **playwright-core 1.65.2**, the version the tests were run with. It's deliberately not in
  `package.json`, so install it without saving from the repository root:
  ```powershell
  npm install --no-save playwright-core@1.65.2
  ```
  `npm install` or `npm ci` removes it again. Repeat the command after either.
- `socket.io-client`, used by `lobby.mjs`, `species.mjs`, `snowmen.mjs` and `snowballs.mjs`, is
  already a project dependency.
- **A GPU.** The scripts start Chrome with `--ignore-gpu-blocklist --use-angle=d3d11`, which
  is right for Windows. On a computer without a usable GPU, Chrome falls back to software
  rendering: the tests still pass, but more slowly.

### Environment variables

| Variable | Set for | Meaning |
|---|---|---|
| `CHROME` | the test script (optional) | full path to `chrome.exe`; default: the installed Google Chrome |
| `PORT` | the production server (`npm start`) | its port; the commands below use 3310 |
| `MAX_POWERUPS` | the server | power-ups in town at once; 46 fills every spot (`snowballs.mjs`, `audio.mjs`) |
| `POWERUP_KINDS` | the server | only these kinds spawn; `shield,flame` for `snowballs.mjs` |
| `SOLO_TESTING` | the server | `1` allows quick play and solo starts. On by default with `npm run dev`, **off with `npm start`**: set it to `1` for every suite except `lobby.mjs`, which works either way |
| `ROOM_CLEANUP_MS` | the server **and** `lobby.mjs` | a room with nobody connected closes after this long (default 60000). Give both the same value, e.g. 4000, or the lobby suite waits a minute for its cleanup check |

Everything else is a command-line argument (URLs, quality, screenshot folder). The scripts
contain no machine-specific paths.

### Weak GPUs

On an AMD Radeon HD 5450 (ANGLE/D3D11) a page never finishes compiling its shaders while other
pages in the same Chrome render (seen with the second or third page, at Phase 3.12.1 too). Every
suite therefore starts **one Chrome per page** (per browser context). Since Phase 3.14 this
includes `species.mjs`, `winter-mode.mjs`, `atmosphere.mjs` and `snowmen.mjs`, whose
`browser.newContext()` now launches its own Chrome; their checks are unchanged. Their timing
checks (fade frame counts, how long a snowman stays down) still assume a fast GPU.

### Rooms and quick play (Phase 3.14)

Since Phase 3.14 a page goes from the welcome screen to the lobby, not into the game. The
suites written before it test the game itself, so they open the page with `?quickplay`:
**Enter Town** then goes straight into a running Free-for-All in room `TESTS`, shared by all
pages of a run, as the one town was before. Their raw Socket.IO clients send `quick: ''` in the
handshake for the same effect (`snowmen.mjs`'s raw client deliberately stays outside any
game). Quick play needs `SOLO_TESTING` on the server: on with `npm run dev`; set
`$env:SOLO_TESTING=1` before `npm start`.

### Rounds (Phase 3.15)

Since Phase 3.15 a started game is a round: every page loads the round's world, then a 3 s
countdown, during which nobody can move or act. Quick play is unaffected: it makes an
Unlimited round that is active at once, so the older suites run exactly as before.

`lobby.mjs` starts rooms through the lobby, so it was adapted, without changing what it checks:

- Its raw clients report `round:loaded` when their world arrives, as a page does.
- After each start it waits for the round to be active (`await H.active()` and the like) before
  checking moves, knockouts or pickups. Before Phase 3.15 these were possible right after the
  start.
- Four places used a **4-minute** round length (`roundSeconds: 240`, and `'240'` in the create
  form). 4 minutes is no longer offered (the lengths are now 1, 3, 5, 10, 15 min and Unlimited),
  so they use **3 minutes** (180). The checks around them test that a valid length is accepted
  and synced; they are otherwise unchanged.

### Aliens vs. Zombies

Phase 3.16 made Aliens vs. Zombies playable, which `lobby.mjs` checked was **not** the case.
Those checks now expect what the spec asks for. Infection is still checked as strictly as
before.

- "Aliens vs. Zombies: coming soon …" became "… playable …". It still checks two teams,
  2–16 players, 5 min and no friendly tagging.
- "Aliens vs. Zombies cannot be created yet" became "can be created", followed by a new check
  that the room is left again. A separate short-lived client (Avery) does this, not the main
  host, so that the host's room states still belong to one room only: section 17's isolation
  check ("every room state a page gets is its own room") stays as strict as before. The team
  rooms themselves are tested by `team-mode.mjs`.
- "The others say Coming soon" was split in two: the Aliens vs. Zombies card offers **Create**,
  and the Infection card still says Coming soon and can't be chosen.
- The availability badges and the mode selector expect Aliens vs. Zombies available and
  Infection disabled.
- The click on a Coming-soon card now uses the Infection card.

So the suite has two more checks (182). Nothing else in it changed.

## Running

The Phase 3.9–3.9.5 suites run against the **dev server** (the snowball suite is below): two of them import TypeScript modules through
Vite. Start it in one terminal and keep it running:

```powershell
npm run dev        # Vite on http://localhost:5173, multiplayer server on 127.0.0.1:3001
```

Then, from the repository root in a second terminal, run **one suite at a time**. They share
the multiplayer server: the snowmen suite knocks snowmen over, and every suite connects
players.

```powershell
node tools/tests/rounds.mjs --shots test-shots/rounds           # [baseUrl] [serverUrl] [--shots DIR]; see below
node tools/tests/lobby.mjs  --shots test-shots/lobby            # [baseUrl] [serverUrl] [--shots DIR]; see below
node tools/tests/team-mode.mjs                                  # [baseUrl] [serverUrl] [--shots DIR]; see below
node tools/tests/movement.mjs                                   # optional: [baseUrl], default http://localhost:5173/
node tools/tests/species.mjs                                    # [baseUrl] [serverUrl]; production (SOLO_TESTING=1): http://localhost:3310/ http://localhost:3310
node tools/tests/winter-mode.mjs http://localhost:5173/ test-shots/winter
node tools/tests/atmosphere.mjs  http://localhost:5173/ test-shots/atmosphere
node tools/tests/snowmen.mjs     http://localhost:5173/ http://127.0.0.1:3001 medium   # or low / high
```

- **Results.** Each suite prints `PASS`/`FAIL` lines and a summary, and exits with code 1 if
  any check failed.
- **Screenshots.** `winter-mode.mjs` and `atmosphere.mjs` also save review screenshots into
  the folder given as the second argument. It's created if needed; `test-shots/` is a
  suggestion, not a tracked folder.
- **Movement.** `movement.mjs` prints positions to compare by eye: the wall stop should match
  exactly in both modes. The roof walk and the bench jump hold keys for wall-clock time, so
  they vary between runs by a few centimetres (roof) and up to about 0.6 m (bench), in either
  mode. On a busy machine the jump can even overshoot the bench. If the modes differ, run it
  again on an idle machine.
- **Duration** on an RTX 4060, including Chrome start-up: movement ≈ 30 s, winter-mode ≈ 30 s,
  atmosphere ≈ 1.5 min, snowmen ≈ 1.5 min. On the HD 5450 PC the lobby suite takes about
  4 min with `ROOM_CLEANUP_MS=4000`.
- **Don't edit source files while a suite runs.** Vite reloads the pages and the run fails.

Screenshot tools:

```powershell
# Snowman 0 seen from a fixed camera ([x, z, camera yaw, pitch, distance]); frames at these ms after the click.
node tools/tests/snowman-sequence.mjs http://localhost:5173/ test-shots/seq 0 "[4.6,-53.6,-0.29,0.14,3.2]" "300,700,1300,2500,6000,10400,11000,12500" high
node tools/tests/montage.mjs test-shots/seq.png test-shots/seq/0-standing.png test-shots/seq/00700.png
```

### Lobby suite

`lobby.mjs` checks the game modes, rooms and lobby (Phases 3.13–3.14) in two parts:

1. **Protocol**, with raw Socket.IO clients: validation of every request, unique codes, joining
   by code (lowercase, dashes), invalid and full rooms, ready sync, host-only actions, minimum
   players, solo starts and quick play (following the server's `SOLO_TESTING`), the start, two
   rooms playing at once, isolation (moves, room states, a knockout and a power-up pickup in one
   room never reach the other; scores stay per room), leaving, ending a game and starting again
   with fresh scores, host transfer on leave and on disconnect (one host only), reconnection in a
   running game with the score kept, and empty-room cleanup.
2. **Interface**, in headless Chrome, one Chrome per page: the welcome screen, the mode cards,
   Create room (validation messages, stepper, round length), Copy, Join with a code (malformed,
   unknown and full rooms), the waiting lobby (host badge, ready pills, read-only settings for
   guests, settings sync), Start, the game (only the room's players, the HUD room chip, the
   pause menu's room actions), a second room in a third Chrome, End game and Leave without a
   reload, Customize from a room, and a reload with nickname, species and look remembered.

```powershell
# dev server (the cleanup check then takes seconds instead of a minute)
$env:ROOM_CLEANUP_MS=4000; npm run dev                                   # terminal 1
$env:ROOM_CLEANUP_MS=4000; node tools/tests/lobby.mjs --shots test-shots/lobby   # terminal 2

# production build (needs no SOLO_TESTING)
npm run build
$env:PORT=3310; $env:ROOM_CLEANUP_MS=4000; npm start                     # terminal 1
$env:ROOM_CLEANUP_MS=4000; node tools/tests/lobby.mjs http://localhost:3310/   # terminal 2
```

`--shots DIR` saves the nine screenshots in `docs/screenshots/phase3/lobby/` (welcome, modes,
create, join, the host's and a guest's view of the lobby, the game, its pause menu, and two
rooms side by side). The suite imports `shared/modes.ts` directly (Node strips its types).

### Rounds suite

`rounds.mjs` checks timed rounds (Phase 3.15) in three parts:

1. **Protocol**, with raw Socket.IO clients. Every production length is started for real (six
   rooms at once) and checked by its exact server timestamps (`endsAt − goAt`), not waited out.
   The rounds that do run to the end use the short test lengths (5, 10, 20 and 40 s). It checks
   host-only settings, End round and Play again; the countdown (same `goAt` for everyone, 3 s,
   GO within 100 ms of it); that moves, swings, pickups, snowballs and snowmen are ignored before
   GO and after the end (including a swing sent 110 ms before the end); the end on time (never
   early); four-player rankings; shared first place; Unlimited; ending early; rematch (new id,
   new world, scores, power-ups and snowmen reset, members, settings and looks kept); return to
   the lobby; reconnecting during the countdown, the round and the results; host transfer
   mid-round without a timer change; two rooms with independent timers and rematches; a stale
   `round:loaded` and a respawn from the previous round; a page that never loads (the countdown
   starts after 10 s); and a room left mid-round closing after `ROOM_CLEANUP_MS`.
2. **Cleanup, in-process.** It imports the server's own `Lobby` and `Round` classes (Node strips
   their types) with fake sockets and very short timings, plays a round, lets everyone drop and
   checks that the closed room leaves no room, round or timer (`lobby.stats()`). It also checks
   that a rematch, a cancelled round and a disposed `Round` leave no timer.
3. **Interface**, in headless Chrome, two pages (Anna, Zed) and two raw clients: the length in
   the create form and the room lobby, the countdown (frozen controls, `W` does nothing, the
   camera turns), the round bar (mode, code, time, score, place, players), the 30 s and 10 s
   warnings, the winner and the leaderboard (host and guest), the round sounds requested, Play
   again, shared first place after **End round now** from the pause menu, Return to lobby, an
   Unlimited round (∞), and Leave clearing every bit of the round's interface.

```powershell
# dev server (SOLO_TESTING is on; the cleanup check takes seconds instead of a minute)
$env:ROOM_CLEANUP_MS=4000; npm run dev                                       # terminal 1
$env:ROOM_CLEANUP_MS=4000; node tools/tests/rounds.mjs --shots test-shots/rounds   # terminal 2

# production build: needs SOLO_TESTING=1 (solo starts and the test lengths)
npm run build
$env:PORT=3310; $env:ROOM_CLEANUP_MS=4000; $env:SOLO_TESTING=1; npm start      # terminal 1
$env:ROOM_CLEANUP_MS=4000; node tools/tests/rounds.mjs http://localhost:3310/  # terminal 2
```

- Without `SOLO_TESTING` the suite stops at once with a message: production lengths are never
  waited out, and the short ones exist only on test servers.
- `--shots DIR` saves the nine screenshots in `docs/screenshots/phase3/rounds/`.
- Duration on the HD 5450 PC: about 3 minutes (2 min 56 s on the production build).

### Team-mode suite

`team-mode.mjs` checks Aliens vs. Zombies and the species abilities (Phase 3.16) in two parts.

**1. Protocol, with raw Socket.IO clients** (the server decides everything):
- the mode's rules: 2–16 players, 5 min, two teams, no friendly tagging, no joining mid-round;
- team selection: newcomers on the smaller team, `room:team` (a team or `auto`), switching
  team, an unknown team refused, no teams in Free-for-All, teams set and removed by a mode
  change;
- host-only **Balance teams**, and the `empty-team` start refusal;
- each member shown with their saved look of the team's species; editing the other species'
  look leaves the team look unchanged;
- which primary and special each player gets, and Free-for-All unchanged (axe, no special,
  five-element `player:ko`, no team fields);
- primaries: reach and cone per ability, team mates never tagged, team totals in `player:ko`
  and `world:init`;
- Teleport: the move, the distance and height limits, the cooldown, refusals answered with
  `ability:ready`; malformed payloads rejected by `parseSpecial`;
- Stomp: opponents within 3.1 m tagged, team mates and players further away not, the cooldown;
- the team, the totals and a running cooldown kept over a reconnect; no specials or
  knockouts after the end;
- a round played to the end (Zombies 3–2), the results with team totals, standings and teams;
- a rematch (teams kept, scores reset), and a draw;
- host transfer mid-round;
- two rooms at once with independent scores, and a late joiner refused with `in-progress`.

**2. Interface, in headless Chrome:** two pages (Anna, an alien; Zed, a zombie) and two raw
clients.
- The team lobby: columns, Join, Auto-assign, the hint and Balance. A player who joins the
  other team is shown as that species, and their own saved look is untouched.
- The round bar with team totals, the ability bar, help lines, labels and markers.
- Energy Pulse and Zombie Swipe: the animation, the held orb, the effects, the sounds, and
  the tag of an opponent.
- Teleport: a destination ahead, inside the town and on the ground; the server-confirmed
  position, the vanish and arrival seen on both pages. During the cooldown the ability bar
  counts down, and `Q` sends nothing and shows a hint.
- Stomp: the bounce, the ring, an opponent tagged and a team mate spared.
- The scoreboard grouped by team.
- Equipment priority: snowballs take the click from the primary and give it back after the last
  throw.
- The team victory: title, boxes, rows, the personal line and the victory cue.
- A rematch ending in a draw: the shared cue for everyone.
- Return to the lobby with the same teams, then Free-for-All again: own looks, the axe, no team
  HUD or marker, `Q` does nothing.
- No page errors.

```powershell
# dev server (SOLO_TESTING is on)
npm run dev                                                   # terminal 1
node tools/tests/team-mode.mjs                                # terminal 2

# production build: needs SOLO_TESTING=1 (the short test round lengths)
npm run build
$env:PORT=3310; $env:SOLO_TESTING=1; npm start                # terminal 1
node tools/tests/team-mode.mjs http://localhost:3310/ --shots docs/screenshots/phase3/team-mode   # terminal 2
```

- The pages run on **Low**; with `--shots` they run on **Medium** and save the ten screenshots
  in `docs/screenshots/phase3/team-mode/`.
- The suite imports `shared/abilities.ts`, `modes.ts`, `rooms.ts`, `rounds.ts` and the protocol
  constants directly (Node strips their types), so its expectations follow the balance values.
- It prints the draw calls, triangles and FPS on the zombie's page during the Stomp.
- Duration on the HD 5450 PC: about 2 minutes on Low (108 s on the dev server); longer with `--shots` (Medium).

### Snowball suite (production build)

`snowballs.mjs` runs against the **production build**. Start the server with power-ups limited
to shields and Flame Blasters, everywhere, so the shield and priority checks can pick one up
straight away:

```powershell
npm run build
$env:PORT=3310; $env:POWERUP_KINDS='shield,flame'; $env:MAX_POWERUPS=46; $env:SOLO_TESTING=1; npm start   # terminal 1
node tools/tests/snowballs.mjs http://localhost:3310/ http://localhost:3310 medium   # or low / high
```

- It should also work against the dev server (`http://localhost:5173/ http://127.0.0.1:3001`)
  started with the same `POWERUP_KINDS` and `MAX_POWERUPS`; that wasn't run for Phase 3.10.
- It starts **one Chrome per page** (see "Weak GPUs" above).
- Duration on the HD 5450 PC: about 3.5 min.

### Audio suite (production build)

`audio.mjs` runs against the **production build** with every power-up spot filled, so each
kind can be picked up at once:

```powershell
npm run build
$env:PORT=3310; $env:MAX_POWERUPS=46; $env:SOLO_TESTING=1; npm start   # terminal 1
node tools/tests/audio.mjs http://localhost:3310/ medium        # terminal 2 (or low / high)
```

- **Pages.** It opens two players, each in its own Chrome, one page with Web Audio removed
  (the game must still play), and a reload. Each run takes about 2.3 min on the HD 5450 PC.
- **What it checks.** It reads the game's audio state through `window.koreez.audio()`: what
  started, its volume, pan and distance, the voice and loop counts, the renders. Headless
  Chrome plays into no device, and that's fine.
- **What it doesn't check.** Whether the sounds and music are pleasant. For a listening
  review, open the game with `?soundboard` (a panel with every effect, track and preset) and
  click the game once.
- **The older suites and sound.** With sound on, `snowmen.mjs` and `atmosphere.mjs` see one more
  cached music track (about 7 MB) in their heap checks (< 8 MB and < 2 MB). Those limits
  predate sound. To compare with the old results, run a temporary copy with sound muted. The
  test browsers start with fresh profiles, so add an init script that sets
  `localStorage['koreez-town.audio']` to
  `{"master":0.8,"sfx":0.75,"music":0.3,"ambience":0.4,"muted":true}` before the page loads.

Supply spots are generated by `tools/snowball-points.mjs` (dev server running):
`node tools/snowball-points.mjs [url] [debugMap.png]` rewrites `shared/snowball-points.ts`.

## Not preserved

The scripts used to test Phases 1–3.8 were temporary and no longer exist; only their results
are recorded in the main README. The tools that did survive are `tools/benchmark.mjs`,
`tools/mp-bots.mjs`, `tools/spawn-points.mjs`, `tools/powerup-points.mjs`,
`tools/snowball-points.mjs` (added in Phase 3.10) and
`tools/texture-optimization/`.
