# Performance audit and baseline — Phase 3.18.1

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

**Audio** (`audio.json`; 16 nearby walking players): the engine started about 36 sounds/s (almost all remote footsteps), limited 1.9/s, stole 70 voices in 20 s, peaked at 10 simultaneous voices (median 8) in normal play; a worst-case burst of 72 sounds (every effect three times plus the victory tunes) was held to the 24-voice cap (20 limited, 48 stolen, 8 never started) in 2.6 ms of calls and fell back to 7 voices 4 s later. All sounds are pre-synthesized: 59 buffers, 8.2 MB, stable; no synthesis during play. **The synthesis itself takes about 1.4 s of main-thread time once, when audio starts** (`renderMs`). Frame CPU with sound on vs muted: 2.91 vs 2.74 ms (+0.17 ms). The Web Audio node count is not readable from the page; voices and loops (2) are the proxies. Footstep voices stayed bounded with 15 remote players.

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
| 6 | Audio start-up synthesis: about 1.4 s main thread at first gesture | P2 | section 8 | chunk the synthesis across idle frames or after the first interaction | removes a ~1.4 s stall on slow phones | Low–Medium | Low |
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
node tools/performance/special.mjs                     # Infection conversions, victory celebration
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
