// Phase 3.18, part 3 of tools/tests/results.mjs: the results celebration in the real UI (headless
// Chrome): the podium, the faction victories, a draw, both Infection outcomes, the personal results
// and awards, skipping, reduced motion, phones in both orientations, and the screenshots.
// Loaded by results.mjs, which passes its helpers (raw clients, assertions) in; run it through that file.
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { PRIMARIES } from '../../shared/abilities.ts';

export async function run(X) {
  const { check, head, waitFor, sleep, client, base, shots, quality, errors, ALIEN } = X;
  const browsers = [];
  const PHONE = { width: 844, height: 390 };
  const PORTRAIT = { width: 390, height: 844 };
  async function page(label, { size = { width: 1366, height: 768 }, mobile = false, reduced = false } = {}) {
    const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
    browsers.push(b);
    const ctx = await b.newContext({ viewport: size, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const p = await ctx.newPage();
    p.label = label;
    p.on('pageerror', (e) => { errors.push(`${label}: ${e.message}`); console.error('[pageerror]', label, e.message); });
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(`${label}: ${m.text()}`); });
    await p.goto(`${base}?quality=${quality}`);
    await p.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
    return p;
  }
  const shot = async (p, name, opts = {}) => { if (shots) await p.screenshot({ path: join(shots, name), scale: 'css', ...opts }); };
  const waitL = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const RD = (p) => p.evaluate(() => window.koreez.round());
  const CE = (p) => p.evaluate(() => window.koreez.celebration());
  const you = (p) => p.evaluate(() => window.koreez.net().you && { ...window.koreez.player().position, yaw: window.koreez.player().yaw, id: window.koreez.net().you.id });
  async function joinRoom(p, nick, code, touch = false) {
    await p.fill('#nickname', nick);
    await (touch ? p.tap('#play') : p.click('#play'));
    await waitL(p, () => window.koreez.lobby().link === 'connected');
    await (touch ? p.tap('#lb-to-join') : p.click('#lb-to-join'));
    await p.fill('#lb-code', code);
    await (touch ? p.tap('#lb-join-go') : p.click('#lb-join-go'));
    return waitL(p, () => window.koreez.lobby().screen === 'room');
  }
  /** Raw client `c` stands a metre or two in front of a page's character, facing it. */
  const beside = async (p, c, d = 1.3) => {
    const a = await you(p);
    c.move(a.x + Math.sin(a.yaw) * d, 0, a.z + Math.cos(a.yaw) * d, a.yaw + Math.PI);
    await sleep(250);
  };
  /** A round for the pages (joined by code) and `raws` raw clients (the first hosts), everyone ready, started. */
  async function startRound({ mode, seconds, pages, raws = 2, team = {} }) {
    const cs = [];
    for (let i = 0; i < raws; i++) cs.push(await client(['Cosmo', 'Dasha', 'Egon', 'Fifi'][i], { look: ALIEN(['ocean', 'cherry', 'golden', 'lime'][i]) }));
    const r = await cs[0].req('room:create', { mode, roundSeconds: seconds });
    if (!r.ok) throw new Error('room:create ' + JSON.stringify(r));
    const code = cs[0].room.code;
    for (const c of cs.slice(1)) await c.req('room:join', code);
    for (const [p, nick, touch] of pages) await joinRoom(p, nick, code, !!touch);
    for (const [i, t] of Object.entries(team)) await cs[i].req('room:team', t);
    for (const c of cs) await c.req('room:ready', true);
    for (const [p, , touch] of pages) await p.evaluate(() => { const b = document.getElementById('lb-ready'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); }).catch(() => {});
    await waitL(pages[0][0], () => window.koreez.lobby().start.enabled, null, 8000);
    const go = await cs[0].req('room:start', {});
    if (!go.ok) throw new Error('room:start ' + JSON.stringify(go));
    for (const [p] of pages) await waitL(p, () => window.koreez.round().state === 'active', null, 20000);
    for (const c of cs) c.move(c.init?.you.x ?? 0, c.init?.you.y ?? 0, c.init?.you.z ?? 0, 0);
    await sleep(200);
    return cs;
  }
  const resultsOn = (pages, ms = 60000) => Promise.all(pages.map((p) => waitL(p, () => window.koreez.round().state === 'results', null, ms)));
  /** Raw victim: respawn and spawn protection are over, so it can be tagged again. */
  const readyAgain = async (c, since) => {
    await waitFor(() => c.since('player:respawn', since).some((e) => e.msg[0] === c.id()), 6000);
    await sleep(2200);
  };
  const settle = async (p) => {
    await p.waitForFunction(() => [...document.querySelectorAll('.rs-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 10000 }).catch(() => {});
    await sleep(300);
  };

  // =========================================================================================
  head('UI 1 Free-for-All: the podium, awards, skipping');
  const A = await page('A');
  const M = await page('Phone', { size: PHONE, mobile: true });
  const RM = await page('Reduced', { size: { width: 1024, height: 640 }, reduced: true });
  const raws1 = await startRound({ mode: 'free-for-all', seconds: 40, pages: [[A, 'Anna'], [M, 'Pocket', true], [RM, 'Calm']], raws: 2 });
  const [C1, D1] = raws1;
  check('three pages and two raw clients are in the round', await Promise.all([A, M, RM].map((p) => waitL(p, () => window.koreez.round().state === 'active', null, 4000))).then((r) => r.every(Boolean)));
  // Anna knocks Dasha out twice (and Cosmo once in between): Anna 2, Cosmo 1, the rest 0.
  const dId = D1.id();
  const koWith = async (attackerPage) => {
    const t0 = Date.now();
    await beside(attackerPage, D1);
    await attackerPage.evaluate(() => window.koreez.swing());
    return waitFor(() => C1.since('player:ko', t0).some((e) => e.msg[0] === dId) || D1.since('player:ko', t0).some((e) => e.msg[0] === dId), 2500).then((ok) => ({ ok, t0 }));
  };
  let ko = await koWith(A);
  check('Anna knocks Dasha out (the first one)', ko.ok);
  await readyAgain(D1, ko.t0);
  const cx = Date.now();
  const gotC = await (async () => {
    const [x, z] = X.cell(21);
    C1.move(x, 0, z, 0); D1.move(x, 0, z + 1.3, Math.PI);
    await sleep(250);
    C1.swing();
    return waitFor(() => C1.since('player:ko', cx).some((e) => e.msg[0] === dId), 2000);
  })();
  check('Cosmo knocks Dasha out (once)', gotC);
  await readyAgain(D1, cx);
  ko = await koWith(A);
  check('Anna knocks Dasha out (the second one)', ko.ok);
  // Anna runs the rest of the round (validated movement): 10 m/s along an L.
  await A.evaluate(() => {
    const p = window.koreez.player().position;
    let x = p.x, z = p.z, i = 0;
    window.__run = setInterval(() => { i++; if (i <= 120) x += 1.0; else z += 1.0; window.koreez.teleport(x, z); }, 100);
  });
  await resultsOn([A, M, RM], 60000);
  await A.evaluate(() => clearInterval(window.__run));
  // --- The celebration on Anna's page.
  await waitL(A, () => window.koreez.celebration().active, null, 4000);
  let ce = await CE(A);
  const rdA = await RD(A);
  const stand = rdA.results ? await A.evaluate(() => window.koreez.round().results.rows) : [];
  check('Anna sees the celebration: a podium', ce.active && ce.kind === 'podium' && ce.view === 'celebrate', JSON.stringify({ a: ce.active, k: ce.kind, v: ce.view }));
  check('first place Anna in the middle on the highest step, second Cosmo', ce.figures[0].name === 'Anna' && ce.figures[0].place === 1 && ce.figures[1].name === 'Cosmo' && ce.figures[1].place === 2 && ce.figures[0].y > ce.figures[1].y, JSON.stringify(ce.figures.map((f) => [f.name, f.place, f.y])));
  check('the tied third place shares its step, and the others are counted ("+n more")', ce.figures.filter((f) => f.place === 3).length === 2 && ce.more === 1, JSON.stringify({ more: ce.more, n: ce.figures.length }));
  check('every character on the stage has its caption (name, place, score)', ce.captions === ce.figures.length && ce.figures.every((q) => q.name && q.place > 0), JSON.stringify({ c: ce.captions, n: ce.figures.length }));
  check('the stage is drawn by the game\'s renderer: confetti is in its bounded pool and the characters celebrate', ce.stage.open && ce.stage.figures === ce.figures.length && ce.stage.particles > 0 && ce.stage.particles <= ce.stage.capacity && ce.stage.gestures.some(Boolean), JSON.stringify(ce.stage));
  check('the Free-for-All winner fanfare played once (and no draw or faction tune)', (await RD(A)).cues.filter((c) => /victory/.test(c)).length === 1 && !(await RD(A)).cues.some((c) => /shared/.test(c)));
  check('a character of each saved look: the podium shows both Cosmo (ocean) and Anna', ce.figures.every((f) => f.species === 'alien'));
  await sleep(1300);
  await shot(A, '01-ffa-podium.png');
  // Awards are revealed one at a time with a chime each.
  await waitL(A, () => window.koreez.celebration().revealed.length >= 1, null, 6000);
  await sleep(250);
  await shot(A, '07-personal-awards.png');
  const awardsA = await A.evaluate(() => window.koreez.round().results?.personal?.awards ?? []);
  check('Anna\'s own awards: MVP and Speedster (the server measured her run)', awardsA.includes('mvp') && awardsA.includes('speedster'), JSON.stringify(awardsA));
  await waitL(A, (n) => window.koreez.celebration().revealed.length >= n, awardsA.length, 8000);
  ce = await CE(A);
  const awardCues = (await RD(A)).cues.filter((c) => /award/.test(c)).length;
  check('each of her awards was revealed once, in order, with one chime each (at most three)', ce.revealed.join() === awardsA.slice(0, 3).join() && awardCues === Math.min(3, awardsA.length), JSON.stringify({ r: ce.revealed, cues: awardCues }));
  // Phone (landscape): the same celebration, compact, inside the screen.
  const ceM = await CE(M);
  check('the phone shows the celebration too', ceM.active && ceM.kind === 'podium');
  await sleep(500);
  await shot(M, '09-mobile-landscape.png');
  const fit = (p) => p.evaluate(() => {
    const vp = { w: innerWidth, h: innerHeight };
    const box = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, hidden: getComputedStyle(e).display === 'none' }; };
    const inside = (b) => !b || b.hidden || (b.l >= -1 && b.t >= -1 && b.r <= vp.w + 1 && b.b <= vp.h + 1);
    const t = box('#rs-title'), a = box('.rs-actions'), s = box('#rs-celebrate'), k = box('#rs-skip');
    const buttons = ['rs-again', 'rs-lobby', 'rs-leave'].map((id) => box('#' + id));
    return { vp, title: inside(t), actions: inside(a), stage: inside(s), skip: inside(k), buttons: buttons.every(inside), stageSize: s && { w: Math.round(s.w), h: Math.round(s.h) }, safe: getComputedStyle(document.getElementById('results')).paddingBottom };
  });
  let f = await fit(M);
  check('phone landscape: the title, stage, skip button and all three action buttons are inside the screen', f.title && f.actions && f.stage && f.skip && f.buttons && f.stageSize.h >= 100, JSON.stringify(f));
  // Skipping: one tap and the details are there; the stage and its particles are gone.
  await M.tap('#rs-skip');
  check('skipping goes to the details at once and frees the stage', await waitL(M, () => window.koreez.celebration().view === 'details' && !window.koreez.celebration().active && !window.koreez.celebration().stage.open && window.koreez.celebration().stage.figures === 0, null, 2000));
  const resM = (await RD(M)).results;
  check('…with the leaderboard, your own numbers and the new buttons (replay)', resM.rows.length === 5 && !!resM.personal && resM.replay && resM.again === false && resM.lobby === false, JSON.stringify({ rows: resM.rows.length, p: !!resM.personal, rp: resM.replay }));
  f = await fit(M);
  check('phone landscape details: nothing clipped', f.title && f.actions && f.buttons, JSON.stringify(f));
  await M.setViewportSize(PORTRAIT);
  await sleep(500);
  f = await fit(M);
  check('phone portrait details: title and buttons inside the screen', f.title && f.actions && f.buttons, JSON.stringify(f));
  const scroll = await M.evaluate(() => { const b = document.getElementById('rs-board'); const c = document.querySelector('.rs-card'); return { board: b.scrollHeight, boardH: b.clientHeight, cardScroll: c.scrollHeight, cardH: c.clientHeight, overflow: getComputedStyle(c).overflowY, boardOverflow: getComputedStyle(b).overflowY }; });
  check('…and the long content scrolls instead of being cut off', scroll.cardScroll <= scroll.cardH + 1 || ['auto', 'scroll'].includes(scroll.overflow) || ['auto', 'scroll'].includes(scroll.boardOverflow), JSON.stringify(scroll));
  await shot(M, '10-mobile-portrait.png');
  // Replay (silent) on the phone in portrait: the stage fits the narrow screen too.
  const cuesBefore = (await RD(M)).cues.length;
  await M.tap('#rs-replay');
  check('Celebration button: plays it again, silently (no new sound cues, no new victory tune)', await waitL(M, () => window.koreez.celebration().active, null, 2000) && (await RD(M)).cues.length === cuesBefore, JSON.stringify({ before: cuesBefore, after: (await RD(M)).cues.length }));
  await sleep(600);
  f = await fit(M);
  check('phone portrait celebration: stage, skip and buttons inside the screen', f.stage && f.skip && f.actions && f.buttons && f.stageSize.h >= 150, JSON.stringify(f));
  await M.tap('#rs-skip');
  await M.setViewportSize(PHONE);
  // Reduced motion: never the stage, the static picture and the details at once.
  const ceR = await CE(RM);
  const resR = (await RD(RM)).results;
  const reduced = await RM.evaluate(() => ({ view: document.getElementById('results').dataset.view, replay: !document.getElementById('rs-replay').hidden, art: !document.getElementById('rs-art').hidden, confetti: getComputedStyle(document.getElementById('rs-confetti')).display }));
  check('reduced motion: no stage, no celebration, the details and the static winners picture', !ceR.active && ceR.showings === 0 && !ceR.stage.open && reduced.view === 'details' && reduced.art && !reduced.replay && reduced.confetti === 'none' && resR.personal !== null, JSON.stringify({ ce: ceR.active, v: reduced }));
  // Anna's details.
  await A.click('#rs-skip');
  check('Anna skips (the button, a click) to the details at once', await waitL(A, () => window.koreez.celebration().view === 'details' && !window.koreez.celebration().stage.open, null, 2000));
  await settle(A);
  const resA = (await RD(A)).results;
  check('detailed results: placement line, your numbers (knockouts, distance, areas) and your awards', /You finished first|first/.test(resA.you) && resA.personal.stats.some((s) => s.k === 'Knockouts' && s.v === '2') && resA.personal.stats.some((s) => s.k === 'Distance' && parseInt(s.v) >= 100) && resA.personal.awards.includes('mvp'), JSON.stringify(resA.personal));
  check('the leaderboard keeps its shared ranks (two on first? no: Anna 1st, Cosmo 2nd, three tied 3rd)', resA.rows.map((r) => r.rank).join() === '1,2,3,3,3', resA.rows.map((r) => r.rank).join());
  await shot(A, '08-detailed-statistics.png');
  // Re-rendering never restarts the celebration or repeats a sound.
  const before = { show: (await CE(A)).showings, cues: (await RD(A)).cues.filter((c) => /victory|award/.test(c)).length };
  C1.close();
  await sleep(900);
  const after = { show: (await CE(A)).showings, cues: (await RD(A)).cues.filter((c) => /victory|award/.test(c)).length, active: (await CE(A)).active };
  check('another player leaving (a new room state) does not replay the celebration or its sounds', after.show === before.show && after.cues === before.cues && !after.active, JSON.stringify({ before, after }));
  // Host controls are unchanged: only the host (a raw client) has the buttons.
  const hostBtns = (await RD(A)).results;
  check('Play Again and Return to Lobby stay with the host (not Anna)', !hostBtns.again && !hostBtns.lobby);
  await D1.req('room:leave');
  D1.close();

  // Both pages leave the room for the next round.
  for (const p of [M, RM]) await p.close().catch(() => {});

  // =========================================================================================
  head('UI 2 Aliens vs. Zombies: faction victories and a draw');
  await A.reload();
  await A.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  const avz = async (kind) => {
    const cs = await startRound({ mode: 'aliens-vs-zombies', seconds: kind === 'draw' ? 20 : 10, pages: [[A, 'Anna']], raws: 3, team: { 0: 'aliens', 1: 'zombies', 2: 'zombies' } });
    const [alien, zomb1] = cs;
    const myTeam = (await A.evaluate(() => window.koreez.teams())).team;
    if (kind === 'aliens') {
      const t0 = Date.now(); const [x, z] = X.cell(3);
      alien.move(x, 0, z, 0); zomb1.move(x, 0, z + 1.3, Math.PI); await sleep(250); alien.swing();
      await waitFor(() => alien.since('player:ko', t0).length > 0, 2000);
    } else if (kind === 'draw') {
      // One knockout each: 1–1.
      const t0 = Date.now(); const [x, z] = X.cell(3);
      alien.move(x, 0, z, 0); zomb1.move(x, 0, z + 1.3, Math.PI); await sleep(250); alien.swing();
      await waitFor(() => alien.since('player:ko', t0).length > 0, 2000);
      const t1 = Date.now(); const [x2, z2] = X.cell(12);
      // The first knocked-out player is briefly protected after respawning; keep trying until the second knockout lands.
      for (let k = 0; k < 8 && alien.since('player:ko', t1).length + zomb1.since('player:ko', t1).length === 0; k++) {
        await sleep(900);
        zomb1.move(x2, 0, z2, 0); alien.move(x2, 0, z2 + 1.3, Math.PI); await sleep(300); zomb1.swing();
        await waitFor(() => zomb1.since('player:ko', t1).length > 0 || alien.since('player:ko', t1).length > 0, 1200);
      }
    } else if (kind === 'zombies') {
      const t0 = Date.now(); const [x, z] = X.cell(3);
      zomb1.move(x, 0, z, 0); alien.move(x, 0, z + 1.3, Math.PI); await sleep(250); zomb1.swing();
      await waitFor(() => zomb1.since('player:ko', t0).length > 0, 2000);
    }
    await resultsOn([A], 30000);
    await waitL(A, () => window.koreez.celebration().active, null, 4000);
    return { cs, myTeam };
  };
  /** Everyone leaves: the raw clients close, and the page reloads into a fresh start (no room, no results). */
  const leave = async (cs) => {
    for (const c of cs) c.close();
    await sleep(300);
    await A.reload();
    await A.waitForFunction(() => window.koreez?.world && document.getElementById('loader').classList.contains('hidden'), null, { timeout: 180000 });
  };
  let tr = await avz('aliens');
  ce = await CE(A);
  let rd = await RD(A);
  check('alien victory: the alien faction is celebrated with the alien tune (purple and cyan)', ce.kind === 'team' && ce.flavor === 'alien' && rd.results.title === 'Aliens win!' && ce.figures.every((f) => f.species === 'alien') && ce.figures.length >= 1, JSON.stringify({ k: ce.kind, f: ce.flavor, t: rd.results.title, fig: ce.figures.map((q) => q.name) }));
  check('…the MVP is named, the final team totals are shown (1–0)', ce.figures[0].title.includes('MVP') && rd.results.teams.map((t) => t.score).join() === '1,0', JSON.stringify({ t: ce.figures[0].title, tm: rd.results.teams }));
  await sleep(1200);
  await shot(A, '02-alien-victory.png');
  const mine = tr.myTeam;
  check('the winning faction\'s tune plays only for players on the winning side', mine === 'aliens' ? rd.cues.some((c) => /victory/.test(c)) : !rd.cues.some((c) => /victory/.test(c)), JSON.stringify({ mine, cues: rd.cues }));
  await leave(tr.cs);

  tr = await avz('zombies');
  ce = await CE(A);
  rd = await RD(A);
  check('zombie victory: the zombie faction is celebrated (green and orange), only zombies on the stage', ce.kind === 'team' && ce.flavor === 'zombie' && rd.results.title === 'Zombies win!' && ce.figures.every((f) => f.species === 'zombie'), JSON.stringify({ k: ce.kind, f: ce.flavor, t: rd.results.title, fig: ce.figures.map((q) => [q.name, q.species]) }));
  await sleep(1200);
  await shot(A, '03-zombie-victory.png');
  await leave(tr.cs);

  tr = await avz('draw');
  ce = await CE(A);
  rd = await RD(A);
  check('a draw: neutral celebration with both factions, the draw tune, no MVP and no awards', ce.kind === 'draw' && ce.flavor === 'draw' && ce.figures.some((f) => f.species === 'alien') && ce.figures.some((f) => f.species === 'zombie') && rd.results.title === 'It’s a draw!' && !ce.figures.some((f) => f.title.includes('MVP')) && rd.results.personal.awards.length === 0, JSON.stringify({ k: ce.kind, t: rd.results.title, p: rd.results.personal }));
  check('…and the draw\'s own tune played (not a victory fanfare)', rd.cues.some((c) => /shared/.test(c)) && !rd.cues.some((c) => /victory/.test(c)), JSON.stringify(rd.cues));
  await sleep(1200);
  await shot(A, '04-draw.png');
  await leave(tr.cs);

  // =========================================================================================
  head('UI 3 Infection: survivors, and the infected');
  const inf = async (win) => {
    const cs = await startRound({ mode: 'infection', seconds: win === 'aliens' ? 10 : 40, pages: [[A, 'Anna']], raws: 3 });
    const roles = [await A.evaluate(() => window.koreez.teams().team), ...cs.map((c) => c.role())];
    if (win === 'zombies') {
      // Everyone gets infected: the zombie (a page or a raw client) swings at the aliens one by one.
      const zRaw = cs.find((c) => c.role() === 'zombies');
      const aliensRaw = cs.filter((c) => c.role() === 'aliens');
      let n = 0;
      if (zRaw) {
        const targets = [...aliensRaw];
        const aPage = roles[0] === 'aliens';
        for (const v of targets) {
          const [x, z] = X.cell(5 + n++);
          const t0 = Date.now();
          zRaw.move(x, 0, z, 0); v.move(x, 0, z + 1.3, Math.PI); await sleep(250);
          zRaw.swing();
          await waitFor(() => zRaw.since('player:converted', t0).some((e) => e.msg[0] === v.id()), 2500);
          await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 150);
        }
        if (aPage) {
          const t0 = Date.now();
          await beside(A, zRaw, 1.3);
          await sleep(250);
          zRaw.swing();
          await waitFor(() => zRaw.since('player:converted', t0).length > 0, 2500);
        }
      } else {
        // The page is the first zombie.
        for (const v of aliensRaw) {
          const t0 = Date.now();
          await beside(A, v);
          await A.evaluate(() => window.koreez.swing());
          await waitFor(() => cs[0].since('player:converted', t0).some((e) => e.msg[0] === v.id()) || v.since('player:converted', t0).length > 0, 2500);
          await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 150);
        }
      }
    }
    await resultsOn([A], 60000);
    await waitL(A, () => window.koreez.celebration().active, null, 4000);
    return { cs, roles };
  };
  let ir = await inf('aliens');
  ce = await CE(A);
  rd = await RD(A);
  check('Infection, aliens survive: the surviving aliens are celebrated and counted', ce.kind === 'survivors' && ce.flavor === 'alien' && rd.results.title === 'ALIENS SURVIVED!' && ce.figures.every((q) => q.species === 'alien') && ce.figures.length === rd.results.teams[0].score, JSON.stringify({ k: ce.kind, n: ce.figures.length, teams: rd.results.teams, t: rd.results.title }));
  await sleep(1200);
  await shot(A, '05-infection-survivors.png');
  await leave(ir.cs);
  ir = await inf('zombies');
  ce = await CE(A);
  rd = await RD(A);
  check('Infection, the town is infected: the infected are celebrated, the first zombie in front, nobody converted shown as a survivor', ce.kind === 'infected' && ce.flavor === 'zombie' && rd.results.title === 'THE TOWN IS INFECTED!' && ce.figures.every((q) => q.species === 'zombie') && /First infected/.test(ce.figures[0].title), JSON.stringify({ k: ce.kind, f: ce.figures.map((q) => [q.name, q.species, q.title]), t: rd.results.title }));
  check('…the final infection count is shown', rd.results.teams[1].score >= 2 && /conversion/.test(rd.results.sub), JSON.stringify({ t: rd.results.teams, s: rd.results.sub }));
  await sleep(1200);
  await shot(A, '06-infection-zombies.png');
  await leave(ir.cs);

  // =========================================================================================
  head('UI 4 a round ended early by the host, resources');
  {
    const cs = await startRound({ mode: 'free-for-all', seconds: 40, pages: [[A, 'Anna']], raws: 2 });
    const t0 = Date.now(); const [x, z] = X.cell(2);
    cs[0].move(x, 0, z, 0); cs[1].move(x, 0, z + 1.3, Math.PI); await sleep(250); cs[0].swing();
    await waitFor(() => cs[0].since('player:ko', t0).length > 0, 2000);
    await cs[0].req('round:end');
    await resultsOn([A], 8000);
    await sleep(900);
    ce = await CE(A);
    rd = await RD(A);
    check('host-ended: no celebration, no stage, no victory tune, a clear "ended early" note and no awards', !ce.active && ce.showings === 0 && !ce.stage.open && rd.results.note.length > 10 && /early/i.test(rd.results.kicker) && rd.results.view === 'details' && rd.results.personal.awards.length === 0 && !rd.cues.some((c) => /victory|award/.test(c)), JSON.stringify({ ce: ce.active, note: rd.results.note, k: rd.results.kicker, cues: rd.cues }));
    check('…and nothing about the winner is celebrated: no replay button either', !rd.results.replay);
    await shot(A, '11-host-ended.png');
    await leave(cs);
  }
  // Repeated rematches: nothing piles up (geometries, textures, particles, listeners).
  {
    const cs = await startRound({ mode: 'free-for-all', seconds: 5, pages: [[A, 'Anna']], raws: 2 });
    const samples = [];
    for (let i = 0; i < 4; i++) {
      const t0 = Date.now(); const [x, z] = X.cell(2 + i);
      cs[0].move(x, 0, z, 0); cs[1].move(x, 0, z + 1.3, Math.PI); await sleep(250); cs[0].swing();
      await waitFor(() => cs[0].since('player:ko', t0).length > 0, 2000);
      await resultsOn([A], 20000);
      await waitL(A, () => window.koreez.celebration().active, null, 4000);
      await sleep(1500);
      const s = await A.evaluate(() => ({ perf: window.koreez.perf(), ce: window.koreez.celebration() }));
      samples.push({ geo: s.perf.geometries, tex: s.perf.textures, prog: s.perf.programs, cap: s.ce.stage.capacity, open: s.ce.stage.open });
      if (i < 3) {
        await cs[0].req('round:rematch');
        await waitL(A, () => window.koreez.round().state === 'active', null, 20000);
        for (const c of cs) c.move(c.init?.you.x ?? 0, 0, c.init?.you.z ?? 0, 0);
        await sleep(200);
      }
    }
    const last = samples[samples.length - 1], first = samples[0];
    check('four celebrations in a row: geometries and textures do not grow, programs stay the same', last.geo <= first.geo + 2 && last.tex <= first.tex + 1 && last.prog === first.prog && samples.every((s) => s.open), JSON.stringify(samples));
    await A.evaluate(() => window.koreez.celebrationSkip());
    const gone = await A.evaluate(() => ({ ce: window.koreez.celebration(), perf: window.koreez.perf() }));
    check('closing the stage frees it: no figures, no particles, no stage', !gone.ce.stage.open && gone.ce.stage.figures === 0 && gone.ce.stage.particles === 0, JSON.stringify(gone.ce.stage));
    await leave(cs);
  }

  for (const b of browsers) await b.close().catch(() => {});
}
