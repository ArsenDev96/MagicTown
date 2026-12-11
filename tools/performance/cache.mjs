/**
 * Cache validation (Phase 3.18.2B): header policy, cold vs warm loads, and invalidation after a simulated deployment.
 *
 *   node tools/performance/cache.mjs [--out phase-3.18.2b/cache.json]
 *
 * It serves the current `dist/` with the real server, puts a small counting proxy in front (one origin, so the browser
 * cache is shared across "deployments"), then:
 *   1. checks the Cache-Control / ETag policy of every kind of file;
 *   2. checks `dist/` has no original town.glb / models folder and the model's file name carries its content hash;
 *   3. cold load (fresh browser context) -> counts what crosses the network;
 *   4. warm load (same context, new page) -> immutable assets must not be requested at all, the HTML is revalidated;
 *   5. "deploys" a second build (copy of dist with a changed model, a changed bundle and new file names) behind the
 *      same origin -> HTML and the changed assets are fetched, unchanged assets (wasm, transcoder) stay cached;
 *   6. warm load again after the deployment;
 *   7. every graphics preset (low / medium / high / auto) requests the hashed model and reaches a playable world.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT, launchChrome, opts, save, startServer } from './lib.mjs';

const o = opts({ out: 'phase-3.18.2b/cache.json' });
const results = { checks: [], headers: {}, loads: {} };
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

const dist = join(ROOT, 'dist');
if (!existsSync(join(dist, 'index.html'))) throw new Error('run `npm run build` first');

// ---- 2. production contents --------------------------------------------------------------------------------------
const assets = readdirSync(join(dist, 'assets'));
const glb = assets.filter((f) => f.endsWith('.glb'));
check('dist has exactly one .glb (the optimized town)', glb.length === 1 && /^town-optimized-[0-9a-f]{12}\.glb$/.test(glb[0]), glb.join(','));
check('dist has no models/ folder and no original town.glb', !existsSync(join(dist, 'models')) && !assets.includes('town.glb') && !existsSync(join(dist, 'town.glb')));
const sha = createHash('sha256').update(readFileSync(join(dist, 'assets', glb[0]))).digest('hex').slice(0, 12);
check('model file name carries its content hash', glb[0] === `town-optimized-${sha}.glb`, `${glb[0]} vs sha256:${sha}`);
results.dist = { files: assets, glb: glb[0] };

// ---- "deployment 2": a copy of the app with a changed model and a changed bundle ----------------------------------
const v2 = join(tmpdir(), 'mt-cache-v2');
rmSync(v2, { recursive: true, force: true });
mkdirSync(v2, { recursive: true });
for (const d of ['server', 'shared', 'dist']) cpSync(join(ROOT, d), join(v2, d), { recursive: true });
cpSync(join(ROOT, 'package.json'), join(v2, 'package.json'));
symlinkSync(join(ROOT, 'node_modules'), join(v2, 'node_modules'), 'junction');
{
  const dir = join(v2, 'dist', 'assets');
  // Same-length edit of the glTF generator string: a different file, the same (valid) model.
  const buf = Buffer.from(readFileSync(join(dir, glb[0])));
  const at = buf.indexOf('"generator"');
  const v = buf.indexOf(':"', at) + 2;
  buf[v] = buf[v] === 0x58 ? 0x59 : 0x58; // first character of the generator value
  const newHash = createHash('sha256').update(buf).digest('hex').slice(0, 12);
  const newGlb = `town-optimized-${newHash}.glb`;
  writeFileSync(join(dir, newGlb), buf);
  rmSync(join(dir, glb[0]));
  const js = assets.find((f) => /^index-.*\.js$/.test(f));
  let code = readFileSync(join(dir, js), 'utf8').split(glb[0]).join(newGlb) + '\n/* deployment 2 */\n';
  const newJs = `index-v2${createHash('sha256').update(code).digest('hex').slice(0, 6)}.js`;
  writeFileSync(join(dir, newJs), code);
  rmSync(join(dir, js));
  let html = readFileSync(join(v2, 'dist', 'index.html'), 'utf8').split(js).join(newJs);
  writeFileSync(join(v2, 'dist', 'index.html'), html);
  results.deploy2 = { glb: newGlb, js: newJs, oldGlb: glb[0], oldJs: js };
}

