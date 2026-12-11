# Deploying MagicTown (one Render web service)

The whole game is **one Node.js process** on **one Render free web service**: `npm start` serves the built page (`dist/`) and the Socket.IO multiplayer endpoint (`/socket.io`, WebSocket with polling fallback) on the same port and origin. No database, no paid service, no domain purchase.

| Part | Where | Cost |
|---|---|---|
| Page + multiplayer server (one service) | Render, free web service | Free (check Render's current pricing page; limits change) |

(`vercel.json` and the split Vercel + Render setup are kept for possible future use, see the last section.)

## Requirements and honest limits

- A **persistent process**; rooms live in its memory. **One instance only**: a second instance would split players. A restart or redeploy ends running games.
- Render's free web service **sleeps after about 15 minutes without traffic** and takes up to a minute to wake; the page keeps retrying by itself. A free uptime monitor (for example UptimeRobot) pinging `/health` every 5 minutes keeps it awake, within the monthly free hours of one service.
- Free instances are small (512 MB RAM, shared CPU): a handful of rooms is realistic, not hundreds. Not load tested.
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

`NODE_ENV=production` disables solo starts, `?quickplay`, the short test round lengths and the bot endpoint. Survival mode is **not implemented**, so no unfinished mode is exposed. The page still has the `window.koreez` debugging object; the server decides everything that matters, so it cannot change game state. The original 16.8 MB `town.glb` is not deployed; only the content-hashed optimized model is, cached immutably.

## Running it on one machine

`npm run build && npm start` (default port 3000), same as production.

## Optional: split deployment (page on Vercel, server on Render)

Kept for future use. Render runs only the server (build `npm ci --omit=dev`); Vercel imports the repository (`vercel.json`: `npm run build:web`, output `dist`, immutable asset headers), with the project variable `VITE_SERVER_URL` = the Render URL (read at build time, https becomes wss). Then set `ALLOWED_ORIGINS` on Render to the exact Vercel URL (no trailing slash, comma-separated for several). Vercel's Hobby plan is non-commercial use only.

## Troubleshooting

- Page loads but "connecting" never ends: the service is asleep (wait about a minute), or, in a split deployment, `VITE_SERVER_URL` is missing or wrong at build time, or the server is asleep (wait about a minute), or `ALLOWED_ORIGINS` does not list the page's exact origin (scheme and host, no trailing slash).
- Everything worked, then rooms vanished: the server restarted (free hosts restart them). Rooms are not stored.
- A deployment later changes the town model or code: Vercel gives new hashed asset names; browsers revalidate `index.html`, so players get the new version on reload. A tab left open across a deploy may need a reload.
