import {
  CanvasTexture,
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  Fog,
  HemisphereLight,
  Matrix4,
  Scene,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { QualityPreset } from '../core/quality';

const SKY_ZENITH = '#5d9ee8';
const SKY_HORIZON = '#cfe6f7';
const GROUND_HAZE = '#b9d4e4';

/**
 * Sky gradient, hemisphere + sun lighting and light distance fog.
 * The sun's shadow camera follows the player and is snapped to shadow-map
 * texels to avoid shimmering.
 */
export class Environment {
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  private readonly sunDir = new Vector3(0.55, 1.0, 0.4).normalize();
  private readonly lightBasis = new Matrix4();
  private readonly lightBasisInv = new Matrix4();
  private readonly tmp = new Vector3();
  private extent = 28;
  private mapSize = 1024;
  private mode: QualityPreset['shadowUpdate'] = 'dynamic';
  private readonly center = new Vector3();
  private hasCenter = false;

  constructor(private readonly scene: Scene) {
    scene.background = createSkyTexture();
    scene.fog = new Fog(new Color(SKY_HORIZON), 90, 300);

    this.hemi = new HemisphereLight(0xdcecff, 0x6f6a4a, 1.25);
    scene.add(this.hemi);

    this.sun = new DirectionalLight(0xfff0d8, 2.4);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);

    this.lightBasis.lookAt(new Vector3(), this.sunDir.clone().negate(), new Vector3(0, 1, 0));
    this.lightBasisInv.copy(this.lightBasis).invert();
  }

  applyQuality(q: QualityPreset): void {
    const s = this.sun.shadow;
    this.sun.castShadow = q.shadows;
    this.extent = q.shadowExtent;
    this.mapSize = q.shadowMapSize;
    this.mode = q.shadowUpdate;
    this.hasCenter = false;
    s.camera.left = -q.shadowExtent;
    s.camera.right = q.shadowExtent;
    s.camera.top = q.shadowExtent;
    s.camera.bottom = -q.shadowExtent;
    s.camera.updateProjectionMatrix();
    s.radius = q.shadowRadius;
    if (s.mapSize.x !== q.shadowMapSize) {
      s.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      s.map?.dispose();
      s.map = null;
    }
    const fog = this.scene.fog as Fog;
    fog.far = q.farPlane * 0.98;
    fog.near = Math.min(90, q.farPlane * 0.4);
  }

  /**
   * Re-centres the sun and its shadow frustum on `focus`. In 'cached' mode it
   * only moves once the focus has drifted `extent * 0.35` from the current
   * centre. Returns true when the shadow map must be re-rendered.
   */
  update(focus: Vector3): boolean {
    if (this.mode === 'cached' && this.hasCenter) {
      const dx = focus.x - this.center.x, dz = focus.z - this.center.z;
      const limit = this.extent * 0.35;
      if (dx * dx + dz * dz < limit * limit) return false;
    }
    this.center.copy(focus);
    this.hasCenter = true;
    const texel = (2 * this.extent) / this.mapSize;
    const p = this.tmp.copy(focus).applyMatrix4(this.lightBasisInv);
    p.x = Math.round(p.x / texel) * texel;
    p.y = Math.round(p.y / texel) * texel;
    p.applyMatrix4(this.lightBasis);
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(this.sunDir, 80);
    this.sun.target.updateMatrixWorld();
    return true;
  }
}

/** Tiny vertical gradient used as an equirectangular background. */
function createSkyTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, SKY_ZENITH);
  g.addColorStop(0.42, '#a9d0f2');
  g.addColorStop(0.5, SKY_HORIZON);
  g.addColorStop(0.56, GROUND_HAZE);
  g.addColorStop(1, '#9fbccc');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new CanvasTexture(canvas);
  tex.mapping = EquirectangularReflectionMapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}
