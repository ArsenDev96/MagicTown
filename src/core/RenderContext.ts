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

  constructor(
    private readonly container: HTMLElement,
    readonly camera: PerspectiveCamera,
    preset: QualityPreset,
  ) {
    this.preset = preset;
    this.createRenderer(preset.antialias);
    window.addEventListener('resize', () => this.resize());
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
    this.antialias = antialias;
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

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const scale = this.renderScale;
    if (this.renderer.getPixelRatio() !== scale) this.renderer.setPixelRatio(scale);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }
}
