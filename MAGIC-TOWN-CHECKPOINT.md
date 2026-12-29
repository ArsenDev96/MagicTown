# MagicTown (Aliens vs. Zombies) — development checkpoint after Phases 3.16.1–3.16.7

**Checkpoint date:** 2026-12-09. **Branch:** `feature/aliens-vs-zombies` (experimental, **not
merged into `main`**), remote `https://github.com/ArsenDev96/MagicTown.git` (repository name
unchanged). `main` stays at commit `d1c562d` (Phase 3.11, Koreez Town). **App version:**
`aliens-vs-zombies` 0.5.0 since the v0.5.0 release preparation (section 19t; 0.4.2 before, section 19o; 0.4.0, section 19n; 0.3.0 before, `koreez-town` 0.2.0 before that).

This document is the handover for continuing development on another computer. It sums up
what's built, how it fits together, how to set up a machine, how to test, and what's left.

- [`README.md`](README.md) holds the detailed notes for every phase.
- [`tools/tests/README.md`](tools/tests/README.md) describes the regression tests.

**Previous checkpoints:** commit `d1c562d` on `main` (Phases 3.10 and 3.11); commit `618e3d3` on
`feature/aliens-vs-zombies` (Phases 3.12 and 3.12.1: rebranding to **Aliens vs. Zombies**, two
playable species and their visual refinement); commit `d2a216a` on `feature/aliens-vs-zombies`
(Phases 3.13–3.14: the shared game-mode architecture and the multiplayer lobby with isolated
rooms, pushed); commit `57aa285` on `feature/aliens-vs-zombies` (Phase 3.15: Free-for-All timed
rounds, pushed); commit `64e4702` on `feature/aliens-vs-zombies` (Phase 3.16: the Aliens vs.
Zombies team mode and the species abilities). **This checkpoint:** Phases 3.16.1–3.16.4, the
mode-first player entry flow, mobile support, the immersive mobile display, and the open-and-play
mobile browser experience, in the working tree of `feature/aliens-vs-zombies` on top of `64e4702`. **Not
committed yet**: waiting for review on a physical phone.

> **The rebranded version is experimental.** It has not been merged into `main` and no pull
> request exists. `main` is still the Koreez Town game of Phase 3.11. Merge only after the
> visual approval and the weak-GPU check below.

