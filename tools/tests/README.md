# Browser regression tests

End-to-end tests that drive the real game in headless Google Chrome through `playwright-core`.
They were written during Phases 3.9–3.16.4 and preserved here, apart from making them portable (no
machine-specific paths) and the harness changes described under "Rooms and quick play",
"Rounds" and "Aliens vs. Zombies" below. No assertion was removed or weakened. They are not part of the app build.

| Script | Covers | Checks | RTX 4060 (Phase 3.9.5 build) | Latest: HD 5450 (Phase 3.15 build; Phase 3.16 where noted) |
|---|---|---|---|---|
| `display.mjs` | Phases 3.16.3–3.16.4: the mobile display. Open and play: no install tip, guide or banner, no fullscreen offer, message or button outside Settings; the optional metadata still served (viewport, manifest, icon sizes, iOS tags, no service worker). Automatic fullscreen in the Play tap (once, not for an invalid nickname, never again after leaving it or after a refusal, a reload included; none on iPhone, in Home Screen apps or on desktop); the Settings toggle (room and game kept, touch reset, silent refusal); the canvas filling the viewport with buffer and aspect matching; emulated notch safe areas; the HUD and the scoreboard of 8 at eight sizes from 568×270 to portrait; compact landscape results with a full room; the pause menu not reopening over a rematch | 133 | — (added in Phase 3.16.3; rewritten in 3.16.4, 115 → 133) | **133/133** (RTX 4060 PC: dev server, and production with `--shots`) |
| `mobile.mjs` | Phases 3.16.1–3.16.2: the mode-first entry flow (entry, modes, create, join by code with the room's mode, the species per mode, team looks, Ready gating, persistence) and mobile play in Chrome's device emulation (device detection, joystick, camera drag, multi-touch, buttons, contextual interact, cancellation, responsive menus, orientation, HUD, audio unlock, phone and desktop in one room, reconnect, frame-rate independence); desktop controls unchanged | 144 | — (added in Phase 3.16.2) | **144/144** (RTX 4060 PC: dev server, and production with `--shots`) |
| `team-mode.mjs` | Phase 3.16: Aliens vs. Zombies and the species abilities. Mode rules, team selection, auto-assign, balancing, the empty-team start refusal, the species look per team with independent saved looks, primaries (reach, cone, no friendly tag), Teleport and Stomp (limits, cooldowns, refusals), cooldowns over a reconnect, team scoring, round completion, rematch and draw, host transfer, room isolation, refused late joiners, Free-for-All unchanged; protocol (raw clients) and UI (team lobby, ability bar, effects, sounds, scoreboard, equipment priority, team results) | 153 | — (added in Phase 3.16) | **153/153** (v0.5.0 build, with the one-hit rules it needs: see below) |
| `rounds.mjs` | Phase 3.15: timed Free-for-All rounds. Round lengths, host-only settings, synchronized countdown, no scoring before GO or after the end, server timer accuracy, automatic completion, rankings, shared first place, Unlimited, early ending by the host, rematch reset, return to the lobby, reconnecting during the countdown, the round and the results, host transfer mid-round, independent timers in several rooms, no stale events, slow loaders, timer and resource cleanup (in-process); protocol (raw clients) and UI | 149 | — (added in Phase 3.15) | **149/149** (production build and dev server; Phase 3.16 build: production 149/149) |
| `lobby.mjs` | Phases 3.13–3.14 (adapted to 3.15 rounds and 3.16 Aliens vs. Zombies, see below): game modes, room creation and validation, unique codes, joining, invalid codes, capacity, ready sync, host-only actions, minimum players, starting Free-for-All, leaving, back to the lobby, host transfer, empty-room cleanup, reconnection, simultaneous rooms, isolation of state and scores, customization persistence; protocol (raw clients) and UI | 182 | — (added in Phase 3.14) | **180/180** at Phase 3.15 (dev server, and production build with solo testing off); Phase 3.16 build: **182/182** (production, solo testing on) |
| `winter-mode.mjs` | Phase 3.9: Winter Mode UI and persistence, live switching while playing, Classic and Christmas players together | 22 | 22/22 | 22/22 |
| `atmosphere.mjs` | Phases 3.9.3–3.9.4: snowfall, animated glow, Evening Mode, the four looks, exact restoration, 150 rapid switches | 41 | 41/41 | **38/41** (39/41 muted, Phase 3.11) |
| `snowmen.mjs` | Phase 3.9.5: interactive snowmen; real mouse click, multiplayer sync, late joiner, server guards, Winter Mode during a fall, quality presets, resource stability | 30 | 30/30 on Low, Medium and High | **28/30** on Low (Phase 3.15); 27/30 on Medium (29/30 muted, Phase 3.11); one of two Phase 3.14 runs 26/30 (late-joiner timing) |
| `snowballs.mjs` | Phase 3.10: snowball supplies and snowball tag; the arc at every distance, real `E` key and mouse click, hits and scoring, spawn protection, shield, walls, server guards against raw clients, late joiners, Winter Mode mid-flight, reconnect, Flame Blaster / snowball / axe priority, resource stability | 48 | — (added in Phase 3.10) | 48/48 on Medium (production build; Phase 3.16 build: 47/48 in both runs: the "E refills to 5" HUD race, which `57aa285` shows too; see below) |
| `audio.mjs` | Phase 3.11: sound. Start-up and failure without Web Audio, unlock on a gesture, settings (defaults, panels, saving, mute, restore, reload, `M`), music and ambience per look (seamless loops, crossfades, rapid switching, cache, render skipping), footsteps per surface and in Winter Mode, jump and landing, snowball, power-up, knockout and snowman cues (each once, local and positional), panning, attenuation and culling, pause ducking, hidden tab, voice limits and release, no heap growth, reconnect, file cache | 69 | — (added in Phase 3.11) | 69/69 on Medium (production build; Low and High too in Phase 3.11; Phase 3.16 build: 69/69) |
| `species.mjs` | Phase 3.12: species step with two live, draggable previews; per-species options and colours; switching species keeps both looks; costumes; saving, reload and migration of a Phase 3.8 save; multiplayer sync, in-game species change without duplicates, late joiner, reconnect; raw client with an invalid species, alien items on a zombie and a 6-field look; rig detail levels | 34 | — (added in Phase 3.12) | 34/34 (dev server; Phase 3.16 build: 34/34 on production) |
| `ffa-species.mjs` | Phase 3.16.5: species abilities in Free-for-All. Alien and Zombie kits, same-species opponents, species change mid-game, rematch and reconnect keeping the kit, Flame Blaster and snowball restore to the species primary, no axe in the scene, Team mode unchanged; protocol (raw clients) and UI (HUD, an emulated phone with real taps) | all | — | all pass (production, Phase 3.16.6 build) |
| `footsteps.mjs` | Phase 3.16.6: the pure `StepTracker`. Walk and sprint cadence, frame-rate invariance 15–240 fps, stop, air, wall pushing, lag and teleport resets (pure Node, no browser) | all | — | all pass |
| `movement-audio.mjs` | Phase 3.16.6: footstep sound design and behaviour. Spectrum, level against music, species and surface differences, variant spread, in-game and remote steps, distance culling, voice limits (8 bots), volume and mute, air, wall, lag, throttled frame rate, resources, the soundboard Movement section, phone stick | 47 | — | **47/47** |
| `adaptive-quality.mjs` | Phase 3.18.2A: the Auto graphics controller, deterministically (pure Node, no browser or GPU): window measurement and spike filtering; simulated devices with 60 Hz vsync (capable GPU, the audit's HD 5450 cost model, 30 FPS cap, CPU-bound, very weak GPU, borderline device, phones); downgrade order, MSAA only at safe moments, recovery, anti-oscillation, loading and hidden-tab handling; before/after against the Phase 3.18.1 controller (`fixtures/AdaptiveQualityV1.ts`, not asserted). `--json` saves `controller-simulation.json` | 47 | — | **47/47** |
| `adaptive-graphics.mjs` | Phase 3.18.2A: Auto graphics in the real game (own production server; needs `npm run build`), driven by `koreez.autoFeed` so it does not depend on the GPU: start, diagnostics, pressure on the welcome screen (shadows and MSAA off, one renderer recreation), recovery, manual presets unchanged, MSAA kept during an active round and dropped at the next round's loading (never during play or the results), rematch, 30 FPS cap restore, the phone start and caps, look preferences untouched | 36 | — | **36/36** (production build, RTX 4060 PC) |
| `minimap.mjs` | the tactical mini-map (Phase 3.16.7): the pure model; the server's `radar:ping` rules with raw clients (which accepted actions reveal, who gets it, what never does, reconnect, rounds, rooms, fakes); the page (marker positions, hidden opponents, 3-second ping, refresh, team mates, power-ups, full map, controls, Settings, five layouts, round and room lifecycle) | 153 |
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

### Entry flow and mobile (Phases 3.16.1–3.16.2)

No existing check was changed. They still hold for these reasons:
- The welcome without `?quickplay` now shows only the nickname, Play and Settings.
  - `lobby.mjs`'s first check ("its button leads to the game modes") holds as before.
  - Its customization checks use `#lb-customize`, now in the room's **Your character** panel,
    and `#lb-edit`, now labelled **Nickname**.
- `?quickplay` (used by `species.mjs`, `snowballs.mjs`, `snowmen.mjs`, `audio.mjs`,
  `atmosphere.mjs`, `winter-mode.mjs` and `movement.mjs`) keeps the species-first welcome, so
  their species steps are unchanged.
- `lobby.mjs`, `rounds.mjs` and `team-mode.mjs` go through the new entry flow.
  `koreez.chooseSpecies(…, false)` still sets the species before **Play**, as before.
- The desktop controls are unchanged: `E` is still only the refill key, and `C` opens
  customization.

`mobile.mjs` is new. See "Mobile suite" below.

### Immersive display (Phase 3.16.3)

No existing check was changed. They still hold for these reasons:
- The entry card can now show the Home Screen tip on touch pages, below Play and Settings.
  `mobile.mjs`'s entry checks (fits, 44 px targets) still pass with it.
- The results markup gained two wrappers (`display: contents` except on short landscape
  screens). Every script reaches results elements by id, so nothing changed for them.
- RenderContext now sizes the canvas by CSS and skips unchanged sizes. The suites that read
  `koreez.perf()` see the same frame loop.

`display.mjs` is new. See "Display suite" below.

### Seamless mobile browser (Phase 3.16.4)

- **`display.mjs` was rewritten** for the open-and-play flow (115 → 133 checks). Its checks on
  the install tip, the guide, the game-start offer, the refusal message and the fullscreen
  buttons outside Settings tested UI that this phase removed. They are replaced by checks that
  none of it exists, plus checks of automatic fullscreen (in the Play tap, once, silent when
  refused, never again after the player leaves it), the HUD at the heights the browser's bars
  leave, and the scoreboard of 8. Its metadata, viewport, safe-area, rotation and
  compact-results checks are kept as they were.
- **`mobile.mjs` is unchanged.** Its phone page now goes fullscreen with its Play tap, as an
  Android phone would, and its checks still hold.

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

# production build: needs SOLO_TESTING=1 (the short test round lengths) and, on either server, COMBAT_TUNING='{"oneHit":true}'
# (since Phase 3.21.7: the suite scores with single hits, and stops at the first one with a message if the server has the health rules)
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

### Mobile suite (Phases 3.16.1–3.16.2)

`mobile.mjs` checks the mode-first entry flow and mobile play beside desktop play. It uses
**Chrome's device emulation, not a phone.** The emulation provides:
- touch events and a coarse pointer;
- mobile viewports and device pixel ratios;
- `isMobile` layout;
- real multi-touch sequences, sent through the DevTools protocol (`Input.dispatchTouchEvent`):
  Chrome turns them into touch and pointer events as a phone would.

That covers layout, input routing, the protocol and the graphics defaults. It does not cover a
phone's GPU, Safari, safe areas, the on-screen keyboard or real fingers: those need the
[physical-device checklist](#physical-device-checklist) below.

Pages: a phone (390×844 / 844×390 at 3×, also resized to 915×412 and 667×375), a desktop
(1366×768) in the same rooms, a tablet (1180×820 at 2×), and a touchscreen laptop. Chrome's touch
emulation makes every pointer coarse, so the laptop's media queries are set by an init script to
report its fine pointer.

It checks:
1. **Device detection and audio.**
   - Handheld devices are detected by capability, not by the user agent; the desktop gets no
     touch UI.
   - Auto starts on Low on the phone, with the render scale capped at 1.25 on a 3× screen.
   - The audio stays silent until the first tap.
2. **Entry flow.**
   - The welcome is just the entry step: nickname, Play, Settings.
   - Settings opens and closes.
   - The three modes, with Infection Coming soon.
3. **Create and join.**
   - The Create button stays in view in landscape.
   - The desktop joins by code from the AvZ create screen; the room's FFA mode wins, and a
     notice names it.
4. **Free-for-All.**
   - The `choose` policy and the room preview.
   - Species buttons that update the server.
   - Customize un-readies the player.
   - The preview turns by touch drag.
   - Apply returns to the same room, and both species' looks are saved independently.
5. **Aliens vs. Zombies.**
   - Infection's `assigned` policy.
   - The `team` policy: an auto-assigned team decides the species, and switching team switches
     species and loads that species' saved look (and back).
   - The species is locked in team customization.
   - Portrait and landscape team lobbies.
6. **Cross-platform room and touch layout.**
   - Both pages see the same members (same fields, no platform flag) and balanced teams.
   - Ready gating and the start; both play and see each other; only the phone shows touch
     controls.
   - The buttons: at least 44 px, on screen, not overlapping. The HUD stays clear of the buttons
     and the joystick corner and is readable (timer ≥ 16 px).
   - Round time, score and team scores are in the bar.
7. **Joystick.**
   - A dead-zone nudge does nothing.
   - Full forward gives intent length 1. A diagonal gives length 1 too, with the same speed
     (±5 %) and a 45° heading (camera-relative).
   - Releasing stops the player.
   - Sprint toggles with two fingers, is faster, and ends with the stick.
8. **Camera and buttons.**
   - A right-side drag turns the camera, and 2× sensitivity turns about twice as far.
   - A drag that starts on a button doesn't turn it.
   - Three fingers at once: move, turn and jump.
   - `touchcancel` and blur end every touch.
   - Primary attacks; the special shows its cooldown, and the server agrees.
   - The scoreboard toggles. No page scroll or zoom.
9. **Contextual interact.**
   - **Refill snowballs** at a pile, then **Snowballs full**.
   - Primary shows **Throw** with the count and throws.
   - **Knock over snowman**, then it falls and the button goes.
10. **Desktop unchanged.** W, W+D (length 1), Space, Q; `E` does not knock over a snowman; no
    touch controls.
11. **Pause, Settings, orientation, reconnect.**
    - The pause menu fits and its buttons are ≥ 44 px; All settings opens from it; resume.
    - Portrait shows the rotate suggestion while the game runs, and the rotation ends the touch.
    - The portrait HUD fits, and the suggestion can be dismissed.
    - After two rotations: the same room, look and player, and no reload.
    - A dropped connection rejoins the same room, still playing.
12. **Other phones:** 915×412 and 667×375 button layouts; the pause menu at 667×375.
13. **Performance.**
    - DOM writes per second while idle (< 25).
    - FPS, frame time, CPU time, draw calls and triangles from the same spot on both pages.
    - The same metres per second at 4× CPU throttling.
    - A hidden page pauses the audio.
14. **Results on the phone.**
    - Desktop and phone side by side.
    - The host ends the round; the results hide the controls and fit in landscape and portrait
      (≥ 44 px buttons).
    - Back to the same room.
15. **FFA in landscape and the returning player.**
    - The host switches the room to FFA (species buttons appear) and plays a solo round: no
      special button.
    - After a reload: the nickname is kept, the last mode is marked, the AvZ create form is
      restored (10 players, 3 min), and the saved look is back.
16. **Tablet and hybrid.**
    - The tablet shows touch controls and its modes fit.
    - On the laptop: mouse first; a touch switches to touch controls, mouse movement switches
      back; **Always on** and **Off** win.

Finally, no page errors.

```powershell
# dev server (SOLO_TESTING is on: the FFA part starts a round alone)
npm run dev                                                   # terminal 1
node tools/tests/mobile.mjs                                   # terminal 2

# production build: needs SOLO_TESTING=1 (the solo start)
npm run build
$env:PORT=3320; $env:SOLO_TESTING=1; npm start                # terminal 1
node tools/tests/mobile.mjs http://localhost:3320/ --shots docs/screenshots/phase3/mobile   # terminal 2
```

- The pages run on their own Auto graphics (no `?quality`), so the mobile defaults are what is
  tested.
- It prints the GPU, and FPS, frame and CPU times, draw calls and triangles for the phone and
  the desktop. Headless Chrome caps at 60 FPS, so the CPU time and draw calls say more. These
  are not phone frame rates.
- `--shots` saves 19 screenshots (about 3.6 MB) at CSS pixel size.

### Display suite (Phases 3.16.3–3.16.4)

`display.mjs` checks the mobile display:
- open and play: no install tip, guide or banner, no fullscreen offer, message or extra button;
  the manifest and icons still served;
- automatic fullscreen: inside the entry card's Play tap (not with an invalid nickname), once;
  never again after the player leaves it (Ready, Start and Play again ask for nothing); a
  refusal is silent, and stays off after a reload in the same tab; none without the API (iPhone),
  in a Home Screen app or on desktop;
- the Settings toggle: in and out with the room and game kept, touch reset, a silent refusal;
- the landscape viewport (canvas, buffer and aspect, safe areas, rotation, toolbars);
- the HUD at eight sizes from 568×270 to portrait (every touch button on screen, ≥ 44 px and
  under no panel, the context button shown for the measurement) and the scoreboard of 8;
- the compact landscape results.

The harness:
- **Pages:** a phone page (844×390 at 3×, touch, an Android user agent) does most of it. An
  iPhone-like page (an iPhone user agent, and `fullscreenEnabled` forced to false, as iPhone
  Safari has no page fullscreen), two Home Screen app pages (`navigator.standalone`, and
  `display-mode: standalone` through `matchMedia`) and a desktop page do the rest.
- **Safe areas:** Chrome's `Emulation.setSafeAreaInsetsOverride` adds a notch: 47 / 47 / 21 px
  in landscape, 47 / 34 px in portrait. The page sees it through `env()`, and the suite checks
  that it does. If a Chrome lacks the method, the notch checks drop to a zero inset and say so.
- **A full room:** seven Socket.IO lobby clients (no browser) join an Aliens vs. Zombies room of
  8 and ready up, so the results have eight rows. They report their world as loaded, as a page
  does, so the countdown begins.
- **Real input:** taps and fingers are real touches through `Input.dispatchTouchEvent`, so the
  fullscreen requests carry a real user gesture. A refused request is simulated by replacing
  `Element.prototype.requestFullscreen` with one that rejects (a whole page that refuses, from
  an init script, for the automatic request; a temporary stub for the Settings toggle).
- **Measurements:** `koreez.display()` gives the canvas's CSS size, drawing buffer, camera
  aspect, resize count, scroll extents and the display state.

```powershell
# dev server (SOLO_TESTING is on; the game server is on 127.0.0.1:3001)
npm run dev                                                   # terminal 1
node tools/tests/display.mjs                                  # terminal 2

# production build (the lobby clients use the same origin)
npm run build
$env:PORT=3100; $env:SOLO_TESTING=1; npm start                # terminal 1
node tools/tests/display.mjs http://localhost:3100/ --shots docs/screenshots/phase3/mobile   # terminal 2
```

- `--shots` saves 9 screenshots (`12-…` to `17-…`, about 1.4 MB).
- `node tools/make-icons.mjs` regenerates the app icons from the logo (Chrome renders the SVG).

### Physical-device checklist

Emulation can't replace these. Run them on at least one Android phone (Chrome, and Samsung
Internet if available) and one iPhone (Safari) before calling mobile support done. Open the
game at the PC's LAN address (`npm start`, see the main README, "Playing together on a local
network"), with a desktop player in the same room.

| Area | Check |
|---|---|
| Entry | Nickname with the on-screen keyboard: the field stays visible, Enter or Play goes on, nothing zooms |
| Lobby | Portrait and landscape: Ready, Start and Leave always visible; the preview turns by drag while the page still scrolls |
| Joystick | Thumb feel: the dead zone, walking versus running, diagonals, no drift after letting go |
| Camera | Drag sensitivity; no page scroll or pull-to-refresh; the tap on a snowman |
| Buttons | Move, turn and attack at once; jump while running; the special's cooldown readable; Refill and Knock over appear in reach |
| Interruptions | An incoming call or notification, the app switcher, locking the screen: nothing stays pressed, the game and room survive, the audio resumes after a tap |
| Orientation | Rotating during a round: no reload, the same room and character; the portrait suggestion |
| Safe areas | Notch or punch-hole and rounded corners clear of the HUD and buttons, in both landscape directions |
| Fullscreen (3.16.4) | Android: the entry card's **Play** tap goes fullscreen with nothing else to tap; leave with the back gesture, then Create, Ready, Start and Play again don't ask again (not after a reload either); Settings → Fullscreen in and out; the joystick and camera right after each change. iPhone: no fullscreen anywhere, nothing said about it |
| Landscape viewport (3.16.3) | iPhone Safari held sideways: no light strips at the sides, the game behind the notch, the controls clear of it, in both landscape directions; rotating with Safari's bars shown and collapsed |
| No suggestions (3.16.4) | From the link to the game: no install tip, banner or guide, no fullscreen offer or message, in Safari and Chrome. Over HTTPS, Chrome shows no install banner (its menu may still offer Install) |
| Bars showing (3.16.4) | iPhone Safari in landscape with its bars: the joystick, the buttons, the special's cooldown, the round timer and the scoreboard of a full room all in view and comfortable; then with the bars collapsed and expanded again during play |
| Results (3.16.3) | Landscape with the browser's bars: title, team scores and the three buttons visible; the leaderboard scrolls by itself |
| Performance | Auto settles (press `F` on desktop, or tick **FPS counter** in Settings), with no sustained stutter; heat and battery over 10 minutes |
| Cross-platform | A phone and a desktop in one Aliens vs. Zombies round: tags, abilities and scores both ways |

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

## Phase 3.16.5–3.16.6 notes

- `audio.mjs` (72 checks): the intermittent sprint check (a wall-clock window compared against the animation) was replaced by steady-run median step intervals, sprint-flag counters and `stepMix` determinism. 72/72.
- `team-mode.mjs` (153/153): the old Free-for-All axe assertions now expect the species abilities. `snowballs.mjs`: restore checks expect the orb (48/48 on a rerun; one run missed the orb-swap timing, similar to the documented E-refill race, which stays). `mobile.mjs`: Free-for-All asserts the species special and primary buttons.
- Servers: production on 3310 with `MAX_POWERUPS=46 SOLO_TESTING=1`; `snowballs.mjs` on a second server with `POWERUP_KINDS=shield,flame`.
- **Manual audio review:** open the game with `?soundboard`, enter, use the "Movement" section (`<species> walk|sprint · <surface>`, 20 buttons) to compare species, walk against sprint and surfaces without a round.

## Phase 3.16.7 notes (mini-map)

- `node tools/tests/minimap.mjs <production url> [--shots docs/screenshots/phase3/minimap]` (153 checks, about 4 minutes). Needs `SOLO_TESTING=1` and, for a Flame Blaster to pick up and power-ups to collect, `MAX_POWERUPS=46`. `--shots` also saves the representative pictures (and `*-radar.png` close-ups); it hides the pause menu in headless Chrome, which never locks the mouse.
- Timing checks read the page's own clock (`koreez.radar()` ages) and tolerate the map's 12 Hz redraw (0.22 s); nothing relies on wall-clock windows against server time.
- `ffa-species.mjs`: one run failed "Zed tags Anna with the Swipe: knocked out" and passed 72/72 on the rerun (46 random power-ups on that server: a shield on the way is the probable cause). Not changed, not hidden.
- Regression runs for this phase: team-mode 153/153, rounds 149/149, species 34/34, mobile 144/144, ffa-species 72/72 (rerun), minimap 153/153.
- **Manual review:** `?quickplay` with another browser (or `node tools/mp-bots.mjs`) on the same room: attack from a distance and watch a red marker appear where the attack happened, stay put and fade over 3 seconds; press `N` for the full map; Settings → Mini-map to hide it or choose another key; try a phone in both orientations.

## Phase 3.17 notes (Infection)

> **Removed in Phase 3.19.2.** Survival replaced Infection; `infection.mjs`, `infection-ui.mjs` and `infection-perf.mjs` were
> deleted with it (they remain in the Git history). The notes below are kept as history.

- `node tools/tests/infection.mjs <production url> <server url> --shield <url of a server with all power-ups> [--shots docs/screenshots/phase3/infection] [--protocol-only]` (179 checks, about 9 minutes with the rendered part; `--protocol-only` needs no browser and takes about 4). Needs `SOLO_TESTING=1` (short round lengths and solo starts) and **`RESERVATION_MS=2500`** (a short reconnect window; the default is 30 s) on both servers. The main server runs with `MAX_POWERUPS=0` so that no random power-up changes an assertion (deterministic fixtures); the `--shield` server runs `MAX_POWERUPS=46` (every kind) for the shield and equipment checks.
- Protocol part (sections 0–13, raw Socket.IO clients): mode registration, 3–16 players, finite durations only, exactly one server-chosen first zombie and that it is skipped on a rematch, conversion (once only, look, kit, counts), no friendly tagging, aliens knock zombies out and zombies respawn as zombies, radar pings after a team change, zombie win, alien win by the timer, the deadline ordering, host-ended and aborted rounds, reconnecting inside and after the window (a converted player returns as a zombie), the first zombie leaving for good, rematch with clean state, isolated rooms, shield and equipment restoration.
- Rendered part (`infection-ui.mjs`, loaded by the same file): the mode card (no "Coming soon"), room creation (no Unlimited), the waiting lobby (random role, both looks), the countdown announcements, the HUD and counts, a remote conversion and the local one (look, kit, touch icons, feed, mini-map relations), a phone in landscape, results on desktop and phone, Play Again. The 40 s test length is chosen in the room's settings (the creation form never offers test lengths).
- `tools/tests/infection-perf.mjs <production url> <server pid> [--bots 15]`: measurements, not assertions (server CPU, messages per second, conversion time, client frame time, audio voices, accumulation across rounds).
- Updated for the new mode: `lobby.mjs`, `mobile.mjs` and `team-mode.mjs` no longer expect Infection to be "Coming soon".
- Two test bugs found while writing the suite: an Energy Pulse from the survivor was knocking out the zombie that had been placed beside him (the zombie's swing was then refused); and the room-creation form was asked for a test length it does not offer.
- Regression runs for this phase (production build): infection 179/179, species 34/34, team-mode 153/153, rounds 149/149, lobby 185/185, ffa-species 72/72, minimap 153/153, mobile 144/144, audio 72/72. First-pass failures were setup errors, not regressions: rounds and lobby run against a server without power-ups; one obsolete lobby assertion; one minimap Flame Blaster step failed once and passed on rerun (cause not pinned down). The snowball timing issue and the `snowmen`/`atmosphere` failures are unchanged and were not re-run.
- Servers used: production on 3311 (`SOLO_TESTING=1 MAX_POWERUPS=0 RESERVATION_MS=2500`), production on 3310 (`SOLO_TESTING=1 MAX_POWERUPS=46`), dev socket servers on 3320 (no power-ups) and 3321 (46) for the protocol-only runs.
- **Manual review:** two or three browsers (or `node tools/mp-bots.mjs`) in an Infection room (Play → Infection → Create room, minimum 3 players): see the announcement, tag a survivor with Swipe, watch the green burst, the HUD counts and the touch icons change; let the timer run out for "ALIENS SURVIVED!".

## Phase 3.18 — results and awards

- `node tools/tests/results.mjs <production url> <server url> [--shield <url of a server with all power-ups>] [--shots docs/screenshots/phase3/victory] [--pure] [--protocol-only]` (115 checks, about 6 minutes). Needs `SOLO_TESTING=1` and `RESERVATION_MS=2500`; the main server runs with `MAX_POWERUPS=0` (deterministic: no random pickup changes a statistic) and the `--shield` server with `MAX_POWERUPS=46`.
  - Pure (no browser, no server): award rules (minimums, ties, no zero values, three per player, Last Survivor, host-ended gets none) and the celebration plans (podium with ties and fewer than three players, team and Infection casts, caps).
  - Protocol (raw clients): validated distance and areas, cheat steps credit nothing, pickups, teleports, shield blocks, the awards a round produces, host-ended rounds, two isolated rooms, a rematch starts with clean statistics.
  - Rendered part (`results-ui.mjs`, loaded by the same file): the FFA podium, awards revealed once in order, skipping, the phone in landscape and portrait, reduced motion, re-render and reconnect without replaying the sound, alien/zombie/draw team results, both Infection outcomes, a host-ended round, and four rematches in a row checking that geometries, textures and programs do not grow and that closing the stage leaves no figures or particles.
- Changed assertions (not weakened): in `rounds.mjs` and `team-mode.mjs` three checks used a round **ended by the host** and expected a shared-win / victory fanfare and confetti. Phase 3.18 says a host-ended round must not get a victory presentation, so they now assert the opposite (only the end sound, no confetti); the live victory and draw cases are covered by `results.mjs`.
- Bugs found by the new suite and fixed: the stage kept its last confetti in the bounded pool after closing; test setup mistakes (a wrong rematch event name, a draw round too short for two knockouts, a variable used inside `waitForFunction`).
- Regression runs for this phase (production build): results 115/115, infection 191/191, team-mode 153/153 (after the three updated checks), rounds 149/149, mobile 144/144, audio 72/72, species 34/34. `tsc` (client and server) and the production build are clean. First-pass failures were: the three obsolete host-ended assertions above, and the audio suite run against a server without power-ups (it needs `MAX_POWERUPS=46`; 72/72 on the right server). Not re-run: lobby, ffa-species and minimap (unaffected by this phase), and the previously documented snowball timing issue and `snowmen`/`atmosphere` failures, which are unchanged.
- **Manual review:** play a Free-for-All round with 2+ browsers (`node tools/mp-bots.mjs` helps) and let the timer run out: podium, confetti, award chimes, then the details; try Skip, Esc, reduced motion (OS setting), a phone in both orientations, an Aliens vs. Zombies round and an Infection round of each outcome, and End round from the pause menu (no celebration).

## Bots (Phase 3.18.3A)

- `node --disable-warning=ExperimentalWarning tools/tests/bots-nav.mjs [--quick]`: navigation grid, A*, spawning,
  wandering, separation, pursuit and tagging, going around a wall, recovery, cleanup. No server or browser needed.
- `tools/tests/bots.mjs <url> [--protocol-only] [--shots DIR] [--plain <normalServerUrl>]`: needs
  `PORT=3350 SOLO_TESTING=1 DEV_BOTS=8 MAX_POWERUPS=0 RESERVATION_MS=2500 ROOM_CLEANUP_MS=4000 node server/index.ts`.
  `--plain` points at a second server started without `DEV_BOTS` to check that it sends no bots.
- `tools/tests/bots-multi.mjs <url>`: two real Chrome pages and a raw host in one room with the server's bots (start the server with
  `DEV_BOTS=20`): same bots and places on both pages, smooth walking, reload and late join without duplicates, bots gone after the round ends.

## Survival (Phase 3.19.1)

- `node tools/tests/survival.mjs <url> [--production]` protocol suite (any server; use SURVIVAL_TUNING to shorten waits in non-production).
- `node tools/tests/survival-nav.mjs` pure Node bot behaviour.
- `node --disable-warning=ExperimentalWarning tools/tests/zombie-ai.mjs` (Phase 3.21.2) pure Node, simulated clock: surrounding,
  spacing, sharing the horde, searching, gathering, unstuck, path reuse, traits, wire format, pause and Frost Touch.
  `zombie-types.mjs`'s navigation check counts a zombie standing in the place it claimed round the target as arrived (six Tanks
  cannot all stand within reach of one player without overlapping).
- `node tools/tests/survival-ui.mjs <url> [--shots DIR]` real Chrome.

## Phase 3.19.2 — Survival replaces Infection

The game has exactly three modes (Free-for-All, Aliens vs. Zombies, Survival). Infection's suites were removed and these were updated:

- `lobby.mjs`: three modes in order (shared definitions, cards, the create form's mode selector); the Survival card and its creation
  form (1–16 players, no round length); **new protocol checks** that `room:create` and `room:settings` with `mode: 'infection'` are
  refused (`bad-settings`, unknown mode), create no room, change no room, and that no Infection event is ever sent; no Infection text
  on the mode screen.
- `mobile.mjs`: three cards with Survival third; Survival's character policy is `team` (the `assigned` policy is gone).
- `team-mode.mjs`: Infection is no longer a mode; Aliens vs. Zombies unchanged.
- `results.mjs`: six awards (Last Survivor and Infection Master removed); Survival gets no MVP; a stale round view carrying an
  Infection result is ignored (normal podium). `results-ui.mjs`: the Infection outcomes section was removed.
- `release-browser.mjs`: three modes can be created.
- Benchmarks: the Infection scenarios were dropped from `server.mjs`, `server-soak.mjs`, `net.mjs`, `special.mjs` (J) and
  `lifecycle.mjs`; Survival has its own `tools/performance/survival.mjs`.

## Phase 3.19.3 — Survival combat

`survival.mjs` and `survival-ui.mjs` were rewritten for zombie combat and the Full Health pickup; start the server with the tuning in
`survival.mjs`'s header (short waves, two zombies in play, 50 HP zombies, quick pickup respawns):

```
PORT=3360 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"soloZombies":[3,2,2,2,3],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
node server/index.ts
node tools/tests/survival.mjs http://localhost:3360/
node tools/tests/survival-ui.mjs http://localhost:3360/   # after npm run build
```

`tools/performance/survival.mjs --only repeat` now fights its eight matches (tuned short waves) instead of collecting cells.

## Phase 3.20.1 — Solo Survival pause, zombie far detail

```
PORT=3361 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 SOLO_TESTING=1 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":4000,"soloZombies":[2,2,2,2,2],"waveMix":[[1,0,0]],"zombieClearOfPlayers":10,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
node server/index.ts
node tools/tests/survival-pause.mjs http://localhost:3361/                 # the pause over the wire (solo, multiplayer, Free-for-All)
node tools/tests/zombie-lod.mjs http://localhost:3361/ [--shots DIR]       # after npm run build: a zombie at 8, 18 and 45 m, Auto/Low/Medium/High
```

`zombie-lod.mjs` measures the zombie's own pixels (each crop against the same crop without it): its jacket's purple must be there at
every distance and preset, the white T-shirt under the jacket must never show, and the same spot in near and in far detail must keep
its colours (no pop at the switch). On the build before the fix the far zombie had no purple at all (jacket and hair hidden).

## Phase 3.20 — Character strengths

```
PORT=3312 SOLO_TESTING=1 node server/index.ts
node --disable-warning=ExperimentalWarning tools/tests/strengths.mjs http://localhost:3312/   # values, AI speed/navigation, server reach and walls
node tools/tests/strengths-ui.mjs http://localhost:3312/                                     # after npm run build: two Chrome pages
```

## Phase 3.19.6 — Between-wave upgrades

```
PORT=3362 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":5000,"soloZombies":[2,2,2,2,2],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"zombieClearOfPlayers":12,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000,"boss":{"king":{"health":300}},"upgradeCards":12}' \
node server/index.ts
PORT=3363 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":5000,"soloZombies":[2,2,2,2,2],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"zombieClearOfPlayers":12}' \
node server/index.ts
node tools/tests/upgrades.mjs http://localhost:3362/ [--part solo]    # (parts: rules, solo, coop; they can run side by side) rules, every upgrade's effect, picks, revival, reconnect, pause, rematch
node tools/tests/upgrades.mjs http://localhost:3363/ --cards 3        # the real three random cards and the automatic pick
node tools/tests/upgrades-ui.mjs http://localhost:3363/ [--shots DIR] # after npm run build: desktop and phone Chrome
```

`upgradeCards` (development only) offers every open upgrade so the main run can pick exactly what it checks. `survival.mjs` now
expects each zombie hit to deal the zombie damage reduced by the player's current Resistance.

## Phase 3.19.7 — Zombie types

```
node --disable-warning=ExperimentalWarning tools/tests/zombie-types.mjs --no-server    # rules and headless simulations only
PORT=3364 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":4000,"soloZombies":[3,3,3,3],"waveMix":[[1,1,1]],"zombieClearOfPlayers":14,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000,"upgradeCards":12}' \
node server/index.ts
node --disable-warning=ExperimentalWarning tools/tests/zombie-types.mjs http://localhost:3364/      # plus over the wire
PORT=3365 SOLO_TESTING=1 node server/index.ts
node tools/tests/zombie-types-ui.mjs http://localhost:3365/ [--shots DIR] [--qualities auto,low]   # after npm run build
```

The headless part runs the bots on a simulated clock (`performance.now` replaced while it runs), so a minute of town navigation
takes a fraction of a second. `survival.mjs`, `survival-pause.mjs` and `upgrades.mjs` now pin their waves to Normal zombies
(`"waveMix":[[1,0,0]]`, and `"zombieTypes":{"normal":{"health":50}}` instead of the removed `zombieHealth`); restart their servers
with the commands in their headers. The page test turns the falling snow off while it measures (`koreez.snowfall(false)`).

## Phase 3.19.8 — Endless Survival

```
node --disable-warning=ExperimentalWarning tools/tests/endless.mjs --no-server    # rules and headless simulations only
PORT=3366 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"playerHealth":30,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":10,"maxActive":2,"endless":{"after":2,"zombiesPerWave":0.5,"healthPerWave":0.5,"damagePerWave":0.5,"speedPerWave":0.05,"maxHealthFactor":2,"maxDamageFactor":3,"maxSpeedFactor":1.1},"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
node server/index.ts
node --disable-warning=ExperimentalWarning tools/tests/endless.mjs http://localhost:3366/      # plus over the wire (about 3 min)
PORT=3367 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"boss":{"every":99},"intermissionMs":6000,"soloZombies":[2,1,1,1,2],"waveMix":[[1,0,0]],"maxActive":2,"zombieTypes":{"normal":{"health":25}},"zombieClearOfPlayers":12,"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
node server/index.ts
node tools/tests/endless-ui.mjs http://localhost:3367/ [--shots DIR]                             # after npm run build
```

`endless.mjs`: the rules (waves 1–5 untouched, growth and caps, any wave number, broken tuning, milestones, upgrade exhaustion, the
pick payload, the HUD texts, the personal bests with a fake storage); headless, the director over waves 1–60 for 1/2/4/16 players,
wave numbers up to 2^53, 500 waves in a row (time, heap, pool), a capped Runner's measured speed, the time in play without a pause;
over the wire, a solo match past the last upgrade (every upgrade maxed after 29 picks since Phase 3.21.9, then no cards and no deadlock), a lost match and its
rematch, two players in step with a reconnect. Its endless tuning starts after wave 2 and caps low so a short match reaches the caps.
`endless-ui.mjs`: "Wave X", zombies left with the queued ones, the milestone (cards and banner), two-card and one-card offers
(shown with `koreez.upgradesShow`), the stronger-horde note, the results, and the bests in localStorage across a rematch and a reload.

Survival has no victory any more: `survival.mjs`, `upgrades.mjs`, `zombie-types.mjs` and `survival-ui.mjs` now check that wave 6
(or 5) follows and end the match themselves (the host's `round:end`, or by going down). The `waves` tuning key is gone (ignored).
`survival-ui.mjs` also shows the HUD banner behind headless Chrome's always-open pause menu (hidden there since 763963e).

## Phase 3.19.9 — Boss waves

```
node --disable-warning=ExperimentalWarning tools/tests/boss.mjs --no-server    # rules and headless simulations only (about 1 min)
PORT=3368 ROOM_CLEANUP_MS=3000 RESERVATION_MS=8000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"playerHealth":400,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":2,"escortShare":0,"minEscorts":2,"king":{"health":300,"introMs":1000},"slam":{"firstMs":2500,"cooldownMs":4500,"windupMs":1500,"damage":20},"summon":{"firstMs":3500,"cooldownMs":4000,"count":2,"maxAlive":3,"maxPerBoss":5}},"upgradeCards":9}' \
node server/index.ts
node --disable-warning=ExperimentalWarning tools/tests/boss.mjs http://localhost:3368/      # plus over the wire
PORT=3369 SOLO_TESTING=1 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":4000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":2}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":2,"escortShare":0,"minEscorts":1,"king":{"health":250,"damage":4,"introMs":1500},"slam":{"firstMs":3000,"cooldownMs":5000,"windupMs":1800,"damage":4},"summon":{"firstMs":4000,"cooldownMs":6000,"count":1,"maxAlive":2,"maxPerBoss":3}}}' \
node server/index.ts
node tools/tests/boss-ui.mjs http://localhost:3369/ [--shots DIR] [--qualities auto,low] [--looks-only | --phone-only | --skip-looks]   # after npm run build
```

`boss.mjs`: the King's numbers, caps and boss waves at any wave number, the bar's texts and the bests; headless (the bots on a
simulated clock, as in `zombie-types.mjs`): wave 10's King and escorts, his rise, the slam's warning (1.8 s standing still), ring and a
jump, the solo pause freezing his timers, his summons (placement, the 6-alive and 24-per-King limits, one and four players
with 24 in play), rage, later Kings and huge waves, the slam of a fallen King, and his and a Tank's routes across the town. Over the
wire (his tuning makes every second wave a boss wave): a solo boss wave, slam, pause, summons, Frost, rage, his fall, the next King,
the results, the rematch, and two players in step. `boss-ui.mjs`: his look at 10, 22 and 50 m for each preset (crown, cape, armour;
no change at the near/far switch; ×2 a zombie's height); a real fight (banner, bar, chips, the slam's red ring, rage, fall,
"Zombie King II", results tile); a resized desktop page and a touch phone (portrait and landscape) checked for overlaps with the
panel, minimap, health and controls.

`endless.mjs` expects the King in waves 10 and 20 of its long match (fewer zombies, his own health); its rules part already knew.
`survival-nav.mjs`'s "traffic stays small" (under 8 kB/s) is borderline on this machine: 7.9–8.1 kB/s at 386b6b7 too.

## Phase 3.20 — v0.4.0 release checks

```
# Production server, set up like Render (the development aids below are set on purpose: they must be ignored)
npm run build
NODE_ENV=production PORT=3400 SOLO_TESTING=1 DEV_BOTS=4 SURVIVAL_TUNING='{"soloZombies":[1,1,1,1,1]}' npm start
node --disable-warning=ExperimentalWarning tools/tests/release-smoke.mjs http://127.0.0.1:3400 http://127.0.0.1:3400
node tools/tests/release-page.mjs 3400

# The two mobile layout fixes (after npm run build)
PORT=3370 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":3000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":3,"escortShare":0,"minEscorts":1,"king":{"health":250,"damage":2,"introMs":1500},"slam":{"firstMs":8000,"damage":2},"summon":{"firstMs":60000}}}' \
node server/index.ts
node tools/tests/release-layout.mjs http://localhost:3370/ [--shots DIR]

# The Protection Shield against the Ground Slam
PORT=3371 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 POWERUP_KINDS=shield MAX_POWERUPS=40 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"playerHealth":400,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":2,"escortShare":0,"minEscorts":1,"king":{"health":5000,"damage":3,"introMs":1000},"slam":{"firstMs":2500,"cooldownMs":4500,"windupMs":1500,"damage":20},"summon":{"firstMs":60000}},"upgradeCards":9}' \
node server/index.ts
node --disable-warning=ExperimentalWarning tools/tests/boss-shield.mjs http://localhost:3371/
```

- `release-smoke.mjs` (raw clients) now also covers v0.4.0: quick play and solo starts refused, an Aliens vs. Zombies round with
  one player per team, and a solo Survival match with the server's own zombies. That match checks the standard wave 1 (the tuning is
  ignored), zombies moving, the solo pause holding them, the elimination and results, a clean rematch, and the pause refused with two
  players. It can be run against the live site after a deploy.
- The elimination check (after the solo pause and resume) waits up to 120 s. On Render it took 17-31 s over 10 runs, the first
  hit 4-15 s after the resume. If the test's connection drops during the wait (a redeploy or restart of the instance closes every
  connection, and the raw client does not reconnect), the check fails at once with "connection dropped", the reason and the
  server's uptime, and the rematch check is reported as not run. Wait until a deploy is fully live before running it.
- `release-page.mjs` opens the production page under a public host name (mapped to this machine) and on `localhost`. On the public
  name, `window.koreez` holds only read-only diagnostics (frozen) and Survival plays from the lobby. On `localhost` the full
  surface stays.
- `release-layout.mjs` plays to a normal and a boss wave at four sizes (390×844, 844×390 and 667×375 touch, and 1280×720), without
  picking a card. It checks that the "Time's up" toast sits clear of the wave banner, the panel and the health bar, and that the
  team tag is clear of the wave panel. Without the fixes it fails 13 checks.
- `boss-shield.mjs` puts two players in the King's ring, one with a shield: the slam hits only the other, then hits both once the
  shield has run out.

Server load: `tools/performance/release-load.mjs` (see docs/DEPLOYMENT.md, Capacity).

## Phase 3.21.7 — health-based combat and knockback

```
npm run build
SOLO_TESTING=1 MP_PORT=3101 node server/index.ts --dev        # for combat.mjs (it starts two more servers itself, ports 3102 and 3103)
node tools/tests/combat.mjs http://127.0.0.1:3101
node tools/tests/combat-survival.mjs                          # starts its own Survival server on 3104; the headless part needs none
PORT=3370 SOLO_TESTING=1 node server/index.ts                  # production build, for the browser part
node tools/tests/combat-ui.mjs http://localhost:3370/ [--phone] [--shots DIR]
```

See [docs/COMBAT.md](../../docs/COMBAT.md). The suites written for the one-hit game (`team-mode`, `rounds`, `lobby`, `ffa-species`, `snowballs`,
`results`, `strengths`…) still describe the older rules: run them against a server started with `COMBAT_TUNING='{"oneHit":true}'` (development
only) and they pass as before (team-mode 153/153, rounds 149/149, lobby 205, ffa-species 72, snowballs 48/48 when this was checked). On the default
numbers the ones that expect a single hit to knock someone out fail at exactly those checks; `team-mode` says so at once and stops. `audio.mjs` needs no such
setting (since v0.5.0 it hits until the other player is out).

## v0.4.0 mobile review

```
npm run build
PORT=3370 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":7000,"playerHealth":60,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":10,"damage":6}},"zombieClearOfPlayers":12,"maxActive":4,"boss":{"every":3,"escortShare":0,"minEscorts":1,"king":{"health":250,"damage":6,"introMs":1500},"slam":{"firstMs":5000,"cooldownMs":6000,"windupMs":1800,"damage":2},"summon":{"firstMs":60000}}}' \
node server/index.ts
node tools/tests/mobile-review.mjs http://localhost:3370/ [--shots DIR] [--only 844x390,390x844]
```

`mobile-review.mjs` plays a solo Survival match by touch at 667×375, 844×390, 915×412, 932×430 and 1024×768, each in landscape and
portrait (about 70 checks per size, about a minute each; three processes in parallel work). Every screen from the welcome to Play
again: buttons at least 44 × 44 px and on screen (buttons inside a scrolling panel may be scrolled to), no page scroll or zoom, and
during play no two HUD pieces overlapping (touch buttons, the joystick ring, round bar, wave panel, health, minimap, wave banner,
boss bar, turn-sideways notice, upgrade toast, power-ups, snowballs). It also checks the pause and an interruption (a hidden page
pauses the solo match), a tapped upgrade card, the slam warning and the results. The round's GO! (0.9 s) is logged, not failed.
Findings and results: `docs/MOBILE-REVIEW.md`. Without the review's fixes it fails 76 checks.

`tools/performance/mobile.mjs` measures the same match with 24 zombies and with the King, on an emulated phone and a desktop page
(server command in the file header).

`mobile-landscape.mjs` (the landscape pass) plays Free-for-All, Aliens vs. Zombies and Survival by touch on phones held sideways,
against the same server with `SOLO_TESTING=1` added (Free-for-All and Aliens vs. Zombies start alone through "Start solo"):

```
node tools/tests/mobile-landscape.mjs http://localhost:3370/ [--shots DIR] [--only 667x320,844x340n] [--modes survival]
```

It covers eight sizes: full screen; the browser's bars showing (an iPhone SE and an iPhone in Safari, Android Chrome before
fullscreen); and a notch (`n`: the safe-area insets Safari reports sideways, set on the page). Each size takes about 90 seconds,
and three processes can run in parallel. The checks are the review's checks plus one more. The HUD that stays up during play (wave
panel, health, boss bar, round bar, team tag, power-ups, snowballs, minimap) must keep out of the middle of the screen, where your
character and the zombies in front of it are. That middle is the 30–70 % band across and 36–74 % band down. Without the landscape
pass's fixes it fails 36 checks.

