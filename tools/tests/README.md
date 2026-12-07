# Browser regression tests

End-to-end tests that drive the real game in headless Google Chrome through `playwright-core`.
They were written during Phases 3.9–3.9.5 and preserved here unchanged, apart from making them
portable (no machine-specific paths). They are not part of the app build.

| Script | Covers | Checks | Last result |
|---|---|---|---|
| `winter-mode.mjs` | Phase 3.9: Winter Mode UI and persistence, live switching while playing, Classic and Christmas players together | 22 | 22/22 |
| `atmosphere.mjs` | Phases 3.9.3–3.9.4: snowfall, animated glow, Evening Mode, the four looks, exact restoration, 150 rapid switches | 41 | 41/41 |
| `snowmen.mjs` | Phase 3.9.5: interactive snowmen; real mouse click, multiplayer sync, late joiner, server guards, Winter Mode during a fall, quality presets, resource stability | 30 | 30/30 on Low, Medium and High |
| `movement.mjs` | Wall stop, roof walk and bench landing with Winter Mode on and off (decorations must not change movement) | prints positions | identical in both modes |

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
- `socket.io-client`, used by `snowmen.mjs`, is already a project dependency.
- **A GPU.** The scripts start Chrome with `--ignore-gpu-blocklist --use-angle=d3d11`, which
  is right for Windows. On a computer without a usable GPU, Chrome falls back to software
  rendering: the tests still pass, but more slowly.

## Running

All suites run against the **dev server**: two of them import TypeScript modules through
Vite. Start it in one terminal and keep it running:

```powershell
npm run dev        # Vite on http://localhost:5173, multiplayer server on 127.0.0.1:3001
```

Then, from the repository root in a second terminal, run **one suite at a time**. They share
the multiplayer server: the snowmen suite knocks snowmen over, and every suite connects
players.

```powershell
node tools/tests/movement.mjs                                   # optional: [baseUrl], default http://localhost:5173/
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
  atmosphere ≈ 1.5 min, snowmen ≈ 1.5 min.
- **Don't edit source files while a suite runs.** Vite reloads the pages and the run fails.

Screenshot tools:

```powershell
# Snowman 0 seen from a fixed camera ([x, z, camera yaw, pitch, distance]); frames at these ms after the click.
node tools/tests/snowman-sequence.mjs http://localhost:5173/ test-shots/seq 0 "[4.6,-53.6,-0.29,0.14,3.2]" "300,700,1300,2500,6000,10400,11000,12500" high
node tools/tests/montage.mjs test-shots/seq.png test-shots/seq/0-standing.png test-shots/seq/00700.png
```

## Not preserved

The scripts used to test Phases 1–3.8 were temporary and no longer exist; only their results
are recorded in the main README. The tools that did survive are `tools/benchmark.mjs`,
`tools/mp-bots.mjs`, `tools/spawn-points.mjs`, `tools/powerup-points.mjs` and
`tools/texture-optimization/`.
