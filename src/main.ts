import './style.css';
import { Color, Mesh, PerspectiveCamera, Raycaster, Scene, Timer, Vector2, Vector3, type Object3D } from 'three';
import { ThirdPersonCamera } from './camera/ThirdPersonCamera';
import { solveAim, type AimRay } from './combat/aim';
import { PlayerCharacter, rigTriangles, setCharacterDetail } from './character/PlayerCharacter';
import { bodySwatch } from './character/cosmetics/bodyColors';
import { buildAllAccessories } from './character/cosmetics/registry';
import { applyPreset, DEFAULT_LOOKS, PRESETS, sanitizeLook, type Look, type SpeciesId } from '../shared/cosmetics.ts';
import { COMBAT } from '../shared/combat.ts';
import { attackDistance, DEFAULT_WEAPON, isWeaponId, SHOT_EXTRA, SHOT_THROUGH, weaponOf, WEAPON_IDS, WEAPONS, type AttackShape, type WeaponDef } from '../shared/weapons.ts';
import { moveSpeedFactor, primaryRange, PRIMARIES, PULSE_WALL_SLACK, SPECIALS, STOMP, TEAM_SPECIES, TELEPORT, type SpecialId } from '../shared/abilities.ts';
import type { UsedMessage } from '../shared/protocol';
import { DEFAULT_TUNING, PlayerController } from './character/PlayerController';
import { createPlayerState, NO_SWING, serializePlayerState } from './character/PlayerState';
import { InputManager } from './controls/InputManager';
import { TouchSettingsStore, type TouchSettings } from './controls/touchSettings';
import type { TouchAction } from './controls/TouchControls';
import { detectDevice } from './core/device';
import { DisplayUi } from './ui/DisplayUi';
import { AdaptiveQuality, AUTO_TIERS, type AdaptiveConfig, type AutoLevel } from './core/AdaptiveQuality';
import { PerfMonitor } from './core/PerfMonitor';
import {
  initialQuality,
  isQualityMode,
  QUALITY_PRESETS,
  saveQuality,
  type QualityLevel,
  type QualityPreset,
  type QualityMode,
} from './core/quality';
import { RenderContext } from './core/RenderContext';
import { ABILITY_KINDS, COLLECTIBLES, POWERUPS } from '../shared/powerups.ts';
import { wrapAngle } from '../shared/protocol';
import { SNOWBALLS, snowballHeight } from '../shared/snowballs.ts';
import { Snowballs, type SnowTarget } from './fx/Snowballs';
import { snowballGeometry, snowballMaterial } from './fx/snowballArt';
import { SnowballSupplies } from './world/SnowballSupplies';
import { AbilityEffects } from './fx/AbilityEffects';
import { Collectibles } from './fx/Collectibles';
import { createFlameEmitter, MagicFlames } from './fx/MagicFlames';
import { createFlameBlaster, flameBlasterGlow } from './character/FlameBlaster';
import { POWERUP_NAMES } from './fx/powerupArt';
import { StarBursts } from './fx/StarBursts';
import { PULSE_HEIGHT, SpeciesFx } from './fx/SpeciesFx';
import { WeaponFx } from './fx/WeaponFx';
import { createBlaster } from './character/SurvivalWeapons';
import { FX_COLORS, createEnergyOrb, createTeamMarker, energyOrbHalo } from './fx/speciesArt';
import { Multiplayer } from './net/Multiplayer';
import { BotCrowd } from './net/BotCrowd';
import { playedClock, SurvivalHud } from './ui/SurvivalHud';
import { BossHud } from './ui/BossHud';
import { BossFx, type BossEvents } from './fx/BossFx';
import { UpgradePicker } from './ui/UpgradePicker';
import { isUpgradeId, NO_MODS, UPGRADE_DEFS, upgradedCooldownMs, upgradedHalfAngle, upgradedRange, withCooldownFactor, type UpgradeMods } from '../shared/upgrades.ts';
import { eventCooldownFactor, WAVE_EVENT_DEFS } from '../shared/events.ts';
import { BOOST_IDS, CRATE_REWARD_DEFS, CRATE_REWARD_IDS, nearCrate, rapidFactor, rewardText, speedFactor, type CrateRewardId } from '../shared/crates.ts';
import { MysteryCrates } from './fx/MysteryCrates';
import { BOSS_NAMES, bossAt, HIT_CRIT, HIT_FROST, HIT_GOLD, HIT_SHOCK, isMilestone, SURVIVAL, type BossState, type SurvivalState } from '../shared/survival.ts';
import { isBotId } from '../shared/bots.ts';
import { RemotePlayers } from './net/RemotePlayers';
import { RoomClient } from './net/RoomClient';
import { MODES, type TeamId } from '../shared/modes.ts';
import { CRATE_PROMPTS, Hud, isolate } from './ui/Hud';
import { Crosshair } from './ui/Crosshair';
import { OverheadBars } from './ui/OverheadBars';
import { Lobby } from './ui/Lobby';
import { PortraitStudio } from './ui/Portraits';
import { RoundUi } from './ui/RoundUi';
import { SettingsSheet } from './ui/SettingsSheet';
import { MiniMap, type MapSources } from './ui/MiniMap';
import { MiniMapSettingsStore } from './ui/minimap/miniMapSettings';
import { buildStaticMap } from './ui/minimap/staticMap';
import { characterPolicy } from './ui/characterPolicy';
import { ABILITY_ICON } from './ui/teamIcons';
import { iconSvg } from './fx/powerupArt';
import { loadLook, loadLooks, loadNickname, saveLooks, Welcome } from './ui/Welcome';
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
import { AudioSettingsStore } from './audio/audioSettings';
import { GameAudio, stepMix } from './audio/GameAudio';
import type { StepSurface } from './audio/sounds';
import { SOUNDS, type SoundId } from './audio/sounds';
import { AudioSettingsPanel, bindMuteButton } from './ui/AudioSettingsPanel';
import { buildTown, fetchTownWithFallback, MissingAssetError, PLAYER_SPAWN, setTextureAnisotropy, yieldToMain, type LoadProgress, type Town } from './world/Town';
import { CollisionWorld } from './world/CollisionWorld';
import { Heightfield } from './world/Heightfield';
import { TOWN_URLS } from 'virtual:town-assets';

/**
 * Where the town loads from. Production: the one content-hashed, immutable URL the build emitted (the original
 * `town.glb` is not deployed). Development: the `public/` files, `?map=original|optimized` forces one (for comparisons).
 */
function mapUrls(): string[] {
  if (!import.meta.env.DEV) return TOWN_URLS;
  const m = new URLSearchParams(location.search).get('map');
  const [optimized, original] = TOWN_URLS;
  if (m === 'original') return [original];
  if (m === 'optimized') return [optimized];
  return TOWN_URLS;
}

/** A named mark on the page's timeline (Phase 3.18.2B: read by tools/performance/startup.mjs; harmless otherwise). */
const mark = (name: string) => performance.mark(`av:${name}`);

