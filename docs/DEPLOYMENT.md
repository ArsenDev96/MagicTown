# Deploying MagicTown (Vercel frontend + Node WebSocket server)

The game is two parts that deploy separately:

| Part | What it is | Where | Cost |
|---|---|---|---|
| **Frontend** | Static files from `npm run build:web` (`dist/`, about 8 MB with the town model) | Vercel (Hobby) | Free (Vercel's Hobby plan is for non-commercial use) |
| **Multiplayer server** | One long-running Node.js 22.18+ process: Socket.IO over WebSocket, all rooms in memory | Render (free web service) | Free |

No database, no paid service, no domain purchase. Check each provider's current pricing page before relying on the free tier; limits change.

## Requirements and honest limits

- The server needs a **persistent process** (Vercel cannot host it: serverless functions do not hold WebSocket connections or room state).
- **One instance only.** Rooms live in that process's memory, so scaling to two instances would split players. A restart or redeploy ends running games.
- Render's free web service **sleeps after about 15 minutes without traffic** and takes up to a minute to wake. The first player after a quiet spell waits; the page keeps retrying by itself. A free uptime monitor (for example UptimeRobot) pinging `/health` every 5 minutes keeps it awake, within Render's monthly free hours for one service.
- Free instances are small (512 MB RAM, shared CPU). The server without bots uses little; a handful of rooms is realistic, not hundreds.

## 1. Deploy the server (Render)

1. Push the repository to GitHub (not done by this checkpoint; do it when the configuration is reviewed).
2. Render dashboard: **New → Blueprint**, pick the repository. `render.yaml` creates the web service `magictown-server` (free plan, `npm ci --omit=dev`, `npm start`, health check `/health`, Node 22.18).
   Without the blueprint: **New → Web Service**, build `npm ci --omit=dev`, start `npm start`, health check path `/health`, environment variables below.
3. Environment variables on the service:

   | Variable | Value | Notes |
   |---|---|---|
   | `NODE_ENV` | `production` | Turns off every development aid (`SOLO_TESTING`, `DEV_BOTS`, `/__bots`) whatever else is set. |
   | `ALLOWED_ORIGINS` | your Vercel URL, e.g. `https://magictown.vercel.app` | Comma-separated, no trailing slash. Browsers from any other origin are refused (WebSocket and polling). Leave empty only for a first test. |
   | `PORT` | set by Render | Default 3000 otherwise. |
   | `MAX_ROOMS`, `MAX_PLAYERS`, `ROOM_CLEANUP_MS`, `RESERVATION_MS` | optional | Defaults 32 rooms, 64 players, 60 s, 30 s. |

4. After it deploys, open `https://<service>.onrender.com/health`: it answers `{"ok":true,...}`.

## 2. Deploy the frontend (Vercel)

1. Vercel: **Add New → Project**, import the repository. `vercel.json` sets the build (`npm run build:web`), the output folder (`dist`) and the cache headers (`/assets/*` immutable for a year, `index.html` always revalidated).
2. Project **Environment Variables**: `VITE_SERVER_URL` = the Render URL, e.g. `https://magictown-server.onrender.com`. It is read **at build time**, so changing it needs a redeploy. `https://` becomes `wss://` automatically; do not add a path.
3. Deploy. Copy the production URL.
4. Go back to Render and set `ALLOWED_ORIGINS` to that URL (and any custom domain you add later). Preview deployments get their own `*.vercel.app` URLs; add one to `ALLOWED_ORIGINS` only if you want to test it.

Order matters once: the frontend needs the server's URL, and the server needs the frontend's URL. Deploy the server first with `ALLOWED_ORIGINS` empty, deploy Vercel, then set `ALLOWED_ORIGINS` and let Render restart.

## 3. Check it

- `https://<vercel-url>/`: the welcome screen; enter a nickname, pick a mode, create a room, copy the code.
- A second browser or phone: join with the code, start, move, finish, Play Again.
- Browser developer tools → Network → WS: the connection is `wss://<render-host>/socket.io/...`.
- Before sharing: `node tools/tests/release-smoke.mjs https://<render-host> https://<vercel-url>` (health, origin rule, create, join, start, movement, end, rematch, reconnect, leave) from any computer with Node 22.

## What is not in a public deployment

`NODE_ENV=production` disables solo starts, `?quickplay`, the short test round lengths and the bot endpoint. Survival mode is **not implemented** (it was only designed), so no unfinished mode is exposed. The page still has the `window.koreez` debugging object; the server decides everything that matters, so it cannot change game state.

## Running it on one machine (LAN or a single host)

`npm run build && npm start` serves the page and the game from one port (default 3000), same origin, no `VITE_SERVER_URL`, no `ALLOWED_ORIGINS`.

## Troubleshooting

- Page loads but "connecting" never ends: `VITE_SERVER_URL` missing or wrong at build time, or the server is asleep (wait about a minute), or `ALLOWED_ORIGINS` does not list the page's exact origin (scheme and host, no trailing slash).
- Everything worked, then rooms vanished: the server restarted (free hosts restart them). Rooms are not stored.
- A deployment later changes the town model or code: Vercel gives new hashed asset names; browsers revalidate `index.html`, so players get the new version on reload. A tab left open across a deploy may need a reload.
