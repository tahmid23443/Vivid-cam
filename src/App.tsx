import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Zap,
  ZapOff,
  Grid3X3,
  Timer,
  RefreshCw,
  Volume2,
  VolumeX,
  SunMedium,
  Compass,
  Upload,
  Camera as CameraIcon,
  Aperture,
  BarChart3,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Columns2,
} from 'lucide-react';
import {
  AspectRatioMode,
  CameraCapabilitiesInfo,
  CameraMode,
  FlashMode,
  FocusState,
  MediaCaptureItem,
  PortraitLightingMode,
  TimerMode,
  VividGradeParams,
} from './types/camera';
import { DEFAULT_VIVID_GRADE, PHOTOGRAPHIC_STYLES, createPresetGrade } from './engine/vividPresets';
import {
  WebGLVividRenderer,
  mergeFramesHDRPlus,
  renderGradeToBlob,
} from './engine/webglVividRenderer';
import { soundEngine } from './engine/soundEffects';
import { deleteCapture, getAllCaptures, saveCapture } from './engine/storage';
import { ViewfinderOverlay } from './components/ViewfinderOverlay';
import { ZoomDial } from './components/ZoomDial';
import { PhotographicStylesPad } from './components/PhotographicStylesPad';
import { ExposureControlBar } from './components/ExposureControlBar';
import { GalleryModal } from './components/GalleryModal';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  OfflineIndicator,
  PWAInstallButton,
  PWAInstallModal,
  PWAUpdateBanner,
} from './components/PWAInstallPrompt';

const SETTINGS_STORAGE_KEY = 'vividcam_offline_prefs_v1';

interface SavedCameraPrefs {
  aspectRatio?: AspectRatioMode;
  showGrid?: boolean;
  showLevel?: boolean;
  hdrStackEnabled?: boolean;
  prefer4K?: boolean;
  mirrorFront?: boolean;
  muted?: boolean;
  showHistogram?: boolean;
  grade?: Partial<VividGradeParams>;
}

function loadSavedPrefs(): SavedCameraPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedCameraPrefs) : {};
  } catch {
    return {};
  }
}

const CAMERA_MODES: CameraMode[] = ['PORTRAIT', 'PHOTO', 'VIVID PRO', 'VIDEO', 'SQUARE'];
const ZOOM_PRESETS = [0.5, 1, 2, 3, 5];
const PORTRAIT_LIGHTING_MODES: { id: PortraitLightingMode; label: string }[] = [
  { id: 'natural', label: 'Natural' },
  { id: 'studio', label: 'Studio' },
  { id: 'contour', label: 'Contour' },
  { id: 'stage', label: 'Stage' },
  { id: 'stage_mono', label: 'Stage Mono' },
];

function computeTargetDimensions(
  srcW: number,
  srcH: number,
  aspect: AspectRatioMode,
  maxEdge = 1080
): { width: number; height: number } {
  const safeW = Math.max(480, srcW || 1280);
  const safeH = Math.max(360, srcH || 720);

  let targetRatio = safeW / safeH;
  if (aspect === '4:3') {
    targetRatio = safeW >= safeH ? 4 / 3 : 3 / 4;
  } else if (aspect === '16:9') {
    targetRatio = safeW >= safeH ? 16 / 9 : 9 / 16;
  } else if (aspect === '1:1') {
    targetRatio = 1;
  }

  let outW = safeW;
  let outH = Math.round(outW / targetRatio);
  if (outH > safeH) {
    outH = safeH;
    outW = Math.round(outH * targetRatio);
  }

  const scale = Math.min(1, maxEdge / Math.max(outW, outH));
  return {
    width: Math.max(2, Math.round(outW * scale)),
    height: Math.max(2, Math.round(outH * scale)),
  };
}