async function start(): Promise<void> {
  mark('start');
  // Phase 3.18.2B: the model's bytes start travelling now (network only, no WebGL needed); building waits for the welcome.
  let onTownBytes: (p: LoadProgress) => void = () => {};
  const townBytes = fetchTownWithFallback(mapUrls(), (p) => onTownBytes(p));
  townBytes.catch(() => {}); // reported by loadTownInBackground; avoids an unhandled-rejection warning meanwhile
  mark('town-fetch-start');
  const app = document.getElementById('app')!;
  const hud = new Hud();
  // Aiming crosshair (Phase 3.21.6): driven each frame from the real ability geometry; hidden until a game is on.
  const crosshair = new Crosshair(app);
  // Phones and tablets (Phase 3.16.2): detected from capabilities, not the user-agent string.
  const device = detectDevice();
  document.documentElement.classList.toggle('handheld', device.handheld);
  // iOS Safari: no pinch zoom of the page (the game is the whole page).
  document.addEventListener('gesturestart', (e) => e.preventDefault());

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
  console.info('[Aliens vs. Zombies] GPU:', gpu, software ? '(software rendering)' : '');
  // Weak path decided before loading: switching MSAA off now is free (no textures uploaded yet).
  // Phones and tablets (Phase 3.16.2) start there too: Auto's conservative start on mobile.
  if (mode === 'auto' && (software || device.handheld)) {
    features = 'low';
    ctx.applyQuality(QUALITY_PRESETS.low);
  }
  const env = new Environment(scene);
  // Flame Blaster particles (Phase 3.6): one pooled system for every character, sized by quality.
  const flames = new MagicFlames();
  scene.add(flames.object);

  // Phase 3.18.2B: the page starts before the town exists. The welcome screen, the nickname, the lobby and the rooms need
  // none of it; the town (6 MB, the bulk of the download) loads in the background once the welcome screen works, and
  // everything that needs it (the player's collisions, the remote players' ground, the decorations, the round itself)
  // is built when it arrives (`buildWorld` below). Until then a flat, empty placeholder stands in where a camera or a
  // character would ask the town for ground.
  let town!: Town;
  let worldReady = false;
  /** The town's own parts (decorations, lit windows, supply points) exist: set before the shaders are compiled. */
  let worldBuilt = false;
  const stubGround = new Heightfield(-50, -50, 50, 50, 1, 0);
  const stubCollision = new CollisionWorld({ minX: -50, minZ: -50, maxX: 50, maxZ: 50 });
  stubCollision.build();
  let walkCollision: CollisionWorld = stubCollision;
  let walkGround: Heightfield = stubGround;
  let refreshTownUi: () => void = () => {};

  // Audio (Phase 3.11): starts silent; the first click, tap or key press turns it on (browser
  // autoplay rules). Settings are saved on this computer. If Web Audio is missing or fails, the
  // game simply has no sound.
  const audioStore = new AudioSettingsStore();
  const audio = new GameAudio(audioStore);
  bindMuteButton(document.getElementById('mute-btn') as HTMLButtonElement, audioStore);
  bindMuteButton(document.getElementById('lb-mute') as HTMLButtonElement, audioStore);
  const audioPanels = [
    new AudioSettingsPanel(document.getElementById('cz-audio-panel')!, document.getElementById('cz-audio') as HTMLButtonElement, audioStore),
    new AudioSettingsPanel(document.getElementById('esc-audio-panel')!, document.getElementById('esc-audio') as HTMLButtonElement, audioStore),
  ];
  // The display (Phases 3.16.3–3.16.4): automatic fullscreen on phones that have it, the Settings
  // toggle, no install suggestions.
  const display = new DisplayUi(device);
  document.documentElement.classList.toggle('standalone', device.standalone);
  // Settings screen (Phase 3.16.2): graphics, town look, touch controls, display, audio in one place.
  const touchStore = new TouchSettingsStore();
  const miniStore = new MiniMapSettingsStore();
  const settingsSheet = new SettingsSheet(app, {
    quality: () => ({
      mode,
      detail:
        mode === 'auto'
          ? `Auto: ${auto ? auto.tier.label : QUALITY_PRESETS[features].label} at ${ctx.renderScale.toFixed(2)}× resolution${ctx.hasAntialias ? '' : ', no antialiasing'}, adjusted to keep the game smooth.${device.handheld ? ' Phones and tablets use Low effects.' : ''}`
          : `${QUALITY_PRESETS[features].label}: fixed effects and resolution.`,
    }),
    setQuality: (q) => {
      hud.setQuality(q);
      hud.hideNotice();
      saveQuality(q);
      setMode(q);
    },
    fps: () => hud.fpsVisible,
    toggleFps: () => hud.toggleFps(),
  }, touchStore, audioStore, device, display, miniStore);
  const openSettings = () => {
    if (mouse.locked) document.exitPointerLock();
    settingsSheet.open();
  };
  document.getElementById('esc-settings')!.addEventListener('click', openSettings);

  // Seasonal environment (Phase 3.9): Christmas Town is a local, reversible visual layer over the
  // same town (same geometry, collisions and multiplayer state). Switched live, never reloads.
  // Phase 3.9.3–3.9.4: snowfall with Winter Mode, and an independent Evening Mode (blue-hour
  // lighting, lit windows and street lamps). Four combinations, all local to this computer.
  // (Phase 3.18.2B: the town's decorations, lit windows and supply points are built once the town has loaded.)
  let christmas!: ChristmasTown;
  let evening!: EveningTown;
  const snow = new Snowfall();
  scene.add(snow.object);
  // Snowball supply points (Phase 3.10): same spots and function in both looks; Winter Mode only
  // changes how they're drawn (snow piles or supply crates).
  let supplies!: SnowballSupplies;
  const winterToggle = new SettingToggle('winter-toggle', ['esc-winter', 'cz-winter', 'lb-winter', 'st-winter']);
  const eveningToggle = new SettingToggle('evening-toggle', ['esc-evening', 'cz-evening', 'lb-evening', 'st-evening']);
  let environment: EnvironmentId = initialEnvironment();
  let eveningOn = initialEvening();
  const setEnvironment = (next: EnvironmentId, save: boolean, instant = false) => {
    environment = next;
    if (worldBuilt) {
      christmas.setEnabled(next === 'christmas');
      supplies.setWinter(next === 'christmas');
    }
    snow.setEnabled(next === 'christmas');
    env.setLook(next, eveningOn, instant);
    ctx.renderer.shadowMap.needsUpdate = true; // cached shadows: roof snow and decorations change
    winterToggle.set(next === 'christmas');
    audio.setScene(next, eveningOn); // ambience and music crossfade
    if (save) saveEnvironment(next);
  };
  const setEvening = (on: boolean, save: boolean, instant = false) => {
    eveningOn = on;
    env.setLook(environment, on, instant);
    if (instant) {
      FX.uEvening.value = env.evening;
      if (worldBuilt) {
        evening.setAmount(env.evening);
        christmas.setEvening(env.evening);
      }
    }
    eveningToggle.set(on);
    audio.setScene(environment, on);
    if (save) saveEvening(on);
  };
  setEnvironment(environment, false, true);
  setEvening(eveningOn, false, true);
  winterToggle.onChange = (on) => setEnvironment(on ? 'christmas' : 'classic', true);
  eveningToggle.onChange = (on) => setEvening(on, true);

  // Player.
  const state = createPlayerState('local', PLAYER_SPAWN.x, 0, PLAYER_SPAWN.z, PLAYER_SPAWN.yaw); // the spawn's height is set when the town arrives
  const character = new PlayerCharacter();
  // Appearance (Phase 3.8; species since Phase 3.12): saved on this computer; a default alien for new players.
  let look: Look = loadLook();
  character.setAppearance(look);
  scene.add(character.object);
  let controller!: PlayerController; // built with the town's collisions (buildWorld)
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
  const follow = new ThirdPersonCamera(camera);
  follow.placeBehind(state.yaw);

  // Input (Phase 3.16.2: one layer for keyboard, mouse and the touch controls; see InputManager).
  const input = new InputManager(app, device, touchStore);
  // Fullscreen in or out (automatic, Settings, Esc, Android's back gesture): a finger held through the
  // change may never report its release, so every touch ends; the canvas follows the new size.
  display.onChange = () => {
    input.touch.reset();
    ctx.resize();
  };
  const keyboard = input.keyboard;
  const mouse = input.mouse;
  keyboard.onPress('KeyF', () => hud.toggleFps());
  keyboard.onPress('KeyH', () => hud.toggleHelp());
  keyboard.onPress('KeyM', () => audioStore.toggleMuted());
  // Snowballs only in a mode that has them (Phase 3.21: none in Survival: no supply points, no count, no throw); offline
  // exploring keeps them. `snowNow` is the count the game acts on: 0 in a mode without snowballs.
  const snowballsOn = (): boolean => !net.survival && (rooms.room ? MODES[rooms.room.mode].snowballs : true);
  const snowNow = (): number => (snowballsOn() ? net.snow : 0);
  // Primary action, left click (cursor captured) or the touch primary button: the Flame Blaster
  // while it lasts, else a snowball throw while any are carried (Phase 3.10), else the primary
  // ability: the axe swing, or in Aliens vs. Zombies the team's Energy Pulse or Zombie Swipe
  // (Phase 3.16). The controller applies the primary's cooldown; requestThrow the throw's.
  input.on('primary', () => {
    if (net.abilityLeft(3) <= 0 && snowNow() > 0) requestThrow();
    else if (worldReady) controller.requestSwing(); // (the controller exists once the town is built)
  });
  // Snowmen (Phase 3.9.5): a click on a standing snowman nearby knocks it over, for everyone (the
  // server decides; while offline it just plays here). Only in Christmas Town; no score.
  const pickRay = new Raycaster();
  const pickNdc = new Vector2();
  const clickSnowman = (x: number | null, y: number | null): number => {
    if (!playing || welcome.visible || welcome.editing || !christmas.isEnabled || frozen()) return -1;
    const rect = ctx.renderer.domElement.getBoundingClientRect();
    if (x === null || y === null) pickNdc.set(0, 0);
    else pickNdc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    pickRay.setFromCamera(pickNdc, camera);
    const id = christmas.snowmen.pick(pickRay.ray, state.position);
    if (id >= 0 && !net.hitSnowman(id)) christmas.snowmen.knock(id, 0);
    return id;
  };
  mouse.onPress = (x, y) => void clickSnowman(x, y);
  // Touch: a short tap on the world does the same (the attack has its own button).
  input.touch.onTap = (x, y) => void clickSnowman(x, y);
  // Jump: one per Space press (key repeat is ignored, so holding Space doesn't bunny-hop), or the
  // touch jump button.
  input.on('jump', () => {
    if (worldReady) controller.requestJump(); // Space on the welcome screen before the town is built does nothing
  });
  // "Click to play" hint whenever the cursor is free on a desktop pointer (once in the game). Not
  // while the touch controls are the way of playing (Phase 3.16.2: a touchscreen laptop).
  const lockHintBase = mouse.lockSupported && matchMedia('(pointer: fine)').matches;
  const lockHintOn = () => lockHintBase && !input.touchUi;
  /** Captures the mouse (desktop), not while playing by touch. */
  const capture = () => {
    if (!input.touchUi) mouse.capture();
  };
  mouse.onLockChange = (locked) => {
    if (locked) pickerCursor = false; // back in the game: a free cursor is the pause menu's cue again
    hud.setLockHint(lockHintOn() && !locked && !roundUi.resultsShown && !minimap.expanded);
  };
  // Tactical mini-map (Phase 3.16.7): a radar centred on us and a full-town overview; opening the
  // overview releases held keys, touches and the mouse, closing it hands them back.
  const minimap = new MiniMap(app, miniStore, {
    onPress: (e) => input.touch.forwardLook(e),
    onOpen: () => {
      input.keyboard.releaseAll();
      input.touch.reset();
      if (mouse.locked) document.exitPointerLock();
      hud.setLockHint(false);
    },
    onClose: () => {
      input.keyboard.releaseAll();
      hud.setLockHint(lockHintOn() && playing && !mouse.locked && !roundUi.resultsShown);
      capture();
    },
  });
  minimap.available = () => playing && !welcome.visible && !roundUi.resultsShown && !settingsSheet.visible;
  /** Power-ups lying in the town with their places, for the map (the same synchronized state as the 3D ones). */
  const miniPowerups = new Map<number, { kind: string; x: number; z: number }>();
  const miniSelf = { x: 0, z: 0, yaw: 0 };
  const miniSources: MapSources = {
    self: null,
    myTeam: null,
    forEachPlayer: (visit) => {
      remotes.forEachMarker(visit);
      bots.forEachMarker((id, x, z, yaw) => visit(id, x, z, yaw, 'zombies', false));
    },
    radar: new Map(),
    powerups: miniPowerups,
    now: 0,
  };
  input.onTouchUiChange = (on) => {
    app.classList.toggle('touch-ui', on);
    hud.setLockHint(lockHintOn() && playing && !mouse.locked && !roundUi.resultsShown);
  };
  app.classList.toggle('touch-ui', input.touchUi);

  // Welcome screen (Phase 3.4): no movement, swings or network until Play with a valid nickname.
  // Phase 3.8: also the character customization screen, before entering and during the game.
  // Phase 3.14: its Play leads to the multiplayer lobby (game modes, rooms); the game starts when
  // the room's game does. `?quickplay[=CODE]` (development, tests) skips the lobby instead.
  const welcome = new Welcome();
  const quickplay = new URLSearchParams(location.search).get('quickplay');
  if (quickplay !== null) welcome.playLabel = 'Enter Town';
  // Phase 3.16.1: the mode-first entry (nickname, Play, Settings). Quick play has no lobby to choose
  // the species in, so it keeps the species step first.
  welcome.entryFlow = quickplay === null;
  /** In a game: a room's running game, or exploring the town offline. */
  let playing = false;
  /** Exploring alone because the server can't be reached (no room). */
  let offlineExplore = false;
  let nickname = '';
  /** The pause menu opened from the HUD's room button (touch screens have no Esc). */
  let menuForced = false;
  /** The mouse has been captured during this game (so a free cursor now means the player left it: Escape). */
  let hadLock = false;
  /** Rounds (Phase 3.15): before GO and after the end, the player waits (the camera still turns). */
  const frozen = () => !offlineExplore && roundUi.frozen;
  /** In-game customization (Phase 3.8): frees the cursor; gameplay input is off while it is open. */
  const openCustomize = () => {
    if (!playing || welcome.visible) return;
    if (mouse.locked) document.exitPointerLock();
    hud.setLockHint(false);
    // Team modes (Phase 3.16): the look shown is the team species' one; that is what gets edited
    // (Phase 3.16.1: the team decides the species, so it can't be switched here).
    welcome.edit(net.team ? character.appearance : look, net.team ? 'locked' : 'free');
  };
  keyboard.onPress('KeyC', openCustomize);
  document.getElementById('customize-btn')!.addEventListener('click', openCustomize);
  document.getElementById('esc-customize')!.addEventListener('click', openCustomize);
  document.getElementById('esc-resume')!.addEventListener('click', () => {
    menuForced = false;
    capture();
  });
  welcome.onApply = (next) => {
    // Team modes (Phase 3.16): editing the team species' look changes only that look; the look the
    // player chose for Free-for-All stays (unless it is the same species). Phase 3.16.1: also from
    // a team mode's waiting lobby.
    const team = teamNow() ?? (lobby.policy === 'team' ? rooms.me?.team ?? null : null);
    if (!team || next.species === look.species) look = next;
    syncSavedLooks();
    if (team) {
      if (next.species === TEAM_SPECIES[team]) character.setAppearance(next);
    } else character.setAppearance(look); // only the changed accessories are swapped
    net.setLook(next); // everyone else sees it at once, no reconnect (the server keeps one per species)
    lobby.setProfile(nickname, team && next.species === TEAM_SPECIES[team] ? next : look);
    if (playing) capture(); // back to the game (still inside the Apply click)
    else lobby.open(); // customized from a room's lobby
  };
  welcome.onCancel = () => {
    // Nothing was applied: the character never changed.
    if (playing) capture();
    else lobby.open();
  };
  welcome.onSettings = openSettings;

  // Snowballs in the air and their puffs (Phase 3.10; the throw and refill logic is further down).
  /** Height of whatever is under (x, z) at or below y: ground, a prop's top or a roof. */
  const floorAt = (x: number, z: number, y: number) =>
    Math.max(town.heightfield.sample(x, z), town.collision.surfaceBelow(x, z, y, 0), town.collision.roofBelow(x, z, y, 0.02));
  /** Our id for drawing (-2 while offline). */
  const meId = () => net.you?.id ?? -2;
  const localTarget: SnowTarget = { id: 0, x: 0, y: 0, z: 0 };
  let frameNow = 0;
  const snowballs = new Snowballs(floorAt, (owner, visit) => {
    remotes.forEachTarget(owner, frameNow, visit);
    // The local player, if a remote snowball can tag us right now.
    const g = net.game;
    if (owner !== meId() && playing && !g.down && g.protectUntil <= frameNow && net.abilityLeft(2, frameNow) <= 0) {
      localTarget.id = meId();
      localTarget.x = state.position.x; localTarget.y = state.position.y; localTarget.z = state.position.z;
      visit(localTarget);
    }
  });
  scene.add(...snowballs.objects);
  // Sounds where snowballs end (Phase 3.11), and the snowmen's collapse and rebuild cues.
  snowballs.onPuff = (kind, x, y, z) => audio.puff(kind, x, y, z);

  // Quality: fixed presets, or Auto (adaptive resolution and features, Phase 3.18.2A).
  const perf = new PerfMonitor();
  let auto: AdaptiveQuality | null = null;
  /** Auto turned MSAA off in this session: it stays off whenever Auto is chosen again (one renderer change at most). */
  let autoDroppedAntialias = false;
  /** Tests only (`koreez.autoFeed`): feeds Auto a frame rate computed from its state instead of the measured one. */
  let autoFeed: ((s: { scale: number; level: AutoLevel; antialias: boolean }) => number) | null = null;

  /** Applies a complete preset; `detail` is the effect detail handed to the subsystems. */
  const applyQualityPreset = (preset: QualityPreset, detail: QualityLevel, scale: number | null) => {
    features = detail;
    ctx.applyQuality(preset);
    ctx.setRenderScale(scale);
    env.applyQuality(preset);
    flames.setLevel(detail);
    setCharacterDetail(detail); // character geometry detail (Phase 3.12)
    snowballs.setLevel(detail);
    if (worldBuilt) christmas.setQuality(detail);
    snow.setLevel(detail);
    const dynamicShadows = preset.shadowUpdate === 'dynamic';
    ctx.renderer.shadowMap.autoUpdate = dynamicShadows;
    ctx.renderer.shadowMap.needsUpdate = true;
    // With cached shadows the character relies on its contact shadow only.
    character.setShadowCasting(preset.shadows && dynamicShadows);
    if (worldBuilt) setTextureAnisotropy(town.textures, Math.min(preset.anisotropy, ctx.maxAnisotropy));
  };
  const applyFeatures = (level: QualityLevel, scale: number | null) => applyQualityPreset(QUALITY_PRESETS[level], level, scale);
  /** Auto's tier as a preset: the tier's detail level with its shadows, and the antialiasing asked for. */
  const autoPreset = (level: AutoLevel, antialias: boolean): QualityPreset => {
    const tier = AUTO_TIERS[level];
    return { ...QUALITY_PRESETS[tier.detail], shadows: tier.shadows, antialias };
  };
  const applyAuto = (level: AutoLevel, scale: number, antialias = ctx.hasAntialias) =>
    applyQualityPreset(autoPreset(level, antialias), AUTO_TIERS[level].detail, scale);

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
    // Phones and tablets (Phase 3.16.2): Low effects (no MSAA, no shadows) and a little under one
    // pixel per CSS pixel to start, never more than 1.25 (their 2–3× screens would quadruple the
    // work); the dynamic resolution then raises or lowers it as usual. Phase 3.18.2A: they stay on
    // Low effects (resolution adapts), as before; desktops may get shadows and Medium effects back.
    const handheld = device.handheld;
    const conservative = software || handheld;
    const cfg: AdaptiveConfig = {
      maxScale: Math.min(dpr, handheld ? 1.25 : 1.5),
      featureFloor: 0.85 * base,
      qualityFloor: (handheld ? 0.7 : 0.75) * base,
      minScale: 0.5 * base,
      // Software rasterisers: start small; the controller raises it if there is headroom.
      startScale: software ? 0.6 * base : handheld ? 0.85 * base : base,
      startLevel: conservative ? 2 : 0,
      bestLevel: conservative ? 2 : 0,
      // MSAA as at page load (the player chose Auto: recreating the renderer for it is fine), unless Auto
      // already turned it off in this session.
      antialias: !conservative && !autoDroppedAntialias,
    };
    const controller: AdaptiveQuality = new AdaptiveQuality(cfg, {
      setScale: (s) => ctx.setRenderScale(s),
      setLevel: (l) => applyAuto(l, controller.scale),
    });
    auto = controller;
    applyAuto(cfg.startLevel, cfg.startScale, cfg.antialias);
  };
  /**
   * Phase 3.18.2A: a renderer change (MSAA off) makes the next frames compile every shader and upload every texture
   * again: only outside active play (welcome screen, lobby, round loading or countdown, return to the lobby, pause
   * menu open). Not during the results: the victory celebration would stutter.
   */
  const rendererChangeIsSafe = () => {
    if (!playing) return true;
    const state = rooms.room?.round?.state;
    return state === 'loading' || state === 'countdown' || state === 'returning' || !escMenu.el.hidden;
  };
  /**
   * Frames that do not represent play are not measured by Auto: hidden tab, round loading, lobby pictures, and the
   * results (the celebration is a short, different view; a change there would recompile shaders mid-celebration and
   * carry its verdict into the next round).
   */
  const autoMeasuring = () => {
    if (document.hidden || studio.pending) return false;
    const state = rooms.room?.round?.state;
    return state !== 'loading' && state !== 'returning' && state !== 'results';
  };
  setMode(mode);
  hud.onQualityChange((next) => {
    hud.hideNotice();
    saveQuality(next);
    setMode(next);
  });

  // Multiplayer: optional. Without a server the status shows "Offline" and everything else works.
  const remotes = new RemotePlayers(scene, stubGround, stubCollision, document.getElementById('labels')!); // the town's ground comes with buildWorld
  // Zombie bots (Phase 3.18.3A): drawn from the server's snapshots; none in the normal game.
  const bots = new BotCrowd(scene, stubGround);
  // Enemy health bars (Phase 3.21.7): over an opponent's head for a moment after a hit or while the crosshair is on them.
  const bars = new OverheadBars(document.getElementById('labels')!, () => (input.touchUi ? 3 : 5)); // a crowd shows the targeted foe's bar first (Phase 3.21.7A)
  const barKey = (id: number) => (isBotId(id) ? `b${id}` : `p${id}`);
  // Survival (Phase 3.19.1): the match HUD (Phase 3.19.3: health, zombies left); empty outside a Survival game.
  const survivalHud = new SurvivalHud(app);
  // Survival's boss waves (Phase 3.19.9): the boss bar, and his slam warning, aura, rise and slam jump in the world.
  const bossHud = new BossHud(app);
  const bossFx = new BossFx(scene);
  bots.liftOf = (id, now) => bossFx.lift(id, now);
  /** What the boss just did (Phase 3.19.9), played once: bursts where it happened, a sound, and a banner for his rage and his fall. */
  const bossMoment = (ev: BossEvents, b: BossState, s: SurvivalState, t: number): void => {
    const name = BOSS_NAMES[b.kind] ?? 'boss';
    const at = bots.positionOf(b.id);
    const feet = at ? { x: at.x, y: bots.groundAt(at.x, at.z), z: at.z } : null;
    if (ev.rise && feet) {
      speciesFx.bossRise(feet.x, feet.y, feet.z);
      audio.special('zombie-stomp', false, feet, feet);
    }
    if (ev.windup) audio.round('tick'); // the ring is marked: a warning beep
    if (ev.slam) {
      const p = { x: ev.slam.x, y: bots.groundAt(ev.slam.x, ev.slam.z), z: ev.slam.z };
      speciesFx.bossSlam(p.x, p.y, p.z, ev.slam.r);
      audio.special('zombie-stomp', false, p, p);
    }
    if (ev.summon && feet) {
      speciesFx.bossSummon(feet.x, feet.y, feet.z, SURVIVAL.boss.summon.maxDistance);
      audio.convert(false, { x: feet.x, y: feet.y + 1, z: feet.z });
    }
    if (ev.rage) {
      if (feet) speciesFx.bossRage(feet.x, feet.y, feet.z);
      survivalHud.announce(`🔥 The ${name} is enraged!`, 'He is faster, and his slams and summons come sooner', t, 3, '', 'rage');
      audio.round('warning-10');
    }
    if (ev.down) {
      const left = Math.max(0, s.goal - s.defeated);
      survivalHud.announce(`👑 The ${name} has fallen!`, `Defeated in ${playedClock(b.ms ?? 0)}`, t, 4.5, left > 0 ? `Finish the wave: ${left} zombie${left === 1 ? '' : 's'} left` : '', 'boss');
      audio.round('award');
    }
  };
  // Survival's between-wave upgrade cards (Phase 3.19.6): the server offers them and decides every pick.
  const upgradePicker = new UpgradePicker(app, (wave, id) => net.pickUpgrade(wave, id));
  /**
   * The cards freed the captured mouse so they can be clicked (desktop). Until the mouse is captured again, the free cursor is
   * not the pause menu's cue (Escape opens it); a choice made with the mouse captures it again (the click is the gesture).
   */
  let pickerCursor = false;
  /** The offer (its wave) for which the mouse was freed already: once per offer. */
  let pickerFreedFor = 0;
  upgradePicker.onChosen = () => capture();
  // With the cursor freed for the cards, Escape opens the pause menu (the browser's own Escape only frees a captured mouse).
  keyboard.onPress('Escape', () => {
    if (pickerCursor && playing && !mouse.locked) menuForced = true;
  });
  /** Our zombie defeats in this Survival match (our score line). */
  const myDefeats = () => net.me?.ko ?? 0;
  let scoreVersion = -1;
  let scoreboardShown = false;
  let scoreboardVersion = -1;
  const stars = new StarBursts(scene);
  // Species abilities (Phase 3.16): pooled rings and sparkles, and effects that wait for an impact.
  const speciesFx = new SpeciesFx(scene);
  const weaponFx = new WeaponFx(scene, speciesFx); // Survival's plasma bolts and lightning (Phase 3.21.8)
  const pendingFx: { at: number; run: () => void }[] = [];
  const later = (seconds: number, run: () => void) => pendingFx.push({ at: performance.now() / 1000 + seconds, run });
  /** The primary's effect at the moment of impact, from where the player is then. */
  /**
   * How far an Energy Pulse from feet (x, y, z) facing `yaw` reaches for a player on `team` (Phase 3.20): the range, cut at the first
   * solid at the pulse's height. The click sends it (the server cuts its hit check there) and every page draws the pulse to it.
   * Free-for-All keeps the base reach as before, unmeasured.
   */
  const pulseReach = (x: number, y: number, z: number, yaw: number, team: TeamId | null, mods: UpgradeMods = NO_MODS): number => {
    // Survival's Long Reach (Phase 3.19.6, ours only: `mods` are the server's levels for us) on the strength-adjusted reach, once.
    const range = upgradedRange(primaryRange('energy-pulse', team), mods);
    if (range === PRIMARIES['energy-pulse'].range || !town) return range;
    return Math.min(range, town.collision.raycastSolid(x, y + PULSE_HEIGHT, z, Math.sin(yaw), Math.cos(yaw), range));
  };
  /** Survival's Plasma and Arc Blasters (Phase 3.21.8): the weapon in hand, or null (the Energy Pulse and everything else work as before). */
  const shotWeapon = (primary: string): WeaponDef | null => (primary === DEFAULT_WEAPON ? null : weaponOf(primary));
  /** How far a shot from feet (x, y, z) towards `yaw` gets: `range`, cut at the first solid at the height attacks travel. The click sends it. */
  const shotReach = (x: number, y: number, z: number, yaw: number, range: number): number =>
    town ? Math.min(range, town.collision.raycastSolid(x, y + PULSE_HEIGHT, z, Math.sin(yaw), Math.cos(yaw), range)) : range;
  const muzzle = new Vector3();
  /** The middle of a zombie's body (bigger ones higher up), as shown now; null once it is gone. */
  const bodyOf = (id: number): { x: number; y: number; z: number } | null => {
    const h = bots.headOf(id);
    return h ? { x: h.x, y: h.y - 0.95 * h.scale, z: h.z } : null;
  };
  /** Our own weapon's muzzle, or the same spot beside the body if it is not in hand yet. */
  const muzzleFrom = (s: { position: { x: number; y: number; z: number } }, yaw: number, known: boolean): { x: number; y: number; z: number } =>
    known ? { x: muzzle.x, y: muzzle.y, z: muzzle.z } : { x: s.position.x + Math.sin(yaw) * 0.5, y: s.position.y + PULSE_HEIGHT, z: s.position.z + Math.cos(yaw) * 0.5 };
  /**
   * Draws a plasma bolt: to the zombie it will hit (it follows it), else to the wall or the end of the range. Phase 3.21.9: `targets` are all
   * the zombies in its way, nearest first; it goes through them, and on past the last one if it is `through`. `extra`: Twin Shot's second bolt.
   */
  const plasmaFx = (from: { x: number; y: number; z: number }, feet: { x: number; y: number; z: number }, yaw: number, reach: number, wall: boolean, targets: readonly number[], through: boolean, extra = false): void => {
    const last = through ? -1 : targets.at(-1) ?? -1;
    const body = last >= 0 ? bodyOf(last) : null;
    const end = body ?? { x: feet.x + Math.sin(yaw) * reach, y: feet.y + PULSE_HEIGHT, z: feet.z + Math.cos(yaw) * reach };
    const stops = (body ? targets.slice(0, -1) : targets).flatMap((id) => {
      const at = bodyOf(id);
      return at ? [{ d: Math.hypot(at.x - from.x, at.z - from.z), body: () => bodyOf(id) }] : [];
    });
    weaponFx.bolt(from, end, WEAPONS['plasma-blaster'].projectileSpeed, !!body || wall, body ? () => bodyOf(last) : null, stops, extra ? 0.7 : 1);
  };
  /** Where each player's last Energy Pulse was drawn from (by their state object): its echo comes from the same spot. */
  const pulsedAt = new WeakMap<object, { x: number; y: number; z: number }>();
  const primaryFx = (primary: string, s: { position: { x: number; y: number; z: number }; yaw: number; down: boolean } | null, team: TeamId | null, mods: UpgradeMods = NO_MODS) => {
    if (!s || s.down) return;
    if (primary === 'energy-pulse') {
      const { x, y, z } = s.position;
      pulsedAt.set(s, { x, y, z });
      speciesFx.pulse(x, y, z, s.yaw, pulseReach(x, y, z, s.yaw, team, mods), mods.coneFactor);
    }
    else if (primary === 'zombie-swipe') speciesFx.swipe(s.position.x, s.position.y, s.position.z, s.yaw);
  };
  // A bot's swipe: the zombie swipe's sound, and its effect at the moment of impact (as for a zombie player).
  bots.onSwipe = (_id, s) => {
    audio.remoteSwing(() => s.position, false, 'zombie-swipe');
    later(PRIMARIES['zombie-swipe'].impactMs / 1000, () => primaryFx('zombie-swipe', s, null));
  };
  // Power-ups (Phase 3.5): collectibles in the town and the local player's ability effects.
  const collectibles = new Collectibles(scene);
  const localFx = new AbilityEffects();
  scene.add(localFx.object);
  /** Seconds left of [speed, jump, shield, flame] for the local player, refreshed every frame. */
  const abilityLeft = ABILITY_KINDS.map(() => 0);
  /** The HUD's chips: the abilities, then the mystery crates' boosts (Phase 3.21.11: damage, speed, rapid fire). Seconds left, and full lengths. */
  const chipLeft = [...abilityLeft, ...BOOST_IDS.map(() => 0)];
  const chipTotal = chipLeft.map(() => 0);
  /** Survival's mystery crates in the town (Phase 3.21.11). */
  const crates = new MysteryCrates(scene);
  const rewardColors = Object.fromEntries(CRATE_REWARD_IDS.map((id) => [id, new Color(CRATE_REWARD_DEFS[id].color)])) as Record<CrateRewardId, Color>;
  const localFlame = createFlameEmitter();
  remotes.flames = flames;

  // --- Snowballs (Phase 3.10) -------------------------------------------------------------
  /**
   * How far a snowball thrown from feet (x, y, z) towards `yaw` gets before a wall, a trunk, a
   * large prop, a roof or the ground (m along its path from the thrower's centre, at most the range).
   * Sent with the throw: the server can't see the map.
   */
  const snowballStop = (x: number, y: number, z: number, yaw: number): number => {
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const bx = x + Math.cos(yaw) * SNOWBALLS.handSide, bz = z - Math.sin(yaw) * SNOWBALLS.handSide;
    const handY = y + SNOWBALLS.handUp;
    const STEP = 0.4;
    for (let s = 0; s < SNOWBALLS.range; ) {
      const s2 = Math.min(SNOWBALLS.range, s + STEP);
      // Walls etc. at the segment's mean height (the arc changes little over 0.4 m).
      const hit = town.collision.raycastSolid(bx + dx * s, handY + snowballHeight((s + s2) / 2), bz + dz * s, dx, dz, s2 - s);
      if (hit < s2 - s) return s + hit;
      const y2 = handY + snowballHeight(s2);
      if (y2 - SNOWBALLS.radius < floorAt(bx + dx * s2, bz + dz * s2, y2)) return s2; // the ground, a roof or a prop's top
      s = s2;
    }
    return SNOWBALLS.range;
  };
  let throwReadyAt = 0;
  let localThrows = 0;
  /**
   * Throws a snowball where the camera looks (horizontally), turning the character that way. Drawn
   * at once; the server decides whether it hits. Offline it just flies here.
   */
  const requestThrow = (aimYaw?: number): { seq: number; stop: number } | null => {
    const t = performance.now() / 1000;
    if (!playing || !controller.enabled || snowNow() <= 0 || t < throwReadyAt) return null;
    throwReadyAt = t + SNOWBALLS.throwCooldownMs / 1000;
    const yaw = wrapAngle(aimYaw ?? aimYawNow()); // toward where the crosshair points 
    state.yaw = yaw;
    controller.aimYaw = yaw;
    controller.faceAim(SNOWBALLS.throwCooldownMs / 1000); // hold the throw's aim so the player can strafe mid-throw (Phase 3.21.6)
    state.throwTime = 0;
    const p = state.position;
    const stop = Math.round(snowballStop(p.x, p.y, p.z, yaw) * 100) / 100;
    let seq = net.throwSnowball(yaw, stop);
    if (seq < 0) {
      net.snow = Math.max(0, net.snow - 1); // offline: kept here
      seq = -1 - ++localThrows;
    }
    snowballs.launch(-1, meId(), seq, p.x, p.y, p.z, yaw, stop, SNOWBALLS.releaseMs / 1000, t);
    audio.toss(); // once, now (the server's echo of our throw is silent)
    if (net.snow === 0) {
      hud.snowToast('Out of snowballs: refill at a snow pile', true);
      audio.inventory('empty');
    }
    return { seq, stop };
  };
  /** Supply point in reach this frame (-1: none). */
  let nearSupply = -1;
  let refillReadyAt = 0;
  /** E, or the prompt button: refill at the supply in reach (a short cooldown stops accidental spam). */
  const tryRefill = (): boolean => {
    if (!playing || welcome.visible || welcome.editing || net.game.down || nearSupply < 0) return false;
    if (net.snow >= SNOWBALLS.capacity) {
      hud.snowToast('Snowballs full', true);
      audio.inventory('full');
      return false;
    }
    const t = performance.now() / 1000;
    if (t < refillReadyAt) return false;
    refillReadyAt = t + SNOWBALLS.refillCooldownMs / 1000;
    if (!net.refill(nearSupply)) {
      // Offline: refill here.
      net.snow = SNOWBALLS.capacity;
      const s = supplies.position(nearSupply)!;
      snowballs.refillPuff(s.x, s.y, s.z);
      hud.snowToast('Snowballs refilled!');
      audio.refill(true, null);
    }
    return true;
  };
  /** A mystery crate in reach this frame (Phase 3.21.11; 0: none), and what E or Interact would do with it. */
  let nearCrateId = 0;
  let cratePrompt: keyof typeof CRATE_PROMPTS = 'open';
  /** E, the prompt or Interact by a crate: the server says whether we may, and opens it if we stay. */
  const tryCrate = (): boolean => {
    if (!nearCrateId) return false;
    if (cratePrompt !== 'open' || !playing || welcome.visible || welcome.editing || net.game.down || net.paused || frozen()) return true;
    void net.openCrate(nearCrateId).then((r) => {
      if (!r.ok && r.code === 'busy') hud.snowToast('Someone is opening it', true);
    });
    return true;
  };
  keyboard.onPress('KeyE', () => void (tryCrate() || tryRefill()));
  hud.onRefillClick(() => {
    if (!tryCrate()) tryRefill();
    if (lockHintOn()) mouse.capture(); // back to the game after a click on the prompt
  });
  /**
   * The touch controls' contextual button (Phase 3.16.2): refill at a snow pile in reach, or knock
   * over a standing snowman nearby (a click on it does that with a mouse). Only one is offered.
   */
  let nearSnowman = -1;
  input.on('interact', () => {
    if (tryCrate()) return;
    if (nearSupply >= 0) void tryRefill();
    else if (nearSnowman >= 0 && playing && !net.game.down && !frozen()) {
      if (!net.hitSnowman(nearSnowman)) christmas.snowmen.knock(nearSnowman, 0);
      nearSnowman = -1;
    }
  });
  const releaseIn = (elapsedMs: number) => SNOWBALLS.releaseMs / 1000 - elapsedMs / 1000;
  const nameOf = (id: number) => (isBotId(id) ? 'A zombie' : isolate(net.roster.get(id)?.name ?? 'Someone'));
  let wasConnected = false;
  const net: Multiplayer = new Multiplayer(state, remotes, {
    onLink: (connected, error) => lobby.setLink(connected ? 'connected' : error ? 'offline' : 'connecting', error),
    onStatus: (status, count, you) => {
      hud.setConnection(status, count, you ? { name: you.name, swatch: bodySwatch(look.body) } : null);
      scoreVersion = -1; // refresh the personal score
      // Lost the server: sounds following remote players stop (music and ambience go on).
      if (wasConnected && status !== 'connected') audio.disconnected();
      wasConnected = status === 'connected';
    },
    onWelcome: (you, first) => {
      bars.clear(); // a new world: nobody's health carries over
      // The room made the name unique: say so once per room (kept as is on refreshes, reconnects and rematches).
      const code = rooms.room?.code ?? '';
      if (first && you.name !== nickname && nameNoticeRoom !== code) hud.feed(`${isolate(nickname)} is taken in this room, so you are ${isolate(you.name)}`, true);
      nameNoticeRoom = code;
      // Rounds (Phase 3.15): our page shows this round's world; the countdown waits for that (one frame drawn).
      const round = rooms.room?.round;
      // (Phase 3.18.2B: this runs once the town is here; the round's countdown also wants its sounds, but never waits long.)
      if (round?.state === 'loading') void audio.essentialWithin(2000).then(() => requestAnimationFrame(() => rooms.loaded(round.id)));
      // Entering a room's game (not a reconnect): start at the spawn spot the server assigned.
      if (first) {
        placeOnGround(you.x, you.z);
        state.yaw = you.yaw;
        state.velocity.x = state.velocity.z = 0;
        follow.placeBehind(you.yaw);
        follow.snap();
      }
      // Teams (Phase 3.16): our team's look, marker and abilities; team mates and opponents marked.
      applyTeam(you.look);
      if (!playing) enterGame();
    },
    // Knockout game: stars where the tagged player stood, and a line in the feed.
    onKnockout: (victim, by) => {
      const me = net.you?.id;
      bars.forget(barKey(victim)); // defeated: its bar goes with it
      const t = performance.now() / 1000;
      const p = victim === me ? state.position : remotes.positionOf(victim);
      if (p) stars.play(p.x, p.y, p.z, t);
      audio.knockout(p, victim === me, by === me);
      if (by === me && victim !== me) crosshair.hit(); // our tag landed: the reticle's hit marker (Phase 3.21.6)
      // Survival (Phase 3.19.3): a player whose health ran out is down until the wave is cleared.
      if (net.survival) {
        hud.feed(victim === me ? 'You are down! Your team must clear the wave.' : `${nameOf(victim)} is down!`, victim === me);
        return;
      }
      // Phase 3.10: a knockout right after a snowball hit on the same player was that snowball.
      const ball = net.lastSnowHit.victim === victim && t - net.lastSnowHit.at < 1;
      const text = ball
        ? by === me ? `You hit ${nameOf(victim)} with a snowball! ★` : victim === me ? `${nameOf(by)} hit you with a snowball` : `${nameOf(by)} snowballed ${nameOf(victim)}`
        : by === me ? `You tagged ${nameOf(victim)}! ★` : victim === me ? `${nameOf(by)} tagged you` : `${nameOf(by)} tagged ${nameOf(victim)}`;
      hud.feed(text, by === me || victim === me);
    },
    onLocalRespawn: (x, z, yaw) => {
      placeOnGround(x, z);
      state.yaw = yaw;
      state.velocity.x = state.velocity.z = 0;
      follow.placeBehind(yaw);
      follow.snap();
      audio.respawn(null, true);
    },
    onRemoteRespawn: (_id, x, z) => audio.respawn({ x, y: town.heightfield.sample(x, z), z }, false),
    onRemoteSwing: (id) => {
      const blaster = remotes.hasAbility(id, 3, performance.now() / 1000);
      const kit = remotes.kitOf(id);
      const primary = kit?.primary ?? 'energy-pulse';
      audio.remoteSwing(() => remotes.positionOf(id), blaster, primary);
      if (!blaster && primary !== 'axe') later(PRIMARIES[primary].impactMs / 1000, () => primaryFx(primary, remotes.stateOf(id), kit?.team ?? null));
    },
    // Survival's Plasma and Arc Blasters (Phase 3.21.8): the shot as the server decided it. Our own bolt already flies (drawn when we shot);
    // the lightning, ours too, waits for this message, so it only ever jumps between zombies that were really hit.
    onShot: ([by, index, yaw, reach, targets, flags = 0], mine) => {
      const w = WEAPONS[WEAPON_IDS[index]];
      const s = mine ? state : remotes.stateOf(by);
      if (!w || !s || s.down) return;
      const extra = (flags & SHOT_EXTRA) !== 0; // Echo Pulse, Twin Shot (Phase 3.21.9): drawn from this message on every page
      if (extra) audio.extraShot(w.id, mine ? null : () => remotes.positionOf(by));
      if (w.id === 'energy-pulse') {
        const at = pulsedAt.get(s) ?? s.position;
        speciesFx.pulse(at.x, at.y, at.z, yaw, reach, mine ? net.mods.coneFactor : 1, true);
        return;
      }
      const from = muzzleFrom(s, yaw, mine ? character.muzzleOrigin(muzzle) : remotes.muzzleOf(by, muzzle));
      if (w.id === 'plasma-blaster') {
        if (!mine || extra) plasmaFx(from, s.position, yaw, reach, reach < (mine ? upgradedRange(w.range, net.mods, w.maxRange) : w.range) - 0.01, targets, (flags & SHOT_THROUGH) !== 0, extra);
      } else if (w.id === 'arc-blaster') {
        if (!mine) speciesFx.muzzle(from.x, from.y, from.z, Math.sin(yaw), Math.cos(yaw), FX_COLORS.arc, FX_COLORS.arcEdge);
        let at = from;
        targets.forEach((id, i) => {
          const body = bodyOf(id);
          if (!body) return;
          const power = Math.max(0.25, 1 - i * 0.3); // four and five with Extended Chain (Phase 3.21.9)
          weaponFx.arc(at, body, power);
          if (i === 0) weaponFx.arc(at, body, 0.4);
          speciesFx.arcHit(body.x, body.y, body.z, power);
          at = body;
        });
        if (at === from) { // nothing hit: it fizzles out ahead of the weapon
          const d = Math.min(3.2, Math.max(0.6, reach));
          for (const side of [-0.16, 0.16]) weaponFx.arc(from, { x: s.position.x + Math.sin(yaw + side) * d, y: from.y - 0.1, z: s.position.z + Math.cos(yaw + side) * d }, 0.35);
        }
      }
    },
    // Zombie bots (Phase 3.18.3A): the world:init list replaces what is shown; later snapshots update it.
    onBots: (msg, init) => {
      if (init) bots.clear();
      bots.apply(msg, performance.now() / 1000);
      // A full list says how hurt each zombie is: a page that joined or reconnected late shows the true bar for a zombie it has not seen hit.
      if (msg.full) for (const w of msg.bots) if (w[8] !== undefined && w[7] !== undefined && bossAt(w[7]) === null && !bars.known(barKey(w[0]))) bars.note(barKey(w[0]), w[8], 100);
    },
    onBotsReset: () => { bots.clear(); bars.clear(); },
    // Survival: the server's match state (the HUD follows it); a wave starting or ending has its cue.
    onSurvival: (s, prev, init) => {
      const t = performance.now() / 1000;
      survivalHud.set(s, t);
      bots.setGolden(s?.event?.golden ?? 0); // the Golden Zombie event (Phase 3.21.10)
      // The boss (Phase 3.19.9): his bar, and what he just did (nothing is replayed for a page that arrives mid-fight).
      const boss = s?.phase === 'wave' ? s.boss ?? null : null;
      bossHud.set(boss, !!s?.paused, t);
      const ev = bossFx.set(boss, !!s?.paused, t, init);
      if (boss && s) bossMoment(ev, boss, s, t);
      if (!s || init) return;
      if (s.phase === 'wave' && s.wave > 0 && s.wave !== prev?.wave) audio.round('go');
      else if (s.phase === 'intermission' && prev?.phase === 'wave') audio.round('victory', isMilestone(s.wave) ? undefined : 'alien'); // a milestone (Phase 3.19.8): the full fanfare
      else if (s.phase === 'defeat' && prev?.phase !== 'defeat') audio.round('end');
    },
    // Survival (Phase 3.19.3): health. A hit flashes red and thumps; a recovery (intermission, Full Health, returning) glows green.
    // Phase 3.21.7: in every mode, and the opponents' health too: their bar shows for a moment, they flinch, and our own hits are confirmed by the server.
    onHealth: ([id, hp, , cause, by], mine) => {
      const p = mine ? state.position : remotes.positionOf(id);
      if (cause === 'hit') {
        if (mine) {
          survivalHud.pulse('hit');
          if (p) audio.puff('hit', p.x, p.y + 1, p.z);
        } else if (remotes.isFoe(id)) { // an opponent took a hit (a team mate hurt by a zombie in Survival is not shown)
          if (p) audio.puff('hit', p.x, p.y + 1, p.z);
          if (hp > 0) {
            remotes.flinch(id);
            const h = net.healthOf(id);
            if (h) {
              bars.note(barKey(id), h.hp, h.max);
              bars.flash(barKey(id), performance.now() / 1000, COMBAT.bars.hurtMs / 1000);
            }
            if (by === net.you?.id) crosshair.hit(); // our attack landed: the server's word, shown on the reticle (the knockout that follows has its own)
          }
        }
        return;
      }
      if (!mine) { const h = net.healthOf(id); if (h) bars.note(barKey(id), h.hp, h.max); } // healed: the bar's value follows
      if (cause === 'regen') return; // Regeneration / Recovery (Phase 3.19.6): small, frequent top-ups; the bar just follows
      if (p && cause !== 'revive') speciesFx.convert(p.x, p.y, p.z); // the green burst: health coming back
      if (mine) survivalHud.pulse('healed'); // the bar glows (the banner already says the wave is cleared)
    },
    // Survival (Phase 3.19.3): a player's attack hit a zombie. It flinches; a defeated one pops in a green burst with stars.
    onZombieHit: ([id, hp, max, by, , defeated, effects = 0, knock]) => {
      const t = performance.now() / 1000;
      const boss = id === bossHud.id;
      if (boss) bossHud.hit(id, hp, max); // the boss bar follows every hit (Phase 3.19.9)
      else if (defeated) bars.forget(barKey(id));
      else { bars.note(barKey(id), hp, max); bars.flash(barKey(id), t, COMBAT.bars.hurtMs / 1000); } // an ordinary zombie's bar (the boss has his own)
      const at = bots.hit(id, defeated === 1, t);
      const mine = by === net.you?.id;
      const crit = (effects & HIT_CRIT) !== 0;
      if (mine) crosshair.hit(crit); // our attack connected: the reticle's hit marker (Phase 3.21.6)
      if (!at) return;
      if (boss && defeated) speciesFx.bossFall(at.x, at.y, at.z); // his fall: gold and green (the banner comes with the state)
      if (effects & HIT_FROST) speciesFx.frost(at.x, at.y, at.z); // Frost Touch (Phase 3.19.6): an icy ring where the zombie was slowed
      if (effects & HIT_SHOCK) speciesFx.shock(at.x, at.y, at.z); // Paralysis (Phase 3.21.9)
      if (crit) speciesFx.crit(at.x, at.y + 0.9, at.z); // Critical Charge
      if (typeof knock === 'number' && knock > 0 && !defeated) { // Energy Pulse knockback (Phase 3.21.7): the zombie itself is moved by the server; this is the puff
        const from = by === net.you?.id ? state.position : remotes.positionOf(by);
        const dx = from ? at.x - from.x : 0, dz = from ? at.z - from.z : 1, len = Math.hypot(dx, dz) || 1;
        speciesFx.shove(at.x, at.y, at.z, dx / len, dz / len);
      }
      if (defeated) {
        stars.play(at.x, at.y, at.z, t);
        speciesFx.convert(at.x, at.y, at.z);
        audio.convert(false, { x: at.x, y: at.y + 1, z: at.z });
        if (mine) audio.knockout(null, false, true); // the scoring chime
        if (effects & HIT_GOLD) { // the Golden Zombie (Phase 3.21.10): the health itself comes with player:health
          speciesFx.crit(at.x, at.y + 0.9, at.z);
          audio.respawn(mine ? null : { x: at.x, y: at.y + 1, z: at.z }, mine);
          const { icon, name } = WAVE_EVENT_DEFS['golden-zombie'];
          hud.feed(mine ? `${icon} ${name} defeated: full health!` : `${nameOf(by)} defeated the ${name}`, mine);
        }
      } else {
        audio.puff('hit', at.x, at.y + 1, at.z);
      }
    },
    // Survival upgrades (Phase 3.19.6): our levels and cards (the modifiers in net.mods are already updated).
    onUpgrades: (u, prev) => upgradePicker.set(u, prev),
    // Energy Pulse knockback (Phase 3.21.7): the server decided; our page moves us (smoothly, through the usual collision) and everyone sees the puff.
    onKnock: ([id, dx, dz, dist, ms], mine) => {
      if (mine && worldReady && playing && !net.game.down) controller.knock(dx, dz, dist, ms);
      const p = mine ? state.position : remotes.positionOf(id);
      if (p) speciesFx.shove(p.x, p.y, p.z, dx, dz);
    },
    // Special abilities (Phase 3.16): effects and sounds for everyone; ours also moves or animates us.
    onSpecial: (m, mine) => onSpecialUsed(m, mine),
    onSpecialRefused: (ms) => {
      const k = net.kit.special;
      if (!k) return;
      hud.snowToast(ms > 0 ? `${SPECIALS[k].name} ready in ${Math.ceil(ms / 1000)} s` : `Can't ${k === 'teleport' ? 'teleport there' : 'stomp now'}`, true);
    },
    onPowerupsReset: (list) => {
      collectibles.sync(list);
      miniPowerups.clear();
      for (const c of list) miniPowerups.set(c[0], { kind: c[1], x: c[2], z: c[4] });
    },
    onSnowmenReset: (list) => christmas.snowmen.reset(list),
    onSnowman: (id, elapsedMs) => void christmas.snowmen.knock(id, elapsedMs),
    // Snowballs (Phase 3.10).
    onSnowballsReset: (list) => {
      const t = performance.now() / 1000;
      snowballs.clear();
      for (const m of list) snowballs.launch(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], releaseIn(m[9]), t);
    },
    onSnowballThrown: (m, mine) => {
      // Our own is drawn since the click: it only gets its server id (never drawn twice).
      if (mine) snowballs.confirm(m[1], m[2], m[0]);
      else {
        snowballs.launch(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], releaseIn(m[9]), performance.now() / 1000);
        audio.toss({ x: m[3], y: m[4] + 1, z: m[5] });
      }
    },
    onSnowballHit: ([id, victim, x, y, z]) => snowballs.serverHit(id, victim, x, y, z),
    onRefilled: (_id, supply, _count, mine) => {
      const s = supplies.position(supply);
      if (s) snowballs.refillPuff(s.x, s.y, s.z);
      if (mine) hud.snowToast('Snowballs refilled!');
      audio.refill(mine, s);
    },
    onPowerupSpawned: (c) => {
      collectibles.add(c);
      miniPowerups.set(c[0], { kind: c[1], x: c[2], z: c[4] });
    },
    onPowerupsGone: (ids) => { for (const id of ids) { collectibles.remove(id); miniPowerups.delete(id); } },
    // Survival's mystery crates (Phase 3.21.11). On the mini-map they share the power-ups' list under negative ids.
    onCratesReset: (list) => {
      for (const id of crates.list.keys()) miniPowerups.delete(-id);
      crates.reset(list);
      for (const c of list) miniPowerups.set(-c[0], { kind: 'crate', x: c[1], z: c[3] });
    },
    onCrateSpawned: (c) => {
      crates.add(c);
      miniPowerups.set(-c[0], { kind: 'crate', x: c[1], z: c[3] });
      audio.crate('appear', { x: c[1], y: c[2], z: c[3] });
    },
    onCrateOpening: (id, player) => {
      crates.opening(id, player);
      const c = crates.list.get(id);
      if (c && player) audio.crate('rattle', c, player === net.you?.id);
    },
    onCratesGone: (ids) => { for (const id of ids) { crates.gone(id); miniPowerups.delete(-id); } },
    onCrateOpened: ([id, by, reward, ms, up, level], mine) => {
      const c = crates.list.get(id);
      crates.opened(id, reward);
      miniPowerups.delete(-id);
      const def = CRATE_REWARD_DEFS[reward];
      if (c) {
        speciesFx.crateOpen(c.x, c.y, c.z, rewardColors[reward]);
        audio.crate('open', c, mine);
      }
      const upgrade = up && isUpgradeId(up) ? `${UPGRADE_DEFS[up].name} Lv ${level}` : '';
      if (mine) hud.feed(`${def.name}! ${upgrade || rewardText(reward, ms)}`, true);
      else hud.feed(`${nameOf(by)} opened a crate: ${upgrade || def.name}`, false);
    },
    onPowerupTaken: (id, was, by, ability, durationMs) => {
      // Heard at the pickup spot (the taker's interpolated position can still lag behind).
      const spot = collectibles.list.get(id);
      miniPowerups.delete(id);
      collectibles.collect(id, performance.now() / 1000);
      if (ability === 'health') {
        // Survival's Full Health (Phase 3.19.3): the recovery chime; the green burst comes with player:health.
        const mine = by === net.you?.id;
        audio.respawn(mine ? null : spot ? { x: spot.x, y: spot.y + 1, z: spot.z } : remotes.positionOf(by), mine);
        hud.feed(mine ? 'Full Health!' : `${nameOf(by)} got Full Health`, mine);
        return;
      }
      audio.powerup(ability, was, by === net.you?.id, spot ? { x: spot.x, y: spot.y, z: spot.z } : remotes.positionOf(by));
      const name = POWERUP_NAMES[ability];
      const what = was === 'mystery' ? `Mystery Box: ${name}` : name;
      const tip = ability === 'flame' ? ' Click for magic flames' : '';
      if (by === net.you?.id) hud.feed(`${what}! ${Math.round(durationMs / 1000)} s.${tip}`, true);
      else hud.feed(`${nameOf(by)} got ${was === 'mystery' ? 'a Mystery Box: ' + name : name}`, false);
    },
    // Only if the server's rules differ from this page's (e.g. an older cached page): ask again.
    onNameRejected: () => {
      playing = false;
      offlineExplore = false;
      if (mouse.locked) document.exitPointerLock();
      hud.setLockHint(false);
      lobby.hide();
      rooms.reset();
      welcome.show(nickname, look, 'The server did not accept this nickname. Please choose another.');
    },
  });

  // --- Rooms and the lobby (Phases 3.13–3.14) -------------------------------------------------
  const rooms = new RoomClient(net.socket);
  const studio = new PortraitStudio();
  const lobby = new Lobby(rooms, studio);
  /** The room whose "name taken" notice was shown. */
  let nameNoticeRoom = '';
  // Rounds (Phase 3.15): the round bar, countdown, warnings and results (one for the page).
  const roundUi = new RoundUi(studio, {
    cue: (cue, flavor) => audio.round(cue, flavor),
    lowFx: () => features === 'low',
    onAgain: async () => {
      const reply = await rooms.rematch();
      if (!reply.ok) roundUi.notice(reply.message);
    },
    onLobby: async () => {
      const reply = await rooms.end();
      if (!reply.ok) roundUi.notice(reply.message);
    },
    onLeave: () => void leaveRoom(),
  });
  const $ = (id: string) => document.getElementById(id)!;
  /** Shows the room's code in the HUD and the room actions in the pause menu. */
  const updateRoomUi = () => {
    const room = rooms.room;
    const inRoomGame = playing && !offlineExplore && !!room;
    $('room-chip').hidden = !inRoomGame;
    $('room-chip-code').textContent = room ? `Room ${room.code}` : '';
    $('esc-room').hidden = !inRoomGame;
    $('esc-room').textContent = room ? `Room ${room.code} · ${MODES[room.mode].name}` : '';
    $('esc-end').hidden = !(inRoomGame && rooms.isHost);
    $('esc-end-round').hidden = !(inRoomGame && rooms.isHost && room?.round?.state === 'active');
    roundUi.setVisible(inRoomGame);
    $('esc-leave').hidden = !(inRoomGame || (playing && offlineExplore));
    $('esc-leave').lastChild!.textContent = offlineExplore ? ' Back to the lobby' : ' Leave room';
  };
  /** The room's game started for us (world:init), or we explore offline: gameplay on, lobby away. */
  const enterGame = () => {
    playing = true;
    menuForced = false;
    lobby.hide();
    if (welcome.visible) welcome.hide(); // e.g. still customizing when the host started
    settingsSheet.close();
    audioPanels[0].setOpen(false);
    hud.setLockHint(lockHintOn() && !mouse.locked);
    updateRoomUi();
  };
  /** Back from the game to the lobby: the room's lobby, or the mode cards if we are in no room. */
  const exitGame = () => {
    if (!playing) return;
    playing = false;
    offlineExplore = false;
    menuForced = false;
    if (welcome.editing) welcome.hide();
    if (mouse.locked) document.exitPointerLock();
    hud.setLockHint(false);
    net.leaveWorld();
    applyTeam(null);
    state.velocity.x = state.velocity.z = 0;
    lobby.open();
    updateRoomUi();
  };
  rooms.onState = (room, previous) => {
    refreshTownUi(); // a started round waits for the town (the loader card), a lobby does not
    roundUi.setRoom(room?.phase === 'playing' ? room : null);
    // A running game: world:init (right after this) brings us in.
    if (room && room.phase === 'playing') {
      // Play Again: a new round with a fresh world. Forget the last one; its world:init follows.
      if (playing && !offlineExplore && previous?.round && room.round && previous.round.id !== room.round.id) net.leaveWorld();
      lobby.update(room);
      updateRoomUi();
      return;
    }
    // Back in the room's lobby (the host ended the game), out of the room, or the room is gone.
    if (playing && !offlineExplore) {
      exitGame();
      if (!room && previous && !leaving) lobby.notice('You are no longer in the room: it closed, or your place expired.');
    }
    leaving = false;
    // Team modes (Phase 3.16): the lobby's own portrait shows the team species' look.
    const me = room?.members.find((x) => x.id === room.you);
    lobby.setProfile(nickname, me?.team ? sanitizeLook(me.look) : look);
    lobby.update(room);
    updateRoomUi();
  };
  rooms.onHost = (change) => {
    const text = rooms.room && change.id === rooms.room.you ? 'You are now the host' : `${change.name} is now the host`;
    if (playing) hud.feed(text, rooms.room?.you === change.id);
    else lobby.toast(text);
    updateRoomUi();
  };
  rooms.onError = (error) => {
    // In a room's game: the game's feed. Otherwise (the lobby, or a refused quick play about to
    // fall back to it): the lobby's notice.
    if (playing && rooms.room) hud.feed(error.message, true);
    else lobby.toast(error.message);
  };
  /** We asked to leave (no "room closed" notice when the room state goes). */
  let leaving = false;
  const leaveRoom = async () => {
    if (offlineExplore) {
      // Exploring offline: back to the lobby and try the server again.
      exitGame();
      syncSavedLooks();
      net.connect(nickname, look);
      return;
    }
    leaving = true;
    const reply = await rooms.leave();
    if (!reply.ok) {
      // Not connected: leave locally; a fresh session key stops a reconnect from putting us back.
      net.renewSession();
      rooms.reset();
      exitGame();
    }
  };
  $('esc-leave').addEventListener('click', () => void leaveRoom());
  $('esc-end').addEventListener('click', async () => {
    const reply = await rooms.end();
    if (!reply.ok) hud.feed(reply.message, true);
  });
  $('esc-end-round').addEventListener('click', async () => {
    const reply = await rooms.endRound();
    if (!reply.ok) hud.feed(reply.message, true);
  });
  $('room-chip').addEventListener('click', () => {
    // Touch screens and mouse alike: the pause menu with the room actions.
    if (mouse.locked) document.exitPointerLock();
    menuForced = true;
  });
  // The touch controls' pause button (Phase 3.16.2): the same pause menu.
  input.on('pause', () => {
    if (!playing || welcome.visible) return;
    if (mouse.locked) document.exitPointerLock();
    menuForced = true;
  });
  // A phone's interruptions (v0.4.0 mobile review): a call, the app switcher or a locked screen hide the page. On desktop, leaving the
  // game frees the mouse, which opens the pause menu and pauses a solo Survival match; a touch page has no captured mouse, so the
  // menu opens here, as with its pause button. The frame loop that asks the server to pause stops while the page is hidden, so a
  // solo Survival match is asked to pause at once (the server decides, as for the button).
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !input.touchUi || !playing || welcome.visible || resultsShown) return;
    menuForced = true;
    const room = rooms.room;
    if (!offlineExplore && net.survival && room?.round?.state === 'active' && room.members.length === 1) net.wantPause(true);
  });
  lobby.onEditCharacter = () => {
    // Change nickname, species or look: back to the welcome screen (we are in no room here).
    net.disconnect();
    rooms.reset();
    lobby.hide();
    welcome.show(nickname, look);
  };
  lobby.onCustomize = () => {
    // Choosing again (Phase 3.16.1): Ready is withdrawn until the player is back, so the host can't
    // start while someone is still customizing.
    void lobby.unready();
    lobby.hide();
    const me = rooms.me;
    const policy = lobby.policy;
    if (policy === 'team' && me?.team) {
      // Team modes (Phase 3.16): customize the team species' look (the room shows that one).
      welcome.edit(sanitizeLook(me.look), 'locked');
    } else welcome.edit(look, 'free');
  };
  // Free-for-All (Phase 3.16.1): the species choice in the room's character panel. The species'
  // own saved look comes back (each species keeps its look); everyone sees it at once.
  lobby.onSpecies = (species) => {
    const saved = loadLooks();
    saved.looks[look.species] = look;
    saved.species = species;
    saveLooks(saved);
    look = { ...saved.looks[species] };
    character.setAppearance(look);
    net.setLook(look);
    syncSavedLooks();
    lobby.setProfile(nickname, look);
  };
  /** Where this browser remembers the Survival weapon (Phase 3.21.8). */
  const WEAPON_KEY = 'avz.weapon.v1';
  try {
    const kept = localStorage.getItem(WEAPON_KEY);
    if (isWeaponId(kept)) net.savedWeapon = kept;
  } catch { /* the default */ }
  // Survival (Phase 3.21.8): the weapon picked in a room's lobby is remembered for the next room and the next visit.
  lobby.onWeapon = (weapon) => {
    net.savedWeapon = weapon;
    try { localStorage.setItem(WEAPON_KEY, weapon); } catch { /* not remembered */ }
  };
  lobby.onSettings = openSettings;
  lobby.onRetry = () => {
    syncSavedLooks();
    net.connect(nickname, look);
  };
  lobby.onExplore = () => {
    // No server: the town alone (the Phase 2 offline mode). Esc → "Back to the lobby" tries again.
    net.disconnect();
    rooms.reset();
    // Exploring needs the town: at once if it is here, else after the loader card (Phase 3.18.2B).
    whenWorldReady(() => {
      offlineExplore = true;
      enterGame();
      capture(); // (inside the click if the town was ready; else the "Click to play" hint is there)
    });
  };

  welcome.onPlay = (name, chosen) => {
    // The entry card's Play is the first step towards play: on a phone with the Fullscreen API this
    // same tap also goes fullscreen (once; silent if refused). Only a valid nickname gets here.
    display.autoFullscreen();
    nickname = name;
    look = chosen;
    character.setAppearance(look);
    audioPanels[0].setOpen(false);
    follow.placeBehind(state.yaw);
    lobby.setProfile(name, look);
    if (quickplay !== null) {
      // Development and tests: straight into the quick-play room's running game (which needs the town).
      whenWorldReady(() => {
        playing = true;
        capture(); // still inside the Play click / Enter press (if the town was ready)
        hud.setLockHint(lockHintOn() && !mouse.locked);
        syncSavedLooks();
        net.connect(name, look, quickplay);
      });
      return;
    }
    lobby.setLink(net.linked ? 'connected' : 'connecting');
    lobby.open();
    syncSavedLooks();
    net.connect(name, look);
  };
  /**
   * Flame Blaster (Phase 3.6.1): how far the flame gets before a wall, along its axis from the
   * character's centre (at most the range). Sent with the click: the server can't see walls.
   */
  const flameReach = (yaw = state.yaw) => {
    const f = POWERUPS.flame, p = state.position;
    const x = p.x + Math.cos(yaw) * f.nozzleSide, z = p.z - Math.sin(yaw) * f.nozzleSide;
    return town.collision.raycastSolid(x, p.y + f.nozzleUp, z, Math.sin(yaw), Math.cos(yaw), net.flameRange);
  };

  // --- Teams and species abilities (Phase 3.16) ----------------------------------------------
  /** The axe's pace (Free-for-All, and the Flame Blaster in every mode); read from the controller when the town arrives. */
  let AXE_COOLDOWN = 0.5;
  /** Our team in the game we are in (null: Free-for-All, the lobby, offline). */
  const teamNow = () => (playing && !offlineExplore ? net.team : null);
  /** Our saved alien and zombie looks go with every connection (a team mode shows the team's one). */
  const syncSavedLooks = () => {
    const saved = loadLooks();
    saved.looks[look.species] = look;
    net.setSavedLooks(saved.looks.alien, saved.looks.zombie);
  };
  /**
   * Entering a game (`shown`: the look the server shows for us) or leaving it (null): in a team mode
   * the character takes the team species' look (our own saved one, never forced colours), a team
   * marker, and the team's abilities; labels mark team mates and opponents. Back to our own look after.
   */
  const applyTeam = (shown: unknown) => {
    const team = shown ? net.team : null;
    character.setAppearance(team ? sanitizeLook(shown) : look);
    character.setTeam(team);
    remotes.setMyTeam(team);
    state.primary = net.kit.primary;
    state.special = null;
    state.specialTime = NO_SWING;
    specialWasCooling = false;
    net.clearRadar(); // a team change: the opponents' pings no longer apply (Phase 3.16.7)
  };
  let specialWasCooling = false;
  /**
   * Where a Teleport would take us: straight ahead where the camera looks, up to TELEPORT.distance,
   * stopping before the first wall or solid (as walking would), onto the ground or a low surface
   * there, inside the town's bounds. Null if there is no room (closer than TELEPORT.minDistance).
   */
  const teleportTarget = (): { x: number; y: number; z: number; yaw: number } | null => {
    const yaw = aimYawNow(); // toward where the crosshair points
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const p = state.position;
    const r = controller.tuning.radius;
    let reach: number = TELEPORT.distance;
    for (const h of [0.25, 0.8, 1.35]) reach = Math.min(reach, town.collision.raycastSolid(p.x, p.y + h, p.z, dx, dz, TELEPORT.distance + r) - r - 0.08);
    const probe = { x: 0, z: 0 };
    for (let d = reach; d >= TELEPORT.minDistance; d -= 0.25) {
      const x = p.x + dx * d, z = p.z + dz * d;
      const y = controller.supportAt(x, z, p.y + 0.6);
      if (y - p.y > TELEPORT.maxRise || p.y - y > TELEPORT.maxDrop) continue;
      probe.x = x;
      probe.z = z;
      town.collision.resolveCircle(probe, r, y);
      if (Math.hypot(probe.x - x, probe.z - z) > 0.03) continue; // inside something, or out of bounds
      return { x, y, z, yaw };
    }
    return null;
  };
  /** Q: the team's special ability (the server decides; it answers with ability:used or ability:ready). */
  const useSpecial = (): boolean => {
    const k = net.kit.special;
    if (!k || !playing || !controller.enabled || welcome.visible) return false;
    const left = net.specialLeft();
    if (left > 0) {
      hud.snowToast(`${SPECIALS[k].name} ready in ${Math.ceil(left)} s`, true);
      return false;
    }
    if (k === 'teleport') {
      const t = teleportTarget();
      if (!t) {
        hud.snowToast('No room to teleport that way', true);
        return false;
      }
      state.yaw = t.yaw;
      return net.sendSpecial(t.x, t.y, t.z);
    }
    return net.sendSpecial(state.position.x, state.position.y, state.position.z);
  };
  input.on('special', () => void useSpecial());
  /** Someone used a special (the server said so): effects, sound, and our own move or animation. */
  const onSpecialUsed = (m: UsedMessage, mine: boolean) => {
    const [id, kind, x, y, z, , ox, oy, oz] = m;
    const special: SpecialId = kind;
    audio.special(special, mine, { x: ox, y: oy + 1, z: oz }, { x, y: y + 1, z });
    if (special === 'teleport') {
      speciesFx.teleportOut(ox, oy, oz);
      later(TELEPORT.vanishMs / 1000, () => speciesFx.teleportIn(x, y, z));
      if (mine) {
        state.position.x = x;
        state.position.y = state.ground = y;
        state.position.z = z;
        state.velocity.x = state.velocity.z = 0;
        state.vy = 0;
        state.airborne = false;
      }
    } else {
      later(STOMP.impactMs / 1000, () => {
        const s = mine ? state : remotes.stateOf(id);
        if (s && !s.down) speciesFx.stomp(s.position.x, s.position.y, s.position.z);
      });
    }
    if (mine) {
      state.special = special;
      state.specialTime = 0;
    }
  };

  // --- The town: loaded in the background, built when it arrives (Phase 3.18.2B) ----------------------
  const localAudio = { id: -1, character, state };
  const remoteAudio = (visit: Parameters<typeof remotes.forEachCharacter>[0]) => {
    remotes.forEachCharacter(visit);
    bots.forEachCharacter(visit); // zombie bots: the same footsteps as any zombie
  };
  let audioBroken = false;

  /** What is waiting for the town: offline exploration, a quick-play entry. (A running round is read from the room.) */
  const worldWaiters: (() => void)[] = [];
  /** Runs `fn` as soon as the town is ready (at once if it is). The loader card shows while something waits. */
  const whenWorldReady = (fn: () => void) => {
    if (worldReady) fn();
    else {
      worldWaiters.push(fn);
      refreshTownUi();
    }
  };
  /** The town's loading, as the loader card and the chip show it (null: not started, or done). */
  let townProgress: LoadProgress | { stage: 'compile'; loaded: number; total: number } | null = null;
  let townLoadStartedAt = 0;
  let mapUrl = '';
  let loaderUp = false;
  /** The town could not be loaded or built: the error card is showing and nothing else may replace it. */
  let townFailed = false;
  /** Shows the failure for good (see `refreshTownUi`): the progress chip goes, and the error card takes the loader. */
  const failTown = (title: string, detail: string) => {
    townFailed = true;
    loaderUp = false;
    hud.setTownChip(null);
    hud.showError(title, detail);
  };
  /** Something needs the town now: a started round, offline exploration, quick play. */
  const townNeeded = () => !worldReady && (worldWaiters.length > 0 || rooms.room?.phase === 'playing');
  /**
   * The only places the town's loading is visible. Needed now (a round is starting, offline play): the loader card,
   * with the measured download and then the steps. Not needed yet: a small pill, and only when it has taken a moment, so
   * a warm visit shows nothing at all. Nothing while the welcome screen and the lobby are usable and the town is done.
   */
  refreshTownUi = () => {
    if (townFailed) return; // the error card stays; a room update must not turn it back into a progress card
    if (worldReady || !townProgress) {
      if (loaderUp) hud.hideLoader();
      loaderUp = false;
      hud.setTownChip(null);
      return;
    }
    if (townNeeded()) {
      hud.setTownChip(null);
      if (!loaderUp) hud.showLoader(hud.townText(townProgress));
      loaderUp = true;
      hud.setProgress(townProgress);
    } else {
      if (loaderUp) hud.hideLoader();
      loaderUp = false;
      hud.setTownChip(performance.now() - townLoadStartedAt > 1200 ? hud.townText(townProgress) : null);
    }
  };

  /** Loads the town file and builds its collisions (sliced into short tasks, see Town.ts). */
  const loadTownInBackground = async (): Promise<Town> => {
    townLoadStartedAt = performance.now();
    let lastPaint = 0;
    const timer = window.setInterval(refreshTownUi, 400); // the chip appears after 1.2 s even if no bytes arrive
    const report = (p: LoadProgress) => {
      townProgress = p;
      const t = performance.now();
      if (p.stage !== 'download' || t - lastPaint > 120) {
        lastPaint = t;
        refreshTownUi();
      }
      if (p.stage === 'parse') mark('town-downloaded');
    };
    onTownBytes = report;
    try {
      const { buffer, url } = await townBytes;
      const loaded = await buildTown(buffer, report, ctx.renderer, { uncompressedTextures: software });
      mapUrl = url;
      console.info('[Aliens vs. Zombies] map', url, loaded.stats);
      mark('town-built');
      return loaded;
    } finally {
      window.clearInterval(timer);
    }
  };

  /**
   * Everything that needs the town, in the order the page used to build it: the player's collisions, the remote players'
   * ground, the decorations, the lit windows, the supply points, the mini-map, then the shaders (compiled before the town
   * is shown, in slices, so the first frame has no hitch). The town appears behind the welcome screen with a short fade.
   */
  const buildWorld = async (loaded: Town): Promise<void> => {
    mark('world-build-start');
    town = loaded;
    walkCollision = town.collision;
    walkGround = town.heightfield;
    state.position.y = state.ground = town.spawn.y;
    controller = new PlayerController(state, town.collision, town.heightfield, town.ceiling);
    controller.speedRamp = POWERUPS.speed.speedRamp;
    character.walkSpeedRef = controller.tuning.walkSpeed;
    character.sprintSpeedRef = controller.tuning.sprintSpeed;
    AXE_COOLDOWN = controller.tuning.swingCooldown;
    controller.onSwing = () => {
      const blaster = net.abilityLeft(3) > 0;
      const primary = state.primary;
      const team = teamNow();
      // Face where the camera aims for the strike (Phase 3.21.6): the primary ability and the Flame
      // Blaster are both directional, so the character turns to the aim and holds it through the
      // animation, letting the player strafe or retreat while the cone still points at the target.
      const aimYaw = aimYawNow();
      controller.aimYaw = aimYaw;
      controller.faceAim(PRIMARIES[primary].durationMs / 1000);
      // Measure the wall-stop along the aim direction (where the strike will point at impact), not the
      // character's current facing which has not yet turned, so obstacle blocking stays honest and the
      // server's cone (from our reported yaw, which eases to the aim before impact) agrees (Phase 3.21.6).
      const pulse = !blaster && primary === 'energy-pulse' && primaryRange(primary, team) !== PRIMARIES[primary].range;
      const mods = net.mods;
      const shot = blaster ? null : shotWeapon(primary);
      if (shot) { // Survival's Plasma and Arc Blasters (Phase 3.21.8)
        const range = upgradedRange(shot.range, mods, shot.maxRange);
        net.sendSwing(shotReach(state.position.x, state.position.y, state.position.z, aimYaw, range), aimYaw);
        audio.swing(false, primary);
        later(shot.impactMs / 1000, () => {
          if (state.down) return;
          const from = muzzleFrom(state, aimYaw, character.muzzleOrigin(muzzle));
          if (shot.id === 'arc-blaster') return speciesFx.muzzle(from.x, from.y, from.z, Math.sin(aimYaw), Math.cos(aimYaw), FX_COLORS.arc, FX_COLORS.arcEdge); // the lightning: onShot
          const reach = shotReach(state.position.x, state.position.y, state.position.z, aimYaw, range);
          const most = shot.damage.length + mods.pierce; // Piercing Shot (Phase 3.21.9)
          const targets = aimTargets(performance.now() / 1000, aimYaw, most);
          plasmaFx(from, state.position, aimYaw, reach, reach < range - 0.01, targets, mods.pierce > 0 && targets.length < most);
        });
        return;
      }
      net.sendSwing(blaster ? flameReach(aimYaw) : pulse ? pulseReach(state.position.x, state.position.y, state.position.z, aimYaw, team, mods) : undefined);
      audio.swing(blaster, primary);
      if (!blaster && primary !== 'axe') later(PRIMARIES[primary].impactMs / 1000, () => primaryFx(primary, state, team, mods));
    };
    audio.setWorld({ surfaces: town.surfaces, ground: town.heightfield, collision: town.collision });
    remotes.setWorld(town.heightfield, town.collision, town.ceiling);
    bots.setGround(town.heightfield);
    flames.obstacles = town.collision; // the flame stops at walls (Phase 3.6.1)
    christmas = new ChristmasTown(town);
    christmas.snowmen.onSound = (kind, x, y, z, variant) => audio.snowman(kind, x, y, z, variant);
    evening = new EveningTown(town);
    supplies = new SnowballSupplies(town.heightfield);
    scene.add(christmas.object, evening.object, supplies.object);
    town.root.visible = false; // drawn once its shaders are compiled
    scene.add(town.root);
    await yieldToMain();
    minimap.setWorld(buildStaticMap(town.collision, town.surfaces, { minX: town.heightfield.minX, minZ: town.heightfield.minZ, maxX: town.heightfield.maxX, maxZ: town.heightfield.maxZ }));
    mark('world-minimap');
    await yieldToMain();
    // The decorations are built in short slices here (Winter Mode only), not in one task by setEnvironment below.
    if (environment === 'christmas') await christmas.prepare();
    mark('world-decorations');
    // The look as the player chose it (decorations, supply points, lit windows), and the current quality's detail.
    worldBuilt = true;
    setEnvironment(environment, false, true);
    setEvening(eveningOn, false, true);
    christmas.setQuality(features);
    setTextureAnisotropy(town.textures, Math.min(QUALITY_PRESETS[features].anisotropy, ctx.maxAnisotropy));
    mark('world-parts-built');
    await yieldToMain();

    // Compile shaders before revealing the town to avoid a first-frame hitch.
    follow.update(0, cameraFollow(), town.collision, town.heightfield);
    const warm = collectibles.warmup();
    warm.add(crates.warmup());
    const warmFx = new AbilityEffects();
    warm.add(createFlameBlaster().object);
    warm.add(createBlaster('plasma').object, createBlaster('arc').object); // Survival's weapons and their shots (Phase 3.21.8)
    weaponFx.bolt({ x: 0, y: -60, z: 0 }, { x: 0, y: -60, z: 5 }, 60, false);
    weaponFx.arc({ x: 0, y: -60, z: 0 }, { x: 0, y: -60, z: 5 });
    weaponFx.update(0, { x: 0, y: -50, z: 0 });
    // Species abilities (Phase 3.16): the orb, a team marker and the effect rings and sparkles.
    warm.add(createEnergyOrb(), Object.assign(createTeamMarker(), { visible: true }));
    speciesFx.pulse(0, -60, 0, 0);
    speciesFx.stomp(0, -60, 0);
    await yieldToMain();
    // Snowballs (Phase 3.10): the held one, the flying ones (instanced) and their puffs.
    warm.add(new Mesh(snowballGeometry(), snowballMaterial()));
    snowballs.mesh.count = 1;
    snowballs.mesh.visible = snowballs.bursts.object.visible = true;
    supplies.winter.visible = supplies.classic.visible = true;
    supplies.highlight(0, 0);
    // Accessory materials (Phase 3.8), so the first costumed player to appear doesn't cause a hitch:
    // one of each species (Phase 3.12), with see-through goggles for the glass material.
    const santa = PRESETS.find((p) => p.id === 'santa')!;
    for (const species of ['alien', 'zombie'] as const) {
      const w = new PlayerCharacter();
      w.setAppearance({ ...applyPreset(DEFAULT_LOOKS[species], santa), glasses: species === 'alien' ? 'space-goggles' : 'none' });
      w.update(state, 0);
      warm.add(w.object);
    }
    scene.add(warm);
    warmFx.warmup(scene);
    await yieldToMain();
    // Also the evening materials and the snowfall, so the first switch to them doesn't hitch.
    evening.setAmount(1);
    christmas.setEvening(1);
    await yieldToMain();
    snow.object.visible = true;
    /**
     * Compiles the scene in slices: each direct child of the scene (and each group of the town) is asked separately,
     * with a pause between, then all are awaited together (the driver compiles in parallel). One call for the whole scene
     * was one long task while the welcome screen is in use.
     */
    const compileScene = async () => {
      const roots: Object3D[] = [];
      for (const child of scene.children) {
        if (child === town.root) roots.push(...child.children);
        else roots.push(child);
      }
      const pending: Promise<unknown>[] = [];
      for (const root of roots) {
        pending.push(ctx.renderer.compileAsync(root, camera, scene));
        await yieldToMain();
      }
      await Promise.all(pending);
    };
    await compileScene();
    mark('world-compiled-1');
    if (environment === 'christmas') {
      // Also compile the classic materials, so the first switch to Classic Town doesn't hitch.
      setEnvironment('classic', false, true);
      evening.setAmount(1);
      await compileScene();
      setEnvironment('christmas', false, true);
    }
    mark('world-compiled-2');
    snow.setEnabled(environment === 'christmas');
    evening.setAmount(env.evening);
    christmas.setEvening(env.evening);
    scene.remove(warm, warmFx.object);
    speciesFx.resetCounts();
    weaponFx.resetCounts();
    snowballs.clear();
    supplies.setWinter(environment === 'christmas');
    supplies.highlight(-1, 0);

    // Reveal: the town fades in behind the welcome screen; the page now has everything a round needs.
    town.root.visible = true;
    ctx.renderer.shadowMap.needsUpdate = true;
    const canvas = ctx.renderer.domElement;
    canvas.classList.add('town-arrive');
    window.setTimeout(() => canvas.classList.remove('town-arrive'), 700);
    worldReady = true;
    mark('world-ready');
    refreshTownUi();
    const waiters = worldWaiters.splice(0);
    net.setWorldReady(); // a round that was waiting (a held world:init) starts now
    for (const run of waiters) run();
    // The sounds that are not essential, now that the town is there (the idle lane; see audio/soundTiers.ts).
    void audio.prepareRest();
  };


  const escMenu = { el: document.getElementById('esc-menu')!, shown: false };
  /** Solo Survival pause (Phase 3.20.1): the dimmed world behind the pause menu, and the menu's line about the match. */
  const pauseShade = { el: document.getElementById('pause-shade')!, shown: false };
  const escStatus = { el: document.getElementById('esc-status')!, key: '' };
  /** Everyone's knockouts in the game (refreshed with the roster), for the live place. */
  let roundScores: number[] = [];
  let resultsShown = false;
  const customizeBtn = { el: document.getElementById('customize-btn')!, shown: false };
  // Phones (Phase 3.16.2): a gentle suggestion to turn the device sideways during the game; never a
  // block, and gone for the session once dismissed.
  const rotateHint = { el: document.getElementById('rotate-hint')!, shown: false, dismissed: false };
  document.getElementById('rotate-dismiss')!.addEventListener('click', () => {
    rotateHint.dismissed = true;
  });
  // Orientation changes and mobile toolbars resize the page without a reload: the canvas follows
  // (RenderContext already does on `resize`; iOS reports the new size a moment later).
  const relayout = () => {
    ctx.resize();
    window.setTimeout(() => ctx.resize(), 300);
  };
  window.addEventListener('orientationchange', relayout);
  window.visualViewport?.addEventListener('resize', () => ctx.resize());
  // Touch buttons' icons (static strings).
  const BLASTER_ICON = iconSvg('flame').outerHTML;
  const timer = new Timer();
  timer.connect(document);
  /**
   * Phase 3.18.2B: until the town has loaded, the page is the welcome screen and the lobby over a slowly turning sky:
   * the lights, the weather and the 3D pictures (mode cards, the character previews) are drawn; there is no player to
   * move and no round to play yet.
   */
  const preWorldFrame = (dt: number, cpuStart: number) => {
    input.look(); // drop movement made over the welcome screen
    follow.rotate(dt * 12, 0);
    follow.update(dt, cameraFollow(), walkCollision, walkGround);
    const now = cpuStart / 1000;
    if (env.update(character.object.position)) ctx.renderer.shadowMap.needsUpdate = true;
    FX.uTime.value = now % 4096;
    FX.uScale.value = ctx.renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    if (env.animate(dt)) FX.uEvening.value = env.evening;
    if (snow.isEnabled) snow.update(camera, env.evening);
    if (studio.pending) studio.process(ctx.renderer);
    ctx.renderer.render(scene, camera);
    welcome.renderPreview(ctx.renderer, dt);
    lobby.renderPreview(ctx.renderer, dt);
  };

  // --- Aiming crosshair (Phase 3.21.6) -----------------------------------------------------------
  // The reticle's colour comes from the real ability geometry, so it never promises a hit the attack
  // can't make: grey on cooldown, red when a valid enemy is inside the current primary's hit area
  // (its cone and effective range — Survival upgrades and the alien's longer reach included — at a
  // reachable height and not behind a wall), otherwise white. The target test is world-space from the
  // player, not screen picking, so the third-person camera offset never makes it lie, and a wall
  // between always hides the target. Only the directional cone abilities (Energy Pulse, Zombie Swipe)
  // light up red; a thrown snowball or the Flame Blaster shows ready/grey only, never a false target.
  //
  // Aiming (Phase 3.21.7): the camera is centred behind the character, so an attack points where the crosshair does (combat/aim.ts keeps
  // that geometry weapon-agnostic) and the crosshair then tests the real cone, range, rise and walls from that facing, so what it shows
  // is what the server will rule. The weapon's reach (`primaryAim`) is read, never assumed, so another weapon only supplies its own.
  let crosshairTargetAt = 0;
  let crosshairTargeted = false;
  /** The foe the crosshair is on now (-1: none), by player or zombie id. */
  let crosshairTarget = -1;
  const aimRay: AimRay = { ox: 0, oz: 0, dx: 0, dz: 1 };
  /** The current primary's reach, with Survival upgrades and the alien's longer pulse folded in. */
  const primaryAim = () => {
    const primary = state.primary;
    const team = teamNow();
    const weapon = shotWeapon(primary);
    const def = PRIMARIES[primary];
    // The attack's real shape (Phase 3.21.8): a weapon's own (the plasma's is a straight line), else the primary's cone.
    // Survival's Wide Pulse (Phase 3.21.9) opens the Energy Pulse's cone.
    const shape: AttackShape = weapon?.shape ?? { kind: 'cone', halfAngle: net.survival ? upgradedHalfAngle(def.halfAngle, net.mods) : def.halfAngle };
    return { def, shape, measured: !!weapon, range: net.survival ? upgradedRange(primaryRange(primary, team), net.mods, weapon?.maxRange) : primaryRange(primary, team) };
  };
  /** Every foe the crosshair may light up: the Survival crowd, or the opposing players (with the id their health bar is kept under). Never ourselves. */
  const eachFoe = (now: number, visit: (x: number, y: number, z: number, id: number) => void): void => {
    if (net.survival) bots.forEachTarget(visit);
    else remotes.forEachFoe(now, (t) => visit(t.x, t.y, t.z, t.id));
  };
  /**
   * How far away a foe at (x, y, z) counts as being for a primary strike towards (fx, fz), or -1 if it can't be reached: range, rise, the
   * attack's shape (the same test as the server's: shared/weapons.ts) and the walls. The Zombie King's big body is reached sooner.
   */
  const strikeDistance = (shape: AttackShape, maxRise: number, range: number, fx: number, fz: number, x: number, y: number, z: number, id: number): number => {
    const o = state.position;
    const dx = x - o.x, dz = z - o.z;
    if (Math.abs(y - o.y) > maxRise) return -1;
    const pad = net.survival && id === bossHud.id ? SURVIVAL.boss.king.hitRadius : 0;
    const reach = attackDistance(shape, range, dx, dz, fx, fz, pad);
    if (reach < 0) return -1;
    const d = Math.hypot(dx, dz);
    if (d > 0.3 && town.collision.raycastSolid(o.x, o.y + PULSE_HEIGHT, o.z, dx / d, dz / d, d) < d - pad - PULSE_WALL_SLACK) return -1; // a wall stands between us
    return reach;
  };
  /** The facing of an attack, throw or teleport: exactly where the crosshair points (the camera is centred behind us, so its yaw). No snapping toward foes. */
  const aimYawNow = (): number => {
    if (!town) return wrapAngle(follow.yaw + Math.PI);
    follow.aimRay(aimRay);
    return solveAim(aimRay, state.position.x, state.position.z);
  };
  /** The foes inside the primary's real hit area (cone, range, rise, no wall) when facing `yaw`, nearest first, at most `most`: their ids. */
  const aimTargets = (now: number, yaw: number, most: number): number[] => {
    if (!town) return [];
    const { def, shape, range: full, measured } = primaryAim();
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const found: { id: number; d: number }[] = [];
    const o = state.position;
    // A Plasma or Arc Blaster's shot is cut at the first wall along the aim, whoever stands beside it (Phase 3.21.8, as the server does).
    const range = measured ? Math.min(full, shotReach(o.x, o.y, o.z, yaw, full) + PULSE_WALL_SLACK) : full;
    eachFoe(now, (x, y, z, id) => {
      const d = strikeDistance(shape, def.maxRise, range, fx, fz, x, y, z, id);
      if (d >= 0) found.push({ id, d });
    });
    return found.sort((a, b) => a.d - b.d).slice(0, most).map((f) => f.id);
  };
  /** The nearest of them, or -1 (Phase 3.21.7: its health bar shows while it is targeted). */
  const aimTarget = (now: number, yaw: number): number => aimTargets(now, yaw, 1)[0] ?? -1;
  const updateCrosshair = (now: number): void => {
    const show = playing && worldReady && !welcome.visible && !welcome.editing && !roundUi.resultsShown && controller.enabled && (input.touchUi || mouse.locked);
    crosshair.setVisible(show);
    if (!show) return;
    crosshair.setAim(state.primary === 'plasma-blaster' ? 'line' : state.primary === 'arc-blaster' ? 'chain' : 'cone');
    const blaster = abilityLeft[3] > 0;
    const snowy = !net.survival && snowNow() > 0 && !blaster;
    const cdLeft = snowy ? throwReadyAt - now : Math.max(0, controller.tuning.swingCooldown - state.swingTime);
    if (blaster || snowy) { crosshair.set(cdLeft > 0.08 ? 'cooldown' : 'ready'); return; } // directional-cone target test is for the primary ability only
    // The target test runs ~20 Hz, also while the attack cools down: a targeted foe's health bar shows either way (Phase 3.21.7).
    if (now - crosshairTargetAt >= 0.05) {
      crosshairTargetAt = now;
      crosshairTarget = aimTarget(now, aimYawNow());
      crosshairTargeted = crosshairTarget >= 0;
      if (crosshairTarget >= 0) {
        const key = barKey(crosshairTarget);
        const h = isBotId(crosshairTarget) ? null : net.healthOf(crosshairTarget);
        if (h) bars.note(key, h.hp, h.max);
        bars.target(key, now, COMBAT.bars.targetMs / 1000);
      }
    }
    if (cdLeft > 0.08) { crosshair.set('cooldown'); return; }
    crosshair.set(crosshairTargeted ? 'target' : 'ready');
  };

  const frame = () => {
    requestAnimationFrame(frame);
    const cpuStart = performance.now();
    timer.update();
    const rawDt = timer.getDelta();
    const dt = Math.min(rawDt, 0.1); // avoid huge steps after tab switches

    if (!worldReady) {
      preWorldFrame(dt, cpuStart);
      return;
    }
    const m = input.look(); // mouse movement and touch drags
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
    const waiting = frozen();
    // A solo Survival pause (Phase 3.20.1) freezes us too: the server takes no moves or actions until the resume.
    controller.enabled = playing && !game.down && !customizing && !waiting && !minimap.expanded && !net.paused;
    state.down = game.down;
    state.protectTime = Math.max(0, game.protectUntil - now);
    // Power-ups (server-timed): the controller eases into and out of the speed boost itself.
    for (let i = 0; i < abilityLeft.length; i++) abilityLeft[i] = net.abilityLeft(i, now);
    state.blaster = abilityLeft[3];
    // The mystery crates' boosts (Phase 3.21.11), server-timed too.
    const doubleLeft = net.boostLeft('damage', now), fastLeft = net.boostLeft('speed', now), rapidLeft = net.boostLeft('rapid', now);
    for (let i = 0; i < chipLeft.length; i++) {
      const b = i - abilityLeft.length;
      chipLeft[i] = b < 0 ? abilityLeft[i] : b === 0 ? doubleLeft : b === 1 ? fastLeft : rapidLeft;
      chipTotal[i] = b < 0 ? net.abilities.total[i] : net.boosts.total[b];
    }
    // Snowballs (Phase 3.10): held while any are carried (the Flame Blaster wins); the throw's clock.
    state.snowballs = playing ? snowNow() : 0;
    state.throwTime = Math.min(state.throwTime + dt, NO_SWING);
    // Species abilities (Phase 3.16): the click's ability and its pace (the Flame Blaster keeps the
    // axe's), and the special's animation clock.
    const kit = net.kit;
    state.primary = kit.primary;
    // Survival's Quick Pulse (Phase 3.19.6): the primary's own cooldown, shortened by our upgrade (neutral in the other modes).
    controller.tuning.swingCooldown = abilityLeft[3] > 0 || kit.primary === 'axe' ? AXE_COOLDOWN : upgradedCooldownMs(PRIMARIES[kit.primary].cooldownMs, withCooldownFactor(net.mods, eventCooldownFactor(net.survival?.event?.id) * rapidFactor(rapidLeft > 0))) / 1000; // Quick Pulse, the Supercharged event (Phase 3.21.10), Rapid Fire (Phase 3.21.11)
    state.specialTime = Math.min(state.specialTime + dt, NO_SWING);
    frameNow = now;
    controller.speedMultiplier = speedFactor(abilityLeft[0] > 0 ? POWERUPS.speed.speedMultiplier : 1, fastLeft > 0); // the faster of the two, never both
    // Character strengths (Phase 3.20): a zombie in a team mode moves faster. Always from the base speeds, so it never stacks; the
    // walk and sprint poses follow the same speeds (the stride itself follows the distance covered).
    // Survival's Fast Feet (Phase 3.19.6) multiplies the same base speeds once more (neutral outside Survival); the speed power-up
    // stays the controller's own multiplier on top, as for everyone.
    const moveK = moveSpeedFactor(teamNow()) * net.mods.speedFactor;
    controller.tuning.walkSpeed = character.walkSpeedRef = DEFAULT_TUNING.walkSpeed * moveK;
    controller.tuning.sprintSpeed = character.sprintSpeedRef = DEFAULT_TUNING.sprintSpeed * moveK;
    controller.jumpHeight = abilityLeft[1] > 0 ? POWERUPS.jump.jumpHeight : 0;

    follow.framingScale = playing ? 1 : 0; // the lifted framing in play, the plain orbit on the welcome screen
    if (controller.aiming) controller.aimYaw = aimYawNow(); // keep facing the crosshair through the strike
    controller.maxPending = COMBAT.knock.maxPendingM;
    controller.update(dt, input.moveIntent(), follow.yaw); // keys and the touch joystick
    net.shoving = controller.knocked; // an Energy Pulse is pushing us: our position goes out as when walking
    net.update();
    // Touching a collectible asks the server for it (it decides; the effect plays on its answer).
    if (playing && !game.down && !waiting && !net.paused) {
      const p = state.position;
      const r2 = COLLECTIBLES.pickupRadius * COLLECTIBLES.pickupRadius;
      // Survival's Full Health (Phase 3.19.3) is left lying while our health is full (the server would refuse it anyway).
      const healthFull = net.hp === null || net.hp >= net.maxHp;
      for (const c of collectibles.list.values()) {
        if (c.kind === 'health' && healthFull) continue;
        const dx = c.x - p.x, dz = c.z - p.z, dy = p.y - c.y;
        if (dx * dx + dz * dz < r2 && dy > -COLLECTIBLES.pickupBelow && dy < COLLECTIBLES.pickupAbove) net.collect(c.id);
      }
    }
    character.update(state, dt);
    localFx.update(state, Math.max(abilityLeft[0], fastLeft), abilityLeft[1], abilityLeft[2], now);
    flames.range = net.flameRange;
    flames.follow(localFlame, character, state, dt, true);
    remotes.update(dt, now);
    bots.update(dt, now, camera);
    // Survival: the match panel and our health bar; a boss wave's boss bar, slam warning and aura (Phase 3.19.9).
    if (net.survival) survivalHud.update(now, game.down, myDefeats());
    // Our health bar (Phase 3.21.7: every mode). Survival's shows from the first wave; the others' during the round.
    survivalHud.updateHealth(
      playing && worldReady && !roundUi.resultsShown && (net.survival ? net.survival.wave > 0 && (net.survival.phase === 'wave' || net.survival.phase === 'intermission') : true),
      net.hp, net.maxHp, game.down, !net.survival,
    );
    bossHud.update(now);
    bossFx.update(dt, now, bossHud.id ? bots.positionOf(bossHud.id) : null, (x, z) => bots.groundAt(x, z));
    // Sounds (Phase 3.11): footsteps, jumps, landings, power-ups running out, moving sources,
    // ambience one-shots. Heard from the character, panned as the camera looks.
    if (!audioBroken) {
      try {
        audio.update(state.position, follow.yaw + Math.PI, playing ? localAudio : null, remoteAudio, chipLeft, game.down);
      } catch (err) {
        audioBroken = true; // never let sound stop the game
        console.warn('[Aliens vs. Zombies] audio disabled after an error', err);
      }
    }
    snowballs.update(now, dt);
    // Supply point in reach: the ring under it and the prompt.
    supplies.object.visible = snowballsOn();
    nearSupply = playing && supplies.object.visible && !game.down && !customizing && !waiting ? supplies.inReach(state.position.x, state.position.y, state.position.z) : -1;
    supplies.highlight(nearSupply, now);
    // A mystery crate in reach (Phase 3.21.11): what the prompt offers.
    nearCrateId = 0;
    if (crates.list.size && playing && !game.down && !customizing && !waiting && !net.paused) {
      for (const c of crates.list.values()) {
        const mine = c.opener !== 0 && c.opener === net.you?.id; // while we open it, the server's own (a little wider) reach counts
        if (!nearCrate(state.position, c, mine)) continue;
        nearCrateId = c.id;
        cratePrompt = mine ? 'opening' : c.opener ? 'busy' : 'open';
        if (mine) break;
      }
    }
    stars.update(now);
    for (let i = pendingFx.length - 1; i >= 0; i--) {
      if (pendingFx[i].at > now) continue;
      const f = pendingFx[i];
      pendingFx.splice(i, 1);
      f.run();
    }
    speciesFx.update(dt);
    weaponFx.update(dt, camera.position);
    energyOrbHalo()?.color.setScalar(0.8 + 0.2 * Math.sin(now * 7));
    follow.update(dt, cameraFollow(), walkCollision, walkGround);
    updateCrosshair(now); // the aiming reticle, after the camera has its fresh aim (Phase 3.21.6)
    collectibles.update(now, camera.position.x, camera.position.z);
    crates.update(dt, now, camera.position, net.paused);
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

    // Lobby pictures (mode cards, avatars), drawn into a corner the scene then covers.
    const drewPictures = studio.pending;
    if (drewPictures) studio.process(ctx.renderer);
    ctx.renderer.render(scene, camera);
    welcome.renderPreview(ctx.renderer, dt); // customization preview, only while that screen is open
    lobby.renderPreview(ctx.renderer, dt); // the room lobby's character (Phase 3.16.1)
    roundUi.celebration.stage.render(ctx.renderer, dt); // the results celebration (Phase 3.18), only while it plays
    remotes.labelLimit = input.touchUi ? 4 : 0; // a phone shows the four nearest names (Phase 3.21.7A)
    remotes.updateLabels(camera, dt);
    // Enemy health bars (Phase 3.21.7): for the moments after a hit and while targeted: just above a player's name label, or over a zombie's head.
    bars.update(camera, now, dt, (key) => {
      const id = Number(key.slice(1));
      if (key[0] === 'b') {
        const h = bots.headOf(id);
        return h ? { x: h.x, y: h.y, z: h.z, lift: 5, width: Math.round(34 + 10 * h.scale) } : null;
      }
      const s = remotes.barSpot(id);
      return s ? { ...s, lift: 48 } : null; // clear of the name label (about 20 px tall) that sits above the head
    }, (cx, cy, cz, x, y, z) => !!town && town.collision.sightBlocked(cx, cy, cz, x, y, z, 0.4));
    if (auto) {
      // Phase 3.18.2A: resolution and features adapt to sustained frame times; MSAA goes (once) only at a safe moment.
      const a = auto;
      a.sample(autoFeed ? 1 / Math.max(1, autoFeed({ scale: a.scale, level: a.level, antialias: a.antialias })) : rawDt, autoMeasuring() && !drewPictures);
      if (a.wantsAntialiasOff && ctx.hasAntialias && rendererChangeIsSafe()) {
        applyAuto(a.level, a.scale, false); // recreates the renderer without MSAA
        autoDroppedAntialias = true;
        a.antialiasApplied();
        console.info(`[Aliens vs. Zombies] Auto graphics: antialiasing off (renderer recreated once; ${playing ? `round ${rooms.room?.round?.state ?? 'none'}${escMenu.el.hidden ? '' : ', pause menu'}` : 'not playing'})`);
      }
    }

    // HUD (DOM touched only when something changed).
    hud.setKnockout(game.by, game.down && !net.survival ? Math.ceil(game.respawnAt - now) : null); // Survival: the HUD's own line says when an eliminated player returns
    hud.setAbilities(chipLeft, chipTotal);
    hud.setSnowballs(playing && snowballsOn() ? net.snow : null, SNOWBALLS.capacity);
    hud.setRefillPrompt(nearCrateId ? cratePrompt : nearSupply < 0 ? null : net.snow >= SNOWBALLS.capacity ? 'full' : 'refill');
    if (scoreVersion !== net.rosterVersion) {
      scoreVersion = net.rosterVersion;
      const me = net.me;
      hud.setScore(net.status === 'connected' && me ? me : null);
      roundScores = [...net.roster.values()].map((r) => r.ko);
    }
    // Rounds (Phase 3.15): time left, countdown, warnings, score and place.
    const myTeam = teamNow();
    roundUi.update(
      cpuStart, net.status === 'connected' ? (net.me ?? null) : null, roundScores, net.count,
      myTeam && net.teamScores ? { scores: net.teamScores, mine: myTeam } : null,
    );
    // Species abilities (Phase 3.16): team, primary and special with cooldowns; a chime when Q is ready.
    const specialLeft = net.specialLeft(now);
    // Every mode (Phase 3.16.5): in Free-for-All the bar shows our species' abilities, no team.
    const inGame = playing && !offlineExplore;
    hud.setKit(inGame ? {
      team: myTeam,
      species: myTeam ? TEAM_SPECIES[myTeam] : look.species,
      primary: kit.primary,
      special: kit.special,
      primaryLeft: abilityLeft[3] > 0 ? 0 : Math.max(0, controller.tuning.swingCooldown - state.swingTime),
      primaryCooldown: controller.tuning.swingCooldown, // Quick Pulse (Phase 3.19.6) shortens it
      specialLeft,
      equipment: abilityLeft[3] > 0 ? 'blaster' : snowNow() > 0 ? 'snowball' : null,
      survival: !!net.survival,
    } : null);
    const cooling = inGame && specialLeft > 0;
    if (specialWasCooling && !cooling && inGame && !game.down) audio.specialReady();
    specialWasCooling = cooling;
    // The results card frees the cursor for its buttons; after it, "Click to play" again.
    const results = roundUi.resultsShown;
    if (results !== resultsShown) {
      resultsShown = results;
      if (results && mouse.locked) document.exitPointerLock();
      // The results take over from a pause menu opened to end the round (touch pause button, room
      // chip): Play Again must not reopen it over the new round (Phase 3.16.4 fix).
      if (results) menuForced = false;
      hud.setLockHint(lockHintOn() && playing && !results && !mouse.locked);
    }
    // Survival's upgrade cards (Phase 3.19.6): shown during an intermission; their timer is the intermission's (frozen while a
    // solo match is paused). When cards wait for a choice, the captured mouse is freed once so a card can be clicked (the keys
    // 1–3 work either way); that free cursor does not open the pause menu (Escape does).
    const pickerActive = inGame && !resultsShown && net.survival?.phase === 'intermission';
    upgradePicker.blocked = escMenu.shown || welcome.visible || minimap.expanded;
    upgradePicker.update(now, pickerActive, survivalHud.intermissionLeft(now));
    app.classList.toggle('up-open', upgradePicker.shown);
    const offerWave = net.upgrades?.offer?.wave ?? 0;
    if (!offerWave) pickerFreedFor = 0;
    if (upgradePicker.open && offerWave !== pickerFreedFor && mouse.locked && !input.touchUi && !escMenu.shown && !welcome.visible && !minimap.expanded) {
      pickerFreedFor = offerWave;
      pickerCursor = true;
      document.exitPointerLock();
    }
    if (!playing) pickerCursor = false;
    // Pause menu while the cursor is free (desktop) or opened from the room button (or the touch
    // pause button), and the Customize button, during the game.
    if (mouse.locked) menuForced = false;
    const menu = playing && !welcome.visible && !resultsShown && !minimap.expanded && ((lockHintOn() && !mouse.locked && !pickerCursor) || menuForced);
    if (menu !== escMenu.shown) {
      escMenu.shown = menu;
      escMenu.el.hidden = !menu;
      app.classList.toggle('esc-open', menu); // the Survival HUD steps behind the menu (style.css)
      audio.setPaused(menu); // music and ambience quieter while paused
      if (!menu) audioPanels[1].setOpen(false);
    }
    // Solo Survival pause (Phase 3.20.1): alone in the room, the pause menu (or the customization screen opened from it) pauses
    // the match on the server, which decides whether it may; with others in the room it stays a local menu and the match runs on.
    const roomNow = rooms.room;
    const survivalGame = playing && !offlineExplore && !!net.survival && roomNow?.round?.state === 'active';
    const soloSurvival = survivalGame && roomNow?.members.length === 1;
    // The player left the game for the menu: Escape (or another loss of the captured mouse) after playing, or the room chip / touch
    // pause button. The menu shown before the first click into the game does not pause (nothing has been played yet).
    if (!playing) hadLock = false;
    else if (mouse.locked) hadLock = true;
    const pauseWish = soloSurvival && (menu || welcome.visible) && (menuForced || hadLock);
    net.wantPause(pauseWish);
    const shade = playing && net.paused;
    if (shade !== pauseShade.shown) {
      pauseShade.shown = shade;
      pauseShade.el.hidden = !shade;
      app.classList.toggle('paused', shade);
    }
    const status = !menu || !survivalGame ? '' : net.paused ? 'paused' : soloSurvival ? (pauseWish && !net.pauseRefused ? 'pausing' : '') : 'running';
    if (status !== escStatus.key) {
      escStatus.key = status;
      escStatus.el.hidden = !status;
      escStatus.el.classList.toggle('paused', status === 'paused');
      escStatus.el.textContent = status === 'pausing' ? 'Pausing…' : status === 'running' ? 'Multiplayer: the match keeps running' : '';
      if (status === 'paused') {
        escStatus.el.textContent = '⏸ Paused';
        const sub = document.createElement('small');
        sub.textContent = 'The horde waits for you';
        escStatus.el.append(sub);
      }
    }
    const canCustomize = playing && !welcome.visible;
    if (canCustomize !== customizeBtn.shown) {
      customizeBtn.shown = canCustomize;
      customizeBtn.el.hidden = !canCustomize;
    }
    // Touch controls (Phase 3.16.2): up during the game when touch is the way of playing, away
    // under menus, the customization screen and the results (hiding them ends every touch).
    const touchOn = input.touchUi && playing && !welcome.visible && !menu && !resultsShown && !settingsSheet.visible && !minimap.expanded;
    input.touch.setActive(touchOn);
    if (touchOn) {
      // The buttons show what they do now; their DOM changes only when that changes.
      const blaster = abilityLeft[3] > 0;
      input.touch.setPrimary(
        blaster ? { kind: 'blaster', icon: BLASTER_ICON, label: 'Flame Blaster', badge: null }
          : snowNow() > 0 ? { kind: 'snowball', icon: '', label: 'Throw', badge: String(snowNow()) }
            : { kind: 'ability', icon: ABILITY_ICON[kit.primary], label: PRIMARIES[kit.primary].name, badge: null },
      );
      input.touch.setSpecial(inGame && kit.special ? {
        icon: ABILITY_ICON[kit.special],
        label: SPECIALS[kit.special].name,
        cd: Math.min(1, specialLeft / (SPECIALS[kit.special].cooldownMs / 1000)),
        secs: Math.ceil(specialLeft),
        blocked: game.down || waiting,
      } : null);
      // The contextual interaction: a snow pile in reach, else a standing snowman nearby (Winter).
      nearSnowman = !nearCrateId && nearSupply < 0 && christmas.isEnabled && !game.down && !waiting ? christmas.snowmen.nearestStanding(state.position, 3.2) : -1;
      if (nearCrateId) input.touch.setInteract(CRATE_PROMPTS[cratePrompt], cratePrompt !== 'open');
      else input.touch.setInteract(
        nearSupply >= 0 ? (net.snow >= SNOWBALLS.capacity ? 'Snowballs full' : 'Refill snowballs') : nearSnowman >= 0 ? 'Knock over snowman' : null,
        nearSupply >= 0 && net.snow >= SNOWBALLS.capacity,
      );
    } else nearSnowman = -1;
    // Portrait on a phone during the game: suggest turning it sideways (dismissable). Not on a tablet (wider than 600 px upright):
    // its HUD fits upright, and there the hint covered the team tag and the wave panel (v0.4.0 mobile review).
    const rotate = input.touchUi && playing && !rotateHint.dismissed && !welcome.visible && innerHeight > innerWidth * 1.05 && innerWidth <= 600;
    if (rotate !== rotateHint.shown) {
      rotateHint.shown = rotate;
      rotateHint.el.hidden = !rotate;
    }
    // Mini-map (Phase 3.16.7): radar pings only live during the round's play phase; then one redraw
    // at its own rate (nothing at all while it is hidden).
    if (waiting && net.radar.size) net.clearRadar();
    miniSelf.x = state.position.x; miniSelf.z = state.position.z; miniSelf.yaw = state.yaw;
    miniSources.self = miniSelf;
    miniSources.myTeam = myTeam;
    (miniSources as { radar: MapSources['radar'] }).radar = net.radar;
    miniSources.now = now;
    minimap.update(miniSources, playing && !welcome.visible && !resultsShown && !settingsSheet.visible);
    const showBoard = playing && !welcome.visible && input.scoreboardHeld;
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
        teamNow() ? net.teamScores ?? [0, 0] : null,
      );
    }

    if (perf.tick(rawDt, ctx.renderer, performance.now() - cpuStart) && hud.fpsVisible) {
      const p = state.position;
      const c = ctx.renderer.domElement;
      // Phase 3.18.2A diagnostics (only while the FPS overlay is on): Auto's tier, MSAA, shadows, changes and the latest reason.
      const a = auto?.describe();
      const label = a
        ? `Auto: ${a.tierLabel}, ${ctx.renderScale.toFixed(2)}x, MSAA ${ctx.hasAntialias ? 'on' : 'off'}, shadows ${ctx.renderer.shadowMap.enabled ? 'on' : 'off'}\n` +
          `auto changes ${a.transitions}${a.lastChange ? ` · last @${a.lastChange.at.toFixed(0)}s ${a.lastChange.kind} ${a.lastChange.from}→${a.lastChange.to}: ${a.lastChange.reason.slice(0, 60)}` : ''}\n` +
          `auto windows ${a.recentWindows.slice(-5).map((x) => x.toFixed(0)).join(' ')}`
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

  // --- Start: the page is usable first (Phase 3.18.2B), the town loads behind it -----------------------------------
  env.update(character.object.position);
  character.update(state, 0);
  follow.update(0, cameraFollow(), walkCollision, walkGround);
  // The sky, the character and the weather are all there is to draw for now: compile them before the first frame.
  await ctx.renderer.compileAsync(scene, camera);
  welcome.show(loadNickname(), look);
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
  mark('welcome-shown');
  // From here the welcome screen takes input. The rest of the start-up happens in the background, one thing at a time.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  mark('welcome-interactive');
  // Audio review (Phase 3.11): `?soundboard` lists every sound, track and ambience preset.
  if (new URLSearchParams(location.search).has('soundboard')) void import('./ui/SoundBoard').then((m) => m.openSoundBoard(audio));
  void audio.prepareEssential(); // footsteps, jump, landing, swing, the countdown, the core abilities (soundTiers.ts)
  // The character previews' lights (the species cards, the customization stage) and the lobby's mode-card pictures: made
  // before they are first shown (the nickname and the mode choice come first), without holding the welcome screen back.
  void (async () => {
    await yieldToMain();
    await welcome.compilePreviews(ctx.renderer);
    // Quick play (tests, development) skips the lobby: the pictures wait until it first opens.
    if (quickplay === null) lobby.prepareArt();
  })();
  // The town: fetched, parsed and built in short slices while the nickname is typed and a mode is chosen.
  let loadedTown: Town;
  try {
    loadedTown = await loadTownInBackground();
  } catch (err) {
    console.error(err);
    if (err instanceof MissingAssetError) {
      failTown(
        'Town model missing',
        `${err.message}\nDownload “Low_poly Small_town” (GLB) from Sketchfab and save it as\npublic/models/town.glb, then reload.`,
      );
    } else {
      failTown('Could not load the town', String((err as Error)?.message ?? err));
    }
    return;
  }
  townProgress = { stage: 'compile', loaded: 0, total: 0 };
  refreshTownUi();
  try {
    await buildWorld(loadedTown);
  } catch (err) {
    console.error(err);
    failTown('Could not build the town', String((err as Error)?.message ?? err));
    return;
  }

  // Small debug surface for smoke tests and profiling from the console.
  // (`window.koreez`: the name predates the rebranding; the tests use it. `window.avz` is the same.)
  const debugApi = {
    perf: () => perf.snapshot(),
    fpsHistory: () => [...perf.history],
    resetPerf: () => perf.resetHistory(),
    player: () => serializePlayerState(state),
    modelStats: () => town.stats,
    map: () => mapUrl,
    quality: () => ({ mode, features, renderScale: ctx.renderScale, software, tier: auto?.tier.id ?? null, antialias: ctx.hasAntialias, shadows: ctx.renderer.shadowMap.enabled }),
    /**
     * Phase 3.18.2A: Auto graphics diagnostics (null unless Auto is on): tier, resolution, MSAA, recent windows and
     * frame times, transitions and their reasons, plus the rendering features actually active right now.
     */
    autoQuality: () => {
      if (!auto) return null;
      const c = ctx.renderer.domElement, sun = env.sun.shadow;
      return {
        ...auto.describe(),
        active: {
          antialias: ctx.hasAntialias,
          shadows: ctx.renderer.shadowMap.enabled && env.sun.castShadow,
          shadowMapSize: sun.mapSize.x,
          shadowUpdate: ctx.renderer.shadowMap.autoUpdate ? 'every frame' : 'cached',
          detail: features,
          farPlane: camera.far,
          pixelRatio: ctx.renderScale,
          canvas: `${c.width}x${c.height}`,
          snowfall: snow.describe(),
          decorationsDetail: christmas.describe().detail,
          evening: env.look.evening,
          winter: environment === 'christmas',
        },
        safeForRendererChange: rendererChangeIsSafe(),
        measuring: autoMeasuring(),
        renderersCreated: ctx.created,
      };
    },
    /** Tests only: feed Auto a frame rate computed from its state ({scale, level, antialias}) instead of the measured one; null to stop. */
    autoFeed: (fn: typeof autoFeed) => {
      autoFeed = typeof fn === 'function' ? fn : null;
    },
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
      if (yaw !== undefined) { state.yaw = yaw; follow.placeBehind(yaw); } // facing follows the camera's aim (Phase 3.21.6), so turn it too
    },
    jump: () => controller.requestJump(),
    tuning: controller.tuning,
    ceilingAt: (x: number, z: number) => town.ceiling.nearest(x, z),
    camera: follow,
    /** Phase 3.18.3A: the zombie bots as drawn (empty without bots), and the crowd's counters. */
    bots: () => bots.describe(),
    botStats: () => ({ ...bots.stats, count: bots.size }),
    /** Phase 3.19.1: Survival as the page shows it (the server's state, our health and defeats, the HUD's text, how many zombies are drawn). */
    survival: () => ({
      state: net.survival,
      hp: net.hp,
      maxHp: net.maxHp,
      defeats: myDefeats(),
      eliminated: !!net.survival && net.game.down,
      zombiesDrawn: bots.stats.animated,
      zombiesTotal: bots.size,
      healthPickups: [...collectibles.list.values()].filter((c) => c.kind === 'health').length,
      hud: Array.from(document.querySelectorAll('.sv-panel, .sv-banner, .sv-out, .sv-health')).map((e) => ({ cls: (e as HTMLElement).className.split(' ').find((c) => c.startsWith('sv-')) ?? '', hidden: (e as HTMLElement).hidden, text: (e as HTMLElement).innerText })),
    }),
    /** Phase 3.19.9: the boss as the page shows him (his bar, the slam warning and aura, the effects played). */
    boss: () => ({ state: net.survival?.boss ?? null, hud: bossHud.describe(), fx: bossFx.describe(), bursts: speciesFx.describe().played }),
    /** Development and benchmarks: shows a made-up snapshot (a crowd in view) or forgets every bot; the server is not involved. */
    botsApply: (msg: Parameters<typeof bots.apply>[0]) => bots.apply(msg, performance.now() / 1000),
    botsClear: () => bots.clear(),
    /**
     * Tests (Phase 3.21.7): combat as the page shows it: our health, the enemy bars, whether a shove is moving us, the crosshair's target and its
     * effects counters, plus the personal bar's DOM.
     */
    combat: () => {
      const bar = document.querySelector('.sv-health') as HTMLElement | null;
      return {
        hp: net.hp, maxHp: net.maxHp, shoving: controller.knocked, target: crosshairTarget, bars: bars.describe(), shoves: speciesFx.played.shove,
        hud: bar ? { hidden: bar.hidden, text: bar.innerText, low: bar.classList.contains('low'), out: bar.classList.contains('out'), pvp: !!document.getElementById('app')?.classList.contains('hp-pvp'), rect: bar.hidden ? null : bar.getBoundingClientRect().toJSON() } : null,
        health: Object.fromEntries([...net.roster.keys()].map((id) => [id, net.healthOf(id)])),
      };
    },
    /** Tests (Phase 3.21.11): the mystery crates as shown, the prompt, our boosts (s left) and what they set, the HUD's chips. */
    crates: () => ({
      ...crates.describe(), near: nearCrateId, prompt: nearCrateId ? cratePrompt : null,
      promptText: document.getElementById('refill-prompt')!.hidden ? null : document.getElementById('refill-text')!.textContent,
      boosts: Object.fromEntries(BOOST_IDS.map((id) => [id, net.boostLeft(id)])), shield: net.abilityLeft(2),
      speed: controller.speedMultiplier, cooldown: controller.tuning.swingCooldown, bursts: speciesFx.played.crate, sounds: audio.describe().played,
      chips: [...document.querySelectorAll<HTMLElement>('#abilities .ab')].filter((e) => !e.hidden && !e.closest('[hidden]')).map((e) => ({ cls: e.className, text: e.innerText.replace(/\s+/g, ' ').trim(), rect: e.getBoundingClientRect().toJSON() })),
      feed: [...document.querySelectorAll('#feed div')].map((e) => e.textContent),
    }),
    openCrate: () => tryCrate(),
    /** Screenshots: shows a crate (or opens one) as if the server had said so; the server is not involved. */
    crateShow: (x: number, y: number, z: number, id = 9001) => { crates.add([id, x, y, z, 0, 0]); return id; },
    crateOpenShown: (id: number, reward: CrateRewardId) => {
      const c = crates.list.get(id);
      if (c) speciesFx.crateOpen(c.x, c.y, c.z, rewardColors[reward]);
      crates.opened(id, reward);
    },
    crateOpeningShown: (id: number, player: number) => crates.opening(id, player),
    /** Tests: the falling snow on or off (pixel measurements of a character), whatever the environment; returns its state. */
    snowfall: (on?: boolean) => { if (typeof on === 'boolean') snow.setEnabled(on); return snow.describe(); },
    net: () => ({ status: net.status, count: net.count, you: net.you, stats: { ...net.stats }, remotes: remotes.describe() }),
    netDrop: () => net.simulateDrop(),
    swing: () => controller.requestSwing(),
    /** Tests (Phase 3.21.8): our weapon, its reach and pace now, what is in hand, the shots drawn. */
    weapon: () => ({
      primary: state.primary, held: character.accessory, range: primaryAim().range, cooldown: controller.tuning.swingCooldown, saved: net.savedWeapon,
      target: crosshairTarget, crosshair: crosshair.root.className, fx: weaponFx.describe(), sparks: speciesFx.describe().played,
      others: remotes.describe().map((r) => ({ id: r.id, primary: r.primary, held: r.accessory })),
    }),
    /** Tests (Phase 3.21.7): the aim as solved now: the facing, the camera's own facing, whether a foe is in the primary's real hit area, the aim ray. */
    aim: () => {
      const now = performance.now() / 1000;
      const yaw = aimYawNow();
      follow.aimRay(aimRay);
      return { yaw, cameraYaw: wrapAngle(follow.yaw + Math.PI), target: aimTarget(now, yaw) >= 0, ray: { ...aimRay }, reach: primaryAim().range, character: state.yaw };
    },
    /**
     * Teams and species abilities (Phase 3.16): our team, kit and cooldowns, the team totals, the
     * ability bar, the effects played, the team marker and the look shown.
     */
    teams: () => ({
      team: net.team,
      kit: net.kit,
      teamScores: net.teamScores,
      specialLeft: net.specialLeft(),
      swingCooldown: controller.tuning.swingCooldown,
      // Character strengths (Phase 3.20): our speeds and pose references, and the reach the last Energy Pulse was drawn to.
      strengths: { walkSpeed: controller.tuning.walkSpeed, sprintSpeed: controller.tuning.sprintSpeed, walkRef: character.walkSpeedRef, sprintRef: character.sprintSpeedRef, pulseRange: primaryRange('energy-pulse', teamNow()), lastPulseReach: speciesFx.lastPulseReach },
      state: { primary: state.primary, special: state.special, specialTime: state.specialTime, swingTime: state.swingTime },
      hud: hud.describeKit(),
      fx: speciesFx.describe(),
      marker: character.teamShown,
      look: character.appearance,
      saved: look,
      accessory: character.accessory,
      scoreboard: [...document.querySelectorAll('#scoreboard .sb-team')].map((e) => e.textContent),
      help: document.getElementById('help-special')!.hidden ? null : document.getElementById('help-special')!.textContent,
    }),
    /** Presses Q (the special ability); false if nothing was sent. */
    special: () => useSpecial(),
    /** Where a Teleport would go now (null: no room). */
    teleportTarget: () => teleportTarget(),
    welcome: () => ({ visible: welcome.visible, editing: welcome.editing, playing, nickname, step: welcome.describe().step }),
    /**
     * Input (Phase 3.16.2): the device, whether touch is the way of playing, the touch controls (stick,
     * sprint, buttons and labels), the movement intent the controller gets, the camera's target
     * angles, and the rotate hint.
     */
    input: () => ({
      device,
      touchUi: input.touchUi,
      ...input.touch.describe(),
      intent: { ...input.moveIntent() },
      camera: { yaw: follow.yaw, pitch: follow.pitch },
      rotateHint: rotateHint.shown,
      lockHint: !document.getElementById('lock-hint')!.hidden,
      scoreboard: !document.getElementById('scoreboard')!.hidden,
      settings: settingsSheet.visible,
    }),
    /** Presses a touch button as a finger would (tests). */
    touchPress: (action: TouchAction) => input.touch.press(action),
    touchSettings: () => ({ ...touchStore.settings }),
    setTouchSettings: (patch: Partial<TouchSettings>) => touchStore.update(patch),
    openSettings: () => openSettings(),
    /**
     * Display (Phases 3.16.3–3.16.4): fullscreen (automatic and manual), standalone, and the viewport:
     * the canvas, its drawing buffer and the camera aspect, the page's scroll extents, the safe areas.
     */
    display: () => {
      const root = document.documentElement;
      const css = getComputedStyle(root);
      return {
        ...display.describe(),
        render: ctx.describe(),
        viewport: { w: innerWidth, h: innerHeight, vv: window.visualViewport ? { w: visualViewport!.width, h: visualViewport!.height } : null },
        scroll: { x: scrollX, y: scrollY, w: root.scrollWidth, h: root.scrollHeight, cw: root.clientWidth, ch: root.clientHeight, bodyW: document.body.scrollWidth, bodyH: document.body.scrollHeight },
        safe: { top: css.getPropertyValue('--sat').trim(), right: css.getPropertyValue('--sar').trim(), bottom: css.getPropertyValue('--sab').trim(), left: css.getPropertyValue('--sal').trim() },
      };
    },
    /** Mini-map (Phase 3.16.7): what it shows now, the raw radar pings, and ways to drive it in tests. */
    minimap: () => minimap.describe(),
    minimapOpen: () => minimap.open(),
    minimapClose: () => minimap.close(true),
    minimapSettings: (patch?: { shown?: boolean; key?: string }) => {
      if (patch) miniStore.update(patch);
      return { ...miniStore.settings };
    },
    minimapPoint: (x: number, y: number) => minimap.fullPointToWorld(x, y),
    radar: () => [...net.radar].map(([id, r]) => ({ id, x: r.x, z: r.z, age: performance.now() / 1000 - r.at })),
    /** The character policy (Phase 3.16.1) of a mode: choose / team. */
    characterPolicy: (id: keyof typeof MODES) => characterPolicy(MODES[id]),
    /** Lobby and rooms (Phases 3.13–3.14): screen, connection, the room as the server describes it, buttons. */
    lobby: () => ({ ...lobby.describe(), playing, offline: offlineExplore, menu: !escMenu.el.hidden, hudRoom: $('room-chip').hidden ? null : $('room-chip-code').textContent }),
    /** Rounds (Phase 3.15): the round as shown (bar, countdown, alerts, results, cues) and whether the player waits. */
    round: () => ({ ...roundUi.describe(), controller: controller.enabled, menu: !escMenu.el.hidden, paused: net.paused, pauseShade: !pauseShade.el.hidden, escStatus: escStatus.el.hidden ? null : escStatus.el.textContent, lockHint: !document.getElementById('lock-hint')!.hidden }),
    /** Survival upgrades (Phase 3.19.6): the cards as shown, the server's state, the modifiers in use and what they set. */
    upgrades: () => ({
      ...upgradePicker.describe(), state: net.upgrades, mods: net.mods, pickerCursor, locked: mouse.locked,
      walkSpeed: controller.tuning.walkSpeed, sprintSpeed: controller.tuning.sprintSpeed, swingCooldown: controller.tuning.swingCooldown,
      pulseRange: upgradedRange(primaryRange('energy-pulse', teamNow()), net.mods), lastPulseReach: speciesFx.lastPulseReach, frostFx: speciesFx.played.frost,
      hp: net.hp, maxHp: net.maxHp,
    }),
    /** Tests (Phase 3.19.8): shows an upgrade state as if the server sent it (a short offer late in an endless match); the server is not involved. */
    upgradesShow: (u: Parameters<typeof upgradePicker.set>[0]) => upgradePicker.set(u, null),
    /** Appearance (Phase 3.8): applied, selected on the customization screen, and its preview. */
    look: () => ({ applied: character.appearance, selected: welcome.selected, accessoryTop: character.accessoryTop, preview: welcome.preview.describe() }),
    selectLook: (l: Look) => welcome.setLook(l),
    /** Species selection (Phase 3.12): the welcome screen's step, the selected species and the card previews. */
    species: () => welcome.describe(),
    chooseSpecies: (s: SpeciesId, customize = true) => welcome.chooseSpecies(s, customize),
    cardTurn: (s: SpeciesId, yaw: number) => welcome.cardPreview(s)?.turnTo(yaw),
    previewTurn: (yaw: number) => welcome.preview.turnTo(yaw),
    /** Pins the preview's framing height (m; null = fit the character), for comparison screenshots. */
    previewFraming: (top: number | null) => {
      welcome.preview.framingTop = top;
    },
    /** The character in the customization preview (screenshots and tests). */
    previewCharacter: () => welcome.preview.shown,
    customize: () => openCustomize(),
    escMenu: () => !escMenu.el.hidden,
    cosmetics: () => buildAllAccessories(),
    /** Species rigs (Phase 3.12): the local character's meshes and triangles, and each species' triangles per detail level. */
    rig: () => ({
      local: character.describeRig(),
      triangles: Object.fromEntries((['alien', 'zombie'] as const).map((s) => [s, Object.fromEntries((['low', 'medium', 'high'] as const).map((d) => [d, rigTriangles(s, d)]))])),
    }),
    localCharacter: character,
    /** Remote players (screenshots: holding their characters in a neutral pose). */
    remotePlayers: remotes,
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
    /** Snowballs (Phase 3.10): our count, the supply in reach, supplies, flights, what the hand holds. */
    snowballs: () => ({
      enabled: snowballsOn(), // false in Survival (Phase 3.21)
      suppliesShown: supplies.object.visible,
      count: net.snow,
      capacity: SNOWBALLS.capacity,
      near: nearSupply,
      prompt: !document.getElementById('refill-prompt')!.hidden,
      hud: document.getElementById('snowballs')!.hidden ? null : document.getElementById('snowballs')!.textContent,
      supplies: supplies.describe(),
      flights: snowballs.describe(),
      held: character.accessory,
      throwTime: state.throwTime,
      online: net.online,
    }),
    /** Throws as a click would (optionally towards `yaw` instead of the camera); null if it can't. */
    throwSnowball: (yaw?: number) => requestThrow(yaw),
    /** Presses E: refills at the supply in reach. */
    refill: () => tryRefill(),
    /** Where a snowball from (x, y, z) towards yaw would stop (m), as a throw measures it. */
    snowballStop: (x: number, y: number, z: number, yaw: number) => snowballStop(x, y, z, yaw),
    supplyPosition: (id: number) => supplies.position(id),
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
    /** Audio (Phase 3.11): engine state and counters, music, ambience, footsteps, what played. */
    audio: () => audio.describe(),
    /** The results celebration (Phase 3.18): what it shows, skip, and replay. */
    celebration: () => roundUi.celebration.describe(),
    celebrationSkip: () => roundUi.celebration.skip(),
    audioSettings: () => ({ ...audioStore.settings }),
    setAudio: (patch: Partial<Record<'master' | 'sfx' | 'music' | 'ambience', number>> & { muted?: boolean; defaults?: boolean }) => {
      if (patch.defaults) audioStore.restoreDefaults();
      for (const k of ['master', 'sfx', 'music', 'ambience'] as const) if (typeof patch[k] === 'number') audioStore.setVolume(k, patch[k]!);
      if (typeof patch.muted === 'boolean') audioStore.setMuted(patch.muted);
    },
    /** Plays a sound as the game would (at (x, y, z) if given); true if it started. */
    playSound: (id: SoundId, at?: { x: number; y: number; z: number }) => {
      if (!(id in SOUNDS)) throw new Error(`Unknown sound "${id}"`);
      return audio.engine.play(id, at ? { at } : { local: true });
    },
    /** Volume factor and pan a positional sound `id` at (x, y, z) would get now. */
    audioSpatial: (id: SoundId, x: number, y: number, z: number) => {
      const d = SOUNDS[id];
      return audio.engine.spatial(x, y, z, d.ref, d.range, { gain: 0, pan: 0, dist: 0 });
    },
    /** The mix of one local footstep (gain, rate) of a species, walking or sprinting (Phase 3.16.6). */
    stepMix: (species: SpeciesId, sprint: boolean) => stepMix(species, { sprint, foot: 0, speed: sprint ? 6.5 : 4.2, weight: 1 }, true),
    /** Plays eight steps of a species on a surface at the walking or sprinting cadence (the soundboard's). */
    previewSteps: (species: SpeciesId, surface: StepSurface, sprint: boolean, count = 8) => audio.previewSteps(species, surface, sprint, count),
    /** Level, length and frequency content of a rendered sound (analysis.ts, loaded on demand). */
    analyzeSound: async (id: SoundId) => (await import('./audio/analysis')).analyze(await audio.engine.variantsOf(id)),
    /** RMS (dBFS) of the music loop playing now (before its channel volume), for comparing levels with the effects. */
    musicLevel: () => {
      const b = audio.music.playingBuffer;
      if (!b) return { rmsDb: -99, seconds: 0 };
      let sum = 0, n = 0;
      for (let c = 0; c < b.numberOfChannels; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < d.length; i += 7) { sum += d[i] * d[i]; n++; }
      }
      return { rmsDb: Math.round(20 * Math.log10(Math.sqrt(sum / Math.max(1, n)) + 1e-9) * 10) / 10, seconds: b.duration };
    },
    /** Sounds playing now, by id. */
    voicesBy: () => audio.engine.activeBy(),
    /** Footstep surface at (x, z), standing at height y (default: the ground). */
    surfaceAt: (x: number, z: number, y?: number) => audio.surfaceAt(x, y ?? town.heightfield.sample(x, z), z),
    surfaceCounts: () => ({ ...town.surfaces.counts }),
    /** Decodes an audio file into the cache (optional assets); resolves to its duration (s). */
    loadAudioFile: async (url: string) => (await audio.engine.loadFile(url)).duration,
    /** Rendered levels of every sound effect (dBFS at play gain). */
    audioLevels: () => audio.engine.levels(),
    /**
     * Seamless-loop check of the music and ambience beds playing now: the jump from the last
     * sample back to the first, against the typical sample-to-sample change in the loop.
     */
    audioSeams: () => {
      const list = [
        ...(audio.music.playingBuffer ? [{ name: `music:${audio.music.describe().playing}`, b: audio.music.playingBuffer }] : []),
        ...audio.ambience.buffers.map((b, i) => ({ name: `ambience:${audio.ambience.describe().playing}:${i}`, b })),
      ];
      return list.map(({ name, b }) => {
        let jump = 0, typical = 0, max = 0;
        for (let c = 0; c < b.numberOfChannels; c++) {
          const d = b.getChannelData(c);
          jump = Math.max(jump, Math.abs(d[d.length - 1] - d[0]));
          let s = 0;
          for (let i = 1; i < d.length; i++) {
            const v = Math.abs(d[i] - d[i - 1]);
            s += v;
            if (v > max) max = v;
          }
          typical = Math.max(typical, s / (d.length - 1));
        }
        return { name, seconds: Math.round(b.duration * 100) / 100, rate: b.sampleRate, jump: +jump.toFixed(5), typical: +typical.toFixed(5), maxStep: +max.toFixed(5) };
      });
    },
    scene,
    presets: QUALITY_PRESETS,
  };
  // The full surface (teleport, live tuning and scene objects, injected server messages) is for development and the tests, which run
  // on this machine or the local network. A public deployment offers only read-only diagnostics, for bug reports (Phase 3.20).
  // Not a security boundary: the server checks everything that matters (cooldowns, damage, upgrades, pause rights).
  const exposed = import.meta.env.DEV || isLocalHost(location.hostname)
    ? debugApi
    : Object.freeze(Object.fromEntries(PUBLIC_DEBUG.map((k) => [k, debugApi[k]])));
  Object.assign(window, { koreez: exposed, avz: exposed });
}

/** Read-only diagnostics kept on a public deployment. */
const PUBLIC_DEBUG = ['perf', 'fpsHistory', 'quality', 'autoQuality', 'display', 'input', 'net', 'game', 'lobby', 'round', 'survival', 'boss', 'upgrades', 'audio'] as const;

/** This machine or the local network (development, tests, a phone on the same Wi-Fi). */
function isLocalHost(host: string): boolean {
  return host === 'localhost' || host === '::1' || host === '[::1]' || host.endsWith('.local') || /^127\./.test(host) || /^(10|192\.168)\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

start().catch((err) => console.error(err));