## Phase 3.21 — no snowballs in Survival

```
npm run build
PORT=3360 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":1500,"soloZombies":[3,2,2,2,3],"maxActive":2,"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":50}},"healthRespawnMinMs":1500,"healthRespawnMaxMs":2000}' \
node server/index.ts
node --disable-warning=ExperimentalWarning tools/tests/survival-no-snowballs.mjs http://localhost:3360/ [--shots DIR]
```

- Over the wire: in a Survival room a refill and a throw are refused (`snowball:count` 0, nothing refilled or thrown, no flights
  in `world:init`); in Free-for-All and Aliens vs. Zombies the same requests refill to 5 and throw.
- Real Chrome, desktop 1280×720 and a phone held sideways (844×390, touch): no count, supply points, prompt, interact button or
  throw; the help has no snowball line; the attack button is the Energy Pulse; the Energy Pulse defeats a zombie; the health bar
  sits at the bottom centre (52 px / 10 px up), overlapping nothing.

## Phase 3.21.7: the centred, lifted camera and the aim

```
npm run build
PORT=3371 SOLO_TESTING=1 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":600000,"playerHealth":1000,"soloZombies":[1,1,1,1,1],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":4000,"speed":0.03,"damage":1}},"zombieClearOfPlayers":12,"maxActive":1}' \
node server/index.ts
PORT=3372 SOLO_TESTING=1 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":600000,"playerHealth":100000,"soloZombies":[4,4,4,4,4],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":40000,"speed":1.3,"damage":1}},"zombieClearOfPlayers":12,"maxActive":4}' \
node server/index.ts
node tools/tests/aim.mjs [http://localhost:3371/] [--surround http://localhost:3372/] [--shots DIR]
node tools/tests/aim.mjs --no-server        # only the aim geometry (src/combat/aim.ts)
```

