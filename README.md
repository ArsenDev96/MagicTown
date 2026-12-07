# Koreez Town — prototype (Phases 1–2, 3.0 axe, 3.1 knockout arena, 3.2 jump + sprint, 3.3 elevated surfaces, 3.4 nicknames, 3.5 power-ups)

A lightweight 3D browser experience: walk the Koreez mascot through an existing
low-poly town with a third-person camera, together with everyone else who opens the
same URL. Every Koreez carries a little woodcutter axe; tag other players with a swing to
score in a friendly knockout game.

Stack: **Vite + TypeScript + Three.js + plain HTML/CSS** in the browser, and a minimal
**Node.js + Socket.IO** server (in-memory only). No frameworks, physics engines,
databases or accounts.

## Run

Requires Node.js 22.18 or newer, which runs the TypeScript server directly.

```bash
npm install
npm run dev       # Vite (http://localhost:5173, LAN-exposed) + multiplayer server, together
npm run build     # type-check (client + server) + production build into dist/
npm start         # one server: dist/ + Socket.IO on http://localhost:3000 (LAN-exposed)
```

- `npm start` uses `PORT` (default `3000`) and `HOST` (default `0.0.0.0`). Example:
  `PORT=8080 npm start`, or `$env:PORT=8080; npm start` in PowerShell.
- `npm run dev` runs the multiplayer server on `127.0.0.1:3001`. Change it with `MP_PORT`.
  Vite proxies `/socket.io` to it, so the browser always talks to the page's own origin.
  The multiplayer server restarts automatically when `server/` or `shared/` change.
- `npm run dev:client` starts Vite alone. The game then shows **Offline** and works as a
  single-player exploration. `npm run preview` behaves the same way unless a dev
  multiplayer server is running.

### Playing together on a local network

1. Start the game on one computer, the host: `npm start` (or `npm run dev`). It prints
   the LAN addresses, for example `LAN: http://192.168.0.42:3000/`.
2. On every other computer on the same network, open that address: the host's LAN IP,
   not `localhost`. With `npm run dev`, use the Vite "Network:" address on port 5173.
3. Everyone enters the same town immediately, with no login. The top-right shows
   **● Connected · N players** and your own name, with a dot in your character's body colour.

If other computers can't connect, the host's firewall is probably blocking the port.
Allow only that port on private networks instead of disabling the firewall:

- **Windows:** on first start, Windows may ask whether Node.js may communicate. Allow it
  for **Private networks**. Or add a rule in an administrator PowerShell:
  ```powershell
  New-NetFirewallRule -DisplayName "Koreez Town" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
  New-NetFirewallRule -DisplayName "Koreez Town (dev)" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
  ```
  The network must be set to *Private*: Settings → Network → your connection → Network profile.
- **macOS:** answer "Allow" when asked whether `node` may accept incoming connections
  (System Settings → Network → Firewall → Options).
- **Linux (ufw):** `sudo ufw allow 3000/tcp`, and `sudo ufw allow 5173/tcp` for dev.

The dev multiplayer port (3001) listens only on `127.0.0.1` and needs no rule.

Maps: the app loads `public/models/town-optimized.glb` (KTX2 textures, 5.7 MiB) and
falls back to the untouched original `public/models/town.glb` (16 MiB) if the optimized
file is missing or cannot be decoded. `?map=original` / `?map=optimized` forces one.
If no map loads, the app shows a "Town model missing" message instead of a substitute.

## Controls

