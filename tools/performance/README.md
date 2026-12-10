# Performance tools (Phase 3.18.1)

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
| `special.mjs` | Infection conversions and the victory celebration |
| `loading.mjs` | cold/warm loads under three network profiles, room and round transitions |
| `server.mjs` | server CPU, memory, event-loop delay/utilization and traffic for rooms of 4–16 players, 1–4 rooms |
| `net.mjs` | bandwidth per phase; latency, jitter proxy, 2 s blackout |
| `audio-perf.mjs` | voices, culling, burst, audio CPU |
| `lifecycle.mjs` | sustained client session with periodic memory samples |
| `server-soak.mjs` | server memory over many rooms with forced GC |
| `lib.mjs` | shared helpers (bots, rooms, statistics, delay proxy) |

Options are listed at the top of each script. `save()` accepts sub-folders: Phase 3.18.2A results are in `docs/performance/results/phase-3.18.2a/` (`before/`, `after/`). Output files are described in the audit's section 12.