`aim.mjs` plays real Survival rooms (a desktop and a phone held sideways): the character horizontally centred and below the middle
with the crosshair clear of its head at the default, minimum and maximum zoom (and on it with no lift); the camera turning freely
while the character stands still; the attack direction exactly the crosshair's (no snapping); the crosshair red for a zombie
straight ahead inside the pulse's reach and white beyond it and behind a wall; the pulse confirmed by the server (the hit marker),
also while retreating and strafing, and not through a wall; four zombies closing in, each faced in turn lit and hit; and the camera
beside a building not inside it. The one-zombie server's zombie stays near where it spawned, so the wall case looks in new rooms
until one has a wall near its zombie.

Debug API note: `koreez.teleport(x, z, yaw)` also turns the camera to that yaw. Since 3.21.6 a swing faces the camera's aim, so a
test that stands next to a zombie and calls `koreez.swing()` needs the camera turned too.

## Phase 3.21.7A: landscape phone combat

```
npm run build
# crowd server (six zombies that do not die, a player that cannot be defeated) for Survival and the touch checks; Free-for-All and
# Aliens vs. Zombies use raw Socket.IO opponents on the same server
PORT=3380 SOLO_TESTING=1 ROOM_CLEANUP_MS=3000 RESERVATION_MS=3000 \
SURVIVAL_TUNING='{"events":{"chance":0},"intermissionMs":600000,"playerHealth":100000,"soloZombies":[6,6,6,6,6],"waveMix":[[1,0,0]],"zombieTypes":{"normal":{"health":40000,"speed":1.0,"damage":1}},"zombieClearOfPlayers":12,"maxActive":6}' \
node server/index.ts
node tools/tests/mobile-combat.mjs http://localhost:3380/ [--shots DIR] [--only 667x320,844x340n] [--modes ffa,avz,survival,touch] [--json FILE]
# the boss, upgrade cards, Ground Slam and results: the v0.4.0 mobile review's server (above) and
node tools/tests/mobile-landscape.mjs http://localhost:3370/ --modes survival [--shots DIR]
```

