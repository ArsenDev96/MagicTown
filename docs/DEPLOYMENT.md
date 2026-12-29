# Deploying MagicTown (one Render web service)

The whole game is **one Node.js process** on **one Render free web service**: `npm start` serves the built page (`dist/`) and the Socket.IO multiplayer endpoint (`/socket.io`, WebSocket with polling fallback) on the same port and origin. No database, no paid service, no domain purchase.

| Part | Where | Cost |
|---|---|---|
| Page + multiplayer server (one service) | Render, free web service | Free (check Render's current pricing page; limits change) |

(`vercel.json` and the split Vercel + Render setup are kept for possible future use, see the last section.)

## Requirements and honest limits

- A **persistent process**; rooms live in its memory. **One instance only**: a second instance would split players. A restart or redeploy ends running games.
- Render's free web service **sleeps after about 15 minutes without traffic** and takes up to a minute to wake; the page keeps retrying by itself. A free uptime monitor (for example UptimeRobot) pinging `/health` every 5 minutes keeps it awake, within the monthly free hours of one service.
- Free instances are small: Render lists the free web service at **0.1 CPU and 512 MB RAM**. See [Capacity](#capacity) for what was measured and what it suggests.
- Node 22.18+ (the server runs TypeScript directly).

## Deploy

1. Push the repository to GitHub.
2. Render dashboard: **New → Blueprint**, pick the repository and branch. `render.yaml` creates the web service. Or **New → Web Service** with these exact settings:

   | Setting | Value |
   |---|---|
   | Runtime | Node |
   | Instance type | Free |
   | Build command | `npm ci && npm run build` |
   | Start command | `npm start` |
   | Health check path | `/health` |
   | Auto-deploy | off (deploy manually) |

   Environment variables:

   | Variable | Value | Why |
   |---|---|---|
   | `NODE_VERSION` | `22.18.0` | Runtime version. |
   | `NODE_ENV` | `production` | Turns off every development aid (`SOLO_TESTING`, `DEV_BOTS`, `/__bots`). |
   | `NPM_CONFIG_INCLUDE` | `dev` | `NODE_ENV=production` makes `npm ci` skip devDependencies; the build needs `vite` and `typescript`. |
   | `VITE_SERVER_URL` | **leave unset** | The page connects to its own origin (`wss://` automatically on https). |
   | `ALLOWED_ORIGINS` | **leave unset** | In production an empty list means same origin only: the page served by this service connects; pages on other sites are refused. |
   | `PORT` | set by Render | The server listens on `$PORT`, bound to `0.0.0.0`. |
   | `MAX_ROOMS`, `MAX_PLAYERS`, `ROOM_CLEANUP_MS`, `RESERVATION_MS` | optional | Defaults 32 rooms, 64 players, 60 s, 30 s. |

3. After the first deploy, open `https://<service>.onrender.com/health` (answers `{"ok":true,...}`) and then `https://<service>.onrender.com/`.

## Check it

- Welcome screen, nickname, pick a mode, create a room, copy the code.
- A second browser or phone: join with the code, start, move, finish, Play Again.
- Developer tools → Network → WS: `wss://<service>.onrender.com/socket.io/...`.
- `node tools/tests/release-smoke.mjs https://<service>.onrender.com` from any computer with Node 22.

## What is not in a public deployment

`NODE_ENV=production` disables:

- solo starts of the two-player modes;
- `?quickplay`;
- the short test round lengths;
- `SURVIVAL_TUNING` (Survival always uses its real balance);
- `DEV_BOTS` and the `/__bots` endpoint.

Survival needs none of these: its minimum is one player, and its zombies are part of the game. Its code (with about 10 MB of navigation tables) loads the first time a Survival match starts.

On a public host name, `window.koreez` keeps only read-only diagnostics, such as `perf()`, `survival()` and `net()`, which are useful for bug reports. The full debugging surface (teleport, live tuning, scene objects, injected messages) exists only on `localhost` and local-network addresses, where development and the tests run.

This is not a security boundary: anyone can change their own page. What protects the game is the server, which decides attack cooldowns, damage, health, upgrades, Survival's waves and who may pause. Movement is reported by the clients, as in v0.3.0.

The original 16.8 MB `town.glb` is not deployed; only the content-hashed optimized model is, cached immutably.

## Capacity

**These are measurements on a development PC (Intel i5-12400, Windows 11, Node 22), not on Render.** They show how the work grows
with load. They do not prove what Render's free instance can carry. The tool is `tools/performance/release-load.mjs`, and the raw
results are in `docs/performance/results/phase-3.20/release-load.json`. Each scenario was measured for 45 s on a fresh production
server. Survival players hovered out of reach and moved to another part of the town every 3 s, so the zombies kept chasing and
planning new paths.

| Scenario | Players | Zombies in play | CPU, % of one core: mean / p95 | Bots' 100 ms step, p95 / max | Path searches | Server sends | Memory (RSS), max |
|---|---|---|---|---|---|---|---|
| One Survival room, wave 1 | 1 | 6 | 0.8 / 3.1 | 2.2 / 3.7 ms | 1.9/s | 2.5 KB/s | 79 MB |
| Six Survival rooms of two | 12 | up to 9 per room | 2.2 / 6.1 | 1.0 / 2.6 ms | 16.9/s | 45 KB/s | 85 MB |
| A full horde (tuned*) | 4 | 24 (56 queued) | 1.1 / 3.2 | 2.0 / 3.0 ms | 7.0/s | 36 KB/s | 78 MB |
| A boss wave as big as wave 10 (tuned*) | 4 | 24 (the King at 2,000 HP, escorts) | 1.2 / 3.2 | 2.0 / 3.3 ms | 7.4/s | 36 KB/s | 78 MB |
| Mixed: 3 Survival rooms of two, 2 Free-for-All rooms of eight, 1 Aliens vs. Zombies room of eight | 30 | up to 9 per Survival room | 3.7 / 6.3 | 1.1 / 3.4 ms | 8.0/s | 222 KB/s | 86 MB |

\* A development server with `SURVIVAL_TUNING`, the only way to reach these states at once. The code is the same; only the
wave sizes differ. Production ignores the setting.

- **Survival director's 250 ms step:** at most 0.5 ms in every scenario.
- **Path searches:** never failed, and the longest took 4.1 ms.
- **Event loop:** 1–5% busy. Its delay reads about 16–20 ms even with no room open; that is Windows' timer resolution, not load.
- **Repeated matches:** three solo rooms side by side played 15 matches (each until the horde won, then Play Again), and then
  closed.
  - Heap after a forced garbage collection: 13.3 MB before any room, 14.8 MB with Survival's code loaded, 15.1 MB after all rooms
    closed.
  - Repeating timers: 1, then 7 at the peak, then 1 again. No pending timeouts were left.
  - No leak was seen.
- **First Survival match after a start:** loading Survival's code and navigation tables costs about 0.3 s of CPU here, once per
  process start.

**What this suggests for Render's free instance (0.1 CPU, 512 MB). This is an estimate, not a measurement.**

- **Memory is not the limit:** under 90 MB everywhere, against 512 MB.
- **CPU is the limit.** 0.1 CPU means about 100 ms of CPU time per second, on a processor that is probably slower than this one.
  - The mixed scenario used about 37 ms per second on average and 63 ms at its p95, here. On a processor half as fast, its peaks
    would exceed the free instance's share. The server would then be throttled, and players would feel delayed hits and jerky
    zombies.
  - A reasonable expectation is **a few rooms at once (roughly 15–20 players)** before that happens. Any single room, even a full
    boss wave, is small.
  - The first Survival match after a restart or a wake-up may start a few seconds late while its code loads.
- **Bandwidth:** about 7 KB/s per player in the mixed scenario, or about 0.8 GB per hour for 30 players. Check the plan's monthly
  allowance on Render's pricing page.
- **If Render's Metrics show the CPU pinned:** set `MAX_ROOMS` (for example 6) and `MAX_PLAYERS` (for example 24) in the
  service's environment. That needs no code change. A paid instance is the other remedy, and it is not part of this release.

## Release v0.5.0: deploy

The service already exists (`magictown`, free instance, auto-deploy off, settings as above). `render.yaml` did not change in this release.

1. Check that `feature/aliens-vs-zombies` on GitHub points at the release commit (see [RELEASE-NOTES.md](RELEASE-NOTES.md)).
2. Render dashboard → **magictown** → **Manual Deploy** → **Deploy latest commit**. If the branch has moved on, use **Deploy a specific commit** and give the release commit.
3. Watch the log until the build (`npm ci && npm run build`) passes and the server prints `Aliens vs. Zombies on http://localhost:…`. Render switches traffic once `/health` answers.
4. Check it:
   - `https://magictown.onrender.com/health` answers `{"ok":true,...}`.
   - `node tools/tests/release-smoke.mjs https://magictown.onrender.com` passes: all three modes, Survival's zombies, no development aids.
   - Optional, up to five minutes: `node --disable-warning=ExperimentalWarning tools/tests/release-survival.mjs https://magictown.onrender.com --each 1` plays waves 1 to 5 with each weapon, with upgrades, crates and the Zombie King. It takes three rooms and some of the small instance's CPU, so run it while nobody plays.
   - On a phone and a computer: create a Survival room, choose a weapon, play two waves, pick an upgrade, open a mystery crate. Play one round each of Free-for-All and Aliens vs. Zombies with a second device.
5. Keep an eye on Render's **Metrics** tab (CPU and memory) during the first busy hours. See [Capacity](#capacity).

A deploy restarts the process and ends every game in progress, so deploy when few people are playing. Open pages reconnect by themselves, and a reload gets the new page.

## Rollback to v0.4.2

The version live before v0.5.0 is commit `f553713` (v0.4.2). This was checked on 2026-12-29: the live page, script and style sheet are byte for byte the ones `f553713` builds. (Earlier versions of this document still named v0.3.0, `a4ab119`, as the live version.) To restore it:

1. Render dashboard → **magictown** → **Events**, find the earlier successful deploy of `f553713`, and choose **Rollback**. Alternatively, use **Manual Deploy** → **Deploy a specific commit** → `f553713`.
2. Wait for `/health`, then reload the page. Players with v0.5.0 open must reload too: `index.html` is revalidated, so a reload gets the old page.
3. Nothing else needs undoing. No database or stored rooms exist, and the dependencies, the environment variables and `render.yaml` are the same in both versions. Survival's personal bests stay in players' browsers and work in both; v0.4.2 ignores the remembered weapon.
4. Auto-deploy stays off, so the rolled-back version stays until the next manual deploy. Fix the problem on the branch, then deploy again as above.

A rollback restarts the process and ends the games in progress, like any deploy.

Do not force-push or rewrite the branch to roll back: Render deploys a commit, so the history can stay as it is.

## Running it on one machine

`npm run build && npm start` (default port 3000), same as production.

## Optional: split deployment (page on Vercel, server on Render)

Kept for future use. Render runs only the server (build `npm ci --omit=dev`); Vercel imports the repository (`vercel.json`: `npm run build:web`, output `dist`, immutable asset headers), with the project variable `VITE_SERVER_URL` = the Render URL (read at build time, https becomes wss). Then set `ALLOWED_ORIGINS` on Render to the exact Vercel URL (no trailing slash, comma-separated for several). Vercel's Hobby plan is non-commercial use only.

## Troubleshooting

- Page loads but "connecting" never ends: the service is asleep (wait about a minute), or, in a split deployment, `VITE_SERVER_URL` is missing or wrong at build time, or the server is asleep (wait about a minute), or `ALLOWED_ORIGINS` does not list the page's exact origin (scheme and host, no trailing slash).
- Everything worked, then rooms vanished: the server restarted (free hosts restart them). Rooms are not stored.
- A deployment later changes the town model or code: Vercel gives new hashed asset names; browsers revalidate `index.html`, so players get the new version on reload. A tab left open across a deploy may need a reload.