// ---- servers + counting proxy ---------------------------------------------------------------------------------------
const s1 = await startServer(3380);
const baseEnvRoot = process.env.PERF_APP_ROOT;
process.env.PERF_APP_ROOT = v2; // lib reads it at import; start v2 by spawning with its own cwd instead
const { spawn } = await import('node:child_process');
const child2 = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], { cwd: v2, env: { ...process.env, PORT: '3381' }, stdio: ['ignore', 'ignore', 'inherit'] });
if (baseEnvRoot === undefined) delete process.env.PERF_APP_ROOT; else process.env.PERF_APP_ROOT = baseEnvRoot;
for (let i = 0; i < 100; i++) { try { if ((await fetch('http://127.0.0.1:3381/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }

let upstream = 3380;
let log = [];
const proxy = createServer((req, res) => {
  const t = { path: req.url.split('?')[0], inm: !!req.headers['if-none-match'], status: 0, bytes: 0 };
  const up = httpRequest({ host: '127.0.0.1', port: upstream, path: req.url, method: req.method, headers: req.headers }, (r) => {
    t.status = r.statusCode;
    res.writeHead(r.statusCode, r.headers);
    r.on('data', (c) => { t.bytes += c.length; });
    r.pipe(res);
    r.on('end', () => log.push(t));
  });
  up.on('error', () => res.destroy());
  req.pipe(up);
});
await new Promise((r) => proxy.listen(3382, '127.0.0.1', r));
const base = 'http://127.0.0.1:3382/';

// ---- 1. header policy ------------------------------------------------------------------------------------------------
const headersOf = async (path) => {
  const r = await fetch(`http://127.0.0.1:3380${path}`, { headers: { 'Accept-Encoding': 'gzip' } });
  await r.arrayBuffer();
  return { status: r.status, cache: r.headers.get('cache-control'), etag: r.headers.get('etag'), type: r.headers.get('content-type') };
};
const jsFile = assets.find((f) => /^index-.*\.js$/.test(f));
const cssFile = assets.find((f) => f.endsWith('.css'));
const wasm = assets.find((f) => f.endsWith('.wasm'));
const targets = { '/': '/', index: '/index.html', js: `/assets/${jsFile}`, css: `/assets/${cssFile}`, model: `/assets/${glb[0]}`, wasm: `/assets/${wasm}`, manifest: '/manifest.json' };
for (const [k, p] of Object.entries(targets)) results.headers[k] = { path: p, ...(await headersOf(p)) };
const immutable = /max-age=31536000/.test('') ;
for (const k of ['js', 'css', 'model', 'wasm']) check(`${k}: immutable, 1 year`, /public, max-age=31536000, immutable/.test(results.headers[k].cache ?? ''), results.headers[k].cache);
for (const k of ['/', 'index', 'manifest']) check(`${k}: must revalidate (no-cache + ETag)`, results.headers[k].cache === 'no-cache' && !!results.headers[k].etag, `${results.headers[k].cache} ${results.headers[k].etag}`);
check('model is served as model/gltf-binary or octet-stream', /gltf-binary|octet-stream/.test(results.headers.model.type ?? ''), results.headers.model.type);
void immutable;

// ---- 3-6. cold / warm / deployed / warm ---------------------------------------------------------------------------------
const summarize = () => {
  const by = (re) => log.filter((e) => re.test(e.path));
  const sum = (a) => a.reduce((n, e) => n + e.bytes, 0);
  const assetsReq = log.filter((e) => e.path.startsWith('/assets/'));
  return { requests: log.length, bytes: sum(log), html: by(/^\/(index\.html)?$/).map((e) => e.status), assets: assetsReq.map((e) => `${e.path.replace('/assets/', '')}:${e.status}:${e.bytes}`), modelRequests: by(/\.glb$/).length, modelBytes: sum(by(/\.glb$/)) };
};
const browser = await launchChrome();
const ready = (page) => page.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 120000 });
const loadIn = async (context, label, query = '') => {
  log = [];
  const page = await context.newPage();
  await page.goto(`${base}${query}`);
  await ready(page);
  const out = summarize();
  results.loads[label] = out;
  await page.close();
  return out;
};
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const cold = await loadIn(ctx, 'cold');
check('cold: model downloaded once', cold.modelRequests === 1 && cold.modelBytes > 5e6, `${cold.modelRequests} request(s), ${cold.modelBytes} bytes`);
const warm = await loadIn(ctx, 'warm');
check('warm: no asset requests at all (served from the browser cache)', warm.assets.length === 0, `assets: ${warm.assets.join(' ') || 'none'}`);
check('warm: only the HTML revalidated (304)', warm.html.length >= 1 && warm.html.every((s) => s === 304), `html: ${warm.html}`);
check('warm: far fewer bytes than cold', warm.bytes < cold.bytes * 0.02, `${warm.bytes} vs ${cold.bytes}`);

upstream = 3381; // ---- the deployment
const deployed = await loadIn(ctx, 'after-deploy');
const d = results.deploy2;
check('deploy: HTML re-downloaded (200, not stale)', deployed.html.includes(200), `html: ${deployed.html}`);
check('deploy: new bundle downloaded', deployed.assets.some((a) => a.startsWith(d.js + ':200')), '');
check('deploy: new model downloaded, old model not requested', deployed.assets.some((a) => a.startsWith(d.glb + ':200')) && !deployed.assets.some((a) => a.startsWith(d.oldGlb)), '');
check('deploy: unchanged assets (wasm, transcoder, css) not re-downloaded', !deployed.assets.some((a) => /basis_transcoder|\.wasm|\.css/.test(a)), deployed.assets.join(' '));
const warm2 = await loadIn(ctx, 'warm-after-deploy');
check('warm after deploy: nothing requested again', warm2.assets.length === 0, `assets: ${warm2.assets.join(' ') || 'none'}`);
await ctx.close();

// ---- 7. every graphics preset loads the hashed model ----------------------------------------------------------------------
upstream = 3380;
results.presets = {};
for (const q of ['low', 'medium', 'high', 'auto']) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const r = await loadIn(c, `preset-${q}`, `?quality=${q}`);
  const ok = r.modelRequests === 1 && r.assets.some((a) => a.startsWith(glb[0] + ':200'));
  results.presets[q] = { model: glb[0], modelRequests: r.modelRequests, modelBytes: r.modelBytes };
  check(`preset ${q}: loads ${glb[0]} once and reaches a playable world`, ok, `${r.modelBytes} bytes`);
  await c.close();
}

await browser.close();
proxy.close();
s1.stop();
child2.kill();
const failed = results.checks.filter((c) => !c.ok);
results.summary = { passed: results.checks.length - failed.length, failed: failed.length };
save(o.out, results);
console.log(`\n${results.summary.passed} passed, ${results.summary.failed} failed`);
process.exit(failed.length ? 1 : 0);
