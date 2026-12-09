# Browser regression tests

End-to-end tests that drive the real game in headless Google Chrome through `playwright-core`.
They were written during Phases 3.9–3.14 and preserved here, apart from making them portable (no
machine-specific paths) and, in Phase 3.14, the harness changes described under "Rooms and quick
play" below. No assertion was changed. They are not part of the app build.

| Script | Covers | Checks | RTX 4060 (Phase 3.9.5 build) | Latest: HD 5450 (Phase 3.14 build) |
|---|---|---|---|---|
| `lobby.mjs` | Phases 3.13–3.14: game modes, room creation and validation, unique codes, joining, invalid codes, capacity, ready sync, host-only actions, minimum players, starting Free-for-All, leaving, back to the lobby, host transfer, empty-room cleanup, reconnection, simultaneous rooms, isolation of state and scores, customization persistence; protocol (raw clients) and UI | 180 | — (added in Phase 3.14) | **180/180** (dev server, and production build with solo testing off) |
| `winter-mode.mjs` | Phase 3.9: Winter Mode UI and persistence, live switching while playing, Classic and Christmas players together | 22 | 22/22 | 22/22 |
| `atmosphere.mjs` | Phases 3.9.3–3.9.4: snowfall, animated glow, Evening Mode, the four looks, exact restoration, 150 rapid switches | 41 | 41/41 | **38/41** (39/41 muted, Phase 3.11) |
| `snowmen.mjs` | Phase 3.9.5: interactive snowmen; real mouse click, multiplayer sync, late joiner, server guards, Winter Mode during a fall, quality presets, resource stability | 30 | 30/30 on Low, Medium and High | **27/30** on Medium (29/30 muted, Phase 3.11); one of two Phase 3.14 runs 26/30 (late-joiner timing) |
| `snowballs.mjs` | Phase 3.10: snowball supplies and snowball tag; the arc at every distance, real `E` key and mouse click, hits and scoring, spawn protection, shield, walls, server guards against raw clients, late joiners, Winter Mode mid-flight, reconnect, Flame Blaster / snowball / axe priority, resource stability | 48 | — (added in Phase 3.10) | 48/48 on Medium (production build) |
| `audio.mjs` | Phase 3.11: sound. Start-up and failure without Web Audio, unlock on a gesture, settings (defaults, panels, saving, mute, restore, reload, `M`), music and ambience per look (seamless loops, crossfades, rapid switching, cache, render skipping), footsteps per surface and in Winter Mode, jump and landing, snowball, power-up, knockout and snowman cues (each once, local and positional), panning, attenuation and culling, pause ducking, hidden tab, voice limits and release, no heap growth, reconnect, file cache | 69 | — (added in Phase 3.11) | 69/69 on Medium (production build; Low and High too in Phase 3.11) |
| `species.mjs` | Phase 3.12: species step with two live, draggable previews; per-species options and colours; switching species keeps both looks; costumes; saving, reload and migration of a Phase 3.8 save; multiplayer sync, in-game species change without duplicates, late joiner, reconnect; raw client with an invalid species, alien items on a zombie and a 6-field look; rig detail levels | 34 | — (added in Phase 3.12) | 34/34 (dev server) |
| `movement.mjs` | Wall stop, roof walk and bench landing with Winter Mode on and off (decorations must not change movement) | prints positions | identical in both modes | same in both modes |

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
node tools/tests/lobby.mjs  --shots test-shots/lobby            # [baseUrl] [serverUrl] [--shots DIR]; see below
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
