// Simulated multiplayer clients for testing (not real browsers: no rendering, no collision).
// Each bot connects like a browser would and walks back and forth along a street near the
// spawn, pausing at the ends, sending ~15 updates/s while moving. Bots also swing their axe
// now and then (about once a second while paused, every few seconds while walking), but only
// when nobody is within reach, so they never tag anyone (Phase 3.1). Players can tag bots; a
// tagged bot stands still until it respawns, then jumps back onto its route.
//
//   node tools/mp-bots.mjs [url] [count] [room]
//     url    default http://localhost:3000  (use http://localhost:5173 with `npm run dev`)
//     count  default 6
//     room   room code to play in (default TESTS, the `?quickplay` room). Bots use quick play,
//            so the server needs SOLO_TESTING (on with `npm run dev`); open the game with
//            `?quickplay` (or `?quickplay=CODE`) to play with them. Phase 3.14.
// Stop with Ctrl+C.
import { io } from 'socket.io-client';

const url = process.argv[2] || 'http://localhost:3000';
const count = Number(process.argv[3] || 6);
const room = process.argv[4] || '';
const HZ = 15;
const SPEED = 3.8;

// Two patrol lines on open road near the spawn (metres).
const ROUTES = [
  [[-2.2, 10], [-2.2, -2]], // north–south street
  [[-5, -7.2], [-26, -7.2]], // main street, west of the crossing
];

let totalIn = 0, totalOut = 0;

function startBot(i) {
  const [a, b] = ROUTES[i % ROUTES.length];
  const off = Math.floor(i / ROUTES.length) * 1.4; // spread bots sideways
  const route = i % ROUTES.length === 0
    ? [[a[0] + off, a[1]], [b[0] + off, b[1]]]
    : [[a[0], a[1] + off], [b[0], b[1] + off]];
  const session = 'bot' + Math.random().toString(36).slice(2, 12);
  // Phase 3.4: a nickname is required to join (the server adds a suffix if it's taken).
  const socket = io(url, { path: '/socket.io', auth: { session, name: `Bot ${i + 1}`, quick: room } });
  const s = { x: route[0][0], z: route[0][1], yaw: 0, target: 1, pause: Math.random() * 2, seq: 0, name: '?', swings: 0, lastSwing: 0 };
  // Start part-way along the route so bots don't move in lockstep.
  const t0 = (i * 0.37) % 1;
  s.x += (route[1][0] - route[0][0]) * t0;
  s.z += (route[1][1] - route[0][1]) * t0;

  // Where everyone else is (to stay friendly), and whether this bot is knocked out.
  const others = new Map();
  let me = -1, down = false;
  socket.on('world:init', (m) => {
    s.name = m.you.name; me = m.you.id; down = m.you.down > 0;
    others.clear();
    for (const p of m.players) others.set(p.id, [p.x, p.z]);
    console.log(`bot ${i}: joined as ${m.you.name} (#${m.you.id}), ${m.count} online`);
  });
  socket.on('player:joined', (p) => others.set(p.id, [p.x, p.z]));
  socket.on('player:moved', (m) => others.set(m[0], [m[2], m[4]]));
  socket.on('player:left', (id) => others.delete(id));
  socket.on('player:ko', (m) => { if (m[0] === me) down = true; });
  socket.on('player:respawn', (m) => { if (m[0] === me) down = false; else others.set(m[0], [m[1], m[3]]); });
  const nobodyNear = () => { for (const [x, z] of others.values()) if (Math.hypot(x - s.x, z - s.z) < 3) return false; return true; };
  socket.onAny(() => totalIn++);
  socket.on('connect_error', (e) => console.log(`bot ${i}: connect error: ${e.message}`));
  socket.on('room:error', (e) => console.log(`bot ${i}: ${e.message}`));

  const send = (vx, vz) => {
    if (!socket.connected) return;
    socket.emit('player:move', [++s.seq, +s.x.toFixed(2), 0.03, +s.z.toFixed(2), +s.yaw.toFixed(3), +vx.toFixed(2), +vz.toFixed(2)]);
    totalOut++;
  };

  // Axe swing, respecting the 400 ms cooldown.
  const swing = (chancePerTick) => {
    const now = Date.now();
    if (!socket.connected || down || now - s.lastSwing < 400 || Math.random() >= chancePerTick || !nobodyNear()) return;
    s.lastSwing = now;
    socket.emit('player:swing', ++s.swings);
    totalOut++;
  };

  let wasMoving = false;
  setInterval(() => {
    const dt = 1 / HZ;
    if (down) return;
    swing(s.pause > 0 ? 1 / HZ : 1 / (HZ * 4));
    if (s.pause > 0) {
      s.pause -= dt;
      if (wasMoving) { send(0, 0); wasMoving = false; }
      return;
    }
    const [tx, tz] = route[s.target];
    const dx = tx - s.x, dz = tz - s.z;
    const d = Math.hypot(dx, dz);
    const step = SPEED * dt;
    if (d <= step) {
      s.x = tx; s.z = tz;
      s.target = 1 - s.target;
      s.pause = 1 + Math.random() * 2;
      send(0, 0);
      wasMoving = false;
      return;
    }
    const vx = (dx / d) * SPEED, vz = (dz / d) * SPEED;
    s.x += vx * dt; s.z += vz * dt;
    s.yaw = Math.atan2(vx, vz);
    send(vx, vz);
    wasMoving = true;
  }, 1000 / HZ);
  return socket;
}

const bots = Array.from({ length: count }, (_, i) => startBot(i));
setInterval(() => {
  console.log(`${bots.filter((b) => b.connected).length}/${count} bots connected · sent ${totalOut} · received ${totalIn} messages`);
}, 10000);
process.on('SIGINT', () => { for (const b of bots) b.close(); process.exit(0); });