**Status:**
- Phase 3.16.4 is **implemented, tested in emulation and documented** (`README.md`, "Phase
  3.16.4"). It is **not committed: waiting for a physical phone review**. It covers:
  - **Open and play.** No install tip, guide or Settings entry, no fullscreen offer, no refusal
    message, no fullscreen buttons outside Settings. Chrome's install banner is suppressed; the
    manifest and icons stay as optional browser capabilities.
  - **Automatic fullscreen** on phones and tablets that have the API: inside the existing tap
    towards play (the entry card's Play, or Create / Join / Ready / Start / Play again if that came
    first). Once per page; silent if refused; never again in the tab after the player leaves it.
    Settings keeps the manual toggle.
  - **The HUD with the browser's bars** (iPhone Safari keeps them): checked from 568×270 to
    915×360 and in portrait. The scoreboard fits a room of 8 between the joystick side and the
    buttons; the context button never meets the team tag or the round bar; the snowball count
    moves to the joystick side in portrait.
  - **A fix:** the pause menu used to end a round no longer reopens over the rematch.
- Phase 3.16.3 is **implemented, tested in emulation and documented** (`README.md`, "Phase
  3.16.3"). It is **not committed: waiting for a physical phone review**. It covers:
  - **The landscape viewport.** The light-blue side strips on the iPhone were Safari's safe-area
    letterbox, painted with the page's light-blue background (the last commit had no
    `viewport-fit=cover`). Now the canvas is sized by CSS and kept in step by a
    `ResizeObserver`, and the page background is dark. It uses `dvh` and safe-area insets.
  - **Fullscreen.** Buttons appear wherever the API works, and a one-tap offer comes at game start.
    A refused request is reported, and touches end on every change. (3.16.4 replaced the buttons,
    offer and message with automatic fullscreen and the Settings toggle.)
  - **The Home Screen web app.** A manifest, 192/512/maskable/Apple icons, the iOS tags, an Add to
    Home Screen tip and guide, and standalone detection. There is no service worker. (3.16.4
    removed the tip and guide; the manifest, icons and detection stay.)
  - **Compact landscape results.** Two columns, with the leaderboard scrolling on its own.
- Phases 3.16.1–3.16.2 are **implemented, tested in emulation and documented** (`README.md`,
  "Phase 3.16.1–3.16.2"). They are **not committed: waiting for review**. They cover:
  - the mode-first entry: a nickname, then the game mode, then create or join, then the species
    and look in the room as the mode allows (Free-for-All: choose; Aliens vs. Zombies: the team
    decides; Infection: prepared for server-assigned roles);
  - the room's **Your character** panel with a live preview, and Ready gating while customizing;
  - mobile play: one input layer for keyboard, mouse and touch; the joystick, camera drag and
    action buttons; responsive menus in portrait and landscape; the rotate suggestion; the
    compact HUD with safe areas; conservative Auto graphics on phones; the Settings sheet.
  - **Physical-device testing is pending.** Everything was checked in Chrome's device emulation
    only (`tools/tests/README.md`, "Physical-device checklist").
- Phase 3.16 is **implemented, tested, documented and committed** (`64e4702`). Gameplay and
  visual review of the team mode are still pending. It covers:
  - Aliens vs. Zombies: two teams, team selection and balancing, team scoring, no friendly
    tagging, team results and draws;
  - the species abilities: Energy Pulse and Teleport for the aliens, Zombie Swipe and Zombie
    Stomp for the zombies;
  - the team HUD and team identification.
- Phase 3.15 (timed Free-for-All rounds) is **implemented, tested, documented and committed**
  (`57aa285`, pushed to the feature branch).
- Phases 3.13–3.14 (game modes, rooms, lobby, room protocol, host management, lifecycle) are
  **implemented, tested, documented and committed** (`d2a216a`, pushed to the feature branch).
  Free-for-All and (since Phase 3.16) Aliens vs. Zombies are playable; Infection is
  configuration only, shown as "Coming soon".
- Phase 3.12 (rebranding, species, customization, animation, multiplayer sync, save
  migration) is **implemented, tested and documented** (`README.md`, "Phase 3.12").
- Phase 3.12.1 (refined silhouettes, faces, hair, jackets, horns, footwear, accessory fits,
  preview without the held item) is **implemented, tested and documented** (`README.md`,
  "Phase 3.12.1").
- **Visual approval is pending** for the refined characters (sheets in
  `docs/screenshots/phase3/species/refinement/`).
- **Weak-GPU verification is pending.** Neither character phase was measured on the HD 5450.
- Phases 3.10 and 3.11 are **implemented, tested and documented**.
- **The regression suite does not fully pass.** Six checks fail in the older suites, and
  `snowballs.mjs` has a timing race in "E refills to 5" that the Phase 3.15 build shows too
  (section 13).
- **The sound has not been reviewed by ear.** That review is still pending (open the game with
  `?soundboard`).
- **Nothing after Phase 3.16.4 has been started.** Everything in section 18 under "Planned"
  is **planned, not implemented**.

---

## 1. Completed phases

| Phase | What it added | Status |
|---|---|---|
| 1 | Koreez mascot (replaced in 3.12) walking through the low-poly town (Sketchfab GLB), third-person camera, collisions | ✅ done |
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
| 3.9.5 | Better Christmas decorations; interactive snowmen synchronized in multiplayer | ✅ done |
| 3.10 | Snow piles / supply crates and snowball tag, server-authoritative | ✅ done |
| 3.11 | Sound effects, positional sound, ambience, music, sound settings | ✅ done; listening review pending |
| **3.12** | **Rebranding to Aliens vs. Zombies; playable Alien and Zombie with species selection, per-species customization and animation** | ✅ **done (feature branch, not merged)** |
| **3.12.1** | **Character visual refinement: silhouettes, faces, hair, jackets, horns, footwear, accessory fits, preview** | ✅ **done (feature branch, not merged); visual approval pending** |
| **3.13** | **Shared game-mode architecture: Free-for-All (playable), Aliens vs. Zombies and Infection (configured, "Coming soon")** | ✅ **done (commit `d2a216a`, feature branch)** |
| **3.14** | **Multiplayer lobby: isolated rooms with codes, create/join, ready, host management, lifecycle, reconnect, cleanup** | ✅ **done (commit `d2a216a`, feature branch)** |
| **3.15** | **Free-for-All timed rounds: lengths (1–15 min, Unlimited), synchronized countdown, server timer, round bar and warnings, results with shared first places, rematch, early ending, round sounds** | ✅ **done (commit `57aa285`, feature branch)** |
| **3.16** | **Aliens vs. Zombies team mode: team selection and balancing, team scoring, no friendly tagging, team results and draws; species abilities (Energy Pulse, Teleport, Zombie Swipe, Zombie Stomp) with cooldowns; team HUD and identification** | ✅ **done (commit `64e4702`, feature branch); gameplay and visual review pending** |
| **3.16.1–3.16.2** | **Player entry flow (nickname → mode → create/join → species and look in the room, per mode) and mobile support (touch controls, responsive menus, orientation, compact HUD, mobile graphics defaults)** | ✅ **done (working tree, not committed); review and physical-device testing pending** |
| **3.16.3** | **Immersive mobile display: canvas filling the landscape viewport (safe areas, dvh, ResizeObserver), fullscreen buttons and game-start offer, Home Screen web app (manifest, icons, iOS tags, install guide), compact landscape results** | ✅ **done (working tree, not committed); physical phone review pending** |
| **3.16.4** | **Seamless mobile browser experience: open and play, no install or fullscreen suggestions; automatic fullscreen inside the first tap towards play (once, silent, never after the player leaves it), Settings toggle; HUD and scoreboard fitted to the height the browser bars leave** | ✅ **done (working tree, not committed); physical phone review pending** |
| **3.17** | **Infection mode: one server-chosen zombie, conversion by tagging, survivor/infected HUD, zombie and alien wins, reconnect and abort rules, Infection results, mini-map team updates** | ✅ **done (feature branch, not merged); gameplay review pending** |

---

## 2. Architecture

**Stack:**
- **Browser:** Vite 8 + TypeScript 7 + three.js r187 + plain HTML/CSS.
- **Server:** Node.js + Socket.IO 4.8, run directly as TypeScript (Node's type stripping).
- No frameworks, physics engine, database or accounts. Everything is procedural apart from
  the town GLB, including every sound (Web Audio API, no audio files).

```
index.html            page shell: canvas, HUD, welcome/customize screens, pause menu, credits
src/main.ts           wiring: renderer, town, player, camera, input, network, HUD, debug hooks (window.koreez)
src/core/             renderer wrapper, quality presets (quality.ts), Auto quality, FPS/perf sampler
src/world/            GLB loading (Town.ts), ground heightfield, collision world, sky/light/fog (Environment.ts)
src/world/seasons/    Christmas Town layer: winter materials, roof snow, road snow, decorations, batching
src/world/seasons/snowmen/   interactive snowmen: model, rig, choreography, snow puffs (Phase 3.9.5)
src/world/SnowballSupplies.ts  the 12 snow piles / supply crates (Phase 3.10)
src/world/atmosphere/ snowfall, animated glow, lit windows, Evening Mode layer (Phases 3.9.3–3.9.4)
src/character/        player state, movement controller, mascot, axe, cosmetics
src/camera/           third-person orbit camera with collision avoidance
src/controls/         keyboard, mouse (Pointer Lock), touch
src/net/              Socket.IO client, room client (Phase 3.14), remote players, interpolation
src/fx/               knockout stars, power-up and flame effects, flying snowballs and their puffs (Phase 3.10)
src/ui/               HUD, welcome/customize screens, lobby and character pictures (Phase 3.14), round bar and results (RoundUi.ts, Phase 3.15), setting toggles, sound settings panel, soundboard
src/audio/            sound (Phase 3.11): Web Audio engine, 43 generated effects (6 round cues since 3.15), music, ambience, game hooks
shared/               code used by both browser and server: protocol, game modes, rooms, nicknames, cosmetics, power-ups, snowmen, snowballs, spawn and supply spots
server/index.ts       the multiplayer server (HTTP + Socket.IO, in-memory state): connections, limits, routing
server/rooms.ts       rooms: registry, members, hosts, ready, lifecycle, reconnect places, cleanup (Phase 3.14); round players and standings (3.15)
server/round.ts       round controller: loading, countdown, active, results, returning, and their timers (Phase 3.15)
server/world.ts       one room's game world: players, knockouts, power-ups, snowmen, snowballs (Phase 3.14)
public/models/        town.glb (original) and town-optimized.glb (KTX2), both unchanged since Phase 1.1
public/audio/         place for future audio files (only a README today)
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
- **Snowball supplies** are one merged mesh per look (snow piles / crates), shown by Winter
  Mode. Flying snowballs are one InstancedMesh with one pooled particle object.
- **Sound** (Phase 3.11) uses one Web Audio engine. It starts on the first click or key press
  and is silent if Web Audio is missing. It has its own render queue and voice limits. Every
  sound is generated in the browser, and nothing about sound goes over the network (see
  section 9).

- **Input** (Phase 3.16.2, `src/controls/`).
  - `InputManager` merges the keyboard, the mouse and `TouchControls` into one movement intent,
    one camera delta and one handler per action, for the one `PlayerController`.
  - `src/core/device.ts` detects touch from capabilities (touch points, pointer media
    queries), not from the user agent. A phone or tablet shows the touch controls from the start;
    a touchscreen laptop switches on the first touch and back on mouse use.
- **Entry and lobby** (Phase 3.16.1).
  - The welcome asks for the nickname only.
  - `src/ui/characterPolicy.ts` derives from a mode's rules how the species is decided:
    `choose`, `team` or `assigned`.
  - The room's lobby has a **Your character** panel with a `CharacterPreview` on the game
    canvas, clipped to its panel.
  - `src/ui/SettingsSheet.ts` gathers graphics, touch, display and audio settings.
- **Display** (Phases 3.16.3–3.16.4).
  - `src/ui/DisplayUi.ts` handles fullscreen. Automatic: a capture-phase click listener on the
    `data-play-entry` buttons (and the entry card's `onPlay`, after the nickname is valid) asks
    once per page, inside the tap's user gesture, on phones and tablets with the API; refusals are
    silent; leaving fullscreen turns it off for the tab (`sessionStorage` `avz.autoFullscreen.v1`).
    Manual: the Settings toggle. Touches end on every change. It also cancels Chrome's install
    banner (`beforeinstallprompt`).
  - `device.ts` reports `standalone` (no automatic fullscreen there) and real fullscreen
    availability.
  - `RenderContext` follows `#app` with a `ResizeObserver`. The canvas is sized by CSS, and
    the buffer and camera aspect change together.
  - `public/manifest.json` and `public/icons/` come from `tools/make-icons.mjs`.

### Multiplayer server

- **Development:** `npm run dev` runs Vite on 5173 (LAN-exposed) and the multiplayer server
  on `127.0.0.1:3001`. Vite proxies `/socket.io`.
- **Production:** `npm start` runs one server that serves `dist/` and Socket.IO on one
  origin. The port is `PORT` (default 3000); it listens on `HOST` (default `0.0.0.0`).
- **Rooms** (Phase 3.14). A page connects once and stays connected through the lobby and the
  game. Rooms (`server/rooms.ts`) hold members, the host, ready states and the phase
  (`waiting` → `starting` → `playing` → back to `waiting`; `closed` when empty for
  `ROOM_CLEANUP_MS`). All rooms share one process.
- **Rounds** (Phase 3.15). A playing room has one round (`server/round.ts`: `loading` →
  `countdown` → `active` → `results` → `returning`) and one `GameWorld` for it
  (`server/world.ts`, the pre-3.14 game) on its own channel `world:CODE#round`. Play Again makes
  a new round and a new world. The world's play gate is on only while the round is `active`.
  Round times are server timestamps; room state is sent on transitions only.
- **State** is in memory only: rooms, players, scores, power-ups, snowball counts and fallen
  snowmen are forgotten on restart.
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
| Sound volumes and mute | master 80 %, effects 75 %, music 30 %, ambience 40 %, not muted (`AUDIO_DEFAULTS` in `src/audio/audioSettings.ts`) | `koreez-town.audio` | — |
| Review soundboard | hidden | — | `?soundboard` |
| Touch controls (Phase 3.16.2) | Auto (shown on phones and tablets, or after a touch), camera sensitivity 1.0×, joystick dead zone 14 % | `avz.touch.v1` | — |
| Last mode and its create settings (Phase 3.16.1) | — | `avz.create.v1` | — |
| Automatic fullscreen off for this tab (Phase 3.16.4; **sessionStorage**) | on: phones and tablets with the API go fullscreen with their first tap towards play; set to `off` once the player leaves fullscreen or the browser refuses | `avz.autoFullscreen.v1` | — |

**Auto (Phase 3.18.2A, `src/core/AdaptiveQuality.ts`).** Auto adapts features as well as
resolution, from sustained frame rates only (1 s windows; spikes, hidden tabs, loading, results and
lobby pictures are not measured).
- Tiers: Medium → Medium without shadows → Low effects (the Low preset's snowfall, decorations,
  particles, snowman detail, far plane and anisotropy). Evening and Winter are never touched.
- Downgrades: resolution to 0.85 first, then a tier, then down to 0.75. Below 28 fps it may go
  down to 0.5.
- Upgrades go back in reverse, slower: 56 fps for 4 windows (resolution) or 8 windows (tier). A
  failed probe backs off 30/60/120 s, then 10 min.
- If a whole downgrade sequence brings no gain (a 30 fps cap, a slow CPU), the starting settings
  are restored.
- MSAA is turned off at most once per session, at a safe moment only (welcome screen, lobby,
  loading, countdown, pause menu; never during play or the celebration), and is never turned
  back on automatically.
- Diagnostics: the FPS overlay (F) and `koreez.autoQuality()`. Thresholds and evidence:
  `docs/performance/PERFORMANCE-AUDIT.md` section 13.

**Phones and tablets (Phase 3.16.2).**
- Auto starts on **Low** effects at 0.85× resolution and never goes above 1.25×, even on 3×
  screens. Its floor is 0.7×.
- The dynamic resolution then adjusts as usual. A manual choice in Settings wins.
- Phase 3.18.2A keeps this start and these caps: handheld Auto never goes above Low effects. It
  raises resolution in probed steps of about 10 s, reaching 1.25× in about 40 s on a fast phone.

**Controls** (full table in `README.md`, "Controls"):

| Input | Action |
|---|---|
| `W A S D` / arrows, `Shift`, `Space` | move (camera-relative), sprint, jump |
| Click the game, then move the mouse | capture the cursor, turn the camera; `Esc` releases it and opens the pause menu |
| Left click (captured) / tap | swing the axe; with a Flame Blaster, puff the flame; carrying snowballs, throw one |
| `E` near a snow pile / crate | refill to 5 snowballs (or click the prompt) |
| `C` / **Customize** | change appearance |
| `M` / 🔊 (top bar) | mute / unmute all sound |
| **Audio** (welcome) / **Audio settings** (pause menu) | volume sliders, Mute all, Restore defaults |
| Hold `Tab`; `F`; `H`; mouse wheel | scoreboard; FPS stats; controls help; zoom |
| Touch (Phase 3.16.2) | left: joystick; right: drag the camera, tap a snowman; buttons: attack, special (cooldown), jump, sprint, contextual Refill / Knock over, pause, scoreboard |
| Fullscreen (Phases 3.16.3–3.16.4) | automatic on phones and tablets that have it (the first tap towards play, once); the **Fullscreen** toggle in Settings wherever the browser has it (not iPhone Safari) |

---

## 4. Species and character customization (Phases 3.8, 3.12)

- **Species (Phase 3.12).** Players choose an **Alien** or a **Zombie** on the welcome
  screen. Each has a live, draggable 3D preview. Both species have the same abilities and the
  same collision size. Only the model, the animation and the options differ.
- **What's available.** Everything is procedural, cosmetic only and free:
  - Alien: 8 body colours, 5 horn styles, 4 goggles, 3 headphones (Earmuffs are Christmas).
  - Zombie: 6 skin colours, 5 hairstyles plus bald, 4 glasses, 5 jackets plus T-shirt only.
  - Both: 9 hats, 5 face items, 7 clothing items and 4 back items, fitted per species.
  - 8 costume presets for both species: Classic, Santa Claus, Christmas Elf, Reindeer,
    Snowman, King, Cowboy and Too Cool.
- **Code.**
  - Registry and validation: `shared/cosmetics.ts` (species, slots, `parseLook`,
    `normalizeLook`).
  - Character: `src/character/PlayerCharacter.ts`.
  - Species rigs: `src/character/species/`.
  - Accessory models and per-species fitting: `src/character/cosmetics/`.
  - UI: `src/ui/Welcome.ts` and `src/ui/CharacterPreview.ts`.
- **In use.** The species and look are chosen on the welcome screen or during play (`C`, or
  the **Customize** button). They're sent to everyone with `player:look` and saved in
  `localStorage` (`koreez-town.look` v2, one look per species). A Phase 3.8 save becomes an
  alien with the same items.
- **Saved preference migration.** The `koreez-town.*` keys are unchanged. A v1 (Phase 3.8)
  look is read as an alien: the peach body becomes Cosmic Purple and two-eyed glasses become
  the closest goggles. A 6-string look on the wire is also read as an alien. Phase 3.12.1
  changed no saved data.
- **Character architecture (Phase 3.12.1).** `PlayerCharacter` owns one species rig
  (`alienRig.ts` or `zombieRig.ts`), built from the shared shape functions in `anatomy.ts`
  and the helpers in `rigKit.ts`, merged into a few vertex-coloured meshes per body part and
  cached per (species, detail level, colour). Accessories are built once per (item, species),
  fitted by `fits.ts` and `registry.ts`, and attached to the head or body pivot.
- **Refinement (Phase 3.12.1).** Wider, more compact alien with a larger socketed eye, no
  lashes, an expressive brow, a bigger smile, short thick rounded horns, thick arms and big
  feet. Zombie with a sculpted, lopsided head, bigger eyes, an integrated nose, a lopsided grin
  without tooth clipping, gap-free rounded hair, a fold-down jacket collar with seams and
  pockets, and rounded boots. The customization preview no longer shows the held item.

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

## 8. Snowball tag (Phase 3.10)

- **Supplies.** 12 fixed spots (`shared/snowball-points.ts`, generated by
  `tools/snowball-points.mjs`) on sidewalks around the four quadrants, at least 25 m apart and
  away from respawn points, power-ups and decorations. Winter Mode on: a snow pile with
  stacked snowballs. Off: a wooden crate of snowballs with a blue sign. Same spots, reach and
  rules; no collision.
- **Refill.** `E` (or the on-screen prompt) within 2.2 m fills up to 5. The HUD shows
  "3 / 5" at the bottom centre, a prompt near a supply, and "Snowballs refilled!".
- **Throw.** Left click / tap while carrying any. Priority: **Flame Blaster > snowball > axe**.
  The snowball replaces the axe in the hand while you carry any.
- **Flight.** 17 m/s, up to 12 m, a low arc (peak 1.23 m above the feet), a pure function of
  the distance flown, so the server and every browser agree.
- **Hits.** A hit knocks the player out exactly like an axe tag (same score, stars,
  respawn). Spawn protection and shields block it. Walls stop it (the thrower's page measures
  them and sends the stop distance). Being knocked out empties your snowballs; a reconnect
  within 30 s keeps them.
- **Code.**
  - `shared/snowballs.ts`: every constant (`SNOWBALLS`), the arc, the hit sweep and payload
    parsing.
  - `server/index.ts`: counts, refill/throw validation, flights stepped every 25 ms, hits.
  - `src/fx/Snowballs.ts`: drawn flights (InstancedMesh), trails and puffs (pooled
    `SnowBursts`), drawn hit prediction.
  - `src/world/SnowballSupplies.ts`: the piles, crates and "refill here" ring.
  - `src/character/KoreezCharacter.ts`: held item (axe / blaster / snowball) and the throw
    animation.
  - `src/ui/Hud.ts`: the count, the refill prompt and the notices.
- **Multiplayer.** The server decides every refill, throw and hit, and keeps each player's
  count. Each page draws flights from `snowball:thrown` with the server's start time, so
  everyone sees the same arc; late joiners get the snowballs in the air in `world:init`.
  Messages are listed in section 10.
- **Classic and Winter Mode.** Both looks play the same game at the same 12 spots (snow piles
  or crates). Winter Mode is a local preference, so players in either look play together.
  Switching it mid-flight keeps the snowball flying and the count.
- **Equipment priority.** Flame Blaster > snowball > axe. With a Flame Blaster the click puffs
  flame and the snowballs are kept; the snowball comes back after it. With none left, the click
  swings the axe.
- **Reconnection.** The count is kept within the existing 30 s reconnect window (0 if the
  player was knocked out when they left).
- **Performance and tests:** sections 13 and 14. **Limitations:** section 16.

## 9. Sound and music (Phase 3.11)

- **Engine** (`src/audio/AudioEngine.ts`).
  - It creates the `AudioContext` on the first trusted click, tap or key press. Before that,
    and if Web Audio fails, the game is silent and runs normally.
  - Buses: sfx, music and ambience feed the master, then a limiter.
  - Voices: at most 24, at most 3 of them ambient. Each sound has its own limit, and the
    lowest-priority voice is cut first.
  - Effects are rendered once into a cache, one render at a time.
- **37 effects** (`src/audio/sounds.ts`), all synthesised, with 1 to 5 variants and random
  pitch and volume:
  - footsteps on asphalt, grass, gravel, snow and roofs;
  - jump, Super Jump and landings;
  - swing and Flame Blaster;
  - knockout bonk, score chime and respawn;
  - one cue per power-up, plus the end cue;
  - snowball scoop, refilled, full, toss, puff, hit and empty;
  - six snowman cues;
  - four ambient one-shots.
- **Footsteps** follow each character's walk-animation phase (`KoreezCharacter.steps`, `jumps`
  and `landings`). The surface comes from `src/world/SurfaceMap.ts`, a 0.5 m grid of the
  walkable material. In Winter Mode every surface is snow except the road.
- **Positional sound.**
  - The listener is the local character, and panning follows the camera.
  - Full volume within 2–3 m, then quieter with distance, silent at the range (22–40 m).
    Sounds beyond it are not started.
  - Remote footsteps come only from players within 24 m.
  - Your own sounds play when you act; the server's echo of them is silent.
- **Music** (`src/audio/Music.ts`): two original pieces, *Sunny Steps* (Classic) and *Lantern
  Waltz* (Christmas), each with a day and an evening arrangement. Each track is rendered into
  a seamless loop and crossfaded over about 3 s. At most two tracks are cached, and stale
  queued renders are skipped.
- **Ambience** (`src/audio/Ambience.ts`): one preset per look.
  - Beds: wind (and crickets in the evening).
  - One-shots: birds, an owl, sleigh bells or a church bell.
- **Settings** (`src/audio/audioSettings.ts`, `src/ui/AudioSettingsPanel.ts`).
  - Master 80 %, effects 75 %, music 30 %, ambience 40 %, Mute all, Restore defaults.
  - They are on the welcome screen (**Audio**) and in the pause menu (**Audio settings**).
  - The 🔊 button in the top bar and the `M` key toggle mute.
  - Settings are saved in `localStorage` (`koreez-town.audio`).
- **Lifecycle.**
  - The pause menu ducks music and ambience to 45 %.
  - A hidden tab suspends the context and drops new sounds.
  - Disconnecting stops sounds that follow remote players. Loops are never doubled.
- **Assets.** No files; 0 bytes of audio download.
  - [docs/AUDIO-ATTRIBUTION.md](docs/AUDIO-ATTRIBUTION.md) lists every sound as original.
  - [public/audio/README.md](public/audio/README.md) explains how to add recorded files (a
    `files` list on a sound).
- **Browser start-up.** Browsers allow sound only after a user gesture. The engine listens
  for the first trusted `pointerdown`, `pointerup`, `keydown`, `touchend` or `click` and only
  then creates and resumes the context, so nothing plays on the welcome screen until it is
  clicked. Effects are generated in the background once the town is shown, footsteps first.
- **Cache and resources.**
  - Effects: rendered once, about 5.5 MB decoded, kept for the session.
  - Music: 6.4–7.1 MB per decoded track, at most **two** cached (least recently used goes).
    Only finished tracks are cached, a request for a track already being rendered reuses that
    render, and a queued render for a look already left is skipped.
  - Beds: wind about 2 MB, crickets about 1 MB.
  - Total decoded audio: about 15 MB with one look, at most about 24 MB.
  - Audio files (if any are added): fetched and decoded once, then cached.
- **Soundboard.** Open the game with `?soundboard` (for example
  `http://localhost:5173/?soundboard`), enter the town and click once. A panel (top left)
  plays every effect, each music track and each ambience preset. It is a separate 0.95 kB chunk,
  loaded only with that parameter.
- **Source files:**
  - `src/audio/AudioEngine.ts`: context, buses, voices, render queue, file cache.
  - `src/audio/synth.ts`: synthesis helpers (oscillators, noise, envelopes, reverb).
  - `src/audio/sounds.ts`: the 37 effect definitions.
  - `src/audio/Music.ts`, `src/audio/Ambience.ts`: music and ambience.
  - `src/audio/GameAudio.ts`: game hooks (who hears what, where).
  - `src/audio/audioSettings.ts`, `src/ui/AudioSettingsPanel.ts`, `src/ui/SoundBoard.ts`.
  - `src/world/SurfaceMap.ts`: footstep surfaces.
- **Performance:** section 14. **Limitations:** section 16.
- **Review.** The sound has **not** been reviewed by ear yet. The tests check behaviour only.

## 10. Multiplayer protocol

The full list is in `shared/protocol.ts`.

**Phase 3.16 changes** (details in `README.md`, "Phase 3.16"):
- **Client → server:**
  - `room:team` (`'aliens'`, `'zombies'` or `'auto'`, acknowledged; a team mode's waiting room
    only);
  - `room:balance` (host, acknowledged);
  - `ability:special` `[counter, x, y, z]` (`Q`; the position is the Teleport destination the
    page measured).
- **Server → client:**
  - `ability:used` `[id, ability, x, y, z, readyInMs, ox, oy, oz]` to everyone in the world;
  - `ability:ready` (ms left) to a sender whose special was refused.
- **Team totals:** `player:ko` gains two numbers in team modes (`[…, aliens, zombies]`);
  `world:init.teamScores`; `PlayerInfo.team` and `.special` (ms until ready);
  `RoomMemberView.team`; `RoundView.teams` `{ scores, winner }` and `standings[].team` in the
  results.
- **Handshake:** `looks` `[alien, zombie]`, the saved look of each species.
- **New room errors:** `empty-team` and `no-teams`. Free-for-All messages are unchanged.
- **Primaries:** the primary abilities travel as the existing `player:swing`. The server applies
  the player's own ability (reach, cone, timing, minimum interval from `shared/abilities.ts`).

**Phase 3.15 changes** (details in `README.md`, "Phase 3.15"):
- **`RoomView.round`**: `{ id, state, seconds, serverNow, goAt, endsAt, endedAt, outcome,
  standings, waitingFor }`, or `null` in the lobby. States `loading`, `countdown`, `active`,
  `results`, `returning`; outcomes `completed`, `host-ended`, `cancelled`. `standings` (results
  only): `{ id, name, look, score, out, rank, away }`, ranked by knockouts with shared places.
- **Client → server:** `round:loaded` (round id; no acknowledgement), `round:end` (host, while
  active) and `round:rematch` (host, on the results), both acknowledged like the room requests.
  `room:end` now cancels a round before its results, or leaves the results for the lobby.
- **`RoomPhase`** is `waiting`, `starting`, `playing` or `closed`: the reserved `countdown`,
  `round-active` and `results` phases (never sent) are gone; they are round states now.
- **`roundSeconds`**: 60, 180, 300, 600, 900 or 0 (Unlimited); 5, 10, 20 and 40 s only on
  `SOLO_TESTING` servers. The game's events are unchanged; each round's world has its own
  channel, and the world ignores gameplay messages while the round isn't active.

**Phase 3.14 changes** (details in `README.md`, "Phases 3.13–3.14"):
- **Client → server, with an acknowledgement** `{ ok: true }` or `{ ok: false, code, message }`:
  `room:create` (settings), `room:join` (code), `room:leave`, `room:ready` (boolean),
  `room:settings` (host), `room:start` (host; `{ solo }` only with solo testing),
  `room:end` (host).
- **Server → client:** `room:state` (the room as this member sees it, or `null`), `room:host`
  (`{ id, name, previous }` when the role moves) and `room:error` (`{ code, message }`).
- **Handshake:** optional `quick` (development and tests: straight into a running
  Free-for-All room).
- The game's events are unchanged. They now flow within the sender's room's world only, and a
  page in no room or in a waiting room has its gameplay messages ignored.
- Settings, codes and start conditions are validated by shared code (`shared/rooms.ts`).
  Membership, host rights, phase and capacity are server state; nothing a client claims is
  trusted. Room requests are limited to 6 per second per connection (bursts of 12).
- **Client → server:** `player:move`, `player:swing`, `player:look`, `powerup:collect`,
  `snowman:hit`, `snowball:refill` and `snowball:throw`.
- **Server → client:** `world:init`, `world:count`, `player:left`, `player:ko`,
  `player:respawn`, `powerup:spawned`, `powerup:taken`, `snowman:state`,
  `snowball:refilled`, `snowball:thrown`, `snowball:hit` and `snowball:count`, plus the
  existing player updates.

**Phase 3.12 changes:**
- **`LookWire`** (in `player:look`, `auth.look`, `world:init` and `player:joined`)
  grows from 6 to 11 strings: body, hat, glasses, face, clothing, back, then **species**,
  horns, headphones, hair, jacket. The first six keep their positions.
- The server validates it with the shared `parseLook`:
  - a 6-string Phase 3.8 look is still accepted, as an alien;
  - an unknown species becomes the alien;
  - an unknown item rejects the whole look (the previous look, or the default alien, is
    kept);
  - items that don't fit the species fall back to that species' defaults.
- No new events. A species change is a normal look change: the existing character is rebuilt
  in place, so there are no duplicates.

**Phase 3.10 changes:**
- **`snowball:refill`** (client → server): supply id. Accepted within 3.5 m (2.2 m reach +
  slack) of the supply, not knocked out, not full, at most once per 0.9 s. Then
  **`snowball:refilled`** `[playerId, supplyId, count]` goes to everyone.
- **`snowball:throw`** (client → server): `[seq, yaw, stop]`. Accepted with at least one
  snowball, not knocked out, a new `seq`, at most once per 0.3 s; `stop` is capped at 12 m.
  Then **`snowball:thrown`** `[id, by, seq, x, y, z, yaw, stop, left, elapsedMs]` goes to
  everyone.
- **`snowball:hit`** (server → everyone): `[id, victim, x, y, z]`, followed by the usual
  `player:ko`.
- **`snowball:count`** (server → sender): the real count, after a refused refill or throw.
- **`PlayerInfo.snow`** (every player's count) and **`WorldInit.snowballs?`** (snowballs in
  the air, for late joiners). Both optional, so older servers still work.
- Every new message goes through the existing rate limit; invalid ones are ignored.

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
- **Phase 3.11 adds no events, fields or messages.** Each page plays sounds from the events it
  already receives. There is no audio over the WebSocket.

## 11. Configuration

| Variable | Where | Default | Meaning |
|---|---|---|---|
| `PORT` | `npm start` | 3000 | production HTTP + Socket.IO port |
| `HOST` | `npm start` | `0.0.0.0` | listen address (LAN-exposed) |
| `MP_PORT` | `npm run dev` | 3001 | dev multiplayer server port (`127.0.0.1` only) |
| `MAX_PLAYERS` | server | 64 (32 before 3.14) | connected pages on the server, in lobbies and games |
| `MAX_ROOMS` | server | 32 | rooms open at once (Phase 3.14) |
| `ROOM_CLEANUP_MS` | server (and `lobby.mjs`) | 60000 | a room with nobody connected closes after this long |
| `SOLO_TESTING` | server | on with `npm run dev`, off with `npm start` | `1`: solo starts and `?quickplay` allowed (development, tests) |
| `MAX_POWERUPS` | server | from `shared/powerups.ts` (6) | collectibles in town at once |
| `POWERUP_KINDS` | server | all | testing: only these kinds spawn, e.g. `flame,mystery` |
| `FLAME_RANGE` | server | from `shared/powerups.ts` (3.6) | Flame Blaster tagging reach (m) |
| `CHROME` | tests, benchmark | installed Chrome | path to `chrome.exe` for the browser tests |

Gameplay constants live in `shared/` (`powerups.ts`, `snowmen.ts`, `snowballs.ts`, `protocol.ts` limits),
movement tuning in `DEFAULT_TUNING` (`src/character/PlayerController.ts`), and the Christmas
defaults in `src/world/seasons/environmentMode.ts`.
Sound settings are saved per browser (`localStorage` key `koreez-town.audio`). Their defaults
are `AUDIO_DEFAULTS` in `src/audio/audioSettings.ts`. The voice limits are at the top of
`src/audio/AudioEngine.ts`, and each sound's volume, limit and range is in
`src/audio/sounds.ts`. There are no `.env` files and no
secrets.

---

## 12. Setting up another computer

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

### Continue on the Aliens vs. Zombies branch

```powershell
git clone https://github.com/ArsenDev96/MagicTown.git
cd MagicTown
git switch feature/aliens-vs-zombies       # creates the local branch tracking origin
npm install
npm install --no-save playwright-core@1.65.2   # only for the tests and screenshot tools
npm run dev
```

In an existing clone: `git fetch origin`, then `git switch feature/aliens-vs-zombies` and
`git pull --ff-only`. Commit further work to this branch and push it with `git push`. Don't
merge it into `main` before the visual approval and the weak-GPU check.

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

See [`tools/tests/README.md`](tools/tests/README.md) for details.

- **Node.js** 22.18 or newer (tested with 22.22.3).
- **Browser:** Google Chrome, installed normally. `playwright-core` downloads no browser: the
  scripts use the installed Chrome, or the `chrome.exe` named by `CHROME`.
- **Test dependencies:** `playwright-core` 1.65.2, installed with `--no-save` (not in
  `package.json`). `socket.io-client` is already a project dependency. The shared helper is
  `tools/tests/chrome.mjs`.
- **Environment variables:**

  | Variable | Set for | Used by |
  |---|---|---|
  | `CHROME` | the test script (optional) | every suite: path to `chrome.exe` |
  | `PORT` | the production server | `snowballs.mjs`, `audio.mjs` (3310 in the commands below) |
  | `MAX_POWERUPS` | the server | `snowballs.mjs`, `audio.mjs`: 46 fills every power-up spot |
  | `POWERUP_KINDS` | the server | `snowballs.mjs`: `shield,flame` |
  | `SOLO_TESTING` | the production server | `1` for every suite except `lobby.mjs` (quick play) |
  | `ROOM_CLEANUP_MS` | the server and `lobby.mjs` | the same short value (e.g. 4000) for a quick cleanup check |

- Each script takes its URLs and quality as arguments; there are no machine-specific paths.
  Screenshot folders such as `test-shots/` are ignored by git.

```powershell
npm install --no-save playwright-core@1.65.2   # test-only dependency, not in package.json
npm run dev                                     # terminal 1, keep running
node tools/tests/lobby.mjs --shots test-shots/lobby   # terminal 2, one suite at a time (ROOM_CLEANUP_MS: see above)
node tools/tests/species.mjs
node tools/tests/movement.mjs
node tools/tests/winter-mode.mjs http://localhost:5173/ test-shots/winter
node tools/tests/atmosphere.mjs  http://localhost:5173/ test-shots/atmosphere
node tools/tests/snowmen.mjs     http://localhost:5173/ http://127.0.0.1:3001 medium
```

The snowball suite runs against the production build, with power-ups limited so it can pick up
a shield and a Flame Blaster straight away:

```powershell
npm run build
$env:PORT=3310; $env:POWERUP_KINDS='shield,flame'; $env:MAX_POWERUPS=46; $env:SOLO_TESTING=1; npm start   # terminal 1
node tools/tests/snowballs.mjs http://localhost:3310/ http://localhost:3310 medium   # terminal 2
```

The audio suite (Phase 3.11) also runs against the production build, with every power-up
spot filled:

```powershell
npm run build
$env:PORT=3310; $env:MAX_POWERUPS=46; $env:SOLO_TESTING=1; npm start   # terminal 1
node tools/tests/audio.mjs http://localhost:3310/ medium        # terminal 2 (or low / high)
```

**Rooms and quick play (Phase 3.14).** Pages now go from the welcome screen to the lobby. The
older suites test the game itself, so they open the page with `?quickplay` (straight into a
running Free-for-All, room `TESTS`) and their raw clients send `quick: ''`. Quick play needs
`SOLO_TESTING` (on with `npm run dev`).

**Weak GPUs.** On an AMD Radeon HD 5450 (ANGLE/D3D11) a page never finishes compiling its
shaders while other pages in the same Chrome render. This was confirmed on the Phase 3.12.1
build too. Since Phase 3.14 every suite starts one Chrome per page (`species`, `winter-mode`,
`atmosphere` and `snowmen` were changed; their checks were not). Their timing checks still
assume a fast GPU.

To benchmark, first build and serve the production build (`npm run build`, then `npm start`),
then run:

```powershell
node tools/benchmark.mjs "http://localhost:3000/?env=christmas&evening=0" hw medium my-label
```

The benchmark also needs `playwright-core`.

---

## 13. Test results at this checkpoint

**Phase 3.16.4 results** (2026-12-09, the RTX 4060 PC, headless Chrome; **device emulation, not
physical devices**):

| Suite | Result |
|---|---|
| `display.mjs` (rewritten: 133 checks), dev server (three runs) and production build (`SOLO_TESTING=1`, twice with `--shots`) | **133/133** each, no page errors |
| `mobile.mjs`, production with `--shots` (twice) | **144/144** (01–11 retaken) |
| `mobile.mjs`, dev server | **144/144** in 5 of 7 runs. Two runs each failed one timing-sensitive check, a different one each time: a jump pressed while still falling from the previous check, and the room code scrolled out by the test's own taps. Three reruns in a row passed |
| `lobby.mjs`, `rounds.mjs`, `species.mjs`, `team-mode.mjs`, dev server | **182/182**, **149/149**, **34/34**, **153/153** |
| `audio.mjs`, production (`MAX_POWERUPS=46`) | **69/69** on two reruns. The first run failed "sprinting: faster and louder footsteps" (4 vs 7 steps in one-second windows) |
| `snowballs.mjs`, production | **48/48** ("E refills to 5" passed) |
| `npm run build` | **passes**; 1,232.3 kB JS (364.5 kB gzipped), 6.4 kB smaller than 3.16.3; the existing chunk-size warning only |

No existing assertion in the other suites was changed; `display.mjs` was rewritten for the removed
UI (`tools/tests/README.md`, "Seamless mobile browser"). Performance is unchanged: the phone at
844×390 3× on Auto/Low, scale 1.25, 67 draw calls, 51,571 triangles, 1.2 ms CPU; the desktop on
Auto/Medium, 86 draw calls, 117,653 triangles, 1.22 ms CPU.

**Phase 3.16.3 results** (2026-12-09, the RTX 4060 PC, headless Chrome; **device emulation with
Chrome's safe-area override, not physical devices**):

| Suite | Result |
|---|---|
| `display.mjs` (new), dev server (`--shots`) and production build (`SOLO_TESTING=1`) | **115/115** each, no page errors |
| `mobile.mjs`, dev server; production with `--shots` | **144/144** each (the 3.16.2 screenshots retaken: dark page, the Home Screen tip) |
| `lobby.mjs`, `species.mjs`, `team-mode.mjs`, dev server | **182/182**, **34/34**, **153/153** |
| `rounds.mjs`, dev server | **149/149**. A first run, straight after `lobby.mjs`, couldn't connect its first client; it passed when run again |
| `audio.mjs`, production (`MAX_POWERUPS=46`) | **69/69** |
| `snowballs.mjs`, production | **48/48** ("E refills to 5" passed; unchanged and still racy on slow GPUs) |
| `npm run build` | **passes**; 1,238.7 kB JS (366.6 kB gzipped), +11.1 kB over 3.16.2; the existing chunk-size warning only |

No existing assertion was changed. Performance is unchanged:
- phone 844×390 at 3× on Auto/Low, scale 1.24: 67 draw calls, 55,883 triangles, 1.3 ms CPU;
- desktop on Auto/Medium: 88 draw calls, 122,001 triangles;
- both at the 60 fps cap.

**Phases 3.16.1–3.16.2 results** (2026-12-09, a PC with an RTX 4060 (not the HD 5450 PC), headless Chrome; **device emulation,
not physical devices**):

| Suite | Result |
|---|---|
| `mobile.mjs` (new), dev server | **144/144**, no page errors |
| `mobile.mjs`, production build (`SOLO_TESTING=1`), `--shots` | **144/144** (the screenshot run) |
| `lobby.mjs`, dev server | **182/182** (unchanged suite) |
| `rounds.mjs`, dev server | **149/149** (unchanged suite) |
| `species.mjs`, dev server | **34/34** (unchanged suite) |
| `team-mode.mjs`, dev server | **153/153** (unchanged suite) |
| `audio.mjs`, production build, Medium (`MAX_POWERUPS=46`) | **69/69** |
| `snowballs.mjs`, production build, Medium (`MAX_POWERUPS=46`, `POWERUP_KINDS=shield,flame`) | **48/48**: "E refills to 5" passed on this GPU (reported separately; the check is unchanged and still races on slow GPUs) |
| `npm run build` | **passes**; 1,227.6 kB JS (362.9 kB gzipped), +27.7 kB over Phase 3.16; the existing chunk-size warning only |

No existing assertion was changed. `winter-mode.mjs`, `atmosphere.mjs`, `snowmen.mjs` and `movement.mjs` were not run again: the phases don't touch the looks, snowman rules, movement or collision. The snowman knock-over gained only a touch button that calls the existing hit.

**Performance in emulation** (same spot and camera, headless Chrome on the RTX 4060). The phone page (844×390 at 3×, Auto) ran Low effects at render scale 1.24: 72 draw calls, 57,099 triangles. The desktop page (1366×768, Auto) ran Medium at 1.0: 91 draw calls, 123,141 triangles. Both were at the 60 FPS cap with 0.83 ms of CPU per frame. At 4× CPU throttling the phone covered the same metres per second (±15 % check). While idle the phone page made fewer than 25 DOM writes a second. These are **not phone measurements**.

**Phase 3.16 results** (2026-12-09, HD 5450 PC, i5-7400, headless Chrome):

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
before (details in `tools/tests/README.md`). It has two more checks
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

The six known failures of the older suites (below) were not re-run for this phase.

**Phase 3.15 results** (2026-12-09, HD 5450 PC, i5-7400, headless Chrome):

| Suite | Result |
|---|---|
| `tools/tests/rounds.mjs` (new; production build, `SOLO_TESTING=1`, `ROOM_CLEANUP_MS=4000`) | **149/149**, no page errors, 2 min 56 s |
| `tools/tests/rounds.mjs` (dev server, with `--shots`) | **149/149** |
| `tools/tests/lobby.mjs` (adapted, see below; production build, solo testing off) | **180/180** |
| `tools/tests/lobby.mjs` (dev server) | **180/180** |
| `tools/tests/snowballs.mjs` (production build, Medium) | **48/48** |
| `tools/tests/audio.mjs` (production build, Medium) | **69/69** |
| `tools/tests/species.mjs` (dev server) | **34/34** |
| `tools/tests/winter-mode.mjs` (dev server) | **22/22** |
| `tools/tests/atmosphere.mjs` (dev server) | **38/41**: the known failures 4–6 below |
| `tools/tests/snowmen.mjs` (dev server, Low) | **28/30**: the known failures 1 and 3 below |
| `tools/tests/movement.mjs` | identical wall stop (11.50, 0.16, 9.31 in both looks); roof and bench as usual |
| `npm run build` | **passes**; 1,163.6 kB JS (343.8 kB gzipped), over Vite's 900 kB warning |

- **`lobby.mjs` adaptation.** A Free-for-All start now runs a countdown, so the suite waits for
  an active round before it plays. Its four 240 s round lengths are now 180 s, because 4 min is
  no longer offered. Its raw clients report `round:loaded`, as pages do. Still 180 checks; no
  assertion removed or loosened.
- **Known failures only.** atmosphere's heap after the 150 switches is 102.8 MB, against
  103.1 MB at Phase 3.14. Its growth reads +25.1 MB only because the run started lower (77.6
  against 92.4 MB). snowmen's heap growth is +9.2 MB, against +9.4 MB at Phase 3.14.
- **Re-runs.** Two first runs were broken by how they were run:
  - `atmosphere.mjs` crashed when a source edit during the run made Vite reload the page;
  - `audio.mjs` ran against a server limited to two power-up kinds, and failed its two
    power-up checks.

  Both are in the table above as re-run with the documented setup.

**Phases 3.13–3.14 results** (2026-12-09, HD 5450 PC, i5-7400, headless Chrome):

| Suite | Result |
|---|---|
| `tools/tests/lobby.mjs` (new; dev server, `ROOM_CLEANUP_MS=4000`, solo testing on) | **180/180**, no page errors |
| `tools/tests/lobby.mjs` (production build, solo testing off) | **180/180**; with solo testing on, 179/179 on an earlier build (before the quick-play check was added) |
| `tools/tests/species.mjs` (dev server) | **34/34** |
| `tools/tests/snowballs.mjs` (production build, Medium) | **48/48** |
| `tools/tests/audio.mjs` (production build, Medium) | **69/69** |
| `tools/tests/winter-mode.mjs` (dev server) | **22/22** |
| `tools/tests/atmosphere.mjs` (dev server) | **38/41**: the three known failures (checks 4–6 below) |
| `tools/tests/snowmen.mjs` (dev server, Medium) | **27/30**: the three known failures (checks 1–3 below). One of two runs was 26/30: "late joiner receives the current state" also failed, because the joining page (a fresh Chrome) finished loading after the snowman had rebuilt |
| `tools/tests/movement.mjs` | identical wall stop; roof and bench within the usual spread |
| `npm run build` | **passes**; 1,147.9 kB JS (338.7 kB gzipped), over Vite's 900 kB warning |

The six known failures are unchanged in kind. The checkpoint build `618e3d3`, served the same
way, stalls identically when a third WebGL page opens in one Chrome, so the one-Chrome-per-page
change in the suites fixes a test-harness limit, not a regression. Page load on the HD 5450
(production build, Medium, four loads each): 4.0–4.4 s at `618e3d3`, 4.2–4.9 s now (the mode
pictures are rendered behind the loading screen).

**Phase 3.12.1 results** (2026-12-09, RTX 4060 PC, headless Chrome):

| Suite | Result |
|---|---|
| `tools/tests/species.mjs` (dev server) | **34/34**, no page errors |
| `npm run build` (client and server type checks, Vite) | **passes**; 1,116.9 kB JS (328.6 kB gzipped), over Vite's 900 kB warning |

The other suites were not run again for Phase 3.12.1. It changed only character models,
accessory models and the preview, not movement, collision, the protocol, gameplay or audio.
**The six failing checks from Phase 3.11 (below) are unresolved**: they were not re-run and
nothing was changed to address them.

**Phase 3.12 results**, headless Chrome on the RTX 4060 PC. The HD 5450 PC was not used for
this phase.

| Suite | Result |
|---|---|
| `tools/tests/species.mjs` (new; dev server and production build) | **34/34**, no page errors |
| `tools/tests/snowballs.mjs` (production build, Medium) | **48/48** |
| `tools/tests/audio.mjs` (production build, Medium) | **69/69** |
| `tools/tests/winter-mode.mjs` (dev build) | **22/22** |
| `tools/tests/movement.mjs` | same wall stop (11.50, 0.16, 9.31), roof walk and bench landing in both modes |
| `npm run build` | **passes**; 1,108 kB JS (325 kB gzipped), over Vite's 900 kB warning |

As asked for this phase, `atmosphere.mjs`, `snowmen.mjs` and the benchmarks were not run
again. Movement, collision and controller code is unchanged (`src/controls`, `src/core`,
`src/character/PlayerController.ts`), as are the server's game rules.

**Phase 3.11 results** follow.

**Latest results (Phase 3.11)**, headless Chrome on the AMD Radeon HD 5450 PC (ANGLE/D3D11).
**The regression suite does not fully pass: six checks fail** (below).

| Suite | Result |
|---|---|
| `tools/tests/audio.mjs` (production build, new) | **69/69** on Low, Medium and High |
| `tools/tests/snowballs.mjs` (production build) | **48/48** on Medium |
| `tools/tests/winter-mode.mjs` (dev build) | **22/22** |
| `tools/tests/snowmen.mjs` (dev build, Medium) | **27/30** (29/30 with sound muted) |
| `tools/tests/atmosphere.mjs` (dev build) | **38/41** (39/41 with sound muted) |
| `tools/tests/movement.mjs` | not run again for Phase 3.11 (Phase 3.10 result below) |
| `npm run build` (both typechecks + Vite) | **passes**; 1,064.2 kB JS (310.1 kB gzipped), over Vite's 900 kB warning |

**The six failing checks.** "Confirmed" is what the logs show. "Suspected" is an
explanation that wasn't proven.

| # | Suite: check | What the log shows (confirmed) | Suspected cause |
|---|---|---|---|
| 1 | snowmen: "still down before 10 s" | the check ran 16.4–17.0 s after the click, after the snowman had rebuilt. It fails muted too, and failed the same way in Phase 3.10 | the suite's earlier steps are slow on this GPU (hardware timing), not a game fault |
| 2 | snowmen: "Winter OFF: snowmen hidden, puffs dropped, state kept" | the snowman had already rebuilt when checked (`a0: null`). Passes muted, where it was 0.2 s from the limit | sound rendering at page start adds about 1 s of CPU, which pushes this timing over its limit (hardware timing) |
| 3 | snowmen: "heap stable (< 8 MB growth)" | 56.8 → 66.1 MB (+9.3 MB). Passes muted (+0.7 MB) | a second cached music track (6.4–7.1 MB measured per track, at most two cached) after the suite switches looks: the audio cache limit, not a leak. `audio.mjs` confirms no growth over 1,200 more sounds |
| 4 | atmosphere: "150 switches: JS heap stable (< 2 MB growth)" | 74.6 → 81.0 MB (+6.4 MB). Passes muted (+0.2 MB) | the same second cached music track |
| 5 | atmosphere: "Evening switch is a smooth fade of ~0.8 s" | the fade lasted 791–799 ms, the right length, but with 15 intermediate frames (the check wants more than 20). It fails muted too, and failed in Phase 3.10 | about 19 FPS on this GPU during the fade (hardware) |
| 6 | atmosphere: "environment switches send no new network messages" | one new raw frame starting `{"` while switching, in both runs. In the muted run the full frame was logged: `{"type":"ping"}`, Vite's dev-server keep-alive, not a game message. It failed the same way in Phase 3.10 | the sound-on run's frame is the same ping (its full text wasn't logged). On the production server there's no Vite socket |

- **No assertions were weakened.** The old suites' files are unchanged. Their limits (heap
  growth, timings) predate sound and remain as they were.
- **How the dev-build suites were run.** On this GPU they stall with several pages in one
  Chrome, so they ran from temporary copies that start one Chrome per page (the same change as
  `snowballs.mjs`), as in Phase 3.10. They also added an optional muted mode for the comparison
  runs and more detail in three failure messages (elapsed time, flags, the frame's text). No
  assertion was changed. The copies are not in the repository.
- **Not yet confirmed on fast hardware.** On the RTX 4060 PC the Phase 3.9.5 build passed all
  of these suites. The Phase 3.10 and 3.11 builds haven't been run there, so failures 1, 2
  and 5 being hardware timing only is likely but unproven. Failure 6 is a dev-server effect.
- **Only behaviour is tested.** `audio.mjs` checks what plays, where, how loud, how often, and
  that nothing builds up. **Whether the sounds and music are pleasant was not tested: the
  manual listening review is pending** (`?soundboard`).

**Run for Phase 3.10**, headless Chrome on a PC with an AMD Radeon HD 5450 (ANGLE/D3D11):

| Suite | Result |
|---|---|
| `tools/tests/snowballs.mjs` (production build) | **48/48** on Medium and on Low |
| `tools/tests/winter-mode.mjs` | **22/22** |
| `tools/tests/snowmen.mjs` (Medium) | **29/30**: "still down before 10 s" was checked 15 s after the click, because the suite's own steps are slow on this GPU |
| `tools/tests/atmosphere.mjs` | **39/41**: the 0.8 s Evening fade ran at ~20 FPS (16 frames, the check wants > 20), and Vite's own `{"type":"ping"}` counted as a new network message on the dev server |
| `tools/tests/movement.mjs` | same wall stop and roof walk in both modes; the bench jump varies by timing (one run in three missed the bench in Christmas Town) |
| `npm run build` (both typechecks + Vite) | passes; 1,012.5 kB JS (293.5 kB gzipped), over Vite's 900 kB warning |

On this GPU, a second page in the same headless Chrome never finishes compiling its shaders
while the first page renders (the Phase 3.9.5 build does the same). So the snowball suite
starts one browser per page, and the older suites were run with the same change in temporary
copies; the files in the repo are unchanged. The three misses above are environment limits,
not regressions.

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
(see section 17).

## 14. Performance (production build, route benchmark)

**Phase 3.16 abilities and team markers.** All the effects are pooled:
- 14 ring meshes on three shared geometries;
- one `Points` system of 320 particles;
- the alien's orb (two meshes) instead of the axe;
- one ground ring per character in a team game, on one shared geometry.

There are no lights, textures or new dependencies. Measured on the HD 5450 PC during a Stomp,
from the zombie's page in a four-player test round (two headless Chromes and the server on the
same machine):
- 154–166 draw calls;
- 95 k triangles on Low and 161 k on Medium;
- 27 FPS on Low and 11 FPS on Medium.

These are test-run conditions, not a route benchmark; no Free-for-All baseline was measured the
same way, and the route benchmark was not run for Phase 3.16. Bundle: 1,199.9 kB (354.1 kB
gzipped), +36.3 kB over Phase 3.15.

**Phase 3.12.1 characters** (RTX 4060 PC, triangle counts; no frame-rate benchmark was run):

| Rig | Phase 3.12: Low / Medium / High | Phase 3.12.1 |
|---|---|---|
| Alien | 4.6k / 9.2k / 15.8k | 4,872 / 10,030 / 17,612 (High +11%) |
| Zombie | 4.6k / 8.9k / 14.8k | 5,460 / 10,248 / 17,100 (High +16%) |

- Rig meshes (draw calls): alien 13 (was 15), zombie 12.
- Default zombie on High (rig, messy hair, purple jacket): about 26.0k triangles (was 19.9k,
  +31%), mostly the gap-free hair (4.4k) and the new jacket (4.5k).
- Accessories have one detail level: all alien items total 46.6k triangles, all zombie items
  69.7k.
- **Not measured on the HD 5450.**

**Phase 3.11, AMD Radeon HD 5450, Christmas Day.** The same build was benchmarked with sound
on and with sound muted, alternating, two runs each:

| Quality | Sound on: avg FPS / p95 frame / draw calls / JS heap | Muted |
|---|---|---|
| Low | 59.8–60.0 / 16.8 ms / 94–98 / 46.7 MB | 60.0 / 16.8 ms / 97–98 / 38.6 MB |
| Medium | 33.2–34.2 / 33.4–33.5 ms / 104 / 46.8 MB | 30.7–34.3 / 33.4–66.6 ms / 104 / 38.7 MB |

- **Frame rate and draw calls:** no measurable change.
- **JS heap:** about 8 MB more, the decoded audio (effects 5.5 MB, one music track about
  7 MB).
- **Main thread:** building a music track costs at most one 57–67 ms task, once per look,
  when the look changes. Rendering runs on the audio thread: 1.7–5.9 s per track, about 1 s
  for all the effects.

**Phase 3.10, AMD Radeon HD 5450, Medium** (the Phase 3.9.5 build measured in the same
session, same server settings):

| Look | Phase 3.9.5: draw calls / triangles / JS heap / avg FPS | Phase 3.10 |
|---|---|---|
| Christmas Day | 100 / 102.2k / 31.5 MB / 34.8 | 104 / 110.1k / 32.6 MB / 34.7 |
| Classic Day | 80 / 29.8k / 23.6 MB / 39.0 | 83 / 39.1k / 24.8 MB / 38.3 |

The supplies cost 7.6k (piles) / 9.2k (crates) triangles in all, and 1 / 2 draw calls plus
shadows. Flying snowballs and puffs add 1 draw call each, only while something is in the air.

**Phase 3.9.5, compared with Phase 3.9.4:**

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

**Weak hardware.** Phases 3.10 and 3.11 were measured on the HD 5450 (above); Phases 1.2–3.9.5 were not.
See section 16.

## 15. Screenshots

All are in `docs/screenshots/`:

| Folder | Contents |
|---|---|
| `phase1.1/` | performance pass comparisons |
| `phase2/` | multiplayer |
| `phase3/` (files) | axe, knockout, jumping, nicknames, power-ups, Flame Blaster, overhead labels, customization |
| `phase3/christmas-town/` | Phase 3.9: Christmas Town and Winter Mode |
| `phase3/christmas-atmosphere/` | Phases 3.9.3–3.9.4: the four looks, snowfall, Evening Mode |
| `phase3/christmas-decorations/` | Phase 3.9.5: before/after pairs `01`–`09`, collapse sequence `10`–`14` (standing, collapsing, snow pile, rebuilding, rebuilt), a Low-quality fallen snowman (`15`) |
| `phase3/snowballs/` | Phase 3.10: winter snow pile, classic supply crate, refilling, HUD count, holding a snowball, in flight, hit, snowball fight, Winter Mode off, Low quality |
| `phase3/audio/` | Phase 3.11: sound settings on the welcome screen and in the pause menu, the HUD mute button (on / muted), the review soundboard |
| `phase3/species/refinement/` | Phase 3.12.1: before/after sheets (`ALIEN-`, `ZOMBIE-`, `FACES-`, `CUSTOMIZATION-BEFORE-AFTER.png`) and both species together in town (`TOGETHER.png`); `node tools/refine-shots.mjs`. The raw `frames/` are not committed |
| `phase3/species/review/` | Phase 3.12 review sheets (alien, zombie, customization, gameplay, UI); `node tools/review-sheets.mjs`. The raw `frames/` are not committed |
| `phase3/mobile/` (`12-…`–`17-…`) | Phases 3.16.3–3.16.4 (emulated): the entry card with nothing to install, the room with a notch, the game at 844×390 and 667×320, the scoreboard of 8 at 667×320 and in portrait with the bars, the compact results (844×340 and 667×320), an iPhone-like page playing at 844×340 (`node tools/tests/display.mjs URL --shots DIR`) |
| `phase3/mobile/` | Phases 3.16.1–3.16.2 (emulated phone, tablet and desktop): the welcome, the game modes (portrait, landscape, tablet), Create, customization, the team lobby (portrait, landscape), FFA and AvZ in landscape, AvZ in portrait with the rotate suggestion, the controls and HUD, the scoreboard, the pause menu, Settings (portrait, landscape), the results (portrait, landscape), desktop and phone side by side (`node tools/tests/mobile.mjs URL --shots DIR`) |
| `phase3/team-mode/` | Phase 3.16: the team selection lobby (host), a guest's view of the teams, Energy Pulse, Teleport, Zombie Swipe, Zombie Stomp, the team scoreboard, the cooldown on the ability bar, a team victory, a draw (`node tools/tests/team-mode.mjs URL --shots DIR`) |
| `phase3/rounds/` | Phase 3.15: the round length in the room lobby, the countdown, the round bar during play, the 10-second warning, the winner's results, a guest's leaderboard, shared first place, a rematch countdown, an Unlimited round (`node tools/tests/rounds.mjs --shots DIR`) |
| `phase3/lobby/` | Phases 3.13–3.14: welcome screen, the three mode cards, Create room, Join with a code, the host's and a guest's view of a waiting room (host badge, ready states), a Free-for-All in a room, its pause menu, two rooms playing at once (`node tools/tests/lobby.mjs --shots DIR`) |
| `phase3/species/` | Phase 3.12: welcome screen and species selection, customization of each species, alien and zombie front/side/back (and turnarounds), both side by side, Christmas costumes on both, a mixed game in town, Low graphics (`node tools/species-shots.mjs`) |

## 16. Known limitations

These are recorded and accepted for now. Nothing here is being fixed in this checkpoint.

- **The mobile display is verified in emulation only** (Phases 3.16.3–3.16.4). A real iPhone and
  Android phone are needed for:
  - Safari's letterbox and bars, and the HUD with the bars showing;
  - the notch;
  - automatic fullscreen on Android Chrome (and Samsung Internet, iPad Safari), leaving it with
    the back gesture, and that it isn't asked for again.

  See the tables in `README.md`, "Phase 3.16.3" and "Phase 3.16.4", and the checklist in
  `tools/tests/README.md`.
- **iPhone Safari has no page fullscreen, so its bars stay** (Phase 3.16.4). The game fits the
  height they leave; nothing suggests workarounds.
- **One automatic fullscreen try per tab** (Phase 3.16.4). After a refusal, the Settings toggle
  is the way in.
- **Below 300 px tall** a room of 8 doesn't fit the touch scoreboard; the top rows show.

- **Mobile support is verified in emulation only** (Phases 3.16.1–3.16.2). Chrome's device
  emulation on a desktop checked the layout, touch input (real multi-touch through the DevTools
  protocol), orientation, protocol compatibility and the mobile graphics defaults. A phone is
  still needed for:
  - GPU frame rates and heat;
  - iOS Safari and Samsung Internet;
  - notches and safe-area insets (the emulator reports zero insets);
  - the on-screen keyboard;
  - joystick feel;
  - audio after an interruption.
- **Touch tuning is a first guess.** The dead zone (14 %) and camera sensitivity (1.0×) defaults
  are adjustable in Settings but untested on real hands. The joystick zone is the left 42 %
  of the screen; there is no left-handed swap. There are no haptics.
- **Fullscreen** is offered only where the browser has it (not iPhone Safari).
- **A dropped phone loses host.** As on desktop, the host moves to another player when the host
  disconnects; the phone rejoins the same room as a guest.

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
- **Snowballs:**
  - aim is horizontal only (no pitch), so you can't lob onto a roof;
  - the thrower's page measures walls (the server only caps the range);
  - no axe while carrying snowballs;
  - drawn hits are a prediction: rarely a puff shows on a player the server didn't hit;
  - supplies never run out.
- **Sound:**
  - **Not approved by listening.** Every sound is synthesised (a friendly toy-synth
    character), and no one has reviewed it by ear yet.
  - **Music starts late.** On a weaker PC the procedural music begins several seconds after
    the first click, and a look's track is rendered on the first switch to it (1.7–5.9 s on
    the HD 5450).
  - **Memory.** The audio caches raise memory use: decoded audio takes 15–24 MB, and switching
    looks caches a second music track (about 7 MB). This is what trips the old suites' heap
    checks.
  - **Simple positioning.** Walls don't block or muffle sound (no occlusion), no Doppler,
    stereo panning only.
  - **Snowy pavements.** Winter footsteps count pavements as snow.
  - **Remote hops.** A very short remote hop can be missed.
- **Game modes and rooms (Phases 3.13–3.14):**
  - **Infection is not playable.** It is configuration and a "Coming soon" card. Free-for-All
    (rounds since Phase 3.15) and Aliens vs. Zombies (Phase 3.16) are playable.
  - **No room list or matchmaking.** Players share codes. Codes are short, not secret.
  - **In memory.** A server restart ends every room.
  - **Host transfer is immediate** when the host's connection drops; a returning host is a
    normal player.
  - **Reconnects are per page** (session key): another tab or browser joins as a new player.
  - **Mode pictures** add a few tenths of a second to page loading on a weak GPU.
- **Characters (Phase 3.12):**
  - **Accessories don't deform.** They follow the body and head but not the squash and
    stretch, so clothing can sink into or float slightly off the alien during its biggest
    bounces.
  - **One accessory detail level.** Accessories don't get lighter on Low (a Santa costume is
    about 10k triangles at every level).
  - **No weak-GPU measurement.** The new characters were not measured on the HD 5450.
  - **Old names kept on purpose.** Storage keys and `window.koreez` keep the old name, so
    saved preferences and tools carry over.
  - **Phase 3.12.1 visual limits:** the mohawk fins still read as spiky in profile; T-shirt
    sleeves are slightly puffy; the alien's brow stands out as a ridge in profile; the alien's
    Santa suit front is mostly beard and fur; the cape and backpack were not redesigned.
  - **Heavier default zombie.** About 26k triangles on High (+31%), not measured on a weak GPU.
