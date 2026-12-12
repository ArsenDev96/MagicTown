import {
  AdditiveBlending,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  type Object3D,
} from 'three';
import { SURVIVAL, type BossState } from '../../shared/survival.ts';

/**
 * Survival's boss in the world (Phase 3.19.9): what the server's boss state looks like round him. Five meshes in all, made once
 * and reused for every boss of the session (nothing is allocated while he fights; no lights, no shadows):
 *
 *   the slam's warning   a red disc marked on the ground round him that fills from the middle out while the slam winds up,
 *                        with a bright pulsing edge at its full radius: get out of it (or jump as it lands)
 *   his aura             a ring of light at his feet (his green; red and pulsing, with a column of heat round him, in Rage Mode)
 *   lift                 how high he is drawn: climbing out of the ground when he appears, and the jump of his slam
 *
 * One-shot bursts (rise, slam, summon, rage, fall) are SpeciesFx's; this class says when (`events`), comparing each state with the
 * last, so a page that joins or reconnects mid-fight shows the fight as it is without replaying what already happened.
 */

export interface BossEvents {
  rise: boolean;
  /** A slam landed: where, and its radius. */
  slam: { x: number; z: number; r: number } | null;
  summon: boolean;
  rage: boolean;
  down: boolean;
  /** A slam started winding up. */
  windup: boolean;
}

const RISE_S = 1.6;
const RISE_DEPTH = 3.4;
const JUMP_HEIGHT = 1.5;

const ease = (u: number) => 1 - (1 - u) * (1 - u);

export class BossFx {
  private readonly disc: Mesh;
  private readonly edge: Mesh;
  private readonly aura: Mesh;
  private readonly heat: Mesh;
  private readonly discMat: MeshBasicMaterial;
  private readonly edgeMat: MeshBasicMaterial;
  private readonly auraMat: MeshBasicMaterial;
  private readonly heatMat: MeshBasicMaterial;
  private boss: BossState | null = null;
  private paused = false;
  private receivedAt = 0;
  /** The slam being wound up: its whole wind-up (ms, as first seen), and where. */
  private slamTotal = 0;
  private slamKey = '';
  /** When the current boss was first seen rising (s; -1: not rising). */
  private riseAt = -1;
  private time = 0;
  /** Counts of what was shown (tests). */
  readonly played = { rise: 0, slam: 0, summon: 0, rage: 0, fall: 0, windup: 0 };

