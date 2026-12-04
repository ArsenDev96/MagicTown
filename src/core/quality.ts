export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualityPreset {
  label: string;
  /** Upper bound for devicePixelRatio (render resolution scale). */
  maxPixelRatio: number;
  /** MSAA; changing it requires a new WebGL context. */
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  /** Half-size (metres) of the area around the player covered by the sun shadow map. */
  shadowExtent: number;
  /** PCF filter radius. */
  shadowRadius: number;
  /**
   * 'dynamic': shadow map re-rendered every frame (character casts a real shadow).
   * 'cached': static town shadows re-rendered only when the player has moved far
   * from the shadow-frustum centre; the character relies on its contact shadow.
   */
  shadowUpdate: 'dynamic' | 'cached';
  anisotropy: number;
  /** Camera far plane; fog is fitted to it. */
  farPlane: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    label: 'Low',
    maxPixelRatio: 0.75,
    antialias: false,
    shadows: false,
    shadowMapSize: 512,
    shadowExtent: 20,
    shadowRadius: 1,
    shadowUpdate: 'cached',
    anisotropy: 1,
    farPlane: 170,
  },
  medium: {
    label: 'Medium',
    maxPixelRatio: 1,
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    shadowExtent: 36,
    shadowRadius: 2,
    shadowUpdate: 'cached',
    anisotropy: 4,
    farPlane: 300,
  },
  high: {
    label: 'High',
    maxPixelRatio: 2,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    shadowExtent: 40,
    shadowRadius: 3,
    shadowUpdate: 'dynamic',
    anisotropy: 8,
    farPlane: 420,
  },
};

/** 'auto' adapts features and render resolution to measured frame times. */
export type QualityMode = 'auto' | QualityLevel;

export const QUALITY_MODES: { value: QualityMode; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'low', label: QUALITY_PRESETS.low.label },
  { value: 'medium', label: QUALITY_PRESETS.medium.label },
  { value: 'high', label: QUALITY_PRESETS.high.label },
];

// v2 key: Phase 1 stored manual choices under v1; Auto is the new default for everyone.
const STORAGE_KEY = 'koreez-town.quality.v2';

export function isQualityLevel(v: unknown): v is QualityLevel {
  return v === 'low' || v === 'medium' || v === 'high';
}

export function isQualityMode(v: unknown): v is QualityMode {
  return v === 'auto' || isQualityLevel(v);
}

/** `?quality=` URL param > saved choice > auto. */
export function initialQuality(): QualityMode {
  const fromUrl = new URLSearchParams(location.search).get('quality');
  if (isQualityMode(fromUrl)) return fromUrl;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isQualityMode(saved)) return saved;
  } catch {
    /* storage unavailable */
  }
  return 'auto';
}

export function saveQuality(level: QualityMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, level);
  } catch {
    /* storage unavailable */
  }
}
