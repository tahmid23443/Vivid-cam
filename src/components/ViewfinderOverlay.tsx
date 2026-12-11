import React, { useRef, useState } from 'react';
import { Sun, Lock, MoveHorizontal } from 'lucide-react';
import { FocusState, PortraitLightingMode } from '../types/camera';

interface ViewfinderOverlayProps {
  showGrid: boolean;
  showLevel: boolean;
  levelAngleDeg: number;
  focus: FocusState;
  exposureEV: number;
  onChangeExposureEV: (ev: number) => void;
  onToggleAELock: () => void;
  countdownValue: number | null;
  shutterFlash: boolean;
  screenFlashActive: boolean;
  histogramCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  showHistogram: boolean;
  isRecording: boolean;
  recordingDurationSec: number;
  aeLocked: boolean;
  portraitMode: boolean;
  aperture: number;
  portraitLighting: PortraitLightingMode;
  compareSplit: boolean;
  comparePosition: number;
  onChangeComparePosition: (pos: number) => void;
  burstCount: number | null;
  isStackingHDR: boolean;
  hdrStackFrames?: number;
}

export const ViewfinderOverlay: React.FC<ViewfinderOverlayProps> = ({
  showGrid,
  showLevel,
  levelAngleDeg,
  focus,
  exposureEV,
  onChangeExposureEV,
  onToggleAELock,
  countdownValue,
  shutterFlash,
  screenFlashActive,
  histogramCanvasRef,
  showHistogram,
  isRecording,
  recordingDurationSec,
  aeLocked,
  portraitMode,
  aperture,
  portraitLighting,
  compareSplit,
  comparePosition,
  onChangeComparePosition,
  burstCount,
  isStackingHDR,
  hdrStackFrames = 4,
}) => {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dragStartY = useRef<number | null>(null);
  const dragStartEV = useRef<number>(0);
  const draggingSplit = useRef(false);
  const [isDraggingEV, setIsDraggingEV] = useState(false);

  const isLeveled = Math.abs(levelAngleDeg) <= 1.2;

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const secs = Math.floor(sec % 60)
      .toString()
      .padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const handleEVPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStartY.current = e.clientY;
    dragStartEV.current = exposureEV;
    setIsDraggingEV(true);
  };

  const handleEVPointerMove = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    e.stopPropagation();
    const deltaY = dragStartY.current - e.clientY;
    const nextEV = Math.max(-2, Math.min(2, Number((dragStartEV.current + deltaY / 55).toFixed(1))));
    onChangeExposureEV(nextEV);
  };

  const handleEVPointerUp = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    e.stopPropagation();
    dragStartY.current = null;
    setIsDraggingEV(false);
  };

  const updateSplitFromX = (clientX: number) => {
    if (!overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const ratio = Math.max(0.08, Math.min(0.92, (clientX - rect.left) / rect.width));
    onChangeComparePosition(Number(ratio.toFixed(3)));
  };

  const sunPercent = ((2 - exposureEV) / 4) * 100;
  const sliderOnLeft = focus.x > 0.78;

  const lightingLabel =
    portraitLighting === 'natural'
      ? 'Natural'
      : portraitLighting === 'studio'
      ? 'Studio'
      : portraitLighting === 'contour'
      ? 'Contour'
      : portraitLighting === 'stage'
      ? 'Stage'
      : 'Stage Mono';

  return (
    <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Rule of Thirds 3x3 Grid */}
      {showGrid && (
        <div className="absolute inset-0">
          <div className="absolute top-0 bottom-0 left-1/3 w-px bg-white/30 shadow-[0_0_1px_rgba(0,0,0,0.45)]" />
          <div className="absolute top-0 bottom-0 left-2/3 w-px bg-white/30 shadow-[0_0_1px_rgba(0,0,0,0.45)]" />
          <div className="absolute left-0 right-0 top-1/3 h-px bg-white/30 shadow-[0_0_1px_rgba(0,0,0,0.45)]" />
          <div className="absolute left-0 right-0 top-2/3 h-px bg-white/30 shadow-[0_0_1px_rgba(0,0,0,0.45)]" />
        </div>
      )}

      {/* Virtual Horizon Spirit Level */}
      {showLevel && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative flex items-center justify-center w-44 h-12">
            <div className="absolute left-0 w-6 h-[1.5px] bg-white/45" />
            <div className="absolute right-0 w-6 h-[1.5px] bg-white/45" />
            <div
              className={`h-[2px] w-24 rounded-full transition-colors duration-150 will-change-transform ${
                isLeveled
                  ? 'bg-[#FFD60A] shadow-[0_0_8px_rgba(255,214,10,0.7)]'
                  : 'bg-white/90 shadow-[0_0_3px_rgba(0,0,0,0.6)]'
              }`}
              style={{ transform: `rotate(${levelAngleDeg}deg)` }}
            />
          </div>
        </div>
      )}

      {/* Draggable Split Compare Handle */}
      {compareSplit && (
        <>
          <div className="absolute top-3 left-3 z-20 px-2 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-semibold tracking-wider text-white/80">
            RAW SENSOR
          </div>
          <div className="absolute top-3 right-3 z-20 px-2 py-0.5 rounded bg-[#FFD60A] text-[10px] font-bold tracking-wider text-black">
            VIVID ULTRA
          </div>
          <div
            className="pointer-events-auto absolute top-0 bottom-0 w-9 -translate-x-1/2 z-20 flex items-center justify-center cursor-ew-resize touch-none"
            style={{ left: `${comparePosition * 100}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              draggingSplit.current = true;
              updateSplitFromX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!draggingSplit.current) return;
              e.stopPropagation();
              updateSplitFromX(e.clientX);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              draggingSplit.current = false;
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-8 h-8 rounded-full bg-[#FFD60A] text-black shadow-xl flex items-center justify-center border border-black/20">
              <MoveHorizontal className="w-4 h-4" />
            </div>
          </div>
        </>
      )}

      {/* Top-Center Contextual Badges */}
      <div className="absolute top-3 left-0 right-0 flex flex-col items-center gap-1.5 z-20">
        {isRecording && (
          <div className="flex items-center gap-2 px-3 py-1 rounded-md bg-red-600 text-white text-xs font-semibold tracking-wide font-mono-nums shadow-lg">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            <span>{formatDuration(recordingDurationSec)}</span>
          </div>
        )}

        {isStackingHDR && (
          <div className="px-3 py-1 rounded-md bg-[#FFD60A] text-black text-[11px] font-bold tracking-wide font-mono-nums shadow-lg">
            {hdrStackFrames >= 6 ? 'NIGHT HDR+ 6-FRAME MERGING...' : 'HDR+ 4-FRAME MERGING...'}
          </div>
        )}

        {burstCount !== null && burstCount > 0 && (
          <div className="px-3 py-1 rounded-md bg-[#FFD60A] text-black text-xs font-bold font-mono-nums shadow-lg">
            BURST · {String(burstCount).padStart(2, '0')}
          </div>
        )}

        {aeLocked && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleAELock();
            }}
            className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#FFD60A] text-black text-[11px] font-bold tracking-wider uppercase shadow-md"
          >
            <Lock className="w-3 h-3" />
            <span>AE/AF LOCK</span>
          </button>
        )}

        {portraitMode && !aeLocked && !isRecording && (
          <div className="px-2.5 py-0.5 rounded bg-black/75 border border-white/15 text-[11px] font-medium text-[#FFD60A] font-mono-nums">
            {lightingLabel} · f/{aperture.toFixed(1)}
          </div>
        )}
      </div>

      {/* Tap-to-Focus Reticle + Interactive Sun Exposure Slider */}
      {focus.active && (
        <div
          key={focus.timestamp}
          className="absolute z-20"
          style={{
            left: `${focus.x * 100}%`,
            top: `${focus.y * 100}%`,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <div className="relative w-[74px] h-[74px] border-[1.5px] border-[#FFD60A] shadow-[0_0_0_1px_rgba(0,0,0,0.35)] animate-[focusPop_200ms_cubic-bezier(0.16,1,0.3,1)]">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 bg-[#FFD60A]" />
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 bg-[#FFD60A]" />
            <div className="absolute left-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 bg-[#FFD60A]" />
            <div className="absolute right-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 bg-[#FFD60A]" />

            <div
              className={`pointer-events-auto absolute top-1/2 -translate-y-1/2 ${
                sliderOnLeft ? '-left-11' : '-right-11'
              } w-9 h-36 flex items-center justify-center touch-none cursor-ns-resize`}
              onPointerDown={handleEVPointerDown}
              onPointerMove={handleEVPointerMove}
              onPointerUp={handleEVPointerUp}
              onPointerCancel={handleEVPointerUp}
              onClick={(e) => e.stopPropagation()}
              title="Drag up or down to adjust exposure"
            >
              <div className="relative w-[1.5px] h-28 bg-[#FFD60A]/45">
                <div
                  className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center w-6 h-6 rounded-full bg-black/80 border border-[#FFD60A]/75 text-[#FFD60A] shadow-md"
                  style={{
                    top: `${sunPercent}%`,
                    transform: `translate(-50%, -50%) scale(${isDraggingEV ? 1.18 : 1})`,
                  }}
                >
                  <Sun className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>
          </div>

          {(isDraggingEV || Math.abs(exposureEV) >= 0.05) && (
            <div className="mt-1.5 text-center text-[11px] font-semibold text-[#FFD60A] font-mono-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              {exposureEV > 0 ? `+${exposureEV.toFixed(1)}` : exposureEV.toFixed(1)} EV
            </div>
          )}
        </div>
      )}

      {showHistogram && !compareSplit && (
        <div className="absolute top-3 right-3 z-20 w-28 h-12 rounded-lg bg-black/75 border border-white/15 p-1.5">
          <canvas ref={histogramCanvasRef} width={96} height={36} className="w-full h-full block" />
        </div>
      )}

      {countdownValue !== null && countdownValue > 0 && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30">
          <span className="text-8xl font-semibold text-white font-mono-nums drop-shadow-[0_4px_24px_rgba(0,0,0,0.75)]">
            {countdownValue}
          </span>
        </div>
      )}

      {shutterFlash && <div className="absolute inset-0 z-40 bg-black/85" />}
      {screenFlashActive && <div className="absolute inset-0 z-40 bg-[#FFF5E4]/95" />}

      <style>{`
        @keyframes focusPop {
          0% { transform: scale(1.28); opacity: 0.4; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
};