  constructor(private readonly scene: Object3D) {
    const flat = (m: Mesh) => {
      m.rotation.x = -Math.PI / 2;
      m.frustumCulled = false;
      m.visible = false;
      m.castShadow = m.receiveShadow = false;
      scene.add(m);
      return m;
    };
    this.discMat = new MeshBasicMaterial({ color: '#ff3b2e', transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.edgeMat = new MeshBasicMaterial({ color: '#ffc23a', transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.auraMat = new MeshBasicMaterial({ color: '#7dff4a', transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, toneMapped: false, fog: false });
    this.heatMat = new MeshBasicMaterial({ color: '#ff5a2e', transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, toneMapped: false, fog: false });
    this.disc = flat(new Mesh(new CircleGeometry(1, 56), this.discMat));
    this.disc.name = 'BossSlamWarning';
    this.disc.renderOrder = 2;
    this.edge = flat(new Mesh(new RingGeometry(0.93, 1, 72, 1), this.edgeMat));
    this.edge.name = 'BossSlamEdge';
    this.edge.renderOrder = 3;
    this.aura = flat(new Mesh(new RingGeometry(0.62, 1, 48, 1), this.auraMat));
    this.aura.name = 'BossAura';
    this.aura.renderOrder = 3;
    this.heat = new Mesh(new CylinderGeometry(1, 1.25, 1, 28, 1, true), this.heatMat);
    this.heat.name = 'BossRageHeat';
    this.heat.frustumCulled = false;
    this.heat.visible = false;
    this.heat.renderOrder = 3;
    scene.add(this.heat);
  }

  /**
   * A new boss state (null: no boss). `init`: it came with world:init (a fresh page): nothing is replayed. Returns what to play once.
   */
  set(b: BossState | null, paused: boolean, now: number, init: boolean): BossEvents {
    const prev = this.boss;
    const ev: BossEvents = { rise: false, slam: null, summon: false, rage: false, down: false, windup: false };
    const same = !!b && !!prev && prev.id === b.id;
    if (b && !init) {
      if (!same && !b.down) { ev.rise = true; this.riseAt = now; this.played.rise++; }
      if (same) {
        if (b.slams > prev.slams && prev.slam) { ev.slam = { x: prev.slam[0], z: prev.slam[1], r: prev.slam[2] }; this.played.slam++; }
        if (b.summons > prev.summons) { ev.summon = true; this.played.summon++; }
        if (b.rage && !prev.rage) { ev.rage = true; this.played.rage++; }
        if (b.down && !prev.down) { ev.down = true; this.played.fall++; }
      }
    }
    if (!b || !same) this.riseAt = b && ev.rise ? now : -1;
    // The slam's warning: a new one starts its fill from the time it had left when first seen.
    const key = b?.slam ? `${b.id}|${b.slams}|${b.slam[0]}|${b.slam[1]}` : '';
    if (key && key !== this.slamKey) {
      this.slamTotal = Math.max(1, init || !b!.slam ? SURVIVAL.boss.slam.windupMs : Math.max(b!.slam[3], 1));
      if (!init) { ev.windup = true; this.played.windup++; }
    }
    this.slamKey = key;
    this.boss = b;
    this.paused = paused;
    this.receivedAt = now;
    return ev;
  }

  /** ms left until the slam lands (frozen while paused), or -1 without one. */
  private slamLeft(now: number): number {
    const s = this.boss?.slam;
    if (!s || this.boss?.down) return -1;
    return Math.max(0, s[3] - (this.paused ? 0 : (now - this.receivedAt) * 1000));
  }

  /** How high boss `id` is drawn now (m): rising out of the ground, or the jump of his slam; 0 otherwise. */
  lift(id: number, now: number): number {
    const b = this.boss;
    if (!b || b.id !== id) return 0;
    if (this.riseAt >= 0) {
      const u = (now - this.riseAt) / RISE_S;
      if (u < 1) return -RISE_DEPTH * (1 - ease(Math.max(0, u)));
      this.riseAt = -1;
    }
    const left = this.slamLeft(now);
    if (left < 0) return 0;
    const u = 1 - left / this.slamTotal;
    if (u < 0.2) return -0.18 * Math.sin((u / 0.2) * Math.PI * 0.5); // he crouches…
    if (u < 0.78) return -0.18 + (JUMP_HEIGHT + 0.18) * ease((u - 0.2) / 0.58); // …leaps…
    return JUMP_HEIGHT * (1 - Math.pow((u - 0.78) / 0.22, 2)); // …and comes crashing down
  }

  /**
   * Every frame (`dt`, `now` in s): the warning and the aura follow the boss. `at`: where he is drawn (feet, on the ground), or null
   * when he is not drawn; `ground` samples the ground's height.
   */
  update(dt: number, now: number, at: { x: number; z: number } | null, ground: (x: number, z: number) => number): void {
    this.time += dt;
    const b = this.boss;
    const left = this.slamLeft(now);
    const warn = !!b && left >= 0;
    this.disc.visible = this.edge.visible = warn;
    if (warn) {
      const [x, z, r] = b!.slam!;
      const y = ground(x, z) + 0.07;
      const u = Math.min(1, Math.max(0, 1 - left / this.slamTotal));
      const fill = Math.max(0.05, u) * r;
      this.disc.position.set(x, y, z);
      this.disc.scale.set(fill, fill, 1);
      this.discMat.opacity = 0.22 + 0.2 * u;
      this.edge.position.set(x, y + 0.01, z);
      this.edge.scale.set(r, r, 1);
      this.edgeMat.opacity = 0.55 + 0.4 * Math.abs(Math.sin(this.time * (6 + 10 * u)));
    }
    const show = !!b && !b.down && !!at;
    this.aura.visible = show;
    this.heat.visible = show && !!b?.rage;
    if (!show) return;
    const y = ground(at!.x, at!.z);
    const rage = !!b!.rage;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (rage ? 9 : 3));
    const r = rage ? 2.1 + 0.25 * pulse : 1.8;
    this.aura.position.set(at!.x, y + 0.05, at!.z);
    this.aura.scale.set(r, r, 1);
    this.auraMat.color.set(rage ? '#ff4a2e' : '#7dff4a');
    this.auraMat.opacity = rage ? 0.45 + 0.4 * pulse : 0.28 + 0.12 * pulse;
    if (rage) {
      const h = 4.2 + 0.3 * pulse;
      this.heat.position.set(at!.x, y + h / 2, at!.z);
      this.heat.scale.set(1.35, h, 1.35);
      this.heatMat.opacity = 0.1 + 0.1 * pulse;
    }
  }

  /** Tests: what is shown. */
  describe(): { boss: number; warning: boolean; warningRadius: number; fill: number; aura: boolean; rage: boolean; played: Record<string, number> } {
    return {
      boss: this.boss?.id ?? 0, warning: this.disc.visible, warningRadius: this.edge.visible ? this.edge.scale.x : 0, fill: this.disc.visible ? this.disc.scale.x : 0,
      aura: this.aura.visible, rage: this.heat.visible, played: { ...this.played },
    };
  }

  dispose(): void {
    for (const m of [this.disc, this.edge, this.aura, this.heat]) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    for (const m of [this.discMat, this.edgeMat, this.auraMat, this.heatMat]) m.dispose();
  }
}
