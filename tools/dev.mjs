// `npm run dev`: starts the multiplayer server (restarts on change) and the Vite dev server
// together. Vite proxies /socket.io to the multiplayer server, so the browser always uses
// the page's own origin (works from other computers on the LAN as well).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const MP_PORT = process.env.MP_PORT || '3001';
const env = { ...process.env, MP_PORT };

const children = [
  spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', '--watch-path=server', '--watch-path=shared', 'server/index.ts', '--dev'],
    { cwd: root, env, stdio: 'inherit' },
  ),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...process.argv.slice(2)], { cwd: root, env, stdio: 'inherit' }),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill();
  process.exitCode = code;
}
for (const c of children) c.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
