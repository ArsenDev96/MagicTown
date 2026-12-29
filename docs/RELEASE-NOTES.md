# MagicTown release notes

## v0.5.0: weapons, surprise waves and mystery crates

Replaces v0.4.2, which is live at https://magictown.onrender.com/ (commit `f553713`). Deployment and rollback steps are in [DEPLOYMENT.md](DEPLOYMENT.md). Free-for-All and
Aliens vs. Zombies play as in v0.4.2; everything new is in Survival.

- **Mystery crates in Survival.** From wave 2 on, purple crates with a glowing question mark appear around the town (look for them on the mini-map). Walk up to one, press
  **E** or the Interact button and stay by it for a moment: it gives you **Full Health**, a **Shield**, **Double Damage**, a **Speed Boost**, **Rapid Fire** or, with luck, a
  **Bonus Upgrade**. Zombies do not wait while you open it, and each crate opens once, for one player.
- **Survival on a phone held upright** is tidier: the wave panel no longer covers the scoreboard button, power-ups are small chips, and the health bar moved off your character.
- **Surprise waves in Survival.** From wave 3 on, a wave sometimes has a twist: **Runner Rush**, **Tank Invasion**, **Mystery Horde** (a random mix),
  **Supercharged** (weapons fire faster), **Supply Drop** (extra health and shields on the ground) or a **Golden Zombie** that restores your full health when
  you defeat it. Never on the King's waves and never twice in a row.
- **Three weapons in Survival.** Pick yours in the room's lobby before the match: the **Energy Pulse** (as before: wide, pushes zombies back), the
  **Plasma Blaster** (a precise bolt, 40 damage up to 18 m) or the **Arc Blaster** (lightning that jumps to up to three zombies for 30, 20 and 10).
  Everyone chooses for themselves, upgrades work with all three, and your choice is remembered. Details in [WEAPONS.md](WEAPONS.md).
- **Upgrades for your weapon.** Nine new cards between waves, three for each weapon, and at least one of yours is always among the three:
  - **Energy Pulse:** Force Wave (stronger push), Wide Pulse (wider blast), Echo Pulse (a second, weaker pulse).
  - **Plasma Blaster:** Piercing Shot (goes through zombies), Twin Shot (a second bolt), Critical Charge (a chance of double damage).
  - **Arc Blaster:** Extended Chain (more jumps), Overload (stronger jumps), Paralysis (slows the zombies it hits).

### Known limits in v0.5.0

- Tested on emulated phones (Chrome), not on physical ones.
- On a low phone screen held sideways, the "Knock over snowman" button can lie partly under the boss wave's banner for the few seconds the banner shows. The button still works. (As in v0.4.2.)
- The free server's limits are the ones listed under v0.4.0 below.

## v0.4.2: health-based fights and phones held sideways

Commit `f553713`, deployed at https://magictown.onrender.com/. This version also contains everything below it (the combat, camera, HUD and phone work after v0.4.0). Deployment and rollback steps are in [DEPLOYMENT.md](DEPLOYMENT.md).

- **Fixed: hurt zombies on a late-joining or returning page.** A page that joined or came back in the middle of a Survival wave saw every zombie at full health, so the bar of the zombie you aimed at was wrong until you hit it again. The periodic full zombie list (and the list a joining page receives) now says how much health a hurt zombie has left, in percent.
- **Phones held sideways:** the permanent information on screen takes at most 10.7% of the screen (was up to 16.6%), the middle of the screen stays clear, text no longer catches camera drags, and the enemy bars and name labels are limited in a crowd (the one you aim at comes first).

