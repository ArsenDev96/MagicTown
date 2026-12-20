# Phase 3.21.7A — landscape phone combat review

Scope: phones held sideways, all three modes, after the health-based combat update (4fa2244). Sizes 667×320, 667×375, 844×340 (notch, bars),
844×390 (notch), 852×393 (notch), 915×360 (bars), 915×412, 932×430 (notch). Chrome's device emulation with real multi-touch: layout and input
routing, not a phone's GPU, Safari or real fingers (see "Still needs a physical device").

Tools: `tools/tests/mobile-combat.mjs` (new; PvP with three opponents, crowded Survival, multi-touch) with `tools/tests/hud-coverage.mjs`
(shared measurement) and the existing `tools/tests/mobile-landscape.mjs` (boss, Ground Slam, upgrades, results; now also a low-health
screenshot). How to run: `tools/tests/README.md`, "Phase 3.21.7A". Screenshots: `docs/screenshots/phase3/mobile-combat/{before,after}`.

## Screen coverage

Measured as the union of boxes (overlaps counted once), in % of the viewport. "Info" = the permanent information HUD (every painted piece that is
not a menu, a screen or a touch control: round bar, health strip, wave panel, snowball count, minimap, boss bar...). "Touch" = buttons plus the
joystick's resting ring, measured separately. Steady = start of a round / a fight with no power-ups and no feed. Worst = the worst of all
scenarios (power-ups active, pick-up messages in the feed, damage flash...).

| Mode | Size | Permanent info before → after | Worst moment before → after | Touch controls | Total, steady, before → after |
|---|---|---|---|---|---|
| Free-for-All | 667x320 | 9.1 → **7.9** | 13.5 → 11.1 | 14.9 | 26.0 → 22.8 |
| Free-for-All | 667x375 | 9.6 → **8.6** | 19.9 → 12.4 | 14.5 | 24.1 → 23.1 |
| Free-for-All | 844x340n | 6.8 → **5.9** | 13.0 → 8.6 | 12.6 | 19.4 → 18.5 |
| Free-for-All | 844x390n | 8.2 → **7.4** | 12.3 → 10.7 | 11.0 | 19.2 → 18.4 |
| Free-for-All | 852x393n | 8.1 → **7.3** | 13.0 → 9.8 | 10.8 | 18.9 → 18.1 |
| Free-for-All | 915x360 | 7.3 → **6.5** | 13.3 → 8.6 | 11.0 | 18.3 → 17.5 |
| Free-for-All | 915x412 | 7.1 → **6.5** | 11.7 → 8.7 | 9.6 | 16.7 → 16.1 |
| Free-for-All | 932x430n | 6.7 → **6.1** | 9.7 → 8.5 | 9.0 | 15.8 → 15.1 |
| Aliens vs. Zombies | 667x320 | 16.5 → **9.7** | 24.1 → 14.4 | 14.9 | 33.5 → 24.5 |
| Aliens vs. Zombies | 667x375 | 16.6 → **10.7** | 21.7 → 13.3 | 14.5 | 31.0 → 25.2 |
| Aliens vs. Zombies | 844x340n | 9.5 → **7.2** | 17.1 → 10.1 | 12.6 | 22.1 → 19.8 |
| Aliens vs. Zombies | 844x390n | 11.1 → **9.0** | 18.2 → 10.9 | 11.0 | 22.1 → 20.0 |
| Aliens vs. Zombies | 852x393n | 10.9 → **8.9** | 18.0 → 11.1 | 10.8 | 21.7 → 19.7 |
| Aliens vs. Zombies | 915x360 | 10.2 → **8.1** | 17.5 → 9.8 | 11.0 | 21.1 → 19.1 |
| Aliens vs. Zombies | 915x412 | 9.7 → **7.9** | 15.7 → 10.8 | 9.6 | 19.3 → 17.5 |
| Aliens vs. Zombies | 932x430n | 9.1 → **7.4** | 13.1 → 10.2 | 9.0 | 18.1 → 16.4 |
| Survival | 667x320 | 8.2 → **8.2** | 8.2 → 8.2 | 14.9 | 25.1 → 23.1 |
| Survival | 667x375 | 7.0 → **7.0** | 7.0 → 7.0 | 14.5 | 21.5 → 21.5 |
| Survival | 844x340n | 6.1 → **6.1** | 6.1 → 6.1 | 12.6 | 18.7 → 18.7 |
| Survival | 844x390n | 6.2 → **6.2** | 6.2 → 6.2 | 11.0 | 17.2 → 17.2 |
| Survival | 852x393n | 6.1 → **6.1** | 6.1 → 6.1 | 10.8 | 16.9 → 16.9 |
| Survival | 915x360 | 5.3 → **5.3** | 5.3 → 5.3 | 11.0 | 16.3 → 16.3 |
| Survival | 915x412 | 5.4 → **5.4** | 5.4 → 5.4 | 9.6 | 15.0 → 15.0 |
| Survival | 932x430n | 5.1 → **5.1** | 5.1 → 5.1 | 9.0 | 14.1 → 14.1 |