| Input | Action |
|---|---|
| Welcome screen | Dress your Koreez (costumes, colours, items), type a nickname, then `Enter` or **Enter Town** (both are remembered) |
| `W A S D` / arrow keys | Move (camera-relative) |
| Hold `Shift` | Sprint |
| `Space` | Jump (one per press; holding doesn't repeat) |
| Click the game | Capture the mouse (the cursor hides); this click does not swing |
| Move the mouse (captured) | Rotate camera, no button needed |
| `Esc` | Release the mouse and show the pause menu: **Back to the game** / **Customize character** |
| `C` (or **Customize**, top right) | Change your appearance during the game; **Apply** shows it to everyone, **Cancel** / `Esc` keeps the old one |
| Left click (captured) | Swing the axe; hitting a player in front of you tags them |
| Hold `Tab` | Scoreboard |
| Touch a floating power-up | Collect it (Speed Boost, Super Jump, Protection Shield or Mystery Box) |
| Mouse wheel | Zoom |
| One-finger drag / tap (touch) | Rotate camera / swing |
| `F` | Toggle FPS / rendering stats |
| `H` | Hide / show the controls help |

Graphics quality (Auto / Low / Medium / High) is in the top-right corner. It starts at
**Auto**; a manual choice is remembered in `localStorage`.
`?quality=auto|low|medium|high` in the URL overrides both.

## Credits

Town model: **“Low_poly Small_town”** by **Riyan**
([sketchfab.com/Riyan.Afridi](https://sketchfab.com/Riyan.Afridi)), published at
<https://sketchfab.com/3d-models/low-poly-small-town-6ef5610e72ef4ee1ba2a8ade74050a04>,
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The credit is also shown in the app (bottom-right). The model is used unmodified.

Koreez mascot: procedural Three.js placeholder based on the Koreez logo
(`references/koreez-logo.jpg`).

## Project layout

```
public/models/town.glb        town asset (unmodified original, fallback)
public/models/town-optimized.glb  same scene, textures re-encoded as KTX2 (Phase 1.1)
shared/protocol.ts            multiplayer events, message types, limits, payload validation (client + server)
shared/nickname.ts            nickname rules: validation, normalisation, duplicate key, suffixes (client + server)
shared/cosmetics.ts           appearance registry: slots, collections, items, costume presets, validation (client + server)
shared/powerups.ts            power-up parameters: durations, strengths, counts, timers, pickup ranges (client + server)
shared/powerup-points.ts      46 power-up spots across the town (generated by tools/powerup-points.mjs)
server/index.ts               Node HTTP + Socket.IO server: player Map, relay, static dist/ in production
tools/dev.mjs                 `npm run dev`: starts the multiplayer server and Vite together
shared/respawn-points.ts      24 respawn spots across the town (generated by tools/spawn-points.mjs)
tools/mp-bots.mjs             simulated players for testing (node tools/mp-bots.mjs <url> [count])
tools/spawn-points.mjs        regenerates shared/respawn-points.ts from the game's collision world
tools/powerup-points.mjs      regenerates shared/powerup-points.ts (collision world + the real player controller)
tools/benchmark.mjs           route benchmark (needs playwright-core installed separately)
tools/texture-optimization/   encoder that produces town-optimized.glb (own dependencies, see its README)
src/main.ts                   bootstrap, game loop, debug hooks
src/net/Multiplayer.ts        Socket.IO client: connection status, ~15 Hz movement sending
src/net/RemotePlayers.ts      pooled remote Koreez: interpolation, animation, name labels, knockout state
src/fx/StarBursts.ts          pooled cartoon star effect shown when someone is tagged
src/fx/Collectibles.ts        power-ups lying in the town: shared meshes, local animation, pickup burst (Phase 3.5)
src/fx/AbilityEffects.ts      shield bubble and ability badges on characters (Phase 3.5)
src/fx/powerupArt.ts          power-up colours, names and icon shapes (3D, sprites and HUD)
src/core/                     renderer wrapper, quality presets, Auto controller, FPS/perf sampler
src/world/Town.ts             GLB loading, model stats, collider + ground extraction
src/world/Heightfield.ts      walkable-ground height grid (rasterised once at load)
src/world/CollisionWorld.ts   circle/oriented-box colliders, grid broad-phase, camera ray test
src/world/Environment.ts      sky, hemisphere + sun light, fog, shadow-frustum follow/caching
src/character/PlayerState.ts  serialisable player state (multiplayer-ready shape)
src/character/PlayerController.ts  movement simulation (input + state + static world)
src/character/KoreezCharacter.ts   procedural mascot + idle/walk/axe-swing animation (CharacterView), body colours, worn accessories
src/character/koreezBody.ts        body shape constants shared by the mascot and the accessories (Phase 3.8)
src/character/cosmetics/      procedural accessory models (hats, face, outfits), body palettes, model registry (Phase 3.8)
src/character/WoodcutterAxe.ts     cartoon axe: one merged, shared mesh per character (Phase 3.0)
src/camera/ThirdPersonCamera.ts    damped orbit camera with collision avoidance
src/controls/                 keyboard + mouse (Pointer Lock) / touch input
src/ui/Welcome.ts             welcome + customization screen: nickname, costumes, items, saved appearance (Phases 3.4, 3.8)
src/ui/CharacterPreview.ts    rotating 3D preview on that screen, drawn by the game's renderer (Phase 3.8)
src/ui/Hud.ts                 title, loader, quality selector, connection status, score, scoreboard,
                              knockout countdown, feed, FPS panel, help
```

### Design notes

- **Player state vs. view.** `PlayerController` only writes a plain `PlayerState`
  (`position`, `velocity`, `yaw`, `anim`, `tick`); `KoreezCharacter` only reads it.
  Remote players (Phase 2) use the same `KoreezCharacter`, fed by interpolated network state. A GLB
  character can replace the procedural one by implementing `CharacterView`.
- **Collision** uses simplified geometry built once at load time:
  - an oriented box per building/prop/vehicle mesh, from its vertices in the
    0–1.8 m band (so roof overhangs and overhead cables don't block walking);
  - circles for tree trunks and lamp poles, clustered from the merged meshes;
  - very low objects (porch decks, plates, < 0.45 m) become walkable ground instead;
  - a 4 m uniform grid limits per-frame tests to nearby colliders;
  - push-out along contact normals + removing the into-wall velocity component
    gives smooth wall sliding; sub-steps prevent tunnelling.
- **Ground** is a 0.5 m heightfield rasterised from the road/sidewalk/ground meshes;
  per-frame grounding is a bilinear lookup, not a raycast.
- **Camera collision** ray-tests the full-height building boxes analytically.
- **Shadows** follow the player and are texel-snapped. Low: none (contact blob only).
  Medium: *cached* — the static town's shadow map is re-rendered only after the player
  moves ~12 m; the character uses its contact shadow. High: re-rendered every frame,
  2048² map, character casts a real shadow.
- **Auto mode** (`src/core/AdaptiveQuality.ts`) — see "Phase 1.1" below.

## Town model statistics (measured from `public/models/town.glb`)

| | |
|---|---|
| File size | 16,758,892 bytes (16.0 MiB) |
| Of which textures | 4 × 2048² PNG ≈ 15.0 MiB (buildings atlas 6.2 MiB; van base colour, metal/roughness, normal ≈ 8.8 MiB) |
| Triangles (all instances) | 43,973 (matches Sketchfab's 43,973) |
| Vertices (all instances, as uploaded) | 60,533 |
| Unique meshes / mesh instances (= draw calls without culling) | 50 / 136 |
| Materials | 15 defined, 14 used (`line_yellow` unused) |
| Scene graph | 222 nodes; Y-up, metres; ground at y = 0, sidewalks +0.16 m |
| Extents | ground 220 × 180 m; town blocks ≈ ±51 × ±37 m; streets 8 m wide |
| Colliders generated | 210 (oriented boxes + trunk/pole circles) |

The GLB's `asset.generator` field reads "Claude town builder", so it was re-exported
rather than downloaded unchanged. Its triangle count matches the Sketchfab listing exactly.

## Phase 1.1 — performance pass

Nothing about the map, character, camera, movement or collision changed. The
original `town.glb` is untouched (SHA-1 `767331c4…`).

### What was done

- **Auto graphics mode (new default).** `AdaptiveQuality` measures frame time over
  rolling 1 s windows (frames > 250 ms are ignored as hitches) and changes the
  internal render resolution (canvas drawing-buffer scale; HTML UI stays native):
  - aims for 60 FPS by lowering the scale down to a quality floor (0.75×);
  - if 60 is out of reach there, accepts ≥ 30 FPS (fallback target);
  - below ~28 FPS it goes down to 0.5×, then drops to Low features (no shadows, no MSAA);
  - downgrades need 2 bad windows in a row, upgrades 4 good ones, 1.5 s settle after
    each change; an upgrade that is followed by a downgrade within 4 s becomes a
    ceiling for 30 s (hysteresis). Features never go back up within a session.
  - Starts at Medium features × 1.0, or — when the renderer reports a software
    rasteriser (SwiftShader/llvmpipe/…) — at Low features × 0.6 without MSAA,
    decided before the map is loaded. Measured frame times then take over, so it also
    adapts on slow GPUs that are not identified as software.
- **Optimized map `town-optimized.glb`.** Only the four textures were re-encoded
  (glTF-Transform + Basis Universal encoder); geometry, node names, transforms,
  material assignments and UVs are byte-for-byte the same scene graph (136 meshes,
  43,973 triangles, 14 materials, 210 colliders — collision is unchanged).
  The KTX2 transcoder is three.js's own `basis_transcoder.js/.wasm`, bundled by Vite and
  served from the app's origin (fetched only when a KTX2 map is loaded).
- **Software renderers get uncompressed textures.** SwiftShader advertises ASTC/ETC2/BC,
  but emulates them; on such renderers KTX2 is transcoded once to RGBA instead.
- **Shadows** (investigated in Phase 1 and kept): cached static shadow map on Medium,
  none on Low, dynamic 2048² only on High, contact blob always. Tests with one setting
  changed on this GPU (Medium, straight walk): no MSAA +10 %, 512² map +5 %,
  PCF radius 1 vs 2 ±0 %, shadows off +46 %. Shadow sampling cost per pixel, not shadow-map
  rendering, is what remains — so Auto lowers resolution before it removes shadows.
- **Render loop.** Main-thread CPU per frame is ~1.3–1.5 ms on this PC (simulation +
  `render()` submission; now shown in the FPS panel as `cpu`). With the GPU/fill rate
  the bottleneck, no mesh merging/batching was done (it would also hurt per-object
  culling). Small fixes only: no per-frame allocation in mouse input; static town
  matrices are frozen. (Skipping the town's world-matrix traversal was tried and
  reverted: < 0.1 ms gain, inconclusive frame-pacing A/B.)

### Benchmark method

`tools/benchmark.mjs`: Chrome 158 headless, 1280×720 viewport, DPR 1, production build
(`vite preview`), cache disabled. After an 8 s warm-up at the spawn, a fixed ~20 s route:
walk the N–S street, turn the camera while walking, teleport to the main street and
walk west, zoom out, strafe, walk back. Every `requestAnimationFrame` timestamp is
recorded; **1 % low** = FPS of the mean of the slowest 1 % of frames. Draw calls,
triangles and render size are sampled every second. Same PC: Intel Core i5-7400,
**AMD Radeon HD 5450** (2010, 1 GB).

- **GPU** = Chrome with `--ignore-gpu-blocklist` (real HD 5450 via ANGLE/D3D11).
- **Stock browser** = Chrome with no flags. It blocklists this 2015 driver and renders on
  the CPU with SwiftShader — what a normal user of this PC gets. Software numbers vary a
  lot between runs (Low measured 16.1–28.3 FPS for the *same* build); repeated runs are listed.

### Before / after — GPU (HD 5450)

| Setting | Before: avg / 1 % low FPS (p50 / p95 / p99 ms) | After: avg / 1 % low FPS (p50 / p95 / p99 ms) | Render size after | Draw calls | Triangles |
|---|---|---|---|---|---|
| **Default** (before: Medium · after: Auto) | 29.2 / 16.3 (33.3 / 50.0 / 50.3) | **47.9 / 28.4** (16.7 / 33.4 / 33.5); 2nd run 48.9 / 25.4 | 960×540 (0.75×), Medium features | 78 → 78 | 25.8k → 25.6k |
| Low | 59.3–60.0 / 27.2–59.5 (16.7 / 16.8 / 18.7) | 59.8–60.0 / 47.7–48.4 (16.7 / 16.8 / –) | 960×540 | 77 → 79 | 26.2k → 25.9k |
| Medium | 29.2 / 16.3 | 29.6 / 13.8 (33.3 / 50.1 / 66.7); 2nd run 31.4 / 15.2 | 1280×720 | 78 → 78 | 25.8k → 25.9k |
| High | 23.8 / 10.7 (33.5 / 50.2 / 66.8) | 24.8 / 11.6 (33.4 / 50.2 / 60.5); 2nd run 26.2 / 18.6 | 1280×720 | 186 → 187 | 67.5k → 67.7k |

Fixed presets perform as before on this GPU (texture compression saves memory and
bandwidth but this card is limited by per-pixel shading). The gain for users comes from
**Auto**: on this PC it settles at 0.75× resolution with shadows and MSAA kept — about
+64 % average FPS and +74 % 1 % low compared with the old default, and p50 at 16.7 ms.

### Before / after — stock browser (software rendering)

| Setting | Before: avg / 1 % low FPS | After: avg / 1 % low FPS | Render size after |
|---|---|---|---|
| **Default** (before: Medium · after: Auto) | 4.9 / 1.8 | **28.9 / 9.9**; other runs 29.9 / 14.2, 25.1 / 15.0 | 640×360 (0.5×), Low features |
| Low | 28.3 / 9.5; re-run 16.1 / 6.5 | 26.4 / 8.0; other run 16.8 / 8.4 | 960×540 |
| Medium | 4.9 / 1.8; re-run 4.7 / 2.9 | 5.4 / 3.0 | 1280×720 |
| High | 5.9 / 2.6; re-run 3.3 / 2.5 | 3.4 / 2.7 | 1280×720 |

Without any browser flag, this PC goes from an unusable ~5 FPS to ~25–30 FPS by default,
at a visibly lower resolution. A notice tells the user that hardware acceleration is off.

### Asset and download sizes

| | Original `town.glb` | Optimized `town-optimized.glb` |
|---|---|---|
| File | 16,758,892 B (16.0 MiB) | 5,954,252 B (**5.68 MiB**, −64 %) |
| Buildings atlas (42 primitives) | 2048² PNG, 6.17 MiB | 2048² **UASTC** + RDO (λ 3) + Zstd, 3.80 MiB |
| Van base colour | 2048² PNG, 3.50 MiB | 1024² **ETC1S** (q 255), 187 KiB |
| Van metal/roughness | 2048² PNG, 2.81 MiB | 1024² ETC1S linear, 192 KiB |
| Van normal map | 2048² PNG, 2.54 MiB | 1024² UASTC normal-map mode + Zstd, 566 KiB |
| GPU texture memory (est., with mips) | ≈ 85 MiB (RGBA8) | ≈ 9 MiB (BC7 on the HD 5450); ≈ 37 MiB on software renderers (RGBA) |

The van textures were halved because the van is a small object (≈ 4.7 m); at the
closest camera distance no difference is visible. No textures were duplicates.
ETC1S for the atlas was also tried (2.76 MiB total) but scored 3 dB worse on close-ups.

**Cold load (transferred bytes, cache disabled):**

| | Before | After |
|---|---|---|
| Map | 16,366 KiB | 5,815 KiB |
| JavaScript (gzip) | 170 KiB | 209 KiB (+KTX2Loader, Zstd decoder, transcoder wrapper) |
| Transcoder WASM (gzip) | – | 242 KiB |
| **Total** | **16,539 KiB** | **6,270 KiB (−62 %)** |
| Time until playable, localhost | 1.6–2.4 s | 2.1–2.3 s |
| Time until playable, 50 Mbit/s, 20 ms RTT | 4.6 s | **2.9 s** |
| Time until playable, 20 Mbit/s, 20 ms RTT | 8.8 s | **4.7 s** |

### Visual comparison (identical camera positions, High quality, character hidden)

Side-by-side images: [docs/screenshots/phase1.1/](docs/screenshots/phase1.1/)
(`compare-*.png`, plus a 100 % crop of the closest wall). PSNR of the optimized render
against the original render:

| View | spawn | house wall (closest) | van | barn yard | main street | overview |
|---|---|---|---|---|---|---|
| PSNR | 47.3 dB | 41.3 dB | 48.3 dB | 51.1 dB | 45.5 dB | 49.7 dB |

(> 40 dB is generally not visible; differences are mostly in fine wood grain at 1–2 m.)

### Remaining bottlenecks

- **Per-pixel shading on very weak GPUs.** On the HD 5450, Medium features need ≈ 30 ms
  at 1280×720; Auto reaches 60 FPS only at reduced resolution. Shadow sampling and
  MSAA are the main per-pixel costs.
- **Software rendering** is CPU fill-rate bound: ~30 FPS needs 640×360.
- **Map first-view hitch.** When a new part of the town first comes into view (e.g. after
  teleporting), one or two frames miss vsync in both the old and new builds.
- **Load time on localhost** is dominated by start-up work (parse, transcode, shader
  compile), not download.

Not measured: a modern office iGPU (Intel UHD/Iris Xe, AMD Vega) and 1080p/HiDPI
displays. This test GPU is several times slower than those; Auto's upward steps
(to 1.5× on HiDPI) were not exercised on this PC.

## Phase 2 — real-time multiplayer

Everyone who opens the game URL enters the same town. There are no rooms, logins or
menus, and nothing is stored: the server keeps connected players in a `Map` and forgets
them when they leave. The town, character design, movement, camera, collision, graphics
modes and optimized map are unchanged. Multiplayer is additive, and the game keeps
working alone if the server can't be reached.

### How it works

**Server** (`server/index.ts`, plain `node:http` + Socket.IO):
- On connect, the server assigns a numeric id, a name (`Player N`, the lowest free
  number; *since Phase 3.4 the player's own nickname*), a colour (the least-used of 8), and a free spawn spot near the original spawn.
  It sends `world:init` to the newcomer, then `player:joined` and `world:count` to everyone.
- It validates each `player:move`:
  - structure: a 7-number tuple;
  - all values finite;
  - an increasing integer sequence;
  - position inside ±150 m, y between −20 and 60 m;
  - speed at most 12 m/s.
- Valid moves are relayed as `player:moved` with the **server's** id for the sender.
  Invalid ones are dropped silently.
- Flood control: a token bucket allows 25 messages/s with bursts of 30. A client that
  exceeds it by 500 messages is disconnected. Payloads over 8 KB are rejected by the transport.
- On disconnect: `player:left` and `world:count`. Heartbeat 10 s + 5 s timeout, so a
  vanished client disappears within about 15 s. A clean close (tab closed, refresh) is
  immediate.
- **No duplicates or ghosts:** each tab sends a random session key, which survives a
  refresh. If that key connects again while its old connection still looks alive, the
  old one is dropped first. The name and colour are kept for 30 s, so a refresh or a
  short outage keeps "Player 3" as Player 3.
- In production the same server also serves `dist/`: gzip for text and WASM, ETag
  revalidation, immutable caching of hashed assets, and protection against path traversal.

**Protocol** (`shared/protocol.ts`, used by both sides):

| Event | Direction | Payload |
|---|---|---|
| `world:init` | server → you | `{ you: PlayerInfo, players: PlayerInfo[], count }` |
| `player:joined` | server → others | `PlayerInfo` (`id, name, color, seq, x, y, z, yaw, vx, vz, swing`) |
| `player:moved` | server → others | `[id, seq, x, y, z, yaw, vx, vz, vy]` |
| `player:left` | server → others | `id` |
| `world:count` | server → all | number of players |
| `player:move` | you → server | `[seq, x, y, z, yaw, vx, vz, vy]` (cm / mrad precision; `vy` since Phase 3.2) |
| `player:swing` | you → server | your swing counter (Phase 3.0) |
| `player:swung` | server → others | `[id, swing]` (Phase 3.0) |
| `player:ko` | server → all | `[victim, by, by's knockouts, victim's times out, ms until respawn]` (Phase 3.1) |
| `player:respawn` | server → all | `[id, x, y, z, yaw, ms of protection]` (Phase 3.1) |

`PlayerInfo` also carries `swing` (Phase 3.0) and `ko, out, down, protect` (Phase 3.1:
scores, ms until respawn, ms of protection left).

**Sending** (`src/net/Multiplayer.ts`):
- The local player is never held back by the network: the controller moves the player
  first, and the client only reports what happened.
- While moving it sends about 15 updates per second. Starting, stopping and teleports go
  out immediately. The final update when stopping carries zero velocity, which means idle.
- While standing still it sends nothing; the server already has the last state for
  newcomers. A tab being hidden sends an idle update, and hidden tabs send nothing else.
- After a reconnect the client resumes at its current position instead of re-spawning.

**Remote players** (`src/net/RemotePlayers.ts`):
- Remote players are the existing `KoreezCharacter` with `setShadowCasting(false)`, so
  they get the contact-shadow blob only and no dynamic shadows.
- **Colours** are hue rotations of the original palette. Colour 0 is the original peach;
  the local player is recoloured too, so you look the same to yourself and to others.
  Each colour shares the body's vertex buffers and shader programs, and only one small
  colour attribute and four material clones exist per colour.
- **Interpolation:**
  - The target is the last update plus velocity × min(age, 0.2 s). This bounded
    prediction is pushed out of buildings with the existing collision test, so a lagging
    player never drifts through walls.
  - The display chases that target with exponential smoothing (rate 12/s, frame-rate
    independent). Yaw takes the shortest path.
  - Corrections over 6 m snap instead of gliding across the map.
  - A player with no updates for 0.6 s is treated as stopped.
  - Outdated sequence numbers are ignored.
- **Animation:** walk and idle come from the smoothed velocity, with the same stride
  length as the local player, so remote feet don't slide. Idle breathing, blinking and the
  wave all play.
- **Pooling:** characters are reused when players leave and join. Movement updates only
  change numbers; they never rebuild Three.js objects.
- **Name labels** are small HTML elements, rendered at screen resolution, so they stay
  sharp under Auto's reduced 3D resolution. They are hidden:
  - behind the camera;
  - beyond 40 m;
  - behind buildings: a ray test against the building boxes, 5 times a second per label.

**Status indicator** (top-right): green **Connected · N players** plus your own name and
colour, yellow **Connecting…**, grey **Offline**. While offline, the client keeps retrying
in the background. Remote players disappear if the connection stays down for 5 s, and
come back on reconnect.

### Smoke tests

These were run on this PC: an i5-7400 with a Radeon HD 5450, real GPU, headless Chrome at
1280×720. Each check ran with **two real rendered Chrome clients** against both
`npm run dev` (through the Vite proxy) and `npm start` (opened through the LAN address
`http://192.168.0.42:3000/`). That is still one physical computer: **no test used
multiple physical computers.**

| # | Check | Result (dev / production) |
|---|---|---|
| 1 | One player opens the game | Pass: "Connected · 1 player" |
| 2 | Second window connects | Pass: both show "Connected · 2 players" |
| 3 | Both see each other | Pass: Player 1 (peach) and Player 2 (sky blue), labels shown |
| 4 | Independent movement | Pass: A strafes while B walks forward, simultaneously |
| 5 | Remote movement smooth | Pass: displayed speed 4.19 ± 0.07–0.10 m/s (CV 2%) while walking at 4.2 m/s, no backward steps, max 13 cm per frame |
| 6 | Remote rotation | Pass: yaw error after stopping 0.000 rad |
| 7 | Walk / idle animation sync | Pass: "walk" at 4.20 m/s while moving, "idle" after stopping |
| 8 | Stopping position | Pass: 0.0–0.3 cm error |
| 9 | Player count | Pass: correct after every join, leave and reconnect, including 8 players |
| 10 | Closing a window removes the player | Pass: gone from the other client in 32–34 ms |
| 11 | Refresh ×3 creates no duplicates | Pass: the other client never saw more than 1 remote; same name after reload |
| 12 | Temporary disconnect | Pass: transport dropped → "Connecting…" → back with the same name, no duplicate. A stale duplicate connection with the same session is replaced (count unchanged) |
| 12b | Server stopped for 8 s | Pass: "Offline", local walking continues (4.7 m walked), remote players cleared after 5 s; both reconnect within 3.6–4.5 s at their real positions (0.4 cm) |
| 12c | Hidden tab while walking | Pass: the other client sees the player idle within 0.7 s |
| 13 | Malformed messages | Pass: 24 malformed or spoofed messages were sent (wrong types, `null`, Infinity, out-of-range values, negative or fractional sequence, huge arrays, spoofed `player:moved` / `world:init`, unknown events, extra arguments), plus an invalid handshake, a 400-message flood and a 20 KB payload. The server stayed up, all remote positions stayed finite, the spoof was ignored, the flood was rate-limited, and only the oversized client was disconnected |
| 14 | Production build | Pass: `npm run build` type-checks client and server |
| 15 | Dev and production connections | Pass: both, including through the LAN IP |
| – | 8 players | Pass: **2 rendered Chrome clients + 6 simulated clients** (`tools/mp-bots.mjs`, no rendering). Both rendered clients show "Connected · 8 players" and 7 remotes |

Screenshots: [docs/screenshots/phase2/](docs/screenshots/phase2/)
- `multiplayer-group.png`: 8 players, all colours.
- `multiplayer-street.png`: walking players with labels.
- `multiplayer-north-street.png`: the second rendered client's view.

### Performance before / after

Same route, the existing `tools/benchmark.mjs` benchmark, HD 5450, 1280×720, two runs each.

| | Phase 1.1 build | Phase 2, alone (connected) | Phase 2, **8 players** (7 others walking on the route) |
|---|---|---|---|
| **Medium** avg FPS | 31.0 / 30.8 | 30.4 / 30.1 | 29.7 / 29.6 |
| Medium 1 % low | 18.9 / 18.9 | 18.9 / 17.1 | 17.1 / 19.8 |
| Medium draw calls (avg) | 78 / 78 | 83 / 77 | 117 / 155 |
| Medium triangles (avg) | 26.1k / 26.1k | 27.8k / 26.0k | 43.4k / 59.3k |
| **Auto** avg FPS | 48.2 / 48.3 | 47.0 / 46.5 | 46.0 / 45.9 |
| Auto 1 % low | 26.0 / 27.2 | 29.8 / 26.8 | 29.8 / 29.8 |
| Auto render resolution | 960×540 | 960×540 | 960×540 |
| JS heap after GC | 18.2 MiB | 18.5 MiB | 19.3–19.4 MiB |
| GPU geometries / textures | 63 / 10 | 63 / 10 | 70 / 10 |
| Time until playable (localhost) | 2.0–2.4 s | 2.1–2.5 s | 2.2–2.3 s |
| First-load transfer | 6,270 KiB | 6,287 KiB (+17 KiB gzip: Socket.IO client) | same |

- **Average FPS:** about 2–3% lower when connected alone, and 4–5% lower with 7 visible
  others. The 1% lows are within run-to-run noise.
- **Cost per remote character:** each visible one is about 27 small meshes (≈ 10k
  triangles, mostly the eye spheres).
- **Client CPU per frame** (High, measured in the app): 2.6 ms alone → 3.5 ms with
  7 remote players, roughly 0.13 ms each, mostly draw submission.
- **Memory:** about +1 MiB JS heap and 7 extra geometries (the colour variants). No new
  textures, and no extra map downloads.
- Auto's resolution choice is the same in every case.
- **Software rendering** (stock Chrome, SwiftShader, Auto, alone and connected): 28.2 FPS
  average, 15.0 at the 1% low, at 640×360. Phase 1.1 measured 25–30 / 10–15, so the
  fallback is unchanged.

### Network traffic (measured)

- **Upload, per moving player:** 13.4 messages/s, about 0.7 KB/s of WebSocket payload
  (≈ 53 bytes per message). Standing still sends nothing; only Socket.IO's heartbeat
  every 10 s remains.
- **Download, with 7 others walking:** about 60 messages/s, 3.4–3.9 KB/s of payload.
  Every moving player costs every other player about 0.5 KB/s.
- **On the wire:** TCP/IP and WebSocket headers add roughly 45–60 bytes per message, so
  the actual bandwidth is about twice the payload figures. For 8 walking players that is
  still well under 20 KB/s down per player.

### Server load (i5-7400, simulated players walking and pausing)

| Players | Server CPU | Memory (RSS) |
|---|---|---|
| 0 | – | 66 MiB |
| 8 | 5.2% of one core | 67 MiB |
| 32 | 25.6% of one core | 76 MiB |

Every update is relayed to every other player, so cost grows with players². That is fine
for the 2–8 player target. For many more players, sending batched updates at a fixed
rate would be the next step.

### Multiplayer limitations

- **Testing:** two or more rendered clients ran on **one** PC, including over its LAN IP.
  Real multi-computer play over Wi-Fi was not tested.
- **Trust:** the server checks message shape, limits and rate, but positions are
  client-reported. There is no movement simulation or anti-cheat, as agreed. A modified
  client could teleport anywhere inside the bounds.
- **Collisions between players:** remote players don't collide with each other or with
  you, and can overlap.
- **Labels:** names of players standing close together overlap. Occlusion uses the
  building boxes only, so labels still show through trees, fences and small props.
- **Joining while moving:** if a player starts walking before the first `world:init`
  arrives, they keep their position instead of moving to their assigned spawn spot.
- **Reconnection:** a reconnect gives the player a new id. Others see a leave and a
  join, with the same name, colour and position.
- **Name numbers:** a number is held for 30 s after someone leaves, so someone joining in
  that window gets the next free number.
- **Colours:** there are 8 colours, which repeat beyond 8 players. The server allows up
  to 32 players (`MAX_PLAYERS`).
- **Network:** no HTTPS. Use it on a trusted local network.

## Phase 3.0 — woodcutter axe

Every Koreez (local and remote) carries a small cartoon axe in the right hand and can swing it.

- **Axe** (`src/character/WoodcutterAxe.ts`): a tapered wooden handle with a darker knob, a
  little red band and a chunky rounded steel head with a bright edge. Built from a few
  primitives merged into **one vertex-coloured geometry with one material**, shared by
  every axe. That makes one extra draw call per character (≈ 300 triangles), and the axe
  casts no dynamic shadow. It sits in the right-hand group, so idle sway, the walk cycle
  and the swing move it naturally.
- **Swing** (`KoreezCharacter.update`): 420 ms. Wind-up (arm up and back, body leans back,
  twists and hops), a quick chop down in front, a squash with a squint and a leaf flop at the
  impact, then recovery. The arm is blended from its current idle/walk pose into the swing
  and back, so the legs keep walking and the pose returns exactly to idle/walk (measured
  within 2 cm). No allocations per frame.
- **Cooldown**: 400 ms between swing starts (`SWING_COOLDOWN_MS` / `SWING_DURATION_MS` in
  `shared/protocol.ts`). A press within 150 ms before the cooldown ends is buffered.
  Movement is never blocked.
- **State**: `PlayerState.swingTime` (seconds since the swing started) and `swings` (a
  counter, used as the swing's sequence number).
- **Sync**: `player:swing` carries the counter. The server ignores malformed, duplicate,
  out-of-order and too-fast swings (closer than 200 ms) and relays `player:swung` `[id,
  swing]` under the server-assigned id. Remote swings play from their arrival time (one
  network delay late), clock-based, so a tab that was hidden never replays old swings.
  The local swing starts immediately.

## Phase 3.1 — knockout arena

A friendly tag game on top of the axe. Swing at someone in front of you and they're
"knocked out": they pop out of the round with a burst of cartoon stars, sit out a
three-second countdown, then reappear somewhere else in town. No health, damage,
injuries or blood: the tagged character simply vanishes and comes back.

### Mouse capture (Pointer Lock)

`src/controls/MouseInput.ts`: clicking the game captures the cursor. While captured, plain
mouse movement turns the camera, a left press swings immediately, and the wheel zooms.
`Esc` releases it; a hint ("Click to play · Esc frees the mouse") shows while it is released,
and the settings panel is then clickable. The capturing click never swings, and presses in
the first 200 ms after capture are ignored. Browsers without Pointer Lock and touch screens
keep drag-to-look and click/tap-to-swing. `Tab` doesn't move browser focus while you are
playing; it shows the scoreboard.

### Rules (all decided on the server)

- **Tag**: a swing is checked on the server at its impact moment (210 ms after the swing
  arrives) against the latest reported positions. The nearest player who is in play,
  unprotected, within 1.7 m (centre to centre) and inside a ±75° cone in front of the
  swinger is tagged. One tag per swing, and knocked-out players can't swing.
- **Scores**: `ko` (knockouts) and `out` (times knocked out) live only on the server
  (`PlayerInfo`). Clients never send scores: the only inputs are position and "I swung".
- **Knocked out**: hidden, frozen (no movement or swings; the server also drops their
  movement messages), with a "Bonk! Tagged by Player N" overlay and a 3-2-1 countdown.
- **Respawn** after 3 s at a random spot from `shared/respawn-points.ts` (one with nobody
  in play within 6 m), then **2 s of spawn protection** (the character blinks and can't be
  tagged). Swinging ends your own protection early, so it can't be used to attack safely.
- **Joining / reconnecting**: `world:init` carries everyone's scores, knocked-out countdown
  and protection. A refresh or reconnect within 30 s keeps name, colour and scores, and a
  player who drops while knocked out stays out for the rest of the countdown. If the server
  is unreachable while you're knocked out, the client respawns you locally after the
  countdown, so you're never stuck.

### Respawn points

`tools/spawn-points.mjs` builds `shared/respawn-points.ts` from the game's own collision
world: a flood fill from the original spawn finds all ground a player can walk to. Candidates
must be flat, on the town's road/sidewalk/yard meshes (not the empty field around the town),
1.3 m clear of any solid and inside the map. Farthest-point sampling then picks 24 spots
spread over the whole town. Re-run it only if the town model changes:

```bash
npm run dev                         # in another terminal
node tools/spawn-points.mjs http://localhost:5173/ 24 [map.png]   # needs playwright-core
```

### Interface

- Top-right, next to the connection status: **★ N KO · M out**, your own score.
- **Hold Tab**: scoreboard (player, knockouts, times knocked out), sorted by knockouts,
  your row highlighted.
- A short feed under the top bar: "You tagged Player 3! ★", "Player 2 tagged you".
- Stars (`src/fx/StarBursts.ts`): six sprite stars sharing one canvas texture, pooled (six
  bursts reused); about 1 s; nothing is allocated per knockout.

### Smoke tests (Phase 3.0 + 3.1)

Two rendered Chrome clients on one PC (plus a late joiner and raw Socket.IO clients for
the trust checks), against the dev server and the production build via the LAN address.
All checks passed in both.

| Check | Result |
|---|---|
| Axe shown, attached while idle/walking | grip stays in the right hand (25 samples) |
| Click/Space swings; drag/capture click does not | yes |
| Swing returns to idle / swing while walking | within 2 cm of the idle pose; walking speed stays 4.20 m/s |
| Remote players show the axe and the swing | seen ~30–50 ms after the click |
| Cooldown | 10 clicks in 0.5 s → 2 swings, ≥ 400 ms apart |
| Bad swing messages | malformed, duplicate, older and burst swings ignored |
| Click captures the cursor, no accidental swing | yes; mouse movement turns the camera (0.54 rad for 120 px) |
| `Esc` releases, settings usable, click recaptures | yes |
| Tag in front | victim down 230–390 ms after the swing (impact at 210 ms) |
| Stars, hidden character, countdown overlay | on both screens |
| Scores synced | identical on both clients and in the HUD |
| Frozen while out | 0 cm moved holding `W`; swings ignored |
| Respawn | 2.86–3.01 s after the tag, at a listed spot, same position on the other screen |
| Spawn protection | 1.8 s left when checked; a swing at a protected player does nothing; tag works after 2 s |
| Scoreboard (hold Tab) | sorted, own row highlighted, hidden on release, focus unchanged |
| Refresh keeps name + scores; drop while out | stays out, respawns on time, no duplicates |
| Joining mid-countdown | new joiner gets the countdown (≈ 2.97 s) and scores; a rejoining page shows the player hidden, then the respawn |
| Server trust | fake `player:ko`/`score` events ignored; no tag from 3 m or when facing away |
| Respawn points | 24/24 walkable, 1.2 m clear, inside the map |
| Phase 1 movement / Phase 2 multiplayer suites | unchanged (wall x −7.735, boundary 107.64, 4.20 m/s; Phase 2 suite 16/16) |
| Production build | passes |

### Performance (Phase 3)

Same route and method as Phase 2 (`tools/benchmark.mjs`, HD 5450, 1280×720, headless
Chrome; ~35 s per run). The local player now swings every 1.5 s during the route, and the
7 simulated players swing too. Two batches, each alternating builds so they ran under the
same conditions:

| Average FPS / 1% low | Phase 2 | Phase 3.0 (axe) | | Phase 3.0 (axe) | Phase 3.1 |
|---|---|---|---|---|---|
| Medium, alone | 29.4 / 15.6 · 30.2 / 17.1 | 30.3 / 18.9 · 30.3 / 19.9 | | 29.6 / 15.0 · 29.6 / 15.5 | **31.2 / 15.5 · 31.0 / 18.0** |
| Auto, alone | 47.7 / 29.9 · 47.2 / 28.3 | 47.1 / 26.8 · 42.0 / 20.0 | | 46.2 / 23.3 · 47.0 / 28.2 | **50.0 / 23.9 · 50.3 / 24.9** |
| Medium, 8 players | 29.0 / 14.4 · 28.6 / 16.3 | 27.6 / 14.4 · 27.5 / 14.9 | | 29.7 / 17.1 | **31.3 / 16.1** |
| Auto, 8 players | 45.2 / 28.2 · 39.1 / 9.7 | 43.6 / 25.5 · 35.0 / 19.9 | | 45.8 / 29.8 | **48.4 / 19.9** |
| Draw calls (Medium, alone) | 77–78 | 79 | | 78–79 | 78–79 |
| JS heap after GC (alone / 8 players) | 18.5 / 19.3 MiB | 18.7 / 19.6 MiB | | 18.7 / 19.6 MiB | 18.8–18.9 / 19.8 MiB |
| First-load transfer | 6,288 KiB | 6,292 KiB | | | 6,295 KiB |

- **Axe (3.0):** one draw call and 308 triangles per character, one shared geometry. FPS
  stayed within run-to-run noise. With 8 players the difference depends mostly on how many
  bots are in view (draw calls 117–155 across runs).
- **3.1 regression found and fixed:** the first 3.1 runs were ~5% slower than 3.0 with
  the same draw calls and CPU time per frame (≈ 2 ms). The cause was the HUD panels'
  `backdrop-filter: blur()`. It costs ~6% FPS on this GPU, more as the blurred area grows,
  and 3.1 made the panels bigger (score, extra help lines). Standing at spawn on Medium:
  3.0 33.7 FPS (35.8 without blur), 3.1 32.4 with blur, **36.2 without**. The panels are now
  slightly more opaque instead of blurred, so 3.1 is faster than every earlier phase.
  The 1% lows are noisy on this machine (single 30-frame hitches); they show no consistent
  trend either way.
- The benchmark route now presses `Esc` after its camera drag. Without it, the captured
  mouse turned the camera on the next move and the route looked at different scenery.
- **Network:** a swing is ~20 bytes up (`42["player:swing",7]`) and ~24 bytes down per
  receiver; a knockout (~30 bytes) and a respawn (~50 bytes) are one message each to everyone. Movement
  traffic is unchanged (~14 messages/s, ~0.7 KB/s up while moving).
- **Bundle:** 818.8 kB JS (224.8 kB gzip), was 793.7 / 217.3 kB in Phase 2. No new
  dependencies (`mergeGeometries` comes from three.js).

### Phase 3 limitations

- **Testing** ran on one PC (several browser windows); not across real computers.
- **Fairness / lag**: tags use the latest *reported* positions (15 Hz) at the impact moment,
  with a generous 1.7 m reach. With high latency a swing can miss someone who looked in reach,
  or tag someone who just stepped away. There is no lag compensation or rewind.
- **Trust**: positions are still client-reported. A modified client could teleport next to
  someone and tag them, though the server caps the swing rate and checks reach and facing.
- One tag per swing (nearest target). Players don't collide with each other.
- A remote swing arrives one network delay late, so on others' screens the stars can appear
  slightly before the chop visually lands.
- Spawn protection shows as blinking only; there is no "shield" visual.
- Touch: tap swings; there is no Tab scoreboard on touch screens.
- Scores are in memory and reset when the server restarts, or when a player is away for
  more than 30 s.
- `tools/mp-bots.mjs` bots swing only when nobody is in reach, so they never tag anyone;
  a tagged bot respawns and then jumps back onto its patrol route.

## Phase 3.2 — jumping and sprinting

Hold **Shift** to sprint, press **Space** to jump. Space no longer swings the axe; the axe is
on the left mouse button only. No physics engine: a few lines of delta-time movement in
`PlayerController`, with all parameters in `DEFAULT_TUNING`.

### Movement parameters (`src/character/PlayerController.ts`)

| Parameter | Value | |
|---|---|---|
| `walkSpeed` | 4.2 m/s | unchanged |
| `sprintSpeed` | 6.5 m/s | while Shift is held |
| `sprintRamp` | 5 /s | how fast the speed eases between walking and sprinting (~0.6 s) |
| `acceleration` / `deceleration` | 9 / 12 /s | unchanged |
| `airAcceleration` | 5 /s | steering while in the air (a little softer) |
| `jumpHeight` / `jumpTime` | 1.2 m / 0.8 s (1.4 m / 0.86 s since Phase 3.3) | gravity = 15 m/s² and launch speed are derived from these |
| `jumpCrouch` | 0.05 s | squash before takeoff |
| `jumpBuffer` | 0.12 s | a press this close to landing jumps again on landing |
| `headHeight` | 1.2 m | for ceiling checks |

### How it works

- **Sprint:** the speed target eases between 4.2 and 6.5 m/s, so pressing or releasing Shift
  never jolts (peak 5.5 m/s² in that transition). Diagonals stay normalised (W+D+Shift =
  6.5 m/s) and steering works as before.
- **Jump:** `y += (vy − ½g·dt)·dt; vy −= g·dt`, which gives exactly the same apex at any frame
  rate. Only from the ground: no double jumps. One jump per Space press (key repeat is
  ignored), with a small buffer just before landing. Steering works in the air.
- **Collisions are exactly as when walking:** horizontal collision always uses the ground
  height under the player, also mid-jump, so a jump never carries anyone over or into walls,
  fences, cars or the map edge (tested: same wall and boundary limits as walking).
- **Roofs and overhangs:** a *ceiling grid* is built once at load from the town meshes: the
  lowest surface more than 1.3 m above the ground at each 0.5 m node, such as porch roofs,
  overhangs and tree canopies. A rising jump stops when the head (1.2 m) reaches it. It costs
  one array lookup per frame in the air and 0.7 MiB of memory.
- **Landing:** on whatever walkable ground is under the player (road, sidewalk, porch deck).
  On the ground, ground following is unchanged.
- **Animation** (`KoreezCharacter`): sprinting has longer strides (cadence ×1.3 rather than
  ×1.55), wider arm and leg swing, more bounce and a subtle extra forward lean, easing back
  when Shift is released. Jumping has a squash in the 0.05 s crouch, a stretch while rising,
  arms lifting out with a little paddle, one foot forward, a landing squash scaled by impact
  speed with a squint, then back into idle/walk. The contact shadow stays on the ground and
  shrinks with height. The axe swing still works mid-air.
- **Camera:** follows half of the jump height with the existing damping, so jumps read
  clearly without the view bouncing. Collision avoidance, controls and distance are unchanged.

### Network

- `player:move` gained one number, `vy`: non-zero exactly while in the air. The 7-number
  form (test bots, older clients) still validates as "on the ground".
- Validation: `|vy| ≤ 20 m/s`; the horizontal limit (12 m/s) already covers sprinting.
- Still ~15 Hz while moving or in the air. Takeoff and landing are sent immediately, and a
  stationary jump is throttled like movement.
- Remote players predict the arc from the last message with the same gravity (stopped by the
  ceiling grid, landing on the local ground). A new message blends any vertical difference
  away instead of popping. Remote sprinting needs nothing new: the animation follows speed.

### Smoke tests (2 rendered clients; dev and production via the LAN address)

| Check | Result |
|---|---|
| Walking unchanged | 4.200 m/s |
| Sprint | 4.2 → 4.70 (+0.1 s) → 5.63 (+0.3 s) → 6.28 (+0.6 s) → 6.50; back to 4.2 smoothly |
| Diagonal sprint | 6.49 m/s (W+D+Shift), 4.20 m/s (W+D) |
| Jump standing / walking / sprinting | peak 1.199–1.200 m, airtime 0.78–0.80 s, speed kept (0 / 4.20 / 6.47), lands exactly on the ground |
| Crouch before takeoff | yes (0.05 s) |
| Mashing Space 7× in one jump, then holding Space 1.5 s | 2 jumps in total (one each), no double jump |
| Run + jump into a wall / the map edge | stops at x −7.735 / 107.640, identical to walking |
| Jump under a low canopy (1.60 m) | head stops at 1.60 m, then lands |
| Ground following | unchanged (road 0.045, sidewalk 0.150, curb 0.160) |
| Remote view | 3/3 jumps seen with peaks 1.19–1.21 m and 0.75–0.78 s; sprint seen at 6.50 m/s; no vertical pops (≤ 16 cm per 60 Hz frame, rising at 6 m/s); lands on the ground |
| Earlier suites | axe 13/13, knockout 22/22, Phase 2 multiplayer 16/16, Phase 1 movement values unchanged |
| Production build | passes |

### Performance (HD 5450, same route, one ~35 s run each)

| | Phase 3.1 | Phase 3.2 |
|---|---|---|
| Medium, alone (avg / 1% low FPS) | 30.7 / 15.6 | 30.8 / 13.8 |
| Auto, alone | 44.9 / 16.9 | 48.9 / 23.9 |
| Medium, 8 players | 30.8 / 15.0 | 30.7 / 19.9 |
| JS heap after GC (alone) | 18.8 MiB | 19.5 MiB (ceiling grid) |
| Upload while moving | 724 B/s | 751 B/s (one more number per message) |

No measurable FPS change; the differences are within run-to-run noise. Ready time is
unchanged (2.1 s); building the ceiling grid adds no noticeable load time.

### Phase 3.2 limitations

- *(Superseded by Phase 3.3: you can now jump onto benches, vehicles and containers, over low fences, and fall off edges.)*
- The ceiling grid has 0.5 m resolution and uses the nearest node, so at the very edge of a
  roof the head may stop up to ~25 cm early or late. Canopies count as ceilings, so jumps
  under low tree branches are short.
- Remote arcs are predicted between 15 Hz updates. A sender that hits a ceiling corrects
  the remote copy on the next message (≤ 66 ms).
- Jumping players are harder to tag: the server's tag check needs |Δheight| ≤ 1.2 m, so a
  player at the top of a jump dodges a swing.

## Phase 3.3 — elevated surfaces and improved jumping

Jump onto benches, truck beds, containers and vans, walk across them, jump over the low
fences, and fall naturally when you walk off an edge. The map and both GLB files are unchanged:
everything is derived from the existing geometry when the town loads.

### Objects in the town (measured from the geometry, heights above the ground)

| Object (count) | Footprint | Top surfaces | Standable | Reachable with 1.4 m |
|---|---|---|---|---|
| bench (6) | 2.54 × 0.73 m | seat and frame 0.79–0.82 m | yes | yes |
| truck (2) | 5.15 × 2.38 m | flatbed 0.6–1.0 m, cab 1.4–1.7 m | yes | bed yes (cab not tested) |
| small container (2) | 1.87 × 1.10 m | 1.11 m | yes | yes |
| van (6) | 4.69 × 2.28 m | rear step 0.71 m, short front ledge (hood) 1.10–1.28 m, roof 1.82 m | yes | hood, then roof |
| generator (2) | 4.66 × 1.64 m | 1.0–1.54 m | yes | no (needs ~1.6 m) |
| crate container (2) | 3.91 × 1.70 m | 1.4 m, raised part 1.7 m | yes | no |
| big container (2), trailers (3) | 6.1 × 2.1 m, 5.5–6.0 × 2.3–2.5 m | 2.1 m; 2.3–2.6 m | yes | no (too high, by design) |
| fences (10, one row) | 4.1–4.3 × 0.2–0.3 m | rails 0.9–1.1 m, posts 1.31 m | no (thin) | jump over |
| utility boxes, cable reels, boards, signs, pylons, water tanks | | 1.6–6.7 m, narrow or round | no | — (block) |
| buildings | | | no (Phase 3.5: yes, with Super Jump) | — (always block at street level) |

Porches and the metal/wooden plates were already walkable ground (heightfield) and stay so.

### Jump height

Same gravity (15 m/s²), so the jump feels the same, just higher. Measured with running jumps
from 9 takeoff distances (0.6–2.6 m before the edge), walking:

| Jump height | Bench 0.82 m | Van hood → roof 1.82 m | Generator 1.54 m | Crate container 1.71 m |
|---|---|---|---|---|
| 1.2 m | 9/9 | 4/9 (precise timing) | 0/9 | 0/9 |
| **1.4 m (chosen)** | 9/9 | **9/9** | 0/9 | 0/9 |
| 1.6 m | 9/9 | 9/9 | 9/9 | 2/9 |

**1.4 m / 0.86 s** is the setting: it makes the vans comfortable without being excessive.
1.6 m would also open the generators; containers ≥ 2.1 m and trailers stay out of reach.

### Collision changes (`src/world/Town.ts`, `src/world/CollisionWorld.ts`)

- **Real top surfaces:** each prop and vehicle is rasterised once at load into a 0.2 m grid in
  its own frame. Each cell holds its highest flat, upward-facing surface; cells under steep faces
  such as a windshield take their highest neighbour. Cells in the same 10 cm height band are
  merged into oriented boxes (a van → about 55 boxes: hood ledge, roof, step, windshield,
  mirrors…), all still simple boxes in the existing broad-phase grid.
- **Standable:** a cell is standable when some 0.4 × 0.4 m block containing it is level within
  ~0.2 m (roof, seat, the van's short hood ledge). Single-cell features (rails, rims, lips,
  mirrors) and objects on the "not standable" list block but can't be stood on.
- **Height-aware blocking:** a solid blocks while the feet are below its top. Standable boxes
  can be stepped onto from 0.2 m below (`STEP_UP`, like a curb); everything else must be cleared
  completely. Wall sliding, the map boundary and buildings are unchanged.
- **Landing:** while falling, the player lands on the highest surface at or below the feet:
  ground, a bench seat, a van roof… (`surfaceBelow`). Several heights at one spot are fine.
- **Walking into a side never lifts you onto it:** on the ground only surfaces within 0.2 m
  count.
- **Falling:** when the surface under you drops away by more than 0.25 m (`fallStart`), you're
  airborne with gravity and keep your horizontal speed, then land with the usual squash. Small
  curbs and porch ramps are still followed smoothly.
- **Air braking:** with no movement key held in the air, horizontal speed now brakes at 10/s
  (about 0.4 m to stop) so you can stick a landing on a 0.73 m-deep bench; steering with keys
  held is unchanged (5/s).
- **Ceilings:** vehicle and prop tops are no longer part of the ceiling grid (standing on a van
  roof isn't "under" it), and ceilings at or below the feet are ignored.

### Camera near trees

Tree canopies (191 boxes from the leaf meshes, 80% of their width) are *soft* camera blockers:
when one is between the character and the camera, the camera eases in front of it (rate
12/s), and eases back out slowly (3/s) when it's gone. Building collisions still snap
instantly so walls never clip. Name labels also hide behind canopies.

### Multiplayer

No protocol change: position (including height) and `vy` were already sent. Remote players use
the same surface and collision queries:
- **On a surface:** looked up at the sender's last reported position, so they stand on the bench
  or roof and don't sink, even while the smoothed position is still catching up.
- **In the air:** the arc is predicted and lands on the highest surface below.

### Smoke tests (2 rendered clients; dev and production via the LAN address, all pass)

| Check | Result |
|---|---|
| Jump onto a bench | stands at 0.82 m; the other client draws it at the same height (±0 cm) |
| Walk into a bench side | blocked at the edge, feet stay on the ground (no snapping) |
| Jump onto a truck bed | stands at 0.95–0.97 m |
| Van: hood ledge, then roof | 1.26 m → 1.82 m; the other client draws it on the roof (±0 cm) |
| Jump on the van roof | full 1.40 m above the roof (no false ceiling) |
| Walk across the roof and off the back | ~17 frames on the roof, then a 0.49 s fall from vy 0 keeping 4.20 m/s, lands on the ground |
| Remote view of the fall | arc and landing, no vertical pops (≤ 11 cm per 60 Hz frame) |
| Low fence | walking stops at the fence; a sprint-jump lands 1.7 m beyond it |
| Tall object (trailer 2.3 m) | a sprint-jump stops at its side, on the ground |
| Ceiling (tree canopy at 1.76 m) | the head stops at it |
| Camera behind a pine | eased in from 6.06 m to 2.13 m with no oscillation, character visible; back to 6.08 m when walking away |
| Flat-ground walking / wall limit | 4.200 m/s, x −7.735 (unchanged since Phase 1) |
| Earlier suites | jump/sprint 12/12 (with 1.4 m), axe 13/13, knockout 22/22, Phase 2 multiplayer 16/16, Phase 1 movement values unchanged |
| Production build | passes |

### Performance

Phase 3.2 vs 3.3, same route, HD 5450, one ~35 s run each:

| | Phase 3.2 | Phase 3.3 |
|---|---|---|
| Medium, alone (avg / 1% low FPS) | 30.3 / 17.1 | 30.3 / 17.1 |
| Auto, alone | 48.9 / 23.9 | 48.1 / 24.9 |
| Medium, 8 players | 30.3 / 16.3 | 30.0 / 18.0 |
| JS heap after GC (alone) | 19.5 MiB | 19.7 MiB |

Collision queries (measured in the browser): one collision step next to a van (the densest spot,
~55 boxes) 2.5 µs (≤ 8 per frame), on open road 0.13 µs; surface lookup 0.9 µs; canopy camera
ray 0.7 µs. Building the surfaces and canopies at load is part of the ~0.6 s scene setup;
ready time is unchanged.

### Phase 3.3 limitations

- Surfaces come from a 0.2 m grid: edges can be up to ~10 cm off. Sloped surfaces become
  10 cm steps, walked like small stairs.
- One surface per object per spot (its highest); objects have no "inside" (you can't get under a
  van or a truck bed's overhang).
- Thin parts are not standable by design (fence rails, bench backrest tops, mirrors). Dropping
  onto one slides you off sideways instead of landing.
- Generators, crate containers, big containers and trailers can't be reached from the ground with
  1.4 m. Raising `jumpHeight` to 1.6 opens the generators.
- Canopy camera blockers are boxes: around the edge of a canopy the camera may move in slightly
  early or late. If the character itself stands inside low branches, the leaves still cover it.
- Remote players' arcs are predicted between updates; landing on a small surface can be
  corrected by the sender's next message (≤ 66 ms).

## Phase 3.4 — player nicknames

The game opens on a small welcome card over the live town: the Koreez mascot, the title, a
nickname field and **Play**. Players join the shared world only after pressing Play with an
accepted nickname, and that nickname replaces "Player N" everywhere.

### Welcome screen (`index.html`, `src/ui/Welcome.ts`, `src/style.css`)

- Shown once the town has loaded, on top of the real scene (the camera slowly looks around).
  No second scene, no extra render loop, no backdrop blur: a plain card and a soft vignette.
- The HUD is hidden behind it, and movement, jumping, swinging, the scoreboard and mouse
  capture are all off until Play. Keys typed in the card never reach the game.
- `Enter` or **Play** checks the name with the same rules as the server; a short message
  explains what's wrong and updates as you type. A valid name starts the game at once
  (the mouse is captured by the same click) and connects.
- The nickname is saved in `localStorage` (`koreez-town.nickname`, nothing else) and
  pre-filled next time; it can be edited before pressing Play. Refreshing the page returns
  to the welcome screen. There are no mid-game name changes.

### Nickname rules (`shared/nickname.ts`, used by both browser and server)

- Unicode NFC. Any kind of space becomes a normal space, surrounding spaces are trimmed,
  and runs of spaces collapse to one.
- 2–20 characters (code points).
- Allowed: letters of any script with their accents (Armenian, Latin, Cyrillic, Greek,
  Arabic, CJK, …), digits, space, `_` and `-`. At least one letter or digit.
- Rejected, not silently removed: control and invisible format characters (zero-width,
  bidi overrides), markup characters (`< > & " '`), other punctuation, symbols, emoji,
  and stacks of more than 3 combining marks.
- Duplicates are compared case-insensitively after NFKC ("Anna" = "anna" = "ＡＮＮＡ").
- Names are always shown as plain text (`textContent` / text nodes), never as HTML. Inside
  sentences they are wrapped in Unicode isolates, so right-to-left names don't reorder the
  text around them.

### Multiplayer (`server/index.ts`, `src/net/Multiplayer.ts`)

- **Protocol change:** the handshake (`auth`) carries `name`, the requested nickname,
  next to the existing `session` and `resume`. No new events and no change to any message;
  `PlayerInfo.name` now holds the accepted nickname.
- The page only connects after Play. The server checks the name in the connection
  middleware: an unacceptable or missing name gets the connect error `bad-name` before
  the player exists, so nobody else ever sees it. Raw input over 100 characters is refused
  before any other work.
- **Duplicates:** the lowest free suffix is appended (`Anna` → `Anna 2`, `Anna 3`…), cutting
  the name if needed to stay within 20 characters. The player is told once ("Anna is taken,
  so you are Anna 2").
- **Reconnects and refreshes:** the existing 30 s reservation per tab now also holds the
  final nickname. Nobody else can take it meanwhile, and the same tab gets it back
  unchanged, with its colour and scores, so suffixes never pile up. Asking for a different
  name on return gives the new name and keeps the scores.
- Ids are still temporary per connection and are the only identifiers. Names are never
  used to identify anyone.

### Interface

Nicknames appear in:
- name labels above other players;
- your own indicator in the top bar;
- the Tab scoreboard;
- the knockout overlay ("Tagged by Արամ!") and the feed ("Anna tagged Миша").

Long names stay on one line, with an ellipsis if unusually wide (labels 170 px, top bar
160 px, scoreboard 210 px). Colours are unchanged.

### Smoke tests

All on one Windows PC (headless Chrome clients plus raw Socket.IO clients), against the
production build served by `npm start` over the LAN address.

| # | Check | Result |
|---|---|---|
| 1 | Welcome screen on load; HUD hidden; no connection; W / Space / Tab do nothing | pass |
| 2 | Valid names accepted, shown in the top bar, saved | pass |
| 3 | Armenian (`Արամ`), English (`Anna`), Russian (`Миша`) | pass |
| 4 | Invalid names rejected with a message (spaces only, 1 char, 21 chars, `<b>hi</b>`, emoji, `;`, `__`); message clears while typing | pass |
| 5 | Duplicates: `anna` → `anna 2`, `ANNA` → `ANNA 3`; 20-char name → `Abcdefghijklmnopqr 2`; "is taken" notice | pass |
| 6 | Clients see each other's names on labels, KO overlay and feed | pass |
| 7 | Tab scoreboard shows nicknames and scores | pass |
| 8 | Nickname pre-filled after refresh | pass |
| 9 | Refresh / network drop within 30 s keeps name, colour and scores; no extra suffix; reservation blocks others; renaming on return keeps scores | pass |
| 10 | 19 malformed handshakes (non-strings, objects, markup, controls, bidi, 20 kB…) refused with `bad-name`; server unaffected | pass |
| 11 | Movement and sync; regression suites `mp-smoke` 16/16, `mp-ko` 23/23, `mp-jump` 12/12, `mp-surfaces` 15/15 | pass |
| 12 | `npm run build` | pass |

The nickname suite has 17/17 checks passing, plus a 39-case unit test of the validator.

![Welcome screen](docs/screenshots/phase3/welcome.png)
![Custom nicknames in multiplayer](docs/screenshots/phase3/multiplayer-nicknames.png)
![Scoreboard with nicknames](docs/screenshots/phase3/scoreboard-nicknames.png)

### Phase 3.4 limitations

- Nicknames are not accounts: anyone can pick any free name, and a name is only held while
  its player is connected or within 30 s of leaving.
- Length counts Unicode code points, not visible symbols. A name written with separate
  combining accents uses more of the 20 than its precomposed form (NFC composes most of them).
- Mixed-script look-alikes ("Аnna" with a Cyrillic А) count as different names.
- Names need a font that covers their script; Windows, macOS, Android and iOS cover the
  common ones (Armenian, Latin, Cyrillic) out of the box.
- A tab left open from before this update has no nickname. The server refuses it and it
  shows "Offline" until it's refreshed. Scripts and bots must send `auth.name`;
  `tools/mp-bots.mjs` does.

## Phase 3.5 — random power-ups

Six collectibles float around the town at any time. Touch one to collect it; the server
decides who gets it, and a new one appears elsewhere 10–20 s later.

| Power-up | Looks like | Effect | Lasts |
|---|---|---|---|
| Speed Boost | yellow lightning bolt | walking and sprinting speed ×1.35 (4.2 → 5.67 m/s, 6.5 → 8.78 m/s), eased in and out | 10 s |
| Super Jump | green upward arrow | jump peak 5.5 m instead of 1.4 m (same gravity): high enough to land on the houses | 15 s |
| Protection Shield | blue shield | can't be tagged; transparent blue bubble | 8 s |
| Mystery Box | purple box with "?" | one of the three above, chosen by the server, with its usual length | — |

All gameplay numbers are in `shared/powerups.ts`, used by both the browser and the server.
That file also holds the number of collectibles (6), the replacement delay (10–20 s), the
kind weights (equal), the spacing between collectibles and the pickup ranges. The server
can override the count with the `MAX_POWERUPS` environment variable.

### Rules (decided on the server)

- **Abilities:** different kinds can be active at once. Picking up one you already have
  restarts its timer; it never stacks or gets stronger.
- **Pickup:** the page asks for a collectible when its character overlaps it (0.75 m
  horizontally, feet from 0.85 m below to 1 m above its resting height). It sends its exact
  position first. The server accepts if the player's last reported position is within
  1.5 m horizontally (−1.2/+1.5 m vertically).
- **Ignored without a reply:**
  - malformed ids, and unknown or already-collected collectibles;
  - players who are knocked out, or who haven't reported a position yet;
  - players who are too far away.

  Node handles messages one at a time and removes the collectible on the first valid
  request, so two simultaneous requests can never both win.
- **Mystery Box:** the reward is picked on the server, and the notification reveals it.
- **Protection Shield:** tracked separately from the 2 s spawn protection, and either one
  blocks a tag. Swinging ends spawn protection but not the shield.
- **Tagged:** all of the player's abilities end at once (nothing carries over to the respawn).
- **Reconnects and refreshes:** the per-tab 30 s reservation also keeps each ability's
  original end time, so a reconnect neither restarts nor extends it.
- **Server timing:** the server keeps absolute end times. Clients get "ms left" and count
  down on their own clock, the same as the knockout timers.

### Spawn spots (`shared/powerup-points.ts`, generated by `tools/powerup-points.mjs`)

There are 46 spots:

| Where | Spots |
|---|---|
| Streets | 12 |
| Sidewalks | 9 |
| Grass | 10 |
| Gravel yards (plaza-like work yards) | 5 |
| Van roofs | 5 |
| Container tops | 2 |
| Bench seats | 2 |
| Generator top | 1 |

- **Ground spots:** reachable on foot from the spawn, 0.9 m clear of every solid, flat,
  with open sky (no porch roof or tree canopy), and away from the join spawn area. The
  ground type comes from the walkable mesh under the spot.
- **Raised spots:** the real `PlayerController` is simulated running and jumping at each
  candidate top, from 12 directions and several run-ups, walking and sprinting, with the
  normal 1.4 m jump. A top is accepted only if it lands there at least 3 times. Van roofs
  are reached through the hood, as a player would. Trailers and the 2.1 m containers
  aren't reachable that way, so they are not used.
- **Placement:** the server never puts two collectibles on one spot. It prefers spots at
  least 15 m from other collectibles and 4 m from players, and it doesn't reuse the spot
  that was just emptied.

### Rooftops (Super Jump)

With Super Jump you can land on every house, barn and barrack, and on the porch roofs. The
map and GLB files are unchanged; only the way collisions are built from them changed
(`src/world/Town.ts`).

- **Buildings and porch roofs:** the roofs can be stood on and walked on their real shape;
  walls at street level block exactly as before, and the porch below a porch roof is still
  walkable. (Phase 3.5 first built roofs from stepped boxes; Phase 3.5.1 replaced them with
  continuous roof surfaces, see below.)
- **Heights:** roof edges are at 2.3–4.9 m and ridges at 2.5–6.0 m. The normal 1.4 m jump
  reaches none of them, so everyday movement is unchanged.
- **Checked by simulation with the real player controller:**
  - Every building is reached from the street with the 5.5 m jump. For barns, barracks and
    house03 that works from almost every direction. On house02, the side where the 6 m wing
    stands needs a hop from the lower roof.
  - Drops onto all roofs land on the roof and never inside a building (re-checked in 3.5.1).
- **Server:** the vertical speed limit rose from 20 to 25 m/s. A Super Jump off the highest
  roof lands at about 19 m/s.

### Protocol (Socket.IO, minimal additions)

- `world:init` gains `powerups: [id, kind, x, y, z][]`.
- `PlayerInfo` (in `world:init` and `player:joined`) gains `abilities: [speedMs, jumpMs, shieldMs]`.
- `powerup:spawned` (server → all): `[id, kind, x, y, z]`.
- `powerup:taken` (server → all): `[id, playerId, ability, durationMs]`. The ability is
  already resolved for a Mystery Box.
- `powerup:collect` (client → server): the collectible id. It goes through the same flood
  limit as movement.

There are no per-frame messages: collectibles turn and bob locally, and abilities count down
locally. Ability expiry and the clearing on a tag need no message. Every client applies them
from data it already has (the end time, `player:ko`, `player:respawn`).

### Visuals and interface

- **Collectibles:** each is an emissive extruded icon (bolt, arrow, shield) or a "?" cube
  floating 0.8 m above its spot. It turns slowly, bobs, and has a soft glow disc of its
  colour underneath. Geometry and materials are shared by every collectible of a kind. That
  is two draw calls per collectible, with no lights, shadows or post-processing. Objects
  are pooled and hidden beyond 110 m.
- **Pickup:** the icon pops and a coloured ring spreads out, on every screen.
- **Ability effects:** they show on your own character and on other players.
  - **Shield:** a transparent bubble with a brighter rim (a tiny fresnel shader).
  - **Speed Boost and Super Jump:** small bolt and arrow badges that circle the head.
  - Effects blink during their last 2 s.
- **HUD:** a compact panel under the title lists each active ability with its icon, name,
  seconds left and a shrinking bar. The DOM only changes when the whole second or the bar
  width (0.5 % steps) changes. The feed shows "Speed Boost! 10 s" or "Mystery Box:
  Super Jump! 15 s" for you, and "Anna got Speed Boost" for others.

### Smoke tests

All runs are on one PC: headless Chrome windows on the same machine connected to one
server over the LAN address. The new suite is `mp-power` (24 checks, production build):

| Area | Result |
|---|---|
| Six collectibles, identical on every client and the server; all on listed, valid spots (46/46) | pass |
| Touching collects it; gone on every client within ~0.2 s; HUD, feed and effect on both screens | pass |
| Replacement appears 10–20 s later on a free spot, on every client | pass |
| Speed Boost: walk 4.20 → 5.66 m/s, sprint 6.48 → 8.75 m/s, diagonals normalised, eases out | pass |
| Super Jump: peak 1.40 → 5.50 m, airtime 0.86 → 1.69 s, same gravity | pass |
| Super Jump still stops at porch roofs and tree canopies from below | pass |
| Super Jump lands on a barn roof (4.2–5.7 m); the other player sees it at the same height | pass |
| Super Jump ending in mid-air finishes that jump; the next one is normal (1.40 m) | pass |
| Shield: bubble on both screens, can't be tagged (even after swinging), ends on time | pass |
| Spawn protection stays separate; a second pickup restarts the timer without stacking | pass |
| A tag clears every ability on every client and the server | pass |
| Simultaneous requests: exactly one winner; bad, unknown, far and knocked-out requests ignored | pass |
| Mystery Box resolved on the server and revealed in the notification | pass |
| Late joiner gets the collectibles and others' active abilities | pass |
| Reconnect and page refresh keep the original end time | pass |
| No page errors | pass |

**Result: 24/24.**

The earlier suites also pass on the same build (power-ups active, rooftops on):

| Suite | Result |
|---|---|
| mp-smoke | 16/16 |
| mp-nick | 17/17 |
| mp-ko | 23/23 |
| mp-jump | 12/12 |
| mp-surfaces | 15/15 |

Against the dev server, `mp-power` passed 23/24 before the rooftop change. Its only failure
was the refresh check timing out while the dev build reloaded.

![Power-ups lying in the town](docs/screenshots/phase3/powerups-collectibles.png)
![Active abilities: HUD, shield bubble, ability badges](docs/screenshots/phase3/powerups-abilities.png)
![Super Jump: standing on a barn roof with all three abilities active](docs/screenshots/phase3/powerups-rooftop.png)

### Performance

Same route, HD 5450, Medium preset, alone, two ~35 s runs each. The server ran with
`MAX_POWERUPS=0` for the "off" case:

| | Power-ups off | Power-ups on (6) |
|---|---|---|
| Avg / 1% low FPS | 35.7 / 19.6 | 35.3 / 18.7 |
| Frame time p50 / p99 | 33.3 / 50 ms | 33.3 / 50 ms |
| Draw calls | 79–80 | 82 |
| Triangles | ~26,300 | ~26,600 |
| Geometries / textures | 64 / 10 | 67 / 12 |
| JS heap after GC | 20.5 MiB | 20.5 MiB |
| Upload while moving | ~790 B/s | ~780 B/s |

There is no measurable FPS change: the differences are within run-to-run noise. The
collectibles add two draw calls each when in view, and a few shared geometries and two
small canvas textures.

**Rooftops:** the stepped roof boxes of Phase 3.5 grew the collision world from 867 to 2,001
boxes; Phase 3.5.1 brought it back to 867 boxes plus 498 roof triangles (timings there).

### Phase 3.5 limitations

- **Pickups are judged by the last reported position.** A fast player who only brushes a
  collectible between two updates can miss it. The page re-sends its position right before
  asking, so this needs a very short touch.
- **Super Jump and roofs:**
  - A player on a roof can only be tagged by someone who gets up there too, so roofs are good
    hiding spots while the jump lasts. Getting down is always just walking off the edge.
  - (Fixed in Phase 3.5.1: stair-stepped slopes, uphill walks getting stuck, a 2 m patch at
    house02's front steps, and overhangs that couldn't be stood on.)
- **Speed:** the server checks speed only against its existing 12 m/s limit. A boosted
  sprint is 8.8 m/s, so a modified client could move at boost speed without the power-up,
  as before.
- **Shield and swinging:** a shielded player can still tag others; the shield only protects.
- **Colour:** the four kinds are told apart by shape as well as colour, but the blue
  shield and purple box look closest.

## Phase 3.5.1 — rooftop movement fix

Walking on roofs (reached with Super Jump) now follows each roof's real, continuous shape.
The map, the GLB files, the character, the normal 1.4 m jump and the 5.5 m Super Jump are
unchanged. No physics engine was added.

### What was wrong

Phase 3.5 turned every roof into boxes on a 0.2 m grid, merged in 0.1 m height bands, so a
slope became a staircase. Reproduced with the real `PlayerController`, walking 56 paths on
each roof type:

- **Stuck going uphill.** On the 32–40° roofs (house01, house03, barn03) and the 23–24°
  ones (barn01, house02), every uphill path stopped dead: 24 of 56 paths per roof. The
  next stair box within the body's radius was more than the 0.2 m step height above the
  feet, so it counted as a wall.
- **Little falls going downhill.** Height-following was smoothed (it lags behind a slope),
  and any drop of more than 0.25 m counts as walking off an edge. Going down a pitched roof
  the lag passed that, so the player kept dropping into short falls: 110–390 airborne
  frames per roof.
- **Bumps on gentle roofs.** On low-pitched roofs the 0.1 m bands showed as steady vertical
  jolts (rms 12–38 m/s² on barn01_add, barrack01, barrack04).

### What changed

- **Roofs are their real triangles.** Each building's and porch roof's upward faces above
  head height (flatter than 60°) become roof triangles. There are 498 in town, on their own
  small 4 m grid. A height lookup evaluates the exact plane of the triangle under the feet,
  so slopes are continuous and ridges are clean peaks. Only where no roof lies under the feet
  can a player stand up to 0.12 m past an edge, like on props.
- **Walls defer to the roof.** Each building is one footprint box again. It is solid only
  where no roof surface is within reach of the feet at the contact point, so at street level
  it blocks as before and up on the roof it doesn't. Porch posts now stop at the porch roof's
  underside instead of sticking up through the roof as a low wall.
- **Slope rule for steps.** A roof counts as a wall next to the feet only if it rises more
  than the 0.2 m step plus 1 m per metre of distance (45°). Every roof slope in town (up to
  40°) is walkable, while real steps between roofs still block.
- **Feet follow the slope exactly.** On a roof the feet are placed exactly on the surface,
  uphill and downhill, with no lag. A small step between two roofs (for example from the barn
  annex up onto the barn, or down from a house onto its porch roof) is eased in over about
  0.15 s as an offset that fades out, while the slope under it is still followed. A slope
  never triggers a fall; walking off an edge still does, with the normal fall and landing.
- **The character stays upright.** It is never tilted to the roof.
- **Jumping on roofs.** Jumps start and land on the slope. The jump ceiling ignores the roof
  you stand on: its grid nodes can sit a little uphill.
- **Remote players** are drawn on the roof at their drawn position, with the same exact slope
  following and step easing. Their short position prediction is checked against walls from
  the roof under the predicted spot. (Before this, on a 40° roof, a prediction 0.7 m uphill
  counted as "inside the building" and was pushed out to the eave.)
- **Knocked out on a roof:** you now stay on the roof (or the van, bench...) instead of
  dropping to street level inside the building.

Files: `src/world/CollisionWorld.ts` (roof triangles, `roofBelow`, the slope rule, roof
walls), `src/world/Town.ts` (building and porch-roof colliders),
`src/character/PlayerController.ts` and `src/net/RemotePlayers.ts` (following roofs), and
`src/main.ts` (the debug `teleport` takes an optional height, for tests).

### Results

All tests ran on one PC (two browser clients for the multiplayer checks). Test scripts are
not part of the build.

**Walking (the real `PlayerController` at 60 FPS; 56 paths per roof: uphill, downhill,
across the slope, over ridges, walking and sprinting):**

| Roof (pitch) | Stuck paths before → after | Airborne frames before → after | Height error after |
| --- | --- | --- | --- |
| house01, house03 (32–33°) | 24 → 0 | 110 / 183 → 0 | 0.00 m |
| barn03 (39–40°) | 24 → 0 | 294 → 0 | 0.00 m |
| barn01, house02 (23–24°) | 24 → 0 | 259 / 386 → 0 | 0.00 m |
| barn01_add, barrack01, barrack04 (low pitch) | 0 → 0 | 0 / 0 / 9 → 0 | 0.00 m |
| porch roofs, flat barracks | 0 → 0 | 0 → 0 | 0.00 m |

- Before the fix, the 0.1 m bands also made the feet float up to 0.19 m above the real slope,
  and caused vertical jolts on gentle roofs (rms 12–38 m/s²). After the fix, those roofs
  measure rms 0.1–1.2 m/s².
- Average speed on roofs is 91–98% of the speed on flat ground, the same as before. At 30 FPS
  the results are the same.
- On pitched roofs the vertical acceleration now comes almost entirely from crossing a ridge.
  There, the climb turns into a descent in one frame. This is a change of direction, not a
  jump in position (the height error stays 0.00 m), and the camera smooths it.

**Jumping and falling:**

- The normal jump still peaks at 1.4 m and Super Jump at 5.5 m, on flat ground and on every
  roof slope. Jumps take off from the slope and land on it.
- Super Jump reaches all 42 roofs tested; the normal jump reaches none. On house02's tall
  side, a jump from the ground works in 8 of 16 directions, as in Phase 3.5.
- Walking off each roof edge (16 directions) gives a normal fall and landing. The one
  exception is a porch roof edge that runs into the house wall, which correctly blocks.
- Dropping onto roofs: 6,744 drops on a grid over every roof. 6,738 landed on the roof. The
  other 6 were on barn03's narrow door canopy, where the wall pushes the player to the
  ground. None ended inside a building.

**Remote players (two clients, 9 roof types):**

- While walking, walking back, sprinting and crossing the slope, the remote copy sits exactly
  on the roof (0.000 m), the same as the local player.
- The only deviation is 0.08–0.2 m while a step between two roofs eases in.
- Landings are flagged for a single frame, as before.

**Visual check:** in the game, walking up barn03's 40° side, over the ridge, down the other
side and off the eave, the character stays upright with its feet on the corrugated roof the
whole way. The other client shows the same.

![Walking over barn03's ridge](docs/screenshots/phase3/rooftop-ridge.png)

**Ground surfaces unchanged:** street, benches, vehicles and other elevated surfaces passed
mp-surfaces 15/15 and mp-jump 12/12.

**Regression tests (production build):**

- mp-smoke 16/16
- mp-nick 17/17
- mp-ko 23/23
- mp-power 24/24 (including standing on barn01's roof at 5.65 m, which the other client sees
  at 5.64 m)

**Cost:** 867 boxes plus 498 roof triangles, down from 2,001 boxes in Phase 3.5. A full
collision step takes at most 1.87 µs, on a barn roof. A roof height lookup takes at most
0.76 µs. For comparison, a step takes 0.25 µs on the open road and 0.95 µs beside house02's
wall. These are fractions of a microsecond per frame, so no separate FPS benchmark was run.

**Production build:** `npm run build` passes. JS 851.38 kB (gzip 236.62 kB).

### Phase 3.5.1 limitations

- **Ridges are sharp.** Walking over a ridge, the vertical direction turns in one frame. The
  feet stay on the roof and the camera smooths it, but there is no rounding.
- **Steps between roofs ease in over ~0.15 s.** During that time the feet are up to ~0.2 m
  off the surface.
- **Partial overlap at steps.** Next to a step up between two roofs, the body can overlap the
  higher part by a few centimetres before it stops, because of the 45° slope rule.
- **Camera when falling past a wall.** Dropping off an eave right beside a wall, the camera
  is pushed close to the character for a moment (existing camera collision).
- **Overhangs and narrow ledges.** A narrow door canopy (barn03, 2.2 m) can be landed on, but
  the barn wall pushes you off it.
- **Unchanged from Phase 3.5:** roofs as hiding spots while Super Jump lasts. On house02 the
  tall side still needs a hop from its lower roof part.

## Phase 3.6 — Flame Blaster power-up

A fourth power-up: a chubby toy fire gadget that replaces the axe for 15 s. Clicking (the
usual swing) puffs a playful magical flame instead of chopping. The flame burns nothing and
doesn't spread. (In Phase 3.6 it never tagged anyone; since Phase 3.6.1 it tags with a longer
reach than the axe, see below.) Map, GLB files, movement, rooftops,
the other power-ups, nicknames and the scoreboard are unchanged; no new dependencies.

| Power-up | Looks like | Effect | Lasts |
|---|---|---|---|
| Flame Blaster | red-orange flame with a yellow-orange inner flame | the gadget replaces the axe; click for magic flames, which tag at up to 3.6 m (Phase 3.6.1) | 15 s |

It works like the others: it activates on pickup, collecting it again restarts the 15 s (no
stacking), it ends when you are tagged, and the Mystery Box can give it (now one of four).
Collectible weights stay equal, so each kind, Mystery Box included, is 1 in 5.

![The Flame Blaster collectible](docs/screenshots/phase3/flame-blaster-collectible.png)
![The gadget in hand](docs/screenshots/phase3/flame-blaster-equipped.png)
![A flame puff](docs/screenshots/phase3/flame-blaster-flame.png)

### Gadget (`src/character/FlameBlaster.ts`)

Built from Three.js primitives like the axe: an egg-shaped orange body with a red tail cap and
band, a red flower-cup nozzle with five round "petals" and a glowing mouth, a dark gray grip
with a ball end, a glowing yellow crystal on top, a flame badge on each side and two little
lights. No tanks, hoses or other realistic parts. It is two merged, vertex-coloured meshes
shared by every character: the lit body and the unlit glowing details (the crystals gently
pulse). No textures, no lights, no shadows.

**Swap:** on pickup the axe shrinks away and the gadget pops in with a small overshoot
(0.36 s). On expiry the gadget shrinks and the axe comes back the same way. While knocked out
the swap is instant (the character is hidden).

**Aiming:** while a flame puff is on, the right arm comes up and points the gadget straight
ahead (slightly upward), with a small playful shake and a slight lean back. It eases in and
out, and it replaces the chop animation. Walking, sprinting and jumping are unaffected.

### Magical flame (`src/fx/MagicFlames.ts`)

One pooled particle system for every character, two draw calls in total:

- soft layer (normal blending): orange flame tongues turning red, then deep red, as they rise and fade;
- glow layer (additive blending): a bright yellow core and small twinkling golden embers.

Shapes are drawn in the fragment shader (a teardrop pointing up, or a round ember), so there
are no textures. Each click gives 0.6 s of flame; clicking again during a puff simply keeps
it going. The flame swells in over ~0.1 s and dies down over ~0.2 s. The particles drift up,
slow down, travel along with a running player and are gone ~1.3 s after the last puff.

| Graphics quality | Particles (soft + glow) | Emission rate |
|---|---|---|
| Low | 40 + 36 | ×0.5 |
| Medium | 70 + 64 | ×0.75 |
| High | 110 + 100 | ×1 |

Auto uses the budget of its current feature level. Buffers are allocated once at the largest
size; each frame only the live particles are written and uploaded, with no allocations. Remote
flames more than 70 m from the camera are not emitted. No dynamic lights, bloom or
post-processing.

### Multiplayer and HUD

- **Abilities:** the ability timers are now `[speed, jump, shield, flame]` (`AbilityTimes`,
  `PlayerInfo.abilities`), so collectible availability, activation, expiry, remaining time,
  reconnects and late joiners work exactly like the other power-ups.
- **Flame puffs:** they reuse the existing `player:swing` message. Everyone knows who holds a
  blaster from the ability timers and shows that player's swing as a flame. The server relays
  it as usual but skips the tag check while the sender's Flame Blaster is active. No new
  messages.
- **HUD:** a "Flame Blaster" row with a two-tone flame icon, the seconds left and a red-orange
  progress bar (blinking in the last 2 s). The pickup notification reads "Flame Blaster! 15 s.
  Click for magic flames"; others see "Anna got Flame Blaster".
- **Testing aid:** the server's `POWERUP_KINDS` environment variable limits the kinds that
  appear (e.g. `POWERUP_KINDS=flame,mystery`). Unset, all kinds appear as before.

![The flame seen by another player](docs/screenshots/phase3/flame-blaster-remote.png)

### Files

New: `src/character/FlameBlaster.ts`, `src/fx/MagicFlames.ts`. Changed: `shared/powerups.ts`
(the `flame` ability, its 15 s and weight, `ABILITY_INDEX`), `shared/protocol.ts` (comments),
`server/index.ts` (four timers, no tag while flaming, `POWERUP_KINDS`), `src/fx/powerupArt.ts`
(colour, name, flame outlines, two-tone icon), `src/fx/Collectibles.ts` (the flame
collectible), `src/character/PlayerState.ts` (`blaster`), `src/character/KoreezCharacter.ts`
(swap and aiming), `src/net/Multiplayer.ts`, `src/net/RemotePlayers.ts`, `src/main.ts`.

### Tests (one PC, headless Chrome, production build on port 3300)

Flame Blaster test (`POWERUP_KINDS=flame,mystery`), 17/17:

- **Collectibles:** they appear on every client.
- **Pickup:**
  - the server grants it for 15 000 ms;
  - the axe → gadget swap takes about 0.3–0.5 s;
  - the HUD row (two-tone icon, "Flame Blaster 15 s", bar) and both notifications appear;
  - the other player sees the gadget and the timer.
- **Click:**
  - particles appear on both screens (peak ~45 on Medium, ~30 on Low);
  - they swell in and fade out, and nothing is left after ~1.3 s;
  - a player 1 m in front was not tagged.
- **Second pickup:** 9.7 s → 14.8 s left, with no stacking.
- **Dropped connection:** the gadget and end time are kept (14.8 s → 13.5 s after 1.3 s offline).
- **Late joiner:** sees the gadget (12.6 s left) and the next puff.
- **Expiry:** the axe comes back (0.32 s swap) on all three screens and the HUD row goes. The
  next swing tags again.
- **Tagged while holding it:** the Flame Blaster ends everywhere.
- **Mystery Box:** 21 boxes gave `{jump 6, flame 6, speed 5, shield 4}`. A Flame Blaster from a
  box shows "Mystery Box: Flame Blaster! 15 s".
- **Quality budget:** the particle budget is 76 / 134 / 210 on Low / Medium / High, and Auto
  gives 134 (Medium).
- **Errors:** no page errors.

Regressions:

| Suite | Result |
|---|---|
| power-ups (updated for the fourth kind) | 24/24 |
| rooftops and surfaces | 15/15 |
| jumping and sprinting | 12/12 |
| multiplayer smoke | 16/16 |
| knockout game | 23/23 |
| nicknames and scoreboard | 17/17 |

Build: JS 866.21 kB (gzip 242.13 kB), up from 851.38 kB (236.62 kB). No benchmark was run.
Cost is one small particle update per frame, and four draw calls while a Flame Blaster is
visible: two for the gadget and two for the flames, only while particles are alive.

### Phase 3.6 limitations

- ~~No tagging while it lasts~~ and ~~flames pass into walls~~: both fixed in Phase 3.6.1.
- **Point sprites.** The flame shapes always face the camera and are drawn upright in screen
  space; very close to the camera (under ~0.5 m) a particle can look large.

## Phase 3.6.1 — Flame Blaster tagging

The Flame Blaster's flame now tags players like the axe, with a longer reach: a player the
visible flame touches is knocked out, using the existing cartoon knockout stars, scoring and
three-second respawn. Spawn protection and the Protection Shield still save you. The 15 s, the
axe coming back on expiry and everything else from Phase 3.6 are unchanged. Nothing burns.

| | Axe | Flame Blaster |
|---|---|---|
| Reach (player centre to target centre) | 1.7 m | 3.6 m (configurable) |
| Area | 75° to each side | a narrow flame: 0.4 m off its axis at the player, widening 0.2 m per metre (1.1 m at 3.6 m) |
| When it tags | once, at the chop (0.21 s) | any time while the flame is on (0.6 s per click), once it has grown to the target |
| Tags per click | at most one | at most one (the nearest player in the flame) |
| Walls | — | stop the flame and its tagging |

![The flame reaches a player at 2.9 m and tags them](docs/screenshots/phase3/flame-tag-range.png)
![A player at 4.1 m is out of reach: the flame stops short](docs/screenshots/phase3/flame-tag-out-of-range.png)
![A tree trunk stops the flame](docs/screenshots/phase3/flame-tag-wall.png)

### How the tagging area matches the flame

The settings are in `shared/powerups.ts` (`POWERUPS.flame`), used by both the server and the
browser:

- **Length:** the visible flame's centre line ends 0.3 m short of the range, so it just touches
  the body of a player standing at it. Each flame particle's speed is computed from the range.
- **Growth:** a new flame grows to full length in 0.42 s, slowing down as it goes. The server
  uses the same curve (`flameFront`), so a nearby player is tagged sooner than a distant one,
  when the flame visibly reaches them. Clicking during a flame keeps it at full length.
- **Axis:** the flame starts at the nozzle, measured on the aiming character (0.42 m ahead,
  0.7 m up, 0.32 m to the right). The server's area uses the same offset.
- **Walls:** the server doesn't load the map, so with each click the browser measures how far
  the flame gets before a solid (building walls, trunks, poles, vehicles). The measurement uses
  the same collision data as movement (`CollisionWorld.raycastSolid`) and is sent as
  `player:swing [counter, reach]`. The server limits the area to it and never lets it exceed the
  range. Every browser also stops the visible flame at the same wall.

### Server and balancing

- **Checks:** while a flame is on, the server checks it every 100 ms against the latest
  reported positions. A click can score at most one knockout, and a knocked-out player can't be
  tagged again, so nothing is scored twice. The flame stops when it goes out, when its owner
  is knocked out or when the Flame Blaster expires.
- **Shared code:** the axe and the flame share the same protection check and knockout code
  (`taggable`, `knockout`).
- **Range:** change `range` in `shared/powerups.ts`, or start the server with
  `FLAME_RANGE=<m>` (1–8 m). The server sends it to every browser in `world:init`, and the
  visible flame resizes to match. The other values (`halfWidth`, `widen`, `growMs`, `puffMs`)
  are in the same place.

### Files

Changed:

- `shared/powerups.ts`: the flame's area, growth and `flameFront`.
- `shared/protocol.ts`: the swing payload with the reach, and `flameRange` in `world:init`.
- `server/index.ts`: flame checks, `FLAME_RANGE`, and the shared `taggable`/`knockout`.
- `src/world/CollisionWorld.ts`: `raycastSolid`.
- `src/fx/MagicFlames.ts`: particles sized to the range, stopping at walls.
- `src/net/Multiplayer.ts`: sends the reach, receives the range.
- `src/main.ts`: wiring and the debug hooks.

### Tests (one PC, headless Chrome, production build)

Flame tagging test, 17/17. Two rendered players (Anna tags, Aram is the target) and a scripted
second target, on a server with `POWERUP_KINDS=flame,shield`.

- **Range:**
  - Aram 2.9 m ahead (beyond the axe's 1.7 m) is tagged 327 ms after the click. The visible
    flame reaches 3.33 m (Aram's body starts at 2.6 m).
  - One knockout is scored, the same on both scoreboards, and Aram respawns 3015 ms later.
- **Protection:**
  - Spawn protection, right after the respawn: no tag.
  - Protection Shield: no tag.
- **Visible flame against the area:**
  - At 4.1 m: no tag. The flame reaches 3.2 m, short of Aram's body at 3.8 m.
  - 2 m ahead, 1.6 m off the axis: no tag. The flame reaches 1.03 m to the side; Aram's body
    starts at 1.62 m.
  - 2 m ahead, 0.6 m off the axis (inside the edge): tagged. The flame reaches 0.8 m to the
    side, past Aram's body at 0.62 m.
- **Wall:**
  - A tree trunk stands 1.3 m ahead, with the target 2.57 m ahead behind it.
  - The reach sent is 1.30 m, the flame stops at 1.29 m, and there is no tag.
- **No duplicates:**
  - With two players in the flame, one click tags only the nearer one; the next click tags
    the other.
  - Three more clicks with nobody in the flame score nothing.
  - Scores match on both screens.
- **Expiry:** the axe comes back with its own reach (2.5 m: no tag, 1.2 m: tag).
- **Balancing:** on a second server with `FLAME_RANGE=2.5`:
  - the browsers get 2.5 m and the flame reaches only 2.18 m;
  - 2.9 m: no tag; 2.1 m: tag.
- **Errors:** no page errors.

Regressions: multiplayer smoke 16/16, knockout game 23/23. Build: JS 868.71 kB (gzip 243.14 kB),
up from 866.21 kB. No benchmark was run. The extra cost per frame is one short collision ray per
flaming player while the flame is on.

### Phase 3.6.1 limitations

- **The sender reports walls.** The server can't see the map, so it trusts the wall reach the
  tagging player's browser sends, capped at the range. A modified browser could ignore walls,
  but could never reach further than 3.6 m.
- **One ray for walls.** Walls are measured along the flame's centre line, at the moment of
  the click. A player behind a corner at the flame's edge can still be reached, and turning
  during the 0.6 s puff keeps the first measurement.
- **Positions are the latest reported ones,** as with the axe: with lag, what each player
  sees can differ slightly from what the server decides.

## Phase 3.7 — overhead nicknames

The name labels above other players were reworked. They still reuse the existing nickname
synchronization (no new network messages, no protocol change, no new dependencies) and are
still HTML elements drawn at screen resolution.

### What changed

- **Style:** white semibold text (14 px) with a thin dark outline and soft shadow, plus the
  player's colour dot. The white pill was removed.
- **Placement:** the label sits on top of a vertical cylinder that holds the character and
  everything it carries: 1.48 m high (the axe raised during a jump reaches 1.47 m), 0.6 m wide.
  Seen from above, the label is lifted by that width so a swung axe never reaches it. While
  Speed Boost or Super Jump badges circle the head, the height eases to 1.58 m. The shield
  bubble fits inside the cylinder at every angle. Measured on the real meshes over swings,
  jumps and sprints.
- **Following:** anchored to the smoothed, displayed position (walking, sprinting, jump arcs,
  roofs), not to the bobbing body. Always upright and facing the camera.
- **Distance:** full size up to 10 m, shrinking to 85% at 32 m and beyond (smallest text
  ≈ 12 px). Fully opaque up to 28 m, then fading out by 40 m.
- **Obstacles:** labels fade out in 0.15 s behind buildings, roofs and tree canopies, and fade
  in again when nothing is in the way. Labels are tested as soon as they come on screen, so
  they never flash through a wall. After joining or a respawn, a label fades in after its first
  test.
- **Rooftops (bug fix):** a building's occlusion box reaches up to its ridge. A player on the
  lower part of a sloped roof had their label point *inside* that box, so the label disappeared
  on most pitched roofs. Now, when the player (or the camera) is up on a building's roof, that
  building is tested with its real roof triangles instead of its box
  (`CollisionWorld.sightBlocked`).
- **Own label:** the local player's id is never shown as a remote player
  (`RemotePlayers.selfId`), even if a stale copy of ourselves were ever announced.
- **DOM work:** position, scale and opacity are written only when they change (opacity in
  1/32 steps). A standing group causes no DOM writes at all. Occlusion tests stay at ~5 per
  second per label, with jitter so many labels don't test on the same frame.

Files: `src/net/RemotePlayers.ts`, `src/world/CollisionWorld.ts`, `src/style.css`,
one line in `src/net/Multiplayer.ts`.

### Tests (one PC, headless Chrome, production build)

Two rendered clients, `Anna` and `Արամ`, each in its own browser. 34/34 checks pass:

| Check | Result |
|---|---|
| Each sees the other's synchronized nickname; neither sees its own | pass |
| White 600-weight text, dark shadow outline, no background | pass |
| Label bottom-centre on the anchor: standing, walking, sprinting, jumping, rooftop walking | max 0.34 px off, every frame |
| Camera orbit (24 angles): shown on screen, hidden behind the camera | 8/8, 7/7 |
| Distance 8 / 20 / 30 / 34 / 38 / 42 m: opacity | 1 / 1 / 0.94 / 0.5 / 0.06 / hidden |
| Distance: scale | 1 / 0.93 / 0.85 / 0.85 / 0.85 |
| Behind a house: hidden; stepping out of cover: shown again | pass |
| Lower roof slope where the old test hid the label: shown; roof in the way: hidden | pass |
| Knocked out: hidden; respawned: same nickname, shown | pass |
| No overlap with character and axe (5 camera pitches, swinging, jump-swinging) | min gap 5.9 px |
| With speed + jump badges: label at 1.58 m, no overlap | min gap 5.1 px |
| Network drop and reconnect, page refresh: one label, same name, no duplicate | pass |
| Player leaves: label removed | pass |
| Standing still: label DOM mutations over 2 s | 0 |

Unit test of the collision changes: `raycastCamera` (refactored) returns the same results as
before on 200,000 random rays. `sightBlocked` gives the expected result in 9 gable-roof cases;
2 of them were wrong with the old test.

![Five players with overhead nicknames](docs/screenshots/phase3/multiplayer-overhead-nicknames.png)
![The same group seen by Արամ: no label over the local player](docs/screenshots/phase3/overhead-nicknames-other-view.png)
![Миша mid-jump, Արամ sprinting](docs/screenshots/phase3/overhead-nicknames-jump-sprint.png)
![Two players on a sloped roof, both labelled](docs/screenshots/phase3/overhead-nicknames-rooftop.png)
![Label raised above the ability badges](docs/screenshots/phase3/overhead-nicknames-badges.png)
![Label fading at 34 m](docs/screenshots/phase3/overhead-nicknames-fade-34m.png)
![Behind a house: no label](docs/screenshots/phase3/overhead-nicknames-behind-building.png)

### Phase 3.7 limitations

- **Close up, labels float higher.** The label clears the highest point the axe can reach, so
  a character about 3 m from the camera has its label ~70 px above the leaf. At usual distances
  the gap is 15–20 px.
- **Labels can overlap each other** when players stand side by side far away. Only accessories
  are kept clear.
- **Occlusion uses the same coarse boxes as the camera.** A label exactly at the edge of a
  road sign's box can hide while the character is visible, and things lower than 1.5 m
  (fences, cars) don't hide labels.

## Phase 3.8 — character customization and the Christmas Collection

Players dress their Koreez before entering the town and can change it at any time during the
game. Everything is procedural (Three.js primitives, vertex colours, no textures or downloads),
cosmetic only, and free: nothing is locked.

![Welcome screen with the customization panel](docs/screenshots/phase3/customization-welcome.png)

### What players get

- **Body colours (8):** Original, Ocean Blue, Emerald Green, Royal Purple, Cherry Red, Golden
  Yellow, Snow White, Midnight Dark. Each is a full palette (body gradient, arms, legs, feet,
  glow, and a mouth colour that stays readable — light on Midnight). The body shape, face and
  animations are unchanged.
- **Hats (9):** None, Baseball Cap, Cowboy Hat, Golden Crown, Winter Beanie, Top Hat, Santa Hat
  (curved red top, fluffy white trim, pom-pom), Christmas Elf Hat (zig-zag cuff, gold stripe,
  bell), Reindeer Antlers (with ears). The leaf stays visible with the crown and antlers and is
  hidden under every other hat.
- **Glasses (4):** None, Sunglasses, Round Glasses, Pixel Glasses. They sit in front of the eyes
  with arms that follow the head, so blinking and the eyes stay visible.
- **Face (5):** None, Santa Beard (rounded and fluffy, below the eyes, the smile corners
  peeking out), White Moustache, Reindeer Red Nose, Snowman Carrot Nose.
- **Clothing (7):** None, Santa Claus Costume (red coat, white fluffy trim, black belt, gold
  buckle, sleeves with cuffs), Christmas Elf Costume (green, red zig-zag collar and hem, gold
  buckle and buttons), Winter Scarf, Royal Cape (with ermine collar), Cowboy Bandana, Bow Tie.
- **Back (4):** None, Backpack, Santa Gift Sack (rounded, tied with a rope), Christmas Present.
- **Costumes (8 presets):** Original Koreez, Santa Claus, Christmas Elf, Reindeer, Snowman
  (Snow White body, top hat, carrot nose, scarf), King, Cowboy, Cool Koreez. A costume fills
  every slot in one click and keeps the body colour unless it sets one (Snowman, Original).
  Any item can be changed afterwards.

| Santa Claus | Christmas Elf | Reindeer | Snowman |
|---|---|---|---|
| ![Santa](docs/screenshots/phase3/customization-santa.png) | ![Elf](docs/screenshots/phase3/customization-elf.png) | ![Reindeer](docs/screenshots/phase3/customization-reindeer.png) | ![Snowman](docs/screenshots/phase3/customization-snowman.png) |

### Welcome and customize screens (`index.html`, `src/ui/Welcome.ts`, `src/ui/CharacterPreview.ts`, `src/style.css`)

- **Left:** a large preview of your Koreez, breathing and blinking. Drag to turn it (with a
  little momentum); after 2.5 s it slowly turns on its own; the round button returns it to the
  front. The framing grows for tall hats.
- **Right:** nickname, collection tabs (**All**, **Classic**, **🎄 Christmas Collection**),
  costumes, body colour swatches, then hats, glasses, face, clothing and back. A tab shows its
  collection's costumes and items. The body colours, "None" and whatever you're wearing stay
  visible, so the Snowman's classic top hat still shows as selected in the Christmas tab.
- **Bottom:** **Randomize** (any valid look from the open tab, never the current one),
  **Reset appearance** (Original Koreez) and **Enter Town**.
- Every click updates the preview at once. Only the changed slot is swapped.
- Fits 1366×768 and 1024×640. Below 820 px wide, the preview stacks above the options.
- **In the game**, **Customize** in the top-right corner, `C`, or the pause menu (`Esc`,
  **Customize character**) opens the same screen without the nickname. Opening it releases the
  mouse and turns off movement, jumping and swinging. **Apply** shows the new look to everyone
  immediately, with no reconnect. **Cancel** or `Esc` keeps the old one.
- **The preview is not a second renderer.** The game's own renderer draws it into the screen
  rectangle of the stage element, after the town, with a rounded backdrop. It has its own small
  scene with two lights and no shadow maps. It runs only while the screen is open, and closing
  the screen disposes of everything the preview owns.

![Customizing during the game](docs/screenshots/phase3/customization-ingame.png)

### Registry (`shared/cosmetics.ts`)

One list, used by the UI, the character, the server and the tests:

```ts
LOOK_SLOTS  = ['body', 'hat', 'glasses', 'face', 'clothing', 'back']
COLLECTIONS = [{ id: 'classic', … }, { id: 'christmas', name: 'Christmas Collection', … }]
COSMETICS   = { hat: [{ id: 'santa-hat', name: 'Santa Hat', collection: 'christmas', icon: '🎅' }, …], … }
PRESETS     = [{ id: 'snowman', name: 'Snowman', collection: 'christmas', look: { body: 'snow', hat: 'top-hat', … } }, …]
DEFAULT_LOOK = Original Koreez (every slot 'none', body 'original')
parseLook()    // strict: what the server accepts (exactly 6 known ids)
sanitizeLook() // lenient: saved data, slot by slot, falling back to the default
```

The models live in the browser code: `src/character/cosmetics/registry.ts` maps each id to a
procedural factory (`hats.ts`, `face.ts`, `outfits.ts`, with helpers in `kit.ts`), and
`bodyColors.ts` holds the palettes. The type of that map makes the build fail if an item has
no model. **To add a collection** (Halloween, Pirates, …), add it to `COLLECTIONS`, add its items
to the slots with `collection: '<id>'`, add their models, and add its costumes to `PRESETS`.
The tabs, the server allowlist and the randomizer pick it up.

### Saved appearance

Saved in `localStorage` as `koreez-town.look = { v: 1, look: {…} }` on Enter Town and on Apply.
It is restored on the next visit and kept across refreshes, reconnects and respawns. Broken
JSON, unknown versions, unknown ids, wrong types and oversized values fall back slot by slot.
Missing data means Original Koreez.

### Multiplayer (`shared/protocol.ts`, `server/index.ts`, `src/net/`)

| Change | Details |
|---|---|
| `PlayerInfo.color` → `PlayerInfo.look` | 6 ids `[body, hat, glasses, face, clothing, back]`, also in `world:init`, so late joiners see everyone's appearance |
| Handshake `auth.look` | the appearance chosen on the welcome screen; missing or invalid means Original Koreez |
| `player:look` client → server | sent on Apply: `LookWire` (~70 bytes of JSON) |
| `player:look` server → others | `[id, look]` (~75 bytes) |
| Removed | the server's colour assignment (`pickColor`, `PLAYER_COLOR_COUNT`): the colour dot is now the body colour |

The server accepts only known ids in the right slots (`parseLook`). Anything else is ignored.
Frames above Socket.IO's 8 KiB limit close that connection, as before. The latest appearance is
stored with the player, kept in the reconnect reservation, and survives knockouts and respawns.
**Rate limit:** at most one relay per second per player; faster changes are merged, and only the
newest is sent when the second is up. Appearance never touches collisions, movement or tagging.

Nicknames: the label sits above the highest of 1.48 m (Phase 3.7), the ability badges, and the
worn accessories (`accessoryTop`, which allows for the walk bounce). For example: Santa Hat
1.53 m, Reindeer Antlers 1.56 m, Top Hat 1.58 m, Elf Hat 1.69 m.

![A Santa, an Elf, a Snowman, a Reindeer, a King, a Cowboy and a Cool Koreez in town](docs/screenshots/phase3/customization-town-group.png)

### Performance

- Each accessory is merged into one vertex-coloured geometry per material. Two shared materials
  (cloth and shiny) serve every accessory of every player, so wearing items compiles no new
  shaders.
- Models are built the first time anyone wears them, then shared by every character. Santa is
  built during the loading screen together with the shader warm-up.
- **Measured** (this PC, Chrome):
  - All 24 accessories: 36,230 triangles in total; the heaviest is the Santa coat at 5,124.
  - Building all 24 takes 35 ms. A first-time build of 5 new items took 28 ms; switching to
    items already built takes 0.2 ms.
  - Extra meshes per character: Santa +7 (10.4k triangles), Elf +6 (5.9k), Reindeer +3 (2.9k),
    Snowman +3 (2.4k). The bare character has 25 meshes.
- Nothing runs per frame for appearance during the game. No allocations, no second loop, no
  lights and no post-processing.
- Bundle: the main JS chunk grew from ~869 kB to 911 kB (257 kB gzipped).

### Tests (one PC, headless Chrome, production build on port 3300)

Three rendered clients plus Socket.IO bots. **49/49 checks pass**:

| Area | Checks |
|---|---|
| Defaults | new player is Original Koreez, in the preview and marked as selected |
| Options | all 37 options listed, each selectable and marked; all 24 models build |
| Costumes | all 8 apply in one click and are marked; the body colour is kept unless set; items still changeable afterwards |
| Collections | Christmas tab shows only festive costumes and items, plus the classic items worn (Snowman's top hat and scarf) |
| Preview | drag rotates, auto-rotation 0.36 rad/s after a pause, reset to the front |
| Randomize / Reset | a new valid look each press / back to Original Koreez |
| Save | versioned value written on Enter Town and Apply, restored after a refresh; 5 broken or outdated values fall back |
| Sync | A sees B as Santa, B sees A as Original; server record matches |
| In-game | opens over the game; W and Space do nothing (0.000 m moved); Cancel and Esc send nothing; Apply reaches the other player in ~25 ms without reconnecting; no leaked textures |
| Late joiner, respawn, network drop, refresh | appearance kept and seen by everyone |
| Server | unknown or oversized ids in the handshake become Original Koreez; 7 kinds of invalid `player:look` ignored; 12 changes in ~1 s are relayed at most once per second, ending with the newest |
| Nicknames | label above the top hat; no overlap with tall hats or antlers over 4 camera pitches and jumps (min gap 9 px); above badges plus hat |
| Gameplay | movement parameters unchanged, walking, a power-up (effect seen by others), rooftop in costume |
| Pause menu | Esc shows it; **Customize character** opens the screen |

Also re-run: the Phase 3.7 nickname suite (34/34). `npm run build` (both type-checks and
the Vite build) passes.

### Phase 3.8 limitations

- **Some free combinations overlap a little.** The costumes are fitted to each other, but
  every item can be worn with every other one: a cape with a back item, or the Santa beard with
  a bow tie or bandana, show some clipping.
- **Everyone starts as the original peach Koreez.** The server used to hand out 8 different
  colours. Now the colour is the player's choice, so a group that doesn't customize looks
  alike, and so do their dots in the scoreboard and on the labels.
- **The preview follows the game's quality setting.** It uses the game's renderer, so on Low
  (reduced resolution) it is a little soft.
- **A small one-time cost per item.** A remote player who first appears wearing items nobody
  has worn yet costs a one-time build (≤ 30 ms for five items on this PC).
- **The bundle is over Vite's 900 kB warning** (911 kB, 257 kB gzipped).

## Known limitations

- Colliders are one oriented box per mesh. L-shaped or open structures (porch
  roofs with posts, barn extensions) block a little more than their visible shape.
- Porch decks below 0.45 m are walkable. The step up uses a 0.5 m height ramp rather than a real step.
- The camera avoids only objects taller than 1.5 m, so fences, benches, thin poles and tree canopies can pass in front of it.
- On Medium the character has only a contact shadow (cached town shadows).
  Shadows cover a ~70 m area around the player, so distant buildings are unshadowed.
- Map boundary is the ground plane's rectangle (2 m margin), not an artistic edge.
- The procedural mascot is a placeholder: the body is a lathe (no tilt or asymmetry like the
  logo), and the limbs are capsules.
- Auto never uses High features and never restores features it dropped in a session
  (only resolution moves both ways). Changing Auto → MSAA-off recreates the WebGL context
  (a one-time ~1 s pause), which happens at most once.
- Auto starts at Medium on any hardware GPU; on a weak one the first few seconds run
  slowly until it steps the resolution down.
- Software-renderer detection relies on `WEBGL_debug_renderer_info`; browsers that hide
  it (e.g. Firefox with resist-fingerprinting) are handled by frame times alone.
- `town-optimized.glb` must be regenerated if `town.glb` changes; see
  [tools/texture-optimization/README.md](tools/texture-optimization/README.md).

## Debug / profiling hooks

The browser console exposes `window.koreez`:

```js
koreez.perf()          // { fps, frameMs, cpuMs, maxFrameMs, drawCalls, triangles, ... }
koreez.quality()       // { mode, features, renderScale, software }
koreez.map()           // URL of the map that was loaded
koreez.fpsHistory()    // FPS per 0.5 s window since the last quality change / reset
koreez.modelStats()    // file size, triangles, meshes, materials, textures, colliders
koreez.player()        // serialised PlayerState
koreez.setQuality('auto')  // or 'low' | 'medium' | 'high'
koreez.teleport(x, z, yaw?, y?)  // puts the player on the ground, or at height y (e.g. a roof); cancels a jump
koreez.jump()          // jump, as Space would
koreez.tuning          // live movement parameters (edit to experiment)
koreez.ceilingAt(x, z) // ceiling-grid height (Infinity = open sky)
koreez.net()           // { status, count, you, stats: { sent, received, connects }, remotes: [...] }
koreez.netDrop()       // drop the connection as a network failure would (it reconnects)
koreez.swing()         // swing the axe, as a click would (respects the cooldown)
koreez.welcome()       // { visible, playing, nickname } (Phase 3.4), + editing (customizing in game, Phase 3.8)
koreez.look()          // { applied, selected, accessoryTop, preview } (Phase 3.8)
koreez.selectLook(look)  // select an appearance on the open welcome / customize screen
koreez.previewTurn(yaw)  // turn the preview character (0 = facing the camera)
koreez.customize()     // open Customize character (as C does)
koreez.escMenu()       // whether the pause menu is showing
koreez.cosmetics()     // builds every accessory model; triangles per item
koreez.localCharacter  // the local KoreezCharacter (setAppearance, accessoryTop, ...)
koreez.game()          // knockout state: { down, respawnAt, protectUntil, by, now, roster, locked }
koreez.powerups()      // { list, abilities (s left), effects, speedMultiplier, jumpHeight, hud } (Phase 3.5),
                       // + accessory ('axe' | 'blaster' | 'swapping'), flames (live particles, budget, puffs), flaming (Phase 3.6)
                       // + flames.range, flameExtent ({ ahead, side } of the live flame, m), flameReach (wall reach a click sends) (Phase 3.6.1)
koreez.world()         // { collision, ground, ceiling, spawn } (used by tools/spawn-points.mjs, tools/powerup-points.mjs)
```