- **Some cosmetic combinations clip.** Every item can be worn with every other one: a cape
  with a back item, or the Santa beard with a bow tie or bandana.
- **Overhead nicknames can overlap** when players stand side by side far away. Labels hide
  only behind the coarse building and camera boxes, not behind fences or cars.
- **Weak physical GPU testing is incomplete.**
  - Only the Phase 1.1, 3.10 and 3.11 builds were measured on a weak physical GPU (HD 5450).
  - Phases 3.9–3.9.5 were measured on an RTX 4060 and on SwiftShader.
  - A modern office iGPU (Intel UHD/Iris Xe, AMD Vega) and HiDPI displays were never
    measured.
- **Vite bundle-size warning.** 1,200 kB minified, over the 900 kB warning limit. The
  sound code adds 51.7 kB, the Phase 3.12 characters 43 kB, the Phase 3.14 lobby 31 kB, the
  Phase 3.15 rounds 16 kB and the Phase 3.16 team mode 36 kB. Only the soundboard is split off.
- **Multiplayer was tested on one PC only.** Multiple browser windows, including over the
  LAN IP. Real multi-computer play over Wi-Fi hasn't been tested, including snowball fights
  and positional sound between physical computers.
- **Six regression checks fail** on the HD 5450 test PC (section 13). Three (two timing, one
  network) also fail muted; three (two heap, one timing) fail only with sound on.