"Worst moment" is the largest of all scenarios (three power-ups and two pick-up messages up at once, the damage flash...), events included. Before, a
fight with three power-ups on a 667×375 screen showed 19.9 % of information HUD, and a team round's two-row bar alone was 10 % of a 667×320 screen.
After, the permanent information HUD is at most **10.7 %** (Aliens vs. Zombies, 667×375) and the worst moment with events included at most
14.4 %. Survival's boss wave adds the boss strip: the wave panel, boss bar, health strip and minimap together stay under about 11 % (the
landscape suite prints "steady HUD covers" 4.2–7.4 % without the minimap, which is 2.5–3.3 % more). The middle of the screen (30–70 % across,
36–74 % down) holds 0.1–0.3 % of information HUD in every scenario (only the crosshair).

Touch controls are 9.0 % (932×430) to 14.9 % (667×320, after scaling the action cluster to 88 % on screens up to 330 px tall; it was 16.9 %) and
are unchanged elsewhere. Total obstruction in a steady fight (information + touch controls): 14.1 % (Survival 932×430) to 25.2 % (Aliens vs.
Zombies 667×375), against 15.0 % to 33.5 % before.

## What was wrong, and what changed

| # | Finding (screenshots in `before/`) | Fix |
|---|---|---|
| 1 | Aliens vs. Zombies' round bar wrapped into two rows on 667-wide screens (10 % of the screen); the pick-up messages under it overlapped its second row | One row: the other team shows icon and score only, and your place among all players (meaningless for teams) is left to the scoreboard |
| 2 | Power-ups were a panel of one 150 px row each: 5.7–7.8 % of a 667×320 screen with three active, wrapping "5 s" | A chip each (icon, seconds, thin bar) side by side, about 2 % with three |
| 3 | The feed stacked 3–4 long pills (5.4 %) over the foes and the round bar | Two lines at most, smaller |
| 4 | The snowball count sat above the health strip all the time, also at 0 / 5 | Shown while you carry snowballs (an empty hand is the attack button's business) |
| 5 | **The minimap swallowed camera drags that started on it** (top right, exactly where a thumb starts to look around) | A drag starting on the map turns the camera; a tap still opens the full map |
| 6 | Every hurt foe kept its health bar for 3.5 s: three foes = three bars over the crowd | At most 3 bars on a phone (5 on desktop): the targeted foe first, then the most recently hurt |
| 7 | Name labels of three or four close foes piled up ("Ulatto") | A phone shows the four nearest names |
| 8 | The Zombie King's name was cut to "Z…" while the Ground Slam warning was up | The strip grows to fit (still one slim strip, under the wave panel); the slam warning and its ground ring are untouched |
| 9 | The upgrade cards took 54 % of a 320 px screen and covered Jump, Sprint and the attack button; the line said "Click or tap a card, or press 1–3" | A slim band (icon beside the text) in the upper middle, 29 % of the height at 320 px, clear of the buttons and your character; no mouse hint on touch |
| 10 | The "Game over" banner showed through the results card | Hidden while the results are up (all screens, not only phones) |
| 11 | The scoreboard on a phone let the power-up chips, feed and names show through | Those are hidden while it is open; the panel is 97 % opaque |
| 12 | The contextual Interact button ("Knock over snowman") reached into the minimap on 300–374 px screens (found by the new check) | It sits above Sprint on every phone up to 380 px tall (it did only below 300 px); 45 px tall after the 88 % scaling |

Checked and fine: Energy Pulse knockback and the health strip's damage shake and screen-edge flash, the low-health colours, the Ground Slam
ring and warning, the pause menu (fits 667×320 with the notch), the results card and the camera, aim and crosshair (no change to any of them; the
touch scenario still turns the camera and fires as before).

## Touch gameplay (real multi-touch, every size)

Movement with camera rotation, movement with attacking, retreating with attacking, jumping while aiming, the special ability in the middle of it,
aiming by dragging from the attack button, and a drag starting on each piece of the HUD (wave panel, health strip, crosshair, minimap, round
bar...) which must still turn the camera or move the character: all pass at all eight sizes. Information HUD pieces other than the minimap
have `pointer-events: none`, and no information piece lies over a touch control in any scenario.

## Regression

- `mobile-combat.mjs`: ffa, avz, survival, touch at 8 sizes: 0 failures (1,312 checks). `mobile-landscape.mjs` (boss, slam, upgrades, results, now
  with a low-health step): all sizes pass. `mobile.mjs` (144 checks), `combat-ui.mjs` (desktop and `--phone`): pass.
- `minimap.mjs` fails one check, "Kimi was tagged (to test a knocked-out swing)": a raw-socket server check that expects one tag to knock a
  player out, which the health-based combat of 4fa2244 changed. It does not touch this change (no server code changed).
- `aim.mjs` stops at its desktop "camera beside a building" part with "Target crashed" (headless Chrome on this machine). It does the same on the
  unmodified commit 4fa2244; the 30 checks before it pass.

## Still needs a physical device

- Thumb reach and comfort of the action cluster at 88 % on a 320 px screen; the chips, bars and text at 10.5–12 px on real panels, in daylight.
- Safari on an iPhone: the safe-area insets were set by hand here; the home indicator, the address bar collapsing mid-fight, and a drag that
  starts on the minimap (pointer capture and touch-action on iOS).
- Palm and edge touches near the bottom corners, three or more simultaneous fingers, and orientation changes mid-fight.
- Frame rate with a crowd, bars and names on a low-end phone (the emulation runs on this PC's GPU).
