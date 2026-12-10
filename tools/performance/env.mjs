// Records the benchmark environment: node performance/env.mjs  ->  docs/performance/results/environment.json
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { launchChrome, openPage, startServer, save, ROOT } from './lib.mjs';

const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c]).toString().trim();
const server = await startServer(3330, {});
const browser = await launchChrome();
const out = {
  when: new Date().toISOString(),
  cpu: { model: os.cpus()[0].model, logical: os.cpus().length },
  gpuAdapters: ps("(Get-CimInstance Win32_VideoController | % { $_.Name + ' / ' + $_.DriverVersion }) -join '; '"),
  ramGB: +(os.totalmem() / 2 ** 30).toFixed(1),
  os: ps('(Get-CimInstance Win32_OperatingSystem).Caption') + ' ' + os.release(),
  node: process.version,
  screen: ps("Add-Type -AssemblyName System.Windows.Forms; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \"$($b.Width)x$($b.Height)\""),
  chrome: browser.version(),
  chromeMode: 'headless (new headless), flags: --ignore-gpu-blocklist --use-angle=d3d11 --js-flags=--expose-gc',
  build: JSON.parse(readFileSync(ROOT + '/package.json', 'utf8')).scripts?.build,
};
const page = await openPage(browser, server.url, { quality: 'high' });
out.webgl = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  return { renderer: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: e ? gl.getParameter(e.UNMASKED_VENDOR_WEBGL) : null, version: gl.getParameter(gl.VERSION), maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE), gpuTimer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'), antialias: gl.getContextAttributes().antialias };
});
out.page = await page.evaluate(() => ({ dpr: devicePixelRatio, viewport: [innerWidth, innerHeight], quality: window.koreez.quality(), hardwareConcurrency: navigator.hardwareConcurrency, deviceMemory: navigator.deviceMemory ?? null, perfMemory: !!performance.memory }));
out.note = 'Real rendering clients are Playwright-driven Chrome pages; simulated clients are raw socket.io bots (no rendering) and are reported separately.';
console.log(JSON.stringify(out, null, 2));
save('environment.json', out);
await browser.close(); server.stop(); process.exit(0);
