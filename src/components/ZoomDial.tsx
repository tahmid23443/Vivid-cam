import React, { useRef, useState } from 'react';
import { soundEngine } from '../engine/soundEffects';

interface ZoomDialProps {
  zoom: number;
  onChangeZoom: (zoom: number, immediate?: boolean) => void;
  availablePresets: number[];
  maxZoom?: number;
}

export const ZoomDial: React.FC<ZoomDialProps> = ({
  zoom,
  onChangeZoom,
  availablePresets,
  maxZoom = 8,
}) => {
  const [expanded, setExpanded] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const isDragging = useRef(false);
  const lastTickZoom = useRef(zoom);

  const minZoom = availablePresets[0] ?? 0.5;

  const formatZoom = (z: number) => {
    if (z < 1) return `.${Math.round(z * 10)}`;
    if (Math.abs(z - Math.round(z)) < 0.05) return `${Math.round(z)}`;
    return z.toFixed(1);
  };

  const getEquivalentFocal = (z: number) => `${Math.round(24 * z)}mm`;

  const isPresetActive = (preset: number) => {
    let closest = availablePresets[0];
    let minDiff = Infinity;
    for (const p of availablePresets) {
      const diff = Math.abs(p - zoom);
      if (diff < minDiff) {
        minDiff = diff;
        closest = p;
      }
    }
    return preset === closest;
  };

  const updateZoomFromPointer = (clientX: number) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const logMin = Math.log(minZoom);
    const logMax = Math.log(maxZoom);
    const next = Math.exp(logMin + ratio * (logMax - logMin));
    const rounded = Number(next.toFixed(2));
    if (Math.abs(rounded - lastTickZoom.current) >= 0.15) {
      soundEngine.playTick();
      lastTickZoom.current = rounded;
    }
    onChangeZoom(rounded, true);
  };

  const normPos =
    (Math.log(Math.max(minZoom, Math.min(maxZoom, zoom))) - Math.log(minZoom)) /
    (Math.log(maxZoom) - Math.log(minZoom));

  return (
    <div className="flex flex-col items-center gap-2 z-20">
      {expanded && (
        <div
          className="w-[272px] sm:w-[310px] rounded-2xl bg-[#111113]/92 border border-white/15 px-3.5 py-2.5 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between text-[11px] font-mono-nums text-white/75 mb-1.5">
            <span>{getEquivalentFocal(zoom)}</span>
            <span className="text-[#FFD60A] font-semibold">{zoom.toFixed(1)}×</span>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="text-white/60 hover:text-white px-1.5 py-0.5 text-[11px]"
            >
              Done
            </button>
          </div>

          <div
            ref={trackRef}
            className="relative h-9 flex items-center touch-none cursor-ew-resize select-none"
            onPointerDown={(e) => {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              isDragging.current = true;
              updateZoomFromPointer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!isDragging.current) return;
              updateZoomFromPointer(e.clientX);
            }}
            onPointerUp={() => {
              isDragging.current = false;
            }}
          >
            <div className="w-full flex items-center justify-between px-1">
              {Array.from({ length: 29 }).map((_, idx) => {
                const isMajor = idx % 7 === 0;
                return (
                  <div
                    key={idx}
                    className={`w-[1.5px] rounded-full ${
                      isMajor ? 'h-4 bg-white/80' : 'h-2 bg-white/30'
                    }`}
                  />
                );
              })}
            </div>

            <div
              className="absolute top-0 bottom-0 w-[2.5px] bg-[#FFD60A] rounded-full shadow-[0_0_8px_rgba(255,214,10,0.85)] pointer-events-none"
              style={{ left: `calc(${normPos * 100}% - 1px)` }}
            />
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/70 border border-white/10">
        {availablePresets.map((preset) => {
          const active = isPresetActive(preset);
          return (
            <button
              key={preset}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                soundEngine.playTick();
                if (active && Math.abs(zoom - preset) < 0.08) {
                  setExpanded((prev) => !prev);
                } else {
                  onChangeZoom(preset, false);
                }
              }}
              aria-label={`Set zoom to ${preset}x`}
              className={`min-w-[34px] h-[34px] px-1.5 rounded-full flex items-center justify-center text-[11px] font-semibold font-mono-nums transition-transform duration-150 ${
                active
                  ? 'bg-[#2C2C2E] text-[#FFD60A] scale-105 ring-1 ring-[#FFD60A]/45 shadow-md'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              {active ? `${formatZoom(zoom)}×` : formatZoom(preset)}
            </button>
          );
        })}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          className={`px-2 h-[34px] rounded-full text-[11px] font-mono-nums transition-colors ${
            expanded ? 'bg-[#FFD60A] text-black font-semibold' : 'text-white/70 hover:text-white'
          }`}
          title="Toggle precision zoom dial"
        >
          {getEquivalentFocal(zoom)}
        </button>
      </div>
    </div>
  );
};
