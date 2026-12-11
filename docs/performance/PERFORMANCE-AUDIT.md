# Performance audit and baseline — Phase 3.18.1

> **Phase 3.19.2 note:** Infection was replaced by Survival and is no longer in the game. The Infection measurements below are historical; the benchmark tools no longer run Infection scenarios.
>
> **Phase 3.18.2B update:** loading, caching and audio start-up (findings 2 and 6, and the model revalidation) are addressed; results, the correction of the "1.4 s audio" claim and the remaining bottlenecks are in **section 14**.
>
> **Phase 3.18.2A update:** Auto graphics now adapts features as well as resolution (finding 1, policy half). Changes, thresholds, before/after results and their limits are in **section 13**; sections 1–12 are the unchanged Phase 3.18.1 audit.

Measured on the working tree at `b9dad3a` (Phase 3.18 committed; the audit changed **no game code**, only added `tools/performance/` and this folder). Raw numbers: `docs/performance/results/*.json`. Every figure below comes from those files; anything not measured is listed under "Not measured".

## 1. Executive summary

**Recommendation: CONDITIONAL GO.** Continue feature development (gestures/emotes) after two targeted pieces of work, both measured below:

1. **Rendering cost of the town on weak GPUs / Auto's quality policy (P1).** The game is entirely GPU-bound. On the audit machine's GPU (AMD HD 5450, a very weak card) Low runs at 55–58 fps, Medium at about 22 and High at about 19, at 1, 4, 8 or 16 players alike. Auto settles on Medium at 75 % scale and delivers 32–37 fps although Low would give about 58. Player count is nearly free (+0.1 ms CPU and +0.03 ms GPU per remote character); the town itself is 74 % of the GPU time.
2. **Cold-start weight and main-thread blocking (P1 for mobile networks).** 6.3 MB is transferred before the welcome screen is interactive (94 % is the town model); first playable frame is 2.2 s on loopback, 3.7 s on broadband and 9.6 s on a 9 Mbit/s mobile profile, with about 1.5 s of long tasks (one of 1.0 s) on this desktop CPU.

Everything else is healthy: no memory growth was found on the client or the server, the server uses about 5 % of a core per 16-player room, and gameplay features (celebration, Infection conversions, mini-map, abilities) cost no measurable frame time at Low.

## 2. Benchmark environment

