# Performance tools (Phase 3.18.1)

Benchmark scripts for the audit in `docs/performance/PERFORMANCE-AUDIT.md`. They need the production build (`npm run build`), a local Chrome (`CHROME` env var as for the regression tests) and the project's existing dev dependencies (`socket.io-client`, `playwright-core`); nothing is added to the app. Each script starts its own server on its own port with an event-loop probe preloaded (`server-probe.mjs`, which only observes), cleans up its clients, and writes structured JSON to `docs/performance/results/`.

Do not run them next to builds, test suites or other heavy work: they measure the machine. Run one at a time.

| Script | Measures |
|---|---|
| `env.mjs` | CPU, GPU (WebGL renderer), RAM, OS, Chrome and Node versions, screen, DPR |
| `assets.mjs` | `dist/` sizes (raw, gzip, brotli) and network transfer per session phase |
| `client.mjs` | rendered page: fps, frame-time percentiles, long tasks, draw calls, triangles, GPU time per frame; `--players --quality --scenario --viewport --dpr --mobile --cpu --seconds --warmup` |
| `isolate.mjs` | GPU cost per scene part and per preset (benchmark-only hiding from the page) |
| `auto.mjs` | Auto graphics: initial choice, response and recovery, oscillation |
| `special.mjs` | Infection conversions and the victory celebration |
| `loading.mjs` | cold/warm loads under three network profiles, room and round transitions |
| `server.mjs` | server CPU, memory, event-loop delay/utilization and traffic for rooms of 4–16 players, 1–4 rooms |
| `net.mjs` | bandwidth per phase; latency, jitter proxy, 2 s blackout |
| `audio-perf.mjs` | voices, culling, burst, audio CPU |
| `lifecycle.mjs` | sustained client session with periodic memory samples |
| `server-soak.mjs` | server memory over many rooms with forced GC |
| `lib.mjs` | shared helpers (bots, rooms, statistics, delay proxy) |

Options are listed at the top of each script. Output files are described in the audit's section 12.