`mobile-combat.mjs` plays on an emulated phone held sideways (the eight sizes of the landscape pass plus 852×393: browser bars, fullscreen and
notch insets) and measures what the HUD takes (`hud-coverage.mjs`, shared): the permanent information HUD (every painted piece that is
not a screen, a menu or a touch control), the touch controls (buttons and the joystick's ring) and both together, as the union of
the boxes, plus the share of the middle of the screen. The information HUD must stay under 15 %. Free-for-All and Aliens vs. Zombies
play three opponents in front of the page: start, targeted, after a hit, the damage flash, low health (25/100), power-ups active, the
scoreboard and the pause menu. Survival plays the crowd. `touch` uses real multi-touch (DevTools protocol): movement with camera rotation,
with attacking, retreating and attacking, jumping while aiming, the special ability in the middle of it, aiming from the attack button
and a drag that starts on each piece of the HUD (it must still turn the camera). Every step also checks 44 px buttons on screen and
clear of the notch, no page scroll or zoom, no information piece over a touch control, and nothing but the minimap (which forwards a drag
to the camera) catching a finger in the gesture area. Screenshots with `--shots`: look at them.

## Phase 3.21.8: selectable Survival weapons

```
# rules and server (starts its own servers on the port and the next one); the sections can share the work on different ports
node --disable-warning=ExperimentalWarning tools/tests/weapons.mjs 3114 [--only=5,6]
# real Chrome: server command in the file header (port 3385), after npm run build; the parts can run at the same time
node --disable-warning=ExperimentalWarning tools/tests/weapons-ui.mjs http://localhost:3385/ --parts plasma-blaster [--shots DIR]
node --disable-warning=ExperimentalWarning tools/tests/weapons-ui.mjs http://localhost:3385/ --parts phones --only 667x320,844x340n [--all]
# cost with 24 zombies in play, nothing else running
node tools/performance/weapons.mjs
```

`weapons.mjs`: the numbers, areas, chain and pace; in real rooms damage, range, walls, chains, cooldowns, every upgrade and cap, the King, pause, reconnect,
revival, rematch, what the others hear; the ordinary server's refusals and the other modes. `weapons-ui.mjs`: the lobby's selector, each weapon near, at
its range, beyond it and behind a solid (reticle, server hit, hit marker), pace, the other player's shots, a dropped connection, the rematch with another
weapon, the remembered choice, no selector in Free-for-All; on the eight landscape phone sizes the selector without scrolling, a real tap on the attack
button and the HUD's share of the screen. Look at the screenshots.

## Phase 3.21.9: the weapons' own upgrades

```
# rules and server (rooms inside the test's own process; survival-rooms.mjs, shared with weapons.mjs); the sections can share the work on different ports
node --disable-warning=ExperimentalWarning tools/tests/weapon-upgrades.mjs 3130 [--only=2,3]
# real Chrome, after npm run build: two servers, commands in the file header; weapons and sizes can share the work
node --disable-warning=ExperimentalWarning tools/tests/weapon-upgrades-ui.mjs http://localhost:3387/ --weapons arc-blaster --only 667x320,844x340n [--shots DIR]
node --disable-warning=ExperimentalWarning tools/tests/weapon-upgrades-ui.mjs http://localhost:3386/ --part effects --weapons plasma-blaster
# cost with 24 zombies and every upgrade at its maximum, nothing else running
node --disable-warning=ExperimentalWarning tools/performance/weapons.mjs --upgrades --out phase-3.21.9/weapons-upgraded.json
```

`weapon-upgrades.mjs`: levels, limits and offers; each upgrade at each level and with the general ones; walls, the Tank and the King, shields, one reward per
defeat; the cards over the wire with two players, refusals, the automatic pick, pause, revival, reconnect and rematch. `weapon-upgrades-ui.mjs`: three
weapon cards at once and one among general ones, on a desktop and the eight landscape phone sizes (on screen, clear of the notch, nothing cut off or
overlapping), a click, a key, real taps, the HUD's share afterwards; the echo, the second bolt, the pierced zombies, the critical hit's marker, the long
chain and the sparks in play.

`survival.mjs` now knows that wave 5 is the Zombie King's (his escorts and those he summons), and `upgrades.mjs` gives him little health.

## Phase 3.21.10: random wave events

```
# rules and server (rooms inside the test's own process); the sections can share the work on different ports
node --disable-warning=ExperimentalWarning tools/tests/events.mjs 3150 [--only=2,3]
# real Chrome, after npm run build: two servers, commands in the file header; the sizes can share the work
node --disable-warning=ExperimentalWarning tools/tests/events-ui.mjs http://localhost:3389/ --only 667x320,844x340n [--shots DIR]
node --disable-warning=ExperimentalWarning tools/tests/events-ui.mjs http://localhost:3390/ --part golden [--shots DIR]
# cost with 24 zombies, an ordinary wave against each event, nothing else running
node --disable-warning=ExperimentalWarning tools/performance/events.mjs --part server
node --disable-warning=ExperimentalWarning tools/performance/events.mjs --part client
```

`events.mjs`: how often events come and when never; each event's mix; the director over whole matches; the three weapons' measured paces with Supercharged
and Quick Pulse; the supplies' places, single collection and removal; the Golden Zombie's numbers and single reward; two players, pause, reconnect, defeat
and rematch. `events-ui.mjs`: the announcement and the chip for all six events on a desktop and the eight landscape phone sizes (on screen, nothing cut off
or overlapping, the HUD's share of the screen, the middle clear afterwards); how golden the Golden Zombie is at 7, 18, 40 and 80 m on Low and High.

**Events are random:** a suite that plays past wave 2 switches them off with `"events":{"chance":0}` in its `SURVIVAL_TUNING`, or names them with
`"events":{"firstWave":1,"plan":{"1":"supply-drop"}}`.

## Phase 3.21.11: mystery crates

```
# rules and server (rooms inside the test's own process); the sections can share the work on different ports
node --disable-warning=ExperimentalWarning tools/tests/crates.mjs 3170 [--only=2,3]
# real Chrome, after npm run build: two servers, commands in the file header; the sizes can share the work
node tools/tests/crates-ui.mjs http://localhost:3391/ --only 667x320,844x340n [--shots DIR]
node tools/tests/crates-ui.mjs http://localhost:3391/ --part pair [--shots DIR]
node tools/tests/crates-ui.mjs http://localhost:3392/ --part look [--shots DIR]
# cost with 24 zombies, nothing else running
node --disable-warning=ExperimentalWarning tools/performance/crates.mjs --part server
node --disable-warning=ExperimentalWarning tools/performance/crates.mjs --part client
```

`crates.mjs`: the chances over many rolls and every replacement; when crates come and where (every spot reachable, clear of players, zombies and pickups); opening, walking away, going down,
two players on one crate, the wave's end; every reward with the three weapons and its limits; the solo pause, a reconnect, defeat, rematch and the other modes; wave events and the King.
`crates-ui.mjs`: marker, prompt, opening, reward, chips and the HUD's share of the screen on a desktop, the eight landscape phone sizes and four upright ones (320x568, 360x740, 390x844n, 412x915), with the wave panel at its fullest; two pages on one crate; the look on Low, Medium and
High from 3 to 80 m, in the evening and in winter, and every place a crate can stand.

`endless.mjs` now runs in parts (`--part rules|long|lost|duo`, side by side on one server) and counts the helpers the King calls when he stands for more than 9 s; `zombie-types-ui.mjs` leaves
out stray pixels drifting past behind a zombie when it measures its height.

**Crates are random:** a suite they could disturb (waves from 2 on that last over 15 s) switches them off with `"crates":{"max":0}` in its `SURVIVAL_TUNING`, or names the rewards with
`"crates":{"plan":["damage"]}`. No older suite opens one by accident: that takes a `crate:open` message.

## v0.4.2 release checks

`release-smoke.mjs` (production server, as above) also plays a health-based Free-for-All round with two raw players (a hit takes 25, a Full Health pickup heals, four hits eliminate, the player respawns at 100/100) and checks that a returning Survival page is told how hurt a zombie is (BotWire 9th entry). `endless.mjs`, `zombie-types.mjs` and `minimap.mjs` were updated for the Zombie King on wave 5 and for health-based hits.

## v0.5.0 release checks

```
npm run build
NODE_ENV=production PORT=3400 ALLOWED_ORIGINS=https://a.example node server/index.ts
node tools/tests/release-smoke.mjs http://127.0.0.1:3400 https://a.example        # all three modes, about 80 s
node tools/tests/release-page.mjs 3400                                            # the page under a public host name
node --disable-warning=ExperimentalWarning tools/tests/release-survival.mjs http://127.0.0.1:3400 https://a.example [--each 2]   # up to 5 minutes
```

`release-survival.mjs` (raw clients) plays Survival with the public server's own numbers from wave 1 to the fall of the first Zombie King (wave 5), with each
of the three weapons, several matches side by side. In every match it checks the standard wave sizes, the weapon's own damage, an upgrade picked after each
wave, a mystery crate opened in each of waves 2 to 4, wave events only from wave 3 and never in the King's wave, the King's 600 health, and the results when
the host ends it. Start the server with a `SURVIVAL_TUNING` or `COMBAT_TUNING` in its environment to see that production ignores them. It also runs against
the deployed site.

Updated for the current rules: `audio.mjs` (a knockout takes several hits), `team-mode.mjs` (names the server setting it needs and stops early without it),
`upgrades.mjs` (the hit in wave 5 may be the Zombie King's).
