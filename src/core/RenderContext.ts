import {
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { QualityPreset } from './quality';

/**
 * Owns the WebGLRenderer. MSAA is fixed at context creation, so switching
 * between presets with different `antialias` recreates the renderer/canvas.
 */
export class RenderContext {
  renderer!: WebGLRenderer;
  private antialias: boolean | null = null;
  private preset: QualityPreset;
  private scaleOverride: number | null = null;
  /** Size (CSS px) the drawing buffer and camera were last set for. */
  private size = { w: 0, h: 0 };
  /** WebGL renderers created so far (Phase 3.18.2A diagnostics: Auto recreates it at most once). */
  created = 0;
  /** Times the buffer was resized (tests). */
  resizes = 0;

  constructor(
    private readonly container: HTMLElement,
    readonly camera: PerspectiveCamera,
    preset: QualityPreset,
  ) {
    this.preset = preset;
    this.createRenderer(preset.antialias);
    window.addEventListener('resize', () => this.resize());
    // Phase 3.16.3: follow the container's real size whatever changed it — a rotation (iOS reports
    // the new size late), a mobile toolbar sliding in or out, fullscreen, a split screen. The
    // observer runs after layout, so the size it reads is the settled one.
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.resize()).observe(container);
  }

  private createRenderer(antialias: boolean): void {
    const old = this.renderer as WebGLRenderer | undefined;
    if (old) {
      old.dispose();
      old.forceContextLoss();
      old.domElement.remove();
    }
    const renderer = new WebGLRenderer({
      antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.domElement.className = 'scene-canvas';
    this.container.prepend(renderer.domElement);
    this.renderer = renderer;
    this.created++;
    this.antialias = antialias;
    this.size = { w: 0, h: 0 }; // a new canvas: size it whatever the last one was
    this.resize();
  }

  /** Returns true when the renderer had to be recreated. */
  applyQuality(preset: QualityPreset): boolean {
    this.preset = preset;
    let recreated = false;
    if (preset.antialias !== this.antialias) {
      this.createRenderer(preset.antialias);
      recreated = true;
    }
    this.renderer.shadowMap.enabled = preset.shadows;
    this.camera.far = preset.farPlane;
    this.camera.updateProjectionMatrix();
    this.resize();
    return recreated;
  }

  /** The current WebGL context has MSAA (fixed at creation: changing it recreates the renderer). */
  get hasAntialias(): boolean {
    return this.antialias === true;
  }

  /** Unmasked GPU/renderer string when the browser exposes it. */
  get gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? 'unknown');
  }

  /** True for CPU rasterisers (GPU blocklisted / acceleration disabled). */
  get isSoftwareRenderer(): boolean {
    return /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i.test(this.gpuName);
  }

  get maxAnisotropy(): number {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  /**
   * Internal render scale (drawing-buffer pixels per CSS pixel). `null` = use
   * the preset (min(devicePixelRatio, maxPixelRatio)). The canvas is stretched
   * to the window by CSS, so HTML UI stays at native resolution.
   */
  setRenderScale(scale: number | null): void {
    this.scaleOverride = scale;
    this.resize();
  }

  get renderScale(): number {
    return this.scaleOverride ?? Math.min(window.devicePixelRatio || 1, this.preset.maxPixelRatio);
  }

  /**
   * Matches the drawing buffer and the camera to the container. The canvas itself is sized by CSS
   * (it always fills the container: no strip of page can show beside it, even for the moment before
   * this runs); the buffer and the aspect change together, so the scene is never stretched.
   */
  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const scale = this.renderScale;
    const scaleChanged = this.renderer.getPixelRatio() !== scale;
    if (!scaleChanged && w === this.size.w && h === this.size.h) return;
    if (scaleChanged) this.renderer.setPixelRatio(scale);
    this.renderer.setSize(w, h, false);
    this.size = { w, h };
    this.resizes++;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** The canvas, its drawing buffer and the camera (tests: they must agree, nothing stretched). */
  describe(): { css: { w: number; h: number }; buffer: { w: number; h: number }; container: { w: number; h: number }; aspect: number; scale: number; resizes: number } {
    const c = this.renderer.domElement;
    const r = c.getBoundingClientRect();
    return {
      css: { w: r.width, h: r.height },
      buffer: { w: c.width, h: c.height },
      container: { w: this.container.clientWidth, h: this.container.clientHeight },
      aspect: this.camera.aspect,
      scale: this.renderScale,
      resizes: this.resizes,
    };
  }
}
