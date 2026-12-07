# MagicTown (Koreez Town) — development checkpoint after Phase 3.9.5

**Checkpoint date:** 2026-12-08. **Branch:** `main`, remote
`https://github.com/ArsenDev96/MagicTown.git`. **App version:** `koreez-town` 0.2.0.

This document is the handover for continuing development on another computer. It sums up
what's built, how it fits together, how to set up a machine, how to test, and what's left.

- [`README.md`](README.md) holds the detailed notes for every phase.
- [`tools/tests/README.md`](tools/tests/README.md) describes the regression tests.

**Status:** Phase 3.9.5 (Christmas decoration improvements and interactive snowmen) is
**complete**: implemented, tested and documented. **Nothing after Phase 3.9.5 has been
started.** Everything under "Recommended next phases" is **planned, not implemented**.

---

## 1. Completed phases

| Phase | What it added | Status |
|---|---|---|
| 1 | Koreez mascot walking through the low-poly town (Sketchfab GLB), third-person camera, collisions | ✅ done |
| 1.1 | Performance pass: optimized KTX2 map, Auto/Low/Medium/High quality, cached shadows | ✅ done |
| 2 | Real-time multiplayer (Socket.IO), no accounts, in-memory server | ✅ done |
| 3.0 | Woodcutter axe for every player, swing animation | ✅ done |
| 3.1 | Knockout arena: axe tags, cartoon stars, 3 s respawn, scores | ✅ done |
| 3.2 | Jumping and sprinting | ✅ done |
| 3.3 | Elevated surfaces: benches, vehicles, containers; walking off edges | ✅ done |
| 3.4 | Welcome screen and player nicknames | ✅ done |
| 3.5 | Power-ups: Speed Boost, Super Jump, Protection Shield, Mystery Box | ✅ done |
| 3.5.1 | Rooftop movement fix | ✅ done |
| 3.6 / 3.6.1 | Flame Blaster power-up and its tagging | ✅ done |
| 3.7 | Overhead nickname labels | ✅ done |
| 3.8 | Character customization and the Christmas Collection | ✅ done |
| 3.9 | Christmas Town and Winter Mode | ✅ done |
| 3.9.3–3.9.4 | Animated environment (snowfall, glowing lights) and Evening Mode | ✅ done |
| **3.9.5** | **Better Christmas decorations; interactive snowmen synchronized in multiplayer** | ✅ **done (this checkpoint)** |

---

## 2. Architecture

