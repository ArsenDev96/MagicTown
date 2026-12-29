# Performance tools (Phase 3.18.1; additions in 3.18.2A and 3.18.2B)

Benchmark scripts for the audit in `docs/performance/PERFORMANCE-AUDIT.md`. They need the production build (`npm run build`), a local Chrome (`CHROME` env var as for the regression tests) and the project's existing dev dependencies (`socket.io-client`, `playwright-core`); nothing is added to the app. Each script starts its own server on its own port with an event-loop probe preloaded (`server-probe.mjs`, which only observes), cleans up its clients, and writes structured JSON to `docs/performance/results/`.

Do not run them next to builds, test suites or other heavy work: they measure the machine. Run one at a time.

| Script | Measures |
|---|---|
| `env.mjs` | CPU, GPU (WebGL renderer), RAM, OS, Chrome and Node versions, screen, DPR |
| `assets.mjs` | `dist/` sizes (raw, gzip, brotli) and network transfer per session phase |
| `client.mjs` | rendered page: fps, frame-time percentiles, long tasks, draw calls, triangles, GPU time per frame, MSAA/shadows/Auto tier; `--players --quality --scenario --viewport --dpr --mobile --cpu --seconds --warmup --emulate hd5450` |
| `isolate.mjs` | GPU cost per scene part and per preset (benchmark-only hiding from the page) |
| `auto.mjs` | Auto graphics: initial choice, response and recovery, oscillation (Phase 3.18.1; viewport size as the only load knob) |
| `auto-pressure.mjs` | Phase 3.18.2A: Auto graphics on a capable GPU (no change expected), with isolated spikes and a frozen tab, and under the emulated HD 5450 cost model from the welcome screen through a round, a results break, a rematch and relief (recovery) |
| `features.mjs` | Phase 3.18.2A: GPU cost of each feature Auto can change (shadows, shadow map size and update rate, resolution, far plane, anisotropy, decorations, snowfall, sky, characters, MSAA in a second session) on this machine's GPU |
| `gpu-model.mjs` | Phase 3.18.2A: the **emulated** weak-GPU cost model (benchmark only): an invisible full-screen pass whose GPU time is held, in a closed loop on the timer query, at the audit's HD 5450 cost for the current resolution, shadows, MSAA and effect detail. Not a weak GPU: no bandwidth, driver, compile-time or thermal behaviour |
| `special.mjs` | The victory celebration (its Infection-conversion scenario was removed with Infection in Phase 3.19.2) |
| `loading.mjs` | cold/warm loads under three network profiles, room and round transitions |
| `server.mjs` | server CPU, memory, event-loop delay/utilization and traffic for rooms of 4–16 players, 1–4 rooms |
| `net.mjs` | bandwidth per phase; latency, jitter proxy, 2 s blackout |
| `audio-perf.mjs` | voices, culling, burst, audio CPU |
| `lifecycle.mjs` | sustained client session with periodic memory samples |
| `server-soak.mjs` | server memory over many rooms with forced GC |
| `startup.mjs` | Phase 3.18.2B: a scripted user from page load to the first playable frame (nickname, mode, room, start), cold and warm, per network profile: bytes, welcome and nickname readiness, mode selection, customization (`--journey customize`), town ready, first playable frame, long tasks, audio buffers. `--label --profiles local,broadband,mobile-4g --samples --throttled-samples --think 0\|1 --out <results-relative path>` |
| `cache.mjs` | Phase 3.18.2B: cache headers, no original `town.glb` in `dist/`, hashed model name, cold vs warm loads, a simulated deployment behind one origin, every graphics preset (24 checks; needs `npm run build`) |
| `bundle.mjs` | Phase 3.18.2B: main-chunk composition from source maps (no dependency) |
| `audio-init.mjs` | Phase 3.18.2B: main-thread build time versus audio-thread render time of the procedural sounds, readiness times and long tasks during synthesis; works on any build |
| `lib.mjs` | shared helpers (bots, rooms, statistics, delay proxy) |

Options are listed at the top of each script. `save()` accepts sub-folders: Phase 3.18.2A results are in `docs/performance/results/phase-3.18.2a/` (`before/`, `after/`). Output files are described in the audit's section 12.

Phase 3.18.2B: results are in `docs/performance/results/phase-3.18.2b/` (`before/`, `after/`, `summary.json`). `PERF_APP_ROOT=<folder>` makes the scripts serve another checkout's server and `dist/` (the "before" numbers come from a build of `b78f17e` made from `git archive`). `auto-pressure.mjs --sessions real` runs the weak-GPU session on the machine's real GPU with no emulation. Run these one at a time in the foreground: overlapping runs contaminate each other.

## Phase 3.18.3A — bots

`node tools/performance/bots.mjs [--out phase-3.18.3a/bots.json] [--pops 0,4,8,16,24,32] [--seconds 40] [--crowdSeconds 25] [--only real|crowd]`

- `real`: a server with `DEV_BOTS=N` and a playing page on Auto graphics (10 s settle, then 40 s): frame percentiles,
  canvas and tier, draw calls, JS heap, WebSocket bytes (bot traffic counted separately), server CPU and event-loop
  delay, bot tick and A* time (from `/__bots`).
- `crowd`: no server bots; N made-up zombies are kept in view through `koreez.botsApply` at Low graphics (25 s) to find
  the draw-call limit.

Run them one at a time and do not rebuild `dist/` meanwhile. Results: `docs/performance/results/phase-3.18.3a/`.

## Survival (Phase 3.19.1)

`node tools/performance/survival.mjs --only wave1|horde|repeat` (needs dist/; one scenario at a time). Results in docs/performance/results/phase-3.19.1/.

## Zombie behaviour (Phase 3.21.2)

`node --expose-gc --disable-warning=ExperimentalWarning tools/performance/zombie-ai.mjs [--root=<checkout>] [--json=<file>] [--quick]`

No server or browser: the real `BotManager` on a simulated clock, through the same scenarios and seeds for any checkout (`--root`,
for example a `git worktree` of an earlier commit): street chases with 6, 12 and 24 zombies, three players, two players together,
a far player behind the buildings, a roof and stepping down, a bench, a solo pause, a boss. Reports the tick's duration (wall
clock), CPU, A* searches and failures, stuck episodes, traffic, swipes and tags, target switches, heading reversals, crowding,
the horde's share per player and the behaviour modes. Results: `docs/performance/results/phase-3.21.2/` (`zombie-ai-before.json`,
`zombie-ai-after.json`: timings the median of three runs; `survival-horde-before.json` / `-after.json` from `survival.mjs --only horde`).

## Survival wave events (Phase 3.21.10)

`node --disable-warning=ExperimentalWarning tools/performance/events.mjs --part server|client` (needs dist/): an ordinary wave of 24 zombies against a wave of
each event. `server`: CPU, memory and traffic with four light clients, one server per case side by side; `client`: a real page in the middle of the horde, one
case after another, with nothing else running. Results: `docs/performance/results/phase-3.21.10/`.

## Survival mystery crates (Phase 3.21.11)

`node --disable-warning=ExperimentalWarning tools/performance/crates.mjs --part server|client` (needs dist/): 24 zombies without crates against crates that are opened all the time, some 25 times
as often as in a match. `server`: CPU, memory and traffic with four light clients; `client`: a real page in the middle of the horde (also with two crates waiting in view), one case after another,
with nothing else running. Results: `docs/performance/results/phase-3.21.11/`.
