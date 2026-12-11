/**
 * JavaScript bundle composition (Phase 3.18.2B). No dependencies: builds once with source maps into a temporary folder
 * and groups the original source size (sourcesContent, before minification) by package / app folder. It is an
 * approximation of who is in the main chunk, good enough to rank candidates for lazy loading.
 *
 *   node tools/performance/bundle.mjs [--out phase-3.18.2b/bundle.json]
 */
import { execSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, opts, save } from './lib.mjs';

const o = opts({ out: 'phase-3.18.2b/bundle.json' });
const out = mkdtempSync(join(tmpdir(), 'mt-bundle-'));
execSync(`npx vite build --sourcemap --outDir "${out}" --emptyOutDir`, { cwd: ROOT, stdio: 'ignore' });
const dir = join(out, 'assets');
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
const chunks = [];
for (const f of files) {
  const code = readFileSync(join(dir, f));
  const entry = { file: f.replace(/-[A-Za-z0-9_]{8}\.js$/, '.js'), bytes: code.length, gzip: gzipSync(code).length };
  try {
    const map = JSON.parse(readFileSync(join(dir, f + '.map'), 'utf8'));
    const groups = {};
    map.sources.forEach((s, i) => {
      const size = (map.sourcesContent?.[i] ?? '').length;
      const m = s.replace(/\\/g, '/').match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
      const g = m ? `pkg:${m[1]}` : `src:${(s.replace(/\\/g, '/').replace(/^.*\/town\//, '').replace(/^(\.\.\/)+/, '').split('/').slice(0, 2).join('/')).replace(/\.[tj]s$/, '')}`;
      groups[g] = (groups[g] ?? 0) + size;
    });
    const total = Object.values(groups).reduce((a, b) => a + b, 0) || 1;
    entry.sourceBytes = total;
    entry.top = Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => ({ group: k, sourceKB: Math.round(v / 100) / 10, share: Math.round((v / total) * 1000) / 10 }));
  } catch {}
  chunks.push(entry);
}
chunks.sort((a, b) => b.bytes - a.bytes);
const distSize = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + statSync(join(e.parentPath ?? e.path, e.name)).size, 0);
const result = { when: new Date().toISOString(), chunks, distBytes: distSize(join(ROOT, 'dist')) };
for (const c of chunks) {
  console.log(`${c.file.padEnd(28)} ${(c.bytes / 1024).toFixed(1).padStart(8)} kB  gzip ${(c.gzip / 1024).toFixed(1)} kB`);
  for (const t of c.top ?? []) console.log(`    ${String(t.share).padStart(5)}%  ${String(t.sourceKB).padStart(7)} kB  ${t.group}`);
}
save(o.out, result);
