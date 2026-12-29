import { iconCanvas, mysteryCanvas, type IconKind } from '../fx/powerupArt';
import { crateMarkerCanvas } from '../fx/crateArt';
import {
  COMPACT_RADIUS_M, MAP_RATE_HZ, compactView, fullView, mapToWorld, planMarkers, pulseProgress,
  type MapSources, type MapView, type Marker,
} from './minimap/mapModel';
import { keyLabel, type MiniMapSettingsStore } from './minimap/miniMapSettings';
import type { StaticMap } from './minimap/staticMap';

export type { MapSources } from './minimap/mapModel';

const COLORS = {
  self: '#ffffff',
  selfEdge: '#2a2140',
  ally: '#3ee6a8',
  foe: '#ff4a5c',
  rim: 'rgba(255, 255, 255, 0.55)',
  north: '#ff8a5c',
  letter: 'rgba(255, 255, 255, 0.72)',
  tick: 'rgba(255, 255, 255, 0.28)',
};

/** Where the opened full map can be asked to give controls back. */
export interface MiniMapHooks {
  /** The full map opened: the game releases held keys, touches and the mouse. */
  onOpen(): void;
  /** The full map closed: the game takes the controls back. `byClick`: closed by a click or tap (so the mouse may be captured again). */
  onClose(byClick: boolean): void;
  /** A finger or the mouse pressed the small map (it keeps the press; touch lets a drag from it turn the camera). */
  onPress?(e: PointerEvent): void;
}

const dpr = () => Math.min(2, window.devicePixelRatio || 1);

/**
 * The tactical mini-map (Phase 3.16.7): a circular radar centred on the local player, north up, and a
 * full-town overview that opens from it. Canvas 2D; the town's picture is drawn once (staticMap.ts) and
 * only cropped each update, and the markers are redrawn about MAP_RATE_HZ times a second while shown.
 * What is shown, and why, is in minimap/mapModel.ts: the local player and teammates always, an opponent
 * only as a short-lived red ping where the server accepted one of its offensive actions.
 */
export class MiniMap {
  readonly el = document.createElement('button');
  readonly full = document.createElement('div');
  private readonly cvs = document.createElement('canvas');
  private readonly fullCvs = document.createElement('canvas');
  private readonly cg: CanvasRenderingContext2D;
  private readonly fg: CanvasRenderingContext2D;
  private readonly legend = document.createElement('p');
  private readonly closeBtn = document.createElement('button');
  private readonly markers: Marker[] = [];
  private count = 0;
  private readonly cview: MapView = { cx: 0, cz: 0, scale: 1, w: 0, h: 0 };
  private readonly fview: MapView = { cx: 0, cz: 0, scale: 1, w: 0, h: 0 };
  private readonly sprites = new Map<string, HTMLCanvasElement>();
  private lastDraw = -1e9;
  private shownNow = false;
  private open_ = false;
  private lastSize = { c: 0, f: 0 };
  /** Redraws since the page loaded (tests: nothing is drawn while hidden). */
  draws = 0;
  /** Time spent drawing, total and the slowest single draw (ms): the tests and the performance notes read it. */
  readonly cost = { total: 0, max: 0 };
  /** Where the map may be asked to open, and whether the game is in a state where it can. */
  available: () => boolean = () => true;
  private world: StaticMap | null = null;
  private lastSrc: MapSources | null = null;

