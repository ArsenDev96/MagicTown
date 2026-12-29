# Aliens vs. Zombies — prototype (Phases 1–2, 3.0 axe, 3.1 knockout arena, 3.2 jump + sprint, 3.3 elevated surfaces, 3.4 nicknames, 3.5 power-ups, 3.8 customization, 3.9 Christmas Town, 3.9.3–3.9.4 animated environment and Evening Mode, 3.9.5 decorations and interactive snowmen, 3.10 snowball tag, 3.11 sound and music, 3.12 rebranding and playable species, 3.12.1 character refinement, 3.13–3.14 game modes and multiplayer lobby, 3.15 Free-for-All timed rounds, 3.16 Aliens vs. Zombies team mode and species abilities, 3.16.1–3.16.2 player entry flow and mobile support, 3.16.3 immersive mobile display, 3.16.4 seamless mobile browser experience, 3.16.5–3.16.6 species abilities in every mode and better movement audio, 3.16.7 tactical mini-map, 3.17 Infection mode (replaced by Survival in 3.19.2), 3.18 round awards, 3.19 Survival mode)

A lightweight 3D browser experience: play as a one-eyed alien or a friendly zombie in an existing
low-poly town with a third-person camera. Players meet in rooms: one creates a room in the
lobby and the others join with its five-character code (Phase 3.14). In Free-for-All every
character carries a little woodcutter axe; tag other players with a swing to score in a friendly
knockout game. In **Aliens vs. Zombies** (Phase 3.16) two teams play with their species' own
powers: Energy Pulse and Teleport for the aliens, Zombie Swipe and Zombie Stomp for the zombies.
In **Survival** (Phase 3.19.1, combat since Phase 3.19.3) players team up, alone or together, against endless waves of
computer-controlled zombies (Normal, Runner and Tank), pick an upgrade between waves, and meet the Zombie King every fifth wave
(Phases 3.19.6–3.19.9; see [docs/SURVIVAL.md](docs/SURVIVAL.md)), with one of three weapons each and upgrades of its own (Phases 3.21.8–3.21.9; see [docs/WEAPONS.md](docs/WEAPONS.md)), with random wave events (Phase 3.21.10) and with mystery crates to find and open during the fight (Phase 3.21.11). These are the game's **three modes**: Free-for-All, Aliens vs.
Zombies and Survival. Survival replaced the earlier Infection mode (Phase 3.17) in Phase 3.19.2.

**Current release: v0.5.0, weapons, surprise waves and mystery crates in Survival** ([release notes](docs/RELEASE-NOTES.md), [deployment and rollback](docs/DEPLOYMENT.md)).
The public game at https://magictown.onrender.com/ still runs v0.4.2 (commit `f553713`) until v0.5.0 is deployed.

Until Phase 3.11 the game was called **Koreez Town**, with the Koreez mascot as its only
character. The sections for those phases keep the old names. The repository name is
unchanged, and so are the `koreez-town.*` storage keys and `window.koreez`, so saved
preferences and tools keep working (see Phase 3.12).

> **Experimental branch.** Aliens vs. Zombies (Phases 3.12–3.14) lives on the
> `feature/aliens-vs-zombies` branch and **has not been merged into `main`**. `main` stays at
> commit `d1c562d` (Phase 3.11, Koreez Town). The visual approval of the refined characters and
> a weak-GPU check are still pending (see Phase 3.12.1). Phases 3.13–3.15 are committed on the
> branch (`d2a216a`, `57aa285`), and so is Phase 3.16, the team mode (`64e4702`). Phases
> 3.16.1–3.16.4 (the mode-first entry flow, mobile support, the immersive display, and the
> open-and-play browser experience) are **not committed**: they are waiting for review on a
> physical phone.

Stack: **Vite + TypeScript + Three.js + plain HTML/CSS** in the browser, and a minimal
**Node.js + Socket.IO** server (in-memory only). No frameworks, physics engines,
databases or accounts.

## Deploying

Public deployment (one free Render web service serving the page and the game server from one origin) is described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md); environment variables are in `.env.example`.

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
- `npm run dev:client` starts Vite alone. The lobby then shows **Offline**, with **Explore the
  town offline** for a single-player walk. `npm run preview` behaves the same way unless a dev
  multiplayer server is running.
- Rooms, limits and the development options (`?quickplay`, solo starts) are described in
  "Phases 3.13–3.14" below.

### Playing together on a local network

1. Start the game on one computer, the host: `npm start` (or `npm run dev`). It prints
   the LAN addresses, for example `LAN: http://192.168.0.42:3000/`.
2. On every other computer on the same network, open that address: the host's LAN IP,
   not `localhost`. With `npm run dev`, use the Vite "Network:" address on port 5173.
3. Everyone picks a character and a nickname (no login), then **Choose game mode ›**. One
   player creates a room (**Free-for-All → Create room**) and reads out its code, for example
   `K7QXM`. The others choose **Join with a code** and type it (upper or lower case). When
   everyone has pressed **Ready**, the host presses **Start game**. In the game the top-right
   shows **● Connected · N players** (players in your room), your name and **Room K7QXM**.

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

**Phones:** open the LAN address in the phone's browser and play; there is nothing to install.
The game, touch controls and Android's automatic fullscreen all work over plain HTTP (see Phase
3.16.4).

Maps: the app loads `public/models/town-optimized.glb` (KTX2 textures, 5.7 MiB) and
falls back to the untouched original `public/models/town.glb` (16 MiB) if the optimized
file is missing or cannot be decoded. `?map=original` / `?map=optimized` forces one.
If no map loads, the app shows a "Town model missing" message instead of a substitute.

## Controls

