// Phase 3.18.2A: Auto graphics in the real game (browser integration).
//
//   npm run build; node tools/tests/adaptive-graphics.mjs [--port 3345]
//
// Starts its own production server (dist/) and headless Chrome. The controller is driven deterministically with
// `koreez.autoFeed(fn)`: the frame rate it measures is computed from its own state ({scale, level, antialias}) with
// the HD 5450 cost model of tools/performance/gpu-model.mjs and 60 Hz vsync, so the checks do not depend on this
// machine's GPU. What is real: the game applying each tier (shadows, effects, resolution), the renderer recreation
// without MSAA and when it happens, the diagnostics, the manual presets, the mobile start, the player's look
// preferences. Frame rates in this test are fed, not measured (see tools/performance/auto-pressure.mjs for that).
import { launchChrome, openPage, joinRoomUi, pageReady, startServer, makeRoom, walk, until, sleep, bots, opts } from '../performance/lib.mjs';
import { HD5450_MODEL } from '../performance/gpu-model.mjs';

const o = opts({ port: 3345 });
let failed = 0, passed = 0, section = '';
const check = (name, ok, extra = '') => {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${section}] ${name}${extra ? '  ' + extra : ''}`);
};
const info = (name, v) => console.log(`INFO  [${section}] ${name}: ${v}`);
const head = (n) => { section = n; console.log(`\n--- ${n}`); };

const server = await startServer(o.port, { SOLO_TESTING: '1', MAX_POWERUPS: '12' });
const browser = await launchChrome();
const errors = [];
const open = async (opt = {}) => {
  const p = await openPage(browser, server.url, { quality: 'auto', ...opt });
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};
const Q = (p) => p.evaluate(() => window.koreez.quality());
const A = (p) => p.evaluate(() => window.koreez.autoQuality());
const waitP = async (p, fn, arg, ms = 30000) => { try { await p.waitForFunction(fn, arg, { timeout: ms, polling: 100 }); return true; } catch { return false; } };

/** Feeds the page's Auto controller the HD 5450 model's frame rate (60 Hz vsync), from its own state. */
const FEED_WEAK = (m) => {
  window.koreez.autoFeed((s) => {
    const mpx = (innerWidth * innerHeight * s.scale * s.scale) / 1e6;
    const parts = [m.base];
    if (s.level === 0) parts.push(m.shadows);
    if (s.antialias) parts.push(m.antialias);
    if (s.level < 2) parts.push(m.detail);
    const ms = parts.reduce((a, x) => a + x.fixed + x.slope * mpx, 0);
    return 1000 / (Math.ceil(ms / (1000 / 60) - 1e-9) * (1000 / 60));
  });
};
const FEED_FAST = () => window.koreez.autoFeed(() => 60);

// =====================================================================================================================
head('desktop: Auto start and diagnostics');
const D = await open();
{
  const q = await Q(D), a = await A(D);
  check('Auto starts on Medium with shadows and MSAA at full resolution', q.mode === 'auto' && q.tier === 'medium' && q.shadows && q.antialias && q.renderScale === 1, JSON.stringify(q));
  check('one renderer so far', a.renderersCreated === 1, String(a.renderersCreated));
  check('diagnostics: tier, resolution, shadows, effects, windows, frame times, transitions, reason', a.tier && a.active && typeof a.active.shadowMapSize === 'number' && Array.isArray(a.recentFrameMs) && Array.isArray(a.recentWindows) && typeof a.transitions === 'number' && 'lastChange' in a, Object.keys(a).join(','));
  check('diagnostics are off by default (FPS overlay hidden)', await D.evaluate(() => document.getElementById('stats')?.hidden ?? true));
  await D.evaluate(FEED_FAST);
  await sleep(12000);
  const a2 = await A(D);
  check('capable device: no change in 12 s at 60 FPS', a2.transitions === 0, `${a2.transitions} transitions`);
}

// =====================================================================================================================
head('desktop: sustained pressure on the welcome screen (a safe moment)');
{
  await D.evaluate((m) => window.koreez.setEvening(true), null);
  await D.evaluate(() => window.koreez.setEnvironment('classic'));
  const look0 = await D.evaluate(() => ({ evening: window.koreez.atmosphere().evening ?? null, env: window.koreez.environment().id }));
  await D.evaluate(FEED_WEAK, HD5450_MODEL);
  const dropped = await waitP(D, () => !window.koreez.quality().antialias, null, 40000);
  const a = await A(D), q = await Q(D);
  check('shadows off and MSAA off within 40 s', dropped && !q.shadows && !q.antialias, JSON.stringify(q));
  check('renderer recreated exactly once', a.renderersCreated === 2, String(a.renderersCreated));
  check('resolution stayed at or above 0.75 while dropping features', a.changes.filter((c) => c.kind === 'scale').every((c) => +c.to >= 0.75), a.changes.map((c) => `${c.kind}:${c.to}`).join(' '));
  check('every change has a reason', a.changes.every((c) => c.reason && c.reason.length > 5), a.lastChange?.reason);
  await sleep(15000);
  const a2 = await A(D);
  info('settled', `${a2.tier} ${a2.scale} MSAA ${a2.active.antialias} last windows ${a2.recentWindows.slice(-5).join(' ')}`);
  check('settled at or near 60 FPS (fed model)', a2.recentWindows.slice(-3).every((x) => x >= 55), a2.recentWindows.slice(-5).join(' '));
  const look1 = await D.evaluate(() => ({ evening: window.koreez.atmosphere().evening ?? null, env: window.koreez.environment().id }));
  check('Evening and Winter choices untouched by Auto', JSON.stringify(look0) === JSON.stringify(look1), `${JSON.stringify(look0)} → ${JSON.stringify(look1)}`);
  check('active features reported consistently', a2.active.shadows === false && a2.active.antialias === false && a2.active.canvas.length > 3, JSON.stringify(a2.active));
}

// =====================================================================================================================
head('desktop: recovery when the pressure ends');
{
  await D.evaluate(FEED_FAST);
  const back = await waitP(D, () => { const q = window.koreez.quality(); return q.tier === 'medium' && q.shadows && q.renderScale === 1; }, null, 150000);
  const a = await A(D);
  check('shadows, Medium effects and full resolution back', back, `${a.tier} ${a.scale}`);
  check('MSAA stays off (no second renderer)', !a.active.antialias && a.renderersCreated === 2, `${a.renderersCreated}`);
  const t0 = a.transitions;
  await sleep(15000);
  check('then stable at 60 FPS', (await A(D)).transitions === t0);
  info('changes', (await A(D)).changes.map((c) => `[${c.at}s] ${c.kind} ${c.from}→${c.to}`).join(' | '));
}

// =====================================================================================================================
head('manual presets are unchanged');
{
  await D.evaluate(() => window.koreez.autoFeed(null));
  await D.evaluate(() => window.koreez.setQuality('low'));
  let q = await Q(D);
  check('Low: no shadows, no MSAA, 0.75 scale, Low effects, Auto off', q.mode === 'low' && !q.shadows && !q.antialias && q.renderScale === 0.75 && q.features === 'low' && (await A(D)) === null, JSON.stringify(q));
  await D.evaluate(() => window.koreez.setQuality('medium'));
  q = await Q(D);
  check('Medium: shadows, MSAA, scale 1', q.mode === 'medium' && q.shadows && q.antialias && q.renderScale === 1 && q.features === 'medium', JSON.stringify(q));
  await D.evaluate(() => window.koreez.setQuality('high'));
  q = await Q(D);
  const dyn = await D.evaluate(() => window.koreez.renderer().shadowMap.autoUpdate);
  check('High: shadows every frame, MSAA, High effects', q.mode === 'high' && q.shadows && q.antialias && dyn && q.features === 'high', JSON.stringify(q));
  await D.evaluate(() => window.koreez.setQuality('auto'));
  q = await Q(D);
  check('back to Auto: MSAA stays off this session (Auto already dropped it), Medium tier', q.mode === 'auto' && !q.antialias && q.tier === 'medium', JSON.stringify(q));
}
await D.context().close();

// =====================================================================================================================
head('in a round: MSAA only goes at a safe moment');
{
  const bs = await makeRoom(server.url, 'free-for-all', 3, { seconds: 300 });
  const P = await open();
  await P.evaluate(FEED_FAST);
  await joinRoomUi(P, bs[0].room.code); await pageReady(P);
  await until(() => bs.every((b) => b.room?.members.length === 4), 5000);
  await bs[0].req('room:start', {});
  await P.waitForFunction(() => window.koreez.round().state === 'active', null, { timeout: 60000 });
  const stop = walk(bs, { center: [-30, -20] });
  await P.evaluate(() => { window.koreez.teleport(-20, -18, Math.PI); window.koreez.camera.placeBehind(Math.PI); });
  check('round active, Auto at Medium with MSAA', (await Q(P)).antialias && (await Q(P)).tier === 'medium');
  // Really playing: the cursor captured (on desktop a free cursor shows the pause menu, which IS a safe moment).
  await P.click('#esc-resume');
  const captured = await waitP(P, () => !!document.pointerLockElement, null, 3000);
  await sleep(300); // the frame loop hides the pause menu on its next frame
  check('cursor captured, no pause menu: not a safe moment', captured && !(await A(P)).safeForRendererChange);
  await P.evaluate(FEED_WEAK, HD5450_MODEL);
  const reduced = await waitP(P, () => !window.koreez.quality().shadows, null, 30000);
  await sleep(6000);
  const a = await A(P), q = await Q(P);
  check('features reduced during play', reduced && q.tier !== 'medium', q.tier);
  check('MSAA wanted off but NOT recreated during active play', a.antialias.wantOff && q.antialias && a.renderersCreated === 1 && !a.safeForRendererChange, JSON.stringify({ want: a.antialias.wantOff, aa: q.antialias, r: a.renderersCreated, locked: await P.evaluate(() => !!document.pointerLockElement) }));
  const radarOk = await P.evaluate(() => !!window.koreez.minimap().shown);
  check('mini-map still shown after feature changes', radarOk);
  const logs = [];
  P.on('console', (m) => { if (m.text().includes('Auto graphics')) logs.push(m.text()); });
  await bs[0].req('round:end');
  await P.waitForFunction(() => window.koreez.round().state === 'results', null, { timeout: 15000 });
  const t1 = (await A(P)).transitions;
  await sleep(6000);
  const a2 = await A(P);
  check('results celebration: not measured, no change, renderer not recreated', !a2.measuring && a2.transitions === t1 && a2.renderersCreated === 1 && (await Q(P)).antialias && await P.evaluate(() => window.koreez.round().state === 'results'), JSON.stringify({ m: a2.measuring, t: [t1, a2.transitions], r: a2.renderersCreated }));
  const r = await bs[0].req('round:rematch');
  const again = await waitP(P, () => window.koreez.round().state === 'active', null, 30000);
  const a3 = await A(P);
  check('MSAA dropped while the next round loaded (before play), renderer recreated once', !(await Q(P)).antialias && a3.renderersCreated === 2 && logs.length === 1 && /round (loading|countdown)/.test(logs[0]), logs.join(' | '));
  check('rematch plays on the new renderer', r.ok !== false && again);
  await sleep(3000);
  check('still one renderer change in all', (await A(P)).renderersCreated === 2);
  stop(); for (const b of bs) b.close();
  await P.context().close();
}

// =====================================================================================================================
head('frame rate limited elsewhere (30 FPS cap): settings restored, MSAA kept');
{
  const P = await open();
  await P.evaluate(() => window.koreez.autoFeed(() => 30));
  await sleep(40000);
  const a = await A(P), q = await Q(P);
  info('changes', a.changes.map((c) => `[${c.at}s] ${c.kind} ${c.from}→${c.to}`).join(' | '));
  check('back on Medium, full resolution, MSAA on', q.tier === 'medium' && q.renderScale === 1 && q.antialias && a.renderersCreated === 1, JSON.stringify(q));
  check('downgrades held back afterwards', a.state.blockedAtFps !== null, JSON.stringify(a.state));
  await P.context().close();
}

// =====================================================================================================================
head('phone (emulated device): conservative Auto start, Low effects kept');
{
  const M = await open({ viewport: { width: 844, height: 390 }, dpr: 3, mobile: true });
  const q = await Q(M), a = await A(M);
  check('handheld: Low effects, no MSAA, no shadows, scale 0.85', q.tier === 'low' && !q.antialias && !q.shadows && q.renderScale === 0.85, JSON.stringify(q));
  check('limits: max 1.25, floor 0.7, never above Low effects', a.limits.maxScale === 1.25 && Math.abs(a.limits.qualityFloor - 0.7) < 1e-9 && a.limits.bestLevel === 2, JSON.stringify(a.limits));
  await M.evaluate(FEED_FAST);
  await sleep(25000);
  const q2 = await Q(M);
  check('a fast phone raises resolution within its cap, effects stay Low', q2.renderScale > 0.85 && q2.renderScale <= 1.25 && q2.tier === 'low', JSON.stringify(q2));
  const c = await M.evaluate(() => { const c = window.koreez.renderer().domElement; return [c.width, c.height]; });
  check('canvas buffer within 1.25 × CSS size', c[0] <= Math.ceil(844 * 1.25) && c[1] <= Math.ceil(390 * 1.25), c.join('x'));
  check('touch controls still the way of playing', await M.evaluate(() => document.documentElement.classList.contains('handheld')));
  await M.context().close();
}

console.log(`\npage errors: ${errors.length ? errors.join(' | ') : 'none'}`);
check('no page errors', errors.length === 0);
console.log(`\n${passed} passed, ${failed} failed`);
for (const b of bots) b.close();
await browser.close(); server.stop();
process.exit(failed ? 1 : 0);