| | |
|---|---|
| CPU | Intel Core i5-7400 @ 3.0 GHz, 4 cores / 4 threads |
| GPU | AMD Radeon HD 5450 (1 GB, driver 15.201), via ANGLE/Direct3D 11; WebGL 2, `EXT_disjoint_timer_query_webgl2` available (used for GPU timing); no software rendering |
| RAM / OS | 15.9 GB, Windows 10 Pro 10.0.19045 |
| Browser | Chrome 158.0.8127.108, **headless**, flags `--ignore-gpu-blocklist --use-angle=d3d11 --js-flags=--expose-gc` |
| Node | v22.22.3 |
| Screen / DPR | 1920×1080 physical; test viewport 1280×720 at DPR 1 (phone emulation: see section 9) |
| Build | `npm run build` (tsc + vite build), production server serving `dist/` with gzip; `SOLO_TESTING=1` only where a solo or short round was needed |
| Rendering clients | **1 real rendering Chrome page per measurement** (a second only in the lifecycle's results and in the loading join test) |
| Simulated clients | raw socket.io bots (no rendering) for the other players, up to 63 for the server tests; the page renders the remote players as real characters |

Server, bots and Chrome share one 4-core machine, so server numbers are conservative and **simulated-client results are not rendering results**. Nothing else ran during the measurements except where a log says otherwise. The HD 5450 is far weaker than any current phone GPU; its value here is as a pessimistic desktop baseline, not as a prediction for a given phone.

## 3. Client rendering (real rendering, one page)

Scenario: Free-for-All room, the page walks a repeatable 5 s loop (teleport back to the start, hold W), N−1 bots walk circles nearby, 8 s warm-up, 20 s measured. GPU ms from timer queries.

| Players | Preset | fps avg | median | 1 % low | p95 ms | p99 ms | longest ms | GPU ms (median) | CPU ms/frame | draws | triangles | canvas |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Low | 57.1 | 59.9 | 27.5 | 19.1 | 33.4 | 50.0 | 12.1 | 1.5 | 65 | 61k | 960×540 |
| 1 | Medium | 23.6 | 20.0 | 15.0 | 50.1 | 66.6 | 66.7 | 34.2 | 1.9 | 74 | 116k | 1280×720 |
| 1 | High | 18.1 | 20.0 | 12.0 | 66.8 | 83.3 | 83.5 | 44.3 | 2.5 | 177 | 197k | 1280×720 |
| 1 | Auto | 32.2 | 30.0 | 19.9 | 33.6 | 50.0 | 50.5 | 20.6 | 1.8 | 69 | 115k | 960×540 (Medium) |
| 4 | Low | 51.8 | 59.9 | 19.4 | 33.4 | 50.0 | 66.6 | 12.2 | 1.7 | 79 | 66k | 960×540 |
| 8 | Low | 57.9 | 59.9 | 29.9 | 16.8 | 33.4 | 33.5 | 12.4 | 2.0 | 104 | 75k | 960×540 |
| 8 | Medium | 23.3 | 20.0 | 15.7 | 50.1 | 50.8 | 66.8 | 34.7 | 2.6 | 104 | 137k | 1280×720 |
| 8 | Auto | 35.6 | 30.0 | 19.2 | 33.4 | 50.0 | 66.6 | 21.2 | 2.3 | 108 | 137k | 960×540 (Medium) |
| 16 | Low | 55.5 | 59.9 | 28.5 | 33.3 | 33.4 | 49.8 | 12.6 | 2.4 | 139 | 87k | 960×540 |
| 16 | Medium | 22.5 | 20.0 | 14.3 | 50.1 | 66.6 | 83.5 | 35.3 | 3.1 | 150 | 169k | 1280×720 |
| 16 | High | 19.5 | 20.0 | 15.0 | 66.6 | 66.8 | 67.1 | 44.2 | 3.5 | 252 | 287k | 1280×720 |
| 16 | Auto | 35.6 | 30.0 | 22.8 | 33.4 | 50.0 | 50.1 | 21.7 | 2.8 | 154 | 169k | 960×540 (Medium) |

(4-player Medium/High/Auto and the long-task counts: see `client-matrix.json`; long tasks were 0 in every run.) Frame times are quantized by vsync (16.7/33.3/50/66.7 ms), so GPU ms is the more informative column. Effective pixel ratio: Low 0.75, Medium 1.0, High 1.0 at DPR 1 (High allows 2 on a DPR-2 screen).

Scenarios at 16 players (`client-scenarios*.json`, 15 s measured, 6–16 s warm-up):

| Scenario | Low fps avg / 1 % low / p99 ms | Medium fps avg / 1 % low |
|---|---|---|
| A idle | 59.9 / 53.6 / 16.8 | 26.7 / 18.7 |
| B walk | 56.1 / 29.9 / 33.4 | 23.2 / 16.0 |
| B sprint | 55.6 / 28.5 / 33.4 | 23.2 / 15.0 |
| G winter off ("classic") | 45.4 / 20.0 / 50 | 19.1 / 15.0 |
| H evening | 42.3 / 26.1 / 33.5 (re-run with a longer warm-up: 43.3) | 16.4 / 13.8 |
| I mini-map hidden / compact (= B) / expanded | 53.7 / 56.1 / 52.6 | 23.4 / 23.2 / 24.2 |
| F abilities (swing + special every second) | 54.2 / 21.6 / 33.4 | 22.8 / 18.4 |

Reading: moving costs a little (idle 59.9 → walking 56 at Low, 1 % low 54 → 30: single 33 ms frames appear while moving; cause not isolated). Evening lighting costs about 25–30 % of the frame rate. Switching Winter *off* is slower than Winter on (46 vs 56 fps at Low), the opposite of what one would expect; not investigated (suspect longer visible distance without winter fog). The mini-map (hidden, compact, expanded) is within noise. Abilities cost nothing measurable.

Other gameplay scenarios (`special.json`, 16 players, same camera position for the control):
- **J Infection with conversions:** identical to the same Infection room without conversions (Low 29.4 vs 29.1 fps, GPU 22.6 vs 23.0 ms; Medium 12.2 vs 12.5 fps). **Conversions are free**; this position is simply a heavier view than the matrix's (Infection at this camera spot is not slower than Free-for-All in general: *the same room at a different place on the map doubles the GPU time*, 12 → 23 ms at Low; view position matters as much as any feature).
- **K victory celebration** (3 characters on the stage because 14 players tie for third; confetti pool 36 particles at Low, 90 at Medium): Low 54.0 fps / GPU 10.3 ms, Medium 24.7 fps / GPU 29.7 ms. That is the same as the scene without the celebration; the celebration adds nothing measurable. Six simultaneous animated characters were not produced by this scenario (the podium trims shared ranks); the character cost below bounds it.
- **L repeated rounds:** see section 8 (lifecycle).

### Subsystem cost (isolation, Medium, 8 players, 1280×720, GPU ms of a 28.8 ms frame)

Parts of the scene were hidden one at a time from the page (benchmark only; `isolate.json`). Draw/triangle deltas from `renderer.info` are noisy and are in the JSON only.

| Subsystem | GPU ms saved when removed | Share |
|---|---|---|
| Town geometry and shading (`SmallTown`) | 21.3 | 74 % |
| Sun light incl. its shadow pass (`DirectionalLight`) | 11.6 | 40 % (overlaps the next row) |
| Shadows off (pass + sampling) | 8.4 | 29 % |
| Sky | 2.4 | 8 % |
| Christmas decorations | 1.8 | 6 % |
| Snowfall points | −0.2 (noise) | 0 % |
| Each remote character (×8) | −0.4 … +0.0 (noise) | < 2 % in total |
| Each power-up (×12), snowball supplies, flames | within ±0.5 | ≈ 0 |

Presets at equal resolution (`isolate.json`): Low 960×540-viewport (720×405 canvas) 6.6 ms; Medium at 960×540 18.1 ms; Medium at 1280×720 28.8 ms; High 1280×720 36.8 ms; Low at 1280×720 (960×540 canvas) 10.4 ms. Medium's cost is roughly proportional to pixels (resolution) plus about 10 ms of features (shadows, MSAA) at 960×540 relative to Low.

CPU side (2–3.5 ms per frame at 16 players) is about 1.5 ms base plus about 0.13 ms per remote character. **The game is GPU/fill-bound, not CPU-bound.**

Not isolated individually: antialiasing alone, character accessories, HUD DOM updates, species ability effects (cost invisible at this resolution of measurement).

## 4. Auto graphics (`auto.json`)

One page in Auto with 8 players; phases of 40 s: normal 1280×720 → heavy 1920×1080 (2.25× pixels) → back → CPU ×6 throttle.

| Phase | Behaviour | Result |
|---|---|---|
| Initial | Medium features, scale 1.0 (shown as "medium", software false) | first adjustment after 1 s |
| Normal | scale 0.88 → 0.75 (the floor), 1 change | 960×540 canvas at ~37.6 fps; accepts ≥ 30 fps once at the floor |
| Heavy | 0.75 → 0.51 (minimum 0.5), 2 changes in 41 s | ~30.8 fps, Medium features kept |
| Recovery | 0.51 → 0.75, 4 changes | ~37.9 fps |
| CPU ×6 | 0 changes | ~35.7 fps |

The controller is stable (0–4 changes per 40 s phase, no oscillation), responds within 1–2 s and recovers within 4 s. CPU throttling had no effect, as expected for a GPU-bound game; **CPU throttling does not reproduce a weak mobile GPU.** The weakness is the policy: once the frame rate is ≥ 30 it keeps Medium features (shadows, MSAA) at 0.75 scale instead of dropping to Low features, which would reach about 58 fps here. Features only drop when fps < 28 for three windows. Handheld cap verified in section 9.

## 5. Loading and assets

Build (`assets.json`): `dist/` is 23.8 MB, but only 6.3 MB is ever transferred: `models/town.glb` (16.8 MB, the unoptimized original) is deployed and **never requested**. Transfer, cold cache, loopback, gzip as the server sends it:

| Item | Raw | Transferred |
|---|---|---|
| `town-optimized.glb` | 5.95 MB | 5.95 MB (not compressible) |
| main JS (`index-*.js`) | 1.29 MB | 379 kB gzip (327 kB brotli) |
| Basis transcoder wasm + js | 527 + 58 kB | 248 + 15 kB |
| CSS | 83 kB | 17.8 kB |
| `index.html` | 30 kB | 7.7 kB |
| icons (4 PNG) | 283 kB | requested only by the manifest/installer |
| audio | 0 (all sounds are synthesized in the browser) | 0 |

By phase (cold): welcome 9 requests, 6.32 MB (everything above); lobby, customization, joining, round loading, gameplay, results: **0 further network requests**. So nothing is loaded lazily after the welcome screen; the optimized model is the whole cost. The server sends gzip only (no brotli); the model is served `Cache-Control: no-cache` + ETag (revalidated on every visit), only `/assets/*` is cached immutably.

Largest JavaScript modules: not measured (no bundle analyzer is installed and none was added); the single 1.29 MB chunk is dominated by three.js. Vite warns about the chunk size.

Loading times (`loading.json`; 5 samples local, 3 throttled; median / p95, ms):

| Profile | Cold first playable | Warm first playable | Town download (cold) | Town parse+processing | After town until playable |
|---|---|---|---|---|---|
| Local | 2166 / 3530 | 2166 / 2250 | 261 | 677 | 1934 |
| Broadband (40 Mbit, 20 ms) | 3720 / 3723 | 2258 / 2288 | 1548 | 777 | 2162 |
| Mobile 4G (9 Mbit, 170 ms RTT) | 9613 / 9782 | 4033 / 4247 | 6487 | 1487 | 3126 |

Where the time goes: on loopback 90 % of the time is **not** network. The town model parse/processing is about 0.7 s, and a further 1.9 s (character construction, shader compilation, texture upload, setup; not separately instrumented) passes after the model arrives; long tasks total about 1.5 s with one task of about 1.0 s. On the mobile profile the transfer (6.5 s) dominates, and the warm load is still 4.0 s because the model is revalidated and the CPU work (parse 1.0 s + 3.0 s) remains. A slower phone CPU will stretch the CPU parts.

Transitions (local, 5 samples; median / p95 ms): create room 558 / 592; join room 232 / 243; loading→countdown 72 / 170 (the map is already loaded); countdown 2988 (the game's own 3 s countdown); rematch to active 3522 / 3535 (countdown + about 0.5 s); return to lobby 1263 / 1368. Map loading and the first playable frame are in the table above.

## 6. Server capacity (`server.json`, simulated clients)

Each workload: fresh server, bots walking circles at ~13 Hz with a swing every ~2.5 s (about 12.8 position messages/s per client), 10 s warm-up then 30 s steady. CPU is % of one core.

| Workload | Players | CPU mean / max | ELU | Loop delay p50/p95/p99 ms* | RSS MB | Heap MB | In per client msg/s, KB/s | Out total KB/s | Create+join ms |
|---|---|---|---|---|---|---|---|---|---|
| 4 × 1 FFA | 4 | 1.7 / 4.7 | 0.02 | 15.5/16.5/19.0 | 64 | 14.3 | 41, 2.9 | 12 | 236 |
| 8 × 1 FFA | 8 | 4.8 / 17.1 | 0.04 | 15.4/16.2/17.2 | 66 | 14.6 | 95, 6.7 | 54 | 477 |
| 16 × 1 FFA | 16 | 8.4 / 23.3 | 0.08 | 15.2/18.3/20.4 | 73 | 15.9 | 202, 14.4 | 230 | 859 |
| 16 × 1 AvZ | 16 | 9.1 / 20.1 | 0.09 | 15.2/17.2/20.4 | 72 | 17.1 | 200, 14.3 | 229 | 857 |
| 16 × 1 Infection | 16 | 9.9 / 38.5 | 0.08 | 15.3/16.2/19.4 | 72 | 15.2 | 198, 14.3 | 228 | 886 |
| 8 × 1 Infection | 8 | 4.0 / 13.8 | 0.04 | 15.5/16.2/18.1 | 66 | 14.6 | 93, 6.6 | 53 | 413 |
| 16 × 2 FFA | 32 | 13.4 / 23.4 | 0.12 | 15.0/17.7/20.6 | 79 | 21.0 | 201, 14.4 | 460 | 829 |
| 16 × 4 mixed modes | 64 | 21.3 / 26.1 | 0.22 | 15.5/18.3/34.8 | 81 | 17.9 | 199, 14.4 | 920 | 794 |

\*On Windows the measured loop delay has a ~15.6 ms floor (OS timer granularity); read p50 as "no delay" and use ELU (event-loop utilization) as the reliable load figure. The only value above the floor is the 4-room p99 (34.8 ms).

Warm-up (first 10 s) used 4.3–24 % CPU vs 1.7–21 % steady (e.g. 16 × 1 FFA 10.9 % vs 8.4 %; 4 rooms 24 % vs 21 %): a modest startup bump. Idle server: 65 MB RSS. After everyone left, RSS and heap stayed at the loaded values (rooms are closed by the cleanup timer after 60 s).

Capacity estimate (**estimate, extrapolated, not measured**): load is linear in rooms (about 5 % of a core per busy 16-player room on this shared machine). Single-core headroom to ~60–70 % CPU suggests roughly 10–12 busy rooms (about 160–190 players) on one process of this machine, which would send about 2.5 MB/s (20 Mbit/s). The server's configured defaults (64 players, 32 rooms) are well inside that; the practical ceiling is outbound bandwidth before CPU.

## 7. Network (`net.json`)

Payload bytes are JSON lengths of Socket.IO events (framing and WebSocket headers excluded, so the wire is a little larger). 16 simulated clients in one room.

| Phase | Received per client | Notes |
|---|---|---|
| Idle in a round | 0 msg/s, 0 KB/s (peak 3.5 KB in one second) | the client sends nothing when it stands still (delta suppression exists) |
| Everyone walking | 192 msg/s, 13.8 KB/s (peak 14.4 KB/s); sends 12.8 msg/s, 0.85 KB/s | `player:moved` is 99 % of the traffic; 74 B per message |
| Walking + swings | 201 msg/s, 14.2 KB/s | `player:swung` 8 B, `radar:ping` 46 B (about 5/s per client here) |
| Lobby burst (15 joins + 48 ready toggles) | 181 KB per client in total | every change sends the full `room:state` (3.3 KB) to all 16 |
| Infection, 8 conversions | each 100 B `player:converted` + a **3.7 KB `room:state` to everyone** | 30 KB per client for 8 conversions |
| End of round | one `room:state` of 7.7 KB (with the new statistics/awards) | |
| Reconnect (new connection, same session, into a running round) | `world:init` 5.0 KB + `room:state` 3.6 KB (8.6 KB once) | no other message in the next 2.5 s while the others stood still |

Scaling: messages per client grow with (players − 1) (position relay is O(N²) per room: 3,200 msg/s leave the server for one 16-player room, 12,800 for four rooms). Server outbound is 230 KB/s per 16-player room (1.8 Mbit/s) and 920 KB/s for four.

Conditions (`net-conditions-*.json`; a TCP proxy delays Socket.IO connections between the page/bots and the server, one-way; CDP network emulation does not affect WebSockets):

| Condition | Event ack (median ms) | Remote drawn behind true path (median / p95 s) | Local swing starts (ms) | Swing seen by another player (ms) | Recovery from a 2 s blackout |
|---|---|---|---|---|---|
| Local | 1.2 | 0.08 / 0.40 | 29 | 2.7 | 4.1 s, round still active |
| 60 ms one-way | 138 | 0.21 / 0.53 | 20 | 139 | 2.9 s |
| 150 ms one-way | 316 | 0.39 / 0.72 | 30 | 342 | 4.9 s |
| 60 ± 50 ms jitter | **not measured** (the harness hung twice; see limitations) | | | | |

Local input and the local swing animation never wait for the network (20–30 ms = about 1–2 frames, independent of delay); remote players are drawn about 0.08 s (local) to 0.4 s (300 ms RTT) behind their true position, which includes the game's own interpolation delay; stalls (frames with no remote movement while it moves) are ~21 per 8 s at every delay, so they are not network-driven (frame pacing). The page rejoined the same room and round after each 2 s blackout in 3–5 s. The proxy adds a constant ~15 ms timer floor per direction on Windows.

## 8. Audio, memory and lifecycle

**Audio** (`audio.json`; 16 nearby walking players): the engine started about 36 sounds/s (almost all remote footsteps), limited 1.9/s, stole 70 voices in 20 s, peaked at 10 simultaneous voices (median 8) in normal play; a worst-case burst of 72 sounds (every effect three times plus the victory tunes) was held to the 24-voice cap (20 limited, 48 stolen, 8 never started) in 2.6 ms of calls and fell back to 7 voices 4 s later. All sounds are pre-synthesized: 59 buffers, 8.2 MB, stable; no synthesis during play. **The synthesis itself takes about 1.4 s once, when audio starts** (`renderMs`). *(Correction, Phase 3.18.2B: that 1.4 s is the sum of the asynchronous render times, mostly on the audio thread. The main thread only builds the graphs, about 250 ms in total in slices of at most 6 ms, never a 1.4 s stall; see section 14.7.)* Frame CPU with sound on vs muted: 2.91 vs 2.74 ms (+0.17 ms). The Web Audio node count is not readable from the page; voices and loops (2) are the proxies. Footstep voices stayed bounded with 15 remote players.

**Client lifecycle** (`lifecycle.json`; 15 min, 8 cycles; one rendered page at Low; each cycle: two Free-for-All rounds with mini-map open/close, abilities, celebration and a rematch; an Infection round in which the page is converted; a reconnection inside a round; each ending in leaving the room; 24 rooms): JS heap after a forced GC at cycle ends 61.4, 61.6, 61.5, 61.5, 61.6, 61.8, 61.7, 61.9 MB (slope +0.06 MB per cycle); textures 10 and shader programs 40 constant; audio voices 0, loops 2, buffers 8.2 MB constant. **Geometries rose in two steps, 152 → 166 (cycle 1) → 178 (cycle 5) → 179** (slope +2.4 per cycle but not linear: stepwise, bounded, probably geometry created the first time a given look/species is seen; not confirmed). No failures of any step were recorded in the run's events apart from the first smoke run's harness mistakes.

**Server memory** (`lifecycle.json` for the server; `server-soak.json` with forced GC): in the page soak the server's heap drifted 15.5 → 18.6 MB and RSS 67 → 73 MB over 15 min without forced GC, so it was re-measured with a server started under `--expose-gc` over 60 short-lived rooms of 8 players (all three modes): heap after GC 13.0 → 14.45 (first 10 rooms) → 14.61 MB at room 60 (flat after warm-up, slope 19 KB/room is the early rise), RSS plateau 74–76 MB. **No sustained server growth found**; the 20-minute page drift was garbage-collector timing. This is evidence over 15 minutes and 84 rooms, not proof for hours.

Not measured: a 20–30 minute session (15 minutes was run), listener and timer counts (not observable from outside the page), Web Audio node counts.

## 9. Mobile (emulated; `client-mobile-*.json`)

Phone emulation in the same desktop Chrome (touch UI on, `isMobile`), 8 and 16 players, walking, Low and Auto, 15 s: all 12 runs hold **60 fps** (1 % low 41–59, longest frame ≤ 50 ms), draws 69–177. Canvas resolution caps verified: 844×390 landscape (DPR 3) Low = 633×292 (0.75 CSS scale), Auto = 1046×483 (1.24, within the 1.25 handheld cap); 390×844 portrait Low 292×633, Auto 483×1046; 360×640 DPR 2.75 Low 270×480, Auto 446×793. So the cap works and the physical pixel count (up to 1.17 MP in Auto) is far below the DPR-3 native size. **These runs say nothing about real phone GPUs, thermals, memory or browsers**: they use the same desktop GPU with a small viewport. Touch-controller overhead, multi-touch, orientation changes and Infection/victory on a phone were not benchmarked here (the existing mobile regression suite covers function, not performance).

### Physical-device benchmark checklist (Android and iPhone)

1. Use a production build over HTTPS or the LAN (`npm start`, other device on the same Wi-Fi); a mid-range and a low-end phone if possible (e.g. 3–4 GB RAM Android, an older iPhone).
2. Settings → Graphics **Auto** first; note which tier and scale the FPS overlay (F key / "FPS" checkbox) shows after 30 s, then repeat with **Low**.
3. Record per run: device model, OS and browser version, battery level, power-saver off, screen brightness fixed, room temperature.
4. Scenarios, 60 s each: idle in town; walking and sprinting along a street; camera swinging with the right thumb while walking; 8 and 16 players (`node tools/mp-bots.mjs` can supply bots); an Infection conversion; the victory celebration; open/close the full mini-map; rotate portrait ↔ landscape twice; background the tab for 10 s and return.
5. Record: average and lowest FPS shown, visible stutters, the time from tapping Play to the first playable frame on mobile data and Wi-Fi, whether audio starts after the first tap and stays in sync, device heat after 10 minutes, and whether the browser reloads the page (memory pressure).
6. Remote debugging for numbers: Chrome `chrome://inspect` for Android (Performance panel, `window.koreez.perf()`), Safari Web Inspector on a Mac for iPhone.

## 10. Bottlenecks and priorities

| # | Finding | Sev. | Evidence | Proposed improvement | Expected benefit (estimate) | Complexity | Regression risk |
|---|---|---|---|---|---|---|---|
| 1 | Town shading/fill dominates the GPU: Medium 22 fps and High 19 fps on a weak GPU; Auto stays on Medium and gives 32–37 fps where Low gives about 58 | **P1** | section 3 and 4: town 74 % of GPU; Auto 37 fps vs Low 58 | Let Auto prefer 60 fps by dropping shadows/MSAA before accepting 30 fps; reduce town fragment cost (cheaper materials/fog/far plane at Medium) | Auto at about 55–60 fps on this class of GPU instead of 32–37 | Medium (policy) / High (assets) | Low / Medium (look changes) |
| 2 | Heavy cold start: 6.3 MB, 2.2 s local, 9.6 s on a 9 Mbit link; 1.0 s long task and ~1.5 s of long tasks | **P1** (mobile networks) | section 5 | cache the model immutably under a hashed name (warm 4G 4.0 s → about 2.5 s), serve brotli (about 0.1 s on 4G), split the 1.29 MB bundle, move character/shader setup off the first frame, do not ship `town.glb` | warm visits about 1.5 s faster on 4G; cold loads barely change from brotli (about 0.1 s on 4G; the model dominates) | Medium | Low |
| 3 | Same-place cost spread: the same quality costs 2× GPU at some map positions; evening +25–30 %, winter-off slower | P2 | sections 3 | profile heavy view spots; fix the winter-off look; reduce evening overdraw | the worst-case spots toward the average | Medium | Medium |
| 4 | Position relay is O(N²): 192 msg/s and 14 KB/s per client at 16 players, 99 % of traffic | P2 | section 7 | batch moves per tick per client, compact encoding, interest filtering by distance | about 2–3× fewer bytes (estimate), same message-count reduction by batching | Medium | Medium (touches protocol, interpolation) |
| 5 | Full `room:state` snapshots: 3.3 KB per ready toggle, 3.7 KB per conversion, 7.7 KB at results, sent to everybody | P2 | section 7 | diffs or small events (ready, converted) | 16-player lobby burst 181 KB → < 20 KB; conversions −30 KB per 8 | Medium | Medium |
| 6 | Audio start-up synthesis: about 1.4 s (corrected in 3.18.2B: about 250 ms main thread, rest on the audio thread) | P2 | section 8 | chunk the synthesis across idle frames or after the first interaction | removes a ~1.4 s stall on slow phones | Low–Medium | Low |
| 7 | Movement-time hitches at Low: 1 % low 30 fps vs 54 idle | P2 | section 3 | profile (shadow cache re-render, tile streaming, GC); not isolated | smoother walking | Low | Low |
| 8 | Remote movement rendered 0.1–0.4 s behind, with ~21 stalled frames per 8 s at any latency | P3 | section 7 | none yet; characteristic of the interpolation delay | — | — | — |
| 9 | Geometry count steps 152 → 179 across cycles | P3 | section 8 | confirm whether it is lazily created per look; cap or pool | tidiness | Low | Low |
| 10 | Server: event-loop-delay probe floor, bandwidth ceiling before CPU | P3 | section 6 | none needed now | — | — | — |

No P0 was found: nothing blocks practical gameplay or causes instability in these measurements.

## 11. Not measured, and limitations of this audit

- Real mobile hardware and browsers; Safari/Firefox; a non-weak GPU (a modern GPU would remove the P1 rendering finding's severity on desktop).
- Jitter condition (60 ± 50 ms): the harness hung twice in the page-load phase; the other three conditions ran. Touch-joystick and multi-touch overhead, orientation changes on a phone, per-phone Infection and victory scenarios.
- The effects of antialiasing alone, accessories and HUD DOM updates were not isolated; Winter-off slowness and the movement hitch were not explained.
- Largest JS modules (no analyzer); precise split of the 1.9 s between shader compilation, character construction and texture upload.
- A 20–30 minute client session (15 min was run) and server soak of hours; listener/timer counts; Web Audio node counts.
- Server numbers share the CPU with the bots and the browsers on a 4-core machine; WebSocket frame overhead is excluded from byte counts; position messages from bots are sent at ~13 Hz, the real client at about 15 Hz while moving.
- The Windows timer floor affects the event-loop delay and the proxy's delays (about 15 ms per direction).

## 12. Reproducible commands

All tools are in `tools/performance/` (see its README). Production build first (`npm run build`). Run them one at a time on an otherwise idle machine.

```
node tools/performance/env.mjs                         # environment.json
node tools/performance/assets.mjs                      # build sizes and transfer by phase
node tools/performance/client.mjs --players 1,4,8,16 --quality low,medium,high,auto --scenario walk
node tools/performance/client.mjs --players 16 --quality low,medium --scenario idle,walk,sprint,classic,evening,minimap-hidden,minimap-expanded,abilities --seconds 15 --warmup 6
node tools/performance/isolate.mjs                     # subsystem isolation, preset comparison
node tools/performance/auto.mjs                        # Auto graphics phases
node tools/performance/special.mjs                     # victory celebration (Infection conversions until Phase 3.19.2)
node tools/performance/client.mjs --mobile --viewport 844x390 --dpr 3 --players 8,16 --quality low,auto
node tools/performance/loading.mjs                     # cold/warm loads, three network profiles, transitions
node tools/performance/server.mjs                      # server capacity matrix
node tools/performance/net.mjs --part bandwidth        # bandwidth by phase
node tools/performance/net.mjs --part conditions --cond 0   # latency conditions (0..2; 3 = jitter hangs)
node tools/performance/audio-perf.mjs                  # audio voices, burst, CPU cost
node tools/performance/lifecycle.mjs --minutes 15      # client + server soak (JSON samples)
node tools/performance/server-soak.mjs --rooms 60      # server memory with forced GC
```

Every script starts and stops its own production server (ports 3330–3341) and its own Chrome, writes JSON to `docs/performance/results/`, discards the warm-up, and disconnects its simulated clients on exit.

## 13. Phase 3.18.2A — adaptive graphics (Auto)

Implemented on `feature/aliens-vs-zombies` on top of `02b0c0e` (uncommitted). Scope: the Auto graphics policy only. Loading, caching, audio, networking, gameplay, balance and the town model are unchanged. Raw data: `docs/performance/results/phase-3.18.2a/` (`before/` = the `02b0c0e` build, `after/` = this phase's build, same machine, same commands, run one at a time). `summary.json` collects the key before/after numbers, the thresholds and the simulation results, each labelled as below.

Four kinds of evidence are used below. They are labelled everywhere and must not be mixed up:

| Label | What it is | What it can show |
|---|---|---|
| **Measured** | real rendering on the home computer's RTX 4060 | behaviour and frame times on a capable GPU |
| **Emulated** | the same RTX 4060 with an invisible extra full-screen pass whose GPU time is held (closed loop, by the GPU timer) at the HD 5450's cost for the current resolution and features (`tools/performance/gpu-model.mjs`, fitted to the audit's `isolate.json`) | how Auto reacts to a weak-GPU cost profile; **not** the HD 5450's real frame rate |
| **Simulated** | the controller alone in Node, with modelled devices and 60 Hz vsync (`tools/tests/adaptive-quality.mjs`) | decisions, timing, oscillation, edge cases; deterministic |
| **Estimate** | reasoning from the above | marked as such |

### 13.1 Environment (home computer, not the audit machine)

| | |
|---|---|
| CPU | Intel Core i5-12400, 6 cores / 12 threads |
| GPU | NVIDIA GeForce RTX 4060, driver 32.0.16.1088, via ANGLE/Direct3D 11; WebGL 2, GPU timer available |
| RAM / OS | 15.7 GB, Windows 11 Pro 10.0.26300 |
| Display | 1920×1080 at 60 Hz |
| Browser | Chrome 158.0.8127.108, headless, same flags as section 2 |
| Node | v22.22.3 |

(`environment-home.json`.) This GPU is many times faster than the audit's AMD HD 5450: **frame rates here are not comparable with sections 3–4**, and an RTX 4060 at 60 fps says nothing about the HD 5450. CPU throttling was not used to stand in for a weak GPU (section 4 already showed that it does not reproduce one); the weak-GPU runs use the emulated cost model instead.

**Cost model (Emulated).** GPU ms = Σ (fixed + slope × megapixels) over the active parts: Low base 1.7 + 16.7/Mpx; shadows 1.2 + 7.3/Mpx; MSAA 0 + 1.25/Mpx (assumed split); Medium effect detail 1.4 + 1.25/Mpx (assumed split). It reproduces `isolate.json`: Low 6.58 ms at 0.29 Mpx and 10.37 ms at 0.52 Mpx; Medium 18.1 ms at 0.52 Mpx and 28.8 ms at 0.92 Mpx; shadows off −8.4 ms. Check run: Medium 1280×720, 8 players → 34.5 fps at 28.7 ms GPU (target 28.7); Low → 60 fps at 10.37 ms. Limitation: the audit's walking matrix on the real card measured Medium at 34.7 ms GPU (the isolate camera spot 28.8 ms), so the emulation is **lighter than the real card while walking**, and its frame-to-frame variation is the RTX 4060's, not the HD 5450's. That is why the old Auto reaches about 55 fps average here but only 32–37 fps on the real card (section 4).

### 13.2 Why the Phase 3.18.1 Auto kept shadows and MSAA under pressure

The `02b0c0e` controller (`tools/tests/fixtures/AdaptiveQualityV1.ts`, verbatim): 1 s windows; frames over 0.25 s ignored; 1.5 s settle after a change; thresholds good 56, down 50, critical 28, recover 42 fps; resolution down by 12 % after 2 windows below 50 fps, down to a 0.75 floor; below the floor only when under 28 fps; up by 12 % after 4 windows at 56 fps or more; a failed upgrade set a 30 s ceiling. Features were a separate, last-resort step: **Medium → Low only after 3 consecutive windows under 28 fps at the minimum scale (0.5), and never back.**

1. **Features were not part of the normal ladder.** Under 50 fps it could only reduce resolution. At the 0.75 floor, anything from 28 to 50 fps was accepted, so shadows (8.4 ms, 29 % of the frame on the HD 5450) and MSAA stayed on while Low would have given about 58 fps.
2. **Vsync quantization.** On a 60 Hz display a frame takes 16.7, 33.3 or 50 ms. At 0.75 with Medium the real HD 5450 sat on the 30 fps step (32–37 fps averages), which is never under 28, so the feature drop never happened.
3. **No way back.** Once on Low features, Medium was never tried again in the session.
4. **MSAA changed mid-play.** The drop to Low applied the Low preset, whose `antialias: false` recreated the WebGL renderer at that moment, whatever the game was doing.
5. **No notion of loading or inactive pages.** Simulated: 30 s at 11 fps while loading took the old controller to Low features for the rest of the session (11 changes). Measured (RTX 4060, `auto-pressure.json`): 220 ms spikes every 1.5 s took it to 0.75 scale (3 changes, recovered only after the spikes stopped).
6. **Ceiling bug.** A failed upgrade set the ceiling to `scale − 0.001`, which rounds back to the scale that failed, so the same probe could repeat.
7. **Limits it cannot fix.** At a 30 fps cap or on a slow CPU it walked down to 0.75 and stayed there with no gain (Simulated).

### 13.3 What changed

`src/core/AdaptiveQuality.ts` (rewritten), `src/main.ts` (the Auto glue, safe moments, diagnostics), `src/core/RenderContext.ts` (renderer counter, `hasAntialias`). The manual presets (`src/core/quality.ts`) are unchanged.

**Tiers** (each a complete preset; resolution is separate):

| Tier | Shadows | Effect detail | What it changes |
|---|---|---|---|
| 0 Medium | 1024² cached | Medium | the Medium preset |
| 1 Medium, no shadows | off | Medium | the largest single cost: −8.4 ms of 28.8 (29 %) on the HD 5450 |
| 2 Low effects | off | Low | the Low preset's effects: snowflakes 650 → 260, decoration detail layer off, simpler snowman model, puff and confetti pools 160/90 → 64/36, far plane 300 → 170 m, anisotropy 4 → 1 |

**Downgrade ladder** (sustained poor frame rate only):
1. Resolution down to the **feature floor (0.85)**: nearly invisible and recompiles no shaders.
2. One tier down (at most twice).
3. Resolution down to the **quality floor (0.75**, Low's own pixel ratio; 0.7 on phones and tablets).
4. Only under 28 fps: resolution down to **0.5**.

So resolution never goes below 0.85 while a feature can still be dropped, and never below 0.75 just to chase 60 fps.

**Sequence verification.** On a 60 Hz display one step often shows no gain (28 ms and 21 ms of GPU work both show as 30 fps). The steps taken from a good state are therefore judged together:
- They are **proven** once the frame rate is 10 % above where the sequence started, for 2 windows.
- If the ladder runs out unproven for 2 windows, the limit is not rendering (a 30 fps power-saving cap, a slow CPU). The **starting settings are restored at once**, and downgrades are held back until the frame rate falls below 80 % of where it was blocked (or after 4 good windows).

**MSAA.** It can only change when the WebGL context is created.
- Auto asks for MSAA off **at most once per session**, and only after a proven downgrade sequence with features already reduced. It never turns MSAA back on by itself; manual Medium and High still have it.
- The page recreates the renderer only at a **safe moment**: welcome screen, lobby, round loading or countdown, the return to the lobby, or the pause menu open.
  - **Not during active play** (the cursor captured on desktop).
  - **Not during the results**, so the victory celebration doesn't stutter.
- Repeated recreation and context-loss loops are therefore impossible. `koreez.autoQuality().renderersCreated` exposes the count, and the tests assert it is 2 at most.
- Phones, tablets and software renderers start without MSAA, as before.

**Measuring.** 1 s windows. These are excluded from measurement:
- isolated spikes inside a window: a frame over max(50 ms, 2.5 × the window median), as long as such frames are at most 10 % of the window's frames;
- frames over 0.25 s;
- a hidden tab, or a gap of 1 s or more (measuring restarts after a 1 s settle);
- the round loading screen, the return to the lobby and the results (the celebration is a short, different view);
- frames in which the lobby's character pictures were drawn;
- the settle after a change: 1.5 s (resolution), 2.5 s (tier), 3 s (renderer).

**Upgrades** go back up the ladder in reverse, one probe at a time:
- resolution back to the quality floor at ≥ 42 fps;
- otherwise everything needs ≥ 56 fps: 4 good windows for a resolution step, 8 for a tier;
- the first tier probe waits 30 s after a tier step down;
- resolution above 0.85 comes back only once the features are fully restored.

A probe fails if 2 poor windows follow within 10 s (below 50 fps; below 30 fps for the quality-floor recovery). It is then reverted and retried after 30 s, then 60 s, then 120 s, and after three failures in a row only every 10 minutes. A failed resolution probe makes the previous scale the ceiling, which fixes bug 6.

**Thresholds and the evidence behind them**

| Constant | Value | Why |
|---|---|---|
| good / down fps | 56 / 50 | unchanged from 3.18.1: at 60 Hz, 56+ is "on target" with vsync jitter; under 50 frames miss vsync regularly |
| critical fps | 28 | below the 30 fps vsync step: only then is resolution under 0.75 worth its blur |
| recover fps | 42 | unchanged: enough headroom to climb back to the quality floor |
| feature floor | 0.85 | 0.85² = 72 % of the pixels: about −6.8 of 28.8 ms at Medium 1280×720 on the HD 5450 model, before any feature is touched and without a recompile; visually close to 1.0 |
| quality floor | 0.75 (0.7 handheld) | Low's own pixel ratio; the phone floor of Phase 3.16.2 kept |
| bad windows: scale / tier / tier under 28 | 2 / 3 / 2 | a tier change recompiles shaders (a visible hitch), so it needs more evidence than a resolution step |
| good windows: scale / tier | 4 / 8 | upgrades slower than downgrades (hysteresis); a tier probe is the most visible change |
| minimum gain | 10 % over 2 windows | a design margin: well above the 56–60 fps jitter of an on-target window, well below the gain of any vsync step that rendering can buy (e.g. 30 → 40 fps average when a third of the frames make 60) |
| spike filter | > max(50 ms, 2.5 × median), ≤ 10 % of frames | removes a GC or compile hitch; a 0.6 s burst of slow frames (more than 10 %) still counts |
| probe window | 10 s, 2 poor windows | a failing shadow probe is visible for about 4.5 s (measured, below) |
| back-off | 30 → 60 → 120 s, then 600 s after 3 failures | bounds shadow flicker on a borderline device (Simulated: at most 4 feature changes after the first 5 minutes of a 20-minute run) while recovery remains possible |

**Features adapted, and why some are not**

| Feature | Auto | Evidence |
|---|---|---|
| Shadows on/off | tier 1 | largest single cost: 8.4 ms / 29 % (audit `isolate.json`) |
| Shadow resolution and update rate | not separately | Medium's map is already cached (re-rendered only when its area re-centres on the moving player or the decorations change); per-frame cost is the shadow *sampling*, which depends on pixels, not on the map size. Dropping shadows entirely is the lever that pays. The RTX 4060 measurement was inconclusive (13.6) |
| MSAA | once per session at a safe moment | assumed ≈ 1.25 ms/Mpx on the HD 5450 (not isolated in the audit); needs a renderer recreation |
| Pixel ratio | yes, within the floors above | the cost is about proportional to pixels (section 3) |
| Snowfall, decoration detail, particle pools, snowman detail, far plane, anisotropy | tier 2 (Low effects) | decorations 1.8 ms (6 %), sky 2.4 ms; snowfall and particles within noise (section 3) |
| Character accessories | **no** | characters cost < 2 % in total (section 3), and character visibility must not change |
| Evening lighting, Winter/Classic | **no** (player preferences) | evening costs +25–30 % (section 3); Auto compensates with the levers above |

**Phones, tablets, software rendering.** These start conservatively, as in Phase 3.16.2:
- Low effects, no MSAA, at 0.85× resolution (software renderers 0.6×);
- they never go above Low effects;
- resolution is capped at 1.25× (1.5× on desktop);
- the floor is 0.7×.

Touch controls, HUD, fullscreen and viewport code are untouched. Game speed, physics and networking are unchanged; Auto only changes rendering.

**Diagnostics**, off by default, with no new public UI:
- The existing FPS overlay (F key, or the "FPS" checkbox) now shows the tier, scale, MSAA and shadows, the transition count, the last change with its reason, and the last 5 window rates.
- `window.koreez.autoQuality()` returns:
  - the tier and level, the scale and limits;
  - the active features (shadows, map size, update mode, detail, far plane, pixel ratio, canvas, snowfall, decoration detail, evening, winter);
  - the recent windows and recent frame times, the transitions, the last change and its reason, and the last 24 changes;
  - the controller state (sequence, probe, block, back-offs);
  - whether this is a safe moment, whether Auto is measuring, and the renderer count.
- `koreez.autoFeed(fn)` is a test hook.

### 13.4 Before / after (same machine, same commands)

**Real GPU (Measured, RTX 4060; `client-matrix-720p.json`, `client-matrix-1080p.json`).** Low, Medium, High and Auto at 1, 8 and 16 players, walking, 1280×720 and 1920×1080:
- Every one of the 24 runs holds 60 fps before and after: p95 16.8–17.0 ms, p99 ≤ 17.1 ms, 1 % low ≥ 58.4.
- Auto stays at Medium with shadows and MSAA at full resolution, with **0 transitions**. No unnecessary degradation on capable hardware.
- Before, Auto at 1080p showed 1 % lows of 54.4 at 1 and 16 players. After, 58.6–58.8. This is a small, noise-level difference.
- GPU ms at 1080p (1.8–5.4 ms) varies by up to 2× between identical runs because of the GPU's power states. It is not used for comparisons.

| Auto, 1920×1080 | Before: avg / 1 % low fps, p95 / p99 ms | After | Setting at the end (both) |
|---|---|---|---|
| 1 player | 59.95 / 54.4, 16.9 / 17.0 | 60 / 58.8, 16.9 / 17.0 | Medium, shadows, MSAA, 1920×1080 |
| 8 players | 60 / 58.7, 16.9 / 17.0 | 60 / 58.5, 17.0 / 17.1 | same |
| 16 players | 59.95 / 54.5, 16.9 / 17.0 | 60 / 58.6, 17.0 / 17.0 | same |

Draw calls and triangles are unchanged per preset (Low 61–145 draws / 61–88k triangles; Medium 71–156 / 115–169k; High 172–258 / 197–289k).

**Weak GPU (Emulated HD 5450), Auto, 1280×720.**

`client-scenarios-emulated.json`: 16 players, 20 s warm-up, then 15 s measured.

| Scenario | Before: avg fps, p95 / p99 ms, frames > 33 ms, setting | After |
|---|---|---|
| idle | 54.6, 33.3 / 33.4, 20 of 820, Medium + shadows + MSAA, 0.75 (960×540) | 59.1, **16.8** / 33.3, 4 of 882, Medium no shadows, no MSAA, 0.85 (1088×612) |
| walk | 54.8, 33.3 / 33.4, 28 | 59.3, **16.8** / 33.3, 2 |
| Classic (winter off) | 54.8, 33.3 / 33.4, 17 | 58.5, **16.8** / 33.4, 9 |
| evening | 54.8, 33.3 / 33.4, 15 | 59.1, **16.8** / 33.3, 5 |
| mini-map expanded | 54.5, 33.3 / 33.4, 24 | 59.9, **16.7 / 16.8**, 1 (MSAA still on: an expanded map is not a safe moment) |
| abilities | 54.8, 33.3 / 33.4, 22 | 59.3, **16.8** / 33.3, 4 |

`client-emulated-hd5450.json`: walking, 1, 8 and 16 players, 20 s warm-up, then 20 s measured.

| | Before (avg / 1 % low, p95) | After |
|---|---|---|
| Low (manual) | 60 / 59.5, 16.8 | 60 / 59.4–59.5, 16.8 (unchanged) |
| Medium (manual) | 34.9–35.0 / 24.6–29.8, 33.4 | 34.6–34.7 / 29.7–29.9, 33.4–33.5 (unchanged) |
| Auto | 54.7–54.9 / 29.9, 33.3; Medium + shadows + MSAA at 0.75 | 56.0–56.6 / 24.8–27.7, 33.3; Medium no shadows at 0.85, MSAA off |

In the Auto rows the measured 20 s included the first shadow probe (1–2 transitions, and one long task of a shader recompile). That is why their p95 equals the old one and the 1 % low is lower. The scenario runs above start measuring later and show the settled state.

**Infection and victory (Emulated; `special-emulated.json`, 16 players, Auto).**

| Scenario | Before: avg / 1 % low fps, p95 / p99 ms, longest | After |
|---|---|---|
| J0 Infection, no conversions (control) | 50.9 / 14.2, 33.6 / 51.0, 121 ms; Medium + shadows + MSAA at 0.75 | 54.9 / 13.3, 33.3 / 49.9, 200 ms (the MSAA renderer recreation fell inside this measurement: see 13.6); Medium no shadows at 0.85 |
| J Infection with 12 conversions | 53.5 / 17.1, 33.3 / 50.0, 67 ms | 55.3 / 24.0, 33.3 / 33.4, 50 ms; 0 changes |
| K victory celebration | 52.5 / 20.0, 33.4 / 50.0, 50 ms | 49.2 / 20.0, 33.4 / 50.1, 50 ms; **0 changes** (Auto does not measure or change anything during the results) |

The celebration is a heavier view than play (GPU p95 about 41 ms in both builds) and is about as fast as before (49 against 52 fps over a 4–5 s sample, within the run-to-run spread). An intermediate build of this phase still measured during the results. In that build, Auto dropped to Low effects mid-celebration, and the shader recompile caused a 156 ms long task (longest frame 167 ms). That is why the results are now excluded from measurement and are no longer a moment for the renderer recreation.

**Phone (emulated device on the RTX 4060; `client-mobile-land.json`, 844×390 at DPR 3, Auto).**
- Before and after: 60 fps, p95 ≤ 17 ms, Low effects, no MSAA.
- Before, Auto had climbed to 1.24× (1046×483) within the 21 s run. After, 1.03× (869×401).
- The new controller raises resolution in probed steps of about 10 s each. It reaches the 1.25× cap after about 40 s (Simulated: "phone, fast GPU" ends at 1.24).
- This is the "start conservatively" requirement; the cost is a slightly softer first half-minute on fast phones.
- **This is not a phone measurement.**

**Auto under pressure (`auto-pressure.json`, one page per session, phases in order).**

| Session, phase (length) | Before: avg fps, p95 / p99 ms, changes, end state | After |
|---|---|---|
| Capable (Measured, RTX 4060), welcome (10 s) | 59.1, 16.9 / 17.0, 0, Medium 1.0 + MSAA | 59.5, 16.9 / 17.1, 0, same |
| … play (45 s) | 60, 17.0 / 17.0, 0 | 60, 16.9 / 17.0, 0 |
| … 220 ms spikes every 1.5 s (34 s) | 53.5, 17 / 200, **3, down to 0.75** | 53.3, 17 / 200, **0**, Medium 1.0 + MSAA |
| … frozen tab (6 s), then 20 s | 2 changes (recovering from the spikes) | 0 changes |
| Weak (Emulated), welcome (15 s) | 50.4, 33.4 / 33.5, 1, Medium at 0.76 + shadows + MSAA | 48.6, 33.4 / 50.3, 3: 0.85 at 3.5 s, shadows off at 8.1 s, MSAA off at 12 s (welcome screen = safe moment) |
| … lobby (4–5 s) | 50.6, 33.4 / 66.6, 0 | 57.0, 16.8 / 50.0, 0 |
| … play under pressure (60 s) | 53.0, 33.3 / 33.5, 0 | **57.5, 16.8** / 33.4, 4 (two failed shadow probes at 38 s and 73 s, each reverted after about 4.5 s) |
| … results break (15–16 s) | 52.8, 33.3 / 50.0, 0 | 56.6, 16.9 / 50.0, 0 |
| … second round under pressure (45 s) | 53.2, 33.3 / 33.4, 0 | **57.5, 16.8** / 33.4, 0 (probe backed off to 120 s) |
| … relief: emulation off (120 s) | 60, 17 / 17, 3, back to Medium 1.0 + MSAA | 60, 16.8 / 16.8, 3: shadows back at 147 s, 0.94 at 157 s, 1.0 at 168 s; MSAA stays off |

**Controller simulation (Simulated; `controller-simulation.json`, 47 checks pass).**

| Device model | Old controller (3.18.1), final state, fps | New controller |
|---|---|---|
| Capable GPU | Medium, 1.0, MSAA, 60, 0 changes | same, 0 changes |
| HD 5450 model | Medium at 0.75 with MSAA, **30 fps** | Medium no shadows at 0.85, MSAA off at 12.7 s, **60 fps** (11 changes, the last at 268 s) |
| HD 5450 model, MSAA only in breaks (safe moment every 200 s) | — | 58.9 fps |
| 120 s pressure, then relief | back to 1.0, MSAA | Medium and 1.0 again 40 s after relief (MSAA stays off) |
| 230 ms spikes every 1.2 s | 0 changes | 0 changes |
| 30 s at 11 fps while loading | **Low effects for the rest of the session**, 11 changes | 0 changes |
| 30 fps cap / CPU-bound 24 ms | stuck at 0.75 | tries the ladder once, finds no gain, restores Medium 1.0 with MSAA (5 changes), holds |
| weak GPU (2.2 × the model) | Medium at 0.55 with MSAA, 30 fps | Low effects at 0.75, 30 fps (the best achievable) |
| very weak GPU (3.5 ×) | Low at 0.5, 30 fps | Low at 0.59, 30 fps |
| borderline device, 20 min | — | settles at 60 fps; ≤ 4 feature changes after the first 5 min |
| phone, fast / slow GPU | — | 1.24× at 60 fps / 0.7× at 59.6 fps |

### 13.5 Targets (engineering targets, not guarantees)

| Target | Result |
|---|---|
| About 60 fps on capable hardware | met. Measured RTX 4060: 60 fps, Auto keeps Medium + shadows + MSAA at full resolution with 0 transitions |
| A stable 30 fps or better on weak hardware | met in emulation and simulation (HD 5450 model: about 59 fps settled; 3.5 × weaker: 30 fps). **Not measured on the real HD 5450** |
| Auto approaching Low when Medium cannot be sustained | met: Medium without shadows, then Low effects. Resolution stays ≥ 0.85 while features remain |
| Better p95/p99 | p95 33.3 → 16.8 ms in every settled emulated scenario; p99 33.4 → 33.3 ms, fewer frames over 33 ms (15–28 → 1–9 per 15 s) |
| No unnecessary degradation | 0 changes at 60 fps, under spikes, during a frozen tab and while loading. Restores the settings when a cap or CPU limits the frame rate |
| No repeated visual instability | at most 1 renderer recreation per session; failed probes back off up to 10 min. Measured cost: a shadow probe that fails is visible for about 4.5 s, twice in the first 3 minutes under constant pressure |

### 13.6 Trade-offs, remaining bottlenecks, limitations

- **Shadow probes on a borderline device.**
  - Auto retries shadows after 30, 60 and 120 s, then every 10 min.
  - Each failed probe shows shadows for about 4.5 s and costs a shader recompile, a one-frame hitch of about 150 ms on the RTX 4060 (Emulated).
  - The GPU timer could predict the headroom instead of probing; that is not done yet.
- **Every tier change recompiles shaders** (one long frame). That is why tier changes need more evidence than resolution changes, and why the results screen is not measured.
- **MSAA stays off for the rest of the session** once Auto has dropped it, including after recovery. A reload or a manual preset restores it.
- **The order is fixed** (resolution to 0.85 → shadows → Low effects → resolution). A device whose limit is in the effects rather than the shadows still drops shadows first. The audit's numbers make this the right default.
- **The town remains the dominant cost** (74 % of the GPU frame on the HD 5450). Auto works around it; cheaper town materials or geometry (finding 1's second half) and the remaining findings 2–10 are untouched by this phase.
- **Phones stay on Low effects.** Only resolution adapts there, as before. Whether a modern phone could run Medium is unknown until physical devices are measured.
- **Emulation.** It is lighter than the real HD 5450 while walking (13.1). The real-card result is likely to be worse than the emulated "about 59 fps", but better than the old 32–37, because Medium without shadows and MSAA at 0.85 costs about 15 ms on the model, against 18 ms for the old Medium with both at 0.75. This is an estimate.
- **Feature costs on the RTX 4060 are inconclusive** (`features-rtx4060.json`). The baseline varied between 0.5 and 5.6 ms between toggles, more than any single feature's cost, because of GPU clock changes. All features together fit in under 6 ms of a 16.7 ms frame at 1080p. The audit's HD 5450 isolation stays the evidence for the order.
- Headless benchmark pages do not capture the cursor. They show the pause menu, which is a safe moment, so the emulated runs drop MSAA during measurement. In real desktop play it happens at the next pause, loading or countdown.

### 13.7 Physical mobile devices (still required)

Nothing in this phase was measured on a phone. Use the section 9 checklist, plus:
1. With the FPS overlay on, record what Auto settles on after 30 s and after 3 minutes (tier, scale, last change, transition count).
2. Record whether the scale reaches the 1.25× cap on a fast phone, and how long that takes.
3. On a slow phone, check that the scale stops at 0.7 rather than oscillating, with no repeated transitions after the first minute.
4. Background the tab for 10 s and lock and unlock the phone: no transition should follow.
5. Run a 10-minute session to see whether thermal throttling causes a late downgrade, and whether it recovers.
6. Repeat with Low and Medium manual presets for comparison.

### 13.8 Commands (this phase)

```
npm run build
node tools/tests/adaptive-quality.mjs [--verbose] [--json]   # controller, deterministic (no browser)
node tools/tests/adaptive-graphics.mjs                       # Auto in the real game (own server, port 3345)
node tools/performance/env.mjs --out phase-3.18.2a/environment-home.json
node tools/performance/client.mjs --players 1,8,16 --quality low,medium,high,auto --scenario walk --out phase-3.18.2a/after/client-matrix-720p.json
node tools/performance/client.mjs --players 1,8,16 --quality low,medium,high,auto --scenario walk --viewport 1920x1080 --out phase-3.18.2a/after/client-matrix-1080p.json
node tools/performance/client.mjs --emulate hd5450 --players 1,8,16 --quality low,medium,auto --warmup 20 --seconds 20 --out phase-3.18.2a/after/client-emulated-hd5450.json
node tools/performance/client.mjs --emulate hd5450 --players 16 --quality auto --scenario idle,walk,classic,evening,minimap-expanded,abilities --warmup 20 --seconds 15 --out phase-3.18.2a/after/client-scenarios-emulated.json
node tools/performance/special.mjs --quality auto --emulate hd5450 --out phase-3.18.2a/after/special-emulated.json
node tools/performance/client.mjs --mobile --viewport 844x390 --dpr 3 --players 8,16 --quality auto --seconds 15 --out phase-3.18.2a/after/client-mobile-land.json
node tools/performance/auto-pressure.mjs --out phase-3.18.2a/after/auto-pressure.json
node tools/performance/features.mjs --out phase-3.18.2a/features-rtx4060.json
```

The `before/` files came from the same commands run against a build of `02b0c0e`. The repository's server serves `dist/`, so the old build was produced from `git archive 02b0c0e` in a scratch folder, built with `vite build`, and copied into `dist/` for those runs. On the audit machine, add `--emulate` only where a weak GPU is to be modelled; on the real HD 5450, run the same commands without it.

## 14. Phase 3.18.2B — loading, asset caching and audio start-up

Base `b78f17e` (3.18.2A), uncommitted. Gameplay, networking, the town geometry and the characters are unchanged. Raw data: `docs/performance/results/phase-3.18.2b/` (`summary.json` collects the tables below; `before/` and `after/` hold every sample). **The "before" numbers come from a build of `b78f17e` made from `git archive` in a scratch folder and measured with the same scripts, on the same machine and browser, as the "after" numbers.** Machine: i5-7400, AMD HD 5450, Chrome headless (`environment.json`). Network profiles: loopback, broadband (40 Mbit) and 9 Mbit mobile ("mobile-4g") of `loading.mjs`.

### 14.1 What was wrong

- **Welcome waited for the town.** `start()` awaited the 5.95 MB model, its parsing and the collision build before it showed the welcome screen, so nickname entry was blocked by 94 % of the page's bytes and by a 1 s task.
- **The model was revalidated on every visit.** `public/models/town-optimized.glb` kept its file name, so the server's rule (`/assets/*` immutable, everything else `no-cache` + ETag) made it a conditional request each time (a 304 when warm, but a round trip and a decision on every start). The 16.8 MB original `town.glb` was copied into `dist/models/` and never requested.
- **Audio.** See 14.7.

### 14.2 What changed

1. **Welcome first, town in the background.** The model download starts at the very top of `start()` (it needs no WebGL context) and runs while the renderer, the welcome screen and the character previews are set up. The welcome screen, nickname entry, mode selection, the lobby and customization no longer wait for the town. When the bytes arrive the town is parsed and its collisions built in short slices (`src/core/slice.ts`, a 6 ms budget, yielding to the browser), then the world is assembled (`buildWorld`: controller, decorations, supply points, mini-map, shader compilation in slices) and revealed behind the welcome screen with a short fade. Until then a flat placeholder world stands in,; nothing in the interface depends on it.
2. **Round loading ensures readiness.** A game can only start (`world:init`) once the world is ready: the multiplayer layer holds the 21 game-world events until `setWorldReady()` and then replays them in order, so a round that starts while the town is still loading shows the loader with real progress (download bytes, then "building") and reports `round:loaded` only when the page can render the round. Nothing is dropped; a reconnect or a leave clears the held events.
3. **Progress.** A small chip ("Loading the town … %") appears only if the town takes more than 1.2 s, and a loader only when a round is waiting. The percentage is the real download fraction, then "building"; there is no fake progress. Reduced-motion users get no fade.
4. **Hashed model URL** and **production cleanup** (14.4).
5. **Audio** (14.7).

### 14.3 Before / after (medians; every sample is in the JSON)

Scripted user (`startup.mjs`): opens the page, types a nickname, presses Play, picks Free-for-All, creates a solo room, starts. **Welcome readiness is not gameplay readiness:** "nickname" is when typing works, "playable" is the first frame of an active round (it includes the server's fixed 3 s countdown and the round loading step).

| Cold visit | Loopback before → after | Broadband before → after | 9 Mbit mobile before → after |
|---|---|---|---|
| Bytes before nickname entry | 6.63 MB → 0.41 MB | 6.63 MB → 0.41 MB | 6.63 MB → 0.41 MB |
| Nickname entry interactive | 2129 → **415 ms** | 3575 → **516 ms** | 8693 → **1087 ms** |
| Mode selection ready | 2672 → 1101 ms | 4105 → 996 ms | 9220 → 1599 ms |
| Town ready (world revealed) | 2129 → 2267 ms | 3576 → 3187 ms | 8693 → 8371 ms |
| First playable frame (round active) | 7666 → **6862 ms** | 9166 → **6291 ms** | 14348 → **11477 ms** |
| Long tasks to nickname entry: blocking / longest | 1195 / 979 → 189 / 230 ms | 1227 / 1009 → 187 / 229 | 1249 / 995 → 183 / 229 |
| Long tasks to first playable: blocking / longest | 1220 / 979 → 792 / 230 ms | 1257 / 1009 → 759 / 229 | 1278 / 995 → 737 / 229 |

| Warm visit | Loopback | Broadband | 9 Mbit mobile |
|---|---|---|---|
| Nickname entry | 2066 → 407 ms | 2166 → 426 | 2602 → 585 |
| First playable frame | 7598 → 6739 ms | 7801 → 6907 | 8253 → 7102 |
| Model transfer | 300 B (a 304) → 0 B | same | same |

Individual cold samples (nickname / playable, ms). Loopback before: 3267/9045, 2004/7508, 2129/7666, 2033/7480, 2264/7783; after: 1044/8805, 403/6777, 415/6862, 420/6951, 401/6829. Broadband before: 4740/10318, 3500/9074, 3575/9166; after: 1147/8042, 504/6252, 516/6291. Mobile before: 8557/14181, 8693/14370, 8729/14348; after: 1045/11477, 1114/11650, 1087/11433.

- **The slow first sample.** In every series the first cold sample of a run is slower (before: 3267 ms vs about 2050; after: 1044 vs about 410; the same on the other profiles). It happens in both builds, so it is the first Chrome launch and cold disk/shader caches of the benchmark session, not the change. It is reported, not excluded.
- **First-playable gain is not just moved work.** The model download now overlaps the page's own start-up (script, WebGL context, previews) and the user's steps through the lobby instead of following them, so on a slow link the wait for the model is hidden behind steps the user takes anyway: -0.8 s on loopback (-10 %), -2.9 s on broadband (-31 %), -2.9 s on the 9 Mbit profile (-20 %). With no think time between steps (this script) the town itself is ready at about the same moment as before (2.3 s loopback), so the benefit is the overlap, not a faster town. A user who starts a round before the town has arrived (possible on the 9 Mbit profile, where it arrives at 8.4 s) still waits for it, now with a progress indicator instead of a blank page.
- **Mode selection** is ready 1.1 s after load instead of 2.7 s. In absolute terms it is slower than the nickname step because the background build competes for the CPU of this weak machine; see 14.5.
- The customize journey (`startup-customize.json`, before/after) shows customization ready at 3.43 s → 2.88 s on loopback (the live previews do not use the town).

### 14.4 Asset caching and the production build

- **Cache policy (server, unchanged code):** `/assets/*` (Vite's content-hashed bundles, the Basis transcoder and wasm, and now the town model) → `Cache-Control: public, max-age=31536000, immutable`; `index.html`, `manifest.json`, icons and audio → `no-cache` with a weak ETag (a revalidation, 304 when unchanged). No service worker.
- **Versioned URL.** `vite.config.ts` (`townAssets()`, a virtual module `virtual:town-assets`) copies the model into `assets/town-optimized-<sha256 first 12 hex>.glb` at build time, exports its URL (`TOWN_URLS`) and a version, and **removes `dist/models/`**, so the original `town.glb` is not deployed (16.76 MB). In development the module exports the plain `/models/town-optimized.glb` and `/models/town.glb` URLs: Vite's dev server and hot reload are unchanged (checked). The source files stay in `public/models/` and in git.
- **Verification (`tools/performance/cache.mjs`, 24 checks, all pass; `cache.json`):**
  - headers of the HTML, bundle, CSS, model, wasm and manifest;
  - `dist/` holds exactly one `.glb`, its name equals the SHA-256 of its content, no `models/` folder and no `town.glb`;
  - cold load in a fresh browser context: the model is requested once (5,954,252 bytes);
  - warm load in the same context, a new page: **no asset request at all**, the HTML revalidates with a 304, 0 B against 6.63 MB;
  - **a simulated deployment** (a second server behind the same origin: a changed model, a changed bundle, new file names): the HTML is re-downloaded (200, not stale), the new bundle and new model are downloaded, the old model is never requested, the unchanged wasm, transcoder and CSS stay cached; the next warm load requests nothing;
  - **every graphics preset** (low, medium, high, auto) requests the same hashed model once and reaches a playable world (the model does not depend on the preset).
- **Production build size:** 24,997,986 B → **8,246,470 B** (-67 %; the original `town.glb` was 16.76 MB of it). The main chunk is 1.30 MB (387 kB gzip), unchanged.

### 14.5 Does the background build disturb the interface?

Before the final change, mode selection saw long tasks of up to 480 ms while the town was being assembled. Fixes: the decorations are built through `ChristmasTown.prepare()` in slices, `buildWorld` yields between its steps, and the warm-up objects are created between yields. Result on loopback (think journey, where the user pauses 1 s per step so the interface is used during the build): the longest task from page load to mode selection fell from **479 to 225 ms** and the blocking time from 1000 to 703 ms. What remains are single WebGL shader compilations (one program link cannot be split) and WebGL context creation (about 450 ms on this GPU, before the welcome screen). Over the whole journey to the first playable frame the longest task is 230 ms against 979 ms before. Customization is not blocked by the town: its previews do not use it, and the customize journey shows no long task above 250 ms before the nickname step (a run on the build just before this last slicing change).

### 14.6 JavaScript

`tools/performance/bundle.mjs` (source-map composition, no dependency; `bundle.json`): the main chunk is 1.27 MB (375 kB gzip), 62 % of its source is three.js (before tree-shaking, so an upper bound), then the game: `src/world` 7 %, `src/ui` 7 %, `src/character` 6.5 %, `src/audio` 3.6 %, `src/fx` 1.9 %, `src/net` 1.9 %, socket.io 2.5 %. The soundboard and the audio analysis are already separate chunks (1.2 and 2.0 kB). The remaining candidates (victory celebration, detailed results, mini-map) are about 80 kB of source, about 3 % of the bundle. Measured cost of the whole bundle from the end of its download to the start of `start()` is about 120 ms warm on this machine, so deferring 3 % would save a few milliseconds and add a network request (a stale-tab 404 risk after a deploy). **Decision: no further code splitting.** The Vite 900 kB warning remains and is accepted.

### 14.7 Audio start-up

- **Correction of the audit.** The audit's "about 1.4 s synchronous" is the sum of the *asynchronous* render times of 132 `OfflineAudioContext` renders, which run on the audio thread. The main thread builds each graph (59 sounds, 132 renders including the variants) and measured **about 250 ms in total, no single build over 6 ms** (`audio-init.mjs`, before: 253 ms, longest 5.9 ms). Workers cannot help: `OfflineAudioContext` does not exist in them.
- **What changed.** `src/audio/soundTiers.ts` gives every sound a tier: 0/1 essential (interface, footsteps of every species and surface, jump, land, swing, round ticks and the core species abilities), 2 everything else, 3 victory, win and award sounds. `AudioEngine` runs a priority job queue with two lanes (`fx` and `bed` for music and ambience), promotes a sound to the front when something asks for it before it is ready, and spends at most a few milliseconds per slice. `GameAudio.prepareEssential()` runs right after the welcome screen is interactive, `prepareRest()` once the world is ready, in idle time. The synthesis code of each sound is unchanged; only when and in which order it runs differs.
- **Measured** (`audio-init.mjs`, 3 samples, loopback): main-thread graph building 253 → 261 ms (the total work is the same; it is now sliced and starts after the welcome screen is usable instead of competing with it), longest single build 5.9 → 5.7 ms, first sound ready 2304 → 661 ms after load (426 ms in the best sample), essential sounds ready about 2.3 s, all 132 renders done at 3.5–3.8 s (before 3.3 s, but started 1.9 s later). The audio-thread render time is longer (2.4 s against 0.85 s) because it now overlaps the town's shader compilation; it does not block the page. Honest summary: **the audio work was never a large main-thread cost; the change moves it out of the way of the welcome screen and guarantees order, it does not reduce the total.** Sounds are all ready long before a round can start (at least 3 s of countdown plus the loading step), and a sound requested before its buffer exists is promoted to the front of the queue (and counted in `stats.notReady`).
- **Preserved and tested:** `audio.mjs` 72/72, `movement-audio.mjs` 47/47 (one flaky timing check, see 14.8), species and surface footsteps, spatial audio, volume and mute settings, the mobile unlock on the first gesture.

### 14.8 Regression results

Production build, focused suites (the servers were started as the test README requires: `SOLO_TESTING=1`, `RESERVATION_MS=2500`, `MAX_POWERUPS=0` or `46`, `ROOM_CLEANUP_MS=4000`):

| Suite | Result |
|---|---|
| `tsc --noEmit` (client and server), `npm run build` | clean |
| `lobby.mjs` (welcome, nickname, create and join, ready, host transfer, reconnect, customization persistence) | all passed |
| `rounds.mjs` (rounds, countdown, slow loaders, rematch, reconnect) | 149/149 |
| `team-mode.mjs` (Aliens vs. Zombies) | 153/153 |
| `infection.mjs` (Infection) | all passed (175 checks printed as PASS) |
| `audio.mjs` / `movement-audio.mjs` | 72/72 / 47/47 on two of three runs |
| `adaptive-quality.mjs` / `adaptive-graphics.mjs` | 47/47 / 36/36 |
| `minimap.mjs` | 153/153 |
| `mobile.mjs` | 143 passed, 1 failed (pre-existing) |
| `display.mjs` | 128 passed, 5 failed (pre-existing) |
| `results.mjs` | 102 passed, UI part 2 times out (pre-existing) |
| `cache.mjs` | 24/24 |
| Offline exploration (page with no game server; "Explore the town offline", walking) | works, identical to the baseline |

**Pre-existing failures, identical on the `b78f17e` build run the same evening:** `mobile.mjs` "portrait team lobby: Ready and Leave pinned in view" (the room code is at y -10 here, -17 on the baseline); `display.mjs` five compact-landscape results layout checks; `results.mjs` UI part 2 times out waiting for the lobby's join button after 102 passing checks (already recorded for 3.18.2A). **One flaky check in this phase:** `movement-audio.mjs` "the sprint button plays at the faster cadence" failed once in three runs on the new build (47/47 in the other two, and on the baseline); it measures the spacing of soundboard steps in a 3 s window while idle synthesis may still be running, and I could not reproduce it. `infection.mjs` failed one reconnect-window check on a first run with a server missing `RESERVATION_MS=2500` (a setup error; it passed with the documented settings). Rematches are covered by `rounds.mjs`, `team-mode.mjs`, `infection.mjs`; mobile controls by `mobile.mjs` and `display.mjs`.

### 14.9 Adaptive graphics on the real HD 5450 (Task 1)

Auto, real GPU, no emulation, 8 players walking, 1280×720 window, final build (`hd5450-auto-real.json`; the earlier run on the 3.18.2A build is `hd5450-auto-real-3.18.2a-build.json`; the three presets, measured on the 3.18.2A build before the loading changes, are `hd5450-presets.json`). Office numbers from the audit: Low about 58, Medium about 22, High about 19, previous Auto 32–37 fps.

| Run | avg fps | p95 / p99 frame ms | Canvas and features at the end |
|---|---|---|---|
| Low (preset) | 58.5 | 16.8 / 33.4 | 960×540 |
| Medium (preset) | 23.9 | 50.1 / 50.1 | 1280×720, shadows, MSAA |
| High (preset) | 20.1 | 50.2 / 66.7 | 1280×720 |
| **Auto, welcome + lobby (town building in the background)** | 39.4 / 39.8 | 36 / 52 and 53 / 162 | 1088×612, no shadows, no MSAA |
| **Auto, playing 60 s** | **52.5** (last 10 s 53.8) | **34.7 / 36.0** | 1088×612, Low effects, no MSAA, no shadows |
| Auto, results 15 s | 47.8 | 35.3 / 36.0 | same |
| Auto, rematch 45 s | 51.4 | 34.9 / 35.6 | same |

Auto went from the previous 32–37 fps to about 52 fps (median frame 17.9 ms). Transitions in the first 52 s: scale 1.00→0.85 at 3.5 s, shadows off at 8.1 s, antialiasing off at 12.4 s, Low effects at 22.8 s, scale 0.77 at 38.7 s, back to 0.85 at 52.3 s. Auto does not reach Low's 58 fps (Low is 960×540 at 0.75 scale); it keeps a larger picture (1088×612) at 52 fps, with p95 34.7 ms (two refresh intervals at 60 Hz). The 0.77↔0.85 probe is repeated every 30–60 s and costs a short dip, as designed in 3.18.2A. The welcome screen runs at about 39 fps while the town is being built in the background (the same GPU compiles shaders and decodes textures); this is a start-up effect, and is shorter than the previous sequential load.

### 14.10 Remaining bottlenecks and limitations

- **GPU-bound rendering** on weak GPUs is unchanged (Auto is the answer, 52 fps here).
- **WebGL context creation** (about 450 ms) and the first shader compilations precede the welcome screen; moving the welcome screen ahead of the renderer would save about 100–150 ms of 415 ms and needs a larger restructure; not done.
- **A 9 Mbit visitor** still needs 8.4 s for the 5.95 MB model; the page is usable in 1.1 s and the town arrives behind the lobby. The server's round loading step waits at most 10 s (`ROUND_LOAD_TIMEOUT_MS`) for `round:loaded`; a visitor whose model has not arrived by then joins the running round late (the existing late-join path, with the held events replayed) instead of delaying the others. Networking was out of scope.
- **Stale tab after a deploy:** a tab that was open before a deploy may request an old hashed chunk that no longer exists (lazy chunks: the soundboard and analysis only); reloading fixes it. The model URL is inlined in the main bundle, so an old tab keeps working only while the old file exists.
- Not measured: physical phones, Safari, Firefox, throttled CPU.
- The first-sample outlier, the flaky audio timing check and the pre-existing failures above.
- `/d/town-baseline-dist` (a leftover copy of the old build outside the project) could not be deleted by the safety controls; it can be removed by hand.

### 14.11 Commands (this phase)

```
npm run build
node tools/performance/startup.mjs --label final --profiles local --samples 5 --out phase-3.18.2b/after/final-play-local.json
node tools/performance/startup.mjs --label final --profiles broadband,mobile-4g --samples 0 --throttled-samples 3 --out phase-3.18.2b/after/final-play-throttled.json
node tools/performance/startup.mjs --journey customize ...   # customization readiness;  --think 1 adds a 1 s pause per step
node tools/performance/cache.mjs                              # headers, cold/warm, simulated deployment, presets
node tools/performance/bundle.mjs                             # bundle composition
node tools/performance/audio-init.mjs --label after --samples 3 --out phase-3.18.2b/after/audio-init.json
node tools/performance/auto-pressure.mjs --sessions real --out phase-3.18.2b/hd5450-auto-real.json
PERF_APP_ROOT=<checkout of b78f17e with its own dist> node tools/performance/startup.mjs --label before ...
```

`PERF_APP_ROOT` makes `lib.mjs` serve another checkout's server and `dist/` (the old build for "before" runs, made from `git archive b78f17e`).