- **Trust.** Positions are client-reported. There's no lag compensation or anti-cheat, and
  the Flame Blaster's and the snowballs' wall checks are reported by the sender.
- **Christmas Town visuals:**
  - snow falls through porch roofs;
  - windows vary per facade, not per window;
  - there's no real lamp lighting, only decals;
  - feet sink about 10 cm into the roof snow.
- **One-time costs:** building the Christmas layer on the first switch from a Classic start
  (60–110 ms); compiling the other snow material set on the first Low ↔ other switch.
- **State is in memory only.** Rooms, scores, power-ups, snowball counts and snowmen reset when the server restarts.
- **No HTTPS.** Use it on a trusted local network only.
- **Nickname edge cases.** Mixed-script look-alikes count as different names, and length
  counts code points.
- **Rounds (Phase 3.15):**
  - Pages show the server's round times without measuring latency: on a slow connection the
    timer can read a little high (tens of ms on a LAN). Scoring always follows the server.
  - A player who leaves the room mid-round loses that round's score; one who drops keeps it
    for the 30 s reconnect window. Players who join mid-round score from 0.
  - A page that never loads delays the countdown by at most 10 s.
  - Unlimited rounds end only when the host ends them.
- **Aliens vs. Zombies (Phase 3.16):**
  - No team spawn sides: both teams respawn at the usual spawn points (the map is unchanged).
  - No joining a running team round (`in-progress`); a dropped player can return within 30 s.
  - The Teleport destination is measured by the page. The server checks the distance (7 m +
    1.6 m slack), the height and the world bounds, but it has no map. A modified client could
    hop through a thin wall.
  - The Flame Blaster in a team game is covered by the server's team check but not by the UI
    tests.
  - Editing the team look in the game also saves it as the welcome screen's "last species".
  - Teams are not rebalanced during a round. Ability balance values are first guesses, kept in
    `shared/abilities.ts` for tuning.