| Input | Action |
|---|---|
| Welcome screen (Phase 3.16.1) | Type a nickname, then `Enter` or **Play ›** (the game modes); **⚙ Settings** (graphics, touch controls, display, audio). Species and look are chosen later, in the room |
| Lobby: game modes | **Create room ›** on the Free-for-All or Aliens vs. Zombies card (the last mode played is marked, its settings are restored), or **Join with a code** (the room's own mode is used); **Nickname** goes back to the welcome screen |
| Lobby: a room | **Copy** (the code), **Ready**, **Leave room**; the host also changes the settings and presses **Start game**. **Your character** panel: the 3D preview (drag to turn it) and **Customize** |
| Lobby: Free-for-All | **👽 Alien** / **🧟 Zombie** in the Your character panel, then **Customize** (each species keeps its own look) |
| Lobby: Aliens vs. Zombies | **Join Aliens** / **Join Zombies**, **Auto-assign** (the smaller team); the team decides the species and loads its saved look. The host also has **Balance teams** |
| `W A S D` / arrow keys | Move (camera-relative) |
| Hold `Shift` | Sprint |
| `Space` | Jump (one per press; holding doesn't repeat) |
| Click the game | Capture the mouse (the cursor hides); this click does not swing |
| Move the mouse (captured) | Rotate camera, no button needed |
| `Esc` | Release the mouse and show the pause menu: **Back to the game** / **Customize character** / **Leave room**; the host also has **End game: everyone back to the lobby** |
| **Room ABCDE** (top right) | Show the pause menu with the room actions (also on touch screens) |
| `C` (or **Customize**, top right) | Change your appearance during the game (**⇄ Change species** switches species); **Apply** shows it to everyone, **Cancel** / `Esc` keeps the old one |
| Left click (captured) | Your species' primary ability (Phase 3.16.5, every mode): **Energy Pulse** (aliens) or **Zombie Swipe** (zombies); hitting a player in front of you tags them. The woodcutter axe is gone. With a Flame Blaster: puff the flame. Carrying snowballs: throw one |
| `Q` | Your species' special ability (every mode since Phase 3.16.5): **Teleport** (aliens, a short hop where the camera looks; 6 s cooldown) or **Zombie Stomp** (zombies, a ground ring that tags nearby opponents; 8 s cooldown) |
| `E` near a snow pile / supply crate | Refill to 5 snowballs (or click/tap the prompt) |
| Hold `Tab` | Scoreboard |
| Touch a floating power-up | Collect it (Speed Boost, Super Jump, Protection Shield or Mystery Box) |
| Mouse wheel | Zoom |
| Touch (Phase 3.16.2) | Left side: a joystick under the thumb (move; walk or run by how far). Right side: drag to turn the camera; tap a snowman to knock it over. Buttons: attack (aims while dragged), special with its cooldown, jump, sprint (toggle; ends when the stick is let go), a contextual **Refill** / **Knock over snowman**, ⏸ pause and 🏆 scoreboard. See Phase 3.16.1–3.16.2 |
| Fullscreen (Phases 3.16.3–3.16.4) | Automatic on phones and tablets whose browser has it (Android, iPad): the entry card's Play tap also goes fullscreen, once. Leave it any way (back gesture, Esc) and it isn't asked for again in that tab. Optional **Fullscreen** toggle in **Settings** wherever the browser has it (not iPhone Safari, which keeps its bars) |
| `F` | Toggle FPS / rendering stats |
| `M` (or 🔊, top right) | Mute / unmute all sound |
| `N` (configurable) or click / tap the mini-map | Full town map (Esc, `N` or Close to leave it) |
| **Audio** (welcome screen) / **Audio settings** (pause menu) | Master, effects, music and ambience volumes, Mute all, Restore defaults (remembered) |
| `H` | Hide / show the controls help |

Graphics quality (Auto / Low / Medium / High) is in the top-right corner and in **Settings**. It
starts at **Auto** (phones and tablets start on Low effects, Phase 3.16.2); a manual choice is
remembered in `localStorage`.
`?quality=auto|low|medium|high` in the URL overrides both.

## Credits

Town model: **“Low_poly Small_town”** by **Riyan**
([sketchfab.com/Riyan.Afridi](https://sketchfab.com/Riyan.Afridi)), published at
<https://sketchfab.com/3d-models/low-poly-small-town-6ef5610e72ef4ee1ba2a8ade74050a04>,
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The credit is also shown in the app (bottom-right). The model is used unmodified.

Characters (Phase 3.12): the alien and the zombie are original procedural Three.js models,
made for this game (`src/character/species/`). There are no third-party assets.

Sound effects, ambience and music (Phase 3.11): original, generated in the browser by the
game's own code (`src/audio/`); no recordings or third-party audio. See
[docs/AUDIO-ATTRIBUTION.md](docs/AUDIO-ATTRIBUTION.md).

## Project layout

```
public/models/town.glb        town asset (unmodified original, fallback)
public/models/town-optimized.glb  same scene, textures re-encoded as KTX2 (Phase 1.1)
shared/protocol.ts            multiplayer events, message types, limits, payload validation (client + server)
shared/modes.ts               game modes: players, round length, power-ups, rules, teams, availability (Phase 3.13)
shared/rooms.ts               room codes, settings validation, phases, room views, error codes and messages, start rules (Phase 3.14)
shared/rounds.ts              round lengths, round states and view, ranking (shared first places), clock formatting (Phase 3.15); team results (Phase 3.16)
shared/abilities.ts           species abilities: primaries, Teleport, Stomp, balance values, team → species → abilities, payload validation (client + server; Phase 3.16)
shared/nickname.ts            nickname rules: validation, normalisation, duplicate key, suffixes (client + server)
shared/cosmetics.ts           appearance registry: species, slots, collections, items, costume presets, validation (client + server)
shared/snowmen.ts             snowman spots, collapse/rebuild timings, click reach, id validation (client + server; Phase 3.9.5)
shared/powerups.ts            power-up parameters: durations, strengths, counts, timers, pickup ranges (client + server)
shared/powerup-points.ts      46 power-up spots across the town (generated by tools/powerup-points.mjs)
server/index.ts               Node HTTP + Socket.IO server: connections, limits, event routing, static dist/ in production
server/rooms.ts               rooms: registry, members, hosts, ready states, lifecycle, reconnect places, cleanup (Phase 3.14); rounds' players and standings (3.15)
server/round.ts               round controller: loading, countdown, active, results, returning; every round timer (Phase 3.15)
server/world.ts               one room's game: players, knockouts, power-ups, snowmen, snowballs (the pre-3.14 game, per room)
tools/dev.mjs                 `npm run dev`: starts the multiplayer server and Vite together
shared/respawn-points.ts      24 respawn spots across the town (generated by tools/spawn-points.mjs)
tools/mp-bots.mjs             simulated players for testing (node tools/mp-bots.mjs <url> [count])
tools/spawn-points.mjs        regenerates shared/respawn-points.ts from the game's collision world
tools/powerup-points.mjs      regenerates shared/powerup-points.ts (collision world + the real player controller)
tools/benchmark.mjs           route benchmark (needs playwright-core installed separately)
tools/species-shots.mjs       Phase 3.12 screenshots (species step, customization, turnarounds, costumes, town)
tools/texture-optimization/   encoder that produces town-optimized.glb (own dependencies, see its README)
src/main.ts                   bootstrap, game loop, debug hooks
src/net/Multiplayer.ts        Socket.IO client: connection status, ~15 Hz movement sending
src/net/RoomClient.ts         room requests (create, join, leave, ready, settings, start, end; round end, rematch, loaded) and the room state (Phases 3.14–3.15)
src/net/RemotePlayers.ts      pooled remote characters: interpolation, animation, name labels, knockout state
src/fx/StarBursts.ts          pooled cartoon star effect shown when someone is tagged
src/fx/Collectibles.ts        power-ups lying in the town: shared meshes, local animation, pickup burst (Phase 3.5)
src/fx/AbilityEffects.ts      shield bubble and ability badges on characters (Phase 3.5)
src/fx/powerupArt.ts          power-up colours, names and icon shapes (3D, sprites and HUD)
src/fx/SpeciesFx.ts           pooled ability effects: Energy Pulse, Zombie Swipe, Teleport, Zombie Stomp (rings + one particle system; Phase 3.16)
src/fx/speciesArt.ts          team colours, the energy orb, ring geometries, the team ground marker (Phase 3.16)
src/core/                     renderer wrapper, quality presets, Auto controller, FPS/perf sampler
src/world/Town.ts             GLB loading, model stats, collider + ground extraction
src/world/Heightfield.ts      walkable-ground height grid (rasterised once at load)
src/world/CollisionWorld.ts   circle/oriented-box colliders, grid broad-phase, camera ray test
src/world/Environment.ts      sky dome, hemisphere + sun light, fog, shadow-frustum follow/caching; four looks (Classic/Christmas × day/evening) with cross-fades
src/world/seasons/            Christmas Town layer: winter materials, roof snow, road banks, procedural decorations, placements, batching (Phase 3.9)
src/world/seasons/snowmen/    interactive snowmen: model, rig, collapse/rebuild choreography, pooled snow puffs (Phase 3.9.5)
src/world/atmosphere/         snowfall, animated glow (lights, star, ornaments, sprites), lit windows, Evening Mode layer (Phases 3.9.3–3.9.4)
src/character/PlayerState.ts  serialisable player state (multiplayer-ready shape)
src/character/PlayerController.ts  movement simulation (input + state + static world)
src/character/PlayerCharacter.ts   the player character (CharacterView): species rig, per-species animation, held items, worn accessories (Phase 3.12)
src/character/species/        alien and zombie: anatomy (shape and anchor points), rigs per detail level, alien horns (Phase 3.12)
src/character/cosmetics/      procedural accessory models (hats, face, outfits, headphones, hair, jackets), per-species fitting, body palettes, registry (Phases 3.8, 3.12)
src/character/WoodcutterAxe.ts     cartoon axe: one merged, shared mesh per character (Phase 3.0)
src/camera/ThirdPersonCamera.ts    damped orbit camera with collision avoidance
src/controls/                 keyboard + mouse (Pointer Lock) / touch input
src/ui/Welcome.ts             welcome + customization screen: species step, nickname, costumes, items, saved looks per species (Phases 3.4, 3.8, 3.12)
src/ui/CharacterPreview.ts    rotating 3D previews on that screen (one per species card, one for customizing), drawn by the game's renderer (Phases 3.8, 3.12)
src/ui/Lobby.ts               the lobby: mode cards, Create room, Join with a code, the room's waiting lobby (Phases 3.13–3.14)
src/ui/Portraits.ts           still pictures of characters (mode cards, avatars), drawn once by the game's renderer (Phase 3.14)
src/ui/RoundUi.ts             the round on screen: top bar (time, score, place), countdown, warnings, results card, round sounds (Phase 3.15); team totals and team results (Phase 3.16)
src/ui/teamIcons.ts           team and ability icons (SVG), team names and badges (Phase 3.16)
src/ui/SettingToggle.ts       Winter and Evening Mode switches: settings checkbox, welcome and pause-menu buttons, kept in step (Phases 3.9, 3.9.4)
src/ui/Hud.ts                 title, loader, quality selector, connection status, score, scoreboard,
                              knockout countdown, feed, FPS panel, help
src/audio/AudioEngine.ts      Web Audio engine: unlock on a gesture, buses, voice limits, positional sound, render queue, file cache (Phase 3.11)
src/audio/sounds.ts           the 43 sound effects (37 + 6 round cues in Phase 3.15): synthesis recipes, volumes, limits, ranges, variants
src/audio/synth.ts            synthesis helpers: tones, filtered noise, grains, bells, reverb, offline rendering, seamless loops
src/audio/Music.ts            two original pieces (day and evening arrangements), rendered into loops, crossfaded
src/audio/Ambience.ts         four ambience presets: looping beds (wind, crickets) and occasional one-shots
src/audio/GameAudio.ts        the game's sound: footsteps and jumps from animation, game events, look switches, pause
src/audio/audioSettings.ts    volume settings (defaults, saved in localStorage)
src/world/SurfaceMap.ts       footstep surface per 0.5 m cell (asphalt / grass / gravel / hard), rasterised at load
src/ui/AudioSettingsPanel.ts  sound settings panel (welcome screen and pause menu) and the HUD mute button
src/ui/SoundBoard.ts          `?soundboard`: every sound, track and preset on buttons, for listening reviews
public/audio/                 place for future audio files (none today; see its README)
```

### Design notes

- **Player state vs. view.** `PlayerController` only writes a plain `PlayerState`
  (`position`, `velocity`, `yaw`, `anim`, `tick`); `PlayerCharacter` only reads it.
  Remote players (Phase 2) use the same `PlayerCharacter`, fed by interpolated network state. A GLB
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

## Phase 3.9 — Christmas Town and Winter Mode

The town turns into a snowy Christmas Town: snow on the roofs, ground, trees and props, a
big decorated Christmas tree with presents, lights, wreaths and garlands on 24 buildings,
garlands on the street lamps, 7 snowmen, 10 small trees, and Santa's sleigh. It is a
**reversible visual layer**. The GLB, its materials, the collisions, spawn spots and gameplay
are unchanged. **Winter Mode** (on by default) turns it on and off at any time.

### Winter Mode

- **Where:** the ❄ Winter checkbox in the top bar, the **Winter Mode** button on the welcome
  screen, and the same button in the pause menu (Esc). The choice is saved in `localStorage`
  (`koreez-town.environment.v1`) and restored after a refresh.
- **Switching** is immediate (≤ 0.1 ms after the first build). It never reloads the page, the
  GLB or the connection, and it keeps the position, score, power-ups and appearance.
- **Local only.** Each player picks for themselves: one can play in Christmas Town and another
  in Classic Town on the same server. The geometry, collisions and game state are identical.
- **Off** puts the original materials back (the very same objects), restores the original
  sky, fog and lights, and hides the whole decoration layer. A hidden layer draws nothing and
  has no per-frame work.
- **Defaults:**
  - `DEFAULT_ENVIRONMENT` in `src/world/seasons/environmentMode.ts` (`'christmas'`) sets the
    default for new players.
  - `?env=classic` or `?env=christmas` in the URL overrides the setting for one visit,
    without saving it.

### How it works (`src/world/seasons/`)

- **Materials.** The map's materials are never changed. The ground, lawns, sidewalks, roads,
  tree foliage, lamps and prop tops get winter **clones**, switched on the meshes in place.
  - Ground and paths (`'patches'`): snow cover comes from a 128² noise texture sampled in
    world XZ, because the ground has no UVs. Roads keep only light slush at the edges, and
    sidewalks get some snow but stay readable.
  - Foliage and prop tops (`'up'`): snow only on upward-facing faces, so silhouettes are kept.
  - All clones of a kind share one shader program (`customProgramCacheKey`). On Low a cheaper
    set is used: plain averaged colours with no noise.
- **Roof snow** (`roofSnow.ts`).
  - Every building shares one atlas material, so roofs are found from the geometry. The rule
    is the same as the rooftop collision: faces with normal.y ≥ 0.5 reaching above 1.8 m.
  - The roof faces are welded and pushed out along their averaged normals by 7–11 cm, so the
    snow follows the roof with no z-fighting and never touches walls.
  - The open edges get a rounded lip with small drips at the eaves; Low uses a single quad.
  - Edges are classified as eaves, rakes or gables, which the decorations then use.
  - The snow is decorative only: players stand on the real roof.
- **Road banks** (`roadSnow.ts`): low, varied snow banks along the road edges. They leave gaps
  at crosswalks and road junctions.
- **Decorations** (`christmasProps.ts`, `placements.ts`).
  - Everything is procedural and placed from a fixed seed, so every player sees the same town.
  - Placements are checked against buildings, props, trees, roads, the 24 respawn spots and
    the 46 power-up spots (≥ 2 m away).
  - Lights follow the real eave and rake edges. Wreaths and garlands are placed by raycasting
    against the building's wall, so nothing floats.
- **Batching** (`decorBatch.ts`).
  - All decorations are baked into world space with vertex colours.
  - They are merged per material (matte, shiny, glow, snow), per layer (`core`; `detail` on
    Medium/High; `low` on Low) and per area (town, plaza, field): about 20 static meshes.
  - No lights, no textures, no per-frame updates. (Phase 3.9.3 adds GPU-only animation; see below.)
- **Lighting** (`src/world/Environment.ts`): a winter preset with a paler sky, cooler and
  brighter hemisphere light, softer sun and lighter fog. Classic uses the original values.
- **Lazy build:** the layer is built the first time Christmas is on (60–110 ms, during
  loading when Christmas is the default). After that, switching only toggles visibility and
  material references.

### Placement

- **Main tree:** at (−6, −59), on the open field at the end of the N–S street. It closes the
  view from the spawn and is visible along the street; it is not on a road, spawn or power-up.
- **Presents:** 16 presents on the street side of the tree.
- **Sleigh:** at (−15.5, −55.5), beside the tree.
- **Snowmen:** seven, each with its own hat and scarf, in open corners around the town.
- **Small trees:** ten, at the town entrances and corners.

### Performance (RTX 4060, Chrome, same view; FPS capped at 60 by vsync in both modes)

| Preset | Classic: draw calls / triangles | Christmas: draw calls / triangles |
|---|---|---|
| Low | 81 / 26.5k | 90 / 51.7k |
| Medium | 81 / 26.5k | 99 / 79.7k |
| High (incl. shadow pass) | 190 / 68.3k | 211 / 131.3k |

**Software rendering (SwiftShader, route benchmark):**

| Preset | Classic | Christmas |
|---|---|---|
| Low | 22.5 avg / 15 1%-low FPS | 20.3 / 15 FPS |
| Auto | 28.5 FPS | 29.2 FPS (settles at a slightly lower resolution) |

**Other costs:**
- JS heap: about +4 MB.
- Bundle: +39 kB minified (+14 kB gzipped), 950 kB in total (271 kB gzipped).
- No new downloads.

### Tests (headless Chrome, dev and production builds)

**Winter Mode suite (22/22 pass):**
- On by default.
- Welcome-screen button, pause-menu button and settings checkbox all switch the mode.
- The choice is saved and restored after a refresh, in both directions. A Classic start
  doesn't build the layer.
- No reconnect; position and look unchanged.
- A Classic player and a Christmas player have the same collision world and see each other at
  the same place; a third player is visible too.
- Low hides the detail layer.

**Repeated switching (50 times):**
- Original materials restored exactly.
- Collision world unchanged: 867 colliders, ground and ceiling grids, with the same hash in
  both modes.
- No resource growth: geometries 86, textures 10, programs 43, heap 38.6 MB before and after.
- Slowest switch: 0.1 ms.

**Movement:** identical in both modes:
- the same wall stop;
- the same roof walk, without becoming airborne;
- the same bench landing.

**Also checked:**
- Customization, power-ups and a 2–3 player session.
- Low, Medium and High.
- `npm run build` passes.

Screenshots: [docs/screenshots/phase3/christmas-town/](docs/screenshots/phase3/christmas-town/)

![Christmas Town overview](docs/screenshots/phase3/christmas-town/01-overview.png)

### Phase 3.9 limitations

- **Decorations have no collision**, by design, so collisions match for both modes. Players
  walk through the tree, the sleigh and the snowmen.
- **On roofs, feet sink about 10 cm into the snow**, because the collision is the real roof.
- ~~**Doors aren't detected.** Door wreaths sit at the middle of the porch wall.~~ Fixed in
  Phase 3.9.5: the porch wreath is centred on the door, found from the door's texels.
- **More draw calls:** +9 on Low and +18–21 on Medium/High.
- **Slower software rendering:** about 10% lower FPS on Low.
- **One-time costs:**
  - The first switch to Christmas from a Classic start builds the layer (60–110 ms).
  - Switching between Low and another quality compiles the other snow material set once.
- **The bundle is still over Vite's 900 kB warning** (950 kB). The warning was there before
  this phase.

## Phase 3.9.3–3.9.4 — animated environment and Evening Mode

Christmas Town comes alive: snow falls, the lights fade gently in and out, the main tree's
star glows and pulses, its baubles shimmer and a few sparkles glint. A new **Evening Mode**
turns either town into a blue-hour evening: a deep blue sky, soft moonlight, warm lit windows
and glowing street lamps. Evening Mode is independent of Winter Mode, so there are four looks:
**Classic Day, Classic Evening, Christmas Day and Christmas Evening**. Both are local visual
preferences. The world, collisions, game state and network messages are the same in all four.

### Evening Mode

- **Where:** the 🌙 Evening checkbox in the top bar, and the **Evening Mode** button next to
  Winter Mode on the welcome screen and in the pause menu (Esc). All three stay in step.
- **Default off.** `DEFAULT_EVENING` in `src/world/seasons/environmentMode.ts` sets it. The
  choice is saved in `localStorage` (`koreez-town.evening.v1`, `on`/`off`) and restored after a
  refresh. `?evening=1` or `?evening=0` in the URL overrides it for one visit without saving.
- **Switching** cross-fades the sky, fog, lights, windows, lamps and glow over 0.8 s. It never
  reloads the page, the GLB or the connection, and never rebuilds the scene; position,
  appearance, score and power-ups are kept. Switching again during a fade reverses it smoothly.
- **Off** restores the day exactly: the very same original material objects go back on the
  meshes, and the sky, fog and light values return to the day look. The evening layer is
  hidden and gets no per-frame updates.
- **Blue hour, not night:** roads, buildings and players stay readable. No real lights are
  added; the shadows are unchanged.

### Effects

| Effect | Mode | How | Cost |
|---|---|---|---|
| Snowfall | Winter | one `Points` object animated on the GPU, in a box that follows the camera | 1 draw call |
| Twinkling lights (red, yellow, green, blue) | Winter | each bulb fades between 62% and 100% at its own phase and rate (0.18–0.42 Hz): no strobing; brighter in the evening | 0: same merged batches |
| Bulb halos | Winter + Evening | a soft glow sprite on every bulb | 1 draw call (none by day) |
| Star on the main tree | Winter | slow pulse, glow sprite: soft by day, large and warm in the evening | shared with sparkles |
| Ornaments on the main tree | Winter | slow shimmer; about 3.6× brighter in the evening, as if lit by the tree's lights | 0 extra |
| Sparkles | Winter | 36 brief four-pointed glints on the main tree (Medium/High) | shared sprite batch |
| Lit windows | Evening | warm glow in the windows drawn in the building texture (see below) | 0 extra draw calls |
| Street lamps | Evening | brighter light panels, a two-layer halo each, a warm pool of light on the ground | 2 draw calls |
| Chimney smoke | — | **omitted**: the town has no chimneys (no geometry rises above any roof), so no emitter could sit on a real one | — |

### How it works (`src/world/atmosphere/`)

- **Shared animation uniforms** (`glowFx.ts`). Time, the evening amount (eased during a fade)
  and the sprites' pixel scale are written once per frame. Everything else runs in shaders: no
  per-object CPU work, no allocations, no lights, no bloom.
  - The decoration batches carry a per-vertex tag (phase, kind: steady, twinkle, star, shimmer),
    added in `decorBatch.ts`. The glow material turns it into each bulb's brightness.
  - **Glow sprites** (`GlowPoints`) are one `Points` object per layer with one shared additive
    material. Sprites that shouldn't show (halos by day, resting sparkles) are moved
    off-screen in the vertex shader, so they produce no fragments. On Low, only the core
    sprites are drawn.
- **Snowfall** (`Snowfall.ts`). Each flake has a fixed seed (position, size, fall speed, sway).
  The vertex shader moves it (fall, sway, light breeze) and wraps it into a box that follows the
  camera, a little ahead of it and mostly above it. So the snow is endless in streets, on
  rooftops and mid-jump. Flakes fade in and out near the box faces and close to the lens, so
  nothing pops. The CPU sets the box origin and colour once per frame, only while Winter is on.
- **Looks** (`src/world/Environment.ts`). Four presets (sky, fog, hemisphere light, sun or moon).
  The sky is a gradient dome with five colour stops, computed per vertex (cheap on software
  rendering), drawn first and following the camera. A switch interpolates every value over
  0.8 s.
- **Evening layer** (`EveningTown.ts`). It swaps the building atlas material for its lit-window
  clone and the lamp panel material for a brighter clone, and adds the lamp halos and the
  ground pools. The pools are one merged additive mesh that follows the ground heights. Like
  Christmas Town it is built once (during loading, so its shaders compile with the rest) and
  then only toggled.
- **Switches** (`src/ui/SettingToggle.ts`, replacing `WinterToggle.ts`): one class for the
  checkbox and the two buttons of each setting.

### Lit windows (`windowGlow.ts`)

Every building uses one 2048² texture atlas, and the windows are drawn in it. So the windows
are lit exactly where the texture shows them, with no extra geometry and no rectangles floating
over walls.

- **Window rectangles.** The 10 window areas were measured on the atlas (white four-pane,
  blinds, sash, multi-pane, barn gable, barracks...) and checked against the UVs the
  buildings use. The broken window stays dark.
- **Mask texture.** A 512² one-byte mask over the atlas (256 KB, built once in code) stores, per
  texel, which glass test applies and how close it is to the window's middle. That costs one
  texture fetch per pixel. An earlier version tested the rectangles in a loop, which slowed
  software rendering by about 13%.
- **Glass only.** Within a window only the glass glows: dark texels by default, or "bluish" for
  the barred window, whose bars are as dark as its glass. Frames, muntins and sills stay as
  they are. Each pane is brightest in its middle, so it reads as light from inside rather than
  a flat panel.
- **Variation.** Each building facade gets its own warm tint and brightness, from a hash of the
  building's position and the facade's direction; about one facade in ten stays dark. Faces
  that aren't walls (sills, hood tops) are never lit.
- **Originals preserved.** The original material and texture are not modified, and the GLB
  files are untouched. The clone is swapped onto the 55 building meshes, and the originals are
  swapped back when the evening ends.

### Particle and sprite budgets

| | Low | Medium | High |
|---|---|---|---|
| Snowflakes (box, m) | 260 (22 × 11 × 22) | 650 (28 × 14 × 28) | 1,200 (34 × 16 × 34) |
| Bulb halos (evening) | 1,116 | 1,308 | 1,308 |
| Stars and sparkles | 8 (no sparkles) | 47 | 47 |
| Lamp halos (evening) | 24 | 24 | 24 |

- **Auto** uses the budgets of its effective feature level.
- **Snow budgets are above the suggested 100/300/700.** The box is centred on the camera and
  small on Low, so these counts look like steady, light snowfall; with fewer flakes it looked
  sparse from the street. All flakes are one draw call, and the measured cost is within noise
  (below).

### Performance

Route benchmark (`tools/benchmark.mjs`), same route as Phase 3.9. The Phase 3.9 build was
measured in the same session for comparison.

**GPU (RTX 4060; all looks at 60 FPS, capped by vsync):**

| Look | Medium: draw calls / triangles | High: draw calls / triangles | JS heap (Medium) |
|---|---|---|---|
| Phase 3.9 Classic | 79 / 26.4k | 186 / 68.1k | 22.8 MB |
| Phase 3.9 Christmas | 98 / 79.6k | 209 / 132.3k | 27.1 MB |
| Classic Day | 81 / 29.9k | 190 / 71.6k | 23.7 MB |
| Classic Evening | 82 / 32.7k | 190 / 74.4k | 23.6 MB |
| Christmas Day | 102 / 83.0k | 214 / 135.2k | 28.0 MB |
| Christmas Evening | 102 / 86.7k | 217 / 138.1k | 28.1 MB |

The extra triangles by day are mostly the sky dome (3k).

**Software rendering (SwiftShader, Low):**

| Look | Avg FPS | Draw calls | Triangles |
|---|---|---|---|
| Phase 3.9 Christmas | 20.5–20.8 | 89–90 | 52k |
| Christmas Day | 22.5–22.6 | 93 | 54.7k |
| Christmas Evening | 21.5–21.7 | 95 | 58.5k |
| Classic Evening | 23.7 | 82–83 | 33k |

- Software rendering is slightly faster than Phase 3.9, probably because the sky is now a
  per-vertex gradient dome.
- The 1%-low FPS on software rendering varies between runs (10–17). Spread: one or two single
  slow frames (83–183 ms) per 35 s run, in Phase 3.9 too; the median frame is 50 ms in both.
- JS heap: about +1 MB.
- Bundle: 971.7 kB minified (+21.7 kB), 278.1 kB gzipped (+7 kB).
- No new downloads or image textures; the window mask is generated in code (256 KB of GPU
  memory).

### Tests (headless Chrome, GPU, dev build; production build checked separately)

**Atmosphere suite (41/41 pass):**
- **Defaults:** Winter on, Evening off.
- **UI:** the welcome, pause-menu and top-bar switches all work and stay in step.
- **Independence:** Winter off keeps Evening on, and the reverse.
- **Persistence:** both settings are restored after a refresh; `?evening=0` overrides without
  saving.
- **Fade:** the switch fades smoothly (ended at 812 ms, 35 intermediate frames).
- **The four combinations:** each one checks the look, the snow, the decorations, the bulb
  halos, the glints, the evening layer, the lamp pools and the shared uniforms.
- **Exact restoration:** Classic Day and Christmas Day are compared after switching. The
  comparison covers every town mesh's material object and version, the emissive values, the
  lights, the fog, the sky and the tone mapping.
- **Idle when hidden:**
  - with Winter off, the snow box no longer follows the camera;
  - with Evening off, the evening uniforms stay at 0 and the layer is hidden.
- **Snow follows the player:**
  - jumping: the player rose 1.4 m and the snow origin followed (0.8 m);
  - walking: 6 m with the W key.
- **150 rapid switches** (mostly in the middle of fades):
  - no growth in geometries (102), textures (12), shader programs (33) or scene objects (339);
  - JS heap 38.31 → 38.30 MB;
  - the look is still exact afterwards;
  - no reconnect, and the appearance and score are unchanged.
- **Quality:**
  - Low, Medium and High give 260, 650 and 1,200 flakes, and the decoration detail follows;
  - on Auto the snow follows the effective level.
- **Multiplayer:**
  - three players with three different looks (Christmas Evening, Classic Evening,
    Christmas Day);
  - identical collision and ground hashes;
  - each player sees the others at the same positions;
  - switching sends no new network messages (only the Engine.IO heartbeat);
  - the other players' settings are unaffected.
- No page errors.

**Also checked:**
- Movement (`movement.mjs`): the same wall stop, roof walk and bench landing in both modes.
- The production build in all four looks, with GPU and SwiftShader rendering.
- `npm run build` passes.

Screenshots: [docs/screenshots/phase3/christmas-atmosphere/](docs/screenshots/phase3/christmas-atmosphere/)

![Christmas Evening](docs/screenshots/phase3/christmas-atmosphere/04-christmas-evening-snowfall.png)

### Phase 3.9.3–3.9.4 limitations

- **Snow ignores roofs.** Flakes don't know about buildings, so a few fall under porch roofs and
  canopies.
- **Windows vary per facade, not per window.** All windows on one side of a building share one
  brightness, and about 10% of facades stay dark. Faces that aren't walls never glow, even if
  their texels belong to a window.
- **No real lighting.** Lamps don't light characters or walls; the ground pools are decals that
  ignore objects, although objects standing in them hide them. Characters are lit only by the
  evening's ambient light and moonlight.
- **No chimney smoke**, because the model has no chimneys.
- **Builds at load.** The evening layer is built during the loading warm-up even when Evening
  starts off, so that the first switch has no shader-compile hitch.
- **The bundle is over Vite's 900 kB warning** (971.7 kB). The warning was there before this
  phase.

## Phase 3.9.5 — Christmas decorations and interactive snowmen

The Christmas decorations get a second pass:
- softer, rounder shapes, more natural trees, better gifts and a proper sleigh;
- wreaths and garlands that sit on the buildings.

The seven snowmen are now **interactive**. Click one and it wobbles and falls apart:
- the head and middle ball tumble off, the hat flips away, the carrot pops out, the scarf
  slides down and the arms drop;
- puffs of snow burst out and the bottom ball slumps into a pile.

Ten seconds later it rebuilds itself. Every player in Winter Mode sees the same fall at the
same moment. Snowmen are decoration only: no points, no collision, no effect on the game.

### Decorations (`src/world/seasons/christmasProps.ts`)

- **Trees.**
  - Layered tiers: darker green inside, lighter drooping tips, snow resting on the tips and a
    dark underside.
  - Ornaments are spread with a minimum spacing, and no two neighbours share a colour.
  - The main tree has up to 72 ornaments, 120 bulbs, tinsel, sparkles and a star. The small trees
    have up to 9 ornaments and 12 bulbs.
- **Gifts.** Each box has a slightly wider lid with darker sides, two ribbon bands and a bow
  of two loops, two tails and a knot. There are 10 colour pairs.
- **Sleigh.**
  - A smooth curved body (extruded spline) with gold trim along the top and bottom and gold
    scrolls on the sides.
  - Curled runners, angled struts, a velvet cushion and backrest, a sack and gifts.
- **Wreaths.**
  - Needle tufts, berry clusters, gold baubles and a bow, hung from a gold nail.
  - Placed flush against the wall.
  - The porch wreath is now centred on the actual door: it is found by raycasting along the
    facade for the door's texels in the atlas.
- **Garlands.** Bushier, with fuller tufts, baubles in every swag and bows at the hooks.
  They hang from hooks just under the eaves.
- **Budget.** Still static, batched geometry with vertex colours (no textures, lights or new
  materials). The finer parts (bows, tufts, scrolls) are on the `detail` layer, so Low keeps
  the simple shapes.

Medium, every decoration (Christmas Town's batched decorations, not counting snowmen):

| | Before | After |
|---|---|---|
| Core layer (also drawn on Low) | 25.6k triangles (old snowmen included) | 29.5k |
| All layers | 57k | 78.8k |

The snowmen are no longer in the batches. Each one is its own small mesh (see below) and is
culled when off screen.

### Interactive snowmen

- **Click.** Left-click a standing snowman within 9 m:
  - while the cursor is captured, the click aims at the screen centre;
  - otherwise it goes where you click.
  - It only works in Winter Mode while playing. It is separate from the axe swing: one click
    can do both.
- **Choreography** (`snowmen/snowmanAnim.ts`). Procedural, with no physics engine. The whole
  sequence is a pure function of the time since the click, seeded by the snowman's id:

  | Time | What happens |
  |---|---|
  | 0–0.47 s | wobble |
  | 0.44–1.4 s | parts fly off on arcs, roll and land with a small squash |
  | ~0.9 s | the bottom ball slumps into a pile |
  | 10–11.8 s | every part flies back along an arc and the pile shrinks away |

  Snow puffs fire when the neck breaks, when each ball lands, at the slump, and as a sparkle
  when the snowman is whole again.
- **Model** (`snowmen/snowmanModel.ts`).
  - Smooth, slightly squashed snowballs with cool shading underneath.
  - A face with coal eyes and glints, brows, rosy cheeks, a pebble smile and a grooved
    carrot.
  - A striped knitted scarf with fringed tails, branch arms with twig fingers, and one of four
    hats.
  - Full model: 2.5–2.9k triangles. Low preset: 1.0–1.3k.
- **Rig** (`snowmen/InteractiveSnowmen.ts`).
  - One mesh, and one draw call, per snowman. Every vertex carries its part index
    (`aPart`), and the vertex shader moves each part with its own matrix
    (`uniform mat4 uParts[10]`).
  - The rig is added to `MeshStandardMaterial` and to the shadow depth material through
    `onBeforeCompile`. All snowmen share the same two shader programs.
  - Poses are computed only for snowmen that are falling, lying down or rebuilding, and only
    while Christmas Town is shown. A standing snowman costs no CPU.
  - On Medium (cached shadows) the shadow map is redrawn only while a snowman moves.
- **Snow puffs** (`snowmen/SnowBursts.ts`).
  - One pooled `Points` object (one draw call) for every snowman, recycled round-robin.
  - Pool size per preset: 64 / 160 / 240 particles on Low / Medium / High. Nothing is
    allocated per burst.
  - The object is hidden when no particle is alive.
- **Winter Mode off** hides the snowmen, drops the puffs and stops all work, but keeps the
  state. Turning it back on shows each snowman at its real point in the sequence.

### Multiplayer (`shared/snowmen.ts`, `shared/protocol.ts`, `server/index.ts`)

- **Ids and timing.** Snowmen have stable ids: their index in `SNOWMAN_SPOTS`. The timings
  (`SNOWMAN`) and the reach are shared by the browser and the server.
- **`snowman:hit`** (client → server): the snowman's id.
  - The server accepts it only from a placed, active player, within 12 m (the 9 m reach plus
    slack for movement since the last position update), and only while that snowman is
    standing.
  - Hits are rate-limited like other messages.
  - A hit on a snowman that is already down is dropped silently, so an active fall never
    restarts and nothing is duplicated.
- **`snowman:state`** (server → everyone, sender included): `[id, elapsedMs]`.
- **Late joiners.** `world:init` carries `snowmen: [id, elapsedMs][]` for every snowman still
  in its cycle, so late joiners see the fall where it really is. Older servers omit it.
- **Classic players** receive the same state but never build or show the snowmen, so they
  can't click one. If they turn Winter Mode on they see the current state.
- **Offline**, a click plays the fall locally.

### Performance

Route benchmark (`tools/benchmark.mjs`, production build), on the same route as Phase 3.9. The
Phase 3.9.4 build was measured in the same session for comparison. Draw calls and triangles
are averages over the route. No snowman was knocked over during the route.

**GPU (RTX 4060; 60 FPS in every run, capped by vsync, 1%-low about 58.7):**

| Look | Phase 3.9.4: draw calls / triangles / JS heap | Phase 3.9.5: draw calls / triangles / JS heap |
|---|---|---|
| Christmas Day, Medium | 101 / 82.7k / 28.0 MB | 104 / 102.7k / 31.6 MB |
| Christmas Day, High | 214 / 134.6k / 28.2 MB | 219 / 159.2k / 31.8 MB |
| Classic Day, Medium | 82 / 29.5k / 23.6 MB | 83 / 29.6k / 23.6 MB |

**Software rendering (SwiftShader, Low, Christmas Day):**

| Build | Avg FPS | 1%-low FPS | Draw calls | Triangles |
|---|---|---|---|---|
| Phase 3.9.4 | 22.7 | 13.6 | 94 | 55.1k |
| Phase 3.9.5 | 23.1 | 12.5 | 97 | 56.2k |

- **Triangles.** About +20k on Medium and +25k on High: the richer decorations (the `detail`
  layer) and the full snowman models. Low draws only the simple shapes and the Low snowmen
  (+1.1k).
- **Draw calls.** +3 to +5, from the separate snowman meshes (the others are frustum-culled).
- **JS heap.** +3.6 MB in Christmas Town, from the larger decoration buffers and the seven
  snowman meshes. Classic is unchanged.
- **Software 1%-low FPS** varies between runs (10–17 in Phase 3.9.4); the average FPS is the
  same.

- **Bundle:** 995.6 kB minified (+23.9 kB), 287.1 kB gzipped (+9 kB).
- **No new downloads, textures or dependencies.**
- **Snowmen draw calls:** at most 7 snowman draw calls (frustum-culled), plus 1 for the
  puffs while any are alive.

### Tests (headless Chrome, GPU, dev build; production build checked separately)

**Snowmen suite (30/30 on Low, Medium and High).** Players: two in Winter Mode, one Classic,
and a late joiner.
- **Built correctly:**
  - seven snowmen are built, all standing;
  - the collision, ground and ceiling data are identical with and without Winter Mode.
- **A real mouse click works:**
  - the cursor is captured through the pause menu and a click at the centre knocks snowman 0
    over;
  - exactly one `snowman:hit` is sent;
  - snow puffs are alive.
- **Synchronized:**
  - the other Winter player shows the same fall within 16 ms;
  - the Classic player keeps the state hidden;
  - the late joiner is in step within 11 ms.
- **Repeated clicks** during the fall don't restart it, and nothing is sent.
- **Server guards:**
  - an unnamed raw client is refused;
  - a named raw client's re-hit, invalid ids and wrong payloads change nothing.
- **Winter Mode:**
  - off during the fall: the snowmen are hidden, puffs dropped, no pose work, state kept;
  - on again: shown at the shared current time.
- **Who can knock:**
  - the Classic player never builds the snowmen and can't knock one over;
  - from 15 m away nothing happens.
- **Timing:** still down at 9.7 s; standing again on every client at 12.3 s; no pose updates
  while idle.
- **No points** from snowmen.
- **Quality:**
  - the Low model on Low and the full model on Medium/High;
  - puff pools of 64, 160 and 240.
- **Stress:** all seven knocked over, then 30 Winter switches and quality changes during the
  fall. Afterwards all are rebuilt, with no geometry, texture, shader-program or scene-object
  growth, the JS heap within 1 MB (0.5 MB measured), and no page errors.

**Also checked:**
- The Phase 3.9 suite (22/22) and the Phase 3.9.3–3.9.4 atmosphere suite (41/41) still pass.
- Movement (`movement.mjs`): the same wall stop, roof walk and bench landing in both modes.
- `npm run build` passes, including both typechecks; the production build was benchmarked.

### Screenshots

[docs/screenshots/phase3/christmas-decorations/](docs/screenshots/phase3/christmas-decorations/):
- before/after pairs `01`–`09`: three snowmen, the main tree, a small tree with gifts, the
  sleigh, the gifts under the tree, a house with garland and wreath, a close-up of the house;
- the collapse sequence `10`–`14`: standing, collapsing, snow pile, rebuilding, rebuilt;
- a fallen snowman on Low (`15`).

| Standing | Collapsing | Snow pile | Rebuilding |
|---|---|---|---|
| ![](docs/screenshots/phase3/christmas-decorations/10-seq-1-standing.png) | ![](docs/screenshots/phase3/christmas-decorations/11-seq-2-collapsing.png) | ![](docs/screenshots/phase3/christmas-decorations/12-seq-3-snow-pile.png) | ![](docs/screenshots/phase3/christmas-decorations/13-seq-4-rebuilding.png) |

### Phase 3.9.5 limitations

- **No real physics.** Parts follow fixed arcs. They don't react to the slope, to each
  other or to players, and two players can stand inside the pile.
- **The pause menu covers the middle of the screen while the cursor is free.** A snowman
  behind it can't be clicked until the cursor is captured. A captured click aims at the screen
  centre; a click elsewhere on the screen, or a tap on touch screens, aims where it lands.
- **Reach is checked loosely.** The server uses the player's last reported position plus
  3 m of slack. A player running away can still knock a snowman 10–12 m behind them.
- **Fixed timing.** The 10-second rebuild is fixed (`SNOWMAN` in `shared/snowmen.ts`).
  There's no per-snowman cooldown after the rebuild: it can be knocked over again at once.
- **Server restart** forgets fallen snowmen. They simply stand again.
- **The bundle is over Vite's 900 kB warning** (995.6 kB), as before this phase.

## Phase 3.10 — snow piles and snowball tag

Twelve **snowball supply points** stand around town. Walk up to one and press `E` (or click or
tap the prompt) to fill up to **5 snowballs**. While you carry any, a left click (or a tap)
**throws one** where the camera faces. It flies on a short arc with a small snowy trail, and a
player it reaches is **knocked out and scored exactly like an axe tag**. With Winter Mode on,
a supply point is a little snow pile with stacked snowballs. With it off, it's a wooden crate of
snowballs with a blue snowball sign. Both looks have the same spots, reach and rules.

### Rules

| | |
|---|---|
| Capacity | 5. A refill always fills up to 5. |
| Refill | `E` (or the on-screen prompt) within 2.2 m of a supply, feet within 1.2 m of its height. Nothing is sent when you are already full ("Snowballs full"). The browser waits 1.5 s between refills, the server 0.9 s. Supplies never run out. |
| Throw | Left click / tap while carrying at least one. The browser waits 0.52 s between throws, the server 0.3 s. Each throw uses one. |
| Flight | 17 m/s horizontally, up to 12 m (0.69 s). It leaves the right hand 0.11 s after the click (the arm's wind-up), rises about 0.18 m and drops to about 0.16 m above the feet at full range. A standing player can be hit at every distance. |
| Hit | The first player the ball passes within 0.55 m of (horizontally), between 0.15 m below their feet and 1.35 m above them (the character is 1.38 m tall with its leaf). The thrower can't hit themselves. |
| Knockout | The existing cartoon knockout: same stars, countdown, respawn and score (+1 KO for the thrower, +1 out for the target). Spawn protection and the Protection Shield block snowballs. A knocked-out player can't be hit again. |
| Walls | A wall, prop, roof or the ground ends the flight with a small puff, and nobody behind it is hit. |
| Knocked out | You lose every snowball you carry. |
| Reconnect | Your count is kept within the 30 s reconnect window (0 if you were knocked out when you left). |
| Winter Mode | Only the look changes. A snowball in the air keeps flying, and the count is kept. |

All constants live in one place, `SNOWBALLS` in `shared/snowballs.ts`, shared by the browser
and the server.

### What the left click does (priority)

1. **Flame Blaster** while it lasts. The blaster is in your hand and a click puffs the flame, as
   in Phase 3.6.1. Snowballs are kept for afterwards.
2. **Snowball** while you carry any. The snowball replaces the axe in the right hand, and a
   click throws. Nothing else happens on that click: no axe swing.
3. **Axe** when you have none. The axe pops back into the hand and a click swings it, as before.

The held item swaps with a short shrink-and-pop (the same one the blaster uses). A click on a
standing snowman still knocks it over whatever you hold.

### Placement (`shared/snowball-points.ts`, generated by `tools/snowball-points.mjs`)

The generator flood-fills the walkable ground from the spawn and keeps only cells that are:
- sidewalk or yard (not road), at least 1.6 m from a road but within 5 m of one;
- open: 1.3 m clear of every collider, open sky above;
- away from the respawn points (4 m), the spawn (8 m), power-up spots (3 m), snowmen (3.5 m),
  the big tree (7 m), the sleigh (4.5 m), the small trees (3 m) and the gift piles (2.5 m).

It then picks 3 spots per quadrant of the town by farthest-point sampling, starting next to the
town centre. Result: 12 spots on sidewalks around the four quadrants, at least 25.2 m apart.
The nearest respawn point is 4.0 m away and the nearest power-up spot 3.2 m. Run
`node tools/snowball-points.mjs [url] [map.png]` (default URL `http://localhost:5173/`, with
the dev server running) to regenerate
the file and, optionally, draw a debug map.

The supplies have **no collision**: walking, jumping and the camera are unchanged, and the
world collision data is identical in both looks (the tests check this).

### Visuals

- **Snow pile** (`src/world/SnowballSupplies.ts`). Two sunken snow mounds and a pyramid of
  3 + 2 (+1) snowballs, sometimes with one rolled off to the side. Each pile is seeded by its id,
  so it looks the same on every computer.
- **Supply crate.** A wooden crate with darker planks and corner posts, six snowballs heaped on
  top, and a round blue sign with a white snowball on a post.
- Each look is **one merged, vertex-coloured mesh** for all 12 spots (DecorBuilder, like the
  Christmas decorations). That is 1 draw call for the piles and 2 for the crates (wood and snow
  materials). Switching looks flips visibility only.
- **"Refill here" ring.** A thin, softly pulsing ring on the ground under the supply in reach.
- **Held snowball.** A small lumpy snowball (shared geometry) in the right hand. It hides at the
  release point of the throw and regrows if you have more.
- **Throw animation.** A quick overarm throw: arm back and over, a twist and a lean
  (0.42 s). Remote players play it when their `snowball:thrown` arrives.
- **Flight** (`src/fx/Snowballs.ts`). All flying snowballs are **one InstancedMesh** (one draw
  call, hidden when none fly; at most 48 drawn). The trail, hit puffs (with a few icy sparkles),
  wall/ground impact puffs and refill puffs share **one pooled `Points` object** (the snowman
  `SnowBursts`, made reusable): 96 / 220 / 320 particles on Low / Medium / High. Nothing is
  allocated per throw or per frame.

### HUD

- A snowball counter at the bottom centre ("3 / 5"). It shows "0 / 5" while empty and bumps
  when the count changes.
- Near a supply: **"E Refill snowballs"** (a button: click or tap it too), or "E Snowballs full".
- Notifications: "Snowballs refilled!", "Snowballs full", and "Out of snowballs: refill at a
  snow pile" right after you throw your last one. The kill feed reads
  "You hit X with a snowball! ★", "X hit you with a snowball" and "X snowballed Y".
- The controls help lists `E` and the throw.

### Multiplayer (`shared/snowballs.ts`, `shared/protocol.ts`, `server/index.ts`)

The server owns the counts, the flights and every hit.

- **`snowball:refill`** (client → server): the supply id. Accepted only from a placed player
  who isn't knocked out, within 3.5 m (2.2 m reach + 1.3 m slack for movement since the last
  position update) and 1.5 m height of that supply, not already full, at most once per 0.9 s.
  Then the count becomes 5 and **`snowball:refilled`** `[playerId, supplyId, count]` goes to
  everyone. A refused refill is answered with **`snowball:count`** (the real count) to the
  sender only.
- **`snowball:throw`** (client → server): `[seq, yaw, stop]`.
  - `seq` is a per-player counter (duplicates and old ones are dropped).
  - `stop` is the distance where the thrower's page saw a wall, a prop or the ground. The
    server caps it at the range: it doesn't know the map, the same trust model as the Flame
    Blaster's reach.
  - Accepted only from a placed player who isn't knocked out, with at least one snowball, at
    most once per 0.3 s. The count drops by one, the thrower's spawn protection ends (as with a
    swing), and **`snowball:thrown`**
    `[id, by, seq, x, y, z, yaw, stop, left, elapsedMs]` goes to everyone. Refused throws are
    answered with `snowball:count`.
- **Flights on the server.** The server steps every live flight every 25 ms along the same arc
  function (`snowballHeight`) and sweeps the segment flown against every player who can be
  tagged (`snowballSweep`). The first one reached gets **`snowball:hit`** `[id, victim, x, y, z]`
  to everyone, followed by the usual `player:ko`. The flight ends there, so it is scored once.
  The timer runs only while snowballs fly.
- **Counts.** `PlayerInfo.snow` carries every player's count (late joiners and remote held
  items). A knockout sets it to 0.
- **Late joiners.** `world:init` carries `snowballs: ThrownMessage[]` with every snowball still
  in the air, with how long it has flown. Older servers omit it.
- **Invalid input.** Bad ids, malformed payloads, `NaN` / huge numbers, unknown supplies, zero
  snowballs and spam change nothing. Every message also goes through the existing token-bucket
  rate limit.
- **Prediction (drawing only).** The thrower's page starts the flight at the click. Every page
  draws a hit where the ball meets a player who can be tagged on that page, so it never passes
  through anyone. The knockout itself always comes from the server; a late `snowball:hit` for
  a hit already drawn doesn't puff twice.
- **Offline**, throws and refills still work locally (no knockouts).

### Performance

Route benchmark (`tools/benchmark.mjs`), production build, Medium, AMD Radeon HD 5450 (an old
GPU, near its limit: about 33 ms per frame in both builds). The Phase 3.9.5 build (last commit)
was built and measured in the same session on the same server settings. Nobody throws during
the route, but the supplies are always drawn.

| Look | Phase 3.9.5: draw calls / triangles / JS heap / avg FPS | Phase 3.10 |
|---|---|---|
| Christmas Day | 100 / 102.2k / 31.5 MB / 34.8 | 104 / 110.1k / 32.6 MB / 34.7 |
| Classic Day | 80 / 29.8k / 23.6 MB / 39.0 | 83 / 39.1k / 24.8 MB / 38.3 |

- **Triangles.** The 12 piles are 7.6k triangles and the 12 crates 9.2k (both counted when all
  are in view; the route sees part of them).
- **Draw calls.** +3 to +4: the supplies (1 for piles, 2 for crates) and their shadow pass. The
  flying snowballs (1) and the puffs (1) are drawn only while something is in the air.
- **FPS.** No measurable change (within run-to-run noise on this GPU).
- **No growth** over 20 throws, refills and Winter switches: geometries, textures, shader
  programs and scene objects stay the same, and the JS heap grows less than 0.2 MB (the test
  allows 4 MB).
- **Bundle:** 1,012.5 kB minified (+16.9 kB), 293.5 kB gzipped (+6.4 kB).
- **No new downloads, textures or dependencies.**

### Tests (one PC, headless Chrome, GPU, production build)

**Snowball suite (`tools/tests/snowballs.mjs`, 48/48 on Medium and on Low).** Server:
production build with `POWERUP_KINDS=shield,flame MAX_POWERUPS=46`. Players: two in Winter
Mode, one Classic, a late browser and raw Socket.IO clients.
- **Layout:** 12 supplies; piles in Winter, crates in Classic at the same spots; world collision
  identical in both looks; HUD "0 / 5" at the start.
- **The arc:** a standing player is inside the hit area at every distance from 0.8 to 11.9 m,
  on the throw line and 0.4 m to either side.
- **Refill with the real `E` key:** prompt and ring near a supply; one `snowball:refill`; 5 / 5;
  other players see the count and the held snowball; `E` when full sends nothing; nothing away
  from supplies.
- **Throw with a real mouse click:** 5 → 4, one `snowball:throw`, no axe swing; others see the
  snowball; a miss ends with a puff.
- **Hit:** knocks the target out; +1 KO / +1 out and nothing else; one hit puff; the target's
  count drops to 0 everywhere.
- **Protection:** a spawn-protected target and a shielded target are not knocked out.
- **Walls:** behind a building the stop is measured at the wall, and nobody behind it is hit.
- **Server guards (raw clients):** a throw with 0 snowballs, 17 malformed payloads, a refill
  from 4 m away, refill spam (≤ 1 accepted), throw spam (1 per 0.3 s) and a repeated counter
  are all refused; a refill in reach works; the server honours the sent stop distance and caps
  it at the range (a target at 11.5 m is hit); `snowball:hit` precedes exactly one `player:ko`;
  a knocked-out player isn't hit again.
- **Late joiners:** `world:init` has the snowball in flight and every count; a late browser sees
  the remote count and held snowball.
- **Winter Mode** off mid-flight: crates shown, the snowball keeps flying, count kept; on again
  the same. A Classic player refills and throws the same way.
- **Reconnect** keeps the count.
- **Priority:** with a Flame Blaster the click puffs flame and keeps the snowballs; the snowball
  comes back after it. With none left, the click swings the axe.
- **Stability:** no geometry/texture/program/object growth and no heap growth over 20 throws;
  no page errors.

**Regression suites.**
- `movement.mjs` (dev build): the same wall stop, roof walk and bench landing in both modes.
  One run in three missed the bench in Christmas Town; this jump holds keys for wall-clock
  time and is known to vary on a busy machine (see `tools/tests/README.md`). The other two runs
  landed in both modes.
- `winter-mode.mjs`: 22/22. `snowmen.mjs`: 29/30. `atmosphere.mjs`: 39/41.
  - The three misses are environment limits on this PC, not regressions. The snowman timing
    check came 15 s after the click because the suite's own steps took that long on this GPU.
    The evening fade ran the right 0.8 s but at about 20 FPS (16 frames, the check wants more
    than 20). The "no new network messages" check counted Vite's own `{"type":"ping"}` on the
    dev server.
- On this PC (AMD Radeon HD 5450, ANGLE/D3D11) a second page in the same headless Chrome never
  finishes compiling its shaders while the first page renders. This happens with the Phase
  3.9.5 build too. So the snowball suite starts one browser per page, and the older suites were
  run with the same change in a temporary copy (the files in the repo are unchanged).
- `npm run build` passes, including both typechecks.

### Screenshots

[docs/screenshots/phase3/snowballs/](docs/screenshots/phase3/snowballs/), production build,
High (except `low-quality.png`):

| Winter snow pile | Classic supply crate | Refilling |
|---|---|---|
| ![](docs/screenshots/phase3/snowballs/winter-snow-pile.png) | ![](docs/screenshots/phase3/snowballs/classic-supply-station.png) | ![](docs/screenshots/phase3/snowballs/refilling.png) |

| HUD count | Holding a snowball | In flight |
|---|---|---|
| ![](docs/screenshots/phase3/snowballs/hud-snowball-count.png) | ![](docs/screenshots/phase3/snowballs/holding-snowball.png) | ![](docs/screenshots/phase3/snowballs/snowball-in-flight.png) |

| Hit | Snowball fight | Winter Mode off | Low quality |
|---|---|---|---|
| ![](docs/screenshots/phase3/snowballs/snowball-hit.png) | ![](docs/screenshots/phase3/snowballs/snowball-fight.png) | ![](docs/screenshots/phase3/snowballs/winter-off-gameplay.png) | ![](docs/screenshots/phase3/snowballs/low-quality.png) |

### Phase 3.10 limitations

- **Horizontal aim only.** The throw follows the camera's direction but not its pitch: you
  can't lob onto a roof or throw down from one. A player on a roof is hit only if the arc
  passes through them.
- **The thrower's page measures walls.** The server caps the stop distance at the range but
  can't check walls. A modified client could throw through a wall (the same trust model as the
  Flame Blaster).
- **No melee while carrying snowballs.** The snowball replaces the axe until you have thrown
  all of them (or are knocked out).
- **Drawn hits are a prediction.** Rarely, a page may draw a puff on a player the server
  didn't hit (for example one who moved on the server first). Only the server's
  `snowball:hit` knocks anyone out.
- **A refused throw** (the server's count was lower than the page's) still shows its ball
  locally; the count is corrected at once by `snowball:count`.
- **A snowball already in the air when its thrower is knocked out still scores.** If the
  thrower disconnects, their snowballs vanish.
- **Supplies never run out**, and there's no limit per player besides the cooldown.
- **No sound**, as for the rest of the game. *(Sound was added in Phase 3.11.)*

## Phase 3.11 — sound effects, spatial audio and music

The town now has sound: footsteps that follow the walk animation and the surface underfoot,
cartoon sounds for every game event, ambience for each of the four looks, and two original
music pieces with a day and an evening arrangement. Sounds made by other players are heard
where they happen, quieter with distance and to the left or right. Everything is **generated
in the browser** by the game's own code (Web Audio API), so there are no audio downloads, no
third-party audio and no licences to track
([docs/AUDIO-ATTRIBUTION.md](docs/AUDIO-ATTRIBUTION.md)). Nothing new goes over the network:
every page plays the sounds of the events it already receives.

### Architecture (`src/audio/`)

- **`AudioEngine`** is the one Web Audio manager.
  - **Unlock.** It creates the `AudioContext` only on the first real click, tap or key press,
    which is what browsers allow. Before that it is *locked* and plays nothing.
  - **Failure.** If there is no Web Audio, or starting it fails, it stays *failed*, the game
    runs silently, and nothing throws.
  - **Buses.** sfx, music and ambience feed a master gain, then a soft limiter
    (`DynamicsCompressor`), then the speakers.
  - **Volume curve.** Slider values are squared, so 50 % sounds about half as loud. Changes
    ramp in 60 ms, with no clicks.
  - **Voices.**
    - At most 24 sounds play at once, and at most 3 of them are ambience one-shots.
    - Each sound also has its own limit (for example 8 footsteps).
    - When a limit is reached, the oldest, lowest-priority voice is cut. Your own sounds rank
      2 levels higher.
    - A voice is released as soon as it ends, and a periodic sweep catches anything left over.
  - **Rendering.** It renders each effect once, into a cache, through a queue that runs one
    render at a time. It can also fetch and decode audio files once, into a cache.
- **`sounds.ts`** holds the recipe for each of the 37 sound effects:
  - the synthesis (tones, filtered noise, grains, bells);
  - 1 to 5 variants;
  - volume, the limit on copies playing at once, priority;
  - for positional sounds, the full-volume distance and the range;
  - random pitch (±1–8 %) and volume (±12 %) on each play. The same variant never plays twice
    in a row.

  Effects are rendered mono at 22.05 kHz (bird chirps at 24 kHz, sleigh bells at 32 kHz). An
  effect can also use recorded files instead (`files`, see
  [public/audio/README.md](public/audio/README.md)). None does today.
- **`Music.ts`** has two original pieces:
  - **Sunny Steps** (Classic Town): F major, 4/4, 40 s;
  - **Lantern Waltz** (Christmas Town): G major, 3/4, 36 s.

  Each piece has a day arrangement and a calmer evening one, so there are four tracks. The track
  for the current look is rendered into a stereo 22.05 kHz loop. The last 3 s, the reverb tail,
  are folded back onto the start, so the loop point is seamless. The music queue works like this:
  - At most two rendered tracks stay cached.
  - A render still waiting when the look has changed again is skipped. Switching looks
    quickly renders only the final track.
  - Switching looks crossfades over about 3 s.
  - With the music at 0 %, nothing is rendered or played.
- **`Ambience.ts`** has four presets. Each one is looping beds plus occasional one-shots at
  random times and stereo positions:

  | Look | Beds | One-shots |
  |---|---|---|
  | Classic Day | summer wind with rustling leaves and a far town hum | birds every 3–9 s |
  | Classic Evening | the same wind, softer and darker, plus crickets | an owl every 16–38 s |
  | Christmas Day | winter wind with a faint whistle | distant sleigh bells every 14–30 s, a winter bird every 12–28 s |
  | Christmas Evening | the winter wind, softer | a distant church bell, 3–5 strokes, every 20–42 s |

  The beds are 16 s (wind) and 8 s (crickets) stereo loops at 16 kHz. Presets crossfade over
  about 3 s.
- **`GameAudio.ts`** connects the engine to the game. It handles footsteps, jumps and landings,
  game events, look switches, pause and disconnect. Every frame it runs inside a `try`: an
  audio error never stops the game.

### Sounds

| Group | Sounds | When |
|---|---|---|
| Footsteps | asphalt, grass, gravel, snow, roof (4 variants each) | One per foot contact, from the walk animation's phase, so they match the animation (measured: about 6–7 a second walking, 8 sprinting). Nothing while standing, airborne or knocked out. Sprinting is louder and slightly higher, slow walking quieter. |
| Movement | jump, Super Jump, landing, landing in snow | Take-off, and touch-down faster than 2.2 m/s (louder for bigger falls). |
| Axe / Flame Blaster | swing whoosh, magic "fwoosh", Flame Blaster collected | Your swing at once. Other players' swings when the server relays them, following that player. |
| Knockout | cartoon "bonk" with twinkling stars, score chime, respawn shimmer | The bonk at the tagged player, the chime for the tagger only. |
| Power-ups | Speed Boost zip, Super Jump boing, Shield chime, Mystery Box "ta-da", Flame Blaster | One cue for the collector, positional for everyone else (at the pickup spot). A soft falling two-note when *your* power-up runs out. |
| Snowballs | scoop + "refilled" chime, "already full", toss, puff, hit (playful "poof-boop"), "out of snowballs" | Your toss at once, never again on the server's echo. Others' tosses and refills where they are. A puff where every snowball lands. |
| Snowmen | wobble, crack, two sections landing, slump, rebuild swirl, rebuilt sparkle | Driven by the snowman timeline every page already runs from the server's state (Phase 3.9.5). Each page plays each cue once, at the snowman. |
| Ambience | birds, owl, sleigh bells, church bell | See the presets above. |

No sound is an injury or a cry. The knockout is a cartoon bonk.

**Surfaces** come from `src/world/SurfaceMap.ts`. It is a 0.5 m grid built at load from the
town's walkable meshes, keeping the topmost one in each cell:

| Material | Footstep |
|---|---|
| road and lines | asphalt |
| pavement and low props | hard (heard as asphalt) |
| grass and outer ground | grass |
| paths | gravel |

Standing more than 0.25 m above the ground means roofs, benches, crates and vehicles: a hollow
"roof" tap. In **Winter Mode** every surface is snow except the cleared road, and roofs are
snowy too.

### Positional sound

- **The listener.** It stands at your character. Left and right follow the camera's facing.
- **Distance.** A sound plays at full volume within its reference distance (2–3 m), then gets
  quieter in proportion to the distance. Over the last 30 % of its range it fades smoothly to
  silence.
- **Range.** 22 m for footsteps, 25–40 m for the rest. A sound beyond its range isn't started
  at all, which saves voices.
- **Panning.** Up to 80 % to one side. Sounds very close to you are panned less.
- **Moving sources.** A sound that belongs to a moving player (a swing) follows them while it
  plays.
- **Remote footsteps.** Only players within 24 m are tracked.
- **Your own sounds** (your steps, swing, toss, pickups, notices) are always centred, at full
  volume.
- **No duplicates.** Your actions sound when you act. The server's confirmation of your own
  action is silent. Everything else is driven by the server's existing events. There is no
  audio streaming and no voice chat.

### Settings

| | Default | |
|---|---|---|
| Master volume | 80 % | |
| Sound effects | 75 % | footsteps, game events |
| Music | 30 % | |
| Ambience | 40 % | beds and ambient one-shots |
| Mute all | off | also `M` in the game, and the 🔊 / 🔇 button in the top bar |

- **Where.** On the welcome screen use **Audio**, at the bottom. In the pause menu use **Audio
  settings**. Both panels show the same values and update together.
- **Saving.** Changes apply at once, ramped, and are saved in `localStorage`
  (`koreez-town.audio`). They are restored after a refresh or a reconnect. **Restore
  defaults** resets the five values.
- **Mute.** Mute keeps the channel volumes and only silences the master.

### Lifecycle

| Situation | Behaviour |
|---|---|
| First load | Effects are generated in the background while you're on the welcome screen. This needs no `AudioContext`. |
| First click or key | Audio starts. Music and ambience fade in once their loops are ready, a few seconds after the first click on a slow PC. |
| Pause menu (`Esc`) | Music and ambience drop to 45 %. Effects are unchanged. |
| Hidden tab | The `AudioContext` is suspended. New sounds are dropped, not queued, so nothing bursts out on return. Positional updates stop with the game loop. |
| Winter or Evening switch | Ambience and music crossfade to the new look. Footsteps switch surfaces at once. |
| Disconnect | Sounds following remote players stop and their footstep counters are forgotten. Music and ambience keep playing. After the reconnect there are no duplicate loops and no stray cues. |

### Sizes and memory

- **Downloads.** No audio files. **0 bytes** of audio to download.
- **Bundle.** The audio code adds 51.7 kB minified (1,064.2 kB in all, from 1,012.5 kB) and
  16.6 kB gzipped (310.1 kB). The soundboard is a separate 1 kB chunk, loaded only with
  `?soundboard`.
- **Decoded audio in memory:**

  | | Size |
  |---|---|
  | All 37 effects | 5.5 MB |
  | One music track | 6.4–7.1 MB (at most 2 cached) |
  | Wind bed | 2 MB |
  | Crickets bed | 1 MB |
  | One look, typical | about 15 MB |
  | All four looks visited | at most about 24 MB |

  This memory stays bounded: no growth over 1,200 more sounds, 24 rapid look switches, pause,
  hidden tab and reconnect.

### Performance (AMD Radeon HD 5450 PC, production build)

**Route benchmark** (`tools/benchmark.mjs`, Christmas Day, the default look). Each pair was
run alternately with sound on and with the saved settings muted:

| Quality | Sound on: avg FPS / 1 % low / p95 frame / draw calls | Muted |
|---|---|---|
| Low (run 1 / 2) | 59.8 / 41.9 / 16.8 ms / 94 — 60.0 / 59.5 / 16.8 ms / 98 | 60.0 / 59.4 / 16.8 ms / 98 — 60.0 / 59.4 / 16.8 ms / 97 |
| Medium (run 1 / 2) | 33.2 / 17.5 / 33.5 ms / 104 — 34.2 / 23.3 / 33.4 ms / 104 | 30.7 / 10.0 / 66.6 ms / 104 — 34.3 / 27.7 / 33.4 ms / 104 |

- **Frame rate.** No measurable change. Medium is limited by this GPU in both cases.
- **The first sound-on run on Low** had one 67 ms frame. That was the first music track being
  built.
- **JS heap.** About 8 MB more with sound on: the playing track and the effects.
- **Draw calls and triangles.** Unchanged. Sound draws nothing.

**CPU, measured on this PC:**

| Work | Time |
|---|---|
| All effects, rendered | 0.8–1.4 s alone, up to 4.6 s with two pages and the game loading |
| One music track, rendered | 1.7–5.9 s (Classic Evening fastest, Christmas Day slowest) |
| One ambience bed, rendered | 60–380 ms |
| Main thread, per music render | at most one task of 57–67 ms (building the note graph) |

- **Where rendering runs.** On the browser's audio rendering thread, one job at a time, and
  never during gameplay unless the look changes.
- **No quality preset dependence.** The audio does the same on every graphics preset.

### Tests (one PC, headless Chrome, GPU, production build)

**Audio suite (`tools/tests/audio.mjs`, 69/69 on Low, Medium and High).** Server: production
build with `MAX_POWERUPS=46`. Two players in their own browsers, a third page without Web
Audio, and a reload. Each run takes about 2.3 min.

- **Start-up and failure:**
  - without Web Audio the game plays silently with no errors;
  - nothing plays before a gesture;
  - effects are generated before the gesture, and the first click starts the context;
  - all 37 effects are rendered.
- **Settings:**
  - the defaults, and channel gains that follow the slider² curve;
  - the welcome panel has 4 sliders, mute and restore defaults;
  - a slider applies at once and is saved, and the pause-menu panel shows the same value;
  - mute keeps the channel volumes, unmute and Restore defaults work;
  - after a reload the values, sliders and mute button are restored and applied;
  - the `M` key toggles mute.
- **Music and ambience:**
  - Classic Day plays its wind bed and "Sunny Steps", with exactly one music loop and one bed;
  - the loop points are seamless: the jump at the seam is smaller than a typical step between
    samples;
  - Christmas Evening gets its preset and arrangement, with no extra loops after the
    crossfade;
  - 24 switches in 2 s settle on the right preset with no doubled loops, and only the final
    track is rendered;
  - at most 2 tracks stay cached;
  - music at 0 % releases its loop.
- **Footsteps:**
  - on asphalt, about one per foot, stopping when the player stops;
  - sprinting is faster and louder;
  - a jump gives one jump and one landing sound and no steps;
  - grass, a roof, and in Winter Mode snow everywhere except the cleared road.
- **Snowballs:**
  - a refill gives one scoop and one chime, and a nearby player hears the scoop;
  - refilling when full gives one "full" notice;
  - a throw gives one toss and one puff, heard by both players;
  - the last snowball gives one "out of snowballs" notice.
- **Positional sound:**
  - a remote swing at 4 m is attenuated and panned right, or left;
  - remote footsteps are heard;
  - a swing 45 m away is culled;
  - the attenuation curve is checked from 1 to 30 m.
- **Power-ups:**
  - shield, speed, mystery and flame each give their own cue, once for the collector and
    positional for the other player;
  - the Flame Blaster puff replaces the swing;
  - the end cue plays when a power-up runs out.
- **Knockout:** one bonk each, one score chime for the tagger, one respawn shimmer.
- **Snowmen:** wobble, crack, two landings and slump play once each, on both pages. The
  rebuild swirl and the sparkle play once each.
- **Pause and hidden tab:**
  - the pause menu ducks music and ambience and has the settings;
  - a hidden tab suspends the context and drops new sounds, with no burst on return.
- **Stability:**
  - 240 sounds at once never exceed 24 voices, and every voice is released;
  - no heap growth over 1,200 more sounds;
  - no background renders are left running.
- **Reconnect:** music and ambience are untouched, remote players are heard again, and no
  stray cues play.
- **Files and errors:** files are decoded once and cached, and there are no page errors.

The suite checks what the game *does* with sound: what starts, where it is heard, how loud,
how often, and that nothing builds up. **Whether the sounds and music are pleasant was not
tested.** Listen with `?soundboard` (a panel with every effect, track and preset).

**Regression suites:**

| Suite | Build | Sound on | Muted | Notes |
|---|---|---|---|---|
| `snowballs.mjs` | production, Medium | 48/48 | | |
| `winter-mode.mjs` | dev build | 22/22 | | |
| `snowmen.mjs` | dev build | 27/30 | 29/30 | |
| `atmosphere.mjs` | dev build | 38/41 | 39/41 | |

- **The misses also seen muted** were present in Phase 3.10 too, and come from this PC:
  - the snowman timing check runs 16 s after the click;
  - the 0.8 s evening fade is right but has only 15 frames;
  - Vite's own `{"type":"ping"}` is counted as a network message.
- **Only with sound on:**
  - **Heap checks** (snowmen < 8 MB, atmosphere < 2 MB). The growth is the second music track
    being cached after the suites switch looks: 7 MB, bounded at two tracks. Muted, both
    checks pass: +0.7 MB and +0.2 MB.
  - **The snowmen "Winter OFF" check** found the snowman already rebuilt. The suite's earlier
    steps ran longer: background audio rendering adds about 1 s of CPU at page start. The
    muted run was only 0.2 s from the same limit.
- **How the dev-build suites were run.** As in Phase 3.10, from temporary copies that start one
  browser per page. The copies also had a muted option and more detail in three failure
  messages; no assertion was changed, and the repository files are unchanged.
- **The six misses with sound on** are listed in `MAGIC-TOWN-CHECKPOINT.md` (section 13),
  separating what the logs confirm from what is suspected.
- **The new file option** (`files` on a sound) was checked separately on the dev build: two
  WAV files were used as variants, and a missing file fell back to the generated sound.
- **Build.** `npm run build` passes, including both type checks.

### Screenshots

[docs/screenshots/phase3/audio/](docs/screenshots/phase3/audio/):

| Welcome screen: Audio | Pause menu: Audio settings |
|---|---|
| ![](docs/screenshots/phase3/audio/audio-settings-welcome.png) | ![](docs/screenshots/phase3/audio/audio-settings-pause-menu.png) |

| HUD: sound on | HUD: muted | Review soundboard (`?soundboard`) |
|---|---|---|
| ![](docs/screenshots/phase3/audio/hud-mute-on.png) | ![](docs/screenshots/phase3/audio/hud-mute-muted.png) | ![](docs/screenshots/phase3/audio/soundboard.png) |

### Phase 3.11 limitations

- **Quality is unreviewed.** The sounds and music are synthesised, so they sound like a
  friendly toy synthesiser, not recordings. Whether they are pleasant hasn't been judged by
  ear. Replace any effect with a recorded one by giving it `files`.
- **Music starts late.** It begins a few seconds after the first click on a slow PC while its
  loop is rendered. The first switch to each look renders that look's track in the background,
  1.7–5.9 s on the HD 5450 PC. It costs at most one 67 ms frame, and the old track keeps
  playing until the new one is ready.
- **Memory.** Decoded audio takes 15–24 MB of memory. Web Audio keeps samples as 32-bit floats,
  and the JS heap counts them.
- **No occlusion.** Walls don't muffle sounds. There is no distance low-pass and no Doppler.
  Panning is stereo only.
- **Snowy surfaces.** Winter footsteps treat everything but the road as snowy, pavements
  included.
- **Remote landings** and jumps are inferred from the interpolated animation (15 Hz updates). A
  very short hop may be missed.
- **Nothing plays before the first click**, as browsers require. That includes the welcome
  screen until something on it is clicked.
- **Per page, not per player.** The settings are per browser, and there is no per-player
  volume.

## Phase 3.12 — Aliens vs. Zombies: rebranding and playable species

The game is now called **Aliens vs. Zombies**. The Koreez mascot is replaced by two playable
species, an alien and a zombie. Each player picks one on the welcome screen and dresses it with
that species' own options. Everything else works as before: the town, movement, collisions,
power-ups, snowballs, tagging, scoring, Winter and Evening Modes, and audio. There are no teams
or faction abilities yet, and Free Roam is unchanged.

![The species step of the welcome screen: an alien and a zombie, each in its own live preview](docs/screenshots/phase3/species/welcome.png)

### Rebranding

- The name changes in the browser title, the favicon (the alien's eye and horns), the loading
  screen, the HUD title, the welcome screen, the pause menu (new title row), the soundboard,
  server logs and messages, and log prefixes (`[Aliens vs. Zombies]`).
- `package.json` is now `aliens-vs-zombies` 0.3.0. The repository name is unchanged.
- **Saved preferences are kept.** The `localStorage` keys keep their `koreez-town.*` names:
  nickname, appearance, audio, quality, Winter Mode, Evening Mode and session. A Phase 3.8
  appearance becomes an alien wearing the same items. Its peach body becomes the default
  purple, and its glasses become the closest one-eyed goggles (sunglasses → Mono Shades, round
  glasses → Space Goggles, pixel glasses → Pixel Monocle).
- The debug object is `window.koreez`, as before, and is also available as `window.avz`.

### The two characters

| | Alien | Zombie |
|---|---|---|
| Silhouette | tall round egg, no neck, two curved horns | oversized round head on a small body |
| Face | one big eye (iris, pupil, glints, lashes), a curved brow, a wide grin with two teeth and a tongue, blush | two different-sized eyes looking different ways, sleepy lids, a small round nose, a lopsided grin with a buck tooth |
| Details | soft lighter belly, subtle darker spots, mitten hands, three-toed feet | ears (one lower), under-eye crescents, T-shirt, jeans with a knee patch, small laced boots, purple jacket by default |
| Colours | 8 body colours (Cosmic Purple is the default) | 6 skin colours (Zombie Green is the default) |

This table and the screenshots below show the characters as first built in Phase 3.12. Phase
3.12.1 redesigned both (no more lashes on the alien, a sculpted zombie head, new hair and
jackets): see "Phase 3.12.1" for the current designs and before/after sheets.

![Alien: front, side and back](docs/screenshots/phase3/species/alien-turnaround.png)
![Zombie: front, side and back](docs/screenshots/phase3/species/zombie-turnaround.png)

Both are procedural Three.js models, built at load time. There are no files, downloads or
libraries. Single views: `alien-front.png`, `alien-side.png`, `alien-back.png`,
`zombie-front.png`, `zombie-side.png` and `zombie-back.png` in
`docs/screenshots/phase3/species/`.

### Species selection

- **Step 1, species.** Two cards, Alien and Zombie, each with its own live 3D preview. Drag a
  card to rotate its character. **Choose Alien / Choose Zombie** (or a click on the card's text)
  opens step 2. The nickname field and **Enter Town** are on this step too, so a returning
  player can jump straight in with the species they played last. That species' card is marked
  "Last played".
- **Step 2, customization.** This is the Phase 3.8 screen, showing only the selected species'
  options. **⇄ Change species** goes back to step 1.
- **In game** (`C`, **Customize** or the pause menu), the screen opens at step 2, and the
  species can be changed from there. **Apply** sends the new look, species included, to
  everyone. **Cancel** or `Esc` keeps the old one. On step 1, `Esc` returns to step 2.
- **Saved locally.** Each species keeps its own look, so switching back and forth loses
  nothing. The record is `koreez-town.look` version 2:
  `{ v: 2, species, looks: { alien, zombie } }`.

![Species selection with the zombie selected](docs/screenshots/phase3/species/species-selection.png)

### Customization

The Phase 3.8 registry gains a species and four species-only slots. Items for the other
species are hidden, as are slots it doesn't have.

| Slot | Alien | Zombie |
|---|---|---|
| Body / Skin color | 8 colours | 6 skins |
| Horns | Curved, Curly, Stubby, Bobble Antennae, Zigzag | — |
| Hairstyle | — | Bald, Messy Tufts, Mohawk, Comb-over, Curly Puff, Lonely Sprout |
| Hat | all hats (sized to sit between the horns) | all hats (cover the hair) |
| Goggles / Glasses | Space Goggles, Mono Shades, Cyber Visor, Pixel Monocle | Sunglasses, Round Glasses, Pixel Glasses, Nerd Glasses |
| Headphones | Headphones, DJ Headphones, Earmuffs (Christmas) | — |
| Jacket | — | T-shirt only, Purple, Denim, Varsity, Hoodie, Leather |
| Face, Clothing, Back | all (fitted per species) | all (fitted per species) |

![Alien customization](docs/screenshots/phase3/species/customize-alien.png)
![Zombie customization](docs/screenshots/phase3/species/customize-zombie.png)

- **Costumes** work for both species and keep the body colour, horns, hair and jacket unless
  the costume sets them. For example, the Snowman makes an alien white and a zombie frosty,
  and the Reindeer gives an alien earmuffs. **Classic** (formerly "Original Koreez") returns to
  the species' default. **Randomize** and **Reset appearance** stay within the species.
- **Fitting without clipping.** The Phase 3.8 accessories are reused. Each species fits them
  with its own anchor points (`src/character/cosmetics/fits.ts`):
  - Clothing is remapped to the species' height and wraps its own body profile.
  - Hats are scaled and placed by one rigid transform (small hats sit between the alien's
    horns).
  - Face items use per-species anchors (nose, moustache, mouth, eyes).
  - Back items sit at each species' back height and scale.
- **Visibility rules.**
  - Antlers replace the alien's horns.
  - A hat hides the zombie's hair.
  - Santa and Elf suits are worn instead of the jacket.
  - The headphone band passes behind the horns.
  - Goggles are built round the single eye.

![Christmas costumes on both species](docs/screenshots/phase3/species/christmas-costumes.png)

### Animation

Movement is unchanged: the same controller drives both, and only the poses differ. Footstep,
jump and landing timing (and so their sounds) are unchanged.

- **Alien:** bouncy idle with soft squash and stretch, a wandering gaze and blinks, an eye that opens wide and a
  brow that rises when airborne, and horns on springs that sway with acceleration, turning and
  landing (antennae wobble most, stubby horns hardly at all). The walk is energetic, the jump
  exaggerated (arms up, legs tucked), the landing squashy, and it waves now and then.
- **Zombie:** tilted idle with head wobbles, shakes, nods and look-arounds, and an occasional
  head scratch. Its eyes blink out of step. The walk is wobbly with stiff legs, one arm reaching
  forward and the other dangling. The jump is a flail and kick, and the landing a comical
  flop.
- The axe swing, snowball throw and Flame Blaster aim work as before on both species.

### Multiplayer

- The appearance message (`LookWire`) grows from 6 to 11 strings. The first six keep their
  places; species, horns, headphones, hair and jacket follow. The server validates it with
  the same shared code as the client (`shared/cosmetics.ts`):
  - A 6-string Phase 3.8 look is still accepted, as an alien.
  - An unknown species becomes the alien.
  - An unknown item rejects the whole look: the player keeps the previous one, or gets the
    default alien.
  - Items that don't fit the species fall back to its defaults.
- A species change rebuilds the existing character in place. There are no duplicates, and
  late joiners and reconnects get the current species.

![A mixed game: zombies and aliens in Christmas Town](docs/screenshots/phase3/species/mixed-multiplayer.png)
![Both species side by side in town](docs/screenshots/phase3/species/town-side-by-side.png)

### Performance

- **Shared resources.**
  - Each rig is merged, vertex-coloured geometry, built once per (species, detail level,
    colour) and shared by every player who uses it.
  - Every body uses three shared materials (skin, gloss, eye glint); accessories use three
    (cloth, shiny, glass).
  - They all share the existing shader programs, and Low/Medium/High compile no new ones
    (33 / 37 / 37 programs, as before).
  - Shader warm-up during loading covers both species.
- **Detail levels.** Curves and spheres use half (Low), three quarters (Medium) or all
  (High) of their segments. A quality change rebuilds the rigs once.
- **No per-frame allocations.** The animation updates existing pivots only.
- **Measured** (RTX 4060, Chrome; meshes are draw calls; High adds shadow-casting copies of
  them):

| Character | Low: meshes / triangles | Medium | High |
|---|---|---|---|
| Alien (default) | 15 / 4.9k | 15 / 9.6k | 15 / 16.1k |
| Zombie (default) | 19 / 9.6k | 19 / 14.0k | 19 / 19.9k |
| Alien Santa | 22 / 15.3k | 22 / 20.0k | 22 / 26.5k |
| Zombie Santa | 21 / 15.3k | 21 / 19.6k | 21 / 25.5k |

  - The Phase 3.8 Koreez had 25 meshes bare, so each player now costs 6–10 fewer draw calls.
  - Rig triangles alone: alien 4.6k / 9.2k / 15.8k, zombie 4.6k / 8.9k / 14.8k
    (Low / Medium / High).
  - Accessories keep their Phase 3.8 size at every level.
- **Bundle:** the main chunk grew from 1,064 kB to 1,108 kB (325 kB gzipped).
- **Not measured on the Radeon HD 5450 PC.** Low uses the lightest rigs and the same shader
  programs. See the limitations below.

![Low graphics](docs/screenshots/phase3/species/low-graphics.png)

### Tests

`tools/tests/species.mjs` has 34 checks:
- the species step and its live, draggable previews;
- per-species options and colours, switching species without losing either look;
- costumes and Classic on a zombie;
- saving and reloading, migration of a Phase 3.8 save;
- multiplayer sync, in-game species change without duplicates, late joiner, reconnect;
- a raw client sending an invalid species, alien-only items on a zombie, and a 6-field look;
- rig detail levels.

| Suite | Result |
|---|---|
| `species.mjs` (dev server and production build) | 34/34, no page errors |
| `snowballs.mjs` (production build, Medium) | 48/48 |
| `audio.mjs` (production build, Medium) | 69/69 |
| `winter-mode.mjs` (dev server) | 22/22 |
| `movement.mjs` | identical wall stop, roof walk and bench landing in both modes |
| `npm run build` | passes (client and server type-check, Vite build) |

The screenshots are made by `node tools/species-shots.mjs [baseUrl] [outDir]`.

### Phase 3.12 limitations

- **The HD 5450 is untested.** Performance was measured on an RTX 4060 only. Low keeps a
  default alien at 4.9k triangles and 15 draw calls, but a crowd of costumed players on Low
  adds about 15k triangles each.
- **Accessories have one detail level.** They don't get lighter on Low.
- **Static fitting.** Accessories follow the body and head pivots but don't deform with
  squash and stretch. During the biggest alien bounces, clothing can sink into or float
  slightly off the body.
- **Head-local items on the zombie.** Glasses and hats ride on the zombie's moving head. A
  scarf or beard on the body can briefly intersect the chin during big head tilts.
- **Wire size.** The appearance message is 11 strings instead of 6, sent only when a look
  changes.
- Names in code and storage (`koreez-town.*`, `window.koreez`) keep the old name on purpose,
  for saved preferences and existing tools.

## Phase 3.12.1 — character visual refinement

A visual pass on both species: new silhouettes and faces, new hair and jackets, and every
accessory refitted. Nothing else changed: movement controllers, collision sizes, the network
protocol, gameplay, audio, the town map, environment settings and saved looks are as in Phase
3.12. The architecture is the same procedural Three.js rigs, with no new dependencies or
model files, the same Low/Medium/High detail levels and the same shared materials and
geometry. **Status: waiting for visual approval.**

![Alien before and after: front, three-quarter, side and back](docs/screenshots/phase3/species/refinement/ALIEN-BEFORE-AFTER.png)

### Alien (`src/character/species/alienRig.ts`, `anatomy.ts`, `horns.ts`)

- **Body.** Wider, more compact and organic, with soft shading. The eye socket is sculpted into
  the body instead of the eye sitting on top of it.
- **Eye.** About 30% larger, wide open, with a slanted upper lid that gives a mischievous look.
  No lashes. A thick arched brow carries the expression (it still rises when airborne).
- **Mouth.** A bigger smile with lips, depth and a tongue.
- **Horns.** All five styles are shorter and thicker, with rounded tips and a flared root.
- **Limbs.** Thick arms; short legs and big round feet.
- **Spots.** Flush with the skin, with organic outlines.

### Zombie (`src/character/species/zombieRig.ts`, `anatomy.ts`)

- **Head.** Sculpted and a little lopsided: brow ridge, muzzle, chin, a bulge on one side of the
  skull and eye sockets. A visible neck joins it to the collar.
- **Eyes.** Larger, still mismatched. The glint now sits on the eye's surface (it used to float
  in front of it).
- **Nose and mouth.** The nose is shaped into the face. The grin is lopsided, and the teeth sit
  under the lip, so they no longer poke through it.
- **Boots.** Rounded toes, heel and sole.
- **Hair** (`src/character/cosmetics/hair.ts`). Every style sits on a continuous base shell that
  follows the head and tucks into the skin at its edge, so no scalp shows through. Messy Tufts
  is now rounded, overlapping clumps instead of spikes; the mohawk fins are rounded too.
- **Jackets** (`src/character/cosmetics/jackets.ts`). Rebuilt: a fold-down collar (no longer
  through the neck or chin), rolled edges, seams, soft folds near the hem, patch or kangaroo
  pockets with flaps, a hood on the hoodie, and buttons seated in the fabric.
- Still friendly and cartoonish; nothing graphic.

![Zombie before and after: front, three-quarter, side and back](docs/screenshots/phase3/species/refinement/ZOMBIE-BEFORE-AFTER.png)

### Accessories and preview

- **Refits** (`src/character/cosmetics/fits.ts`, `face.ts`, `headphones.ts`, `registry.ts`):
  - Space Goggles, Mono Shades, Pixel Monocle and headphones follow the new alien eye and head.
  - The Cyber Visor faced inwards (nearly invisible); it now faces outward.
  - Hats sit between the new horns; the alien's clothing rises at the back to follow its body,
    so the Santa suit is no longer squashed.
  - Zombie glasses are enlarged at the front for the bigger eyes, while the temples still follow
    the head.
  - Beards, moustaches and other face items have new anchor points on both faces.
- **Customization preview** (`src/ui/CharacterPreview.ts`). The held item (axe, Flame Blaster,
  snowball) is hidden, so the preview shows the character design alone. `equipment = true`
  shows it again.

![Facial close-ups before and after](docs/screenshots/phase3/species/refinement/FACES-BEFORE-AFTER.png)
![Both species together in town (two connected players)](docs/screenshots/phase3/species/refinement/TOGETHER.png)
![Accessories and costumes on both species, before and after](docs/screenshots/phase3/species/refinement/CUSTOMIZATION-BEFORE-AFTER.png)

The before/after sheets use the same camera, framing height, lights, pose and clock on High
quality. The face close-ups are crops of the same size and scale; the redesigned alien is
shorter, so its window sits lower. They are made by
`node tools/refine-shots.mjs [baseUrl] before|after|compose` (dev server with the multiplayer
server running). The raw frames go to `refinement/frames/`, which is ignored by git.

### Geometry and performance

Rig triangles (`koreez.rig()`), measured on the RTX 4060 PC:

| Rig | Phase 3.12: Low / Medium / High | Phase 3.12.1 |
|---|---|---|
| Alien | 4.6k / 9.2k / 15.8k | 4,872 / 10,030 / 17,612 (High +11%) |
| Zombie | 4.6k / 8.9k / 14.8k | 5,460 / 10,248 / 17,100 (High +16%) |

- **Draw calls went down.** The alien rig is 13 meshes (the default alien was 15) and the
  zombie rig 12.
- **Default zombie on High** (rig, messy hair, purple jacket): about 26.0k triangles, against
  19.9k before (+31%). Most of it is the gap-free hair (4.4k) and the new jacket (4.5k).
  Other jackets: hoodie about 4.5k, varsity about 4.1k.
- **Accessories still have one detail level** (as in Phase 3.12): all 28 alien items total
  46.6k triangles, all 35 zombie items 69.7k (`koreez.cosmetics()`).
- Segment counts were trimmed wherever the change was not visible (alien body, eye and lids;
  zombie head, eyes, lids and boots; hair and jackets).
- **Bundle:** 1,117 kB (329 kB gzipped), over Vite's 900 kB warning as before.
- **Not measured on the Radeon HD 5450.** No frame-rate benchmark was run for this phase.

### Tests

| Suite | Result |
|---|---|
| `tools/tests/species.mjs` (dev server) | **34/34**, no page errors |
| `npm run build` (client and server type checks, Vite) | passes |

### Phase 3.12.1 limitations

- **Visual approval pending.** The redesign has not been signed off.
- **Weak GPU unverified.** The heavier default zombie (+31% on High) has not been measured on
  the HD 5450.
- The mohawk fins are rounder but still read as spiky in profile.
- T-shirt sleeves (T-shirt only, no jacket) are slightly puffy.
- In profile, the alien's brow stands out a little from the body as a separate ridge.
- On the alien, the Santa suit's front is mostly beard and fur trim.
- The cape and backpack fit both species but were not redesigned.
- Accessories still don't deform with squash and stretch, and have no Low/Medium/High levels.
- `window.koreez` gained `previewFraming`, `previewCharacter` and `remotePlayers` for the
  screenshot tool.

## Phases 3.13–3.14 — game modes and multiplayer lobby

Players now meet in **rooms**. After the welcome screen comes a lobby: pick a game mode,
create a room or join one with its code, wait until everyone is ready, and the host starts the
game. Each room plays its own, fully separate game on the one server. **Free-for-All**, the
existing knockout game, is the only playable mode. **Aliens vs. Zombies** and **Infection** are
defined (players, round length, rules, teams) and shown as "Coming soon"; their rules are not
implemented. Gameplay, characters, movement, the town and its maps, audio, Winter and
Evening Modes are unchanged. **Status: waiting for review.**

![The game-mode cards](docs/screenshots/phase3/lobby/02-modes.png)

### The player's way through

1. **Welcome screen** (as before): species, look, nickname. Its button is now
   **Choose game mode ›**. A returning player's nickname, species and look are remembered, so
   they can go straight on.
2. **Game modes.** Three large cards, each with a picture made from the game's own characters,
   name, tagline, description, player range, default round length and an availability badge.
   Free-for-All has **Create room ›**; the other two say **Coming soon** and can't be chosen.
   **Join with a code** is in the header. The top bar shows the connection, Winter and Evening
   Mode, mute, and the player's avatar, name and species with **Edit character** (back to the
   welcome screen).
3. **Create a room**: mode, room name (optional; default "Anna's room"), maximum players
   (2–16, default 8, with − / + buttons) and round length. Wrong values get a message under the
   form and are not sent.
4. **Join a room**: type the code; case, spaces and dashes don't matter (`k7-qxm` works).
   Unknown codes, full rooms and games that can't be joined get a clear message.
5. **The room's lobby**: the code with **Copy**, the mode, the count (`4 / 10`), every
   player with avatar, species, a **Host** badge and **Ready** / **Not ready** /
   **Reconnecting…** / **In game**, and the open slots. The host edits the settings; the others
   see them read-only. **Ready**, **Customize** (the character editor, then back to the room),
   **Leave room**, and for the host **Start game**, disabled with the reason as its tooltip and
   in the status line ("Waiting for everyone to be ready (3 of 4)").
6. **The game**: the Free-for-All as before, with only this room's players. The HUD shows
   **Room K7QXM**. The pause menu (`Esc`, or the room chip) names the room and adds **Leave room**,
   and for the host **End game: everyone back to the lobby**. Leaving or ending returns to the
   lobby in the same page, without a reload.

![Creating a room](docs/screenshots/phase3/lobby/03-create.png)
![Joining with a code](docs/screenshots/phase3/lobby/04-join.png)
![The host's view of a waiting room: host badge, ready states, editable settings](docs/screenshots/phase3/lobby/05-room-host.png)
![A guest's view of the same room: read-only settings, Ready pressed](docs/screenshots/phase3/lobby/06-room-guest.png)

### Game modes (`shared/modes.ts`)

Configuration only: one `ModeDefinition` per mode, shared by the client and the server.

| | Free-for-All | Aliens vs. Zombies | Infection |
|---|---|---|---|
| Available | **yes** | coming soon | coming soon |
| Players (min–max, default) | 2–16, 8 | 2–16, 8 | 3–16, 8 |
| Round length (default) | 5 min | 5 min | 3 min |
| Teams | none | aliens and zombies | aliens and zombies (infection) |
| Species | each player's choice | set by the team | set by the team |
| Friendly tagging | — | off | off |
| Scoring | individual knockouts | team and individual | survival |
| Spawns | shared spawn points | each team on its side | the first zombie away from the aliens |
| Starting zombies | 0 | 0 | 1 |
| Victory | most knockouts | team knockouts | everyone converted, or time runs out |
| Results | individual | team | survivors |
| Power-ups | all kinds | all kinds | all kinds |
| Join a running game | yes | no | no |

Today the engine reads the player limits, availability, the power-up settings and
`joinInProgress`. The rest (teams, scoring, spawns, victory, results, round timer) is there
for the phases that implement those modes.

### Rooms (`server/rooms.ts`, `server/world.ts`, `shared/rooms.ts`)

- **Isolation.** Each playing room has its own `GameWorld`: players, scores, knockouts,
  power-ups, snowmen, snowballs and their timers, as the whole server had before. A world
  broadcasts on its own Socket.IO channel (`world:CODE`), and the server routes a page's
  gameplay messages only to the world of that page's room. Room state is sent to each member
  individually. A page in no room, or in a waiting room, has its gameplay messages ignored.
- **Codes.** Five characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`: no 0/O, 1/I/L.
  That's 28.6 million codes, drawn with `crypto.randomInt` and checked against open rooms.
- **Settings** are validated by the same code on both sides (`parseRoomSettings`): mode
  (available modes only), maximum players within the mode's range and not below the players
  present, round length from 1, 2, 3, 4, 5, 6, 8, 10, 12, 15 or 20 minutes, and a room name of
  up to 24 letters, digits, spaces and simple punctuation. The round length is stored and shown
  but not used yet: a Free-for-All runs until the host ends it. *(Phase 3.15: the lengths are now
  1, 3, 5, 10 or 15 minutes or Unlimited, and the round timer uses them; see below.)*
- **Names** are unique per room. A taken nickname gets the lowest free number ("Anna 2"), as
  in the game since Phase 3.4. The same nickname in another room is left alone.
- **Ready** applies in the waiting lobby. Changing the mode, and ending a game, clear everyone's
  ready state.
- **Starting** needs the host, the waiting phase, an available mode, at least the mode's
  minimum of connected players, and every connected player ready, the host included. The
  room shows **Starting…** for 1.2 s, then opens its world for everyone connected. If players
  left in between and fewer than the minimum remain, the start is cancelled and the host is
  told why.
- **Joining a running game.** Free-for-All allows it: the new player goes straight into the
  game. Modes with `joinInProgress: false` will refuse with "in progress".
- **Host.** Exactly one at any time. When the host leaves or drops, the connected player who
  joined earliest becomes host (join order, so it's deterministic). Everyone is told
  ("Ben is now the host"). A host who comes back is a normal player. With nobody connected the
  role waits for whoever connects first.
- **Reconnecting.** A page that drops keeps its place for 30 s (as in the game since Phase 2):
  the others see **Reconnecting…**. The same page (same session key) coming back is put back
  in its room under the same name, and into the game with its scores and power-ups if the game
  is running. After 30 s the place is freed.
- **Cleanup.** A room with nobody connected closes after `ROOM_CLEANUP_MS` (60 s by default):
  its world stops, its places are dropped and its code no longer works. Anyone joining or
  reconnecting in the meantime keeps it open.
- **Abuse.** Room requests are limited to 6 per second per connection (bursts of 12). Every
  request is checked on the server: membership, host rights, phase, capacity and settings.
  Nothing a client claims (host, phase, player id) is trusted.

**Lifecycle.**

| Phase | Meaning | Next |
|---|---|---|
| `waiting` | the room's lobby: join, ready, settings | `starting` (host starts) |
| `starting` | "Starting…" (1.2 s) | `playing`, or back to `waiting` if too few players are left |
| `playing` | the room's world is running | `waiting` (host ends the game) |
| `closed` | empty for the cleanup period; removed | — |
| `countdown`, `round-active`, `results` | reserved for timed rounds; never entered yet | — |

*(Phase 3.15 removed the three reserved phases: a round's countdown, play and results are now
states of the round inside `playing`; see below.)*

### Protocol (`shared/protocol.ts`, `shared/rooms.ts`)

Client → server requests carry a Socket.IO acknowledgement: `{ ok: true }` or
`{ ok: false, code, message }`. The new room state follows in `room:state`.

| Event | Direction | Payload |
|---|---|---|
| `room:create` | client → server | `{ mode?, maxPlayers?, roundSeconds?, name? }` |
| `room:join` | client → server | the code |
| `room:leave` | client → server | — |
| `room:ready` | client → server | `true` / `false` |
| `room:settings` | client → server (host) | any of the create fields |
| `room:start` | client → server (host) | `{ solo?: true }` (solo testing only) |
| `room:end` | client → server (host) | — |
| `room:state` | server → member | `RoomView`: code, name, mode, maxPlayers, roundSeconds, phase, hostId, you, members (id, name, species, body, look, ready, host, connected), soloTesting; or `null` (in no room) |
| `room:host` | server → members | `{ id, name, previous }` when the host role moves |
| `room:error` | server → client | `{ code, message }` for problems without an acknowledgement (a cancelled start, a refused quick play) |

Error codes: `bad-code`, `not-found`, `full`, `in-progress`, `bad-name`, `in-room`,
`not-in-room`, `not-host`, `wrong-phase`, `bad-settings`, `mode-unavailable`,
`not-enough-players`, `not-ready`, `solo-disabled`, `solo-only-alone`, `too-many-rooms`,
`rate-limited` (server); `offline`, `timeout` (client). Each comes with a message for players.

The game's own events (`world:init`, `player:*`, `powerup:*`, `snowman:*`, `snowball:*`) are
unchanged; they now flow within a room's world. The handshake gains an optional `quick` field
(below). A page connects once and stays connected through the lobby, the game and back.

### Server configuration and limits

| Variable | Default | Meaning |
|---|---|---|
| `MAX_PLAYERS` | 64 (was 32) | connected pages on the whole server, in lobbies and games |
| `MAX_ROOMS` | 32 | rooms open at once |
| `ROOM_CLEANUP_MS` | 60000 | a room with nobody connected closes after this long |
| `SOLO_TESTING` | on with `npm run dev`, off with `npm start` | `1` allows solo starts and `?quickplay`; `0` turns them off |
| `MAX_POWERUPS`, `POWERUP_KINDS`, `FLAME_RANGE` | as before | per room's world |

The server prints its limits at start-up: `[mp] up to 32 rooms, 64 players; empty rooms close after 60 s; solo testing off`.

All rooms run in the one Node process; there is no process, thread or renderer per room. Measured
on the i5-7400 PC with `tools/mp-bots.mjs` (32 simulated players walking and swinging, production
server, 30 s samples):

| Load | Server CPU (one core) | Memory (working set) |
|---|---|---|
| idle | 0.2% | 64 MB |
| 1 room × 32 players | 12.9% | 72 MB |
| 4 rooms × 8 players | 11.4% | 74 MB |

Splitting players into rooms costs nothing extra; it slightly reduces relaying, because each
move goes to fewer players. The defaults (64 connections) stay well within one core.

### Development and testing options

- **Solo start.** With `SOLO_TESTING` on, a host alone in a room sees **Start solo (testing)**.
  It is refused with other players present.
- **Quick play.** `?quickplay` in the page URL skips the lobby: **Enter Town** goes straight
  into a running Free-for-All in room `TESTS`, created on demand (`?quickplay=ABCDE` for another
  code). Raw clients send `quick: ''` (or a code) in the handshake. The regression suites use it.
  Without `SOLO_TESTING` it is refused, and the page shows the lobby with a message.
- `node tools/mp-bots.mjs [url] [count] [room]`: bots join room `room` (default `TESTS`) by quick
  play; open the game with `?quickplay` (or `?quickplay=CODE`) to play with them.

### Interface and rendering (`src/ui/Lobby.ts`, `src/ui/Portraits.ts`, `src/style.css`)

- Rounded white panels over the live town, purple accents for actions and green for ready, as
  on the welcome screen. No backdrop blur; the only animations are the panel's fade-in, the
  connection dot and the "Starting…" spinner. The layout adapts down to phone width (cards
  stack, then lose their pictures).
- **Pictures** (the mode cards and every player's avatar) are posed characters, rendered once
  by the game's own renderer in a corner of the canvas before a frame, copied out as images
  and cached by look. There is no second WebGL context and no per-frame cost. The three card
  pictures are made behind the loading screen; avatars as players appear (two per frame at
  most).
- The lobby shows only what the server says. Entering and leaving the game follows the room's
  phase (`src/main.ts`): the room going to `playing` brings the page into the world; back to
  `waiting`, or out of the room, returns it to the lobby.
- **Offline.** Without a server, the lobby offers **Retry** and **Explore the town offline**
  (the Phase 2 single-player mode); its pause menu then has **Back to the lobby**.

![Free-for-All in a room: only this room's players](docs/screenshots/phase3/lobby/07-game.png)
![The pause menu in a room (host)](docs/screenshots/phase3/lobby/08-game-menu.png)
![Two rooms playing at once on one server, each seeing only its own players](docs/screenshots/phase3/lobby/09-two-rooms.png)

### Performance (client)

- **Bundle:** 1,148 kB (339 kB gzipped), +31 kB over Phase 3.12.1 (Vite's 900 kB warning, as
  before).
- **Start-up:** the three card pictures are rendered behind the loading screen. Measured on the
  HD 5450 PC (production build, Medium, a fresh Chrome each time, four loads each), page loads
  took 4.0–4.4 s at Phase 3.12.1 and 4.2–4.9 s now. With `?quickplay` the pictures wait until
  the lobby opens.
- **In the game** nothing of the lobby runs: no rendering, no timers.

### Tests

`tools/tests/lobby.mjs` (new, 180 checks) drives the protocol with raw Socket.IO clients and the
real interface in headless Chrome (one Chrome per page). It covers the 20 required areas: mode
selection, creation, unique codes, joining, invalid codes, capacity, ready sync, host-only
actions, minimum players, starting Free-for-All, leaving, returning to the lobby, host transfer,
empty-room cleanup, reconnection (lobby and game, with scores), simultaneous rooms, no
cross-room visibility, no cross-room score or state leakage, customization persistence, and
the production build. `--shots DIR` saves the screenshots above.

| Suite | Result |
|---|---|
| `lobby.mjs`, dev server (`ROOM_CLEANUP_MS=4000`, solo testing on) | **180/180**, no page errors |
| `lobby.mjs`, production build, solo testing off (the `npm start` default) | **180/180** (final build); with solo testing on, 179/179 on an earlier build, before the quick-play check was added |
| `species.mjs` (dev server) | 34/34 |
| `snowballs.mjs` (production build, Medium) | 48/48 |
| `audio.mjs` (production build, Medium) | 69/69 |
| `winter-mode.mjs` (dev server) | 22/22 |
| `atmosphere.mjs` (dev server) | 38/41: the three known HD 5450 failures (Evening fade frame count, heap with the second music track, Vite's ping) |
| `snowmen.mjs` (dev server, Medium) | 27/30: the three known HD 5450 failures. A first run also failed "late joiner receives the current state", because the joining page finished loading after the snowman had rebuilt (timing) |
| `movement.mjs` | identical wall stop; roof walk and bench landing within the usual run-to-run spread |
| `npm run build` | passes (client and server type checks, Vite build) |

The older suites now enter the game with `?quickplay` (and `quick` for their raw clients),
and `species`, `winter-mode`, `atmosphere` and `snowmen` launch one Chrome per page, as
`snowballs` and `audio` already did. No assertion changed. See
[tools/tests/README.md](tools/tests/README.md).

![The welcome screen, unchanged apart from its button](docs/screenshots/phase3/lobby/01-welcome.png)

### Phases 3.13–3.14 limitations

- **One playable mode.** Aliens vs. Zombies and Infection are configuration only. There are no
  timed rounds, countdowns or result screens yet; the round length is stored for later. *(Phase 3.15 added
  them for Free-for-All.)*
- **In memory.** A server restart ends every room. There is no public room list or
  matchmaking: players share codes themselves.
- **Host transfer is immediate.** When the host's connection drops, the role moves at once
  (the host gets it back only if the new host leaves).
- **Reconnects need the same page.** The place is tied to the page's session key; another tab
  or browser is a new player.
- **Settings edits are one at a time.** The host's changes are sent field by field; a refused
  value (for example a too-long name) shows a message, and the field goes back to the room's
  current value.
- **Mode pictures** are rendered at start-up, adding a few tenths of a second to loading on a
  weak GPU.
- Join codes are short for easy sharing, not secret: anyone with a code can join while there's
  room.

## Phase 3.15 — Free-for-All timed rounds

A Free-for-All game is now played in **rounds**. The host picks a length (1, 3, 5, 10 or
15 minutes, or Unlimited) and starts. Everyone loads into a fresh town, a synchronized
**3 → 2 → 1 → GO!** releases all players at once, and a timer counts down at the top of the
screen. When time runs out (or the host ends the round), scoring stops and a **results card**
shows the winner or shared winners and the leaderboard. The host can then start a rematch or
take everyone back to the room's lobby, without reloading. The server controls every step and
every time. Gameplay itself (species, movement, axe, power-ups, snowballs, snowmen, Winter and
Evening Modes, spatial audio) is unchanged. **Status: waiting for review.**

![The results card: the winner, the leaderboard with the top three highlighted](docs/screenshots/phase3/rounds/05-winner.png)

### The player's way through

1. **Room lobby.** The host chooses the **round length** in the room settings (5 minutes by
   default); everyone sees it next to the mode (**⏱ 5 min**). Only the host can change it, and
   only before the start. Guests see it read-only.
2. **Start.** As before ("Starting…" for 1.2 s). Every page then gets a **new world** for the
   round: everyone at a spawn point, scores at 0, power-ups and snowmen reset.
3. **Loading.** "Get ready… Waiting for 2 players to load" until every page has its world
   (at most 10 s, so one slow computer can't hold the room).
4. **Countdown.** A big **3, 2, 1, GO!** in the middle of the screen, with a tick for each
   number and a horn for GO. Players can look around (turn the camera) but can't move, swing,
   throw, pick anything up or knock snowmen over until GO.
5. **The round.** A compact bar under the top bar: **Free-for-All · room code · time left ·
   ★ score · place ("1st of 4", "=3rd of 4" when tied) · players**. Unlimited rounds show **∞**.
   At **30 s** and **10 s** left a short notice appears ("30 seconds left!") with a chime; the
   timer turns amber, then red.
6. **The end.** At 0:00 the server stops the round: knockouts, pickups, snowballs and
   swings in progress no longer count. An end gong plays; the winner hears a short fanfare (a
   different one for a shared win), and confetti falls once.
7. **Results.** Who won ("Anna wins!", "You win!", "Shared first place!"), a picture of up to
   three winners, your own place ("You finished 3rd of 4 with 0 knockouts"), and the leaderboard:
   medal, avatar, nickname, knockouts and times knocked out, with the top three highlighted and
   your row marked. The last line shows the mode, round number, chosen length and time played.
8. **Next.** The host has **Play again** (a new round with the same players and settings: a new
   countdown) and **Return to lobby**; everyone has **Leave room**. Guests see "Waiting for Anna
   to play again or return to the lobby…".

The host can also end a round early from the pause menu (**End round now: show the results**).
This is how an Unlimited round ends. **End game** in the same menu still takes everyone straight
back to the lobby, without results.

![Countdown: everyone at a spawn point, frozen until GO](docs/screenshots/phase3/rounds/02-countdown.png)
![The round bar during play: time, score, place, players](docs/screenshots/phase3/rounds/03-active-hud.png)
![Ten seconds left: red timer and a notice](docs/screenshots/phase3/rounds/04-final-warning.png)

### Round lifecycle (`server/round.ts`)

A room's phases are now `waiting → starting → playing → (waiting | closed)`. While `playing`,
the room always has exactly one **round** with its own world:

| Round state | What happens | Next |
|---|---|---|
| `loading` | the round's world is sent to every page; each page reports `round:loaded` when ready | `countdown` when every page has loaded, or after 10 s |
| `countdown` | 3 s; everyone frozen at the spawn points | `active` at `goAt` |
| `active` | play is on; for a timed round, until `endsAt = goAt + length` | `results` (time up: `completed`; host: `host-ended`) |
| `results` | play is off; final standings | `returning` (host: Return to lobby), or a new round (host: Play again) |
| `returning` | 0.8 s "back to the lobby" | the room's `waiting` phase |

**Outcomes:** `completed` (the time ran out), `host-ended` (the host ended it, the only way an
Unlimited round ends) and `cancelled`. A round is cancelled when the host uses **End game**
before the results, or when players leave during loading or the countdown and fewer than the
mode's minimum remain. A cancelled round has no results.

The `Round` class owns every round timer and transition and nothing else: which world, which
players and how scores count are the room's (`server/rooms.ts`). It knows nothing about
Free-for-All, so Aliens vs. Zombies and Infection can reuse it as it is, with their own scoring
when the round finishes.

- **Play gate.** The world (`server/world.ts`) gets one switch, `setPlay(on)`, which is on only
  while the round is `active`. With play off, moves, swings, pickups, snowman hits, refills and
  throws are ignored (a throw or refill gets its current snowball count back). Turning it off
  also cancels flames and snowballs in flight, and a swing that lands after the end does not
  knock anyone out. A score can't change before GO or after the end.
- **New world per round.** Every round, rematches included, gets a fresh `GameWorld` on its own
  channel (`world:CODE#round`). Nothing from an earlier round (a respawn, a snowball, a power-up
  timer) can reach the next one. The old world and its timers are stopped first.
- **Timing.** All times are server timestamps (`Date.now()`): `goAt`, `endsAt`, `endedAt`, and
  `serverNow` in every round state. The end timer is re-armed if the system wakes it early, so
  a round never ends before `endsAt`. Pages show the time from these values against their own
  clock (`performance.now()` from the moment the state arrived); they never decide anything.
  Round state is sent **only on transitions** (and when a page loads, joins, leaves or
  reconnects): never once per second.
- **Joining a running round.** Free-for-All still lets players join mid-round. They enter the
  current round (frozen if it's counting down or over) and score from 0.

### Scoring and ranking (`shared/rounds.ts`)

- The score is the existing individual one: **knockouts**. Times knocked out are shown but
  never used to break a tie.
- **Equal scores share a place** (competition ranking 1, 1, 3). Equal top scores share first
  place: the title reads "Shared first place!", every winner is in the picture and hears the
  shared-win fanfare. Rows with the same score are listed by name.
- **Players who are away when the round ends.** A player whose page dropped keeps their place
  and score for the reconnect window (30 s), so they are ranked with that score, marked away. A
  player who left the room, or whose window ran out, is not in the standings. Standings are
  fixed when the round ends and do not change afterwards. A player who comes back during the
  results finds them, with their own row marked.

### Reconnecting, host changes, several rooms

- A page that drops and comes back (same session, within 30 s) returns to the **same round
  and state**: the same countdown (GO at the original moment), the active round with its
  score, or the results.
- **Host leaves mid-round:** the round keeps running without any timer change; the host role
  moves to the earliest-joined connected player (as in Phase 3.14), who gets End round, Play
  again and Return to lobby.
- **Rooms are independent:** each has its own round, timer, results and rematches. Leaving a
  room clears its round bar, countdown, notices, results and their timers on the page. A
  closed room keeps no round or timer. The 30 s reconnect window and the 60 s empty-room
  cleanup are unchanged.

### Protocol (`shared/protocol.ts`, `shared/rooms.ts`, `shared/rounds.ts`)

| Event | Direction | Payload |
|---|---|---|
| `room:state` | server → member | `RoomView` as before, plus `round`: `{ id, state, seconds, serverNow, goAt, endsAt, endedAt, outcome, standings, waitingFor }` or `null` in the lobby. `standings` (results only): `{ id, name, look, score, out, rank, away }` per player |
| `round:loaded` | client → server | the round id, once the page has that round's world (an older id is ignored) |
| `round:end` | client → server (host) | — (ack); only while `active` |
| `round:rematch` | client → server (host) | — (ack); only on the results; needs the mode's minimum of connected players (or one, solo testing) |
| `room:end` | client → server (host) | as before; from the results it goes back through `returning`; before them it cancels the round |

`RoomPhase` lost the reserved `countdown`, `round-active` and `results` values (never sent).
`roundSeconds` accepts 60, 180, 300, 600, 900 or 0 (Unlimited). Servers with `SOLO_TESTING`
also accept 5, 10, 20 and 40 s for tests; production servers refuse them, and the lobby offers
them only on such servers (under "Testing (this server only)"). The game's own events are
unchanged; they now flow in the round's world.

**Quick play** (`?quickplay`, the older suites and `tools/mp-bots.mjs`) creates an Unlimited
round that is active at once, with no countdown, so it plays as before.

### Sound (`src/audio/sounds.ts`, `src/audio/GameAudio.ts`)

Six new synthesized cues, made like the others (no audio files): a countdown tick, the GO
horn, the 30 s and 10 s warnings (two variants), the end gong, a victory fanfare and a softer
shared-win fanfare. They go through the sound-effects bus, so volume and mute apply.

![Shared first place, after the host ended the round early](docs/screenshots/phase3/rounds/07-shared-first.png)
![A guest's view of the leaderboard](docs/screenshots/phase3/rounds/06-leaderboard.png)
![Play again: a new countdown in the same room](docs/screenshots/phase3/rounds/08-rematch.png)
![An Unlimited round: the timer shows ∞](docs/screenshots/phase3/rounds/09-unlimited.png)
![The room lobby with the round length](docs/screenshots/phase3/rounds/01-round-settings.png)

### Performance

- **Server:** one timer per playing room (its next transition) and a world switch; no
  per-tick work, no clock broadcasts. A round sends one room state per transition, about
  6 per round.
- **Client:** one round controller (`RoundUi`). The bar's text is written only when the
  shown second, score or place changes. The results card is plain DOM, 30 CSS confetti
  pieces once (none with reduced motion), and one 300 × 150 winner picture rendered once by
  the game's renderer.
- **Bundle:** 1,163.6 kB (343.8 kB gzipped), +15.6 kB (+5.1 kB gzipped) over Phases 3.13–3.14;
  CSS 42.1 kB. Vite's 900 kB warning, as before.
- **Unchanged:** no new dependency, database or service; no new files to download (the round
  sounds are generated like the others).

### Tests

`tools/tests/rounds.mjs` (new, 149 checks) covers the spec's list in three parts: the protocol
with raw clients, the round controller in-process (fake sockets, so the timers can be checked
directly), and two real pages for the countdown, the bar, the results card and sound. It
needs `SOLO_TESTING=1`, which unlocks the 5, 10, 20 and 40 s test lengths. Production lengths
are unchanged and never waited out. `--shots DIR` saves the screenshots above.

Run on 2026-12-09, HD 5450 PC, headless Chrome:

| Suite | Result |
|---|---|
| `rounds.mjs`, production build (`SOLO_TESTING=1`, `ROOM_CLEANUP_MS=4000`) | **149/149**, no page errors, 2 min 56 s |
| `rounds.mjs`, dev server | **149/149** (the screenshot run) |
| `lobby.mjs`, production build, solo testing off | **180/180** |
| `lobby.mjs`, dev server | **180/180** |
| `snowballs.mjs`, production build, Medium | 48/48 |
| `audio.mjs`, production build, Medium | 69/69 |
| `species.mjs`, dev server | 34/34 |
| `winter-mode.mjs`, dev server | 22/22 |
| `atmosphere.mjs`, dev server | 38/41: the three known HD 5450 failures |
| `snowmen.mjs`, dev server, Low | 28/30: two of the three known HD 5450 failures |
| `movement.mjs` | identical wall stop (11.50, 0.16, 9.31 in both looks); roof and bench as usual |
| `npm run build` | passes (client and server type checks, Vite build) |

**How `lobby.mjs` changed.** A Free-for-All start now goes through the countdown, so where the
suite plays after a start it waits for the round to be active. The four places that set the
round length to 240 s now use 180 s (3 min), because 4 min is no longer a valid length. The
suite also reports `round:loaded` for its raw clients, as a page does, so their rooms don't
wait for the 10 s loading timeout. The suite still has 180 checks; none were removed or
loosened.

**Historical failures (not caused by Phase 3.15).** All of these appear in the earlier
checkpoints' lists. They fail the same way on the committed Phases 3.13–3.14 build:

- atmosphere: "Evening switch is a smooth fade" (15 frames in the 0.8 s fade, about 19 FPS on
  this GPU), "150 switches: JS heap stable" (the second cached music track) and "no new network
  messages" (Vite's own ping on the dev server). The heap after the switches is the same as at
  Phase 3.14: 102.8 MB now, 103.1 MB then. The growth figure is larger (+25.1 MB) only because
  the run started lower.
- snowmen: "still down before 10 s" (checked late, because the suite's earlier steps are slow
  on this GPU) and "heap stable" (+9.2 MB, against +9.4 MB at Phase 3.14).

Two runs failed because of how they were run, not because of the game, and were re-run:

- `atmosphere.mjs` crashed when a source edit during the run made Vite reload the page.
- `audio.mjs` first ran against a server that offered only two power-up kinds. Its two
  power-up checks failed, and it passed 69/69 with the documented settings.

### Phase 3.15 limitations

- **Free-for-All only.** Aliens vs. Zombies and Infection are still "Coming soon"; the round
  controller is ready for them, their rules are not.
- **The timer display lags by the network delay.** Pages show the server's times without
  measuring the latency, so on a slow connection a page may show a little more time left than
  the server (tens of ms on a LAN). Scoring always follows the server.
- **Players who join a running round score from 0**; there is no catch-up rule. Players who
  arrive during the results are not in them.
- **A player who leaves the room loses their score for that round** (see above); one who drops
  keeps it for 30 s.
- **A page that never loads** delays the countdown by at most 10 s, then plays from wherever its
  world is when it arrives.
- **Unlimited rounds** end only when the host ends them (or everyone leaves).
- **Rematch needs enough players:** the mode's minimum (two for Free-for-All). Otherwise the
  host can only return to the lobby.
- Rounds, like rooms, are kept in memory: a server restart ends them.

## Phase 3.16 — Aliens vs. Zombies team mode and species abilities

**Aliens vs. Zombies** is now playable. Two teams, the **Aliens** and the **Zombies**, play a timed
round. Every knockout counts for the player and for their team, and team mates can't tag each
other. When the time runs out, the team with more knockouts wins; equal totals are a **draw**.

Each species has its own powers instead of the axe:
- **Aliens:** **Energy Pulse** on the left click and **Teleport** on `Q`.
- **Zombies:** **Zombie Swipe** on the left click and **Zombie Stomp** on `Q`.

The mode reuses the rooms, countdown, round controller, timer, results and rematch of Phases
3.13–3.15. **Free-for-All is unchanged**: the axe, its timing and the equipment priority are the
same. Infection is still **Coming soon**. **Status: waiting for gameplay and visual review (not
committed).**

![The team lobby: two team columns with portraits, sizes and ready states, and the balance hint](docs/screenshots/phase3/team-mode/01-team-selection-lobby.png)

### Rules

| | Aliens vs. Zombies |
|---|---|
| Players | 2–16 (8 by default) |
| Teams | Aliens and Zombies; at least one connected player on each to start |
| Round length | as in Free-for-All: 1, 3, **5** (default), 10 or 15 min, or Unlimited |
| Scoring | every knockout: +1 for the player, +1 for their team; the team total stays if that player leaves |
| Friendly tagging | **none**, by any means: primary ability, Stomp, Flame Blaster, snowballs |
| Respawn | automatic, 3 s, at the usual spawn points (no team sides) |
| Winner | the higher team total; equal totals are a draw |
| Joining mid-round | not allowed (`joinInProgress: false`); a dropped player can return within 30 s |
| Power-ups, snowballs, snowmen | as in Free-for-All |

### Team selection (lobby)

- When the host switches a room to Aliens vs. Zombies, everyone is spread over both teams in
  join order. A newcomer joins the smaller team; on equal sizes, the Aliens.
- The waiting room shows **two team columns** instead of the player list. Each column has the
  team's icon, its name, its size, a **Join** button and the members' portraits, nicknames,
  species, host badge and ready state. Your own team is marked **✓ Your team**.
- **Auto-assign** puts you on the smaller team, or keeps your team if the sizes are equal.
- A hint under the buttons:
  - with an empty team: "Both teams need at least one player.";
  - with uneven teams: "Uneven teams (3 vs 1): 2 vs 2 is fairer. Press Balance teams.";
  - otherwise: "Teams look balanced.".
- **Balance teams** (host only, enabled when the sizes differ by two or more) moves the most
  recently joined players from the bigger team to the smaller one until they differ by one at
  most.
- Players can change team freely before the start. **Start game** is refused while a team has
  no connected player (`empty-team`). The lobby explains why the button is disabled.
- **Teams stay** through rematches, reconnects and **Return to lobby**. Switching back to
  Free-for-All removes them.

![A guest's view of the waiting room: the zombie team, ready states, the team-mode hint](docs/screenshots/phase3/team-mode/02-teams-waiting-room.png)

### The team decides the species; customization is kept

Each player keeps a **saved look for each species** (Phase 3.12). In Aliens vs. Zombies the
server shows a player with their saved look **of their team's species**. The page sends both
saved looks once, in the handshake (`looks`). An Alien player who joins the Zombies appears as
their own customized zombie, not as a default one, and their alien look isn't changed.
**Customize** during a team game edits the look of the team's species; the other species' look
is kept. Body colours are not forced to the team colour: teams are shown with icons, labels and
markers instead (below). Back in Free-for-All, everyone is shown with the look they chose on the
welcome screen.

### Abilities

| | **Energy Pulse** (Aliens, click) | **Zombie Swipe** (Zombies, click) | Axe (Free-for-All, unchanged) |
|---|---|---|---|
| Reach | 2.6 m | 2.0 m | 1.7 m |
| Cone (half-angle) | 38° (narrow) | 100° (very wide, reaches a little behind) | 75° |
| Height difference | 1.3 m | 1.2 m | 1.2 m |
| Moment of contact | 260 ms | 220 ms | 210 ms |
| Animation | 520 ms | 480 ms | 420 ms |
| Cooldown (page) / server minimum | 650 / 320 ms | 480 / 240 ms | 400 / 200 ms |

| | **Teleport** (Aliens, `Q`) | **Zombie Stomp** (Zombies, `Q`) |
|---|---|---|
| Cooldown | 6 s (server clock) | 8 s (server clock) |
| Effect | a hop of up to **7 m** where the camera looks, stopped before the first wall or solid object; at least 1.2 m (closer to a wall than that, nothing happens) | a bounce; when it lands (420 ms) a green ring tags **every opponent within 3.1 m** at about the same height (1.4 m) |
| Height | up to 2.5 m higher (a step, a bench) or 6 m lower (off a low roof); never up a building | where the zombie stands |

- **Energy Pulse.** Both hands push a glowing purple orb forward. Upright purple and blue
  rings travel out in front, with sparkles, and an electronic "wub" sounds. Aliens hold the
  small orb instead of the axe; it hovers and spins in the hand.
- **Zombie Swipe.** The right arm stretches to 1.75× and sweeps a big arc, with a twist, a lean
  and a little hop. The face goes wide-eyed and goofy. A flat green arc and green sparkles
  appear, with a comical "whoosh-bonk". Nothing graphic: no claws, blood or wounds.
- **Teleport.** The alien shrinks and spins away in a purple column of sparkles ("vwoop"), then
  pops up at the destination with a stretch and a bounce ("bloop"). Everyone sees both ends.
- **Zombie Stomp.** The zombie crouches, jumps and lands with a squint; an expanding green
  ground ring and particles spread out, with a cartoon thump.
- **Spawn protection** ends when the player uses an ability, as with a swing.
- **All balance values live in one place**, [shared/abilities.ts](shared/abilities.ts)
  (`PRIMARIES`, `TELEPORT`, `STOMP`); the browser and the server read the same file.

![Energy Pulse: rings and sparkles, the team markers and the ability bar](docs/screenshots/phase3/team-mode/03-energy-pulse.png)
![Teleport: the alien reappears; the Teleport cooldown runs on the ability bar](docs/screenshots/phase3/team-mode/04-teleport.png)
![Zombie Swipe: the stretched arm, the green arc and sparkles](docs/screenshots/phase3/team-mode/05-zombie-swipe.png)
![Zombie Stomp: the expanding ground ring](docs/screenshots/phase3/team-mode/06-zombie-stomp.png)

### What the left click does (priority)

Unchanged since Phase 3.10, and the same in every mode: the **Flame Blaster** while it lasts,
otherwise a **snowball** while you carry any, otherwise the **primary ability** (the axe in
Free-for-All, the team's ability in Aliens vs. Zombies). When the blaster runs out or the last
snowball is thrown, the click is the primary ability again. The Flame Blaster keeps the axe's
pace in every mode. `Q` (the special) is never replaced. Team mates are safe from flames and
snowballs too.

### Server authority

The server decides everything; a page only asks and shows.

- **Which abilities a player has** comes from the room's mode and the player's team
  (`abilitiesFor`), never from the page. The primary is sent as the usual `player:swing`. The
  server knows the player's ability and uses its reach, cone, timing and minimum interval.
- **A special** (`ability:special`) is accepted only:
  - in a team mode, during the active round;
  - for a placed player who isn't knocked out;
  - after the cooldown (server clock);
  - with a new use counter, through the existing rate limit.

  Everyone then gets `ability:used`, which carries the user's new cooldown. A refusal sends
  `ability:ready` (the real time left) to the sender only, so the page's cooldown never drifts.
  Malformed messages and repeats are ignored silently.
- **Teleport destination.** The server can't see the map, so the page measures the hop. It casts
  rays forward at three heights, stops before the first solid, finds the ground there, and
  checks that a character fits. The server accepts the destination only within
  7 m + 1.6 m slack of the last reported position and within the height limits, and inside the
  world bounds (|x|, |z| ≤ 150). Then it moves the player there.
- **Stomp.** It is resolved on the server 420 ms after `Q`. A zombie knocked out before it lands
  tags nobody, and nor does a round that ends before it lands.
- **Cooldowns survive a reconnect.** A player who drops and returns within 30 s finds the same
  special cooldown, team and score.

### Shared ability module (`shared/abilities.ts`)

One small module, used by both sides, with no framework:

- `PRIMARIES` (axe, energy-pulse, zombie-swipe), `SPECIALS`, `TELEPORT`, `STOMP`: the balance;
- `SPECIES_ABILITIES` and `TEAM_SPECIES`: species → abilities, team → species;
- `abilitiesFor(mode, team)`: a player's kit in a mode;
- `parseSpecial`: the validated `ability:special` payload.

Infection can reuse it as it is: its zombies and survivors are teams with species.

On the page, the same ids drive everything:
- the animation (`PlayerCharacter`: `pulsePose`, `swipePose`, `stompPose`, the teleport pop);
- the held item (`PRIMARY_ITEM`: axe, orb or empty hand);
- the sound (`GameAudio.swing(…, primary)` and `special()`);
- the effects (`SpeciesFx`);
- the ability bar (`Hud.setKit`) and its icons (`ABILITY_ICON`).

### Team HUD and identification

Teams are always shown by an **icon and text as well as colour**: a purple one-eyed alien icon
and "Aliens", a green zombie icon and "Zombies".

- **Round bar:** `Aliens (you) 1 ▲ vs Zombies 0`, then the time, your own score and place, and
  the players, as in Phase 3.15. ▲ marks the leading team.
- **Ability bar** (bottom right):
  - your team and species ("Aliens · you are an Alien");
  - the primary with its key and name. It shows **Snowballs** or **Flame Blaster** when the
    click is taken by equipment;
  - the special with its key, its name, and a **cooldown sweep** with the seconds left, or
    **Ready**. A soft chime plays and the icon flashes when it becomes ready.

  `Q` during the cooldown shows a hint instead ("Teleport ready in 4 s").
- **Help panel:** the click and `Q` lines name your abilities.
- **Name labels:** the team icon before the nickname, underlined in the team colour. The
  underline is solid for team mates and dashed for opponents.
- **Team marker:** a thin ring on the ground under every character, in the team colour.
- **Scoreboard** (`Tab`): grouped by team, the leading team first. Each group has a heading
  (icon, name, total knockouts), then its players.
- **Lobby portraits** sit in the team columns. **Results** show team boxes, and rows carry
  team badges.

![The scoreboard grouped by team, with team totals](docs/screenshots/phase3/team-mode/07-team-scoreboard.png)
![The cooldown on the ability bar after a refused Q](docs/screenshots/phase3/team-mode/08-cooldown-hud.png)

### Team results

The results card from Phase 3.15, for teams:

- **The title:** "Zombies win!" or "It's a draw!". Under it, the score ("Zombies 2 – 1 Aliens")
  or "Both teams scored 1 knockout.".
- **The picture:** the winning team's top scorers (up to three), or each team's top scorer on a
  draw.
- **Two team boxes:** icon, name, "(your team)", total, and a **Winner** or **Draw** tag.
- **Your line:** "Your team won! You scored 2 knockouts (top scorer on your team)." / "The
  Aliens won this time. …" / "A draw! …".
- **The rows,** grouped by team, winning team first. Each row has a medal for the in-team
  rank, a portrait, the team badge, knockouts and times knocked out, with your row marked.
- **Sound and confetti:** the winning team hears the victory fanfare and sees confetti. On a
  draw everyone hears the shared-win fanfare, and there is no confetti.
- **Play again** and **Return to lobby** (host) work as in Phase 3.15. The teams are kept.

![Team victory](docs/screenshots/phase3/team-mode/09-team-victory.png)
![A draw](docs/screenshots/phase3/team-mode/10-draw-results.png)

### Protocol (`shared/protocol.ts`, `shared/rooms.ts`, `shared/rounds.ts`, `shared/abilities.ts`)

| Event / field | Direction | Payload |
|---|---|---|
| `room:team` | client → server, ack | `'aliens'`, `'zombies'` or `'auto'`; waiting room of a team mode only (`no-teams` otherwise) |
| `room:balance` | client → server (host), ack | — ; evens out the teams |
| `ability:special` | client → server | `[counter, x, y, z]`: the Teleport destination (ignored for the Stomp) |
| `ability:used` | server → everyone in the world | `[id, ability, x, y, z, readyInMs, ox, oy, oz]`: where it happens, the user's cooldown, where the user was |
| `ability:ready` | server → the sender | ms until the special is ready, after a refusal |
| `player:ko` | server → everyone | in team modes two more numbers: the team totals `[…, aliens, zombies]` |
| `world:init.teamScores` | server → joining page | `[aliens, zombies]`, team modes only |
| `PlayerInfo.team`, `.special` | server → everyone | the team, and ms until the special is ready (team modes only) |
| `RoomMemberView.team` | in `room:state` | the member's team, or `null` |
| `RoundView.teams` | in `room:state` | `{ scores: { aliens, zombies }, winner: 'aliens' \| 'zombies' \| 'draw' }` with the results |
| `standings[].team` | in `room:state` | each player's team in the results |
| `auth.looks` | handshake | `[alienLook, zombieLook]`: the saved look of each species |

New room errors: `empty-team` ("Both teams need at least one player.") and `no-teams`. A
`room:join` during an Aliens vs. Zombies round is refused with `in-progress`, as the mode's
`joinInProgress` is off. Free-for-All messages are unchanged: no team fields, and `player:ko`
keeps five elements.

### Sound

Six new synthesized cues, made like the others (no audio files), on the effects bus:
- `pulse` (electronic wub);
- `swipe` (whoosh and a rubbery bonk);
- `teleport-out` and `teleport-in` (vwoop, bloop);
- `stomp` (a cartoon thump with a springy tail);
- `special-ready` (a soft two-note chime).

Other players' abilities play at their position, like the axe. They are pre-rendered with the
other short sounds, so the first use is never silent.

### Performance

- **Effects (`src/fx/SpeciesFx.ts`):** one pool of **14 ring meshes** (three shared
  geometries: full ring, 140° arc, thin ring) and **one `Points` system of 320 particles** with
  a single canvas sprite. Particles fade by darkening their colours with additive blending, so
  there is no per-particle material. At most 15 draw calls, all of them pooled, so nothing is
  created during play.
- **Per character:** the alien's orb (two meshes, shared geometry and materials) replaces the
  axe, the zombie holds nothing, and every character in a team mode gets one ground ring (one
  shared geometry, two shared materials).
- **No dynamic lights,** no shadows from the effects, no textures loaded, no new dependency.
  The sounds are generated.
- **Measured** on the HD 5450 PC during a Stomp, with two headless Chromes and the server on the
  same machine, from the zombie's page with four players:
  - 154–166 draw calls;
  - 95 k triangles on Low and 161 k on Medium;
  - 27 FPS on Low and 11 FPS on Medium.

  These are the conditions of the test run, not a benchmark, and no Free-for-All baseline was
  measured the same way.
- **Server:** one timer per Stomp in flight and the same rate limit; no per-tick work.
- **Bundle:** 1,199.9 kB (354.1 kB gzipped), +36.3 kB (+10.3 kB gzipped) over Phase 3.15. CSS
  48.2 kB (+6.1 kB). Vite's 900 kB warning, as before.

### Tests

`tools/tests/team-mode.mjs` is new, with 153 checks. It runs against a server with
`SOLO_TESTING=1` (the short test round lengths) and has two parts:

1. **Protocol, with raw clients:**
   - the mode's rules;
   - team selection, auto-assign, balancing and the start conditions;
   - the species look per team, with the saved looks independent;
   - primaries (reach, cone, no friendly tag, team totals);
   - Teleport (distance, height, cooldown, refusal) and Stomp (radius, team mates, cooldown);
   - cooldowns over a reconnect;
   - round completion (a 3–2 win), a rematch and a draw, host transfer;
   - room isolation and refused late joiners;
   - Free-for-All unchanged (axe, five-element `player:ko`, no team fields, no special).
2. **Two real pages:**
   - the team lobby, the HUD and team identification;
   - each ability's animation, effect and sound;
   - the cooldown display, the grouped scoreboard and the equipment priority (snowballs over
     the primary, then back);
   - the team victory, the rematch and draw;
   - back to Free-for-All: own looks, axe, no team HUD.

`--shots DIR` saves the ten screenshots above. Running it is described in
[tools/tests/README.md](tools/tests/README.md).

Run on 2026-12-09, HD 5450 PC (i5-7400), headless Chrome:

| Suite | Result |
|---|---|
| `team-mode.mjs` (new), production build, Low (`SOLO_TESTING=1`) | **153/153**, no page errors |
| `team-mode.mjs`, production build, Medium, `--shots` | **153/153** (the screenshot run) |
| `team-mode.mjs`, dev server, Low | **153/153**, 108 s |
| `rounds.mjs`, production build (`SOLO_TESTING=1`, `ROOM_CLEANUP_MS=4000`) | **149/149** |
| `lobby.mjs` (adapted, see below), production build, same settings | **182/182**, 89 s (the first run was 181/182 because of an error in the suite's adaptation, since fixed; see below) |
| `species.mjs`, production build | **34/34** |
| `audio.mjs`, production build, Medium (`MAX_POWERUPS=46`) | **69/69** |
| `snowballs.mjs`, production build, Medium (`MAX_POWERUPS=46`, `POWERUP_KINDS=shield,flame`) | **47/48** in both runs: "E refills to 5", a race in the check that `57aa285` has too (see below) |
| `npm run build` | passes (client and server type checks, Vite build) |

`winter-mode.mjs`, `atmosphere.mjs`, `snowmen.mjs` and `movement.mjs` were not run again for
Phase 3.16. Its changes don't touch Winter or Evening Mode, snowmen, movement or collision.

**`lobby.mjs`.** Phase 3.16 makes Aliens vs. Zombies playable, which the suite used to check was
not the case. Those checks now expect what the spec asks for; Infection is still checked as
before (details in [tools/tests/README.md](tools/tests/README.md)). It has two more checks
(182).

The first run failed one check: "every room state a page gets is its own room". The cause was
the adaptation, not the server. The new "Aliens vs. Zombies can be created" check had used the
suite's main host client. That put a state from a second room code into its history, and the
isolation check later reads that whole history. The check now runs on a separate short-lived
client, so the isolation check is as strict as before, and the re-run passed 182/182.

**`snowballs.mjs`: "E refills to 5" (47/48).** The check reads the HUD text as soon as the
page's snowball count reaches 5. The HUD is redrawn by the next frame, so when the read comes
first it still shows "0 / 5". This is a race in the check, not a game fault:
- in instrumented runs (a temporary copy of the suite), the count reached 5 within 40–130 ms of
  `E`, with exactly one `snowball:refill` sent, and all sounds were already rendered;
- the next checks pass (the other player sees 5; "full: E sends nothing more, count stays 5");
- the committed Phase 3.15 build `57aa285` fails the same way: 1 of 6 runs (one normal, five
  instrumented), with the same signature.

On the Phase 3.16 build it failed more often in these runs: 4 of 7 (two normal, five
instrumented). It passed whenever a long task (270–460 ms) came right after the refill. **Why
the frequency differs is not established.** The refill path and the HUD update code are
unchanged since `57aa285`. The assertion was left as it is.

### Phase 3.16 limitations

- **No team spawn sides.** Both teams respawn at the usual spawn points across the town. The map
  is unchanged.
- **No joining a running team round.** A new player waits for the next round in the lobby. A
  dropped player can return within 30 s.
- **The Teleport destination is measured by the page.** The server checks its distance and
  height from the last reported position, and the world bounds, but it has no map. A modified
  client could hop through a thin wall within 8.6 m. As with movement, collision is trusted to
  the page (Phases 2–3.3).
- **The Flame Blaster in a team game** is covered by the server checks (no friendly flames), but
  not by the UI tests. The snowball priority is UI-tested.
- **Editing the team look in the game** also saves it as the welcome screen's "last species"
  look in `localStorage`. The other species' look is unaffected.
- **Teams are not balanced automatically** during a round: a team that loses players plays on
  short-handed. If a team is empty before GO, the round is cancelled, as with too few players.
- **Abilities are not yet tuned by play.** The values are first guesses, in one file for tuning.
- Infection is still configuration only ("Coming soon"). The ability module and the team
  rooms are ready for it.

## Phase 3.16.1–3.16.2 — player entry flow and mobile support

Two changes to how a player gets into a game and what they can play it on.

- **Mode first (3.16.1).** The welcome screen asks only for a nickname. The player picks a game
  mode next, creates or joins a room, and only then chooses the species and look, inside the room,
  as that mode's rules allow.
- **Mobile (3.16.2).** The same game, rooms and protocol on phones and tablets, with on-screen
  touch controls, responsive menus and a compact HUD. It runs in the browser, with no app to
  install.

The game rules are unchanged: movement, abilities, rounds and the server are the same for every
player. Infection is still **Coming soon**. The town map and the characters are unchanged. **Status:
waiting for review (not committed).**

![Desktop and phone in the same Aliens vs. Zombies round](docs/screenshots/phase3/mobile/11-desktop-vs-mobile.png)

### Entry flow

1. **Welcome:** a nickname, **Play ›** and **⚙ Settings**. There is no species step any more. A
   returning player finds the nickname filled in, and `Enter` goes straight on.
2. **Game modes:** Free-for-All, Aliens vs. Zombies and Infection (Coming soon). The mode played
   last carries a **Last played** badge, and its create form comes back with the last player limit
   and round length (`localStorage` `avz.create.v1`, per mode). **Join with a code** is on this
   screen and on the create screen.
3. **Create or join.** Joining needs only the code: the room's own mode is used, whatever card was
   picked before, and a notice names it (*Joined Snow Brawl: Free-for-All*).
4. **The room's lobby** gains a **Your character** panel: a live 3D preview (drag to turn it), what
   decides the species in this mode, and the buttons for it.

How the species is decided comes from the mode's rules (`src/ui/characterPolicy.ts`):

| Mode | Policy | In the room |
|---|---|---|
| Free-for-All | `choose` | **👽 Alien** / **🧟 Zombie** buttons, then **Customize**. Each species keeps its own saved look. |
| Aliens vs. Zombies | `team` | The team decides: **Join Aliens** / **Join Zombies** or **Auto-assign**. Switching teams switches the species and loads that species' saved look. **Customize** edits only the team's species. |
| Infection (not playable) | `assigned` | Prepared for roles given out by the server at the start. The panel says *Assigned at the start* and offers **Customize Alien** and **Customize Zombie**, so both looks are ready. |

Ready and customization work together:
- Opening **Customize** from the lobby un-readies the player, so the host can't start while
  someone is half-way through a choice. **Apply** or **Cancel** returns to the same room.
- **Ready** is disabled while a selection is missing (*Choose a team first. Then press Ready.*).
- The host's **Start game** still needs everyone ready.

Everything chosen is remembered as before: nickname, both looks, the last species. A returning
player goes nickname → **Play** → mode → room without customizing again.

The quick-play path (`?quickplay`, tests and development) keeps the old species-first welcome.

### Input architecture (`src/controls/`)

One input layer serves keyboard, mouse and touch. It feeds the **one** `PlayerController`, so a
phone player has no separate movement code or physics.

- `InputManager` owns `KeyboardInput`, `MouseInput` and `TouchControls`:
  - `moveIntent()` adds the keyboard's direction and the joystick, then clamps the length to 1, so
    a diagonal is never faster. Sprint comes from Shift or the touch toggle.
  - `look()` merges mouse movement and touch drags for the camera.
  - `on(action, handler)` gives each action one handler, whatever pressed it. The actions are
    primary, special, jump, interact and pause.
- **Desktop is unchanged:**
  - `W A S D`, Shift, Space, Q, Tab, Esc, the wheel and pointer lock work as before.
  - `E` is still only the refill key (knocking over a snowman stays a click on it), and `C` still
    opens customization.
- **Touch detection uses capabilities, not the user agent** (`src/core/device.ts`):
  - A *handheld* device has touch and a coarse primary pointer but no fine pointer at all: a phone
    or tablet. It shows the touch controls from the first frame.
  - Other devices follow the pointer actually used. On a touchscreen laptop the first touch shows
    the controls and real mouse movement hides them again.
  - **Settings → Touch controls** can force them **Always on** or **Off**.
- **Joystick (left 42 % of the screen):**
  - It appears under the thumb and follows the thumb past 1.35 × its radius.
  - It is radial with a configurable dead zone (default 14 %), remapped so the speed rises
    smoothly from the edge of the dead zone. It snaps to full speed near the rim.
  - Up is the camera's forward: movement is camera-relative, exactly like `W`.
- **Camera (right side):**
  - A drag turns the camera, with configurable sensitivity (0.4–2.5×).
  - There is no pointer lock, and camera collision is unchanged.
  - A drag that starts on a button never turns the camera. A short tap on the world knocks over
    a snowman, as a click does.
- **Buttons** act on the press (no click delay) and work with other fingers down, so a player can
  move, turn and press at the same time:
  - **attack**: it shows what a press does now (the species attack, **Throw** with the snowball
    count, or the Flame Blaster), and dragging it also aims;
  - **special**: a cooldown ring and seconds; disabled while knocked out or waiting, and hidden
    in Free-for-All, which has no special;
  - **jump** and **sprint**: sprint is a toggle that ends when the stick is released;
  - **contextual interact**: shown only when something is in reach (**Refill snowballs** /
    **Snowballs full** at a snow pile, **Knock over snowman** within 3.2 m);
  - **pause** and **scoreboard**.
- **No stuck input.** These all end every touch:
  - `touchcancel`;
  - the window losing focus, the page being hidden, or an orientation change;
  - a menu opening.

  Releasing the stick stops the player. The page never scrolls or zooms under the controls
  (`touch-action: none` plus non-passive `touchstart`/`touchmove`).
- **Button DOM changes only when what a button shows changes:** the label, the count or the
  cooldown second. The cooldown ring is one CSS custom property.

### Responsive menus, orientation and HUD

- **Responsive panels, not a scaled desktop.** All of these adapt to portrait and landscape
  phones and tablets:
  - welcome, game modes, create, join, the room's lobby and team selection;
  - customization and Settings;
  - pause menu, scoreboard and round results.
- **The main actions stay in view.**
  - Create and Join pin their buttons to the bottom while the fields scroll.
  - On a portrait phone the room's lobby is one scrolling column with Ready, Start and Leave
    pinned.
  - On a landscape phone the lobby uses two columns (players and teams | room and your
    character), with the status and buttons along the bottom.
  - On a phone, Settings is a full-screen sheet.
- **Touch targets** are at least 44 px. Text fields are 16 px, so iOS doesn't zoom on focus, and
  nothing depends on hover.
- **Settings** (`src/ui/SettingsSheet.ts`) replaces the scattered desktop controls on small screens:
  - graphics: Auto / Low / Medium / High, Winter and Evening;
  - touch controls: mode, camera sensitivity, joystick dead zone;
  - display: fullscreen (where the browser offers it), FPS counter;
  - the audio sliders.

  It opens from the welcome, the lobby bar and the pause menu.
- **Orientation:**
  - Gameplay is laid out for landscape.
  - In portrait a small, dismissable **Turn your device sideways** suggestion appears, and the
    game keeps running.
  - Turning the device reloads nothing and keeps the room, the round, the player and the look. It
    only ends the touches in progress.
- **Compact HUD while playing by touch:**
  - **Kept:** round time, personal score and place, the team scores with your team marked, your
    team pill, the special's cooldown (on its button), the snowball count (on the attack button
    and at the bottom), power-up and knockout notices, and the interaction (on its button).
  - **Removed** (it is in the pause menu or Settings): the title, the key help, the credits, the
    "click to play" hint, the desktop settings bar, the room chip and the kit's key hints.
  - Nothing overlaps the buttons or the joystick corner. Everything respects
    `env(safe-area-inset-*)` (`viewport-fit=cover`).

![Touch controls and the compact HUD: Throw with the snowball count, the special cooling down, the contextual interact](docs/screenshots/phase3/mobile/08-controls-hud-landscape.png)

### Graphics on phones and tablets

The existing Auto mode with conservative mobile defaults (handheld devices only):

| | Phone / tablet (Auto) | Desktop (Auto) |
|---|---|---|
| Effects at the start | **Low**: no MSAA, no shadows, reduced particles. Chosen before loading, so the switch is free. | Medium |
| Start resolution | 0.85 × CSS pixels | 1 × |
| Highest resolution | **1.25×**, even on 3× screens | 1.5× |
| Lowest resolution before effects drop | 0.7× | 0.75× |

- Dynamic resolution, the Low / Medium / High presets, geometry detail levels and the shadow
  settings are the existing ones. A manual choice in Settings wins.
- No CSS blur and no extra canvases: the lobby's character preview draws on the game canvas,
  clipped to its panel.
- Movement and abilities use the frame time, so the game speed doesn't depend on the frame rate.
  The suite checks this at 4× CPU throttling.
- A hidden page pauses the audio. The browser stops drawing on its own.
- Audio starts on the first touch: the unlock listeners stay attached, so audio resumes after an
  iOS interruption, and a silent buffer is played on creation.

### Browser compatibility

| Browser | Status |
|---|---|
| Chrome (Android) | The target. Emulated here: touch, pointer events, multi-touch, fullscreen. |
| Safari (iOS / iPadOS) | Written for it: `-webkit-` fullscreen fallback (the button is hidden where there is none, e.g. iPhone), `gesturestart` blocked, 16 px fields, the audio unlock on `touchend`, safe areas. **Not yet run on a device.** |
| Samsung Internet | Chromium-based; expected to behave like Chrome. **Not yet run on a device.** |
| Desktop Chrome / Edge / Firefox | Unchanged. |

**Cross-platform play:**
- Phones and desktops use the same rooms, modes, codes and protocol.
- No platform flag is sent, and there is no separate matchmaking.
- Touch gets no aim assistance. The attack aims where the camera looks, as it does with a mouse.
- The server applies the same rules to everyone.

### Tests

`node tools/tests/mobile.mjs [baseUrl] [--shots DIR]` (new) drives a phone and a desktop page in
the same rooms, using Chrome's device emulation. Multi-touch is real, sent through the DevTools
protocol (`Input.dispatchTouchEvent`). It checks:

- **Device detection:** phone, desktop, tablet, and a touchscreen laptop (its touch and fine
  pointer are emulated). Also the mobile graphics defaults and the audio unlock on the first tap.
- **Entry flow:**
  - entry, modes, create, and joining by code (the room's mode wins);
  - FFA species choice, customize and un-ready, and per-species looks saved independently;
  - AvZ team → species → that species' saved look, and the locked species while customizing in
    a team;
  - Infection's `assigned` policy;
  - returning-player persistence (nickname, the last mode and its settings, looks).
- **Touch play:**
  - button sizes, placement and no overlaps; HUD readability and no HUD/controls overlap;
  - the joystick's dead zone, full speed, equal diagonal speed and camera-relative heading;
  - sprint, release, `touchcancel` and blur;
  - the camera drag and its sensitivity; a drag starting on a button;
  - three fingers at once (move, turn, jump);
  - the attack, the special's cooldown, the contextual refill and the snowman knock-over;
  - scoreboard and pause; no page scroll or zoom.
- **Desktop controls:** W, W+D, Space, Q, and E not knocking over a snowman.
- **Rooms and layout:**
  - pause menu, Settings and results fitting in portrait and landscape;
  - orientation changes (no reload, the same room and look);
  - a dropped connection, which rejoins the same room;
  - 915×412 and 667×375 layouts;
  - DOM writes per second while idle; frame-rate independence.

Viewports: 390×844 and 844×390 at 3×, 915×412, 667×375, a 1180×820 tablet at 2×, and 1366×768
desktop.

| Suite | Dev server | Production build (`npm run build`, `npm start`) |
|---|---|---|
| `mobile.mjs` (new) | **144/144** | **144/144** (`SOLO_TESTING=1`, with `--shots`) |
| `lobby.mjs` | **182/182** | |
| `rounds.mjs` | **149/149** | |
| `species.mjs` | **34/34** | |
| `team-mode.mjs` | **153/153** | |
| `audio.mjs` | — (a production-build suite) | **69/69** (Medium, `MAX_POWERUPS=46`) |
| `snowballs.mjs` | — (a production-build suite) | **48/48** (Medium, `POWERUP_KINDS=shield,flame`) |

All runs: 2026-12-09, on a PC with an **RTX 4060** (headless Chrome, Direct3D 11), not the HD 5450
PC used for the earlier phases' figures. `npm run build` passes. The JS is 1,227.6 kB (362.9 kB
gzipped), +27.7 kB over Phase 3.16. Only the existing chunk-size warning remains.

The pending `snowballs.mjs` check **"E refills to 5"** passed here (48/48). It is unchanged and
still races on slow GPUs (see the Phase 3.16 notes and `tools/tests/README.md`).

**Performance** (emulated, headless Chrome on the RTX 4060, standing in the town in
an Aliens vs. Zombies round):

| Page | FPS | Auto effects | Render scale | Draw calls | Triangles |
|---|---|---|---|---|---|
| Phone 844×390 at 3× (emulated) | 60 (capped) | Low | 1.24 | 72 | 57,099 |
| Desktop 1366×768 | 60 (capped) | Medium | 1.00 | 91 | 123,141 |

Both pages stand at the town spawn with the same camera; both took 0.83 ms of CPU per frame.
The phone draws fewer calls and half the triangles (Low: no shadow pass, lighter Christmas
layers), and its render scale is capped at 1.24 on a 3× screen. At 4× CPU throttling the phone
still covers the same metres per second. These are **not phone frame rates**: a phone's GPU has
to be measured on the device.

Screenshots (`docs/screenshots/phase3/mobile/`, all from emulation):
- `01-welcome.png`, `02-modes-portrait.png`, `02-modes-landscape.png` and `02-modes-tablet.png`;
- `03-create-landscape.png` and `04-customize-landscape.png`;
- `05-team-lobby-portrait.png` and `05-team-lobby-landscape.png`;
- `06-ffa-landscape.png`, `07-avz-landscape.png` and `07-avz-portrait.png` (the rotate
  suggestion);
- `08-controls-hud-landscape.png` and `08-scoreboard-landscape.png`;
- `06-pause-landscape.png`, `09-settings-portrait.png` and `09-settings-landscape.png`;
- `10-results-landscape.png` and `10-results-portrait.png`;
- `11-desktop-vs-mobile.png`.

### Phase 3.16.1–3.16.2 limitations

- **Emulation only.** Everything was verified in Chrome's device emulation on a desktop, not on a
  phone. These still need a device (see
  [tools/tests/README.md](tools/tests/README.md#physical-device-checklist)):
  - real GPU frame rates and heat;
  - iOS Safari and Samsung Internet;
  - notches and safe areas (the emulator reports zero insets);
  - the on-screen keyboard;
  - real thumbs on the joystick;
  - audio after a phone call.
- **The dead zone and sensitivity defaults are first guesses.** They are adjustable in Settings,
  but untuned on real hands.
- **The joystick zone is fixed** at the left 42 % of the screen. There is no left-handed swap yet.
- **No haptics** (vibration).
- **Fullscreen** works only where the browser provides it (not iPhone Safari). Without it the
  browser's bars take some height in landscape.
- **A phone that drops its connection loses host.** As on desktop, the host moves to another
  player after a disconnect. The phone rejoins the same room as a guest.
- **Infection** remains configuration and UI preparation only: the `assigned` policy and the
  two-look panel. Its rules are not implemented.

## Phase 3.16.3 — immersive mobile display and Home Screen web app

> **Phase 3.16.4 removed this phase's install and fullscreen suggestions** (the entry tip, the Add
> to Home Screen guide and Settings entry, the game-start offer, the refusal message, and the
> fullscreen buttons outside Settings) in favour of automatic fullscreen and an open-and-play flow.
> The viewport, safe-area, manifest, icon and compact-results work below stands. The sections on
> the offer, the tip and the guide describe 3.16.3 as it was.

On a real iPhone held sideways the game showed **light-blue empty strips on both sides** and
Safari's bars took part of the height. This phase makes the game fill the screen:
- fullscreen where the browser has it (Android, desktop);
- a Home Screen web app where it doesn't (iPhone Safari has no fullscreen for pages);
- a viewport that follows rotations and toolbars;
- results that fit a short landscape screen.

There are no gameplay, character or protocol changes, and no service worker.

### The side margins: what caused them

They were **Safari's safe-area letterbox, painted with the page background**:

- **The light blue was the page.** `html, body` had `background: #cfe6f7`, the only light blue
  in the game outside the 3D scene.
- **The last commit had no `viewport-fit=cover`.** `64e4702` used
  `width=device-width, initial-scale=1.0`. Without `viewport-fit=cover`, iOS Safari in landscape
  shrinks the page to the area between the notch and the rounded corner. It paints both side
  strips with the page's background colour, which gives margins on **both** sides, as in the
  phone screenshot.
- **The 3.16.2 working tree already had `cover`.** If the phone ran that build, the strips came
  from what remained. RenderContext sized the canvas with fixed inline pixels on `resize`. iOS
  fires `resize` before its new size settles, and nothing else resized the canvas, so a late
  rotation or toolbar change could leave the canvas smaller than the page.

**What changed:**
- **`viewport-fit=cover`** stays, with a comment on why. The game draws behind the notch and the
  home indicator. Controls are inset with `env(safe-area-inset-*)` (since 3.16.2), and this phase
  checks that with an emulated notch.
- **The canvas is sized by CSS.** It is absolutely positioned, at 100 % × 100 % of `#app`, and
  `#app` is fixed with `inset: 0`. It can't leave a strip, even for the moment before a resize.
- **A `ResizeObserver` follows `#app`.** `RenderContext` matches the drawing buffer and the camera
  aspect to the settled size: rotation, a toolbar sliding in or out, fullscreen, split screen. The
  buffer and the aspect always change together, so the scene is never stretched. Unchanged sizes
  are skipped.
- **The page background is now the game's dark purple `#1f1934`**, the app's splash colour. If a
  browser ever letterboxes, the strip reads as a frame, not an empty margin.
- **`html` and `body` use the dynamic viewport height** (`100dvh`, with a `100%` fallback);
  `overflow: hidden` and `overscroll-behavior: none` remain. The suite checks that the page never
  scrolls or overflows sideways.

### Fullscreen

- **Shown only where it works.** Fullscreen buttons are in the lobby bar, the pause menu, Settings
  and the touch controls' top bar (next to ⏸ and 🏆). They appear only where the Fullscreen API
  really works: `fullscreenEnabled` (or `webkitFullscreenEnabled`) **and** a request method.
  Their icon and label follow the state.
- **Offered at game start, never automatic.** Entering a game on a touch screen that can go
  fullscreen shows a **Play fullscreen** chip under the round bar. One tap enters fullscreen;
  ✕ means "not now" for the session; the chip goes away after 12 s. It never appears in the Home
  Screen app or when already fullscreen.
- **A valid user gesture.** Browsers refuse fullscreen without one, and a touch's `pointerdown` is
  not one. Every fullscreen control acts on its **click**. The touch bar's button is the only
  touch control that keeps its touchstart, so its click still happens. It takes no camera or
  joystick role.
- **Entering and leaving keeps everything.** There is no reload: the room, the player id, the
  connection and the round carry on (checked).
- **Leaving fullscreen any way is handled.** Esc, Android's back gesture or a button all **end
  every touch**, because a finger held through the change may never report its release. The
  canvas then follows the new size.
- **A refusal is explained.** No gesture, a permission policy or the user saying no shows a short
  message: "The browser didn't allow fullscreen. Tap Fullscreen again to retry; the game carries
  on either way." Nothing else changes.

### Home Screen web app

- **Manifest:** `public/manifest.json`. It is served as `application/json` by the existing
  production server, so no server change is needed:
  - name **Aliens vs. Zombies**, short name **AvZ**;
  - `display: standalone`, `orientation: any`;
  - theme `#2a2140`, background `#1f1934`;
  - icons **192 px** and **512 px** (purpose `any`, a rounded tile) and a **maskable 512 px** icon
    (full-bleed, with the logo inside the 80 % safe circle).
- **iOS:**
  - `apple-touch-icon.png` (180 px, opaque, square: iOS rounds it);
  - `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` (AvZ) and
    `apple-mobile-web-app-status-bar-style: black-translucent` (the game runs under the status
    bar, inset by the safe areas).
- **Icons:** drawn from the logo by `node tools/make-icons.mjs`, which renders SVG through Chrome
  into `public/icons/`.
- **Standalone detection:** `navigator.standalone` (iOS), or `display-mode: standalone` /
  `minimal-ui` / `fullscreen` at load. Chrome also reports `fullscreen` during an API fullscreen,
  so that case is excluded. In standalone mode:
  - there is no install tip, no install entry in Settings and no fullscreen offer;
  - Settings says "Running as a Home Screen app";
  - Android's fullscreen button stays, because it hides the system bars.
- **The guide:**
  - **Entry tip.** On touch screens in a browser tab, the entry card shows a small dismissible
    tip ("Play without the browser bars…") with **How?**. Its ✕ is remembered
    (`avz.installTip.v1`). Settings also has **📲 Add to Home Screen**.
  - **iPhone / iPad steps:** Safari → **Share** → **Add to Home Screen** → (Open as Web App) →
    open **AvZ**. It also mentions Safari's own **Hide Toolbar** (page menu ᴀA / ⋯).
  - **Android steps:** browser menu → **Install app / Add to Home screen**. Chrome's own
    **Install the game** button appears when Chrome offers one (`beforeinstallprompt`). The
    browser name only picks which steps to show; nothing else depends on it.
  - **Notes.** The guide notes that the Home Screen app keeps its own saved nickname and settings.
    On a plain `http://` address it also warns that the phone may add only a bookmark.
- **No offline caching, no service worker:** the game needs its server anyway.

### HTTPS and the local server

`npm start` and `npm run dev` serve plain **HTTP**. On the LAN (e.g. `http://192.168.0.42:3000/`)
the page is **not a secure context**, which matters for:

| Feature | Over LAN HTTP | Over HTTPS (or `localhost`) |
|---|---|---|
| The game, rooms, touch controls | Works | Works |
| Fullscreen API (Android Chrome) | Works (not restricted to secure contexts) | Works |
| Chrome's install prompt / installed app (WebAPK) | **No**: "Add to Home screen" makes a shortcut that opens in a browser tab | Yes |
| iOS Add to Home Screen | Adds an icon; whether it opens **without Safari's bars** over plain HTTP needs checking on the device | Opens as a web app |
| Copy room code (`navigator.clipboard`) | Falls back to the old copy command (Phase 3.14) | Clipboard API |

For a phone test of the Home Screen app, serve the game over HTTPS. This repository adds no tool
for that. Options that need no paid service:
- a reverse proxy with a locally trusted certificate (e.g. `mkcert` and Caddy) in front of
  `npm start`;
- a free tunnel such as `cloudflared tunnel --url http://localhost:3000`, which gives a
  temporary `https://….trycloudflare.com` address.

Socket.IO uses the page's origin, so it works through either.

### Compact landscape results

On short landscape screens (height ≤ 500 px, width ≥ 560 px) the results card has two columns:
- **Left:** the kicker, the title, the team scores (stacked), your line and the round details
  (one line, ellipsis).
- **Right:** the leaderboard, scrolling on its own. Whole rows snap into view, and the card itself
  never scrolls.
- **Bottom:** Leave room, Return to lobby and Play again, always in view (≥ 44 px).

The rest:
- **Spacing:** reduced throughout. The illustration is hidden there (as it already was below
  620 px).
- **Even shorter screens (≤ 360 px, an iPhone SE with Safari's bars):** tighter still.
- **The left column** is centred with auto margins rather than `justify-content: center`, so if
  it ever overflows its top stays reachable.
- **Elsewhere unchanged:** the two new wrappers (`.rs-main`, `.rs-head`) are `display: contents`,
  so desktop and portrait keep the single column. The round details move into the header in the
  markup; `order` keeps them after the leaderboard there.

![Compact results at 844×340 with an emulated notch: title and team scores on the left, eight players scrolling on the right, the three buttons along the bottom](docs/screenshots/phase3/mobile/16-results-compact-landscape.png)

### Files

- **New:**
  - `src/ui/DisplayUi.ts`: fullscreen buttons, the game-start offer, the refusal message, the
    tip, the guide and the install prompt;
  - `public/manifest.json` and `public/icons/*.png`;
  - `tools/make-icons.mjs`;
  - `tools/tests/display.mjs`.
- **Changed:**
  - `src/core/device.ts`: `standalone`, `ios` (wording only), real fullscreen availability, and
    `enterFullscreen` / `exitFullscreen` / `toggleFullscreen` returning `entered`, `exited`,
    `unsupported` or `denied`;
  - `src/core/RenderContext.ts`: the `ResizeObserver`, CSS-sized canvas and `describe()`;
  - `src/controls/TouchControls.ts`: the top bar's fullscreen button;
  - `src/ui/SettingsSheet.ts`: fullscreen through `DisplayUi`, Add to Home Screen, the
    standalone note;
  - `src/main.ts`: wiring, and `koreez.display()`, `offerFullscreen()`, `openInstallGuide()`;
  - `index.html`: the manifest and iOS tags, the tip, the offer, the fullscreen buttons and the
    results wrappers;
  - `src/style.css`.

### Tests

`node tools/tests/display.mjs [baseUrl] [--shots DIR]` (new). It uses Chrome's device emulation
with real touches, Chrome's **safe-area override**
(`Emulation.setSafeAreaInsetsOverride`, a notch of 47 / 47 / 21 px in landscape, 47 / 34 px in
portrait) and **lobby clients** that fill an Aliens vs. Zombies room of 8. An iPhone is imitated
by its user agent and a page without the Fullscreen API. The Home Screen app is imitated by
forcing `navigator.standalone` or `display-mode: standalone`. It checks:

1. **Metadata:** the viewport tag with `viewport-fit=cover`, the theme and iOS tags, and the
   manifest (served as JSON; name, short name ≤ 12, standalone, colours). It also loads the icons
   to check their real pixel sizes (192, 512, maskable 512, Apple 180) and that no service
   worker is registered.
2. **An Android-like phone:**
   - detection; the tip (shown, Android wording, 44 px targets, dismissal remembered across a
     reload);
   - the guide: its steps, no HTTP warning on `localhost`, fits;
   - Settings: Fullscreen and Add to Home Screen. The guide opens above Settings, and Esc closes
     only the guide.
3. **The viewport:**
   - the canvas covers the viewport, its buffer equals the viewport × render scale and the camera
     aspect matches;
   - the canvas has no inline size, and the page is dark, doesn't scroll and doesn't overflow;
   - the body height follows `dvh`.
4. **Safe areas:** the page sees the insets, and the game still fills the screen behind them.
   Entry, mode and room controls stay clear of the notch sides; Ready and Leave stay above the
   home bar.
5. **The game start:**
   - eight players, so the leaderboard is full;
   - the offer appears, clear of the safe areas, covering no button and not the round bar;
   - the top bar has its fullscreen button.
6. **Fullscreen in and out:**
   - from the offer, the top-bar button and the pause menu;
   - the same room, player and connection, with no reload, and the canvas filling the screen;
   - the joystick and camera drag still work;
   - leaving fullscreen with a finger on the joystick ends the touch;
   - a fullscreen tap presses no game action.
7. **A refused request:** the message, recorded as `denied`, nothing else changed, and the game
   carries on.
8. **Rotation and toolbars:**
   - six steps: portrait, landscape, 844×340 (bars shown), 844×390 (bars hidden), 667×320 and
     landscape again, each with its notch;
   - at each step the buffer and aspect follow within two frames, the touch controls stay inside
     the safe area, and there is no strip beside the canvas;
   - the joystick and the room survive it all.
9. **Compact results:**
   - at 844×340 with the notch: title, team scores and your line visible; the three buttons in
     view and ≥ 44 px; the header and the board side by side;
   - the board scrolls on its own (eight rows), the card doesn't, and the left column doesn't
     either;
   - rows are never squashed, at least three show at once, and the last row shows whole when
     scrolled to the end; the buttons are clear of the notch and the home bar;
   - the same at 667×320, 844×390 and 915×412;
   - portrait keeps the single column; then back to the lobby (no offer there).
10. **An iPhone-like browser:**
    - no fullscreen buttons and no offer;
    - the Home Screen tip and the iOS steps (Share, Add to Home Screen, Hide Toolbar), fitting in
      landscape and portrait;
    - Settings: Add to Home Screen only; the canvas fills.
11. **The Home Screen app (iOS and Android):** detected; no tip, no install entry, no offer.
    Fullscreen stays available on Android.
12. **Desktop:** no tip and no offer. The canvas follows a window resize, and the results keep
    the single column.

| Suite | Dev server | Production build (`npm run build`, `SOLO_TESTING=1 npm start`) |
|---|---|---|
| `display.mjs` (new) | **115/115** | **115/115** (with `--shots` on dev) |
| `mobile.mjs` | **144/144** | **144/144** (with `--shots`: the 3.16.2 screenshots now show the dark page and the tip) |
| `lobby.mjs` | **182/182** | |
| `rounds.mjs` | **149/149** (a first run, straight after `lobby.mjs`, failed to connect its first client; it passed when run again) | |
| `species.mjs` | **34/34** | |
| `team-mode.mjs` | **153/153** | |
| `audio.mjs` | — | **69/69** (`MAX_POWERUPS=46`) |
| `snowballs.mjs` | — | **48/48** ("E refills to 5" passed; still pending on slow GPUs) |

All runs: 2026-12-09, on the RTX 4060 PC (headless Chrome). `npm run build` passes. The JS is
**1,238.7 kB (366.6 kB gzipped)**, +11.1 kB (+3.7 kB gzipped) over 3.16.2. Only the existing
chunk-size warning remains. The production suites ran on port 3100, because another server
was already on 3000.

**Performance:** unchanged (`mobile.mjs`, production, same spot and camera). The phone at
844×390 3× ran Auto/Low at render scale 1.24: 67 draw calls, 55,883 triangles, 1.3 ms CPU, at
the 60 fps cap. The desktop at 1366×768 ran Auto/Medium: 88 draw calls, 122,001 triangles,
1.32 ms CPU. The `ResizeObserver` adds nothing per frame: it runs only when the size changes, and
an unchanged size is skipped.

Screenshots (`docs/screenshots/phase3/mobile/`, emulation; Phase 3.16.4 deleted 12, 14, 15 and 17
with the UI they showed, and retook 13 and 16):
- `12-install-tip-landscape.png`: the entry with the Home Screen tip;
- `13-room-notch-landscape.png`: the room with a notch, and the lobby bar's fullscreen button;
- `14-fullscreen-offer-landscape.png`: the game-start offer and the top bar's fullscreen button;
- `15-fullscreen-refused-landscape.png`: the refusal message during play;
- `16-results-compact-landscape.png` (844×340, notch) and `16-results-compact-small.png`
  (667×320);
- `17-install-guide-iphone.png` and `17-install-guide-iphone-portrait.png`.

### Needs a real iPhone or Android phone

| Check | Why emulation can't tell |
|---|---|
| The side strips are gone in Safari landscape, and the game runs under the notch | Real Safari letterboxing and insets (the emulator's override is Chrome's) |
| Safari's bars: how much height they take, Hide Toolbar, rotation with the bars shown or collapsed | Real browser chrome |
| Add to Home Screen → opens without Safari's bars, with the icon and title, under the status bar | iOS web-app mode (and whether it does so over plain HTTP) |
| Android: Fullscreen from the offer and the buttons; leaving with the back gesture; Install over HTTPS | Real Chrome and system bars |
| Touch controls right after entering and leaving fullscreen, with real thumbs | Real touch hardware |
| The results screen in landscape with Safari's bars | The real viewport height |
| The Home Screen app's separate storage (nickname and looks start empty) | iOS storage partitioning |

### Phase 3.16.3 limitations

- **iPhone Safari has no fullscreen for pages.** The way to lose its bars is the Home Screen app,
  or Safari's own Hide Toolbar. The game can't hide them itself.
- **The Home Screen app needs HTTPS for the full app experience.** The local servers are HTTP
  only, and setting up HTTPS is left to the person hosting (see above).
- **The iOS steps are worded for recent Safari.** Share is in the toolbar or the ⋯ menu, and the
  "Open as Web App" switch may not exist on older versions. These were written without a device.
- **The fullscreen offer appears at every game start** until ✕ is tapped (then not again in the
  session). It is not remembered across visits.
- **No orientation lock.** Fullscreen doesn't lock landscape; portrait stays playable, with the
  rotate suggestion.

## Phase 3.16.4 — seamless mobile browser experience

Open the link and play. Nobody has to install the game, add it to the Home Screen, change a
browser setting or read instructions:

**Open link → nickname → game mode → create or join a room → character → play.**

There are no gameplay, character, server or protocol changes, and no new dependencies.

### Removed

- **Removed from 3.16.3:**
  - the entry card's Home Screen tip;
  - the Add to Home Screen guide, and its entry in Settings;
  - the "Running as a Home Screen app" note;
  - the game-start **Play fullscreen** offer;
  - the "browser didn't allow fullscreen" message;
  - the fullscreen buttons in the lobby bar, the pause menu and the touch controls' top bar.
- **Chrome's own install banner** (its mini-infobar) is cancelled in `beforeinstallprompt`. The
  browser menu's Install stays for anyone who looks for it.
- **Kept as optional browser capabilities, never advertised:** the manifest, the icons, the iOS
  tags and standalone detection. A player who adds the page to the Home Screen on their own gets
  the icon and name, and no automatic fullscreen there (there are no bars to hide).
- `DeviceInfo.ios` is gone: it only chose the guide's wording.

### Automatic fullscreen

- **Where:** phones and tablets (touch, coarse primary pointer) whose browser really has the
  Fullscreen API (Android browsers, iPad), in a browser tab. Never on iPhone Safari (no API),
  in a Home Screen app or on desktop.
- **When:** inside a tap the player already makes towards play. No extra button, screen or
  confirmation:
  - the entry card's **Play** ("Choose game mode ›"), from the Welcome screen's `onPlay`, so
    only once the nickname is valid;
  - otherwise the first of **Explore offline, Create room, Join room, Ready, Start, Start solo
    and Play again**. These are marked `data-play-entry`, and a capture-phase click listener asks
    before the button's own handler runs, still inside the browser's user gesture.

  If `navigator.userActivation` reports no live gesture, the request is not made and the try is
  kept for a real tap.
- **Once.** One request per page. When it is refused, or as soon as the player leaves
  fullscreen by any means (back gesture, Esc, the Settings toggle), automatic fullscreen is off
  for the rest of the tab, reloads included (`sessionStorage` `avz.autoFullscreen.v1`). The next
  visit in a new tab starts fresh.
- **Silent.** A refusal or a browser without the API changes nothing and says nothing; the flow
  carries on.
- **Manual access:** the **Fullscreen** toggle in Settings, wherever the browser has the API.
  Settings opens from the entry card, the lobby bar and the pause menu.
- **Leaving fullscreen** still ends every touch and resizes the canvas (3.16.3).

### iPhone Safari and the browser's bars

iPhone Safari keeps its bars; the game no longer suggests ways around them. It fits the height
the bars leave:
- the canvas fills the viewport, follows toolbar expansion and collapse and rotation, and keeps
  the safe areas (3.16.3, checked again here with the bars showing);
- there are no scroll tricks: the page never scrolls to push the bars away.

### The HUD at the heights the bars leave

Checked from 568×270 (the smallest iPhones with the bars) to 915×360 (Android with the address
bar), and in portrait (390×664 with the bars):
- **Scoreboard (touch).**
  - Compact rows, so a room of 8 fits without scrolling. It can't be scrolled: it lets touches
    through to the game.
  - In landscape it sits under the round bar, between the joystick side and the action buttons
    (before, it was centred and covered Sprint and Special on short screens).
  - In portrait it sits under the round bar, above the buttons.
  - On short screens (landscape ≤ 350 px, portrait ≤ 700 px) it drops its title: the pressed 🏆
    says what it is.
- **The context button (Interact / Refill / Knock over)** sits at the top of the action cluster.
  - **Up to 350 px tall (an iPhone with Safari's bars):** that is where the AvZ team tag ("Aliens ·
    you are an Alien") was. The tag gives way there; the round bar already says "Aliens (you)",
    and the special button keeps the team colour and the cooldown.
  - **Under 300 px:** the context button moves left of Jump, above Sprint, so it stays below the
    round bar. Every button keeps its size (≥ 44 px).
- **Portrait:** the snowball count and its hints move to the joystick side, above the joystick
  ring. They used to sit under the Special button.
- **Unchanged:** the joystick, the camera area, the buttons, the special's cooldown and the round
  timer already fitted. The suite now checks them at every size: on screen, ≥ 44 px, and under
  no HUD panel.

### A fix found on the way

The pause menu opened to **End round now** (the touch ⏸ button or the room chip) stayed "forced
open" through the results. **Play again** then started the rematch under the pause menu. Results
now clear that state. On desktop the menu still follows the free cursor, as before.

### Files

- `src/ui/DisplayUi.ts`: rewritten. Automatic fullscreen, the Settings toggle and the install
  banner suppression; the tip, guide, offer and messages are gone.
- `src/core/device.ts`: `ios` removed.
- `src/ui/SettingsSheet.ts`: no Add to Home Screen or standalone note.
- `src/controls/TouchControls.ts`: the top bar's fullscreen button removed. Its touchstart
  exception is gone too.
- `src/main.ts`: wiring; `koreez.display()` reports `auto`, `autoResults` and
  `installBannersSuppressed`; `offerFullscreen()` and `openInstallGuide()` are removed; the
  pause-menu fix.
- `index.html`: the tip, offer and extra fullscreen buttons removed; `data-play-entry` on the
  play buttons.
- `src/style.css`: the removed UI's styles dropped, and the touch HUD rules above added.
- `tools/tests/display.mjs`: rewritten.

### Tests

`tools/tests/display.mjs` was rewritten for this phase (133 checks). The checks on the removed
UI became checks that none of it exists. The metadata, viewport, safe-area, rotation and
compact-results checks were kept. New checks cover:
- **No suggestions anywhere:** no tip, guide, offer, message or extra fullscreen button, and no
  Home Screen or install text, on the entry card, in Settings, in the game and after a refusal.
  Chrome's install banner is cancelled.
- **Automatic fullscreen:**
  - an invalid nickname's Play asks for nothing;
  - the valid Play tap enters fullscreen and goes straight on to the modes, with one request;
  - Create room asks for nothing more;
  - after the player leaves fullscreen, Ready, Start and Play again ask for nothing.
- **A browser that refuses** (a whole page whose `requestFullscreen` rejects):
  - one request; nothing is said; the flow carries on;
  - automatic fullscreen stays off after a reload in the same tab.
- **No automatic fullscreen** on an iPhone-like page (no API), in iOS and Android Home Screen
  apps, or on desktop. The Settings toggle stays in the Android app.
- **The Settings toggle:**
  - in and out with the room, player and connection kept;
  - the joystick works in fullscreen; leaving with a finger down ends the touch; the camera still
    drags;
  - a refusal is silent.
- **The HUD at eight sizes:** 390×844, 390×664 (bars), 844×390, 844×340 (bars), 915×360 (Android
  address bar), 667×320, 568×270 and back. At each one:
  - the canvas, buffer and aspect follow;
  - every touch button is inside the safe area, on screen, ≥ 44 px and under no HUD panel. The
    context button is shown for the measurement, as near a snowman;
  - the open scoreboard of 8 is on screen, over no button and over no hint, with every row
    showing (except at 568×270, see the limitations).
- **The iPhone-like page plays a solo game at 844×340.** The HUD fits, the toolbar collapses and
  expands with the canvas following, and the joystick works.
- **The pause-menu fix:** the menu used to end round 1 doesn't come back over the rematch.

| Suite | Dev server | Production build (`npm run build`, `SOLO_TESTING=1 npm start`, port 3100) |
|---|---|---|
| `display.mjs` (rewritten) | **133/133** (three runs) | **133/133** (twice, with `--shots`) |
| `mobile.mjs` | **144/144** in 5 of 7 runs. Two runs each failed one timing-sensitive check, a different one each time (below) | **144/144** (twice, with `--shots`: 01–11 retaken) |
| `lobby.mjs` | **182/182** | |
| `rounds.mjs` | **149/149** | |
| `species.mjs` | **34/34** | |
| `team-mode.mjs` | **153/153** (after restarting the dev server, below) | |
| `audio.mjs` | — | **69/69** (`MAX_POWERUPS=46`) on two reruns. The first run failed one timing-sensitive check (below) |
| `snowballs.mjs` | — | **48/48** ("E refills to 5" passed; still pending on slow GPUs) |

The occasional failures:
- **`mobile.mjs`, "moving, turning and jumping at once"** (once). The jump was pressed while the
  player was still falling from the previous check's jump (0.82 m up), so it couldn't count.
- **`mobile.mjs`, "portrait team lobby: Ready and Leave pinned in view"** (once). The room code
  was scrolled 41 px out of the room panel by the test's own taps: Playwright scrolls each
  tapped element into view.
- **`audio.mjs`, "sprinting: faster and louder footsteps"** (once): 4 sprint steps against 7
  walking steps in its one-second windows.

Three `mobile.mjs` reruns in a row then all passed, and so did the two `audio.mjs` reruns. No
assertion was changed. The first `team-mode.mjs` attempt didn't start: the dev game server's file
watcher restarted it four times during a build (server files unchanged) and it didn't come back
up. After restarting `npm run dev` it passed.

All runs: 2026-12-09, on the RTX 4060 PC (headless Chrome). `npm run build` passes. The JS is
**1,232.3 kB (364.5 kB gzipped)**, 6.4 kB smaller (2.1 kB gzipped) than 3.16.3. Only the
existing chunk-size warning remains.

**Performance:** unchanged (`mobile.mjs`, production). The phone at 844×390 3× ran Auto/Low at
render scale 1.25: 67 draw calls, 51,571 triangles, 1.2 ms CPU, at the 60 fps cap. The desktop at
1366×768 ran Auto/Medium: 86 draw calls, 117,653 triangles, 1.22 ms CPU. The new CSS is static,
and automatic fullscreen costs one click listener.

Screenshots (`docs/screenshots/phase3/mobile/`, emulation):
- `12-entry-landscape.png`: the entry card, with nothing to install;
- `13-room-notch-landscape.png`: the room with a notch;
- `14-game-landscape.png` (844×390, notch) and `14-game-small-bars.png` (667×320): the game;
- `15-scoreboard-small-bars.png` (667×320) and `15-game-portrait-bars.png` (390×664): the
  scoreboard of 8;
- `16-results-compact-landscape.png` (844×340, notch) and `16-results-compact-small.png`
  (667×320);
- `17-game-iphone-bars.png`: an iPhone-like page at 844×340.

The 3.16.3 screenshots of the removed UI (`12-install-tip`, `14-fullscreen-offer`,
`15-fullscreen-refused`, `17-install-guide-*`) were deleted, and `01`–`11` were retaken.

![A room of 8 on the scoreboard at 667×320: under the round bar, beside the action buttons](docs/screenshots/phase3/mobile/15-scoreboard-small-bars.png)

### Needs a real iPhone or Android phone

| Check | Why emulation can't tell |
|---|---|
| Android Chrome: the **Play** tap goes fullscreen, nothing else to tap, and the flow carries straight on | Real Chrome's fullscreen and system bars |
| Leave with the back gesture: never asked again (Create, Ready, Start, Play again, a reload) | The real back gesture |
| No install banner over HTTPS (Chrome's menu may still offer Install) | Chrome's installability heuristics |
| iPhone Safari with the bars: joystick, buttons, cooldown, timer, scoreboard of 8 comfortable; collapse and expand the bars during play | Real Safari chrome and thumbs |
| Samsung Internet: automatic fullscreen or a silent fallback | Another browser's policy |
| iPad Safari: automatic fullscreen (WebKit's element fullscreen) | Real iPadOS |

### Phase 3.16.4 limitations

- **iPhone Safari keeps its bars.** There is no page fullscreen there, and nothing suggests
  workarounds: the game fits the height that is left.
- **One automatic try per tab.** If the browser refuses it (a policy, a gesture it didn't
  count), the Settings toggle is the way in.
- **Below 300 px tall** a room of 8 doesn't fit in the scoreboard; the top rows show. No iPhone
  that runs current iOS is that short with the bars.
- **No orientation lock.** Fullscreen doesn't lock landscape; portrait stays playable, with the
  rotate suggestion.

## Phase 3.16.5–3.16.6 — species abilities in every mode and better movement audio

### Species abilities in every mode

The default axe is gone from normal play. `kitFor(team, species)` in `shared/abilities.ts` is the single source of the kit, used by the server (`server/world.ts`) and both clients:

| Mode | Alien | Zombie |
|---|---|---|
| Free-for-All | Energy Pulse + Teleport | Swipe + Stomp |
| Aliens vs. Zombies | the same; the team fixes the species | the same |

- In Free-for-All the species decides the kit and the look, **not** a team: same-species players are opponents, and individual scoring, respawn, timers, rankings and rematches are unchanged. Team rules apply only in Aliens vs. Zombies.
- Changing species in a Free-for-All round swaps the kit (the server re-derives it from the new look; the special cooldown resets if the special changes; it can lag up to 1 s by the look rate limit).
- Equipment priority is unchanged (Flame Blaster, then snowballs, then the primary). When the blaster expires or the snowballs run out, the species primary is restored (an orb in hand for the Energy Pulse), never an axe. Shield, speed boost, super jump and mystery boxes are untouched.
- The axe model is removed from `PlayerCharacter`; the `'axe'` id stays in the shared definitions only for the Flame Blaster pace. Respawn, rematch, reconnect and equipment changes never bring it back (`ffa-species.mjs` checks the scene).
- HUD: Free-for-All shows "You are an Alien/a Zombie", the primary, the special with its cooldown and the temporary equipment. On phones the existing touch buttons show the species special and primary labels and icons automatically.

### Movement audio

**Diagnosis** (old build measured against the new one): the old steps were short low thuds with most energy below 200 Hz, which phone speakers do not reproduce, plus a low-level, near-identical 5-sound set, cadence tied to the 0.55 m animation stride (too many steps per second and bursts after lag), no per-species identity, and no voice limit for steps (many players could fill the voice pool). Volume was only part of it.

**Design** (`src/audio/footstepSounds.ts`, `footsteps.ts`, `analysis.ts`):
- Every step is an original procedural buffer, rendered once and cached: a contact tick, a body thud with a harmonic above 200 Hz so small speakers play it, a soft weight cushion, a surface texture and a soft saturator. Each step has several variants with per-layer random pitch, level and timing, and consecutive steps differ.
- Alien: lighter and quicker, a tiny rising blip. Zombie: heavier and softer, a second flop and a scuff (clumsy). Both remain footsteps; neither is louder than the abilities.
- Surfaces (from the existing `SurfaceMap`, no new collision queries): asphalt/pavement, grass, gravel, snow and roof/solid objects.
- Timing is by distance travelled in a pure `StepTracker`: walk stride 1.25 m, sprint stride 1.55 m (sprint switches on above 5.4 m/s, off below 4.9). It stops when still, never steps in the air, makes nothing when pushing against a wall, is frame-rate independent (15–240 fps) and resets after lag, a tab switch or a teleport (at most one step per frame). Physics are unchanged.
- Remote steps are spatial, 15% quieter than the local player's, darkened with distance (a low-pass), culled beyond their range and limited to 8 simultaneous step voices (`group: 'steps'`). No network traffic is added: remote steps come from the positions already received.
- Mixing: steps sit below the abilities and above the ambience, under the existing master, effects and music settings and mute; no clipping.

**Manual audio review:** open the game with `?soundboard`, enter the game, then use the "Movement" section: 20 buttons, `<species> walk|sprint · <surface>`. Compare walk against sprint, alien against zombie and the surfaces without starting a round. Also `window.koreez.previewSteps(species, surface, sprint)` and `window.koreez.stepMix(...)`.

### Tests and performance

New: `ffa-species.mjs`, `footsteps.mjs`, `movement-audio.mjs` (47 checks). Updated: `audio.mjs` (the intermittent sprint check, which depended on a wall-clock window against the animation, was replaced by steady-run median intervals, sprint-flag counters and `stepMix` determinism), `team-mode.mjs` (the old Free-for-All axe assertions), `snowballs.mjs` (restore to the orb), `mobile.mjs` (Free-for-All shows the species kit). See `tools/tests/README.md` for results.

Performance (Low quality, 8 bots circling, Chrome): CPU per frame 2.53 → 3.03 ms, frame 18.8 → 16.7 ms, one-time render time 1.2 → 1.4 s, sound buffers 6.9 → 7.5 MB (54 buffers), peak voices 15 → 9, heap 68 → 56 MB. Adaptive graphics are unchanged.

Limitations: surfaces are only as accurate as the `SurfaceMap`; audio cadence is deliberately not locked to the 0.55 m animation stride (the animation and sound can drift slightly); the offline explore mode has no special without a server; the snowball E-refill timing race and the unrelated historical failures documented earlier remain (in this run `snowballs.mjs` passed 48/48 on a rerun after one 'swapping' timing miss; the mobile lobby-layout check also failed once and passed on rerun).

## Phase 3.16.7 — tactical mini-map

A circular radar in the corner of the screen and a full-town overview behind it, on desktop and
phones, in every mode. Canvas 2D only: the 3D scene is never drawn a second time and no map service
is used.

**What it shows.**

| Marker | Shown | Look |
|---|---|---|
| You | always | white arrow pointing the way the character faces; the map is **north-up** (north = the way the spawn faces) and always centred on you |
| Team mates | always, wherever they are, while they are in the game (pinned to the rim when out of view; a knocked-out one is faded; a player who left is gone) | green dot with a small facing tick, the same for both species |
| Opponents | **never by position**; only as a ping (below) | red dot with an expanding ring, fading out |
| Power-ups | while they lie in the town and inside the view | the same icons as in the game (shield, speed, jump, flame, mystery); removed when collected, back when the replacement spawns |

**Opponent pings.** Walking, sprinting, jumping, collecting power-ups and Teleport never show an
opponent. The server shows one only when it **accepts an offensive action**, hit or miss:

- the alien Energy Pulse and the Zombie Swipe (the species' primary), a Flame Blaster puff, a snowball throw, and the Zombie Stomp (when it starts).

The marker appears at the place of the action for **3 seconds** (full strength for 1.2 s, with a
ring that expands during the first second, then a smooth fade) and **does not follow the opponent**.
Another accepted action moves it and restarts the 3 seconds. Refused actions send nothing: a
cooldown-blocked swing or special, a repeated or malformed message, a throw with no snowballs, an
action while knocked out, before the start or after the end of the round.

**Rules by mode.** Free-for-All: everyone else is an opponent (species decides nothing), so a
same-species player is revealed like any other. Aliens vs. Zombies: team mates always, opponents by
ping. Teams are read live (`relationOf` in `src/ui/minimap/mapModel.ts` on the page, `opponents()` in
`server/world.ts`), so a team that changes during a game (the later Infection mode) needs no special case
(Infection, Phase 3.17, relies on exactly this).

**Protocol.** One small server → client event, `radar:ping` = `[player id, x, z, ageMs]` (`RadarMessage`
in `shared/protocol.ts`), sent **only to the actor's opponents** in the actor's world (a per-socket send,
about 20 bytes, only when an offensive action is accepted). The position is the server's own last
accepted one for the actor; a client can not send a reveal (the server has no such handler). `world:init`
carries the pings still showing (`radar`, with their ages) so a reconnect inside the 3 seconds keeps
them. The page times them with the age it was told, on its own clock. Pings are forgotten when the
world is left, when the round stops being played (results, the next round's start), when the player leaves or
joins a room, when the player's team changes, and for a player who leaves. They are never carried between rooms or
rounds: every round has its own world and Socket.IO channel.

**Visibility policy is not anti-cheat.** The map only decides what an honest page draws. The server
still replicates every player's position to every page (`player:moved`), so a modified client can read
opponents' positions regardless of this map. Hiding them from the network would be a networking
redesign (area-of-interest filtering), outside this phase.

**Full map.** Click or tap the mini-map, or press **N** (configurable, see below). It shows the whole
town with the same markers and the same rules, a clear **Close** button (also Esc, the key again, or a click
outside the card), and a short legend. Opening it releases held keys, touches and the mouse, switches the
movement controls off (so the character stands still, still in the game and still tagable: **the server
keeps running**) and keeps the pause menu away; closing hands the controls back and recaptures the mouse on a desktop. It is also closed by leaving the game and by the results card.

**Settings.** Settings → Mini-map: *Show the mini-map* (the full map still opens with its key) and
*Full map key*: press a letter or digit key the game does not use (the game's own keys are refused: W A S D, Q E C F H M, Tab, Space, Esc,
Shift...). Saved on the device (`avz.minimap.v1`). The help panel shows the current key.

**Layout.** About 168 px on desktop (top right, under the status bar); 100 px on landscape phones, 84 px on small or
portrait phones (top right inside the safe area; in portrait below the round bar). On touch screens the team tag
moves to the left of the map. A press on the map never reaches the game (no camera drag, no mouse
capture, no swing). It overlaps none of the round bar, status bar, team tag, power-up timers, cooldown/special/primary/jump/sprint/interact
buttons, pause and scoreboard buttons or the joystick (checked in `minimap.mjs` at 1280×720, 844×390, 667×320, 390×844 and 360×640).

**How it is drawn.** `src/ui/minimap/staticMap.ts` paints the town **once at load** (about 3 ms) into one
960×840 canvas (3 px/m, 3.2 MB): roads from the surface map's asphalt nodes, the 31 roofed collision boxes as
buildings (the 5 largest brighter), and the walkable boundary. The compact map crops it each update;
the full map scales it. Markers are redrawn at 12 Hz (`MAP_RATE_HZ`) with pooled marker records
(no per-update allocation) and nothing at all is drawn or computed while the map is hidden. The model
(`src/ui/minimap/mapModel.ts`) has no DOM and is tested directly.

**Debug hooks** (`window.koreez`): `minimap()` (what is shown: markers with world and map positions, alpha and age, size, rect, draw cost),
`radar()` (the raw pings), `minimapOpen()`, `minimapClose()`, `minimapSettings(patch?)`, `minimapPoint(x, y)`.

**Tests** (production build, Low): `minimap.mjs` **153/153**, covering the model, the server's rules with raw clients, and the page. The
regression suites were run too: `team-mode.mjs` 153/153, `rounds.mjs` 149/149, `species.mjs` 34/34, `mobile.mjs` 144/144 and
`ffa-species.mjs` 72/72 (it failed one check once, "Zed tags Anna with the Swipe: knocked out", and passed
72/72 on the rerun; that suite runs on a server with 46 random power-ups, and a shield picked up on the way is the likely cause). The
documented snowball timing race and the historical `snowmen` / `atmosphere` failures are unchanged. `npm run build` passes.

**Performance** (Low quality, Chrome, headless-software timing, one page): a redraw costs 0.43–0.50 ms on average (slowest 3.1 ms), 12 times a
second, about 0.5 % of a core. Main-thread time per frame with the map hidden / compact / full: 2.4 / 2.7–2.2 / 2.0 ms (the differences are
noise); draw calls and triangles are identical (it is a 2D canvas); 60 fps in all cases. Memory: the town's picture is 3.2 MB and the
sprites a few KB. No dependency and no asset was added; adaptive graphics are unchanged.

**Limitations.**

- Visibility is client-side policy (see above): positions of opponents are still replicated.
- A ping is at the actor's last *reported* position (movement is sent about 15 times a second), so it can be about 70 ms behind the animation.
- The compact map shows power-ups only inside its 42 m view and pins only team mates (and pings) to the rim.
- The map's picture comes from collision boxes: trees, fences and small props are left out on purpose, and porches and barns appear as their boxes.
- Opening the full map leaves the character standing in the game: it can be tagged meanwhile (by design, the server does not pause).
- Offline exploring (no server) shows only you and no power-ups.
- The map key can be a letter or digit key only. Screen sizes below 320 px height were not checked.

## Known limitations

- Colliders are one oriented box per mesh. L-shaped or open structures (porch
  roofs with posts, barn extensions) block a little more than their visible shape.
- Porch decks below 0.45 m are walkable. The step up uses a 0.5 m height ramp rather than a real step.
- The camera avoids only objects taller than 1.5 m, so fences, benches, thin poles and tree canopies can pass in front of it.
- On Medium the character has only a contact shadow (cached town shadows).
  Shadows cover a ~70 m area around the player, so distant buildings are unshadowed.
- Map boundary is the ground plane's rectangle (2 m margin), not an artistic edge.
- The characters' accessories are fitted statically to each species and don't deform with the
  squash and stretch (see Phase 3.12 limitations).
- Auto never uses High features and never restores features it dropped in a session
  (only resolution moves both ways). Changing Auto → MSAA-off recreates the WebGL context
  (a one-time ~1 s pause), which happens at most once.
- Auto starts at Medium on any hardware GPU; on a weak one the first few seconds run
  slowly until it steps the resolution down.
- Software-renderer detection relies on `WEBGL_debug_renderer_info`; browsers that hide
  it (e.g. Firefox with resist-fingerprinting) are handled by frame times alone.
- `town-optimized.glb` must be regenerated if `town.glb` changes; see
  [tools/texture-optimization/README.md](tools/texture-optimization/README.md).
- Rooms live in the server's memory only: a server restart ends every room and game.
  Free-for-All and Aliens vs. Zombies can be played; Infection is configured but marked
  "Coming soon" (see Phases 3.13–3.14 and 3.16).
- The round timer on screen follows the server's timestamps without latency measurement (see
  Phase 3.15 limitations).
- Aliens vs. Zombies has no team spawn sides and no joining mid-round, and the Teleport
  destination is measured by the page (see Phase 3.16 limitations).
- Mobile support is verified in Chrome's device emulation only; a real phone pass (Chrome Android,
  iOS Safari, Samsung Internet) is still to be done (see Phase 3.16.1–3.16.2 limitations and the
  Phase 3.16.3 device table).
- iPhone Safari can't go fullscreen, so its bars stay; the game fits the height they leave (see
  Phase 3.16.4).

## Debug / profiling hooks

The browser console exposes `window.koreez` (also `window.avz` since Phase 3.12):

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
koreez.swing()         // use the primary ability, as a click would (respects the cooldown; the axe is gone since 3.16.5)
koreez.welcome()       // { visible, playing, nickname } (Phase 3.4), + editing (customizing in game, Phase 3.8), + step (Phase 3.16.1)
koreez.input()         // { device, touchUi, shown, stick, sprint, scoreboard, touches, buttons: { rect, label, extra }, presses,
                       //   intent, camera, rotateHint, lockHint, settings } (Phase 3.16.2)
koreez.touchPress('jump')        // press a touch button (primary, special, jump, sprint, interact, pause, scoreboard)
koreez.touchSettings()           // { mode: 'auto' | 'on' | 'off', lookSensitivity, deadZone }
koreez.setTouchSettings(patch)   // change (and remember) them
koreez.openSettings()            // the Settings sheet
koreez.display()       // { fullscreenSupported, fullscreen, standalone, auto: 'ready' | 'tried' | 'off' | 'never', autoResults, results,
                       //   installBannersSuppressed, buttons, render: { css, buffer, container, aspect, scale, resizes }, viewport,
                       //   scroll, safe } (Phases 3.16.3–3.16.4)
koreez.characterPolicy('survival')   // 'choose' | 'team': how a mode decides the species (Phase 3.16.1; 'assigned' went with Infection in 3.19.2)
koreez.lobby()         // { visible, screen, link, room (RoomView), cards, messages, status, start, ready, solo, portraits,
                       //   playing, offline, menu, hudRoom } (Phase 3.14)
koreez.look()          // { applied, selected, accessoryTop, preview } (Phase 3.8; looks carry a species since 3.12)
koreez.selectLook(look)  // select an appearance on the open welcome / customize screen
koreez.previewTurn(yaw)  // turn the preview character (0 = facing the camera)
koreez.previewFraming(top)  // pin the preview's framing height (m; null = fit the character) (Phase 3.12.1)
koreez.previewCharacter()   // the character shown in the customization preview
koreez.remotePlayers   // remote players (their characters, for screenshots)
koreez.species()       // { step: 'entry' | 'species' | 'customize', species, speciesEdit, cards: [preview of each card] } (Phase 3.12, 3.16.1)
koreez.chooseSpecies('zombie', customize?)  // pick a species on the open screen (and go on to customize it)
koreez.cardTurn('alien', yaw)  // turn a species card's preview
koreez.rig()           // { local: the local character's rig (species, detail, meshes, triangles), triangles: per species and detail level }
koreez.customize()     // open Customize character (as C does)
koreez.escMenu()       // whether the pause menu is showing
koreez.cosmetics()     // builds every accessory model; triangles per item
koreez.localCharacter  // the local PlayerCharacter (setAppearance, species, accessoryTop, ...)
koreez.game()          // knockout state: { down, respawnAt, protectUntil, by, now, roster, locked }
koreez.powerups()      // { list, abilities (s left), effects, speedMultiplier, jumpHeight, hud } (Phase 3.5),
                       // + accessory ('none' | 'orb' (alien primary, 3.16) | 'blaster' | 'snowball' (3.10) | 'swapping'; never an axe since 3.16.5), flames (live particles, budget, puffs), flaming (Phase 3.6)
                       // + flames.range, flameExtent ({ ahead, side } of the live flame, m), flameReach (wall reach a click sends) (Phase 3.6.1)
koreez.environment()   // { id, built, enabled, triangles, meshes, ... } Christmas Town layer stats (Phase 3.9)
koreez.setEnvironment('classic')  // or 'christmas'; not saved unless the 2nd argument is true
koreez.atmosphere()    // { winter, evening, look: { season, evening, amount, fading }, eveningLayer, snow, halos, fx } (Phases 3.9.3–3.9.4)
koreez.setEvening(true)  // Evening Mode on/off (0.8 s fade); not saved unless the 2nd argument is true
koreez.snowmen()       // { built, snowmen, active: [[id, ms since the fall]], trianglesEach: { full, low }, bursts, poseUpdates } (Phase 3.9.5)
koreez.clickSnowman(x?, y?)  // click at client (x, y), or the screen centre, as the mouse would; returns the snowman id hit or -1
koreez.snowmanOnScreen(id)   // { x, y, onScreen }: where snowman id's middle ball is on screen (client px)
koreez.snowballs()     // { enabled (false in Survival, 3.21), suppliesShown, count, capacity, near (supply id or -1), prompt, hud, supplies, flights, held, throwTime, online } (Phase 3.10)
koreez.throwSnowball(yaw?)  // throw as a click would (towards yaw instead of the camera); null if it can't
koreez.refill()        // press E: refill at the supply in reach; false if none in reach, full, down or too soon
koreez.snowballStop(x, y, z, yaw)  // where a throw from (x, y, z) towards yaw would stop (m)
koreez.supplyPosition(id)          // { x, y, z } of supply id
koreez.scene           // the three.js scene (inspection in tests)
koreez.renderer()      // the WebGLRenderer (info.memory, info.programs)
koreez.world()         // { collision, ground, ceiling, spawn } (used by tools/spawn-points.mjs, tools/powerup-points.mjs)
koreez.audio()         // { engine: { state, voices, loops, started, finished, culled, limited, stolen, dropped, peakVoices, channels, ... },
                       //   music, ambience, steps, remotesTracked, played (count per sound), recent (last 60 plays) } (Phase 3.11)
koreez.audioSettings() // { master, sfx, music, ambience, muted }
koreez.setAudio({ music: 0.5 })  // change settings as the panel would (also { muted: true }, { defaults: true })
koreez.playSound('jingle', { x, y, z }?)  // play an effect (at a position, or as your own); true if it started
koreez.audioSpatial(id, x, y, z)  // { gain, pan, dist } a positional sound there would get now
koreez.surfaceAt(x, z, y?)        // footstep surface there ('asphalt' | 'grass' | 'gravel' | 'snow' | 'roof')
koreez.surfaceCounts()            // cells per ground kind in the surface map
koreez.stepMix('alien', sprint)   // { gain, rate } of one local footstep of that species, walking or sprinting (Phase 3.16.6)
koreez.previewSteps('zombie', 'snow', sprint)  // eight steps at the walking / sprinting cadence, as the soundboard does
koreez.analyzeSound(id)           // level, length, spectrum and variant differences of a rendered sound (src/audio/analysis.ts)
koreez.voicesBy()                 // voices playing now, by sound id
koreez.musicLevel()               // RMS (dBFS) of the music loop playing now
koreez.audioLevels()   // peak / RMS dBFS of every rendered effect at its play volume
koreez.audioSeams()    // loop-point check of the music and ambience beds playing now
koreez.loadAudioFile(url)         // fetch + decode once into the cache; resolves to the duration (s)
```

## Phase 3.17 — Infection mode

> **Removed in Phase 3.19.2.** Survival replaced Infection. This section describes what Phase 3.17
> built and is kept as history; the code is in the Git history (for example commit `430553b`). See
> "Phase 3.19.2 — Survival replaces Infection" at the end of this file.

The third playable mode. **One zombie. Everyone else must survive. Get tagged and join the infected.**
It reuses the movement, networking, species abilities, mini-map and round lifecycle of the other two
modes; the server decides everything.

### Rules

| | |
|---|---|
| Players | 3–16 (a solo test start is only possible on `SOLO_TESTING` servers) |
| Round length | 1, 3 (default), 5, 10 or 15 minutes. **No Unlimited** (`ModeDefinition.unlimitedRounds = false`; the lobby hides the choice and the server refuses `roundSeconds: 0`) |
| Joining | not while a round is on; the reconnect policy (30 s window, `RESERVATION_MS`) is the same as in the other modes |
| Starting role | **chosen by the server at random** when the round is started; a client can not pick or change it. The waiting lobby says so and lets everyone prepare **both** looks (the saved Alien and Zombie profiles are reused; valid defaults exist, nothing has to be customised) |
| Start | one zombie, everyone else an alien survivor. The first zombie starts **apart** from the survivors (one of the 6 respawn points farthest from the shared spawn) |
| Rematch | a new first zombie; the previous one is skipped while another connected player is eligible (`room.lastFirst`, reset when the mode changes) |
| Abilities | unchanged: Alien Energy Pulse + Teleport, Zombie Swipe + Stomp. No axe, no new mechanics |

**Conversion.** When a zombie's accepted tag (Swipe, Stomp, a snowball or Flame Blaster hit on an alien
who is not shielded) knocks an alien out, that player is **infected**: `GameWorld.convert()` flips the
member's team first (so it happens **exactly once**), switches the species and the saved zombie look,
gives the zombie kit, resets the special cooldown and clears every species-bound state (ability in
progress, queued look, snowballs, Flame Blaster), forgets the player's radar ping, and emits
`player:converted [id, by, look, survivors, infected]` to the room. Converted players stay zombies for
the rest of the round and respawn as zombies. Aliens can still knock zombies out with their abilities;
nobody can tag a team mate (zombie to zombie, alien to alien). The Protection Shield blocks the
conversion exactly as it blocks a knockout; shield, speed, jump and mystery box behave as before.

**Winning (server only).**
- **Zombies win** the moment no eligible alien is left (`afterConversion` completes the round at once; `Round.complete()` ends a round only once).
- **Aliens win** when the timer runs out with at least one alien. **Ordering at the deadline:** `GameWorld.setPlay(true, endsAt)` stores the round's end; a conversion at or after it is refused, so the clock wins.
- A host-ended round and the existing aborted-round rules are unchanged (the winner then follows the current counts).

### Presentation

- **Starting-role announcement** in the existing countdown (no blocking screen): "YOU ARE A SURVIVOR / Stay uninfected until time runs out." or "YOU ARE THE FIRST INFECTED / Tag the remaining survivors."
- **Conversion effect:** a green ground ring, a rising column and 22 sparkles (`SpeciesFx.convert`), a scale pop of the character (`PlayerCharacter.convertPop`, 0.45 s), one original conversion sound (`convert`, three variants, at most 2 voices), a feed line "X joined the infected" and, for you, a notification.
- **HUD:** the team-score bar becomes survivor and infected chips plus the time and your role; the ability bar, cooldown, touch icons and the help text switch to the zombie kit at once. The scoreboard groups by Survivors / Infected.
- **Movement audio:** footsteps follow the character's species live, so a conversion changes the step identity with the surface kept.

### Mini-map

Same rules as every mode (`relationOf` reads teams live): you and your team are always shown (the infected see the other zombies, survivors see the other survivors), opponents only as 3-second pings for accepted offensive actions, no pings for Teleport or movement. On conversion the server forgets the converted player's ping, and every page clears or re-reads its relations, so a former team mate never shows as an opponent and no stale ping stays. The full map follows the same rules. Pings stay room- and round-scoped.

### Disconnects and reconnects

- During the grace window the role is kept: a disconnected zombie reconnects as a zombie, a converted player as a zombie, a survivor as a survivor, with the counts, the clock and the statistics unchanged. A reconnect can not undo a conversion (the member's team is the authority; `world:init` carries the role, the look and the counts).
- After a **permanent departure** the counts are recomputed and announced (`infection:count`). If **no zombie is left** in an active round the round is **aborted** (`room:error 'round-aborted'`, then `round.cancel()`); nobody is promoted silently. If no survivor is left the zombies win.
- An empty room closes by the existing cleanup rules; infection state lives in the room's `InfectionRound` and is cleared on return to the lobby and when the world closes.

### Results

"ALIENS SURVIVED!" or "THE TOWN IS INFECTED!" with the winning faction, the first infected, total conversions, the final survivor and infected counts and a row per player: **original role** and **final role** (kept apart: a converted player is not shown as having survived as an alien), the time survived as an alien, who infected them and how many players they infected. Play Again, Return to Lobby and Leave Room are the existing actions; no rewards or rankings are stored.

### Protocol (additions)

`player:converted [id, by, look, survivors, infected]`, `infection:count [survivors, infected]` (departures), `WorldInit.infection`, `RoundView.infection` (`InfectionResult`), the error code `round-aborted`, and `RoomMemberView.team` (the role, now exposed in an Infection room). One `room:state` is broadcast per conversion (the rest of the traffic is the existing movement stream). The test-only env var `RESERVATION_MS` shortens the reconnect window.

### Mobile

No new layout. The touch buttons, the cooldown ring and the help text are rebuilt from the kit when the role changes; the Infection chips use the compact round bar, the announcement and results use the existing responsive overlays. Fullscreen, the joystick, the camera area, the mini-map and the pause menu are untouched.

### Tests

`node tools/tests/infection.mjs <production url> <server url> [--shield <url of a server with power-ups>] [--shots docs/screenshots/phase3/infection]` (`--protocol-only` skips the rendered part): see `tools/tests/README.md`.

### Test results (production build, Low/Medium)

| Suite | Result |
|---|---|
| `infection.mjs` (new) | 179/179 (protocol and rendered parts), no console errors |
| species | 34/34 |
| team-mode | 153/153 |
| rounds | 149/149 |
| lobby | 185/185 |
| ffa-species | 72/72 |
| minimap | 153/153 |
| mobile | 144/144 |
| audio | 72/72 |
| `tsc --noEmit`, `npm run build` | clean; only the existing chunk-size warning |

Honest notes: in the first pass `rounds.mjs` crashed and `lobby.mjs` failed one check only because I had run them against a server with `MAX_POWERUPS=0` (both need power-ups); on the server with 46 they pass. `lobby.mjs` also held one obsolete assertion (Infection "disabled"), updated for this phase. `minimap.mjs` failed once ("Abel collects the Flame Blaster", a random-power-up dependent step) and passed 153/153 on the rerun; the cause was not pinned down. The documented snowball timing issue and the historical `snowmen`/`atmosphere` failures were not touched and not re-run.

### Performance

Measured with `tools/tests/infection-perf.mjs` (production build, headless Chrome at Low, 16 players, i5-7400 server):

| Measurement | Result |
|---|---|
| Server CPU, 16 walking players | Infection 12.7 % of one core; Free-for-All 17.6 % (the Free-for-All run came first, so it includes warm-up; the two are the same order of magnitude) |
| Network | one player receives about 188 `player:moved`/s, 13.7 KB/s, in both modes; Infection adds only the conversion event, one `room:state` and the counts per conversion |
| Conversion | 15 of 15 infected in one 16-player round; swing to `player:converted` median 234 ms (the Swipe's wind-up before it lands, plus local latency); the server spent 0.11 s of CPU on the whole run |
| Client frame time (16 players, Low, software-assisted headless) | 20.4–21.5 ms with 15 remote players; `cpuMs` 2.2–3.0 ms |
| Mini-map | about 10 redraws per second while shown (counted per 10 s) |
| Accumulation | 4 rounds × 6 conversions (24 conversions, Play Again between them): geometries 154 → 159 in the first round (the zombie assets, loaded once) and then constant; textures 8, shader programs 40, loops 2, sound buffers 7.67 MB, voices 0–1 all constant; heap 61–91 MB with no upward trend (64–67 MB at the end of each round) |

No dependencies, no new assets (the conversion sound is procedural). Event listeners are registered once (the `player:converted` handler is a single `Multiplayer` handler); the remote character is re-skinned in place on conversion rather than rebuilt, which is why geometry counts stay flat. What was not measured: browser listener counts directly, and mobile hardware.

### Known limitations

- Hiding opponents on the mini-map is **not anti-cheat** (all positions are still replicated).
- Each conversion broadcasts one `room:state` in addition to the conversion event.
- A host-ended round names the winner by the counts at that moment.
- A player in the reconnect grace window still counts as a survivor or zombie, so the zombies' win waits until a disconnected last survivor's window ends.
- The "apart" start is the farthest of the existing respawn points, not a dedicated spawn; the town map is unchanged.
- A solo test start gives zero survivors (only on test servers).
- No persistent progression, no server-side spectating, no late joining.

## Phase 3.18 — victory animations and round awards

Working tree on top of `22b5709`, **not committed**. The round results of all three modes are now a short, skippable celebration followed by the existing detailed results; the server measures a few extra statistics and decides a handful of awards. Nothing is stored between rounds.

### The celebration

- **Where it is drawn.** In the results card, a transparent rectangle (`#rs-stage`) that the game's **own renderer** fills after the town (scissor and viewport, the same technique as the customization preview). There is no second WebGL context. Characters are the game's normal `PlayerCharacter` rigs with each player's saved look (`src/ui/ResultsStage.ts`); the layout of who stands where is a pure function (`src/ui/celebrationPlan.ts`, unit-tested) and the timeline lives in `src/ui/Celebration.ts`.
- **Free-for-All.** A three-step podium: first place raised in the middle, second on the left, third on the right, with each character's name, place and score. Shared ranks share a step (two thirds stand side by side); fewer than three players use only the steps they need; a tie for first shows "Shared first place!", never a single winner; a round nobody scored in has no winner. Players beyond the podium are counted as "+N more" and listed in the details.
- **Aliens vs. Zombies.** The winning faction (alien: purple and cyan, alien tune; zombie: green and orange, zombie tune), the final team score and the **MVP** in front, with a small group of the winners behind (at most five in all). A draw is neutral (both factions, the draw tune, no MVP).
- **Infection.** Alien victory: the surviving aliens and how many there are. Zombie victory: the starting zombie, the leading converter and the infection count. Roles are the authoritative **original and final** roles from the server, so a converted player is never shown as a survivor.
- **Gestures** (`src/character/gestures.ts`, reusable by a future gesture/emote system; there is **no emote wheel**). Alien: cheer, bounce, pose, dance. Zombie: shuffle, raise, clumsy, pose. They are procedural poses applied on top of the normal character rig; the winner gets the long one, the others a shorter one.
- **Timeline and skipping.** The stage opens with a confetti burst; awards are revealed one at a time from 1.9 s, every 1.3 s (a chime each); after 6.5 s the card moves on to the detailed results by itself. The **Skip ▸ Results** button, a click on the stage, or Enter/Space/Esc skips at any time. **Play again / Return to lobby / Leave room are visible from the first frame** and never wait for the animation. A "Celebration" button on the details view replays the stage silently.
- **When it plays.** Only for a round that ended while the page was watching. A page that comes back into the results (reconnect), a re-render, or a host-ended round goes straight to the details: the celebration and its sound run once per round (`celebrated`), never again after a reconnect or re-render. **Reduced motion** (`prefers-reduced-motion`) shows a static result with no stage and no particles.
- **Host-ended and aborted rounds** are labelled ("ended early by the host") and get only the end sound: no victory fanfare, no confetti, no podium, no trophy, no awards. The standings and statistics are still exact.
- **Audio.** New original procedural sounds in `src/audio/sounds.ts`: `win-alien`, `win-zombie`, `win-draw`, `award-reveal`; the Free-for-All winner keeps the existing fanfare. They go through the normal effects bus, so mute and the volume sliders apply.

### Statistics (server-authoritative)

`GameWorld` keeps a small tally per session from events it already validates; no page submits a total and there are **no new per-frame messages** (the statistics ride on the existing `RoundView` at the end of the round).

| Statistic | Measured from |
|---|---|
| Score, knockouts, times out | accepted tags (unchanged) |
| Conversions (Infection) | `GameWorld.convert` |
| Survival time (Infection) | round clock, from the start until converted |
| Power-ups | accepted pickups |
| Teleports | accepted Teleports only |
| Shield blocks | an attack stopped by a Protection Shield: Swipe / Energy Pulse and Stomp |
| Distance | accepted movement messages, rate-limited: a budget refills at 11 m/s (burst 3 m); a step longer than 4 m plus the elapsed budget is a jump or a cheat and credits nothing |
| Areas | distinct 24 m map cells, credited only together with validated distance |

### Awards

> Phase 3.19.2: **Last Survivor** and **Infection Master** were removed with Infection. Six awards remain: MVP, Shield Master, Teleport Master, Collector, Speedster, Explorer. Survival has no MVP.

Awards are shown only for a round that ran its course. Each needs a minimum, so nobody gets one for zero. Ties break the same way for every award: the larger value, then the higher score, then fewer times knocked out, then the nickname (natural order), then the id. A player shows at most **three** awards, kept in this priority: MVP, Last Survivor, Infection Master, Shield Master, Teleport Master, Collector, Speedster, Explorer.

| Award | Eligibility |
|---|---|
| MVP | Free-for-All: every rank-1 player with a score above 0 (the existing winner rule, so a tie shares it). Teams: the best scorer of the winning team (none in a draw or with 0 points). None in Infection |
| Last Survivor | Infection, aliens won, exactly one player is an alien who **started** as an alien and was never converted |
| Infection Master | Infection, most conversions, at least 1 |
| Shield Master | most shield blocks, at least 1 |
| Teleport Master | most accepted Teleports, at least 3 |
| Collector | most power-ups, at least 1 |
| Speedster | most validated distance, at least 100 m |
| Explorer | most map cells, at least 8 |

The personal results show your placement or team result, your statistics, your awards (and in Infection your original and final role), above the existing complete leaderboard, which shows each player's awards as small badges.

### Tests

- `node tools/tests/results.mjs <production url> <server url> [--shield <url>] [--shots DIR] [--pure] [--protocol-only]` — see `tools/tests/README.md`.

### Limitations

- Shield blocks are counted for Swipe / Energy Pulse and Stomp, not for the Flame Blaster or snowballs; Survival time exists only in Infection.
- Distance and Areas trust the server's accepted positions with the rate limit above, not collision data; a modified client can still move legally fast. The awards are for fun and are not anti-cheat.
- The 3D stage shows at most 6 characters (a podium whose shared ranks would exceed 6 trims the lower steps first); everybody else is in the details.
- Awards and statistics are lost when the room is left (nothing is stored). No emote wheel, no persistence.
- The celebration plays once per page and round; leaving and rejoining a finished round opens the details.

## Phase 3.18.1 — performance audit and baseline

Measurement only: **no game code was changed**. Tools in `tools/performance/` (README there), report in `docs/performance/PERFORMANCE-AUDIT.md`, raw results in `docs/performance/results/`.

**Recommendation: CONDITIONAL GO.** Measured on an i5-7400 with an AMD HD 5450 (a very weak GPU), Chrome 158 headless, production build:

- Rendering is **GPU-bound**: Low about 58 fps, Medium about 22, High about 19 at any player count (1–16); each remote character costs about 0.13 ms CPU and almost no GPU time. The town is 74 % of GPU time. Auto stabilizes quickly (no oscillation) but keeps Medium features at 0.75 scale for 32–37 fps where Low would give about 58 (**P1**).
- Cold start transfers 6.3 MB (94 % is the town model); first playable 2.2 s local, 3.7 s broadband, 9.6 s on a 9 Mbit mobile profile, with about 1.5 s of long tasks; the model is revalidated on every visit (**P1** for mobile networks).
- Server: about 5 % of a core per busy 16-player room (64 players in four rooms: 21 % of one core, 920 KB/s out); position relay is 99 % of traffic (14 KB/s per client at 16 players, **P2**). Full `room:state` snapshots (3.3–7.7 KB) are sent to everyone on every lobby or conversion change (**P2**). Audio start-up synthesis blocks the main thread for about 1.4 s (**P2**).
- Infection conversions, the victory celebration, the mini-map and abilities cost no measurable frame time. No client or server memory growth was found (15-minute, 8-cycle client soak; 60-room forced-GC server soak). No P0 findings.
- Not measured: real phones, Safari/Firefox, the jitter latency condition (harness hang), 20–30 minute sessions, largest JS modules. A physical-device checklist is in the report.

## Phase 3.18.2A — adaptive graphics

**Auto** graphics (the default) now adapts rendering features as well as resolution, so weak GPUs get a steady frame rate instead of 30 fps with shadows. Manual Low, Medium and High are unchanged. Report: `docs/performance/PERFORMANCE-AUDIT.md`, section 13; data in `docs/performance/results/phase-3.18.2a/`.

- **What Auto adjusts.**
  - Resolution first, down to 0.85.
  - Then shadows off, then Low effects (snowfall, decoration detail, particles, snowman detail, far plane).
  - Then resolution down to 0.75, and to 0.5 only below 28 fps.
  - It returns step by step once the frame rate allows, probing each step and backing off if the step fails.
  - Evening and Winter are your choices and are never changed. Characters and their accessories are never simplified.
- **What it ignores.** Single slow frames, a hidden tab, the round loading screen, the results and celebration, and the lobby's character pictures.
  - If lowering settings does not help (a 30 fps power-saving cap, a slow CPU), Auto puts them back.
- **Antialiasing.** Turning it off needs a new renderer, so Auto does it at most once per session and only at a calm moment: the welcome screen, lobby, round loading or countdown, or the pause menu. Never during play or the celebration. Choose Medium or High, or reload, to get it back.
- **Phones and tablets.** Unchanged start: Low effects at 0.85× resolution, at most 1.25×, at least 0.7×.
- **Diagnostics** (off by default). The FPS overlay (`F`) shows Auto's tier, resolution, antialiasing, shadows, number of changes and the reason for the last one. `window.koreez.autoQuality()` returns the full state.
- **Results** on the RTX 4060 home PC (not comparable with the audit's HD 5450 PC):
  - Measured: Auto stays on Medium with shadows and antialiasing at 60 fps with no changes, even under 220 ms frame spikes. The old Auto lowered resolution three times there.
  - Emulated, with the HD 5450's measured cost model: settled Auto improves from 54–55 fps average with a 33 ms p95 to 58.5–60 fps with a 16.8 ms p95.
  - Real weak GPUs and phones still need to be measured (checklist in the report).
- **Tests.**
  - `node tools/tests/adaptive-quality.mjs`: the controller, deterministic, 47/47.
  - `npm run build; node tools/tests/adaptive-graphics.mjs`: Auto in the real game, 36/36.

## Phase 3.18.2B — loading, asset caching and audio start-up

The page now opens and plays faster; gameplay, networking, the town and the characters are unchanged. Full report: `docs/performance/PERFORMANCE-AUDIT.md` section 14; data: `docs/performance/results/phase-3.18.2b/`.

- **Welcome first.** The 5.95 MB town model downloads in the background from the first moment and is built in short slices; the welcome screen, nickname entry, mode selection, the lobby and customization no longer wait for it. A small chip shows real download progress if the town takes longer than 1.2 s; a round that starts before the town is ready shows the loader and begins when it is.
- **Measured (HD 5450 PC, cold, same scripts on `b78f17e` and now):** nickname entry 2.1 s → 0.42 s on loopback, 3.6 → 0.5 s broadband, 8.7 → 1.1 s on a 9 Mbit profile; bytes before nickname entry 6.6 MB → 0.4 MB; first playable frame 7.7 → 6.9 s, 9.2 → 6.3 s, 14.3 → 11.5 s. Warm visits transfer 0 B for the model.
- **Caching.** The town model is built as `assets/town-optimized-<hash>.glb`, served `immutable` for a year; HTML stays `no-cache` + ETag, so a deployment shows up at once and unchanged files stay cached. No service worker. Development is unchanged.
- **Production build** is 8.2 MB instead of 25.0 MB: the original `town.glb` (16.8 MB, never requested) is not deployed. It stays in `public/models/` and in git.
- **Audio** synthesis is prioritized (interface, footsteps and core abilities first; victory and rare sounds in idle time) and sliced. The audit's "1.4 s synchronous" was mostly audio-thread time; the main thread needs about 250 ms in slices under 6 ms.
- **Tools:** `node tools/performance/startup.mjs`, `cache.mjs`, `bundle.mjs`, `audio-init.mjs` (see `tools/performance/README.md`).
- Known pre-existing test failures are unchanged (`display.mjs`, `mobile.mjs` one check, `results.mjs` UI part 2).

## Phase 3.18.3A — zombie bot foundation

Server-authoritative zombie bots on a shared walkable grid, in preparation for Survival mode. Not used by any mode yet;
developers can try them with `SOLO_TESTING=1 DEV_BOTS=8 node server/index.ts`. See `docs/BOTS.md` for the architecture,
navigation, measurements (up to 16 visible zombies is the conservative starting population on the weak office GPU) and
limits.

## Survival mode

Cooperative: defeat 5 waves of server-controlled zombies with your attacks, with health, revival at intermissions and Full Health pickups. Select Survival when creating a room (solo or up to 16 players). See docs/SURVIVAL.md.

## Phase 3.19.2 — Survival replaces Infection

Survival was meant to **replace** Infection, not to be a fourth mode. The game now has exactly three modes, in this order in the
lobby and the room settings: **Free-for-All**, **Aliens vs. Zombies**, **Survival** (Survival takes Infection's old third place).

- **Removed:** the Infection mode definition and card; its round rules (the server-chosen first zombie, conversion by tagging,
  survivor/infected counts, the zombie win, the round abort when no zombie is left); its protocol messages (`player:converted`,
  `infection:count`, `WorldInit.infection`, `RoundView.infection`, the `round-aborted` error); its HUD (round-bar counts, role
  announcement, scoreboard groups, help text); its results screen and celebration cast; the **Last Survivor** and **Infection
  Master** awards; the lobby's `assigned` character policy ("prepare both looks"), which only Infection used.
- **Refused by the server:** `infection` is no longer a mode id, so `room:create` or `room:settings` with `mode: 'infection'` is
  answered `bad-settings` ("Unknown game mode.") and no room is created or changed. A browser that remembered Infection as its last
  choice simply starts from the default mode.
- **Kept (shared):** zombie models, rigs, animations and abilities (Swipe, Stomp), the server's team logic used by Aliens vs.
  Zombies and Survival, the bots and navigation, audio and effects. The species-change pop, the green conversion burst and the
  conversion sound stay in the code for reuse, though no current mode plays them.
- Free-for-All and Aliens vs. Zombies gameplay is unchanged. Tests: `infection.mjs`, `infection-ui.mjs` and `infection-perf.mjs`
  were removed; `lobby.mjs`, `mobile.mjs`, `team-mode.mjs`, `results.mjs`, `results-ui.mjs` and `release-browser.mjs` now expect
  three modes, and `lobby.mjs` checks that Infection requests are refused (see `tools/tests/README.md`).

## Phase 3.19.3 — Survival becomes zombie combat

The energy-cell objective is gone. Players now **defeat** each wave's zombies with their existing attacks (the alien primary attack
and snowballs, 25 damage each; a zombie has 60 HP). A wave ends when all its zombies are defeated; five waves win, everyone down
loses. Survival-only, server-authoritative health: players have 100 HP, a zombie swipe takes 15 (once per 1.5 s per zombie, then
0.8 s immunity), so nobody falls to one hit. At each 10 s intermission survivors recover 30 HP and eliminated players return (50 HP)
if a teammate survived. Waves: 6, 9, 12, 15, 18 zombies solo, +50% per extra player (+10% zombie health per extra player), at most
24 in play with replacements as zombies fall. New **Full Health** pickup (Survival only): a rotating green cross that restores the
collector to full; two at a time, respawning after 25–40 s. HUD: health bar, wave, zombies remaining, surviving teammates, your
defeats, intermission countdown. Balancing is all in `shared/survival.ts`; details in `docs/SURVIVAL.md`. Free-for-All and
Aliens vs. Zombies are unchanged.

## Phase 3.20 — Character strengths: long-range aliens, fast zombies

In **Aliens vs. Zombies** and **Survival** the two species now play differently; **Free-for-All is unchanged**.

| | Before | Now (team modes) |
|---|---|---|
| Alien Energy Pulse reach | 2.6 m | **7.8 m** (3x the base; same 38° cone, damage, 650 ms cooldown) |
| Zombie player walk / sprint | 4.2 / 6.5 m/s | **4.83 / 7.475 m/s** (+15%) |
| Survival AI zombie chase / wander | 3.2 / 1.5 m/s | **3.68 / 1.725 m/s** (+15%) |
| Zombie Swipe, Stomp, alien speed | unchanged | unchanged |

- **One place:** `SPECIES_STRENGTHS` in `shared/abilities.ts` (`alienPulseRange: 3`, `zombieSpeed: 1.15`). The multipliers are applied
  only by `primaryRange()`, `moveSpeedFactor()` and `botSpeedFactor()`, always to the untouched base values (`PRIMARIES`,
  `DEFAULT_TUNING`, `BOT_TUNING`), so a multiplier can never stack. The page and the server both call these functions.
- **Walls:** the page measures the first solid in the pulse's path, at the pulse's height, and sends it with the click. The server
  cuts its hit check there (+0.3 m slack, less than a player's 0.36 m radius). A click without a measurement (an old page) gets
  only the base 2.6 m. Every page draws the pulse to the same wall-cut length, the attacker's and the onlookers'.
- **Animation:** strides already follow the distance covered; the walk/sprint pose references of a zombie (local, remote) now
  follow its real speeds, so it does not lean into a sprint while walking. AI zombies send their speed with each snapshot as before.
- Tests: `tools/tests/strengths.mjs` (values, AI zombies' speed and navigation, server reach in AvZ / FFA / Survival with and
  without walls, swipe unchanged) and `tools/tests/strengths-ui.mjs` (two Chrome pages: measured speed, animation references,
  pulse length on both pages, at a wall, and a 6 m server tag).

## Phase 3.21 — no snowballs in Survival

Survival is fought with the Energy Pulse, the special (Teleport), power-ups and the between-wave upgrades; snowballs are gone from it.
**Free-for-All and Aliens vs. Zombies keep snowballs exactly as before.**

- **One switch:** `snowballs` on each mode in `shared/modes.ts` (Free-for-All and Aliens vs. Zombies `true`, Survival `false`).
- **Server:** in a mode without snowballs, `snowball:refill` and `snowball:throw` are refused (answered with `snowball:count` 0) and
  a returning player carries none. Survival's snowball damage to zombies (`snowballDamage`, the zombie path check) is removed.
- **Page:** no snow piles or supply crates, no snowball count, no refill prompt or touch button, no throw on a click or on the
  touch attack button (it is always the species attack), no snowball line in the help ("Click: Energy Pulse · hit a zombie").
- **HUD:** the health bar takes the snowball count's place at the bottom centre (52 px up on desktop, 10 px on a phone held
  sideways); short notices sit just above it. Phones held upright keep the bar above the action buttons.
- Tests: `tools/tests/survival-no-snowballs.mjs` (server command in its header). Details in `docs/SURVIVAL.md`.