- **Health-based fights in Free-for-All and Aliens vs. Zombies.** A hit no longer knocks anyone out: players have health (aliens 100, zombies 150 in Aliens vs. Zombies; 100 for everyone in Free-for-All). An alien's Energy Pulse takes 25, a zombie's Swipe 35 (25 in Free-for-All), snowballs and flames 10, the Stomp 20. You are out only at 0, and come back with full health. Full Health pickups lie in the town in both modes. Shields still block everything. Details in [COMBAT.md](COMBAT.md).
- **Energy Pulse knockback.** A pulse that lands pushes the target back: a zombie hit by an alien 0.8 m in Aliens vs. Zombies, and in Survival a Runner 1.0 m, a Normal zombie 0.8 m, a Tank 0.3 m (the Zombie King is not moved). It is smooth, stops at walls and buildings, never stuns, and cannot pile up.
- **Health bars on screen.** The compact health bar is now in every mode; an enemy's bar shows for a moment after they are hurt and while you aim at them.
- **Smarter zombies in Survival.** Zombies now surround you instead of piling into one spot, spread out and cut corners on the way, split up between players standing together, search where you were last seen, and gather around the building when you climb onto a roof, each on its own spot. Each zombie moves a little differently from the others. They are no faster, tougher or stronger than before.
- **Survival has no snowballs.** No snow piles, no snowball count and no throwing in Survival. You fight with the Energy Pulse, Teleport, power-ups and upgrades. The health bar moves down into the space the snowball count used. Free-for-All and Aliens vs. Zombies keep snowballs as before.

## v0.4.0: the Survival update

Replaced v0.3.0 (commit `a4ab119`). Deployment and rollback steps are in [DEPLOYMENT.md](DEPLOYMENT.md).

### Game modes

There are three modes: **Free-for-All**, **Aliens vs. Zombies** and **Survival**. Survival replaces Infection, which is no longer in the game.

### Survival (new)

- Play alone or with up to 15 friends against computer-controlled zombies.
- **Endless waves:** each wave is bigger and stronger than the last. The match ends when every player is down.
- **Three zombie types:**
  - **Normal.**
  - **Runner:** orange clothes, fast.
  - **Tank:** dark red clothes, big and tough.
- **The Zombie King:** a boss on every fifth wave (5, 10, 15, …). He has a Ground Slam (shown on the ground before it lands; step out of the ring or jump), summons zombies, and goes into Rage below 30% health.
- **Upgrades between waves:** pick one of three cards. There are nine upgrades: Vitality, Quick Pulse, Power Surge, Long Reach, Fast Feet, Resistance, Regeneration, Frost Touch and Recovery. If time runs out, one is chosen for you.
- **Health:**
  - Zombies hurt you, and your health recovers between waves.
  - **Full Health** pickups restore it during a wave.
  - Speed, Super Jump and Protection Shield power-ups appear as well.
- **Results:** highest wave, waves completed, zombies defeated (yours and the team's), time played, your upgrades and Kings defeated. Personal bests are kept on your device.
- **Solo pause:** pausing a solo match freezes it. In a match with others, the menu opens but the game goes on.

### Other changes since v0.3.0

- **Character strengths in the team mode:** aliens' attacks reach further and zombies move faster.
- **Fixes:**
  - Zombies no longer change clothes with distance.
  - The pause menu shows in front of the Survival screen.
  - On phones, the team tag no longer covers the wave panel, and the "Time's up" upgrade message no longer covers the wave banner (Phase 3.20).
  - Mobile review ([MOBILE-REVIEW.md](MOBILE-REVIEW.md)):
    - Survival on phones: the wave banner no longer covers the wave panel when the phone is held sideways. Held upright, the health bar no longer runs into the Jump and Sprint buttons, and the "turn sideways" notice no longer runs into the boss bar or the banner.
    - No "turn sideways" notice on tablets.
    - The lobby's touch buttons are at least 44 px. The mode cards are no longer cut off on small phones, and Apply stays on screen on tablets.
    - A solo Survival match pauses when a call or the app switcher interrupts the game on a phone.
    - Phones held sideways:
      - Survival keeps the middle of the screen clear. The wave panel is one line, the health bar is a small strip at the bottom, and the boss bar sits top left instead of over the King.
      - The "Wave 1" banner waits until "GO!" has gone.
    - With the browser's bars showing, the mode cards keep their Create room buttons.
    - The pause menu covers the round bar and the minimap.
    - The results fit without scrolling.
- **Public site:** the browser console's `window.koreez` helper only offers read-only diagnostics. The full set of debugging tools is available only on a local or development server.

### Known limits

- The server runs on Render's free plan (0.1 CPU, 512 MB). The measured capacity is in [DEPLOYMENT.md](DEPLOYMENT.md#capacity); it is an estimate, not a guarantee.
- The free service sleeps after about 15 minutes without visitors and takes up to a minute to wake.
- A redeploy or restart ends every game in progress, because rooms are not stored.