**Stack:**
- **Browser:** Vite 8 + TypeScript 7 + three.js r187 + plain HTML/CSS.
- **Server:** Node.js + Socket.IO 4.8, run directly as TypeScript (Node's type stripping).
- No frameworks, physics engine, database or accounts. Everything is procedural apart from
  the town GLB.

```
index.html            page shell: canvas, HUD, welcome/customize screens, pause menu, credits
src/main.ts           wiring: renderer, town, player, camera, input, network, HUD, debug hooks (window.koreez)
src/core/             renderer wrapper, quality presets (quality.ts), Auto quality, FPS/perf sampler
src/world/            GLB loading (Town.ts), ground heightfield, collision world, sky/light/fog (Environment.ts)
src/world/seasons/    Christmas Town layer: winter materials, roof snow, road snow, decorations, batching
src/world/seasons/snowmen/   interactive snowmen: model, rig, choreography, snow puffs (Phase 3.9.5)
src/world/atmosphere/ snowfall, animated glow, lit windows, Evening Mode layer (Phases 3.9.3–3.9.4)
src/character/        player state, movement controller, mascot, axe, cosmetics
src/camera/           third-person orbit camera with collision avoidance
src/controls/         keyboard, mouse (Pointer Lock), touch
src/net/              Socket.IO client, remote players, interpolation
src/fx/               knockout stars, power-up and flame effects
src/ui/               HUD, welcome/customize screens, setting toggles
shared/               code used by both browser and server: protocol, nicknames, cosmetics, power-ups, snowmen, spawn spots
server/index.ts       the multiplayer server (HTTP + Socket.IO, in-memory state)
public/models/        town.glb (original) and town-optimized.glb (KTX2), both unchanged since Phase 1.1
tools/                dev launcher, benchmark, bots, spot generators, texture optimization, tests/
docs/screenshots/     review screenshots per phase
```

### Frontend

- **Rendering.** One `WebGLRenderer`, one scene, one camera.
  - The town is the GLB. Colliders, the ground heightfield and the ceiling grid are derived
    from its geometry at load.
  - Shadows: cached on Low/Medium, dynamic on High.
- **Christmas Town** is a reversible visual layer.
  - Winter material clones are switched in place, alongside batched procedural decorations
    and snow.
  - Switching it off restores the original materials and hides the layer.
  - It never changes collisions or gameplay.
- **Interactive snowmen** are separate from the static batches: one rigged mesh per snowman,
  plus a shared pool of snow-puff particles.

### Multiplayer server

- **Development:** `npm run dev` runs Vite on 5173 (LAN-exposed) and the multiplayer server
  on `127.0.0.1:3001`. Vite proxies `/socket.io`.
- **Production:** `npm start` runs one server that serves `dist/` and Socket.IO on one
  origin. The port is `PORT` (default 3000); it listens on `HOST` (default `0.0.0.0`).
- **State** is in memory only: players, scores, power-ups and fallen snowmen are forgotten
  on restart.
- **Validation and trust.** The server checks payloads, rate limits, reach and facing.
  Positions are client-reported; there's no anti-cheat, by design.

---

## 3. Environment and graphics settings

**Quality presets** (`src/core/quality.ts`). The default is **Auto**, which picks and adjusts
the level.

| | Low | Medium | High |
|---|---|---|---|
| Max pixel ratio | 0.75 | 1 | 2 |
| Antialias | off | on | on |
| Shadows | off | 1024², cached | 2048², dynamic |
| Far plane | 170 m | 300 m | 420 m |
| Christmas decoration layers | core + low | core + detail | core + detail |
| Snowflakes | 260 | 650 | 1,200 |
| Snowman model / puff pool | 1.0–1.3k triangles / 64 | 2.5–2.9k / 160 | 2.5–2.9k / 240 |

**Looks.** Winter Mode and Evening Mode are independent local preferences, giving four
looks: Classic or Christmas, each by day or evening.

| Setting | Default | Saved in `localStorage` | URL override (not saved) |
|---|---|---|---|
| Quality | Auto | `koreez-town.quality.v2` | `?quality=auto\|low\|medium\|high` |
| Winter Mode | on (`DEFAULT_ENVIRONMENT` in `src/world/seasons/environmentMode.ts`) | `koreez-town.environment.v1` | `?env=christmas\|classic` |
| Evening Mode | off (`DEFAULT_EVENING`, same file) | `koreez-town.evening.v1` | `?evening=1\|0` |
| Map | optimized, falls back to original | — | `?map=optimized\|original` |
| Nickname / appearance | — | `koreez-town.nickname` / `koreez-town.look` | — |

---

## 4. Character customization (Phase 3.8)

- **What's available.** Everything is procedural, cosmetic only and free:
  - 8 body colours;
  - 9 hats, 4 glasses, 5 face items, 7 clothing items and 4 back items;
  - 8 costume presets: Original, Santa Claus, Christmas Elf, Reindeer, Snowman, King, Cowboy
    and Cool Koreez.
- **Code.**
  - Registry and validation: `shared/cosmetics.ts`.
  - Models: `src/character/cosmetics/`.
  - UI: `src/ui/Welcome.ts` and `src/ui/CharacterPreview.ts`.
- **In use.** The look is chosen on the welcome screen or during play (`C`, or the
  **Customize** button). It's sent to everyone with `player:look` and saved in
  `localStorage`.

## 5. Power-ups (Phases 3.5–3.6.1)

Six collectibles float in the town (`MAX_POWERUPS`). The server decides pickups and respawns
them 10–20 s later. All numbers are in `shared/powerups.ts`.

| Power-up | Effect | Lasts |
|---|---|---|
| Speed Boost | ×1.35 walking/sprinting speed | 10 s |
| Super Jump | 5.5 m jump peak (onto roofs) | 15 s |
| Protection Shield | can't be tagged | 8 s |
| Mystery Box | one of the three above, picked by the server | — |
| Flame Blaster | replaces the axe; magic flames tag at up to 3.6 m | 15 s |

## 6. Christmas decorations (Phases 3.9 and 3.9.5)

- **What's in town.**
  - Snow on the roofs, ground, trees and props.
  - A big Christmas tree with 16 presents, ten small trees, and Santa's sleigh.
  - Lights, wreaths and garlands on 24 buildings, and garlands on the street lamps.
- **Phase 3.9.5 improvements:**
  - trees: layered tiers, snow on the tips, evenly spread ornaments;
  - gifts: lids, ribbons and bows;
  - sleigh: curved body with gold trim and scrolls, curled runners;
  - wreaths: fuller, sitting flush, with the porch wreath centred on the actual door;
  - garlands: bushier, hanging from hooks under the eaves.
- **Code.**
  - Shapes: `src/world/seasons/christmasProps.ts`.
  - Placement: `placements.ts` and `ChristmasTown.ts`.
  - Batching: `decorBatch.ts`, per material, layer and area.
- **Rules.**
  - The decorations are static: no textures and no lights.
  - They're non-blocking: no collision, by design.

## 7. Interactive snowmen (Phase 3.9.5)

- **Click.** Click a standing snowman within 9 m (Winter Mode, while playing) and it knocks
  over:
  - it wobbles, then the head and middle ball tumble off;
  - the hat flips away, the carrot pops out, the scarf slides down and the arms drop;
  - snow puffs burst out and the bottom ball slumps into a pile.
- **Rebuild.** After 10 s the parts fly back; the snowman stands again at 11.8 s.
- **Effect on the game.** Decoration only: no points, no collision.
- **Code.**
  - `shared/snowmen.ts`: the 7 spots (stable ids = index), timings, reach and id
    validation.
  - `src/world/seasons/snowmen/snowmanModel.ts`: the model; one geometry with a part index
    per vertex.
  - `snowmanAnim.ts`: the choreography, a pure function of the time since the fall, seeded
    by the id.
  - `InteractiveSnowmen.ts`: the meshes, the vertex-shader rig (`uParts[10]`), picking and
    state.
  - `SnowBursts.ts`: the pooled `Points` puffs.
- **Cost.**
  - Only snowmen that are moving are posed, and only while Christmas Town is shown.
  - Winter Mode off keeps the state but does no work.
- **Constants** (`SNOWMAN` in `shared/snowmen.ts`):

  | Constant | Value |
  |---|---|
  | `collapseMs` | 2000 |
  | `rebuildAtMs` | 10000 |
  | `rebuildMs` | 1800 |
  | `reach` | 9 (the server allows reach + 3 m) |

## 8. Multiplayer protocol

The full list is in `shared/protocol.ts`.
- **Client → server:** `player:move`, `player:swing`, `player:look`, `powerup:collect` and
  `snowman:hit`.
- **Server → client:** `world:init`, `world:count`, `player:left`, `player:ko`,
  `player:respawn`, `powerup:spawned`, `powerup:taken` and `snowman:state`, plus the
  existing player updates.

**Phase 3.9.5 changes:**
- **`snowman:hit`** (client → server, payload: snowman id).
  - Accepted only from a placed, active player within 12 m, while that snowman is standing.
    It's rate-limited.
  - Otherwise it's ignored silently, so a fall never restarts or duplicates.
- **`snowman:state`** (server → everyone, sender included): `[id, elapsedMs]`.
- **`WorldInit.snowmen?: [id, elapsedMs][]`** carries the active falls to late joiners. It's
  optional, so older servers still work.
- Connections without a valid nickname (`auth.name`) are refused with `bad-name`. This is
  unchanged since Phase 3.4.

## 9. Configuration

| Variable | Where | Default | Meaning |
|---|---|---|---|
| `PORT` | `npm start` | 3000 | production HTTP + Socket.IO port |
| `HOST` | `npm start` | `0.0.0.0` | listen address (LAN-exposed) |
| `MP_PORT` | `npm run dev` | 3001 | dev multiplayer server port (`127.0.0.1` only) |
| `MAX_PLAYERS` | server | 32 | player limit |
| `MAX_POWERUPS` | server | from `shared/powerups.ts` (6) | collectibles in town at once |
| `POWERUP_KINDS` | server | all | testing: only these kinds spawn, e.g. `flame,mystery` |
| `FLAME_RANGE` | server | from `shared/powerups.ts` (3.6) | Flame Blaster tagging reach (m) |
| `CHROME` | tests, benchmark | installed Chrome | path to `chrome.exe` for the browser tests |

Gameplay constants live in `shared/` (`powerups.ts`, `snowmen.ts`, `protocol.ts` limits),
movement tuning in `DEFAULT_TUNING` (`src/character/PlayerController.ts`), and the Christmas
defaults in `src/world/seasons/environmentMode.ts`. There are no `.env` files and no
secrets.

---

## 10. Setting up another computer

### Requirements

- **Node.js 22.18 or newer.** `package.json` `engines` requires it: the server runs `.ts`
  files directly. This checkpoint was built and tested with **Node 22.22.3** and
  **npm 10.8.2**. Node 22 LTS includes a suitable npm.
- **Git.**
- **Google Chrome**, for playing and for the regression tests.
- **Optionally, a GPU** for realistic performance. Without one, the game falls back to
  software rendering at lower FPS.

### Clone (first time)

```powershell
git clone https://github.com/ArsenDev96/MagicTown.git
cd MagicTown
npm install
```

### Update an existing clone

```powershell
cd MagicTown
git switch main
git pull --ff-only origin main
npm install
```

- `npm install` brings `node_modules` up to date with `package-lock.json`.
- npm 10.8 may strip the `libc` fields from `package-lock.json`. That change is harmless
  metadata: don't commit it. Undo it with `git restore package-lock.json`.

### Develop, build, run

```powershell
npm run dev       # Vite on http://localhost:5173 (+ LAN) and the multiplayer server on 127.0.0.1:3001
npm run build     # type-check client + server, then production build into dist/
npm start         # production: serves dist/ + Socket.IO on http://localhost:3000 (+ LAN)
```

- **Port.** Change it with `$env:PORT=8080; npm start` (PowerShell) or `PORT=8080 npm start`
  (bash).
- **Offline.** `npm run dev:client` starts Vite alone; the game shows Offline and is
  single-player.

### Play from another computer on the same network

1. **Start the host.** On the host, run `npm start` (or `npm run dev`). It prints LAN
   addresses such as `LAN: http://192.168.x.y:3000/`. With `npm run dev`, use Vite's
   `Network:` address on port 5173.
2. **Open the address.** Open it in Chrome on the other computer: the host's LAN IP, not
   `localhost`.
3. **Firewall (Windows host).** Allow Node.js for **Private networks** when asked, or run
   this in an administrator PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "Koreez Town" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   New-NetFirewallRule -DisplayName "Koreez Town (dev)" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
   ```
   The network profile must be *Private*. There's no HTTPS, so use a trusted network only.

### Regression tests

See [`tools/tests/README.md`](tools/tests/README.md). In short:

```powershell
npm install --no-save playwright-core@1.65.2   # test-only dependency, not in package.json
npm run dev                                     # terminal 1, keep running
node tools/tests/movement.mjs                   # terminal 2, one suite at a time
node tools/tests/winter-mode.mjs http://localhost:5173/ test-shots/winter
node tools/tests/atmosphere.mjs  http://localhost:5173/ test-shots/atmosphere
node tools/tests/snowmen.mjs     http://localhost:5173/ http://127.0.0.1:3001 medium
```

To benchmark, first build and serve the production build (`npm run build`, then `npm start`),
then run:

```powershell
node tools/benchmark.mjs "http://localhost:3000/?env=christmas&evening=0" hw medium my-label
```

The benchmark also needs `playwright-core`.

---

## 11. Test results at this checkpoint

**Run for Phase 3.9.5**, headless Chrome on an RTX 4060 PC, against the dev server:

| Suite | Result |
|---|---|
| `tools/tests/snowmen.mjs` | **30/30** on Low, Medium and High |
| `tools/tests/winter-mode.mjs` (Phase 3.9) | **22/22** |
| `tools/tests/atmosphere.mjs` (Phases 3.9.3–3.9.4) | **41/41** |
| `tools/tests/movement.mjs` | same wall stop, roof walk and bench landing with Winter Mode on and off (roof and bench vary a little between runs by timing, in either mode) |
| `npm run build` (both typechecks + Vite) | passes; 995.6 kB JS (287.1 kB gzipped), over Vite's 900 kB warning |

The four suites were run again from their new place in `tools/tests/` before this commit, and
passed with the same results.

Snowmen suite highlights:
- a real mouse click knocks a snowman over and sends exactly one `snowman:hit`;
- sync: the other player is within 16 ms, the late joiner within 11 ms;
- repeated clicks don't restart a fall, and the server ignores invalid or unnamed clients;
- Winter Mode off/on during a fall works;
- Classic players are unaffected, and there are no points;
- after 30 switches during falls: no GPU resource growth, the JS heap within 1 MB, no page
  errors.

Earlier phases' results are recorded in `README.md`. Their test scripts weren't preserved
(see section 14).

## 12. Performance (production build, route benchmark, compared with Phase 3.9.4)

**GPU, RTX 4060.** 60 FPS in every run (vsync cap).

| Look | Phase 3.9.4: draw calls / triangles / JS heap | Phase 3.9.5 |
|---|---|---|
| Christmas Day, Medium | 101 / 82.7k / 28.0 MB | 104 / 102.7k / 31.6 MB |
| Christmas Day, High | 214 / 134.6k / 28.2 MB | 219 / 159.2k / 31.8 MB |
| Classic Day, Medium | 82 / 29.5k / 23.6 MB | 83 / 29.6k / 23.6 MB |

**Software rendering (SwiftShader), Low, Christmas Day:**

| Build | Avg FPS | Draw calls | Triangles |
|---|---|---|---|
| Phase 3.9.4 | 22.7 | 94 | 55.1k |
| Phase 3.9.5 | 23.1 | 97 | 56.2k |

**Weak hardware.** Physical weak-GPU numbers exist only up to Phase 1.1 (AMD HD 5450). See
section 13.

## 13. Screenshots

All are in `docs/screenshots/`:

| Folder | Contents |
|---|---|
| `phase1.1/` | performance pass comparisons |
| `phase2/` | multiplayer |
| `phase3/` (files) | axe, knockout, jumping, nicknames, power-ups, Flame Blaster, overhead labels, customization |
| `phase3/christmas-town/` | Phase 3.9: Christmas Town and Winter Mode |
| `phase3/christmas-atmosphere/` | Phases 3.9.3–3.9.4: the four looks, snowfall, Evening Mode |
| `phase3/christmas-decorations/` | Phase 3.9.5: before/after pairs `01`–`09`, collapse sequence `10`–`14` (standing, collapsing, snow pile, rebuilding, rebuilt), a Low-quality fallen snowman (`15`) |

## 14. Known limitations

These are recorded and accepted for now. Nothing here is being fixed in this checkpoint.

- **No collision for decorations.** Players walk through the tree, the sleigh, the gifts and
  the snowmen. This is by design, so movement is identical in both modes.
- **Snowman animation uses procedural arcs, not physics.** Parts don't react to slopes, each
  other or players.
- **Snowman reach differs between client and server.** It's 9 m in the browser and 12 m on
  the server (9 m + 3 m slack for movement since the last position update), so a player
  running away can still knock over a snowman 10–12 m behind them.
- **No snowman cooldown.** A snowman can be knocked over again as soon as it has rebuilt.
  Fallen snowmen are forgotten when the server restarts.
- **The pause menu covers the screen centre while the cursor is free.** A snowman behind it
  can't be clicked until the cursor is captured.
- **Some cosmetic combinations clip.** Every item can be worn with every other one: a cape
  with a back item, or the Santa beard with a bow tie or bandana.
- **Overhead nicknames can overlap** when players stand side by side far away. Labels hide
  only behind the coarse building and camera boxes, not behind fences or cars.
- **Weak physical GPU testing is incomplete.**
  - Only the Phase 1.1 build was measured on a weak physical GPU (HD 5450).
  - Phases 3.9–3.9.5 were measured on an RTX 4060 and on SwiftShader.
  - A modern office iGPU (Intel UHD/Iris Xe, AMD Vega) and HiDPI displays were never
    measured.
- **Vite bundle-size warning.** 995.6 kB minified, over the 900 kB warning limit. There's no
  code splitting.
- **Multiplayer was tested on one PC only.** Multiple browser windows, including over the
  LAN IP. Real multi-computer play over Wi-Fi hasn't been tested.
- **Trust.** Positions are client-reported. There's no lag compensation or anti-cheat, and
  the Flame Blaster's wall check is reported by the sender.
- **Christmas Town visuals:**
  - snow falls through porch roofs;
  - windows vary per facade, not per window;
  - there's no real lamp lighting, only decals;
  - feet sink about 10 cm into the roof snow.
- **One-time costs:** building the Christmas layer on the first switch from a Classic start
  (60–110 ms); compiling the other snow material set on the first Low ↔ other switch.
- **State is in memory only.** Scores, power-ups and snowmen reset when the server restarts.
- **No HTTPS.** Use it on a trusted local network only.
- **Nickname edge cases.** Mixed-script look-alikes count as different names, and length
  counts code points.

Each phase's full list is in `README.md` (`### Phase … limitations`) and `## Known
limitations`.

## 15. Outstanding issues

These aren't bugs in the game, but they're worth knowing:

- **Test scripts for Phases 1–3.8 were not preserved.** They lived in temporary folders that
  no longer exist. Only their results in `README.md` remain. Regression coverage for those
  phases relies on the four preserved suites, `tools/benchmark.mjs` and manual play.
- **No automated test runner or CI.** The suites are run by hand against the dev server, one
  at a time.
- **`playwright-core` is a manual install** (`--no-save`). `npm install` or `npm ci` removes
  it.
- **The movement check is timing-based** (keys held for wall-clock time), so it's compared by
  eye. On a busy machine the bench jump can overshoot the bench: run it on an idle machine.
- **The README title** lists most phases but not every sub-phase. The section headings are
  complete.

---

## 16. Recommended next phases (planned, not implemented)

None of the following exists in the code yet.

1. **Audio system and sound effects.** Footsteps, axe swing and tag, power-up pickup, flame,
   snowman collapse, ambient winter/evening, and a mute/volume setting.
2. **Mini-map.** Top-down town outline, players, power-ups and points of interest.
3. **Player communication and gestures.** Quick emotes and gestures (wave, cheer), and
   possibly preset chat phrases.
4. **Multiplayer game modes.** Timed rounds, team tag, capture-the-gift or snowball modes on
   top of the knockout arena.
5. **Additional maps.** A loader for more GLB towns, with per-map spawn and power-up spots
   (the existing generators in `tools/` can be reused).
6. **More interactive environment objects.** For example lamps, doors, gifts and bells. The
   snowmen pattern (shared ids, server-timed state, pure-function animation, `world:init`
   for late joiners) is the template.
7. **Weak-device performance, where needed.** Measure a physical office iGPU and a weak
   laptop first; then consider code splitting (bundle warning), a lighter Christmas layer on
   Auto/Low, and fewer draw calls.

---

## 17. Checkpoint verification

- **Map files unchanged:**
  - `public/models/town.glb` and `town-optimized.glb` are byte-identical to the previous
    commit (git blob `06e313f6…` and `7e5bd1ab…`);
  - the original `town.glb` is still the untouched Sketchfab download.
- **Attribution present.** "Low_poly Small_town" by Riyan, CC BY 4.0, is credited in the game
  (`index.html` credits) and in `README.md`. CC BY 4.0 allows redistribution and adaptation
  with attribution, which is given.
- **Repository contents:**
  - all screenshots are renders of the game;
  - the repository is public on GitHub;
  - no credentials, keys, `.env` files or personal data are in the repository.
- **Lockfile.** The npm-metadata-only change to `package-lock.json` was reverted; no
  dependency changed in this phase.
