# v0.4.0 mobile review

Base: `1ecd5d0` (v0.4.0 release preparation), branch `feature/aliens-vs-zombies`. Everything below was measured with **Chrome's device
emulation** on a Windows PC (RTX 4060): touch events, a coarse pointer, mobile viewports and pixel ratios, emulated safe areas. That
covers layout, input routing, the protocol and the graphics settings. It is **not** a phone: no phone GPU, no Safari, no real
fingers. The checks that need real devices are listed at the end.

## Verdict

**Ready for physical-device testing; no blocking defect left in emulation.** Ten layout and usability defects were found and fixed
(below). A solo Survival match now pauses when a phone call or the app switcher hides the page. One pre-existing results-screen
issue remains (see "Known, not fixed"). Do not call mobile support done until the physical-device checklist has been run.

## What was checked

`tools/tests/mobile-review.mjs` plays a solo Survival match at 667×375, 844×390, 915×412, 932×430 and 1024×768, each in landscape
and portrait (ten sizes, 2–3× pixel ratio, an Android user agent). At each step it measures every HUD piece, the buttons and the
page scroll:

welcome, Settings, game modes, Create, the room, customization, wave 1 (its banner; the turn-sideways notice in portrait), the HUD,
the pause menu (taps), an interruption (the page hidden), the upgrade cards (a tap), wave 2, the boss wave's banner, the boss
fight, the Ground Slam warning, the results and Play again.

Free-for-All and Aliens vs. Zombies, the joystick, camera, multi-touch, cancellation, orientation changes and reconnection are
covered by `mobile.mjs` (144 checks). Fullscreen, safe areas, viewport sizing and the compact HUD at eight sizes are covered by
`display.mjs` (133). Both were re-run on the final build.

## Defects found and fixed

