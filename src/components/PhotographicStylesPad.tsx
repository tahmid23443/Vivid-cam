import React, { useRef, useState } from 'react';
import { RotateCcw, Sparkles, SlidersHorizontal } from 'lucide-react';
import { PHOTOGRAPHIC_STYLES, createPresetGrade } from '../engine/vividPresets';
import { StyleId, VividGradeParams } from '../types/camera';

interface PhotographicStylesPadProps {
  grade: VividGradeParams;
  onChange: (next: VividGradeParams) => void;
  onClose?: () => void;
}

export const PhotographicStylesPad: React.FC<PhotographicStylesPadProps> = ({
  grade,
  onChange,
  onClose,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const [showFineTune, setShowFineTune] = useState(false);

  const activePreset = PHOTOGRAPHIC_STYLES.find((s) => s.id === grade.styleId) ?? PHOTOGRAPHIC_STYLES[0];

  const updateFromXY = (clientX: number, clientY: number) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const warmth = Math.round((nx - 0.5) * 100); // -50..+50
    const tone = Math.round((0.5 - ny) * 100); // +50 at top, -50 at bottom
    onChange({
      ...grade,
      warmth,
      tone,
    });
  };

  const handleSelectStyle = (styleId: StyleId) => {
    onChange(
      createPresetGrade(styleId, {
        exposureEV: grade.exposureEV,
        smartHdr: grade.smartHdr,
      })
    );
  };

  const handleReset = () => {
    onChange(
      createPresetGrade(grade.styleId, {
        exposureEV: grade.exposureEV,
        smartHdr: grade.smartHdr,
      })
    );
  };

  const puckLeft = ((grade.warmth + 50) / 100) * 100;
  const puckTop = ((50 - grade.tone) / 100) * 100;

  return (
    <div className="w-full rounded-2xl bg-[#111113]/96 border border-white/15 p-3.5 text-white shadow-2xl">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white tracking-tight">
              {activePreset.name}
            </span>
            <span className="text-[11px] font-mono-nums text-[#FFD60A]">
              T {grade.tone > 0 ? `+${grade.tone}` : grade.tone} · W {grade.warmth > 0 ? `+${grade.warmth}` : grade.warmth}
            </span>
          </div>
          <p className="text-[11px] text-white/55 truncate mt-0.5">{activePreset.description}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowFineTune((v) => !v)}
            className={`h-8 px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
              showFineTune ? 'bg-[#FFD60A] text-black' : 'bg-white/10 text-white/85 hover:bg-white/15'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Tone Lab</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/15 flex items-center justify-center text-white/80"
            title="Reset style defaults"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold"
            >
              Done
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Style Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2.5 mb-2.5 border-b border-white/10">
        {PHOTOGRAPHIC_STYLES.map((preset) => {
          const active = preset.id === grade.styleId;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectStyle(preset.id)}
              className={`shrink-0 flex flex-col items-center gap-1.5 px-2.5 py-1.5 rounded-xl transition-all ${
                active ? 'bg-white/15 ring-1 ring-[#FFD60A]' : 'hover:bg-white/10'
              }`}
            >
              <span
                className="w-7 h-7 rounded-full border border-white/25 shadow-inner"
                style={{ background: preset.swatchGradient }}
              />
              <span
                className={`text-[11px] whitespace-nowrap ${
                  active ? 'text-[#FFD60A] font-semibold' : 'text-white/75'
                }`}
              >
                {preset.shortName}
              </span>
            </button>
          );
        })}
      </div>

      {/* Interactive 2D Tone x Warmth Pad (iPhone 16 Photographic Styles) */}
      <div className="grid grid-cols-1 sm:grid-cols-[172px_1fr] gap-3 items-center">
        <div
          ref={padRef}
          className="relative h-36 sm:h-40 w-full rounded-xl overflow-hidden border border-white/15 touch-none cursor-crosshair select-none"
          style={{
            background:
              'radial-gradient(circle at 85% 20%, rgba(251,191,36,0.34), transparent 55%), radial-gradient(circle at 15% 20%, rgba(56,189,248,0.32), transparent 55%), linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(28,28,32,0.75) 55%, rgba(0,0,0,0.92) 100%)',
          }}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            dragging.current = true;
            updateFromXY(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!dragging.current) return;
            updateFromXY(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
        >
          {/* Subtle coordinate grid */}
          <div className="absolute inset-0 grid grid-cols-4 grid-rows-4 pointer-events-none">
            {Array.from({ length: 16 }).map((_, i) => (
              <div key={i} className="border-[0.5px] border-white/10" />
            ))}
          </div>
          {/* Center crosshairs */}
          <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/25 pointer-events-none" />
          <div className="absolute left-0 right-0 top-1/2 h-px bg-white/25 pointer-events-none" />

          {/* Axis Micro Labels */}
          <span className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[10px] text-white/60 pointer-events-none">
            Bright Tone
          </span>
          <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] text-white/60 pointer-events-none">
            Deep Tone
          </span>
          <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] text-sky-200/75 pointer-events-none">
            Cool
          </span>
          <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-amber-200/75 pointer-events-none">
            Warm
          </span>

          {/* Control Puck */}
          <div
            className="absolute w-5 h-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-2 border-[#FFD60A] shadow-[0_0_12px_rgba(255,214,10,0.7)] pointer-events-none"
            style={{ left: `${puckLeft}%`, top: `${puckTop}%` }}
          />
        </div>

        {/* Sliders Column */}
        <div className="space-y-2.5">
          <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-white/80 font-medium">Style Intensity</span>
              <span className="font-mono-nums text-[#FFD60A]">{grade.intensity}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={grade.intensity}
              onChange={(e) => onChange({ ...grade, intensity: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-white/80 font-medium">Vivid Vibrance</span>
              <span className="font-mono-nums text-white/85">
                {grade.vibrance > 0 ? `+${grade.vibrance}` : grade.vibrance}
              </span>
            </div>
            <input
              type="range"
              min={-50}
              max={50}
              value={Math.max(-50, grade.vibrance)}
              onChange={(e) => onChange({ ...grade, vibrance: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>

          <div className="flex items-center justify-between pt-0.5">
            <button
              type="button"
              onClick={() => onChange({ ...grade, smartHdr: !grade.smartHdr })}
              className={`h-8 px-3 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                grade.smartHdr
                  ? 'bg-[#FFD60A]/20 text-[#FFD60A] border border-[#FFD60A]/40'
                  : 'bg-white/10 text-white/65 border border-white/10'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Smart HDR {grade.smartHdr ? 'On' : 'Off'}</span>
            </button>

            <span className="text-[11px] font-mono-nums text-white/55">
              Sharp {grade.sharpness}%
            </span>
          </div>
        </div>
      </div>

      {/* Expandable Tone Lab Fine-Tuning */}
      {showFineTune && (
        <div className="mt-3 pt-3 border-t border-white/10 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-white/70">Brilliance</span>
              <span className="font-mono-nums">{grade.brilliance}</span>
            </div>
            <input
              type="range"
              min={-50}
              max={50}
              value={grade.brilliance}
              onChange={(e) => onChange({ ...grade, brilliance: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-white/70">Highlights</span>
              <span className="font-mono-nums">{grade.highlights}</span>
            </div>
            <input
              type="range"
              min={-50}
              max={50}
              value={grade.highlights}
              onChange={(e) => onChange({ ...grade, highlights: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-white/70">Shadows</span>
              <span className="font-mono-nums">{grade.shadows}</span>
            </div>
            <input
              type="range"
              min={-50}
              max={50}
              value={grade.shadows}
              onChange={(e) => onChange({ ...grade, shadows: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-white/70">Deep Fusion</span>
              <span className="font-mono-nums">{grade.sharpness}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={grade.sharpness}
              onChange={(e) => onChange({ ...grade, sharpness: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-white/70">WB Kelvin</span>
              <span className="font-mono-nums">{grade.kelvin}K</span>
            </div>
            <input
              type="range"
              min={2800}
              max={8200}
              step={50}
              value={grade.kelvin}
              onChange={(e) => onChange({ ...grade, kelvin: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-white/70">Pro-Mist Glow</span>
              <span className="font-mono-nums">{grade.halation}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={grade.halation}
              onChange={(e) => onChange({ ...grade, halation: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-sky-300/85">Cobalt Shadows</span>
              <span className="font-mono-nums">{grade.shadowCool ?? 0}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={grade.shadowCool ?? 0}
              onChange={(e) => onChange({ ...grade, shadowCool: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-amber-300/90">Golden Rim</span>
              <span className="font-mono-nums">{grade.highlightGold ?? 0}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={grade.highlightGold ?? 0}
              onChange={(e) => onChange({ ...grade, highlightGold: Number(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
        </div>
      )}
    </div>
  );
};
