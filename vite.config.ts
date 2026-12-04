import { defineConfig } from 'vite';

// Multiplayer server started next to Vite by `npm run dev` (see tools/dev.mjs).
const mpTarget = `http://127.0.0.1:${process.env.MP_PORT || 3001}`;
const proxy = { '/socket.io': { target: mpTarget, ws: true } };

export default defineConfig({
  base: './',
  server: { host: true, port: 5173, proxy },
  preview: { host: true, port: 4173, proxy },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
  },
});