| # | Where | Defect | Fix |
|---|---|---|---|
| 1 | Phones held sideways (all four sizes) | The wave banner ("Wave 1", "Boss wave 3") covered the Survival wave panel, so neither could be read. At 667×375 the boss banner also covered the health bar | The panel moves up under the round bar (in the team tag's place, as on narrow screens); the banner goes below it, a little smaller; the boss bar sits under the panel and steps aside while a banner shows; the health bar sits between the joystick and the buttons |
| 2 | Phones held upright (all four sizes) | The health bar ran into the snowball count and into the Jump and Sprint buttons | The health bar goes above the action buttons |
| 3 | Phones held upright | The turn-sideways notice was squeezed into three lines (centred with `left: 50%`) and reached down onto the boss bar; at 375×667 it also overlapped the wave banner | The notice sits left of the minimap at its natural width (two lines); the wave banner starts below it; the feed moves down while it shows; on short phones the boss bar steps aside while the boss banner shows |
| 4 | Tablet held upright (768×1024) | The turn-sideways notice covered the team tag and the wave panel | No notice on tablets (wider than 600 px upright): the HUD fits upright there |
| 5 | 667×375, boss wave | The "Time's up: … chosen for you" toast reached the Teleport button | The toast slides left, clear of the touch buttons in its rows |
| 6 | Room lobby, phones held sideways | **Start game** 33 px tall, **Ready** 39, **Copy** 40 | At least 44 × 44 px on touch screens |
| 7 | Game modes, Create, customization | The mode cards' **Create room** (37–43 px), **Create room** (42) and **Apply** (42) under 44 px | At least 44 px on touch screens; on phones held sideways the card pictures give up 8 px, so the cards still fit above the home indicator |
| 8 | Game modes, 375×667 portrait | The three cards were squeezed and cut their **Create room** buttons in half | One column of cards keeps its natural height and the list scrolls |
| 9 | Customization, tablet 1024×768 | The footer pushed **Apply** off the right edge | On touch screens the footer wraps; Apply stays on the right |
| 10 | Solo Survival, any phone | An interruption (a call, the app switcher, locking the screen) hid the page but the match kept running: the player stood still among the zombies. On desktop, leaving the game already pauses it | On a touch page, hiding the page opens the pause menu and asks the server to pause a solo Survival match at once (the server decides, as for the pause button). With others in the room the match runs on, as on desktop |

Desktop is unchanged. Every new style rule applies only to a coarse pointer or to the touch HUD (`#app.touch-ui`). The two script
changes apply only when touch buttons are on screen or the touch HUD is active. `release-layout.mjs` (including its desktop page)
and `mobile.mjs` (including its desktop and touchscreen-laptop pages) still pass.

Before and after: `docs/screenshots/v0.4.0-mobile/` (ten side-by-side sheets, CSS pixel size).

## Test results (final build)

| Suite | Result | Before the fixes |
|---|---|---|
| `tools/tests/mobile-review.mjs` (new), ten sizes | **725/725** | 76 failures (Defects 1–8, plus ignored scrolling-panel buttons) |
| `tools/tests/mobile.mjs` | **144/144** | 144/144 |
| `tools/tests/release-layout.mjs` | **48/48** | 48/48 |
| `tools/tests/display.mjs` | **128/133** | 128/133: the same five failures on `1ecd5d0` (see below) |
| `tsc` (client and server), `vite build` | clean | — |

Not run again: the unrelated regression suites (rounds, lobby, bots, Survival rules, audio and others).

## Known, not fixed

- **Results after a host ends an Aliens vs. Zombies round early, on phones held sideways** (`display.mjs` section 8, five checks,
  unchanged since `b78f17e`). The extra "the host ended this round early" note makes the left column scroll by a few lines. The
  title, the team scores, your line and the three buttons stay in view. Survival's results fit at every size tested.
- **"GO!" over the wave 1 banner** for 0.9 s as a match starts. This happens on desktop too and is transient; the script logs it
  as INFO.
- **375×667 upright:** the health bar now sits above the action buttons, which on this short screen covers the lower half of your
  own character. Lower positions collide with the contextual Interact button.

## Performance (emulation on a desktop GPU: not phone frame rates)

`tools/performance/mobile.mjs`, results in `docs/performance/results/v0.4.0-mobile/mobile.json`. A solo Survival match with 24
zombies (Normal, Runner and Tank), then the King's wave (King, 12 escorts and his summons), on Auto graphics.

| Page | Scene | CPU ×1 | CPU ×4 | Draw calls | Triangles | Auto | Canvas |
|---|---|---|---|---|---|---|---|
| Phone 844×390 @3× | 24 zombies | 1.7 ms | 8.2 ms | 342–407 | 229k–268k | Low effects, ×1.03–1.13 | 869×401 – 953×440 |
| Phone | King wave | 1.3 ms | 7.3 ms | 172–277 | 126k–200k | Low effects, ×1.24 | 1046×483 |
| Desktop 1280×720 | 24 zombies | 1.7 ms | 9.7 ms | 288–406 | 304k–413k | Medium | 1280×720 |
| Desktop | King wave | 1.7 ms | 9.2 ms | 292–412 | 333k–423k | Medium | 1280×720 |

"CPU" is main-thread time per frame; ×4 is Chrome's CPU throttling. The phone page keeps 12–13 textures, about 200 geometries,
40 shader programs and a 86–99 MB JS heap. Nickname screen in 1.1 s and Start → wave 1 in 1.3 s on localhost (the 6 MB town loads
in the background; the measured broadband and 9 Mbit figures are in `PERFORMANCE-AUDIT.md`, Phase 3.18.2B).

Mobile rendering configuration, as reviewed:
- **Automatic quality:** phones and tablets start and stay on Low effects: no shadows, no MSAA, snowfall 260 flakes in a 22 m box
  (Medium 650, High 1200).
- **Dynamic resolution:** starts at 0.85× and is capped at 1.25× (a 3× screen is never rendered at full density). On this GPU Auto
  climbed to the cap; a phone's GPU will hold it lower.
- **Zombie LOD:** at most 16 zombies drawn (the nearest), far detail beyond 30 m (five fewer draw calls each), nothing beyond 110 m.
  The King is always drawn.
- **Particles:** the flame and burst pools are sized by quality (Low on phones).

No unnecessary mobile rendering cost was found; nothing was changed. The largest remaining cost is **draw calls from a close crowd**:
16 zombies in near detail is about 400 draw calls, the same on a phone as on a desktop, because the Low tier saves triangles and
fill rate, not draw calls. If physical phones stutter in big waves, the first levers are fewer drawn zombies on handhelds or a
shorter far-detail distance. Both cost visual detail, so measure on a device first.

## Browser compatibility (from the code; not tested on devices)

| Area | Android Chrome | iOS Safari |
|---|---|---|
| WebGL | WebGL 2 through three.js; a clear message if no context | Same; iOS 15+ has WebGL 2 |
| Touch | Pointer events; `touch-action: none` on the controls | Also `touchstart`/`touchmove` `preventDefault` and `gesturestart` blocked (Safari ignores `user-scalable=no`) |
| Audio | Starts on the first tap; pauses while hidden | `webkitAudioContext` fallback; resumed on the first tap |
| Fullscreen | Automatic in the Play tap, toggle in Settings | No page fullscreen on iPhone; nothing is offered |
| Viewport | `100dvh`, `viewport-fit=cover`, `env(safe-area-inset-*)` | Same; the HUD adapts to Safari's bars (`display.mjs`) |
| WebSocket | Socket.IO with automatic reconnection (1–5 s); the room keeps a dropped player's place for 30 s | Same. Safari may suspend the socket in the background; it reconnects on return |
| Interruptions | Hidden page: touches end, audio pauses, the pause menu opens, a solo Survival match pauses | Same |

## Remaining physical-device checks

Run the checklist in `tools/tests/README.md` ("Physical-device checklist") on at least one Android phone (Chrome) and one iPhone
(Safari), with these additions for v0.4.0:

- **Survival in landscape, both directions:** the wave panel, the banner, the boss bar and the health bar with the notch and
  Safari's bars; readable at arm's length.
- **Survival upright:** the health bar above the buttons and the turn-sideways notice beside the minimap, on a short phone (iPhone
  SE) and a tall one.
- **Interruptions in a solo match:** a phone call, the app switcher and locking the screen pause the match; Resume continues it.
  Away longer than 30 s: the room keeps or drops the player as expected.
- **Performance:** a 24-zombie wave and a King wave on a mid-range Android phone and an iPhone. Check Auto's tier and resolution
  (Settings → FPS counter), sustained stutter, and heat and battery over 10 minutes.
- **Touch feel:** the joystick, the camera and Attack at once in a boss fight; jumping the Ground Slam; picking an upgrade card
  with a thumb before the timer runs out.
- **Tablets:** an iPad upright and sideways (no turn-sideways notice; the customization footer wraps).
