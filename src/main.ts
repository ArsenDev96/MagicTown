import './style.css';
import { PerspectiveCamera, Raycaster, Scene, Timer, Vector2, Vector3 } from 'three';
import { ThirdPersonCamera } from './camera/ThirdPersonCamera';
import { KoreezCharacter } from './character/KoreezCharacter';
import { bodySwatch } from './character/cosmetics/bodyColors';
import { buildAllAccessories } from './character/cosmetics/registry';
import { applyPreset, PRESETS, type Look } from '../shared/cosmetics.ts';
import { PlayerController } from './character/PlayerController';
import { createPlayerState, serializePlayerState } from './character/PlayerState';
import { KeyboardInput } from './controls/KeyboardInput';
import { MouseInput } from './controls/MouseInput';
import { AdaptiveQuality, type AdaptiveConfig } from './core/AdaptiveQuality';
import { PerfMonitor } from './core/PerfMonitor';
import {
  initialQuality,
  isQualityMode,
  QUALITY_PRESETS,
  saveQuality,
  type QualityLevel,
  type QualityMode,
} from './core/quality';
import { RenderContext } from './core/RenderContext';
import { ABILITY_KINDS, COLLECTIBLES, POWERUPS } from '../shared/powerups.ts';
import { AbilityEffects } from './fx/AbilityEffects';
import { Collectibles } from './fx/Collectibles';
import { createFlameEmitter, MagicFlames } from './fx/MagicFlames';
import { createFlameBlaster, flameBlasterGlow } from './character/FlameBlaster';
import { POWERUP_NAMES } from './fx/powerupArt';
import { StarBursts } from './fx/StarBursts';
import { Multiplayer } from './net/Multiplayer';
import { RemotePlayers } from './net/RemotePlayers';
import { Hud, isolate } from './ui/Hud';
import { loadLook, loadNickname, Welcome } from './ui/Welcome';
import { Environment } from './world/Environment';
import { ChristmasTown } from './world/seasons/ChristmasTown';
import {
  initialEnvironment,
  initialEvening,
  isEnvironmentId,
  saveEnvironment,
  saveEvening,
  type EnvironmentId,
} from './world/seasons/environmentMode';
import { EveningTown } from './world/atmosphere/EveningTown';
import { FX } from './world/atmosphere/glowFx';
import { Snowfall } from './world/atmosphere/Snowfall';
import { SettingToggle } from './ui/SettingToggle';
import { loadTownWithFallback, MissingAssetError, setTextureAnisotropy, type Town } from './world/Town';

const BASE = import.meta.env.BASE_URL;
const MAP_OPTIMIZED = `${BASE}models/town-optimized.glb`;
const MAP_ORIGINAL = `${BASE}models/town.glb`;

/** `?map=original|optimized` forces one map (for comparisons); default tries optimized first. */
function mapUrls(): string[] {
  const m = new URLSearchParams(location.search).get('map');
  if (m === 'original') return [MAP_ORIGINAL];
  if (m === 'optimized') return [MAP_OPTIMIZED];
  return [MAP_OPTIMIZED, MAP_ORIGINAL];
}

