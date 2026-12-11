import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  Trash2,
  SlidersHorizontal,
  Share2,
  Eye,
  Check,
  Grid,
  Upload,
} from 'lucide-react';
import { MediaCaptureItem, VividGradeParams } from '../types/camera';
import { PhotographicStylesPad } from './PhotographicStylesPad';
import { WebGLVividRenderer, renderGradeToBlob } from '../engine/webglVividRenderer';

interface GalleryModalProps {
  items: MediaCaptureItem[];
  initialSelectedId: string | null;
  onClose: () => void;
  onUpdateItem: (updated: MediaCaptureItem) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onImportExternalPhoto: (file: File) => Promise<string | null>;
}

export const GalleryModal: React.FC<GalleryModalProps> = ({
  items,
  initialSelectedId,
  onClose,
  onUpdateItem,
  onDeleteItem,
  onImportExternalPhoto,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelectedId ?? items[0]?.id ?? null
  );
  const [showGrid, setShowGrid] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [savingEdits, setSavingEdits] = useState(false);
  const [draftGrade, setDraftGrade] = useState<VividGradeParams | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<WebGLVividRenderer | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeItem = useMemo(
    () => items.find((it) => it.id === selectedId) ?? items[0] ?? null,
    [items, selectedId]
  );

  useEffect(() => {
    if (activeItem) {
      setDraftGrade(activeItem.grade);
    } else {
      setDraftGrade(null);
    }
    setIsEditing(false);
    setCompareOriginal(false);
  }, [activeItem?.id]);

  // Create object URLs for thumbnails and video playback
  const thumbUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      map.set(item.id, URL.createObjectURL(item.renderedBlob));
    }
    return map;
  }, [items]);

  useEffect(() => {
    return () => {
      thumbUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [thumbUrls]);

  // Render photo through WebGL2 preview canvas for real-time non-destructive editing & comparison
  useEffect(() => {
    if (!activeItem || activeItem.type !== 'photo' || showGrid) return;

    const url = URL.createObjectURL(activeItem.originalBlob);
    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      if (!canvasRef.current) return;
      if (!rendererRef.current) {
        rendererRef.current = new WebGLVividRenderer(canvasRef.current, true);
      }
      renderPreview(true);
    };
    img.src = url;

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [activeItem?.id, activeItem?.originalBlob, showGrid]);

  const renderPreview = (uploadTexture = false) => {
    const img = loadedImageRef.current;
    const renderer = rendererRef.current;
    if (!img || !renderer || !activeItem) return;

    const gradeToUse = compareOriginal
      ? {
          styleId: 'natural' as const,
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
        }
      : draftGrade ?? activeItem.grade;

    const maxPreview = 1280;
    const scale = Math.min(1, maxPreview / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(2, Math.round(img.naturalWidth * scale));
    const h = Math.max(2, Math.round(img.naturalHeight * scale));

    renderer.renderSource(img, img.naturalWidth, img.naturalHeight, w, h, {
      digitalZoom: 1,
      mirror: false,
      flipY: true,
      portraitBlur: compareOriginal
        ? 0
        : activeItem.aperture
        ? Math.max(0, Math.min(0.88, (16 - activeItem.aperture) / 16))
        : 0,
      portraitLighting: compareOriginal ? 'natural' : activeItem.portraitLighting ?? 'natural',
      focusPoint: { x: 0.5, y: 0.5 },
      grade: gradeToUse,
      uploadTexture,
    });
  };

  useEffect(() => {
    renderPreview(false);
  }, [draftGrade, compareOriginal, activeItem?.id]);

  useEffect(() => {
    return () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  const handleSaveEdits = async () => {
    if (!activeItem || !draftGrade || !loadedImageRef.current) return;
    setSavingEdits(true);
    try {
      const img = loadedImageRef.current;
      const newBlob = await renderGradeToBlob(
        img,
        img.naturalWidth,
        img.naturalHeight,
        activeItem.width,
        activeItem.height,
        {
          digitalZoom: 1,
          mirror: false,
          flipY: true,
          portraitBlur: activeItem.aperture
            ? Math.max(0, Math.min(0.88, (16 - activeItem.aperture) / 16))
            : 0,
          portraitLighting: activeItem.portraitLighting ?? 'natural',
          focusPoint: { x: 0.5, y: 0.5 },
          grade: draftGrade,
        },
        'image/jpeg',
        0.95
      );
      await onUpdateItem({
        ...activeItem,
        grade: draftGrade,
        renderedBlob: newBlob,
      });
      setIsEditing(false);
    } finally {
      setSavingEdits(false);
    }
  };

  const handleDownload = async () => {
    if (!activeItem) return;
    let blob = activeItem.renderedBlob;

    // If user adjusted grade in editor before saving, export current live grade
    if (
      activeItem.type === 'photo' &&
      draftGrade &&
      loadedImageRef.current &&
      JSON.stringify(draftGrade) !== JSON.stringify(activeItem.grade)
    ) {
      const img = loadedImageRef.current;
      blob = await renderGradeToBlob(
        img,
        img.naturalWidth,
        img.naturalHeight,
        activeItem.width,
        activeItem.height,
        {
          digitalZoom: 1,
          mirror: false,
          flipY: true,
          portraitBlur: activeItem.aperture
            ? Math.max(0, Math.min(0.88, (16 - activeItem.aperture) / 16))
            : 0,
          portraitLighting: activeItem.portraitLighting ?? 'natural',
          focusPoint: { x: 0.5, y: 0.5 },
          grade: draftGrade,
        },
        'image/jpeg',
        0.96
      );
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const ext = activeItem.type === 'video' ? 'webm' : 'jpg';
    a.href = url;
    a.download = `VividCam_${new Date(activeItem.createdAt).toISOString().replace(/[:.]/g, '-')}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleShare = async () => {
    if (!activeItem || !navigator.share) return;
    const ext = activeItem.type === 'video' ? 'webm' : 'jpg';
    const file = new File([activeItem.renderedBlob], `VividCam.${ext}`, {
      type: activeItem.renderedBlob.type || (activeItem.type === 'video' ? 'video/webm' : 'image/jpeg'),
    });
    try {
      await navigator.share({
        title: 'VividCam Capture',
        files: [file],
      });
    } catch {
      // User cancelled share
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const newId = await onImportExternalPhoto(file);
    if (newId) {
      setSelectedId(newId);
      setShowGrid(false);
    }
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col text-white">
      {/* Top Bar */}
      <header className="h-14 px-4 flex items-center justify-between border-b border-white/10 bg-black/90 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] h-10 px-2.5 rounded-full hover:bg-white/10 flex items-center gap-1.5 text-sm font-medium"
          >
            <X className="w-5 h-5" />
            <span className="hidden sm:inline">Camera</span>
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className={`h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              showGrid ? 'bg-[#FFD60A] text-black' : 'bg-white/10 text-white/85 hover:bg-white/15'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>{showGrid ? 'Viewer' : `All (${items.length})`}</span>
          </button>
        </div>

        {activeItem && !showGrid && (
          <div className="hidden md:flex items-center gap-2 text-xs text-white/65 font-mono-nums">
            <span className="text-white/90 font-medium capitalize">{activeItem.grade.styleId.replace('_', ' ')}</span>
            {activeItem.hdrStacked && (
              <span className="px-1.5 py-0.5 rounded bg-[#FFD60A]/20 text-[#FFD60A] text-[10px] font-bold">
                HDR+
              </span>
            )}
            <span>·</span>
            <span>{activeItem.lensLabel}</span>
            <span>·</span>
            <span>
              {activeItem.width}×{activeItem.height}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium flex items-center gap-1.5"
            title="Import a photo to apply iPhone Vivid grade"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Import Photo</span>
          </button>

          {activeItem && !showGrid && (
            <>
              {activeItem.type === 'photo' && (
                <button
                  type="button"
                  onClick={() => setIsEditing((v) => !v)}
                  className={`h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                    isEditing ? 'bg-[#FFD60A] text-black' : 'bg-white/10 text-white/85 hover:bg-white/15'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Edit Vivid</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDownload}
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/15 flex items-center justify-center"
                title="Download full resolution"
              >
                <Download className="w-4 h-4" />
              </button>
              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <button
                  type="button"
                  onClick={handleShare}
                  className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/15 flex items-center justify-center"
                  title="Share"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  await onDeleteItem(activeItem.id);
                  const remaining = items.filter((i) => i.id !== activeItem.id);
                  setSelectedId(remaining[0]?.id ?? null);
                }}
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-red-500/25 text-red-400 flex items-center justify-center"
                title="Delete capture"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Body */}
      {items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <p className="text-lg font-semibold text-white mb-1">No Vivid captures yet</p>
          <p className="text-sm text-white/55 max-w-sm mb-5">
            Snap a photo with the camera shutter or import any photo from your device to apply the iPhone Vivid color engine.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#FFD60A] text-black text-sm font-semibold"
            >
              Back to Camera
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium"
            >
              Import Photo
            </button>
          </div>
        </div>
      ) : showGrid ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="max-w-5xl mx-auto grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
            {items.map((item) => {
              const url = thumbUrls.get(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setShowGrid(false);
                  }}
                  className="relative aspect-square rounded-lg overflow-hidden bg-zinc-900 border border-white/10 hover:border-[#FFD60A] transition-colors group"
                >
                  {item.type === 'video' ? (
                    <video src={url} className="w-full h-full object-cover" muted />
                  ) : (
                    <img
                      src={url}
                      alt={`Vivid capture ${new Date(item.createdAt).toLocaleString()}`}
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono-nums text-white">
                    {item.type === 'video'
                      ? `${item.durationSec ?? 0}s`
                      : item.grade.styleId.replace('_', ' ')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        activeItem && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Viewport Stage */}
            <div className="flex-1 relative flex items-center justify-center p-3 sm:p-6 min-h-0 overflow-hidden bg-black">
              {activeItem.type === 'photo' ? (
                <div
                  className="relative max-w-full max-h-full flex items-center justify-center select-none"
                  onPointerDown={() => setCompareOriginal(true)}
                  onPointerUp={() => setCompareOriginal(false)}
                  onPointerLeave={() => setCompareOriginal(false)}
                >
                  <canvas
                    ref={canvasRef}
                    className="max-w-full max-h-[68vh] object-contain rounded-lg shadow-2xl"
                  />
                  {/* Hold-to-Compare indicator */}
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setCompareOriginal(true);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      setCompareOriginal(false);
                    }}
                    className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-black/70 backdrop-blur-md border border-white/15 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#FFD60A]" />
                    <span>{compareOriginal ? 'Original Raw' : 'Hold to Compare'}</span>
                  </button>
                </div>
              ) : (
                <video
                  src={thumbUrls.get(activeItem.id)}
                  controls
                  autoPlay
                  playsInline
                  className="max-w-full max-h-[68vh] rounded-lg shadow-2xl"
                />
              )}
            </div>

            {/* Non-Destructive Vivid Editor Panel */}
            {isEditing && activeItem.type === 'photo' && draftGrade && (
              <div className="px-4 pb-3 max-w-3xl w-full mx-auto shrink-0">
                <PhotographicStylesPad
                  grade={draftGrade}
                  onChange={setDraftGrade}
                />
                <div className="flex items-center justify-end gap-2 mt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftGrade(activeItem.grade);
                      setIsEditing(false);
                    }}
                    className="h-9 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingEdits}
                    onClick={handleSaveEdits}
                    className="h-9 px-4 rounded-xl bg-[#FFD60A] text-black text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savingEdits ? 'Rendering...' : 'Save Vivid Look'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Filmstrip Scrubber */}
            {!isEditing && (
              <div className="h-20 px-4 border-t border-white/10 bg-[#0A0A0C] flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
                {items.map((item) => {
                  const active = item.id === activeItem.id;
                  const url = thumbUrls.get(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`relative shrink-0 h-14 rounded-md overflow-hidden transition-all ${
                        active
                          ? 'w-14 ring-2 ring-[#FFD60A] scale-105'
                          : 'w-11 opacity-60 hover:opacity-100'
                      }`}
                    >
                      {item.type === 'video' ? (
                        <video src={url} className="w-full h-full object-cover" muted />
                      ) : (
                        <img
                          src={url}
                          alt="Thumbnail"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
};