/** Procedural HDR sample scene when physical camera is unavailable */
function drawStudioSampleScene(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, '#1e3a8a');
  sky.addColorStop(0.48, '#3b82f6');
  sky.addColorStop(0.82, '#fb923c');
  sky.addColorStop(1, '#fde047');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const sunX = w * (0.72 + Math.sin(t * 0.3) * 0.03);
  const sunY = h * 0.34;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, w * 0.28);
  sunGrad.addColorStop(0, 'rgba(255,250,220,0.98)');
  sunGrad.addColorStop(0.25, 'rgba(253,186,116,0.65)');
  sunGrad.addColorStop(1, 'rgba(251,146,60,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.62);
  ctx.lineTo(w * 0.22, h * 0.46);
  ctx.lineTo(w * 0.48, h * 0.56);
  ctx.lineTo(w * 0.76, h * 0.44);
  ctx.lineTo(w, h * 0.58);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  const ground = ctx.createLinearGradient(0, h * 0.62, 0, h);
  ground.addColorStop(0, '#14532d');
  ground.addColorStop(1, '#052e16');
  ctx.fillStyle = ground;
  ctx.fillRect(0, h * 0.64, w, h * 0.36);

  const petals = ['#f43f5e', '#f59e0b', '#ec4899', '#38bdf8'];
  for (let i = 0; i < 14; i++) {
    const px = w * (0.1 + ((i * 0.06) % 0.82));
    const py = h * (0.72 + ((i * 37) % 20) * 0.01) + Math.sin(t + i) * 2.5;
    ctx.fillStyle = petals[i % petals.length];
    ctx.beginPath();
    ctx.arc(px, py, w * 0.018, 0, Math.PI * 2);
    ctx.fill();
  }

  const cx = w * 0.42;
  const cy = h * 0.52;
  ctx.fillStyle = '#e5a97c';
  ctx.beginPath();
  ctx.arc(cx, cy - h * 0.04, w * 0.065, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(cx - w * 0.09, cy + h * 0.035, w * 0.18, h * 0.26, 28);
  ctx.fill();
}

export default function App() {
  // Camera Hardware & Stream State
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'loading' | 'live' | 'unavailable'>('loading');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [usingSampleScene, setUsingSampleScene] = useState(false);
  const initialPrefs = useMemo(() => loadSavedPrefs(), []);
  const [prefer4K, setPrefer4K] = useState<boolean>(initialPrefs.prefer4K ?? false);
  const [capabilities, setCapabilities] = useState<CameraCapabilitiesInfo>({
    hasTorch: false,
    hasHardwareZoom: false,
    minZoom: 1,
    maxZoom: 1,
    hasExposureComp: false,
    minExposure: -2,
    maxExposure: 2,
    deviceCount: 0,
  });

  // Camera Modes & Settings (supports PWA home-screen ?mode= shortcuts)
  const [mode, setMode] = useState<CameraMode>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('mode') as CameraMode | null;
      if (param && CAMERA_MODES.includes(param)) return param;
    }
    return 'PHOTO';
  });
  const pwa = usePWAInstall();
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>(initialPrefs.aspectRatio ?? '4:3');
  const [flashMode, setFlashMode] = useState<FlashMode>('auto');
  const [timerMode, setTimerMode] = useState<TimerMode>(0);
  const [showGrid, setShowGrid] = useState<boolean>(initialPrefs.showGrid ?? true);
  const [showLevel, setShowLevel] = useState<boolean>(initialPrefs.showLevel ?? true);
  const [levelAngleDeg, setLevelAngleDeg] = useState<number>(0);
  const [mirrorFront, setMirrorFront] = useState<boolean>(initialPrefs.mirrorFront ?? true);
  const [muted, setMuted] = useState<boolean>(() => {
    const m = initialPrefs.muted ?? false;
    soundEngine.setMuted(m);
    return m;
  });
  const [showHistogram, setShowHistogram] = useState<boolean>(initialPrefs.showHistogram ?? false);
  const [compareSplit, setCompareSplit] = useState<boolean>(false);
  const [comparePosition, setComparePosition] = useState<number>(0.5);
  const [hdrStackEnabled, setHdrStackEnabled] = useState<boolean>(initialPrefs.hdrStackEnabled ?? true);
  const [focusPeaking, setFocusPeaking] = useState<boolean>(false);
  const [zebras, setZebras] = useState<boolean>(false);
  const [isStackingHDR, setIsStackingHDR] = useState<boolean>(false);

  // Optical & Vivid Color State
  const [zoom, setZoom] = useState<number>(1);
  const [aperture, setAperture] = useState<number>(2.0);
  const [portraitLighting, setPortraitLighting] = useState<PortraitLightingMode>('natural');
  const [grade, setGrade] = useState<VividGradeParams>(() => {
    const saved = initialPrefs.grade;
    if (saved && saved.styleId) {
      return createPresetGrade(saved.styleId, saved);
    }
    return DEFAULT_VIVID_GRADE;
  });

  // Persist camera toggles & Vivid grade locally for seamless offline sessions
  useEffect(() => {
    try {
      const payload: SavedCameraPrefs = {
        aspectRatio,
        showGrid,
        showLevel,
        hdrStackEnabled,
        prefer4K,
        mirrorFront,
        muted,
        showHistogram,
        grade,
      };
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [aspectRatio, showGrid, showLevel, hdrStackEnabled, prefer4K, mirrorFront, muted, showHistogram, grade]);

  // Active Overlay Drawers
  const [activeTray, setActiveTray] = useState<'none' | 'styles' | 'exposure' | 'portrait'>('none');
  const [aeLocked, setAeLocked] = useState(false);
  const [focus, setFocus] = useState<FocusState>({
    x: 0.5,
    y: 0.5,
    active: false,
    locked: false,
    timestamp: 0,
  });

  // Capture, Burst & Recording State
  const [countdownValue, setCountdownValue] = useState<number | null>(null);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [screenFlashActive, setScreenFlashActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDurationSec, setRecordingDurationSec] = useState(0);
  const [burstCount, setBurstCount] = useState<number | null>(null);

  // Gallery & IndexedDB Items
  const [captures, setCaptures] = useState<MediaCaptureItem[]>([]);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [gallerySelectedId, setGallerySelectedId] = useState<string | null>(null);
  const [latestThumbUrl, setLatestThumbUrl] = useState<string | null>(null);

  // Refs for WebGL2, Video, Histogram, Burst, Recording
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const histogramCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<WebGLVividRenderer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const focusTimeoutRef = useRef<number | null>(null);
  const longPressRef = useRef<number | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Zero-lag RAF control refs
  const targetZoomRef = useRef(1);
  const currentZoomRef = useRef(1);
  const immediateZoomRef = useRef(false);
  const videoFrameDirtyRef = useRef(true);
  const uniformDirtyRef = useRef(true);
  const lastVideoTimeRef = useRef(-1);

  // Burst mode refs
  const burstHoldTimerRef = useRef<number | null>(null);
  const burstIntervalRef = useRef<number | null>(null);
  const isBurstingRef = useRef(false);

  const effectiveAspect: AspectRatioMode =
    mode === 'SQUARE' ? '1:1' : mode === 'VIDEO' ? '16:9' : aspectRatio;

  const isNightStyle = grade.styleId === 'night_cobalt' || grade.styleId === 'night_vivid';
  const hdrFrameCount = isNightStyle ? 6 : 4;

  const portraitBlurValue = useMemo(() => {
    if (mode !== 'PORTRAIT') return 0;
    return Math.max(0, Math.min(0.88, (16 - aperture) / 16));
  }, [mode, aperture]);

  const liveParamsRef = useRef({
    grade,
    mirror: false,
    portraitBlur: 0,
    portraitLighting: 'natural' as PortraitLightingMode,
    focusPoint: { x: 0.5, y: 0.5 },
    aspectRatio: effectiveAspect,
    showHistogram: false,
    compareSplit: false,
    comparePosition: 0.5,
    focusPeaking: false,
    zebras: false,
  });

  useEffect(() => {
    liveParamsRef.current = {
      grade,
      mirror: facingMode === 'user' && mirrorFront && !usingSampleScene,
      portraitBlur: portraitBlurValue,
      portraitLighting: mode === 'PORTRAIT' ? portraitLighting : 'natural',
      focusPoint: { x: focus.x, y: focus.y },
      aspectRatio: effectiveAspect,
      showHistogram: showHistogram || mode === 'VIVID PRO',
      compareSplit,
      comparePosition,
      focusPeaking,
      zebras,
    };
    uniformDirtyRef.current = true;
  }, [
    grade,
    facingMode,
    mirrorFront,
    usingSampleScene,
    portraitBlurValue,
    portraitLighting,
    focus.x,
    focus.y,
    effectiveAspect,
    showHistogram,
    mode,
    compareSplit,
    comparePosition,
    focusPeaking,
    zebras,
  ]);

  const handleSetZoom = useCallback((nextZoom: number, immediate = false) => {
    const clamped = Math.max(0.5, Math.min(8, nextZoom));
    targetZoomRef.current = clamped;
    immediateZoomRef.current = immediate;
    if (immediate) {
      currentZoomRef.current = clamped;
    }
    uniformDirtyRef.current = true;
    setZoom(clamped);
  }, []);

  // Load saved captures from IndexedDB
  const refreshCaptures = useCallback(async () => {
    try {
      const items = await getAllCaptures();
      setCaptures(items);
    } catch (err) {
      console.error('Failed to load captures:', err);
    }
  }, []);

  useEffect(() => {
    refreshCaptures();
  }, [refreshCaptures]);

  useEffect(() => {
    if (captures.length === 0) {
      setLatestThumbUrl(null);
      return;
    }
    const latest = captures[0];
    if (latest.type === 'photo') {
      const url = URL.createObjectURL(latest.renderedBlob);
      setLatestThumbUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setLatestThumbUrl(null);
  }, [captures]);

  // Keep screen awake while framing in standalone/camera mode (like native iOS Camera)
  useEffect(() => {
    let sentinel: { release: () => Promise<void> } | null = null;
    const requestWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && document.visibilityState === 'visible') {
          sentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore if battery saver or unsupported
      }
    };
    requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      sentinel?.release().catch(() => {});
    };
  }, []);

  // Device Orientation for Horizon Level
  useEffect(() => {
    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (typeof e.gamma === 'number') {
        const clamped = Math.max(-45, Math.min(45, Number(e.gamma.toFixed(1))));
        setLevelAngleDeg(clamped);
      }
    };
    window.addEventListener('deviceorientation', handleOrientation);
    return () => window.removeEventListener('deviceorientation', handleOrientation);
  }, []);

  // Initialize Camera Stream (default crisp 1080p60 for zero lag; optional 4K)
  const startCamera = useCallback(
    async (preferredDeviceId?: string | null, preferredFacing = facingMode, use4K = prefer4K) => {
      setCameraStatus('loading');
      setCameraError(null);
      setUsingSampleScene(false);

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('unavailable');
        setCameraError('Camera API unavailable in this browser context.');
        return;
      }

      try {
        const targetW = use4K ? 3840 : 1920;
        const targetH = use4K ? 2160 : 1080;

        const videoConstraints: MediaTrackConstraints = preferredDeviceId
          ? {
              deviceId: { exact: preferredDeviceId },
              width: { ideal: targetW },
              height: { ideal: targetH },
              frameRate: { ideal: 60, min: 24 },
            }
          : {
              facingMode: { ideal: preferredFacing },
              width: { ideal: targetW },
              height: { ideal: targetH },
              frameRate: { ideal: 60, min: 24 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = allDevices.filter((d) => d.kind === 'videoinput');
        setDevices(videoInputs);

        const track = stream.getVideoTracks()[0];
        if (track) {
          const settings = track.getSettings();
          if (settings.deviceId) {
            setActiveDeviceId(settings.deviceId);
          }

          const caps = (track.getCapabilities ? track.getCapabilities() : {}) as MediaTrackCapabilities & {
            torch?: boolean;
            zoom?: { min: number; max: number };
            exposureCompensation?: { min: number; max: number };
          };

          setCapabilities({
            hasTorch: Boolean(caps.torch),
            hasHardwareZoom: Boolean(caps.zoom && caps.zoom.max > caps.zoom.min),
            minZoom: caps.zoom?.min ?? 1,
            maxZoom: caps.zoom?.max ?? 1,
            hasExposureComp: Boolean(caps.exposureCompensation),
            minExposure: caps.exposureCompensation?.min ?? -2,
            maxExposure: caps.exposureCompensation?.max ?? 2,
            deviceCount: videoInputs.length,
          });
        }

        videoFrameDirtyRef.current = true;
        uniformDirtyRef.current = true;
        setCameraStatus('live');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Camera access denied or unavailable.';
        setCameraStatus('unavailable');
        setCameraError(msg);
      }
    },
    [facingMode, prefer4K]
  );

  useEffect(() => {
    startCamera(null, facingMode, prefer4K);
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Apply hardware constraints when supported
  useEffect(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !track.applyConstraints) return;

    const advanced: Record<string, unknown>[] = [];
    if (capabilities.hasHardwareZoom) {
      const clampedZoom = Math.max(capabilities.minZoom, Math.min(capabilities.maxZoom, zoom));
      advanced.push({ zoom: clampedZoom });
    }
    if (capabilities.hasExposureComp) {
      const clampedEV = Math.max(
        capabilities.minExposure,
        Math.min(capabilities.maxExposure, grade.exposureEV)
      );
      advanced.push({ exposureCompensation: clampedEV });
    }
    if (capabilities.hasTorch) {
      advanced.push({ torch: flashMode === 'on' });
    }

    if (advanced.length > 0) {
      track.applyConstraints({ advanced: advanced as MediaTrackConstraintSet[] }).catch(() => {});
    }
  }, [zoom, grade.exposureEV, flashMode, capabilities]);

  // Listen to exact video frame updates via requestVideoFrameCallback for zero redundant texture uploads
  useEffect(() => {
    const video = videoRef.current as (HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    }) | null;
    if (!video || cameraStatus !== 'live' || usingSampleScene) return;

    let vfcId = 0;
    let active = true;

    if (typeof video.requestVideoFrameCallback === 'function') {
      const onFrame = () => {
        if (!active) return;
        videoFrameDirtyRef.current = true;
        vfcId = video.requestVideoFrameCallback!(onFrame);
      };
      vfcId = video.requestVideoFrameCallback(onFrame);
      return () => {
        active = false;
        video.cancelVideoFrameCallback?.(vfcId);
      };
    }
  }, [cameraStatus, usingSampleScene]);

  // Ultra-Fast 60fps WebGL2 Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!rendererRef.current) {
      try {
        rendererRef.current = new WebGLVividRenderer(canvas, false);
      } catch (err) {
        console.error(err);
        return;
      }
    }

    if (!sampleCanvasRef.current) {
      const sc = document.createElement('canvas');
      sc.width = 960;
      sc.height = 720;
      sampleCanvasRef.current = sc;
    }

    let rafId = 0;
    let lastHistTime = 0;
    let lastSampleTime = 0;

    const renderFrame = (time: number) => {
      const renderer = rendererRef.current;
      const params = liveParamsRef.current;
      if (!renderer) return;

      // Smooth spring-interpolated zoom transition
      const zoomDiff = targetZoomRef.current - currentZoomRef.current;
      if (Math.abs(zoomDiff) > 0.004) {
        currentZoomRef.current = immediateZoomRef.current
          ? targetZoomRef.current
          : currentZoomRef.current + zoomDiff * 0.28;
        uniformDirtyRef.current = true;
      } else if (currentZoomRef.current !== targetZoomRef.current) {
        currentZoomRef.current = targetZoomRef.current;
        uniformDirtyRef.current = true;
      }

      const activeZoom = currentZoomRef.current;
      const video = videoRef.current;
      const hasLiveVideo =
        !usingSampleScene &&
        cameraStatus === 'live' &&
        video &&
        video.readyState >= 2 &&
        video.videoWidth > 0;

      if (hasLiveVideo && video) {
        // Fallback frame-change check if requestVideoFrameCallback isn't supported
        if (video.currentTime !== lastVideoTimeRef.current) {
          lastVideoTimeRef.current = video.currentTime;
          videoFrameDirtyRef.current = true;
        }

        const needUpload = videoFrameDirtyRef.current;
        const needDraw = needUpload || uniformDirtyRef.current || params.zebras;

        if (needDraw) {
          const dims = computeTargetDimensions(
            video.videoWidth,
            video.videoHeight,
            params.aspectRatio,
            1080
          );

          const digitalZoom = capabilities.hasHardwareZoom
            ? Math.max(1, activeZoom / Math.max(1, Math.min(capabilities.maxZoom, activeZoom)))
            : Math.max(1, activeZoom);

          renderer.renderSource(video, video.videoWidth, video.videoHeight, dims.width, dims.height, {
            digitalZoom,
            mirror: params.mirror,
            flipY: true,
            portraitBlur: params.portraitBlur,
            portraitLighting: params.portraitLighting,
            focusPoint: params.focusPoint,
            grade: params.grade,
            compareSplit: params.compareSplit ? params.comparePosition : 0.0,
            focusPeaking: params.focusPeaking,
            zebras: params.zebras,
            timeSec: time * 0.001,
            uploadTexture: needUpload,
          });

          videoFrameDirtyRef.current = false;
          uniformDirtyRef.current = false;

          if (params.showHistogram && !params.compareSplit && time - lastHistTime > 110) {
            lastHistTime = time;
            renderer.drawHistogramToCanvas(histogramCanvasRef.current);
          }
        }
      } else if (usingSampleScene && sampleCanvasRef.current) {
        const sc = sampleCanvasRef.current;
        const needSampleRedraw = time - lastSampleTime > 32;
        if (needSampleRedraw) {
          lastSampleTime = time;
          const sctx = sc.getContext('2d');
          if (sctx) {
            drawStudioSampleScene(sctx, sc.width, sc.height, time * 0.001);
          }
        }

        if (needSampleRedraw || uniformDirtyRef.current || params.zebras) {
          const dims = computeTargetDimensions(sc.width, sc.height, params.aspectRatio, 960);
          renderer.renderSource(sc, sc.width, sc.height, dims.width, dims.height, {
            digitalZoom: Math.max(1, activeZoom),
            mirror: false,
            flipY: true,
            portraitBlur: params.portraitBlur,
            portraitLighting: params.portraitLighting,
            focusPoint: params.focusPoint,
            grade: params.grade,
            compareSplit: params.compareSplit ? params.comparePosition : 0.0,
            focusPeaking: params.focusPeaking,
            zebras: params.zebras,
            timeSec: time * 0.001,
            uploadTexture: needSampleRedraw,
          });
          uniformDirtyRef.current = false;

          if (params.showHistogram && !params.compareSplit && time - lastHistTime > 120) {
            lastHistTime = time;
            renderer.drawHistogramToCanvas(histogramCanvasRef.current);
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [cameraStatus, usingSampleScene, capabilities]);

  useEffect(() => {
    return () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Zero-Shutter-Lag Full-Resolution Capture
  const capturePhotoNow = useCallback(async (isBurstShot = false) => {
    const video = videoRef.current;
    const sampleCanvas = sampleCanvasRef.current;
    const isLive = Boolean(!usingSampleScene && cameraStatus === 'live' && video && video.readyState >= 2);
    const source = isLive && video ? video : usingSampleScene && sampleCanvas ? sampleCanvas : null;

    if (!source) return;

    const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    const dims = computeTargetDimensions(srcW, srcH, effectiveAspect, 3840);
    const mirror = facingMode === 'user' && mirrorFront && !usingSampleScene;

    if (!isBurstShot && facingMode === 'user' && flashMode === 'on') {
      setScreenFlashActive(true);
      await new Promise((r) => setTimeout(r, 100));
      setTimeout(() => setScreenFlashActive(false), 150);
    }

    if (isBurstShot) {
      soundEngine.playTick();
    } else {
      soundEngine.playShutter();
      setShutterFlash(true);
      setTimeout(() => setShutterFlash(false), 90);
    }

    // Freeze exact instant frame OR capture 4-frame Computational HDR+ burst stack
    let frozenSource: ImageBitmap | HTMLCanvasElement | HTMLVideoElement = source;
    let bitmapsToClose: ImageBitmap[] = [];
    const useHdrStack = Boolean(
      isLive && hdrStackEnabled && !isBurstShot && typeof createImageBitmap === 'function'
    );

    if (useHdrStack && video) {
      setIsStackingHDR(true);
      const vfcVideo = video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      };
      const waitNextFrame = () =>
        new Promise<void>((resolve) => {
          let settled = false;
          const done = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };
          const fallback = setTimeout(done, 48);
          if (typeof vfcVideo.requestVideoFrameCallback === 'function') {
            vfcVideo.requestVideoFrameCallback(() => {
              clearTimeout(fallback);
              done();
            });
          }
        });

      try {
        for (let i = 0; i < hdrFrameCount; i++) {
          bitmapsToClose.push(await createImageBitmap(video));
          if (i < hdrFrameCount - 1) await waitNextFrame();
        }
        frozenSource = mergeFramesHDRPlus(bitmapsToClose);
      } catch {
        frozenSource = source;
      } finally {
        setIsStackingHDR(false);
      }
    } else if (isLive && video && typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(video);
        bitmapsToClose.push(bmp);
        frozenSource = bmp;
      } catch {
        frozenSource = source;
      }
    }

    const activeZoom = currentZoomRef.current;
    const digitalZoom = capabilities.hasHardwareZoom
      ? Math.max(1, activeZoom / Math.max(1, Math.min(capabilities.maxZoom, activeZoom)))
      : Math.max(1, activeZoom);

    const neutralGrade: VividGradeParams = {
      styleId: 'natural',
      tone: 0,
      warmth: 0,
      intensity: 0,
      exposureEV: 0,
      brilliance: 0,
      highlights: 0,
      shadows: 0,
      contrast: 0,
      vibrance: 0,
      sharpness: 0,
      vignette: 0,
      kelvin: 5500,
      tint: 0,
      halation: 0,
      shadowCool: 0,
      highlightGold: 0,
      smartHdr: false,
    };

    try {
      const [originalBlob, renderedBlob] = await Promise.all([
        renderGradeToBlob(
          frozenSource,
          srcW,
          srcH,
          dims.width,
          dims.height,
          {
            digitalZoom,
            mirror,
            flipY: true,
            portraitBlur: 0,
            portraitLighting: 'natural',
            focusPoint: { x: focus.x, y: focus.y },
            grade: neutralGrade,
          },
          'image/jpeg',
          0.95
        ),
        renderGradeToBlob(
          frozenSource,
          srcW,
          srcH,
          dims.width,
          dims.height,
          {
            digitalZoom,
            mirror,
            flipY: true,
            portraitBlur: portraitBlurValue,
            portraitLighting: mode === 'PORTRAIT' ? portraitLighting : 'natural',
            focusPoint: { x: focus.x, y: focus.y },
            grade,
          },
          'image/jpeg',
          0.97
        ),
      ]);

      const item: MediaCaptureItem = {
        id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'photo',
        createdAt: Date.now(),
        width: dims.width,
        height: dims.height,
        aspectRatio: effectiveAspect,
        lensLabel: `${activeZoom < 1 ? '.5' : activeZoom.toFixed(1)}× (${Math.round(24 * activeZoom)}mm)`,
        zoom: activeZoom,
        aperture: mode === 'PORTRAIT' ? aperture : null,
        portraitLighting: mode === 'PORTRAIT' ? portraitLighting : undefined,
        mode,
        hdrStacked: useHdrStack,
        grade: { ...grade },
        originalBlob,
        renderedBlob,
      };

      await saveCapture(item);
      await refreshCaptures();
    } catch (err) {
      console.error('Capture failed:', err);
    } finally {
      bitmapsToClose.forEach((b) => b.close());
    }
  }, [
    usingSampleScene,
    cameraStatus,
    effectiveAspect,
    facingMode,
    mirrorFront,
    flashMode,
    capabilities,
    focus.x,
    focus.y,
    portraitBlurValue,
    portraitLighting,
    grade,
    mode,
    aperture,
    hdrStackEnabled,
    hdrFrameCount,
    refreshCaptures,
  ]);

  // Toggle Video Recording directly from Vivid WebGL2 Canvas
  const toggleVideoRecording = useCallback(async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      soundEngine.playRecordTone(false);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || !canvas.captureStream) return;

    const canvasStream = canvas.captureStream(30);
    let audioStream: MediaStream | null = null;
    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
    } catch {
      // Video-only fallback
    }

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm';

    recordedChunksRef.current = [];
    const recorder = new MediaRecorder(canvasStream, {
      mimeType,
      videoBitsPerSecond: 6_000_000,
    });

    const startTime = Date.now();
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = async () => {
      audioStream?.getTracks().forEach((t) => t.stop());
      const durationSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
      const blob = new Blob(recordedChunksRef.current, { type: mimeType });
      const item: MediaCaptureItem = {
        id: `video_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'video',
        createdAt: Date.now(),
        width: canvas.width,
        height: canvas.height,
        aspectRatio: effectiveAspect,
        lensLabel: `${currentZoomRef.current.toFixed(1)}×`,
        zoom: currentZoomRef.current,
        aperture: null,
        mode: 'VIDEO',
        grade: { ...grade },
        originalBlob: blob,
        renderedBlob: blob,
        durationSec,
      };
      await saveCapture(item);
      await refreshCaptures();
    };

    mediaRecorderRef.current = recorder;
    recorder.start(250);
    setIsRecording(true);
    setRecordingDurationSec(0);
    soundEngine.playRecordTone(true);

    recordTimerRef.current = window.setInterval(() => {
      setRecordingDurationSec((s) => s + 1);
    }, 1000);
  }, [isRecording, effectiveAspect, grade, refreshCaptures]);

  const handleShutterTap = useCallback(() => {
    if (mode === 'VIDEO') {
      toggleVideoRecording();
      return;
    }

    if (countdownValue !== null) return;

    if (timerMode === 0) {
      capturePhotoNow(false);
      return;
    }

    let remaining = timerMode;
    setCountdownValue(remaining);
    soundEngine.playTimerBeep(false);

    const interval = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(interval);
        setCountdownValue(null);
        soundEngine.playTimerBeep(true);
        capturePhotoNow(false);
      } else {
        setCountdownValue(remaining);
        soundEngine.playTimerBeep(false);
      }
    }, 1000);
  }, [mode, toggleVideoRecording, countdownValue, timerMode, capturePhotoNow]);

  // Shutter Press-and-Hold Burst Mode
  const stopBurst = useCallback(() => {
    if (burstHoldTimerRef.current) {
      clearTimeout(burstHoldTimerRef.current);
      burstHoldTimerRef.current = null;
    }
    if (burstIntervalRef.current) {
      clearInterval(burstIntervalRef.current);
      burstIntervalRef.current = null;
    }
    if (isBurstingRef.current) {
      isBurstingRef.current = false;
      setTimeout(() => setBurstCount(null), 500);
    }
  }, []);

  const handleShutterPointerDown = () => {
    if (cameraStatus !== 'live' && !usingSampleScene) return;
    if (mode === 'VIDEO' || timerMode > 0) return;

    isBurstingRef.current = false;
    burstHoldTimerRef.current = window.setTimeout(() => {
      isBurstingRef.current = true;
      let count = 1;
      setBurstCount(count);
      capturePhotoNow(true);
      burstIntervalRef.current = window.setInterval(() => {
        if (count >= 12) {
          stopBurst();
          return;
        }
        count += 1;
        setBurstCount(count);
        capturePhotoNow(true);
      }, 190);
    }, 360);
  };

  const handleShutterPointerUp = () => {
    const wasBursting = isBurstingRef.current;
    stopBurst();
    if (!wasBursting) {
      handleShutterTap();
    }
  };

  const handleFlipCamera = useCallback(() => {
    soundEngine.playTick();
    if (devices.length > 2 && activeDeviceId) {
      const idx = devices.findIndex((d) => d.deviceId === activeDeviceId);
      const nextDevice = devices[(idx + 1) % devices.length];
      startCamera(nextDevice.deviceId, facingMode, prefer4K);
      return;
    }
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    startCamera(null, nextFacing, prefer4K);
  }, [devices, activeDeviceId, facingMode, prefer4K, startCamera]);

  const handleViewfinderTap = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cameraStatus !== 'live' && !usingSampleScene) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height));

    soundEngine.playTick();
    setFocus({
      x: nx,
      y: ny,
      active: true,
      locked: aeLocked,
      timestamp: Date.now(),
    });

    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    if (!aeLocked) {
      focusTimeoutRef.current = window.setTimeout(() => {
        setFocus((prev) => ({ ...prev, active: false }));
      }, 4500);
    }
  };

  // Pinch-to-Zoom on Viewfinder
  const activeTouches = useRef<Map<number, { x: number; y: number }>>(new Map());
  const handleTouchPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    activeTouches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activeTouches.current.size === 2) {
      const pts = Array.from(activeTouches.current.values());
      pinchStartDistRef.current = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartZoomRef.current = zoom;
    } else if (activeTouches.current.size === 1) {
      longPressRef.current = window.setTimeout(() => {
        setAeLocked((prev) => !prev);
        soundEngine.playTimerBeep(true);
      }, 650);
    }
  };

  const handleTouchPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTouches.current.has(e.pointerId)) {
      activeTouches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activeTouches.current.size === 2 && pinchStartDistRef.current) {
      if (longPressRef.current) {
        clearTimeout(longPressRef.current);
        longPressRef.current = null;
      }
      const pts = Array.from(activeTouches.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const scale = dist / pinchStartDistRef.current;
      const nextZoom = Number((pinchStartZoomRef.current * scale).toFixed(2));
      handleSetZoom(nextZoom, true);
    }
  };

  const handleTouchPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activeTouches.current.delete(e.pointerId);
    if (activeTouches.current.size < 2) {
      pinchStartDistRef.current = null;
    }
    if (longPressRef.current) {
      clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  const handleImportExternalPhoto = useCallback(
    async (file: File): Promise<string | null> => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      try {
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Could not decode image'));
          img.src = url;
        });

        const maxEdge = 2560;
        const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
        const outW = Math.max(2, Math.round(img.naturalWidth * scale));
        const outH = Math.max(2, Math.round(img.naturalHeight * scale));

        const renderedBlob = await renderGradeToBlob(
          img,
          img.naturalWidth,
          img.naturalHeight,
          outW,
          outH,
          {
            digitalZoom: 1,
            mirror: false,
            flipY: true,
            portraitBlur: 0,
            portraitLighting: 'natural',
            focusPoint: { x: 0.5, y: 0.5 },
            grade,
          },
          'image/jpeg',
          0.95
        );

        const item: MediaCaptureItem = {
          id: `import_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'photo',
          createdAt: Date.now(),
          width: outW,
          height: outH,
          aspectRatio: '4:3',
          lensLabel: 'Imported',
          zoom: 1,
          aperture: null,
          mode: 'VIVID PRO',
          grade: { ...grade },
          originalBlob: file,
          renderedBlob,
        };

        await saveCapture(item);
        await refreshCaptures();
        return item.id;
      } catch (err) {
        console.error(err);
        return null;
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    [grade, refreshCaptures]
  );

  // Desktop Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (galleryOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleShutterTap();
      } else if (e.key === 'g' || e.key === 'G') {
        setShowGrid((v) => !v);
      } else if (e.key === 'l' || e.key === 'L') {
        setShowLevel((v) => !v);
      } else if (e.key === 'c' || e.key === 'C') {
        setCompareSplit((v) => !v);
      } else if (e.key === 'v' || e.key === 'V') {
        setActiveTray((t) => (t === 'styles' ? 'none' : 'styles'));
      } else if (e.key === 'e' || e.key === 'E') {
        setActiveTray((t) => (t === 'exposure' ? 'none' : 'exposure'));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setGrade((g) => ({
          ...g,
          exposureEV: Math.min(2, Number((g.exposureEV + 0.1).toFixed(1))),
        }));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setGrade((g) => ({
          ...g,
          exposureEV: Math.max(-2, Number((g.exposureEV - 0.1).toFixed(1))),
        }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [galleryOpen, handleShutterTap]);

  const cycleFlash = () => {
    soundEngine.playTick();
    setFlashMode((f) => (f === 'auto' ? 'on' : f === 'on' ? 'off' : 'auto'));
  };

  const cycleTimer = () => {
    soundEngine.playTick();
    setTimerMode((t) => (t === 0 ? 3 : t === 3 ? 10 : 0));
  };

  const cycleAspect = () => {
    soundEngine.playTick();
    setAspectRatio((a) => (a === '4:3' ? '16:9' : a === '16:9' ? '1:1' : '4:3'));
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const activeStyleName =
    PHOTOGRAPHIC_STYLES.find((s) => s.id === grade.styleId)?.shortName ?? 'Vivid';

  const viewfinderAspectClass =
    effectiveAspect === '1:1'
      ? 'aspect-square max-h-full'
      : effectiveAspect === '16:9'
      ? 'aspect-[9/16] sm:aspect-video max-h-full'
      : 'aspect-[3/4] sm:aspect-[4/3] max-h-full';

  return (
    <div className="h-[100dvh] w-full bg-black text-white flex flex-col lg:flex-row overflow-hidden select-none">
      <video ref={videoRef} playsInline muted className="hidden" />
      <input
        ref={importInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const id = await handleImportExternalPhoto(f);
          if (id) {
            setGallerySelectedId(id);
            setGalleryOpen(true);
          }
          e.target.value = '';
        }}
      />

      {/* PRIMARY CAMERA WORKSPACE */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        {/* TOP iOS CAMERA CONTROL BAR */}
        <header className="min-h-14 pt-[env(safe-area-inset-top)] px-3 sm:px-5 flex items-center justify-between bg-black border-b border-white/5 shrink-0 z-30">
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={cycleFlash}
              className={`min-w-[40px] h-10 px-2 rounded-full flex items-center justify-center gap-1 text-xs font-medium transition-colors ${
                flashMode === 'on'
                  ? 'text-[#FFD60A] bg-[#FFD60A]/15'
                  : flashMode === 'auto'
                  ? 'text-white/90 hover:bg-white/10'
                  : 'text-white/45 hover:bg-white/10'
              }`}
              title={`Flash: ${flashMode}`}
            >
              {flashMode === 'off' ? <ZapOff className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
              <span className="text-[11px] uppercase hidden sm:inline">{flashMode}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setHdrStackEnabled((v) => !v);
              }}
              className={`h-9 px-2.5 rounded-full text-[11px] font-semibold tracking-tight transition-colors ${
                hdrStackEnabled
                  ? 'bg-[#FFD60A]/20 text-[#FFD60A]'
                  : 'text-white/45 hover:bg-white/10'
              }`}
              title="Computational Multi-Frame HDR+ Stack (4× Daylight / 6× Night Pro)"
            >
              HDR+ {hdrFrameCount}×
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setCompareSplit((v) => !v);
              }}
              className={`h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-medium transition-colors ${
                compareSplit
                  ? 'bg-[#FFD60A] text-black font-semibold'
                  : 'text-white/75 hover:bg-white/10'
              }`}
              title="Live Split Compare: Raw Sensor vs iPhone Vivid (C)"
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Compare</span>
            </button>

            <button
              type="button"
              onClick={toggleMute}
              className="w-9 h-9 rounded-full hidden sm:flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10"
              title={muted ? 'Unmute shutter sound' : 'Mute shutter sound'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          {/* Center Vivid Style Quick Trigger */}
          <button
            type="button"
            onClick={() => {
              soundEngine.playTick();
              setActiveTray((t) => (t === 'styles' ? 'none' : 'styles'));
            }}
            className={`h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold transition-colors ${
              activeTray === 'styles'
                ? 'bg-[#FFD60A] text-black'
                : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-current" />
            <span>{activeStyleName}</span>
            {activeTray === 'styles' ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Right Pro Toggles */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setActiveTray((t) => (t === 'exposure' ? 'none' : 'exposure'));
              }}
              className={`h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-mono-nums transition-colors ${
                activeTray === 'exposure' || Math.abs(grade.exposureEV) >= 0.05
                  ? 'bg-[#FFD60A]/20 text-[#FFD60A]'
                  : 'text-white/80 hover:bg-white/10'
              }`}
              title="Exposure Compensation (E)"
            >
              <SunMedium className="w-4 h-4" />
              <span className="hidden md:inline">
                {grade.exposureEV > 0 ? `+${grade.exposureEV.toFixed(1)}` : grade.exposureEV.toFixed(1)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setShowGrid((v) => !v);
              }}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                showGrid ? 'bg-[#FFD60A]/20 text-[#FFD60A]' : 'text-white/60 hover:bg-white/10'
              }`}
              title="Toggle 3x3 Rule-of-Thirds Grid (G)"
            >
              <Grid3X3 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setShowLevel((v) => !v);
              }}
              className={`w-9 h-9 rounded-full hidden sm:flex items-center justify-center transition-colors ${
                showLevel ? 'bg-[#FFD60A]/20 text-[#FFD60A]' : 'text-white/60 hover:bg-white/10'
              }`}
              title="Toggle Virtual Horizon Level (L)"
            >
              <Compass className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={cycleTimer}
              className={`h-9 px-2 rounded-full hidden sm:flex items-center gap-1 text-xs font-mono-nums transition-colors ${
                timerMode > 0 ? 'bg-[#FFD60A]/20 text-[#FFD60A]' : 'text-white/70 hover:bg-white/10'
              }`}
              title="Self Timer"
            >
              <Timer className="w-4 h-4" />
              {timerMode > 0 && <span>{timerMode}s</span>}
            </button>

            <button
              type="button"
              onClick={cycleAspect}
              disabled={mode === 'SQUARE' || mode === 'VIDEO'}
              className="h-9 px-2.5 rounded-full bg-white/10 hover:bg-white/15 text-[11px] font-mono-nums font-semibold text-white/90 disabled:opacity-40"
              title="Cycle Aspect Ratio"
            >
              {effectiveAspect}
            </button>

            <PWAInstallButton isInstalled={pwa.isInstalled} onClick={pwa.openPopup} />
          </div>
        </header>

        {/* VIEWFINDER STAGE */}
        <main className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 relative overflow-hidden bg-black">
          <div className="relative w-full h-full flex items-center justify-center">
            <div
              className={`relative ${viewfinderAspectClass} max-w-full max-h-full overflow-hidden rounded-xl sm:rounded-2xl bg-[#09090B] ring-1 ring-white/10 shadow-2xl flex items-center justify-center`}
              onClick={handleViewfinderTap}
              onPointerDown={handleTouchPointerDown}
              onPointerMove={handleTouchPointerMove}
              onPointerUp={handleTouchPointerUp}
              onPointerCancel={handleTouchPointerUp}
              onWheel={(e) => {
                if (cameraStatus !== 'live' && !usingSampleScene) return;
                const delta = -e.deltaY * 0.0022;
                handleSetZoom(Number((zoom + delta).toFixed(2)), true);
              }}
            >
              {/* Live WebGL2 Vivid Output Canvas */}
              <canvas
                ref={canvasRef}
                className={`w-full h-full object-cover ${
                  cameraStatus === 'live' || usingSampleScene ? 'block' : 'hidden'
                }`}
              />

              {(cameraStatus === 'live' || usingSampleScene) && (
                <ViewfinderOverlay
                  showGrid={showGrid}
                  showLevel={showLevel}
                  levelAngleDeg={levelAngleDeg}
                  focus={focus}
                  exposureEV={grade.exposureEV}
                  onChangeExposureEV={(ev) => setGrade((g) => ({ ...g, exposureEV: ev }))}
                  onToggleAELock={() => setAeLocked((v) => !v)}
                  countdownValue={countdownValue}
                  shutterFlash={shutterFlash}
                  screenFlashActive={screenFlashActive}
                  histogramCanvasRef={histogramCanvasRef}
                  showHistogram={showHistogram || mode === 'VIVID PRO'}
                  isRecording={isRecording}
                  recordingDurationSec={recordingDurationSec}
                  aeLocked={aeLocked}
                  portraitMode={mode === 'PORTRAIT'}
                  aperture={aperture}
                  portraitLighting={portraitLighting}
                  compareSplit={compareSplit}
                  comparePosition={comparePosition}
                  onChangeComparePosition={setComparePosition}
                  burstCount={burstCount}
                  isStackingHDR={isStackingHDR}
                  hdrStackFrames={hdrFrameCount}
                />
              )}

              {(cameraStatus === 'live' || usingSampleScene) && (
                <div className="absolute bottom-3 left-0 right-0 flex justify-center px-3">
                  <ZoomDial
                    zoom={zoom}
                    onChangeZoom={handleSetZoom}
                    availablePresets={ZOOM_PRESETS}
                    maxZoom={8}
                  />
                </div>
              )}

              {cameraStatus === 'loading' && !usingSampleScene && (
                <div className="flex flex-col items-center justify-center p-8 text-center">
                  <div className="w-10 h-10 rounded-full border-2 border-[#FFD60A] border-t-transparent animate-spin mb-3" />
                  <p className="text-sm font-medium text-white/85">Initializing Vivid Optics...</p>
                </div>
              )}

              {cameraStatus === 'unavailable' && !usingSampleScene && (
                <div className="max-w-md p-6 sm:p-8 text-center flex flex-col items-center">
                  <div className="w-14 h-14 rounded-2xl bg-white/10 flex items-center justify-center mb-4 text-[#FFD60A]">
                    <CameraIcon className="w-7 h-7" />
                  </div>
                  <h2 className="text-lg font-semibold text-white mb-1.5">
                    Camera Sensor Unavailable
                  </h2>
                  <p className="text-xs sm:text-sm text-white/60 mb-5 leading-relaxed">
                    {cameraError ||
                      'Grant camera permission in your browser to shoot live with iPhone Vivid, or launch the Interactive Studio Scene below.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startCamera(null, facingMode, prefer4K);
                      }}
                      className="h-10 px-4 rounded-xl bg-[#FFD60A] text-black text-xs font-semibold"
                    >
                      Retry Camera
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setUsingSampleScene(true);
                      }}
                      className="h-10 px-4 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium"
                    >
                      Launch Live Sample Scene
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        importInputRef.current?.click();
                      }}
                      className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white/85 text-xs font-medium flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Import Photo</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {activeTray === 'exposure' && (
            <div className="absolute bottom-3 left-3 right-3 z-30 lg:max-w-md lg:mx-auto">
              <ExposureControlBar
                exposureEV={grade.exposureEV}
                onChangeExposureEV={(ev) => setGrade((g) => ({ ...g, exposureEV: ev }))}
                onClose={() => setActiveTray('none')}
              />
            </div>
          )}

          {activeTray === 'styles' && (
            <div className="absolute bottom-3 left-3 right-3 z-30 max-w-2xl mx-auto lg:hidden">
              <PhotographicStylesPad
                grade={grade}
                onChange={setGrade}
                onClose={() => setActiveTray('none')}
              />
            </div>
          )}

          {mode === 'PORTRAIT' && activeTray === 'portrait' && (
            <div
              className="absolute bottom-3 left-3 right-3 z-30 max-w-md mx-auto rounded-2xl bg-[#111113]/96 border border-white/15 px-4 py-3 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-white/85">Portrait Depth & Lighting</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold font-mono-nums text-[#FFD60A]">
                    f/{aperture.toFixed(1)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTray('none')}
                    className="text-[11px] px-2 py-0.5 rounded bg-white/15"
                  >
                    Done
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {PORTRAIT_LIGHTING_MODES.map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playTick();
                      setPortraitLighting(lm.id);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                      portraitLighting === lm.id
                        ? 'bg-[#FFD60A] text-black font-semibold'
                        : 'bg-white/10 text-white/75'
                    }`}
                  >
                    {lm.label}
                  </button>
                ))}
              </div>

              <div>
                <input
                  type="range"
                  min={1.4}
                  max={16}
                  step={0.1}
                  value={aperture}
                  onChange={(e) => setAperture(Number(e.target.value))}
                  className="ios-slider w-full"
                />
                <div className="flex justify-between text-[10px] font-mono-nums text-white/45 mt-1">
                  <span>f/1.4 (Creamy Bokeh)</span>
                  <span>f/16 (Deep Focus)</span>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* BOTTOM iOS CAMERA DECK */}
        <footer className="bg-black border-t border-white/5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5 px-4 shrink-0 z-30">
          <div className="max-w-md mx-auto flex items-center justify-center gap-2.5 mb-2">
            {mode === 'PORTRAIT' && (
              <button
                type="button"
                onClick={() => setActiveTray((t) => (t === 'portrait' ? 'none' : 'portrait'))}
                className={`h-7 px-2.5 rounded-full text-[11px] font-mono-nums flex items-center gap-1 ${
                  activeTray === 'portrait'
                    ? 'bg-[#FFD60A] text-black font-semibold'
                    : 'bg-white/10 text-[#FFD60A]'
                }`}
              >
                <Aperture className="w-3.5 h-3.5" />
                <span>f/{aperture.toFixed(1)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowHistogram((v) => !v)}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 ${
                showHistogram || mode === 'VIVID PRO'
                  ? 'bg-white/15 text-[#FFD60A]'
                  : 'text-white/55 hover:text-white/85'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Histogram</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLevel((v) => !v)}
              className={`h-7 px-2.5 rounded-full text-[11px] sm:hidden flex items-center gap-1 ${
                showLevel ? 'bg-white/15 text-[#FFD60A]' : 'text-white/55'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Level</span>
            </button>

            <button
              type="button"
              onClick={() => setFocusPeaking((v) => !v)}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 ${
                focusPeaking ? 'bg-cyan-400/20 text-cyan-300' : 'text-white/55 hover:text-white/85'
              }`}
              title="Toggle Focus Peaking edge assist"
            >
              <span>Peaking</span>
            </button>

            <button
              type="button"
              onClick={() => setZebras((v) => !v)}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 ${
                zebras ? 'bg-red-500/25 text-red-300' : 'text-white/55 hover:text-white/85'
              }`}
              title="Toggle Highlight Clipping Zebras"
            >
              <span>Zebras</span>
            </button>

            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="h-7 px-2.5 rounded-full text-[11px] text-white/65 hover:text-white flex items-center gap-1"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Edit Photo</span>
            </button>
          </div>

          <div className="flex items-center justify-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar mb-3.5 py-1">
            {CAMERA_MODES.map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={isRecording && !active}
                  onClick={() => {
                    soundEngine.playTick();
                    setMode(m);
                    if (m === 'VIVID PRO') {
                      setActiveTray('styles');
                    } else if (m === 'PORTRAIT') {
                      setActiveTray('portrait');
                    } else {
                      setActiveTray('none');
                    }
                  }}
                  className={`text-[12px] tracking-[0.08em] font-semibold whitespace-nowrap transition-transform duration-150 ${
                    active ? 'text-[#FFD60A] scale-105' : 'text-white/55 hover:text-white/85'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>

          <div className="max-w-md mx-auto flex items-center justify-between px-4">
            <button
              type="button"
              onClick={() => {
                setGallerySelectedId(captures[0]?.id ?? null);
                setGalleryOpen(true);
              }}
              aria-label="Open Photos Gallery"
              className="w-12 h-12 rounded-xl overflow-hidden bg-zinc-900 border border-white/20 flex items-center justify-center hover:border-[#FFD60A] transition-colors shrink-0"
            >
              {latestThumbUrl ? (
                <img
                  src={latestThumbUrl}
                  alt="Latest capture"
                  className="w-full h-full object-cover"
                />
              ) : captures[0]?.type === 'video' ? (
                <span className="text-[10px] font-mono-nums text-[#FFD60A]">VID</span>
              ) : (
                <div className="w-5 h-5 rounded border border-white/30" />
              )}
            </button>

            <button
              type="button"
              onPointerDown={handleShutterPointerDown}
              onPointerUp={handleShutterPointerUp}
              onPointerCancel={stopBurst}
              onPointerLeave={stopBurst}
              disabled={cameraStatus !== 'live' && !usingSampleScene}
              aria-label={
                mode === 'VIDEO'
                  ? isRecording
                    ? 'Stop Recording'
                    : 'Start Recording'
                  : 'Take Photo (Hold for Burst)'
              }
              title={mode === 'VIDEO' ? 'Record Video' : 'Tap to Shoot · Hold for Burst'}
              className="group relative w-[74px] h-[74px] rounded-full flex items-center justify-center disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#FFD60A] focus-visible:outline-offset-4 touch-none"
            >
              <span className="absolute inset-0 rounded-full border-[4px] border-white transition-transform duration-150 group-active:scale-95" />
              {mode === 'VIDEO' ? (
                <span
                  className={`transition-all duration-200 bg-[#FF3B30] ${
                    isRecording
                      ? 'w-7 h-7 rounded-md'
                      : 'w-[58px] h-[58px] rounded-full group-active:scale-90'
                  }`}
                />
              ) : (
                <span className="w-[58px] h-[58px] rounded-full bg-white transition-transform duration-100 group-active:scale-[0.86]" />
              )}
            </button>

            <button
              type="button"
              onClick={handleFlipCamera}
              disabled={isRecording}
              aria-label="Switch Camera"
              className="w-12 h-12 rounded-full bg-white/12 hover:bg-white/20 active:scale-95 transition-all flex items-center justify-center text-white disabled:opacity-40 shrink-0"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          </div>
        </footer>
      </div>

      {/* DESKTOP PRO INSPECTOR SIDEBAR */}
      <aside className="hidden lg:flex w-[360px] xl:w-[390px] bg-[#0B0B0D] border-l border-white/10 flex-col shrink-0 overflow-y-auto">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h1 className="text-sm font-semibold text-white tracking-tight">VividCam Studio</h1>
            <p className="text-[11px] text-white/50">
              WebGL2 Smart HDR · {activeStyleName} Color Science
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !prefer4K;
              setPrefer4K(next);
              startCamera(activeDeviceId, facingMode, next);
            }}
            className={`h-8 px-2.5 rounded-lg text-[11px] font-mono-nums font-semibold transition-colors ${
              prefer4K ? 'bg-[#FFD60A] text-black' : 'bg-white/10 text-white/80 hover:bg-white/15'
            }`}
            title="Switch sensor feed between smooth 1080p60 and 4K"
          >
            {prefer4K ? '4K Sensor' : '1080p 60'}
          </button>
        </div>

        <div className="p-4 space-y-4 flex-1">
          <PhotographicStylesPad grade={grade} onChange={setGrade} />

          <ExposureControlBar
            exposureEV={grade.exposureEV}
            onChangeExposureEV={(ev) => setGrade((g) => ({ ...g, exposureEV: ev }))}
          />

          <div className="rounded-2xl bg-[#111113] border border-white/10 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Optics & Composition</span>
              <span className="text-[11px] font-mono-nums text-[#FFD60A]">
                {Math.round(24 * zoom)}mm · {effectiveAspect}
              </span>
            </div>

            {devices.length > 1 && (
              <div>
                <label className="block text-[11px] text-white/55 mb-1">Camera Lens Source</label>
                <select
                  value={activeDeviceId ?? ''}
                  onChange={(e) => startCamera(e.target.value, facingMode, prefer4K)}
                  className="w-full h-9 px-2.5 rounded-xl bg-white/8 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFD60A]"
                >
                  {devices.map((d, idx) => (
                    <option key={d.deviceId} value={d.deviceId} className="bg-zinc-900">
                      {d.label || `Camera Lens ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowGrid((v) => !v)}
                className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center justify-between transition-colors ${
                  showGrid ? 'bg-[#FFD60A]/15 text-[#FFD60A] border border-[#FFD60A]/30' : 'bg-white/5 text-white/70'
                }`}
              >
                <span>3×3 Grid</span>
                <span className="font-mono-nums text-[10px]">{showGrid ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLevel((v) => !v)}
                className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center justify-between transition-colors ${
                  showLevel ? 'bg-[#FFD60A]/15 text-[#FFD60A] border border-[#FFD60A]/30' : 'bg-white/5 text-white/70'
                }`}
              >
                <span>Horizon</span>
                <span className="font-mono-nums text-[10px]">{showLevel ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => setMirrorFront((v) => !v)}
                className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center justify-between transition-colors ${
                  mirrorFront ? 'bg-white/12 text-white' : 'bg-white/5 text-white/70'
                }`}
              >
                <span>Mirror Selfie</span>
                <span className="font-mono-nums text-[10px]">{mirrorFront ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => setUsingSampleScene((v) => !v)}
                className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center justify-between transition-colors ${
                  usingSampleScene ? 'bg-[#FFD60A]/15 text-[#FFD60A] border border-[#FFD60A]/30' : 'bg-white/5 text-white/70'
                }`}
              >
                <span>Sample Scene</span>
                <span className="font-mono-nums text-[10px]">{usingSampleScene ? 'ON' : 'OFF'}</span>
              </button>
            </div>

            {mode === 'PORTRAIT' && (
              <div className="pt-2 border-t border-white/10 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/80">Portrait Depth & Lighting</span>
                  <span className="font-mono-nums text-[#FFD60A]">f/{aperture.toFixed(1)}</span>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {PORTRAIT_LIGHTING_MODES.map((lm) => (
                    <button
                      key={lm.id}
                      type="button"
                      onClick={() => setPortraitLighting(lm.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                        portraitLighting === lm.id
                          ? 'bg-[#FFD60A] text-black font-semibold'
                          : 'bg-white/8 text-white/75'
                      }`}
                    >
                      {lm.label}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={1.4}
                  max={16}
                  step={0.1}
                  value={aperture}
                  onChange={(e) => setAperture(Number(e.target.value))}
                  className="ios-slider w-full"
                />
              </div>
            )}

            <div className="pt-2 border-t border-white/10 text-[11px] text-white/45 flex flex-wrap gap-x-3 gap-y-1">
              <span>Space: Shutter</span>
              <span>·</span>
              <span>Hold: Burst</span>
              <span>·</span>
              <span>C: Compare</span>
              <span>·</span>
              <span>↑/↓: EV</span>
            </div>
          </div>
        </div>
      </aside>

      {/* FULL-SCREEN PHOTOS ROLL & NON-DESTRUCTIVE VIVID EDITOR */}
      {galleryOpen && (
        <GalleryModal
          items={captures}
          initialSelectedId={gallerySelectedId}
          onClose={() => setGalleryOpen(false)}
          onUpdateItem={async (updated) => {
            await saveCapture(updated);
            await refreshCaptures();
          }}
          onDeleteItem={async (id) => {
            await deleteCapture(id);
            await refreshCaptures();
          }}
          onImportExternalPhoto={handleImportExternalPhoto}
        />
      )}

      {/* FIRST-VISIT & IN-APP PWA INSTALL POPUP */}
      <PWAInstallModal
        isOpen={pwa.showPopup}
        isInstalled={pwa.isInstalled}
        isInstallable={pwa.isInstallable}
        isIOS={pwa.isIOS}
        offlineReady={pwa.offlineReady}
        storagePersisted={pwa.storagePersisted}
        onInstall={pwa.install}
        onDismiss={pwa.dismissPopup}
      />

      {/* NON-INTRUSIVE OFFLINE INDICATOR & SEAMLESS APP UPDATE */}
      <OfflineIndicator isOnline={pwa.isOnline} />
      <PWAUpdateBanner needRefresh={pwa.needRefresh} onUpdate={pwa.updateApp} />
    </div>
  );
}
