// Phase 3.16.3: the app icons (Home Screen, install dialog, splash) from the game's logo — the alien's
// round purple body, one big eye and two orange horns, as in the favicon — drawn as SVG and rendered
// to PNG by Chrome, so they can be regenerated after a logo change:
//
//   node tools/make-icons.mjs
//
// Writes public/icons/: icon-192.png and icon-512.png (purpose "any": a rounded tile),
// icon-maskable-512.png (purpose "maskable": full-bleed, the logo inside the 80 % safe circle) and
// apple-touch-icon.png (180 px, opaque and square: iOS rounds the corners itself).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './tests/chrome.mjs';

const OUT = join(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(OUT, { recursive: true });

/** The logo in the favicon's 32-unit box, centred on (16, 16). */
const LOGO = `
  <path d="M9 9 Q5 4 8 1" stroke="#ff8a1f" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M23 9 Q27 4 24 1" stroke="#ff8a1f" stroke-width="3" fill="none" stroke-linecap="round"/>
  <circle cx="8" cy="1" r="1.9" fill="#ffb15e"/>
  <circle cx="24" cy="1" r="1.9" fill="#ffb15e"/>
  <ellipse cx="16" cy="19" rx="12" ry="12" fill="url(#body)"/>
  <ellipse cx="12" cy="13" rx="4.5" ry="2.6" fill="#fff" opacity="0.18" transform="rotate(-25 12 13)"/>
  <circle cx="16" cy="16" r="6" fill="#fff"/>
  <circle cx="16.5" cy="16.5" r="3" fill="#2a2140"/>
  <circle cx="17.6" cy="15.4" r="0.9" fill="#fff"/>
  <path d="M10 25 Q16 29 22 25" stroke="#2a2140" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;

/** size: px; scale: logo units → px of a 512 tile; rounded: transparent corners (purpose "any"). */
function svg(size, { scale, rounded }) {
  const tile = rounded ? `<rect width="512" height="512" rx="112" fill="url(#bg)"/>` : `<rect width="512" height="512" fill="url(#bg)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="38%" r="75%">
      <stop offset="0" stop-color="#4a3a86"/><stop offset="0.6" stop-color="#2f2557"/><stop offset="1" stop-color="#1f1934"/>
    </radialGradient>
    <radialGradient id="body" cx="40%" cy="30%" r="80%">
      <stop offset="0" stop-color="#a874ff"/><stop offset="1" stop-color="#7340cf"/>
    </radialGradient>
    <radialGradient id="ground" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  ${tile}
  <ellipse cx="256" cy="${256 + 15.5 * scale}" rx="${11 * scale}" ry="${2.2 * scale}" fill="url(#ground)"/>
  <g transform="translate(256 ${256 + 0.5 * scale}) scale(${scale}) translate(-16 -16)">${LOGO}</g>
</svg>`;
}

const ICONS = [
  { file: 'icon-192.png', size: 192, scale: 12, rounded: true },
  { file: 'icon-512.png', size: 512, scale: 12, rounded: true },
  // Maskable: the logo (≈ 31 units tall) stays inside the central 80 % circle at any mask shape.
  { file: 'icon-maskable-512.png', size: 512, scale: 9.6, rounded: false },
  { file: 'apple-touch-icon.png', size: 180, scale: 11, rounded: false },
];

const browser = await chromium.launch({ ...chromeOptions(), headless: true });
try {
  const page = await browser.newPage();
  for (const icon of ICONS) {
    await page.setViewportSize({ width: icon.size, height: icon.size });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg(icon.size, icon)}</body></html>`);
    await page.screenshot({ path: join(OUT, icon.file), omitBackground: icon.rounded, clip: { x: 0, y: 0, width: icon.size, height: icon.size } });
    console.log(`wrote public/icons/${icon.file} (${icon.size}×${icon.size})`);
  }
} finally {
  await browser.close();
}