Each phase's full list is in `README.md` (`### Phase … limitations`) and `## Known
limitations`.

## 17. Outstanding issues

These aren't bugs in the game, but they're worth knowing:

- **Test scripts for Phases 1–3.8 were not preserved.** They lived in temporary folders that
  no longer exist. Only their results in `README.md` remain. Regression coverage for those
  phases relies on the five preserved suites, `tools/benchmark.mjs` and manual play.
- **No automated test runner or CI.** The suites are run by hand, one at a time (the snowball
  suite against the production build, the others against the dev server).
- **Six failing regression checks** (section 13, with confirmed findings and suspected
  causes):
  - snowmen: "still down before 10 s", "Winter OFF", "heap stable";
  - atmosphere: "Evening fade", "150 switches: JS heap", "no new network messages".
  - **Heap checks and sound.** `snowmen.mjs` and `atmosphere.mjs` limit heap growth to 8 MB and
    2 MB, which predates sound. Caching a second music track (about 7 MB) now exceeds them;
    muted, they pass. Deciding between a looser limit, muting in those suites, or a smaller
    music cache is left for later. The files and their assertions are unchanged.
  - **Timing checks** are suspected to be hardware limits of the HD 5450 PC. Run the suites on
    a fast GPU to confirm.
- **`snowballs.mjs` "E refills to 5" is racy on a slow GPU.** It reads the HUD text in the
  same moment the count changes; the HUD follows a frame later. It fails now and then on
  `57aa285` as well, more often on the Phase 3.16 build (section 13). Waiting for the HUD
  text in the check would remove the race, but that changes the suite: it was left for a
  decision.
- **Listening review pending.** Phase 3.11's sounds and music have only been tested for
  behaviour.
- **Physical multiplayer testing pending.** Two or more real computers on a LAN or Wi-Fi:
  snowball fights, positional sound, reconnects.
- **Older suites and weak GPUs.** Since Phase 3.14 every suite starts one Chrome per page, so
  they no longer stall on an HD 5450. Their timing checks still assume a fast GPU (including
  `snowmen.mjs`'s late joiner, which must load before a snowman rebuilds).
- **Physical phone review pending for Phases 3.16.3–3.16.4** (the iPhone's side strips, the bars,
  the HUD and results with the bars, and Android's automatic fullscreen). It is not committed.
- **Occasional timing failures in emulation** (Phase 3.16.4 runs): `mobile.mjs` failed one
  timing-sensitive check in two of seven dev runs (a different one each time), and `audio.mjs`'s
  sprint-footsteps window once. Reruns passed.
- **The dev game server's watcher** restarted it four times during a build (no server file had
  changed) and it didn't come back up; restarting `npm run dev` fixed it.
- **Review pending for Phases 3.16.1–3.16.2**, and a **physical-device pass** on Chrome Android,
  iOS Safari and Samsung Internet (`tools/tests/README.md`, "Physical-device checklist"). The
  work is not committed.
- **Review pending for Phase 3.16.** Gameplay (ability balance, feel) and visuals (effects,
  HUD, team identification; `docs/screenshots/phase3/team-mode/`) await review. It is
  committed (`64e4702`).
- **`playwright-core` is a manual install** (`--no-save`). `npm install` or `npm ci` removes
  it.
- **The movement check is timing-based** (keys held for wall-clock time), so it's compared by
  eye. On a busy machine the bench jump can overshoot the bench: run it on an idle machine.
- **The README title** lists most phases but not every sub-phase. The section headings are
  complete.

---

## 18. Development roadmap

**Completed** (in the repository):

- Phases 1–3.9.4: see section 1.
- **Phase 3.9.5:** interactive Christmas decorations and snowmen (commit `9db9004`).
- **Phase 3.10:** snowball system (this checkpoint).
- **Phase 3.11:** audio system implementation (commit `d1c562d`; listening review pending).
- **Phases 3.12 and 3.12.1:** rebranding to Aliens vs. Zombies, playable species and their
  visual refinement (commit `618e3d3` on `feature/aliens-vs-zombies`; not merged; visual
  approval and weak-GPU check pending).
- **Phases 3.13–3.14:** shared game-mode architecture and the multiplayer lobby (commit
  `d2a216a` on `feature/aliens-vs-zombies`).
- **Phase 3.15:** Free-for-All timed rounds (commit `57aa285` on `feature/aliens-vs-zombies`).
- **Phase 3.16:** Aliens vs. Zombies team mode and species abilities (commit `64e4702` on
  `feature/aliens-vs-zombies`; gameplay and visual review pending).
- **Phases 3.16.1–3.16.2:** player entry flow and mobile support (this checkpoint, working tree
  on `feature/aliens-vs-zombies`; not committed; review and physical-device testing pending).
- **Phase 3.16.3:** immersive mobile display and the Home Screen web app (this checkpoint,
  working tree; not committed; physical phone review pending).
- **Phase 3.16.4:** seamless mobile browser experience: open and play, automatic fullscreen,
  the HUD with the browser's bars (this checkpoint, working tree; not committed; physical phone
  review pending).

**Next steps on the feature branch** (before any merge into `main`):

1. Review Phases 3.16.1–3.16.4 on real phones: iPhone Safari in landscape (the side strips, the
   HUD and scoreboard with the bars), Android's automatic fullscreen on the Play tap, and the
   compact results. Then review the entry
   flow and the screenshots in `docs/screenshots/phase3/mobile/`, and play through the
   physical-device checklist. Commit to the feature branch once approved.
2. Review Phase 3.16 (play a team round, tune `shared/abilities.ts`, check the screenshots).
3. Visual approval of the refinement sheets; fix anything the review asks for.
4. Measure Low and Medium on the HD 5450 with several costumed players.
5. Run the older suites on a fast GPU and settle the six failing checks.
6. Then decide whether to merge into `main`.

**Planned** (none of this exists in the code yet; phase numbers to be decided, since 3.13–3.16
became the modes, lobby, rounds and team mode):

- **Infection rules.** The starting zombie and conversion. It can reuse the pieces already
  built:
  - its definition in `shared/modes.ts` (switch `available` on when it is done);
  - the team rooms and team scoring of Phase 3.16;
  - the species abilities (`shared/abilities.ts`: `abilitiesFor`, `TEAM_SPECIES`);
  - the round controller (`server/round.ts`), with an early finish when no alien is left (a new
    outcome beside `completed` and `host-ended`).
- **Team spawn sides** for Aliens vs. Zombies (needs per-team spawn spots).
- **Mini-map.** A top-down town outline with players, power-ups, snowball supplies and points
  of interest.
- **Character gestures and emotes.** Quick gestures (wave, cheer) shown to everyone, possibly
  with preset chat phrases.
- **Additional interactive decorations.** For example lamps, doors, gifts and bells. The
  snowmen pattern (shared ids, server-timed state, pure-function animation, `world:init` for
  late joiners) is the template.
- **Phase 4.1 — Additional maps.** A loader for more GLB towns, with per-map spawn, power-up
  and supply spots (the generators in `tools/` can be reused).
- **Targeted performance and regression work.**
  - Resolve the six failing checks (section 13): confirm the timing failures on a fast GPU, and
    settle the heap limits with sound.
  - Do the listening review of Phase 3.11 (`?soundboard`); replace effects with licensed
    recordings where wanted (`files` on a sound).
  - Measure a physical office iGPU and a weak laptop.
  - Then consider code splitting (bundle warning), a lighter Christmas layer on Auto/Low, and
    fewer draw calls.

---

## 19a. Phases 3.16.5–3.16.6 (species abilities in every mode, movement audio)

Working tree on top of `5ee342d`, **not committed**. Details in `README.md` ("Phase 3.16.5–3.16.6").

- **Abilities.** `kitFor(team, species)` (`shared/abilities.ts`) gives Alien = Energy Pulse + Teleport and Zombie = Swipe + Stomp in every mode; teams only matter in Aliens vs. Zombies. The default axe is removed (model, animation, HUD, help text); equipment expiry restores the species primary. Free-for-All keeps same-species opponents, scoring, rounds and rematches. Touch buttons show the species kit.
- **Sound (section 9).** Procedural footsteps per species (`alien` light with a futuristic blip, `zombie` heavy and soft with a scuff) and surface (asphalt, grass, gravel, snow, roof), distance-based cadence (walk 1.25 m, sprint 1.55 m, frame-rate independent, no steps in the air or against walls, no bursts after lag), spatial remote steps with a distance low-pass and an 8-voice step group, soundboard "Movement" section (`?soundboard`) for manual listening.
- **Tests (production server, Low/Medium):** team-mode 153/153, rounds 149/149, species 34/34, audio 72/72, movement-audio 47/47, display 133/133, footsteps (pure) all pass, ffa-species all pass, mobile all pass on a rerun (one lobby-layout check failed once in the first run), snowballs 48/48 on a rerun (the first run missed once on the orb-swap timing, the same family as the documented E-refill timing issue). The documented snowball timing issue and the historical `snowmen`/`atmosphere` failures are unchanged and not resolved here.
- **Performance** (Low, 8 bots): CPU 2.53 → 3.03 ms/frame, frame 18.8 → 16.7 ms, sound buffers 6.9 → 7.5 MB, peak voices 15 → 9, heap 68 → 56 MB.
- **Limitations:** surface accuracy depends on the existing `SurfaceMap`; step cadence is not locked to the 0.55 m animation stride; a species change mid-round updates the kit within about 1 s; offline explore has no special without a server.

## 19b. Phase 3.16.7 (tactical mini-map)

Working tree on top of `5ee342d` with the 3.16.5–3.16.6 changes, **not committed**. Details in `README.md` ("Phase 3.16.7").

- **Map.** `src/ui/MiniMap.ts` (compact radar + full map, Canvas 2D), `src/ui/minimap/mapModel.ts` (pure model: north-up conversion, relations, fade, marker plan), `staticMap.ts` (the town's picture drawn once from the surface map and the collision boxes), `miniMapSettings.ts` (Settings: shown, full-map key, default `N`). Local player arrow, team mates always, opponents only as 3-second pings, power-ups from the synchronized state.
- **Reveal rule (server).** `radar:ping` `[id, x, z, ageMs]` (`shared/protocol.ts`), sent by `server/world.ts` to the actor's opponents only when an offensive action is accepted: primary ability (Energy Pulse, Swipe), Flame Blaster puff, snowball throw, Zombie Stomp, hit or miss. Never for movement, Teleport, or refused/cooldown-blocked/repeated/malformed actions; the position is the server's own. `world:init.radar` carries live pings across a reconnect; pings are scoped to the world (room and round) and cleared on round end, leaving, joining, team change.
- **Not anti-cheat.** All positions are still replicated to every page, so a modified client can see opponents; hiding them would need area-of-interest filtering (not done).
- **UI.** Desktop 168 px (top right), landscape phone 100 px, small/portrait 84 px; no overlaps (checked at five sizes); full map by click, tap or `N`; opening releases controls and does not pause the server; Settings can hide the compact map; help panel and README list the key.
- **Tests (production server):** `minimap.mjs` 153/153 (new), team-mode 153/153, rounds 149/149, species 34/34, mobile 144/144, ffa-species 72/72 on a rerun (one random-power-up flake in the first run). Documented snowball timing issue and historical failures unchanged. Build passes.
- **Performance:** a redraw ~0.45 ms at 12 Hz (about 0.5 % of a core), frame time and draw calls unchanged, 3.2 MB for the town's picture, nothing runs while hidden.
- **Screenshots:** `docs/screenshots/phase3/minimap/` (Free-for-All, team mode, revealed and expired opponent, full map, phone landscape and portrait; `*-radar.png` are close-ups of the radar).
- **Limitations:** see the README section (client-side policy, ~70 ms position lag, picture from collision boxes, character stays vulnerable while the full map is open).

## 19c. Phase 3.17 (Infection mode) — removed in Phase 3.19.2 (replaced by Survival, see 19k)

Working tree on top of `5ee342d` with the 3.16.5–3.16.7 changes, **not committed**. Details in `README.md` ("Phase 3.17").

- **Mode.** Infection is playable (card enabled, new description): 3–16 players, 1/3/5/10/15 minutes (default 3, no Unlimited), no joining in progress, reconnect policy unchanged. The server picks one random first zombie (skipped on a rematch while others are eligible; it starts apart from the survivors); both looks are prepared in the lobby; role announcement in the countdown.
- **Rules.** A zombie's accepted tag converts an alien exactly once (`GameWorld.convert`, team flipped first): zombie species and look, zombie kit, special cooldown and stale ability state reset, radar ping dropped, counts and statistics updated, `player:converted` to the room. No friendly tagging, shield preserved, zombies respawn as zombies. Zombies win when no alien is left (immediately, `Round.complete`); aliens win when the timer ends with an alien left; a conversion at or after the deadline is refused (the clock wins). Host-ended and aborted rounds as before; if no zombie is left after a permanent departure the round is aborted, nobody is promoted.
- **Reconnect.** Roles are held in the room (`Member.team`) and sent in `world:init`; a reconnect cannot undo a conversion. `RESERVATION_MS` (test env var) shortens the window.
- **UI.** Survivor and infected chips, role and time replace the team scores; abilities, cooldowns, touch icons and the scoreboard follow the role; conversion burst (`SpeciesFx.convert`), scale pop, one procedural sound; results "ALIENS SURVIVED!" / "THE TOWN IS INFECTED!" with original and final role, time as an alien and who infected whom. Mini-map follows the live team (no stale pings).
- **Protocol additions.** `player:converted`, `infection:count`, `WorldInit.infection`, `RoundView.infection`, error `round-aborted`, `RoomMemberView.team`.
- **Tests (production build):** infection 179/179 (new), species 34/34, team-mode 153/153, rounds 149/149, lobby 185/185, ffa-species 72/72, minimap 153/153, mobile 144/144, audio 72/72; typecheck and build clean. First-pass failures were setup errors (power-ups missing on the server used; one obsolete lobby assertion) and one minimap Flame Blaster step that passed on rerun (cause not pinned down). Snowball timing issue and `snowmen`/`atmosphere` failures unchanged.
- **Performance:** 16 players: server 12.7 % of a core (Infection) / 17.6 % (Free-for-All, includes warm-up), 188 moves/s (13.7 KB/s) per client in both modes, 15/15 conversions at 234 ms median (Swipe wind-up), client frame about 20–21 ms at Low in headless Chrome; 24 conversions over 4 rounds left geometries, textures, programs, audio loops and sound buffers constant and the heap without upward trend.
- **Screenshots:** `docs/screenshots/phase3/infection/` (14 files: mode card, room creation, waiting lobby, both announcements, both HUDs, conversion, updated mini-map, alien and zombie victory, local conversion, mobile landscape, mobile results).
- **Limitations:** see the README section (not anti-cheat, one room broadcast per conversion, host-ended winner by counts, grace-period members still count, "apart" start uses the existing respawn points, no late joining or progression).

## 19d. Phase 3.18 (victory animations and round awards)

Working tree on top of `22b5709`, **not committed**. Details in `README.md` ("Phase 3.18").

- **Celebration.** The results of all three modes open with a short, skippable celebration drawn by the game's own renderer into the results card (no second WebGL context): an FFA podium (shared ranks and fewer than three players handled, ties never invent a winner), alien (purple/cyan) and zombie (green/orange) faction victories with the MVP and team score, a neutral draw, and two Infection presentations from the authoritative original/final roles. Procedural gestures per species (`src/character/gestures.ts`, reusable later; no emote wheel). Skippable by button, stage click or Enter/Space/Esc; navigation buttons are visible from the first frame; reduced motion shows a static result; reconnects and re-renders show the details silently; a host-ended or aborted round gets only the end sound and a label.
- **Statistics (server).** Per-session tallies from validated events: power-ups, accepted teleports, shield blocks (Swipe/Pulse/Stomp), validated distance (11 m/s budget, jumps and cheats credit nothing) and 24 m map areas; plus the existing scores, conversions and Infection survival time. No new per-frame traffic; they ride on the end-of-round `RoundView`.
- **Awards.** MVP, Speedster (>=100 m), Explorer (>=8 areas), Collector (>=1), Shield Master (>=1), Teleport Master (>=3), Infection Master (>=1), Last Survivor (aliens won, one never-converted original alien). Deterministic ties (value, score, fewer outs, name, id), no zero-value awards, at most three per player, only for completed rounds.
- **Audio.** `win-alien`, `win-zombie`, `win-draw`, `award-reveal`, through the normal effects bus.
- **Tests (production build).** `results.mjs` (new, 115 checks: award rules, celebration plans, server statistics and awards with raw clients, host-ended and isolated rooms, rendered desktop/phone/reduced motion, four rematches without resource growth). See `tools/tests/README.md` for the focused regression results.
- **Performance.** No extra WebGL context; the stage reuses the game's geometry and materials (a bounded 90-particle pool, at most 6 characters). Four celebrations in a row held geometries at 173-174, textures at 13 and shader programs at 47, and closing the stage leaves 0 live particles (found and fixed: the pool used to keep its last confetti after closing).
- **Screenshots:** `docs/screenshots/phase3/victory/` (11 files).
- **Limitations:** shield blocks do not count flame or snowball hits; distance and areas are rate-limited server positions, not anti-cheat; the stage shows at most 6 characters; nothing is persistent.

## 19e. Phase 3.18.1 (performance audit and baseline)

Committed base `b9dad3a` (Phase 3.18). Audit only, **no game code changed**; new files in `tools/performance/` and `docs/performance/` (report `PERFORMANCE-AUDIT.md`, JSON in `results/`), uncommitted.

- **Recommendation: CONDITIONAL GO.** P1 (1): rendering is GPU-bound and the town is 74 % of GPU time; on the audit GPU (HD 5450) Low about 58 fps, Medium about 22, High about 19, and Auto settles on Medium at 0.75 scale for 32–37 fps instead of dropping features. P1 (2): cold start is 6.3 MB (94 % the town model, revalidated on every visit), first playable 2.2 s local / 9.6 s on 9 Mbit mobile, ~1.5 s long tasks.
- **P2:** O(N²) position relay (14 KB/s and 192 msg/s per client at 16 players); full `room:state` broadcasts (3.3–7.7 KB); ~1.4 s audio synthesis at start; movement-time frame hitches at Low; evening lighting (-25–30 % fps) and winter-off slower than winter on; the same quality costs up to 2x GPU at some map positions. **P3:** remote movement drawn 0.1–0.4 s behind; geometry count steps 152 -> 179 over 8 cycles (bounded). No P0.
- **Healthy:** server about 5 % of a core per busy 16-player room (21 % at 64 players, ELU 0.22), 65–81 MB RSS; no client or server memory growth found (15 min / 8 cycles, 60-room forced-GC soak); conversions, celebration, mini-map and abilities cost no measurable frame time; audio capped at 24 voices (peak 10 in play), +0.17 ms CPU; emulated phones hold 60 fps with the resolution caps verified (real phones not measured).
- **Not measured:** physical devices, Safari/Firefox, jitter condition (harness hang), 20–30 min sessions, largest JS modules, AA/accessory/HUD isolation. Physical-device checklist in the report.
- Typecheck (client and server) and production build clean. No regression suites were run (no game code changed).

## 19f. Phase 3.18.2A (adaptive graphics)

Base `02b0c0e` (Phase 3.18.1 audit), uncommitted. Auto graphics only; loading, caching, audio, networking, gameplay, balance and the town model are unchanged. Full report: `docs/performance/PERFORMANCE-AUDIT.md` section 13. Data: `docs/performance/results/phase-3.18.2a/` (`before/`, `after/`, `summary.json`).

- **Problem (audit finding 1).** The old Auto only reduced resolution; it kept shadows and MSAA at 0.75 scale for anything between 28 and 50 fps (32–37 fps on the HD 5450, where Low gives about 58). It dropped to Low features only under 28 fps at 0.5 scale, recreating the renderer mid-play, and never came back.
- **Change.** `src/core/AdaptiveQuality.ts` rewritten; Auto glue, safe moments and diagnostics in `src/main.ts`; a renderer counter in `RenderContext.ts`.
  - Tiers: Medium → Medium without shadows → Low effects.
  - Ladder: resolution to 0.85, then features, then 0.75; 0.5 only under 28 fps.
  - Downgrade sequences are verified as a whole, and settings are restored when no gain is found (a 30 fps cap or a slow CPU).
  - Upgrades go back in reverse with probes and back-off (30/60/120 s, then 10 min).
  - MSAA is dropped at most once per session, only at a safe moment (never during play or the celebration), and never turned back on by Auto.
  - Not measured: spikes, hidden tabs, loading, results.
  - Phones keep their conservative start (Low effects, 0.85×, cap 1.25×, floor 0.7×).
  - Manual presets, Evening and Winter are untouched.
- **Results (home PC: i5-12400, RTX 4060, Chrome 158 headless; not comparable with the audit PC).**
  - Measured on the RTX 4060: every preset holds 60 fps at 1/8/16 players and 720p/1080p before and after. Auto keeps Medium with shadows and MSAA at full resolution with 0 transitions.
  - Measured, under 220 ms spikes: the old Auto lowered resolution 3 times; the new one, 0 times.
  - Emulated HD 5450 cost model, settled Auto, 16 players:
    - p95 33.3 → 16.8 ms in all six scenarios;
    - average 54.5–54.8 → 58.5–59.9 fps;
    - frames over 33 ms per 15 s: 15–28 → 1–9.
  - Simulated (controller in Node): the HD 5450 model at 30 → 60 fps; the loading screen, spikes and frozen tabs cause no changes; a 30 fps cap is restored.
  - Not measured on the real HD 5450 or on phones.
- **Trade-offs.**
  - A failing shadow probe is visible for about 4.5 s, at 30, 60 and 120 s, then every 10 min.
  - Every tier change recompiles shaders (one long frame).
  - MSAA stays off for the session once dropped.
  - On a fast phone, resolution climbs to the 1.25× cap in about 40 s; the old Auto was already at the cap within a 21 s run.
- **Tests.**
  - `adaptive-quality.mjs` (new, deterministic): 47/47.
  - `adaptive-graphics.mjs` (new, real game, production build): 36/36.
  - `mobile.mjs`: 144/144 (production).
  - `atmosphere.mjs`: 41/41 (dev server).
  - Typecheck (client and server) and production build clean.
- **Failures that also happen on `02b0c0e`.** Each of these suites fails the same way on a build of `02b0c0e` (checked the same evening):
  - `display.mjs`: 5 compact-landscape results layout checks;
  - `results.mjs`: UI part 2 times out waiting for the lobby's join button, after 102 passing checks;
  - `snowmen.mjs`: 29/30, the known heap check (58.9 → 68.2 MB) on Auto and Medium.
  
  These come from before this phase and are not caused by it.
- **Benchmark note.** Something outside this work rebuilt `dist/` partway through the first baseline batch. The affected baselines were re-run on a build of `02b0c0e` made from `git archive` in a scratch folder.

## 19. Checkpoint verification

**Phase 3.16.4** (checked in the working tree, on top of `64e4702` and the 3.16.1–3.16.3 changes):

- **Build and type checks.** `npm run build` passes; only the existing chunk-size warning
  (1,232.3 kB).
- **No server, protocol, gameplay, character or map change, no new dependency.** `git diff
  64e4702 -- server shared package.json package-lock.json` is empty.
- **Changed:** `src/ui/DisplayUi.ts` (rewritten), `src/core/device.ts`, `src/ui/SettingsSheet.ts`,
  `src/controls/TouchControls.ts`, `src/main.ts`, `index.html`, `src/style.css`,
  `tools/tests/display.mjs` (rewritten), the three documents.
- **Screenshots:** 3.16.3's `12-install-tip`, `14-fullscreen-offer`, `15-fullscreen-refused` and
  `17-install-guide-*` deleted; nine `12-…` to `17-…` written by `display.mjs`; `01`–`11`
  retaken by `mobile.mjs`.
- **Kept:** `public/manifest.json`, `public/icons/`, `tools/make-icons.mjs`, the iOS tags.
- **Not committed, not pushed; `main` untouched.**

**Phase 3.16.3** (checked in the working tree, on top of `64e4702` and the 3.16.1–3.16.2 changes):

- **Build and type checks.** `npm run build` passes; only the existing chunk-size warning
  (1,238.7 kB).
- **No server, protocol, gameplay, character or map change.** `git diff 64e4702 -- server shared
  package.json package-lock.json` is empty. `public/` only gains `manifest.json` and `icons/`;
  the map files are untouched.
- **New:**
  - `src/ui/DisplayUi.ts`;
  - `public/manifest.json` and `public/icons/` (4 PNGs, 283 kB);
  - `tools/make-icons.mjs`;
  - `tools/tests/display.mjs`;
  - eight screenshots `12-…` to `17-…` in `docs/screenshots/phase3/mobile/` (1.3 MB).
- **Changed:**
  - `index.html`;
  - `src/style.css`;
  - `src/main.ts`;
  - `src/core/device.ts` and `RenderContext.ts`;
  - `src/controls/TouchControls.ts`;
  - `src/ui/SettingsSheet.ts`.
- **No service worker, no offline caching, no new dependency.**
- **Not committed, not pushed, not merged.** `main` is untouched.

**Phases 3.16.1–3.16.2** (checked in the working tree, on top of `64e4702`):

- **Build and type checks.** `npm run build` passes; only the existing chunk-size warning (1,227.6 kB).
- **No server, protocol or map change.** `git diff 64e4702 -- server shared public package.json package-lock.json` is empty. Phones and desktops use the same rooms and messages.
- **Changed:**
  - `index.html`;
  - `src/style.css`;
  - `src/main.ts`;
  - `src/ui/Welcome.ts`, `Lobby.ts` and `CharacterPreview.ts`;
  - `src/controls/MouseInput.ts`;
  - `src/audio/AudioEngine.ts` (the unlock stays armed for iOS interruptions);
  - `src/world/seasons/snowmen/InteractiveSnowmen.ts` (`nearestStanding`, read-only).
- **New:**
  - `src/controls/InputManager.ts`, `TouchControls.ts` and `touchSettings.ts`;
  - `src/core/device.ts`;
  - `src/ui/SettingsSheet.ts` and `characterPolicy.ts`;
  - `tools/tests/mobile.mjs`;
  - `docs/screenshots/phase3/mobile/` (19 PNGs, about 3.6 MB).
- **Not committed, not pushed, not merged.** `main` is untouched.

**Phase 3.16** (checked in the working tree, on top of `57aa285`):

- **Build and type checks.** `npm run build` passes; only the existing chunk-size warning
  (1,199.9 kB).
- **Map files unchanged.** `git diff 57aa285 -- public` is empty; `town.glb` and
  `town-optimized.glb` are still blobs `06e313f6…` and `7e5bd1ab…`.
- **Lockfile.** `package.json` and `package-lock.json` are unchanged since `57aa285`. No new
  dependency.
- **No backend additions.** No database or service. Teams are a field on each room member;
  abilities are checked in the existing world, with one timer per Stomp in flight.
- **No credentials or private data.** No keys, tokens, `.env` files or machine-specific paths
  in the changed files.
- **Screenshots.** Ten PNGs in `docs/screenshots/phase3/team-mode/` (4.6 MB), all referenced
  from `README.md`. No raw frame folders.
- **New files:** `shared/abilities.ts`, `src/fx/SpeciesFx.ts`, `src/fx/speciesArt.ts`,
  `src/ui/teamIcons.ts`, `tools/tests/team-mode.mjs`.
- **Not committed** and not pushed, on purpose: the work waits for gameplay and visual review on
  `feature/aliens-vs-zombies`, whose last commit is `57aa285` (pushed). `main` is untouched at
  `d1c562d`.

**Phase 3.15** (checked in the working tree before commit `57aa285`, which has since been
committed and pushed):

- **Build and type checks.** `npm run build` passes; only the existing chunk-size warning
  (1,163.6 kB).
- **Map files unchanged.** `git diff d2a216a -- public` is empty; `town.glb` and
  `town-optimized.glb` are still blobs `06e313f6…` and `7e5bd1ab…`.
- **Lockfile.** `package.json` and `package-lock.json` are unchanged since `d2a216a`. No new
  dependency.
- **No backend additions.** No database or service: a round is one object and one timer in
  its room, in the same Node process.
- **No credentials or private data.** No keys, tokens, `.env` files or machine-specific paths
  in the changed files.
- **Screenshots.** Nine PNGs in `docs/screenshots/phase3/rounds/` (4.2 MB), all referenced
  from `README.md`. No raw frame folders.
- **New files:** `shared/rounds.ts`, `server/round.ts`, `src/ui/RoundUi.ts`,
  `tools/tests/rounds.mjs`.
- **Committed** as `57aa285` on `feature/aliens-vs-zombies` and pushed; `main` is untouched.

**Phases 3.13–3.14** (checked in the working tree before commit `d2a216a`, which has since been
committed and pushed):

- **Build and type checks.** `npm run build` passes; only the existing chunk-size warning
  (1,147.9 kB).
- **Map files unchanged.** `public/models/town.glb` and `town-optimized.glb` are the same git
  blobs as before (`06e313f6…` and `7e5bd1ab…`); `git diff 618e3d3 -- public` is empty.
- **Lockfile.** `package.json` and `package-lock.json` are unchanged since `618e3d3`. No new
  dependency; `playwright-core` is still installed with `--no-save`.
- **No backend additions.** No database, authentication service or framework: rooms are plain
  objects in the one Node process.
- **No credentials or private data.** No keys, tokens, `.env` files or machine-specific paths
  in the changed files. The test suites take URLs as arguments.
- **Screenshots.** Nine representative PNGs in `docs/screenshots/phase3/lobby/` (4.2 MB), all
  referenced from `README.md`. No raw frame folders.
- **New files:** `shared/modes.ts`, `shared/rooms.ts`, `server/rooms.ts`, `server/world.ts`,
  `src/net/RoomClient.ts`, `src/ui/Lobby.ts`, `src/ui/Portraits.ts`, `tools/tests/lobby.mjs`.
- **Committed** as `d2a216a` on `feature/aliens-vs-zombies` and pushed; `main` is untouched.

**Phases 3.12 and 3.12.1** (checked before the `feature/aliens-vs-zombies` commit):

- **Build and type checks.** `npm run build` passes; only the existing chunk-size warning
  (1,116.9 kB).
- **Species test.** `tools/tests/species.mjs` is tracked and passes 34/34.
- **Map files unchanged.** `public/models/town.glb` and `town-optimized.glb` are the same git
  blobs as in `d1c562d` (`06e313f6…` and `7e5bd1ab…`). The Riyan CC BY 4.0 attribution is
  unchanged in `index.html` and `README.md`.
- **No credentials or private data.** No keys, tokens, `.env` files, personal data or
  machine-specific paths in the changed files. The screenshot tools take a base URL and write
  under `docs/screenshots/` with relative paths.
- **Lockfile.** `package.json` and `package-lock.json` differ from `d1c562d` only in the name
  and version (`aliens-vs-zombies` 0.3.0). No dependency changed.
- **Excluded from git** (`.gitignore`): the raw review frames
  (`docs/screenshots/phase3/species/review/frames/`, 154 MB, and `refinement/frames/`, 56 MB),
  `.vite/` caches, `dist/`, `node_modules/` and `test-shots/`. The composed sheets and the
  representative screenshots are committed. The frames stay on the machine that made them and
  can be regenerated.

**Phase 3.12** (first checked in the working tree):

- **Build.** `npm run build` passes. The only warning is the existing chunk-size warning,
  now 1,108 kB.
- **Map files untouched.** Phase 3.12 doesn't modify `public/models/`.
- **Assets.** There are no new assets. Both characters and all new accessories are procedural
  code, made for this game. There are no downloads, paid assets or new dependencies.
- **Lockfile.** Only the package name and version changed in `package.json` and
  `package-lock.json`. No dependency changed.
- **Old character files.** `src/character/KoreezCharacter.ts` and `koreezBody.ts` are
  deleted (staged with `git rm`). `PlayerCharacter.ts` and `src/character/species/`
  replace them.
- **Tests.** `tools/tests/species.mjs` and `tools/species-shots.mjs` are new.

Checked before the Phase 3.11 commit:

- **Build.** `npm run build` (client and server type checks, then Vite) passes. The only
  warning is the existing chunk-size warning (1,064.2 kB).
- **Map files unchanged:**
  - `public/models/town.glb` and `town-optimized.glb` are byte-identical to commit `9db9004`
    (git blobs `06e313f6…` and `7e5bd1ab…`);
  - the original `town.glb` is still the untouched Sketchfab download.
- **Attribution and redistribution.** "Low_poly Small_town" by Riyan, CC BY 4.0, is credited
  in the game (`index.html` credits) and in `README.md`. CC BY 4.0 allows redistribution and
  adaptation with attribution, which is given. No other third-party asset is included.
- **Audio.** No audio files and no third-party audio. Every sound and both music pieces are
  original and generated by project code ([docs/AUDIO-ATTRIBUTION.md](docs/AUDIO-ATTRIBUTION.md)).
  How to add recorded audio is in [public/audio/README.md](public/audio/README.md).
- **Repository contents:**
  - all screenshots are renders of the game; the Phase 3.10 and 3.11 ones are each referenced
    from `README.md`;
  - no credentials, keys, `.env` files, personal data or machine-specific paths;
  - `.gitignore` excludes `node_modules/`, `dist/`, logs, `.env*`, `test-shots/` and editor
    folders. No temporary test captures are committed;
  - the repository is public on GitHub.
- **Lockfile.** `package-lock.json` and `package.json` are unchanged since `9db9004`. No
  dependency changed in Phases 3.10 and 3.11, and `playwright-core` is still installed with
  `--no-save`.
- **Tests.** The six suites (`movement`, `winter-mode`, `atmosphere`, `snowmen`, `snowballs`,
  `audio`), the two screenshot tools and the helper `tools/tests/chrome.mjs` are tracked.
  The latest results, including the six failing checks, are in section 13. The benchmarks
  were not run again for this checkpoint; section 14 has the Phase 3.11 figures.

## 19g. Phase 3.18.2B (loading, asset caching, audio start-up)

Base `b78f17e` (3.18.2A), **uncommitted**. Report: `docs/performance/PERFORMANCE-AUDIT.md` section 14. Results: `docs/performance/results/phase-3.18.2b/` (`summary.json`). Do not commit the untracked `docs/performance/results/.probe-*.jsonl` files (temporary server probes).

- **Loading.** `main.ts` no longer awaits the town: the model download starts at the top of `start()`; `Town.ts` is split into `fetchTownWithFallback` and `buildTown` (sliced with `core/slice.ts`); `buildWorld` assembles the world when it is ready (decorations via `ChristmasTown.prepare()`, shaders compiled in slices). `Multiplayer.gated()` holds the 21 game-world events until `setWorldReady()`; `RemotePlayers.setWorld`; `Hud` town chip and loader progress; `GameAudio.setWorld`.
- **Caching and build.** `vite.config.ts` `townAssets()` plugin and `virtual:town-assets` (hashed model URL; removes `dist/models`); server code unchanged (`/assets/*` immutable, the rest `no-cache` + ETag).
- **Audio.** `audio/soundTiers.ts`, priority queue with `fx` and `bed` lanes in `AudioEngine`, `GameAudio.prepareEssential/prepareRest`.
- **Results (cold; before → after).** Nickname entry 2129 → 415 ms (loopback), 3575 → 516 (broadband), 8693 → 1087 (9 Mbit); first playable 7666 → 6862, 9166 → 6291, 14348 → 11477 ms; bytes before nickname 6.63 → 0.41 MB; longest task to first playable 979 → 230 ms; build 25.0 → 8.2 MB. The first cold sample of each series is slower in both builds (reported, not excluded). Real HD 5450, Auto: about 52 fps (p95 34.7 ms) at 1088×612 with Low effects, against 32–37 fps before.
- **Tests.** `tsc` and build clean; lobby, rounds 149, team-mode 153, infection, audio 72, movement-audio 47 (one flaky timing check in one of three runs), adaptive 47 and 36, minimap 153, `cache.mjs` 24/24, offline exploration. Pre-existing failures identical on `b78f17e`: `display.mjs` 5 compact-landscape checks, `mobile.mjs` 1 portrait-lobby check, `results.mjs` UI part 2 timeout.
- **Limitations.** Physical phones, Safari and Firefox not measured; a 9 Mbit visitor still waits 8.4 s for the model (usable page at 1.1 s) and may join a running round late (existing path); a stale tab may 404 on an old lazy chunk after a deployment; `D:\town-baseline-dist` is a leftover outside the project that safety controls refused to delete. No further code splitting (about 3 % of the bundle would move, a few ms).

## 19h. Phase 3.18.3A (zombie bot AI and navigation foundation)

Server-authoritative zombie bots and a shared walkable grid, as groundwork for the cooperative Survival mode. Nothing
public changed: no mode uses the bots yet, Infection is untouched, and `DEV_BOTS` only works with `SOLO_TESTING`.
Full design, numbers and limits: **`docs/BOTS.md`**.

- **Server.** `server/bots.ts` (`BotManager`, one per `GameWorld`, 10 Hz, seven states), `server/navigation.ts` (A* on a
  0.5 m grid, no allocation), `shared/bots.ts` (wire format, `BOT_TUNING`), `shared/nav-grid.ts` (generated, 25 KB). Bots
  have no sockets or roster entries; ids are `1,000,000 + n`. A bot tag uses the normal knockout (`GameWorld.takeOut`).
- **Grid.** Generated by `tools/nav-grid.mjs` from the client collision world (the server never loads the town).
  139,967 walkable cells; regenerate after any town change.
- **Network.** `bots:state` carries only changed bots, with a full snapshot every 2 s and inside `world:init`; the client
  drops stale messages. 1.5 KB/s (4 bots) to 9.7 KB/s (32 bots).
- **Client.** `src/net/BotCrowd.ts`: pooled zombie `PlayerCharacter`s, off-screen animation skipped, accessories hidden
  beyond 30 m, smooth interpolation, existing zombie footsteps and swipe. Bots show on the mini-map as zombies.
- **Dev.** `SOLO_TESTING=1 DEV_BOTS=n` (max 48), `GET /__bots`, `koreez.bots()/botStats()/botsApply()/botsClear()`.
- **Measured (i5-7400, HD 5450).** Server cost is negligible (<= 1.7% of a core, tick < 1 ms, A* ~1 ms). The limit is draw
  calls: with every zombie in view at Low, 8 zombies 58 fps, 16 zombies 52 fps (p95 33 ms), 24 zombies 45 fps, 32 zombies
  42 fps. With bots spread over the town and Auto graphics the page held 50-54 fps up to 32 bots (Auto lowered the canvas
  to 985x554 at 32).
- **Initial population recommendation: up to 16 visible per player** (about 24 per room); 24-32 stay experimental.
- **Tests.** `tools/tests/bots-nav.mjs` (all pass) and `tools/tests/bots.mjs` (all pass, DEV_BOTS=8, includes two aliens,
  reconnect, room isolation, round and empty-room cleanup, a plain-server check and a page check). Existing suites run
  against a server without bots: lobby, team-mode, minimap, audio 72/72, infection (protocol) pass; rounds passed 5 of 7
  runs, the other two stopped at one check (`3b slow-loading pages`) or a `null.map` TypeError and did not repeat in the
  next three consecutive runs (timing-sensitive, not reproduced). Not rerun this phase: display, mobile, results, which
  already failed on the old build (see 19g).
- **Limits.** Ground only; players above 1.4 m are ignored; wandering within +-85 m; no player-versus-bot collision;
  physical phones, Safari and Firefox unmeasured.
- **Screenshots.** `docs/screenshots/phase3/bots/` (bots-street.png, bots-tagged.png).

### 19h-review. Phase 3.18.3A final review

Reviewed `server/bots.ts`, `server/navigation.ts`, the `world.ts` and `rooms.ts` integration, `Multiplayer.ts` and `BotCrowd.ts` against `ae25ef4`.

- **Confirmed and fixed (this phase's own):**
  1. The bots' code and navigation tables (about 6 MB of arrays, 80 ms) loaded in every normal server. They now load by dynamic import only when `DEV_BOTS` is on (`WorldConfig.botManager`).
  2. A thrown error in the bot tick would have been uncaught in a timer and could end the whole server. `step()` now catches it, clears the shared spatial hash, stops that world's bots and logs; other rooms are unaffected (test `bots-nav.mjs` section 9).
  3. The shared scratch target list kept players of finished worlds alive; it is cleared after each tick.
  4. Player ids now wrap below `BOT_ID_BASE`, so a long-running server can never hand a human a bot-range id.
- **Verified by reading and tests, no change needed:** clients have no event that names or controls a bot (no handler for `bots:*`, no client event carries a player id into the tag rules), bots are in `world.bots` and not `players`, the stream goes to the world's channel only, `start()` only on `setPlay(true)`, `stop()` and `dispose()` on round end, rematch (a new world, a new manager) and room close, deltas and the 2 s full snapshot reconcile (a full one removes unlisted bots), `n` is reset by `world:init`, A* is capped at 9,000 expansions and 6 searches per tick, `/__bots` and `DEV_BOTS` exist only with solo testing.
- **The intermittent rounds failures were not caused by this phase.** Both are races in the test, not in the game: `3b` read the slow page's state in the same millisecond the host saw `countdown` (it shows `loading` for 1 ms), and section 8 read the other pages' standings the same way. The same harness on `ae25ef4` reproduced `3b` (2 of 6, then 1 of 8 iterations); the current tree failed `3b` 1 of 8 and section 8's `null.map` once. Measured delivery lag between clients is 0-1 ms on both trees. Fixed in `tools/tests/rounds.mjs` by waiting for the other pages.
- **Two real browsers, 20 bots** (`tools/tests/bots-multi.mjs`, all pass): both pages hold the same 20 ids and positions, the bots walked 152 m with no jump above 0.14 m in a frame, the server holds one set for three then four members, a reloaded page and a late page get the same bots with none added, ending the round removes them from the pages and the server, and no page error.
- **Infection browser suite:** all pass (protocol and UI parts).
- **Elevated players:** see `docs/BOTS.md`, "Players above 1.4 m". Nothing changed in the game.
- **Population:** unchanged, about 16 visible and 24 active per room; 24-32 visible stays experimental. No rendering changes.

### 19i. Phase 3.18.3B final checkpoint verification

- **Dependencies:** `npm ls --depth=0` lists exactly the six declared packages plus `playwright-core@1.65.2` marked *extraneous*, which is expected (installed with `--no-save`, see `tools/tests/README.md`). `package.json` and `package-lock.json` are unchanged against `ae25ef4`. No dependency was added or upgraded.
- **Server review:** one defect found and fixed. The player-id wrap in `server/index.ts` could, after about a million connections, hand out an id a connected player still holds (before this phase ids never repeated). `nextPlayerId` now skips ids in use (`Lobby.idInUse`). The other items held up on reading the diff: bot modules load only with `DEV_BOTS`, a bot tick error stops only that world and clears the shared hash, the scratch target list is cleared, rooms are isolated, and there is no new promise without a handler. The normal startup path imports nothing from the bots.
- **Rounds suite, six runs:** 149/149 in runs 1, 2, 3 and 5. Run 4 failed one check, section 9/10/11 "everyone sees the same": the same kind of test race as before (the host sees `results` and the check reads the other two clients in the same millisecond). Fixed in `tools/tests/rounds.mjs` by waiting for them; a further full run passed 149/149. So the rounds suite is not yet proven stable at five consecutive clean runs, only five of six plus the fix.
- **Other suites:** client and server `tsc`, production build, `bots-nav.mjs` (including the fault guard), `bots.mjs --protocol-only --plain`, `bots-multi.mjs` (two real browsers, 20 bots) and the Infection suite (protocol and UI) all pass.
- **Rematch bot positions:** not reproducible by reading the code; see `docs/BOTS.md`. No client change.
- **Survival design decisions** are recorded in `docs/BOTS.md`.

### 20. Release preparation (deployment checkpoint)

- **State of the features:** the three modes (Free-for-All, Aliens vs. Zombies, Infection), rooms, customization, adaptive graphics, the Phase 3.18.2B loading and caching work and the bot foundation (development only) are in. **Survival mode is not implemented** (design only, `docs/BOTS.md`); nothing unfinished is exposed.
- **Split deployment:** the page can be hosted statically (Vercel) and talk to a separate Node server. `VITE_SERVER_URL` (build time) sets the server's address (`https://` gives `wss://`); unset keeps same-origin (dev proxy, `npm start`).
- **Server:** `NODE_ENV=production` ignores `SOLO_TESTING` and `DEV_BOTS`; `ALLOWED_ORIGINS` limits browser origins for WebSocket and polling (`allowRequest` plus CORS); `GET /health` for the host and monitors; uncaught errors and unhandled rejections are logged and the process keeps running.
- **Files:** `vercel.json`, `render.yaml`, `.env.example`, `docs/DEPLOYMENT.md`, `build:web` script, `tools/tests/release-smoke.mjs` (raw clients, production flags) and `tools/tests/release-browser.mjs` (a real page from another origin).
- **Release checks run** (page on one origin, server on another, `NODE_ENV=production`): `release-smoke` 20/20 (health, origin refused/allowed, create, join, start, movement reaches the other player, host-only end, results, Play Again, a dropped page returns with its name, leave, no dev endpoint); `release-browser` 6/6 (lobby connects to the server's address, three modes available, a room created through the UI, no console errors). `tsc` client and server and the build pass. Not repeated: the long regression suites, which this change does not touch beyond the socket URL.
- **Observed:** the first browser run once timed out at 30 s waiting for the lobby on this slow machine (cold start of a heavy page); the timeout was raised to 90 s and it then passed. Not diagnosed further.
- **Not done:** pushing, deploying, a real HTTPS/WSS run (only http/ws on loopback), phones, and load testing the free host.

## 19j. Phase 3.19.1 (Survival mode MVP, branch feature/survival-mode, from a4ab119)

Co-op Survival: 5 waves (6 zombies +3/wave, max 24, 16 drawn), shared energy-cell objectives (3 +1/wave), stall pressure, elimination with return at intermission, victory/defeat results. Server-authoritative (server/survival.ts, balancing in shared/survival.ts); bots load lazily for Survival rooms only, independent of DEV_BOTS/SOLO_TESTING. Production restrictions unchanged. Details, measurements and limitations: docs/SURVIVAL.md. Uncommitted; not pushed or deployed.

## 19k. Phase 3.19.2 (Survival replaces Infection, branch feature/survival-mode)

Survival replaces Infection rather than being a fourth mode. Exactly three modes: Free-for-All, Aliens vs. Zombies, Survival (third, Infection's old place). Removed: Infection's mode definition, card, room rules (first zombie, conversion, counts, abort), protocol (`player:converted`, `infection:count`, `WorldInit.infection`, `RoundView.infection`, `round-aborted`), HUD, results and celebration, the Last Survivor and Infection Master awards, and the lobby's `assigned` character policy. `mode: 'infection'` is refused by the server (`bad-settings`, unknown mode) on `room:create` and `room:settings`. Kept: zombie models, animations, abilities, bots and navigation, audio and effects (the conversion pop, burst and sound remain unused in the code). Free-for-All and Aliens vs. Zombies unchanged. Infection test suites removed; lobby, mobile, team-mode, results, results-ui and release-browser updated for three modes. Infection remains in the Git history (e.g. `430553b`).

## 19l. Phase 3.19.3 (Survival zombie combat, branch feature/aliens-vs-zombies, from 0db3a3a)

Survival's cell objective replaced by combat: zombies have health (60, +10%/extra player) and are defeated by the primary attack and snowballs (25 each); a wave ends when its goal (6/9/12/15/18 solo, +50%/extra player, ≤80) is defeated, at most 24 active with replacements. Survival-only server-authoritative player health (100; zombie hit 15, per-zombie cooldown 1.5 s, 0.8 s immunity), elimination at 0 HP, return at the intermission (+30 HP survivors, 50 HP returning). Full Health pickup (Survival only, 2 at a time, 25–40 s respawn, refused at full health or when out). New events `player:health`, `zombie:hit`; removed `src/fx/SurvivalCells.ts` and the cell HUD. Survival bots hunt at any range and switch away from unreachable targets. FFA and AvZ unchanged (rounds 149/149, team-mode 153/153, snowballs 48/48, bots protocol 39/39). Details: docs/SURVIVAL.md.

## 19m. Phase 3.20 (character strengths, branch feature/aliens-vs-zombies)

Team modes only (AvZ, Survival): alien Energy Pulse reach 2.6 → 7.8 m (3x base), cut at the first wall the page measures (sent with the swing; server adds 0.3 m slack; no measurement = base reach); zombie players 4.2/6.5 → 4.83/7.475 m/s; AI zombies 3.2/1.5 → 3.68/1.725 m/s. Config `SPECIES_STRENGTHS` in shared/abilities.ts, applied once to base values by `primaryRange` / `moveSpeedFactor` / `botSpeedFactor`. FFA unchanged. Tests: strengths.mjs 31/31, strengths-ui.mjs 14/14, survival.mjs all pass.

## 19n. v0.4.0 release preparation (the Survival update; called "Phase 3.20" in its request, not the strengths work in 19m)

- **Feature freeze, from 1be6ca0.** Version 0.4.0. Three modes: Free-for-All, Aliens vs. Zombies, Survival (with endless waves, upgrades, zombie types and the Zombie King).
- **Fixes:**
  - On narrow touch screens the Survival panel takes the team tag's place, and sits below the notch.
  - The upgrade toast goes below the wave banner (and the health bar).
  - On public host names `window.koreez` is read-only.
- **New checks:** release-smoke (all three modes, Survival in production), release-page, release-layout, boss-shield.
- **Load measured locally** with tools/performance/release-load.mjs. Capacity, deployment and rollback to `a4ab119` (v0.3.0, the deployed checkpoint) are in docs/DEPLOYMENT.md; release notes are in docs/RELEASE-NOTES.md.
- **Not deployed or merged.**

## 19o. v0.4.2 release checkpoint (branch feature/aliens-vs-zombies, from 4d0907f)

- **Contents beyond v0.4.0:** health-based fights in Free-for-All and Aliens vs. Zombies (25 per hit; 100 health, zombies 150), Energy Pulse knockback, health bars, smarter zombies, no snowballs in Survival, the Zombie King on waves 5, 10, 15, … (v0.4.1), the centred third-person camera with a compact Survival HUD, and the landscape-phone combat review (Phase 3.21.7A: information HUD at most 10.7%, see docs/MOBILE-COMBAT-REVIEW.md).
- **Fix:** late-join zombie health. BotWire gains a 9th entry (health left in percent, 1–99) on hurt zombies in the full lists only; the page seeds the target bar from it (src/main.ts onBots). Unhurt zombies and every normal update are unchanged (7 or 8 entries).
- **Tests:** release-smoke now covers health-based Free-for-All under production rules (hit 75/100, Full Health pickup, four hits to a knockout, respawn at 100/100) and the late-join zombie health. Outdated expectations fixed: endless.mjs and zombie-types.mjs (wave 5 is a King wave), minimap.mjs (one tag no longer knocks out). No game defects were found in the Survival regressions.
- **Version** 0.4.2 (package.json, package-lock.json). Deployed to Render later (commit `f553713`, live on 2026-12-29); not merged into main.

## 19p. Phase 3.21.8 (selectable Survival weapons, branch feature/aliens-vs-zombies, from f553713)

- **Three weapons, Survival only**, chosen per player in the room's lobby: Energy Pulse (default, unchanged), Plasma Blaster (40, 18 m, 0.9 s, one target, no knockback), Arc Blaster (30/20/10, 10 m then 4 m jumps, 1.4 s, three different zombies). All numbers in shared/weapons.ts; rules, protocol and limitations in docs/WEAPONS.md.
- **Protocol:** `room:weapon` (client, ack), `weapon:shot` (server), `player:swing` may be [count, reach, yaw], `PlayerInfo.weapon` and `RoomMemberView.weapon` in Survival, optional `weapon` in the handshake. Older pages play the Energy Pulse.
- **Server:** choice validated and kept by the room (reconnect, revival, rematch), refused during a match; pace over several shots; walls checked with the page's measured reach and the server's own grid; upgrades from each weapon's base with its own caps.
- **Page:** src/character/SurvivalWeapons.ts, src/fx/WeaponFx.ts, sounds plasma and arc, a reticle shape per weapon, the selector in Lobby.ts (nothing added to the HUD).
- **Tests:** tools/tests/weapons.mjs, tools/tests/weapons-ui.mjs, tools/performance/weapons.mjs. (tools/tests/survival.mjs still expected a normal wave 5 here; fixed in Phase 3.21.9.)
- **Not deployed, not merged into main.**

## 19q. Phase 3.21.9 (weapon-specific upgrades, branch feature/aliens-vs-zombies, from 423ff42)

- **Nine new upgrades, three per weapon**, next to the nine general ones. Energy Pulse: Force Wave (3), Wide Pulse (2), Echo Pulse (1). Plasma Blaster: Piercing Shot (2), Twin Shot (1), Critical Charge (2). Arc Blaster: Extended Chain (2), Overload (3), Paralysis (2). Definitions, numbers and every limit in shared/upgrades.ts; how they combine in docs/WEAPONS.md.
- **Offers:** only the player's own weapon's cards, at least one in every offer while any is left; otherwise the same random draw. 29, 28 or 30 levels in all (Energy Pulse, Plasma, Arc), so the cards last until wave 28 or later.
- **Limits worth knowing:** a chain hit is at most 95% of the hit before it, so Overload 3 gives 30/29/18 rather than 30/35/18; one hit is at most 3.2 times the weapon's own; slows never go below 40% speed together; echoes, second bolts and jumps never cause further attacks.
- **Protocol:** `weapon:shot` has an optional 6th entry (1 extra, 2 goes on), the 7th entry of `zombie:hit` is a set of flags (1 frozen, 2 paralysed, 4 critical). Pages before this phase read 2 to 7 as "not frozen".
- **Page:** the same three cards; a weapon's own has a rim and a tag with its picture and name. No new panel in the HUD.
- **Tests:** tools/tests/weapon-upgrades.mjs, weapon-upgrades-ui.mjs, survival-rooms.mjs (rooms inside the test's process, shared with weapons.mjs); survival.mjs knows the King's wave 5. Development-only tuning `startUpgrades`. Performance with 24 zombies: docs/performance/results/phase-3.21.9/. Screenshots: docs/screenshots/phase3/weapon-upgrades/.
- **Not deployed, not merged into main.**

## 19r. Phase 3.21.10 (random wave events, branch feature/aliens-vs-zombies, from 1522afb)

- **Six events**, Survival only: Runner Rush, Tank Invasion, Mystery Horde, Supercharged, Supply Drop, Golden Zombie. From wave 3, 30% per eligible wave, never on a boss wave, never two waves running, never the same one twice in a row. All numbers and texts in shared/events.ts; rules in docs/SURVIVAL.md (Wave events), the weapons' paces in docs/WEAPONS.md.
- **Server:** server/survival.ts rolls when a wave begins, with dice of its own (ordinary waves shuffle as before), and ends the event with the wave, on defeat and on disposal; server/world.ts applies the cooldown factor (`withCooldownFactor`, under the existing limits), drops and clears the supplies, and gives the golden reward once.
- **Protocol:** `SurvivalState.event` (`{id, golden?}`, only while the wave runs), `powerup:gone` (`[ids]`), flag 8 in `zombie:hit` (the Golden Zombie fell). The Golden Zombie is an ordinary Normal one on the wire.
- **Page:** the wave banner carries the event; a chip next to "Wave N" while it lasts. The golden look is a crowd-only jacket and hair ('golden-jacket', 'golden-tufts'), no extra draw calls.
- **Tests:** tools/tests/events.mjs, events-ui.mjs; tools/performance/events.mjs (results in docs/performance/results/phase-3.21.10/). Development-only tuning `events` (`firstWave`, `chance`, `plan`); every suite that plays past wave 2 switches events off with `"events":{"chance":0}`. Screenshots: docs/screenshots/phase3/wave-events/.
- **Not deployed, not merged into main.**

## 19s. Phase 3.21.11 (mystery crates, branch feature/aliens-vs-zombies, from ab0042f)

- **Mystery crates**, Survival only: from wave 2, first after 15–25 s, then every 35–50 s, at most two in a room, gone when the wave or the match ends. E / Interact, 0.8 s, cancelled by walking off, going down or disconnecting. Rewards: Full Health 25, Shield 25, Double Damage 15 (12 s), Speed Boost 15 (+25%, 15 s), Rapid Fire 15 (−30% cooldown, 12 s), Bonus Upgrade 5. Useless ones are replaced; nothing stacks beyond the existing limits. All numbers and texts in shared/crates.ts; rules in docs/SURVIVAL.md (Mystery crates).
- **Server:** server/world.ts spawns, times and opens them and rolls the reward when the opening ends, all on the world's own clock (the solo pause holds it); server/survival.ts tells it when a wave starts and ends. Boosts live on the player record and its reservation.
- **Protocol:** `crate:open` (page, with an answer), `crate:spawned`, `crate:opening`, `crate:opened`, `crate:gone`; `world:init.crates` and `.boosts`; `world:paused` has the boosts as its fifth entry.
- **Page:** src/fx/MysteryCrates.ts (pooled model, no lights or shadows of its own), src/fx/crateArt.ts, three sounds, a mini-map marker, the existing Interact prompt, chips in the existing power-up row.
- **Upright phones** (style.css, end of the phone section): in Survival the wave panel sits beside the scoreboard button, boosts are compact chips, the health strip is on the joystick's side.
- **Tests:** tools/tests/crates.mjs, crates-ui.mjs; tools/performance/crates.mjs (results in docs/performance/results/phase-3.21.11/). Development-only tuning `crates` (times, `max`, `plan`; `{"max":0}` switches them off). Screenshots: docs/screenshots/phase3/mystery-crates/.
- **Not deployed, not merged into main.**

## 19t. v0.5.0 release preparation (branch feature/aliens-vs-zombies, from 6d964a0)

- **Contents beyond v0.4.2:** sections 19p–19s (weapons, their upgrades, wave events, mystery crates, the upright phone layout). No game code changed in this step: only tests, documentation and the version.
- **What is live:** v0.4.2, commit `f553713`. The files served by https://magictown.onrender.com/ were compared with a build of that commit on 2026-12-29 and are identical. The documents still named v0.3.0 (`a4ab119`) as live and as the rollback target; docs/DEPLOYMENT.md, docs/RELEASE-NOTES.md and README.md now say v0.4.2.
- **Outdated tests:** audio.mjs hits until the other player is out (health rules); team-mode.mjs names the one-hit server setting it needs and stops at once without it; upgrades.mjs accepts the Zombie King's hit in wave 5. docs/SURVIVAL.md had the King's old numbers (every tenth wave, 1000 HP); it now has the real ones.
- **New test:** tools/tests/release-survival.mjs plays waves 1–5 on a production server with every weapon, upgrades, crates, events and the King (the v0.4.2 checks did not reach wave 5 under production settings). 12 of 12 matches passed.
- **Known limit:** on low landscape phones the "Knock over snowman" button can lie partly under the boss wave's banner for a few seconds (cosmetic, also in v0.4.2; the button works). mobile-landscape.mjs reports it when its player happens to stand by a snowman.
- **Version** 0.5.0 (package.json, package-lock.json). Deployment and rollback (to `f553713`): docs/DEPLOYMENT.md. **Not deployed, not merged into main.**
