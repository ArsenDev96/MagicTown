// Phase 3.20: character strengths in real Chrome pages (Aliens vs. Zombies): the zombie's real movement speed and animation
// references, the alien's Energy Pulse drawn to 7.8 m and cut at walls, the same pulse seen on the other page, and the server
// tagging at the long reach the page measured.
//
//   node tools/tests/strengths-ui.mjs [serverUrl=http://localhost:3312/]
//
// Needs a built page (npm run build) served by a server with SOLO_TESTING=1:  PORT=3312 SOLO_TESTING=1 node server/index.ts
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
/** The base speeds (src/character/PlayerController.ts DEFAULT_TUNING). */
const DEFAULT_TUNING = { walkSpeed: 4.2, sprintSpeed: 6.5 };

const url = process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:3312/';
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const waitL = (p, fn, arg = null, ms = 60000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const errors = [];

const browser = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
async function open(label, name, species) {
  const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
  p.on('pageerror', (e) => errors.push(`${label}: ${e}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  await p.goto(`${url}?quality=low`);
  await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  await p.evaluate((s) => window.koreez.chooseSpecies(s, false), species);
  await p.fill('#nickname', name);
  await p.click('#play');
  await waitL(p, () => window.koreez.lobby().link === 'connected');
  return p;
}
const ST = (p) => p.evaluate(() => window.koreez.teams().strengths);

/** A walkable spot with a clear view `min` m long towards `yaw`, and the solid distance found (searched on a grid). */
const findSpot = (p, want) => p.evaluate(([want]) => {
  const { collision } = window.koreez.world();
  for (let gx = -40; gx <= 40; gx += 2.5) for (let gz = -40; gz <= 40; gz += 2.5) {
    if (collision.raycastSolid(gx, 0.7, gz, 0, 1, 0.01) < 0.01) continue;
    for (let k = 0; k < 16; k++) {
      const yaw = (k / 16) * Math.PI * 2, dx = Math.sin(yaw), dz = Math.cos(yaw);
      const d = collision.raycastSolid(gx, 0.62, gz, dx, dz, 20);
      // Open all around a little (standing room), then the wanted view.
      let room = true;
      for (let j = 0; j < 8 && room; j++) room = collision.raycastSolid(gx, 0.62, gz, Math.sin(j * 0.785), Math.cos(j * 0.785), 1.2) >= 1.2;
      if (!room) continue;
      if (want === 'open' && d >= 16) return { x: gx, z: gz, yaw, d };
      if (want === 'wall' && d >= 2.5 && d <= 5.5) return { x: gx, z: gz, yaw, d };
    }
  }
  return null;
}, [want]);

try {
  const A = await open('A', 'Astra', 'alien');
  await A.click('.lb-card[data-mode="aliens-vs-zombies"] .lb-card-btn');
  await A.click('#lb-create-go');
  await waitL(A, () => window.koreez.lobby().screen === 'room');
  const code = await A.evaluate(() => window.koreez.lobby().room.code);
  const Z = await open('Z', 'Zed', 'zombie');
  await Z.click('#lb-to-join');
  await Z.fill('#lb-code', code);
  await Z.click('#lb-join-go');
  await waitL(Z, () => window.koreez.lobby().screen === 'room');
  await waitL(A, () => window.koreez.lobby().room.members.length === 2, null, 8000);
  await Z.click('#lb-ready');
  await A.click('#lb-ready');
  await waitL(A, () => window.koreez.lobby().start.enabled, null, 8000);
  await A.click('#lb-start');
  check('both pages enter an Aliens vs. Zombies round', (await waitL(A, () => window.koreez.lobby().playing, null, 60000)) && (await waitL(Z, () => window.koreez.lobby().playing, null, 60000)));
  // Past the start countdown: movement and attacks are on.
  check('the countdown ends (controls on)', (await waitL(A, () => window.koreez.round().controller, null, 20000)) && (await waitL(Z, () => window.koreez.round().controller, null, 20000)));
  await A.waitForTimeout(500);
  check('Astra is on the aliens, Zed on the zombies', (await A.evaluate(() => window.koreez.teams().team)) === 'aliens' && (await Z.evaluate(() => window.koreez.teams().team)) === 'zombies');

  // --- Zombie speed (local page) ---
  const zs = await ST(Z);
  check('zombie page: walk 4.83 m/s, sprint 7.475 m/s (base 4.2 / 6.5 x 1.15)', near(zs.walkSpeed, DEFAULT_TUNING.walkSpeed * 1.15, 1e-9) && near(zs.sprintSpeed, DEFAULT_TUNING.sprintSpeed * 1.15, 1e-9), JSON.stringify(zs));
  check('zombie page: the walk/sprint pose references follow those speeds', zs.walkRef === zs.walkSpeed && zs.sprintRef === zs.sprintSpeed);
  const as = await ST(A);
  check('alien page: walk 4.2 / sprint 6.5 unchanged; pulse range 7.8 m', as.walkSpeed === 4.2 && as.sprintSpeed === 6.5 && near(as.pulseRange, 7.8, 1e-9), JSON.stringify(as));
  // Measured: Zed walks forward in the open for 2 s.
  const open1 = await findSpot(Z, 'open');
  await Z.evaluate(([x, z, yaw]) => { window.koreez.teleport(x, z, yaw); window.koreez.camera.yaw = yaw + Math.PI; }, [open1.x, open1.z, open1.yaw]);
  await Z.waitForTimeout(300);
  await Z.keyboard.down('KeyW');
  await Z.waitForTimeout(1000);
  const p0 = await Z.evaluate(() => ({ ...window.koreez.player().position, t: performance.now() }));
  await Z.waitForTimeout(700);
  const p1 = await Z.evaluate(() => ({ ...window.koreez.player().position, t: performance.now() }));
  await Z.keyboard.up('KeyW');
  const v = Math.hypot(p1.x - p0.x, p1.z - p0.z) / ((p1.t - p0.t) / 1000);
  check('zombie page: measured walking speed about 4.83 m/s (was 4.2)', near(v, 4.83, 0.25), `${v.toFixed(2)} m/s`);
  // The other page draws the zombie with the same references.
  const zid = await Z.evaluate(() => window.koreez.net().you.id);
  const remote = await A.evaluate((id) => { const r = window.koreez.remotePlayers.players.get(id); return r && { walk: r.character.walkSpeedRef, sprint: r.character.sprintSpeedRef }; }, zid);
  check('alien page: the remote zombie\'s animation references are 4.83 / 7.475', remote && near(remote.walk, 4.83, 1e-9) && near(remote.sprint, 7.475, 1e-9), JSON.stringify(remote));

  // --- Alien pulse: open ground, then a wall ---
  const aid = await A.evaluate(() => window.koreez.net().you.id);
  const pulse = async (spot) => {
    await A.evaluate(([x, z, yaw]) => window.koreez.teleport(x, z, yaw), [spot.x, spot.z, spot.yaw]);
    await A.waitForTimeout(400);
    const before = await Z.evaluate(() => window.koreez.teams().fx.played?.pulse ?? 0);
    await A.evaluate(() => window.koreez.swing());
    await A.waitForTimeout(700);
    const mine = (await ST(A)).lastPulseReach;
    const seen = await Z.evaluate((b) => ((window.koreez.teams().fx.played?.pulse ?? 0) > b ? window.koreez.teams().strengths.lastPulseReach : null), before);
    await A.waitForTimeout(500);
    return { mine, seen };
  };
  const o = await pulse(open1);
  check('open ground: the pulse is drawn to 7.8 m', near(o.mine, 7.8, 1e-6), JSON.stringify(o));
  check('the other page draws the same 7.8 m pulse', o.seen !== null && near(o.seen, 7.8, 0.05), JSON.stringify(o));
  const w = await findSpot(A, 'wall');
  const wr = await pulse(w);
  check(`facing a wall ${w.d.toFixed(2)} m away: the pulse stops at it`, near(wr.mine, w.d, 0.06), JSON.stringify({ wall: w.d, ...wr }));
  check('the other page stops it at the same wall', wr.seen !== null && near(wr.seen, w.d, 0.25), JSON.stringify(wr));

  // --- The server tags at the long reach the page measured ---
  await A.evaluate(([x, z, yaw]) => window.koreez.teleport(x, z, yaw), [open1.x, open1.z, open1.yaw]);
  const tx = open1.x + Math.sin(open1.yaw) * 6, tz = open1.z + Math.cos(open1.yaw) * 6;
  await Z.evaluate(([x, z, yaw]) => window.koreez.teleport(x, z, yaw), [tx, tz, open1.yaw + Math.PI]);
  await A.waitForTimeout(3500); // past spawn protection; positions on the server
  await A.evaluate(() => window.koreez.swing());
  check('Astra\'s pulse knocks Zed out 6 m away (server decides, at the measured reach)', await waitL(A, (id) => window.koreez.net().remotes.find((r) => r.id === id)?.down === true, zid, 2500));
  void aid;
} catch (e) {
  failed++;
  console.log('FAIL  exception', e.message);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
