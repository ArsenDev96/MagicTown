import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Multiplayer server started next to Vite by `npm run dev` (see tools/dev.mjs).
const mpTarget = `http://127.0.0.1:${process.env.MP_PORT || 3001}`;
const proxy = { '/socket.io': { target: mpTarget, ws: true } };

/**
 * Phase 3.18.2B: the town model as a versioned, immutable asset.
 *
 * `public/models/` holds the source assets (the original `town.glb`, 16 MiB, and the KTX2 re-encode
 * `town-optimized.glb`, 5.7 MiB). Files in `public/` keep their names, so the server had to revalidate the model on
 * every visit. In a production build this plugin:
 *   1. emits the optimized model as `assets/town-optimized-<sha256 prefix>.glb`: the name changes exactly when the
 *      bytes do, so the server can cache it for a year (`immutable`), and a new model is a new URL;
 *   2. removes `models/` from `dist/`: the original `town.glb` was deployed but never requested (the page falls
 *      back to it only in development), and the unversioned optimized copy would be a second, mutable URL for the same
 *      bytes. Nothing is deleted from the repository or from `public/`.
 * The page imports the URLs from the virtual module `virtual:town-assets` (see src/town-assets.d.ts). In
 * development it gets the plain `public/` URLs (with the original as the fallback), so hot reload is unchanged.
 */
function townAssets(): Plugin {
  const ID = 'virtual:town-assets';
  let serve = true;
  let base = './';
  let root = process.cwd();
  let outDir = 'dist';
  return {
    name: 'town-assets',
    configResolved(config) {
      serve = config.command === 'serve';
      base = config.base;
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    resolveId(id) {
      return id === ID ? `\0${ID}` : undefined;
    },
    load(id) {
      if (id !== `\0${ID}`) return undefined;
      if (serve) {
        return `export const TOWN_URLS = [${JSON.stringify(`${base}models/town-optimized.glb`)}, ${JSON.stringify(`${base}models/town.glb`)}];\nexport const TOWN_VERSION = 'dev';\n`;
      }
      const file = join(root, 'public', 'models', 'town-optimized.glb');
      if (!existsSync(file)) {
        // Same behaviour as before: the page reports a missing model; there is nothing to version.
        return `export const TOWN_URLS = [${JSON.stringify(`${base}models/town-optimized.glb`)}];\nexport const TOWN_VERSION = 'missing';\n`;
      }
      const source = readFileSync(file);
      const hash = createHash('sha256').update(source).digest('hex').slice(0, 12);
      const fileName = `assets/town-optimized-${hash}.glb`;
      this.emitFile({ type: 'asset', fileName, source });
      return `export const TOWN_URLS = [${JSON.stringify(`${base}${fileName}`)}];\nexport const TOWN_VERSION = ${JSON.stringify(hash)};\n`;
    },
    writeBundle() {
      if (serve) return;
      const models = join(outDir, 'models');
      if (models.startsWith(outDir + sep) && existsSync(models)) rmSync(models, { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [townAssets()],
  server: { host: true, port: 5173, proxy },
  preview: { host: true, port: 4173, proxy },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
  },
});