  constructor(private readonly parent: HTMLElement, private readonly store: MiniMapSettingsStore, private readonly hooks: MiniMapHooks) {
    const el = this.el;
    el.type = 'button';
    el.id = 'minimap';
    el.className = 'hud minimap';
    el.hidden = true;
    el.setAttribute('aria-label', 'Mini-map. Open the full map');
    this.cvs.className = 'mm-canvas';
    el.append(this.cvs);
    // A press on the map never reaches the game (no mouse capture, no swing, no camera drag).
    el.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.hooks.onPress?.(e); });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle(true);
    });

    const full = this.full;
    full.id = 'map-full';
    full.className = 'map-full';
    full.hidden = true;
    full.setAttribute('role', 'dialog');
    full.setAttribute('aria-modal', 'true');
    full.setAttribute('aria-label', 'Town map');
    full.innerHTML = `<section class="mf-card"><header class="mf-head"><h2 class="mf-title">Town map</h2></header><div class="mf-body"></div><p class="mf-legend"></p></section>`;
    this.closeBtn.type = 'button';
    this.closeBtn.id = 'map-close';
    this.closeBtn.className = 'mf-close';
    this.closeBtn.setAttribute('aria-label', 'Close the map');
    this.closeBtn.innerHTML = '<span aria-hidden="true">✕</span> Close';
    full.querySelector('.mf-head')!.append(this.closeBtn);
    this.fullCvs.className = 'mf-canvas';
    full.querySelector('.mf-body')!.append(this.fullCvs);
    this.legend.className = 'mf-legend';
    full.querySelector('.mf-legend')!.replaceWith(this.legend);
    for (const t of ['pointerdown', 'mousedown', 'touchstart']) full.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    this.closeBtn.addEventListener('click', () => this.close(true));
    full.addEventListener('click', (e) => {
      if (e.target === full) this.close(true);
    });
    parent.append(el, full);
    this.cg = this.cvs.getContext('2d')!;
    this.fg = this.fullCvs.getContext('2d')!;

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.open_) {
        e.preventDefault();
        e.stopPropagation();
        this.close(false);
        return;
      }
      if (e.code !== this.store.settings.key || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (this.open_) this.close(false);
      else if (this.available()) this.open();
    }, true);
    const ro = new ResizeObserver(() => this.sizeCanvases());
    ro.observe(this.cvs);
    ro.observe(this.fullCvs);
    store.subscribe(() => {
      this.refreshLegend();
      const hk = document.getElementById('help-mapkey');
      if (hk) hk.textContent = keyLabel(this.store.settings.key);
    });
    this.refreshLegend();
  }

  /** The town's picture (null until the town has loaded: the map then shows only the markers). */
  setWorld(world: StaticMap): void {
    this.world = world;
  }

  get expanded(): boolean {
    return this.open_;
  }

  get visible(): boolean {
    return this.shownNow;
  }

  open(): void {
    if (this.open_) return;
    this.open_ = true;
    this.full.hidden = false;
    this.sizeCanvases();
    this.hooks.onOpen();
    this.lastDraw = -1e9; // draw at the next update
    this.closeBtn.focus({ preventScroll: true });
    if (this.lastSrc) this.draw(this.lastSrc, performance.now() / 1000);
  }

  close(byClick: boolean): void {
    if (!this.open_) return;
    this.open_ = false;
    this.full.hidden = true;
    this.hooks.onClose(byClick);
  }

  toggle(byClick = false): void {
    if (this.open_) this.close(byClick);
    else if (this.available()) this.open();
  }

  private refreshLegend(): void {
    this.legend.textContent = `You · Teammates · Opponents show for 3 seconds where they attacked · Power-ups.  ${keyLabel(this.store.settings.key)} or Esc closes.`;
  }

  /** Backing-store sizes follow the elements' CSS sizes (called when they change, not every frame). */
  private sizeCanvases(): void {
    const d = dpr();
    for (const [cvs, key] of [[this.cvs, 'c'], [this.fullCvs, 'f']] as const) {
      const w = Math.round(cvs.clientWidth * d), h = Math.round(cvs.clientHeight * d);
      if (w > 0 && h > 0 && (cvs.width !== w || cvs.height !== h)) {
        cvs.width = w;
        cvs.height = h;
        this.lastDraw = -1e9;
      }
      this.lastSize[key] = w;
    }
  }

  /**
   * Called every frame. `active`: the game is on and the map may show. Draws at MAP_RATE_HZ; while the
   * map is hidden (not playing, or hidden in Settings) nothing is computed or drawn.
   */
  update(src: MapSources, active: boolean): void {
    const show = active && this.store.settings.shown;
    if (show !== this.shownNow) {
      this.shownNow = show;
      this.el.hidden = !show;
      this.parent.classList.toggle('has-minimap', show);
      this.lastDraw = -1e9;
      if (show) this.sizeCanvases();
    }
    if (!active && this.open_) this.close(false);
    this.lastSrc = src;
    if (!show && !this.open_) {
      this.count = 0; // nothing is on a hidden map (no stale markers for anyone to read)
      return;
    }
    if (src.now - this.lastDraw < 1 / MAP_RATE_HZ) return;
    this.lastDraw = src.now;
    this.draw(src, src.now);
  }

  /** Redraws now (tests, and the moment the full map opens). */
  draw(src: MapSources, _now: number): void {
    const t0 = performance.now();
    this.draws++;
    const d = dpr();
    if (this.shownNow) this.drawCompact(src, d);
    if (this.open_) this.drawFull(src, d);
    const ms = performance.now() - t0;
    this.cost.total += ms;
    this.cost.max = Math.max(this.cost.max, ms);
  }

  private drawCompact(src: MapSources, d: number): void {
    const cvs = this.cvs, g = this.cg;
    const W = cvs.width;
    if (W < 8) return;
    const self = src.self;
    const view = compactView(self?.x ?? 0, self?.z ?? 0, W, COMPACT_RADIUS_M, this.cview);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2 - 1, 0, Math.PI * 2);
    g.clip();
    const w = this.world;
    if (w) {
      const r = COMPACT_RADIUS_M;
      g.drawImage(w.canvas, (view.cx - r - w.originX) * w.scale, (view.cz - r - w.originZ) * w.scale, 2 * r * w.scale, 2 * r * w.scale, 0, 0, W, W);
    }
    this.count = planMarkers(src, view, W / 2, this.markers);
    const u = d * Math.max(0.72, Math.min(1, cvs.clientWidth / 150));
    this.drawMarkers(g, u, 1);
    g.restore();
    this.drawCompass(g, W, u);
  }

  private drawFull(src: MapSources, d: number): void {
    const cvs = this.fullCvs, g = this.fg;
    const W = cvs.width, H = cvs.height;
    if (W < 8 || H < 8) return;
    const w = this.world;
    const b = w ? w.content : { minX: -110, minZ: -110, maxX: 110, maxZ: 110 };
    const view = fullView(b, W, H, 10, this.fview);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    if (w) {
      const k = view.scale / w.scale;
      g.drawImage(w.canvas, view.w / 2 + (w.originX - view.cx) * view.scale, view.h / 2 + (w.originZ - view.cz) * view.scale, w.canvas.width * k, w.canvas.height * k);
    }
    this.count = planMarkers(src, view, 0, this.markers);
    this.drawMarkers(g, d, 1.3);
  }

  private sprite(kind: string): HTMLCanvasElement {
    let s = this.sprites.get(kind);
    if (!s) {
      s = kind === 'mystery' ? mysteryCanvas(48) : kind === 'crate' ? crateMarkerCanvas(48) : iconCanvas(kind as IconKind, 48);
      this.sprites.set(kind, s);
    }
    return s;
  }

  /** `u`: device pixels per CSS pixel for the markers; `grow`: icon scale on the full map. */
  private drawMarkers(g: CanvasRenderingContext2D, u: number, grow: number): void {
    for (let i = 0; i < this.count; i++) {
      const m = this.markers[i];
      const edge = m.edge ? 0.7 : 1;
      g.globalAlpha = m.alpha * (m.edge ? 0.8 : 1);
      if (m.kind === 'power') {
        const s = (m.what === 'crate' ? 13 : 11) * u * grow * edge;
        g.drawImage(this.sprite(m.what), m.mx - s / 2, m.my - s / 2, s, s);
      } else if (m.kind === 'ally') {
        const r = 4.2 * u * edge * grow * 0.9;
        g.fillStyle = m.down ? 'rgba(62,230,168,0.25)' : COLORS.ally;
        g.strokeStyle = COLORS.selfEdge;
        g.lineWidth = 1.3 * u;
        g.beginPath();
        g.arc(m.mx, m.my, r, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        if (!m.edge && !m.down) this.nose(g, m, r, u * 0.8, COLORS.ally);
      } else if (m.kind === 'foe') {
        const p = pulseProgress(m.age);
        if (p >= 0) {
          g.globalAlpha = m.alpha * (1 - p) * 0.75;
          g.strokeStyle = COLORS.foe;
          g.lineWidth = 2 * u;
          g.beginPath();
          g.arc(m.mx, m.my, (5 + 15 * p) * u * grow * 0.9, 0, Math.PI * 2);
          g.stroke();
          g.globalAlpha = m.alpha * (m.edge ? 0.8 : 1);
        }
        g.fillStyle = COLORS.foe;
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        g.lineWidth = 1.2 * u;
        g.beginPath();
        g.arc(m.mx, m.my, 4.4 * u * edge * grow * 0.9, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      } else {
        this.arrow(g, m, u * grow * 0.95);
      }
    }
    g.globalAlpha = 1;
  }

  /** The local player: a white arrow pointing the way the character faces. */
  private arrow(g: CanvasRenderingContext2D, m: Marker, u: number): void {
    g.save();
    g.translate(m.mx, m.my);
    g.rotate(Math.PI - m.yaw); // (sin yaw, cos yaw) on screen; yaw π is north (up)
    g.beginPath();
    g.moveTo(0, -8.5 * u);
    g.lineTo(6 * u, 6.5 * u);
    g.lineTo(0, 3 * u);
    g.lineTo(-6 * u, 6.5 * u);
    g.closePath();
    g.fillStyle = COLORS.self;
    g.strokeStyle = COLORS.selfEdge;
    g.lineWidth = 1.6 * u;
    g.lineJoin = 'round';
    g.fill();
    g.stroke();
    g.restore();
  }

  /** A small facing tick on a teammate's dot. */
  private nose(g: CanvasRenderingContext2D, m: Marker, r: number, u: number, color: string): void {
    g.save();
    g.translate(m.mx, m.my);
    g.rotate(Math.PI - m.yaw);
    g.beginPath();
    g.moveTo(0, -r - 3.4 * u);
    g.lineTo(2.6 * u, -r + 0.2 * u);
    g.lineTo(-2.6 * u, -r + 0.2 * u);
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.restore();
  }

  /** Rim and compass letters, drawn over the map (north is up). */
  private drawCompass(g: CanvasRenderingContext2D, W: number, u: number): void {
    const c = W / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.strokeStyle = COLORS.tick;
    g.lineWidth = 1 * u;
    for (let i = 0; i < 16; i++) {
      if (i % 4 === 0) continue;
      const a = (i * Math.PI) / 8;
      g.beginPath();
      g.moveTo(c + Math.sin(a) * (c - 2 * u), c - Math.cos(a) * (c - 2 * u));
      g.lineTo(c + Math.sin(a) * (c - 5 * u), c - Math.cos(a) * (c - 5 * u));
      g.stroke();
    }
    g.font = `700 ${Math.round(9.5 * u)}px system-ui, "Segoe UI", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const r = c - 9 * u;
    const letters: [string, number, number][] = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]];
    for (const [t, dx, dy] of letters) {
      g.fillStyle = t === 'N' ? COLORS.north : COLORS.letter;
      g.fillText(t, c + dx * r, c + dy * r + (t === 'N' ? 0.5 * u : 0));
    }
  }

  /** The compact map's current state for the tests. */
  describe(): {
    shown: boolean; expanded: boolean; settings: { shown: boolean; key: string }; draws: number; cost: { avgMs: number; maxMs: number }; scale: number; size: number; px: number; radius: number;
    markers: { kind: string; id: number; what: string; x: number; z: number; mx: number; my: number; edge: boolean; alpha: number; age: number; down: boolean; yaw: number }[];
    world: { buildings: number; major: number; structures: number; roadRuns: number; ms: number; canvas: [number, number] } | null;
    rect: { x: number; y: number; w: number; h: number } | null;
  } {
    const r = this.shownNow ? this.el.getBoundingClientRect() : null;
    return {
      shown: this.shownNow,
      expanded: this.open_,
      settings: { ...this.store.settings },
      draws: this.draws,
      cost: { avgMs: this.draws ? this.cost.total / this.draws : 0, maxMs: this.cost.max },
      scale: this.cview.scale,
      size: this.cvs.clientWidth,
      px: this.cvs.width,
      radius: COMPACT_RADIUS_M,
      markers: this.markers.slice(0, this.count).map((m) => ({ kind: m.kind, id: m.id, what: m.what, x: m.x, z: m.z, mx: m.mx, my: m.my, edge: m.edge, alpha: m.alpha, age: m.age, down: m.down, yaw: m.yaw })),
      world: this.world ? { ...this.world.stats, canvas: [this.world.canvas.width, this.world.canvas.height] } : null,
      rect: r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null,
    };
  }

  /** World position under a point of the full map (client pixels); tests use it to check the conversion. */
  fullPointToWorld(clientX: number, clientY: number): { x: number; z: number } | null {
    if (!this.open_) return null;
    const r = this.fullCvs.getBoundingClientRect();
    const d = this.fullCvs.width / r.width;
    const p = mapToWorld(this.fview, (clientX - r.left) * d, (clientY - r.top) * d, { x: 0, y: 0 });
    return { x: p.x, z: p.y };
  }
}

function typing(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable || !!el.closest?.('.welcome'));
}

