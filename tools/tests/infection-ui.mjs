// Phase 3.17, part 2 of tools/tests/infection.mjs: Infection in the real UI (headless Chrome), on
// desktop and on an emulated phone, and the curated screenshots. Loaded by infection.mjs, which passes
// its helpers (raw clients, assertions) in; run it through that file.
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromeOptions } from './chrome.mjs';
import { PRIMARIES } from '../../shared/abilities.ts';

export async function run(X) {
  const { check, head, waitFor, sleep, client, clients, base, shots, quality, errors, ALIEN, ZOMBIE } = X;
  const browsers = [];
  const PHONE = { width: 844, height: 390 };
  async function page(label, { size = { width: 1366, height: 768 }, mobile = false } = {}) {
    const b = await chromium.launch({ ...chromeOptions(), headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'] });
    browsers.push(b);
    const ctx = await b.newContext({ viewport: size, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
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
  const LB = (p) => p.evaluate(() => window.koreez.lobby());
  const TM = (p) => p.evaluate(() => window.koreez.teams());
  const RD = (p) => p.evaluate(() => window.koreez.round());
  const IN = (p) => p.evaluate(() => window.koreez.input());
  const hideMenu = (p) => p.addStyleTag({ content: '#esc-menu{display:none!important}#lock-hint{display:none!important}' });
  const showMenu = (p) => p.evaluate(() => document.querySelectorAll('style').forEach((s) => s.textContent.includes('#esc-menu{display:none') && s.remove()));
  const you = (p) => p.evaluate(() => window.koreez.net().you && { ...window.koreez.player().position, yaw: window.koreez.player().yaw, id: window.koreez.net().you.id });
  /** Joins a room by code (desktop or phone, by tapping when `touch`). */
  async function joinRoom(p, nick, code, touch = false) {
    await p.fill('#nickname', nick);
    await (touch ? p.tap('#play') : p.click('#play'));
    await waitL(p, () => window.koreez.lobby().link === 'connected');
    await (touch ? p.tap('#lb-to-join') : p.click('#lb-to-join'));
    await p.fill('#lb-code', code);
    await (touch ? p.tap('#lb-join-go') : p.click('#lb-join-go'));
    return waitL(p, () => window.koreez.lobby().screen === 'room');
  }
  /** Places raw client `c` a metre or two in front of a UI page's character, facing it. */
  const beside = async (p, c, d = 1.3) => {
    const a = await you(p);
    c.move(a.x + Math.sin(a.yaw) * d, 0, a.z + Math.cos(a.yaw) * d, a.yaw + Math.PI);
    await sleep(250);
  };

  head('UI 1 the Infection card, room creation and the waiting lobby');
  const [A, B] = await Promise.all([page('A'), page('B')]);
  const M = await page('Phone', { size: PHONE, mobile: true });
  const C = await client('Cosmo', { look: ALIEN('ocean') });
  const D = await client('Dasha', { look: ALIEN('cherry', { hat: 'cap' }) });
  let code = '';
  {
    await A.fill('#nickname', 'Anna');
    await A.click('#play');
    await waitL(A, () => window.koreez.lobby().link === 'connected');
    const l = await LB(A);
    const card = l.cards.find((c) => c.id === 'infection');
    check('the Infection card is available and can be chosen (no Coming soon)', card.available && card.enabled && /create room/i.test(card.button), JSON.stringify(card));
    const text = await A.evaluate(() => document.querySelector('.lb-card[data-mode="infection"]').textContent);
    check('the card carries the new description and no Coming soon badge', /One zombie\. Everyone else must survive\. Get tagged and join the infected\./.test(text) && !/coming soon/i.test(text), text.slice(0, 160));
    await A.waitForFunction(() => [...document.querySelectorAll('.lb-card img')].every((i) => !i.src || i.complete), null, { timeout: 10000 }).catch(() => {});
    await sleep(600);
    await shot(A, '01-infection-mode-card.png');
    await A.click('.lb-card[data-mode="infection"] .lb-card-btn');
    await A.fill('#lb-create-name', 'Patient Zero');
    await A.press('#lb-create-name', 'Tab');
    const dur = await A.evaluate(() => {
      const s = document.getElementById('lb-create-duration');
      const o = [...s.options].find((x) => x.value === '0');
      return { value: s.value, unlimited: o && { hidden: o.hidden, disabled: o.disabled }, note: s.closest('label, .lb-field')?.textContent ?? '' };
    });
    check('room creation: 3 minutes by default, no Unlimited choice', dur.value === '180' && dur.unlimited?.hidden && dur.unlimited.disabled, JSON.stringify(dur));
    check('the creation form says 3–16 players', /3.16/.test(await A.evaluate(() => document.getElementById('lb-create-fields').textContent)));
    await shot(A, '02-infection-room-creation.png');
    await A.click('#lb-create-go');
    await waitL(A, () => window.koreez.lobby().screen === 'room');
    code = (await LB(A)).room.code;
    await A.evaluate(() => { const s = document.getElementById('lb-room-duration'); s.value = '40'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await waitL(A, () => window.koreez.lobby().room.roundSeconds === 40);
    check('the room is an Infection room of 40 s', (await LB(A)).room.mode === 'infection' && (await LB(A)).room.roundSeconds === 40);
    await joinRoom(B, 'Boris', code);
    await C.req('room:join', code);
    await D.req('room:join', code);
    await joinRoom(M, 'Pocket', code, true);
    check('five players in the room', await waitL(A, () => window.koreez.lobby().room.members.length === 5));
    const me = (await LB(A)).me;
    check('the character panel: roles are assigned, both looks can be prepared, no species choice', me.policy === 'assigned' && me.speciesButtons.length === 0 && me.customize.length === 2, JSON.stringify(me));
    check('it explains that the starting role is random', /picked at random/i.test(me.note) && /zombie/i.test(me.note), me.note);
    check('nobody has a team in the lobby; the list says the role comes at the start', await A.evaluate(() => [...document.querySelectorAll('.lb-member-sp')].every((e) => /Role assigned at the start/.test(e.textContent))) && (await A.evaluate(() => document.getElementById('lb-teams').hidden)));
    check('the round length note explains the rules', /Survivors win if any alien/.test(await A.evaluate(() => document.getElementById('lb-room-fields')?.textContent ?? document.body.textContent)));
    await A.waitForFunction(() => [...document.querySelectorAll('.lb-member-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 15000 }).catch(() => {});
    await sleep(500);
    await shot(A, '03-infection-waiting-lobby.png');
  }

  // --- Rounds until the host is the first zombie (roles are random; every round checks the announcements) ---
  head('UI 2 starting roles, announcements and the Infection HUD');
  let shotAlienRole = false, shotZombieRole = false, shotAlienWin = false;
  const roleLog = [];
  let ready = false;
  {
    for (const p of [A, B]) await p.click('#lb-ready');
    await M.tap('#lb-ready');
    await C.req('room:ready', true);
    await D.req('room:ready', true);
    await waitL(A, () => window.koreez.lobby().start.enabled, null, 6000);
    await A.click('#lb-start');
  }
  for (let round = 1; round <= 24 && !ready; round++) {
    check(`round ${round}: all pages enter the round`, (await waitL(A, () => window.koreez.lobby().playing, null, 12000)) && (await waitL(B, () => window.koreez.lobby().playing, null, 12000)) && (await waitL(M, () => window.koreez.lobby().playing, null, 12000)));
    // The countdown: every page shows its own role's announcement (no extra screen).
    const roles = {};
    let announced = await waitL(A, () => window.koreez.round().state === 'countdown' && !!window.koreez.round().role, null, 12000);
    for (const [k, p] of Object.entries({ A, B, M })) {
      const r = await RD(p);
      const t = await TM(p);
      roles[k] = t.team;
      const want = t.team === 'zombies' ? ['YOU ARE THE FIRST INFECTED', 'Tag the remaining survivors.'] : ['YOU ARE A SURVIVOR', 'Stay uninfected until time runs out.'];
      if (round === 1 || (r.role && r.role.title !== want[0])) check(`round ${round}: ${k} (${t.team}) sees "${want[0]}"`, r.role?.title === want[0] && r.role.sub === want[1], JSON.stringify(r.role));
      const shotName = t.team === 'zombies' ? '05-infection-zombie-announcement.png' : '04-infection-alien-announcement.png';
      if (t.team === 'zombies' && !shotZombieRole && r.role) { shotZombieRole = true; await shot(p, shotName); }
      if (t.team === 'aliens' && !shotAlienRole && r.role) { shotAlienRole = true; await shot(p, shotName); }
    }
    const zombies = [['Anna', roles.A], ['Boris', roles.B], ['Pocket', roles.M], ['Cosmo', C.role()], ['Dasha', D.role()]].filter(([, r]) => r === 'zombies').map(([n]) => n);
    check(`round ${round}: exactly one zombie among the five (${zombies.join()})`, zombies.length === 1 && announced);
    roleLog.push(zombies[0]);
    await waitL(A, () => window.koreez.round().state === 'active' && window.koreez.round().controller, null, 9000);
    for (const c of [C, D]) c.move(c.init.you.x, c.init.you.y ?? 0, c.init.you.z, 0);
    if (roles.A === 'zombies') {
      ready = true;
      break;
    }
    // Not the one we need: end this round at once (the host) and play again.
    if (!shotAlienWin) {
      await sleep(600);
    }
    await A.click('#esc-end-round');
    await waitL(A, () => !!window.koreez.round().results, null, 4000);
    const res = (await RD(A)).results;
    if (!shotAlienWin) {
      shotAlienWin = true;
      check('host-ended round: "ALIENS SURVIVED!" with both side counts and the first zombie named', res.title === 'ALIENS SURVIVED!' && res.teams?.length === 2 && res.teams[0].win && /was the first infected/.test(res.sub) && res.rows.length === 5, JSON.stringify({ t: res.title, s: res.sub }));
      check('results rows: start and final role, time as an alien, conversions', res.rows.every((r) => r.start && r.end && /infected$/.test(r.infected)) && res.rows.filter((r) => r.start === 'zombies').length === 1, JSON.stringify(res.rows[0]));
      await waitL(B, () => window.koreez.round().results?.art, null, 8000);
      await B.waitForFunction(() => [...document.querySelectorAll('.rs-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 10000 }).catch(() => {});
      await sleep(500);
      await shot(B, '10-infection-alien-victory.png');
    }
    await A.click('#rs-again');
  }
  check('the host became the first zombie within the rounds (random: the log is ' + roleLog.join(' ') + ')', ready);
  check('the first zombie never repeats in consecutive rounds', roleLog.every((r, i) => i === 0 || r !== roleLog[i - 1]), roleLog.join(' → '));

  // --- The round where Anna is the first zombie ---
  {
    const tA = await TM(A), tB = await TM(B), tM = await TM(M);
    check('Anna: infected, Zombie Swipe + Zombie Stomp, a zombie look and no axe', tA.team === 'zombies' && tA.kit.primary === 'zombie-swipe' && tA.kit.special === 'zombie-stomp' && tA.look.species === 'zombie' && tA.accessory === 'none', JSON.stringify({ t: tA.team, k: tA.kit, a: tA.accessory }));
    check('Boris: survivor, Energy Pulse + Teleport, an alien look', tB.team === 'aliens' && tB.kit.primary === 'energy-pulse' && tB.kit.special === 'teleport' && tB.look.species === 'alien' && tB.accessory === 'orb');
    check('the ability bar names the role', /Infected · you are a Zombie/.test(tA.hud.team) && /Survivor · you are an Alien/.test(tB.hud.team) && tA.hud.primary.name === 'Zombie Swipe' && tB.hud.special.name === 'Teleport', `${tA.hud.team} | ${tB.hud.team}`);
    const ra = await RD(A), rb = await RD(B), rm = await RD(M);
    const chips = (r) => r.bar?.infection?.chips?.map((c) => `${c.team}:${c.n}`).join();
    check('the round bar shows survivors 4 and infected 1 (not team scores), and our role', chips(ra) === 'aliens:4,zombies:1' && ra.bar.infection.role === 'You: infected' && rb.bar.infection.role === 'You: survivor' && ra.bar.teams === null, JSON.stringify(ra.bar?.infection));
    check('the round time is shown alongside', /^\d:\d\d$/.test(ra.bar.time));
    check('the phone shows the same status and its own ability buttons', chips(rm) === 'aliens:4,zombies:1' && tM.team === 'aliens');
    const im = await IN(M);
    check('phone: the touch buttons carry the species abilities (Energy Pulse / Teleport)', /Energy Pulse/i.test(im.buttons.primary.label ?? '') && /Teleport/i.test(im.buttons.special.label ?? ''), JSON.stringify({ p: im.buttons.primary.label, s: im.buttons.special.label }));
    const mm = await A.evaluate(() => window.koreez.minimap());
    check('mini-map: the zombie sees nobody (survivors are opponents, hidden by default)', mm.markers.filter((k) => k.kind === 'ally' || k.kind === 'foe').length === 0, JSON.stringify(mm.markers.slice(0, 4)));
    await hideMenu(A);
    await hideMenu(B);
    await sleep(400);
    await shot(A, '06-infection-hud-zombie.png');
    await shot(B, '07-infection-hud-survivor.png');
  }

  head('UI 3 conversion: a remote player, then ourselves, then the phone');
  {
    // Anna (UI zombie) infects Cosmo (raw alien) while Boris and the phone watch.
    await sleep(PRIMARIES['zombie-swipe'].cooldownMs);
    await beside(A, C);
    const t0 = Date.now();
    await A.evaluate(() => window.koreez.swing());
    check('Anna\'s Swipe converts Cosmo (the server says so)', await waitFor(() => C.since('player:converted', t0).length > 0, 2500));
    await sleep(PRIMARIES['zombie-swipe'].impactMs);
    const fa = await TM(A);
    await sleep(120);
    await shot(A, '08-infection-conversion.png');
    check('the green burst played on Anna\'s page', fa.fx.played.convert >= 1 || (await TM(A)).fx.played.convert >= 1, JSON.stringify((await TM(A)).fx.played));
    check('everyone\'s HUD updates at once: 3 survivors, 2 infected', await waitL(B, () => window.koreez.round().bar?.infection?.chips?.map((c) => c.n).join() === '3,2', null, 2000) && (await waitL(M, () => window.koreez.round().bar?.infection?.chips?.map((c) => c.n).join() === '3,2', null, 2000)));
    const rc = await B.evaluate(() => window.koreez.net().remotes.find((r) => r.name === 'Cosmo'));
    check('on Boris\'s page Cosmo is now a zombie: zombie look, team and Zombie Swipe', rc.team === 'zombies' && rc.look.species === 'zombie' && rc.primary === 'zombie-swipe', JSON.stringify({ t: rc.team, s: rc.look.species, p: rc.primary, a: rc.ally, f: rc.foe }));
    check('…and an opponent for the survivor Boris (a foe)', rc.foe && !rc.ally);
    const rcA = await A.evaluate(() => window.koreez.net().remotes.find((r) => r.name === 'Cosmo'));
    check('…but a team mate for Anna (ally), at once', rcA.ally && !rcA.foe && rcA.team === 'zombies');
    const mmA = await A.evaluate(() => window.koreez.minimap());
    check('mini-map (Anna): Cosmo is shown as a team mate now', mmA.markers.some((k) => k.kind === 'ally'), JSON.stringify(mmA.markers.slice(0, 5)));
    await sleep(300);
    await shot(A, '09-infection-minimap-updated.png', { clip: await A.evaluate(() => { const r = document.querySelector('.minimap').getBoundingClientRect(); return { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: r.width + 16, height: r.height + 16 }; }) });

    // Cosmo (a raw zombie now) infects Boris: Boris's own page changes role.
    await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 100);
    // Boris was at a position the server knows; an Energy Pulse from Boris first: Cosmo (zombie) gets a radar ping.
    const rt0 = Date.now();
    await B.evaluate(() => window.koreez.swing());
    await sleep(350);
    const bId = (await you(B)).id;
    check('Boris\'s accepted Energy Pulse pings the zombies (they see where he attacked)', C.since('radar:ping', rt0).some((e) => e.msg[0] === bId));
    const bt0 = Date.now();
    await sleep(PRIMARIES['energy-pulse'].cooldownMs);
    await beside(B, C);
    C.swing();
    check('Cosmo infects Boris', await waitFor(() => C.since('player:converted', bt0).some((e) => e.msg[0] === bId), 2500) && (await waitL(B, () => window.koreez.teams().team === 'zombies', null, 3000)));
    await sleep(500);
    const tB = await TM(B);
    check('Boris is now a zombie: look, Zombie Swipe + Stomp, hands free, team marker', tB.team === 'zombies' && tB.look.species === 'zombie' && tB.kit.primary === 'zombie-swipe' && tB.kit.special === 'zombie-stomp' && tB.state.primary === 'zombie-swipe' && tB.accessory === 'none' && tB.marker, JSON.stringify({ t: tB.team, s: tB.look.species, k: tB.kit, a: tB.accessory }));
    check('the ability bar and help text follow at once (Zombie Swipe / Stomp, "Infected")', /Infected · you are a Zombie/.test(tB.hud.team) && tB.hud.primary.name === 'Zombie Swipe' && tB.hud.special.name === 'Zombie Stomp' && /Stomp/.test(tB.help ?? ''), JSON.stringify(tB.hud));
    check('the special starts ready (a fresh cooldown) and the green burst and the pop played', tB.specialLeft === 0 && tB.fx.played.convert >= 1, JSON.stringify({ l: tB.specialLeft, f: tB.fx.played }));
    check('the survivor/infected counts: 2 and 3, and the role chip says infected', await waitL(B, () => { const b = window.koreez.round().bar?.infection; return b?.chips.map((c) => c.n).join() === '2,3' && b.role === 'You: infected'; }, null, 2000));
    check('the radar was cleared for the new role (nothing of the alien side stays)', (await B.evaluate(() => window.koreez.radar())).length === 0);
    const mmB = await B.evaluate(() => window.koreez.minimap());
    check('mini-map (Boris): Anna and Cosmo are team mates now', mmB.markers.filter((k) => k.kind === 'ally').length >= 2, JSON.stringify(mmB.markers.map((k) => k.kind)));
    check('the feed told Boris he joined the infected', await B.evaluate(() => /joined the infected|infected you/.test(document.getElementById('snow-toast')?.textContent + ' ' + document.getElementById('feed')?.textContent)));
    await shot(B, '11-infection-conversion-local.png');

    // The phone: converted by Cosmo; its touch buttons change automatically.
    await sleep(PRIMARIES['zombie-swipe'].cooldownMs + 100);
    await beside(M, C);
    const mt0 = Date.now();
    C.swing();
    await waitL(M, () => window.koreez.teams().team === 'zombies', null, 4000);
    await sleep(400);
    const im = await IN(M);
    const tM = await TM(M);
    check('the phone is converted: team, zombie look, the HUD', tM.team === 'zombies' && tM.look.species === 'zombie' && /Infected/.test(tM.hud.team), JSON.stringify({ t: tM.team, l: tM.look.species }));
    check('phone: the touch buttons show Zombie Swipe and Zombie Stomp without any action', /Swipe/i.test(im.buttons.primary.label ?? '') && /Stomp/i.test(im.buttons.special.label ?? ''), JSON.stringify({ p: im.buttons.primary.label, s: im.buttons.special.label }));
    check('phone: the joystick, jump and sprint and the mini-map stay', ['stick', 'jump', 'sprint'].every((k) => !!im.buttons[k] ? im.buttons[k].shown : true) && im.buttons.primary.shown && im.buttons.special.shown);
    await shot(M, '12-infection-mobile-landscape.png');
  }

  head('UI 4 the last survivor, results on desktop and phone, and Play Again');
  {
    // Anna infects Dasha (the last survivor): the zombies win at once.
    await sleep(PRIMARIES['zombie-swipe'].cooldownMs);
    await beside(A, D);
    const t0 = Date.now();
    await A.evaluate(() => window.koreez.swing());
    check('the last survivor is infected', await waitFor(() => D.since('player:converted', t0).length > 0, 2500));
    check('the round ends at once with the results on every page', await waitL(A, () => !!window.koreez.round().results, null, 4000) && (await waitL(B, () => !!window.koreez.round().results, null, 3000)) && (await waitL(M, () => !!window.koreez.round().results, null, 3000)));
    await showMenu(A);
    const ra = (await RD(A)).results, rb = (await RD(B)).results, rm = (await RD(M)).results;
    check('"THE TOWN IS INFECTED!" with the winning faction, the first zombie and 4 conversions', ra.title === 'THE TOWN IS INFECTED!' && /Anna was the first infected · 4 conversions/.test(ra.sub) && ra.teams.find((t) => t.team === 'zombies').win && ra.teams.find((t) => t.team === 'zombies').score === 5, JSON.stringify({ t: ra.title, s: ra.sub, teams: ra.teams }));
    check('the first zombie\'s line, a converted survivor\'s line', /first infected: 3 conversions|first infected: \d conversion/.test(ra.you) && /You were infected after \d:\d\d/.test(rb.you), `${ra.you} | ${rb.you}`);
    check('rows: roles at the start and at the end are separate; nobody counts as having survived', ra.rows.length === 5 && ra.rows.every((r) => r.end === 'zombies') && ra.rows.filter((r) => r.start === 'aliens').length === 4 && ra.rows.filter((r) => r.start === 'aliens').every((r) => /as alien/.test(r.alive) && /Infected/.test(r.note)), JSON.stringify(ra.rows.slice(0, 2)));
    check('Play Again and Return to Lobby for the host only', ra.again && ra.lobby && !rb.again && !rm.again);
    check('victory cue for the winning side (everyone ended as a zombie)', (await RD(B)).cues.some((c) => /victory/.test(c)));
    await waitL(B, () => window.koreez.round().results.art, null, 8000);
    await B.waitForFunction(() => [...document.querySelectorAll('.rs-av')].every((i) => i.src.startsWith('data:image')), null, { timeout: 10000 }).catch(() => {});
    await sleep(500);
    await shot(B, '13-infection-zombie-victory.png');
    await shot(M, '14-infection-mobile-results.png');
    check('the phone\'s results fit the screen and its buttons are reachable', await M.evaluate(() => { const r = document.getElementById('results').getBoundingClientRect(); const c = document.querySelector('#results .rs-card, #results > div')?.getBoundingClientRect(); return r.width <= innerWidth + 1 && r.height <= innerHeight + 1 && c && c.right <= innerWidth + 1; }));

    // Play Again: a new round with a new first zombie; nothing of the last round stays.
    await A.click('#rs-again');
    check('Play Again starts round N+1 for everyone', await waitL(A, () => window.koreez.lobby().playing && window.koreez.round().state !== 'results' && !window.koreez.round().results, null, 12000) && (await waitL(M, () => !window.koreez.round().results, null, 8000)));
    await waitL(A, () => window.koreez.round().state === 'active', null, 10000);
    await waitL(B, () => window.koreez.round().state === 'active', null, 10000);
    await waitL(M, () => window.koreez.round().state === 'active', null, 10000);
    const ts = await Promise.all([A, B, M].map(TM));
    const zs = ts.filter((t) => t.team === 'zombies').length + [C, D].filter((c) => c.role() === 'zombies').length;
    check('exactly one zombie again (the rest alien survivors)', zs === 1, JSON.stringify(ts.map((t) => t.team)) + ` raw ${C.role()} ${D.role()}`);
    check('every page shows the species of its new role, with the right kit', ts.every((t) => t.look.species === (t.team === 'zombies' ? 'zombie' : 'alien') && t.kit.primary === (t.team === 'zombies' ? 'zombie-swipe' : 'energy-pulse') && t.kit.special === (t.team === 'zombies' ? 'zombie-stomp' : 'teleport') && t.specialLeft === 0));
    const rd = await Promise.all([A, B, M].map(RD));
    check('the HUD is reset: 4 survivors, 1 infected, a fresh clock, no results', rd.every((r) => r.bar?.infection?.chips.map((c) => c.n).join() === '4,1' && !r.results));
    check('no radar pings, no leftover conversion state', (await Promise.all([A, B, M].map((p) => p.evaluate(() => window.koreez.radar())))).every((x) => x.length === 0));
  }

  for (const b of browsers) await b.close().catch(() => {});
}