async function start(): Promise<void> {
  const app = document.getElementById('app')!;
  const hud = new Hud();

  let mode: QualityMode = initialQuality();
  hud.setQuality(mode);
  let features: QualityLevel = mode === 'auto' ? 'medium' : mode;

  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.1, QUALITY_PRESETS[features].farPlane);
  let ctx: RenderContext;
  try {
    ctx = new RenderContext(app, camera, QUALITY_PRESETS[features]);
  } catch (err) {
    console.error(err);
    hud.showError(
      'WebGL is not available',
      'The browser could not create a 3D (WebGL) context.\nTry enabling hardware acceleration, updating the graphics driver, or restarting the browser.',
    );
    return;
  }
  const gpu = ctx.gpuName.replace(/^ANGLE \((.*)\)$/, '$1');
  const software = ctx.isSoftwareRenderer;
  console.info('[Koreez Town] GPU:', gpu, software ? '(software rendering)' : '');
  // Weak path decided before loading: switching MSAA off now is free (no textures uploaded yet).
  if (mode === 'auto' && software) {
    features = 'low';
    ctx.applyQuality(QUALITY_PRESETS.low);
  }
  const env = new Environment(scene);
  // Flame Blaster particles (Phase 3.6): one pooled system for every character, sized by quality.
  const flames = new MagicFlames();
  scene.add(flames.object);

  let town: Town;
  let mapUrl: string;
  try {
    ({ town, url: mapUrl } = await loadTownWithFallback(mapUrls(), (p) => hud.setProgress(p), ctx.renderer, {
      uncompressedTextures: software,
    }));
  } catch (err) {
    console.error(err);
    if (err instanceof MissingAssetError) {
      hud.showError(
        'Town model missing',
        `${err.message}\nDownload “Low_poly Small_town” (GLB) from Sketchfab and save it as\npublic/models/town.glb, then reload.`,
      );
    } else {
      hud.showError('Could not load the town', String((err as Error)?.message ?? err));
    }
    return;
  }
  hud.setStatus('Preparing…');
  scene.add(town.root);
  console.info('[Koreez Town] map', mapUrl, town.stats);

  // Seasonal environment (Phase 3.9): Christmas Town is a local, reversible visual layer over the
  // same town (same geometry, collisions and multiplayer state). Switched live, never reloads.
  // Phase 3.9.3–3.9.4: snowfall with Winter Mode, and an independent Evening Mode (blue-hour
  // lighting, lit windows and street lamps). Four combinations, all local to this computer.
  const christmas = new ChristmasTown(town);
  scene.add(christmas.object);
  const snow = new Snowfall();
  scene.add(snow.object);
  const evening = new EveningTown(town);
  scene.add(evening.object);
  const winterToggle = new SettingToggle('winter-toggle', ['esc-winter', 'cz-winter']);
  const eveningToggle = new SettingToggle('evening-toggle', ['esc-evening', 'cz-evening']);
  let environment: EnvironmentId = initialEnvironment();
  let eveningOn = initialEvening();
  const setEnvironment = (next: EnvironmentId, save: boolean, instant = false) => {
    environment = next;
    christmas.setEnabled(next === 'christmas');
    snow.setEnabled(next === 'christmas');
    env.setLook(next, eveningOn, instant);
    ctx.renderer.shadowMap.needsUpdate = true; // cached shadows: roof snow and decorations change
    winterToggle.set(next === 'christmas');
    if (save) saveEnvironment(next);
  };
  const setEvening = (on: boolean, save: boolean, instant = false) => {
    eveningOn = on;
    env.setLook(environment, on, instant);
    if (instant) {
      FX.uEvening.value = env.evening;
      evening.setAmount(env.evening);
      christmas.setEvening(env.evening);
    }
    eveningToggle.set(on);
    if (save) saveEvening(on);
  };
  setEnvironment(environment, false, true);
  setEvening(eveningOn, false, true);
  winterToggle.onChange = (on) => setEnvironment(on ? 'christmas' : 'classic', true);
  eveningToggle.onChange = (on) => setEvening(on, true);

  // Player.
  const state = createPlayerState('local', town.spawn.x, town.spawn.y, town.spawn.z, town.spawnYaw);
  const character = new KoreezCharacter();
  // Appearance (Phase 3.8): saved on this computer; Original Koreez for new players.
  let look: Look = loadLook();
  character.setAppearance(look);
  scene.add(character.object);
  const controller = new PlayerController(state, town.collision, town.heightfield, town.ceiling);
  /** Puts the local player on the ground at (x, z): respawns, teleports. */
  const placeOnGround = (x: number, z: number) => {
    state.position.x = x;
    state.position.z = z;
    state.position.y = state.ground = town.heightfield.sample(x, z);
    state.vy = 0;
    state.crouch = 0;
    state.airborne = false;
  };
  // The camera follows half of a jump's height: the jump reads clearly without the view bouncing.
  const cameraTarget = { x: 0, y: 0, z: 0 };
  const cameraFollow = () => {
    cameraTarget.x = state.position.x;
    cameraTarget.z = state.position.z;
    cameraTarget.y = state.ground + (state.position.y - state.ground) * 0.5;
    return cameraTarget;
  };
  character.walkSpeedRef = controller.tuning.walkSpeed;
  character.sprintSpeedRef = controller.tuning.sprintSpeed;
  const follow = new ThirdPersonCamera(camera);
  follow.placeBehind(state.yaw);

  // Input.
  const keyboard = new KeyboardInput();
  const mouse = new MouseInput(app);
  keyboard.onPress('KeyF', () => hud.toggleFps());
  keyboard.onPress('KeyH', () => hud.toggleHelp());
  // Axe swing: left click (cursor captured). The controller applies the cooldown.
  mouse.onClick = () => controller.requestSwing();
  // Snowmen (Phase 3.9.5): a click on a standing snowman nearby knocks it over, for everyone (the
  // server decides; while offline it just plays here). Only in Christmas Town; no score.
  const pickRay = new Raycaster();
  const pickNdc = new Vector2();
  const clickSnowman = (x: number | null, y: number | null): number => {
    if (!playing || welcome.visible || welcome.editing || !christmas.isEnabled) return -1;
    const rect = ctx.renderer.domElement.getBoundingClientRect();
    if (x === null || y === null) pickNdc.set(0, 0);
    else pickNdc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    pickRay.setFromCamera(pickNdc, camera);
    const id = christmas.snowmen.pick(pickRay.ray, state.position);
    if (id >= 0 && !net.hitSnowman(id)) christmas.snowmen.knock(id, 0);
    return id;
  };
  mouse.onPress = (x, y) => void clickSnowman(x, y);
  // Jump: one per Space press (key repeat is ignored, so holding Space doesn't bunny-hop).
  keyboard.onPress('Space', () => controller.requestJump());
  // "Click to play" hint whenever the cursor is free on a desktop pointer (once in the game).
  const lockHint = mouse.lockSupported && matchMedia('(pointer: fine)').matches;
  mouse.onLockChange = (locked) => hud.setLockHint(lockHint && !locked);

  // Welcome screen (Phase 3.4): no movement, swings or network until Play with a valid nickname.
  // Phase 3.8: also the character customization screen, before entering and during the game.
  const welcome = new Welcome();
  let playing = false;
  let nickname = '';
  /** In-game customization (Phase 3.8): frees the cursor; gameplay input is off while it is open. */
  const openCustomize = () => {
    if (!playing || welcome.visible) return;
    if (mouse.locked) document.exitPointerLock();
    hud.setLockHint(false);
    welcome.edit(look);
  };
  keyboard.onPress('KeyC', openCustomize);
  document.getElementById('customize-btn')!.addEventListener('click', openCustomize);
  document.getElementById('esc-customize')!.addEventListener('click', openCustomize);
  document.getElementById('esc-resume')!.addEventListener('click', () => mouse.capture());
  welcome.onApply = (next) => {
    look = next;
    character.setAppearance(look); // only the changed accessories are swapped
    net.setLook(look); // everyone else sees it at once, no reconnect
    mouse.capture(); // back to the game (still inside the Apply click)
  };
  welcome.onCancel = () => mouse.capture(); // nothing was applied: the character never changed

  // Quality: fixed presets, or Auto (adaptive resolution + feature fallback).
  const perf = new PerfMonitor();
  let auto: AdaptiveQuality | null = null;

  const applyFeatures = (level: QualityLevel, scale: number | null) => {
    features = level;
    const preset = QUALITY_PRESETS[level];
    ctx.applyQuality(preset);
    ctx.setRenderScale(scale);
    env.applyQuality(preset);
    flames.setLevel(level);
    christmas.setQuality(level);
    snow.setLevel(level);
    const dynamicShadows = preset.shadowUpdate === 'dynamic';
    ctx.renderer.shadowMap.autoUpdate = dynamicShadows;
    ctx.renderer.shadowMap.needsUpdate = true;
    // With cached shadows the character relies on its contact shadow only.
    character.setShadowCasting(preset.shadows && dynamicShadows);
    setTextureAnisotropy(town.textures, Math.min(preset.anisotropy, ctx.maxAnisotropy));
  };

  const setMode = (next: QualityMode) => {
    mode = next;
    perf.resetHistory();
    if (next !== 'auto') {
      auto = null;
      applyFeatures(next, null);
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    const base = Math.min(dpr, 1);
    const cfg: AdaptiveConfig = {
      maxScale: Math.min(dpr, 1.5),
      qualityFloor: 0.75 * base,
      minScale: 0.5 * base,
      // Software rasterisers: start small; the controller raises it if there is headroom.
      startScale: software ? 0.6 * base : base,
      startFeatures: software ? 'low' : 'medium',
    };
    const controller: AdaptiveQuality = new AdaptiveQuality(cfg, {
      setScale: (s) => ctx.setRenderScale(s),
      setFeatures: (f) => applyFeatures(f, controller.scale),
    });
    auto = controller;
    applyFeatures(cfg.startFeatures, cfg.startScale);
  };
  setMode(mode);
  hud.onQualityChange((next) => {
    hud.hideNotice();
    saveQuality(next);
    setMode(next);
  });

  // Multiplayer: optional. Without a server the status shows "Offline" and everything else works.
  const remotes = new RemotePlayers(scene, town.heightfield, town.collision, document.getElementById('labels')!, town.ceiling);
  let scoreVersion = -1;
  let scoreboardShown = false;
  let scoreboardVersion = -1;
  const stars = new StarBursts(scene);
  // Power-ups (Phase 3.5): collectibles in the town and the local player's ability effects.
  const collectibles = new Collectibles(scene);
  const localFx = new AbilityEffects();
  scene.add(localFx.object);
  controller.speedRamp = POWERUPS.speed.speedRamp;
  /** Seconds left of [speed, jump, shield, flame] for the local player, refreshed every frame. */
  const abilityLeft = ABILITY_KINDS.map(() => 0);
  const localFlame = createFlameEmitter();
  remotes.flames = flames;
  flames.obstacles = town.collision; // the flame stops at walls (Phase 3.6.1)
  const nameOf = (id: number) => isolate(net.roster.get(id)?.name ?? 'Someone');
  const net: Multiplayer = new Multiplayer(state, remotes, {
    onStatus: (status, count, you) => {
      hud.setConnection(status, count, you ? { name: you.name, swatch: bodySwatch(look.body) } : null);
      scoreVersion = -1; // refresh the personal score
    },
    onWelcome: (you, first) => {
      // The server made the name unique: say so once (kept as is on refreshes and reconnects).
      if (first && you.name !== nickname) hud.feed(`${isolate(nickname)} is taken, so you are ${isolate(you.name)}`, true);
      // Move to the assigned spawn spot only if the player hasn't started walking yet.
      const p = state.position;
      if (first && Math.hypot(p.x - town.spawn.x, p.z - town.spawn.z) < 1) {
        p.x = you.x;
        p.z = you.z;
        p.y = town.heightfield.sample(you.x, you.z);
        state.yaw = you.yaw;
        follow.placeBehind(you.yaw);
      }
    },
    // Knockout game: stars where the tagged player stood, and a line in the feed.
    onKnockout: (victim, by) => {
      const me = net.you?.id;
      const p = victim === me ? state.position : remotes.positionOf(victim);
      if (p) stars.play(p.x, p.y, p.z, performance.now() / 1000);
      const text =
        by === me ? `You tagged ${nameOf(victim)}! ★` : victim === me ? `${nameOf(by)} tagged you` : `${nameOf(by)} tagged ${nameOf(victim)}`;
      hud.feed(text, by === me || victim === me);
    },
    onLocalRespawn: (x, z, yaw) => {
      placeOnGround(x, z);
      state.yaw = yaw;
      state.velocity.x = state.velocity.z = 0;
      follow.placeBehind(yaw);
      follow.snap();
    },
    onPowerupsReset: (list) => collectibles.sync(list),
    onSnowmenReset: (list) => christmas.snowmen.reset(list),
    onSnowman: (id, elapsedMs) => void christmas.snowmen.knock(id, elapsedMs),
    onPowerupSpawned: (c) => collectibles.add(c),
    onPowerupTaken: (id, was, by, ability, durationMs) => {
      collectibles.collect(id, performance.now() / 1000);
      const name = POWERUP_NAMES[ability];
      const what = was === 'mystery' ? `Mystery Box: ${name}` : name;
      const tip = ability === 'flame' ? ' Click for magic flames' : '';
      if (by === net.you?.id) hud.feed(`${what}! ${Math.round(durationMs / 1000)} s.${tip}`, true);
      else hud.feed(`${nameOf(by)} got ${was === 'mystery' ? 'a Mystery Box: ' + name : name}`, false);
    },
    // Only if the server's rules differ from this page's (e.g. an older cached page): ask again.
    onNameRejected: () => {
      playing = false;
      if (mouse.locked) document.exitPointerLock();
      hud.setLockHint(false);
      welcome.show(nickname, look, 'The server did not accept this nickname. Please choose another.');
    },
  });
  welcome.onPlay = (name, chosen) => {
    nickname = name;
    look = chosen;
    character.setAppearance(look);
    playing = true;
    mouse.capture(); // still inside the Play click / Enter press
    hud.setLockHint(lockHint && !mouse.locked);
    follow.placeBehind(state.yaw);
    net.join(name, look);
  };
  /**
   * Flame Blaster (Phase 3.6.1): how far the flame gets before a wall, along its axis from the
   * character's centre (at most the range). Sent with the click: the server can't see walls.
   */
  const flameReach = () => {
    const f = POWERUPS.flame, p = state.position, yaw = state.yaw;
    const x = p.x + Math.cos(yaw) * f.nozzleSide, z = p.z - Math.sin(yaw) * f.nozzleSide;
    return town.collision.raycastSolid(x, p.y + f.nozzleUp, z, Math.sin(yaw), Math.cos(yaw), net.flameRange);
  };
  controller.onSwing = () => net.sendSwing(net.abilityLeft(3) > 0 ? flameReach() : undefined);

  // Compile shaders before revealing the scene to avoid a first-frame hitch.
  env.update(character.object.position);
  character.update(state, 0);
  follow.update(0, cameraFollow(), town.collision, town.heightfield);
  const warm = collectibles.warmup();
  const warmFx = new AbilityEffects();
  warm.add(createFlameBlaster().object);
  // Accessory materials (Phase 3.8), so the first costumed player to appear doesn't cause a hitch.
  const warmKoreez = new KoreezCharacter();
  warmKoreez.setAppearance(applyPreset(look, PRESETS.find((p) => p.id === 'santa')!));
  warmKoreez.update(state, 0);
  warm.add(warmKoreez.object);
  scene.add(warm);
  warmFx.warmup(scene);
  // Also the evening materials and the snowfall, so the first switch to them doesn't hitch.
  evening.setAmount(1);
  christmas.setEvening(1);
  snow.object.visible = true;
  await ctx.renderer.compileAsync(scene, camera);
  if (environment === 'christmas') {
    // Also compile the classic materials, so the first switch to Classic Town doesn't hitch.
    setEnvironment('classic', false, true);
    evening.setAmount(1);
    await ctx.renderer.compileAsync(scene, camera);
    setEnvironment('christmas', false, true);
  }
  snow.setEnabled(environment === 'christmas');
  evening.setAmount(env.evening);
  christmas.setEvening(env.evening);
  scene.remove(warm, warmFx.object);
  // The welcome screen's 3D preview has its own lights: compile it too before revealing it.
  welcome.show(loadNickname(), look);
  await welcome.preview.compile(ctx.renderer);
  hud.hideLoader();
  if (software) {
    hud.showNotice(
      mode === 'auto' || mode === 'low'
        ? 'Your browser is drawing 3D without the graphics card (software rendering), so graphics are reduced. ' +
            'Enable hardware acceleration for better quality.'
        : 'Your browser is drawing 3D without the graphics card (software rendering). ' +
            'Choose Auto or Low graphics for smoother movement.',
    );
  }

  const escMenu = { el: document.getElementById('esc-menu')!, shown: false };
  const customizeBtn = { el: document.getElementById('customize-btn')!, shown: false };
  const timer = new Timer();
  timer.connect(document);
  const frame = () => {
    requestAnimationFrame(frame);
    const cpuStart = performance.now();
    timer.update();
    const rawDt = timer.getDelta();
    const dt = Math.min(rawDt, 0.1); // avoid huge steps after tab switches

    const m = mouse.consume();
    if (!playing) {
      follow.rotate(dt * 12, 0); // welcome screen: a slow look around the town (~3°/s)
    } else {
      if (m.dx || m.dy) follow.rotate(m.dx, m.dy);
      if (m.wheel) follow.zoom(m.wheel);
    }

    // Knockout game state (server-driven): knocked out = hidden and frozen; protection = blinking.
    const now = cpuStart / 1000;
    const game = net.game;
    const customizing = welcome.editing;
    controller.enabled = playing && !game.down && !customizing;
    state.down = game.down;
    state.protectTime = Math.max(0, game.protectUntil - now);
    // Power-ups (server-timed): the controller eases into and out of the speed boost itself.
    for (let i = 0; i < abilityLeft.length; i++) abilityLeft[i] = net.abilityLeft(i, now);
    state.blaster = abilityLeft[3];
    controller.speedMultiplier = abilityLeft[0] > 0 ? POWERUPS.speed.speedMultiplier : 1;
    controller.jumpHeight = abilityLeft[1] > 0 ? POWERUPS.jump.jumpHeight : 0;

    controller.update(dt, keyboard.moveIntent(), follow.yaw);
    net.update();
    // Touching a collectible asks the server for it (it decides; the effect plays on its answer).
    if (playing && !game.down) {
      const p = state.position;
      const r2 = COLLECTIBLES.pickupRadius * COLLECTIBLES.pickupRadius;
      for (const c of collectibles.list.values()) {
        const dx = c.x - p.x, dz = c.z - p.z, dy = p.y - c.y;
        if (dx * dx + dz * dz < r2 && dy > -COLLECTIBLES.pickupBelow && dy < COLLECTIBLES.pickupAbove) net.collect(c.id);
      }
    }
    character.update(state, dt);
    localFx.update(state, abilityLeft[0], abilityLeft[1], abilityLeft[2], now);
    flames.range = net.flameRange;
    flames.follow(localFlame, character, state, dt, true);
    remotes.update(dt, now);
    stars.update(now);
    follow.update(dt, cameraFollow(), town.collision, town.heightfield);
    collectibles.update(now, camera.position.x, camera.position.z);
    flames.update(dt, camera, ctx.renderer.domElement.height);
    flameBlasterGlow().color.setScalar(0.86 + 0.14 * Math.sin(now * 6)); // the gadgets' crystals gently pulse
    if (env.update(character.object.position)) ctx.renderer.shadowMap.needsUpdate = true;
    // Atmosphere (Phases 3.9.3–3.9.4): shared animation uniforms, the look's cross-fade, snowfall.
    FX.uTime.value = now % 4096;
    FX.uScale.value = ctx.renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    if (env.animate(dt)) {
      FX.uEvening.value = env.evening;
      evening.setAmount(env.evening);
      christmas.setEvening(env.evening);
    }
    if (snow.isEnabled) snow.update(camera, env.evening);
    // Snowmen (Phase 3.9.5): only while Christmas Town is shown; cached shadows follow a moving one.
    if (christmas.isEnabled && christmas.snowmen.update(cpuStart, dt)) ctx.renderer.shadowMap.needsUpdate = true;

    ctx.renderer.render(scene, camera);
    welcome.renderPreview(ctx.renderer, dt); // customization preview, only while that screen is open
    remotes.updateLabels(camera, dt);
    auto?.sample(rawDt);

    // HUD (DOM touched only when something changed).
    hud.setKnockout(game.by, game.down ? Math.ceil(game.respawnAt - now) : null);
    hud.setAbilities(abilityLeft, net.abilities.total);
    if (scoreVersion !== net.rosterVersion) {
      scoreVersion = net.rosterVersion;
      const me = net.me;
      hud.setScore(net.status === 'connected' && me ? me : null);
    }
    // Pause menu while the cursor is free (desktop), and the Customize button, during the game.
    const menu = playing && !welcome.visible && lockHint && !mouse.locked;
    if (menu !== escMenu.shown) {
      escMenu.shown = menu;
      escMenu.el.hidden = !menu;
    }
    const canCustomize = playing && !welcome.visible;
    if (canCustomize !== customizeBtn.shown) {
      customizeBtn.shown = canCustomize;
      customizeBtn.el.hidden = !canCustomize;
    }
    const showBoard = playing && !welcome.visible && keyboard.held('Tab');
    if (showBoard !== scoreboardShown) {
      scoreboardShown = showBoard;
      hud.setScoreboardVisible(showBoard);
      scoreboardVersion = -1;
    }
    if (showBoard && scoreboardVersion !== net.rosterVersion) {
      scoreboardVersion = net.rosterVersion;
      hud.renderScoreboard(
        [...net.roster.values()].map((r) => ({ ...r, swatch: bodySwatch(r.body) })),
        net.you?.id ?? null,
      );
    }

    if (perf.tick(rawDt, ctx.renderer, performance.now() - cpuStart) && hud.fpsVisible) {
      const p = state.position;
      const c = ctx.renderer.domElement;
      const label = auto
        ? `Auto (${QUALITY_PRESETS[features].label}, ${ctx.renderScale.toFixed(2)}x)`
        : QUALITY_PRESETS[features].label;
      hud.updateStats(
        perf.snapshot(),
        `${label} · ${c.width}×${c.height}\n` +
          `pos ${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)}\n` +
          gpu.slice(0, 44),
      );
    }
  };
  requestAnimationFrame(frame);

  // Small debug surface for smoke tests and profiling from the console.
  (window as unknown as { koreez: unknown }).koreez = {
    perf: () => perf.snapshot(),
    fpsHistory: () => [...perf.history],
    resetPerf: () => perf.resetHistory(),
    player: () => serializePlayerState(state),
    modelStats: () => town.stats,
    map: () => mapUrl,
    quality: () => ({ mode, features, renderScale: ctx.renderScale, software }),
    setQuality: (q: QualityMode) => {
      if (!isQualityMode(q)) throw new Error(`Unknown quality "${q}"`);
      hud.setQuality(q);
      saveQuality(q);
      setMode(q);
    },
    /** `y` (optional): stand at that height instead of the ground, e.g. on a roof (tests). */
    teleport: (x: number, z: number, yaw?: number, y?: number) => {
      placeOnGround(x, z);
      if (y !== undefined) state.position.y = state.ground = y;
      if (yaw !== undefined) state.yaw = yaw;
    },
    jump: () => controller.requestJump(),
    tuning: controller.tuning,
    ceilingAt: (x: number, z: number) => town.ceiling.nearest(x, z),
    camera: follow,
    net: () => ({ status: net.status, count: net.count, you: net.you, stats: { ...net.stats }, remotes: remotes.describe() }),
    netDrop: () => net.simulateDrop(),
    swing: () => controller.requestSwing(),
    welcome: () => ({ visible: welcome.visible, editing: welcome.editing, playing, nickname }),
    /** Appearance (Phase 3.8): applied, selected on the customization screen, and its preview. */
    look: () => ({ applied: character.appearance, selected: welcome.selected, accessoryTop: character.accessoryTop, preview: welcome.preview.describe() }),
    selectLook: (l: Look) => welcome.setLook(l),
    previewTurn: (yaw: number) => welcome.preview.turnTo(yaw),
    customize: () => openCustomize(),
    escMenu: () => !escMenu.el.hidden,
    cosmetics: () => buildAllAccessories(),
    localCharacter: character,
    /** Power-ups: collectibles shown, local abilities (s left), effects and the controller's state. */
    powerups: () => ({
      list: [...collectibles.list.values()],
      abilities: Object.fromEntries(ABILITY_KINDS.map((k, i) => [k, net.abilityLeft(i)])),
      effects: localFx.describe(),
      accessory: character.accessory,
      flames: flames.describe(),
      flaming: localFlame.level > 0.5,
      /** Live flame particles seen from the local player (m ahead, m to the side), and the wall reach a click would send. */
      flameExtent: flames.extent(state.position.x, state.position.z, state.yaw),
      flameReach: flameReach(),
      speedMultiplier: controller.speedMultiplier,
      jumpHeight: controller.jumpHeight,
      hud: [...document.querySelectorAll('#abilities .ab:not([hidden])')].map((e) => e.textContent),
    }),
    game: () => ({ ...net.game, now: performance.now() / 1000, roster: [...net.roster.values()], locked: mouse.locked }),
    /** Collision world, ground and ceiling heights (used by tools/spawn-points.mjs and tools/powerup-points.mjs). */
    world: () => ({ collision: town.collision, ground: town.heightfield, ceiling: town.ceiling, spawn: town.spawn }),
    renderer: () => ctx.renderer,
    /** Seasonal environment (Phase 3.9): current id and Christmas Town layer stats. */
    environment: () => ({ id: environment, ...christmas.describe() }),
    setEnvironment: (id: EnvironmentId, save = false) => {
      if (!isEnvironmentId(id)) throw new Error(`Unknown environment "${id}"`);
      setEnvironment(id, save);
    },
    /** Atmosphere (Phases 3.9.3–3.9.4): look and cross-fade, evening layer, snowfall, glow sprites. */
    atmosphere: () => ({
      winter: environment === 'christmas',
      evening: eveningOn,
      look: env.look,
      eveningLayer: evening.describe(),
      snow: snow.describe(),
      halos: christmas.describe().halos,
      fx: { time: FX.uTime.value, evening: FX.uEvening.value, scale: FX.uScale.value },
    }),
    setEvening: (on: boolean, save = false) => setEvening(!!on, save),
    /** Interactive snowmen (Phase 3.9.5): state, triangles, puffs, pose updates. */
    snowmen: () => christmas.snowmen.describe(),
    /** Clicks at client (x, y), or the screen centre without arguments, as the mouse would; returns the snowman id hit or -1. */
    clickSnowman: (x?: number, y?: number) => clickSnowman(x ?? null, y ?? null),
    /** Where snowman `id`'s middle ball is on screen (client px), for tests that click it. */
    snowmanOnScreen: (id: number) => {
      const p = christmas.snowmen.position(id);
      if (!p) return null;
      const v = new Vector3(p.x, p.y + 1.2, p.z).project(camera);
      const rect = ctx.renderer.domElement.getBoundingClientRect();
      return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height, onScreen: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 };
    },
    scene,
    presets: QUALITY_PRESETS,
  };
}

start().catch((err) => console.error(err));
