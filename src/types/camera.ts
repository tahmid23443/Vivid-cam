export type CameraMode = 'PORTRAIT' | 'PHOTO' | 'VIVID PRO' | 'VIDEO' | 'SQUARE';

export type AspectRatioMode = '4:3' | '16:9' | '1:1';

export type FlashMode = 'auto' | 'on' | 'off';

export type TimerMode = 0 | 3 | 10;

export type PortraitLightingMode =
  | 'natural'
  | 'studio'
  | 'contour'
  | 'stage'
  | 'stage_mono';

export type StyleId =
  | 'vivid_ultra'
  | 'vivid'
  | 'night_cobalt'
  | 'vivid_warm'
  | 'vivid_cool'
  | 'night_vivid'
  | 'cinema_vivid'
  | 'rich_contrast'
  | 'natural'
  | 'warm'
  | 'cool'
  | 'dramatic'
  | 'silvertone'
  | 'noir';

export interface VividGradeParams {
  styleId: StyleId;
  tone: number; // -50 to +50 (Photographic Styles Y-axis)
  warmth: number; // -50 to +50 (Photographic Styles X-axis)
  intensity: number; // 0 to 100 (Style mix intensity)
  exposureEV: number; // -2.0 to +2.0 EV
  brilliance: number; // -50 to +50
  highlights: number; // -50 to +50 (negative recovers highlights)
  shadows: number; // -50 to +50 (positive lifts shadows)
  contrast: number; // -50 to +50
  vibrance: number; // -50 to +50
  sharpness: number; // 0 to 100
  vignette: number; // 0 to 100
  kelvin: number; // 2800 to 8200 (5500 neutral daylight)
  tint: number; // -50 to +50 (green <-> magenta)
  halation: number; // 0 to 100 (subtle cinema specular bloom)
  shadowCool: number; // 0 to 100 (13 Pro night cobalt-blue shadow toning)
  highlightGold: number; // 0 to 100 (warm amber-gold rim/highlight boost)
  smartHdr: boolean;
}

export interface PhotographicStylePreset {
  id: StyleId;
  name: string;
  shortName: string;
  description: string;
  swatchGradient: string;
  defaults: Omit<VividGradeParams, 'styleId' | 'exposureEV' | 'smartHdr'>;
}

export interface FocusState {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  active: boolean;
  locked: boolean;
  timestamp: number;
}

export interface MediaCaptureItem {
  id: string;
  type: 'photo' | 'video';
  createdAt: number;
  width: number;
  height: number;
  aspectRatio: AspectRatioMode;
  lensLabel: string;
  zoom: number;
  aperture: number | null;
  portraitLighting?: PortraitLightingMode;
  mode: CameraMode;
  hdrStacked?: boolean;
  grade: VividGradeParams;
  originalBlob: Blob;
  renderedBlob: Blob;
  durationSec?: number;
}

export interface CameraCapabilitiesInfo {
  hasTorch: boolean;
  hasHardwareZoom: boolean;
  minZoom: number;
  maxZoom: number;
  hasExposureComp: boolean;
  minExposure: number;
  maxExposure: number;
  deviceCount: number;
}
